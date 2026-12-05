import { readVersionedStorage, writeVersionedStorage } from './storage';
import type { DankeStorageAdapter } from './types';

const SWR_ENVELOPE_VERSION = 1;
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface SwrEnvelope<T> {
  baseUrl: string;
  updatedAt: number;
  fingerprint: string;
  data: T;
}

export interface SwrPeekResult<T> {
  data: T;
  updatedAt: number;
  isFresh: boolean;
}

export interface SwrRevalidateResult<T> {
  data: T;
  changed: boolean;
  fromCache: boolean;
}

export interface SwrResourceConfig<T> {
  storage: DankeStorageAdapter;
  storageKey: string;
  cacheOrigin: string;
  ttlMs: number;
  maxAgeMs?: number;
  fetcher: (options: { forceRefresh: boolean }) => Promise<T>;
  fingerprint?: (data: T) => string;
  validate?: (raw: unknown) => raw is T;
  onRegisterClear?: (clearFn: () => void) => void;
}

export interface SwrResource<T> {
  peek: () => SwrPeekResult<T> | null;
  revalidate: (options?: { forceRefresh?: boolean }) => Promise<SwrRevalidateResult<T>>;
  write: (data: T) => void;
  clear: () => void;
}

function defaultFingerprint<T>(data: T): string {
  try {
    return JSON.stringify(data) ?? '';
  } catch {
    return String(Date.now());
  }
}

function isEnvelopeStructure<T>(
  raw: unknown,
  validate?: (value: unknown) => value is T,
): raw is SwrEnvelope<T> {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<SwrEnvelope<unknown>>;
  if (
    typeof obj.baseUrl !== 'string' ||
    typeof obj.updatedAt !== 'number' ||
    !Number.isFinite(obj.updatedAt) ||
    typeof obj.fingerprint !== 'string' ||
    !('data' in obj)
  ) {
    return false;
  }
  if (validate && !validate(obj.data)) return false;
  return true;
}

/**
 * 跨端 SWR 缓存资源：提供 L1 内存 + L2 Storage 持久化、并发请求去重、来源隔离与指纹比对。
 */
export function createSwrResource<T>(config: SwrResourceConfig<T>): SwrResource<T> {
  const {
    storage,
    storageKey,
    cacheOrigin,
    ttlMs,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
    fetcher,
    fingerprint = defaultFingerprint,
    validate,
    onRegisterClear,
  } = config;

  let l1Entry: SwrEnvelope<T> | null = null;
  let inFlight: Promise<SwrRevalidateResult<T>> | null = null;

  const isUsable = (entry: SwrEnvelope<T> | null, now: number): entry is SwrEnvelope<T> => {
    if (!entry) return false;
    if (entry.baseUrl !== cacheOrigin) return false;
    if (maxAgeMs > 0 && now - entry.updatedAt > maxAgeMs) return false;
    return true;
  };

  const readEntry = (): SwrEnvelope<T> | null => {
    const now = Date.now();
    if (isUsable(l1Entry, now)) {
      return l1Entry;
    }
    const stored = readVersionedStorage<SwrEnvelope<T> | null>(
      storage,
      storageKey,
      SWR_ENVELOPE_VERSION,
      null,
      (raw): raw is SwrEnvelope<T> | null => raw === null || isEnvelopeStructure(raw, validate),
    );
    if (isUsable(stored, now)) {
      l1Entry = stored;
      return stored;
    }
    l1Entry = null;
    return null;
  };

  const write = (data: T): void => {
    const entry: SwrEnvelope<T> = {
      baseUrl: cacheOrigin,
      updatedAt: Date.now(),
      fingerprint: fingerprint(data),
      data,
    };
    l1Entry = entry;
    writeVersionedStorage(storage, storageKey, SWR_ENVELOPE_VERSION, entry);
  };

  const clear = (): void => {
    l1Entry = null;
    inFlight = null;
    try {
      storage.remove(storageKey);
    } catch {
      // ignore storage remove error
    }
  };

  onRegisterClear?.(clear);

  const peek = (): SwrPeekResult<T> | null => {
    const entry = readEntry();
    if (!entry) return null;
    return {
      data: entry.data,
      updatedAt: entry.updatedAt,
      isFresh: Date.now() - entry.updatedAt <= ttlMs,
    };
  };

  const revalidate = async (
    options: { forceRefresh?: boolean } = {},
  ): Promise<SwrRevalidateResult<T>> => {
    const forceRefresh = Boolean(options.forceRefresh);
    const currentEntry = readEntry();

    if (!forceRefresh && currentEntry && Date.now() - currentEntry.updatedAt <= ttlMs) {
      return {
        data: currentEntry.data,
        changed: false,
        fromCache: true,
      };
    }

    if (!forceRefresh && inFlight) {
      return inFlight;
    }

    const prevFingerprint = currentEntry?.fingerprint ?? null;
    const task = (async (): Promise<SwrRevalidateResult<T>> => {
      const data = await fetcher({ forceRefresh });
      const nextFingerprint = fingerprint(data);
      const changed = prevFingerprint !== nextFingerprint;
      const entry: SwrEnvelope<T> = {
        baseUrl: cacheOrigin,
        updatedAt: Date.now(),
        fingerprint: nextFingerprint,
        data,
      };
      l1Entry = entry;
      writeVersionedStorage(storage, storageKey, SWR_ENVELOPE_VERSION, entry);
      return {
        data,
        changed,
        fromCache: false,
      };
    })().finally(() => {
      if (inFlight === task) {
        inFlight = null;
      }
    });

    inFlight = task;
    return task;
  };

  return { peek, revalidate, write, clear };
}

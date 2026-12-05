import type { DankeFeedbackAdapter, DankeStorageAdapter, VersionedEnvelope } from './types';

/**
 * 读取版本化存储，版本不匹配或校验失败时安全回退至 fallback。
 */
export function readVersionedStorage<T>(
  storage: DankeStorageAdapter,
  key: string,
  version: number,
  fallback: T,
  validate?: (raw: unknown) => raw is T,
): T {
  try {
    const raw = storage.getJson<Partial<VersionedEnvelope<unknown>>>(key);
    if (!raw || typeof raw !== 'object') return fallback;
    if (raw.version !== version) return fallback;
    if (validate && !validate(raw.data)) return fallback;
    return raw.data as T;
  } catch {
    return fallback;
  }
}

/**
 * 写入版本化存储，失败时返回 false。
 */
export function writeVersionedStorage<T>(
  storage: DankeStorageAdapter,
  key: string,
  version: number,
  data: T,
): boolean {
  try {
    return storage.setJson<VersionedEnvelope<T>>(key, { version, data });
  } catch {
    return false;
  }
}

export function createMemoryStorageAdapter(): DankeStorageAdapter {
  const map = new Map<string, string>();
  return {
    getJson<T = unknown>(key: string): T | null {
      const raw = map.get(key);
      if (raw === undefined) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    setJson<T = unknown>(key: string, value: T): boolean {
      try {
        map.set(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key: string): void {
      map.delete(key);
    },
  };
}

export function createWebStorageAdapter(): DankeStorageAdapter {
  return {
    getJson<T = unknown>(key: string): T | null {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    setJson<T = unknown>(key: string, value: T): boolean {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key: string): void {
      if (typeof window === 'undefined' || !window.localStorage) return;
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore storage remove error
      }
    },
  };
}

export function createNoopFeedbackAdapter(): DankeFeedbackAdapter {
  return {
    toast: () => {
      // noop
    },
  };
}

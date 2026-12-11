import type { DankeStorageAdapter } from '../../../platform';

export type OptimizeCacheDomain =
  | 'gear'
  | 'tech'
  | 'survivor'
  | 'collectible'
  | 'pet'
  | 'mount';

export interface OptimizeCacheConfig {
  storage: DankeStorageAdapter;
  baseKey: string;
}

const OPTIMIZE_CACHE_VERSION = 1;
const MAX_CACHE_BYTES = 512 * 1024;

interface OptimizeCacheEnvelope<T> {
  v: number;
  savedAt: number;
  payload: T;
}

export function buildOptimizeCacheKey(baseKey: string, domain: OptimizeCacheDomain): string {
  return `${baseKey}:${domain}`;
}

export function readOptimizeCache<T>(
  cache: OptimizeCacheConfig | undefined,
  domain: OptimizeCacheDomain,
  isValid: (value: unknown) => value is T,
): T | null {
  if (!cache) return null;
  try {
    const raw = cache.storage.getJson<OptimizeCacheEnvelope<unknown>>(
      buildOptimizeCacheKey(cache.baseKey, domain),
    );
    if (!raw || typeof raw !== 'object') return null;
    if (raw.v !== OPTIMIZE_CACHE_VERSION) return null;
    if (!isValid(raw.payload)) return null;
    return raw.payload;
  } catch {
    return null;
  }
}

export function writeOptimizeCache<T>(
  cache: OptimizeCacheConfig | undefined,
  domain: OptimizeCacheDomain,
  payload: T | null,
): void {
  if (!cache) return;
  const key = buildOptimizeCacheKey(cache.baseKey, domain);
  try {
    if (payload === null) {
      cache.storage.remove(key);
      return;
    }
    const envelope: OptimizeCacheEnvelope<T> = {
      v: OPTIMIZE_CACHE_VERSION,
      savedAt: Date.now(),
      payload,
    };
    const serialized = JSON.stringify(envelope);
    if (serialized.length > MAX_CACHE_BYTES) {
      return;
    }
    cache.storage.setJson(key, envelope);
  } catch {
    // 本地缓存写入失败不影响主流程
  }
}

function appendCanonicalJson(value: unknown, parts: string[]): void {
  if (value === null || typeof value !== 'object') {
    parts.push(JSON.stringify(value));
    return;
  }
  if (Array.isArray(value)) {
    parts.push('[');
    for (let i = 0; i < value.length; i++) {
      if (i > 0) parts.push(',');
      const item = value[i];
      appendCanonicalJson(item === undefined ? null : item, parts);
    }
    parts.push(']');
    return;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  parts.push('{');
  let first = true;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = obj[k];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    if (!first) parts.push(',');
    first = false;
    parts.push(JSON.stringify(k));
    parts.push(':');
    appendCanonicalJson(v, parts);
  }
  parts.push('}');
}

/**
 * 计算任意可序列化状态切片的稳定指纹，用于判断当前配置是否与已应用方案一致
 */
export function sliceFingerprint(value: unknown): string {
  const parts: string[] = [];
  appendCanonicalJson(value, parts);
  const str = parts.join('');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${str.length}:${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}`;
}

import { describe, expect, it } from 'vitest';
import {
  createMemoryStorageAdapter,
  createSwrResource,
  readVersionedStorage,
  writeVersionedStorage,
} from '../src/platform';

describe('@danke/shared/platform storage & SWR', () => {
  it('reads and validates versioned storage and rejects mismatched versions', () => {
    const storage = createMemoryStorageAdapter();
    expect(writeVersionedStorage(storage, 'k1', 2, { count: 42 })).toBe(true);
    expect(
      readVersionedStorage(
        storage,
        'k1',
        2,
        { count: 0 },
        (v): v is { count: number } =>
          Boolean(v && typeof (v as { count?: unknown }).count === 'number'),
      ),
    ).toEqual({ count: 42 });
    expect(readVersionedStorage(storage, 'k1', 1, { count: 0 })).toEqual({ count: 0 });
  });

  it('deduplicates concurrent fetches, caches to L1/L2, and detects fingerprint changes', async () => {
    const storage = createMemoryStorageAdapter();
    let fetchCount = 0;
    let payload = { items: [1, 2] };

    const resource = createSwrResource<{ items: number[] }>({
      storage,
      storageKey: 'test-swr',
      cacheOrigin: 'https://api.example.com',
      ttlMs: 60_000,
      fetcher: async () => {
        fetchCount += 1;
        await Promise.resolve();
        return payload;
      },
    });

    expect(resource.peek()).toBeNull();

    const [r1, r2] = await Promise.all([resource.revalidate(), resource.revalidate()]);
    expect(fetchCount).toBe(1);
    expect(r1.changed).toBe(true);
    expect(r2.data).toEqual({ items: [1, 2] });
    expect(resource.peek()?.isFresh).toBe(true);

    const cached = await resource.revalidate();
    expect(cached.fromCache).toBe(true);
    expect(fetchCount).toBe(1);

    payload = { items: [1, 2, 3] };
    const refreshed = await resource.revalidate({ forceRefresh: true });
    expect(fetchCount).toBe(2);
    expect(refreshed.changed).toBe(true);
    expect(refreshed.data).toEqual({ items: [1, 2, 3] });

    resource.clear();
    expect(resource.peek()).toBeNull();
  });

  it('invalidates L2 cache when cacheOrigin changes', async () => {
    const storage = createMemoryStorageAdapter();
    const rA = createSwrResource({
      storage,
      storageKey: 'origin-test',
      cacheOrigin: 'http://localhost:6101',
      ttlMs: 60_000,
      fetcher: async () => ({ v: 'A' }),
    });
    await rA.revalidate();

    const rB = createSwrResource({
      storage,
      storageKey: 'origin-test',
      cacheOrigin: 'https://api.dankewiki.com',
      ttlMs: 60_000,
      fetcher: async () => ({ v: 'B' }),
    });
    expect(rB.peek()).toBeNull();
    const res = await rB.revalidate();
    expect(res.data).toEqual({ v: 'B' });
  });
});

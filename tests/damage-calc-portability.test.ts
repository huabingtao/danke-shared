import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SIO_SLOT_DISPLAY_ORDER,
  SIO_SLOT_ORDER,
  createDefaultLoadout,
  nowMs,
  runGearCoreOptimizer,
} from '../src/domains/damage-calc';

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('damage-calc runtime portability', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('nowMs falls back to Date.now when global performance is unavailable or null', () => {
    vi.stubGlobal('performance', undefined);
    const tsUndefined = nowMs();
    expect(typeof tsUndefined).toBe('number');
    expect(tsUndefined).toBeGreaterThan(0);

    vi.stubGlobal('performance', null);
    const tsNull = nowMs();
    expect(typeof tsNull).toBe('number');
    expect(tsNull).toBeGreaterThan(0);
  });

  it('runGearCoreOptimizer completes cleanly when global performance is undefined', () => {
    vi.stubGlobal('performance', undefined);
    const res = runGearCoreOptimizer({
      currentLoadout: createDefaultLoadout(),
      budget: {
        relicCores: 20,
        transmuteCores: 0,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 2,
      generateCurve: false,
    });
    expect(res.topBuilds.length).toBeGreaterThan(0);
    expect(res.stats.mode).toBe('local');
    expect(res.stats.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it('shares a single canonical slot display order reference across exports', () => {
    expect(SIO_SLOT_DISPLAY_ORDER).toBe(SIO_SLOT_ORDER);
  });

  it('contains no browser, Next.js, or Taro runtime dependencies in shared source', () => {
    const domainRoot = resolve(__dirname, '../src/domains/damage-calc');
    const files = collectTsFiles(domainRoot);
    expect(files.length).toBeGreaterThan(0);

    const forbidden = /\bwindow\b|localStorage|\bfetch\(|from\s+['"]next|@tarojs\//;
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content, `${file} should remain runtime-agnostic`).not.toMatch(forbidden);
    }
  });
});

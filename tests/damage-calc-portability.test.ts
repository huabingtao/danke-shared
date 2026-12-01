import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nowMs } from '../src/domains/damage-calc';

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

  it('nowMs falls back to Date.now when global performance is unavailable', () => {
    vi.stubGlobal('performance', undefined);
    const ts = nowMs();
    expect(typeof ts).toBe('number');
    expect(ts).toBeGreaterThan(0);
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

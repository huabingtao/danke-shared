import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  computeTotalAtkFromParts,
  mergeDetailedStatsResults,
  recognizeDetailedStatsFromPixels,
} from '../src/domains/damage-calc/recognition/detailed-stats-screenshot';

function loadRgbaFixture(path: string, width: number, height: number) {
  const data = gunzipSync(readFileSync(path));
  return {
    width,
    height,
    data: new Uint8ClampedArray(data),
  };
}

describe('recognizeDetailedStatsFromPixels', () => {
  it('recognizes page 1 (base/final/atkPercent/crit/skill) accurately', () => {
    const p1 = loadRgbaFixture('tests/fixtures/detailed-stats-p1-473x1024.rgba.gz', 473, 1024);
    const res = recognizeDetailedStatsFromPixels(p1);

    expect(res.page).toBe('page1');
    expect(res.baseAtk).toBe(261171);
    expect(res.atkPercent).toBe(575);
    expect(res.finalAtk).toBe(1674150);
    expect(res.critRate).toBe(309);
    expect(res.critDamage).toBeCloseTo(2033.44, 2);
    expect(res.skillDamage).toBeCloseTo(2122.31, 2);
    expect(computeTotalAtkFromParts(res.baseAtk!, res.atkPercent!, res.finalAtk!)).toBe(3437055);
  });

  it('recognizes page 2 (debuff damages + pet atk + xeno sync rate) accurately', () => {
    const p2 = loadRgbaFixture('tests/fixtures/detailed-stats-p2-473x1024.rgba.gz', 473, 1024);
    const res = recognizeDetailedStatsFromPixels(p2);

    expect(res.page).toBe('page2');
    expect(res.poisoned).toBeCloseTo(665.19, 2);
    expect(res.weakened).toBeCloseTo(706.98, 2);
    expect(res.chilled).toBeCloseTo(778.18, 2);
    expect(res.laceration).toBeCloseTo(371.06, 2);
    expect(res.divineFire).toBe(100);
    expect(res.petAtk).toBe(8248932);
    expect(res.xenoSyncRate).toBe(240);
  });

  it('merges page 2 and page 1 regardless of upload order', () => {
    const p1 = loadRgbaFixture('tests/fixtures/detailed-stats-p1-473x1024.rgba.gz', 473, 1024);
    const p2 = loadRgbaFixture('tests/fixtures/detailed-stats-p2-473x1024.rgba.gz', 473, 1024);
    const merged = mergeDetailedStatsResults([
      recognizeDetailedStatsFromPixels(p2),
      recognizeDetailedStatsFromPixels(p1),
    ]);

    expect(merged.hasPage1).toBe(true);
    expect(merged.hasPage2).toBe(true);
    expect(merged.baseAtk).toBe(261171);
    expect(merged.atkPercent).toBe(575);
    expect(merged.finalAtk).toBe(1674150);
    expect(merged.computedTotalAtk).toBe(3437055);
    expect(merged.critRate).toBe(309);
    expect(merged.critDamage).toBeCloseTo(2033.44, 2);
    expect(merged.skillDamage).toBeCloseTo(2122.31, 2);
    expect(merged.poisoned).toBeCloseTo(665.19, 2);
    expect(merged.weakened).toBeCloseTo(706.98, 2);
    expect(merged.chilled).toBeCloseTo(778.18, 2);
    expect(merged.laceration).toBeCloseTo(371.06, 2);
    expect(merged.divineFire).toBe(100);
    expect(merged.petAtk).toBe(8248932);
    expect(merged.xenoSyncRate).toBe(240);
  });

  it('supports single page 1 merge cleanly', () => {
    const p1 = loadRgbaFixture('tests/fixtures/detailed-stats-p1-473x1024.rgba.gz', 473, 1024);
    const merged = mergeDetailedStatsResults([recognizeDetailedStatsFromPixels(p1)]);

    expect(merged.hasPage1).toBe(true);
    expect(merged.hasPage2).toBe(false);
    expect(merged.computedTotalAtk).toBe(3437055);
    expect(merged.poisoned).toBeUndefined();
  });

  it('rejects core-inventory modal screenshots and blank images with clear error', () => {
    const coreModal = loadRgbaFixture('tests/fixtures/core-stock-464x507.rgba.gz', 464, 507);
    expect(() => recognizeDetailedStatsFromPixels(coreModal)).toThrow();

    const blank = {
      width: 300,
      height: 600,
      data: new Uint8ClampedArray(300 * 600 * 4),
    };
    expect(() => recognizeDetailedStatsFromPixels(blank)).toThrow();
  });
});

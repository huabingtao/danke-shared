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
    expect(res.baseHp).toBe(776491);
    expect(res.atkPercent).toBe(575);
    expect(res.hpPercent).toBe(252);
    expect(res.finalAtk).toBe(1674150);
    expect(res.finalHp).toBe(6658500);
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

  it('recognizes new cropped HD page 1 & page 2 screenshots without top section header', () => {
    const p1 = loadRgbaFixture('tests/fixtures/detailed-stats-v2-p1-613x960.rgba.gz', 613, 960);
    const p2 = loadRgbaFixture('tests/fixtures/detailed-stats-v2-p2-606x960.rgba.gz', 606, 960);
    const r1 = recognizeDetailedStatsFromPixels(p1);
    const r2 = recognizeDetailedStatsFromPixels(p2);

    expect(r1.page).toBe('page1');
    expect(r1.baseAtk).toBe(261496);
    expect(r1.baseHp).toBe(852698);
    expect(r1.atkPercent).toBe(575);
    expect(r1.hpPercent).toBe(292);
    expect(r1.finalAtk).toBe(1681570);
    expect(r1.finalHp).toBe(6720180);
    expect(r1.critRate).toBe(309);
    expect(r1.critDamage).toBeCloseTo(2073.44, 2);
    expect(r1.skillDamage).toBeCloseTo(2192.31, 2);
    expect(r1.shieldDamage).toBeCloseTo(1068.62, 2);

    expect(r2.page).toBe('page2');
    expect(r2.poisoned).toBeCloseTo(700.19, 2);
    expect(r2.weakened).toBeCloseTo(706.98, 2);
    expect(r2.chilled).toBeCloseTo(818.18, 2);
    expect(r2.laceration).toBeCloseTo(371.06, 2);
    expect(r2.divineFire).toBe(100);
    expect(r2.moveSpeed).toBe(13);
    expect(r2.moveSpeedCap).toBe(16);
    expect(r2.petAtk).toBe(8272003);
    expect(r2.xenoSyncRate).toBe(240);
  });

  it('recognizes scrolled partial screenshot by left-side Chinese labels', () => {
    // 模拟小屏裁掉顶部几行（基础攻击/基础生命/攻击加成/生命加成），只剩最终攻击~护盾增伤
    const p1 = loadRgbaFixture('tests/fixtures/detailed-stats-v2-p1-613x960.rgba.gz', 613, 960);
    const croppedHeight = p1.height;
    const partialData = new Uint8ClampedArray(p1.data);
    // 遮盖前 4 行（y = 140..415）模拟往下滑动后顶部行不在画面中
    for (let y = 140; y <= 415; y++) {
      for (let x = 0; x < p1.width; x++) {
        const idx = (y * p1.width + x) * 4;
        partialData[idx] = 140;
        partialData[idx + 1] = 145;
        partialData[idx + 2] = 160;
      }
    }
    const res = recognizeDetailedStatsFromPixels({
      width: p1.width,
      height: croppedHeight,
      data: partialData,
    });

    expect(res.baseAtk).toBeUndefined();
    expect(res.atkPercent).toBeUndefined();
    expect(res.finalAtk).toBe(1681570);
    expect(res.critRate).toBe(309);
    expect(res.critDamage).toBeCloseTo(2073.44, 2);
    expect(res.skillDamage).toBeCloseTo(2192.31, 2);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  recognizeVehicleScreenshot,
  recognizeVehicleStatsScreenshot,
} from '../src/domains/damage-calc';

function loadRgbaGzFixture(name: string, width: number, height: number) {
  const filePath = path.join(__dirname, 'fixtures', name);
  const compressed = fs.readFileSync(filePath);
  const raw = zlib.gunzipSync(compressed);
  return {
    width,
    height,
    data: new Uint8ClampedArray(raw),
  };
}

describe('载具伤害面板截图离线识图 (5.4.1)', () => {
  it('真机图 1（末世战马 1★ 零件随机属性）自动分流与全字段 100% 精准识别', () => {
    const pixels = loadRgbaGzFixture('mount-stats-doomsteed-473x1024.rgba.gz', 473, 1024);
    const res = recognizeVehicleScreenshot(pixels);
    expect(res.kind).toBe('stats');
    if (res.kind !== 'stats') throw new Error('expected stats');

    expect(res.mountId).toBe('Doomsteed');
    expect(res.stars).toBe(1);
    expect(res.rows).toHaveLength(7);
    expect(res.stats).toEqual({
      skillDamage: 81,
      damageBoss: 14,
      laceration: 18,
      shieldDamage: 42,
      chilled: 108,
      poisoned: 81,
      weakened: 108,
    });
    expect(res.needsReview).toBe(false);
  });

  it('无棋盘且无伤害条的空白图抛出清晰错误', () => {
    const empty = {
      width: 473,
      height: 1024,
      data: new Uint8ClampedArray(473 * 1024 * 4),
    };
    expect(() => recognizeVehicleStatsScreenshot(empty)).toThrow('零件随机属性');
    expect(() => recognizeVehicleScreenshot(empty)).toThrow('载具棋盘');
  });
});

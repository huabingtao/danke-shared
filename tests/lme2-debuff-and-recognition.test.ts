import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  aggregateXenoPetStats,
  createDefaultXenoPetsState,
  createEmptyAccountProfile,
  createInitialDamageCalcState,
  evaluateLoadout,
  mergeLmeDebuffResults,
  recognizeLmeDebuffScreenshot,
  resolveCombatRuntime,
  type Pixels,
} from '../src/domains/damage-calc';

const PAGE1_PATH =
  '/mnt/c/Users/guagua/Pictures/弹壳/小程序测试截图/远征模式/微信图片_20261225113505_912_1440.jpg';
const PAGE2_PATH =
  '/mnt/c/Users/guagua/Pictures/弹壳/小程序测试截图/远征模式/微信图片_20261225113507_913_1440.jpg';

const EXPECTED_DEBUFFS = {
  critRate: -465,
  skillDamage: -1735,
  critDamage: -1285,
  shieldDamage: -910,
  vulnerability: -580,
  weakened: -515,
  damageDealt: -75,
  chilled: -755,
  poisoned: -350,
  laceration: -180,
  xenoResDamage: -60,
  damageBoss: -30,
};

async function decodeImage(filePath: string, width?: number): Promise<Pixels> {
  let pipeline = sharp(filePath);
  if (width) {
    pipeline = pipeline.resize({ width });
  }
  const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  };
}

describe('lme2 属性汇总截图离线识别', () => {
  const hasRealScreenshots = existsSync(PAGE1_PATH) && existsSync(PAGE2_PATH);

  it.skipIf(!hasRealScreenshots)('精确识别两张真实截图全部 12 项减益并跳过守护徽章', async () => {
    const [p1, p2] = await Promise.all([decodeImage(PAGE1_PATH), decodeImage(PAGE2_PATH)]);
    const r1 = recognizeLmeDebuffScreenshot(p1);
    const r2 = recognizeLmeDebuffScreenshot(p2);

    expect(r1.skippedHeaderRow).toBe(true);
    expect(r1.matchedCount).toBe(7);
    expect(r2.matchedCount).toBe(8);

    const merged = mergeLmeDebuffResults([r1, r2]);
    expect(merged.matchedCount).toBe(12);
    expect(merged.minConfidence).toBeGreaterThan(0.8);
    expect(merged.values).toEqual(EXPECTED_DEBUFFS);
  });

  it.skipIf(!hasRealScreenshots)('在 720px 与 1080px 缩放截图下依然精确识别 12 项减益', async () => {
    for (const targetWidth of [720, 1080]) {
      const [p1, p2] = await Promise.all([
        decodeImage(PAGE1_PATH, targetWidth),
        decodeImage(PAGE2_PATH, targetWidth),
      ]);
      const merged = mergeLmeDebuffResults([
        recognizeLmeDebuffScreenshot(p1),
        recognizeLmeDebuffScreenshot(p2),
      ]);
      expect(merged.matchedCount).toBe(12);
      expect(merged.values).toEqual(EXPECTED_DEBUFFS);
    }
  });
});

describe('lme2 减益保底钳位与 xenoResDamage 修复', () => {
  it('暴击率被减益压到 0% 以下时，追加暴击伤害对总伤害增幅严格为 0', () => {
    const initial = createInitialDamageCalcState();
    const baseProfile = {
      ...createEmptyAccountProfile(),
      lmeStatsOverrides: { critRate: -5000 },
    };
    const baseCtx = {
      ...initial.context,
      gameMode: 'lme2' as const,
      baseCritRate: 100,
      baseCritDamage: 200,
      accountProfile: baseProfile,
    };
    const plusCritDmgCtx = {
      ...baseCtx,
      baseCritDamage: 700,
    };

    const resBase = evaluateLoadout(initial.loadout, baseCtx);
    const resPlus = evaluateLoadout(initial.loadout, plusCritDmgCtx);
    expect(resBase.multiplier).toBeGreaterThan(0);
    expect(resPlus.multiplier).toBeCloseTo(resBase.multiplier, 8);
  });

  it('xenoResDamage 减益在 lme2 下正确压低 xenoResMultiplier 并保底钳位到 0', () => {
    const initial = createInitialDamageCalcState();
    const makeProfile = (gameMode: 'lme1' | 'lme2', xenoResDamageDebuff: number) => {
      const base = createEmptyAccountProfile();
      const pets = createDefaultXenoPetsState();
      pets.active.petId = 'Umbral Soul';
      pets.stars['Umbral Soul'] = 10;
      pets.active.skills = ['XenoResDmg', 'XenoResDmg', 'XenoResDmg', 'XenoResDmg'];
      return {
        ...base,
        meta: { ...base.meta, gameMode },
        xenoPets: pets,
        lmeStatsOverrides: { xenoResDamage: xenoResDamageDebuff },
      };
    };

    const ctx0 = {
      ...initial.context,
      gameMode: 'lme2' as const,
      accountProfile: makeProfile('lme2', 0),
    };
    const ctxNeg = {
      ...initial.context,
      gameMode: 'lme2' as const,
      accountProfile: makeProfile('lme2', -60),
    };
    const ctxLme1 = {
      ...initial.context,
      gameMode: 'lme1' as const,
      accountProfile: makeProfile('lme1', -60),
    };

    const rt0 = resolveCombatRuntime(ctx0);
    const rtNeg = resolveCombatRuntime(ctxNeg);
    const rtLme1 = resolveCombatRuntime(ctxLme1);

    const petNoDebuff = aggregateXenoPetStats(ctx0.accountProfile.xenoPets, {
      heroXenoResDamage: 0,
      externalSyncRate: 0,
      collectibleXenoResDuration: 0,
    });
    expect(petNoDebuff.xenoResMultiplier).toBeGreaterThan(0);
    expect(rt0.baseStaticStats.xenoResMultiplier ?? 0).toBeGreaterThan(0);
    // lme2 下 -60% 必须压低异宠共鸣乘区，且保底不小于 0
    expect(rtNeg.baseStaticStats.xenoResMultiplier ?? 0).toBeLessThan(
      rt0.baseStaticStats.xenoResMultiplier ?? 0,
    );
    expect(rtNeg.baseStaticStats.xenoResMultiplier ?? 0).toBeGreaterThanOrEqual(0);
    // lme1 下不受 lmeStatsOverrides.xenoResDamage 影响
    expect(rtLme1.baseStaticStats.xenoResMultiplier ?? 0).toBeCloseTo(
      rt0.baseStaticStats.xenoResMultiplier ?? 0,
      8,
    );
  });

  it('极端全套 12 项减益下评估结果有限且非负', () => {
    const initial = createInitialDamageCalcState();
    const ctx = {
      ...initial.context,
      gameMode: 'lme2' as const,
      accountProfile: {
        ...createEmptyAccountProfile(),
        lmeStatsOverrides: {
          ...EXPECTED_DEBUFFS,
          damageDealt: -999,
          damageBoss: -999,
        },
      },
    };
    const res = evaluateLoadout(initial.loadout, ctx);
    expect(Number.isFinite(res.multiplier)).toBe(true);
    expect(res.multiplier).toBeGreaterThanOrEqual(0);
  });
});

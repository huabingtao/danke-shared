import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  EXCLUDED_GEAR_IDS,
  GEAR_SLOT_ORDER,
  SLOT_GEAR_OPTIONS,
  WHITELISTED_GEARS,
  calcSlotCoreCost,
  createDefaultLoadout,
  evaluateLoadout,
} from '../src/domains/damage-calc';

describe('Phase 1: 9件装备白名单与伤害倍率计算内核 (Agent-Engine)', () => {
  it('严格仅包含白名单装备（含亡者之甲共10件），彻底剔除永恒衣服 (Eternal Suit) 与破坏鞋 (Voidwaker Treads)', () => {
    const allGearIds = Object.keys(WHITELISTED_GEARS);
    expect(allGearIds).toHaveLength(10);
    expect(allGearIds).toContain('Armor of Quietus');

    for (const excluded of EXCLUDED_GEAR_IDS) {
      expect(allGearIds).not.toContain(excluded);
    }

    expect(SLOT_GEAR_OPTIONS.Weapon).toEqual(['Twin Lance']);
    expect(SLOT_GEAR_OPTIONS.Armor).toEqual(['Evervoid Armor']);
    expect(SLOT_GEAR_OPTIONS.Boots).toEqual(['Glacial Warboots']);
    expect(SLOT_GEAR_OPTIONS.Necklace).toEqual(['Judgment Necklace', 'Voidwaker Emblem']);
    expect(SLOT_GEAR_OPTIONS.Gloves).toEqual(['Moonscar Bracer', 'Voidwaker Handguards']);
    expect(SLOT_GEAR_OPTIONS.Belt).toEqual(['Stardust Sash', 'Twisting Belt']);
  });

  it('正确计算单件 SS 与 S 装备的神器核心、神炼核心及材料核心消耗', () => {
    // 双绝枪 E1 V2 C2 X0 => 1 + 3 + 3 = 7 颗神器核心
    const twinCost = calcSlotCoreCost({
      gearId: 'Twin Lance',
      e: 1,
      v: 2,
      c: 2,
      x: 0,
    });
    expect(twinCost.cores).toBe(7);
    expect(twinCost.eCores).toBe(10);
    expect(twinCost.vCores).toBe(30);
    expect(twinCost.cCores).toBe(40);
    expect(twinCost.transmuteCores).toBe(0);

    // 破坏项链 AF3 => 0 颗神器核心，35 破坏核心材料
    const voidNeckCost = calcSlotCoreCost({
      gearId: 'Voidwaker Emblem',
      e: 0,
      v: 0,
      c: 0,
      x: 0,
      baseAf: 3,
    });
    expect(voidNeckCost.cores).toBe(0);
    expect(voidNeckCost.vCores).toBe(35);

    // 满神铸 E5 V5 C10 X6 => 19 + 19 + 45 = 83 颗神器核心，14 颗神炼核心
    const maxCost = calcSlotCoreCost({
      gearId: 'Twin Lance',
      e: 5,
      v: 5,
      c: 10,
      x: 6,
    });
    expect(maxCost.cores).toBe(83);
    expect(maxCost.transmuteCores).toBe(14);
  });

  it('综合伤害倍率随神铸、混沌星数与神炼等级单调递增', () => {
    const baseLoadout = createDefaultLoadout();
    const baseEval = evaluateLoadout(baseLoadout, DEFAULT_COMBAT_CONTEXT);
    expect(baseEval.multiplier).toBeGreaterThan(1);

    // 提升双绝枪至 E3 V2 C4
    const upgradedLoadout = {
      ...baseLoadout,
      Weapon: { ...baseLoadout.Weapon, e: 3, v: 2, c: 4 },
    };
    const upgradedEval = evaluateLoadout(upgradedLoadout, DEFAULT_COMBAT_CONTEXT);
    expect(upgradedEval.multiplier).toBeGreaterThan(baseEval.multiplier);
    expect(upgradedEval.totalChaosStars).toBe(baseEval.totalChaosStars + 2);
  });

  it('支持项链/手套/腰带在 SS 与 S 装备之间切换计算', () => {
    const ssLoadout = createDefaultLoadout();
    const sLoadout = {
      ...ssLoadout,
      Necklace: { ...ssLoadout.Necklace, gearId: 'Voidwaker Emblem' as const, baseAf: 3 },
      Gloves: { ...ssLoadout.Gloves, gearId: 'Voidwaker Handguards' as const, baseAf: 3 },
      Belt: { ...ssLoadout.Belt, gearId: 'Twisting Belt' as const, baseAf: 3 },
    };

    const sEval = evaluateLoadout(sLoadout, {
      ...DEFAULT_COMBAT_CONTEXT,
      baseCritRate: 60, // 低暴击下破坏项链提供 +40% 暴击率
    });
    expect(sEval.multiplier).toBeGreaterThan(1);
    expect(GEAR_SLOT_ORDER).toHaveLength(6);
  });

  it('直接调用引擎传入越界星级时，动态段与静态段统一按合法上限封顶', () => {
    const base = createDefaultLoadout();

    // x=20 应与 x=13 完全一致（不因神炼查表越界丢失加成）
    const x13 = evaluateLoadout({
      ...base,
      Armor: { ...base.Armor, e: 4, v: 4, x: 13 },
    });
    const x20 = evaluateLoadout({
      ...base,
      Armor: { ...base.Armor, e: 4, v: 4, x: 20 },
    });
    expect(x20.multiplier).toBeCloseTo(x13.multiplier, 10);

    // e=9, v=0, x=5 封顶后 e=5, e+v=5<8，不应误触发神炼
    const e5v0x5 = evaluateLoadout({
      ...base,
      Armor: { ...base.Armor, e: 5, v: 0, x: 5 },
    });
    const e9v0x5 = evaluateLoadout({
      ...base,
      Armor: { ...base.Armor, e: 9, v: 0, x: 5 },
    });
    expect(e9v0x5.multiplier).toBeCloseTo(e5v0x5.multiplier, 10);
    expect(e9v0x5.transmuteAssignments.Armor).toBeUndefined();
  });
});


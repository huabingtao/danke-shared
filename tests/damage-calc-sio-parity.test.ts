import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  SIO_TRANSMUTE_CONDITIONS,
  TRANSMUTE_CD_10,
  TRANSMUTE_CD_15,
  TRANSMUTE_EFFECT_10,
  TRANSMUTE_EFFECT_15,
  WHITELISTED_GEARS,
  buildSlotCandidates,
  createDefaultItemOptimizeMap,
  createDefaultLoadout,
  createEmptyAccountProfile,
  evaluateLoadout,
  runGearCoreOptimizer,
  type CombatContext,
  type LoadoutMap,
} from '../src/domains/damage-calc';
import { computeTransmuteSkillMask } from '../src/domains/damage-calc/optimizer/tech-fast-evaluator';

function makeBaseAllZeroLoadout(): LoadoutMap {
  return {
    Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Necklace: { slot: 'Necklace', gearId: 'Judgment Necklace', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
  };
}

describe('sio-tools 1:1 精确算法对齐验证', () => {
  it('月殇护手 E1/E3/E5/V4/C6/X8 无双重叠加，严格遵循静态+动态分离公式', () => {
    const loadout = makeBaseAllZeroLoadout();
    loadout.Gloves = { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 5, v: 4, c: 6, x: 8, baseAf: 0 };

    // 基础暴击率 180% (>170%)，确保所有暴击阶梯 100% 满额触发
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      baseCritRate: 180,
      baseCritDamage: 200,
      redCollectibleSetsActive: false,
      activeSkills: ['Laser Mode'],
    };

    const res = evaluateLoadout(loadout, ctx);
    // critRate: 180 (base) + 30 (Gloves baseStats) + 10 (V4 dynamic) + 20 (C6 dynamic) = 240
    expect(res.finalStats.critRate).toBeCloseTo(240, 6);
    // critDamage: 200 (base) + 30 (E1) + 100 (E5) + 20 (C4) + 60 (C6) + 40 (X4) + 120 (X8) = 570
    expect(res.finalStats.critDamage).toBeCloseTo(570, 6);
    // skillDamage: 60 (Twin Lance base) + 30 (Stardust Sash base) + 30 (Gloves E3) = 120
    expect(res.finalStats.skillDamage).toBeCloseTo(120, 6);
  });

  it('冰霜战靴 C6/C10/X8 精准累加 glacialBloodline，X9 累加 shieldDamage，且支持 X1~X13 神炼', () => {
    expect(WHITELISTED_GEARS['Glacial Warboots'].af.x).toBeDefined();
    expect(SIO_TRANSMUTE_CONDITIONS.Boots).toHaveLength(5);

    const loadout = makeBaseAllZeroLoadout();
    loadout.Boots = { slot: 'Boots', gearId: 'Glacial Warboots', e: 5, v: 5, c: 10, x: 9, baseAf: 0 };

    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      redCollectibleSetsActive: false,
      activeSkills: ['Molotov Mode'],
    };
    const res = evaluateLoadout(loadout, ctx);

    // n = 5 + 1 (E5) = 6
    // glacialBloodline = 60 (base) + 12 (E5) + 6 (C6 = n) + 6.6 (C10 = 1.1n) + 12 (X8 = 2n) = 96.6
    expect(res.finalStats.glacialBloodline).toBeCloseTo(96.6, 6);
    // shieldDamage = 10 (Gloves base) + 20 (E1) + 21 (E3) + 4 (E5) + 20 (C2) + 60 (X9 = 10n) = 135
    expect(res.finalStats.shieldDamage).toBeCloseTo(135, 6);
    // X=9 满足 X>=5 且激活 Molotov Mode (level 6, cd=10s, index=3)，damageTransmute = 3 * TRANSMUTE_CD_10
    expect(res.finalStats.damageTransmute).toBeCloseTo(3 * TRANSMUTE_CD_10, 6);
    expect(res.transmuteAssignments.Boots).toEqual({ effectIndex: 0, conditionIndex: 3 });
  });

  it('异星神炼 X5 (+3*CD) 与 X13 (+1*CD) 独立增伤及动态异常分配与 sio-tools 完全一致', () => {
    const loadout = makeBaseAllZeroLoadout();
    loadout.Weapon = { slot: 'Weapon', gearId: 'Twin Lance', e: 4, v: 4, c: 0, x: 5, baseAf: 0 };

    // 仅 X5 且未开无人机，触发默认 15s CD 条件 (cond 0)
    const resX5 = evaluateLoadout(loadout, {
      ...DEFAULT_COMBAT_CONTEXT,
      basePoisonedUptime: 1,
      baseChilledUptime: 0,
      baseWeakenedUptime: 0,
    });
    // Weapon X5 自身没有 chilledUptime，Boots baseStats 有 chilledUptime=1，两者均为 100% 时按 chilled -> poisoned 顺序择优
    expect(resX5.finalStats.damageTransmute).toBeCloseTo(3 * TRANSMUTE_CD_15, 6);
    expect(resX5.finalStats.chilled).toBeCloseTo(15 + TRANSMUTE_EFFECT_15, 6);

    // 升至 X13：解锁 level 10 条件 (cd=10s, index=4)，damageTransmute = (3 + 1) * TRANSMUTE_CD_10
    loadout.Weapon.x = 13;
    const resX13 = evaluateLoadout(loadout, DEFAULT_COMBAT_CONTEXT);
    expect(resX13.finalStats.damageTransmute).toBeCloseTo(4 * TRANSMUTE_CD_10, 6);
    expect(resX13.finalStats.chilled).toBeCloseTo(15 + TRANSMUTE_EFFECT_10, 6);
    expect(resX13.transmuteAssignments.Weapon).toEqual({ effectIndex: 0, conditionIndex: 4 });
  });

  it('双绝枪 CFP >= 48 里程碑无双重叠加，且正确加成 poisoned (+30) 而非 weakened', () => {
    const loadout = makeBaseAllZeroLoadout();
    // 5 件 C10 => 总混沌星 50 >= 48
    loadout.Weapon = { slot: 'Weapon', gearId: 'Twin Lance', e: 5, v: 5, c: 10, x: 0, baseAf: 0 };
    loadout.Armor = { slot: 'Armor', gearId: 'Evervoid Armor', e: 5, v: 5, c: 10, x: 0, baseAf: 0 };
    loadout.Necklace = { slot: 'Necklace', gearId: 'Judgment Necklace', e: 5, v: 5, c: 10, x: 0, baseAf: 0 };
    loadout.Belt = { slot: 'Belt', gearId: 'Stardust Sash', e: 5, v: 5, c: 10, x: 0, baseAf: 0 };
    loadout.Gloves = { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 5, v: 5, c: 10, x: 0, baseAf: 0 };

    const res48 = evaluateLoadout(loadout, { ...DEFAULT_COMBAT_CONTEXT, baseCritRate: 150 });
    // 降低腰带 3 星至总混沌 47 星（Stardust Sash C8/C10 不含 poisoned/weakened），精准隔离 CFP 48 里程碑
    const loadout47: LoadoutMap = {
      ...loadout,
      Belt: { ...loadout.Belt, c: 7 },
    };
    const res47 = evaluateLoadout(loadout47, { ...DEFAULT_COMBAT_CONTEXT, baseCritRate: 150 });

    expect(res48.totalChaosStars).toBe(50);
    expect(res47.totalChaosStars).toBe(47);
    // CFP 48 精确带来 +30 poisoned，weakened 差值应为 0
    expect((res48.finalStats.poisoned ?? 0) - (res47.finalStats.poisoned ?? 0)).toBeCloseTo(30, 6);
    expect((res48.finalStats.weakened ?? 0) - (res47.finalStats.weakened ?? 0)).toBeCloseTo(0, 6);
  });

  it('候选生成器完整覆盖 X=5 且支持冰霜战靴神炼', () => {
    const loadout = makeBaseAllZeroLoadout();
    const bootsCands = buildSlotCandidates('Boots', loadout.Boots, {
      relicCores: 30,
      transmuteCores: 10,
      eCores: 99999,
      vCores: 99999,
      cCores: 99999,
    });
    expect(bootsCands.some((c) => c.state.x === 5)).toBe(true);
    expect(bootsCands.some((c) => c.state.x === 2)).toBe(false); // Boots X2 无效果跳过
  });

  it('232 神器核心 / 44 神炼核心终局对比：sio-tools 方案（含双 X5 + 冰霜战靴 E5V5C10）显著优于旧方案并匹配神炼图标分配', () => {
    const ctxEndgame: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      baseCritRate: 150,
      baseCritDamage: 1200,
      baseSkillDamage: 900,
      baseShieldDamage: 400,
      baseVulnerability: 500,
      basePoisoned: 300,
      baseWeakened: 300,
      baseChilled: 300,
      basePoisonedUptime: 1,
      baseWeakenedUptime: 1,
      baseChilledUptime: 1,
      redCollectibleSetsActive: true,
      activeSkills: ['Drone Mode', 'Lightning Mode', 'Laser Mode', 'Drill Shot Mode', 'Molotov Mode'],
    };

    const sioBuild1: LoadoutMap = {
      Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 4, v: 4, c: 8, x: 5, baseAf: 0 },
      Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 4, v: 4, c: 6, x: 5, baseAf: 0 },
      Necklace: { slot: 'Necklace', gearId: 'Voidwaker Emblem', e: 0, v: 0, c: 3, stashChaos: true, x: 0, baseAf: 3 },
      Belt: { slot: 'Belt', gearId: 'Twisting Belt', e: 0, v: 0, c: 3, stashChaos: true, x: 0, baseAf: 3 },
      Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 4, v: 4, c: 6, x: 8, baseAf: 0 },
      Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 5, v: 5, c: 10, x: 0, baseAf: 0 },
    };

    const oldMiniappBuild2: LoadoutMap = {
      Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 4, v: 4, c: 8, x: 4, baseAf: 0 },
      Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 4, v: 4, c: 8, x: 4, baseAf: 0 },
      Necklace: { slot: 'Necklace', gearId: 'Voidwaker Emblem', e: 0, v: 0, c: 5, stashChaos: true, x: 0, baseAf: 3 },
      Belt: { slot: 'Belt', gearId: 'Twisting Belt', e: 0, v: 0, c: 4, stashChaos: true, x: 0, baseAf: 3 },
      Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 5, v: 4, c: 8, x: 9, baseAf: 0 },
      Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 3, v: 4, c: 6, x: 0, baseAf: 0 },
    };

    const e1 = evaluateLoadout(sioBuild1, ctxEndgame);
    const e2 = evaluateLoadout(oldMiniappBuild2, ctxEndgame);

    expect(e1.totalCores.cores).toBe(232);
    expect(e1.totalCores.transmuteCores).toBe(44);
    expect(e2.totalCores.cores).toBe(232);
    expect(e2.totalCores.transmuteCores).toBe(42);
    // sio-tools 方案显著优于旧小程序方案 (+10% 以上)
    expect(e1.multiplier).toBeGreaterThan(e2.multiplier * 1.1);
    // 神炼角标与截图 1 100% 一致：双绝枪(冰缓+破坏能量)、战衣(冰缓+护盾)、护手(冰缓+激光发射器)
    expect(e1.transmuteAssignments).toEqual({
      Weapon: { effectIndex: 0, conditionIndex: 0 },
      Armor: { effectIndex: 0, conditionIndex: 0 },
      Gloves: { effectIndex: 0, conditionIndex: 3 },
    });
  });

  it('精确 DFS 优化器在 10 颗神炼核心预算下能准确选中 X=5 而不是卡在 X=4', () => {
    const entries = createDefaultItemOptimizeMap();
    entries['Judgment Necklace']!.state = 'disabled';
    entries['Voidwaker Emblem']!.state = 'enabled';
    entries['Stardust Sash']!.state = 'disabled';
    entries['Twisting Belt']!.state = 'enabled';
    entries['Moonscar Bracer']!.state = 'disabled';
    entries['Voidwaker Handguards']!.state = 'enabled';
    entries['Evervoid Armor']!.max = { e: 0, v: 0, c: 0, x: 0, base: 0 };
    entries['Glacial Warboots']!.max = { e: 0, v: 0, c: 0, x: 0, base: 0 };

    const res = runGearCoreOptimizer({
      currentLoadout: createDefaultLoadout(),
      itemEntries: entries,
      budget: {
        relicCores: 22,
        transmuteCores: 10,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 3,
      generateCurve: false,
    });

    const best = res.topBuilds[0];
    expect(best).toBeDefined();
    expect(best.loadout.Weapon.x).toBe(5);
    expect(best.usedCores.transmuteCores).toBe(10);
  });

  it('第一期空外围 AccountProfile 保持零外围基线，且支持 externalBaseStats 无缝扩展与双模式切换', () => {
    const emptyProfile = createEmptyAccountProfile();
    const loadout = createDefaultLoadout();

    const mEmpty = evaluateLoadout(loadout, {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: emptyProfile,
    });
    const mDefault = evaluateLoadout(loadout, DEFAULT_COMBAT_CONTEXT);
    expect(mEmpty.multiplier).toBeCloseTo(mDefault.multiplier, 8);

    // 注入外围面板与 damage 模式后自动生效
    const boostedProfile = createEmptyAccountProfile();
    boostedProfile.settings.calcMode = 'damage';
    boostedProfile.externalBaseStats = {
      critRate: 100,
      critDamage: 300,
      resonanceMultiplier: 1200,
    };
    const mDamage = evaluateLoadout(loadout, {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: boostedProfile,
    });
    expect(mDamage.multiplier).toBeGreaterThan(mEmpty.multiplier * 100);
    expect(mDamage.multipliers.ssWeaponPath).toBeGreaterThan(1);
  });

  it('手动选中不可触发的神炼条件（如击杀小怪/未带技能）时不静默兜底，按未生效计 0', () => {
    const loadout = makeBaseAllZeroLoadout();
    loadout.Weapon = {
      slot: 'Weapon',
      gearId: 'Twin Lance',
      e: 4,
      v: 4,
      c: 0,
      x: 5,
      baseAf: 0,
      transmuteEffect: 0,
      transmuteCondition: 2, // 击杀100个敌人（bossUnavailable=true）
    };
    const resBoss = evaluateLoadout(loadout, DEFAULT_COMBAT_CONTEXT);
    expect(resBoss.transmuteAssignments.Weapon).toEqual({ effectIndex: -1, conditionIndex: -1 });
    expect(resBoss.finalStats.damageTransmute ?? 0).toBe(0);
    const baselineChilled = resBoss.finalStats.chilled ?? 0;

    // 选了需要力场技能的条件，但局内未携带力场
    loadout.Weapon.transmuteCondition = 1;
    const resNoSkill = evaluateLoadout(loadout, { ...DEFAULT_COMBAT_CONTEXT, activeSkills: [] });
    expect(resNoSkill.transmuteAssignments.Weapon).toEqual({ effectIndex: -1, conditionIndex: -1 });
    expect(resNoSkill.finalStats.chilled ?? 0).toBe(baselineChilled);

    // 携带了力场技能则正常生效
    const resWithSkill = evaluateLoadout(loadout, {
      ...DEFAULT_COMBAT_CONTEXT,
      activeSkills: ['Forcefield Mode'],
    });
    expect(resWithSkill.transmuteAssignments.Weapon).toEqual({ effectIndex: 0, conditionIndex: 1 });
    expect(resWithSkill.finalStats.chilled ?? 0).toBeCloseTo(baselineChilled + TRANSMUTE_EFFECT_15, 6);
    expect(resWithSkill.finalStats.damageTransmute ?? 0).toBeCloseTo(3 * TRANSMUTE_CD_15, 6);

    // 项链 Lv.2「拾取10个经验豆」：远征（lme）不生效，回响（ee）正常生效
    const neckLoadout = makeBaseAllZeroLoadout();
    neckLoadout.Necklace = {
      slot: 'Necklace',
      gearId: 'Judgment Necklace',
      e: 4,
      v: 4,
      c: 0,
      x: 5,
      baseAf: 0,
      transmuteEffect: 0,
      transmuteCondition: 2,
    };
    const resNeckLme = evaluateLoadout(neckLoadout, { ...DEFAULT_COMBAT_CONTEXT, gameMode: 'lme' });
    expect(resNeckLme.transmuteAssignments.Necklace).toEqual({ effectIndex: -1, conditionIndex: -1 });
    expect(resNeckLme.finalStats.damageTransmute ?? 0).toBe(0);

    const resNeckEe = evaluateLoadout(neckLoadout, { ...DEFAULT_COMBAT_CONTEXT, gameMode: 'ee' });
    expect(resNeckEe.transmuteAssignments.Necklace).toEqual({ effectIndex: 0, conditionIndex: 2 });
    expect(resNeckEe.finalStats.damageTransmute ?? 0).toBeCloseTo(3 * TRANSMUTE_CD_15, 6);
  });

  it('配件优化器神炼技能掩码完整覆盖新增的 5 个 1 级技能条件', () => {
    const mask = computeTransmuteSkillMask([
      'Forcefield Mode',
      'Boomerang Mode',
      'Soccer Mode',
      'Rocket Mode',
      'Brick Mode',
    ]);
    expect(mask & 128).toBeTruthy();
    expect(mask & 256).toBeTruthy();
    expect(mask & 512).toBeTruthy();
    expect(mask & 1024).toBeTruthy();
    expect(mask & 2048).toBeTruthy();
  });
});

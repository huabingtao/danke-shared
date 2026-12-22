import { describe, expect, it } from 'vitest';
import {
  buildCombatContextWithTechs,
  buildSlotCandidates,
  createDefaultItemOptimizeMap,
  createDefaultLoadout,
  createInitialDamageCalcState,
  evaluateLoadout,
  runGearCoreOptimizer,
  runGearCoreOptimizerAsync,
} from '../src/domains/damage-calc';

describe('Phase 2: 6部位装备核心合理优化分配算法与收益曲线 (Agent-Optimizer)', () => {
  it('在给定 30 颗神器核心预算下，搜索出高于初始配装的 Top-5 方案且绝不超支预算', () => {
    const currentLoadout = createDefaultLoadout(); // 初始共消耗 29 颗核心但未优化分配
    const res = runGearCoreOptimizer({
      currentLoadout,
      budget: {
        relicCores: 35,
        transmuteCores: 0,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 5,
      generateCurve: true,
      curveMaxCores: 40,
    });

    expect(res.topBuilds.length).toBeGreaterThan(0);
    const best = res.topBuilds[0];
    expect(best.usedCores.relicCores).toBeLessThanOrEqual(35);
    expect(best.multiplier).toBeGreaterThan(res.baseline.multiplier);
    expect(best.gainPercent).toBeGreaterThan(0);
    expect(best.diffs).toHaveLength(6);

    // 验证收益曲线单调非递减
    expect(res.curve.length).toBeGreaterThan(30);
    for (let i = 1; i < res.curve.length; i++) {
      expect(res.curve[i].multiplier).toBeGreaterThanOrEqual(res.curve[i - 1].multiplier);
    }
  });

  it('支持项链/手套/腰带开启 SS 与 S 装备自动对比，在低核心预算下优选省核 S 装备', () => {
    const currentLoadout = createDefaultLoadout();
    const res = runGearCoreOptimizer({
      currentLoadout,
      budget: {
        relicCores: 15,
        transmuteCores: 0,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      slotRules: {
        Necklace: { allowAutoCompareS: true },
        Gloves: { allowAutoCompareS: true },
        Belt: { allowAutoCompareS: true },
      },
      topN: 3,
      generateCurve: false,
    });

    expect(res.topBuilds.length).toBeGreaterThan(0);
    const best = res.topBuilds[0];
    expect(best.usedCores.relicCores).toBeLessThanOrEqual(15);
    expect(best.multiplier).toBeGreaterThan(0);
  });

  it(
    '在满足 E+V>=8 且提供神炼核心预算时，自动分配异星神炼 (XT) 核心',
    { timeout: 35000 },
    () => {
      const currentLoadout = createDefaultLoadout();
      const res = runGearCoreOptimizer({
        currentLoadout,
        budget: {
          relicCores: 65,
          transmuteCores: 10,
          eCores: 99999,
          vCores: 99999,
          cCores: 99999,
        },
        topN: 3,
        generateCurve: false,
      });

      const best = res.topBuilds[0];
      expect(best.usedCores.relicCores).toBeLessThanOrEqual(65);
      expect(best.usedCores.transmuteCores).toBeLessThanOrEqual(10);
      expect(best.usedCores.transmuteCores).toBeGreaterThan(0);
    }
  );

  it('runGearCoreOptimizerAsync 与同步版本在含 Armor of Quietus 与 stash 场景下输出完全一致', async () => {
    const currentLoadout = createDefaultLoadout();
    const itemEntries = createDefaultItemOptimizeMap([
      'Twin Lance',
      'Evervoid Armor',
      'Armor of Quietus',
      'Judgment Necklace',
      'Voidwaker Emblem',
      'Stardust Sash',
      'Twisting Belt',
      'Moonscar Bracer',
      'Voidwaker Handguards',
      'Glacial Warboots',
    ]);
    itemEntries['Evervoid Armor']!.state = 'stash';
    itemEntries['Armor of Quietus']!.state = 'enabled';
    itemEntries['Judgment Necklace']!.state = 'stash';
    itemEntries['Voidwaker Emblem']!.state = 'enabled';

    const req = {
      currentLoadout,
      itemEntries,
      budget: {
        relicCores: 24,
        transmuteCores: 4,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 3,
      generateCurve: false,
    };

    const syncRes = runGearCoreOptimizer(req);
    const asyncRes = await runGearCoreOptimizerAsync(req, { chunkMs: 1 });

    expect(asyncRes).not.toBeNull();
    expect(asyncRes!.stats.evaluatedStates).toBe(syncRes.stats.evaluatedStates);
    expect(asyncRes!.topBuilds).toHaveLength(syncRes.topBuilds.length);
    expect(asyncRes!.topBuilds[0]?.loadout).toEqual(syncRes.topBuilds[0]?.loadout);
    expect(asyncRes!.topBuilds[0]?.multiplier).toBe(syncRes.topBuilds[0]?.multiplier);
    expect(asyncRes!.topBuilds[0]?.usedCores).toEqual(syncRes.topBuilds[0]?.usedCores);
  });

  it('runGearCoreOptimizerAsync 在 isCancelled 返回 true 时立即中止并返回 null', async () => {
    const currentLoadout = createDefaultLoadout();
    const cancelledRes = await runGearCoreOptimizerAsync(
      {
        currentLoadout,
        budget: {
          relicCores: 35,
          transmuteCores: 4,
          eCores: 99999,
          vCores: 99999,
          cCores: 99999,
        },
        topN: 1,
        generateCurve: false,
      },
      { isCancelled: () => true, chunkMs: 1 }
    );
    expect(cancelledRes).toBeNull();
  });

  it('runGearCoreOptimizerAsync 支持 isPaused 暂停与恢复且结果与同步版本完全一致', async () => {
    const currentLoadout = createDefaultLoadout();
    let paused = true;
    setTimeout(() => {
      paused = false;
    }, 60);

    const req = {
      currentLoadout,
      budget: {
        relicCores: 15,
        transmuteCores: 0,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 2,
      generateCurve: false,
    };

    const syncRes = runGearCoreOptimizer(req);
    const resumedRes = await runGearCoreOptimizerAsync(req, {
      chunkMs: 2,
      isPaused: () => paused,
    });
    expect(resumedRes).not.toBeNull();
    expect(resumedRes!.topBuilds[0]?.multiplier).toBe(syncRes.topBuilds[0]?.multiplier);
    expect(resumedRes!.stats.evaluatedStates).toBe(syncRes.stats.evaluatedStates);
  });

  it('在极大核心预算（如 99999999）下安全收束 DP 数组长度且不发生 OOM', async () => {
    const currentLoadout = createDefaultLoadout();
    const res = await runGearCoreOptimizerAsync(
      {
        currentLoadout,
        budget: {
          relicCores: 99999999,
          transmuteCores: 99999999,
          eCores: 99999,
          vCores: 99999,
          cCores: 99999,
        },
        topN: 1,
        generateCurve: false,
      },
      { chunkMs: Number.NaN }
    );
    expect(res).not.toBeNull();
    expect(res!.topBuilds.length).toBeGreaterThan(0);
    expect(res!.topBuilds[0].usedCores.relicCores).toBeLessThanOrEqual(500);
    expect(res!.topBuilds[0].remainingCores.relicCores).toBe(
      99999999 - res!.topBuilds[0].usedCores.relicCores
    );
  });

  it('精确分支定界求解器 (Exact BnB) 与穷举 DFS 在含背包与神炼预算下求得完全一致的全局最优解', () => {
    for (const mode of ['lme1', 'lme2'] as const) {
      const st = createInitialDamageCalcState();
      st.context.gameMode = mode;
      if (mode === 'lme2') {
        st.context.lmeStatsOverrides = { shieldDamage: -700, chilled: -500 };
        st.skills['Laser Mode'] = false;
      }
      const ctx = buildCombatContextWithTechs(st);
      const itemEntries = createDefaultItemOptimizeMap();
      itemEntries['Judgment Necklace']!.state = 'stash';
      itemEntries['Stardust Sash']!.state = 'stash';
      for (const id of ['Voidwaker Emblem', 'Twisting Belt', 'Voidwaker Handguards'] as const) {
        if (itemEntries[id]) itemEntries[id]!.min.base = 3;
      }

      const commonReq = {
        currentLoadout: st.loadout,
        budget: {
          relicCores: 48,
          transmuteCores: 4,
          eCores: 0,
          vCores: 0,
          cCores: 0,
        },
        context: ctx,
        itemEntries,
        topN: 3,
      };
      // generateCurve=false 走 Exact BnB，generateCurve=true 走穷举 DFS
      const bnbRes = runGearCoreOptimizer({ ...commonReq, generateCurve: false });
      const dfsRes = runGearCoreOptimizer({ ...commonReq, generateCurve: true, curveMaxCores: 48 });

      expect(bnbRes.topBuilds.length).toBeGreaterThan(0);
      expect(dfsRes.topBuilds.length).toBeGreaterThan(0);
      expect(bnbRes.topBuilds[0].multiplier).toBeCloseTo(dfsRes.topBuilds[0].multiplier, 4);
      expect(bnbRes.topBuilds[0].usedCores.relicCores).toBe(dfsRes.topBuilds[0].usedCores.relicCores);
      expect(bnbRes.topBuilds[0].usedCores.transmuteCores).toBe(
        dfsRes.topBuilds[0].usedCores.transmuteCores
      );
    }
  });

  it(
    '244 神器核 / 55 神炼核高预算下全局最优解严格起始配装无关，且同步与异步输出一致',
    { timeout: 15000 },
    async () => {
      const st = createInitialDamageCalcState();
      const ctx = buildCombatContextWithTechs(st);
      const itemEntries = createDefaultItemOptimizeMap();
      itemEntries['Judgment Necklace']!.state = 'stash';
      itemEntries['Stardust Sash']!.state = 'stash';
      for (const id of ['Voidwaker Emblem', 'Twisting Belt', 'Voidwaker Handguards'] as const) {
        if (itemEntries[id]) itemEntries[id]!.min.base = 3;
      }

      const altStart = {
        Weapon: { slot: 'Weapon' as const, gearId: 'Twin Lance' as const, e: 5, v: 4, c: 8, x: 1, baseAf: 0 },
        Armor: { slot: 'Armor' as const, gearId: 'Evervoid Armor' as const, e: 4, v: 4, c: 8, x: 5, baseAf: 0 },
        Necklace: { slot: 'Necklace' as const, gearId: 'Voidwaker Emblem' as const, e: 0, v: 0, c: 2, x: 0, baseAf: 3, stashChaos: true },
        Belt: { slot: 'Belt' as const, gearId: 'Twisting Belt' as const, e: 0, v: 0, c: 2, x: 0, baseAf: 3, stashChaos: true },
        Gloves: { slot: 'Gloves' as const, gearId: 'Moonscar Bracer' as const, e: 5, v: 4, c: 8, x: 11, baseAf: 0 },
        Boots: { slot: 'Boots' as const, gearId: 'Glacial Warboots' as const, e: 5, v: 4, c: 8, x: 0, baseAf: 0 },
      };

      const rFromInit = runGearCoreOptimizer({
        currentLoadout: st.loadout,
        budget: { relicCores: 244, transmuteCores: 55, eCores: 0, vCores: 0, cCores: 0 },
        context: ctx,
        itemEntries,
        topN: 5,
      });
      const rFromAlt = runGearCoreOptimizer({
        currentLoadout: altStart,
        budget: { relicCores: 244, transmuteCores: 55, eCores: 0, vCores: 0, cCores: 0 },
        context: ctx,
        itemEntries,
        topN: 5,
      });
      const rAsync = await runGearCoreOptimizerAsync({
        currentLoadout: st.loadout,
        budget: { relicCores: 244, transmuteCores: 55, eCores: 0, vCores: 0, cCores: 0 },
        context: ctx,
        itemEntries,
        topN: 5,
      });

      expect(rFromInit.topBuilds[0].multiplier).toBeCloseTo(rFromAlt.topBuilds[0].multiplier, 4);
      expect(rAsync).not.toBeNull();
      expect(rAsync!.topBuilds[0].multiplier).toBe(rFromInit.topBuilds[0].multiplier);
      expect(rAsync!.topBuilds[0].loadout).toEqual(rFromInit.topBuilds[0].loadout);
    }
  );

  it(
    '244 神器核 / 55 神炼核在 lme2 重度护盾减益且未开激光模式下精确搜出月殇护手 X11 全局最优解',
    { timeout: 15000 },
    () => {
      const st = createInitialDamageCalcState();
      st.context.gameMode = 'lme2';
      st.context.lmeStatsOverrides = {
        shieldDamage: -900,
        chilled: -800,
        poisoned: -500,
        weakened: -500,
      };
      st.skills['Laser Mode'] = false;
      const ctx = buildCombatContextWithTechs(st);
      const itemEntries = createDefaultItemOptimizeMap();
      itemEntries['Judgment Necklace']!.state = 'stash';
      itemEntries['Stardust Sash']!.state = 'stash';
      for (const id of ['Voidwaker Emblem', 'Twisting Belt', 'Voidwaker Handguards'] as const) {
        if (itemEntries[id]) itemEntries[id]!.min.base = 3;
      }

      const oldPlan = {
        Weapon: { slot: 'Weapon' as const, gearId: 'Twin Lance' as const, e: 4, v: 4, c: 8, x: 6, baseAf: 0 },
        Armor: { slot: 'Armor' as const, gearId: 'Evervoid Armor' as const, e: 4, v: 4, c: 8, x: 5, baseAf: 0 },
        Necklace: { slot: 'Necklace' as const, gearId: 'Voidwaker Emblem' as const, e: 0, v: 0, c: 4, x: 0, baseAf: 3, stashChaos: true },
        Belt: { slot: 'Belt' as const, gearId: 'Twisting Belt' as const, e: 0, v: 0, c: 4, x: 0, baseAf: 3, stashChaos: true },
        Gloves: { slot: 'Gloves' as const, gearId: 'Moonscar Bracer' as const, e: 5, v: 4, c: 7, x: 9, baseAf: 0 },
        Boots: { slot: 'Boots' as const, gearId: 'Glacial Warboots' as const, e: 5, v: 4, c: 8, x: 1, baseAf: 0 },
      };
      const refX11Plan = {
        Weapon: { slot: 'Weapon' as const, gearId: 'Twin Lance' as const, e: 5, v: 4, c: 8, x: 1, baseAf: 0 },
        Armor: { slot: 'Armor' as const, gearId: 'Evervoid Armor' as const, e: 4, v: 4, c: 8, x: 5, baseAf: 0 },
        Necklace: { slot: 'Necklace' as const, gearId: 'Voidwaker Emblem' as const, e: 0, v: 0, c: 2, x: 0, baseAf: 3, stashChaos: true },
        Belt: { slot: 'Belt' as const, gearId: 'Twisting Belt' as const, e: 0, v: 0, c: 2, x: 0, baseAf: 3, stashChaos: true },
        Gloves: { slot: 'Gloves' as const, gearId: 'Moonscar Bracer' as const, e: 5, v: 4, c: 8, x: 11, baseAf: 0 },
        Boots: { slot: 'Boots' as const, gearId: 'Glacial Warboots' as const, e: 5, v: 4, c: 8, x: 0, baseAf: 0 },
      };

      const oldEval = evaluateLoadout(oldPlan, ctx);
      const refEval = evaluateLoadout(refX11Plan, ctx);
      const optRes = runGearCoreOptimizer({
        currentLoadout: st.loadout,
        budget: { relicCores: 244, transmuteCores: 55, eCores: 0, vCores: 0, cCores: 0 },
        context: ctx,
        itemEntries,
        topN: 5,
      });

      expect(optRes.topBuilds[0].multiplier).toBeGreaterThanOrEqual(refEval.multiplier);
      expect(optRes.topBuilds[0].multiplier).toBeGreaterThan(oldEval.multiplier);
      expect(optRes.topBuilds[0].loadout.Gloves.x).toBeGreaterThanOrEqual(11);
    }
  );

  it('勾选使用同部位 SS 装备 (enabled) 时，若 S 装也启用，同样允许生成穿 S 装 + SS 放背包的混沌候选 (对齐 sio-tools)', () => {
    const st = createInitialDamageCalcState();
    const ctx = buildCombatContextWithTechs(st);
    const budget = { relicCores: 200, transmuteCores: 50, eCores: 99999, vCores: 99999, cCores: 99999 };

    // 1) 腰带/项链/手套均设为 enabled，应同时包含 SS 直穿与 S+SS放背包(stashChaos)候选
    const entriesEnabled = createDefaultItemOptimizeMap();
    entriesEnabled['Stardust Sash']!.state = 'enabled';
    entriesEnabled['Stardust Sash']!.min.c = 2;
    entriesEnabled['Stardust Sash']!.max.c = 6;
    entriesEnabled['Judgment Necklace']!.state = 'enabled';
    entriesEnabled['Judgment Necklace']!.max.c = 4;
    entriesEnabled['Moonscar Bracer']!.state = 'enabled';
    entriesEnabled['Moonscar Bracer']!.max.c = 4;

    const beltCands = buildSlotCandidates('Belt', st.loadout.Belt, budget, ctx, undefined, entriesEnabled);
    const neckCands = buildSlotCandidates('Necklace', st.loadout.Necklace, budget, ctx, undefined, entriesEnabled);
    const glovesCands = buildSlotCandidates('Gloves', st.loadout.Gloves, budget, ctx, undefined, entriesEnabled);

    expect(beltCands.some((c) => c.state.gearId === 'Stardust Sash')).toBe(true);
    expect(
      beltCands.some(
        (c) => c.state.gearId === 'Twisting Belt' && c.state.stashChaos && c.state.c >= 2 && c.state.c <= 6,
      ),
    ).toBe(true);
    expect(
      neckCands.some(
        (c) => c.state.gearId === 'Voidwaker Emblem' && c.state.stashChaos && c.state.c > 0 && c.state.c <= 4,
      ),
    ).toBe(true);
    expect(
      glovesCands.some(
        (c) => c.state.gearId === 'Voidwaker Handguards' && c.state.stashChaos && c.state.c > 0 && c.state.c <= 4,
      ),
    ).toBe(true);

    // 2) 若将 SS 腰带设为 disabled，则既不穿 SS 也不生成 stashChaos 候选
    const entriesDisabled = createDefaultItemOptimizeMap();
    entriesDisabled['Stardust Sash']!.state = 'disabled';
    const beltDisabledCands = buildSlotCandidates(
      'Belt',
      st.loadout.Belt,
      budget,
      ctx,
      undefined,
      entriesDisabled,
    );
    expect(beltDisabledCands.some((c) => c.state.gearId === 'Stardust Sash')).toBe(false);
    expect(beltDisabledCands.some((c) => c.state.stashChaos)).toBe(false);
  });

  it('开启 strictZeroMaterialLimits 时，0 严格限制对应材料消耗为 0，正整数严格封顶', () => {
    const st = createInitialDamageCalcState();
    const ctx = buildCombatContextWithTechs(st);
    const itemEntries = createDefaultItemOptimizeMap();

    // 永恒核心严格为 0，破坏核心上限 30，混乱核心严格为 0
    const resZeroE = runGearCoreOptimizer({
      currentLoadout: st.loadout,
      budget: {
        relicCores: 40,
        transmuteCores: 5,
        eCores: 0,
        vCores: 30,
        cCores: 0,
        strictZeroMaterialLimits: true,
      },
      context: ctx,
      itemEntries,
      topN: 5,
    });

    expect(resZeroE.topBuilds.length).toBeGreaterThan(0);
    for (const build of resZeroE.topBuilds) {
      expect(build.usedCores.eCores).toBe(0);
      expect(build.usedCores.vCores).toBeLessThanOrEqual(30);
      expect(build.usedCores.cCores).toBe(0);
    }
  });
});


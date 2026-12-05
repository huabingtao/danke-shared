import { describe, expect, it } from 'vitest';
import {
  createDefaultItemOptimizeMap,
  createDefaultLoadout,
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
});


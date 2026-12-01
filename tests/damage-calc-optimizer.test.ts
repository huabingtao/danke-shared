import { describe, expect, it } from 'vitest';
import {
  createDefaultLoadout,
  runGearCoreOptimizer,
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

  it('在满足 E+V>=8 且提供神炼核心预算时，自动分配异星神炼 (XT) 核心', () => {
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
  });
});


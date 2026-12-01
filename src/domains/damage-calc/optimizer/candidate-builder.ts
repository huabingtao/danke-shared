/**
 * 《弹壳特攻队》装备核心优化器 - 6部位候选状态生成器 (复刻模块 41065 ep & 页面预过滤器 sh)
 */

import {
  CUMULATIVE_TRANSMUTE_CORES,
  CUMULATIVE_TRANSMUTE_MATERIAL_CORES,
  GEAR_SLOT_ORDER,
  SLOT_GEAR_OPTIONS,
  SS_PARETO_CANDIDATES,
  WHITELISTED_GEARS,
  calcSlotCoreCost,
  type GearSlotType,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import {
  DEFAULT_COMBAT_CONTEXT,
  computeSlotStaticStats,
  type CombatContext,
  type GearSlotState,
  type LoadoutMap,
} from '../engine/multiplier';
import { packStatMap, type PackedStatPairs } from '../engine/stat-vector';

export interface CompiledSlotCandidate {
  state: GearSlotState;
  isSS: boolean;
  cores: number;
  eCores: number;
  vCores: number;
  cCores: number;
  transmuteCores: number;
  packedStats: PackedStatPairs;
}

export interface ResourceBudget {
  /** 最小使用神器核心数 (默认 0) */
  minRelicCores?: number;
  /** 可用神器核心总数 (Relic Cores) */
  relicCores: number;
  /** 最小使用神炼核心数 (默认 0) */
  minTransmuteCores?: number;
  /** 可用神炼核心总数 (Transmute Cores) */
  transmuteCores: number;
  /** 可用永恒核心材料上限 (默认不限 99999) */
  eCores: number;
  /** 可用破坏核心材料上限 (默认不限 99999) */
  vCores: number;
  /** 可用混乱核心材料上限 (默认不限 99999) */
  cCores: number;
  /** 神炼核心兑换模式: none | buy (1神器=3神炼) | sell (3神炼=1神器) */
  exchangeMode?: 'none' | 'buy' | 'sell';
}

export type ItemOptimizeState = 'enabled' | 'stash' | 'disabled';

export interface ItemStarBounds {
  e: number;
  v: number;
  c: number;
  x: number;
  base: number;
}

export interface ItemOptimizeEntry {
  state: ItemOptimizeState;
  min: ItemStarBounds;
  max: ItemStarBounds;
}

export type ItemOptimizeMap = Partial<Record<WhitelistedGearId, ItemOptimizeEntry>>;

export interface SlotOptimizationRule {
  /** 是否允许优化器自动对比该部位的 SS 与 S 装备 (仅对项链/手套/腰带有效) */
  allowAutoCompareS?: boolean;
  /** 该部位最低永恒神铸等级约束 */
  minE?: number;
  /** 该部位最低破坏神铸等级约束 */
  minV?: number;
  /** 该部位最低混乱融合等级约束 */
  minC?: number;
}

export type SlotRuleMap = Partial<Record<GearSlotType, SlotOptimizationRule>>;

/**
 * 异星神炼 (x) 候选档位 (0..13)
 */
const TRANSMUTE_KEY_STEPS = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13] as const;

/**
 * 计算在背包 (stash) 中凑出 c 星混沌融合所需的最低 E/V 星级及核心开销
 */
function calcStashChaosCost(cLv: number): {
  e: number;
  v: number;
  cores: number;
  eCores: number;
  vCores: number;
  cCores: number;
} {
  if (cLv <= 0) {
    return { e: 0, v: 0, cores: 0, eCores: 0, vCores: 0, cCores: 0 };
  }
  const reqSum = Math.max(3, cLv);
  const e = Math.ceil(reqSum / 2);
  const v = Math.floor(reqSum / 2);
  const eRelic = [0, 1, 3, 6, 11, 19][e] ?? 0;
  const vRelic = [0, 1, 3, 6, 11, 19][v] ?? 0;
  const cRelic = [0, 1, 3, 6, 9, 13, 17, 23, 29, 37, 45][cLv] ?? 0;
  const eMat = [0, 10, 30, 70, 130, 210][e] ?? 0;
  const vMat = [0, 10, 30, 70, 130, 210][v] ?? 0;
  const cMat = [0, 20, 50, 90, 140, 200, 270, 350, 440, 540, 660][cLv] ?? 0;
  return {
    e,
    v,
    cores: eRelic + vRelic + cRelic,
    eCores: eMat,
    vCores: vMat,
    cCores: cMat,
  };
}

/**
 * 为指定部位生成按 cores 升序排列的候选状态列表
 */
export function buildSlotCandidates(
  slot: GearSlotType,
  currentSlotState: GearSlotState,
  budget: ResourceBudget,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  rule?: SlotOptimizationRule,
  itemEntries?: ItemOptimizeMap
): CompiledSlotCandidate[] {
  const candidates: CompiledSlotCandidate[] = [];
  const allowedGears = SLOT_GEAR_OPTIONS[slot];

  // 决定参与搜索的装备 ID 列表
  let gearIdsToTest: WhitelistedGearId[] = [];
  if (itemEntries) {
    for (const gid of allowedGears) {
      const entry = itemEntries[gid];
      if (!entry || entry.state === 'enabled') {
        gearIdsToTest.push(gid);
      }
    }
    if (gearIdsToTest.length === 0) {
      gearIdsToTest.push(currentSlotState.gearId);
    }
  } else {
    gearIdsToTest = [currentSlotState.gearId];
    if (rule?.allowAutoCompareS && allowedGears.length > 1) {
      for (const gid of allowedGears) {
        if (!gearIdsToTest.includes(gid)) {
          gearIdsToTest.push(gid);
        }
      }
    }
  }

  // 检查同部位 SS 装备是否处于 stash 或 enabled (当穿戴 S 装备时可在背包提供混沌星级)
  const ssGearId = allowedGears.find((gid) => WHITELISTED_GEARS[gid]?.rarity === 'SS');
  const ssEntry = ssGearId && itemEntries ? itemEntries[ssGearId] : undefined;

  for (const gearId of gearIdsToTest) {
    const gear = WHITELISTED_GEARS[gearId];
    if (!gear) continue;
    const entry = itemEntries?.[gearId];

    if (gear.rarity === 'S') {
      const minBase = entry ? Math.max(0, Math.min(3, entry.min.base)) : (currentSlotState.gearId === gearId ? currentSlotState.baseAf : 3);
      const maxBase = entry ? Math.max(minBase, Math.min(3, entry.max.base)) : minBase;
      const baseSteps = minBase === maxBase ? [maxBase] : [minBase, maxBase];

      // 如果同部位 SS 装备被设为 stash，允许在穿戴 S 装备的同时由背包 SS 提供 C 星级
      const stashCMin = ssEntry?.state === 'stash' ? Math.max(0, ssEntry.min.c) : 0;
      const stashCMax = ssEntry?.state === 'stash' ? Math.max(stashCMin, ssEntry.max.c) : 0;

      for (const baseAf of baseSteps) {
        for (let stashC = stashCMin; stashC <= stashCMax; stashC++) {
          const stashCost = calcStashChaosCost(stashC);
          if (stashCost.cores > budget.relicCores) continue;

          const state: GearSlotState = {
            slot,
            gearId,
            e: 0,
            v: 0,
            c: stashC,
            x: 0,
            baseAf,
          };
          const sCost = calcSlotCoreCost(state);
          const totalECores = sCost.eCores + stashCost.eCores;
          const totalVCores = sCost.vCores + stashCost.vCores;
          const totalCCores = sCost.cCores + stashCost.cCores;

          if (
            totalECores <= budget.eCores &&
            totalVCores <= budget.vCores &&
            totalCCores <= budget.cCores
          ) {
            const staticStats = computeSlotStaticStats(state, ctx);
            candidates.push({
              state,
              isSS: stashC > 0, // 若 stashC > 0，计入混沌总星数
              cores: stashCost.cores,
              eCores: totalECores,
              vCores: totalVCores,
              cCores: totalCCores,
              transmuteCores: 0,
              packedStats: packStatMap(staticStats),
            });
          }
        }
      }
      continue;
    }

    const minE = entry ? entry.min.e : (rule?.minE ?? 0);
    const maxE = entry ? entry.max.e : 5;
    const minV = entry ? entry.min.v : (rule?.minV ?? 0);
    const maxV = entry ? entry.max.v : 5;
    const minC = entry ? entry.min.c : (rule?.minC ?? 0);
    const maxC = entry ? entry.max.c : (gear.af.c ? 10 : 0);
    const minX = entry ? entry.min.x : 0;
    const maxX = entry ? entry.max.x : 13;

    // 优先使用帕累托最优候选阶梯；仅当用户设置了严苛区间导致无匹配项时补充边界点
    const stepList = SS_PARETO_CANDIDATES.filter((step) => {
      if (step.e < minE || step.e > maxE) return false;
      if (step.v < minV || step.v > maxV) return false;
      if (step.c < minC || step.c > maxC) return false;
      if (!gear.af.c && step.c > 0) return false;
      return true;
    });

    if (stepList.length === 0) {
      const e = Math.min(maxE, Math.max(minE, 0));
      const v = Math.min(maxV, Math.max(minV, 0));
      const c = gear.af.c ? Math.min(maxC, Math.max(minC, 0)) : 0;
      const tmpCost = calcSlotCoreCost({ gearId, e, v, c, x: 0, baseAf: 0 });
      stepList.push({
        e,
        v,
        c,
        x: 0,
        cores: tmpCost.cores,
        eCores: tmpCost.eCores,
        vCores: tmpCost.vCores,
        cCores: tmpCost.cCores,
        transmuteCores: 0,
      });
    }

    for (const step of stepList) {
      if (step.cores > budget.relicCores) continue;
      if (step.eCores > budget.eCores || step.vCores > budget.vCores || step.cCores > budget.cCores) {
        continue;
      }

      // 判定是否可扩展异星神炼 (需 e + v >= 8 且有神炼核心预算)
      const canTransmute = step.e + step.v >= 8 && budget.transmuteCores > 0 && maxX > 0;
      const xSteps = canTransmute
        ? TRANSMUTE_KEY_STEPS.filter((x) => x >= minX && x <= maxX)
        : minX === 0
          ? [0]
          : [];

      for (const xLv of xSteps) {
        const tCores = CUMULATIVE_TRANSMUTE_CORES[xLv] ?? 0;
        if (tCores > budget.transmuteCores) continue;

        const totalECores = step.eCores + (CUMULATIVE_TRANSMUTE_MATERIAL_CORES.e[xLv] ?? 0);
        const totalVCores = step.vCores + (CUMULATIVE_TRANSMUTE_MATERIAL_CORES.v[xLv] ?? 0);
        if (totalECores > budget.eCores || totalVCores > budget.vCores) continue;

        const state: GearSlotState = {
          slot,
          gearId,
          e: step.e,
          v: step.v,
          c: step.c,
          x: xLv,
          baseAf: 0,
        };
        const staticStats = computeSlotStaticStats(state, ctx);
        candidates.push({
          state,
          isSS: true,
          cores: step.cores,
          eCores: totalECores,
          vCores: totalVCores,
          cCores: step.cCores,
          transmuteCores: tCores,
          packedStats: packStatMap(staticStats),
        });
      }
    }
  }

  // 保底：若因预算过低导致为空，放入最低保底状态
  if (candidates.length === 0) {
    const fallbackGearId = gearIdsToTest[0] ?? currentSlotState.gearId;
    const fallbackGear = WHITELISTED_GEARS[fallbackGearId];
    const fallbackEntry = itemEntries?.[fallbackGearId];
    const fallbackState: GearSlotState = {
      slot,
      gearId: fallbackGearId,
      e: fallbackGear?.rarity === 'SS' ? (fallbackEntry?.min.e ?? 0) : 0,
      v: fallbackGear?.rarity === 'SS' ? (fallbackEntry?.min.v ?? 0) : 0,
      c: fallbackGear?.rarity === 'SS' ? (fallbackEntry?.min.c ?? 0) : 0,
      x: 0,
      baseAf: fallbackGear?.rarity === 'S' ? (fallbackEntry?.min.base ?? currentSlotState.baseAf ?? 3) : 0,
    };
    const cost = calcSlotCoreCost(fallbackState);
    const staticStats = computeSlotStaticStats(fallbackState, ctx);
    candidates.push({
      state: fallbackState,
      isSS: fallbackGear?.rarity === 'SS',
      ...cost,
      packedStats: packStatMap(staticStats),
    });
  }

  // 严格按 cores 升序排列 (复刻模块 94217 二分剪枝前置不变式)
  candidates.sort((a, b) => a.cores - b.cores || a.transmuteCores - b.transmuteCores);
  return candidates;
}

/**
 * 为全部 6 个部位构建候选矩阵
 */
export function buildAllSlotCandidates(
  loadout: LoadoutMap,
  budget: ResourceBudget,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  rules?: SlotRuleMap,
  itemEntries?: ItemOptimizeMap
): CompiledSlotCandidate[][] {
  return GEAR_SLOT_ORDER.map((slot) =>
    buildSlotCandidates(slot, loadout[slot], budget, ctx, rules?.[slot], itemEntries)
  );
}


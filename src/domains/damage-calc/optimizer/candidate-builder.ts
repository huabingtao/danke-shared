/**
 * 《弹壳特攻队》装备核心优化器 - 6部位候选状态生成器
 * 1:1 复刻 sio-tools.exp0.dev mod 619194（完整包含 X=1..13 含 X=5、冰霜战靴神炼、S装背包SS混沌）
 */

import {
  CUMULATIVE_TRANSMUTE_CORES,
  CUMULATIVE_TRANSMUTE_MATERIAL_CORES,
  GEAR_SLOT_ORDER,
  LEGEND_STASH_CANDIDATES,
  SLOT_GEAR_OPTIONS,
  SS_PARETO_CANDIDATES,
  SS_PARETO_NO_X_CANDIDATES,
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
import { resolveCombatRuntime, type ResolvedCombatRuntime } from '../engine/subsystems';
import { packStatMap, type PackedStatPairs } from '../engine/stat-vector';

const GEAR_ID_TO_INDEX: Record<WhitelistedGearId, number> = {
  'Twin Lance': 1,
  'Evervoid Armor': 2,
  'Armor of Quietus': 3,
  'Judgment Necklace': 4,
  'Voidwaker Emblem': 5,
  'Stardust Sash': 6,
  'Twisting Belt': 7,
  'Moonscar Bracer': 8,
  'Voidwaker Handguards': 9,
  'Glacial Warboots': 10,
};

export interface CompiledSlotCandidate {
  gearIndex: number;
  state: GearSlotState;
  isSS: boolean;
  cores: number;
  eCores: number;
  vCores: number;
  cCores: number;
  transmuteCores: number;
  /** 奇数混沌星级对无基础攻击部位的增量核心数（用于 sio-tools 奇数混沌剪枝） */
  oddChaosDelta: number;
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
  /** 可用永恒核心材料上限 (未开启 strictZeroMaterialLimits 时 0 表示不限；开启时 0 表示严格为 0，1e9 表示不限) */
  eCores: number;
  /** 可用破坏核心材料上限 (未开启 strictZeroMaterialLimits 时 0 表示不限；开启时 0 表示严格为 0，1e9 表示不限) */
  vCores: number;
  /** 可用混乱核心材料上限 (未开启 strictZeroMaterialLimits 时 0 表示不限；开启时 0 表示严格为 0，1e9 表示不限) */
  cCores: number;
  /** 可选：神器+神炼合并总核心上限 */
  maxTotalCores?: number;
  /** 神炼核心兑换模式: none | buy (1神器=3神炼) | sell (3神炼=1神器) */
  exchangeMode?: 'none' | 'buy' | 'sell';
  /**
   * 为 true 时将 eCores/vCores/cCores 的 0 严格视为「上限为 0（没有该材料）」；
   * 未传或 false 时保持旧版 sio-tools 兼容约定（0 表示不限）。
   */
  strictZeroMaterialLimits?: boolean;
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
 * 1:1 复刻 sio-tools mod 619194：为指定部位生成按 cores 升序排列的完整帕累托候选列表
 */
export function buildSlotCandidates(
  slot: GearSlotType,
  currentSlotState: GearSlotState,
  budget: ResourceBudget,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  rule?: SlotOptimizationRule,
  itemEntries?: ItemOptimizeMap,
  runtime?: ResolvedCombatRuntime
): CompiledSlotCandidate[] {
  const rt = runtime ?? resolveCombatRuntime(ctx);
  const candidates: CompiledSlotCandidate[] = [];
  const allowedGears = [...SLOT_GEAR_OPTIONS[slot]];
  if (
    slot === 'Armor' &&
    (itemEntries?.['Armor of Quietus'] || currentSlotState.gearId === 'Armor of Quietus')
  ) {
    allowedGears.push('Armor of Quietus');
  }

  // 决定参与搜索的装备 ID 列表（1:1 对齐 sio-tools mod 619194：ee 模式下若破坏项链启用，则神罚项链仅用于放背包）
  let gearIdsToTest: WhitelistedGearId[] = [];
  if (itemEntries) {
    for (const gid of allowedGears) {
      if (
        rt.gameMode === 'ee' &&
        gid === 'Judgment Necklace' &&
        itemEntries['Voidwaker Emblem']?.state === 'enabled'
      ) {
        continue;
      }
      const entry = itemEntries[gid];
      if (!entry || entry.state === 'enabled') {
        gearIdsToTest.push(gid);
      }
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

  // 检查同部位 SS 装备是否允许放背包提供混沌融合星级（只要未设为 disabled 即同时考虑穿 S + SS 放背包，1:1 对齐 sio-tools）
  const ssGearId = allowedGears.find((gid) => WHITELISTED_GEARS[gid]?.rarity === 'SS');
  const ssEntry = ssGearId && itemEntries ? itemEntries[ssGearId] : undefined;
  const allowSsStash = Boolean(
    ssEntry &&
      ssEntry.state !== 'disabled' &&
      ssGearId &&
      WHITELISTED_GEARS[ssGearId]?.af.c,
  );

  for (const gearId of gearIdsToTest) {
    const gear = WHITELISTED_GEARS[gearId];
    if (!gear) continue;
    const entry = itemEntries?.[gearId];
    const gearIndex = GEAR_ID_TO_INDEX[gearId] ?? 0;

    if (gear.rarity === 'S') {
      const minBase = entry
        ? Math.max(0, Math.min(3, entry.min.base))
        : currentSlotState.gearId === gearId
          ? currentSlotState.baseAf
          : 3;
      const maxBase = entry ? Math.max(minBase, Math.min(3, entry.max.base)) : minBase;
      // 1:1 复刻 sio-tools mod 619194 L482-513：S 装仅生成最优 baseAf（不消耗神器核心），避免 2x 冗余膨胀
      const preferredBase =
        gearId === 'Voidwaker Handguards' && rt.gameMode === 'ee' ? Math.min(2, maxBase) : maxBase;
      const baseSteps = [Math.max(minBase, preferredBase)];

      const allowStash = allowSsStash;
      const stashCMin = allowStash && ssEntry ? Math.max(0, Math.min(10, ssEntry.min.c)) : 0;
      const stashCMax = allowStash && ssEntry ? Math.max(stashCMin, Math.min(10, ssEntry.max.c)) : 0;

      for (const baseAf of baseSteps) {
        for (const legStep of LEGEND_STASH_CANDIDATES) {
          const stashC = legStep.c;
          if (stashC < stashCMin || stashC > stashCMax) continue;

          const state: GearSlotState = {
            slot,
            gearId,
            e: 0,
            v: 0,
            c: stashC,
            ...(stashC > 0 ? { stashChaos: true } : {}),
            x: 0,
            baseAf,
          };
          const sCost = calcSlotCoreCost(state);
          if (
            sCost.cores <= budget.relicCores &&
            sCost.eCores <= budget.eCores &&
            sCost.vCores <= budget.vCores &&
            sCost.cCores <= budget.cCores
          ) {
            const staticStats = computeSlotStaticStats(state, ctx, rt);
            candidates.push({
              gearIndex,
              state,
              isSS: stashC > 0,
              cores: sCost.cores,
              eCores: sCost.eCores,
              vCores: sCost.vCores,
              cCores: sCost.cCores,
              transmuteCores: 0,
              oddChaosDelta: 0,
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
    const maxC = entry ? entry.max.c : gear.af.c ? 10 : 0;
    const minX = entry ? entry.min.x : 0;
    const maxX = entry ? entry.max.x : gear.af.x ? 13 : 0;

    // 1:1 复刻 sio-tools：若该部位无神炼预算或 maxX === 0，使用精简 39 条帕累托表，否则使用 47 条完整表
    const useFullXTable = Boolean(gear.af.x) && budget.transmuteCores > 0 && maxX > 0;
    const baseTable = useFullXTable ? SS_PARETO_CANDIDATES : SS_PARETO_NO_X_CANDIDATES;

    const stepList = baseTable.filter((step) => {
      if (minX > 0 && step.e + step.v < 8) return false;
      if (step.e < minE || step.e > maxE) return false;
      if (step.v < minV || step.v > maxV) return false;
      if (step.c < minC || step.c > maxC) return false;
      if (!gear.af.c && step.c > 0) return false;
      return true;
    });

    if (stepList.length === 0) {
      for (let e = minE; e <= maxE; e++) {
        for (let v = minV; v <= maxV; v++) {
          if ((Math.max(e, v) > 3 && Math.abs(e - v) > 1) || (minX > 0 && e + v < 8)) continue;
          for (let c = minC; c <= maxC; c++) {
            if (c > 0 && (e + v < Math.max(3, c) || !gear.af.c)) continue;
            stepList.push({ e, v, c, x: 0, ...calcSlotCoreCost({ gearId, e, v, c, x: 0 }) });
          }
        }
      }
    }

    const skipX2 = slot === 'Armor' || slot === 'Belt' || slot === 'Boots';

    for (const step of stepList) {
      if (step.cores > budget.relicCores) continue;
      if (
        step.eCores > budget.eCores ||
        step.vCores > budget.vCores ||
        step.cCores > budget.cCores
      ) {
        continue;
      }

      // 1:1 复刻 mod 619194 L339-357：完整展开 x = 0 与 1..maxX（完整包含 X=5！）
      const canTransmute =
        Boolean(gear.af.x) && step.e + step.v >= 8 && budget.transmuteCores > 0 && maxX > 0;
      const xSteps: number[] = [];
      if (minX === 0) xSteps.push(0);
      if (canTransmute) {
        for (let xLv = Math.max(1, minX); xLv <= maxX; xLv++) {
          if (skipX2 && xLv === 2 && minX !== 2) continue;
          xSteps.push(xLv);
        }
      }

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
        const staticStats = computeSlotStaticStats(state, ctx, rt);
        candidates.push({
          gearIndex,
          state,
          isSS: true,
          cores: step.cores,
          eCores: totalECores,
          vCores: totalVCores,
          cCores: step.cCores,
          transmuteCores: tCores,
          oddChaosDelta: 0,
          packedStats: packStatMap(staticStats),
        });
      }
    }
  }

  // 保底注入：若当前槽位配装合法满足预算与约束，但不在固定帕累托表中（如手动自定义 E/V/C），则注入候选集以防优化结果弱于当前配装
  {
    const curGear = WHITELISTED_GEARS[currentSlotState.gearId];
    if (curGear && gearIdsToTest.includes(currentSlotState.gearId)) {
      const curEntry = itemEntries?.[currentSlotState.gearId];
      let boundsOk = true;
      if (curGear.rarity === 'S') {
        const minBase = curEntry ? curEntry.min.base : 0;
        const maxBase = curEntry ? curEntry.max.base : 3;
        const stashC = currentSlotState.stashChaos ? currentSlotState.c : 0;
        const allowStash = allowSsStash;
        const minStashC = allowStash && ssEntry ? ssEntry.min.c : 0;
        const maxStashC = allowStash && ssEntry ? ssEntry.max.c : 0;
        if (
          currentSlotState.baseAf < minBase ||
          currentSlotState.baseAf > maxBase ||
          stashC < minStashC ||
          stashC > maxStashC
        ) {
          boundsOk = false;
        }
      } else {
        const minE = curEntry ? curEntry.min.e : (rule?.minE ?? 0);
        const maxE = curEntry ? curEntry.max.e : 5;
        const minV = curEntry ? curEntry.min.v : (rule?.minV ?? 0);
        const maxV = curEntry ? curEntry.max.v : 5;
        const minC = curEntry ? curEntry.min.c : (rule?.minC ?? 0);
        const maxC = curEntry ? curEntry.max.c : curGear.af.c ? 10 : 0;
        const minX = curEntry ? curEntry.min.x : 0;
        const maxX = curEntry ? curEntry.max.x : curGear.af.x ? 13 : 0;
        if (
          currentSlotState.e < minE ||
          currentSlotState.e > maxE ||
          currentSlotState.v < minV ||
          currentSlotState.v > maxV ||
          currentSlotState.c < minC ||
          currentSlotState.c > maxC ||
          currentSlotState.x < minX ||
          currentSlotState.x > maxX
        ) {
          boundsOk = false;
        }
      }

      if (boundsOk) {
        const normalizedCur: GearSlotState =
          curGear.rarity === 'S'
            ? {
                slot,
                gearId: currentSlotState.gearId,
                e: 0,
                v: 0,
                c: currentSlotState.stashChaos ? currentSlotState.c : 0,
                ...(currentSlotState.stashChaos && currentSlotState.c > 0
                  ? { stashChaos: true }
                  : {}),
                x: 0,
                baseAf: currentSlotState.baseAf,
              }
            : {
                slot,
                gearId: currentSlotState.gearId,
                e: currentSlotState.e,
                v: currentSlotState.v,
                c: currentSlotState.c,
                x: currentSlotState.e + currentSlotState.v >= 8 ? currentSlotState.x : 0,
                baseAf: 0,
              };
        const exists = candidates.some(
          (c) =>
            c.state.gearId === normalizedCur.gearId &&
            c.state.e === normalizedCur.e &&
            c.state.v === normalizedCur.v &&
            c.state.c === normalizedCur.c &&
            c.state.x === normalizedCur.x &&
            c.state.baseAf === normalizedCur.baseAf &&
            Boolean(c.state.stashChaos) === Boolean(normalizedCur.stashChaos),
        );
        if (!exists) {
          const curCost = calcSlotCoreCost(normalizedCur);
          if (
            curCost.cores <= budget.relicCores &&
            curCost.transmuteCores <= budget.transmuteCores &&
            curCost.eCores <= budget.eCores &&
            curCost.vCores <= budget.vCores &&
            curCost.cCores <= budget.cCores
          ) {
            const staticStats = computeSlotStaticStats(normalizedCur, ctx, rt);
            candidates.push({
              gearIndex: GEAR_ID_TO_INDEX[normalizedCur.gearId] ?? 0,
              state: normalizedCur,
              isSS: curGear.rarity === 'SS' || Boolean(normalizedCur.stashChaos && normalizedCur.c > 0),
              cores: curCost.cores,
              eCores: curCost.eCores,
              vCores: curCost.vCores,
              cCores: curCost.cCores,
              transmuteCores: curCost.transmuteCores,
              oddChaosDelta: 0,
              packedStats: packStatMap(staticStats),
            });
          }
        }
      }
    }
  }

  // 保底：若因预算过低导致为空，放入最低保底状态
  if (candidates.length === 0 && !itemEntries) {
    const fallbackGearId = gearIdsToTest[0] ?? currentSlotState.gearId;
    const fallbackState: GearSlotState = {
      slot,
      gearId: fallbackGearId,
      e: 0,
      v: 0,
      c: 0,
      x: 0,
      baseAf: WHITELISTED_GEARS[fallbackGearId]?.rarity === 'S' ? currentSlotState.baseAf ?? 3 : 0,
    };
    const cost = calcSlotCoreCost(fallbackState);
    const staticStats = computeSlotStaticStats(fallbackState, ctx, rt);
    candidates.push({
      gearIndex: GEAR_ID_TO_INDEX[fallbackGearId] ?? 0,
      state: fallbackState,
      isSS: WHITELISTED_GEARS[fallbackGearId]?.rarity === 'SS',
      cores: cost.cores,
      eCores: cost.eCores,
      vCores: cost.vCores,
      cCores: cost.cCores,
      transmuteCores: cost.transmuteCores,
      oddChaosDelta: 0,
      packedStats: packStatMap(staticStats),
    });
  }

  // 1:1 复刻 mod 692667 L129-144：标记无基础攻击部位（Armor/Belt/Boots）的奇数 C 档位增量核心
  const keyMap = new Map<string, CompiledSlotCandidate>();
  const makeKey = (s: GearSlotState, cVal: number) =>
    `${s.gearId}|${s.e}|${s.v}|${cVal}|${s.x}|${s.baseAf}`;
  for (const cand of candidates) {
    keyMap.set(makeKey(cand.state, cand.state.c), cand);
  }
  for (const cand of candidates) {
    const cVal = cand.state.c;
    if (cVal % 2 === 0) continue;
    const gear = WHITELISTED_GEARS[cand.state.gearId];
    if (!gear || gear.baseAtk) continue;
    const prev = keyMap.get(makeKey(cand.state, cVal - 1));
    if (!prev) continue;
    const delta = cand.cores - prev.cores;
    if (delta > 0) {
      cand.oddChaosDelta = delta;
    }
  }

  // 严格按 cores 升序排列；同 cores 组内 t=0 在最前，其余按 transmuteCores 降序（1:1 满足 sio-tools O(1) 跳过表不变式）
  candidates.sort((a, b) => {
    if (a.cores !== b.cores) return a.cores - b.cores;
    if (a.transmuteCores === b.transmuteCores) return 0;
    if (a.transmuteCores === 0) return -1;
    if (b.transmuteCores === 0) return 1;
    return b.transmuteCores - a.transmuteCores;
  });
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
  itemEntries?: ItemOptimizeMap,
  runtime?: ResolvedCombatRuntime
): CompiledSlotCandidate[][] {
  const rt = runtime ?? resolveCombatRuntime(ctx);
  return GEAR_SLOT_ORDER.map((slot) =>
    buildSlotCandidates(slot, loadout[slot], budget, ctx, rules?.[slot], itemEntries, rt)
  );
}

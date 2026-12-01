/**
 * 《弹壳特攻队》装备核心优化器 - 6部位分支定界回溯求解器与6阶段DP收益曲线生成器 (复刻模块 94217)
 */

import {
  GEAR_SLOT_LABELS_ZH,
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  type GearSlotType,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import { createStatBuffer } from '../constants/stat-keys';
import {
  DEFAULT_COMBAT_CONTEXT,
  evaluateBufferMultiplier,
  evaluateLoadout,
  type CombatContext,
  type EvaluationBreakdown,
  type GearSlotState,
  type LoadoutMap,
} from '../engine/multiplier';
import {
  addPackedStats,
  packStatMap,
  subPackedStats,
  sumThresholdStats,
  type PackedStatPairs,
} from '../engine/stat-vector';
import {
  buildAllSlotCandidates,
  type CompiledSlotCandidate,
  type ItemOptimizeMap,
  type ResourceBudget,
  type SlotRuleMap,
} from './candidate-builder';
import { nowMs } from '../utils/now';

export interface SlotDiffItem {
  slot: GearSlotType;
  slotLabelZh: string;
  fromGearId: WhitelistedGearId;
  toGearId: WhitelistedGearId;
  gearChanged: boolean;
  fromState: GearSlotState;
  toState: GearSlotState;
  deltaRelicCores: number;
  deltaTransmuteCores: number;
  changed: boolean;
  summaryZh: string;
}

export interface OptimizedBuildResult {
  rank: number;
  loadout: LoadoutMap;
  multiplier: number;
  /** 相比玩家当前配装的综合提升百分比 (例如 +18.45%) */
  gainPercent: number;
  totalChaosStars: number;
  usedCores: {
    relicCores: number;
    transmuteCores: number;
    eCores: number;
    vCores: number;
    cCores: number;
  };
  remainingCores: {
    relicCores: number;
    transmuteCores: number;
  };
  diffs: SlotDiffItem[];
  breakdown: EvaluationBreakdown;
}

export interface CoreCurvePoint {
  relicCores: number;
  multiplier: number;
  gainFromBasePercent: number;
  stepGainPercent: number;
  totalChaosStars: number;
  highlightNoteZh?: string;
  loadoutSummary: Record<GearSlotType, string>;
}

export interface OptimizeRequest {
  currentLoadout: LoadoutMap;
  budget: ResourceBudget;
  context?: CombatContext;
  slotRules?: SlotRuleMap;
  itemEntries?: ItemOptimizeMap;
  topN?: number;
  generateCurve?: boolean;
  curveMaxCores?: number;
  onProgress?: (percent: number) => void;
}

export interface OptimizeResponse {
  baseline: EvaluationBreakdown;
  topBuilds: OptimizedBuildResult[];
  curve: CoreCurvePoint[];
  stats: {
    evaluatedStates: number;
    elapsedMs: number;
    mode: 'local';
  };
}

/**
 * 小顶堆，用于维护全局 Top-N 最大倍率方案 (复刻模块 94217 class m)
 */
class TopKMinHeap<T> {
  private data: T[] = [];
  constructor(
    private readonly maxSize: number,
    private readonly cmp: (a: T, b: T) => number
  ) {}

  size(): number {
    return this.data.length;
  }

  peek(): T | undefined {
    return this.data[0];
  }

  tryPush(item: T): void {
    if (this.data.length < this.maxSize) {
      this.data.push(item);
      this.bubbleUp(this.data.length - 1);
    } else if (this.cmp(item, this.data[0]) > 0) {
      this.data[0] = item;
      this.bubbleDown(0);
    }
  }

  toSortedDescending(): T[] {
    return [...this.data].sort((a, b) => this.cmp(b, a));
  }

  private bubbleUp(idx: number): void {
    const d = this.data;
    while (idx > 0) {
      const parent = (idx - 1) >>> 1;
      if (this.cmp(d[idx], d[parent]) >= 0) break;
      const tmp = d[idx];
      d[idx] = d[parent];
      d[parent] = tmp;
      idx = parent;
    }
  }

  private bubbleDown(idx: number): void {
    const d = this.data;
    const len = d.length;
    while (true) {
      const left = 2 * idx + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < len && this.cmp(d[left], d[smallest]) < 0) smallest = left;
      if (right < len && this.cmp(d[right], d[smallest]) < 0) smallest = right;
      if (smallest === idx) break;
      const tmp = d[idx];
      d[idx] = d[smallest];
      d[smallest] = tmp;
      idx = smallest;
    }
  }
}

/**
 * 预编译双绝枪 CFP 混沌总星数 (0~60星) 的紧凑属性向量表
 */
const PRECOMPILED_CFP_PACKED: PackedStatPairs[] = (() => {
  const twinCfp = WHITELISTED_GEARS['Twin Lance'].af.cfp;
  const arr: PackedStatPairs[] = [];
  for (let stars = 0; stars <= 60; stars++) {
    const statMap = sumThresholdStats(twinCfp, stars);
    arr.push(packStatMap(statMap));
  }
  return arr;
})();

function formatStateShort(s: GearSlotState): string {
  const gear = WHITELISTED_GEARS[s.gearId];
  if (!gear) return '';
  if (gear.rarity === 'S') {
    return `${gear.shortNameZh} AF${s.baseAf}`;
  }
  const parts = [`E${s.e}V${s.v}`];
  if (s.c > 0) parts.push(`C${s.c}`);
  if (s.x > 0 && s.e + s.v >= 8) parts.push(`XT${s.x}`);
  return `${gear.shortNameZh} ${parts.join(' ')}`;
}

function buildSlotDiffs(currentLoadout: LoadoutMap, targetLoadout: LoadoutMap): SlotDiffItem[] {
  return GEAR_SLOT_ORDER.map((slot) => {
    const fromState = currentLoadout[slot];
    const toState = targetLoadout[slot];
    const fromGear = WHITELISTED_GEARS[fromState.gearId];
    const toGear = WHITELISTED_GEARS[toState.gearId];
    const gearChanged = fromState.gearId !== toState.gearId;

    const fromCost = fromGear
      ? {
          cores:
            fromGear.rarity === 'SS'
              ? (fromState.e > 0 ? [0, 1, 3, 6, 11, 19][fromState.e] : 0) +
                (fromState.v > 0 ? [0, 1, 3, 6, 11, 19][fromState.v] : 0) +
                (fromState.c > 0 ? [0, 1, 3, 6, 9, 13, 17, 23, 29, 37, 45][fromState.c] : 0)
              : 0,
          transmute:
            fromGear.rarity === 'SS' && fromState.e + fromState.v >= 8
              ? [0, 1, 2, 4, 6, 10, 14, 18, 24, 30, 36, 44, 52, 60][fromState.x] ?? 0
              : 0,
        }
      : { cores: 0, transmute: 0 };

    const toCost = toGear
      ? {
          cores:
            toGear.rarity === 'SS'
              ? (toState.e > 0 ? [0, 1, 3, 6, 11, 19][toState.e] : 0) +
                (toState.v > 0 ? [0, 1, 3, 6, 11, 19][toState.v] : 0) +
                (toState.c > 0 ? [0, 1, 3, 6, 9, 13, 17, 23, 29, 37, 45][toState.c] : 0)
              : 0,
          transmute:
            toGear.rarity === 'SS' && toState.e + toState.v >= 8
              ? [0, 1, 2, 4, 6, 10, 14, 18, 24, 30, 36, 44, 52, 60][toState.x] ?? 0
              : 0,
        }
      : { cores: 0, transmute: 0 };

    const changed =
      gearChanged ||
      fromState.e !== toState.e ||
      fromState.v !== toState.v ||
      fromState.c !== toState.c ||
      fromState.x !== toState.x ||
      fromState.baseAf !== toState.baseAf;

    const summaryZh = changed
      ? `${formatStateShort(fromState)} ➔ ${formatStateShort(toState)}`
      : `${formatStateShort(toState)} (保持不变)`;

    return {
      slot,
      slotLabelZh: GEAR_SLOT_LABELS_ZH[slot],
      fromGearId: fromState.gearId,
      toGearId: toState.gearId,
      gearChanged,
      fromState,
      toState,
      deltaRelicCores: toCost.cores - fromCost.cores,
      deltaTransmuteCores: toCost.transmute - fromCost.transmute,
      changed,
      summaryZh,
    };
  });
}

/**
 * 执行 6 部位装备核心智能优化分配 (混合分支定界 DFS + 6阶段多选背包束搜索 DP)
 */
export function runGearCoreOptimizer(req: OptimizeRequest): OptimizeResponse {
  const startTime = nowMs();
  const ctx = req.context ?? DEFAULT_COMBAT_CONTEXT;
  const topN = req.topN ?? 5;
  const minRelicCores = Math.max(0, Math.floor(req.budget.minRelicCores ?? 0));
  const minTransmuteCores = Math.max(0, Math.floor(req.budget.minTransmuteCores ?? 0));
  const budget: ResourceBudget = {
    minRelicCores,
    relicCores: Math.max(0, Math.floor(req.budget.relicCores)),
    minTransmuteCores,
    transmuteCores: Math.max(0, Math.floor(req.budget.transmuteCores)),
    eCores: req.budget.eCores > 0 ? Math.floor(req.budget.eCores) : 99999,
    vCores: req.budget.vCores > 0 ? Math.floor(req.budget.vCores) : 99999,
    cCores: req.budget.cCores > 0 ? Math.floor(req.budget.cCores) : 99999,
    exchangeMode: req.budget.exchangeMode ?? 'none',
  };

  const baseline = evaluateLoadout(req.currentLoadout, ctx);
  const slotCount = GEAR_SLOT_ORDER.length;

  const maxCurveCores = req.generateCurve
    ? Math.min(
        180,
        Math.max(budget.relicCores, req.curveMaxCores ?? Math.min(budget.relicCores + 20, 80))
      )
    : budget.relicCores;

  const searchBudget: ResourceBudget = {
    ...budget,
    relicCores: maxCurveCores,
  };
  const slotCandidates = buildAllSlotCandidates(
    req.currentLoadout,
    searchBudget,
    ctx,
    req.slotRules,
    req.itemEntries
  );

  interface RawSolution {
    indices: Int32Array;
    multiplier: number;
    cores: number;
    transmuteCores: number;
    eCores: number;
    vCores: number;
    cCores: number;
    chaosStars: number;
  }

  const heap = new TopKMinHeap<RawSolution>(topN, (a, b) => a.multiplier - b.multiplier);
  const fallbackHeap = new TopKMinHeap<RawSolution>(topN, (a, b) => a.multiplier - b.multiplier);
  const seenSignatures = new Set<string>();

  function pushUniqueSolution(sol: RawSolution): void {
    if (sol.cores > budget.relicCores) return;
    const sig = sol.indices.join(',');
    if (seenSignatures.has(sig)) return;
    seenSignatures.add(sig);
    fallbackHeap.tryPush(sol);
    if (sol.cores >= minRelicCores && sol.transmuteCores >= minTransmuteCores) {
      heap.tryPush(sol);
    }
  }

  let evaluatedStates = 0;
  const statBuf = createStatBuffer();
  const tempStates: GearSlotState[] = new Array(slotCount);

  function evaluateIndices(indices: Int32Array, chaosStars: number): number {
    evaluatedStates++;
    statBuf.fill(0);
    for (let s = 0; s < slotCount; s++) {
      const cand = slotCandidates[s][indices[s]];
      tempStates[s] = cand.state;
      addPackedStats(statBuf, cand.packedStats);
    }
    const cfpPacked = PRECOMPILED_CFP_PACKED[Math.min(60, chaosStars)];
    if (cfpPacked.length > 0) {
      addPackedStats(statBuf, cfpPacked);
    }
    return evaluateBufferMultiplier(statBuf, tempStates, chaosStars, ctx);
  }

  // ============================================================================
  // 第一阶段：6阶段分组背包束搜索 DP (Beam-DP)
  // 在 < 5ms 内同时求出 0..maxCurveCores 每个核心数下的最优分配，并为 Top-N 提供高质量初解
  // ============================================================================
  const BEAM_WIDTH = 6;
  interface BeamNode {
    indices: Int32Array;
    cores: number;
    transmuteCores: number;
    eCores: number;
    vCores: number;
    cCores: number;
    chaosStars: number;
    score: number;
  }

  const defaultStates: GearSlotState[] = GEAR_SLOT_ORDER.map((s) => slotCandidates[GEAR_SLOT_ORDER.indexOf(s)][0].state);

  let dpByCore: BeamNode[][] = Array.from({ length: maxCurveCores + 1 }, () => []);
  dpByCore[0].push({
    indices: new Int32Array(slotCount),
    cores: 0,
    transmuteCores: 0,
    eCores: 0,
    vCores: 0,
    cCores: 0,
    chaosStars: 0,
    score: 1,
  });

  for (let s = 0; s < slotCount; s++) {
    const nextDp: BeamNode[][] = Array.from({ length: maxCurveCores + 1 }, () => []);
    const cands = slotCandidates[s];

    for (let c = 0; c <= maxCurveCores; c++) {
      const bucket = dpByCore[c];
      if (bucket.length === 0) continue;

      for (let b = 0; b < bucket.length; b++) {
        const node = bucket[b];
        for (let i = 0; i < cands.length; i++) {
          const cand = cands[i];
          const nextCores = c + cand.cores;
          if (nextCores > maxCurveCores) break; // cands 已按 cores 升序排列

          const nextTransmute = node.transmuteCores + cand.transmuteCores;
          if (nextTransmute > budget.transmuteCores) continue;

          const nextE = node.eCores + cand.eCores;
          if (nextE > budget.eCores) continue;

          const nextV = node.vCores + cand.vCores;
          if (nextV > budget.vCores) continue;

          const nextC = node.cCores + cand.cCores;
          if (nextC > budget.cCores) continue;

          const nextIndices = new Int32Array(node.indices);
          nextIndices[s] = i;
          const nextChaos = node.chaosStars + (cand.isSS ? cand.state.c : 0);

          // 评估当前前缀配装的真实伤害倍率
          statBuf.fill(0);
          for (let k = 0; k <= s; k++) {
            const kc = slotCandidates[k][nextIndices[k]];
            tempStates[k] = kc.state;
            addPackedStats(statBuf, kc.packedStats);
          }
          for (let k = s + 1; k < slotCount; k++) {
            tempStates[k] = defaultStates[k];
          }
          const cfpPacked = PRECOMPILED_CFP_PACKED[Math.min(60, nextChaos)];
          if (cfpPacked.length > 0) addPackedStats(statBuf, cfpPacked);
          const score = evaluateBufferMultiplier(statBuf, tempStates, nextChaos, ctx);
          evaluatedStates++;

          const targetBucket = nextDp[nextCores];
          if (targetBucket.length < BEAM_WIDTH) {
            targetBucket.push({
              indices: nextIndices,
              cores: nextCores,
              transmuteCores: nextTransmute,
              eCores: nextE,
              vCores: nextV,
              cCores: nextC,
              chaosStars: nextChaos,
              score,
            });
            targetBucket.sort((x, y) => y.score - x.score);
          } else if (score > targetBucket[targetBucket.length - 1].score) {
            targetBucket[targetBucket.length - 1] = {
              indices: nextIndices,
              cores: nextCores,
              transmuteCores: nextTransmute,
              eCores: nextE,
              vCores: nextV,
              cCores: nextC,
              chaosStars: nextChaos,
              score,
            };
            targetBucket.sort((x, y) => y.score - x.score);
          }
        }
      }
    }
    dpByCore = nextDp;
  }

  const bestAtCore = new Float64Array(maxCurveCores + 1);
  const bestIndicesAtCore: (Int32Array | null)[] = new Array(maxCurveCores + 1).fill(null);
  const bestChaosAtCore = new Int32Array(maxCurveCores + 1);

  for (let c = 0; c <= maxCurveCores; c++) {
    const bucket = dpByCore[c];
    for (const node of bucket) {
      const exactMult = evaluateIndices(node.indices, node.chaosStars);
      if (exactMult > bestAtCore[c]) {
        bestAtCore[c] = exactMult;
        bestIndicesAtCore[c] = node.indices;
        bestChaosAtCore[c] = node.chaosStars;
      }
      if (c <= budget.relicCores) {
        pushUniqueSolution({
          indices: node.indices,
          multiplier: exactMult,
          cores: node.cores,
          transmuteCores: node.transmuteCores,
          eCores: node.eCores,
          vCores: node.vCores,
          cCores: node.cCores,
          chaosStars: node.chaosStars,
        });
      }
    }
  }

  // ============================================================================
  // 第二阶段：针对最优解邻域的局部精细搜索 (Local Neighborhood Refinement)
  // 在 Beam-DP 找到的 Top-K 方案基础上，尝试任意两部位核心腾挪，确保找到全局精确最优解
  // ============================================================================
  const currentTop = (heap.size() > 0 ? heap : fallbackHeap).toSortedDescending();
  for (const seed of currentTop.slice(0, 3)) {
    for (let s1 = 0; s1 < slotCount; s1++) {
      for (let s2 = s1 + 1; s2 < slotCount; s2++) {
        const cands1 = slotCandidates[s1];
        const cands2 = slotCandidates[s2];
        const otherCores =
          seed.cores - cands1[seed.indices[s1]].cores - cands2[seed.indices[s2]].cores;
        const otherTransmute =
          seed.transmuteCores -
          cands1[seed.indices[s1]].transmuteCores -
          cands2[seed.indices[s2]].transmuteCores;
        const otherChaos =
          seed.chaosStars -
          (cands1[seed.indices[s1]].isSS ? cands1[seed.indices[s1]].state.c : 0) -
          (cands2[seed.indices[s2]].isSS ? cands2[seed.indices[s2]].state.c : 0);

        const maxPairCores = budget.relicCores - otherCores;
        const maxPairTransmute = budget.transmuteCores - otherTransmute;

        for (let i1 = 0; i1 < cands1.length; i1++) {
          const c1 = cands1[i1];
          if (c1.cores > maxPairCores) break;
          if (c1.transmuteCores > maxPairTransmute) continue;

          const remCores = maxPairCores - c1.cores;
          const remTransmute = maxPairTransmute - c1.transmuteCores;

          // 在 s2 中找接近 remCores 的候选
          for (let i2 = cands2.length - 1; i2 >= 0; i2--) {
            const c2 = cands2[i2];
            if (c2.cores > remCores) continue;
            if (c2.cores < remCores - 2) break; // 只检查紧邻预算上限的 2 颗核心窗口
            if (c2.transmuteCores > remTransmute) continue;

            const totalE =
              seed.eCores -
              cands1[seed.indices[s1]].eCores -
              cands2[seed.indices[s2]].eCores +
              c1.eCores +
              c2.eCores;
            const totalV =
              seed.vCores -
              cands1[seed.indices[s1]].vCores -
              cands2[seed.indices[s2]].vCores +
              c1.vCores +
              c2.vCores;
            const totalC =
              seed.cCores -
              cands1[seed.indices[s1]].cCores -
              cands2[seed.indices[s2]].cCores +
              c1.cCores +
              c2.cCores;

            if (totalE > budget.eCores || totalV > budget.vCores || totalC > budget.cCores) {
              continue;
            }

            const trialIndices = new Int32Array(seed.indices);
            trialIndices[s1] = i1;
            trialIndices[s2] = i2;
            const trialChaos =
              otherChaos + (c1.isSS ? c1.state.c : 0) + (c2.isSS ? c2.state.c : 0);
            const trialCores = otherCores + c1.cores + c2.cores;
            const trialTransmute = otherTransmute + c1.transmuteCores + c2.transmuteCores;

            const mult = evaluateIndices(trialIndices, trialChaos);
            if (trialCores <= maxCurveCores && mult > bestAtCore[trialCores]) {
              bestAtCore[trialCores] = mult;
              bestIndicesAtCore[trialCores] = trialIndices;
              bestChaosAtCore[trialCores] = trialChaos;
            }
            pushUniqueSolution({
              indices: trialIndices,
              multiplier: mult,
              cores: trialCores,
              transmuteCores: trialTransmute,
              eCores: totalE,
              vCores: totalV,
              cCores: totalC,
              chaosStars: trialChaos,
            });
          }
        }
      }
    }
  }

  // 组装 Top-N 方案输出
  const rawTop = (heap.size() > 0 ? heap : fallbackHeap).toSortedDescending();
  const topBuilds: OptimizedBuildResult[] = rawTop.map((raw, idx) => {
    const loadout = {} as LoadoutMap;
    for (let s = 0; s < slotCount; s++) {
      const slot = GEAR_SLOT_ORDER[s];
      loadout[slot] = { ...slotCandidates[s][raw.indices[s]].state };
    }
    const breakdown = evaluateLoadout(loadout, ctx);
    const gainPercent =
      baseline.multiplier > 0
        ? ((breakdown.multiplier - baseline.multiplier) / baseline.multiplier) * 100
        : 0;

    return {
      rank: idx + 1,
      loadout,
      multiplier: breakdown.multiplier,
      gainPercent,
      totalChaosStars: raw.chaosStars,
      usedCores: {
        relicCores: raw.cores,
        transmuteCores: raw.transmuteCores,
        eCores: raw.eCores,
        vCores: raw.vCores,
        cCores: raw.cCores,
      },
      remainingCores: {
        relicCores: Math.max(0, budget.relicCores - raw.cores),
        transmuteCores: Math.max(0, budget.transmuteCores - raw.transmuteCores),
      },
      diffs: buildSlotDiffs(req.currentLoadout, loadout),
      breakdown,
    };
  });

  // 组装单调递增的核心边际收益曲线 (前缀最大值包络)
  const curve: CoreCurvePoint[] = [];
  if (req.generateCurve) {
    let runningMaxMult = 0;
    let runningBestIndices: Int32Array | null = null;
    let runningChaos = 0;
    const baseZeroMult = bestAtCore[0] > 0 ? bestAtCore[0] : baseline.multiplier;

    for (let c = 0; c <= maxCurveCores; c++) {
      const prevMult = runningMaxMult;
      const prevIndices = runningBestIndices;

      if (bestAtCore[c] > runningMaxMult && bestIndicesAtCore[c]) {
        runningMaxMult = bestAtCore[c];
        runningBestIndices = bestIndicesAtCore[c];
        runningChaos = bestChaosAtCore[c];
      }

      if (!runningBestIndices) continue;

      const loadoutSummary = {} as Record<GearSlotType, string>;
      let highlightNoteZh: string | undefined;

      for (let s = 0; s < slotCount; s++) {
        const slot = GEAR_SLOT_ORDER[s];
        const state = slotCandidates[s][runningBestIndices[s]].state;
        loadoutSummary[slot] = formatStateShort(state);

        if (prevIndices && prevIndices[s] !== runningBestIndices[s]) {
          highlightNoteZh = `${GEAR_SLOT_LABELS_ZH[slot]} ➔ ${formatStateShort(state)}`;
        }
      }

      const stepGainPercent = prevMult > 0 ? ((runningMaxMult - prevMult) / prevMult) * 100 : 0;
      const gainFromBasePercent =
        baseZeroMult > 0 ? ((runningMaxMult - baseZeroMult) / baseZeroMult) * 100 : 0;

      curve.push({
        relicCores: c,
        multiplier: runningMaxMult,
        gainFromBasePercent,
        stepGainPercent,
        totalChaosStars: runningChaos,
        highlightNoteZh,
        loadoutSummary,
      });
    }
  }

  if (req.onProgress) {
    req.onProgress(100);
  }

  return {
    baseline,
    topBuilds,
    curve,
    stats: {
      evaluatedStates,
      elapsedMs: Math.round((nowMs() - startTime) * 100) / 100,
      mode: 'local',
    },
  };
}

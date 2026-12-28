/**
 * 《弹壳特攻队》收藏品全材料双向联合优化管线（单次 Worker 零重复预编译架构）
 *
 * 输入玩家持有的四类材料：
 * - 通用传奇碎片（含传奇宝箱 ×30 折算）
 * - 传奇收藏品拆解器（解构机）
 * - 收藏之心（自定义典藏开槽）
 * - 高级收藏之心（自定义典藏强化等级 ×1.33 与进阶星数档位）
 *
 * 联合求解三阶段（全程共享唯一一份 CollectibleFastEvaluator，避免跨线程多次序列化与重复编译）：
 * 1. Stage 0（自定义结构预判）：用收藏之心 + 高级收藏之心快速预判可解锁的最优 (depth, level) 结构与真红品缺口；
 * 2. Stage 1（感知目标槽位与强化的升降星搜索）：在预判自定义结构上执行宽束搜索 + 0★->1★ 补位比价 + 多轮局部打磨；
 * 3. Stage 2（多星级种子自定义精排与帕累托择优）：对 Top 星级种子与零碎片基线分别做 5 邻域自定义精排，输出最优 A~E 方案。
 */

import {
  LEGEND_COLLECTIBLE_IDS,
  LEGEND_COLLECTIBLE_SET,
  type LegendCollectibleId,
} from '../constants/collectible-database';
import { COLLECTIBLE_NONE } from '../engine/collectible-eval';
import { createCollectibleFastEvaluator } from '../engine/collectible-fast-evaluator';
import type { CombatContext, LoadoutMap } from '../engine/multiplier';
import type { CollectibleEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import {
  runCollectibleStarsOptimizerAsync,
  type CollectibleStarChange,
  type CollectibleStarsOptimizeCandidate,
} from './collectible-stars-optimizer';
import {
  normalizeCustomSets,
  reassignCustomSetsBest,
  runCustomSetsOptimizerAsync,
  type CustomSetDiffEntry,
  type CustomSetSlotState,
} from './custom-sets-optimizer';
import type { TimeSliceOptions } from './time-sliced-runner';

const REL_EPS = 1 + 1e-9;

export interface CollectibleOptimizeProgress {
  phase: 'beam' | 'polish' | 'reassign' | 'customSets';
  percent: number;
  evaluated: number;
  elapsedMs: number;
}

export interface CollectibleOptimizeCandidate {
  starChanges: CollectibleStarChange[];
  netStarShards: number;
  starPeak: number;
  deconstructorsUsed: number;
  nextLegendStars?: Record<LegendCollectibleId, number>;
  customSetChanges: CustomSetDiffEntry[];
  customSetShardsUsed: number;
  customSetHeartsUsed: number;
  nextCustomSets?: CustomSetSlotState[];
  multiplier: number;
  gainPercent: number;
}

export interface CollectibleOptimizeResult {
  baselineMultiplier: number;
  candidates: CollectibleOptimizeCandidate[];
  elapsedMs: number;
  evaluated: number;
}

export interface CollectibleJointOptimizeInput {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  collectibles: Record<string, CollectibleEntryConfig>;
  currentCustomSets: readonly CustomSetSlotState[];
  /** 已折算宝箱后的可用通用传奇碎片总预算 */
  totalStarShards: number;
  /** 可用传奇收藏品拆解器数量 */
  deconstructors: number;
  /** 是否允许免费重排自定义典藏位置 */
  reassignCustomSets: boolean;
  /** 可用收藏之心（自定义开槽预算，单位：个） */
  customSetShards: number;
  /** 可用高级收藏之心（自定义强化等级预算，单位：个） */
  customSetHearts: number;
  topN?: number;
}

export interface CollectibleJointRunners {
  runStarsOptimizer?: typeof runCollectibleStarsOptimizerAsync;
  runCustomSetsOptimizer?: typeof runCustomSetsOptimizerAsync;
}

function semanticCandidateKey(
  c: CollectibleOptimizeCandidate,
  fallbackSets: readonly CustomSetSlotState[],
): string {
  const starPart = c.nextLegendStars
    ? LEGEND_COLLECTIBLE_IDS.map((id) => c.nextLegendStars![id]).join(',')
    : 'base';
  const sets = c.nextCustomSets ?? fallbackSets;
  const setShapePart = sets
    .map((s) => {
      let filled = 0;
      let legends = 0;
      for (const col of s.collectibles) {
        if (col && col !== COLLECTIBLE_NONE) {
          filled++;
          if (LEGEND_COLLECTIBLE_SET.has(col)) legends++;
        }
      }
      const upPart = s.collectibles
        .slice(0, Math.max(0, s.level))
        .filter((col) => Boolean(col) && col !== COLLECTIBLE_NONE)
        .sort()
        .join('+');
      return `${filled}/${legends}@${s.level}[${upPart}]`;
    })
    .join('|');
  const multScore = Math.round(c.multiplier * 1e6);
  return `${starPart}#${setShapePart}#${multScore}#${c.netStarShards}/${c.deconstructorsUsed}/${c.customSetShardsUsed}/${c.customSetHeartsUsed}`;
}

function rankAndSelectCandidates(
  pool: readonly CollectibleOptimizeCandidate[],
  baselineMultiplier: number,
  normalizedBaseSets: readonly CustomSetSlotState[],
  topN: number,
): CollectibleOptimizeCandidate[] {
  const positive = pool.filter(
    (c) =>
      c.multiplier > baselineMultiplier * REL_EPS &&
      (c.starChanges.length > 0 || c.customSetChanges.length > 0),
  );

  positive.sort(
    (a, b) =>
      b.multiplier - a.multiplier ||
      a.deconstructorsUsed - b.deconstructorsUsed ||
      a.netStarShards - b.netStarShards ||
      a.customSetHeartsUsed - b.customSetHeartsUsed ||
      a.customSetShardsUsed - b.customSetShardsUsed,
  );

  const unique: CollectibleOptimizeCandidate[] = [];
  const seen = new Set<string>();
  for (const c of positive) {
    const key = semanticCandidateKey(c, normalizedBaseSets);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
  }

  // 帕累托非支配优先（#1 绝对最高战力 + 更省任意一种材料的阶梯方案），不足 topN 再按战力补齐异构备选
  const pareto: CollectibleOptimizeCandidate[] = [];
  const dominatedRest: CollectibleOptimizeCandidate[] = [];
  for (let i = 0; i < unique.length; i++) {
    const c = unique[i];
    let dominated = false;
    for (let j = 0; j < i; j++) {
      const b = unique[j];
      if (
        b.multiplier >= c.multiplier * (1 - 1e-9) &&
        b.netStarShards <= c.netStarShards &&
        b.deconstructorsUsed <= c.deconstructorsUsed &&
        b.customSetShardsUsed <= c.customSetShardsUsed &&
        b.customSetHeartsUsed <= c.customSetHeartsUsed
      ) {
        dominated = true;
        break;
      }
    }
    if (!dominated) pareto.push(c);
    else dominatedRest.push(c);
  }

  const out = pareto.slice(0, topN);
  for (let i = 0; i < dominatedRest.length && out.length < topN; i++) {
    out.push(dominatedRest[i]);
  }
  out.sort(
    (a, b) =>
      b.multiplier - a.multiplier ||
      a.deconstructorsUsed - b.deconstructorsUsed ||
      a.netStarShards - b.netStarShards ||
      a.customSetHeartsUsed - b.customSetHeartsUsed ||
      a.customSetShardsUsed - b.customSetShardsUsed,
  );
  return out;
}

export async function runCollectibleJointOptimizerAsync(
  input: CollectibleJointOptimizeInput,
  hooks: TimeSliceOptions & {
    onProgress?: (p: CollectibleOptimizeProgress) => void;
    runners?: CollectibleJointRunners;
  } = {},
): Promise<CollectibleOptimizeResult | null> {
  const startedAt = nowMs();
  const totalStarShards = Math.max(0, Math.floor(input.totalStarShards));
  const deconstructors = Math.max(0, Math.floor(input.deconstructors));
  const optimizeCustomSets = Boolean(input.reassignCustomSets);
  const customSetShards = optimizeCustomSets ? Math.max(0, Math.floor(input.customSetShards)) : 0;
  const customSetHearts = optimizeCustomSets ? Math.max(0, Math.floor(input.customSetHearts)) : 0;
  const topN = Math.max(1, input.topN ?? 5);

  const hasStarBudget = totalStarShards > 0 || deconstructors > 0;
  const hasCustomSetBudget = optimizeCustomSets && (customSetShards > 0 || customSetHearts > 0);
  const wantCustomSets = optimizeCustomSets;

  const runStars = hooks.runners?.runStarsOptimizer ?? runCollectibleStarsOptimizerAsync;
  const runCustomSets = hooks.runners?.runCustomSetsOptimizer ?? runCustomSetsOptimizerAsync;
  const usingDefaultRunners =
    runStars === runCollectibleStarsOptimizerAsync &&
    runCustomSets === runCustomSetsOptimizerAsync;

  // 单次构建全局共享快速求值器，整个三阶段零重复编译
  const sharedFastEval = usingDefaultRunners
    ? createCollectibleFastEvaluator(input.loadout, input.baseContext)
    : undefined;
  const normalizedBaseSets = normalizeCustomSets(input.currentCustomSets);

  const sliceHooks: TimeSliceOptions = {
    chunkMs: hooks.chunkMs,
    isCancelled: hooks.isCancelled,
    isPaused: hooks.isPaused,
  };

  if (!hasStarBudget && !wantCustomSets) {
    const baseMult = sharedFastEval
      ? sharedFastEval.evaluate(input.collectibles, normalizedBaseSets)
      : 0;
    return {
      baselineMultiplier: baseMult,
      candidates: [],
      elapsedMs: nowMs() - startedAt,
      evaluated: 0,
    };
  }

  // ==================== 模式 1：仅自定义典藏开槽/强化/免费重排 ====================
  if (!hasStarBudget) {
    const csRes = await runCustomSets(
      {
        loadout: input.loadout,
        baseContext: input.baseContext,
        collectibles: input.collectibles,
        currentCustomSets: normalizedBaseSets,
        shardsBudget: customSetShards,
        heartsBudget: customSetHearts,
        topN: topN + 1,
        fastEvaluator: sharedFastEval,
      },
      {
        ...sliceHooks,
        onProgress: (p) => {
          hooks.onProgress?.({
            phase: 'customSets',
            percent: p.percent,
            evaluated: p.evaluated,
            elapsedMs: nowMs() - startedAt,
          });
        },
      },
    );
    if (!csRes) return null;

    const mapped: CollectibleOptimizeCandidate[] = csRes.candidates.map((c) => ({
      starChanges: [],
      netStarShards: 0,
      starPeak: 0,
      deconstructorsUsed: 0,
      customSetChanges: c.changes,
      customSetShardsUsed: c.shards,
      customSetHeartsUsed: c.hearts,
      nextCustomSets: c.customSets,
      multiplier: c.multiplier,
      gainPercent: c.gainPercent,
    }));

    return {
      baselineMultiplier: csRes.baselineMultiplier,
      candidates: rankAndSelectCandidates(
        mapped,
        csRes.baselineMultiplier,
        normalizedBaseSets,
        topN,
      ),
      elapsedMs: nowMs() - startedAt,
      evaluated: csRes.evaluated,
    };
  }

  const mapStarCand = (
    c: CollectibleStarsOptimizeCandidate,
    baselineMultiplier: number,
  ): CollectibleOptimizeCandidate => ({
    starChanges: c.changes,
    netStarShards: c.netShards,
    starPeak: c.peak,
    deconstructorsUsed: c.deconstructorsUsed,
    nextLegendStars: c.nextLegendStars,
    customSetChanges: c.customSetChanges ?? [],
    customSetShardsUsed: 0,
    customSetHeartsUsed: 0,
    nextCustomSets: c.nextCustomSets,
    multiplier: c.multiplier,
    gainPercent:
      baselineMultiplier > 0
        ? ((c.multiplier - baselineMultiplier) / baselineMultiplier) * 100
        : 0,
  });

  // ==================== 模式 2：仅红品升降星/拆解（按需联动免费自定义重排） ====================
  if (!hasCustomSetBudget) {
    const starsRes = await runStars(
      {
        loadout: input.loadout,
        baseContext: input.baseContext,
        collectibles: input.collectibles,
        currentCustomSets: normalizedBaseSets,
        shards: totalStarShards,
        deconstructors,
        reassignCustomSets: input.reassignCustomSets,
        topN: topN + 1,
        fastEvaluator: sharedFastEval,
      },
      {
        ...sliceHooks,
        onProgress: (p) => {
          hooks.onProgress?.({
            phase: p.phase,
            percent: p.percent,
            evaluated: p.evaluated,
            elapsedMs: nowMs() - startedAt,
          });
        },
      },
    );
    if (!starsRes) return null;

    let totalEvaluated = starsRes.evaluated;
    const baselineMultiplier = starsRes.baselineMultiplier;
    const pool = starsRes.candidates.map((c) => mapStarCand(c, baselineMultiplier));

    // 若碎片不足以升星（如仅填了 10 碎片）但开启了免费重排，兜底跑一次 0 预算自定义重排
    if (pool.length === 0 && input.reassignCustomSets) {
      const csRes = await runCustomSets(
        {
          loadout: input.loadout,
          baseContext: input.baseContext,
          collectibles: input.collectibles,
          currentCustomSets: normalizedBaseSets,
          shardsBudget: 0,
          heartsBudget: 0,
          topN: topN + 1,
          fastEvaluator: sharedFastEval,
        },
        {
          ...sliceHooks,
          onProgress: (p) => {
            hooks.onProgress?.({
              phase: 'reassign',
              percent: Math.max(90, p.percent),
              evaluated: totalEvaluated + p.evaluated,
              elapsedMs: nowMs() - startedAt,
            });
          },
        },
      );
      if (!csRes) return null;
      totalEvaluated += csRes.evaluated;
      for (const c of csRes.candidates) {
        pool.push({
          starChanges: [],
          netStarShards: 0,
          starPeak: 0,
          deconstructorsUsed: 0,
          customSetChanges: c.changes,
          customSetShardsUsed: c.shards,
          customSetHeartsUsed: c.hearts,
          nextCustomSets: c.customSets,
          multiplier: c.multiplier,
          gainPercent:
            baselineMultiplier > 0
              ? ((c.multiplier - baselineMultiplier) / baselineMultiplier) * 100
              : 0,
        });
      }
    }

    return {
      baselineMultiplier,
      candidates: rankAndSelectCandidates(pool, baselineMultiplier, normalizedBaseSets, topN),
      elapsedMs: nowMs() - startedAt,
      evaluated: totalEvaluated,
    };
  }

  // ==================== 模式 3：双向三阶段全材料联合优化 ====================
  let totalEvaluated = 0;

  // Stage 0 (0% ~ 14%)：先用当前收藏品快速预判收藏之心 + 高级收藏之心可解锁的目标 (depth, level) 与摆放
  const preCsRes = await runCustomSets(
    {
      loadout: input.loadout,
      baseContext: input.baseContext,
      collectibles: input.collectibles,
      currentCustomSets: normalizedBaseSets,
      shardsBudget: customSetShards,
      heartsBudget: customSetHearts,
      topN: 3,
      maxStructures: 140,
      polishRestarts: 2,
      fastEvaluator: sharedFastEval,
    },
    {
      ...sliceHooks,
      onProgress: (p) => {
        hooks.onProgress?.({
          phase: 'customSets',
          percent: Math.round(p.percent * 0.14),
          evaluated: p.evaluated,
          elapsedMs: nowMs() - startedAt,
        });
      },
    },
  );
  if (!preCsRes) return null;
  totalEvaluated += preCsRes.evaluated;

  const baselineMultiplier = preCsRes.baselineMultiplier;
  const combinedPool: CollectibleOptimizeCandidate[] = [];

  // 将 0 红碎片消耗的纯自定义升级方案纳入候选池（既是省碎片帕累托基准，也是红碎片不足时的保底）
  for (const csCand of preCsRes.candidates) {
    combinedPool.push({
      starChanges: [],
      netStarShards: 0,
      starPeak: 0,
      deconstructorsUsed: 0,
      customSetChanges: csCand.changes,
      customSetShardsUsed: csCand.shards,
      customSetHeartsUsed: csCand.hearts,
      nextCustomSets: csCand.customSets,
      multiplier: csCand.multiplier,
      gainPercent:
        baselineMultiplier > 0
          ? ((csCand.multiplier - baselineMultiplier) / baselineMultiplier) * 100
          : 0,
    });
  }

  const projectedSetsForStarSearch =
    preCsRes.candidates.length > 0 ? preCsRes.candidates[0].customSets : normalizedBaseSets;
  const projectedTargetStructure = preCsRes.maxAffordableStructure;

  // Stage 1 (14% ~ 68%)：面向目标自定义结构执行红品升降星 / 拆解 / 0★->1★ 补位搜索
  const starsRes = await runStars(
    {
      loadout: input.loadout,
      baseContext: input.baseContext,
      collectibles: input.collectibles,
      currentCustomSets: projectedSetsForStarSearch,
      projectedTargetStructure,
      shards: totalStarShards,
      deconstructors,
      reassignCustomSets: false,
      topN: 6,
      fastEvaluator: sharedFastEval,
    },
    {
      ...sliceHooks,
      onProgress: (p) => {
        hooks.onProgress?.({
          phase: p.phase,
          percent: 14 + Math.round(p.percent * 0.54),
          evaluated: totalEvaluated + p.evaluated,
          elapsedMs: nowMs() - startedAt,
        });
      },
    },
  );
  if (!starsRes) return null;
  totalEvaluated += starsRes.evaluated;

  // 同步记录每个星级种子在“0 收藏之心/高级心消耗”下的表现，供帕累托比选
  for (const sc of starsRes.candidates) {
    const nextCols: Record<string, CollectibleEntryConfig> = { ...input.collectibles };
    for (const id of LEGEND_COLLECTIBLE_IDS) {
      nextCols[id] = { stars: sc.nextLegendStars[id] };
    }
    if (input.reassignCustomSets && sharedFastEval) {
      const freeRe = reassignCustomSetsBest({
        loadout: input.loadout,
        baseContext: input.baseContext,
        collectibles: nextCols,
        currentCustomSets: normalizedBaseSets,
        restarts: 4,
        fastEvaluator: sharedFastEval,
      });
      const mult = freeRe.changes.length > 0 ? freeRe.multiplier : freeRe.baselineMultiplier;
      if (mult > baselineMultiplier * REL_EPS) {
        combinedPool.push({
          starChanges: sc.changes,
          netStarShards: sc.netShards,
          starPeak: sc.peak,
          deconstructorsUsed: sc.deconstructorsUsed,
          nextLegendStars: sc.nextLegendStars,
          customSetChanges: freeRe.changes,
          customSetShardsUsed: 0,
          customSetHeartsUsed: 0,
          nextCustomSets: freeRe.changes.length > 0 ? freeRe.customSets : undefined,
          multiplier: mult,
          gainPercent:
            baselineMultiplier > 0
              ? ((mult - baselineMultiplier) / baselineMultiplier) * 100
              : 0,
        });
      }
    } else if (sharedFastEval) {
      const mult = sharedFastEval.evaluate(nextCols, normalizedBaseSets);
      if (mult > baselineMultiplier * REL_EPS) {
        combinedPool.push({
          starChanges: sc.changes,
          netStarShards: sc.netShards,
          starPeak: sc.peak,
          deconstructorsUsed: sc.deconstructorsUsed,
          nextLegendStars: sc.nextLegendStars,
          customSetChanges: [],
          customSetShardsUsed: 0,
          customSetHeartsUsed: 0,
          multiplier: mult,
          gainPercent:
            baselineMultiplier > 0
              ? ((mult - baselineMultiplier) / baselineMultiplier) * 100
              : 0,
        });
      }
    } else {
      combinedPool.push(mapStarCand(sc, baselineMultiplier));
    }
  }

  // Stage 2 (68% ~ 100%)：选取 Top 2 最高战力星级种子 + 1 个最省碎片/拆解器的阶梯种子进行完整自定义精排
  const selectedStarSeeds: CollectibleStarsOptimizeCandidate[] = [];
  const pickedStarKeys = new Set<string>();
  for (let i = 0; i < starsRes.candidates.length && selectedStarSeeds.length < 2; i++) {
    const sc = starsRes.candidates[i];
    const k = LEGEND_COLLECTIBLE_IDS.map((id) => sc.nextLegendStars[id]).join(',');
    if (!pickedStarKeys.has(k)) {
      pickedStarKeys.add(k);
      selectedStarSeeds.push(sc);
    }
  }
  if (starsRes.candidates.length > 2) {
    const cheapest = starsRes.candidates
      .slice()
      .sort(
        (a, b) =>
          a.deconstructorsUsed - b.deconstructorsUsed ||
          a.netShards - b.netShards ||
          b.multiplier - a.multiplier,
      )[0];
    if (cheapest) {
      const k = LEGEND_COLLECTIBLE_IDS.map((id) => cheapest.nextLegendStars[id]).join(',');
      if (!pickedStarKeys.has(k)) {
        pickedStarKeys.add(k);
        selectedStarSeeds.push(cheapest);
      }
    }
  }

  const bases: Array<{
    starCand: CollectibleStarsOptimizeCandidate | null;
    cols: Record<string, CollectibleEntryConfig>;
  }> = [];

  for (const sc of selectedStarSeeds) {
    const cols: Record<string, CollectibleEntryConfig> = { ...input.collectibles };
    for (const id of LEGEND_COLLECTIBLE_IDS) {
      cols[id] = { stars: sc.nextLegendStars[id] };
    }
    bases.push({ starCand: sc, cols });
  }
  if (bases.length === 0) {
    // Stage 0 仅跑了快速预判，若无有效星级候选则补一次完整精排
    bases.push({ starCand: null, cols: input.collectibles });
  }

  for (let bi = 0; bi < bases.length; bi++) {
    if (hooks.isCancelled?.()) return null;
    const seed = bases[bi];
    const csRes = await runCustomSets(
      {
        loadout: input.loadout,
        baseContext: input.baseContext,
        collectibles: seed.cols,
        currentCustomSets: normalizedBaseSets,
        shardsBudget: customSetShards,
        heartsBudget: customSetHearts,
        topN: 3,
        maxStructures: 160,
        polishRestarts: 4,
        fastEvaluator: sharedFastEval,
      },
      {
        ...sliceHooks,
        onProgress: (p) => {
          const stagePct = 68 + Math.round(((bi + p.percent / 100) / bases.length) * 32);
          hooks.onProgress?.({
            phase: 'customSets',
            percent: Math.min(100, stagePct),
            evaluated: totalEvaluated + p.evaluated,
            elapsedMs: nowMs() - startedAt,
          });
        },
      },
    );
    if (!csRes) return null;
    totalEvaluated += csRes.evaluated;

    const sc = seed.starCand;
    for (const csCand of csRes.candidates) {
      if (csCand.multiplier <= baselineMultiplier * REL_EPS) continue;
      combinedPool.push({
        starChanges: sc ? sc.changes : [],
        netStarShards: sc ? sc.netShards : 0,
        starPeak: sc ? sc.peak : 0,
        deconstructorsUsed: sc ? sc.deconstructorsUsed : 0,
        nextLegendStars: sc ? sc.nextLegendStars : undefined,
        customSetChanges: csCand.changes,
        customSetShardsUsed: csCand.shards,
        customSetHeartsUsed: csCand.hearts,
        nextCustomSets: csCand.customSets,
        multiplier: csCand.multiplier,
        gainPercent:
          baselineMultiplier > 0
            ? ((csCand.multiplier - baselineMultiplier) / baselineMultiplier) * 100
            : 0,
      });
    }
  }

  const finalCandidates = rankAndSelectCandidates(
    combinedPool,
    baselineMultiplier,
    normalizedBaseSets,
    topN,
  );

  hooks.onProgress?.({
    phase: 'customSets',
    percent: 100,
    evaluated: totalEvaluated,
    elapsedMs: nowMs() - startedAt,
  });

  return {
    baselineMultiplier,
    candidates: finalCandidates,
    elapsedMs: nowMs() - startedAt,
    evaluated: totalEvaluated,
  };
}

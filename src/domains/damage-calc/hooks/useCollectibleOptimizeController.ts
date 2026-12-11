import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import {
  LEGEND_COLLECTIBLE_IDS,
  SHARDS_PER_COLLECTIBLE_CHEST,
  type LegendCollectibleId,
} from '../constants/collectible-database';
import type { CombatContext } from '../engine/multiplier';
import {
  runCollectibleStarsOptimizerAsync,
  type CollectibleStarChange,
  type CollectibleStarsOptimizeCandidate,
} from '../optimizer/collectible-stars-optimizer';
import {
  runCustomSetsOptimizerAsync,
  type CustomSetDiffEntry,
  type CustomSetSlotState,
} from '../optimizer/custom-sets-optimizer';
import type {
  CollectibleOptConfigState,
  PersistedDamageCalcState,
} from '../state/schema';
import {
  readOptimizeCache,
  sliceFingerprint,
  writeOptimizeCache,
  type OptimizeCacheConfig,
} from '../state/optimize-result-cache';
import type { CollectibleEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';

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

export interface UseCollectibleOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runStarsOptimizer?: typeof runCollectibleStarsOptimizerAsync;
  runCustomSetsOptimizer?: typeof runCustomSetsOptimizerAsync;
  cache?: OptimizeCacheConfig;
}

interface CollectibleOptCachePayload {
  result: CollectibleOptimizeResult;
  selectedIdx: number;
  appliedIdx: number;
  appliedFingerprint: string | null;
  baselineCollectibles: PersistedDamageCalcState['collectibles'] | null;
}

function isCollectibleOptCachePayload(raw: unknown): raw is CollectibleOptCachePayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!obj.result || typeof obj.result !== 'object') return false;
  const r = obj.result as Record<string, unknown>;
  return Array.isArray(r.candidates) && r.candidates.length > 0;
}

const INIT_PROGRESS: CollectibleOptimizeProgress = {
  phase: 'beam',
  percent: 0,
  evaluated: 0,
  elapsedMs: 0,
};

function candidateDedupKey(c: CollectibleOptimizeCandidate): string {
  const starPart = c.nextLegendStars
    ? LEGEND_COLLECTIBLE_IDS.map((id) => c.nextLegendStars![id]).join(',')
    : 'base';
  const setPart = c.nextCustomSets
    ? c.nextCustomSets.map((s) => `${s.level}:${s.collectibles.join('/')}`).join('|')
    : 'base';
  return `${starPart}#${setPart}`;
}

export function useCollectibleOptimizeController({
  platform,
  state,
  evalContext,
  persistState,
  closeSheet,
  runStarsOptimizer = runCollectibleStarsOptimizerAsync,
  runCustomSetsOptimizer = runCustomSetsOptimizerAsync,
  cache,
}: UseCollectibleOptimizeControllerParams) {
  const [initialCache] = useState(() =>
    readOptimizeCache(cache, 'collectible', isCollectibleOptCachePayload),
  );
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<CollectibleOptimizeProgress>(INIT_PROGRESS);
  const [result, setResult] = useState<CollectibleOptimizeResult | null>(
    () => initialCache?.result ?? null,
  );
  const [selectedIdx, setSelectedIdx] = useState(() => {
    if (!initialCache) return 0;
    return Math.min(
      Math.max(0, initialCache.selectedIdx),
      initialCache.result.candidates.length - 1,
    );
  });
  const [storedAppliedIdx, setStoredAppliedIdx] = useState(
    () => initialCache?.appliedIdx ?? -1,
  );
  const [appliedFingerprint, setAppliedFingerprint] = useState<string | null>(
    () => initialCache?.appliedFingerprint ?? null,
  );
  const [baselineCollectibles, setBaselineCollectibles] = useState<
    PersistedDamageCalcState['collectibles'] | null
  >(() => initialCache?.baselineCollectibles ?? null);
  const [errorText, setErrorText] = useState('');

  const appliedIdx = useMemo(() => {
    if (storedAppliedIdx < 0 || !appliedFingerprint) return -1;
    return sliceFingerprint(state.collectibles) === appliedFingerprint ? storedAppliedIdx : -1;
  }, [storedAppliedIdx, appliedFingerprint, state.collectibles]);

  useEffect(() => {
    if (!result || result.candidates.length === 0) {
      writeOptimizeCache(cache, 'collectible', null);
      return;
    }
    writeOptimizeCache<CollectibleOptCachePayload>(cache, 'collectible', {
      result,
      selectedIdx,
      appliedIdx: storedAppliedIdx,
      appliedFingerprint,
      baselineCollectibles,
    });
  }, [
    cache,
    result,
    selectedIdx,
    storedAppliedIdx,
    appliedFingerprint,
    baselineCollectibles,
  ]);

  const cancelledRef = useRef(false);
  const pausedRef = useRef(false);
  const runSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const patchCollectibleOpt = useCallback(
    (patch: Partial<CollectibleOptConfigState>) => {
      persistState({
        ...state,
        collectibleOpt: {
          ...state.collectibleOpt,
          ...patch,
        },
      });
    },
    [state, persistState],
  );

  const cancelRunning = useCallback(() => {
    cancelledRef.current = true;
    pausedRef.current = false;
    runSeqRef.current += 1;
    setRunning(false);
    setPaused(false);
  }, []);

  const togglePause = useCallback(() => {
    if (!running) return;
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  }, [running]);

  const clearResult = useCallback(() => {
    setResult(null);
    setSelectedIdx(0);
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    setBaselineCollectibles(state.collectibles);
    setErrorText('');
  }, [state.collectibles]);

  const startOptimize = useCallback(async () => {
    const opt = state.collectibleOpt;
    const totalStarShards =
      Math.max(0, Math.floor(opt.starsShards)) +
      Math.max(0, Math.floor(opt.legendChests)) * SHARDS_PER_COLLECTIBLE_CHEST;
    const hasStarBudget = totalStarShards > 0 || opt.deconstructors > 0;
    const hasCustomSetBudget = opt.customSetShards > 0 || opt.customSetHearts > 0;
    const wantCustomSets = hasCustomSetBudget || opt.reassignCustomSets;

    if (!hasStarBudget && !wantCustomSets) {
      platform.feedback.toast('请输入优化预算或开启自定义收藏品重新排列');
      return;
    }

    const seq = ++runSeqRef.current;
    const startedAt = nowMs();
    cancelledRef.current = false;
    pausedRef.current = false;
    setRunning(true);
    setPaused(false);
    setErrorText('');
    setResult(null);
    setSelectedIdx(0);
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    setBaselineCollectibles(state.collectibles);
    setProgress({
      ...INIT_PROGRESS,
      phase: hasStarBudget ? 'beam' : 'customSets',
    });

    const isCancelled = () => cancelledRef.current || runSeqRef.current !== seq;
    const isPaused = () => pausedRef.current;
    const baseCollectibles = evalContext.accountProfile?.collectibles ?? {};

    try {
      // 场景 1：仅优化自定义收藏品（未填红碎片/宝箱/拆解器）
      if (!hasStarBudget) {
        const csRes = await runCustomSetsOptimizer(
          {
            loadout: state.loadout,
            baseContext: evalContext,
            collectibles: baseCollectibles,
            currentCustomSets: state.collectibles.customSets,
            shardsBudget: opt.customSetShards,
            heartsBudget: opt.customSetHearts,
            topN: 6,
          },
          {
            chunkMs: 12,
            isCancelled,
            isPaused,
            onProgress: (p) => {
              if (runSeqRef.current === seq) {
                setProgress({
                  phase: 'customSets',
                  percent: p.percent,
                  evaluated: p.evaluated,
                  elapsedMs: nowMs() - startedAt,
                });
              }
            },
          },
        );

        if (runSeqRef.current !== seq) return;
        setRunning(false);
        setPaused(false);
        if (!csRes) return;
        if (csRes.candidates.length === 0) {
          setErrorText('当前预算下自定义收藏品已是最优配置，或尚未解锁足够的可入组收藏品。');
          return;
        }
        setResult({
          baselineMultiplier: csRes.baselineMultiplier,
          candidates: csRes.candidates.map((c) => ({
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
          })),
          elapsedMs: nowMs() - startedAt,
          evaluated: csRes.evaluated,
        });
        setSelectedIdx(0);
        return;
      }

      // 场景 2：含红品升星/拆解（按需联动免费重排或收藏之心/高级收藏之心预算优化）
      const starProgressScale = hasCustomSetBudget ? 0.65 : 1;
      const starsRes = await runStarsOptimizer(
        {
          loadout: state.loadout,
          baseContext: evalContext,
          collectibles: baseCollectibles,
          currentCustomSets: state.collectibles.customSets,
          shards: totalStarShards,
          deconstructors: opt.deconstructors,
          reassignCustomSets: !hasCustomSetBudget && opt.reassignCustomSets,
          topN: 6,
        },
        {
          chunkMs: 12,
          isCancelled,
          isPaused,
          onProgress: (p) => {
            if (runSeqRef.current === seq) {
              setProgress({
                phase: p.phase,
                percent: Math.round(p.percent * starProgressScale),
                evaluated: p.evaluated,
                elapsedMs: nowMs() - startedAt,
              });
            }
          },
        },
      );

      if (runSeqRef.current !== seq) return;
      if (!starsRes) {
        setRunning(false);
        setPaused(false);
        return;
      }

      const baselineMultiplier = starsRes.baselineMultiplier;
      let totalEvaluated = starsRes.evaluated;

      const mapStarCand = (c: CollectibleStarsOptimizeCandidate): CollectibleOptimizeCandidate => ({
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
        gainPercent: c.gainPercent,
      });

      // 场景 2a：未填写收藏之心/高级收藏之心预算
      if (!hasCustomSetBudget) {
        if (starsRes.candidates.length > 0) {
          setRunning(false);
          setPaused(false);
          setResult({
            baselineMultiplier,
            candidates: starsRes.candidates.map(mapStarCand),
            elapsedMs: nowMs() - startedAt,
            evaluated: totalEvaluated,
          });
          setSelectedIdx(0);
          return;
        }

        // 若红品预算不足以升星但开启了自定义收藏品重排，兜底尝试免费重排
        if (opt.reassignCustomSets) {
          const csRes = await runCustomSetsOptimizer(
            {
              loadout: state.loadout,
              baseContext: evalContext,
              collectibles: baseCollectibles,
              currentCustomSets: state.collectibles.customSets,
              shardsBudget: 0,
              heartsBudget: 0,
              topN: 6,
            },
            {
              chunkMs: 12,
              isCancelled,
              isPaused,
              onProgress: (p) => {
                if (runSeqRef.current === seq) {
                  setProgress({
                    phase: 'reassign',
                    percent: Math.max(90, p.percent),
                    evaluated: totalEvaluated + p.evaluated,
                    elapsedMs: nowMs() - startedAt,
                  });
                }
              },
            },
          );
          if (runSeqRef.current !== seq) return;
          setRunning(false);
          setPaused(false);
          if (csRes && csRes.candidates.length > 0) {
            setResult({
              baselineMultiplier,
              candidates: csRes.candidates.map((c) => ({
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
              })),
              elapsedMs: nowMs() - startedAt,
              evaluated: totalEvaluated + csRes.evaluated,
            });
            setSelectedIdx(0);
            return;
          }
        } else {
          setRunning(false);
          setPaused(false);
        }

        setErrorText('当前预算下暂无更优的收藏品配置方案，可尝试增加碎片、宝箱或拆解器数量。');
        return;
      }

      // 场景 2b：同时存在红品升星预算与自定义收藏品预算（两阶段联合优化）
      const combinedPool: CollectibleOptimizeCandidate[] = starsRes.candidates.map(mapStarCand);
      const bases: Array<{
        starCand: CollectibleStarsOptimizeCandidate | null;
        cols: Record<string, CollectibleEntryConfig>;
      }> = [];

      const topStarSeeds = starsRes.candidates.slice(0, 3);
      for (const sc of topStarSeeds) {
        const cols: Record<string, CollectibleEntryConfig> = { ...baseCollectibles };
        for (const id of LEGEND_COLLECTIBLE_IDS) {
          cols[id] = { stars: sc.nextLegendStars[id] };
        }
        bases.push({ starCand: sc, cols });
      }
      if (bases.length === 0) {
        bases.push({ starCand: null, cols: baseCollectibles });
      }

      for (let bi = 0; bi < bases.length; bi++) {
        if (isCancelled()) return;
        const seed = bases[bi];
        const csRes = await runCustomSetsOptimizer(
          {
            loadout: state.loadout,
            baseContext: evalContext,
            collectibles: seed.cols,
            currentCustomSets: state.collectibles.customSets,
            shardsBudget: opt.customSetShards,
            heartsBudget: opt.customSetHearts,
            topN: 3,
          },
          {
            chunkMs: 12,
            isCancelled,
            isPaused,
            onProgress: (p) => {
              if (runSeqRef.current === seq) {
                const stagePct = 65 + Math.round(((bi + p.percent / 100) / bases.length) * 35);
                setProgress({
                  phase: 'customSets',
                  percent: Math.min(100, stagePct),
                  evaluated: totalEvaluated + p.evaluated,
                  elapsedMs: nowMs() - startedAt,
                });
              }
            },
          },
        );
        if (runSeqRef.current !== seq) return;
        if (!csRes) {
          setRunning(false);
          setPaused(false);
          return;
        }
        totalEvaluated += csRes.evaluated;

        for (const csCand of csRes.candidates) {
          if (csCand.multiplier <= baselineMultiplier * (1 + 1e-9)) continue;
          const sc = seed.starCand;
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

      if (runSeqRef.current !== seq) return;
      setRunning(false);
      setPaused(false);

      combinedPool.sort(
        (a, b) =>
          b.multiplier - a.multiplier ||
          a.netStarShards - b.netStarShards ||
          a.customSetHeartsUsed - b.customSetHeartsUsed ||
          a.customSetShardsUsed - b.customSetShardsUsed,
      );

      const uniqueCandidates: CollectibleOptimizeCandidate[] = [];
      const seenKeys = new Set<string>();
      for (const c of combinedPool) {
        const key = candidateDedupKey(c);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        uniqueCandidates.push(c);
        if (uniqueCandidates.length >= 5) break;
      }

      if (uniqueCandidates.length === 0) {
        setErrorText('当前预算下暂无更优的收藏品配置方案，可尝试增加预算。');
        return;
      }

      setProgress({
        phase: 'customSets',
        percent: 100,
        evaluated: totalEvaluated,
        elapsedMs: nowMs() - startedAt,
      });
      setResult({
        baselineMultiplier,
        candidates: uniqueCandidates,
        elapsedMs: nowMs() - startedAt,
        evaluated: totalEvaluated,
      });
      setSelectedIdx(0);
    } catch (err) {
      if (runSeqRef.current !== seq) return;
      setRunning(false);
      setPaused(false);
      setErrorText(err instanceof Error ? err.message : '收藏品优化异常，请重试');
    }
  }, [state, evalContext, platform, runStarsOptimizer, runCustomSetsOptimizer]);

  const applyResult = useCallback(
    (idx = selectedIdx) => {
      const cand = result?.candidates[idx];
      if (!cand) return;
      const baseCols = baselineCollectibles ?? state.collectibles;

      const nextStars = cand.nextLegendStars
        ? { ...baseCols.stars, ...cand.nextLegendStars }
        : baseCols.stars;

      const nextCollectibles = {
        ...baseCols,
        stars: nextStars,
        customSets: cand.nextCustomSets ?? baseCols.customSets,
      };
      persistState({
        ...state,
        collectibles: nextCollectibles,
      });
      setSelectedIdx(idx);
      setStoredAppliedIdx(idx);
      setAppliedFingerprint(sliceFingerprint(nextCollectibles));
      closeSheet();
      platform.feedback.toast(`已应用收藏品方案 ${idx + 1}`, 'success');
    },
    [selectedIdx, result, baselineCollectibles, state, persistState, closeSheet, platform],
  );

  const selectAppliedPlan = useCallback(
    (idx: number) => {
      const cand = result?.candidates[idx];
      if (!cand) return;
      const baseCols = baselineCollectibles ?? state.collectibles;
      const nextStars = cand.nextLegendStars
        ? { ...baseCols.stars, ...cand.nextLegendStars }
        : baseCols.stars;
      const nextCollectibles = {
        ...baseCols,
        stars: nextStars,
        customSets: cand.nextCustomSets ?? baseCols.customSets,
      };
      persistState({
        ...state,
        collectibles: nextCollectibles,
      });
      setSelectedIdx(idx);
      setStoredAppliedIdx(idx);
      setAppliedFingerprint(sliceFingerprint(nextCollectibles));
    },
    [result, baselineCollectibles, state, persistState],
  );

  const restoreBaseline = useCallback(() => {
    if (!baselineCollectibles) return;
    persistState({ ...state, collectibles: baselineCollectibles });
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    platform.feedback.toast('已还原至优化前收藏品配置');
  }, [baselineCollectibles, state, persistState, platform]);

  return {
    running,
    paused,
    progress,
    result,
    selectedIdx,
    setSelectedIdx,
    appliedIdx,
    baselineCollectibles,
    errorText,
    patchCollectibleOpt,
    startOptimize,
    togglePause,
    cancelRunning,
    clearResult,
    applyResult,
    selectAppliedPlan,
    restoreBaseline,
  };
}

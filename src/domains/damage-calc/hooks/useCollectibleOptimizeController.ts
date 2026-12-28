import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import { SHARDS_PER_COLLECTIBLE_CHEST } from '../constants/collectible-database';
import type { CombatContext } from '../engine/multiplier';
import {
  runCollectibleJointOptimizerAsync,
  type CollectibleOptimizeCandidate,
  type CollectibleOptimizeProgress,
  type CollectibleOptimizeResult,
} from '../optimizer/collectible-joint-optimizer';
import { runCollectibleStarsOptimizerAsync } from '../optimizer/collectible-stars-optimizer';
import { runCustomSetsOptimizerAsync } from '../optimizer/custom-sets-optimizer';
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
import { nowMs } from '../utils/now';

export type {
  CollectibleOptimizeCandidate,
  CollectibleOptimizeProgress,
  CollectibleOptimizeResult,
};

export interface UseCollectibleOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runJointOptimizer?: typeof runCollectibleJointOptimizerAsync;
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

export function useCollectibleOptimizeController({
  platform,
  state,
  evalContext,
  persistState,
  closeSheet,
  runJointOptimizer,
  runStarsOptimizer,
  runCustomSetsOptimizer,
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
    const optimizeCustomSets = Boolean(opt.reassignCustomSets);
    const effectiveCustomSetShards = optimizeCustomSets ? opt.customSetShards : 0;
    const effectiveCustomSetHearts = optimizeCustomSets ? opt.customSetHearts : 0;
    const hasCustomSetBudget =
      optimizeCustomSets && (effectiveCustomSetShards > 0 || effectiveCustomSetHearts > 0);
    const wantCustomSets = optimizeCustomSets;

    if (!hasStarBudget && !wantCustomSets) {
      platform.feedback.toast('请输入优化预算或开启自定义典藏优化');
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
      phase: hasStarBudget && !hasCustomSetBudget ? 'beam' : 'customSets',
    });

    const isCancelled = () => cancelledRef.current || runSeqRef.current !== seq;
    const isPaused = () => pausedRef.current;
    const baseCollectibles = evalContext.accountProfile?.collectibles ?? {};

    const jointInput = {
      loadout: state.loadout,
      baseContext: evalContext,
      collectibles: baseCollectibles,
      currentCustomSets: state.collectibles.customSets,
      totalStarShards,
      deconstructors: opt.deconstructors,
      reassignCustomSets: optimizeCustomSets,
      customSetShards: effectiveCustomSetShards,
      customSetHearts: effectiveCustomSetHearts,
      topN: 5,
    };

    try {
      const hasCustomSubRunners =
        !runJointOptimizer && Boolean(runStarsOptimizer || runCustomSetsOptimizer);

      const jointRes = hasCustomSubRunners
        ? await runCollectibleJointOptimizerAsync(jointInput, {
            chunkMs: 12,
            isCancelled,
            isPaused,
            runners: {
              runStarsOptimizer,
              runCustomSetsOptimizer,
            },
            onProgress: (p) => {
              if (runSeqRef.current === seq) {
                setProgress({
                  phase: p.phase,
                  percent: p.percent,
                  evaluated: p.evaluated,
                  elapsedMs: nowMs() - startedAt,
                });
              }
            },
          })
        : await (runJointOptimizer ?? runCollectibleJointOptimizerAsync)(jointInput, {
            chunkMs: 16,
            isCancelled,
            isPaused,
            onProgress: (p) => {
              if (runSeqRef.current === seq) {
                setProgress({
                  phase: p.phase,
                  percent: p.percent,
                  evaluated: p.evaluated,
                  elapsedMs: nowMs() - startedAt,
                });
              }
            },
          });

      if (runSeqRef.current !== seq) return;
      setRunning(false);
      setPaused(false);
      if (!jointRes) return;

      if (jointRes.candidates.length === 0) {
        setErrorText(
          !hasStarBudget
            ? '当前预算下自定义典藏已是最优配置，或尚未解锁足够的可入组收藏品。'
            : '当前预算下暂无更优的收藏品配置方案，可尝试增加碎片、宝箱、拆解器或收藏之心数量。',
        );
        return;
      }

      setProgress({
        phase: hasCustomSetBudget || !hasStarBudget ? 'customSets' : 'polish',
        percent: 100,
        evaluated: jointRes.evaluated,
        elapsedMs: nowMs() - startedAt,
      });
      setResult({
        baselineMultiplier: jointRes.baselineMultiplier,
        candidates: jointRes.candidates,
        elapsedMs: nowMs() - startedAt,
        evaluated: jointRes.evaluated,
      });
      setSelectedIdx(0);
    } catch (err) {
      if (runSeqRef.current !== seq) return;
      setRunning(false);
      setPaused(false);
      setErrorText(err instanceof Error ? err.message : '收藏品优化异常，请重试');
    }
  }, [
    state,
    evalContext,
    platform,
    runJointOptimizer,
    runStarsOptimizer,
    runCustomSetsOptimizer,
  ]);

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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import {
  COMMON_HERO_IDS,
  HERO_DATABASE,
  getDefaultSurvivorOptTeamworkPool,
  type SurvivorHeroId,
} from '../constants/hero-database';
import type { CombatContext } from '../engine/multiplier';
import {
  runSurvivorOptimizerAsync,
  type SurvivorOptimizeProgress,
  type SurvivorOptimizeResult,
} from '../optimizer/survivor-optimizer';
import type {
  PersistedDamageCalcState,
  SurvivorOptConfigState,
  TeamworkTuple,
} from '../state/schema';
import {
  readOptimizeCache,
  sliceFingerprint,
  writeOptimizeCache,
  type OptimizeCacheConfig,
} from '../state/optimize-result-cache';

export interface UseSurvivorOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runOptimizer?: typeof runSurvivorOptimizerAsync;
  cache?: OptimizeCacheConfig;
}

interface SurvivorOptCachePayload {
  result: SurvivorOptimizeResult;
  selectedIdx: number;
  appliedIdx: number;
  appliedFingerprint: string | null;
  baselineSurvivors: PersistedDamageCalcState['survivors'] | null;
}

function isSurvivorOptCachePayload(raw: unknown): raw is SurvivorOptCachePayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!obj.result || typeof obj.result !== 'object') return false;
  const r = obj.result as Record<string, unknown>;
  return Array.isArray(r.topBuilds) && r.topBuilds.length > 0;
}

const INITIAL_PROGRESS: SurvivorOptimizeProgress = {
  phase: 'lineup',
  percent: 0,
  evaluated: 0,
  elapsedMs: 0,
};

export function useSurvivorOptimizeController({
  platform,
  state,
  evalContext,
  persistState,
  closeSheet,
  runOptimizer = runSurvivorOptimizerAsync,
  cache,
}: UseSurvivorOptimizeControllerParams) {
  const [initialCache] = useState(() =>
    readOptimizeCache(cache, 'survivor', isSurvivorOptCachePayload),
  );
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<SurvivorOptimizeProgress>(INITIAL_PROGRESS);
  const [result, setResult] = useState<SurvivorOptimizeResult | null>(
    () => initialCache?.result ?? null,
  );
  const [selectedIdx, setSelectedIdx] = useState(() => {
    if (!initialCache) return 0;
    return Math.min(
      Math.max(0, initialCache.selectedIdx),
      initialCache.result.topBuilds.length - 1,
    );
  });
  const [storedAppliedIdx, setStoredAppliedIdx] = useState(
    () => initialCache?.appliedIdx ?? -1,
  );
  const [appliedFingerprint, setAppliedFingerprint] = useState<string | null>(
    () => initialCache?.appliedFingerprint ?? null,
  );
  const [baselineSurvivors, setBaselineSurvivors] = useState<
    PersistedDamageCalcState['survivors'] | null
  >(() => initialCache?.baselineSurvivors ?? (initialCache?.result ? state.survivors : null));
  const [errorText, setErrorText] = useState('');

  const appliedIdx = useMemo(() => {
    if (storedAppliedIdx < 0 || !appliedFingerprint) return -1;
    return sliceFingerprint(state.survivors) === appliedFingerprint ? storedAppliedIdx : -1;
  }, [storedAppliedIdx, appliedFingerprint, state.survivors]);

  useEffect(() => {
    if (!result || result.topBuilds.length === 0) {
      writeOptimizeCache(cache, 'survivor', null);
      return;
    }
    writeOptimizeCache<SurvivorOptCachePayload>(cache, 'survivor', {
      result,
      selectedIdx,
      appliedIdx: storedAppliedIdx,
      appliedFingerprint,
      baselineSurvivors,
    });
  }, [
    cache,
    result,
    selectedIdx,
    storedAppliedIdx,
    appliedFingerprint,
    baselineSurvivors,
  ]);

  const cancelledRef = useRef(false);
  const pausedRef = useRef(false);
  const runSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const patchSurvivorOpt = useCallback(
    (patch: Partial<SurvivorOptConfigState>) => {
      persistState({
        ...state,
        survivorOpt: {
          ...state.survivorOpt,
          ...patch,
        },
      });
    },
    [state, persistState],
  );

  const toggleMainCandidate = useCallback(
    (heroId: SurvivorHeroId) => {
      const cur = state.survivorOpt.mainPool;
      if (cur.includes(heroId)) {
        if (cur.length <= 1) {
          platform.feedback.toast('至少保留 1 名主战特工');
          return;
        }
        patchSurvivorOpt({ mainPool: cur.filter((id) => id !== heroId) });
      } else {
        patchSurvivorOpt({ mainPool: [...cur, heroId] });
      }
    },
    [state.survivorOpt.mainPool, patchSurvivorOpt, platform],
  );

  const toggleSynergyCandidate = useCallback(
    (heroId: SurvivorHeroId) => {
      if (HERO_DATABASE[heroId]?.rarity === 'SP') return;
      const cur = state.survivorOpt.synergyPool;
      patchSurvivorOpt({
        synergyPool: cur.includes(heroId) ? cur.filter((id) => id !== heroId) : [...cur, heroId],
      });
    },
    [state.survivorOpt.synergyPool, patchSurvivorOpt],
  );

  const toggleAllNormalSynergy = useCallback(() => {
    const cur = state.survivorOpt.synergyPool;
    const allSelected = COMMON_HERO_IDS.every((id) => cur.includes(id));
    patchSurvivorOpt({
      synergyPool: allSelected
        ? cur.filter((id) => !COMMON_HERO_IDS.includes(id))
        : Array.from(new Set([...cur, ...COMMON_HERO_IDS])),
    });
  }, [state.survivorOpt.synergyPool, patchSurvivorOpt]);

  const toggleTeamworkCandidate = useCallback(
    (heroId: SurvivorHeroId) => {
      const base = state.survivorOpt.teamworkPool
        ? [...state.survivorOpt.teamworkPool]
        : getDefaultSurvivorOptTeamworkPool(state.survivors.stars);
      const next = base.includes(heroId)
        ? base.filter((id) => id !== heroId)
        : [...base, heroId];
      patchSurvivorOpt({ teamworkPool: next });
    },
    [state.survivorOpt.teamworkPool, state.survivors.stars, patchSurvivorOpt],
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
    setErrorText('');
  }, []);

  const startOptimize = useCallback(async () => {
    const opt = state.survivorOpt;
    if (opt.mainPool.length === 0) {
      platform.feedback.toast('请至少选择 1 名主战特工');
      return;
    }

    const seq = ++runSeqRef.current;
    cancelledRef.current = false;
    pausedRef.current = false;
    setRunning(true);
    setPaused(false);
    setErrorText('');
    setResult(null);
    setSelectedIdx(0);
    setProgress(INITIAL_PROGRESS);

    const activeTeamworkPool =
      opt.teamworkPool && opt.teamworkPool.length > 0
        ? opt.teamworkPool
        : getDefaultSurvivorOptTeamworkPool(state.survivors.stars);

    try {
      const res = await runOptimizer(
        {
          loadout: state.loadout,
          baseContext: evalContext,
          currentStars: state.survivors.stars,
          currentSynergyEnabled: state.survivors.harmonyEnabled,
          currentSynergyLevel: state.survivors.harmonyLevel,
          currentMainId: state.survivors.mainId,
          currentLeftSynergyId: state.survivors.leftSynergyId,
          currentRightSynergyId: state.survivors.rightSynergyId,
          currentTeamworkIds: state.survivors.teamworkIds,
          currentMatrixCores: state.survivors.matrixCores,
          totalAwakeningCores: opt.totalAwakeningCores,
          remainSShards: opt.remainSShards,
          remainSpShards: opt.remainSpShards,
          minHarmonyLevel: opt.minHarmonyLevel,
          maxHarmonyLevel: opt.maxHarmonyLevel,
          matrixCoresBudget: opt.matrixCoresBudget,
          mainPool: opt.mainPool,
          synergyPool: opt.synergyPool,
          teamworkPool: activeTeamworkPool,
          topN: 3,
        },
        {
          chunkMs: 12,
          isCancelled: () => cancelledRef.current || runSeqRef.current !== seq,
          isPaused: () => pausedRef.current,
          onProgress: (p) => {
            if (runSeqRef.current === seq) setProgress(p);
          },
        },
      );

      if (cancelledRef.current || runSeqRef.current !== seq) return;
      setRunning(false);
      setPaused(false);

      if (!res || res.topBuilds.length === 0) {
        setErrorText('当前预算下未找到满足条件的特工方案，请增加核心或放宽候选范围');
        return;
      }

      setBaselineSurvivors(state.survivors);
      setResult({ ...res, topBuilds: res.topBuilds.slice(0, 5) });
      setSelectedIdx(0);
      setStoredAppliedIdx(-1);
      setAppliedFingerprint(null);
    } catch (err) {
      if (runSeqRef.current !== seq) return;
      setRunning(false);
      setPaused(false);
      setErrorText(err instanceof Error ? err.message : '特工优化计算失败');
    }
  }, [state, evalContext, runOptimizer, platform]);

  const buildNextSurvivors = useCallback(
    (idx: number) => {
      const plan = result?.topBuilds[idx];
      if (!plan) return null;
      const baseSv = baselineSurvivors ?? state.survivors;
      const mergedTw: SurvivorHeroId[] = [];
      for (const id of [...plan.teamworkIds, ...baseSv.teamworkIds.filter((hid) => (plan.stars[hid] ?? 0) >= 7), ...baseSv.teamworkIds]) {
        if (mergedTw.length >= 4) break;
        if (!mergedTw.includes(id)) mergedTw.push(id);
      }
      const fallbackOrder: SurvivorHeroId[] = ['Taloxa', 'Elaine', 'Raphael', 'Loki', 'Nezha'];
      for (const id of fallbackOrder) {
        if (mergedTw.length >= 4) break;
        if (!mergedTw.includes(id)) mergedTw.push(id);
      }
      const nextTeamworkIds: TeamworkTuple = [
        mergedTw[0],
        mergedTw[1],
        mergedTw[2],
        mergedTw[3],
      ];
      return {
        ...baseSv,
        harmonyEnabled: plan.synergyEnabled,
        harmonyLevel: plan.synergyEnabled ? plan.synergyLevel : baseSv.harmonyLevel,
        mainId: plan.mainId,
        leftSynergyId: plan.leftSynergyId,
        rightSynergyId: plan.rightSynergyId,
        teamworkIds: nextTeamworkIds,
        stars: { ...plan.stars },
        matrixCores: plan.matrixCores,
      };
    },
    [result, baselineSurvivors, state.survivors],
  );

  const applyResult = useCallback(
    (idx = selectedIdx) => {
      const nextSv = buildNextSurvivors(idx);
      if (!nextSv) return;
      persistState({ ...state, survivors: nextSv });
      setSelectedIdx(idx);
      setStoredAppliedIdx(idx);
      setAppliedFingerprint(sliceFingerprint(nextSv));
      closeSheet();
      platform.feedback.toast(`已应用推荐特工方案 ${idx + 1}`, 'success');
    },
    [buildNextSurvivors, selectedIdx, state, persistState, closeSheet, platform],
  );

  const selectAppliedPlan = useCallback(
    (idx: number) => {
      const nextSv = buildNextSurvivors(idx);
      if (!nextSv) return;
      persistState({ ...state, survivors: nextSv });
      setSelectedIdx(idx);
      setStoredAppliedIdx(idx);
      setAppliedFingerprint(sliceFingerprint(nextSv));
    },
    [buildNextSurvivors, state, persistState],
  );

  const restoreBaseline = useCallback(() => {
    if (!baselineSurvivors) return;
    persistState({ ...state, survivors: baselineSurvivors });
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    platform.feedback.toast('已还原至优化前特工配置');
  }, [baselineSurvivors, state, persistState, platform]);

  return {
    running,
    paused,
    progress,
    result,
    selectedIdx,
    setSelectedIdx,
    appliedIdx,
    baselineSurvivors,
    errorText,
    patchSurvivorOpt,
    toggleMainCandidate,
    toggleSynergyCandidate,
    toggleAllNormalSynergy,
    toggleTeamworkCandidate,
    startOptimize,
    togglePause,
    cancelRunning,
    clearResult,
    applyResult,
    selectAppliedPlan,
    restoreBaseline,
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import { XENO_PET_IDS, type XenoPetId } from '../constants/pet-database';
import { calcXenoPetResourceSummary, type XenoPetsConfigState } from '../engine/pet-eval';
import type { CombatContext } from '../engine/multiplier';
import {
  runPetOptimizerAsync,
  type PetOptimizePlan,
  type PetOptimizeProgress,
  type PetOptimizeResult,
} from '../optimizer/pet-optimizer';
import type { PersistedDamageCalcState } from '../state/schema';
import {
  readOptimizeCache,
  sliceFingerprint,
  writeOptimizeCache,
  type OptimizeCacheConfig,
} from '../state/optimize-result-cache';

export interface PetOptimizeControllerOptions {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runOptimizer?: typeof runPetOptimizerAsync;
  cache?: OptimizeCacheConfig;
}

interface PetOptCachePayload {
  result: PetOptimizeResult;
  selectedIdx: number;
  appliedIdx: number;
  appliedFingerprint: string | null;
  baselinePets: XenoPetsConfigState | null;
}

function isPetOptCachePayload(raw: unknown): raw is PetOptCachePayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!obj.result || typeof obj.result !== 'object') return false;
  const r = obj.result as Record<string, unknown>;
  return Array.isArray(r.plans) && r.plans.length > 0;
}

const INIT_PROGRESS: PetOptimizeProgress = {
  phase: 'seed',
  percent: 0,
  evaluated: 0,
  elapsedMs: 0,
};

export function usePetOptimizeController({
  platform,
  state,
  evalContext,
  persistState,
  closeSheet,
  runOptimizer = runPetOptimizerAsync,
  cache,
}: PetOptimizeControllerOptions) {
  const [initialCache] = useState(() =>
    readOptimizeCache(cache, 'pet', isPetOptCachePayload),
  );
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<PetOptimizeProgress>(INIT_PROGRESS);
  const [result, setResult] = useState<PetOptimizeResult | null>(
    () => initialCache?.result ?? null,
  );
  const [selectedIdx, setSelectedIdx] = useState(() => {
    if (!initialCache) return 0;
    return Math.min(Math.max(0, initialCache.selectedIdx), initialCache.result.plans.length - 1);
  });
  const [storedAppliedIdx, setStoredAppliedIdx] = useState(
    () => initialCache?.appliedIdx ?? -1,
  );
  const [appliedFingerprint, setAppliedFingerprint] = useState<string | null>(
    () => initialCache?.appliedFingerprint ?? null,
  );
  const [baselinePets, setBaselinePets] = useState<XenoPetsConfigState | null>(
    () => initialCache?.baselinePets ?? null,
  );
  const [error, setError] = useState<string | null>(null);

  const appliedIdx = useMemo(() => {
    if (storedAppliedIdx < 0 || !appliedFingerprint) return -1;
    return sliceFingerprint(state.pets) === appliedFingerprint ? storedAppliedIdx : -1;
  }, [storedAppliedIdx, appliedFingerprint, state.pets]);

  useEffect(() => {
    if (!result || result.plans.length === 0) {
      writeOptimizeCache(cache, 'pet', null);
      return;
    }
    writeOptimizeCache<PetOptCachePayload>(cache, 'pet', {
      result,
      selectedIdx,
      appliedIdx: storedAppliedIdx,
      appliedFingerprint,
      baselinePets,
    });
  }, [cache, result, selectedIdx, storedAppliedIdx, appliedFingerprint, baselinePets]);

  const cancelledRef = useRef(false);
  const pausedRef = useRef(false);
  const runSeqRef = useRef(0);

  const defaultSummary = calcXenoPetResourceSummary(state.pets.stars);
  const [coreBudget, setCoreBudget] = useState<number>(
    state.petOpt?.coreBudget ?? Math.max(defaultSummary.cores, 21),
  );
  const [crystalBudget, setCrystalBudget] = useState<number>(
    state.petOpt?.crystalBudget ?? Math.max(defaultSummary.crystals, 1000),
  );
  const [allowedPets, setAllowedPets] = useState<XenoPetId[]>(
    state.petOpt?.allowedPets && state.petOpt.allowedPets.length > 0
      ? [...state.petOpt.allowedPets]
      : [...XENO_PET_IDS],
  );
  const [fillNewSlots, setFillNewSlots] = useState<boolean>(true);

  const syncBudgetWithCurrentPets = useCallback(() => {
    const cur = calcXenoPetResourceSummary(state.pets.stars);
    setCoreBudget((prev) => Math.max(prev, cur.cores));
    setCrystalBudget((prev) => Math.max(prev, cur.crystals));
  }, [state.pets.stars]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const toggleAllowedPet = useCallback((petId: XenoPetId) => {
    setAllowedPets((prev) => {
      if (prev.includes(petId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== petId);
      }
      return [...prev, petId];
    });
  }, []);

  const selectAllPets = useCallback(() => {
    setAllowedPets([...XENO_PET_IDS]);
  }, []);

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
    setError(null);
  }, []);

  const runOptimize = useCallback(async () => {
    if (allowedPets.length === 0) {
      platform.feedback.toast('请至少勾选 1 只异世宠物');
      return;
    }

    const seq = ++runSeqRef.current;
    cancelledRef.current = false;
    pausedRef.current = false;
    setRunning(true);
    setPaused(false);
    setProgress(INIT_PROGRESS);
    setError(null);
    setResult(null);
    setSelectedIdx(0);
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);

    const basePetsSnapshot = state.pets;
    setBaselinePets(basePetsSnapshot);

    // 同步保存偏好
    persistState({
      ...state,
      petOpt: {
        coreBudget,
        crystalBudget,
        allowedPets,
      },
    });

    try {
      const res = await runOptimizer(
        {
          loadout: state.loadout,
          context: evalContext,
          currentPets: basePetsSnapshot,
          coreBudget,
          crystalBudget,
          allowedPets,
          fillNewSlots,
          topN: 5,
        },
        {
          chunkMs: platform.runtimeProfile === 'web' ? 16 : 12,
          isCancelled: () => cancelledRef.current || runSeqRef.current !== seq,
          isPaused: () => pausedRef.current,
          onProgress: (p) => {
            if (runSeqRef.current === seq) {
              setProgress(p);
            }
          },
        },
      );
      if (runSeqRef.current !== seq) return;
      if (res) {
        setResult(res);
        setSelectedIdx(0);
      }
    } catch (err) {
      if (runSeqRef.current === seq) {
        setError(err instanceof Error ? err.message : '异宠优化失败');
      }
    } finally {
      if (runSeqRef.current === seq) {
        setRunning(false);
        setPaused(false);
      }
    }
  }, [
    allowedPets,
    fillNewSlots,
    coreBudget,
    crystalBudget,
    evalContext,
    persistState,
    platform,
    runOptimizer,
    state,
  ]);

  const applyPlan = useCallback(
    (planOrIdx: PetOptimizePlan | number) => {
      const idx =
        typeof planOrIdx === 'number'
          ? planOrIdx
          : Math.max(0, (result?.plans ?? []).findIndex((p) => p.rank === planOrIdx.rank));
      const plan = typeof planOrIdx === 'number' ? result?.plans[planOrIdx] : planOrIdx;
      if (!plan) return;
      persistState({
        ...state,
        pets: plan.pets,
      });
      setSelectedIdx(idx);
      setStoredAppliedIdx(idx);
      setAppliedFingerprint(sliceFingerprint(plan.pets));
      closeSheet();
      platform.feedback.toast(`已应用异宠方案 ${idx + 1}`, 'success');
    },
    [result, state, persistState, closeSheet, platform],
  );

  const selectAppliedPlan = useCallback(
    (idx: number) => {
      const plan = result?.plans[idx];
      if (!plan) return;
      persistState({
        ...state,
        pets: plan.pets,
      });
      setSelectedIdx(idx);
      setStoredAppliedIdx(idx);
      setAppliedFingerprint(sliceFingerprint(plan.pets));
    },
    [result, state, persistState],
  );

  const restoreBaselinePets = useCallback(() => {
    if (!baselinePets) return;
    persistState({
      ...state,
      pets: baselinePets,
    });
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    platform.feedback.toast('已还原至优化前异宠配置');
  }, [baselinePets, state, persistState, platform]);

  return {
    running,
    paused,
    progress,
    result,
    selectedIdx,
    setSelectedIdx,
    appliedIdx,
    baselinePets,
    error,
    coreBudget,
    setCoreBudget,
    crystalBudget,
    setCrystalBudget,
    allowedPets,
    fillNewSlots,
    setFillNewSlots,
    syncBudgetWithCurrentPets,
    toggleAllowedPet,
    selectAllPets,
    runOptimize,
    togglePause,
    cancelRunning,
    clearResult,
    applyPlan,
    selectAppliedPlan,
    restoreBaselinePets,
  };
}

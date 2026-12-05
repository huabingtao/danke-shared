import { useCallback, useEffect, useRef, useState } from 'react';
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

export interface PetOptimizeControllerOptions {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runOptimizer?: typeof runPetOptimizerAsync;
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
}: PetOptimizeControllerOptions) {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<PetOptimizeProgress>(INIT_PROGRESS);
  const [result, setResult] = useState<PetOptimizeResult | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [appliedIdx, setAppliedIdx] = useState(-1);
  const [baselinePets, setBaselinePets] = useState<XenoPetsConfigState | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    setAppliedIdx(-1);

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
      setAppliedIdx(idx);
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
      setAppliedIdx(idx);
    },
    [result, state, persistState],
  );

  const restoreBaselinePets = useCallback(() => {
    if (!baselinePets) return;
    persistState({
      ...state,
      pets: baselinePets,
    });
    setAppliedIdx(-1);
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

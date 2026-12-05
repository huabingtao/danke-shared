import { useCallback, useEffect, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import type { MountId } from '../constants/mount-database';
import {
  createEmptyMountsState,
  type MountsConfigState,
} from '../engine/mount-eval';
import type { CombatContext, LoadoutMap } from '../engine/multiplier';
import {
  runVehicleOptimizerAsync,
  type VehicleOptimizePlan,
  type VehicleOptimizeProgress,
  type VehicleOptimizeResult,
} from '../optimizer/vehicle-optimizer';
import type { PersistedDamageCalcState } from '../state/schema';

export interface MountOptimizeControllerOptions {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  loadout: LoadoutMap;
  evalContext: CombatContext;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runOptimizer?: typeof runVehicleOptimizerAsync;
}

const INIT_PROGRESS: VehicleOptimizeProgress = {
  phase: 'pack',
  percent: 0,
  evaluatedCandidates: 0,
  elapsedMs: 0,
};

export function useMountOptimizeController({
  platform,
  state,
  loadout,
  evalContext,
  persistState,
  closeSheet,
  runOptimizer = runVehicleOptimizerAsync,
}: MountOptimizeControllerOptions) {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<VehicleOptimizeProgress>(INIT_PROGRESS);
  const [result, setResult] = useState<VehicleOptimizeResult | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [appliedIdx, setAppliedIdx] = useState(-1);
  const [baselineMounts, setBaselineMounts] = useState<MountsConfigState | null>(null);
  const [lockedActiveMountId, setLockedActiveMountId] = useState<MountId | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancelledRef = useRef(false);
  const pausedRef = useRef(false);
  const runSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const invalidateResult = useCallback(() => {
    setResult(null);
    setSelectedIdx(0);
    setAppliedIdx(-1);
    setBaselineMounts(null);
    setError(null);
  }, []);

  // 切换玩法（远征/回响）或计算模式时自动使旧推荐失效
  const prevModeRef = useRef(`${state.context.gameMode}:${state.context.calcMode}`);
  useEffect(() => {
    const key = `${state.context.gameMode}:${state.context.calcMode}`;
    if (prevModeRef.current !== key) {
      prevModeRef.current = key;
      invalidateResult();
    }
  }, [state.context.gameMode, state.context.calcMode, invalidateResult]);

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

  const runOptimize = useCallback(async () => {
    const currentMounts = state.mounts ?? createEmptyMountsState();
    const seq = ++runSeqRef.current;
    cancelledRef.current = false;
    pausedRef.current = false;
    setRunning(true);
    setPaused(false);
    setError(null);
    setProgress(INIT_PROGRESS);

    // 保留优化前同一份快照，切方案/还原均基于此派生
    const snapBefore = JSON.parse(JSON.stringify(currentMounts)) as MountsConfigState;

    try {
      const res = await runOptimizer({
        loadout,
        baseContext: evalContext,
        currentMounts: snapBefore,
        lockedActiveMountId,
        chunkMs: 12,
        subMountBudgetMs: 30,
        isCancelled: () => cancelledRef.current || seq !== runSeqRef.current,
        isPaused: () => pausedRef.current,
        onProgress: (p) => {
          if (seq === runSeqRef.current) setProgress(p);
        },
      });

      if (seq !== runSeqRef.current || !res) {
        return;
      }

      if (res.plans.length === 0) {
        setError('当前没有可优化的实盘载具，请先通过「棋盘识图」或手动录入至少 1 辆载具盘面。');
        setRunning(false);
        return;
      }

      setBaselineMounts(snapBefore);
      setResult(res);
      setSelectedIdx(0);
      setRunning(false);
    } catch (err) {
      if (seq === runSeqRef.current) {
        setError(err instanceof Error ? err.message : '载具优化计算异常');
        setRunning(false);
      }
    }
  }, [state, loadout, evalContext, lockedActiveMountId, runOptimizer, persistState, closeSheet]);

  /**
   * 在弹窗内点击「应用方案 X」：应用到外部页面、带出 A~E 切换栏并关闭弹窗
   */
  const applyPlan = useCallback(
    (index: number) => {
      if (!result || index < 0 || index >= result.plans.length) return;
      const plan: VehicleOptimizePlan = result.plans[index];
      setSelectedIdx(index);
      setAppliedIdx(index);
      persistState({
        ...state,
        mounts: plan.idealMounts,
      });
      closeSheet();
    },
    [result, state, persistState, closeSheet],
  );

  const clearResult = useCallback(() => {
    setResult(null);
    setSelectedIdx(0);
    setError(null);
  }, []);

  /**
   * 预览/切换方案：理想洗练词条仅进入当前预览态，不覆盖 baselineMounts（可随时 ↺ 还原）
   */
  const selectAndPreviewPlan = useCallback(
    (index: number) => {
      if (!result || index < 0 || index >= result.plans.length) return;
      const plan: VehicleOptimizePlan = result.plans[index];
      setSelectedIdx(index);
      setAppliedIdx(index);
      persistState({
        ...state,
        mounts: plan.idealMounts,
      });
    },
    [result, state, persistState],
  );

  /**
   * 用户明确确认已完成洗练后，把当前选中方案的物理摆放 + 理想词条正式落库并重置基线
   */
  const confirmRerollCompleted = useCallback(
    (index?: number) => {
      if (!result) return;
      const targetIdx = index ?? (appliedIdx >= 0 ? appliedIdx : selectedIdx);
      const plan = result.plans[targetIdx];
      if (!plan) return;
      persistState({
        ...state,
        mounts: plan.idealMounts,
      });
      setBaselineMounts(null);
      setAppliedIdx(-1);
      setResult(null);
      closeSheet();
      platform.feedback.toast('已更新实际载具盘面与洗练词条');
    },
    [result, appliedIdx, selectedIdx, state, persistState, closeSheet, platform.feedback],
  );

  /**
   * ↺ 还原至优化前的原始出战车、各车盘面与词条
   */
  const restoreOriginalMounts = useCallback(() => {
    if (!baselineMounts) return;
    setAppliedIdx(-1);
    persistState({
      ...state,
      mounts: baselineMounts,
    });
    platform.feedback.toast('已还原优化前载具配置');
  }, [baselineMounts, state, persistState, platform.feedback]);

  return {
    running,
    paused,
    progress,
    result,
    selectedIdx,
    setSelectedIdx,
    appliedIdx,
    baselineMounts,
    lockedActiveMountId,
    setLockedActiveMountId,
    error,
    runOptimize,
    cancelRunning,
    togglePause,
    selectAndPreviewPlan,
    applyPlan,
    clearResult,
    confirmRerollCompleted,
    restoreOriginalMounts,
    invalidateResult,
  };
}

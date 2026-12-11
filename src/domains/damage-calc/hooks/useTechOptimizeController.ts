import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import {
  BASE_TECHS,
  LINKED_TECHS,
  TECH_PART_META,
  TWINBORN_TECHS,
  type ActiveSkillId,
  type TechModeId,
  type TechPartId,
  type TechSlotRarity,
} from '../constants/tech-database';
import { calcTechChipAndLegendCost, resolveAvailableActiveSkills } from '../engine/tech-eval';
import {
  runTechResonanceOptimizerAsync,
  type TechOptimizeProgress,
} from '../optimizer/tech-resonance-optimizer';
import type { TechModeBound, TechOptimizedBuildResult } from '../optimizer/tech-stage2-skills';
import {
  applyTechOptimizeResultToState,
  type TechOptConfigState,
} from '../presentation/tech-presets';
import {
  buildCombatContextWithTechs,
  evaluateDamageSnapshot,
  type PersistedDamageCalcState,
} from '../state/schema';
import {
  readOptimizeCache,
  sliceFingerprint,
  writeOptimizeCache,
  type OptimizeCacheConfig,
} from '../state/optimize-result-cache';
import type { TechEntryConfig } from '../types/account-profile';

export interface UseTechOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  activeSkillLimitCap?: number;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runOptimizer?: typeof runTechResonanceOptimizerAsync;
  cache?: OptimizeCacheConfig;
}

export function clampTechOptActiveSkillLimit(value: number, cap = 6): number {
  const safeCap = Math.max(4, Math.min(6, Math.floor(cap)));
  const raw = Number.isFinite(value) ? Math.floor(value) : safeCap;
  return Math.max(4, Math.min(safeCap, raw));
}

export function resolveEffectiveTechOptInputs(
  opt: TechOptConfigState,
  currentTechs: Record<string, TechEntryConfig>,
  activeSkillLimitCap = 6,
): {
  enabledModes: TechModeId[];
  fodder: Record<Exclude<TechSlotRarity, 'None'>, number>;
  chips: number;
  activeSkillLimit: number;
} {
  const deployedSlotCounts: Partial<Record<Exclude<TechSlotRarity, 'None'>, number>> = {};
  const deployedModes = new Set<TechModeId>();

  for (const tw of TWINBORN_TECHS) {
    const entry = currentTechs[tw];
    if (!entry?.deployed) continue;
    const meta = TECH_PART_META[tw];
    if (entry.mode && meta.modes.includes(entry.mode)) {
      deployedModes.add(entry.mode);
    }
    for (const slot of entry.slots ?? []) {
      if (slot && slot !== 'None') {
        deployedSlotCounts[slot] = (deployedSlotCounts[slot] ?? 0) + 1;
      }
    }
  }

  const deployedCost = calcTechChipAndLegendCost(currentTechs);
  const fodder = { ...opt.fodder };
  for (const tier of Object.keys(deployedSlotCounts) as Array<Exclude<TechSlotRarity, 'None'>>) {
    fodder[tier] = Math.max(fodder[tier] ?? 0, deployedSlotCounts[tier] ?? 0);
  }
  fodder.Legend = Math.max(
    fodder.Legend ?? 0,
    (deployedSlotCounts.Legend ?? 0) + deployedCost.extraLegends,
  );

  const enabledModeSet = new Set<TechModeId>(
    Object.entries(opt.enabledForms)
      .filter(([, on]) => Boolean(on))
      .map(([k]) => k as TechModeId),
  );
  for (const tw of TWINBORN_TECHS) {
    const entry = currentTechs[tw];
    if (!entry?.deployed) continue;
    if (entry.mode && deployedModes.has(entry.mode)) {
      enabledModeSet.add(entry.mode);
    }
  }

  return {
    enabledModes: Array.from(enabledModeSet),
    fodder,
    chips: Math.max(opt.chips, deployedCost.chips),
    activeSkillLimit: clampTechOptActiveSkillLimit(opt.activeSkillLimit, activeSkillLimitCap),
  };
}

interface TechOptCachePayload {
  results: TechOptimizedBuildResult[];
  selectedIdx: number;
  appliedIdx: number;
  appliedFingerprint: string | null;
  baselineTechSnapshot: {
    techs: PersistedDamageCalcState['techPresets']['A'];
    skills: Record<string, boolean>;
  } | null;
  baselineScore?: number | null;
}

function isTechOptCachePayload(raw: unknown): raw is TechOptCachePayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    Array.isArray(obj.results) &&
    obj.results.length > 0 &&
    typeof obj.selectedIdx === 'number' &&
    typeof obj.appliedIdx === 'number'
  );
}

export function useTechOptimizeController({
  platform,
  state,
  activeSkillLimitCap = 6,
  persistState,
  closeSheet,
  runOptimizer = runTechResonanceOptimizerAsync,
  cache,
}: UseTechOptimizeControllerParams) {
  const [initialCache] = useState(() =>
    readOptimizeCache(cache, 'tech', isTechOptCachePayload),
  );
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<TechOptimizeProgress>({
    phase: 'resonance',
    percent: 0,
    phasePercent: 0,
  });
  const [previewResults, setPreviewResults] = useState<TechOptimizedBuildResult[]>(
    () => (initialCache?.results ?? []).slice(0, 5),
  );
  const [selectedIdx, setSelectedIdx] = useState(() => {
    if (!initialCache || previewResults.length === 0) return 0;
    return Math.min(Math.max(0, initialCache.selectedIdx), previewResults.length - 1);
  });
  const [storedAppliedIdx, setStoredAppliedIdx] = useState(
    () => initialCache?.appliedIdx ?? -1,
  );
  const [appliedFingerprint, setAppliedFingerprint] = useState<string | null>(
    () => initialCache?.appliedFingerprint ?? null,
  );
  const [baselineTechSnapshot, setBaselineTechSnapshot] = useState<{
    techs: typeof state.techPresets.A;
    skills: Record<string, boolean>;
  } | null>(() => initialCache?.baselineTechSnapshot ?? null);
  const [baselineScore, setBaselineScore] = useState<number | null>(
    () => (typeof initialCache?.baselineScore === 'number' ? initialCache.baselineScore : null),
  );
  const [errorText, setErrorText] = useState('');

  const appliedIdx = useMemo(() => {
    if (storedAppliedIdx < 0 || !appliedFingerprint) return -1;
    const curTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
    const curFp = sliceFingerprint({ techs: curTechs, skills: state.skills });
    return curFp === appliedFingerprint ? storedAppliedIdx : -1;
  }, [storedAppliedIdx, appliedFingerprint, state.techPresets, state.techPreset, state.skills]);

  useEffect(() => {
    if (previewResults.length === 0) {
      writeOptimizeCache(cache, 'tech', null);
      return;
    }
    writeOptimizeCache<TechOptCachePayload>(cache, 'tech', {
      results: previewResults,
      selectedIdx,
      appliedIdx: storedAppliedIdx,
      appliedFingerprint,
      baselineTechSnapshot,
      baselineScore,
    });
  }, [
    cache,
    previewResults,
    selectedIdx,
    storedAppliedIdx,
    appliedFingerprint,
    baselineTechSnapshot,
    baselineScore,
  ]);

  const runIdRef = useRef(0);
  const pausedRef = useRef(false);

  useEffect(() => {
    return () => {
      pausedRef.current = false;
      runIdRef.current += 1;
    };
  }, []);

  const cancelRunning = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    setRunning(false);
    runIdRef.current += 1;
  }, []);

  const togglePause = useCallback(() => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  }, []);

  const patchTechOpt = useCallback(
    (patch: Partial<TechOptConfigState>) => {
      persistState({
        ...state,
        techOpt: {
          ...state.techOpt,
          ...patch,
        },
      });
    },
    [state, persistState],
  );

  const toggleEnabledForm = useCallback(
    (mode: TechModeId) => {
      patchTechOpt({
        enabledForms: {
          ...state.techOpt.enabledForms,
          [mode]: !state.techOpt.enabledForms[mode],
        },
      });
    },
    [state.techOpt.enabledForms, patchTechOpt],
  );

  const updateModeBound = useCallback(
    (mode: TechModeId, field: keyof TechModeBound, value: number) => {
      const prev = state.techOpt.bounds[mode] ?? {
        minResonance: 0,
        maxResonance: 15000,
        minOverload: 0,
        maxOverload: 18,
      };
      const maxCap = field === 'minResonance' || field === 'maxResonance' ? 15000 : 18;
      const clamped = Math.max(0, Math.min(maxCap, Math.floor(value)));
      const next: TechModeBound = { ...prev, [field]: clamped };
      if (field === 'minResonance' && next.minResonance > next.maxResonance) {
        next.maxResonance = next.minResonance;
      } else if (field === 'maxResonance' && next.maxResonance < next.minResonance) {
        next.minResonance = next.maxResonance;
      } else if (field === 'minOverload' && next.minOverload > next.maxOverload) {
        next.maxOverload = next.minOverload;
      } else if (field === 'maxOverload' && next.maxOverload < next.minOverload) {
        next.minOverload = next.maxOverload;
      }
      patchTechOpt({
        bounds: {
          ...state.techOpt.bounds,
          [mode]: next,
        },
      });
    },
    [state.techOpt.bounds, patchTechOpt],
  );

  const updateFodderCount = useCallback(
    (tier: Exclude<TechSlotRarity, 'None'>, count: number) => {
      const clamped = Math.max(0, Math.min(99, Math.floor(count)));
      patchTechOpt({
        fodder: {
          ...state.techOpt.fodder,
          [tier]: clamped,
        },
      });
    },
    [state.techOpt.fodder, patchTechOpt],
  );

  const cycleSkillConstraint = useCallback(
    (skill: ActiveSkillId) => {
      const cur = state.techOpt.skillStates[skill] ?? 'enabled';
      const next = cur === 'enabled' ? 'forced' : cur === 'forced' ? 'disabled' : 'enabled';
      patchTechOpt({
        skillStates: {
          ...state.techOpt.skillStates,
          [skill]: next,
        },
      });
    },
    [state.techOpt.skillStates, patchTechOpt],
  );

  const startOptimize = useCallback(async () => {
    const opt = state.techOpt;
    const currentTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
    const effective = resolveEffectiveTechOptInputs(opt, currentTechs, activeSkillLimitCap);

    if (effective.enabledModes.length === 0) {
      platform.feedback.toast('请至少开启 1 个双生配件形态');
      return;
    }
    if (effective.chips <= 0) {
      platform.feedback.toast('请填写大于 0 的谐振芯片数量');
      return;
    }

    const runId = ++runIdRef.current;
    pausedRef.current = false;
    setPaused(false);
    setRunning(true);
    setErrorText('');
    setSelectedIdx(0);
    setProgress({ phase: 'resonance', percent: 0, phasePercent: 0 });

    const context = buildCombatContextWithTechs(state);
    const baseSnap = evaluateDamageSnapshot(state.loadout, context);
    const calcMode = state.context.calcMode === 'multiplier' ? 'multiplier' : 'damage';
    const currentBaselineScore = calcMode === 'damage' ? baseSnap.damage : baseSnap.multiplier;

    // 仅保留已启用双生形态对应的技能约束（不再包含传统普通配件与普通技能）
    const reachable = new Set<ActiveSkillId>(effective.enabledModes);
    const filteredSkillsMap: Partial<Record<ActiveSkillId, 'enabled' | 'forced' | 'disabled'>> = {};
    for (const sk of reachable) {
      const st = opt.skillStates[sk];
      if (st) filteredSkillsMap[sk] = st;
    }

    let lastProgressEmitMs = 0;
    let lastProgressKey = '';

    try {
      const results = await runOptimizer(
        {
          loadout: state.loadout,
          context,
          currentTechs,
          currentSkills: state.skills,
          enabledModes: effective.enabledModes,
          limitMode: opt.limitMode,
          modeBounds: opt.limitMode === 'advanced' ? opt.bounds : undefined,
          fodderInventory: effective.fodder,
          chips: effective.chips,
          activeSkillLimit: effective.activeSkillLimit,
          skillsMap: filteredSkillsMap,
          speedMode: 'normal',
          strategy: 'optimize',
          fodderStrategy: 'smart',
          topN: 5,
          runtimeProfile: platform.runtimeProfile,
          onProgress: (p) => {
            if (runIdRef.current !== runId) return;
            const key = `${p.phase}|${p.stepText ?? ''}|${p.percent}`;
            if (key === lastProgressKey) return;
            const now = Date.now();
            if (p.percent < 100 && now - lastProgressEmitMs < 180) return;
            lastProgressEmitMs = now;
            lastProgressKey = key;
            setProgress(p);
          },
          onPartial: (partial) => {
            if (runIdRef.current === runId && partial.length > 0) {
              setPreviewResults(partial);
            }
          },
        },
        {
          chunkMs: platform.runtimeProfile === 'web' ? 16 : 12,
          isCancelled: () => runIdRef.current !== runId,
          isPaused: () => pausedRef.current,
        },
      );

      if (runIdRef.current !== runId) return;
      setRunning(false);

      if (!results || results.length === 0) {
        setPreviewResults([]);
        setErrorText('未找到满足当前约束的可行方案，请放宽上下限或检查技能锁定数量');
        return;
      }

      if (currentBaselineScore > 0 && results[0].score <= currentBaselineScore) {
        setPreviewResults([]);
        setStoredAppliedIdx(-1);
        setAppliedFingerprint(null);
        setErrorText('当前配置已是最优，未找到更好的方案');
        return;
      }

      const top5 = results.slice(0, 5);
      setBaselineTechSnapshot({ techs: currentTechs, skills: { ...state.skills } });
      setBaselineScore(currentBaselineScore);
      setPreviewResults(top5);
      setSelectedIdx(0);
      setStoredAppliedIdx(-1);
      setAppliedFingerprint(null);
    } catch {
      if (runIdRef.current === runId) {
        setRunning(false);
        setErrorText('计算异常中断，请检查参数后重试');
      }
    }
  }, [state, activeSkillLimitCap, platform, runOptimizer]);

  const applyResult = useCallback(
    (index = selectedIdx) => {
      const target = previewResults[index];
      if (!target) return;
      const baseTechs =
        baselineTechSnapshot?.techs ?? state.techPresets[state.techPreset] ?? state.techPresets.A;
      const baseSkills = baselineTechSnapshot?.skills ?? state.skills;
      if (!baselineTechSnapshot) {
        setBaselineTechSnapshot({ techs: baseTechs, skills: { ...baseSkills } });
      }
      const applied = applyTechOptimizeResultToState(baseTechs, baseSkills, target);
      persistState({
        ...state,
        techPresets: {
          ...state.techPresets,
          [state.techPreset]: applied.techs,
        },
        skills: applied.skills,
      });
      setSelectedIdx(index);
      setStoredAppliedIdx(index);
      setAppliedFingerprint(sliceFingerprint({ techs: applied.techs, skills: applied.skills }));
      closeSheet();
      platform.feedback.toast(`已将优化方案 ${index + 1} 应用至方案 ${state.techPreset}`, 'success');
    },
    [selectedIdx, previewResults, baselineTechSnapshot, state, persistState, closeSheet, platform],
  );

  const selectAppliedPlan = useCallback(
    (index: number) => {
      const target = previewResults[index];
      if (!target) return;
      const baseTechs =
        baselineTechSnapshot?.techs ?? state.techPresets[state.techPreset] ?? state.techPresets.A;
      const baseSkills = baselineTechSnapshot?.skills ?? state.skills;
      const applied = applyTechOptimizeResultToState(baseTechs, baseSkills, target);
      persistState({
        ...state,
        techPresets: {
          ...state.techPresets,
          [state.techPreset]: applied.techs,
        },
        skills: applied.skills,
      });
      setSelectedIdx(index);
      setStoredAppliedIdx(index);
      setAppliedFingerprint(sliceFingerprint({ techs: applied.techs, skills: applied.skills }));
    },
    [previewResults, baselineTechSnapshot, state, persistState],
  );

  const restoreBaseline = useCallback(() => {
    if (!baselineTechSnapshot) return;
    persistState({
      ...state,
      techPresets: {
        ...state.techPresets,
        [state.techPreset]: baselineTechSnapshot.techs,
      },
      skills: baselineTechSnapshot.skills,
    });
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    platform.feedback.toast('已还原至优化前科技配件配置');
  }, [baselineTechSnapshot, state, persistState, platform]);

  return {
    running,
    paused,
    progress,
    results: previewResults,
    selectedIdx,
    setSelectedIdx,
    appliedIdx,
    baselineTechSnapshot,
    baselineScore,
    errorText,
    patchTechOpt,
    toggleEnabledForm,
    updateModeBound,
    updateFodderCount,
    cycleSkillConstraint,
    startOptimize,
    togglePause,
    cancelRunning,
    applyResult,
    selectAppliedPlan,
    restoreBaseline,
  };
}

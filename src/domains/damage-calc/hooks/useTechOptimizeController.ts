import { useCallback, useEffect, useRef, useState } from 'react';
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
import { resolveAvailableActiveSkills } from '../engine/tech-eval';
import {
  runTechResonanceOptimizerAsync,
  type TechOptimizeProgress,
} from '../optimizer/tech-resonance-optimizer';
import type { TechModeBound, TechOptimizedBuildResult } from '../optimizer/tech-stage2-skills';
import {
  applyTechOptimizeResultToState,
  type TechOptConfigState,
} from '../presentation/tech-presets';
import { buildCombatContextWithTechs, type PersistedDamageCalcState } from '../state/schema';
import type { TechEntryConfig } from '../types/account-profile';

export interface UseTechOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  persistState: (next: PersistedDamageCalcState) => void;
  closeSheet: () => void;
  runOptimizer?: typeof runTechResonanceOptimizerAsync;
}

export function useTechOptimizeController({
  platform,
  state,
  persistState,
  closeSheet,
  runOptimizer = runTechResonanceOptimizerAsync,
}: UseTechOptimizeControllerParams) {
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<TechOptimizeProgress>({
    phase: 'resonance',
    percent: 0,
    phasePercent: 0,
  });
  const [previewResults, setPreviewResults] = useState<TechOptimizedBuildResult[]>(
    () => (state.techOpt.lastResults ?? []).slice(0, 5),
  );
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [appliedIdx, setAppliedIdx] = useState(-1);
  const [baselineTechSnapshot, setBaselineTechSnapshot] = useState<{
    techs: typeof state.techPresets.A;
    skills: Record<string, boolean>;
  } | null>(null);
  const [errorText, setErrorText] = useState('');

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
    const enabledModes = Object.entries(opt.enabledForms)
      .filter(([, on]) => Boolean(on))
      .map(([k]) => k as TechModeId);

    if (enabledModes.length === 0) {
      platform.feedback.toast('请至少开启 1 个双生配件形态');
      return;
    }
    if (opt.chips <= 0) {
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

    const currentTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
    const context = buildCombatContextWithTechs(state);

    // 仅保留已启用双生形态对应的技能约束（不再包含传统普通配件与普通技能）
    const reachable = new Set<ActiveSkillId>();
    for (const tw of TWINBORN_TECHS) {
      for (const m of TECH_PART_META[tw].modes) {
        if (opt.enabledForms[m]) {
          reachable.add(m);
        }
      }
    }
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
          enabledModes,
          limitMode: opt.limitMode,
          modeBounds: opt.limitMode === 'advanced' ? opt.bounds : undefined,
          fodderInventory: opt.fodder,
          chips: opt.chips,
          activeSkillLimit: opt.activeSkillLimit,
          skillsMap: filteredSkillsMap,
          speedMode: opt.speedMode,
          strategy: 'optimize',
          fodderStrategy: opt.fodderStrategy,
          reservedLegends: opt.reservedLegends,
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

      const top5 = results.slice(0, 5);
      const curTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
      setBaselineTechSnapshot({ techs: curTechs, skills: { ...state.skills } });
      setPreviewResults(top5);
      setSelectedIdx(0);
      setAppliedIdx(-1);
      patchTechOpt({ lastResults: top5 });
    } catch {
      if (runIdRef.current === runId) {
        setRunning(false);
        setErrorText('计算异常中断，请检查参数后重试');
      }
    }
  }, [state, patchTechOpt, platform, runOptimizer]);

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
      setAppliedIdx(index);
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
      setAppliedIdx(index);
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
    setAppliedIdx(-1);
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

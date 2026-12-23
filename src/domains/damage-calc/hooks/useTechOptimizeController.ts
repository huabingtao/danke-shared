import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import {
  TECH_PART_META,
  TWINBORN_TECHS,
  type ActiveSkillId,
  type TechModeId,
  type TechSlotRarity,
} from '../constants/tech-database';
import type { CombatContext } from '../engine/multiplier';
import { calcTechChipAndLegendCost, getLockedPassives } from '../engine/tech-eval';
import {
  runTechResonanceOptimizerAsync,
  type TechOptimizeProgress,
} from '../optimizer/tech-resonance-optimizer';
import type { TechModeBound, TechOptimizedBuildResult } from '../optimizer/tech-stage2-skills';
import {
  applyTechOptimizeResultToState,
  type TechOptConfigState,
  type TechPresetKey,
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

const FODDER_TIERS: readonly Exclude<TechSlotRarity, 'None'>[] = [
  'Eternal',
  'Legend4',
  'Legend3',
  'Legend2',
  'Legend1',
  'Legend',
  'Epic3',
  'Epic2',
  'Epic1',
  'Epic',
] as const;

export interface UseTechOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext?: CombatContext;
  effectiveSkills?: Record<string, boolean>;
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

export function buildTechOptContextKey(state: PersistedDamageCalcState): string {
  const normalizedGameMode =
    state.context.gameMode === 'ee'
      ? 'ee'
      : state.context.gameMode === 'lme2'
        ? 'lme2'
        : 'lme1';
  const normalizedCalcMode = state.context.calcMode === 'multiplier' ? 'multiplier' : 'damage';
  return sliceFingerprint({
    gameMode: normalizedGameMode,
    lmeStatsOverrides: state.context.lmeStatsOverrides ?? {},
    eeScheduleId: state.context.eeScheduleId ?? '',
    eeGroup: state.context.eeGroup ?? 5,
    inputMode: state.inputMode ?? 'normal',
    atkBase: state.context.atkBase ?? 0,
    atkFinal: state.context.atkFinal ?? 0,
    simplePanel: state.simplePanel
      ? {
          hasPage1: state.simplePanel.hasPage1,
          hasPage2: state.simplePanel.hasPage2,
          baseAtk: state.simplePanel.baseAtk,
          atkPercent: state.simplePanel.atkPercent,
          finalAtk: state.simplePanel.finalAtk,
          critRate: state.simplePanel.critRate,
          critDamage: state.simplePanel.critDamage,
          skillDamage: state.simplePanel.skillDamage,
          poisoned: state.simplePanel.poisoned,
          weakened: state.simplePanel.weakened,
          chilled: state.simplePanel.chilled,
          laceration: state.simplePanel.laceration,
          divineFire: state.simplePanel.divineFire,
          petAtk: state.simplePanel.petAtk,
          xenoSyncRate: state.simplePanel.xenoSyncRate,
          anchorLoadout: state.simplePanel.anchorLoadout,
        }
      : null,
    loadout: state.loadout,
    survivors: state.survivors,
    collectibles: state.collectibles,
    pets: state.pets,
    mounts: state.mounts,
    guild: state.guild,
    techPreset: state.techPreset,
    calcMode: normalizedCalcMode,
  });
}

export function buildTechOptInputKey(
  opt: TechOptConfigState,
  activeSkillLimitCap = 4,
): string {
  return sliceFingerprint({
    enabledForms: opt.enabledForms,
    limitMode: opt.limitMode,
    bounds: opt.limitMode === 'advanced' ? opt.bounds : null,
    fodder: opt.fodder,
    chips: opt.chips,
    activeSkillLimit: clampTechOptActiveSkillLimit(opt.activeSkillLimit, activeSkillLimitCap),
    activeSkillLimitCap,
    skillStates: opt.skillStates,
  });
}

export function deriveTechOptFromCurrentTechs(
  currentTechs: Record<string, TechEntryConfig>,
): Pick<TechOptConfigState, 'enabledForms' | 'fodder' | 'chips'> {
  const enabledForms: Record<string, boolean> = {};
  for (const tw of TWINBORN_TECHS) {
    for (const m of TECH_PART_META[tw].modes) {
      enabledForms[m] = false;
    }
  }

  const fodder: Record<Exclude<TechSlotRarity, 'None'>, number> = {
    Eternal: 0,
    Legend4: 0,
    Legend3: 0,
    Legend2: 0,
    Legend1: 0,
    Legend: 0,
    Epic3: 0,
    Epic2: 0,
    Epic1: 0,
    Epic: 0,
  };

  const twinOnlyTechs: Record<string, TechEntryConfig> = {};
  for (const tw of TWINBORN_TECHS) {
    const entry = currentTechs[tw];
    if (!entry?.deployed) continue;
    twinOnlyTechs[tw] = entry;
    const meta = TECH_PART_META[tw];
    const mode = entry.mode && meta.modes.includes(entry.mode) ? entry.mode : meta.modes[0];
    if (mode) {
      enabledForms[mode] = true;
    }
    for (const slot of entry.slots ?? []) {
      if (slot && slot !== 'None' && slot in fodder) {
        fodder[slot] += 1;
      }
    }
  }

  const deployedCost = calcTechChipAndLegendCost(twinOnlyTechs);
  fodder.Legend += deployedCost.extraLegends;

  return {
    enabledForms,
    fodder,
    chips: deployedCost.chips,
  };
}

export function resolveEffectiveTechOptInputs(
  opt: TechOptConfigState,
  _currentTechs: Record<string, TechEntryConfig>,
  activeSkillLimitCap = 4,
): {
  enabledModes: TechModeId[];
  fodder: Record<Exclude<TechSlotRarity, 'None'>, number>;
  chips: number;
  activeSkillLimit: number;
} {
  const fodder = {} as Record<Exclude<TechSlotRarity, 'None'>, number>;
  for (const tier of FODDER_TIERS) {
    const raw = opt.fodder?.[tier];
    fodder[tier] = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  }

  const enabledModes: TechModeId[] = [];
  for (const tw of TWINBORN_TECHS) {
    for (const m of TECH_PART_META[tw].modes) {
      if (opt.enabledForms?.[m]) {
        enabledModes.push(m);
      }
    }
  }

  const chips = Number.isFinite(opt.chips) ? Math.max(0, Math.floor(opt.chips)) : 0;
  const activeSkillLimit = clampTechOptActiveSkillLimit(opt.activeSkillLimit, activeSkillLimitCap);

  return {
    enabledModes,
    fodder,
    chips,
    activeSkillLimit,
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
  contextKey?: string;
  inputKey?: string;
  techPreset?: TechPresetKey;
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
  evalContext,
  effectiveSkills,
  activeSkillLimitCap = 4,
  persistState,
  closeSheet,
  runOptimizer = runTechResonanceOptimizerAsync,
  cache,
}: UseTechOptimizeControllerParams) {
  const currentContextKey = useMemo(
    () => buildTechOptContextKey(state),
    [
      state.context.gameMode,
      state.context.lmeStatsOverrides,
      state.context.eeScheduleId,
      state.context.eeGroup,
      state.context.atkBase,
      state.context.atkFinal,
      state.context.calcMode,
      state.inputMode,
      state.simplePanel,
      state.loadout,
      state.survivors,
      state.collectibles,
      state.pets,
      state.mounts,
      state.guild,
      state.techPreset,
    ],
  );

  const currentInputKey = useMemo(
    () => buildTechOptInputKey(state.techOpt, activeSkillLimitCap),
    [state.techOpt, activeSkillLimitCap],
  );

  const [initialCache] = useState(() => {
    const raw = readOptimizeCache(cache, 'tech', isTechOptCachePayload);
    if (!raw) return null;
    if (!raw.contextKey || raw.contextKey !== currentContextKey) return null;
    if (!raw.techPreset || raw.techPreset !== state.techPreset) return null;
    if (!raw.inputKey || raw.inputKey !== currentInputKey) return null;
    return raw;
  });

  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<TechOptimizeProgress>({
    phase: 'fodder',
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
  const [baselineTechPreset, setBaselineTechPreset] = useState<TechPresetKey | null>(() =>
    initialCache?.baselineTechSnapshot
      ? (initialCache.techPreset ?? state.techPreset)
      : null,
  );
  const [baselineScore, setBaselineScore] = useState<number | null>(
    () => (typeof initialCache?.baselineScore === 'number' ? initialCache.baselineScore : null),
  );
  const [resultContextKey, setResultContextKey] = useState<string | null>(() =>
    initialCache ? (initialCache.contextKey ?? currentContextKey) : null,
  );
  const [resultInputKey, setResultInputKey] = useState<string | null>(() =>
    initialCache ? (initialCache.inputKey ?? null) : null,
  );
  const [errorText, setErrorText] = useState('');

  const currentTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;

  const resolvedEffectiveSkills = useMemo(() => {
    if (effectiveSkills) return effectiveSkills;
    const sanitized: Record<string, boolean> = {
      ...state.skills,
      Molotov: false,
      Rocket: false,
      Drone: false,
      Drill: false,
    };
    const locked = getLockedPassives(currentTechs, sanitized);
    for (const p of locked) sanitized[p] = true;
    return sanitized;
  }, [effectiveSkills, state.skills, currentTechs]);

  const resolvedEvalContext = useMemo(() => {
    if (evalContext) return evalContext;
    return buildCombatContextWithTechs({
      context: state.context,
      techPreset: state.techPreset,
      techPresets: state.techPresets,
      skills: resolvedEffectiveSkills,
      survivors: state.survivors,
      collectibles: state.collectibles,
      pets: state.pets,
      mounts: state.mounts,
      guild: state.guild,
      inputMode: state.inputMode,
      simplePanel: state.simplePanel,
    });
  }, [
    evalContext,
    state.context,
    state.techPreset,
    state.techPresets,
    resolvedEffectiveSkills,
    state.survivors,
    state.collectibles,
    state.pets,
    state.mounts,
    state.guild,
    state.inputMode,
    state.simplePanel,
  ]);

  const runIdRef = useRef(0);
  const pausedRef = useRef(false);
  const prevContextKeyRef = useRef(currentContextKey);
  const prevTechPresetRef = useRef(state.techPreset);

  useEffect(() => {
    if (
      prevContextKeyRef.current === currentContextKey &&
      prevTechPresetRef.current === state.techPreset
    ) {
      return;
    }
    prevContextKeyRef.current = currentContextKey;
    prevTechPresetRef.current = state.techPreset;
    runIdRef.current += 1;
    pausedRef.current = false;
    setRunning(false);
    setPaused(false);
    setPreviewResults([]);
    setSelectedIdx(0);
    setBaselineTechSnapshot(null);
    setBaselineTechPreset(null);
    setBaselineScore(null);
    setStoredAppliedIdx(-1);
    setAppliedFingerprint(null);
    setResultContextKey(null);
    setResultInputKey(null);
    setErrorText('');
    writeOptimizeCache(cache, 'tech', null);
  }, [currentContextKey, state.techPreset, cache]);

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
    if (resultContextKey !== null && resultContextKey !== currentContextKey) {
      writeOptimizeCache(cache, 'tech', null);
      return;
    }
    if (resultInputKey !== null && resultInputKey !== currentInputKey) {
      writeOptimizeCache(cache, 'tech', null);
      return;
    }
    if (baselineTechPreset !== null && baselineTechPreset !== state.techPreset) {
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
      contextKey: resultContextKey ?? currentContextKey,
      inputKey: resultInputKey ?? currentInputKey,
      techPreset: baselineTechPreset ?? state.techPreset,
    });
  }, [
    cache,
    previewResults,
    selectedIdx,
    storedAppliedIdx,
    appliedFingerprint,
    baselineTechSnapshot,
    baselineTechPreset,
    baselineScore,
    resultContextKey,
    resultInputKey,
    currentContextKey,
    currentInputKey,
    state.techPreset,
  ]);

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

  const syncFromCurrentTechs = useCallback(
    (options?: { silent?: boolean }) => {
      const curTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
      const derived = deriveTechOptFromCurrentTechs(curTechs);
      patchTechOpt(derived);
      if (!options?.silent) {
        platform.feedback.toast('已同步当前配置');
      }
    },
    [state.techPresets, state.techPreset, patchTechOpt, platform],
  );

  const syncBeforeOpen = useCallback(() => {
    const curTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
    const derived = deriveTechOptFromCurrentTechs(curTechs);
    const alreadySynced =
      state.techOpt.chips === derived.chips &&
      sliceFingerprint(state.techOpt.enabledForms) === sliceFingerprint(derived.enabledForms) &&
      sliceFingerprint(state.techOpt.fodder) === sliceFingerprint(derived.fodder);

    if (previewResults.length === 0) {
      if (!alreadySynced) {
        patchTechOpt(derived);
      }
      return;
    }

    const isApplied = appliedIdx >= 0;
    const isBaseline =
      baselineTechSnapshot !== null &&
      sliceFingerprint(curTechs) === sliceFingerprint(baselineTechSnapshot.techs);
    if (!isApplied && !isBaseline) {
      if (!alreadySynced) {
        patchTechOpt(derived);
      }
      setPreviewResults([]);
      setSelectedIdx(0);
      setBaselineTechSnapshot(null);
      setBaselineTechPreset(null);
      setBaselineScore(null);
      setStoredAppliedIdx(-1);
      setAppliedFingerprint(null);
      setResultContextKey(null);
      setResultInputKey(null);
      setErrorText('');
      writeOptimizeCache(cache, 'tech', null);
    }
  }, [
    state.techPresets,
    state.techPreset,
    state.techOpt.chips,
    state.techOpt.enabledForms,
    state.techOpt.fodder,
    previewResults.length,
    appliedIdx,
    baselineTechSnapshot,
    patchTechOpt,
    cache,
  ]);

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
    const curTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
    const effective = resolveEffectiveTechOptInputs(opt, curTechs, activeSkillLimitCap);

    if (effective.enabledModes.length === 0) {
      platform.feedback.toast('请至少开启 1 个双生配件形态');
      return;
    }
    if (effective.chips <= 0) {
      platform.feedback.toast('请填写大于 0 的谐振芯片数量');
      return;
    }

    const derivedCurrent = deriveTechOptFromCurrentTechs(curTechs);
    const enabledModeSet = new Set<TechModeId>(effective.enabledModes);
    const hasDisabledDeployedMode = Object.entries(derivedCurrent.enabledForms).some(
      ([mode, on]) => on && !enabledModeSet.has(mode as TechModeId),
    );
    const effectiveFodderTotal = FODDER_TIERS.reduce(
      (sum, tier) => sum + (effective.fodder[tier] ?? 0),
      0,
    );
    const deployedFodderTotal = FODDER_TIERS.reduce(
      (sum, tier) => sum + (derivedCurrent.fodder[tier] ?? 0),
      0,
    );
    const hasLowerFodderTier = FODDER_TIERS.some(
      (tier) => (effective.fodder[tier] ?? 0) < (derivedCurrent.fodder[tier] ?? 0),
    );
    const isDowngradeOrSubset =
      effective.chips < derivedCurrent.chips ||
      hasDisabledDeployedMode ||
      effectiveFodderTotal < deployedFodderTotal ||
      hasLowerFodderTier;

    const runId = ++runIdRef.current;
    pausedRef.current = false;
    setPaused(false);
    setRunning(true);
    setErrorText('');
    setSelectedIdx(0);
    setProgress({ phase: 'fodder', percent: 2, phasePercent: 2, elapsedMs: 0 });

    // 先让出主线程一帧，确保 Taro/React 立即完成计算中界面的渲染，避免被后续同步计算阻塞
    await new Promise<void>((resolve) => setTimeout(resolve, 16));
    if (runIdRef.current !== runId) return;

    const context = resolvedEvalContext;
    const baseSnap = evaluateDamageSnapshot(state.loadout, context);
    const currentBaselineScore = baseSnap.multiplier;

    // 仅保留已启用双生形态对应的技能约束（不再包含传统普通配件与普通技能）
    const reachable = new Set<ActiveSkillId>(effective.enabledModes);
    const filteredSkillsMap: Partial<Record<ActiveSkillId, 'enabled' | 'forced' | 'disabled'>> = {};
    let forcedCount = 0;
    for (const sk of reachable) {
      const st = opt.skillStates[sk];
      if (st) {
        filteredSkillsMap[sk] = st;
        if (st === 'forced') forcedCount += 1;
      }
    }
    if (forcedCount > 6) {
      platform.feedback.toast('最多锁定 6 个双生主动技能');
      return;
    }
    const effectiveSkillLimit = Math.min(6, Math.max(effective.activeSkillLimit, forcedCount));

    let lastProgressEmitMs = 0;
    let lastProgressKey = '';

    try {
      const results = await runOptimizer(
        {
          loadout: state.loadout,
          context,
          currentTechs: curTechs,
          currentSkills: resolvedEffectiveSkills,
          enabledModes: effective.enabledModes,
          limitMode: opt.limitMode,
          modeBounds: opt.limitMode === 'advanced' ? opt.bounds : undefined,
          fodderInventory: effective.fodder,
          chips: effective.chips,
          activeSkillLimit: effectiveSkillLimit,
          skillsMap: filteredSkillsMap,
          speedMode: platform.runtimeProfile === 'miniapp' ? 'fast' : 'normal',
          strategy: 'optimize',
          fodderStrategy: 'smart',
          topN: 5,
          runtimeProfile: platform.runtimeProfile,
          onProgress: (p) => {
            if (runIdRef.current !== runId) return;
            const evalBucket = Math.floor((p.evaluated ?? 0) / 512);
            const key = `${p.phase}|${p.stepText ?? ''}|${p.percent}|${evalBucket}`;
            if (key === lastProgressKey) return;
            const now = Date.now();
            if (p.percent < 100 && now - lastProgressEmitMs < 90) return;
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
          chunkMs: platform.runtimeProfile === 'web' ? 24 : 20,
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

      if (
        !isDowngradeOrSubset &&
        currentBaselineScore > 0 &&
        results[0].score <= currentBaselineScore * (1 + 1e-9)
      ) {
        setPreviewResults([]);
        setStoredAppliedIdx(-1);
        setAppliedFingerprint(null);
        setErrorText('当前配置已是最优，未找到更好的方案');
        return;
      }

      const top5 = results.slice(0, 5);
      setBaselineTechSnapshot({ techs: curTechs, skills: { ...resolvedEffectiveSkills } });
      setBaselineTechPreset(state.techPreset);
      setBaselineScore(currentBaselineScore);
      setResultContextKey(currentContextKey);
      setResultInputKey(currentInputKey);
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
  }, [
    state,
    activeSkillLimitCap,
    resolvedEvalContext,
    resolvedEffectiveSkills,
    currentContextKey,
    currentInputKey,
    platform,
    runOptimizer,
  ]);

  const applyResult = useCallback(
    (index = selectedIdx) => {
      const target = previewResults[index];
      if (!target) return;
      const baseTechs =
        baselineTechSnapshot?.techs ?? state.techPresets[state.techPreset] ?? state.techPresets.A;
      const baseSkills = baselineTechSnapshot?.skills ?? resolvedEffectiveSkills;
      if (!baselineTechSnapshot) {
        setBaselineTechSnapshot({ techs: baseTechs, skills: { ...baseSkills } });
        setBaselineTechPreset(state.techPreset);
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
      platform.feedback.toast(`已应用方案 ${index + 1}`, 'success');
    },
    [
      selectedIdx,
      previewResults,
      baselineTechSnapshot,
      resolvedEffectiveSkills,
      state,
      persistState,
      closeSheet,
      platform,
    ],
  );

  const selectAppliedPlan = useCallback(
    (index: number) => {
      const target = previewResults[index];
      if (!target) return;
      const baseTechs =
        baselineTechSnapshot?.techs ?? state.techPresets[state.techPreset] ?? state.techPresets.A;
      const baseSkills = baselineTechSnapshot?.skills ?? resolvedEffectiveSkills;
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
    [previewResults, baselineTechSnapshot, resolvedEffectiveSkills, state, persistState],
  );

  const restoreBaseline = useCallback(() => {
    if (!baselineTechSnapshot) return;
    if (baselineTechPreset && baselineTechPreset !== state.techPreset) {
      setBaselineTechSnapshot(null);
      setBaselineTechPreset(null);
      setBaselineScore(null);
      setStoredAppliedIdx(-1);
      setAppliedFingerprint(null);
      return;
    }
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
  }, [baselineTechSnapshot, baselineTechPreset, state, persistState, platform]);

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
    syncFromCurrentTechs,
    syncBeforeOpen,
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import {
  GEAR_SLOT_LABELS_ZH,
  WHITELISTED_GEARS,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import type { CombatContext, LoadoutMap } from '../engine/multiplier';
import type { ItemOptimizeMap, ItemOptimizeState } from '../optimizer/candidate-builder';
import { runGearCoreOptimizerAsync } from '../optimizer/gear-core-optimizer';
import type { DamageCalcTierKey } from '../presentation/icons';
import { createDefaultItemOptimizeMap } from '../presentation/optimizer-config';
import { SIO_SLOT_ORDER } from '../presentation/plans';
import {
  ALL_DAMAGE_GEAR_IDS,
  DAMAGE_SLOT_OPTIONS,
  MAX_CORE_BUDGET_INPUT,
  cloneItemOptimizeMap,
  evaluateDamageSnapshot,
  parseNonNegInt,
  sanitizeSavedOptimization,
  type DamageSnapshot,
  type OptimizeBudgetInput,
  type PersistedDamageCalcState,
} from '../state/schema';
import {
  readOptimizeCache,
  sliceFingerprint,
  writeOptimizeCache,
  type OptimizeCacheConfig,
} from '../state/optimize-result-cache';
import { nowMs } from '../utils/now';
import type {
  DamageSheetKind,
  OptimizeEditSide,
  OptimizeResultPreview,
} from './useDamageCalcController';

const NEXT_OPTIMIZE_STATE: Record<ItemOptimizeState, ItemOptimizeState> = {
  enabled: 'stash',
  stash: 'disabled',
  disabled: 'enabled',
};

export interface GearCoreBudgetLink {
  readBudget?: () => { relicCores: number; transmuteCores: number } | null;
  writeBudget?: (patch: { relicCores?: number; transmuteCores?: number }) => void;
}

export interface UseGearOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  snapshot: DamageSnapshot;
  persistState: (next: PersistedDamageCalcState) => void;
  setActiveSheet: (sheet: DamageSheetKind) => void;
  runOptimizer?: typeof runGearCoreOptimizerAsync;
  cache?: OptimizeCacheConfig;
  coreBudgetLink?: GearCoreBudgetLink;
}

interface GearOptCachePayload {
  loadouts: LoadoutMap[];
  budget: OptimizeBudgetInput;
  selectedIdx: number;
  baselineLoadout: LoadoutMap | null;
  isUnderBudget: boolean;
  contextKey?: string;
}

function buildGearOptContextKey(state: PersistedDamageCalcState): string {
  const normalizedGameMode =
    state.context.gameMode === 'ee'
      ? 'ee'
      : state.context.gameMode === 'lme2'
        ? 'lme2'
        : 'lme1';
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
  });
}

function isGearOptCachePayload(raw: unknown): raw is GearOptCachePayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.loadouts) || obj.loadouts.length === 0) return false;
  if (!obj.budget || typeof obj.budget !== 'object') return false;
  const b = obj.budget as Record<string, unknown>;
  return typeof b.relicCores === 'number' && typeof b.transmuteCores === 'number';
}

function createDefaultOptimizeMapWithS3(): ItemOptimizeMap {
  const map = createDefaultItemOptimizeMap(ALL_DAMAGE_GEAR_IDS);
  for (const id of ALL_DAMAGE_GEAR_IDS) {
    const entry = map[id];
    if (!entry) continue;
    entry.state = id === 'Judgment Necklace' ? 'stash' : 'enabled';
    if (WHITELISTED_GEARS[id]?.rarity === 'S') {
      entry.min.base = 3;
      entry.max.base = 3;
    }
  }
  return map;
}

export function useGearOptimizeController({
  platform,
  state,
  evalContext,
  snapshot,
  persistState,
  setActiveSheet,
  runOptimizer = runGearCoreOptimizerAsync,
  cache,
  coreBudgetLink,
}: UseGearOptimizeControllerParams) {
  const currentContextKey = useMemo(() => buildGearOptContextKey(state), [
    state.context.gameMode,
    state.context.lmeStatsOverrides,
    state.context.eeScheduleId,
    state.context.eeGroup,
    state.context.atkBase,
    state.context.atkFinal,
    state.inputMode,
    state.simplePanel,
  ]);
  const [initialCache] = useState(() => {
    const raw = readOptimizeCache(cache, 'gear', isGearOptCachePayload);
    if (!raw) return null;
    if (raw.contextKey && raw.contextKey !== currentContextKey) return null;
    return raw;
  });
  const [optSide, setOptSide] = useState<OptimizeEditSide>('max');
  const [optEntries, setOptEntries] = useState<ItemOptimizeMap>(() =>
    createDefaultOptimizeMapWithS3(),
  );
  const [optRelicInput, setOptRelicInput] = useState('0');
  const [optTransmuteInput, setOptTransmuteInput] = useState('0');
  const [optEternalInput, setOptEternalInput] = useState('');
  const [optVoidInput, setOptVoidInput] = useState('');
  const [optChaosInput, setOptChaosInput] = useState('');
  const [optProgress, setOptProgress] = useState(0);
  const [optStageText, setOptStageText] = useState('正在运行装备对比');
  const [optElapsedMs, setOptElapsedMs] = useState(0);
  const [optEvaluated, setOptEvaluated] = useState(0);
  const [optPaused, setOptPaused] = useState(false);
  const [optPlanLoadouts, setOptPlanLoadouts] = useState<LoadoutMap[]>(
    () => initialCache?.loadouts ?? [],
  );
  const [optPlanBudget, setOptPlanBudget] = useState<OptimizeBudgetInput | null>(
    () => initialCache?.budget ?? null,
  );
  const [optSelectedIdx, setOptSelectedIdx] = useState(() => {
    if (!initialCache) return 0;
    return Math.min(Math.max(0, initialCache.selectedIdx), initialCache.loadouts.length - 1);
  });
  const [optBaselineLoadout, setOptBaselineLoadout] = useState<LoadoutMap | null>(
    () => initialCache?.baselineLoadout ?? null,
  );
  const [optIsUnderBudget, setOptIsUnderBudget] = useState(
    () => initialCache?.isUnderBudget ?? false,
  );
  const [optPlanContextKey, setOptPlanContextKey] = useState<string | null>(
    () => (initialCache ? (initialCache.contextKey ?? currentContextKey) : null),
  );
  const optRunIdRef = useRef(0);
  const optPausedRef = useRef(false);
  const prevContextKeyRef = useRef(currentContextKey);

  // 切换玩法模式（远征/对战/回响）、对战减益、回响Boss或简约/全量模式时，自动失效旧装备优化方案
  useEffect(() => {
    if (prevContextKeyRef.current === currentContextKey) return;
    prevContextKeyRef.current = currentContextKey;
    if (optPlanContextKey !== null && optPlanContextKey !== currentContextKey) {
      setOptPlanLoadouts([]);
      setOptPlanBudget(null);
      setOptSelectedIdx(0);
      setOptBaselineLoadout(null);
      setOptIsUnderBudget(false);
      setOptPlanContextKey(null);
    }
  }, [currentContextKey, optPlanContextKey]);

  const optPlans = useMemo<OptimizeResultPreview[]>(() => {
    if (!optPlanBudget || optPlanLoadouts.length === 0) return [];
    return optPlanLoadouts.map((loadout) => ({
      loadout,
      snapshot: evaluateDamageSnapshot(loadout, evalContext),
      budget: optPlanBudget,
    }));
  }, [optPlanLoadouts, optPlanBudget, evalContext]);

  const optAppliedIdx = useMemo(() => {
    if (optPlanLoadouts.length === 0) return -1;
    const curFp = sliceFingerprint(state.loadout);
    return optPlanLoadouts.findIndex((l) => sliceFingerprint(l) === curFp);
  }, [optPlanLoadouts, state.loadout]);

  const optIsAtBaseline = useMemo(() => {
    if (!optBaselineLoadout) return false;
    return sliceFingerprint(state.loadout) === sliceFingerprint(optBaselineLoadout);
  }, [optBaselineLoadout, state.loadout]);

  const optResult = optPlans[optSelectedIdx] ?? optPlans[0] ?? null;

  useEffect(() => {
    if (optPlanLoadouts.length === 0 || !optPlanBudget) {
      writeOptimizeCache(cache, 'gear', null);
      return;
    }
    writeOptimizeCache<GearOptCachePayload>(cache, 'gear', {
      loadouts: optPlanLoadouts,
      budget: optPlanBudget,
      selectedIdx: optSelectedIdx,
      baselineLoadout: optBaselineLoadout,
      isUnderBudget: optIsUnderBudget,
      contextKey: optPlanContextKey ?? currentContextKey,
    });
  }, [
    cache,
    optPlanLoadouts,
    optPlanBudget,
    optSelectedIdx,
    optBaselineLoadout,
    optIsUnderBudget,
    optPlanContextKey,
    currentContextKey,
  ]);

  useEffect(() => {
    return () => {
      optPausedRef.current = false;
      optRunIdRef.current += 1;
    };
  }, []);

  const cancelRunningOptimize = useCallback(() => {
    optPausedRef.current = false;
    setOptPaused(false);
    optRunIdRef.current += 1;
  }, []);

  const togglePauseOptimize = useCallback(() => {
    const next = !optPausedRef.current;
    optPausedRef.current = next;
    setOptPaused(next);
  }, []);

  const openOptimizeSheet = useCallback(() => {
    const defaults = createDefaultOptimizeMapWithS3();
    const saved = sanitizeSavedOptimization(state.optimization);
    const equippedIds = SIO_SLOT_ORDER.map((slot) => state.loadout[slot].gearId);

    // 检测当前穿戴 S 装且配有背包 SS 混沌的部位，确保同部位 SS 装备默认设为 stash 而非 disabled
    const activeStashSS = new Set<WhitelistedGearId>();
    for (const slot of SIO_SLOT_ORDER) {
      const slotItem = state.loadout[slot];
      const gearDef = WHITELISTED_GEARS[slotItem.gearId];
      if (gearDef?.rarity === 'S' && slotItem.stashChaos && slotItem.c > 0) {
        const ssId = DAMAGE_SLOT_OPTIONS[slot].find((gid) => WHITELISTED_GEARS[gid]?.rarity === 'SS');
        if (ssId) activeStashSS.add(ssId);
      }
    }

    for (const id of ALL_DAMAGE_GEAR_IDS) {
      const savedEntry = saved?.entries?.[id];
      if (savedEntry) {
        const isS = WHITELISTED_GEARS[id]?.rarity === 'S';
        const min = { ...savedEntry.min };
        const max = { ...savedEntry.max };
        if (isS && min.base === 0 && max.base === 3) {
          min.base = 3;
        }
        // 若用户当前正在使用该 SS 作为背包混沌，而旧缓存将其禁用，则自动恢复为 stash；S 装无混沌禁止处于 stash
        const normalizedSavedState: ItemOptimizeState =
          isS && savedEntry.state === 'stash'
            ? equippedIds.includes(id)
              ? 'enabled'
              : 'disabled'
            : savedEntry.state;
        const nextState: ItemOptimizeState =
          activeStashSS.has(id) && normalizedSavedState === 'disabled'
            ? 'stash'
            : equippedIds.includes(id) && normalizedSavedState === 'disabled'
              ? 'enabled'
              : normalizedSavedState;
        defaults[id] = {
          state: nextState,
          min,
          max,
        };
      } else if (defaults[id]) {
        defaults[id]!.state =
          id === 'Judgment Necklace'
            ? 'stash'
            : activeStashSS.has(id) && !equippedIds.includes(id)
              ? 'stash'
              : 'enabled';
      }
    }

    // 优先使用「我的核心」联动库存；未启用过「我的核心」时沿用原有预算与当前装备下限逻辑
    const linkedBudget = coreBudgetLink?.readBudget?.() ?? null;
    const savedMaterialLimits = {
      ...(saved?.budget?.eCores !== undefined ? { eCores: saved.budget.eCores } : {}),
      ...(saved?.budget?.vCores !== undefined ? { vCores: saved.budget.vCores } : {}),
      ...(saved?.budget?.cCores !== undefined ? { cCores: saved.budget.cCores } : {}),
    };
    const budget: OptimizeBudgetInput = linkedBudget
      ? {
          relicCores: linkedBudget.relicCores,
          transmuteCores: linkedBudget.transmuteCores,
          ...savedMaterialLimits,
        }
      : saved?.budget
        ? {
            relicCores: Math.max(saved.budget.relicCores, snapshot.totalCores.cores),
            transmuteCores: Math.max(saved.budget.transmuteCores, snapshot.totalCores.transmuteCores),
            ...savedMaterialLimits,
          }
        : {
            relicCores: snapshot.totalCores.cores,
            transmuteCores: snapshot.totalCores.transmuteCores,
          };

    const budgetChangedFromPlan =
      optPlanLoadouts.length > 0 &&
      optPlanBudget !== null &&
      (optPlanBudget.relicCores !== budget.relicCores ||
        optPlanBudget.transmuteCores !== budget.transmuteCores ||
        optPlanBudget.eCores !== budget.eCores ||
        optPlanBudget.vCores !== budget.vCores ||
        optPlanBudget.cCores !== budget.cCores);
    if (budgetChangedFromPlan) {
      setOptPlanLoadouts([]);
      setOptPlanBudget(null);
      setOptSelectedIdx(0);
      setOptBaselineLoadout(null);
      setOptIsUnderBudget(false);
      setOptPlanContextKey(null);
    }

    setOptEntries(defaults);
    setOptRelicInput(String(budget.relicCores));
    setOptTransmuteInput(String(budget.transmuteCores));
    setOptEternalInput(budget.eCores !== undefined ? String(budget.eCores) : '');
    setOptVoidInput(budget.vCores !== undefined ? String(budget.vCores) : '');
    setOptChaosInput(budget.cCores !== undefined ? String(budget.cCores) : '');
    setOptSide('max');
    setActiveSheet(optPlanLoadouts.length > 0 && !budgetChangedFromPlan ? 'opt-result' : 'opt-config');
  }, [
    state.optimization,
    state.loadout,
    snapshot.totalCores,
    setActiveSheet,
    optPlanLoadouts.length,
    optPlanBudget,
    coreBudgetLink,
  ]);

  const reopenOptimizeConfig = useCallback(() => {
    optPausedRef.current = false;
    setOptPaused(false);
    optRunIdRef.current += 1;
    setActiveSheet('opt-config');
  }, [setActiveSheet]);

  const cycleOptItemState = useCallback((gearId: WhitelistedGearId) => {
    setOptEntries((prev) => {
      const entry = prev[gearId];
      if (!entry) return prev;
      const isS = WHITELISTED_GEARS[gearId]?.rarity === 'S';
      // S 装备无混沌融合，不允许切换到「放背包 (stash)」，仅在佩戴与禁用间切换
      const nextState: ItemOptimizeState = isS
        ? entry.state === 'enabled'
          ? 'disabled'
          : 'enabled'
        : NEXT_OPTIMIZE_STATE[entry.state];
      const nextMin =
        isS && nextState === 'enabled' && entry.min.base === 0 && entry.max.base === 3
          ? { ...entry.min, base: 3 }
          : entry.min;
      return {
        ...prev,
        [gearId]: { ...entry, state: nextState, min: nextMin },
      };
    });
  }, []);

  const updateOptStarBound = useCallback(
    (gearId: WhitelistedGearId, key: DamageCalcTierKey, value: number) => {
      const field = key === 'baseAf' ? 'base' : key;
      setOptEntries((prev) => {
        const entry = prev[gearId];
        if (!entry) return prev;
        const nextMin = { ...entry.min };
        const nextMax = { ...entry.max };
        if (optSide === 'min') {
          nextMin[field] = value;
          nextMax[field] = Math.max(value, nextMax[field]);
        } else {
          nextMax[field] = value;
          nextMin[field] = Math.min(value, nextMin[field]);
        }
        return { ...prev, [gearId]: { ...entry, min: nextMin, max: nextMax } };
      });
    },
    [optSide],
  );

  const handleOptRelicInputChange = useCallback(
    (next: string) => {
      setOptRelicInput(next);
      const parsed = parseNonNegInt(next);
      if (parsed !== null && parsed <= MAX_CORE_BUDGET_INPUT) {
        coreBudgetLink?.writeBudget?.({ relicCores: parsed });
      }
    },
    [coreBudgetLink],
  );

  const handleOptTransmuteInputChange = useCallback(
    (next: string) => {
      setOptTransmuteInput(next);
      const parsed = parseNonNegInt(next);
      if (parsed !== null && parsed <= MAX_CORE_BUDGET_INPUT) {
        coreBudgetLink?.writeBudget?.({ transmuteCores: parsed });
      }
    },
    [coreBudgetLink],
  );

  const resetOptBudget = useCallback(() => {
    const linkedBudget = coreBudgetLink?.readBudget?.() ?? null;
    const nextRelic = linkedBudget ? linkedBudget.relicCores : snapshot.totalCores.cores;
    const nextTransmute = linkedBudget
      ? linkedBudget.transmuteCores
      : snapshot.totalCores.transmuteCores;
    setOptRelicInput(String(nextRelic));
    setOptTransmuteInput(String(nextTransmute));
    setOptEternalInput('');
    setOptVoidInput('');
    setOptChaosInput('');
  }, [coreBudgetLink, snapshot.totalCores.cores, snapshot.totalCores.transmuteCores]);

  const startOptimize = useCallback(async () => {
    const relicCores = parseNonNegInt(optRelicInput);
    const transmuteCores = parseNonNegInt(optTransmuteInput);
    if (
      relicCores === null ||
      transmuteCores === null ||
      relicCores > MAX_CORE_BUDGET_INPUT ||
      transmuteCores > MAX_CORE_BUDGET_INPUT
    ) {
      platform.feedback.toast(`核心预算需在 0 ~ ${MAX_CORE_BUDGET_INPUT} 之间`);
      return;
    }

    const parseOptionalMaterial = (raw: string): { ok: true; value: number | undefined } | { ok: false } => {
      const trimmed = raw.trim();
      if (trimmed === '') return { ok: true, value: undefined };
      const parsed = parseNonNegInt(trimmed);
      if (parsed === null || parsed > MAX_CORE_BUDGET_INPUT) return { ok: false };
      return { ok: true, value: parsed };
    };
    const eRes = parseOptionalMaterial(optEternalInput);
    const vRes = parseOptionalMaterial(optVoidInput);
    const cRes = parseOptionalMaterial(optChaosInput);
    if (!eRes.ok || !vRes.ok || !cRes.ok) {
      platform.feedback.toast(`材料上限需在 0 ~ ${MAX_CORE_BUDGET_INPUT} 之间，留空表示不限`);
      return;
    }

    const emptySlot = SIO_SLOT_ORDER.find(
      (slot) => !DAMAGE_SLOT_OPTIONS[slot].some((id) => optEntries[id]?.state === 'enabled'),
    );
    if (emptySlot) {
      platform.feedback.toast(`${GEAR_SLOT_LABELS_ZH[emptySlot]}至少需要一件参与佩戴的装备`);
      return;
    }

    const entriesSnapshot = cloneItemOptimizeMap(optEntries);
    const budget: OptimizeBudgetInput = {
      relicCores,
      transmuteCores,
      ...(eRes.value !== undefined ? { eCores: eRes.value } : {}),
      ...(vRes.value !== undefined ? { vCores: vRes.value } : {}),
      ...(cRes.value !== undefined ? { cCores: cRes.value } : {}),
    };
    const baselineLoadoutSnapshot = state.loadout;
    persistState({ ...state, optimization: { entries: entriesSnapshot, budget } });
    coreBudgetLink?.writeBudget?.({ relicCores, transmuteCores });

    const runId = ++optRunIdRef.current;
    const startedAt = nowMs();
    optPausedRef.current = false;
    setOptPaused(false);
    setOptProgress(4);
    setOptStageText('正在筛选部位候选方案');
    setOptElapsedMs(0);
    setOptEvaluated(0);
    setActiveSheet('opt-running');

    // 平滑动画驱动器：避免求解器在 50~150ms 内快速收敛时 React 批处理导致进度条“直接跳过”
    let realPct = 0;
    let visualPct = 4;
    let hasStageFromSolver = false;
    const smoothTimer = setInterval(() => {
      if (optRunIdRef.current !== runId) {
        clearInterval(smoothTimer);
        return;
      }
      if (optPausedRef.current) return;

      const cap = realPct >= 100 ? 100 : Math.max(realPct, 28);
      if (visualPct < cap) {
        const step =
          realPct >= 100
            ? Math.max(12, Math.ceil((100 - visualPct) * 0.45))
            : visualPct < realPct
              ? Math.max(3, Math.ceil((realPct - visualPct) * 0.35))
              : 2;
        visualPct = Math.min(cap, visualPct + step);
        setOptProgress(Math.round(visualPct));
        if (!hasStageFromSolver && realPct < 100) {
          if (visualPct >= 16) {
            setOptStageText('正在进行核心与神炼方案对比');
          }
        }
      }
      setOptElapsedMs(Math.round(nowMs() - startedAt));
    }, 50);

    try {
      // 让出主线程 40ms，确保视图层先完成从「优化设置」到「进度条界面」的渲染切换后再开始计算
      await new Promise((r) => setTimeout(r, 40));
      if (optRunIdRef.current !== runId) {
        clearInterval(smoothTimer);
        return;
      }

      const res = await runOptimizer(
        {
          currentLoadout: baselineLoadoutSnapshot,
          context: evalContext,
          itemEntries: entriesSnapshot,
          budget: {
            relicCores: budget.relicCores,
            transmuteCores: budget.transmuteCores,
            eCores: budget.eCores ?? 1e9,
            vCores: budget.vCores ?? 1e9,
            cCores: budget.cCores ?? 1e9,
            strictZeroMaterialLimits: true,
          },
          topN: 5,
          generateCurve: false,
          onProgress: (pct, stageText, evaluated) => {
            if (optRunIdRef.current === runId) {
              realPct = Math.max(realPct, pct);
              if (stageText) {
                hasStageFromSolver = true;
                setOptStageText(stageText);
              }
              if (typeof evaluated === 'number' && evaluated > 0) {
                setOptEvaluated(evaluated);
              }
              setOptElapsedMs(Math.round(nowMs() - startedAt));
            }
          },
        },
        {
          chunkMs: platform.runtimeProfile === 'web' ? 16 : 12,
          isCancelled: () => optRunIdRef.current !== runId,
          isPaused: () => optPausedRef.current,
        },
      );

      if (!res || optRunIdRef.current !== runId) {
        clearInterval(smoothTimer);
        return;
      }

      // 确保进度条有完整可见的推进动画至 100% 再切入结果页
      realPct = 100;
      setOptStageText('正在生成推荐配装');
      const minAnimMs = 520;
      while (optRunIdRef.current === runId && (visualPct < 100 || nowMs() - startedAt < minAnimMs)) {
        await new Promise((r) => setTimeout(r, 50));
        if (optRunIdRef.current !== runId) {
          clearInterval(smoothTimer);
          return;
        }
      }
      clearInterval(smoothTimer);
      if (optRunIdRef.current !== runId) return;
      setOptProgress(100);
      await new Promise((r) => setTimeout(r, 140));
      if (optRunIdRef.current !== runId) return;

      const validPlans: OptimizeResultPreview[] = [];
      for (const build of res.topBuilds) {
        const loadout = build.loadout;
        const valid = SIO_SLOT_ORDER.every(
          (slot) => entriesSnapshot[loadout[slot].gearId]?.state === 'enabled',
        );
        if (!valid) continue;
        const nextSnapshot = evaluateDamageSnapshot(loadout, evalContext);
        if (
          nextSnapshot.totalCores.cores > budget.relicCores ||
          nextSnapshot.totalCores.transmuteCores > budget.transmuteCores ||
          (budget.eCores !== undefined && nextSnapshot.totalCores.eCores > budget.eCores) ||
          (budget.vCores !== undefined && nextSnapshot.totalCores.vCores > budget.vCores) ||
          (budget.cCores !== undefined && nextSnapshot.totalCores.cCores > budget.cCores)
        ) {
          continue;
        }
        validPlans.push({ loadout, snapshot: nextSnapshot, budget });
      }

      if (validPlans.length === 0) {
        setActiveSheet('opt-empty');
        return;
      }

      setOptPlanLoadouts(validPlans.map((p) => p.loadout));
      setOptPlanBudget(budget);
      setOptSelectedIdx(0);
      setOptBaselineLoadout(baselineLoadoutSnapshot);
      setOptIsUnderBudget(
        budget.relicCores < res.baseline.totalCores.cores ||
          budget.transmuteCores < res.baseline.totalCores.transmuteCores ||
          (budget.eCores !== undefined && budget.eCores < res.baseline.totalCores.eCores) ||
          (budget.vCores !== undefined && budget.vCores < res.baseline.totalCores.vCores) ||
          (budget.cCores !== undefined && budget.cCores < res.baseline.totalCores.cCores),
      );
      setOptPlanContextKey(currentContextKey);
      setOptElapsedMs(Math.round(nowMs() - startedAt));
      setActiveSheet('opt-result');
    } catch {
      if (optRunIdRef.current === runId) {
        setActiveSheet('opt-error');
      }
    } finally {
      clearInterval(smoothTimer);
    }
  }, [
    optRelicInput,
    optTransmuteInput,
    optEternalInput,
    optVoidInput,
    optChaosInput,
    optEntries,
    state,
    evalContext,
    persistState,
    setActiveSheet,
    platform,
    runOptimizer,
    currentContextKey,
    coreBudgetLink,
  ]);

  const applyOptimizeResult = useCallback(
    (idx?: number) => {
      const targetIdx = typeof idx === 'number' ? idx : optSelectedIdx;
      const plan = optPlans[targetIdx];
      if (!plan) return;
      persistState({ ...state, loadout: plan.loadout });
      setOptSelectedIdx(targetIdx);
      setActiveSheet('closed');
      platform.feedback.toast(`已应用配装方案 ${targetIdx + 1}`, 'success');
    },
    [optPlans, optSelectedIdx, state, persistState, setActiveSheet, platform],
  );

  const selectAppliedGearPlan = useCallback(
    (idx: number) => {
      const plan = optPlans[idx];
      if (!plan) return;
      persistState({ ...state, loadout: plan.loadout });
      setOptSelectedIdx(idx);
    },
    [optPlans, state, persistState],
  );

  const restoreBaselineLoadout = useCallback(() => {
    if (!optBaselineLoadout) return;
    persistState({ ...state, loadout: optBaselineLoadout });
    platform.feedback.toast('已还原至优化前配装');
  }, [optBaselineLoadout, state, persistState, platform]);

  return {
    optSide,
    setOptSide,
    optEntries,
    optRelicInput,
    setOptRelicInput: handleOptRelicInputChange,
    optTransmuteInput,
    setOptTransmuteInput: handleOptTransmuteInputChange,
    optEternalInput,
    setOptEternalInput,
    optVoidInput,
    setOptVoidInput,
    optChaosInput,
    setOptChaosInput,
    resetOptBudget,
    optProgress,
    optStageText,
    optElapsedMs,
    optEvaluated,
    optPaused,
    optResult,
    optPlans,
    optSelectedIdx,
    setOptSelectedIdx,
    optAppliedIdx,
    optIsAtBaseline,
    optBaselineLoadout,
    optIsUnderBudget,
    cancelRunningOptimize,
    togglePauseOptimize,
    openOptimizeSheet,
    reopenOptimizeConfig,
    cycleOptItemState,
    updateOptStarBound,
    startOptimize,
    applyOptimizeResult,
    selectAppliedGearPlan,
    restoreBaselineLoadout,
  };
}

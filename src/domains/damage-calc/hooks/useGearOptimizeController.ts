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

export interface UseGearOptimizeControllerParams {
  platform: DankePlatformAdapter;
  state: PersistedDamageCalcState;
  evalContext: CombatContext;
  snapshot: DamageSnapshot;
  persistState: (next: PersistedDamageCalcState) => void;
  setActiveSheet: (sheet: DamageSheetKind) => void;
  runOptimizer?: typeof runGearCoreOptimizerAsync;
  cache?: OptimizeCacheConfig;
}

interface GearOptCachePayload {
  loadouts: LoadoutMap[];
  budget: OptimizeBudgetInput;
  selectedIdx: number;
  baselineLoadout: LoadoutMap | null;
  isUnderBudget: boolean;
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
    if (WHITELISTED_GEARS[id]?.rarity === 'S' && map[id]) {
      map[id]!.min.base = 3;
      map[id]!.max.base = 3;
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
}: UseGearOptimizeControllerParams) {
  const [initialCache] = useState(() =>
    readOptimizeCache(cache, 'gear', isGearOptCachePayload),
  );
  const [optSide, setOptSide] = useState<OptimizeEditSide>('max');
  const [optEntries, setOptEntries] = useState<ItemOptimizeMap>(() =>
    createDefaultOptimizeMapWithS3(),
  );
  const [optRelicInput, setOptRelicInput] = useState('0');
  const [optTransmuteInput, setOptTransmuteInput] = useState('0');
  const [optProgress, setOptProgress] = useState(0);
  const [optElapsedMs, setOptElapsedMs] = useState(0);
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
  const optRunIdRef = useRef(0);
  const optPausedRef = useRef(false);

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
    });
  }, [
    cache,
    optPlanLoadouts,
    optPlanBudget,
    optSelectedIdx,
    optBaselineLoadout,
    optIsUnderBudget,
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
        // 若用户当前正在使用该 SS 作为背包混沌，而旧缓存将其禁用，则自动恢复为 stash
        const nextState: ItemOptimizeState =
          activeStashSS.has(id) && savedEntry.state === 'disabled'
            ? 'stash'
            : equippedIds.includes(id) && savedEntry.state === 'disabled'
              ? 'enabled'
              : savedEntry.state;
        defaults[id] = {
          state: nextState,
          min,
          max,
        };
      } else if (defaults[id]) {
        defaults[id]!.state = equippedIds.includes(id)
          ? 'enabled'
          : activeStashSS.has(id)
            ? 'stash'
            : 'disabled';
      }
    }

    // 预算默认至少不低于当前装备总核心，避免升级/导入后沿用过小旧预算跑出降配负收益
    const budget = saved?.budget
      ? {
          relicCores: Math.max(saved.budget.relicCores, snapshot.totalCores.cores),
          transmuteCores: Math.max(saved.budget.transmuteCores, snapshot.totalCores.transmuteCores),
        }
      : {
          relicCores: snapshot.totalCores.cores,
          transmuteCores: snapshot.totalCores.transmuteCores,
        };

    setOptEntries(defaults);
    setOptRelicInput(String(budget.relicCores));
    setOptTransmuteInput(String(budget.transmuteCores));
    setOptSide('max');
    setActiveSheet(optPlanLoadouts.length > 0 ? 'opt-result' : 'opt-config');
  }, [state.optimization, state.loadout, snapshot.totalCores, setActiveSheet, optPlanLoadouts.length]);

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
      const nextState = NEXT_OPTIMIZE_STATE[entry.state];
      const isS = WHITELISTED_GEARS[gearId]?.rarity === 'S';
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

    const emptySlot = SIO_SLOT_ORDER.find(
      (slot) => !DAMAGE_SLOT_OPTIONS[slot].some((id) => optEntries[id]?.state === 'enabled'),
    );
    if (emptySlot) {
      platform.feedback.toast(`${GEAR_SLOT_LABELS_ZH[emptySlot]}至少需要一件参与佩戴的装备`);
      return;
    }

    const entriesSnapshot = cloneItemOptimizeMap(optEntries);
    const budget: OptimizeBudgetInput = { relicCores, transmuteCores };
    const baselineLoadoutSnapshot = state.loadout;
    persistState({ ...state, optimization: { entries: entriesSnapshot, budget } });

    const runId = ++optRunIdRef.current;
    const startedAt = nowMs();
    optPausedRef.current = false;
    setOptPaused(false);
    setOptProgress(0);
    setOptElapsedMs(0);
    setActiveSheet('opt-running');

    try {
      const res = await runOptimizer(
        {
          currentLoadout: baselineLoadoutSnapshot,
          context: evalContext,
          itemEntries: entriesSnapshot,
          budget: { ...budget, eCores: 99999, vCores: 99999, cCores: 99999 },
          topN: 5,
          generateCurve: false,
          onProgress: (pct) => {
            if (optRunIdRef.current === runId) {
              setOptProgress(pct);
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

      if (!res || optRunIdRef.current !== runId) return;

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
          nextSnapshot.totalCores.transmuteCores > budget.transmuteCores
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
          budget.transmuteCores < res.baseline.totalCores.transmuteCores,
      );
      setOptElapsedMs(Math.round(nowMs() - startedAt));
      setActiveSheet('opt-result');
    } catch {
      if (optRunIdRef.current === runId) {
        setActiveSheet('opt-error');
      }
    }
  }, [
    optRelicInput,
    optTransmuteInput,
    optEntries,
    state,
    evalContext,
    persistState,
    setActiveSheet,
    platform,
    runOptimizer,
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
    setOptRelicInput,
    optTransmuteInput,
    setOptTransmuteInput,
    optProgress,
    optElapsedMs,
    optPaused,
    optResult,
    optPlans,
    optSelectedIdx,
    setOptSelectedIdx,
    optAppliedIdx,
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

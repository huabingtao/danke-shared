import { useCallback, useMemo, useRef, useState } from 'react';
import type { DankePlatformAdapter } from '../../../platform';
import {
  COLLECTIBLE_DATABASE,
  CUSTOM_SET_ELIGIBLE_SET,
  MAX_COLLECTIBLE_STAR,
  type CollectibleId,
} from '../constants/collectible-database';
import type { StatKey } from '../constants/stat-keys';
import { CUSTOM_SET_DEFINITIONS } from '../constants/collectible-sets';
import {
  EE_SCHEDULE_NONE,
  normalizeEeGroup,
  resolveEeScheduleById,
  resolveEeScheduleMeta,
  resolveExactTodayEeBoss,
  type EeGroupId,
} from '../constants/ee-schedule';
import {
  CLAN_LEVEL_MAX,
  CLAN_LEVEL_MIN,
  createEmptyGuildConfig,
  createFullGuildConfig,
  sanitizeGuildConfig,
  type GuildConfigState,
  type TurfStatKey,
} from '../constants/guild-database';
import {
  WHITELISTED_GEARS,
  type GearSlotType,
} from '../constants/gear-whitelist';
import {
  HERO_DATABASE,
  type SurvivorHeroId,
} from '../constants/hero-database';
import {
  MAX_XENO_PET_STARS,
  XENO_PET_DATABASE,
  type XenoPetId,
  type XenoSkillId,
} from '../constants/pet-database';
import {
  calcActiveStarSync,
  calcXenoPetResourceSummary,
  calcXenoPetSkillPanelSummary,
  createEmptySkillTuple,
  type XenoPetSlotConfig,
  type XenoSkillTuple,
} from '../engine/pet-eval';
import {
  PASSIVE_SKILLS,
  TWINBORN_TECHS,
  type PassiveSkillId,
  type TechPartId,
  type TwinbornTechId,
} from '../constants/tech-database';
import {
  COLLECTIBLE_NONE,
  calcCollectibleResourceSummary,
  resolveUpgradedCollectibles,
  summarizeAllCollectibleSets,
} from '../engine/collectible-eval';
import {
  aggregateSurvivors,
  calcHarmonyLevels,
  calcSurvivorResourceSummary,
  resolveMatrixSquadState,
} from '../engine/hero-eval';
import { evaluateSkillMarginalDeltas, type LoadoutMap } from '../engine/multiplier';
import {
  calcTechChipAndLegendCost,
  getActiveSkillLimit,
  getLockedPassives,
  resolveAvailableActiveSkills,
} from '../engine/tech-eval';
import type { runCollectibleJointOptimizerAsync } from '../optimizer/collectible-joint-optimizer';
import type { runCollectibleStarsOptimizerAsync } from '../optimizer/collectible-stars-optimizer';
import type {
  CustomSetSlotState,
  runCustomSetsOptimizerAsync,
} from '../optimizer/custom-sets-optimizer';
import type { runGearCoreOptimizerAsync } from '../optimizer/gear-core-optimizer';
import type { runPetOptimizerAsync } from '../optimizer/pet-optimizer';
import type { runSurvivorOptimizerAsync } from '../optimizer/survivor-optimizer';
import type { runTechResonanceOptimizerAsync } from '../optimizer/tech-resonance-optimizer';
import type { runVehicleOptimizerAsync } from '../optimizer/vehicle-optimizer';
import type { DamageCalcTierKey } from '../presentation/icons';
import { buildDamageBreakdown, buildDamageBreakdownGroups } from '../presentation/damage-breakdown';
import { buildResultStatRows } from '../presentation/stat-rows';
import {
  buildStatAttributionMap,
  buildUptimeAttributionMap,
} from '../presentation/stat-attribution';
import {
  applyTechPartUpdate,
  createDefaultTechPreset,
  type DamageCalcCollapsedState,
  type TechPresetKey,
} from '../presentation/tech-presets';
import { applyLinkedStarChange } from '../presentation/transmute-data';
import { cloneLoadout } from '../presentation/plans';
import { deriveExternalAttackResiduals } from '../engine/attack-breakdown';
import {
  DAMAGE_SLOT_OPTIONS,
  MAX_ATTACK_INPUT,
  buildCombatContextWithTechs,
  buildCostSummaryItems,
  evaluateDamageSnapshot,
  loadDamageCalcState,
  parseNonNegInt,
  saveDamageCalcState,
  syncSimplePanelToNormalContext,
  type DamageCalcInputMode,
  type DamageSnapshot,
  type OptimizeBudgetInput,
  type PersistedDamageCalcState,
  type SimpleModePanelSnapshot,
} from '../state/schema';
import type { SioCalcMode, TechEntryConfig } from '../types/account-profile';
import { useCollectibleOptimizeController } from './useCollectibleOptimizeController';
import { useGearOptimizeController, type GearCoreBudgetLink } from './useGearOptimizeController';
import { usePetOptimizeController } from './usePetOptimizeController';
import { useMountOptimizeController } from './useMountOptimizeController';
import {
  applyMountStatsSnapshot,
  createEmptyMountsState,
  getMountRawPanelStats,
  replaceMountBoardSnapshot,
  type MountBoardPlacement,
  type MountPartInstance,
  type MountsConfigState,
} from '../engine/mount-eval';
import type { MountId, MountPartStatKey } from '../constants/mount-database';
import { useSurvivorOptimizeController } from './useSurvivorOptimizeController';
import { useTechOptimizeController } from './useTechOptimizeController';

export type SurvivorSlotKey = 'main' | 'left' | 'right';
export type PetSlotKey = 'active' | 0 | 1 | 2 | 3 | 4 | 5;

export type DamageSheetKind =
  | 'closed'
  | 'cost'
  | 'settings'
  | 'opt-config'
  | 'opt-running'
  | 'opt-result'
  | 'opt-empty'
  | 'opt-error'
  | 'tech-edit'
  | 'tech-opt'
  | 'survivor-slot'
  | 'survivor-tw'
  | 'survivor-cost'
  | 'survivor-opt'
  | 'collectible-edit'
  | 'collectible-picker'
  | 'collectible-cost'
  | 'collectible-opt'
  | 'collectible-scan'
  | 'custom-set-scan'
  | 'pet-slot'
  | 'pet-opt'
  | 'mount-scan'
  | 'mount-opt'
  | 'simple-stats-verify'
  | 'sio-import'
  | 'sync-conflict';

export type OptimizeEditSide = 'max' | 'min';

export type DamageCalcPersistSource = 'edit' | 'sio-import' | 'cloud-pull' | 'replace';

export interface DamageCalcPersistMeta {
  source: DamageCalcPersistSource;
  skipCloudPush?: boolean;
  immediateSync?: boolean;
}

export interface OptimizeResultPreview {
  loadout: LoadoutMap;
  snapshot: DamageSnapshot;
  budget: OptimizeBudgetInput;
}

export interface DamageCalcControllerOptions {
  platform: DankePlatformAdapter;
  storageKey: string;
  optimizeCacheKey?: string;
  legacyWebStorageKey?: string;
  runGearOptimizer?: typeof runGearCoreOptimizerAsync;
  runTechOptimizer?: typeof runTechResonanceOptimizerAsync;
  runSurvivorOptimizer?: typeof runSurvivorOptimizerAsync;
  runCollectibleJointOptimizer?: typeof runCollectibleJointOptimizerAsync;
  runCollectibleStarsOptimizer?: typeof runCollectibleStarsOptimizerAsync;
  runCustomSetsOptimizer?: typeof runCustomSetsOptimizerAsync;
  runPetOptimizer?: typeof runPetOptimizerAsync;
  runMountOptimizer?: typeof runVehicleOptimizerAsync;
  onStatePersisted?: (next: PersistedDamageCalcState, meta: DamageCalcPersistMeta) => void;
  gearCoreBudgetLink?: GearCoreBudgetLink;
  readLinkedAgentCores?: () => number | null;
}

export function useDamageCalcController({
  platform,
  storageKey,
  optimizeCacheKey,
  legacyWebStorageKey,
  runGearOptimizer,
  runTechOptimizer,
  runSurvivorOptimizer,
  runCollectibleJointOptimizer,
  runCollectibleStarsOptimizer,
  runCustomSetsOptimizer,
  runPetOptimizer,
  runMountOptimizer,
  onStatePersisted,
  gearCoreBudgetLink,
  readLinkedAgentCores,
}: DamageCalcControllerOptions) {
  const [state, setState] = useState<PersistedDamageCalcState>(() =>
    loadDamageCalcState(platform.storage, storageKey, legacyWebStorageKey),
  );
  const [statsExpanded, setStatsExpanded] = useState(false);
  const [activeSheet, setActiveSheet] = useState<DamageSheetKind>('closed');
  const [baseAtkInput, setBaseAtkInput] = useState('');
  const [finalAtkInput, setFinalAtkInput] = useState('');
  const [calcModeDraft, setCalcModeDraft] = useState<SioCalcMode>('damage');
  const [gameModeDraft, setGameModeDraft] = useState<'lme1' | 'lme2' | 'ee'>('lme1');
  const [editingTechId, setEditingTechId] = useState<TechPartId>('Energy Guidance System');
  const [editingSurvivorSlot, setEditingSurvivorSlot] = useState<SurvivorSlotKey>('main');
  const [editingTeamworkIdx, setEditingTeamworkIdx] = useState<0 | 1 | 2 | 3>(0);
  const [editingCollectibleId, setEditingCollectibleId] = useState<CollectibleId>(
    'Ultimate Infinite Source',
  );
  const [editingCollectibleList, setEditingCollectibleList] = useState<readonly CollectibleId[]>([
    'Ultimate Infinite Source',
  ]);
  const [editingCustomSetSlot, setEditingCustomSetSlot] = useState<{
    setIndex: 0 | 1 | 2 | 3 | 4;
    slotIndex: number;
  }>({ setIndex: 0, slotIndex: 0 });
  const [editingPetSlot, setEditingPetSlot] = useState<PetSlotKey>('active');

  const replaceState = useCallback(
    (
      next: PersistedDamageCalcState,
      meta: DamageCalcPersistMeta = { source: 'replace' },
    ) => {
      setState(next);
      saveDamageCalcState(platform.storage, storageKey, next);
      onStatePersisted?.(next, meta);
    },
    [platform.storage, storageKey, onStatePersisted],
  );

  const persistState = useCallback(
    (next: PersistedDamageCalcState) => {
      replaceState(next, { source: 'edit' });
    },
    [replaceState],
  );

  const currentTechs = useMemo(
    () => state.techPresets[state.techPreset] ?? state.techPresets.A,
    [state.techPresets, state.techPreset],
  );

  const sanitizedSkills = useMemo(() => {
    // 目前仅开放双生局内技能，屏蔽普通主动技能（防止旧缓存/导入配置残留触发合成散件伤害与被动锁定）
    if (!state.skills.Molotov && !state.skills.Rocket && !state.skills.Drone && !state.skills.Drill) {
      return state.skills;
    }
    return {
      ...state.skills,
      Molotov: false,
      Rocket: false,
      Drone: false,
      Drill: false,
    };
  }, [state.skills]);

  const lockedPassives = useMemo(
    () => getLockedPassives(currentTechs, sanitizedSkills),
    [currentTechs, sanitizedSkills],
  );

  const effectiveSkills = useMemo(() => {
    const next: Record<string, boolean> = { ...sanitizedSkills };
    for (const p of lockedPassives) next[p] = true;
    return next;
  }, [sanitizedSkills, lockedPassives]);

  const evalContext = useMemo(
    () =>
      buildCombatContextWithTechs({
        context: state.context,
        techPreset: state.techPreset,
        techPresets: state.techPresets,
        skills: effectiveSkills,
        survivors: state.survivors,
        collectibles: state.collectibles,
        pets: state.pets,
        mounts: state.mounts,
        guild: state.guild,
        inputMode: state.inputMode,
        simplePanel: state.simplePanel,
      }),
    [
      state.context,
      state.techPreset,
      state.techPresets,
      effectiveSkills,
      state.survivors,
      state.collectibles,
      state.pets,
      state.mounts,
      state.guild,
      state.inputMode,
      state.simplePanel,
    ],
  );

  const petResourceSummary = useMemo(
    () => calcXenoPetResourceSummary(state.pets.stars),
    [state.pets.stars],
  );

  const petSkillPanelSummary = useMemo(() => {
    const colMap = evalContext.accountProfile?.collectibles;
    const dreamsMembers = [
      'Memory Editor',
      'Temporal Rewinder',
      'Spatial Rewinder',
      'Holodream Fluid',
    ] as const;
    const dreamsGold3 = colMap
      ? dreamsMembers.every((id) => (colMap[id]?.stars ?? 0) >= 3)
      : false;
    const svStats = aggregateSurvivors(
      evalContext.accountProfile,
      effectiveSkills,
      evalContext.gameMode,
    ).stats;
    const svSyncRate = svStats.xenoSyncRate ?? 0;
    const hasJudgmentNeck = state.loadout.Necklace?.gearId === 'Judgment Necklace';
    const lmeXenoResDmg =
      evalContext.gameMode === 'lme2'
        ? (evalContext.accountProfile?.lmeStatsOverrides?.xenoResDamage ?? 0)
        : 0;
    const heroXenoResDamage =
      (svStats.xenoResDamage ?? 0) +
      (svStats.elaineXenoResDamage ?? 0) * (hasJudgmentNeck ? 1.2 : 1) +
      lmeXenoResDmg;
    return calcXenoPetSkillPanelSummary(
      state.pets,
      (dreamsGold3 ? 10 : 0) + svSyncRate,
      heroXenoResDamage,
    );
  }, [
    state.pets,
    state.loadout.Necklace?.gearId,
    evalContext.accountProfile,
    evalContext.gameMode,
    effectiveSkills,
  ]);

  const gameMode: 'lme1' | 'lme2' | 'ee' =
    state.context.gameMode === 'ee'
      ? 'ee'
      : state.context.gameMode === 'lme2'
        ? 'lme2'
        : 'lme1';
  const todayEeBoss = useMemo(() => resolveExactTodayEeBoss(), []);
  const eeGroup = normalizeEeGroup(state.context.eeGroup);
  const activeEeMeta = useMemo(() => {
    if (state.context.eeScheduleId === EE_SCHEDULE_NONE) return null;
    const entry = resolveEeScheduleById(state.context.eeScheduleId) ?? todayEeBoss;
    return entry ? resolveEeScheduleMeta(entry, eeGroup) : null;
  }, [state.context.eeScheduleId, todayEeBoss, eeGroup]);

  const setGameMode = useCallback(
    (nextMode: 'lme1' | 'lme2' | 'ee') => {
      const today = resolveExactTodayEeBoss();
      persistState({
        ...state,
        context: {
          ...state.context,
          gameMode: nextMode,
          ...(nextMode === 'ee' ? { eeScheduleId: today ? today.id : EE_SCHEDULE_NONE } : {}),
        },
      });
    },
    [state, persistState],
  );

  const updateLmeStatsOverrides = useCallback(
    (nextOverrides: Partial<Record<StatKey, number>>) => {
      const cleaned: Partial<Record<StatKey, number>> = {};
      for (const [k, v] of Object.entries(nextOverrides)) {
        if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
          cleaned[k as StatKey] = v;
        }
      }
      persistState({
        ...state,
        context: {
          ...state.context,
          lmeStatsOverrides: cleaned,
        },
      });
    },
    [state, persistState],
  );

  const clearLmeStatsOverrides = useCallback(() => {
    persistState({
      ...state,
      context: {
        ...state.context,
        lmeStatsOverrides: {},
      },
    });
  }, [state, persistState]);

  const setEeScheduleId = useCallback(
    (scheduleId?: string | null) => {
      if (!scheduleId || scheduleId === EE_SCHEDULE_NONE) {
        persistState({
          ...state,
          context: {
            ...state.context,
            gameMode: 'ee',
            eeScheduleId: EE_SCHEDULE_NONE,
          },
        });
        return;
      }
      const target = resolveEeScheduleById(scheduleId);
      persistState({
        ...state,
        context: {
          ...state.context,
          gameMode: 'ee',
          eeScheduleId: target ? target.id : EE_SCHEDULE_NONE,
        },
      });
    },
    [state, persistState],
  );

  const setEeGroup = useCallback(
    (nextGroup: EeGroupId) => {
      persistState({
        ...state,
        context: {
          ...state.context,
          eeGroup: normalizeEeGroup(nextGroup),
        },
      });
    },
    [state, persistState],
  );

  const collectibleRecordMap = useMemo(
    () => evalContext.accountProfile?.collectibles ?? {},
    [evalContext.accountProfile],
  );

  const upgradedCollectibleSet = useMemo(
    () => resolveUpgradedCollectibles(state.collectibles.customSets),
    [state.collectibles.customSets],
  );

  const collectibleCostSummary = useMemo(
    () => calcCollectibleResourceSummary(collectibleRecordMap, state.collectibles.customSets),
    [collectibleRecordMap, state.collectibles.customSets],
  );

  const collectibleSetSummaries = useMemo(
    () => summarizeAllCollectibleSets(collectibleRecordMap),
    [collectibleRecordMap],
  );

  const survivorHeroesMap = useMemo(
    () => evalContext.accountProfile?.heroes ?? {},
    [evalContext.accountProfile],
  );

  const harmonySummary = useMemo(
    () =>
      calcHarmonyLevels(
        survivorHeroesMap,
        state.survivors.mainId,
        state.survivors.leftSynergyId,
        state.survivors.rightSynergyId,
      ),
    [
      survivorHeroesMap,
      state.survivors.mainId,
      state.survivors.leftSynergyId,
      state.survivors.rightSynergyId,
    ],
  );

  const matrixSquadState = useMemo(
    () =>
      resolveMatrixSquadState(
        survivorHeroesMap,
        state.survivors.mainId,
        state.survivors.harmonyEnabled,
        { matrixCores: state.survivors.matrixCores },
      ),
    [
      survivorHeroesMap,
      state.survivors.mainId,
      state.survivors.harmonyEnabled,
      state.survivors.matrixCores,
    ],
  );

  const survivorCostSummary = useMemo(
    () =>
      calcSurvivorResourceSummary({
        heroes: survivorHeroesMap,
        synergyEnabled: state.survivors.harmonyEnabled,
        synergyLevel: state.survivors.harmonyLevel,
        mainHero: state.survivors.mainId,
        matrixCores: state.survivors.matrixCores,
      }),
    [
      survivorHeroesMap,
      state.survivors.harmonyEnabled,
      state.survivors.harmonyLevel,
      state.survivors.mainId,
      state.survivors.matrixCores,
    ],
  );

  const snapshot = useMemo(
    () => evaluateDamageSnapshot(state.loadout, evalContext),
    [state.loadout, evalContext],
  );

  const statRows = useMemo(
    () => buildResultStatRows(snapshot.finalStats, state.loadout, gameMode),
    [snapshot.finalStats, state.loadout, gameMode],
  );

  const statAttributionMap = useMemo(
    () => buildStatAttributionMap(state.loadout, evalContext, snapshot.finalStats),
    [state.loadout, evalContext, snapshot.finalStats],
  );

  const uptimeAttributionMap = useMemo(
    () => buildUptimeAttributionMap(state.loadout, evalContext, snapshot.finalStats),
    [state.loadout, evalContext, snapshot.finalStats],
  );

  const damageBreakdownGroups = useMemo(
    () => buildDamageBreakdownGroups(state.loadout, evalContext),
    [state.loadout, evalContext],
  );

  const damageBreakdown = useMemo(
    () => buildDamageBreakdown(state.loadout, evalContext),
    [state.loadout, evalContext],
  );

  const costItems = useMemo(() => buildCostSummaryItems(snapshot), [snapshot]);

  const techCostSummary = useMemo(
    () => calcTechChipAndLegendCost(currentTechs),
    [currentTechs],
  );

  const availableActiveSkills = useMemo(
    () => resolveAvailableActiveSkills(currentTechs),
    [currentTechs],
  );

  const activeSkillLimit = useMemo(() => {
    const meta = evalContext.accountProfile?.meta;
    const heroes = evalContext.accountProfile?.heroes;
    const mainHero = meta?.mainHero;
    if (!mainHero || !heroes || (heroes[mainHero]?.stars ?? 0) <= 0) {
      return 4;
    }
    return getActiveSkillLimit(meta, heroes);
  }, [evalContext.accountProfile]);

  const skillDeltas = useMemo(() => {
    const keys: string[] = [...availableActiveSkills, ...PASSIVE_SKILLS];
    return evaluateSkillMarginalDeltas(state.loadout, evalContext, keys);
  }, [state.loadout, evalContext, availableActiveSkills]);

  const optCache = useMemo(
    () => ({
      storage: platform.storage,
      baseKey: optimizeCacheKey ?? `${storageKey}:opt-cache`,
    }),
    [platform.storage, optimizeCacheKey, storageKey],
  );

  const opt = useGearOptimizeController({
    platform,
    state,
    evalContext,
    snapshot,
    persistState,
    setActiveSheet,
    runOptimizer: runGearOptimizer,
    cache: optCache,
    coreBudgetLink: gearCoreBudgetLink,
  });

  const closeSheet = useCallback(() => {
    opt.cancelRunningOptimize();
    setActiveSheet('closed');
  }, [opt.cancelRunningOptimize]);

  const techOptFlow = useTechOptimizeController({
    platform,
    state,
    evalContext,
    effectiveSkills,
    activeSkillLimitCap: activeSkillLimit,
    persistState,
    closeSheet,
    runOptimizer: runTechOptimizer,
    cache: optCache,
  });

  const survivorOptFlow = useSurvivorOptimizeController({
    platform,
    state,
    evalContext,
    persistState,
    closeSheet,
    runOptimizer: runSurvivorOptimizer,
    cache: optCache,
  });

  const collectibleOptFlow = useCollectibleOptimizeController({
    platform,
    state,
    evalContext,
    persistState,
    closeSheet,
    runJointOptimizer: runCollectibleJointOptimizer,
    runStarsOptimizer: runCollectibleStarsOptimizer,
    runCustomSetsOptimizer: runCustomSetsOptimizer,
    cache: optCache,
  });

  const petOptFlow = usePetOptimizeController({
    platform,
    state,
    evalContext,
    persistState,
    closeSheet,
    runOptimizer: runPetOptimizer,
    cache: optCache,
  });

  const closeAllSheets = useCallback(() => {
    opt.cancelRunningOptimize();
    techOptFlow.cancelRunning();
    survivorOptFlow.cancelRunning();
    collectibleOptFlow.cancelRunning();
    petOptFlow.cancelRunning();
    setActiveSheet('closed');
  }, [
    opt.cancelRunningOptimize,
    techOptFlow.cancelRunning,
    survivorOptFlow.cancelRunning,
    collectibleOptFlow.cancelRunning,
    petOptFlow.cancelRunning,
  ]);

  const handleStarChange = useCallback(
    (slot: GearSlotType, key: DamageCalcTierKey, value: number) => {
      const nextLoadout: LoadoutMap = {
        ...state.loadout,
        [slot]: applyLinkedStarChange(state.loadout[slot], key, value),
      };
      persistState({ ...state, loadout: nextLoadout });
    },
    [state, persistState],
  );

  const handleTransmuteChange = useCallback(
    (slot: GearSlotType, effectIndex: number, conditionIndex: number) => {
      const prev = state.loadout[slot];
      const nextLoadout: LoadoutMap = {
        ...state.loadout,
        [slot]: {
          ...prev,
          transmuteEffect: effectIndex,
          transmuteCondition: conditionIndex,
        },
      };
      persistState({ ...state, loadout: nextLoadout });
    },
    [state, persistState],
  );

  const handleSwapSlotGear = useCallback(
    (slot: GearSlotType) => {
      const candidates = DAMAGE_SLOT_OPTIONS[slot];
      if (candidates.length <= 1) return;
      const prevSlot = state.loadout[slot];
      const idx = candidates.indexOf(prevSlot.gearId);
      const nextId = candidates[(idx + 1) % candidates.length];
      const nextGear = WHITELISTED_GEARS[nextId];
      const isNextS = nextGear?.rarity === 'S';
      const carriedC = Math.max(0, Math.min(10, prevSlot.c ?? 0));
      let nextSlotState: LoadoutMap[GearSlotType] = {
        ...prevSlot,
        gearId: nextId,
        e: isNextS ? 0 : prevSlot.e,
        v: isNextS ? 0 : prevSlot.v,
        c: isNextS ? carriedC : nextGear?.af.c ? carriedC : 0,
        x: isNextS ? 0 : prevSlot.x,
        stashChaos: isNextS ? carriedC > 0 : false,
        baseAf: isNextS ? (prevSlot.baseAf > 0 ? prevSlot.baseAf : 3) : 0,
      };
      if (!isNextS && nextSlotState.c > 0) {
        nextSlotState = applyLinkedStarChange(nextSlotState, 'c', nextSlotState.c);
      }
      const nextLoadout: LoadoutMap = {
        ...state.loadout,
        [slot]: nextSlotState,
      };
      persistState({ ...state, loadout: nextLoadout });
    },
    [state, persistState],
  );

  const toggleSectionCollapsed = useCallback(
    (section: keyof DamageCalcCollapsedState) => {
      persistState({
        ...state,
        collapsed: {
          ...state.collapsed,
          [section]: !state.collapsed[section],
        },
      });
    },
    [state, persistState],
  );

  const setTechPreset = useCallback(
    (preset: TechPresetKey) => {
      if (preset === state.techPreset) return;
      persistState({ ...state, techPreset: preset });
    },
    [state, persistState],
  );

  const resetCurrentTechPreset = useCallback(() => {
    const resetMap = createDefaultTechPreset(state.techPreset);
    persistState({
      ...state,
      techPresets: {
        ...state.techPresets,
        [state.techPreset]: resetMap,
      },
    });
    platform.feedback.toast(`已重置方案 ${state.techPreset}`);
  }, [state, persistState, platform]);

  const updateTechPart = useCallback(
    (techId: TechPartId, patch: Partial<TechEntryConfig>) => {
      const updated = applyTechPartUpdate(currentTechs, techId, patch);
      persistState({
        ...state,
        techPresets: {
          ...state.techPresets,
          [state.techPreset]: updated,
        },
      });
    },
    [currentTechs, state, persistState],
  );

  const updateTechPartsBatch = useCallback(
    (updates: ReadonlyArray<{ techId: TechPartId; patch: Partial<TechEntryConfig> }>) => {
      if (updates.length === 0) return;
      let nextTechs = currentTechs;
      for (const item of updates) {
        nextTechs = applyTechPartUpdate(nextTechs, item.techId, item.patch);
      }
      persistState({
        ...state,
        techPresets: {
          ...state.techPresets,
          [state.techPreset]: nextTechs,
        },
      });
    },
    [currentTechs, state, persistState],
  );

  const toggleSkill = useCallback(
    (skillKey: string) => {
      if (lockedPassives.has(skillKey as PassiveSkillId)) {
        platform.feedback.toast('该被动被当前主动技能锁定');
        return;
      }
      persistState({
        ...state,
        skills: {
          ...effectiveSkills,
          [skillKey]: !effectiveSkills[skillKey],
        },
      });
    },
    [lockedPassives, effectiveSkills, state, persistState, platform],
  );

  const setCalcMode = useCallback(
    (mode: SioCalcMode) => {
      persistState({
        ...state,
        context: {
          ...state.context,
          calcMode: mode,
        },
      });
      platform.feedback.toast(mode === 'damage' ? '已切换至伤害模式' : '已切换至纯倍率模式');
    },
    [state, persistState, platform],
  );

  const openCostSheet = useCallback(() => {
    setActiveSheet('cost');
  }, []);

  const openSettingsSheet = useCallback(() => {
    setBaseAtkInput(String(Math.round(snapshot.baseAtk)));
    setFinalAtkInput(String(Math.round(snapshot.finalAtk)));
    setCalcModeDraft('damage');
    setGameModeDraft(
      state.context.gameMode === 'ee'
        ? 'ee'
        : state.context.gameMode === 'lme2'
          ? 'lme2'
          : 'lme1',
    );
    setActiveSheet('settings');
  }, [snapshot.baseAtk, snapshot.finalAtk, state.context.gameMode]);

  const openTechEditSheet = useCallback((techId: TechPartId) => {
    const safeId = TWINBORN_TECHS.includes(techId as TwinbornTechId)
      ? techId
      : TWINBORN_TECHS[0];
    setEditingTechId(safeId);
    setActiveSheet('tech-edit');
  }, []);

  const stepEditingTech = useCallback((delta: number) => {
    setEditingTechId((cur) => {
      const idx = TWINBORN_TECHS.indexOf(cur as TwinbornTechId);
      const baseIdx = idx >= 0 ? idx : 0;
      const nextIdx = (baseIdx + delta + TWINBORN_TECHS.length) % TWINBORN_TECHS.length;
      return TWINBORN_TECHS[nextIdx];
    });
  }, []);

  const openTechOptSheet = useCallback(() => {
    techOptFlow.syncBeforeOpen();
    setActiveSheet('tech-opt');
  }, [techOptFlow]);

  const toggleSurvivorHarmony = useCallback(() => {
    const nextEnabled = !state.survivors.harmonyEnabled;
    persistState({
      ...state,
      survivors: { ...state.survivors, harmonyEnabled: nextEnabled },
    });
    platform.feedback.toast(nextEnabled ? '已开启同调' : '已关闭同调');
  }, [state, persistState, platform]);

  const setSurvivorHarmonyLevel = useCallback(
    (level: number) => {
      const clamped = Math.max(0, Math.min(100, Math.floor(level || 0)));
      if (clamped === state.survivors.harmonyLevel) return;
      persistState({
        ...state,
        survivors: { ...state.survivors, harmonyLevel: clamped },
      });
    },
    [state, persistState],
  );

  const setSurvivorMatrixCores = useCallback(
    (cores: number) => {
      const clamped = Math.max(0, Math.min(1000, Math.floor(cores || 0)));
      if (clamped === state.survivors.matrixCores) return;
      persistState({
        ...state,
        survivors: { ...state.survivors, matrixCores: clamped },
      });
    },
    [state, persistState],
  );

  const setSurvivorStar = useCallback(
    (heroId: SurvivorHeroId, nextStars: number) => {
      const limit = HERO_DATABASE[heroId]?.starsLimit ?? 12;
      const clamped = Math.max(0, Math.min(limit, Math.floor(nextStars || 0)));
      if (clamped === state.survivors.stars[heroId]) return;
      persistState({
        ...state,
        survivors: {
          ...state.survivors,
          stars: {
            ...state.survivors.stars,
            [heroId]: clamped,
          },
        },
      });
    },
    [state, persistState],
  );

  const pickSurvivorForSlot = useCallback(
    (slotKey: SurvivorSlotKey, newId: SurvivorHeroId) => {
      if (slotKey !== 'main' && HERO_DATABASE[newId]?.rarity === 'SP') {
        platform.feedback.toast('SP 特工无法上阵协同');
        return;
      }
      const sv = state.survivors;
      const oldId =
        slotKey === 'main'
          ? sv.mainId
          : slotKey === 'left'
            ? sv.leftSynergyId
            : sv.rightSynergyId;
      if (newId === oldId) {
        setActiveSheet('closed');
        return;
      }
      let nextMain = sv.mainId;
      let nextLeft = sv.leftSynergyId;
      let nextRight = sv.rightSynergyId;
      if (slotKey !== 'main' && nextMain === newId) nextMain = oldId;
      if (slotKey !== 'left' && nextLeft === newId) {
        nextLeft = HERO_DATABASE[oldId].rarity !== 'SP' ? oldId : nextLeft;
      }
      if (slotKey !== 'right' && nextRight === newId) {
        nextRight = HERO_DATABASE[oldId].rarity !== 'SP' ? oldId : nextRight;
      }
      if (slotKey === 'main') nextMain = newId;
      else if (slotKey === 'left') nextLeft = newId;
      else nextRight = newId;

      persistState({
        ...state,
        survivors: {
          ...sv,
          mainId: nextMain,
          leftSynergyId: nextLeft,
          rightSynergyId: nextRight,
        },
      });
      setActiveSheet('closed');
    },
    [state, persistState, platform],
  );

  const pickTeamworkHero = useCallback(
    (slotIdx: 0 | 1 | 2 | 3, newId: SurvivorHeroId) => {
      const nextTw: [SurvivorHeroId, SurvivorHeroId, SurvivorHeroId, SurvivorHeroId] = [
        ...state.survivors.teamworkIds,
      ];
      const otherIdx = nextTw.indexOf(newId);
      if (otherIdx !== -1 && otherIdx !== slotIdx) {
        const tmp = nextTw[slotIdx];
        nextTw[slotIdx] = newId;
        nextTw[otherIdx] = tmp;
      } else {
        nextTw[slotIdx] = newId;
      }
      persistState({
        ...state,
        survivors: {
          ...state.survivors,
          teamworkIds: nextTw,
        },
      });
      setActiveSheet('closed');
    },
    [state, persistState],
  );

  const openSurvivorSlotSheet = useCallback((slotKey: SurvivorSlotKey) => {
    setEditingSurvivorSlot(slotKey);
    setActiveSheet('survivor-slot');
  }, []);

  const openSurvivorTeamworkSheet = useCallback((idx: 0 | 1 | 2 | 3) => {
    setEditingTeamworkIdx(idx);
    setActiveSheet('survivor-tw');
  }, []);

  const openSurvivorCostSheet = useCallback(() => {
    setActiveSheet('survivor-cost');
  }, []);

  const survivorAwakeningManualRef = useRef(false);

  const patchSurvivorOptWithTracking = useCallback(
    (patch: Parameters<typeof survivorOptFlow.patchSurvivorOpt>[0]) => {
      if (patch.totalAwakeningCores !== undefined) {
        survivorAwakeningManualRef.current = true;
      }
      survivorOptFlow.patchSurvivorOpt(patch);
    },
    [survivorOptFlow],
  );

  const openSurvivorOptSheet = useCallback(() => {
    const linkedAgentCores = readLinkedAgentCores?.() ?? null;
    if (linkedAgentCores !== null && linkedAgentCores > 0) {
      if (state.survivorOpt.totalAwakeningCores !== linkedAgentCores) {
        persistState({
          ...state,
          survivorOpt: {
            ...state.survivorOpt,
            totalAwakeningCores: linkedAgentCores,
          },
        });
      }
    } else if (!survivorAwakeningManualRef.current) {
      const nextDefault =
        survivorCostSummary.awakeningCores > 0 ? survivorCostSummary.awakeningCores : 50;
      if (state.survivorOpt.totalAwakeningCores !== nextDefault) {
        persistState({
          ...state,
          survivorOpt: {
            ...state.survivorOpt,
            totalAwakeningCores: nextDefault,
          },
        });
      }
    }
    setActiveSheet('survivor-opt');
  }, [readLinkedAgentCores, state, survivorCostSummary.awakeningCores, persistState]);

  const setCollectibleStar = useCallback(
    (id: CollectibleId, nextStars: number) => {
      const maxS = COLLECTIBLE_DATABASE[id]?.maxStars ?? MAX_COLLECTIBLE_STAR;
      const clamped = Math.max(0, Math.min(maxS, Math.floor(nextStars)));
      persistState({
        ...state,
        collectibles: {
          ...state.collectibles,
          stars: { ...state.collectibles.stars, [id]: clamped },
        },
      });
    },
    [state, persistState],
  );

  const batchSetCollectibleStars = useCallback(
    (ids: readonly CollectibleId[], targetStars: number) => {
      const rawTarget = Math.max(0, Math.floor(targetStars));
      const nextStarsMap = { ...state.collectibles.stars };

      for (const id of ids) {
        const maxS = COLLECTIBLE_DATABASE[id]?.maxStars ?? MAX_COLLECTIBLE_STAR;
        nextStarsMap[id] = Math.min(maxS, rawTarget);
      }

      persistState({
        ...state,
        collectibles: {
          ...state.collectibles,
          stars: nextStarsMap,
        },
      });
    },
    [state, persistState],
  );

  const applyRecognizedCollectibles = useCallback(
    (entries: readonly { id: CollectibleId; stars: number }[]) => {
      if (entries.length === 0) return;
      const nextStarsMap = { ...state.collectibles.stars };
      let updated = 0;

      for (const entry of entries) {
        const def = COLLECTIBLE_DATABASE[entry.id];
        if (!def) continue;
        nextStarsMap[entry.id] = Math.max(0, Math.min(def.maxStars, Math.floor(entry.stars)));
        updated++;
      }

      persistState({
        ...state,
        collectibles: {
          ...state.collectibles,
          stars: nextStarsMap,
        },
      });
      setActiveSheet('closed');
      platform.feedback.toast(`已同步 ${updated} 件收藏品星级`, 'success');
    },
    [state, persistState, platform],
  );

  const setCustomSetSlot = useCallback(
    (setIndex: 0 | 1 | 2 | 3 | 4, slotIndex: number, collectibleId: CollectibleId | null) => {
      const def = CUSTOM_SET_DEFINITIONS[setIndex];
      if (!def || slotIndex < 0 || slotIndex >= def.size) return;
      if (collectibleId && !CUSTOM_SET_ELIGIBLE_SET.has(collectibleId)) return;

      const nextSets: CustomSetSlotState[] = state.collectibles.customSets.map((cs) => ({
        level: cs.level,
        collectibles: cs.collectibles.slice(),
      }));

      const prevValue = nextSets[setIndex].collectibles[slotIndex] ?? COLLECTIBLE_NONE;

      // 若所选收藏品已在其他槽位，与其互换或移出
      if (collectibleId) {
        for (let i = 0; i < nextSets.length; i++) {
          for (let j = 0; j < nextSets[i].collectibles.length; j++) {
            if (i === setIndex && j === slotIndex) continue;
            if (nextSets[i].collectibles[j] === collectibleId) {
              nextSets[i].collectibles[j] = prevValue !== collectibleId ? prevValue : COLLECTIBLE_NONE;
            }
          }
        }
      }

      nextSets[setIndex].collectibles[slotIndex] = collectibleId ?? COLLECTIBLE_NONE;

      // 校验每组满槽状态：未填满全部槽位的套装不可被强化，自动将 level 归零
      for (let i = 0; i < nextSets.length; i++) {
        const d = CUSTOM_SET_DEFINITIONS[i];
        const filled = nextSets[i].collectibles
          .slice(0, d.size)
          .filter((c) => c && c !== COLLECTIBLE_NONE).length;
        if (filled < d.size) {
          nextSets[i].level = 0;
        } else {
          nextSets[i].level = Math.max(0, Math.min(d.maxLevel, Math.floor(nextSets[i].level ?? 0)));
        }
      }

      persistState({
        ...state,
        collectibles: {
          ...state.collectibles,
          customSets: nextSets,
        },
      });
      setActiveSheet('closed');
    },
    [state, persistState],
  );

  const setCustomSetLevel = useCallback(
    (setIndex: 0 | 1 | 2 | 3 | 4, nextLevel: number) => {
      const def = CUSTOM_SET_DEFINITIONS[setIndex];
      if (!def) return;
      if (def.maxLevel <= 0) {
        platform.feedback.toast(`${def.nameZh} 槽位强化暂未开放`);
        return;
      }
      const curSet = state.collectibles.customSets[setIndex];
      const filled = (curSet?.collectibles ?? [])
        .slice(0, def.size)
        .filter((c) => c && c !== COLLECTIBLE_NONE).length;
      if (filled < def.size) {
        platform.feedback.toast('需先填满本组全部槽位才可强化');
        return;
      }
      const clamped = Math.max(0, Math.min(def.maxLevel, Math.floor(nextLevel)));
      const nextSets = state.collectibles.customSets.map((cs, i) =>
        i === setIndex ? { ...cs, level: clamped } : cs,
      );
      persistState({
        ...state,
        collectibles: {
          ...state.collectibles,
          customSets: nextSets,
        },
      });
    },
    [state, persistState, platform],
  );

  const openCollectibleEditSheet = useCallback(
    (id: CollectibleId, list?: readonly CollectibleId[]) => {
      setEditingCollectibleId(id);
      setEditingCollectibleList(list && list.length > 0 ? list : [id]);
      setActiveSheet('collectible-edit');
    },
    [],
  );

  const stepEditingCollectible = useCallback(
    (delta: -1 | 1) => {
      if (editingCollectibleList.length <= 1) return;
      const curIdx = editingCollectibleList.indexOf(editingCollectibleId);
      if (curIdx < 0) return;
      const nextIdx = curIdx + delta;
      if (nextIdx < 0 || nextIdx >= editingCollectibleList.length) return;
      setEditingCollectibleId(editingCollectibleList[nextIdx]);
    },
    [editingCollectibleId, editingCollectibleList],
  );

  const openCustomSetSlotPicker = useCallback((setIndex: 0 | 1 | 2 | 3 | 4, slotIndex: number) => {
    setEditingCustomSetSlot({ setIndex, slotIndex });
    setActiveSheet('collectible-picker');
  }, []);

  const openCollectibleCostSheet = useCallback(() => {
    setActiveSheet('collectible-cost');
  }, []);

  const openCollectibleOptSheet = useCallback(() => {
    setActiveSheet('collectible-opt');
  }, []);

  const openCollectibleScanSheet = useCallback(() => {
    setActiveSheet('collectible-scan');
  }, []);

  const openCustomSetScanSheet = useCallback(() => {
    setActiveSheet('custom-set-scan');
  }, []);

  const applyRecognizedCustomSets = useCallback(
    (nextCustomSets: CustomSetSlotState[]) => {
      const normalized: CustomSetSlotState[] = CUSTOM_SET_DEFINITIONS.map((def, idx) => {
        const incoming = nextCustomSets[idx];
        const cols = Array.from({ length: def.size }, (_, j) => {
          const cid = incoming?.collectibles?.[j];
          return cid && cid !== COLLECTIBLE_NONE && CUSTOM_SET_ELIGIBLE_SET.has(cid)
            ? cid
            : COLLECTIBLE_NONE;
        });
        const filled = cols.filter((c) => c !== COLLECTIBLE_NONE).length;
        const lv =
          filled === def.size
            ? Math.max(0, Math.min(def.maxLevel, Math.floor(incoming?.level ?? 0)))
            : 0;
        return { level: lv, collectibles: cols };
      });
      persistState({
        ...state,
        collectibles: {
          ...state.collectibles,
          customSets: normalized,
        },
      });
      setActiveSheet('closed');
      platform.feedback.toast('已写入识别到的自定义典藏', 'success');
    },
    [state, persistState, platform],
  );

  const openSioImportSheet = useCallback(() => {
    setActiveSheet('sio-import');
  }, []);

  const openSyncConflictSheet = useCallback(() => {
    setActiveSheet('sync-conflict');
  }, []);

  const openPetSlotSheet = useCallback((slotKey: PetSlotKey) => {
    setEditingPetSlot(slotKey);
    setActiveSheet('pet-slot');
  }, []);

  const openPetOptSheet = useCallback(() => {
    petOptFlow.syncBudgetWithCurrentPets();
    setActiveSheet('pet-opt');
  }, [petOptFlow]);

  const commitPetSlot = useCallback(
    (
      slotKey: PetSlotKey,
      draft: {
        petId: XenoPetId | null;
        stars?: number;
        skills: XenoSkillTuple;
      },
    ) => {
      const prevActiveId = state.pets.active.petId;
      const prevActiveSync = calcActiveStarSync(state.pets.stars, prevActiveId);

      const nextStars = { ...state.pets.stars };
      if (draft.petId && draft.petId in XENO_PET_DATABASE && typeof draft.stars === 'number') {
        nextStars[draft.petId] = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(draft.stars)));
      }

      const nextActive: XenoPetSlotConfig = {
        petId: slotKey === 'active' ? draft.petId : state.pets.active.petId,
        skills:
          slotKey === 'active'
            ? (draft.petId ? ([...draft.skills] as XenoSkillTuple) : createEmptySkillTuple())
            : ([...state.pets.active.skills] as XenoSkillTuple),
      };

      const nextAssists = state.pets.assists.map((a, idx) => {
        if (slotKey === idx) {
          return {
            petId: draft.petId,
            skills: draft.petId ? ([...draft.skills] as XenoSkillTuple) : createEmptySkillTuple(),
          };
        }
        return {
          petId: a.petId,
          skills: [...a.skills] as XenoSkillTuple,
        };
      }) as typeof state.pets.assists;

      // 若出战异宠切换或出战异宠星级变化，同步按 SIO 规则差分调整同步率输入值
      const nextActiveSync = calcActiveStarSync(nextStars, nextActive.petId);
      const syncDelta = nextActiveSync - prevActiveSync;
      const nextSyncOverride =
        state.pets.syncRateOverride !== null && syncDelta !== 0
          ? Math.max(0, Math.min(999, Math.round(state.pets.syncRateOverride + syncDelta)))
          : state.pets.syncRateOverride;

      persistState({
        ...state,
        pets: {
          active: nextActive,
          assists: nextAssists,
          stars: nextStars,
          syncRateOverride: nextSyncOverride,
        },
      });
    },
    [state, persistState],
  );

  const setPetSlotPet = useCallback(
    (slotKey: PetSlotKey, petId: XenoPetId | null) => {
      // 游戏允许出战与 6 个助战槽自由重复放置同一物种异宠（每只个体独立技能，共享物种星级），不做互换挤出
      const nextPets = {
        ...state.pets,
        active: {
          ...state.pets.active,
          skills: [...state.pets.active.skills] as XenoPetSlotConfig['skills'],
        },
        assists: state.pets.assists.map((a) => ({
          ...a,
          skills: [...a.skills] as XenoPetSlotConfig['skills'],
        })) as typeof state.pets.assists,
      };

      if (slotKey === 'active') {
        nextPets.active.petId = petId;
        if (!petId) nextPets.active.skills = createEmptySkillTuple();
      } else {
        nextPets.assists[slotKey].petId = petId;
        if (!petId) nextPets.assists[slotKey].skills = createEmptySkillTuple();
      }

      persistState({ ...state, pets: nextPets });
    },
    [state, persistState],
  );

  const setPetStar = useCallback(
    (petId: XenoPetId, nextStars: number) => {
      if (!(petId in XENO_PET_DATABASE)) return;
      const clamped = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(nextStars || 0)));
      if (clamped === state.pets.stars[petId]) return;
      const prevActiveSync = calcActiveStarSync(state.pets.stars, state.pets.active.petId);
      const nextStarsMap = {
        ...state.pets.stars,
        [petId]: clamped,
      };
      const nextActiveSync = calcActiveStarSync(nextStarsMap, state.pets.active.petId);
      const syncDelta = nextActiveSync - prevActiveSync;
      const nextSyncOverride =
        state.pets.syncRateOverride !== null && syncDelta !== 0
          ? Math.max(0, Math.min(999, Math.round(state.pets.syncRateOverride + syncDelta)))
          : state.pets.syncRateOverride;
      persistState({
        ...state,
        pets: {
          ...state.pets,
          stars: nextStarsMap,
          syncRateOverride: nextSyncOverride,
        },
      });
    },
    [state, persistState],
  );

  const setPetStarsBatch = useCallback(
    (patch: Partial<Record<XenoPetId, number>>) => {
      const prevActiveSync = calcActiveStarSync(state.pets.stars, state.pets.active.petId);
      const nextStarsMap = { ...state.pets.stars };
      let changed = false;
      for (const key of Object.keys(patch) as XenoPetId[]) {
        if (!(key in XENO_PET_DATABASE)) continue;
        const raw = patch[key];
        if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
        const clamped = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(raw)));
        if (nextStarsMap[key] !== clamped) {
          nextStarsMap[key] = clamped;
          changed = true;
        }
      }
      if (!changed) return;
      const nextActiveSync = calcActiveStarSync(nextStarsMap, state.pets.active.petId);
      const syncDelta = nextActiveSync - prevActiveSync;
      const nextSyncOverride =
        state.pets.syncRateOverride !== null && syncDelta !== 0
          ? Math.max(0, Math.min(999, Math.round(state.pets.syncRateOverride + syncDelta)))
          : state.pets.syncRateOverride;
      persistState({
        ...state,
        pets: {
          ...state.pets,
          stars: nextStarsMap,
          syncRateOverride: nextSyncOverride,
        },
      });
    },
    [state, persistState],
  );

  const setPetSlotSkill = useCallback(
    (slotKey: PetSlotKey, skillIndex: 0 | 1 | 2 | 3, skillId: XenoSkillId | null) => {
      const nextPets = {
        ...state.pets,
        active: {
          ...state.pets.active,
          skills: [...state.pets.active.skills] as XenoPetSlotConfig['skills'],
        },
        assists: state.pets.assists.map((a) => ({
          ...a,
          skills: [...a.skills] as XenoPetSlotConfig['skills'],
        })) as typeof state.pets.assists,
      };
      if (slotKey === 'active') {
        nextPets.active.skills[skillIndex] = skillId;
      } else {
        nextPets.assists[slotKey].skills[skillIndex] = skillId;
      }
      persistState({ ...state, pets: nextPets });
    },
    [state, persistState],
  );

  const setPetSyncRateOverride = useCallback(
    (rawVal: number | null) => {
      const minVal = petSkillPanelSummary.autoMinSyncRate;
      const nextVal =
        rawVal === null
          ? null
          : Math.max(minVal, Math.min(999, Math.round(rawVal)));
      persistState({
        ...state,
        pets: {
          ...state.pets,
          syncRateOverride: nextVal,
        },
      });
    },
    [petSkillPanelSummary.autoMinSyncRate, state, persistState],
  );

  const applyImportedSioState = useCallback(
    (next: PersistedDamageCalcState) => {
      replaceState(next, { source: 'sio-import', immediateSync: true });
      setActiveSheet('closed');
    },
    [replaceState],
  );

  const applyAttackSettings = useCallback(() => {
    const baseNum = parseNonNegInt(baseAtkInput);
    const finalNum = parseNonNegInt(finalAtkInput);
    const residualsSeed = deriveExternalAttackResiduals(0, 0, snapshot.finalStats);
    const minBase = Math.round(residualsSeed.systemBaseAtk);
    const minFinal = Math.round(residualsSeed.systemFinalAtk);

    if (baseNum === null || baseNum < minBase) {
      platform.feedback.toast(`基础攻击需在 ${minBase} 以上`);
      return;
    }
    if (baseNum > MAX_ATTACK_INPUT) {
      platform.feedback.toast(`基础攻击不能超过 ${MAX_ATTACK_INPUT}`);
      return;
    }
    if (finalNum === null || finalNum < minFinal) {
      platform.feedback.toast(`最终攻击需在 ${minFinal} 以上`);
      return;
    }
    if (finalNum > MAX_ATTACK_INPUT) {
      platform.feedback.toast(`最终攻击不能超过 ${MAX_ATTACK_INPUT}`);
      return;
    }

    const nextResiduals = deriveExternalAttackResiduals(baseNum, finalNum, snapshot.finalStats);
    const nextGameMode: 'lme1' | 'lme2' | 'ee' =
      gameModeDraft === 'ee' ? 'ee' : gameModeDraft === 'lme2' ? 'lme2' : 'lme1';
    persistState({
      ...state,
      context: {
        ...state.context,
        gameMode: nextGameMode,
        ...(nextGameMode === 'ee' && !state.context.eeScheduleId
          ? { eeScheduleId: resolveExactTodayEeBoss()?.id ?? EE_SCHEDULE_NONE }
          : {}),
        calcMode: 'damage',
        atkBase: nextResiduals.atkBase,
        atkFinal: nextResiduals.atkFinal,
      },
    });
    setActiveSheet('closed');
    platform.feedback.toast('前置条件已更新', 'success');
  }, [baseAtkInput, finalAtkInput, gameModeDraft, snapshot.finalStats, state, persistState, platform]);

  const inputMode: DamageCalcInputMode = state.inputMode === 'simple' ? 'simple' : 'normal';
  const simplePanel: SimpleModePanelSnapshot | null = state.simplePanel ?? null;

  const openSimpleStatsVerifySheet = useCallback(() => {
    setActiveSheet('simple-stats-verify');
  }, []);

  const setInputMode = useCallback(
    (nextMode: DamageCalcInputMode) => {
      if (nextMode === inputMode) return;
      if (nextMode === 'normal') {
        const nextContext = state.simplePanel?.hasPage1
          ? syncSimplePanelToNormalContext(state, state.simplePanel)
          : state.context;
        persistState({
          ...state,
          inputMode: 'normal',
          context: nextContext,
        });
      } else {
        persistState({
          ...state,
          inputMode: 'simple',
        });
      }
    },
    [inputMode, persistState, state],
  );

  const applySimplePanel = useCallback(
    (panelInput: Omit<SimpleModePanelSnapshot, 'anchorLoadout' | 'updatedAt'>) => {
      const fullPanel: SimpleModePanelSnapshot = {
        ...panelInput,
        anchorLoadout: cloneLoadout(state.loadout),
        updatedAt: Date.now(),
      };
      const syncedContext = fullPanel.hasPage1
        ? syncSimplePanelToNormalContext(state, fullPanel)
        : state.context;
      persistState({
        ...state,
        inputMode: 'simple',
        simplePanel: fullPanel,
        context: syncedContext,
      });
      setActiveSheet('closed');
      platform.feedback.toast('详细属性已校准', 'success');
    },
    [persistState, platform, state],
  );

  const applyNormalAttackPair = useCallback(
    (
      baseAtk: number,
      finalAtk: number,
      options?: {
        silent?: boolean;
        panelSnapshot?: Omit<SimpleModePanelSnapshot, 'anchorLoadout' | 'updatedAt'>;
      },
    ): boolean => {
      const residualsSeed = deriveExternalAttackResiduals(0, 0, snapshot.finalStats);
      const minBase = Math.round(residualsSeed.systemBaseAtk);
      const minFinal = Math.round(residualsSeed.systemFinalAtk);

      if (!Number.isFinite(baseAtk) || baseAtk < minBase) {
        if (!options?.silent) platform.feedback.toast(`基础攻击需在 ${minBase} 以上`);
        return false;
      }
      if (baseAtk > MAX_ATTACK_INPUT) {
        if (!options?.silent) platform.feedback.toast(`基础攻击不能超过 ${MAX_ATTACK_INPUT}`);
        return false;
      }
      if (!Number.isFinite(finalAtk) || finalAtk < minFinal) {
        if (!options?.silent) platform.feedback.toast(`最终攻击需在 ${minFinal} 以上`);
        return false;
      }
      if (finalAtk > MAX_ATTACK_INPUT) {
        if (!options?.silent) platform.feedback.toast(`最终攻击不能超过 ${MAX_ATTACK_INPUT}`);
        return false;
      }

      const nextResiduals = deriveExternalAttackResiduals(baseAtk, finalAtk, snapshot.finalStats);
      const nextPanel: SimpleModePanelSnapshot | null | undefined = options?.panelSnapshot
        ? {
            ...options.panelSnapshot,
            anchorLoadout: cloneLoadout(state.loadout),
            updatedAt: Date.now(),
          }
        : state.simplePanel;
      persistState({
        ...state,
        simplePanel: nextPanel,
        context: {
          ...state.context,
          calcMode: 'damage',
          atkBase: nextResiduals.atkBase,
          atkFinal: nextResiduals.atkFinal,
        },
      });
      if (!options?.silent) {
        platform.feedback.toast('攻击力已更新', 'success');
      }
      return true;
    },
    [persistState, platform, snapshot.finalStats, state],
  );

  const closeMountSheet = useCallback(() => {
    setActiveSheet('closed');
  }, []);

  const mountOptFlow = useMountOptimizeController({
    platform,
    state,
    loadout: state.loadout,
    evalContext,
    persistState,
    closeSheet: closeMountSheet,
    runOptimizer: runMountOptimizer,
    cache: optCache,
  });

  const guildState: GuildConfigState = useMemo(
    () => sanitizeGuildConfig(state.guild),
    [state.guild],
  );

  const setClanLevel = useCallback(
    (level: number) => {
      const clamped = Math.max(
        CLAN_LEVEL_MIN,
        Math.min(CLAN_LEVEL_MAX, Math.round(level)),
      );
      if (clamped === guildState.clanLevel) return;
      persistState({
        ...state,
        guild: {
          ...guildState,
          clanLevel: clamped,
        },
      });
    },
    [guildState, persistState, state],
  );

  const setTurfValue = useCallback(
    (stat: TurfStatKey, slotIndex: number, value: number) => {
      const nextArr = [...guildState.turf[stat]];
      if (slotIndex < 0 || slotIndex >= nextArr.length) return;
      if (nextArr[slotIndex] === value) return;
      nextArr[slotIndex] = value;
      persistState({
        ...state,
        guild: sanitizeGuildConfig({
          ...guildState,
          turf: {
            ...guildState.turf,
            [stat]: nextArr,
          },
        }),
      });
    },
    [guildState, persistState, state],
  );

  const maxGuild = useCallback(() => {
    persistState({
      ...state,
      guild: createFullGuildConfig(),
    });
  }, [persistState, state]);

  const clearGuild = useCallback(() => {
    persistState({
      ...state,
      guild: createEmptyGuildConfig(),
    });
  }, [persistState, state]);

  const setTurfBatch = useCallback(
    (nextTurf: Partial<Record<TurfStatKey, number[]>>) => {
      persistState({
        ...state,
        guild: sanitizeGuildConfig({
          ...guildState,
          turf: {
            ...guildState.turf,
            ...nextTurf,
          },
        }),
      });
    },
    [guildState, persistState, state],
  );

  const mountsState: MountsConfigState = state.mounts ?? createEmptyMountsState();

  const updateMountsState = useCallback(
    (nextMounts: MountsConfigState) => {
      mountOptFlow.invalidateResult();
      persistState({
        ...state,
        mounts: nextMounts,
      });
    },
    [mountOptFlow, persistState, state],
  );

  const setActiveMount = useCallback(
    (mountId: MountId | null) => {
      if (mountId && !mountsState.mounts[mountId].enabled) {
        updateMountsState({
          ...mountsState,
          activeMountId: mountId,
          mounts: {
            ...mountsState.mounts,
            [mountId]: { ...mountsState.mounts[mountId], enabled: true },
          },
        });
        return;
      }
      updateMountsState({
        ...mountsState,
        activeMountId: mountId,
      });
    },
    [mountsState, updateMountsState],
  );

  const setMountStars = useCallback(
    (mountId: MountId, stars: number) => {
      const prev = mountsState.mounts[mountId];
      const clamped = Math.max(0, Math.min(8, Math.floor(stars)));
      updateMountsState({
        ...mountsState,
        mounts: {
          ...mountsState.mounts,
          [mountId]: { ...prev, stars: clamped },
        },
      });
    },
    [mountsState, updateMountsState],
  );

  const toggleMountEnabled = useCallback(
    (mountId: MountId) => {
      const prev = mountsState.mounts[mountId];
      const nextEnabled = !prev.enabled;
      const nextMountsMap = {
        ...mountsState.mounts,
        [mountId]: {
          ...prev,
          enabled: nextEnabled,
        },
      };
      let nextActive = mountsState.activeMountId;
      if (!nextEnabled && mountsState.activeMountId === mountId) {
        const displayOrder: MountId[] = [
          'Doomsteed',
          'Netherflame Stalker',
          'Ruinous Warskitter',
          'Tech Hoverboard',
          'Electric Scooter',
        ];
        nextActive = displayOrder.find((id) => id !== mountId && nextMountsMap[id]?.enabled) ?? null;
      } else if (nextEnabled && mountsState.activeMountId == null) {
        nextActive = mountId;
      }
      updateMountsState({
        ...mountsState,
        activeMountId: nextActive,
        mounts: nextMountsMap,
      });
    },
    [mountsState, updateMountsState],
  );

  const applyRecognizedMountBoard = useCallback(
    (
      mountId: MountId,
      stars: number,
      placements: MountBoardPlacement[],
      setActive = false,
    ) => {
      const next = replaceMountBoardSnapshot(mountsState, mountId, {
        enabled: true,
        stars,
        placements,
        setActive: setActive || mountsState.activeMountId === null,
      });
      // 若尚未记录外部最终攻击基线，则以 0 基线接入实盘零件 fixedAtk，确保立即联动面板最终攻击
      updateMountsState(
        next.referenceFixedAtk == null ? { ...next, referenceFixedAtk: 0 } : next,
      );
      setActiveSheet('closed');
      platform.feedback.toast('已更新载具实盘快照', 'success');
    },
    [mountsState, updateMountsState, platform.feedback],
  );

  const applyRecognizedMountBatch = useCallback(
    (
      items: readonly {
        mountId: MountId;
        stars: number;
        placements?: MountBoardPlacement[];
        stats?: Partial<Record<MountPartStatKey, number>>;
      }[],
    ) => {
      let next = mountsState;
      for (const item of items) {
        const shouldSetActive = next.activeMountId === null;
        if (item.placements && item.placements.length > 0) {
          next = replaceMountBoardSnapshot(next, item.mountId, {
            enabled: true,
            stars: item.stars,
            placements: item.placements,
            setActive: shouldSetActive,
          });
          if (next.referenceFixedAtk == null) {
            next = { ...next, referenceFixedAtk: 0 };
          }
        }
        if (item.stats && Object.keys(item.stats).length > 0) {
          next = applyMountStatsSnapshot(next, item.mountId, {
            enabled: true,
            stars: item.stars,
            stats: item.stats,
            setActive: next.activeMountId === null,
          });
        }
      }
      updateMountsState(next);
      setActiveSheet('closed');
      platform.feedback.toast('已更新载具数据', 'success');
    },
    [mountsState, updateMountsState, platform.feedback],
  );

  const setMountPanelStat = useCallback(
    (mountId: MountId, statKey: MountPartStatKey, value: number) => {
      const prev = mountsState.mounts[mountId];
      const baseRaw = getMountRawPanelStats(prev);
      const clamped = Number.isFinite(value) ? Math.max(0, Math.min(999, value)) : 0;
      const nextStats: Partial<Record<MountPartStatKey, number>> = {
        ...baseRaw,
        [statKey]: clamped,
      };
      const next = applyMountStatsSnapshot(mountsState, mountId, {
        enabled: prev.enabled,
        stars: prev.stars,
        stats: nextStats,
      });
      updateMountsState(next);
    },
    [mountsState, updateMountsState],
  );

  const addBagPart = useCallback(
    (part: MountPartInstance) => {
      updateMountsState({
        ...mountsState,
        bag: [...mountsState.bag, part],
      });
    },
    [mountsState, updateMountsState],
  );

  const removeBagPart = useCallback(
    (partId: string) => {
      updateMountsState({
        ...mountsState,
        bag: mountsState.bag.filter((p) => p.id !== partId),
      });
    },
    [mountsState, updateMountsState],
  );

  const openMountScanSheet = useCallback(() => {
    setActiveSheet('mount-scan');
  }, []);

  const openMountOptSheet = useCallback(() => {
    setActiveSheet('mount-opt');
  }, []);

  return {
    state,
    snapshot,
    statRows,
    statAttributionMap,
    uptimeAttributionMap,
    costItems,
    statsExpanded,
    setStatsExpanded,
    activeSheet,
    closeSheet: closeAllSheets,
    openCostSheet,
    openSettingsSheet,
    baseAtkInput,
    setBaseAtkInput,
    finalAtkInput,
    setFinalAtkInput,
    calcModeDraft,
    setCalcModeDraft,
    setCalcMode,
    gameMode,
    gameModeDraft,
    setGameModeDraft,
    todayEeBoss,
    eeGroup,
    activeEeBoss: activeEeMeta?.entry ?? null,
    activeEeAffixes: activeEeMeta?.affixes ?? [],
    setGameMode,
    setEeScheduleId,
    setEeGroup,
    lmeStatsOverrides: state.context.lmeStatsOverrides ?? {},
    updateLmeStatsOverrides,
    clearLmeStatsOverrides,
    applyAttackSettings,
    handleStarChange,
    handleTransmuteChange,
    handleSwapSlotGear,
    collapsed: state.collapsed,
    toggleSectionCollapsed,
    techPreset: state.techPreset,
    setTechPreset,
    resetCurrentTechPreset,
    currentTechs,
    techCostSummary,
    updateTechPart,
    updateTechPartsBatch,
    availableActiveSkills,
    activeSkillLimit,
    lockedPassives,
    effectiveSkills,
    skillDeltas,
    toggleSkill,
    editingTechId,
    openTechEditSheet,
    stepEditingTech,
    openTechOptSheet,
    techOptFlow,
    survivors: state.survivors,
    survivorOpt: state.survivorOpt,
    harmonySummary,
    matrixSquadState,
    survivorCostSummary,
    editingSurvivorSlot,
    editingTeamworkIdx,
    toggleSurvivorHarmony,
    setSurvivorHarmonyLevel,
    setSurvivorMatrixCores,
    setSurvivorStar,
    pickSurvivorForSlot,
    pickTeamworkHero,
    openSurvivorSlotSheet,
    openSurvivorTeamworkSheet,
    openSurvivorCostSheet,
    openSurvivorOptSheet,
    survivorOptFlow: {
      ...survivorOptFlow,
      patchSurvivorOpt: patchSurvivorOptWithTracking,
    },
    collectibles: state.collectibles,
    collectibleOpt: state.collectibleOpt,
    upgradedCollectibleSet,
    collectibleCostSummary,
    collectibleSetSummaries,
    editingCollectibleId,
    editingCollectibleList,
    editingCustomSetSlot,
    setCollectibleStar,
    batchSetCollectibleStars,
    applyRecognizedCollectibles,
    applyRecognizedCustomSets,
    setCustomSetSlot,
    setCustomSetLevel,
    openCollectibleEditSheet,
    stepEditingCollectible,
    openCustomSetSlotPicker,
    openCollectibleCostSheet,
    openCollectibleOptSheet,
    openCollectibleScanSheet,
    openCustomSetScanSheet,
    openSioImportSheet,
    openSyncConflictSheet,
    replaceState,
    applyImportedSioState,
    collectibleOptFlow,
    pets: state.pets,
    petResourceSummary,
    petSkillPanelSummary,
    editingPetSlot,
    openPetSlotSheet,
    openPetOptSheet,
    commitPetSlot,
    setPetSlotPet,
    setPetStar,
    setPetStarsBatch,
    setPetSlotSkill,
    setPetSyncRateOverride,
    petOptFlow,
    mounts: mountsState,
    guild: guildState,
    setClanLevel,
    setTurfValue,
    setTurfBatch,
    maxGuild,
    clearGuild,
    mountOptFlow,
    setActiveMount,
    setMountStars,
    toggleMountEnabled,
    applyRecognizedMountBoard,
    applyRecognizedMountBatch,
    setMountPanelStat,
    addBagPart,
    removeBagPart,
    openMountScanSheet,
    openMountOptSheet,
    inputMode,
    simplePanel,
    setInputMode,
    applySimplePanel,
    applyNormalAttackPair,
    openSimpleStatsVerifySheet,
    evalContext,
    damageBreakdown,
    damageBreakdownGroups,
    ...opt,
  };
}

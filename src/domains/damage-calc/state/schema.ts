import {
  readVersionedStorage,
  writeVersionedStorage,
  type DankeStorageAdapter,
} from '../../../platform';
import {
  ALL_COLLECTIBLE_IDS,
  COLLECTIBLE_DATABASE,
  CUSTOM_SET_ELIGIBLE_SET,
  MAX_COLLECTIBLE_STAR,
  type CollectibleId,
} from '../constants/collectible-database';
import { CUSTOM_SET_DEFINITIONS } from '../constants/collectible-sets';
import { COLLECTIBLE_NONE } from '../engine/collectible-eval';
import {
  createEmptyCustomSets,
  customSetsToProfileRecord,
  type CustomSetSlotState,
} from '../optimizer/custom-sets-optimizer';
import {
  GEAR_SLOT_ORDER,
  SLOT_GEAR_OPTIONS,
  WHITELISTED_GEARS,
  type GearDefinition,
  type GearSlotType,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import { SIMPLE_MODE_DEFAULT_PRESET } from '../constants/simple-mode-defaults';
import { INITIAL_DAMAGE_CALC_PRESET } from '../constants/initial-config';
import {
  EE_SCHEDULE_NONE,
  resolveEeScheduleById,
  resolveEeScheduleMeta,
  resolveExactTodayEeBoss,
} from '../constants/ee-schedule';
import {
  ALL_HERO_IDS,
  DEFAULT_SURVIVOR_OPT_MAIN_IDS,
  DEFAULT_SURVIVOR_OPT_SYNERGY_IDS,
  HERO_DATABASE,
  type SurvivorHeroId,
} from '../constants/hero-database';
import { ALL_TECH_PARTS } from '../constants/tech-database';
import { XENO_PET_IDS, type XenoPetId } from '../constants/pet-database';
import { resolveMatrixSquadState } from '../engine/hero-eval';
import {
  computeAttackBreakdown,
  deriveExternalAttackResiduals,
} from '../engine/attack-breakdown';
import {
  createDefaultXenoPetsState,
  sanitizeXenoPetsState,
  type XenoPetsConfigState,
} from '../engine/pet-eval';
import {
  createEmptyMountsState,
  sanitizeMountsState,
  type MountsConfigState,
} from '../engine/mount-eval';
import {
  DEFAULT_COMBAT_CONTEXT,
  createDefaultLoadout,
  evaluateLoadout,
  type CombatContext,
  type EvaluationBreakdown,
  type GearSlotState,
  type LoadoutMap,
} from '../engine/multiplier';
import { estimateLme1Medals, type Lme1MedalsEstimate } from '../engine/lme1-medals';
import type { ItemOptimizeMap } from '../optimizer/candidate-builder';
import { DAMAGE_CALC_ICONS, type DamageCalcTierKey } from '../presentation/icons';
import { SIO_SLOT_ORDER, cloneLoadout } from '../presentation/plans';
import {
  TECH_PRESET_KEYS,
  createDefaultSkillsState,
  createDefaultTechOptConfig,
  createDefaultTechPresets,
  type DamageCalcCollapsedState,
  type TechOptConfigState,
  type TechPresetKey,
  type TechPresetMap,
} from '../presentation/tech-presets';
import {
  EVO_TREE_FULL,
  createFullGuildConfig,
  sanitizeGuildConfig,
  type GuildConfigState,
} from '../constants/guild-database';
import { createEmptyAccountProfile, type SioCalcMode, type SioGameMode } from '../types/account-profile';

export const DAMAGE_CALC_STORAGE_VERSION = 4;
export const MAX_ATTACK_INPUT = 9999999999;
export const MAX_CORE_BUDGET_INPUT = 99999;

export const DAMAGE_SLOT_OPTIONS: Record<GearSlotType, WhitelistedGearId[]> = {
  ...SLOT_GEAR_OPTIONS,
  Armor: SLOT_GEAR_OPTIONS.Armor.includes('Armor of Quietus')
    ? [...SLOT_GEAR_OPTIONS.Armor]
    : [...SLOT_GEAR_OPTIONS.Armor, 'Armor of Quietus'],
};

export const ALL_DAMAGE_GEAR_IDS: WhitelistedGearId[] = SIO_SLOT_ORDER.flatMap(
  (slot) => DAMAGE_SLOT_OPTIONS[slot],
);

export const TIER_META: Record<DamageCalcTierKey, { label: string; max: number }> = {
  e: { label: '永恒神铸', max: 5 },
  v: { label: '破坏神铸', max: 5 },
  c: { label: '混沌融合', max: 10 },
  x: { label: '异星神炼', max: 13 },
  baseAf: { label: '装备神铸', max: 3 },
};

export interface OptimizeBudgetInput {
  relicCores: number;
  transmuteCores: number;
  /** 永恒核心上限；undefined 表示不限，0 表示严格没有该材料 */
  eCores?: number;
  /** 破坏核心上限；undefined 表示不限，0 表示严格没有该材料 */
  vCores?: number;
  /** 混乱核心上限；undefined 表示不限，0 表示严格没有该材料 */
  cCores?: number;
}

export interface SavedOptimizationConfig {
  entries: ItemOptimizeMap;
  budget: OptimizeBudgetInput;
}

export interface PersistedDamageCalcStateV1 {
  loadout: LoadoutMap;
  context: CombatContext;
  optimization?: SavedOptimizationConfig;
}

export type TeamworkSlotIndex = 0 | 1 | 2 | 3;
export type TeamworkTuple = [SurvivorHeroId, SurvivorHeroId, SurvivorHeroId, SurvivorHeroId];

export interface SurvivorConfigState {
  harmonyEnabled: boolean;
  harmonyLevel: number;
  mainId: SurvivorHeroId;
  leftSynergyId: SurvivorHeroId;
  rightSynergyId: SurvivorHeroId;
  teamworkIds: TeamworkTuple;
  stars: Record<SurvivorHeroId, number>;
  matrixCores: number;
}

export interface SurvivorOptConfigState {
  totalAwakeningCores: number;
  remainSShards: number;
  remainSpShards: number;
  minHarmonyLevel: number;
  maxHarmonyLevel: number;
  matrixCoresBudget: number;
  mainPool: SurvivorHeroId[];
  synergyPool: SurvivorHeroId[];
  /** null 表示自动同步外部当前选中的 3 个连携特工 */
  teamworkPool: SurvivorHeroId[] | null;
}

export interface PersistedDamageCalcStateV2 extends PersistedDamageCalcStateV1 {
  techPreset: TechPresetKey;
  techPresets: Record<TechPresetKey, TechPresetMap>;
  skills: Record<string, boolean>;
  techOpt: TechOptConfigState;
  collapsed: DamageCalcCollapsedState;
}

export interface CollectibleConfigState {
  /** 全部收藏品（2 至宝 + 36 红 + 40 金 + 59 限定）星级 */
  stars: Record<CollectibleId, number>;
  /** 4 组自定义收藏组（size: 4 / 8 / 8 / 8） */
  customSets: CustomSetSlotState[];
}

export interface CollectibleOptConfigState {
  /** 可用通用红品碎片预算 */
  starsShards: number;
  /** 可用传奇收藏品宝箱数量（每箱折合 30 通用红品碎片） */
  legendChests: number;
  /** 可用传说收藏品拆解器数量 */
  deconstructors: number;
  /** 是否重新排列自定义收藏品 */
  reassignCustomSets: boolean;
  /** 可用收藏之心预算（内部按个存储，界面按 K 录入） */
  customSetShards: number;
  /** 可用高级收藏之心预算（单位：个） */
  customSetHearts: number;
}

export interface PersistedDamageCalcStateV3 extends PersistedDamageCalcStateV2 {
  survivors: SurvivorConfigState;
  survivorOpt: SurvivorOptConfigState;
}

export interface PetOptConfigState {
  coreBudget: number;
  crystalBudget: number;
  allowedPets: XenoPetId[];
}

export type DamageCalcInputMode = 'simple' | 'normal';

export interface SimpleModePanelSnapshot {
  /** 图 1：基础攻击（游戏详细属性面板总值，含当前装备） */
  baseAtk: number;
  /** 图 1：基础生命（展示比对） */
  baseHp?: number;
  /** 图 1：攻击加成（%，如 575 表示 +575%） */
  atkPercent: number;
  /** 图 1：生命加成（%，展示比对） */
  hpPercent?: number;
  /** 图 1：最终攻击（游戏详细属性面板总值，含当前装备） */
  finalAtk: number;
  /** 图 1：最终生命（展示比对） */
  finalHp?: number;
  /** 图 1：面板暴击率（%） */
  critRate?: number;
  /** 图 1：面板暴击伤害（%，含游戏固有 200% 底数） */
  critDamage?: number;
  /** 图 1：面板技能伤害（%） */
  skillDamage?: number;
  /** 图 1：护盾增伤（%，展示比对） */
  shieldDamage?: number;
  /** 图 2：5 项异常增伤（%） */
  poisoned?: number;
  weakened?: number;
  chilled?: number;
  laceration?: number;
  divineFire?: number;
  /** 图 2：移动速度与上限（展示比对） */
  moveSpeed?: number;
  moveSpeedCap?: number;
  /** 图 2：宠物攻击力（展示参考） */
  petAtk?: number;
  /** 图 2：异宠同步率（%） */
  xenoSyncRate?: number;
  /** 识图/校对时的 6 件装备快照，用于计算外围残差 */
  anchorLoadout: LoadoutMap;
  hasPage1: boolean;
  hasPage2: boolean;
  updatedAt?: number;
}

export interface PersistedDamageCalcState extends PersistedDamageCalcStateV3 {
  collectibles: CollectibleConfigState;
  collectibleOpt: CollectibleOptConfigState;
  pets: XenoPetsConfigState;
  petOpt?: PetOptConfigState;
  mounts?: MountsConfigState;
  /** 公会等级与领地配置（默认 18 级全满） */
  guild?: GuildConfigState;
  /** 输入模式：simple=简单截图模式（禁用外围手填），normal=正常完整模式 */
  inputMode?: DamageCalcInputMode;
  /** 简单模式详细属性截图校准快照（仅在 inputMode === 'simple' 时生效） */
  simplePanel?: SimpleModePanelSnapshot | null;
}

export function createDefaultPetOptConfig(): PetOptConfigState {
  return {
    coreBudget: 21,
    crystalBudget: 1000,
    allowedPets: [...XENO_PET_IDS],
  };
}

export function sanitizePetOptConfig(raw: unknown): PetOptConfigState {
  const defaults = createDefaultPetOptConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<PetOptConfigState>;
  const coreBudget =
    typeof obj.coreBudget === 'number' && Number.isFinite(obj.coreBudget)
      ? Math.max(0, Math.min(9999, Math.floor(obj.coreBudget)))
      : defaults.coreBudget;
  const crystalBudget =
    typeof obj.crystalBudget === 'number' && Number.isFinite(obj.crystalBudget)
      ? Math.max(0, Math.min(999999, Math.floor(obj.crystalBudget)))
      : defaults.crystalBudget;
  const allowedPets = Array.isArray(obj.allowedPets)
    ? (obj.allowedPets.filter((id) =>
        typeof id === 'string' && XENO_PET_IDS.includes(id as XenoPetId),
      ) as XenoPetId[])
    : defaults.allowedPets;
  return {
    coreBudget,
    crystalBudget,
    allowedPets: allowedPets.length > 0 ? Array.from(new Set(allowedPets)) : defaults.allowedPets,
  };
}

export function createDefaultCollectibleState(): CollectibleConfigState {
  const stars = {} as Record<CollectibleId, number>;
  for (const id of ALL_COLLECTIBLE_IDS) {
    stars[id] = 0;
  }
  return {
    stars,
    customSets: createEmptyCustomSets(),
  };
}

export function createDefaultCollectibleOptConfig(): CollectibleOptConfigState {
  return {
    starsShards: 300,
    legendChests: 0,
    deconstructors: 0,
    reassignCustomSets: false,
    customSetShards: 0,
    customSetHearts: 0,
  };
}

export function createDefaultSurvivorState(): SurvivorConfigState {
  const stars = {} as Record<SurvivorHeroId, number>;
  for (const id of ALL_HERO_IDS) {
    stars[id] = HERO_DATABASE[id].defaultStars;
  }
  return {
    harmonyEnabled: true,
    harmonyLevel: 51,
    mainId: 'Venato',
    leftSynergyId: 'Elaine',
    rightSynergyId: 'Taloxa',
    teamworkIds: ['Taloxa', 'Elaine', 'Raphael', 'Loki'],
    stars,
    matrixCores: 0,
  };
}

export function createDefaultSurvivorOptConfig(): SurvivorOptConfigState {
  return {
    totalAwakeningCores: 50,
    remainSShards: 500,
    remainSpShards: 50,
    minHarmonyLevel: 0,
    maxHarmonyLevel: 100,
    matrixCoresBudget: 0,
    mainPool: [...DEFAULT_SURVIVOR_OPT_MAIN_IDS],
    synergyPool: [...DEFAULT_SURVIVOR_OPT_SYNERGY_IDS],
    teamworkPool: null,
  };
}

export interface DamageSnapshot extends EvaluationBreakdown {
  baseAtk: number;
  finalAtk: number;
  attack: number;
  damage: number;
  displayMultiplier: number;
  /** 远征一阶段预估分数（奖牌数），低于估算下限或非远征模式时为 null */
  lme1Medals: Lme1MedalsEstimate | null;
}

export interface CostSummaryItem {
  key: string;
  icon: string;
  label: string;
  value: number;
}

export function getEditableTierFields(gear: GearDefinition): DamageCalcTierKey[] {
  if (gear.rarity === 'SS') {
    return gear.af.x ? ['e', 'v', 'c', 'x'] : ['e', 'v', 'c'];
  }
  return ['baseAf'];
}

export function getGearShortName(id: WhitelistedGearId): string {
  return (WHITELISTED_GEARS[id]?.nameZh || id).split('·')[0];
}

export function formatNumber(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return '0';
  const safeDigits = Math.max(0, Math.min(20, Math.floor(digits)));
  const factor = Math.pow(10, safeDigits);
  const rounded = Math.round((value + Number.EPSILON * (value >= 0 ? 1 : -1)) * factor) / factor;
  const fixed = Object.is(rounded, -0) ? (0).toFixed(safeDigits) : rounded.toFixed(safeDigits);
  const [intPart, fracPart] = fixed.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (!fracPart) return withCommas;
  const trimmedFrac = fracPart.replace(/0+$/, '');
  return trimmedFrac ? `${withCommas}.${trimmedFrac}` : withCommas;
}

const GAME_NUMBER_SCALES: readonly [string, number][] = [
  ['N', 1e30],
  ['O', 1e27],
  ['Sp', 1e24],
  ['Sx', 1e21],
  ['Qi', 1e18],
  ['Q', 1e15],
  ['T', 1e12],
  ['B', 1e9],
  ['M', 1e6],
  ['K', 1e3],
];

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  for (const [unit, scale] of GAME_NUMBER_SCALES) {
    if (abs >= scale) return `${sign}${formatNumber(abs / scale, 2)}${unit}`;
  }
  return `${sign}${formatNumber(abs, 2)}`;
}

export function formatGainPercent(nextMultiplier: number, currentMultiplier: number): string {
  if (!currentMultiplier) return '—';
  const pct = (nextMultiplier / currentMultiplier - 1) * 100;
  return `${pct > 0 ? '+' : ''}${formatNumber(pct, 2)}%`;
}

function finiteNonNeg(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
}

export function sanitizeSimplePanel(
  raw: unknown,
  fallbackLoadout: LoadoutMap,
): SimpleModePanelSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SimpleModePanelSnapshot>;
  const baseAtk = finiteNonNeg(obj.baseAtk);
  const atkPercent = finiteNonNeg(obj.atkPercent);
  const finalAtk = finiteNonNeg(obj.finalAtk);
  if (baseAtk === undefined || atkPercent === undefined || finalAtk === undefined) {
    return null;
  }

  let anchorLoadout = cloneLoadout(fallbackLoadout);
  if (obj.anchorLoadout && typeof obj.anchorLoadout === 'object') {
    let allValid = true;
    for (const slot of SIO_SLOT_ORDER) {
      if (!isValidSlotState(slot, obj.anchorLoadout[slot])) {
        allValid = false;
        break;
      }
    }
    if (allValid) {
      anchorLoadout = cloneLoadout(obj.anchorLoadout);
    }
  }

  return {
    baseAtk: Math.min(MAX_ATTACK_INPUT, Math.round(baseAtk)),
    atkPercent: Math.min(100000, atkPercent),
    finalAtk: Math.min(MAX_ATTACK_INPUT, Math.round(finalAtk)),
    critRate: finiteNonNeg(obj.critRate),
    critDamage: finiteNonNeg(obj.critDamage),
    skillDamage: finiteNonNeg(obj.skillDamage),
    poisoned: finiteNonNeg(obj.poisoned),
    weakened: finiteNonNeg(obj.weakened),
    chilled: finiteNonNeg(obj.chilled),
    laceration: finiteNonNeg(obj.laceration),
    divineFire: finiteNonNeg(obj.divineFire),
    petAtk: finiteNonNeg(obj.petAtk),
    xenoSyncRate: finiteNonNeg(obj.xenoSyncRate),
    anchorLoadout,
    hasPage1: Boolean(obj.hasPage1),
    hasPage2: Boolean(obj.hasPage2),
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : undefined,
  };
}

/**
 * 从简单模式切回正常模式时，仅同步保留「基础攻击」与「最终攻击」（折算为正常模式残差），
 * 丢弃简单模式的攻击加成% 与双暴/技伤/异常增伤残差。
 */
export function syncSimplePanelToNormalContext(
  state: PersistedDamageCalcState,
  panel: SimpleModePanelSnapshot,
): CombatContext {
  const normalCtx = buildCombatContextWithTechs({
    ...state,
    inputMode: 'normal',
    simplePanel: null,
  });
  const normalSnap = evaluateDamageSnapshot(state.loadout, normalCtx);
  const residuals = deriveExternalAttackResiduals(
    panel.baseAtk,
    panel.finalAtk,
    normalSnap.finalStats,
    { clampNonNegative: true },
  );

  return {
    ...state.context,
    calcMode: 'damage',
    atkBase: residuals.atkBase,
    atkFinal: residuals.atkFinal,
  };
}

let cachedSimpleDefaultPeripherals: Pick<
  PersistedDamageCalcState,
  'techPreset' | 'techPresets' | 'skills' | 'survivors' | 'collectibles' | 'pets' | 'mounts' | 'guild'
> | null = null;

function getSimpleDefaultPeripherals() {
  if (!cachedSimpleDefaultPeripherals) {
    const init = createInitialDamageCalcState();
    cachedSimpleDefaultPeripherals = {
      techPreset: init.techPreset,
      techPresets: init.techPresets,
      skills: init.skills,
      survivors: init.survivors,
      collectibles: init.collectibles,
      pets: init.pets,
      mounts: init.mounts,
      guild: init.guild,
    };
  }
  return cachedSimpleDefaultPeripherals;
}

export function buildCombatContextWithTechs(
  state: Pick<PersistedDamageCalcState, 'context' | 'techPreset' | 'techPresets' | 'skills'> & {
    survivors?: SurvivorConfigState;
    collectibles?: CollectibleConfigState;
    pets?: XenoPetsConfigState;
    mounts?: MountsConfigState;
    guild?: GuildConfigState;
    inputMode?: DamageCalcInputMode;
    simplePanel?: SimpleModePanelSnapshot | null;
  },
): CombatContext {
  const calcMode: SioCalcMode = state.context.calcMode === 'multiplier' ? 'multiplier' : 'damage';
  const resolvedGameMode: SioGameMode =
    state.context.gameMode === 'ee'
      ? 'ee'
      : state.context.gameMode === 'lme2'
        ? 'lme2'
        : 'lme1';
  const activeLmeOverrides =
    resolvedGameMode === 'lme2' ? state.context.lmeStatsOverrides : undefined;
  const resolvedEeEntry =
    resolvedGameMode === 'ee'
      ? state.context.eeScheduleId === EE_SCHEDULE_NONE
        ? null
        : resolveEeScheduleById(state.context.eeScheduleId) ?? resolveExactTodayEeBoss()
      : null;
  const eeMeta = resolvedEeEntry
    ? resolveEeScheduleMeta(resolvedEeEntry, state.context.eeGroup)
    : null;

  const resolvedGuild = sanitizeGuildConfig(state.guild);

  // 简单模式分流：完全忽略用户手工填写的外围模块（与全量模式隔离），
  // 统一继承固定默认外围底板（保证校准前后隐藏乘区与技能直伤连贯，不会因校准清零导致牌子断崖下跌），
  // 再用详细属性截图残差精准对齐攻击/暴击/暴伤/技伤/5项异常增伤（零重复叠加）。
  if (state.inputMode === 'simple' && state.simplePanel?.hasPage1) {
    const panel = state.simplePanel;
    const defaults = getSimpleDefaultPeripherals();
    const defaultTechs = defaults.techPresets[defaults.techPreset] ?? defaults.techPresets.A;
    const defaultGuild = sanitizeGuildConfig(defaults.guild);
    const presetSv = SIMPLE_MODE_DEFAULT_PRESET.survivors ?? defaults.survivors;
    const presetCol = SIMPLE_MODE_DEFAULT_PRESET.collectibles ?? defaults.collectibles;

    const heroes: Record<string, { stars: number; level: number }> = {};
    let matrixLevel = 0;
    if (presetSv) {
      for (const id of ALL_HERO_IDS) {
        const st = presetSv.stars[id] ?? 0;
        if (st > 0) heroes[id] = { stars: st, level: 120 };
      }
      matrixLevel = resolveMatrixSquadState(heroes, presetSv.mainId, presetSv.harmonyEnabled, {
        matrixCores: presetSv.matrixCores,
      }).effectiveLevel;
    }

    const collectiblesRecord: Record<string, { stars?: number }> = {};
    if (presetCol) {
      for (const id of ALL_COLLECTIBLE_IDS) {
        const st = presetCol.stars[id] ?? 0;
        if (st > 0) collectiblesRecord[id] = { stars: st };
      }
    }
    const customSetsRecord = presetCol ? customSetsToProfileRecord(presetCol.customSets) : {};

    const baseProfile = createEmptyAccountProfile({
      meta: {
        gameMode: resolvedGameMode,
        atkBase: 0,
        atkFinal: 0,
        maxGear: state.context.equipLevel ?? 230,
        clanLevel: defaultGuild.clanLevel,
        ...(eeMeta
          ? {
              eeBoss: eeMeta.eeBoss,
              eeSkills: eeMeta.eeSkills,
              eeOmnipower: eeMeta.eeOmnipower,
            }
          : {}),
        ...(presetSv
          ? {
              mainHero: presetSv.mainId,
              synergy: presetSv.harmonyEnabled,
              synergyLevel: presetSv.harmonyEnabled ? presetSv.harmonyLevel : 0,
              harmonyL: presetSv.harmonyEnabled ? presetSv.leftSynergyId : undefined,
              harmonyR: presetSv.harmonyEnabled ? presetSv.rightSynergyId : undefined,
              teamwork: {
                '0': presetSv.teamworkIds[0],
                '1': presetSv.teamworkIds[1],
                '2': presetSv.teamworkIds[2],
                '3': presetSv.teamworkIds[3],
              },
              matrixLevel,
            }
          : {}),
      },
      settings: {
        calcMode,
        revives: [...(state.context.revives ?? [0, 0, 0])],
      },
      heroes,
      collectibles: collectiblesRecord,
      customSets: customSetsRecord,
      techs: defaultTechs,
      skills: defaults.skills,
      xenoPets: defaults.pets,
      mountsConfig: defaults.mounts,
      evoTree: { ...EVO_TREE_FULL },
      turf: {
        atkEquipPercent: [...defaultGuild.turf.atkEquipPercent],
        atkHeroPercent: [...defaultGuild.turf.atkHeroPercent],
        lme1Damage: [...defaultGuild.turf.lme1Damage],
        lme2Damage: [...defaultGuild.turf.lme2Damage],
      },
      lmeStatsOverrides: activeLmeOverrides,
    });

    const anchorCtx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      ...state.context,
      atkBase: 0,
      atkFinal: 0,
      baseAtkPercent: 0,
      baseCritRate: 0,
      baseCritDamage: 200,
      baseSkillDamage: 0,
      baseShieldDamage: 0,
      baseVulnerability: 0,
      basePoisoned: 0,
      baseWeakened: 0,
      baseChilled: 0,
      baseLaceration: 0,
      baseDivineFire: 0,
      gameMode: resolvedGameMode,
      calcMode,
      accountProfile: baseProfile,
    };

    // 评估「固定默认外围 + 锚定装备」的总面板贡献，用残差精准对齐到截图数值（零重复叠加）
    const anchorEval = evaluateLoadout(panel.anchorLoadout, anchorCtx);
    const anchorAtkInfo = computeAttackBreakdown({
      externalBaseAtk: 0,
      externalFinalAtk: 0,
      stats: anchorEval.finalStats,
    });

    const residualAtkBase = Math.max(0, panel.baseAtk - anchorAtkInfo.baseAtk);
    const residualAtkFinal = Math.max(0, panel.finalAtk - anchorAtkInfo.finalAtk);
    const residualAtkPercent = panel.atkPercent - anchorAtkInfo.atkPercent;

    const finalProfile = {
      ...baseProfile,
      meta: {
        ...baseProfile.meta,
        atkBase: residualAtkBase,
        atkFinal: residualAtkFinal,
      },
    };

    const anchorCritRate = anchorEval.finalStats.critRate ?? 0;
    const anchorExtraCritDamage = Math.max(0, (anchorEval.finalStats.critDamage ?? 200) - 200);
    const anchorSkillDamage = anchorEval.finalStats.skillDamage ?? 0;
    const anchorPoisoned = anchorEval.finalStats.poisoned ?? 0;
    const anchorWeakened = anchorEval.finalStats.weakened ?? 0;
    const anchorChilled = anchorEval.finalStats.chilled ?? 0;
    const anchorLaceration = anchorEval.finalStats.laceration ?? 0;
    const anchorDivineFire = anchorEval.finalStats.divineFire ?? 0;

    const hasPoison = panel.poisoned !== undefined && panel.poisoned > 0;
    const hasWeak = panel.weakened !== undefined && panel.weakened > 0;
    const hasChill = panel.chilled !== undefined && panel.chilled > 0;
    const hasLac = panel.laceration !== undefined && panel.laceration > 0;
    const hasFire = panel.divineFire !== undefined && panel.divineFire > 0;

    return {
      ...DEFAULT_COMBAT_CONTEXT,
      ...state.context,
      atkBase: residualAtkBase,
      atkFinal: residualAtkFinal,
      baseAtkPercent: residualAtkPercent,
      baseCritRate: panel.critRate !== undefined ? panel.critRate - anchorCritRate : 0,
      baseCritDamage:
        panel.critDamage !== undefined
          ? Math.max(200, panel.critDamage - anchorExtraCritDamage)
          : 200,
      baseSkillDamage:
        panel.skillDamage !== undefined ? panel.skillDamage - anchorSkillDamage : 0,
      basePoisoned: hasPoison ? (panel.poisoned ?? 0) - anchorPoisoned : 0,
      baseWeakened: hasWeak ? (panel.weakened ?? 0) - anchorWeakened : 0,
      baseChilled: hasChill ? (panel.chilled ?? 0) - anchorChilled : 0,
      baseLaceration: hasLac ? (panel.laceration ?? 0) - anchorLaceration : 0,
      baseDivineFire: hasFire ? (panel.divineFire ?? 0) - anchorDivineFire : 0,
      basePoisonedUptime: hasPoison ? 1 : 0,
      baseWeakenedUptime: hasWeak ? 1 : 0,
      baseChilledUptime: hasChill ? 1 : 0,
      baseLacerationUptime: hasLac ? 1 : 0,
      baseDivineFireUptime: hasFire ? 1 : 0,
      gameMode: resolvedGameMode,
      calcMode,
      accountProfile: finalProfile,
    };
  }

  const currentTechs = state.techPresets[state.techPreset] ?? state.techPresets.A;
  const sv = state.survivors;
  const colState = state.collectibles;

  const heroes: Record<string, { stars: number; level: number }> = {};
  let matrixLevel = 0;
  if (sv) {
    for (const id of ALL_HERO_IDS) {
      const st = sv.stars[id] ?? 0;
      if (st > 0) {
        heroes[id] = { stars: st, level: 120 };
      }
    }
    matrixLevel = resolveMatrixSquadState(heroes, sv.mainId, sv.harmonyEnabled, {
      matrixCores: sv.matrixCores,
    }).effectiveLevel;
  }

  const collectiblesRecord: Record<string, { stars?: number }> = {};
  if (colState) {
    for (const id of ALL_COLLECTIBLE_IDS) {
      const st = colState.stars[id] ?? 0;
      if (st > 0) {
        collectiblesRecord[id] = { stars: st };
      }
    }
  }

  const customSetsRecord = colState
    ? customSetsToProfileRecord(colState.customSets)
    : {};

  const profile = createEmptyAccountProfile({
    meta: {
      gameMode: resolvedGameMode,
      atkBase: state.context.atkBase ?? 120000,
      atkFinal: state.context.atkFinal ?? 10000,
      maxGear: state.context.equipLevel ?? 230,
      clanLevel: resolvedGuild.clanLevel,
      ...(eeMeta
        ? {
            eeBoss: eeMeta.eeBoss,
            eeSkills: eeMeta.eeSkills,
            eeOmnipower: eeMeta.eeOmnipower,
          }
        : {}),
      ...(sv
        ? {
            mainHero: sv.mainId,
            synergy: sv.harmonyEnabled,
            synergyLevel: sv.harmonyEnabled ? sv.harmonyLevel : 0,
            harmonyL: sv.harmonyEnabled ? sv.leftSynergyId : undefined,
            harmonyR: sv.harmonyEnabled ? sv.rightSynergyId : undefined,
            teamwork: {
              '0': sv.teamworkIds[0],
              '1': sv.teamworkIds[1],
              '2': sv.teamworkIds[2],
              '3': sv.teamworkIds[3],
            },
            matrixLevel,
          }
        : {}),
    },
    settings: {
      calcMode,
      revives: [...(state.context.revives ?? [0, 0, 0])],
    },
    heroes,
    collectibles: collectiblesRecord,
    customSets: customSetsRecord,
    techs: currentTechs,
    skills: state.skills,
    xenoPets: state.pets,
    mountsConfig: state.mounts,
    evoTree: { ...EVO_TREE_FULL },
    turf: {
      atkEquipPercent: [...resolvedGuild.turf.atkEquipPercent],
      atkHeroPercent: [...resolvedGuild.turf.atkHeroPercent],
      lme1Damage: [...resolvedGuild.turf.lme1Damage],
      lme2Damage: [...resolvedGuild.turf.lme2Damage],
    },
    lmeStatsOverrides: activeLmeOverrides,
  });

  return {
    ...DEFAULT_COMBAT_CONTEXT,
    ...state.context,
    gameMode: resolvedGameMode,
    calcMode,
    accountProfile: profile,
  };
}

export function evaluateDamageSnapshot(
  loadout: LoadoutMap,
  context: CombatContext,
): DamageSnapshot {
  const res = evaluateLoadout(loadout, context);
  const atkInfo = computeAttackBreakdown({
    externalBaseAtk: context.atkBase ?? 0,
    externalFinalAtk: context.atkFinal ?? 0,
    stats: res.finalStats,
  });
  const baseAtk = atkInfo.baseAtk;
  const finalAtk = atkInfo.finalAtk;
  const attack = atkInfo.totalAtk;
  const isDamageMode = (context.calcMode ?? res.calcMode) === 'damage';
  const damage = isDamageMode
    ? Math.round(res.multiplier)
    : Math.round(res.multiplier * (attack / 100));
  const displayMultiplier = isDamageMode
    ? attack > 0
      ? res.multiplier / attack
      : res.multiplier
    : res.multiplier;
  const effectiveGameMode = context.accountProfile?.meta.gameMode ?? context.gameMode;
  const lme1Medals =
    isDamageMode && (effectiveGameMode === 'lme1' || effectiveGameMode === 'lme')
      ? estimateLme1Medals(res.multiplier)
      : null;
  return { ...res, baseAtk, finalAtk, attack, damage, displayMultiplier, lme1Medals };
}

export function buildCostSummaryItems(snapshot: DamageSnapshot): CostSummaryItem[] {
  return [
    { key: 'cfp', icon: DAMAGE_CALC_ICONS.cfp, label: '混沌总星', value: snapshot.totalChaosStars },
    { key: 'relic', icon: DAMAGE_CALC_ICONS.relicCore, label: '神器核心', value: snapshot.totalCores.cores },
    {
      key: 'transmute',
      icon: DAMAGE_CALC_ICONS.transmuteCore,
      label: '神炼核心',
      value: snapshot.totalCores.transmuteCores,
    },
    { key: 'eCore', icon: DAMAGE_CALC_ICONS.coreEternal, label: '永恒之石', value: snapshot.totalCores.eCores },
    { key: 'vCore', icon: DAMAGE_CALC_ICONS.coreVoid, label: '破坏之石', value: snapshot.totalCores.vCores },
    { key: 'cCore', icon: DAMAGE_CALC_ICONS.coreChaos, label: '混沌之石', value: snapshot.totalCores.cCores },
  ];
}

export function createInitialDamageCalcState(): PersistedDamageCalcState {
  const baseTechPresets = createDefaultTechPresets();
  const preset = INITIAL_DAMAGE_CALC_PRESET as unknown as {
    loadout?: LoadoutMap;
    context?: Partial<CombatContext>;
    techPreset?: TechPresetId;
    techPresetA?: Record<string, unknown>;
    skills?: Record<string, boolean>;
    techOpt?: Partial<TechOptConfigState>;
    survivors?: unknown;
    collectibles?: unknown;
    pets?: unknown;
    mounts?: unknown;
    guild?: unknown;
  };

  const mergedPresetA = { ...baseTechPresets.A };
  if (preset.techPresetA && typeof preset.techPresetA === 'object') {
    for (const partId of ALL_TECH_PARTS) {
      const raw = preset.techPresetA[partId] as Partial<TechEntryConfig> | undefined;
      if (raw && typeof raw === 'object') {
        const validMode =
          typeof raw.mode === 'string' && raw.mode.trim().length > 0
            ? raw.mode
            : mergedPresetA[partId].mode;
        mergedPresetA[partId] = {
          ...mergedPresetA[partId],
          ...raw,
          mode: validMode,
          slots: Array.isArray(raw.slots) && raw.slots.length >= 3
            ? [raw.slots[0], raw.slots[1], raw.slots[2]]
            : [...mergedPresetA[partId].slots],
        };
      }
    }
  }
  const techPresets: Record<TechPresetId, TechPresetMap> = {
    ...baseTechPresets,
    A: mergedPresetA,
  };

  const defaultLoadout = createDefaultLoadout();
  const loadout: LoadoutMap = { ...defaultLoadout };
  if (preset.loadout && typeof preset.loadout === 'object') {
    for (const slot of GEAR_SLOT_ORDER) {
      const g = preset.loadout[slot];
      if (g && typeof g === 'object') {
        loadout[slot] = { ...defaultLoadout[slot], ...g, slot };
      }
    }
  }

  const defaultTechOpt = createDefaultTechOptConfig();
  const techOpt: TechOptConfigState = {
    ...defaultTechOpt,
    ...(preset.techOpt ?? {}),
    enabledForms: {
      ...defaultTechOpt.enabledForms,
      ...(preset.techOpt?.enabledForms ?? {}),
    },
    fodder: {
      ...defaultTechOpt.fodder,
      ...(preset.techOpt?.fodder ?? {}),
    },
  };

  return {
    loadout,
    context: {
      ...DEFAULT_COMBAT_CONTEXT,
      ...(preset.context ?? {}),
      gameMode: 'lme',
      calcMode: preset.context?.calcMode === 'multiplier' ? 'multiplier' : 'damage',
      revives: Array.isArray(preset.context?.revives)
        ? [...preset.context.revives]
        : [...(DEFAULT_COMBAT_CONTEXT.revives ?? [0, 0, 0])],
    },
    techPreset: preset.techPreset ?? 'A',
    techPresets,
    skills: {
      ...createDefaultSkillsState(techPresets.A),
      ...(preset.skills ?? {}),
    },
    techOpt,
    survivors: preset.survivors ? sanitizeSurvivorState(preset.survivors) : createDefaultSurvivorState(),
    survivorOpt: createDefaultSurvivorOptConfig(),
    collectibles: preset.collectibles
      ? sanitizeCollectibleState(preset.collectibles)
      : createDefaultCollectibleState(),
    collectibleOpt: createDefaultCollectibleOptConfig(),
    collapsed: {
      equip: false,
      tech: true,
      skills: true,
      survivors: true,
      matrix: true,
      survivorRoster: true,
      collectibles: true,
      collectibleCustomSets: true,
      collectibleRoster: true,
      pets: true,
      mounts: true,
      guild: true,
    },
    pets: preset.pets ? sanitizeXenoPetsState(preset.pets) : createDefaultXenoPetsState(),
    petOpt: createDefaultPetOptConfig(),
    mounts: preset.mounts ? sanitizeMountsState(preset.mounts) : createEmptyMountsState(),
    guild: preset.guild ? sanitizeGuildConfig(preset.guild) : createFullGuildConfig(),
  };
}

export function sanitizeSurvivorState(raw: unknown): SurvivorConfigState {
  const defaults = createDefaultSurvivorState();
  if (!raw || typeof raw !== 'object') return defaults;
  const data = raw as Partial<SurvivorConfigState>;
  const validHero = (id: unknown, allowSp = true): id is SurvivorHeroId =>
    typeof id === 'string' &&
    id in HERO_DATABASE &&
    (allowSp || HERO_DATABASE[id as SurvivorHeroId].rarity !== 'SP');

  const stars = { ...defaults.stars };
  if (data.stars && typeof data.stars === 'object') {
    for (const id of ALL_HERO_IDS) {
      const val = (data.stars as Record<string, unknown>)[id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        stars[id] = Math.max(0, Math.min(HERO_DATABASE[id].starsLimit, Math.floor(val)));
      }
    }
  }

  const mainId = validHero(data.mainId, true) ? data.mainId : defaults.mainId;
  const leftSynergyId = validHero(data.leftSynergyId, false)
    ? data.leftSynergyId
    : defaults.leftSynergyId;
  const rightSynergyId = validHero(data.rightSynergyId, false)
    ? data.rightSynergyId
    : defaults.rightSynergyId;

  const rawTw = Array.isArray(data.teamworkIds) ? data.teamworkIds : defaults.teamworkIds;
  const twFallbacks: SurvivorHeroId[] = (
    [
      ...defaults.teamworkIds,
      'Nezha',
      'Michelangelo',
      'Master Yang',
      'Metalia',
      'Raphael',
    ] as SurvivorHeroId[]
  ).filter((id, idx, arr) => id !== mainId && arr.indexOf(id) === idx);
  const pickedTw: SurvivorHeroId[] = [];
  for (let i = 0; i < 4; i++) {
    const candidate = rawTw[i];
    if (validHero(candidate, true) && candidate !== mainId && !pickedTw.includes(candidate)) {
      pickedTw.push(candidate);
    } else {
      const fb = twFallbacks.find((id) => !pickedTw.includes(id)) ?? twFallbacks[0] ?? defaults.teamworkIds[i];
      pickedTw.push(fb);
    }
  }
  const teamworkIds: TeamworkTuple = [pickedTw[0], pickedTw[1], pickedTw[2], pickedTw[3]];

  return {
    harmonyEnabled: typeof data.harmonyEnabled === 'boolean' ? data.harmonyEnabled : defaults.harmonyEnabled,
    harmonyLevel:
      typeof data.harmonyLevel === 'number' && Number.isFinite(data.harmonyLevel)
        ? Math.max(0, Math.min(100, Math.floor(data.harmonyLevel)))
        : defaults.harmonyLevel,
    mainId,
    leftSynergyId,
    rightSynergyId,
    teamworkIds,
    stars,
    matrixCores:
      typeof data.matrixCores === 'number' && Number.isFinite(data.matrixCores)
        ? Math.max(0, Math.min(1000, Math.floor(data.matrixCores)))
        : defaults.matrixCores,
  };
}

export function sanitizeSurvivorOptConfig(raw: unknown): SurvivorOptConfigState {
  const defaults = createDefaultSurvivorOptConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const data = raw as Partial<SurvivorOptConfigState>;
  const clampNum = (v: unknown, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : fb;

  const mainPool = Array.isArray(data.mainPool)
    ? (data.mainPool.filter((id) => typeof id === 'string' && id in HERO_DATABASE) as SurvivorHeroId[])
    : defaults.mainPool;
  const synergyPool = Array.isArray(data.synergyPool)
    ? (data.synergyPool.filter(
        (id) =>
          typeof id === 'string' &&
          id in HERO_DATABASE &&
          HERO_DATABASE[id as SurvivorHeroId].rarity !== 'SP',
      ) as SurvivorHeroId[])
    : defaults.synergyPool;
  const teamworkPool =
    data.teamworkPool === null
      ? null
      : Array.isArray(data.teamworkPool)
        ? (data.teamworkPool.filter(
            (id) => typeof id === 'string' && id in HERO_DATABASE,
          ) as SurvivorHeroId[])
        : null;

  const minHarmonyLevel = clampNum(data.minHarmonyLevel, 100, defaults.minHarmonyLevel);
  const maxHarmonyLevel = Math.max(
    minHarmonyLevel,
    clampNum(data.maxHarmonyLevel, 100, defaults.maxHarmonyLevel),
  );

  return {
    totalAwakeningCores: clampNum(data.totalAwakeningCores, MAX_CORE_BUDGET_INPUT, defaults.totalAwakeningCores),
    remainSShards: clampNum(data.remainSShards, 999999, defaults.remainSShards),
    remainSpShards: clampNum(data.remainSpShards, 999999, defaults.remainSpShards),
    minHarmonyLevel,
    maxHarmonyLevel,
    matrixCoresBudget: clampNum(data.matrixCoresBudget, 1000, defaults.matrixCoresBudget),
    mainPool: mainPool.length > 0 ? Array.from(new Set(mainPool)) : defaults.mainPool,
    synergyPool: Array.from(new Set(synergyPool)),
    teamworkPool: teamworkPool ? Array.from(new Set(teamworkPool)) : null,
  };
}

export function sanitizeCollectibleState(raw: unknown): CollectibleConfigState {
  const defaults = createDefaultCollectibleState();
  if (!raw || typeof raw !== 'object') return defaults;
  const data = raw as Partial<CollectibleConfigState>;

  const stars = { ...defaults.stars };
  if (data.stars && typeof data.stars === 'object') {
    for (const id of ALL_COLLECTIBLE_IDS) {
      const val = (data.stars as Record<string, unknown>)[id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        const cap = COLLECTIBLE_DATABASE[id]?.maxStars ?? MAX_COLLECTIBLE_STAR;
        stars[id] = Math.max(0, Math.min(cap, Math.floor(val)));
      }
    }
  }

  const usedInSets = new Set<string>();
  const customSets: CustomSetSlotState[] = CUSTOM_SET_DEFINITIONS.map((def, idx) => {
    const rawSet = Array.isArray(data.customSets) ? data.customSets[idx] : undefined;
    const cols = Array<string>(def.size).fill(COLLECTIBLE_NONE);
    let filled = 0;
    if (rawSet && Array.isArray(rawSet.collectibles)) {
      for (let j = 0; j < def.size && j < rawSet.collectibles.length; j++) {
        const cid = rawSet.collectibles[j];
        if (
          typeof cid === 'string' &&
          cid !== COLLECTIBLE_NONE &&
          cid in COLLECTIBLE_DATABASE &&
          CUSTOM_SET_ELIGIBLE_SET.has(cid) &&
          !usedInSets.has(cid)
        ) {
          cols[j] = cid;
          usedInSets.add(cid);
          filled++;
        }
      }
    }
    const rawLv =
      rawSet && typeof rawSet.level === 'number' && Number.isFinite(rawSet.level)
        ? Math.max(0, Math.min(def.maxLevel, Math.floor(rawSet.level)))
        : 0;
    return {
      level: filled === def.size ? rawLv : 0,
      collectibles: cols,
    };
  });

  return { stars, customSets };
}

export function sanitizeCollectibleOptConfig(raw: unknown): CollectibleOptConfigState {
  const defaults = createDefaultCollectibleOptConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const data = raw as Partial<CollectibleOptConfigState>;
  const clampNum = (v: unknown, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : fb;

  return {
    starsShards: clampNum(data.starsShards, 999999, defaults.starsShards),
    legendChests: clampNum(data.legendChests, 9999, defaults.legendChests),
    deconstructors: clampNum(data.deconstructors, 99, defaults.deconstructors),
    reassignCustomSets:
      typeof data.reassignCustomSets === 'boolean'
        ? data.reassignCustomSets
        : defaults.reassignCustomSets,
    customSetShards: clampNum(data.customSetShards, 9999999, defaults.customSetShards),
    customSetHearts: clampNum(data.customSetHearts, 99999, defaults.customSetHearts),
  };
}

export function migrateDamageCalcStateV3ToV4(
  v3: PersistedDamageCalcStateV3,
): PersistedDamageCalcState {
  const defaults = createInitialDamageCalcState();
  return {
    ...defaults,
    ...v3,
    context: {
      ...DEFAULT_COMBAT_CONTEXT,
      ...v3.context,
      gameMode: 'lme',
      calcMode: v3.context.calcMode === 'multiplier' ? 'multiplier' : 'damage',
    },
    optimization: sanitizeSavedOptimization(v3.optimization),
    survivors: sanitizeSurvivorState(v3.survivors),
    survivorOpt: sanitizeSurvivorOptConfig(v3.survivorOpt),
    collectibles: defaults.collectibles,
    collectibleOpt: defaults.collectibleOpt,
    collapsed: {
      ...defaults.collapsed,
      ...(v3.collapsed ?? {}),
    },
  };
}

export function migrateDamageCalcStateV2ToV3(
  v2: PersistedDamageCalcStateV2,
): PersistedDamageCalcState {
  const defaults = createInitialDamageCalcState();
  return {
    ...defaults,
    ...v2,
    context: {
      ...DEFAULT_COMBAT_CONTEXT,
      ...v2.context,
      gameMode: 'lme',
      calcMode: v2.context.calcMode === 'multiplier' ? 'multiplier' : 'damage',
    },
    optimization: sanitizeSavedOptimization(v2.optimization),
    collapsed: {
      ...defaults.collapsed,
      ...(v2.collapsed ?? {}),
    },
  };
}

export function migrateDamageCalcStateV1ToV2(
  v1: PersistedDamageCalcStateV1,
): PersistedDamageCalcState {
  const defaults = createInitialDamageCalcState();
  return {
    ...defaults,
    loadout: v1.loadout,
    context: {
      ...DEFAULT_COMBAT_CONTEXT,
      ...v1.context,
      gameMode: 'lme',
      calcMode: 'damage',
    },
    optimization: sanitizeSavedOptimization(v1.optimization),
  };
}

function isFiniteInt(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function parseNonNegInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

function isValidSlotState(slot: GearSlotType, raw: unknown): raw is GearSlotState {
  if (!raw || typeof raw !== 'object') return false;
  const item = raw as Partial<GearSlotState>;
  if (item.slot !== slot) return false;
  if (!item.gearId || !DAMAGE_SLOT_OPTIONS[slot].includes(item.gearId)) return false;
  return (
    isFiniteInt(item.e, 0, 5) &&
    isFiniteInt(item.v, 0, 5) &&
    isFiniteInt(item.c, 0, 10) &&
    isFiniteInt(item.x, 0, 13) &&
    isFiniteInt(item.baseAf, 0, 3)
  );
}

export function isValidDamageCalcStateV1(raw: unknown): raw is PersistedDamageCalcStateV1 {
  if (!raw || typeof raw !== 'object') return false;
  const data = raw as Partial<PersistedDamageCalcStateV1>;
  if (!data.loadout || typeof data.loadout !== 'object') return false;
  if (!data.context || typeof data.context !== 'object') return false;

  for (const slot of SIO_SLOT_ORDER) {
    if (!isValidSlotState(slot, data.loadout[slot])) return false;
  }

  const ctx = data.context as Partial<CombatContext>;
  return (
    typeof ctx.atkBase === 'number' &&
    Number.isFinite(ctx.atkBase) &&
    ctx.atkBase >= 0 &&
    typeof ctx.atkFinal === 'number' &&
    Number.isFinite(ctx.atkFinal) &&
    ctx.atkFinal >= 0
  );
}

export function isValidDamageCalcStateV2(raw: unknown): raw is PersistedDamageCalcStateV2 {
  if (!isValidDamageCalcStateV1(raw)) return false;
  const data = raw as Partial<PersistedDamageCalcStateV2>;
  if (!data.techPreset || !TECH_PRESET_KEYS.includes(data.techPreset)) return false;
  if (!data.techPresets || typeof data.techPresets !== 'object') return false;
  for (const key of TECH_PRESET_KEYS) {
    const preset = data.techPresets[key];
    if (!preset || typeof preset !== 'object') return false;
    for (const partId of ALL_TECH_PARTS) {
      if (!preset[partId] || typeof preset[partId] !== 'object') return false;
    }
  }
  if (!data.skills || typeof data.skills !== 'object') return false;
  if (!data.techOpt || typeof data.techOpt !== 'object') return false;
  return true;
}

export function isValidDamageCalcStateV3(raw: unknown): raw is PersistedDamageCalcStateV3 {
  if (!isValidDamageCalcStateV2(raw)) return false;
  const data = raw as Partial<PersistedDamageCalcStateV3>;
  return Boolean(data.survivors && typeof data.survivors === 'object');
}

export function isValidDamageCalcStateV4(raw: unknown): raw is PersistedDamageCalcState {
  if (!isValidDamageCalcStateV3(raw)) return false;
  const data = raw as Partial<PersistedDamageCalcState>;
  return Boolean(data.collectibles && typeof data.collectibles === 'object');
}

export const isValidDamageCalcState = isValidDamageCalcStateV4;

function clampBound(raw: unknown, max: number, fallback: number): number {
  return typeof raw === 'number' && Number.isInteger(raw)
    ? Math.max(0, Math.min(max, raw))
    : fallback;
}

export function sanitizeSavedOptimization(raw: unknown): SavedOptimizationConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const cfg = raw as Partial<SavedOptimizationConfig>;
  if (!cfg.budget || typeof cfg.budget !== 'object') return undefined;
  const relic = cfg.budget.relicCores;
  const transmute = cfg.budget.transmuteCores;
  if (
    !isFiniteInt(relic, 0, MAX_CORE_BUDGET_INPUT) ||
    !isFiniteInt(transmute, 0, MAX_CORE_BUDGET_INPUT)
  ) {
    return undefined;
  }
  const eCores = isFiniteInt(cfg.budget.eCores, 0, MAX_CORE_BUDGET_INPUT)
    ? cfg.budget.eCores
    : undefined;
  const vCores = isFiniteInt(cfg.budget.vCores, 0, MAX_CORE_BUDGET_INPUT)
    ? cfg.budget.vCores
    : undefined;
  const cCores = isFiniteInt(cfg.budget.cCores, 0, MAX_CORE_BUDGET_INPUT)
    ? cfg.budget.cCores
    : undefined;

  const validStates = new Set(['enabled', 'stash', 'disabled']);
  const sanitizedEntries: ItemOptimizeMap = {};
  if (cfg.entries && typeof cfg.entries === 'object') {
    for (const id of ALL_DAMAGE_GEAR_IDS) {
      const entry = (cfg.entries as Record<string, unknown>)[id];
      if (!entry || typeof entry !== 'object') continue;
      const eObj = entry as {
        state?: unknown;
        min?: Record<string, unknown>;
        max?: Record<string, unknown>;
      };
      if (typeof eObj.state !== 'string' || !validStates.has(eObj.state)) continue;
      const gear = WHITELISTED_GEARS[id];
      const maxE = gear.rarity === 'SS' ? 5 : 0;
      const maxV = gear.rarity === 'SS' ? 5 : 0;
      const maxC = gear.rarity === 'SS' && gear.af.c ? 10 : 0;
      const maxX = gear.rarity === 'SS' && gear.af.x ? 13 : 0;
      const maxBase = gear.rarity === 'S' ? 3 : 0;

      const min = {
        e: clampBound(eObj.min?.e, maxE, 0),
        v: clampBound(eObj.min?.v, maxV, 0),
        c: clampBound(eObj.min?.c, maxC, 0),
        x: clampBound(eObj.min?.x, maxX, 0),
        base: clampBound(eObj.min?.base, maxBase, 0),
      };
      const max = {
        e: Math.max(min.e, clampBound(eObj.max?.e, maxE, maxE)),
        v: Math.max(min.v, clampBound(eObj.max?.v, maxV, maxV)),
        c: Math.max(min.c, clampBound(eObj.max?.c, maxC, maxC)),
        x: Math.max(min.x, clampBound(eObj.max?.x, maxX, maxX)),
        base: Math.max(min.base, clampBound(eObj.max?.base, maxBase, maxBase)),
      };

      const rawState = eObj.state as 'enabled' | 'stash' | 'disabled';
      sanitizedEntries[id] = {
        // S 装备无混沌融合，不允许保留 stash 状态
        state: gear.rarity === 'S' && rawState === 'stash' ? 'disabled' : rawState,
        min,
        max,
      };
    }
  }

  return {
    entries: sanitizedEntries,
    budget: {
      relicCores: relic,
      transmuteCores: transmute,
      ...(eCores !== undefined ? { eCores } : {}),
      ...(vCores !== undefined ? { vCores } : {}),
      ...(cCores !== undefined ? { cCores } : {}),
    },
  };
}

export function cloneItemOptimizeMap(source: ItemOptimizeMap): ItemOptimizeMap {
  const next: ItemOptimizeMap = {};
  for (const [id, entry] of Object.entries(source)) {
    if (!entry) continue;
    next[id as WhitelistedGearId] = {
      state: entry.state,
      min: { ...entry.min },
      max: { ...entry.max },
    };
  }
  return next;
}

/**
 * 兼容迁移 danke-web 旧版 `danke_sio_calc_v3`（plans[activePlan] + context）至统一 v2 状态。
 */
export function migrateWebV3LegacyState(raw: unknown): PersistedDamageCalcState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as {
    plans?: Record<string, unknown>;
    activePlan?: string;
    context?: Partial<CombatContext>;
  };
  const planKey = typeof parsed.activePlan === 'string' ? parsed.activePlan : 'A';
  const candidateLoadout = parsed.plans?.[planKey] ?? parsed.plans?.A;
  const candidateContext: CombatContext = {
    ...DEFAULT_COMBAT_CONTEXT,
    ...(parsed.context ?? {}),
  };
  const candidateV1 = {
    loadout: candidateLoadout,
    context: candidateContext,
  };
  if (!isValidDamageCalcStateV1(candidateV1)) {
    return null;
  }
  return migrateDamageCalcStateV1ToV2(candidateV1);
}

/**
 * 跨端统一读取伤害计算器持久化状态，支持 v2 优先、v1 无损迁移及可选 Web v3 兼容迁移。
 */
export function loadDamageCalcState(
  storage: DankeStorageAdapter,
  storageKey: string,
  legacyWebStorageKey?: string,
): PersistedDamageCalcState {
  const defaults = createInitialDamageCalcState();
  const savedV4 = readVersionedStorage<PersistedDamageCalcState | null>(
    storage,
    storageKey,
    DAMAGE_CALC_STORAGE_VERSION,
    null,
    isValidDamageCalcStateV4,
  );
  if (savedV4) {
    return {
      ...savedV4,
      context: {
        ...DEFAULT_COMBAT_CONTEXT,
        ...savedV4.context,
        gameMode:
          savedV4.context.gameMode === 'ee'
            ? 'ee'
            : savedV4.context.gameMode === 'lme2'
              ? 'lme2'
              : 'lme1',
        calcMode: 'damage',
      },
      optimization: sanitizeSavedOptimization(savedV4.optimization),
      survivors: sanitizeSurvivorState(savedV4.survivors),
      survivorOpt: sanitizeSurvivorOptConfig(savedV4.survivorOpt),
      collectibles: sanitizeCollectibleState(savedV4.collectibles),
      collectibleOpt: sanitizeCollectibleOptConfig(savedV4.collectibleOpt),
      pets: sanitizeXenoPetsState(savedV4.pets),
      petOpt: sanitizePetOptConfig(savedV4.petOpt),
      mounts: sanitizeMountsState(savedV4.mounts),
      guild: sanitizeGuildConfig(savedV4.guild),
      inputMode: savedV4.inputMode === 'simple' ? 'simple' : 'normal',
      simplePanel: sanitizeSimplePanel(savedV4.simplePanel, savedV4.loadout),
      collapsed: { ...defaults.collapsed, ...(savedV4.collapsed ?? {}) },
    };
  }

  const savedV3 = readVersionedStorage<PersistedDamageCalcStateV3 | null>(
    storage,
    storageKey,
    3,
    null,
    isValidDamageCalcStateV3,
  );
  if (savedV3) {
    const migrated = migrateDamageCalcStateV3ToV4(savedV3);
    writeVersionedStorage(storage, storageKey, DAMAGE_CALC_STORAGE_VERSION, migrated);
    return migrated;
  }

  const savedV2 = readVersionedStorage<PersistedDamageCalcStateV2 | null>(
    storage,
    storageKey,
    2,
    null,
    isValidDamageCalcStateV2,
  );
  if (savedV2) {
    const migrated = migrateDamageCalcStateV2ToV3(savedV2);
    writeVersionedStorage(storage, storageKey, DAMAGE_CALC_STORAGE_VERSION, migrated);
    return migrated;
  }

  const savedV1 = readVersionedStorage<PersistedDamageCalcStateV1 | null>(
    storage,
    storageKey,
    1,
    null,
    isValidDamageCalcStateV1,
  );
  if (savedV1) {
    const migrated = migrateDamageCalcStateV1ToV2(savedV1);
    writeVersionedStorage(storage, storageKey, DAMAGE_CALC_STORAGE_VERSION, migrated);
    return migrated;
  }

  if (legacyWebStorageKey) {
    const legacyWeb = storage.getJson<unknown>(legacyWebStorageKey);
    const migratedWeb = migrateWebV3LegacyState(legacyWeb);
    if (migratedWeb) {
      writeVersionedStorage(storage, storageKey, DAMAGE_CALC_STORAGE_VERSION, migratedWeb);
      return migratedWeb;
    }
  }

  return defaults;
}

export function saveDamageCalcState(
  storage: DankeStorageAdapter,
  storageKey: string,
  state: PersistedDamageCalcState,
): boolean {
  return writeVersionedStorage(storage, storageKey, DAMAGE_CALC_STORAGE_VERSION, state);
}

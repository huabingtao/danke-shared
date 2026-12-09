/**
 * 《弹壳特攻队》科技配件与局内技能实时求值管线
 * 1:1 复刻 sio-tools.exp0.dev:
 * - mod 753200 (calcResonance)
 * - mod 221514 (calcTechChipAndLegendCost, PASSIVE_LOCK_MAP, 450 谐振解锁例外)
 * - mod 469405 (resolveAvailableActiveSkills, getActiveSkillLimit)
 * - mod 928175 (calcCooldownReduction)
 * - mod 576754 (calcSkills)
 * - mod 102944 / mod 732405 / mod 304166 / mod 148120 (aggregateTechsAndSkills + 双生反面隐式注入)
 */

import type { StatMap } from '../constants/gear-whitelist';
import {
  EE_BOSS_DAMAGE_SCALE,
  PASSIVE_POOL_SIZE,
  SIO_BASE_DAMAGE,
  SIO_PASSIVE_POOLING,
  SKILL_TO_POOL_INDEX,
} from '../constants/sio-database';
import type { StatKey } from '../constants/stat-keys';
import type { StatTracer } from './stat-tracer';
import {
  DEFAULT_MODES,
  MODE_TO_TECH,
  PASSIVE_LOCK_MAP,
  PASSIVE_LOCK_UNLOCK_AT_450,
  PASSIVE_SKILL_STATS,
  RESONANCE_CHIP_STEPS_NORMAL,
  RESONANCE_CHIP_STEPS_TWIN,
  RESONANCE_COST,
  RESONANCE_OVERLOAD_CHIPS_CUMULATED,
  RESONANCE_OVERLOAD_ENERGY,
  RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED,
  SKILL_SENSITIVE_STATS,
  TECH_PART_META,
  getTechModeDatabaseEntry,
  getTechModeRawEntry,
  lookupCumulativeStats,
  type ActiveSkillId,
  type PassiveSkillId,
  type TechMainRarity,
  type TechModeId,
  type TechPartId,
  type TechSlotRarity,
} from '../constants/tech-database';
import {
  RESONANCE_STATS,
  getCumulativeResonanceOverload,
  lookupResonanceDpsStep,
  type ResonanceStatOffset,
} from '../constants/tech-resonance-stats';
import type {
  AccountMetaConfig,
  CollectibleEntryConfig,
  HeroEntryConfig,
  SioCalcMode,
  SioGameMode,
  TechEntryConfig,
} from '../types/account-profile';

export interface OverloadLimitInfo {
  max: number;
  nextRes: number | null;
  nextMax: number | null;
}

export interface TechChipLegendCost {
  chips: number;
  extraLegends: number;
}

export interface CooldownExtraParams {
  mainHero?: string;
  synergy?: boolean;
  teamwork?: AccountMetaConfig['teamwork'] | readonly string[];
  heroes?: Record<string, HeroEntryConfig>;
  evoTree?: Record<string, number>;
  pets?: Record<string, unknown>;
  petSkills?: Record<string, unknown>;
}

export interface TechAggregationInput {
  techs: Record<string, TechEntryConfig>;
  skills: Record<string, boolean>;
  evolvePassives: boolean;
  cooldownReduction: number;
  calcMode: SioCalcMode;
  gameMode: SioGameMode;
  collectibles?: Record<string, CollectibleEntryConfig>;
  upgradedCollectibles?: ReadonlySet<string> | readonly string[];
  eeOmnipower?: string;
  eeSkills?: readonly number[];
  eeBoss?: string;
}

export interface TechAggregationResult {
  globalStats: Partial<Record<StatKey, number>>;
  techCeDamage: Partial<Record<TechModeId, number>>;
  resonanceMultiplier: number;
  passivePools: Float64Array;
  cooldownReduction: number;
}

const OVERLOAD_THRESHOLDS: readonly { energy: number; maxLv: number }[] = (() => {
  const byEnergy = new Map<number, number>();
  for (const [lvStr, energy] of Object.entries(RESONANCE_OVERLOAD_ENERGY)) {
    const lv = Number(lvStr);
    if (Number.isFinite(lv) && Number.isFinite(energy)) {
      byEnergy.set(energy, Math.max(byEnergy.get(energy) ?? 0, lv));
    }
  }
  return Array.from(byEnergy.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([energy, maxLv]) => ({ energy, maxLv }));
})();

const PET_BATTLE_LUST_BONUS: Record<string, number> = {
  Excellent: 0.15,
  Advanced: 0.2,
  Super: 0.3,
};

const PET_GARY_BONUS: Record<string, number> = {
  Excellent: 0.1,
  Advanced: 0.15,
  Super: 0.2,
};

const SYNTHETIC_LINKED_BASE_RULES: readonly {
  twinTech: TechPartId;
  twinMode: TechModeId;
  baseTech: TechPartId;
  requiredSkill: ActiveSkillId;
}[] = [
  {
    twinTech: 'Energy Guidance System',
    twinMode: 'Forcefield Mode',
    baseTech: 'Precision Device',
    requiredSkill: 'Drone',
  },
  {
    twinTech: 'Antimatter Maintainer',
    twinMode: 'Rocket Mode',
    baseTech: 'Antimatter Generator',
    requiredSkill: 'Drill',
  },
  {
    twinTech: 'Antimatter Maintainer',
    twinMode: 'Drill Shot Mode',
    baseTech: 'Hi-Maintainer',
    requiredSkill: 'Rocket',
  },
  {
    twinTech: 'Hi-Gravity Pulser',
    twinMode: 'Brick Mode',
    baseTech: 'Energy Diffuser',
    requiredSkill: 'Molotov',
  },
];

function traceTechStatMap(
  tracer: StatTracer,
  source: Partial<Record<StatKey, number>> | undefined,
  leaf?: string,
): void {
  if (!source) return;
  for (const [k, v] of Object.entries(source)) {
    if (k === 'resonanceMultiplier') continue;
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      tracer.add(k, v, leaf);
    }
  }
}

function traceTechThresholds(
  tracer: StatTracer,
  table: Partial<Record<number, StatMap>> | undefined,
  maxLv: number,
  partitionMode?: 'always' | 'withSkill',
  skillActive?: boolean,
): void {
  if (!table || maxLv <= 0) return;
  const levels = Object.keys(table)
    .map(Number)
    .filter((lv) => Number.isFinite(lv) && lv <= maxLv)
    .sort((a, b) => a - b);
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    const row = table[lv];
    if (!row) continue;
    if (partitionMode) {
      const always: StatMap = {};
      const cond: StatMap = {};
      accumulateSkillPartitioned(always, cond, row);
      traceTechStatMap(tracer, always, String(lv));
      if (skillActive) {
        traceTechStatMap(tracer, cond, String(lv));
      }
    } else {
      traceTechStatMap(tracer, row, String(lv));
    }
  }
}

function accumulateMap<K extends string>(
  target: Partial<Record<K, number>>,
  source: Partial<Record<K, number>> | undefined,
  scale = 1
): void {
  if (!source) return;
  for (const [k, raw] of Object.entries(source)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) continue;
    const val = scale === 1 ? raw : raw * scale;
    if (val !== 0) {
      const key = k as K;
      target[key] = (target[key] ?? 0) + val;
    }
  }
}

export function accumulateSkillPartitioned(
  alwaysOut: StatMap,
  condOut: StatMap,
  source: StatMap | undefined
): void {
  if (!source) return;
  for (const [k, raw] of Object.entries(source)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) continue;
    const key = k as StatKey;
    const dest = SKILL_SENSITIVE_STATS.has(key) ? condOut : alwaysOut;
    dest[key] = (dest[key] ?? 0) + raw;
  }
}

interface CollectibleSetStarsSummary {
  gold: number;
  red: number;
  total: number;
  goldEach: number;
  redEach: number;
}

function summarizeSetStars(
  memberNames: readonly string[],
  collectibles: Record<string, CollectibleEntryConfig> | undefined
): CollectibleSetStarsSummary {
  let gold = 0;
  let red = 0;
  let goldEach = Infinity;
  let redEach = Infinity;

  for (let i = 0; i < memberNames.length; i++) {
    const stars = collectibles?.[memberNames[i]]?.stars ?? 0;
    gold += stars < 5 ? stars : 5;
    red += stars > 5 ? stars - 5 : 0;
    if (stars < goldEach) goldEach = stars;
    const redPart = stars - 5;
    if (redPart < redEach) redEach = redPart;
  }

  if (goldEach === Infinity) goldEach = 0;
  if (redEach === Infinity) redEach = 0;
  return { gold, red, total: gold + red, goldEach, redEach };
}

interface GenericTechSetDef<T> {
  collectibles: readonly string[];
  stars: {
    gold?: Record<number, T>;
    red?: Record<number, T>;
    goldEach?: Record<number, T>;
    redEach?: Record<number, T>;
    total?: Record<number, T>;
  };
}

export function evaluateGenericTechSets<K extends string>(
  sets: Record<string, GenericTechSetDef<Partial<Record<K, number>>>> | undefined,
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
  out: Partial<Record<K, number>>
): void {
  if (!sets) return;
  for (const setDef of Object.values(sets)) {
    if (!setDef) continue;
    const s = summarizeSetStars(setDef.collectibles ?? [], collectibles);
    const { gold, red, total, goldEach, redEach } = setDef.stars;
    if (s.gold >= 10) accumulateMap(out, gold?.[10]);
    if (s.gold >= 15) accumulateMap(out, gold?.[15]);
    if (s.red >= 10) accumulateMap(out, red?.[10]);
    if (s.red >= 15) accumulateMap(out, red?.[15]);
    if (s.gold >= 20) accumulateMap(out, gold?.[20]);
    if (s.red >= 20) accumulateMap(out, red?.[20]);
    if (s.total >= 25) accumulateMap(out, total?.[25]);
    if (s.goldEach >= 3) accumulateMap(out, goldEach?.[3]);
    if (s.redEach >= 3) accumulateMap(out, redEach?.[3]);
  }
}

function toUpgradedSet(
  upgraded?: ReadonlySet<string> | readonly string[]
): ReadonlySet<string> {
  if (!upgraded) return new Set();
  return upgraded instanceof Set ? upgraded : new Set(upgraded);
}

function hasTeamworkHero(
  teamwork: AccountMetaConfig['teamwork'] | readonly string[] | undefined,
  heroName: string
): boolean {
  if (!teamwork) return false;
  if (Array.isArray(teamwork)) {
    return teamwork.includes(heroName);
  }
  return Object.values(teamwork).includes(heroName);
}

/**
 * 计算 3 个助战槽位的原始谐振基础分值总和 (1:1 复刻 mod 753200 calcResonanceParts)
 */
export function calcResonanceParts(slots: readonly TechSlotRarity[] = []): number {
  let total = 0;
  for (let i = 0; i < slots.length; i++) {
    const rarity = slots[i] ?? 'None';
    total += RESONANCE_COST[rarity] ?? 0;
  }
  return total;
}

/**
 * 计算助战槽位与谐振芯片倍率乘积后的谐振能量总值 (1:1 复刻 mod 753200 calcResonance)
 */
export function calcResonance(slots: readonly TechSlotRarity[] = [], mult = 1): number {
  const safeMult = Number.isFinite(mult) ? mult : 1;
  return Math.round(calcResonanceParts(slots) * safeMult);
}

/**
 * 根据当前谐振能量返回过载上限及下一解锁门槛信息 (1:1 复刻 mod 151404 RESONANCE_ENERGY_OVERLOAD)
 */
export function getOverloadLimitInfo(resonance: number): OverloadLimitInfo {
  const safeRes = Number.isFinite(resonance) ? resonance : 0;
  let max = 0;
  let nextRes: number | null = null;
  let nextMax: number | null = null;

  for (let i = 0; i < OVERLOAD_THRESHOLDS.length; i++) {
    const step = OVERLOAD_THRESHOLDS[i];
    if (safeRes >= step.energy) {
      max = step.maxLv;
    } else {
      nextRes = step.energy;
      nextMax = step.maxLv;
      break;
    }
  }

  return { max, nextRes, nextMax };
}

/**
 * 统计当前已出战科技配件占用的谐振芯片总数与额外红0配件数 (1:1 复刻 mod 221514)
 */
export function calcTechChipAndLegendCost(
  techs: Record<string, TechEntryConfig>
): TechChipLegendCost {
  let chips = 0;
  let extraLegends = 0;

  for (const [techId, entry] of Object.entries(techs ?? {})) {
    if (!entry?.deployed) continue;
    const meta = TECH_PART_META[techId as TechPartId];
    if (!meta) continue;

    if (entry.manualAssist !== false && typeof entry.multChips === 'number' && entry.multChips > 0) {
      const steps = meta.isTwinborn ? RESONANCE_CHIP_STEPS_TWIN : RESONANCE_CHIP_STEPS_NORMAL;
      const rawChips = Number.isFinite(entry.multChips) ? entry.multChips : 0;
      let matched = steps[0];
      for (let i = 0; i < steps.length; i++) {
        if (steps[i].chips <= rawChips) {
          matched = steps[i];
        } else {
          break;
        }
      }
      chips += matched.chips;
      if (meta.isTwinborn) {
        extraLegends += matched.extraLegends;
      }
    }

    if (meta.isTwinborn && typeof entry.overload === 'number' && Number.isFinite(entry.overload)) {
      const ovl = Math.max(0, Math.min(18, Math.floor(entry.overload)));
      chips += RESONANCE_OVERLOAD_CHIPS_CUMULATED[ovl] ?? 0;
      extraLegends += RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[ovl] ?? 0;
    }
  }

  return { chips, extraLegends };
}

/**
 * 根据当前出战科技配件解析所有可见/可用的局内主动技能 (1:1 复刻 mod 469405 z)
 */
export function resolveAvailableActiveSkills(
  techs: Record<string, TechEntryConfig>
): ActiveSkillId[] {
  const skills: ActiveSkillId[] = [];

  for (const [techId, entry] of Object.entries(techs ?? {})) {
    if (!entry?.deployed) continue;
    const meta = TECH_PART_META[techId as TechPartId];
    if (!meta) continue;
    const mode = entry.mode && meta.modes.includes(entry.mode) ? entry.mode : DEFAULT_MODES[meta.id];
    if (mode && !skills.includes(mode)) {
      skills.push(mode);
    }
  }

  const pushTwinbornOpposite = (twinId: TechPartId, baseSkill: ActiveSkillId, prefix: string) => {
    if (techs?.[twinId]?.deployed && !skills.some((s) => s.startsWith(prefix))) {
      skills.push(baseSkill);
    }
  };

  pushTwinbornOpposite('Energy Guidance System', 'Drone', 'Drone');
  pushTwinbornOpposite('Antimatter Maintainer', 'Drill', 'Drill');
  pushTwinbornOpposite('Antimatter Maintainer', 'Rocket', 'Rocket');
  pushTwinbornOpposite('Hi-Gravity Pulser', 'Molotov', 'Molotov');

  return skills;
}

/**
 * 计算当前主战与协同特工下的局内主动技能软上限 (1:1 复刻 mod 469405 D)
 */
export function getActiveSkillLimit(
  meta?: Pick<AccountMetaConfig, 'mainHero' | 'teamwork'>,
  heroes?: Record<string, HeroEntryConfig>
): number {
  const mainHero = meta?.mainHero;
  let limit = 5;
  if (mainHero === 'Master Yang' || mainHero === 'Taloxa') {
    limit = 4;
  }
  const hasTaloxa = mainHero === 'Taloxa' || hasTeamworkHero(meta?.teamwork, 'Taloxa');
  if (hasTaloxa && (heroes?.Taloxa?.stars ?? 0) >= 12) {
    limit += 1;
  }
  return limit;
}

/**
 * 计算当前受启用主动技能锁定的被动技能集合（含 450 谐振解锁例外，1:1 复刻 mod 221514）
 */
export function getLockedPassives(
  techs: Record<string, TechEntryConfig>,
  skills: Record<string, boolean>
): ReadonlySet<PassiveSkillId> {
  const available = resolveAvailableActiveSkills(techs);
  const locked = new Set<PassiveSkillId>();

  for (let i = 0; i < available.length; i++) {
    const activeSkill = available[i];
    if (!skills?.[activeSkill]) continue;
    const passive = PASSIVE_LOCK_MAP[activeSkill];
    if (!passive) continue;

    if (PASSIVE_LOCK_UNLOCK_AT_450.has(activeSkill)) {
      const techId = MODE_TO_TECH[activeSkill];
      const resonance = techs?.[techId]?.resonance ?? 0;
      if (resonance >= 450) continue;
    }

    locked.add(passive);
  }

  return locked;
}

/**
 * 计算局内冷却缩减攻击频率倍率 (1:1 复刻 mod 928175；恒 >= 1.0，绝不返回 0)
 */
export function calcCooldownReduction(
  skills: Record<string, boolean>,
  evolvePassives: boolean,
  extra?: CooldownExtraParams
): number {
  let cdScale = 1;
  let petScale = 1;

  if (extra?.evoTree?.Overreaction) {
    cdScale *= 0.95;
  }
  if (skills?.['Energy Cube']) {
    cdScale *= (100 - (evolvePassives ? 48 : 40)) * 0.01;
  }

  const mainHero = extra?.mainHero;
  if (mainHero === 'Worm' || (extra?.synergy && hasTeamworkHero(extra.teamwork, 'Worm'))) {
    const wormStars = extra?.heroes?.Worm?.stars ?? 0;
    const wormCdPct = wormStars >= 12 ? 20 : wormStars >= 10 ? 10 : 0;
    if (wormCdPct > 0) {
      cdScale *= (100 - wormCdPct) * 0.01;
    }
  }

  const pets = extra?.pets as { active?: string; stars?: Record<string, number> } | undefined;
  if (pets?.active === 'Rex') {
    const rexStars = pets.stars?.Rex ?? 0;
    const petSkills = extra?.petSkills as
      | Record<string, { enabled?: boolean; rarity?: string }>
      | undefined;
    const battleLust = petSkills?.['Battle Lust'];
    const battleLustBonus =
      battleLust?.enabled && battleLust.rarity ? (PET_BATTLE_LUST_BONUS[battleLust.rarity] ?? 0) : 0;
    const gary = petSkills?.Gary;
    const garyBonus = gary?.enabled && gary.rarity ? (PET_GARY_BONUS[gary.rarity] ?? 0) : 0;
    const rexNumerator = rexStars >= 7 ? 6.5 : rexStars > 0 ? 3.5 : 0;
    const rexUptime = Math.min(
      rexNumerator / (11 * (1 - battleLustBonus) * (1 - garyBonus)),
      1
    );
    if (rexUptime > 0) {
      petScale = (100 - 5 * rexUptime) * 0.01;
    }
  }

  return 1 / (Math.min(cdScale, 2) * petScale);
}

/**
 * 聚合局内被动技能静态加成 (1:1 复刻 mod 576754，目前包含 HP Bullet -> hpBulletBoost: 50)
 */
export function calcSkills(skills: Record<string, boolean>): StatMap {
  const out: StatMap = {};
  for (const [skillName, enabled] of Object.entries(skills ?? {})) {
    if (!enabled) continue;
    const stats = PASSIVE_SKILL_STATS[skillName as PassiveSkillId];
    if (stats) {
      accumulateMap(out, stats);
    }
  }
  return out;
}

interface ResolvedTechEvaluationItem {
  techId: TechPartId;
  mode: TechModeId;
  rarity: TechMainRarity;
  resonance: number;
  overload: number;
  requiredSkill?: ActiveSkillId;
}

export function collectDeployedTechItems(
  techs: Record<string, TechEntryConfig>
): ResolvedTechEvaluationItem[] {
  const items: ResolvedTechEvaluationItem[] = [];

  for (const [rawTechId, entry] of Object.entries(techs ?? {})) {
    if (!entry?.deployed) continue;
    const techId = rawTechId as TechPartId;
    const meta = TECH_PART_META[techId];
    if (!meta) continue;
    const mode = entry.mode && meta.modes.includes(entry.mode) ? entry.mode : DEFAULT_MODES[techId];
    const rarity: TechMainRarity = entry.rarity === 'Eternal' ? 'Eternal' : 'Legend';
    const resonance = Number.isFinite(entry.resonance) ? Math.max(0, entry.resonance!) : 0;
    const overload = meta.isTwinborn && Number.isFinite(entry.overload)
      ? Math.max(0, Math.min(18, Math.floor(entry.overload!)))
      : 0;

    items.push({ techId, mode, rarity, resonance, overload });
  }

  for (const rule of SYNTHETIC_LINKED_BASE_RULES) {
    const parent = techs?.[rule.twinTech];
    if (!parent?.deployed) continue;
    const parentMode = parent.mode ?? DEFAULT_MODES[rule.twinTech];
    if (parentMode !== rule.twinMode) continue;
    const rarity: TechMainRarity = parent.rarity === 'Eternal' ? 'Eternal' : 'Legend';
    items.push({
      techId: rule.baseTech,
      mode: DEFAULT_MODES[rule.baseTech],
      rarity,
      resonance: 0,
      overload: 0,
      requiredSkill: rule.requiredSkill,
    });
  }

  return items;
}

/**
 * 完整聚合已出战科技配件与局内技能的全局属性、各技能直伤及被动池乘区 (1:1 复刻 mod 102944 + mod 732405)
 */
export function aggregateTechsAndSkills(
  params: TechAggregationInput,
  tracer?: StatTracer,
): TechAggregationResult {
  const {
    techs,
    skills,
    evolvePassives,
    cooldownReduction,
    calcMode,
    gameMode,
    collectibles,
    upgradedCollectibles,
    eeOmnipower,
    eeSkills,
    eeBoss,
  } = params;

  const upgradedSet = toUpgradedSet(upgradedCollectibles);
  const passiveFactorInput = evolvePassives ? 0.6 : 0.5;
  const ebOn = Boolean(skills?.['Exo Bracer']);
  const atOn = Boolean(skills?.['Ammo Thruster']);
  const hfOn = Boolean(skills?.['HE Fuel']);
  const hasCd = Boolean(cooldownReduction);

  const passivePools = new Float64Array(PASSIVE_POOL_SIZE).fill(1);
  const ssPool = SKILL_TO_POOL_INDEX.ssWeapon;
  if (ssPool) {
    passivePools[ssPool['Exo Bracer']] =
      SIO_PASSIVE_POOLING['Exo Bracer']?.ssWeapon?.(passiveFactorInput) ?? 1;
    passivePools[ssPool['Ammo Thruster']] =
      SIO_PASSIVE_POOLING['Ammo Thruster']?.ssWeapon?.(passiveFactorInput) ?? 1;
    passivePools[ssPool['HE Fuel']] =
      SIO_PASSIVE_POOLING['HE Fuel']?.ssWeapon?.(passiveFactorInput) ?? 1;
    passivePools[ssPool['Energy Cube']] =
      SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon?.(cooldownReduction) ?? 1;
  }

  const globalStats: Partial<Record<StatKey, number>> = {};
  const techCeDamage: Partial<Record<TechModeId, number>> = {};
  let resonanceMultiplier = 0;

  const eeBossScaleMap =
    gameMode === 'ee' ? EE_BOSS_DAMAGE_SCALE[eeBoss ?? 'normal'] : undefined;
  const eeOmnipowerActive =
    gameMode === 'ee' && eeSkills?.[1] !== -1 && Boolean(eeOmnipower);

  const items = collectDeployedTechItems(techs);
  if (tracer) tracer.enter('techs');

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.requiredSkill && !skills?.[item.requiredSkill]) continue;

    const skillActive = Boolean(skills?.[item.mode]);
    const dbEntry = getTechModeDatabaseEntry(item.techId, item.mode);

    if (dbEntry) {
      const colSetRaw: StatMap = {};
      if (dbEntry.collectibles) {
        for (const [colName, colDef] of Object.entries(dbEntry.collectibles)) {
          const stars = collectibles?.[colName]?.stars ?? 0;
          const colStats = lookupCumulativeStats(colDef.stars, stars);
          accumulateMap(colSetRaw, colStats, upgradedSet.has(colName) ? 1.33 : 1);
        }
      }
      evaluateGenericTechSets(dbEntry.sets, collectibles, colSetRaw);

      const colSetSplitAlways: StatMap = {};
      const colSetSplitCond: StatMap = {};
      accumulateSkillPartitioned(colSetSplitAlways, colSetSplitCond, colSetRaw);

      const ovlStats = lookupCumulativeStats(dbEntry.overload, item.overload);
      const ovlAlways: StatMap = {};
      const ovlCond: StatMap = {};
      accumulateSkillPartitioned(ovlAlways, ovlCond, ovlStats);

      accumulateMap(globalStats, dbEntry.rarity[item.rarity]);
      accumulateMap(globalStats, colSetSplitAlways);
      accumulateMap(globalStats, ovlAlways);
      accumulateMap(globalStats, lookupCumulativeStats(dbEntry.resonance, item.resonance));

      if (skillActive) {
        accumulateMap(globalStats, dbEntry.deployedRarity[item.rarity]);
        accumulateMap(globalStats, colSetSplitCond);
        accumulateMap(globalStats, ovlCond);
        accumulateMap(globalStats, lookupCumulativeStats(dbEntry.deployedResonance, item.resonance));
      }

      if (tracer) {
        const rawEntry = getTechModeRawEntry(item.techId, item.mode);
        const itemMeta = {
          techId: item.techId,
          mode: item.mode,
          rarity: item.rarity,
          resonance: item.resonance,
          overload: item.overload,
        };

        tracer.enter('rarity', itemMeta);
        traceTechStatMap(tracer, dbEntry.rarity[item.rarity]);
        if (skillActive) traceTechStatMap(tracer, dbEntry.deployedRarity[item.rarity]);
        tracer.leave();

        tracer.enter('resonance', itemMeta);
        traceTechThresholds(tracer, rawEntry?.resonance, item.resonance);
        if (skillActive) traceTechThresholds(tracer, rawEntry?.deployedResonance, item.resonance);
        tracer.leave();

        if (item.overload > 0 && rawEntry?.overload) {
          tracer.enter('overload', itemMeta);
          traceTechThresholds(tracer, rawEntry.overload, item.overload, 'withSkill', skillActive);
          tracer.leave();
        }

        if (dbEntry.collectibles) {
          for (const [colName, colDef] of Object.entries(dbEntry.collectibles)) {
            const stars = collectibles?.[colName]?.stars ?? 0;
            if (stars <= 0) continue;
            const colStats = lookupCumulativeStats(colDef.stars, stars);
            const scaledRaw: StatMap = {};
            accumulateMap(scaledRaw, colStats, upgradedSet.has(colName) ? 1.33 : 1);
            const alwaysCol: StatMap = {};
            const condCol: StatMap = {};
            accumulateSkillPartitioned(alwaysCol, condCol, scaledRaw);
            tracer.enter('colItem', { ...itemMeta, colName });
            traceTechStatMap(tracer, alwaysCol);
            if (skillActive) traceTechStatMap(tracer, condCol);
            tracer.leave();
          }
        }

        if (dbEntry.sets) {
          for (const [setId, setDef] of Object.entries(dbEntry.sets)) {
            if (!setDef) continue;
            const setRaw: StatMap = {};
            evaluateGenericTechSets({ [setId]: setDef }, collectibles, setRaw);
            const alwaysSet: StatMap = {};
            const condSet: StatMap = {};
            accumulateSkillPartitioned(alwaysSet, condSet, setRaw);
            tracer.enter('colSet', { ...itemMeta, setId });
            traceTechStatMap(tracer, alwaysSet);
            if (skillActive) traceTechStatMap(tracer, condSet);
            tracer.leave();
          }
        }
      }
    }

    const resStats = RESONANCE_STATS[item.mode];
    if (resStats && skillActive) {
      const resAddon: ResonanceStatOffset = {};
      if (resStats.collectibles) {
        for (const [colName, colDef] of Object.entries(resStats.collectibles)) {
          const stars = collectibles?.[colName]?.stars ?? 0;
          const stepOffset = lookupResonanceDpsStep(colDef.stars, stars);
          accumulateMap(resAddon, stepOffset, upgradedSet.has(colName) ? 1.33 : 1);
        }
      }
      evaluateGenericTechSets(resStats.sets, collectibles, resAddon);

      const ovlOffset = getCumulativeResonanceOverload(item.mode, item.overload);
      const h1 = (resAddon.h1 ?? 0) + ovlOffset.h1 + 1;
      const h2 = (resAddon.h2 ?? 0) + ovlOffset.h2 + 1;
      const h3 = (resAddon.h3 ?? 0) + ovlOffset.h3 + 1;
      const h4 = (resAddon.h4 ?? 0) + ovlOffset.h4 + 1;
      const h5 = (resAddon.h5 ?? 0) + ovlOffset.h5 + 1;

      let prefix = 1 + (resAddon.mult ?? 0) + ovlOffset.mult;
      if (resStats.modeKind === 1) prefix *= h1 * h2;
      else if (resStats.modeKind === 2) prefix *= h1;
      prefix *= resStats.rarity[item.rarity] ?? 1;

      const getter = lookupResonanceDpsStep(resStats.resonance, item.resonance) ?? 1;
      const poolIdx = SKILL_TO_POOL_INDEX[item.mode];
      let pEb = 1;
      let pAt = 1;
      let pHf = 1;
      let pEc = 1;

      if (poolIdx) {
        if (ebOn) {
          pEb = SIO_PASSIVE_POOLING['Exo Bracer']?.[item.mode]?.(passiveFactorInput) ?? 1;
          passivePools[poolIdx['Exo Bracer']] = pEb;
        }
        if (atOn) {
          pAt = SIO_PASSIVE_POOLING['Ammo Thruster']?.[item.mode]?.(passiveFactorInput) ?? 1;
          passivePools[poolIdx['Ammo Thruster']] = pAt;
        }
        if (hfOn) {
          pHf = SIO_PASSIVE_POOLING['HE Fuel']?.[item.mode]?.(passiveFactorInput) ?? 1;
          passivePools[poolIdx['HE Fuel']] = pHf;
        }
        if (hasCd) {
          pEc = SIO_PASSIVE_POOLING['Energy Cube']?.[item.mode]?.(cooldownReduction) ?? 1;
          passivePools[poolIdx['Energy Cube']] = pEc;
        }
      }

      const isEternal = item.rarity === 'Eternal' ? 1 : 0;
      let dmg =
        prefix *
        (typeof getter === 'function'
          ? getter(passivePools, isEternal, h1, h2, h3, h4, h5)
          : getter);

      if (poolIdx) {
        if (ebOn && pEb !== 1 && passivePools[poolIdx['Exo Bracer']] === pEb) dmg *= pEb;
        if (atOn && pAt !== 1 && passivePools[poolIdx['Ammo Thruster']] === pAt) dmg *= pAt;
        if (hfOn && pHf !== 1 && passivePools[poolIdx['HE Fuel']] === pHf) dmg *= pHf;
        if (hasCd && pEc !== 1 && passivePools[poolIdx['Energy Cube']] === pEc) dmg *= pEc;
      }

      const baseScale = SIO_BASE_DAMAGE[item.mode] ?? 1;
      const bossScale = eeBossScaleMap?.[item.mode];
      dmg *= bossScale === undefined ? baseScale : baseScale * bossScale;

      if (eeOmnipowerActive && eeOmnipower && item.mode.includes(eeOmnipower)) {
        dmg *= 1.5;
      }

      techCeDamage[item.mode] = dmg;
      resonanceMultiplier += dmg;
    }
  }

  if (tracer) tracer.leave();

  if (calcMode === 'damage' && resonanceMultiplier !== 0) {
    globalStats.resonanceMultiplier = (globalStats.resonanceMultiplier ?? 0) + resonanceMultiplier;
  }

  return {
    globalStats,
    techCeDamage,
    resonanceMultiplier,
    passivePools,
    cooldownReduction,
  };
}

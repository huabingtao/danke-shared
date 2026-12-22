/**
 * 《弹壳特攻队》sio-tools 玩家配置串 1:1 解码与映射器
 * 完整复刻 sio-tools mod 30094 (`restore`) + mod 521170 (`json-url("lzma")`)，支持：
 * 1. SIO 网站复制出的压缩配置串（safe64 + LZMA1 + msgpack + minify v5）
 * 2. 未压缩的 SIO 精简 JSON（含 `_V: 5`）
 * 3. 已展开的 SIO 标准 JSON 对象（含 `meta`/`items`/`techs`/`heroes`/`collectibles`/`customSets`）
 */

import {
  ALL_COLLECTIBLE_IDS,
  COLLECTIBLE_DATABASE,
  LIMITED_COLLECTIBLE_IDS,
  type CollectibleId,
} from '../constants/collectible-database';
import { CUSTOM_SET_DEFINITIONS } from '../constants/collectible-sets';
import {
  CLAN_LEVEL_MAX,
  CLAN_LEVEL_MIN,
  sanitizeGuildConfig,
} from '../constants/guild-database';
import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  type GearSlotType,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import {
  ALL_HERO_IDS,
  HERO_DATABASE,
  MATRIX_CORES_COUNT_CUMULATED,
  type SurvivorHeroId,
} from '../constants/hero-database';
import {
  ALL_TECH_PARTS,
  RESONANCE_CHIP_STEPS_NORMAL,
  RESONANCE_CHIP_STEPS_TWIN,
  TECH_PART_META,
  type TechMainRarity,
  type TechModeId,
  type TechPartId,
  type TechSlotRarity,
} from '../constants/tech-database';
import { COLLECTIBLE_NONE } from '../engine/collectible-eval';
import { aggregateSurvivors } from '../engine/hero-eval';
import {
  calcXenoPetAwakeningBonuses,
  createEmptySkillTuple,
  sanitizeXenoPetsState,
  type XenoPetSlotConfig,
  type XenoSkillTuple,
} from '../engine/pet-eval';
import { calcTechChipAndLegendCost } from '../engine/tech-eval';
import {
  XENO_ASSIST_SLOT_COUNT,
  XENO_PET_IDS,
  isXenoPetId,
  isXenoSkillId,
  type XenoPetId,
} from '../constants/pet-database';
import {
  ALL_MOUNT_IDS,
  MAX_MOUNT_STAR,
  MOUNT_PART_STAT_KEYS,
  MOUNT_SIO_MODEL_VERSION,
  isMountId,
  type MountId,
  type MountPartStatKey,
} from '../constants/mount-database';
import {
  createEmptyMountVehicleState,
  createEmptyMountsState,
  sanitizeMountsState,
  type MountsConfigState,
  type SioMountsSnapshot,
} from '../engine/mount-eval';
import type { GearSlotState, LoadoutMap } from '../engine/multiplier';
import type { CustomSetSlotState } from '../optimizer/custom-sets-optimizer';
import {
  sanitizeCollectibleState,
  sanitizeSurvivorState,
  type PersistedDamageCalcState,
} from '../state/schema';
import { createEmptyAccountProfile, type TechEntryConfig } from '../types/account-profile';
import { decodeSioJsonUrlLzma, encodeSioJsonUrlLzma } from './sio-lzma-decoder';

// ==================== SIO mod 30094 精确键表与顺序字典 ====================

const SIO_B74_ALPHABET =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@£$%^&*()_+=';
const SIO_B74_LEN = SIO_B74_ALPHABET.length;

function decodeSioShortKeyIndex(key: string): number {
  if (!key) return -1;
  let val = 0;
  for (let i = 0; i < key.length; i++) {
    const idx = SIO_B74_ALPHABET.indexOf(key[i]);
    if (idx === -1) return -1;
    val = val * SIO_B74_LEN + idx;
  }
  return val;
}

const SIO_KEY_DICT: readonly string[] = [
  'meta', 'synergy', 'mainHero', 'harmonyL', 'harmonyR', 'teamwork', 'synergyLevel',
  'heroes', 'collectibles', 'items', 'evoTree', 'petSkills', 'techs', 'customSets',
  'pet', 'skills', 'level', 'stars', 'enabled', 'name', 'v', 'c', 'e', 'base',
  'deployed', 'mode', 'resonance', 'rarity', 'rarities', 'atk', 'settings', 'revives',
  'berserk', 'instakill', 'gameMode', 'lmeTestaments', 'eeSkills', 'numberFormat',
  'ceSSWeapon', 'ceSkills', 'calcMode', 'value', 'Capy', 'Crucker', 'Puffo', 'ceXeno',
  'chips', 'inputs', 'modes', 'techsOptimizer', 'itemsOptimizer', 'targetCores',
  'advanced', 'limitE', 'limitV', 'limitC', 'limitMinCores', 'minCores', 'entries',
  'state', 'min', 'max', 'heroesOptimizer', 'targetShards', 'mainHeroes', 'atkFinal',
  'maxGear', 'atkEquipPercent', 'turf', 'designs', 'atkBase', 'expanded', 'parts',
  'skillsMap', 'synergyLimit', 'eeOmnipower', 'clanLevel', 'atkHeroPercent', 'mult',
  'supportParts', 'experimentalFeatures', 'x', 'transmuteEffect', 'pets', 'active',
  'auto', 'transmuteCores', 'support', 'skill', 'transmuteCondition', 'lme1Damage',
  'limitMinTransmuteCores', 'minTransmuteCores', 'transmuteExchange', 'transmuteBuy',
  'transmuteSell', 'minResonance', 'maxResonance', 'minOverload', 'maxOverload',
  'overload', 'multithread', 'computePool', 'strategy', 'speedMode', 'reservedLegends',
  'fodder', 'overloadable', 'limit', 'modeEntries', 'mounts', 'stats', 'lines', 'data',
  'petsCoresOptimizer', 'skillDamage', 'critDamage', 'shieldDamage', 'weakened',
  'poisoned', 'chilled', 'laceration', 'damageBoss', 'elixirs', 'fillEmpties',
  'petsSkillsOptimizer', 'shards', 'deconstructors', 'collectiblesStarsOptimizer',
  'lmeStatsOverrides', 'reassignCustomSets', 'hearts', 'customSetsOptimizer',
  'critRate', 'vulnerability', 'xenoResDamage', 'fillNewSlots', 'chestsOptimizer',
  'chests', 'axes', 'baselines', 'petsCores', 'itemsXeno', 'xtCap', 'kind',
  'collectibleChests', 'collectibleAxes', 'ownedCollectibleChests',
  'collectiblesStars', 'eeBoss', 'maxUpgraded', 'forced', 'forcedSlot', 'spShards',
  'forms', 'autoMinMatrixCores', 'matrixLevel', 'matrixCores', 'minMatrixCores',
];

const SIO_BOOL_KEYS = new Set([
  'enabled', 'synergy', 'deployed', 'supportParts', 'auto', 'fillEmpties', 'autoMinMatrixCores',
]);

const SIO_ARRAY_MAP_KEYS = new Set([
  'heroes', 'techs', 'collectibles', 'petSkills', 'evoTree', 'skills', 'items',
  'ceSkills', 'customSets', 'inputs', 'entries', 'modeEntries', 'mainHeroes',
  'skillsMap', 'stars', 'data', 'lmeStatsOverrides',
]);

const SIO_ITEM_TYPES: readonly string[] = ['Weapon', 'Armor', 'Necklace', 'Belt', 'Gloves', 'Boots'];

const SIO_TECH_RARITIES: readonly string[] = [
  'Eternal', 'Legend4', 'Legend3', 'Legend2', 'Legend1', 'Legend',
  'Epic3', 'Epic2', 'Epic1', 'Epic', 'None',
];

const SIO_HEROES_ORDER: readonly string[] = [
  'Common', 'Tsukuyomi', 'Catnips', 'Worm', 'King', 'Wesson', 'Yelena',
  'Master Yang', 'Metalia', 'Joey', 'Taloxa', 'Raphael', 'April', 'Donatello',
  'Splinter', 'Leonardo', 'Michelangelo', 'Squidward', 'Spongebob', 'Sandy',
  'Patrick', 'Venato', 'Nezha', 'Vulcan', 'Elaine', 'Loki',
];

const SIO_ITEMS_ORDER: readonly string[] = [
  'Twin Lance', 'Evervoid Armor', 'Eternal Suit', 'Judgment Necklace',
  'Voidwaker Emblem', 'Stardust Sash', 'Twisting Belt', 'Moonscar Bracer',
  'Voidwaker Handguards', 'Glacial Warboots', 'Voidwaker Treads',
];

const SIO_TECHS_ORDER: readonly string[] = [
  'Energy Guidance System', 'Antimatter Maintainer', 'Quantum Nanobot',
  'Phase Driver', 'Exo-radicator', 'Energy Diffuser', 'Hi-Maintainer',
  'Precision Device', 'Antimatter Generator', 'Hi-Gravity Pulser',
];

const SIO_TECH_MODES_MAP: Record<string, readonly string[]> = {
  'Energy Guidance System': ['Drone Mode', 'Forcefield Mode'],
  'Antimatter Maintainer': ['Drill Shot Mode', 'Rocket Mode'],
  'Quantum Nanobot': ['Soccer Mode', 'Durian Mode'],
  'Phase Driver': ['Lightning Mode', 'Boomerang Mode'],
  'Exo-radicator': ['Guardian Mode', 'Laser Mode'],
  'Energy Diffuser': ['Molotov'],
  'Hi-Maintainer': ['Rocket'],
  'Precision Device': ['Drone'],
  'Antimatter Generator': ['Drill'],
  'Hi-Gravity Pulser': ['Brick Mode', 'Molotov Mode'],
};

const SIO_PASSIVE_SKILLS: readonly string[] = [
  'Energy Cube', 'HP Bullet', 'Exo Bracer', 'Ammo Thruster', 'HE Fuel',
];

const SIO_ALL_TECH_MODES: readonly string[] = SIO_TECHS_ORDER.flatMap(
  (t) => SIO_TECH_MODES_MAP[t] ?? [],
);

const SIO_SKILLS_ORDER: readonly string[] = [...SIO_PASSIVE_SKILLS, ...SIO_ALL_TECH_MODES];

/** 1:1 对齐 SIO mod 241963 `COLLECTIBLE` 键顺序（125 项） */
const SIO_COLLECTIBLES_ORDER: readonly string[] = [
  'Human Genome Mapping', 'Book of Ancient Wisdom', 'Immortal Lucky Coin',
  'Instellar Transition Matrix Design', 'Angelic Tear Crystal', "Unicorn's Horn",
  'Otherworld Key', 'Starcore Diamond', 'High-Lat Energy Cube', 'Void Bloom',
  'Eye of True Vision', 'Life Hourglass', 'Nano-Mimetic Mask', 'Dice of Destiny',
  'Dimension Foil', 'Mental Sync Helm', 'Atomic Mech', 'Time Essence Bottle',
  'Dragon Tooth', 'Hyper Neuron', 'Cyber Totem', 'Clone Mirror', 'Dreamscape Puzzle',
  'Gene Splicer', 'Memory Editor', 'Temporal Rewinder', 'Spatial Rewinder',
  'Holodream Fluid', 'Golden Cutlery', 'Old Medical Book', "Savior's Memento",
  'Safehouse Map', 'Event 1', 'Lucky Charm', "Scientific Luminary's Journal",
  'Super Circuit Board', 'Mystical Halo', 'Event 2', 'Event 3', 'Tablet of Epics',
  'Primordial War Drum', 'Flaming Plume', 'Astral Dewdrop', 'Event 4', 'Event 5',
  'Event 6', 'Event 7', 'Event 8', 'Event 9', 'Nuclear Battery', 'Plasma Sword',
  'Golden Horn', 'Elemental Ring', 'Event 10', 'Event 11', 'Event 12', 'Event 13',
  'Event 14', 'Event 15', 'Event 16', 'Anti-Gravity Device', 'Event 17',
  'Hydraulic Flipper', 'Superhuman Pill', 'Comms Conch', 'Event 18', 'Event 19',
  'Event 20', 'Event 21', 'Event 22', 'Mini Dyson Sphere', 'Micro Artificial Sun',
  'Klein Bottle', 'Antiparticle Gourd', 'Event 23', 'Event 24', 'Event 25',
  'Event 26', 'Event 27', 'Wildfire Furnace', 'Infinity Score', 'Cosmic Compass',
  'Wormhole Detector', 'Event 28', 'Event 29', 'Event 30', 'Shuttle Capsule',
  'Neurochip', 'Star-Rail Passenger Card', 'Portable Mech Case', 'Event 31',
  'Event 32', 'Event 33', 'Event 34', 'Timeline Cube', 'Omni-Symbiote',
  "Prophet's Tarot", 'Dark Matter Construct', 'Geocore Orb', 'Aquacore Orb',
  'Pyrocore Orb', 'Aerocore Orb', 'Event 35', 'Event 36', 'Event 37', 'Event 38',
  'Event 39', 'Aquarius Starlight', 'Pisces Starlight', 'Aries Starlight',
  'Taurus Starlight', 'Gemini Starlight', 'Cancer Starlight', 'Leo Starlight',
  'Virgo Starlight', 'Event 40', 'Event 41', 'Event 42', 'Excellent',
  'Gravity Singularity', 'Ultimate Infinite Source', 'Event 43', 'Event 44',
];

/** 1:1 对齐 SIO `COLLECTIBLES_BY_INDEX`（基于 DATABASE.collectibles 原始顺序剔除至宝与 Event 43/44 后置于末尾，供 customSets 索引映射） */
const SIO_COLLECTIBLES_BY_INDEX: readonly string[] = [
  'Human Genome Mapping', 'Book of Ancient Wisdom', 'Immortal Lucky Coin',
  'Instellar Transition Matrix Design', 'Angelic Tear Crystal', "Unicorn's Horn",
  'Otherworld Key', 'Starcore Diamond', 'High-Lat Energy Cube', 'Void Bloom',
  'Eye of True Vision', 'Life Hourglass', 'Nano-Mimetic Mask', 'Dice of Destiny',
  'Dimension Foil', 'Mental Sync Helm', 'Atomic Mech', 'Time Essence Bottle',
  'Dragon Tooth', 'Hyper Neuron', 'Cyber Totem', 'Clone Mirror', 'Dreamscape Puzzle',
  'Gene Splicer', 'Memory Editor', 'Temporal Rewinder', 'Spatial Rewinder',
  'Holodream Fluid', 'Dark Matter Construct', 'Timeline Cube', 'Omni-Symbiote',
  "Prophet's Tarot", 'Aquarius Starlight', 'Pisces Starlight', 'Aries Starlight',
  'Taurus Starlight', 'Golden Cutlery', 'Old Medical Book', "Savior's Memento",
  'Safehouse Map', 'Event 1', 'Lucky Charm', "Scientific Luminary's Journal",
  'Super Circuit Board', 'Mystical Halo', 'Event 2', 'Event 3', 'Tablet of Epics',
  'Primordial War Drum', 'Flaming Plume', 'Astral Dewdrop', 'Event 4', 'Event 5',
  'Event 6', 'Event 7', 'Event 8', 'Event 9', 'Nuclear Battery', 'Plasma Sword',
  'Golden Horn', 'Elemental Ring', 'Event 10', 'Event 11', 'Event 12', 'Event 13',
  'Event 14', 'Event 15', 'Event 16', 'Anti-Gravity Device', 'Event 17',
  'Hydraulic Flipper', 'Superhuman Pill', 'Comms Conch', 'Event 18', 'Event 19',
  'Event 20', 'Event 21', 'Event 22', 'Mini Dyson Sphere', 'Micro Artificial Sun',
  'Klein Bottle', 'Antiparticle Gourd', 'Event 23', 'Event 24', 'Event 25',
  'Event 26', 'Event 27', 'Wildfire Furnace', 'Infinity Score', 'Cosmic Compass',
  'Wormhole Detector', 'Event 28', 'Event 29', 'Event 30', 'Event 31',
  'Shuttle Capsule', 'Neurochip', 'Star-Rail Passenger Card', 'Portable Mech Case',
  'Event 32', 'Event 33', 'Event 34', 'Event 35', 'Geocore Orb', 'Aquacore Orb',
  'Pyrocore Orb', 'Aerocore Orb', 'Event 36', 'Event 37', 'Event 38', 'Event 39',
  'Event 40', 'Event 41', 'Gemini Starlight', 'Cancer Starlight', 'Leo Starlight',
  'Virgo Starlight', 'Event 42', 'Excellent', 'Gravity Singularity',
  'Ultimate Infinite Source', 'Event 43', 'Event 44',
];

/** 1:1 对齐 SIO `PET_SKILLS_NAMES`（含 Sync Rate 位于索引 5） */
const SIO_PET_SKILLS_NAMES: readonly string[] = [
  'Motivation', 'Inspiration', 'Encouragement', 'Battle Lust', 'Gary',
  'Sync Rate', 'Resonance Chance', 'Resonance Damage', 'Shield Damage',
  'Dmg to Poisoned', 'Dmg to Weakened', 'Dmg to Chilled', 'Atk Percent',
];

/** 1:1 对齐 SIO mod 92934 `STAT_KEYS`（供 pets.support[i].skill 数值索引还原） */
const SIO_STAT_KEYS: readonly string[] = [
  'critRate', 'critDamage', 'skillDamage', 'vulnerability', 'shieldDamage',
  'shieldDamageUptime', 'poisoned', 'poisonedUptime', 'metaliaPoisoned', 'weakened',
  'weakenedUptime', 'chilled', 'chilledUptime', 'metaliaChilled', 'exposedDamage',
  'clarity', 'eternalMultiplier', 'glacialBloodline', 'laceration', 'lacerationUptime',
  'cooldownReduction', 'joeyWeakSpot', 'flashriftRip', 'flashriftRipFinal',
  'flashriftRipEfficiency', 'ssGlovesLaser', 'taloxaMaxSync', 'taloxaSyncLoss',
  'taloxaOverloadEff', 'taloxaOverload', 'taloxaBeam', 'eternalSuitBoost',
  'voidNeckBoost', 'voidNeckBoostUptime', 'voidGlovesInstakill', 'voidBootsBoost',
  'chaosBeltBoost', 'minEnergyFlux', 'maxEnergyFlux', 'hpBulletBoost', 'damageDealt',
  'damageTransmute', 'damageBoss', 'harmonyCommon', 'harmonyKing', 'harmonyYang',
  'harmonyMetalia', 'harmonyJoey', 'harmonyTaloxa', 'ssMiscPath',
  'resonanceMultiplier', 'xenoDamage', 'xenoSyncRate', 'xenoResChance',
  'xenoResDamage', 'xenoResMultiplier', 'xenoResDuration', 'damageFactor',
  'atkEquip', 'atkEquipPercent', 'atkPercent', 'atkFinal', 'atkHero',
  'atkHeroPercent', 'xenoSkillDamage', 'lme1Damage', 'adrenaline', 'crimsonBat',
  'mountDamage', 'divineFire', 'divineFireUptime', 'elaineXenoResDamage', 'wolfclaw',
  'emberUptime', 'elainePetDamage', 'emberRamp', 'bestialForm', 'matrixDamage',
];

const SIO_PETS_ORDER: readonly string[] = [
  'Rex', 'Croaky', 'Capy', 'Crucker', 'Puffo', 'King Blizzblast',
  'Nutjob', 'Gourmeow', 'Umbral Soul',
];

const SIO_MOUNTS_ORDER: readonly string[] = [
  'Doomsteed', 'Tech Hoverboard', 'Electric Scooter',
  'Netherflame Stalker', 'Ruinous Warskitter',
];

const SIO_EVOTREE_ORDER: readonly string[] = [
  'Expose Weakness', 'Viva la Materia', 'Overreaction', 'Watchmaker',
];

function pathAt(path: readonly (string | number)[], negIdx: number): string | number | undefined {
  return path[path.length + negIdx];
}

function getArrayLookupForKey(
  key: string | number | undefined,
  path: readonly (string | number)[],
): readonly string[] | null {
  switch (key) {
    case 'heroes':
      return SIO_HEROES_ORDER;
    case 'techs':
      return SIO_TECHS_ORDER;
    case 'collectibles':
      if (path.includes('customSets')) return null;
      return SIO_COLLECTIBLES_ORDER;
    case 'petSkills':
      return SIO_PET_SKILLS_NAMES;
    case 'evoTree':
      return SIO_EVOTREE_ORDER;
    case 'skills':
      return SIO_SKILLS_ORDER;
    case 'items':
      return SIO_ITEM_TYPES;
    case 'inputs':
      return SIO_TECH_RARITIES;
    case 'modeEntries':
    case 'ceSkills':
      return SIO_ALL_TECH_MODES;
    case 'stars':
      return path.includes('pets') ? SIO_PETS_ORDER : null;
    case 'data':
      return path.includes('mounts') ? SIO_MOUNTS_ORDER : null;
    default:
      return null;
  }
}

export class SioImportError extends Error {
  constructor(
    message: string,
    public readonly code: 'INVALID_FORMAT' | 'OUTDATED_EXPORT' | 'DECODE_FAILED',
  ) {
    super(message);
    this.name = 'SioImportError';
  }
}

/**
 * 1:1 复刻 SIO mod 30094 `restore()`：将压缩后的短键/数组对象还原为完整 SIO 配置对象
 */
export function restoreSioMinifiedObject(
  input: unknown,
  path: (string | number)[] = [],
  allowOutdated = false,
): unknown {
  if (
    path.length === 0 &&
    input &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    '_V' in input
  ) {
    const ver = (input as { _V?: unknown })._V;
    if (!allowOutdated && ver !== 5) {
      throw new SioImportError(
        `检测到旧版 SIO 导出格式（版本 ${String(ver)}），请刷新 SIO 页面重新复制，或点击强制兼容导入。`,
        'OUTDATED_EXPORT',
      );
    }
  }

  const lastKey = pathAt(path, -1);

  if (Array.isArray(input)) {
    if (
      typeof lastKey === 'string' &&
      SIO_ARRAY_MAP_KEYS.has(lastKey) &&
      (path[0] !== 'customSets' || path[2] !== 'collectibles')
    ) {
      const lookup = getArrayLookupForKey(lastKey, path) ?? [];
      const out: Record<string, unknown> = {};
      input.forEach((val, idx) => {
        if (val === null || val === undefined) return;
        const name = lookup[idx] ?? String(idx);
        out[name] = restoreSioMinifiedObject(val, [...path, name], allowOutdated);
      });
      return out;
    }
    return input.map((val, idx) => restoreSioMinifiedObject(val, [...path, idx], allowOutdated));
  }

  if (typeof input === 'number') {
    if (
      (typeof lastKey === 'string' && SIO_BOOL_KEYS.has(lastKey)) ||
      pathAt(path, -2) === 'evoTree' ||
      pathAt(path, -2) === 'skills'
    ) {
      return Boolean(input);
    }
    if (
      lastKey === 'mainHero' ||
      lastKey === 'harmonyL' ||
      lastKey === 'harmonyR' ||
      pathAt(path, -2) === 'teamwork'
    ) {
      return ['None', ...SIO_HEROES_ORDER][input] ?? 'None';
    }
    if (pathAt(path, -4) === 'customSets') {
      return ['None', ...SIO_COLLECTIBLES_BY_INDEX][input] ?? 'None';
    }
    if (pathAt(path, -3) === 'items' && lastKey === 'name') {
      return ['None', ...SIO_ITEMS_ORDER][input] ?? 'None';
    }
    if (
      (pathAt(path, -3) === 'techs' && lastKey === 'rarity') ||
      (pathAt(path, -4) === 'techs' && pathAt(path, -2) === 'parts')
    ) {
      return SIO_TECH_RARITIES[input] ?? 'None';
    }
    if (lastKey === 'mode') {
      const techName = String(pathAt(path, -2) ?? '');
      const modes = SIO_TECH_MODES_MAP[techName] ?? [];
      return modes[input] ?? modes[0];
    }
    if (
      (lastKey === 'active' && pathAt(path, -2) === 'pets') ||
      (lastKey === 'name' && pathAt(path, -4) === 'pets')
    ) {
      return ['None', ...SIO_PETS_ORDER][input] ?? 'None';
    }
    if (lastKey === 'active' && pathAt(path, -2) === 'mounts') {
      return SIO_MOUNTS_ORDER[input];
    }
    if (pathAt(path, -2) === 'skill' && pathAt(path, -5) === 'pets') {
      return SIO_STAT_KEYS[input] ?? null;
    }
    return input;
  }

  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [rawKey, rawVal] of Object.entries(input)) {
      let decodedKey = rawKey;
      const dictIdx = decodeSioShortKeyIndex(rawKey);
      if (dictIdx !== -1 && SIO_KEY_DICT[dictIdx]) {
        decodedKey = SIO_KEY_DICT[dictIdx];
      }
      if (
        /^\d+$/.test(decodedKey) &&
        typeof lastKey === 'string' &&
        SIO_ARRAY_MAP_KEYS.has(lastKey) &&
        (path[0] !== 'customSets' || path[2] !== 'collectibles')
      ) {
        const lookup = getArrayLookupForKey(lastKey, path);
        decodedKey = lookup?.[parseInt(decodedKey, 10)] ?? decodedKey;
      }
      out[decodedKey] = restoreSioMinifiedObject(rawVal, [...path, decodedKey], allowOutdated);
    }
    return out;
  }

  return input;
}

// ==================== SIO 对象 -> PersistedDamageCalcState 映射 ====================

export interface SioImportSummary {
  atkBase: number;
  atkFinal: number;
  calcMode: 'damage' | 'multiplier';
  gearCount: number;
  deployedTechCount: number;
  heroUnlockedCount: number;
  collectibleUnlockedCount: number;
  customSetFilledCount: number;
  mountEnabledCount?: number;
  skippedSections: string[];
}

export interface SioImportPreviewResult {
  nextState: PersistedDamageCalcState;
  summary: SioImportSummary;
  warnings: string[];
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function toInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(v)));
}

function mapEventLimitedId(sioKey: string): CollectibleId | null {
  // SIO 将限定收藏品命名为 "Event 1".."Event 44"，映射到我们图鉴中同序的限定收藏品
  const m = /^Event\s+(\d+)$/i.exec(sioKey);
  if (!m) return null;
  const idx = parseInt(m[1], 10) - 1;
  return idx >= 0 && idx < LIMITED_COLLECTIBLE_IDS.length ? LIMITED_COLLECTIBLE_IDS[idx] : null;
}

function resolveCollectibleId(rawId: string): CollectibleId | null {
  if (rawId in COLLECTIBLE_DATABASE) return rawId as CollectibleId;
  return mapEventLimitedId(rawId);
}

function resolveMultChipsFromSio(
  isTwin: boolean,
  rawTech: Record<string, unknown>,
): number {
  const steps = isTwin ? RESONANCE_CHIP_STEPS_TWIN : RESONANCE_CHIP_STEPS_NORMAL;
  if (typeof rawTech.mult === 'number' && Number.isFinite(rawTech.mult)) {
    const target = rawTech.mult;
    let matched = steps[0];
    for (let i = 0; i < steps.length; i++) {
      if (Math.abs(steps[i].mult - target) < 1e-6) {
        return steps[i].chips;
      }
      if (steps[i].mult <= target + 1e-6) {
        matched = steps[i];
      }
    }
    return matched.chips;
  }
  return toInt(rawTech.chips, 0, steps[steps.length - 1].chips, 0);
}

export function mapSioConfigToDamageCalcState(
  rawConfig: Record<string, unknown>,
  baseState: PersistedDamageCalcState,
): SioImportPreviewResult {
  const meta = asRecord(rawConfig.meta);
  const settings = asRecord(rawConfig.settings);
  const itemsObj = asRecord(rawConfig.items);
  const techsObj = asRecord(rawConfig.techs);
  const skillsObj = asRecord(rawConfig.skills);
  const heroesObj = asRecord(rawConfig.heroes);
  const colsObj = asRecord(rawConfig.collectibles);
  const customSetsObj = asRecord(rawConfig.customSets);

  // 1. 前置上下文（面板攻击 / 模式 / 装备等级 / 复活）
  const nextCalcMode = settings.calcMode === 'multiplier' ? 'multiplier' : 'damage';
  const rawRevives = Array.isArray(settings.revives)
    ? settings.revives.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : baseState.context.revives ?? [0, 0, 0];
  const nextContext = {
    ...baseState.context,
    gameMode: 'lme' as const,
    calcMode: nextCalcMode as 'damage' | 'multiplier',
    atkBase: toInt(meta.atkBase, 0, 9999999999, baseState.context.atkBase ?? 120000),
    atkFinal: toInt(meta.atkFinal, 0, 9999999999, baseState.context.atkFinal ?? 10000),
    equipLevel: toInt(meta.maxGear, 1, 500, baseState.context.equipLevel ?? 230),
    revives: rawRevives.length > 0 ? rawRevives : [0, 0, 0],
  };

  // 2. 6 部位装备 Loadout
  const nextLoadout: LoadoutMap = { ...baseState.loadout };
  let gearCount = 0;
  for (const slot of GEAR_SLOT_ORDER) {
    const rawSlot = asRecord(itemsObj[slot]);
    if (Object.keys(rawSlot).length === 0) continue;
    const rawName = typeof rawSlot.name === 'string' ? rawSlot.name : '';
    const gearId: WhitelistedGearId =
      rawName in WHITELISTED_GEARS
        ? (rawName as WhitelistedGearId)
        : baseState.loadout[slot].gearId;
    const gearDef = WHITELISTED_GEARS[gearId];
    const isSS = gearDef.rarity === 'SS';
    const slotState: GearSlotState = {
      slot: slot as GearSlotType,
      gearId,
      e: isSS ? toInt(rawSlot.e, 0, 5, 0) : 0,
      v: isSS ? toInt(rawSlot.v, 0, 5, 0) : 0,
      c: gearDef.af.c || !isSS ? toInt(rawSlot.c, 0, 10, 0) : 0,
      x: isSS && gearDef.af.x ? toInt(rawSlot.x, 0, 13, 0) : 0,
      baseAf: isSS ? 0 : toInt(rawSlot.base, 0, 3, 3),
      ...(!isSS && toInt(rawSlot.c, 0, 10, 0) > 0 ? { stashChaos: true } : {}),
    };
    nextLoadout[slot] = slotState;
    gearCount++;
  }

  // 3. 科技配件（写入当前选中方案）
  const curPreset = baseState.techPresets[baseState.techPreset] ?? baseState.techPresets.A;
  const hasTechsKey = Object.prototype.hasOwnProperty.call(rawConfig, 'techs');
  const nextPreset = { ...curPreset };
  if (hasTechsKey) {
    for (const partId of ALL_TECH_PARTS) {
      const partMeta = TECH_PART_META[partId];
      nextPreset[partId] = {
        deployed: false,
        mode: partMeta.defaultMode,
        rarity: 'Legend',
        resonance: 0,
        overload: 0,
        slots: ['None', 'None', 'None'],
        multChips: 0,
        manualAssist: false,
      };
    }
  }
  let deployedTechCount = 0;
  for (const partId of ALL_TECH_PARTS) {
    const rawTech = asRecord(techsObj[partId]);
    if (Object.keys(rawTech).length === 0) continue;
    const partMeta = TECH_PART_META[partId];
    const deployed = Boolean(rawTech.deployed);
    const mode =
      typeof rawTech.mode === 'string' &&
      (partMeta.modes as readonly string[]).includes(rawTech.mode)
        ? (rawTech.mode as TechModeId)
        : partMeta.defaultMode;
    const rarity: TechMainRarity = rawTech.rarity === 'Eternal' ? 'Eternal' : 'Legend';
    const rawParts = Array.isArray(rawTech.parts) ? rawTech.parts : [];
    const slots: [TechSlotRarity, TechSlotRarity, TechSlotRarity] = [
      (SIO_TECH_RARITIES.includes(String(rawParts[0])) ? String(rawParts[0]) : 'None') as TechSlotRarity,
      (SIO_TECH_RARITIES.includes(String(rawParts[1])) ? String(rawParts[1]) : 'None') as TechSlotRarity,
      (SIO_TECH_RARITIES.includes(String(rawParts[2])) ? String(rawParts[2]) : 'None') as TechSlotRarity,
    ];
    const multChips = resolveMultChipsFromSio(partMeta.isTwinborn, rawTech);
    const manualAssist =
      typeof rawTech.supportParts === 'boolean'
        ? rawTech.supportParts
        : rawParts.length > 0 || multChips > 0;
    const entry: TechEntryConfig = {
      deployed,
      mode,
      rarity,
      resonance: toInt(rawTech.resonance, 0, 20000, 0),
      overload: partMeta.isTwinborn ? toInt(rawTech.overload, 0, 18, 0) : 0,
      slots,
      multChips,
      manualAssist,
    };
    nextPreset[partId as TechPartId] = entry;
    if (deployed) deployedTechCount++;
  }
  const techCostFromPreset = calcTechChipAndLegendCost(nextPreset);
  const techsOptObj = asRecord(rawConfig.techsOptimizer);
  const importedTechOptChips =
    typeof techsOptObj.chips === 'number' && Number.isFinite(techsOptObj.chips)
      ? toInt(techsOptObj.chips, 0, 999, baseState.techOpt.chips)
      : techCostFromPreset.chips > 0
        ? techCostFromPreset.chips
        : baseState.techOpt.chips;
  const rawOptInputs = asRecord(techsOptObj.inputs);
  const nextFodder = { ...baseState.techOpt.fodder };
  if (Object.keys(rawOptInputs).length > 0) {
    const fodderKeys = Object.keys(nextFodder) as Array<keyof typeof nextFodder>;
    for (const fk of fodderKeys) {
      if (typeof rawOptInputs[fk] === 'number' && Number.isFinite(rawOptInputs[fk])) {
        nextFodder[fk] = toInt(rawOptInputs[fk], 0, 999, nextFodder[fk]);
      }
    }
  } else {
    const deployedSlots: Partial<Record<Exclude<TechSlotRarity, 'None'>, number>> = {};
    for (const partId of Object.keys(nextPreset) as TechPartId[]) {
      const entry = nextPreset[partId];
      if (!entry?.deployed || !TECH_PART_META[partId]?.isTwinborn) continue;
      for (const slot of entry.slots ?? []) {
        if (slot && slot !== 'None') {
          deployedSlots[slot] = (deployedSlots[slot] ?? 0) + 1;
        }
      }
    }
    for (const tier of Object.keys(deployedSlots) as Array<Exclude<TechSlotRarity, 'None'>>) {
      nextFodder[tier] = Math.max(nextFodder[tier] ?? 0, deployedSlots[tier] ?? 0);
    }
    nextFodder.Legend = Math.max(
      nextFodder.Legend ?? 0,
      (deployedSlots.Legend ?? 0) + techCostFromPreset.extraLegends,
    );
  }
  const nextEnabledForms = { ...baseState.techOpt.enabledForms };
  for (const partId of Object.keys(nextPreset) as TechPartId[]) {
    const entry = nextPreset[partId];
    if (entry?.deployed && TECH_PART_META[partId]?.isTwinborn && entry.mode) {
      nextEnabledForms[entry.mode] = true;
    }
  }
  const nextTechOpt = {
    ...baseState.techOpt,
    enabledForms: nextEnabledForms,
    chips: importedTechOptChips,
    fodder: nextFodder,
    speedMode: 'normal' as const,
    fodderStrategy: 'smart' as const,
    reservedLegends:
      typeof techsOptObj.reservedLegends === 'number' && Number.isFinite(techsOptObj.reservedLegends)
        ? toInt(techsOptObj.reservedLegends, 0, 999, baseState.techOpt.reservedLegends)
        : baseState.techOpt.reservedLegends,
    activeSkillLimit:
      typeof techsOptObj.skills === 'number' && Number.isFinite(techsOptObj.skills)
        ? toInt(techsOptObj.skills, 4, 6, Math.max(4, baseState.techOpt.activeSkillLimit))
        : Math.max(4, baseState.techOpt.activeSkillLimit),
  };
  const nextTechPresets = {
    ...baseState.techPresets,
    [baseState.techPreset]: nextPreset,
  };

  // 4. 局内技能
  const nextSkills: Record<string, boolean> = { ...baseState.skills };
  for (const [k, v] of Object.entries(skillsObj)) {
    if (typeof v === 'boolean') nextSkills[k] = v;
  }

  // 5. 特工与同调/矩阵
  const hasHeroesKey =
    Object.prototype.hasOwnProperty.call(rawConfig, 'heroes') &&
    Object.keys(heroesObj).length > 0;
  const heroStars = { ...baseState.survivors.stars };
  let heroUnlockedCount = 0;
  for (const id of ALL_HERO_IDS) {
    if (hasHeroesKey) {
      const h = asRecord(heroesObj[id]);
      const st = toInt(h.stars, 0, HERO_DATABASE[id].starsLimit, 0);
      heroStars[id] = st;
    }
    if (heroStars[id] > 0) heroUnlockedCount++;
  }
  const resolvedMainId =
    typeof meta.mainHero === 'string' && meta.mainHero in HERO_DATABASE
      ? (meta.mainHero as SurvivorHeroId)
      : baseState.survivors.mainId;
  const rawTwList: unknown[] = Array.isArray(meta.teamwork)
    ? meta.teamwork
    : [0, 1, 2, 3].map((i) => asRecord(meta.teamwork)[String(i)]);
  const parsedTwArr: SurvivorHeroId[] = [];
  for (const v of rawTwList) {
    if (
      typeof v === 'string' &&
      v !== 'None' &&
      v in HERO_DATABASE &&
      v !== resolvedMainId &&
      !parsedTwArr.includes(v as SurvivorHeroId)
    ) {
      parsedTwArr.push(v as SurvivorHeroId);
    }
  }
  const twArr = (
    parsedTwArr.length > 0 ? parsedTwArr : baseState.survivors.teamworkIds
  ) as SurvivorHeroId[];
  const rawMatrixLv = toInt(meta.matrixLevel, 0, MATRIX_CORES_COUNT_CUMULATED.length - 1, 0);
  const derivedMatrixCores =
    typeof meta.matrixCores === 'number' && Number.isFinite(meta.matrixCores)
      ? Math.max(0, Math.floor(meta.matrixCores))
      : MATRIX_CORES_COUNT_CUMULATED[rawMatrixLv] ?? 0;

  const nextSurvivors = sanitizeSurvivorState({
    harmonyEnabled: typeof meta.synergy === 'boolean' ? meta.synergy : baseState.survivors.harmonyEnabled,
    harmonyLevel: toInt(meta.synergyLevel, 0, 100, baseState.survivors.harmonyLevel),
    mainId: resolvedMainId,
    leftSynergyId:
      typeof meta.harmonyL === 'string' && meta.harmonyL in HERO_DATABASE
        ? meta.harmonyL
        : baseState.survivors.leftSynergyId,
    rightSynergyId:
      typeof meta.harmonyR === 'string' && meta.harmonyR in HERO_DATABASE
        ? meta.harmonyR
        : baseState.survivors.rightSynergyId,
    teamworkIds: twArr as PersistedDamageCalcState['survivors']['teamworkIds'],
    stars: heroStars,
    matrixCores: derivedMatrixCores,
  });

  // 6. 收藏品与自定义收藏组
  const colStars = {} as Record<CollectibleId, number>;
  for (const id of ALL_COLLECTIBLE_IDS) colStars[id] = 0;
  let collectibleUnlockedCount = 0;
  for (const [rawId, rawVal] of Object.entries(colsObj)) {
    const mappedId = resolveCollectibleId(rawId);
    if (!mappedId) continue;
    const entry = asRecord(rawVal);
    const maxS = COLLECTIBLE_DATABASE[mappedId].maxStars;
    const st = toInt(entry.stars, 0, maxS, 0);
    colStars[mappedId] = st;
    if (st > 0) collectibleUnlockedCount++;
  }

  const rawCustomSets: CustomSetSlotState[] = CUSTOM_SET_DEFINITIONS.map((def, idx) => {
    const cs = asRecord(customSetsObj[String(idx)]);
    const rawCols = Array.isArray(cs.collectibles) ? cs.collectibles : [];
    const mappedCols = Array.from({ length: def.size }, (_, j) => {
      const rawCid = typeof rawCols[j] === 'string' ? rawCols[j] : COLLECTIBLE_NONE;
      if (!rawCid || rawCid === COLLECTIBLE_NONE) return COLLECTIBLE_NONE;
      return resolveCollectibleId(rawCid) ?? COLLECTIBLE_NONE;
    });
    return {
      level: toInt(cs.level, 0, def.maxLevel, 0),
      collectibles: mappedCols,
    };
  });

  const nextCollectibles = sanitizeCollectibleState({
    stars: colStars,
    customSets: rawCustomSets,
  });
  const customSetFilledCount = nextCollectibles.customSets.reduce(
    (acc, cs) => acc + cs.collectibles.filter((c) => c && c !== COLLECTIBLE_NONE).length,
    0,
  );

  // 7. 异世宠物（active / stars / support[0..6] / petSkills['Sync Rate']）
  const petsObj = asRecord(rawConfig.pets);
  const petSkillsObj = asRecord(rawConfig.petSkills);
  let nextPets = baseState.pets;
  if (Object.keys(petsObj).length > 0) {
    const rawStars = asRecord(petsObj.stars);
    const petStars = { ...baseState.pets.stars };
    for (const id of XENO_PET_IDS) {
      petStars[id] = toInt(rawStars[id], 0, 10, petStars[id] ?? 0);
    }
    const rawSupport = Array.isArray(petsObj.support) ? petsObj.support : [];
    const parseSkillArr = (rawSk: unknown): XenoSkillTuple => {
      const arr = Array.isArray(rawSk) ? rawSk : [];
      return [
        isXenoSkillId(arr[0]) ? arr[0] : null,
        isXenoSkillId(arr[1]) ? arr[1] : null,
        isXenoSkillId(arr[2]) ? arr[2] : null,
        isXenoSkillId(arr[3]) ? arr[3] : null,
      ];
    };
    const activePetId = isXenoPetId(petsObj.active) ? petsObj.active : baseState.pets.active.petId;
    const support0 = asRecord(rawSupport[0]);
    const activeSlot: XenoPetSlotConfig = {
      petId: activePetId,
      skills: Array.isArray(support0.skill)
        ? parseSkillArr(support0.skill)
        : baseState.pets.active.skills,
    };
    const assists = Array.from({ length: XENO_ASSIST_SLOT_COUNT }, (_, idx) => {
      const sEntry = asRecord(rawSupport[idx + 1]);
      const pid = isXenoPetId(sEntry.name) ? (sEntry.name as XenoPetId) : null;
      return {
        petId: pid,
        skills: pid ? parseSkillArr(sEntry.skill) : createEmptySkillTuple(),
      };
    });
    const syncRateObj = asRecord(petSkillsObj['Sync Rate']);
    let syncRateVal = baseState.pets.syncRateOverride;
    if (typeof syncRateObj.value === 'number' && Number.isFinite(syncRateObj.value)) {
      const awakeningSync = calcXenoPetAwakeningBonuses(petStars).xenoSyncRate ?? 0;
      const dreamsMembers = [
        'Memory Editor',
        'Temporal Rewinder',
        'Spatial Rewinder',
        'Holodream Fluid',
      ] as const;
      const dreamsSync = dreamsMembers.every((id) => (nextCollectibles.stars[id] ?? 0) >= 3) ? 10 : 0;
      const heroEntries: Record<string, { stars: number; level: number }> = {};
      for (const hid of ALL_HERO_IDS) {
        const st = nextSurvivors.stars[hid] ?? 0;
        if (st > 0) heroEntries[hid] = { stars: st, level: 120 };
      }
      const heroSync =
        aggregateSurvivors(
          createEmptyAccountProfile({
            meta: {
              gameMode: 'lme1',
              atkBase: 0,
              atkFinal: 0,
              maxGear: 230,
              mainHero: nextSurvivors.mainId,
              synergy: nextSurvivors.harmonyEnabled,
              synergyLevel: nextSurvivors.harmonyEnabled ? nextSurvivors.harmonyLevel : 0,
              harmonyL: nextSurvivors.leftSynergyId,
              harmonyR: nextSurvivors.rightSynergyId,
              teamwork: {
                '0': nextSurvivors.teamworkIds[0],
                '1': nextSurvivors.teamworkIds[1],
                '2': nextSurvivors.teamworkIds[2],
                '3': nextSurvivors.teamworkIds[3],
              },
            },
            heroes: heroEntries,
          }),
          nextSkills,
          'lme1',
        ).stats.xenoSyncRate ?? 0;
      syncRateVal = Math.max(0, Math.round(syncRateObj.value + awakeningSync + dreamsSync + heroSync));
    }

    nextPets = sanitizeXenoPetsState({
      active: activeSlot,
      assists,
      stars: petStars,
      syncRateOverride: syncRateVal,
    });
  }

  // 8. 映射载具系统（区分缺失段保留原盘面 vs 显式空段重置）
  let nextMounts: MountsConfigState = sanitizeMountsState(baseState.mounts);
  let mountEnabledCount = 0;
  const hasMountsKey = Object.prototype.hasOwnProperty.call(rawConfig, 'mounts');
  if (hasMountsKey) {
    const rawMountsVal = rawConfig.mounts;
    const mountsObj = asRecord(rawMountsVal);
    if (Object.keys(mountsObj).length === 0) {
      nextMounts = createEmptyMountsState();
    } else {
      const activeMountId: MountId | null = isMountId(mountsObj.active)
        ? mountsObj.active
        : null;
      const rawData = asRecord(mountsObj.data);
      const nextVehicles = createEmptyMountsState().mounts;
      const snapMounts = {} as SioMountsSnapshot['mounts'];

      for (const mountId of ALL_MOUNT_IDS) {
        const entry = asRecord(rawData[mountId]);
        const hasEntry = Object.keys(entry).length > 0;
        const enabled = hasEntry ? Boolean(entry.enabled) : false;
        const stars = toInt(entry.stars, 0, MAX_MOUNT_STAR, 0);
        const lines =
          typeof entry.lines === 'number' && Number.isFinite(entry.lines)
            ? toInt(entry.lines, 0, 8, 0)
            : undefined;
        const rawStats = asRecord(entry.stats);
        const stats: Partial<Record<MountPartStatKey, number>> = {};
        for (const sk of MOUNT_PART_STAT_KEYS) {
          const v = rawStats[sk];
          if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
            stats[sk] = v;
          }
        }
        if (enabled) mountEnabledCount++;
        snapMounts[mountId] = {
          enabled,
          stars,
          ...(lines !== undefined ? { lines } : {}),
          stats,
        };
        if (enabled || Object.keys(stats).length > 0 || stars > 0) {
          nextVehicles[mountId] = {
            enabled,
            stars,
            source: 'sio-summary',
            ...(lines !== undefined ? { sioLines: lines } : {}),
            ...(Object.keys(stats).length > 0 ? { sioStats: stats } : {}),
            placements: [],
          };
        } else {
          nextVehicles[mountId] = createEmptyMountVehicleState();
        }
      }

      nextMounts = sanitizeMountsState({
        activeMountId,
        mounts: nextVehicles,
        bag: [],
        referenceFixedAtk: null,
        sioSnapshot: {
          modelVersion: MOUNT_SIO_MODEL_VERSION,
          activeMountId,
          mounts: snapMounts,
        },
      });
    }
  } else {
    for (const mountId of ALL_MOUNT_IDS) {
      if (nextMounts.mounts[mountId]?.enabled) mountEnabledCount++;
    }
  }

  // 解析公会等级（meta.clanLevel）与领地（turf）；SIO 缺失时保留用户当前设置
  const prevGuild = sanitizeGuildConfig(baseState.guild);
  const hasSioClanLevel =
    typeof meta.clanLevel === 'number' && Number.isFinite(meta.clanLevel);
  const rawTurf = asRecord(rawConfig.turf);
  const hasSioTurf = Object.keys(rawTurf).length > 0;
  const nextGuild =
    hasSioClanLevel || hasSioTurf
      ? sanitizeGuildConfig({
          clanLevel: hasSioClanLevel
            ? toInt(meta.clanLevel, CLAN_LEVEL_MIN, CLAN_LEVEL_MAX, prevGuild.clanLevel)
            : prevGuild.clanLevel,
          turf: hasSioTurf
            ? {
                atkEquipPercent: Array.isArray(rawTurf.atkEquipPercent)
                  ? rawTurf.atkEquipPercent
                  : prevGuild.turf.atkEquipPercent,
                atkHeroPercent: Array.isArray(rawTurf.atkHeroPercent)
                  ? rawTurf.atkHeroPercent
                  : prevGuild.turf.atkHeroPercent,
                lme1Damage: Array.isArray(rawTurf.lme1Damage)
                  ? rawTurf.lme1Damage
                  : prevGuild.turf.lme1Damage,
              }
            : prevGuild.turf,
        })
      : prevGuild;

  // 领地已接入公会领地版块，进化树统一按全满计算
  const skippedSections: string[] = [];

  const nextState: PersistedDamageCalcState = {
    ...baseState,
    loadout: nextLoadout,
    context: nextContext,
    techPresets: nextTechPresets,
    techOpt: nextTechOpt,
    skills: nextSkills,
    survivors: nextSurvivors,
    collectibles: nextCollectibles,
    pets: nextPets,
    mounts: nextMounts,
    guild: nextGuild,
  };

  const warnings: string[] = [];
  if (skippedSections.length > 0) {
    warnings.push(`以下外围模块暂未开放配置，本次已自动跳过：${skippedSections.join('、')}`);
  }

  return {
    nextState,
    summary: {
      atkBase: nextContext.atkBase ?? 0,
      atkFinal: nextContext.atkFinal ?? 0,
      calcMode: nextCalcMode,
      gearCount,
      deployedTechCount,
      heroUnlockedCount,
      collectibleUnlockedCount,
      customSetFilledCount,
      mountEnabledCount,
      skippedSections,
    },
    warnings,
  };
}

/**
 * 解析用户粘贴的 SIO 配置串（自动识别压缩串 / 精简 JSON / 展开 JSON）
 */
export function parseSioConfigString(
  rawInput: string,
  baseState: PersistedDamageCalcState,
  options: { allowOutdated?: boolean } = {},
): SioImportPreviewResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new SioImportError('请先粘贴导出的配置文本', 'INVALID_FORMAT');
  }

  let parsedObj: unknown;
  if (trimmed.startsWith('{')) {
    try {
      parsedObj = JSON.parse(trimmed);
    } catch {
      throw new SioImportError('JSON 格式无效，请确认粘贴了完整内容', 'INVALID_FORMAT');
    }
  } else {
    let jsonText: string;
    try {
      jsonText = decodeSioJsonUrlLzma(trimmed);
    } catch (err) {
      throw new SioImportError(
        err instanceof Error ? `配置串解码失败：${err.message}` : '配置串解码失败，请确认完整复制了导出内容',
        'DECODE_FAILED',
      );
    }
    try {
      parsedObj = JSON.parse(jsonText);
    } catch {
      throw new SioImportError('解码后的配置数据不是有效的 JSON', 'DECODE_FAILED');
    }
  }

  if (!parsedObj || typeof parsedObj !== 'object' || Array.isArray(parsedObj)) {
    throw new SioImportError('配置结构无效，请重新复制导出内容', 'INVALID_FORMAT');
  }

  const obj = parsedObj as Record<string, unknown>;
  const restored =
    '_V' in obj || 'a' in obj
      ? (restoreSioMinifiedObject(obj, [], Boolean(options.allowOutdated)) as Record<string, unknown>)
      : obj;

  const hasKnownSection =
    'meta' in restored ||
    'items' in restored ||
    'techs' in restored ||
    'heroes' in restored ||
    'collectibles' in restored ||
    'pets' in restored ||
    'mounts' in restored;
  if (!hasKnownSection) {
    throw new SioImportError('未识别到有效的账号配置字段，请确认来源正确', 'INVALID_FORMAT');
  }

  return mapSioConfigToDamageCalcState(restored, baseState);
}

/**
 * 将当前计算器持久化状态转换为标准 SIO 配置对象（可被 parseSioConfigString 无损回导）
 */
export function exportDamageCalcToSioConfig(
  state: PersistedDamageCalcState,
): Record<string, unknown> {
  const ctx = state.context;
  const surv = state.survivors;
  const guild = sanitizeGuildConfig(state.guild);

  const teamwork: Record<string, string> = {};
  for (let i = 0; i < Math.min(4, surv.teamworkIds.length); i++) {
    teamwork[String(i)] = surv.teamworkIds[i];
  }

  const meta: Record<string, unknown> = {
    atkBase: Math.round(ctx.atkBase ?? 0),
    atkFinal: Math.round(ctx.atkFinal ?? 0),
    maxGear: Math.round(ctx.equipLevel ?? 230),
    mainHero: surv.mainId,
    synergy: Boolean(surv.harmonyEnabled),
    synergyLevel: Math.round(surv.harmonyLevel ?? 0),
    harmonyL: surv.leftSynergyId,
    harmonyR: surv.rightSynergyId,
    teamwork,
    matrixCores: Math.round(surv.matrixCores ?? 0),
    clanLevel: guild.clanLevel,
  };

  const settings: Record<string, unknown> = {
    calcMode: ctx.calcMode ?? 'damage',
    revives: Array.isArray(ctx.revives) ? ctx.revives : [0, 0, 0],
  };

  const items: Record<string, unknown> = {};
  for (const slot of GEAR_SLOT_ORDER) {
    const g = state.loadout[slot];
    if (!g) continue;
    items[slot] = {
      name: g.gearId,
      e: g.e ?? 0,
      v: g.v ?? 0,
      c: g.c ?? 0,
      x: g.x ?? 0,
      base: g.baseAf ?? 0,
    };
  }

  const preset = state.techPresets[state.techPreset] ?? state.techPresets.A;
  const techs: Record<string, unknown> = {};
  for (const partId of ALL_TECH_PARTS) {
    const t = preset?.[partId];
    if (!t) continue;
    techs[partId] = {
      deployed: Boolean(t.deployed),
      mode: t.mode,
      rarity: t.rarity,
      resonance: t.resonance ?? 0,
      overload: t.overload ?? 0,
      parts: t.slots ?? ['None', 'None', 'None'],
      chips: t.multChips ?? 0,
      supportParts: Boolean(t.manualAssist),
    };
  }

  const techsOptimizer: Record<string, unknown> = {
    chips: state.techOpt?.chips ?? 0,
    inputs: state.techOpt?.fodder ?? {},
    reservedLegends: state.techOpt?.reservedLegends ?? 0,
    skills: state.techOpt?.activeSkillLimit ?? 6,
  };

  const skills: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(state.skills ?? {})) {
    skills[k] = Boolean(v);
  }

  const heroes: Record<string, unknown> = {};
  for (const id of ALL_HERO_IDS) {
    const stars = surv.stars[id] ?? 0;
    if (stars > 0) {
      heroes[id] = { stars, level: 120 };
    }
  }

  const collectibles: Record<string, unknown> = {};
  for (const id of ALL_COLLECTIBLE_IDS) {
    const stars = state.collectibles.stars[id] ?? 0;
    if (stars > 0) {
      collectibles[id] = { stars };
    }
  }

  const customSets: Record<string, unknown> = {};
  for (let i = 0; i < state.collectibles.customSets.length; i++) {
    const cs = state.collectibles.customSets[i];
    if (!cs) continue;
    customSets[String(i)] = {
      level: cs.level ?? 0,
      collectibles: cs.collectibles ?? [],
    };
  }

  const support: Array<{ name: string | null; skill: XenoSkillTuple }> = [
    { name: state.pets.active.petId, skill: state.pets.active.skills },
    ...state.pets.assists.map((a) => ({ name: a.petId, skill: a.skills })),
  ];
  const pets: Record<string, unknown> = {
    active: state.pets.active.petId,
    stars: state.pets.stars,
    support,
  };

  const mountData: Record<string, unknown> = {};
  for (const mountId of ALL_MOUNT_IDS) {
    const m = state.mounts.mounts[mountId];
    if (!m) continue;
    const hasStats = m.sioStats && Object.keys(m.sioStats).length > 0;
    if (m.enabled || m.stars > 0 || hasStats) {
      mountData[mountId] = {
        enabled: Boolean(m.enabled),
        stars: m.stars ?? 0,
        ...(m.sioLines !== undefined ? { lines: m.sioLines } : {}),
        stats: m.sioStats ?? {},
      };
    }
  }
  const mounts: Record<string, unknown> = {
    active: state.mounts.activeMountId,
    data: mountData,
  };

  const turf: Record<string, unknown> = {
    atkEquipPercent: guild.turf.atkEquipPercent,
    atkHeroPercent: guild.turf.atkHeroPercent,
    lme1Damage: guild.turf.lme1Damage,
  };

  return {
    meta,
    settings,
    items,
    techs,
    techsOptimizer,
    skills,
    heroes,
    collectibles,
    customSets,
    pets,
    mounts,
    turf,
  };
}

function encodeSioShortKeyIndex(idx: number): string {
  if (idx === 0) return SIO_B74_ALPHABET[0];
  const chars: string[] = [];
  let n = idx;
  while (n > 0) {
    const rem = n % SIO_B74_LEN;
    chars.push(SIO_B74_ALPHABET[rem]);
    n = Math.floor(n / SIO_B74_LEN);
  }
  return chars.reverse().join('');
}

const SIO_KEY_TO_SHORT: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (let i = 0; i < SIO_KEY_DICT.length; i++) {
    map[SIO_KEY_DICT[i]] = encodeSioShortKeyIndex(i);
  }
  return map;
})();

/**
 * 1:1 复刻 SIO mod 30094 `minify()`：将完整 SIO 配置对象压缩为 `_V: 5` 短键/数组对象
 */
export function minifySioObject(input: unknown, path: (string | number)[] = []): unknown {
  const lastKey = pathAt(path, -1);

  if (typeof input === 'boolean') {
    if (
      (typeof lastKey === 'string' && SIO_BOOL_KEYS.has(lastKey)) ||
      pathAt(path, -2) === 'evoTree' ||
      pathAt(path, -2) === 'skills'
    ) {
      return input ? 1 : 0;
    }
    return input;
  }

  if (typeof input === 'string') {
    if (
      lastKey === 'mainHero' ||
      lastKey === 'harmonyL' ||
      lastKey === 'harmonyR' ||
      pathAt(path, -2) === 'teamwork'
    ) {
      const idx = ['None', ...SIO_HEROES_ORDER].indexOf(input);
      return idx >= 0 ? idx : 0;
    }
    if (pathAt(path, -4) === 'customSets') {
      const idx = ['None', ...SIO_COLLECTIBLES_BY_INDEX].indexOf(input);
      return idx >= 0 ? idx : 0;
    }
    if (pathAt(path, -3) === 'items' && lastKey === 'name') {
      const idx = ['None', ...SIO_ITEMS_ORDER].indexOf(input);
      return idx >= 0 ? idx : 0;
    }
    if (
      (pathAt(path, -3) === 'techs' && lastKey === 'rarity') ||
      (pathAt(path, -4) === 'techs' && pathAt(path, -2) === 'parts')
    ) {
      const idx = SIO_TECH_RARITIES.indexOf(input);
      return idx >= 0 ? idx : SIO_TECH_RARITIES.length - 1;
    }
    if (lastKey === 'mode') {
      const techName = String(pathAt(path, -2) ?? '');
      const modes = SIO_TECH_MODES_MAP[techName] ?? [];
      const idx = modes.indexOf(input);
      return idx >= 0 ? idx : 0;
    }
    if (
      (lastKey === 'active' && pathAt(path, -2) === 'pets') ||
      (lastKey === 'name' && pathAt(path, -4) === 'pets')
    ) {
      const idx = ['None', ...SIO_PETS_ORDER].indexOf(input);
      return idx >= 0 ? idx : 0;
    }
    if (lastKey === 'active' && pathAt(path, -2) === 'mounts') {
      const idx = SIO_MOUNTS_ORDER.indexOf(input);
      return idx >= 0 ? idx : 0;
    }
    if (pathAt(path, -2) === 'skill' && pathAt(path, -5) === 'pets') {
      const idx = SIO_STAT_KEYS.indexOf(input);
      return idx >= 0 ? idx : input;
    }
    return input;
  }

  if (Array.isArray(input)) {
    return input.map((v, idx) => minifySioObject(v, [...path, idx]));
  }

  if (input && typeof input === 'object') {
    const rec = input as Record<string, unknown>;
    if (
      typeof lastKey === 'string' &&
      SIO_ARRAY_MAP_KEYS.has(lastKey) &&
      (path[0] !== 'customSets' || path[2] !== 'collectibles')
    ) {
      const lookup = getArrayLookupForKey(lastKey, path);
      if (lookup) {
        const arr: unknown[] = lookup.map((name) =>
          Object.prototype.hasOwnProperty.call(rec, name)
            ? minifySioObject(rec[name], [...path, name])
            : null,
        );
        while (arr.length > 0 && arr[arr.length - 1] === null) {
          arr.pop();
        }
        return arr;
      }
      const keys = Object.keys(rec);
      if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
        const maxIdx = Math.max(...keys.map((k) => parseInt(k, 10)));
        const arr: unknown[] = [];
        for (let i = 0; i <= maxIdx; i++) {
          const sk = String(i);
          arr.push(
            Object.prototype.hasOwnProperty.call(rec, sk)
              ? minifySioObject(rec[sk], [...path, sk])
              : null,
          );
        }
        return arr;
      }
    }

    const out: Record<string, unknown> = {};
    if (path.length === 0) {
      out._V = 5;
    }
    for (const [k, v] of Object.entries(rec)) {
      const shortKey = SIO_KEY_TO_SHORT[k] ?? k;
      out[shortKey] = minifySioObject(v, [...path, k]);
    }
    return out;
  }

  return input;
}

/**
 * 导出当前计算器配置为 SIO v5 压缩配置串（键名精简 _V:5 + MessagePack + LZMA1 + safe64）
 */
export function exportDamageCalcToSioString(state: PersistedDamageCalcState): string {
  const minified = minifySioObject(exportDamageCalcToSioConfig(state));
  return encodeSioJsonUrlLzma(JSON.stringify(minified));
}

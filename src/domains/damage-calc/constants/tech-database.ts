/**
 * 《弹壳特攻队》科技配件、局内技能、谐振槽位与过载静态数据库
 * 1:1 复刻 sio-tools.exp0.dev:
 * - mod 277007 (TECH, TECH_RARITY, TECH_PART_COST, TECH_TYPE)
 * - mod 151404 (LINKED_TECHS, OPPOSITE_MODES, RESONANCE_*, OVERLOAD_*, TECH_LEGEND_COUNTS)
 * - mod 305754 (DATABASE_RAW.techs & DATABASE_RAW.skills)
 * - mod 149760 (buildIndexes: Eternal 累加 Legend、共振/过载累计索引)
 * - mod 221514 / mod 92934 (PASSIVE_LOCK_MAP, PASSIVE_LOCK_UNLOCK_AT_450, SKILL_SENSITIVE_STATS)
 */

import type { StatMap } from './gear-whitelist';
import { MATCH_DURATION } from './sio-database';
import type { StatKey } from './stat-keys';

export type TwinbornTechId =
  | 'Energy Guidance System'
  | 'Antimatter Maintainer'
  | 'Quantum Nanobot'
  | 'Phase Driver'
  | 'Exo-radicator'
  | 'Hi-Gravity Pulser';

export type BaseTechId =
  | 'Energy Diffuser'
  | 'Hi-Maintainer'
  | 'Precision Device'
  | 'Antimatter Generator';

export type TechPartId = TwinbornTechId | BaseTechId;
export type TechType = 'twin' | 'atk' | 'def';

export type TwinbornModeId =
  | 'Drone Mode'
  | 'Forcefield Mode'
  | 'Drill Shot Mode'
  | 'Rocket Mode'
  | 'Soccer Mode'
  | 'Durian Mode'
  | 'Lightning Mode'
  | 'Boomerang Mode'
  | 'Guardian Mode'
  | 'Laser Mode'
  | 'Brick Mode'
  | 'Molotov Mode';

export type BaseModeId = 'Molotov' | 'Rocket' | 'Drone' | 'Drill';
export type TechModeId = TwinbornModeId | BaseModeId;
export type ActiveSkillId = TechModeId;

export type PassiveSkillId =
  | 'Energy Cube'
  | 'HP Bullet'
  | 'Exo Bracer'
  | 'Ammo Thruster'
  | 'HE Fuel';

export type TechMainRarity = 'Legend' | 'Eternal';

export type TechSlotRarity =
  | 'None'
  | 'Epic'
  | 'Epic1'
  | 'Epic2'
  | 'Epic3'
  | 'Legend'
  | 'Legend1'
  | 'Legend2'
  | 'Legend3'
  | 'Legend4'
  | 'Eternal';

export const TWINBORN_TECHS: readonly TwinbornTechId[] = [
  'Energy Guidance System',
  'Antimatter Maintainer',
  'Quantum Nanobot',
  'Phase Driver',
  'Exo-radicator',
  'Hi-Gravity Pulser',
] as const;

export const BASE_TECHS: readonly BaseTechId[] = [
  'Energy Diffuser',
  'Hi-Maintainer',
  'Precision Device',
  'Antimatter Generator',
] as const;

export const ALL_TECH_PARTS: readonly TechPartId[] = [...TWINBORN_TECHS, ...BASE_TECHS] as const;

export const TECH_MAIN_RARITIES: readonly TechMainRarity[] = ['Legend', 'Eternal'] as const;

export const TECH_SLOT_RARITIES: readonly TechSlotRarity[] = [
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
  'None',
] as const;

export const TECH_SLOT_LABELS_ZH: Record<TechSlotRarity, string> = {
  None: '未放置',
  Epic: '黄0',
  Epic1: '黄1',
  Epic2: '黄2',
  Epic3: '黄3',
  Legend: '红0',
  Legend1: '红1',
  Legend2: '红2',
  Legend3: '红3',
  Legend4: '红4',
  Eternal: '彩',
};

export interface TechPartMeta {
  id: TechPartId;
  nameZh: string;
  type: TechType;
  isTwinborn: boolean;
  modes: readonly TechModeId[];
  defaultMode: TechModeId;
}

export const TECH_MODE_LABELS_ZH: Record<TechModeId, string> = {
  'Drone Mode': '无人机态',
  'Forcefield Mode': '力场态',
  'Drill Shot Mode': '钻头态',
  'Rocket Mode': '火箭态',
  'Soccer Mode': '足球态',
  'Durian Mode': '榴莲态',
  'Lightning Mode': '雷电态',
  'Boomerang Mode': '回旋镖态',
  'Guardian Mode': '守卫者态',
  'Laser Mode': '雷射态',
  'Brick Mode': '砖头态',
  'Molotov Mode': '燃烧瓶态',
  Molotov: '燃烧瓶',
  Rocket: '导弹',
  Drone: '无人机',
  Drill: '钻头',
};

export const TECH_PART_META: Record<TechPartId, TechPartMeta> = {
  'Energy Guidance System': {
    id: 'Energy Guidance System',
    nameZh: '能量制导系统',
    type: 'twin',
    isTwinborn: true,
    modes: ['Drone Mode', 'Forcefield Mode'],
    defaultMode: 'Drone Mode',
  },
  'Antimatter Maintainer': {
    id: 'Antimatter Maintainer',
    nameZh: '反物质维持器',
    type: 'twin',
    isTwinborn: true,
    modes: ['Drill Shot Mode', 'Rocket Mode'],
    defaultMode: 'Drill Shot Mode',
  },
  'Quantum Nanobot': {
    id: 'Quantum Nanobot',
    nameZh: '量子纳米机器人',
    type: 'twin',
    isTwinborn: true,
    modes: ['Soccer Mode', 'Durian Mode'],
    defaultMode: 'Soccer Mode',
  },
  'Phase Driver': {
    id: 'Phase Driver',
    nameZh: '相位驱动器',
    type: 'twin',
    isTwinborn: true,
    modes: ['Lightning Mode', 'Boomerang Mode'],
    defaultMode: 'Lightning Mode',
  },
  'Exo-radicator': {
    id: 'Exo-radicator',
    nameZh: '异星肃清者',
    type: 'twin',
    isTwinborn: true,
    modes: ['Guardian Mode', 'Laser Mode'],
    defaultMode: 'Guardian Mode',
  },
  'Hi-Gravity Pulser': {
    id: 'Hi-Gravity Pulser',
    nameZh: '高重力脉冲器',
    type: 'twin',
    isTwinborn: true,
    modes: ['Brick Mode', 'Molotov Mode'],
    defaultMode: 'Brick Mode',
  },
  'Energy Diffuser': {
    id: 'Energy Diffuser',
    nameZh: '能量扩散器',
    type: 'atk',
    isTwinborn: false,
    modes: ['Molotov'],
    defaultMode: 'Molotov',
  },
  'Hi-Maintainer': {
    id: 'Hi-Maintainer',
    nameZh: '高级维持器',
    type: 'def',
    isTwinborn: false,
    modes: ['Rocket'],
    defaultMode: 'Rocket',
  },
  'Precision Device': {
    id: 'Precision Device',
    nameZh: '精密装置',
    type: 'atk',
    isTwinborn: false,
    modes: ['Drone'],
    defaultMode: 'Drone',
  },
  'Antimatter Generator': {
    id: 'Antimatter Generator',
    nameZh: '反物质发生器',
    type: 'atk',
    isTwinborn: false,
    modes: ['Drill'],
    defaultMode: 'Drill',
  },
};

export const TECH_TO_MODE: Record<TechPartId, readonly TechModeId[]> = {
  'Energy Guidance System': TECH_PART_META['Energy Guidance System'].modes,
  'Antimatter Maintainer': TECH_PART_META['Antimatter Maintainer'].modes,
  'Quantum Nanobot': TECH_PART_META['Quantum Nanobot'].modes,
  'Phase Driver': TECH_PART_META['Phase Driver'].modes,
  'Exo-radicator': TECH_PART_META['Exo-radicator'].modes,
  'Hi-Gravity Pulser': TECH_PART_META['Hi-Gravity Pulser'].modes,
  'Energy Diffuser': TECH_PART_META['Energy Diffuser'].modes,
  'Hi-Maintainer': TECH_PART_META['Hi-Maintainer'].modes,
  'Precision Device': TECH_PART_META['Precision Device'].modes,
  'Antimatter Generator': TECH_PART_META['Antimatter Generator'].modes,
};

export const DEFAULT_MODES: Record<TechPartId, TechModeId> = {
  'Energy Guidance System': 'Drone Mode',
  'Antimatter Maintainer': 'Drill Shot Mode',
  'Quantum Nanobot': 'Soccer Mode',
  'Phase Driver': 'Lightning Mode',
  'Exo-radicator': 'Guardian Mode',
  'Hi-Gravity Pulser': 'Brick Mode',
  'Energy Diffuser': 'Molotov',
  'Hi-Maintainer': 'Rocket',
  'Precision Device': 'Drone',
  'Antimatter Generator': 'Drill',
};

export const MODE_TO_TECH: Record<TechModeId, TechPartId> = {
  'Drone Mode': 'Energy Guidance System',
  'Forcefield Mode': 'Energy Guidance System',
  'Drill Shot Mode': 'Antimatter Maintainer',
  'Rocket Mode': 'Antimatter Maintainer',
  'Soccer Mode': 'Quantum Nanobot',
  'Durian Mode': 'Quantum Nanobot',
  'Lightning Mode': 'Phase Driver',
  'Boomerang Mode': 'Phase Driver',
  'Guardian Mode': 'Exo-radicator',
  'Laser Mode': 'Exo-radicator',
  'Brick Mode': 'Hi-Gravity Pulser',
  'Molotov Mode': 'Hi-Gravity Pulser',
  Molotov: 'Energy Diffuser',
  Rocket: 'Hi-Maintainer',
  Drone: 'Precision Device',
  Drill: 'Antimatter Generator',
};

export const LINKED_TECHS: Partial<Record<TechPartId, readonly TechPartId[]>> = {
  'Antimatter Maintainer': ['Antimatter Generator', 'Hi-Maintainer'],
  'Antimatter Generator': ['Antimatter Maintainer'],
  'Energy Guidance System': ['Precision Device'],
  'Precision Device': ['Energy Guidance System'],
  'Hi-Maintainer': ['Antimatter Maintainer'],
  'Hi-Gravity Pulser': ['Energy Diffuser'],
  'Energy Diffuser': ['Hi-Gravity Pulser'],
};

export const OPPOSITE_MODES: Partial<Record<TechModeId, BaseModeId>> = {
  'Forcefield Mode': 'Drone',
  'Drill Shot Mode': 'Rocket',
  'Rocket Mode': 'Drill',
  'Brick Mode': 'Molotov',
};

export const PARENT_MODES: Partial<Record<BaseModeId, TwinbornModeId>> = {
  Drone: 'Forcefield Mode',
  Rocket: 'Drill Shot Mode',
  Drill: 'Rocket Mode',
  Molotov: 'Brick Mode',
};

export const RESONANCE_COST: Record<TechSlotRarity, number> = {
  None: 0,
  Epic: 50,
  Epic1: 100,
  Epic2: 150,
  Epic3: 200,
  Legend: 300,
  Legend1: 400,
  Legend2: 550,
  Legend3: 700,
  Legend4: 850,
  Eternal: 1000,
};

export const TECH_LEGEND_COUNTS: Record<TechSlotRarity, number> = {
  None: 0,
  Epic: 0,
  Epic1: 0,
  Epic2: 0,
  Epic3: 0,
  Legend: 1,
  Legend1: 2,
  Legend2: 3,
  Legend3: 4,
  Legend4: 5,
  Eternal: 0,
};

export const TECH_PART_COST: Record<TechSlotRarity, number> = {
  None: 0,
  Epic: 1,
  Epic1: 2,
  Epic2: 4,
  Epic3: 8,
  Legend: 16,
  Legend1: 32,
  Legend2: 48,
  Legend3: 64,
  Legend4: 80,
  Eternal: 112,
};

export interface ResonanceChipStep {
  chips: number;
  mult: number;
  extraLegends: number;
}

export const RESONANCE_CHIP_STEPS_NORMAL: readonly ResonanceChipStep[] = [
  { chips: 0, mult: 1.0, extraLegends: 0 },
  { chips: 1, mult: 1.2, extraLegends: 0 },
  { chips: 2, mult: 1.4, extraLegends: 0 },
  { chips: 4, mult: 1.6, extraLegends: 0 },
  { chips: 7, mult: 1.8, extraLegends: 0 },
  { chips: 12, mult: 2.0, extraLegends: 0 },
  { chips: 17, mult: 2.2, extraLegends: 0 },
  { chips: 24, mult: 2.4, extraLegends: 0 },
  { chips: 33, mult: 2.6, extraLegends: 0 },
  { chips: 45, mult: 2.8, extraLegends: 0 },
  { chips: 60, mult: 3.0, extraLegends: 0 },
] as const;

export const RESONANCE_CHIP_STEPS_TWIN: readonly ResonanceChipStep[] = [
  { chips: 0, mult: 1.0, extraLegends: 0 },
  { chips: 1, mult: 1.2, extraLegends: 0 },
  { chips: 2, mult: 1.4, extraLegends: 0 },
  { chips: 4, mult: 1.6, extraLegends: 0 },
  { chips: 6, mult: 1.8, extraLegends: 0 },
  { chips: 9, mult: 2.0, extraLegends: 0 },
  { chips: 12, mult: 2.2, extraLegends: 0 },
  { chips: 16, mult: 2.4, extraLegends: 0 },
  { chips: 20, mult: 2.6, extraLegends: 0 },
  { chips: 25, mult: 2.8, extraLegends: 0 },
  { chips: 30, mult: 3.0, extraLegends: 0 },
  { chips: 36, mult: 3.2, extraLegends: 1 },
  { chips: 42, mult: 3.4, extraLegends: 2 },
  { chips: 48, mult: 3.6, extraLegends: 3 },
  { chips: 54, mult: 3.8, extraLegends: 4 },
  { chips: 60, mult: 4.0, extraLegends: 5 },
  { chips: 66, mult: 4.2, extraLegends: 6 },
  { chips: 72, mult: 4.4, extraLegends: 7 },
  { chips: 78, mult: 4.6, extraLegends: 8 },
  { chips: 84, mult: 4.8, extraLegends: 9 },
  { chips: 90, mult: 5.0, extraLegends: 10 },
] as const;

export const RESONANCE_OVERLOAD_ENERGY: Record<number, number> = {
  1: 3000,
  2: 3500,
  3: 4000,
  4: 4500,
  5: 5000,
  6: 5500,
  7: 6000,
  8: 7000,
  9: 8000,
  10: 9000,
  11: 10000,
  12: 11000,
  13: 12000,
  14: 13000,
  15: 14000,
  16: 15000,
  17: 15000,
  18: 15000,
};

export const RESONANCE_OVERLOAD_CHIPS: readonly number[] = [
  0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 5, 5,
] as const;

export const RESONANCE_OVERLOAD_CHIPS_CUMULATED: readonly number[] = [
  0, 1, 2, 3, 5, 7, 9, 12, 15, 18, 22, 26, 30, 35, 40, 45, 50, 55, 60,
] as const;

export const RESONANCE_OVERLOAD_EXTRA_PARTS: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1,
] as const;

export const RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6,
] as const;

export const RESONANCE_TARGETS: readonly number[] = [
  0, 900, 1200, 1650, 2100, 2550, 3000, 3500, 4500, 5000, 6000, 7500, 9000, 10500, 12000, 13500,
  15000,
] as const;

export const RESONANCE_TARGETS_RICH: readonly number[] = [
  0, 100, 200, 300, 450, 600, 900, 1200, 1650, 2100, 2550, 3000, 3500, 4000, 4500, 5000, 5500, 6000,
  7000, 7500, 8000, 9000, 10000, 10500, 11000, 12000, 13000, 13500, 14000, 15000,
] as const;

export const SKILL_SENSITIVE_STATS: ReadonlySet<StatKey> = new Set<StatKey>([
  'vulnerability',
  'chilledUptime',
  'weakenedUptime',
  'poisonedUptime',
  'lacerationUptime',
  'divineFireUptime',
]);

export const ACTIVE_SKILLS: readonly ActiveSkillId[] = [
  'Drone Mode',
  'Forcefield Mode',
  'Drill Shot Mode',
  'Rocket Mode',
  'Soccer Mode',
  'Durian Mode',
  'Lightning Mode',
  'Boomerang Mode',
  'Guardian Mode',
  'Laser Mode',
  'Brick Mode',
  'Molotov Mode',
  'Molotov',
  'Rocket',
  'Drone',
  'Drill',
] as const;

export const PASSIVE_SKILLS: readonly PassiveSkillId[] = [
  'Energy Cube',
  'HP Bullet',
  'Exo Bracer',
  'Ammo Thruster',
  'HE Fuel',
] as const;

export const PASSIVE_SKILL_LABELS_ZH: Record<PassiveSkillId, string> = {
  'Energy Cube': '能量块',
  'HP Bullet': '强力弹头',
  'Exo Bracer': '外骨骼臂甲',
  'Ammo Thruster': '弹药推进器',
  'HE Fuel': '高爆燃料',
};

export const PASSIVE_SKILL_STATS: Partial<Record<PassiveSkillId, StatMap>> = {
  'HP Bullet': { hpBulletBoost: 50 },
};

export const PASSIVE_LOCK_MAP: Partial<Record<ActiveSkillId, PassiveSkillId>> = {
  Drill: 'Ammo Thruster',
  'Drill Shot Mode': 'Ammo Thruster',
  'Guardian Mode': 'Exo Bracer',
  'Laser Mode': 'Energy Cube',
  'Lightning Mode': 'Energy Cube',
  'Durian Mode': 'HE Fuel',
  'Rocket Mode': 'HE Fuel',
  Rocket: 'HE Fuel',
};

export const PASSIVE_LOCK_UNLOCK_AT_450: ReadonlySet<ActiveSkillId> = new Set<ActiveSkillId>([
  'Guardian Mode',
  'Laser Mode',
  'Durian Mode',
]);

/**
 * 1:1 复刻 mod 305754 钻头态 180 秒冰缓施加斜坡公式 o(e, a)
 */
export function drillShotChilledFormula(e: number, a: number): number {
  return Number((30 * (a - (0.57 * e * a * (a + 1)) / (2 * MATCH_DURATION))).toFixed(2));
}

export const TECH_COLLECTIBLE_SETS: Record<string, readonly string[]> = {
  'Impression Idols': [
    'Nano-Mimetic Mask',
    'Clone Mirror',
    'Cosmic Compass',
    'Infinity Score',
  ],
  'Open Void Gate': [
    'Angelic Tear Crystal',
    'Otherworld Key',
    'Micro Artificial Sun',
    'Antiparticle Gourd',
  ],
  'Close to Creation': [
    'Atomic Mech',
    'Time Essence Bottle',
    'Micro Artificial Sun',
    'Antiparticle Gourd',
  ],
  'Hyperrift Tech': [
    'Life Hourglass',
    'Dimension Foil',
    'Super Circuit Board',
    'Comms Conch',
  ],
  'Transgalactic Tentacle': [
    'Instellar Transition Matrix Design',
    'Hyper Neuron',
    'Hydraulic Flipper',
    'Klein Bottle',
  ],
  'Multiverse Perspective': [
    'Eye of True Vision',
    'Dreamscape Puzzle',
    'Wildfire Furnace',
    'Wormhole Detector',
  ],
  "Rewriting the Stars' Memories": [
    'Starcore Diamond',
    'Memory Editor',
    'Mini Dyson Sphere',
    'Star-Rail Passenger Card',
  ],
  Goldfinger: ['Dice of Destiny', 'Spatial Rewinder', 'Shuttle Capsule', 'Neurochip'],
  'Cyber Wonderland': [
    "Unicorn's Horn",
    'Spatial Rewinder',
    'Anti-Gravity Device',
    'Portable Mech Case',
  ],
  'Try all possibilities': [
    'Atomic Mech',
    'Timeline Cube',
    'Plasma Sword',
    'Geocore Orb',
  ],
  'Brewing Recipe': [
    'Time Essence Bottle',
    'Omni-Symbiote',
    'Nuclear Battery',
    'Aquacore Orb',
  ],
  'Wind Totem': ['Cyber Totem', "Prophet's Tarot", 'Mystical Halo', 'Aerocore Orb'],
};

export interface CumulativeStatIndex {
  nums: readonly number[];
  vals: readonly StatMap[];
}

export interface TechSetBonusDef {
  collectibles: readonly string[];
  stars: {
    gold?: Record<number, StatMap>;
    red?: Record<number, StatMap>;
    goldEach?: Record<number, StatMap>;
    redEach?: Record<number, StatMap>;
    total?: Record<number, StatMap>;
  };
}

export interface TechModeRawEntry {
  type: TechType;
  rarity: Partial<Record<TechMainRarity, StatMap>>;
  deployedRarity: Partial<Record<TechMainRarity, StatMap>>;
  resonance?: Record<number, StatMap>;
  deployedResonance?: Record<number, StatMap>;
  overload?: Record<number, StatMap>;
  collectibles?: Record<string, { stars: Record<number, StatMap> }>;
  sets?: Record<string, TechSetBonusDef>;
}

export interface TechModeDatabaseEntry {
  type: TechType;
  rarity: Record<TechMainRarity, StatMap>;
  deployedRarity: Record<TechMainRarity, StatMap>;
  resonance?: CumulativeStatIndex;
  deployedResonance?: CumulativeStatIndex;
  overload?: CumulativeStatIndex;
  collectibles?: Record<string, { stars: CumulativeStatIndex }>;
  sets?: Record<string, TechSetBonusDef>;
}

export interface TechRawModeMapByPart {
  'Energy Guidance System': Record<'Drone Mode' | 'Forcefield Mode', TechModeRawEntry>;
  'Antimatter Maintainer': Record<'Drill Shot Mode' | 'Rocket Mode', TechModeRawEntry>;
  'Quantum Nanobot': Record<'Soccer Mode' | 'Durian Mode', TechModeRawEntry>;
  'Phase Driver': Record<'Lightning Mode' | 'Boomerang Mode', TechModeRawEntry>;
  'Exo-radicator': Record<'Guardian Mode' | 'Laser Mode', TechModeRawEntry>;
  'Hi-Gravity Pulser': Record<'Brick Mode' | 'Molotov Mode', TechModeRawEntry>;
  'Energy Diffuser': Record<'Molotov', TechModeRawEntry>;
  'Hi-Maintainer': Record<'Rocket', TechModeRawEntry>;
  'Precision Device': Record<'Drone', TechModeRawEntry>;
  'Antimatter Generator': Record<'Drill', TechModeRawEntry>;
}

export interface TechModeMapByPart {
  'Energy Guidance System': Record<'Drone Mode' | 'Forcefield Mode', TechModeDatabaseEntry>;
  'Antimatter Maintainer': Record<'Drill Shot Mode' | 'Rocket Mode', TechModeDatabaseEntry>;
  'Quantum Nanobot': Record<'Soccer Mode' | 'Durian Mode', TechModeDatabaseEntry>;
  'Phase Driver': Record<'Lightning Mode' | 'Boomerang Mode', TechModeDatabaseEntry>;
  'Exo-radicator': Record<'Guardian Mode' | 'Laser Mode', TechModeDatabaseEntry>;
  'Hi-Gravity Pulser': Record<'Brick Mode' | 'Molotov Mode', TechModeDatabaseEntry>;
  'Energy Diffuser': Record<'Molotov', TechModeDatabaseEntry>;
  'Hi-Maintainer': Record<'Rocket', TechModeDatabaseEntry>;
  'Precision Device': Record<'Drone', TechModeDatabaseEntry>;
  'Antimatter Generator': Record<'Drill', TechModeDatabaseEntry>;
}

const ds200 = drillShotChilledFormula(10, 1);
const ds450 = drillShotChilledFormula(5, 2);
const ds900 = drillShotChilledFormula(5, 3);
const ds9000 = drillShotChilledFormula(5, 4);
const ds13500 = drillShotChilledFormula(2, 5);

export const DATABASE_TECHS_RAW: TechRawModeMapByPart = {
  'Energy Guidance System': {
    'Drone Mode': {
      type: 'twin',
      rarity: {
        Legend: { skillDamage: 75 },
        Eternal: { weakened: 50 },
      },
      deployedRarity: {},
      resonance: {
        100: { skillDamage: 20 },
        300: { weakened: 20 },
        450: { weakened: 10 },
        600: { skillDamage: 25, weakened: 20 },
        1200: { weakened: 15 },
        1650: { skillDamage: 15 },
        2550: { weakened: 15 },
        3000: { skillDamage: 15 },
        7500: { weakened: 20 },
        9000: { skillDamage: 30 },
        12000: { skillDamage: 30 },
        15000: { skillDamage: 30 },
      },
      deployedResonance: {
        200: { vulnerability: 15 },
        300: { weakenedUptime: 1 },
        900: { vulnerability: 15 },
        2100: { vulnerability: 15 },
        6000: { vulnerability: 15 },
        10500: { vulnerability: 20, weakened: 25 },
        13500: { vulnerability: 20, weakened: 25 },
      },
      overload: {
        1: { weakened: 10 },
        2: { vulnerability: 5, skillDamage: 25 },
        3: { weakened: 15 },
        5: { vulnerability: 10, skillDamage: 30 },
        6: { weakened: 20 },
        8: { skillDamage: 35, laceration: 5 },
        9: { weakened: 30 },
        11: { vulnerability: 20, weakened: 35 },
        12: { laceration: 5 },
        14: { skillDamage: 40, laceration: 10 },
        15: { weakened: 40 },
        17: { vulnerability: 30, laceration: 15 },
        18: { skillDamage: 50 },
      },
      collectibles: { 'Dark Matter Construct': { stars: {} } },
      sets: {
        'Transgalactic Tentacle': {
          collectibles: TECH_COLLECTIBLE_SETS['Transgalactic Tentacle'],
          stars: {},
        },
      },
    },
    'Forcefield Mode': {
      type: 'twin',
      rarity: {
        Legend: { skillDamage: 120 },
        Eternal: { critRate: 20, critDamage: 160 },
      },
      deployedRarity: {},
      resonance: {
        100: { critRate: 5 },
        200: { skillDamage: 20 },
        450: { critRate: 5 },
        600: { skillDamage: 20 },
        1200: { skillDamage: 10 },
        1650: { critRate: 5 },
        2550: { skillDamage: 10 },
        4500: { skillDamage: 10 },
        6000: { critRate: 5 },
        7500: { critDamage: 20 },
        9000: { skillDamage: 10 },
        10500: { critRate: 15 },
        12000: { critDamage: 35 },
        13500: { skillDamage: 40 },
      },
      deployedResonance: {
        300: { critRate: 5, critDamage: 15, vulnerability: 20 },
        900: { critRate: 5, critDamage: 15, vulnerability: 20 },
        2100: { critRate: 5, critDamage: 10, vulnerability: 25 },
        3000: { critRate: 5, critDamage: 10, vulnerability: 25 },
        15000: { critRate: 5, critDamage: 5, vulnerability: 45 },
      },
      overload: {
        1: { skillDamage: 10 },
        2: { vulnerability: 10, critDamage: 15 },
        3: { skillDamage: 20, critDamage: 15 },
        4: { shieldDamage: 10 },
        5: { vulnerability: 15, critRate: 10 },
        6: { skillDamage: 25, critDamage: 20 },
        7: { shieldDamage: 15 },
        8: { vulnerability: 15, critRate: 10 },
        9: { skillDamage: 35, critDamage: 30 },
        10: { shieldDamage: 20 },
        11: { vulnerability: 20, critRate: 10 },
        12: { skillDamage: 40, critDamage: 45 },
        13: { shieldDamage: 25 },
        14: { vulnerability: 20, critRate: 10 },
        15: { skillDamage: 50, critDamage: 55 },
        16: { shieldDamage: 30 },
        17: { vulnerability: 20, critRate: 10 },
        18: { skillDamage: 60, critDamage: 60 },
      },
      sets: {
        'Impression Idols': {
          collectibles: TECH_COLLECTIBLE_SETS['Impression Idols'],
          stars: {
            gold: { 20: { critDamage: 15, vulnerability: 10 } },
            red: { 20: { critDamage: 15, skillDamage: 20, vulnerability: 10 } },
          },
        },
      },
    },
  },
  'Antimatter Maintainer': {
    'Drill Shot Mode': {
      type: 'twin',
      rarity: {
        Legend: { critDamage: 50 },
        Eternal: { shieldDamage: 75 },
      },
      deployedRarity: {
        Legend: { chilledUptime: 1 },
        Eternal: { vulnerability: 5 },
      },
      resonance: {
        100: { shieldDamage: 15 },
        300: { chilled: 10 },
        450: { critDamage: 20 },
        900: { laceration: 30 },
        1650: { critDamage: 20 },
        2550: { chilled: 20 },
        4500: { shieldDamage: 20 },
        7500: { laceration: 30 },
        10500: { critDamage: 30, shieldDamage: 30 },
        12000: { chilled: 10 },
        13500: { laceration: 20 },
      },
      deployedResonance: {
        200: { chilled: ds200 },
        450: { chilled: ds450 - ds200 },
        900: { chilled: ds900 - ds450 },
        9000: { chilled: ds9000 - ds900 },
        13500: { chilled: ds13500 - ds9000 },
        15000: { chilled: 10 },
      },
      overload: {
        1: { chilled: 10 },
        2: { critDamage: 15, shieldDamage: 10 },
        3: { chilled: 15 },
        4: { critDamage: 15 },
        5: { critDamage: 15, shieldDamage: 15 },
        6: { chilled: 15 },
        7: { critDamage: 15 },
        8: { critDamage: 30, shieldDamage: 20 },
        9: { laceration: 5 },
        10: { chilled: 20 },
        11: { critDamage: 30, shieldDamage: 25 },
        12: { laceration: 10 },
        13: { chilled: 25 },
        14: { critDamage: 30, shieldDamage: 35 },
        15: { laceration: 10 },
        16: { chilled: 30 },
        17: { critDamage: 30, shieldDamage: 45 },
        18: { laceration: 15, chilled: 35 },
      },
      sets: {
        'Multiverse Perspective': {
          collectibles: TECH_COLLECTIBLE_SETS['Multiverse Perspective'],
          stars: {},
        },
      },
    },
    'Rocket Mode': {
      type: 'twin',
      rarity: {
        Legend: { shieldDamage: 50 },
        Eternal: { skillDamage: 75 },
      },
      deployedRarity: {
        Legend: { poisonedUptime: 1 },
      },
      resonance: {
        200: { skillDamage: 25 },
        900: { shieldDamage: 30, laceration: 25 },
        1650: { skillDamage: 20 },
        3000: { shieldDamage: 20 },
        4500: { skillDamage: 15, shieldDamage: 15 },
        9000: { laceration: 25 },
        10500: { shieldDamage: 35 },
        12000: { skillDamage: 40 },
        15000: { laceration: 25 },
      },
      deployedResonance: {
        200: { chilledUptime: 1 },
        300: { poisoned: 50 },
        600: { poisoned: 50 },
        2550: { poisoned: 20 },
        7500: { poisoned: 30 },
        13500: { poisoned: 50 },
      },
      overload: {
        1: { poisoned: 10 },
        2: { skillDamage: 15, shieldDamage: 15 },
        3: { poisoned: 15 },
        4: { skillDamage: 20 },
        5: { skillDamage: 20, shieldDamage: 20 },
        6: { poisoned: 15 },
        7: { laceration: 5 },
        8: { skillDamage: 25, shieldDamage: 25 },
        9: { laceration: 5 },
        10: { poisoned: 20 },
        11: { skillDamage: 35, shieldDamage: 30 },
        12: { laceration: 10 },
        13: { poisoned: 25 },
        14: { skillDamage: 40, shieldDamage: 40 },
        15: { laceration: 10 },
        16: { poisoned: 30 },
        17: { skillDamage: 45, shieldDamage: 50 },
        18: { poisoned: 35, laceration: 15 },
      },
      sets: {
        'Hyperrift Tech': {
          collectibles: TECH_COLLECTIBLE_SETS['Hyperrift Tech'],
          stars: {},
        },
      },
    },
  },
  'Quantum Nanobot': {
    'Soccer Mode': {
      type: 'twin',
      rarity: {
        Legend: { critDamage: 80 },
        Eternal: { shieldDamage: 20, chilled: 30 },
      },
      deployedRarity: {},
      resonance: {
        100: { chilled: 25 },
        200: { shieldDamage: 10 },
        450: { critDamage: 30 },
        600: { shieldDamage: 10, chilled: 25 },
        900: { critDamage: 30 },
      },
      deployedResonance: {
        100: { chilledUptime: 1 },
        1200: { critDamage: 10 },
        1650: { shieldDamage: 10 },
        2100: { chilled: 10 },
        2550: { critDamage: 15 },
        3000: { shieldDamage: 15 },
        4500: { chilled: 15 },
        6000: { shieldDamage: 15, chilled: 15 },
        7500: { critDamage: 15 },
        9000: { critDamage: 20, chilled: 20 },
        10500: { chilled: 35 },
        12000: { shieldDamage: 20 },
        13500: { critDamage: 30, chilled: 35 },
        15000: { critDamage: 30, shieldDamage: 20 },
      },
      overload: {
        1: { chilled: 10 },
        2: { laceration: 10, critDamage: 10 },
        3: { chilled: 10 },
        4: { shieldDamage: 10 },
        5: { laceration: 10, critDamage: 20 },
        6: { chilled: 15 },
        7: { shieldDamage: 20 },
        8: { laceration: 15, critDamage: 30 },
        9: { chilled: 20 },
        10: { shieldDamage: 30 },
        11: { laceration: 20, critDamage: 35 },
        12: { chilled: 30 },
        13: { shieldDamage: 40 },
        14: { laceration: 20, critDamage: 40 },
        15: { chilled: 40 },
        16: { shieldDamage: 50 },
        17: { laceration: 25, critDamage: 45 },
        18: { chilled: 50 },
      },
      sets: {
        'Open Void Gate': {
          collectibles: TECH_COLLECTIBLE_SETS['Open Void Gate'],
          stars: {},
        },
      },
    },
    'Durian Mode': {
      type: 'twin',
      rarity: {
        Legend: { skillDamage: 75 },
        Eternal: { critDamage: 75 },
      },
      deployedRarity: {},
      resonance: {
        450: { shieldDamage: 20 },
        1200: { shieldDamage: 10 },
        2100: { shieldDamage: 10 },
        6000: { shieldDamage: 10 },
        12000: { shieldDamage: 10 },
      },
      deployedResonance: {
        300: { poisonedUptime: 1 },
        600: { skillDamage: 45 },
        900: { poisoned: 50 },
        2550: { skillDamage: 25 },
        3000: { poisoned: 15 },
        4500: { skillDamage: 30 },
        7500: { poisoned: 15 },
        9000: { poisoned: 20 },
        10500: { poisoned: 20 },
        13500: { skillDamage: 65 },
        15000: { poisoned: 30 },
      },
      overload: {
        1: { poisoned: 10 },
        2: { laceration: 5, skillDamage: 10 },
        3: { poisoned: 10 },
        4: { shieldDamage: 10 },
        5: { laceration: 5, skillDamage: 20 },
        6: { poisoned: 15 },
        7: { shieldDamage: 20 },
        8: { laceration: 10, skillDamage: 30 },
        9: { poisoned: 20 },
        10: { shieldDamage: 30 },
        11: { laceration: 10, skillDamage: 35 },
        12: { poisoned: 30 },
        13: { shieldDamage: 40 },
        14: { laceration: 10, skillDamage: 40 },
        15: { poisoned: 40 },
        16: { shieldDamage: 50 },
        17: { laceration: 10, skillDamage: 45 },
        18: { poisoned: 50 },
      },
      collectibles: { 'Pyrocore Orb': { stars: {} } },
      sets: {
        'Close to Creation': {
          collectibles: TECH_COLLECTIBLE_SETS['Close to Creation'],
          stars: {},
        },
      },
    },
  },
  'Phase Driver': {
    'Lightning Mode': {
      type: 'twin',
      rarity: {
        Legend: { critDamage: 80 },
        Eternal: { skillDamage: 80 },
      },
      deployedRarity: {},
      resonance: {
        200: { critDamage: 40 },
        450: { skillDamage: 40 },
        1650: { skillDamage: 30 },
        2550: { critDamage: 30 },
        7500: { critDamage: 20 },
        9000: { critDamage: 10, skillDamage: 30 },
        10500: { critDamage: 20 },
        13500: { skillDamage: 20 },
        15000: { critDamage: 40, skillDamage: 40 },
      },
      deployedResonance: {
        900: { vulnerability: 50 },
        4500: { vulnerability: 30 },
        7500: { vulnerability: 20 },
        12000: { vulnerability: 75 },
      },
      overload: {
        1: { critDamage: 10 },
        2: { vulnerability: 10, skillDamage: 10 },
        3: {},
        4: { critDamage: 20 },
        5: { vulnerability: 10, skillDamage: 20 },
        6: {},
        7: { critDamage: 25 },
        8: { vulnerability: 15, skillDamage: 25 },
        9: {},
        10: { critDamage: 30 },
        11: { vulnerability: 20, skillDamage: 30 },
        12: {},
        13: { critDamage: 45 },
        14: { vulnerability: 20, skillDamage: 45 },
        15: {},
        16: { critDamage: 50 },
        17: { vulnerability: 25, skillDamage: 50 },
        18: { vulnerability: 30 },
      },
      sets: {
        "Rewriting the Stars' Memories": {
          collectibles: TECH_COLLECTIBLE_SETS["Rewriting the Stars' Memories"],
          stars: {},
        },
      },
    },
    'Boomerang Mode': {
      type: 'twin',
      rarity: {
        Legend: { weakened: 50 },
        Eternal: { skillDamage: 100 },
      },
      deployedRarity: {},
      resonance: {
        450: { skillDamage: 40 },
        600: { weakened: 40 },
        900: { skillDamage: 10, weakened: 10 },
        1200: { skillDamage: 20 },
        2100: { weakened: 20 },
        6000: { skillDamage: 20 },
        7500: { weakened: 20 },
        9000: { skillDamage: 10, weakened: 10 },
        10500: { skillDamage: 20 },
        13500: { weakened: 20 },
        15000: { skillDamage: 30, weakened: 30 },
      },
      deployedResonance: {
        200: { vulnerability: 30 },
        900: { vulnerability: 20 },
        2550: { vulnerability: 20 },
        3000: { vulnerability: 20 },
        9000: { vulnerability: 20 },
        12000: { vulnerability: 40 },
        15000: { vulnerability: 25 },
      },
      overload: {
        1: { weakened: 10 },
        2: { skillDamage: 10, vulnerability: 10 },
        3: { weakened: 15 },
        4: { skillDamage: 15 },
        5: { weakened: 15, vulnerability: 15 },
        6: { skillDamage: 15 },
        7: { weakened: 20 },
        8: { skillDamage: 20, vulnerability: 25 },
        9: { weakened: 20 },
        10: { skillDamage: 20 },
        11: { weakened: 25, vulnerability: 35 },
        12: { skillDamage: 25 },
        13: { weakened: 25 },
        14: { skillDamage: 25, vulnerability: 45 },
        15: { weakened: 30 },
        16: { skillDamage: 30 },
        17: { weakened: 40, vulnerability: 50 },
        18: { skillDamage: 40 },
      },
      collectibles: {},
      sets: {
        Goldfinger: {
          collectibles: TECH_COLLECTIBLE_SETS.Goldfinger,
          stars: {
            gold: { 20: { vulnerability: 10 } },
            red: { 20: { vulnerability: 15 } },
          },
        },
      },
    },
  },
  'Exo-radicator': {
    'Guardian Mode': {
      type: 'twin',
      rarity: {
        Legend: { chilled: 70 },
        Eternal: { skillDamage: 100 },
      },
      deployedRarity: {
        Legend: { chilledUptime: 1 },
        Eternal: { lacerationUptime: 1 },
      },
      resonance: {
        300: { shieldDamage: 50 },
        450: { chilled: 30 },
        600: { skillDamage: 20 },
        900: { laceration: 20 },
        1200: { chilled: 15 },
        1650: { skillDamage: 10 },
        2100: { shieldDamage: 15 },
        2550: { chilled: 15 },
        3000: { skillDamage: 10 },
        4500: { shieldDamage: 15 },
        6000: { laceration: 10 },
        7500: { shieldDamage: 20, chilled: 10 },
        9000: { laceration: 10 },
        10500: { chilled: 20 },
        12000: { shieldDamage: 25 },
        13500: { shieldDamage: 25, chilled: 20 },
        15000: { laceration: 20, skillDamage: 20 },
      },
      deployedResonance: {
        100: { chilledUptime: 1 },
        200: { chilledUptime: 1 },
      },
      overload: {
        1: { skillDamage: 10 },
        2: { laceration: 10 },
        3: { chilled: 10 },
        4: { skillDamage: 20 },
        5: { laceration: 10, shieldDamage: 10 },
        6: { chilled: 15 },
        7: { skillDamage: 25 },
        8: { laceration: 15, shieldDamage: 20 },
        9: { chilled: 20 },
        10: { skillDamage: 35 },
        11: { laceration: 20, shieldDamage: 30 },
        12: { chilled: 25 },
        13: { skillDamage: 40 },
        14: { laceration: 25, shieldDamage: 40 },
        15: { chilled: 35 },
        16: { skillDamage: 50 },
        17: { laceration: 35, shieldDamage: 50 },
        18: { chilled: 45 },
      },
      sets: {
        'Cyber Wonderland': {
          collectibles: TECH_COLLECTIBLE_SETS['Cyber Wonderland'],
          stars: {},
        },
      },
    },
    'Laser Mode': {
      type: 'twin',
      rarity: {
        Legend: { critRate: 20, critDamage: 40 },
        Eternal: { skillDamage: 80, critDamage: 40 },
      },
      deployedRarity: {},
      resonance: {
        300: { laceration: 10 },
        600: { critDamage: 40, laceration: 15 },
        900: { skillDamage: 40 },
        1200: { critDamage: 20 },
        1650: { skillDamage: 20 },
        2100: { laceration: 10 },
        2550: { critDamage: 20 },
        3000: { laceration: 15 },
        4500: { skillDamage: 20 },
        6000: { critRate: 10, critDamage: 20 },
        9000: { critRate: 10, skillDamage: 20 },
        10500: { skillDamage: 60 },
        12000: { critRate: 20 },
        13500: { critDamage: 60 },
        15000: { laceration: 25 },
      },
      deployedResonance: {
        300: { lacerationUptime: 1 },
        450: { vulnerability: 20 },
        900: { vulnerability: 30 },
        3000: { vulnerability: 25 },
        7500: { vulnerability: 25 },
        12000: { vulnerability: 35 },
        15000: { vulnerability: 40 },
      },
      overload: {
        1: { skillDamage: 10 },
        2: { critRate: 10, vulnerability: 10 },
        3: { critDamage: 10 },
        4: { skillDamage: 15 },
        5: { critRate: 10, laceration: 10 },
        6: { critDamage: 15 },
        7: { skillDamage: 20 },
        8: { critRate: 10, vulnerability: 15 },
        9: { critDamage: 20 },
        10: { skillDamage: 25 },
        11: { critRate: 10, laceration: 15 },
        12: { critDamage: 25 },
        13: { skillDamage: 35 },
        14: { critRate: 10, laceration: 20, vulnerability: 20 },
        15: { critDamage: 35 },
        16: { skillDamage: 45 },
        17: { critRate: 10, laceration: 30, vulnerability: 30 },
        18: { critDamage: 45 },
      },
      collectibles: {},
      sets: {
        'Try all possibilities': {
          collectibles: TECH_COLLECTIBLE_SETS['Try all possibilities'],
          stars: {},
        },
      },
    },
  },
  'Hi-Gravity Pulser': {
    'Brick Mode': {
      type: 'twin',
      rarity: {
        Legend: { critDamage: 80 },
        Eternal: { weakened: 70 },
      },
      deployedRarity: {
        Eternal: { weakenedUptime: 1 },
      },
      resonance: {
        200: { shieldDamage: 20 },
        450: { critDamage: 40, damageBoss: 7.5 },
        600: { shieldDamage: 30 },
        900: { weakened: 30, damageBoss: 7.5 },
        1650: { critDamage: 15 },
        2100: { weakened: 10, damageBoss: 7.5 },
        2550: { shieldDamage: 10 },
        3000: { critDamage: 15, damageBoss: 7.5 },
        4500: { shieldDamage: 15, weakened: 10 },
        6000: { weakened: 10 },
        7500: { shieldDamage: 15, weakened: 10 },
        9000: { shieldDamage: 10 },
        10500: { weakened: 20, damageBoss: 7.5 },
        12000: { critDamage: 15, shieldDamage: 25 },
        13500: { weakened: 20, damageBoss: 7.5 },
        15000: { critDamage: 15, shieldDamage: 25 },
      },
      deployedResonance: {},
      overload: {
        1: { weakened: 10 },
        2: { skillDamage: 10, shieldDamage: 10 },
        3: { critDamage: 10 },
        4: { weakened: 10 },
        5: { skillDamage: 20, shieldDamage: 10, damageBoss: 5 },
        6: { critDamage: 20 },
        7: { weakened: 20 },
        8: { skillDamage: 40, damageBoss: 5 },
        9: { critDamage: 30 },
        10: { weakened: 30 },
        11: { shieldDamage: 20, damageBoss: 10 },
        12: { critDamage: 35 },
        13: { weakened: 40 },
        14: { skillDamage: 60, damageBoss: 10 },
        15: { critDamage: 40 },
        16: { weakened: 50 },
        17: { shieldDamage: 30, damageBoss: 15 },
        18: { critDamage: 45 },
      },
      sets: {
        'Brewing Recipe': {
          collectibles: TECH_COLLECTIBLE_SETS['Brewing Recipe'],
          stars: {},
        },
      },
    },
    'Molotov Mode': {
      type: 'twin',
      rarity: {
        Legend: { skillDamage: 50 },
        Eternal: { shieldDamage: 50, skillDamage: 30 },
      },
      deployedRarity: {
        Legend: { vulnerability: 10 },
      },
      resonance: {
        100: { poisoned: 20 },
        200: { laceration: 10 },
        300: { poisoned: 30 },
        450: { skillDamage: 20, laceration: 15 },
        600: { skillDamage: 20, shieldDamage: 30 },
        900: { poisoned: 30 },
        1650: { skillDamage: 10, shieldDamage: 10 },
        2100: { poisoned: 15 },
        2550: { laceration: 10 },
        3000: { skillDamage: 10, shieldDamage: 10 },
        4500: { laceration: 15 },
        6000: { poisoned: 15 },
        7500: { skillDamage: 10, shieldDamage: 15 },
        9000: { poisoned: 20 },
        10500: { laceration: 25, shieldDamage: 15 },
        12000: { poisoned: 25 },
        13500: { skillDamage: 30, shieldDamage: 20 },
        15000: { poisoned: 25 },
      },
      deployedResonance: {
        100: { poisonedUptime: 1 },
        200: { lacerationUptime: 1 },
        300: { vulnerability: 10 },
        900: { vulnerability: 10 },
        2100: { vulnerability: 10 },
        6000: { vulnerability: 10 },
        9000: { vulnerability: 10 },
        12000: { vulnerability: 20 },
        15000: { vulnerability: 20 },
      },
      overload: {
        1: { poisoned: 10 },
        2: { vulnerability: 10 },
        3: { skillDamage: 10 },
        4: { poisoned: 10, shieldDamage: 10 },
        5: { vulnerability: 10, laceration: 5 },
        6: { skillDamage: 20 },
        7: { poisoned: 20 },
        8: { vulnerability: 10, laceration: 10 },
        9: { skillDamage: 20, shieldDamage: 10 },
        10: { poisoned: 30 },
        11: { vulnerability: 15, laceration: 15 },
        12: { skillDamage: 30 },
        13: { poisoned: 40 },
        14: { vulnerability: 15, laceration: 20 },
        15: { skillDamage: 30, shieldDamage: 10 },
        16: { poisoned: 50 },
        17: { vulnerability: 15, laceration: 25 },
        18: { skillDamage: 40, shieldDamage: 10 },
      },
      sets: {
        'Wind Totem': {
          collectibles: TECH_COLLECTIBLE_SETS['Wind Totem'],
          stars: {
            gold: {
              10: { vulnerability: 10 },
              20: { vulnerability: 15 },
            },
          },
        },
      },
    },
  },
  'Energy Diffuser': {
    Molotov: {
      type: 'atk',
      rarity: {},
      deployedRarity: {
        Legend: { vulnerability: 10 },
      },
      deployedResonance: {
        200: { poisonedUptime: 0.25 },
        450: { vulnerability: 5 },
        600: { poisonedUptime: 0.0625 },
        1650: { poisonedUptime: 0.125 },
        2100: { poisonedUptime: 35 / 240 },
        3000: { vulnerability: 5 },
        9000: { vulnerability: 5 },
      },
      collectibles: {
        'Cyber Totem': { stars: { 5: { vulnerability: 10 } } },
        'Mystical Halo': { stars: { 5: { vulnerability: 5 } } },
      },
    },
  },
  'Hi-Maintainer': {
    Rocket: {
      type: 'def',
      rarity: {},
      deployedRarity: {},
      deployedResonance: {
        900: { chilledUptime: 1 },
      },
    },
  },
  'Precision Device': {
    Drone: {
      type: 'atk',
      rarity: {},
      deployedRarity: {},
      resonance: {},
    },
  },
  'Antimatter Generator': {
    Drill: {
      type: 'atk',
      rarity: {},
      deployedRarity: {
        Eternal: { vulnerability: 5 },
      },
    },
  },
};

function mergeRarityMaps(a?: StatMap, b?: StatMap): StatMap {
  const out: StatMap = {};
  for (const src of [a, b]) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        const key = k as StatKey;
        out[key] = (out[key] ?? 0) + v;
      }
    }
  }
  return out;
}

/**
 * 1:1 复刻 mod 913621 I.e：构建单调累计属性索引 { nums, vals }
 */
export function buildCumulativeStatIndex(raw?: Record<number, StatMap>): CumulativeStatIndex {
  if (!raw) return { nums: [], vals: [] };
  const entries = Object.entries(raw)
    .map(([k, v]) => [Number(k), v] as const)
    .filter(([k]) => Number.isFinite(k))
    .sort((a, b) => a[0] - b[0]);
  if (entries.length === 0) return { nums: [], vals: [] };

  const nums: number[] = new Array(entries.length);
  const vals: StatMap[] = new Array(entries.length);
  const acc: StatMap = {};

  for (let i = 0; i < entries.length; i++) {
    const [num, stats] = entries[i];
    if (stats) {
      for (const [k, v] of Object.entries(stats)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          const key = k as StatKey;
          acc[key] = (acc[key] ?? 0) + v;
        }
      }
    }
    nums[i] = num;
    vals[i] = { ...acc };
  }

  return { nums, vals };
}

/**
 * 1:1 复刻 mod 913621 I.j：二分查找不大于 threshold 的最新累计属性快照
 */
export function lookupCumulativeStats(
  index: CumulativeStatIndex | undefined,
  threshold: number
): StatMap | undefined {
  if (!index) return undefined;
  const { nums, vals } = index;
  const len = nums.length;
  if (len === 0 || threshold < nums[0]) return undefined;
  if (threshold >= nums[len - 1]) return vals[len - 1];

  let lo = 0;
  let hi = len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const val = nums[mid];
    if (val === threshold) return vals[mid];
    if (val < threshold) lo = mid + 1;
    else hi = mid - 1;
  }
  return vals[hi];
}

function buildModeEntry(raw: TechModeRawEntry): TechModeDatabaseEntry {
  const legendRarity = mergeRarityMaps(raw.rarity.Legend);
  const eternalRarity = mergeRarityMaps(raw.rarity.Legend, raw.rarity.Eternal);
  const legendDeployed = mergeRarityMaps(raw.deployedRarity.Legend);
  const eternalDeployed = mergeRarityMaps(raw.deployedRarity.Legend, raw.deployedRarity.Eternal);

  let collectibles: Record<string, { stars: CumulativeStatIndex }> | undefined;
  if (raw.collectibles) {
    collectibles = {};
    for (const [colName, colDef] of Object.entries(raw.collectibles)) {
      collectibles[colName] = {
        stars: buildCumulativeStatIndex(colDef.stars),
      };
    }
  }

  return {
    type: raw.type,
    rarity: {
      Legend: legendRarity,
      Eternal: eternalRarity,
    },
    deployedRarity: {
      Legend: legendDeployed,
      Eternal: eternalDeployed,
    },
    resonance: raw.resonance ? buildCumulativeStatIndex(raw.resonance) : undefined,
    deployedResonance: raw.deployedResonance
      ? buildCumulativeStatIndex(raw.deployedResonance)
      : undefined,
    overload: raw.overload ? buildCumulativeStatIndex(raw.overload) : undefined,
    collectibles,
    sets: raw.sets,
  };
}

function buildDatabaseTechs(rawMap: TechRawModeMapByPart): TechModeMapByPart {
  const out: Record<string, Record<string, TechModeDatabaseEntry>> = {};
  for (const [techId, modes] of Object.entries(rawMap)) {
    const builtModes: Record<string, TechModeDatabaseEntry> = {};
    for (const [modeId, modeRaw] of Object.entries(modes as Record<string, TechModeRawEntry>)) {
      builtModes[modeId] = buildModeEntry(modeRaw);
    }
    out[techId] = builtModes;
  }
  return out as unknown as TechModeMapByPart;
}

/**
 * 1:1 复刻 mod 149760 + mod 305754 预处理后的 DATABASE.techs
 */
export const DATABASE_TECHS: TechModeMapByPart = buildDatabaseTechs(DATABASE_TECHS_RAW);

export function getTechModeRawEntry(
  techId: TechPartId,
  mode: TechModeId
): TechModeRawEntry | undefined {
  return (DATABASE_TECHS_RAW[techId] as Partial<Record<TechModeId, TechModeRawEntry>>)[mode];
}

export function getTechModeDatabaseEntry(
  techId: TechPartId,
  mode: TechModeId
): TechModeDatabaseEntry | undefined {
  return (DATABASE_TECHS[techId] as Partial<Record<TechModeId, TechModeDatabaseEntry>>)[mode];
}

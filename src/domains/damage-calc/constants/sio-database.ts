/**
 * 《弹壳特攻队》sio-tools.exp0.dev 1:1 逆向核心常量与数学工具库
 * 对应原站模块：mod 277007 / mod 7534 / mod 151404 / mod 964332
 */

import type { GearSlotType, StatMap } from './gear-whitelist';
import type { SioGameMode } from '../types/account-profile';

export const MATCH_DURATION = 180;
export const REVIVAL_INV_DURATION = 2;
export const TOUGHENED_DURATION = 5;
export const ZEALOT_DURATION = 2;

export const LASER_MULTIPLIER = 0.5;
export const WEAKSPOT_EFFICIENCY = 0.7;
export const SS_MISC_PATH_SCALE = 133.8;

/**
 * 1:1 复刻 mod 7534 K(duration, timestamps, scale)：
 * 计算 180 秒整场战斗下，在给定时间点依次叠加层数的时间加权平均层数。
 */
export function calcTimeWeightedStacks(
  duration: number,
  timestamps: readonly number[],
  scale = 1
): number {
  if (duration <= 0) return 1;
  let prev = 0;
  let stacks = 0;
  let area = 0;
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    area += (t - prev) * stacks;
    stacks++;
    prev = t;
  }
  return ((area + (duration - prev) * stacks) / duration) * scale;
}

/**
 * 1:1 复刻 mod 7534 M(duration, revives, boostPercent)：
 * 计算复活叠加增益（永恒战衣等）的时间加权期望倍率。
 */
export function calcReviveMultiplier(
  duration: number,
  revives: readonly number[],
  boostPercent: number
): number {
  if (duration <= 0) return 1;
  const factor = 1 + boostPercent / 100;
  let prev = 0;
  let mult = 1;
  let area = 0;
  for (let i = 0; i < revives.length; i++) {
    const t = revives[i];
    area += (t - prev) * mult;
    mult *= factor;
    prev = t;
  }
  return (area + (duration - prev) * mult) / duration;
}

/**
 * 异星神炼 15s / 10s 冷却条件下的 180 秒整场时间加权平均叠层数与异常增伤值
 * - CD=15s: timestamps [17, 32, 47, 62, 77, 92] => 4.183333... 层, 异常增伤 146.416667%
 * - CD=10s: timestamps [12, 22, 32, 42, 52, 62] => 4.766667... 层, 异常增伤 166.833333%
 */
export const TRANSMUTE_CD_15 = calcTimeWeightedStacks(MATCH_DURATION, [17, 32, 47, 62, 77, 92]);
export const TRANSMUTE_CD_10 = calcTimeWeightedStacks(MATCH_DURATION, [12, 22, 32, 42, 52, 62]);
export const TRANSMUTE_EFFECT_15 = 35 * TRANSMUTE_CD_15;
export const TRANSMUTE_EFFECT_10 = 35 * TRANSMUTE_CD_10;

export const TRANSMUTE_EFFECT_KEYS = ['chilled', 'poisoned', 'weakened'] as const;
export type TransmuteEffectStatKey = (typeof TRANSMUTE_EFFECT_KEYS)[number];

export interface SioTransmuteCondition {
  level: number;
  icon: string;
  cd: 10 | 15;
  skills?: readonly string[];
  crit?: boolean;
  /** 纯首领战（远征/回响）中均无法触发（如击杀小怪） */
  bossUnavailable?: boolean;
  /** 仅远征模式（LME）中无法触发，回响（EE）可正常触发（如拾取经验豆） */
  lmeUnavailable?: boolean;
}

/**
 * 1:1 依据 5.5.0 官方解包表 SurpassLevel.csv + SurpassTrigger.csv 的全 6 部位完整触发条件（每部位 5 项：1/1/2/6/10 星解锁）
 */
export const SIO_TRANSMUTE_CONDITIONS: Record<GearSlotType, readonly SioTransmuteCondition[]> = {
  Weapon: [
    { level: 1, icon: 'items/twin_lance_v', cd: 15 },
    { level: 1, icon: 'skill/forcefield_mode_e', cd: 15, skills: ['Forcefield Mode', 'Forcefield'] },
    { level: 2, icon: 'monster_boss', cd: 15, bossUnavailable: true },
    { level: 6, icon: 'skill/drone_mode_e', cd: 10, skills: ['Drone Mode', 'Drone'] },
    { level: 10, icon: 'items/twin_lance_e', cd: 10 },
  ],
  Armor: [
    { level: 1, icon: 'stats/shield_up', cd: 15 },
    { level: 1, icon: 'skill/boomerang_mode_e', cd: 15, skills: ['Boomerang Mode', 'Boomerang'] },
    { level: 2, icon: 'stats/shield_percent', cd: 15 },
    { level: 6, icon: 'skill/lightning_mode_e', cd: 10, skills: ['Lightning Mode', 'Lightning'] },
    { level: 10, icon: 'stats/shield_percent', cd: 10 },
  ],
  Necklace: [
    { level: 1, icon: 'items/judgment_necklace', cd: 15 },
    { level: 1, icon: 'skill/soccer_mode_e', cd: 15, skills: ['Soccer Mode', 'Soccer Ball'] },
    { level: 2, icon: 'exp_bean', cd: 15, lmeUnavailable: true },
    { level: 6, icon: 'skill/durian_mode_e', cd: 10, skills: ['Durian Mode', 'Durian'] },
    { level: 10, icon: 'lv20_badge', cd: 10 },
  ],
  Belt: [
    { level: 1, icon: 'items/stardust_sash', cd: 15 },
    { level: 1, icon: 'skill/rocket_mode_e', cd: 15, skills: ['Rocket Mode', 'Rocket', 'RPG'] },
    { level: 2, icon: 'items/stardust_sash', cd: 15 },
    { level: 6, icon: 'skill/drill_shot_mode_e', cd: 10, skills: ['Drill Shot Mode', 'Drill Shot'] },
    { level: 10, icon: 'pets/skills/atk', cd: 10 },
  ],
  Gloves: [
    { level: 1, icon: 'monster_boss', cd: 15, bossUnavailable: true },
    { level: 1, icon: 'skill/guardian_mode_e', cd: 15, skills: ['Guardian Mode', 'Guardian'] },
    { level: 2, icon: 'pets/skills/motivation', cd: 15, crit: true },
    { level: 6, icon: 'skill/laser_mode_e', cd: 10, skills: ['Laser Mode', 'Laser'] },
    { level: 10, icon: 'pets/skills/motivation', cd: 10, crit: true },
  ],
  Boots: [
    { level: 1, icon: 'items/glacial_warboots', cd: 15 },
    { level: 1, icon: 'skill/brick_mode_e', cd: 15, skills: ['Brick Mode', 'Brick'] },
    { level: 2, icon: 'skill/ice_arrow', cd: 15 },
    { level: 6, icon: 'skill/molotov_mode_e', cd: 10, skills: ['Molotov Mode', 'Molotov'] },
    { level: 10, icon: 'mine_crystal', cd: 10 },
  ],
};

/**
 * 1:1 复刻 mod 151404 allowedTransmuteConditions & bestTransmuteCondition
 * 返回最优可用触发条件在数组中的下标（0-based）；无可用条件返回 -1。
 */
export function allowedTransmuteConditions(
  slot: GearSlotType,
  xLevel: number,
  hasSkill: (skillName: string) => boolean,
  gameMode: SioGameMode = 'lme'
): Array<SioTransmuteCondition & { key: number }> {
  const list = SIO_TRANSMUTE_CONDITIONS[slot] ?? [];
  const result: Array<SioTransmuteCondition & { key: number }> = [];
  for (let i = 0; i < list.length; i++) {
    const cond = list[i];
    if (
      cond.level <= xLevel &&
      !cond.bossUnavailable &&
      !(cond.lmeUnavailable && gameMode !== 'ee') &&
      (!cond.skills || cond.skills.some(hasSkill))
    ) {
      result.push({ ...cond, key: i });
    }
  }
  return result;
}

export function bestTransmuteCondition(
  slot: GearSlotType,
  xLevel: number,
  hasSkill: (skillName: string) => boolean,
  noCrit = false,
  gameMode: SioGameMode = 'lme'
): number {
  const allowed = allowedTransmuteConditions(slot, xLevel, hasSkill, gameMode);
  let best: (SioTransmuteCondition & { key: number }) | null = null;
  for (let i = 0; i < allowed.length; i++) {
    const cand = allowed[i];
    if (noCrit && cand.crit) continue;
    if (!best) {
      best = cand;
      continue;
    }
    if (cand.cd < best.cd) {
      best = cand;
    } else if (cand.cd === best.cd) {
      // 同冷却优先选择无前置技能依赖（自带/通用）或更高阶无条件触发项
      const bestHasSkill = Boolean(best.skills?.length);
      const candHasSkill = Boolean(cand.skills?.length);
      if (bestHasSkill && !candHasSkill) {
        best = cand;
      } else if (bestHasSkill === candHasSkill && cand.level >= 10) {
        best = cand;
      }
    }
  }
  return best ? best.key : -1;
}

export function getTransmuteCdValue(cd?: number): number {
  if (cd === 15) return TRANSMUTE_CD_15;
  if (cd) return TRANSMUTE_CD_10;
  return 0;
}

export function getTransmuteEffectValue(cd?: number): number {
  if (cd === 15) return TRANSMUTE_EFFECT_15;
  if (cd) return TRANSMUTE_EFFECT_10;
  return 0;
}

/**
 * 1:1 复刻 mod 151404 BASE_DAMAGE（用于 damage 模式下的各技能伤害权重）
 */
export const SIO_BASE_DAMAGE: Record<string, number> = {
  ssWeapon: 148.02,
  taloxaOverload: 1634.416,
  crimsonBat: 3545.66,
  wolfclaw: 2500,
  Taloxa: 1,
  Joey: 1,
  Metalia: 28.4,
  'Master Yang': 57.2,
  King: 112.03,
  Common: 54.72,
  Drone: 26.21,
  Molotov: 38,
  'Molotov Mode': 40.92 * 1.07,
  Drill: 50.02,
  Rocket: 31.66,
  'Durian Mode': 9.38,
  'Soccer Mode': 19.7,
  'Drone Mode': 48.22,
  'Forcefield Mode': 18.94,
  'Drill Shot Mode': 46.21,
  'Rocket Mode': 49.04,
  'Lightning Mode': 56.9856,
  'Boomerang Mode': 24.36,
  'Guardian Mode': 18.94,
  'Laser Mode': 38.16 * 0.63,
  'Brick Mode': 70,
};

export type EeBossKey = 'normal' | 'boar' | 'shark' | 'mechascout' | 'soldier';

/**
 * 1:1 复刻 mod 151404 EE_BOSS_DAMAGE_SCALE（回响 Boss 对指定技能的伤害系数）
 */
export const EE_BOSS_DAMAGE_SCALE: Record<
  EeBossKey | (string & {}),
  Partial<Record<string, number>> | undefined
> = {
  normal: {},
  shark: { 'Lightning Mode': 0.4 },
  boar: { 'Lightning Mode': 0.65 },
  mechascout: { 'Lightning Mode': 0.45 },
  soldier: { 'Lightning Mode': 0.4 },
};

/**
 * 1:1 复刻 mod 964332 PASSIVE_POOLING（局内被动技能加成池）
 */
export const SIO_PASSIVE_POOLING: Record<string, Record<string, (val: number) => number>> = {
  'Exo Bracer': {
    ssWeapon: (e) => 1 + -0.025 * e,
    'Lightning Mode': (e) => 1 + -0.0177 * e,
    Drill: (e) => 1 + 0.3636 * e,
    Rocket: (e) => 1 + 0.0583 * e,
    'Rocket Mode': (e) => 1 + 0.0583 * e,
    Molotov: (e) => 1 + 0.1 * e,
    'Soccer Mode': (e) => 1 + 0.1934 * e,
    'Laser Mode': (e) => 1 + e,
  },
  'Ammo Thruster': {
    ssWeapon: (e) => 1 + 0.025 * e,
    Drone: (e) => 1 + 0.1111 * e,
    'Lightning Mode': (e) => 1 + 0.0267 * e,
    Drill: (e) => 1 + 0.3922 * e,
    Rocket: (e) => 1 + 0.065 * e,
    'Rocket Mode': (e) => 1 + 0.065 * e,
    'Soccer Mode': (e) => 1 + 0.1116 * e,
    'Laser Mode': (e) => 1 + e,
  },
  'HE Fuel': {
    ssWeapon: (e) => 1 + 0.03 * e,
    Drone: (e) => 1 + 0.0783 * e,
    Molotov: (e) => 1 + 0.8 * e,
    'Durian Mode': (e) => 1 + 0.1667 * e,
    'Soccer Mode': (e) => 1 + 0.02 * e,
    'Boomerang Mode': (e) => 1 + 0.0617 * e,
    'Laser Mode': (e) => 1 + e,
  },
  'Energy Cube': {
    ssWeapon: (e) => e,
    'Lightning Mode': (e) => e,
    Rocket: (e) => e,
    'Rocket Mode': (e) => e,
    Molotov: (e) => e,
    'Molotov Mode': (e) => e,
    'Durian Mode': (e) => e,
    'Soccer Mode': (e) => e,
    'Boomerang Mode': (e) => e,
    'Guardian Mode': (e) => e,
    'Laser Mode': (e) => e,
    'Brick Mode': (e) => e,
  },
};

export type PassivePoolKey = 'Exo Bracer' | 'Ammo Thruster' | 'HE Fuel' | 'Energy Cube';

export const PASSIVE_POOL_ORDER: readonly PassivePoolKey[] = [
  'Exo Bracer',
  'Ammo Thruster',
  'HE Fuel',
  'Energy Cube',
];

/**
 * 1:1 复刻 mod 964332 PASSIVE_AFFECTED_SKILLS & SKILL_TO_POOL_INDEX
 */
export const PASSIVE_AFFECTED_SKILLS: readonly string[] = Object.values(SIO_PASSIVE_POOLING)
  .flatMap((entry) => Object.keys(entry))
  .filter((skill, idx, arr) => arr.indexOf(skill) === idx);

export const PASSIVE_POOL_SIZE = PASSIVE_AFFECTED_SKILLS.length * PASSIVE_POOL_ORDER.length;

export const SKILL_TO_POOL_INDEX: Record<string, Record<PassivePoolKey, number>> =
  Object.fromEntries(
    PASSIVE_AFFECTED_SKILLS.map((skill, sIdx) => [
      skill,
      Object.fromEntries(
        PASSIVE_POOL_ORDER.map((passive, pIdx) => [
          passive,
          sIdx * PASSIVE_POOL_ORDER.length + pIdx,
        ])
      ),
    ])
  ) as Record<string, Record<PassivePoolKey, number>>;

export const PASSIVE_SS_WEAPON_SKILL_IDX = PASSIVE_AFFECTED_SKILLS.indexOf('ssWeapon');

export const PASSIVE_SKILL_POOL_EB = Int32Array.from(
  PASSIVE_AFFECTED_SKILLS.map((skill) => SKILL_TO_POOL_INDEX[skill]['Exo Bracer'])
);
export const PASSIVE_SKILL_POOL_AT = Int32Array.from(
  PASSIVE_AFFECTED_SKILLS.map((skill) => SKILL_TO_POOL_INDEX[skill]['Ammo Thruster'])
);
export const PASSIVE_SKILL_POOL_HF = Int32Array.from(
  PASSIVE_AFFECTED_SKILLS.map((skill) => SKILL_TO_POOL_INDEX[skill]['HE Fuel'])
);
export const PASSIVE_SKILL_POOL_EC = Int32Array.from(
  PASSIVE_AFFECTED_SKILLS.map((skill) => SKILL_TO_POOL_INDEX[skill]['Energy Cube'])
);

/**
 * 1:1 复刻 sio-tools DATABASE.ee 局内回响技能槽加成 (mod 305754 & mod 78304)
 */
export const SIO_EE_SKILL_SLOTS: readonly (readonly { name: string; stats: StatMap }[])[] = [
  [
    { name: 'Laceration', stats: { laceration: 50 } },
    { name: 'Laceration: Dull Edge', stats: { laceration: 80, critDamage: -50 } },
    { name: 'Laceration: Energy Drain', stats: { laceration: 80, skillDamage: -50 } },
    {
      name: 'Laceration: Imbalance',
      stats: { laceration: 100, weakened: -30, poisoned: -30, chilled: -30 },
    },
    { name: 'Laceration: Armor Shatter', stats: { laceration: 80, shieldDamage: -40 } },
    { name: 'Divine Fire', stats: { divineFire: 50 } },
    { name: 'Divine Fire: Dull Edge', stats: { divineFire: 80, critDamage: -50 } },
    { name: 'Divine Fire: Energy Drain', stats: { divineFire: 80, skillDamage: -50 } },
    {
      name: 'Divine Fire: Imbalance',
      stats: { divineFire: 100, weakened: -30, poisoned: -30, chilled: -30 },
    },
    { name: 'Divine Fire: Armor Shatter', stats: { divineFire: 80, shieldDamage: -40 } },
    { name: 'Headhunter', stats: { damageBoss: 25 } },
    { name: 'Headhunter: Dull Edge', stats: { damageBoss: 40, critDamage: -40 } },
    { name: 'Headhunter: Energy Drain', stats: { damageBoss: 40, skillDamage: -40 } },
    {
      name: 'Headhunter: Imbalance',
      stats: { damageBoss: 50, weakened: -30, poisoned: -30, chilled: -30 },
    },
    { name: 'Headhunter: Armor Shatter', stats: { damageBoss: 50, shieldDamage: -30 } },
    { name: 'Xeno Pet', stats: { xenoSkillDamage: 25 } },
    { name: 'Xeno Pet: Dull Edge', stats: { xenoSkillDamage: 40, critDamage: -40 } },
    { name: 'Xeno Pet: Energy Drain', stats: { xenoSkillDamage: 40, skillDamage: -40 } },
    {
      name: 'Xeno Pet: Imbalance',
      stats: { xenoSkillDamage: 50, weakened: -30, poisoned: -30, chilled: -30 },
    },
    { name: 'Xeno Pet: Armor Shatter', stats: { xenoSkillDamage: 50, shieldDamage: -30 } },
    { name: 'Transmute', stats: { damageTransmute: 15 } },
    { name: 'Transmute: Dull Edge', stats: { damageTransmute: 30, critDamage: -30 } },
    { name: 'Transmute: Energy Drain', stats: { damageTransmute: 30, skillDamage: -30 } },
    {
      name: 'Transmute: Imbalance',
      stats: { damageTransmute: 40, weakened: -30, poisoned: -30, chilled: -30 },
    },
    { name: 'Transmute: Armor Shatter', stats: { damageTransmute: 40, shieldDamage: -30 } },
  ],
  [{ name: 'Omnipower Part', stats: {} }],
  [
    { name: 'Laceration: Headhunter', stats: { damageBoss: 30 } },
    { name: 'Divine Fire: Headhunter', stats: { damageBoss: 30 } },
    { name: 'Headhunter: Transmute', stats: { damageTransmute: 30 } },
    { name: 'Xeno Pet: Transmute', stats: { damageTransmute: 30 } },
    { name: 'Knowledge is Power', stats: { skillDamage: 50 } },
  ],
  [
    { name: 'Death Towards Life', stats: { damageDealt: 20 } },
    { name: 'Breath of Fresh Air', stats: { damageDealt: 20 } },
    { name: 'Treasure Hunter', stats: { skillDamage: 100 } },
    {
      name: 'Major Fortune',
      stats: { skillDamage: 30 + ((MATCH_DURATION - 60) / MATCH_DURATION) * 70 },
    },
  ],
] as const;

export function calcEeSkillStats(eeSkills: readonly number[] | undefined): StatMap {
  const out: StatMap = {};
  if (!eeSkills || eeSkills.length === 0) return out;
  for (let slotIdx = 0; slotIdx < eeSkills.length; slotIdx++) {
    const choiceIdx = eeSkills[slotIdx];
    const entry = SIO_EE_SKILL_SLOTS[slotIdx]?.[choiceIdx];
    if (!entry) continue;
    for (const [k, v] of Object.entries(entry.stats)) {
      if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
        const key = k as keyof StatMap;
        out[key] = (out[key] ?? 0) + v;
      }
    }
  }
  return out;
}

/**
 * 1:1 复刻 sio-tools DATABASE.baseStats（标准零值空基线）
 */
export const SIO_BASE_STATS = {
  critDamage: 200,
  poisonedUptime: 0,
  weakenedUptime: 0,
  chilledUptime: 0,
  lacerationUptime: 0,
  divineFireUptime: 0,
  shieldDamageUptime: 1,
  voidNeckBoostUptime: 1,
} as const;

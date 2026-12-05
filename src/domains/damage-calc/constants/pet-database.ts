/**
 * 《弹壳特攻队》异世宠物（Xeno Pets）1:1 数值与消耗数据库
 * 严格对齐 sio-tools.exp0.dev DATABASE.pets / xenoPetAwakening / XENO_SKILLS_MILESTONES
 */

import type { StatKey } from './stat-keys';

export type XenoPetId =
  | 'Capy'
  | 'Crucker'
  | 'Puffo'
  | 'King Blizzblast'
  | 'Nutjob'
  | 'Gourmeow'
  | 'Umbral Soul';

export type XenoSkillId =
  | 'xenoResChance'
  | 'xenoResDamage'
  | 'shieldDamage'
  | 'poisoned'
  | 'weakened'
  | 'chilled'
  | 'atkPercent';

export type PartialPetStats = Partial<Record<StatKey, number>>;

export interface XenoPetDefinition {
  id: XenoPetId;
  nameZh: string;
  icon: string;
  baseDamage: number;
  /** 出战星级阈值词条（含 0/4/10 星） */
  stars: Partial<Record<number, PartialPetStats>>;
  /** 全局满星光环词条（10 星生效，不限是否出战） */
  globalStars: Partial<Record<number, PartialPetStats>>;
  /** 各星级（0..10）基础技能伤害系数 */
  damage: readonly number[];
}

export interface XenoSkillMeta {
  id: XenoSkillId;
  nameZh: string;
  shortZh: string;
  icon: string;
  /** 按所挂载异宠星级（0..10）动态变化的技能数值（百分比） */
  milestones: readonly number[];
}

export const MAX_XENO_PET_STARS = 10;
export const XENO_ASSIST_SLOT_COUNT = 6;
export const XENO_SKILLS_PER_SLOT = 4;

export const XENO_PET_IDS: readonly XenoPetId[] = [
  'Umbral Soul',
  'Capy',
  'Crucker',
  'Puffo',
  'King Blizzblast',
  'Nutjob',
  'Gourmeow',
] as const;

export const XENO_SKILL_IDS: readonly XenoSkillId[] = [
  'xenoResChance',
  'xenoResDamage',
  'shieldDamage',
  'poisoned',
  'weakened',
  'chilled',
  'atkPercent',
] as const;

/** 每星增量：异宠核心 [0..10] */
export const XENO_PET_CORE_COST_STEP: readonly number[] = [
  0, 0, 1, 1, 2, 3, 4, 6, 8, 10, 15,
];

/** 累计消耗：异宠核心 [0..10] */
export const XENO_PET_CORE_COST_CUMULATED: readonly number[] = [
  0, 0, 1, 2, 4, 7, 11, 17, 25, 35, 50,
];

/** 每星增量：觉醒水晶 [0..10] */
export const XENO_PET_CRYSTAL_COST_STEP: readonly number[] = [
  0, 10, 20, 40, 60, 60, 60, 60, 60, 60, 60,
];

/** 累计消耗：觉醒水晶 [0..10] */
export const XENO_PET_CRYSTAL_COST_CUMULATED: readonly number[] = [
  0, 10, 30, 70, 130, 190, 250, 310, 370, 430, 490,
];

/** 6 个助战槽位解锁所需的累计异宠核心数（前 2 槽 0 核解锁，第 3~6 槽分别 21/50/90/150 核） */
export const XENO_SUPPORT_SLOTS_CORES: readonly number[] = [0, 0, 21, 50, 90, 150];

/** 异宠星级对应的好感度上限可提供同步率增量（供参考） */
export const XENO_STAR_SYNC_RATE: readonly number[] = [
  5, 10, 15, 20, 25, 35, 45, 55, 75, 105, 135,
];

/** 10 行全员觉醒星级联动表：第 i 行统计「达到 (i+1) 星及以上的异宠只数（0..7）」 */
export const XENO_PET_AWAKENING_ROWS: readonly {
  starThreshold: number;
  stat: StatKey;
  values: readonly number[];
}[] = [
  { starThreshold: 1, stat: 'skillDamage', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 2, stat: 'critDamage', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 3, stat: 'xenoResDamage', values: [0, 1, 2, 3, 4, 5, 5, 5] },
  { starThreshold: 4, stat: 'chilled', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 5, stat: 'poisoned', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 6, stat: 'weakened', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 7, stat: 'xenoResDamage', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 8, stat: 'shieldDamage', values: [0, 2, 4, 6, 8, 10, 10, 10] },
  { starThreshold: 9, stat: 'xenoSyncRate', values: [0, 5, 10, 15, 20, 20, 25, 25] },
  { starThreshold: 10, stat: 'xenoResDamage', values: [0, 3, 6, 9, 12, 15, 15, 15] },
];

export const XENO_SKILL_META: Record<XenoSkillId, XenoSkillMeta> = {
  xenoResChance: {
    id: 'xenoResChance',
    nameZh: '共鸣增幅',
    shortZh: '共鸣增幅',
    icon: '/game-assets/pets/skills/xeno-passive-trigger-rate.png',
    milestones: [3, 3, 6, 6, 9, 9, 15, 15, 22.5, 22.5, 30],
  },
  xenoResDamage: {
    id: 'xenoResDamage',
    nameZh: '共鸣伤害',
    shortZh: '共鸣伤害',
    icon: '/game-assets/pets/skills/xeno-passive-dmg-up.png',
    milestones: [3, 3, 6, 6, 9, 9, 15, 15, 22.5, 22.5, 30],
  },
  shieldDamage: {
    id: 'shieldDamage',
    nameZh: '护盾增伤',
    shortZh: '护盾增伤',
    icon: '/game-assets/pets/skills/xeno-passive-shield-dmg.png',
    milestones: [4, 4, 8, 8, 12, 12, 20, 20, 30, 30, 40],
  },
  poisoned: {
    id: 'poisoned',
    nameZh: '中毒增伤',
    shortZh: '中毒增伤',
    icon: '/game-assets/pets/skills/xeno-passive-poison-dmg.png',
    milestones: [5, 5, 10, 10, 15, 15, 25, 25, 37.5, 37.5, 50],
  },
  weakened: {
    id: 'weakened',
    nameZh: '虚弱增伤',
    shortZh: '虚弱增伤',
    icon: '/game-assets/pets/skills/xeno-passive-weak-dmg.png',
    milestones: [5, 5, 10, 10, 15, 15, 25, 25, 37.5, 37.5, 50],
  },
  chilled: {
    id: 'chilled',
    nameZh: '冰缓增伤',
    shortZh: '冰缓增伤',
    icon: '/game-assets/pets/skills/xeno-passive-chill.png',
    milestones: [5, 5, 10, 10, 15, 15, 25, 25, 37.5, 37.5, 50],
  },
  atkPercent: {
    id: 'atkPercent',
    nameZh: '攻击加成',
    shortZh: '攻击加成',
    icon: '/game-assets/pets/skills/xeno-passive-atk-pct.png',
    milestones: [4, 4, 8, 8, 12, 12, 20, 20, 30, 30, 40],
  },
};

export const XENO_PET_DATABASE: Record<XenoPetId, XenoPetDefinition> = {
  Capy: {
    id: 'Capy',
    nameZh: '卡皮巴拉',
    icon: '/game-assets/pets/avatars/capybara.png',
    baseDamage: 188.26,
    stars: { 4: { skillDamage: 40 }, 10: { skillDamage: 40 } },
    globalStars: { 10: { skillDamage: 50, xenoSkillDamage: 60 } },
    damage: [6, 9.18, 11.808, 16.409, 17.026, 27.717, 39.942, 47.529, 78.247, 87.172, 96.089],
  },
  Crucker: {
    id: 'Crucker',
    nameZh: '咕咕鸡',
    icon: '/game-assets/pets/avatars/clucker.png',
    baseDamage: 158.7,
    stars: { 4: { critRate: 15, critDamage: 40 }, 10: { critRate: 15, critDamage: 40 } },
    globalStars: { 10: { critDamage: 50, xenoSkillDamage: 60 } },
    damage: [2.6, 4.264, 6.182, 9.768, 14.36, 25.417, 40.668, 50.021, 76.032, 91.239, 109.487],
  },
  Puffo: {
    id: 'Puffo',
    nameZh: '噗噗豚',
    icon: '/game-assets/pets/avatars/puffo.png',
    baseDamage: 308.67,
    stars: {
      0: { poisonedUptime: 1, weakenedUptime: 1 },
      4: { poisoned: 70 },
      10: { weakened: 70 },
    },
    globalStars: { 10: { poisoned: 30, xenoSkillDamage: 60 } },
    damage: [2.079, 2.426, 2.973, 3.475, 5.473, 6.828, 10.75, 11.912, 23.626, 24.648, 24.932],
  },
  'King Blizzblast': {
    id: 'King Blizzblast',
    nameZh: '雪炮冰王',
    icon: '/game-assets/pets/avatars/snow-king.png',
    baseDamage: 198.74,
    stars: {
      0: { chilledUptime: 1 },
      4: { chilled: 70, damageBoss: 2 },
      10: { chilled: 70, damageBoss: 3 },
    },
    globalStars: { 10: { chilled: 30, xenoSkillDamage: 60 } },
    damage: [2.743, 4.498, 9.728, 13.699, 23.523, 30.817, 52.087, 59.403, 74.119, 78.276, 98.884],
  },
  Nutjob: {
    id: 'Nutjob',
    nameZh: '坚果探员',
    icon: '/game-assets/pets/avatars/nutjob.png',
    baseDamage: 300,
    stars: {
      0: { weakenedUptime: 1 },
      4: { weakened: 75, damageBoss: 4 },
      10: { weakened: 75, damageBoss: 6 },
    },
    globalStars: { 10: { weakened: 30, xenoSkillDamage: 60 } },
    damage: [12.24, 17.047, 23.74, 26.607, 29.438, 40.478, 50.996, 54.094, 59.611, 62.441, 70.948],
  },
  Gourmeow: {
    id: 'Gourmeow',
    nameZh: '加肥喵',
    icon: '/game-assets/pets/avatars/gourmeow.png',
    baseDamage: 300,
    stars: {
      4: { shieldDamage: 50, damageBoss: 7 },
      10: { shieldDamage: 50, damageBoss: 8 },
    },
    globalStars: { 10: { shieldDamage: 25, xenoSkillDamage: 60 } },
    damage: [12.24, 17.047, 23.74, 26.607, 29.438, 40.478, 50.996, 54.094, 59.611, 62.441, 70.948],
  },
  'Umbral Soul': {
    id: 'Umbral Soul',
    nameZh: '幽影之魂',
    icon: '/game-assets/pets/avatars/umbral-soul.png',
    baseDamage: 260,
    stars: {
      4: { vulnerability: 60, damageBoss: 10 },
      10: { vulnerability: 60, damageBoss: 10 },
    },
    globalStars: { 10: { laceration: 20, xenoSkillDamage: 60 } },
    damage: [12.24, 17.047, 23.74, 26.607, 29.438, 40.478, 50.996, 54.094, 59.611, 62.441, 70.948],
  },
};

export function isXenoPetId(value: unknown): value is XenoPetId {
  return typeof value === 'string' && value in XENO_PET_DATABASE;
}

export function isXenoSkillId(value: unknown): value is XenoSkillId {
  return typeof value === 'string' && value in XENO_SKILL_META;
}

export function getXenoSkillValue(skillId: XenoSkillId | null, petStars: number): number {
  if (!skillId) return 0;
  const clamped = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(petStars || 0)));
  return XENO_SKILL_META[skillId]?.milestones[clamped] ?? 0;
}

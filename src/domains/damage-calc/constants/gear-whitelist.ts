/**
 * 《弹壳特攻队》装备核心优化器 - 9件指定装备白名单与核心消耗数据表
 *
 * 严格遵循业务边界：
 * - 6件 SS 装备：双绝枪、天启战衣、神罚项链、星辰束腰、月殇护手、冰霜战靴
 * - 3件 S 装备：破坏者徽记（破坏项链）、破坏者手甲（破坏手套）、扭曲腰带（混乱腰带）
 * - 明确剔除：永恒战衣 (Eternal Suit)、破坏者具足 (Voidwaker Treads / 破坏鞋)
 */

import type { StatKey } from './stat-keys';

export type GearSlotType = 'Weapon' | 'Necklace' | 'Gloves' | 'Armor' | 'Belt' | 'Boots';

export const GEAR_SLOT_ORDER: readonly GearSlotType[] = [
  'Weapon',
  'Necklace',
  'Gloves',
  'Armor',
  'Belt',
  'Boots',
] as const;

export const GEAR_SLOT_LABELS_ZH: Record<GearSlotType, string> = {
  Weapon: '武器',
  Necklace: '项链',
  Gloves: '手套',
  Armor: '战衣',
  Belt: '腰带',
  Boots: '战靴',
};

export type WhitelistedGearId =
  | 'Twin Lance'
  | 'Evervoid Armor'
  | 'Judgment Necklace'
  | 'Voidwaker Emblem'
  | 'Stardust Sash'
  | 'Twisting Belt'
  | 'Moonscar Bracer'
  | 'Voidwaker Handguards'
  | 'Glacial Warboots';

export const EXCLUDED_GEAR_IDS = ['Eternal Suit', 'Voidwaker Treads'] as const;

export type StatMap = Partial<Record<StatKey, number>>;

export interface GearDefinition {
  id: WhitelistedGearId;
  nameZh: string;
  shortNameZh: string;
  slot: GearSlotType;
  rarity: 'SS' | 'S';
  iconUrl: string;
  baseAtk?: number;
  atkGrowth?: number;
  coreType?: 'e' | 'v' | 'c';
  baseStats: StatMap;
  af: {
    /** S级装备神铸 AF1~AF3 */
    base?: Record<number, StatMap>;
    /** SS级永恒神铸 E1~E5 */
    e?: Record<number, StatMap>;
    /** SS级破坏神铸 V1~V5 */
    v?: Record<number, StatMap>;
    /** SS级混乱融合 C1~C10 */
    c?: Record<number, StatMap>;
    /** SS级混乱融合总星数 (CFP) 全局里程碑加成 (挂载在双绝枪上触发) */
    cfp?: Record<number, StatMap>;
    /** SS级异星神炼 x1~x12 (对应游戏内 XT1~XT6 阶段词条) */
    x?: Record<number, StatMap>;
  };
  /** 关键词条简述（用于UI卡片展示） */
  highlightsZh: string[];
}

/**
 * 累计神器核心消耗表 (复刻自 41065)
 * E0~E5: 单步 [0, 1, 2, 3, 5, 8] -> 累计 [0, 1, 3, 6, 11, 19]
 * V0~V5: 单步 [0, 1, 2, 3, 5, 8] -> 累计 [0, 1, 3, 6, 11, 19]
 * C0~C10: 单步 [0, 1, 2, 3, 3, 4, 4, 6, 6, 8, 8] -> 累计 [0, 1, 3, 6, 9, 13, 17, 23, 29, 37, 45]
 */
export const CUMULATIVE_RELIC_CORES = {
  e: [0, 1, 3, 6, 11, 19] as const,
  v: [0, 1, 3, 6, 11, 19] as const,
  c: [0, 1, 3, 6, 9, 13, 17, 23, 29, 37, 45] as const,
};

/**
 * 累计基础永恒/破坏/混乱核心（材料）消耗表 (复刻自 41065 D)
 * E0~E5: 单步 [0, 10, 20, 40, 60, 80] -> 累计 [0, 10, 30, 70, 130, 210]
 * V0~V5: 单步 [0, 10, 20, 40, 60, 80] -> 累计 [0, 10, 30, 70, 130, 210]
 * C0~C10: 单步 [0, 20, 20, 50, 50, 100, 100, 150, 150, 200, 200] -> 累计 [0, 20, 40, 90, 140, 240, 340, 490, 640, 840, 1040]
 */
export const CUMULATIVE_MATERIAL_CORES = {
  base: [0, 5, 15, 35] as const,
  e: [0, 10, 30, 70, 130, 210] as const,
  v: [0, 10, 30, 70, 130, 210] as const,
  c: [0, 20, 40, 90, 140, 240, 340, 490, 640, 840, 1040] as const,
};

/**
 * 异星神炼 (Transmute / x0~x13) 累计神炼核心消耗表 (复刻自 41065 S & L)
 * 单步 S: [0, 1, 1, 2, 2, 4, 4, 4, 6, 6, 6, 8, 8, 8]
 * 累计 L: [0, 1, 2, 4, 6, 10, 14, 18, 24, 30, 36, 44, 52, 60]
 */
export const CUMULATIVE_TRANSMUTE_CORES = [
  0, 1, 2, 4, 6, 10, 14, 18, 24, 30, 36, 44, 52, 60,
] as const;

/**
 * 异星神炼 (x0~x13) 额外消耗的永恒/破坏核心材料 (复刻自 41065 O)
 */
export const CUMULATIVE_TRANSMUTE_MATERIAL_CORES = {
  e: [0, 40, 80, 80, 160, 160, 260, 260, 410, 410, 560, 560, 810, 810] as const,
  v: [0, 0, 0, 80, 80, 180, 180, 280, 280, 430, 430, 680, 680, 930] as const,
};

/**
 * 累计黄色 S 级装备狗粮（所需材料总数）消耗表 (1:1 复刻自 41065 Ai)
 * base (AF0~AF3): 单步 [0, 1, 1, 1] -> 累计 [0, 1, 2, 3]
 * e (E0~E5): 单步 [0, 1, 1, 2, 2, 6] -> 累计 [0, 1, 2, 4, 6, 12]
 * v (V0~V5): 单步 [0, 1, 1, 2, 2, 6] -> 累计 [0, 1, 2, 4, 6, 12]
 * c (C0~C10): 单步 [0, 1, 1, 1, 1, 2, 2, 6, 6, 6, 6] -> 累计 [0, 1, 2, 3, 4, 6, 8, 14, 20, 26, 32]
 */
export const CUMULATIVE_FODDER_ITEMS = {
  base: [0, 1, 2, 3] as const,
  e: [0, 1, 2, 4, 6, 12] as const,
  v: [0, 1, 2, 4, 6, 12] as const,
  c: [0, 1, 2, 3, 4, 6, 8, 14, 20, 26, 32] as const,
};

/**
 * 根据混乱融合星级计算 SS 装备等级上限 (复刻自 94217 et)
 */
export function getSSMaxLevel(chaosLevel: number): number {
  if (chaosLevel >= 9) return 230;
  if (chaosLevel >= 7) return 220;
  if (chaosLevel >= 5) return 215;
  if (chaosLevel >= 3) return 210;
  if (chaosLevel >= 1) return 205;
  return 200;
}

/**
 * 计算单件装备基础攻击力 (复刻自 94217 er)
 */
export function calcGearBaseAtk(
  gear: GearDefinition,
  chaosLevel: number,
  equipLevel = 200
): number {
  if (!gear.baseAtk || !gear.atkGrowth) return 0;
  const maxLv = gear.rarity === 'SS' ? getSSMaxLevel(chaosLevel) : 160;
  return gear.baseAtk + Math.min(equipLevel, maxLv) * gear.atkGrowth;
}

/**
 * 9件白名单装备完整解包属性字典 (1:1 复刻自模块 75425)
 */
export const WHITELISTED_GEARS: Record<WhitelistedGearId, GearDefinition> = {
  'Twin Lance': {
    id: 'Twin Lance',
    nameZh: '双绝枪·创星破灭',
    shortNameZh: '双绝枪',
    slot: 'Weapon',
    rarity: 'SS',
    iconUrl: '/game-assets/equipments/ss/ss-weapon-twin-lance.webp',
    baseAtk: 952,
    atkGrowth: 60,
    baseStats: {
      skillDamage: 60,
      vulnerability: 10,
      atkPercent: 40,
    },
    af: {
      e: {
        2: { atkPercent: 10 },
        3: { skillDamage: 10 },
        4: { atkFinal: 4000 },
        5: { skillDamage: 35 },
      },
      v: {
        1: { atkPercent: 10 },
        2: { vulnerability: 10 },
        3: { atkFinal: 4000 },
        4: { ssMiscPath: 80 },
        5: { atkFinal: 8000 },
      },
      c: {
        2: { vulnerability: 10, ssMiscPath: 80 },
        4: { weakened: 20 },
        6: { ssMiscPath: 30 },
        8: { chilled: 30 },
        10: { ssMiscPath: 80 },
      },
      cfp: {
        3: { vulnerability: 10 },
        6: { vulnerability: 20, ssMiscPath: 30 },
        9: { skillDamage: 50, ssOverload: 50 },
        12: { skillDamage: 10, shieldDamage: 10, ssMiscPath: 30 },
        15: { skillDamage: 10, shieldDamage: 10, ssMiscPath: 30 },
        18: { skillDamage: 20, shieldDamage: 10, ssOverload: 170 },
        21: { vulnerability: 30 },
        24: { critDamage: 50, ssOverload: 36 },
        27: { critDamage: 80, skillDamage: 60, ssOverload: 170 },
        30: { shieldDamage: 20, weakened: 25, weakenedUptime: 1 },
        33: { critDamage: 40, skillDamage: 40, ssMiscPath: 12 },
        36: { critDamage: 75, shieldDamage: 60, ssOverload: 170 },
        39: { skillDamage: 30, shieldDamage: 30 },
        42: { damageBoss: 10, ssOverload: 30 },
        45: { damageBoss: 10, shieldDamage: 20, ssOverload: 170 },
        48: { skillDamage: 30, shieldDamage: 30, weakened: 30 },
      },
      x: {
        1: { ssMiscPath: 25 },
        2: { atkPercent: 10 },
        3: { ssMiscPath: 15 },
        4: { laceration: 15 },
        6: { atkPercent: 15 },
        7: { ssMiscPath: 40 },
        8: { skillDamage: 30, ssOverload: 30 },
        9: { skillDamage: 105 },
        10: { atkPercent: 20 },
        11: { skillDamage: 50 },
        12: { laceration: 25 },
      },
    },
    highlightsZh: ['E1/V2 质变核心点', 'C2/C6/C10 强化双绝枪倍率', '统领全局混沌总星数(CFP)里程碑'],
  },

  'Judgment Necklace': {
    id: 'Judgment Necklace',
    nameZh: '神罚项链·创星破灭',
    shortNameZh: '神罚项链',
    slot: 'Necklace',
    rarity: 'SS',
    iconUrl: '/game-assets/equipments/ss/ss-necklace-judgment.webp',
    baseAtk: 793,
    atkGrowth: 50,
    baseStats: {
      weakened: 25,
      weakenedUptime: 1,
      atkPercent: 40,
    },
    af: {
      e: {
        1: { skillDamage: 50 },
        2: { atkPercent: 10 },
        3: { weakened: 10 },
        4: { atkFinal: 4000 },
        5: { weakened: 4 },
      },
      v: {
        1: { atkPercent: 10 },
        2: { critDamage: 36 },
        3: { atkFinal: 4000 },
        4: { critDamage: 60 },
        5: { atkFinal: 8000 },
      },
      c: {
        2: { critDamage: 25 },
        4: { skillDamage: 20 },
        6: { skillDamage: 40 },
        8: { weakened: 30 },
        10: { weakened: 40 },
      },
      x: {
        1: { ssMiscPath: 25 },
        2: { atkPercent: 10 },
        3: { ssMiscPath: 15 },
        4: { weakened: 60 },
        6: { atkPercent: 15 },
        7: { ssMiscPath: 40 },
        8: { weakened: 100 },
        9: { critDamage: 120 },
        10: { atkPercent: 20 },
        11: { shieldDamage: 60 },
        12: { laceration: 15 },
      },
    },
    highlightsZh: ['E1 赋予技能进化红1星', 'V2/V4 高额爆伤加成', 'C2~C10 提供混沌星数与虚弱增伤'],
  },

  'Voidwaker Emblem': {
    id: 'Voidwaker Emblem',
    nameZh: '破坏者徽记',
    shortNameZh: '破坏项链',
    slot: 'Necklace',
    rarity: 'S',
    iconUrl: '/game-assets/equipments/s-grade/voidwaker-emblem.webp',
    baseAtk: 508,
    atkGrowth: 32,
    coreType: 'v',
    baseStats: {
      critRate: 40,
      voidNeckBoost: 40,
      atkPercent: 40,
    },
    af: {
      base: {
        2: { atkPercent: 20 },
      },
    },
    highlightsZh: ['0 神器核心占用，省核利器', '提供 +40% 暴击率与狂暴增伤', '核心稀缺期或低暴击面板优选'],
  },

  'Moonscar Bracer': {
    id: 'Moonscar Bracer',
    nameZh: '月殇护手·创星破灭',
    shortNameZh: '月殇护手',
    slot: 'Gloves',
    rarity: 'SS',
    iconUrl: '/game-assets/equipments/ss/ss-gloves-moonscar.webp',
    baseAtk: 793,
    atkGrowth: 50,
    baseStats: {
      critRate: 30,
      shieldDamage: 10,
      ssGlovesLaser: 100,
      atkPercent: 40,
    },
    af: {
      e: {
        1: { critDamage: 60 },
        2: { atkPercent: 10 },
        3: { skillDamage: 60 },
        4: { atkFinal: 4000 },
        5: { critDamage: 100 },
      },
      v: {
        1: { atkPercent: 10 },
        2: { shieldDamage: 20 },
        3: { atkFinal: 4000 },
        4: { ssGlovesLaser: 30, critRate: 10 },
        5: { atkFinal: 8000 },
      },
      c: {
        2: { shieldDamage: 20 },
        4: { critDamage: 20 },
        6: { critDamage: 60, critRate: 20 },
        8: { poisoned: 30 },
        10: { critDamage: 60, critRate: 40, shieldDamage: 20 },
      },
      x: {
        1: { ssMiscPath: 25 },
        2: { atkPercent: 10 },
        3: { ssMiscPath: 15 },
        4: { critDamage: 40 },
        6: { atkPercent: 15 },
        7: { ssMiscPath: 40 },
        8: { critDamage: 120 },
        9: { shieldDamage: 75.5 },
        10: { atkPercent: 20 },
        11: { shieldDamage: 120 },
        12: { critDamage: 140 },
      },
    },
    highlightsZh: ['E1/E3/E5 随暴击率档位(100%/130%/150%)解锁高额爆伤与技伤', 'V2/C2 护盾增伤性价比极高'],
  },

  'Voidwaker Handguards': {
    id: 'Voidwaker Handguards',
    nameZh: '破坏者手甲',
    shortNameZh: '破坏手套',
    slot: 'Gloves',
    rarity: 'S',
    iconUrl: '/game-assets/equipments/s-grade/voidwaker-handguards.webp',
    baseAtk: 445,
    atkGrowth: 28,
    coreType: 'v',
    baseStats: {
      damageBoss: 50,
      atkPercent: 40,
    },
    af: {
      base: {
        2: { atkPercent: 20 },
        3: { voidGlovesInstakill: 1 / 0.935 },
      },
    },
    highlightsZh: ['0 神器核心占用', '+50% 首领伤害（配收藏品可达 +100%）', 'AF3 具备首领 10% 血量斩杀特效'],
  },

  'Evervoid Armor': {
    id: 'Evervoid Armor',
    nameZh: '天启战衣·创星破灭',
    shortNameZh: '天启战衣',
    slot: 'Armor',
    rarity: 'SS',
    iconUrl: '/game-assets/equipments/ss/ss-armor-evervoid.webp',
    baseStats: {
      clarity: 20,
    },
    af: {
      e: {
        1: { shieldDamage: 10 },
        3: { shieldDamage: 10 },
        5: { shieldDamage: 20 },
      },
      v: {
        2: { skillDamage: 10 },
        4: { clarity: 15 },
      },
      c: {
        2: { shieldDamage: 10 },
        4: { skillDamage: 20 },
        6: { skillDamage: 20 },
        8: { poisoned: 30 },
        10: { shieldDamage: 30 },
      },
      x: {
        1: { ssMiscPath: 25 },
        3: { ssMiscPath: 15 },
        4: { critDamage: 40 },
        7: { ssMiscPath: 40 },
        8: { shieldDamage: 20 },
        9: { laceration: 15 },
        11: { shieldDamage: 20 },
        12: { skillDamage: 40 },
      },
    },
    highlightsZh: ['自带 20% 澄明独立乘区增伤 (V4 再+15%)', 'C4/C6/C10 凑混沌总星数主力部位'],
  },

  'Stardust Sash': {
    id: 'Stardust Sash',
    nameZh: '星辰束腰·创星破灭',
    shortNameZh: '星辰束腰',
    slot: 'Belt',
    rarity: 'SS',
    iconUrl: '/game-assets/equipments/ss/ss-belt-stardust-sash.webp',
    baseStats: {
      skillDamage: 30,
      eternalMultiplier: 25,
    },
    af: {
      e: {
        1: { eternalMultiplier: 25 },
        3: { skillDamage: 25 },
        5: { critDamage: 50 },
      },
      v: {
        2: { shieldDamage: 10 },
        4: { shieldDamage: 20 },
      },
      c: {
        2: { skillDamage: 20 },
        4: { critDamage: 20 },
        6: { eternalMultiplier: 15 },
        8: { skillDamage: 30 },
        10: { shieldDamage: 30 },
      },
      x: {
        1: { ssMiscPath: 25 },
        3: { ssMiscPath: 15 },
        4: { chilled: 40 },
        7: { ssMiscPath: 40 },
        8: { eternalMultiplier: 3 },
        9: { eternalMultiplier: 5 },
        11: { skillDamage: 40 },
        12: { critDamage: 60 },
      },
    },
    highlightsZh: ['永恒充能独立乘区 (E1/C6 大幅提升)', '绑定至宝【失重奇点】获得高额神炼加成'],
  },

  'Twisting Belt': {
    id: 'Twisting Belt',
    nameZh: '扭曲腰带',
    shortNameZh: '混乱腰带',
    slot: 'Belt',
    rarity: 'S',
    iconUrl: '/game-assets/equipments/s-grade/chaos-twisting-belt.webp',
    coreType: 'c',
    baseStats: {
      minEnergyFlux: 90,
      maxEnergyFlux: 160,
    },
    af: {
      base: {
        1: { minEnergyFlux: -10, maxEnergyFlux: 20 },
        3: { maxEnergyFlux: 20 },
      },
    },
    highlightsZh: ['0 神器核心占用', '能量波动期望高达 1.35x ~ 1.50x 独立乘区', '前期神器核心不足时性价比极高'],
  },

  'Glacial Warboots': {
    id: 'Glacial Warboots',
    nameZh: '冰霜战靴·创星破灭',
    shortNameZh: '冰霜战靴',
    slot: 'Boots',
    rarity: 'SS',
    iconUrl: '/game-assets/equipments/ss/ss-boots-glacial-warboots.webp',
    baseStats: {
      chilled: 15,
      glacialBloodline: 60,
      chilledUptime: 1,
    },
    af: {
      e: {
        1: { shieldDamage: 20 },
        3: { shieldDamage: 21 },
        5: { shieldDamage: 4, glacialBloodline: 12 },
      },
      v: {
        2: { chilled: 20 },
        4: { vulnerability: 10, chilled: 20 },
      },
      c: {
        2: { shieldDamage: 20 },
        4: { skillDamage: 20 },
        6: { glacialBloodline: 6 },
        8: { chilled: 30 },
        10: { chilled: 30, glacialBloodline: 6 },
      },
    },
    highlightsZh: ['常驻寒意覆盖与冰霜血脉独立乘区', 'E1/E3/V2/V4 前中期核心收益极高'],
  },
};

/**
 * 按部位分组的可选装备白名单
 */
export const SLOT_GEAR_OPTIONS: Record<GearSlotType, WhitelistedGearId[]> = {
  Weapon: ['Twin Lance'],
  Necklace: ['Judgment Necklace', 'Voidwaker Emblem'],
  Gloves: ['Moonscar Bracer', 'Voidwaker Handguards'],
  Armor: ['Evervoid Armor'],
  Belt: ['Stardust Sash', 'Twisting Belt'],
  Boots: ['Glacial Warboots'],
};

/**
 * 原站模块 41065 (ep / ee._0) 预计算的 SS 装备帕累托最优候选神铸/混沌状态表
 * 保证了分支定界搜索只遍历有效性价比阶梯，极大剪枝无效组合
 */
export interface GearCandidateStep {
  e: number;
  v: number;
  c: number;
  x: number;
  cores: number;
  eCores: number;
  vCores: number;
  cCores: number;
  transmuteCores: number;
}

export const SS_PARETO_CANDIDATES: readonly GearCandidateStep[] = [
  { e: 0, v: 0, c: 0, x: 0, cores: 0, eCores: 0, vCores: 0, cCores: 0, transmuteCores: 0 },
  { e: 1, v: 0, c: 0, x: 0, cores: 1, eCores: 10, vCores: 0, cCores: 0, transmuteCores: 0 },
  { e: 0, v: 2, c: 0, x: 0, cores: 3, eCores: 0, vCores: 30, cCores: 0, transmuteCores: 0 },
  { e: 1, v: 2, c: 0, x: 0, cores: 4, eCores: 10, vCores: 30, cCores: 0, transmuteCores: 0 },
  { e: 1, v: 2, c: 1, x: 0, cores: 5, eCores: 10, vCores: 30, cCores: 20, transmuteCores: 0 },
  { e: 3, v: 0, c: 0, x: 0, cores: 6, eCores: 70, vCores: 0, cCores: 0, transmuteCores: 0 },
  { e: 1, v: 2, c: 2, x: 0, cores: 7, eCores: 10, vCores: 30, cCores: 40, transmuteCores: 0 },
  { e: 3, v: 0, c: 1, x: 0, cores: 7, eCores: 70, vCores: 0, cCores: 20, transmuteCores: 0 },
  { e: 3, v: 0, c: 2, x: 0, cores: 9, eCores: 70, vCores: 0, cCores: 40, transmuteCores: 0 },
  { e: 3, v: 2, c: 0, x: 0, cores: 9, eCores: 70, vCores: 30, cCores: 0, transmuteCores: 0 },
  { e: 1, v: 2, c: 3, x: 0, cores: 10, eCores: 10, vCores: 30, cCores: 90, transmuteCores: 0 },
  { e: 3, v: 2, c: 1, x: 0, cores: 10, eCores: 70, vCores: 30, cCores: 20, transmuteCores: 0 },
  { e: 3, v: 0, c: 3, x: 0, cores: 12, eCores: 70, vCores: 0, cCores: 90, transmuteCores: 0 },
  { e: 3, v: 2, c: 2, x: 0, cores: 12, eCores: 70, vCores: 30, cCores: 40, transmuteCores: 0 },
  { e: 3, v: 2, c: 3, x: 0, cores: 15, eCores: 70, vCores: 30, cCores: 90, transmuteCores: 0 },
  { e: 2, v: 2, c: 4, x: 0, cores: 15, eCores: 30, vCores: 30, cCores: 140, transmuteCores: 0 },
  { e: 3, v: 4, c: 0, x: 0, cores: 17, eCores: 70, vCores: 130, cCores: 0, transmuteCores: 0 },
  { e: 3, v: 2, c: 4, x: 0, cores: 18, eCores: 70, vCores: 30, cCores: 140, transmuteCores: 0 },
  { e: 3, v: 4, c: 1, x: 0, cores: 18, eCores: 70, vCores: 130, cCores: 20, transmuteCores: 0 },
  { e: 3, v: 4, c: 2, x: 0, cores: 20, eCores: 70, vCores: 130, cCores: 40, transmuteCores: 0 },
  { e: 4, v: 4, c: 0, x: 0, cores: 22, eCores: 130, vCores: 130, cCores: 0, transmuteCores: 0 },
  { e: 3, v: 2, c: 5, x: 0, cores: 22, eCores: 70, vCores: 30, cCores: 240, transmuteCores: 0 },
  { e: 4, v: 4, c: 1, x: 0, cores: 23, eCores: 130, vCores: 130, cCores: 20, transmuteCores: 0 },
  { e: 3, v: 4, c: 3, x: 0, cores: 23, eCores: 70, vCores: 130, cCores: 90, transmuteCores: 0 },
  { e: 4, v: 4, c: 2, x: 0, cores: 25, eCores: 130, vCores: 130, cCores: 40, transmuteCores: 0 },
  { e: 3, v: 4, c: 4, x: 0, cores: 26, eCores: 70, vCores: 130, cCores: 140, transmuteCores: 0 },
  { e: 4, v: 4, c: 3, x: 0, cores: 28, eCores: 130, vCores: 130, cCores: 90, transmuteCores: 0 },
  { e: 3, v: 3, c: 6, x: 0, cores: 29, eCores: 70, vCores: 70, cCores: 340, transmuteCores: 0 },
  { e: 3, v: 4, c: 5, x: 0, cores: 30, eCores: 70, vCores: 130, cCores: 240, transmuteCores: 0 },
  { e: 5, v: 4, c: 0, x: 0, cores: 30, eCores: 210, vCores: 130, cCores: 0, transmuteCores: 0 },
  { e: 4, v: 4, c: 4, x: 0, cores: 31, eCores: 130, vCores: 130, cCores: 140, transmuteCores: 0 },
  { e: 5, v: 4, c: 1, x: 0, cores: 31, eCores: 210, vCores: 130, cCores: 20, transmuteCores: 0 },
  { e: 5, v: 4, c: 2, x: 0, cores: 33, eCores: 210, vCores: 130, cCores: 40, transmuteCores: 0 },
  { e: 3, v: 4, c: 6, x: 0, cores: 34, eCores: 70, vCores: 130, cCores: 340, transmuteCores: 0 },
  { e: 4, v: 4, c: 5, x: 0, cores: 35, eCores: 130, vCores: 130, cCores: 240, transmuteCores: 0 },
  { e: 5, v: 4, c: 3, x: 0, cores: 36, eCores: 210, vCores: 130, cCores: 90, transmuteCores: 0 },
  { e: 4, v: 4, c: 6, x: 0, cores: 39, eCores: 130, vCores: 130, cCores: 340, transmuteCores: 0 },
  { e: 5, v: 4, c: 4, x: 0, cores: 39, eCores: 210, vCores: 130, cCores: 140, transmuteCores: 0 },
  { e: 3, v: 4, c: 7, x: 0, cores: 40, eCores: 70, vCores: 130, cCores: 490, transmuteCores: 0 },
  { e: 5, v: 4, c: 5, x: 0, cores: 43, eCores: 210, vCores: 130, cCores: 240, transmuteCores: 0 },
  { e: 4, v: 4, c: 7, x: 0, cores: 45, eCores: 130, vCores: 130, cCores: 490, transmuteCores: 0 },
  { e: 5, v: 4, c: 6, x: 0, cores: 47, eCores: 210, vCores: 130, cCores: 340, transmuteCores: 0 },
  { e: 4, v: 4, c: 8, x: 0, cores: 51, eCores: 130, vCores: 130, cCores: 640, transmuteCores: 0 },
  { e: 5, v: 4, c: 7, x: 0, cores: 53, eCores: 210, vCores: 130, cCores: 490, transmuteCores: 0 },
  { e: 5, v: 4, c: 8, x: 0, cores: 59, eCores: 210, vCores: 130, cCores: 640, transmuteCores: 0 },
  { e: 5, v: 4, c: 9, x: 0, cores: 67, eCores: 210, vCores: 130, cCores: 840, transmuteCores: 0 },
  { e: 5, v: 5, c: 10, x: 0, cores: 83, eCores: 210, vCores: 210, cCores: 1040, transmuteCores: 0 },
] as const;

/**
 * 计算任意单件装备状态的核心与黄色 S 级材料消耗 (1:1 复刻模块 42052 lN)
 */
export function calcSlotCoreCost(state: {
  gearId: WhitelistedGearId;
  e: number;
  v: number;
  c: number;
  x: number;
  baseAf?: number;
}) {
  const gear = WHITELISTED_GEARS[state.gearId];
  const cLv = Math.min(10, Math.max(0, state.c ?? 0));
  const xLv = gear?.rarity === 'SS' ? Math.min(13, Math.max(0, state.x ?? 0)) : 0;

  let u = 0;
  let h = 0;
  if (gear?.rarity === 'SS') {
    u = Math.min(5, Math.max(0, state.e ?? 0));
    h = Math.min(5, Math.max(0, state.v ?? 0));
  } else {
    const req = cLv > 0 ? Math.max(cLv, 3) : 0;
    const half = Math.floor(req / 2);
    if (req % 2 === 0) {
      u = half;
      h = half;
    } else {
      const evenPair = Math.floor((req - 3) / 2) % 2 === 0;
      u = half + (evenPair ? 0 : 1);
      h = half + (evenPair ? 1 : 0);
    }
  }

  const cores =
    (CUMULATIVE_RELIC_CORES.e[u] ?? 0) +
    (CUMULATIVE_RELIC_CORES.v[h] ?? 0) +
    (CUMULATIVE_RELIC_CORES.c[cLv] ?? 0);

  let eCores =
    (CUMULATIVE_MATERIAL_CORES.e[u] ?? 0) +
    (CUMULATIVE_TRANSMUTE_MATERIAL_CORES.e[xLv] ?? 0);
  let vCores =
    (CUMULATIVE_MATERIAL_CORES.v[h] ?? 0) +
    (CUMULATIVE_TRANSMUTE_MATERIAL_CORES.v[xLv] ?? 0);
  let cCores = CUMULATIVE_MATERIAL_CORES.c[cLv] ?? 0;
  const transmuteCores = CUMULATIVE_TRANSMUTE_CORES[xLv] ?? 0;

  let fodderE = CUMULATIVE_FODDER_ITEMS.e[u] ?? 0;
  let fodderV = CUMULATIVE_FODDER_ITEMS.v[h] ?? 0;
  let fodderC = CUMULATIVE_FODDER_ITEMS.c[cLv] ?? 0;

  if (gear && gear.rarity === 'S' && gear.coreType) {
    const baseLv = Math.min(3, Math.max(0, state.baseAf ?? 3));
    const baseMat = CUMULATIVE_MATERIAL_CORES.base[baseLv] ?? 0;
    const baseFodder = CUMULATIVE_FODDER_ITEMS.base[baseLv] ?? 0;
    if (gear.coreType === 'e') {
      eCores += baseMat;
      fodderE += baseFodder;
    } else if (gear.coreType === 'v') {
      vCores += baseMat;
      fodderV += baseFodder;
    } else if (gear.coreType === 'c') {
      cCores += baseMat;
      fodderC += baseFodder;
    }
  }

  return { cores, eCores, vCores, cCores, transmuteCores, fodderE, fodderV, fodderC };
}


/**
 * 《弹壳特攻队》特工 / 同调协同 / 连携技能 / 矩阵小队 1:1 数值与消耗字典
 * 完整对齐 sio-tools.exp0.dev (mod 151404 + mod 305754 + mod 569402 + mod 788015 + mod 784167)
 */

import type { StatKey } from './stat-keys';

export type HeroRarity = 'S' | 'SP' | 'Common';

export type SurvivorHeroId =
  | 'Venato'
  | 'Taloxa'
  | 'Elaine'
  | 'Master Yang'
  | 'Metalia'
  | 'Joey'
  | 'Raphael'
  | 'Leonardo'
  | 'Loki'
  | 'Nezha'
  | 'Vulcan'
  | 'Donatello'
  | 'Michelangelo'
  | 'Splinter'
  | 'April'
  | 'Common'
  | 'King'
  | 'Tsukuyomi'
  | 'Catnips'
  | 'Worm'
  | 'Wesson'
  | 'Yelena'
  | 'Spongebob'
  | 'Patrick'
  | 'Sandy'
  | 'Squidward';

export type PartialHeroStats = Partial<Record<StatKey, number>>;

export interface HeroDefinition {
  id: SurvivorHeroId;
  nameZh: string;
  rarity: HeroRarity;
  starsLimit: number;
  /** 是否属于海绵宝宝海底联动特工（UI 默认隐藏，底层保留支持） */
  isBikiniBottom?: boolean;
  /** 满级/默认展示星级（新用户初始化默认值） */
  defaultStars: number;
  /** 等级全体光环 (40/80/120) */
  level: Partial<Record<number, PartialHeroStats>>;
  /** 星级词条（1~5 为全体光环；7~14 仅当为主战 / 连携技能 / Vulcan 时生效） */
  stars: Partial<Record<number, PartialHeroStats>>;
  /** 仅主战特工生效的个人与觉醒被动 */
  passives?: Partial<Record<number, PartialHeroStats>>;
}

export const MATCH_DURATION_HERO = 180;
export const EXPOSED_STACKS = 10;
export const BASE_FLASHRIFT_RIP = 14.75;
export const FLASHRIFT_INTERVAL = 30;
export const EMBER_INTERVAL = 20;
export const S_HERO_SHARDS_BASE = 120;

const lokiHelper = (perStack: number, maxStacks: number, period: number): PartialHeroStats => ({
  divineFire: perStack * maxStacks,
  emberRamp: (perStack * maxStacks * (maxStacks + 1)) / (2 * MATCH_DURATION_HERO * period),
});

const lokiDiff = (prev: PartialHeroStats, next: PartialHeroStats): PartialHeroStats => ({
  divineFire: (next.divineFire ?? 0) - (prev.divineFire ?? 0),
  emberRamp: (next.emberRamp ?? 0) - (prev.emberRamp ?? 0),
});

const LOKI_7 = lokiHelper(5, 3, 0.5);
const LOKI_8 = lokiHelper(12, 3, 0.5);
const LOKI_10 = lokiHelper(22, 3, 1);
const LOKI_12 = lokiHelper(22, 5, 1);

export const HERO_DATABASE: Record<SurvivorHeroId, HeroDefinition> = {
  // ===== S 级特工 (6) =====
  Venato: {
    id: 'Venato',
    nameZh: '维托尔',
    rarity: 'S',
    starsLimit: 14,
    defaultStars: 13,
    level: { 40: { atkHeroPercent: 10 }, 120: { critDamage: 10 } },
    stars: {
      5: { atkHeroPercent: 8 },
      7: { critDamage: 10 },
      8: { critDamage: 20 },
      10: { critDamage: 10 },
      12: { critDamage: 40 },
      14: { critDamage: 60 },
    },
    passives: {
      0: { atkHero: 19515 },
      1: { adrenaline: 10 },
      2: { atkHero: 600 },
      3: { adrenaline: 20 },
      4: { atkHero: 1500 },
      6: { damageBoss: 20 },
      7: { crimsonBat: 0.5 },
      9: { damageBoss: 30 },
      11: { adrenaline: 30 },
      13: { damageBoss: 60, crimsonBat: 0.5 },
    },
  },
  Taloxa: {
    id: 'Taloxa',
    nameZh: '塔洛西娅',
    rarity: 'S',
    starsLimit: 14,
    defaultStars: 10,
    level: { 40: { atkHeroPercent: 10 }, 120: { critDamage: 10 } },
    stars: {
      5: { atkHeroPercent: 8 },
      7: { laceration: 10 },
      8: { laceration: 15 },
      10: { laceration: 25 },
      14: { laceration: 50 },
    },
    passives: {
      0: { taloxaMaxSync: 300, taloxaSyncLoss: 10, lacerationUptime: 1, atkHero: 19515 },
      1: { taloxaOverloadEff: 10, taloxaOverload: 20 },
      2: { atkHero: 600 },
      3: { laceration: 15, taloxaMaxSync: 50, taloxaOverloadEff: 5 },
      4: { atkHero: 1500 },
      6: { laceration: 15, taloxaOverload: 20, atkHeroPercent: 20 },
      7: { skillDamage: 30, taloxaMaxSync: 50, taloxaSyncLoss: -2 },
      9: { critDamage: 30, taloxaOverload: 20 },
      11: { critDamage: 30, skillDamage: 30, taloxaSyncLoss: -3, taloxaOverloadEff: 5 },
      13: { skillDamage: 60, critDamage: 60, taloxaBeam: 35 },
    },
  },
  Elaine: {
    id: 'Elaine',
    nameZh: '伊狑',
    rarity: 'S',
    starsLimit: 14,
    defaultStars: 7,
    level: { 40: { atkHeroPercent: 10 }, 120: { critDamage: 10 } },
    stars: { 5: { atkHeroPercent: 8 }, 7: {}, 8: {}, 10: {}, 12: {}, 14: {} },
    passives: {
      0: { atkHero: 19515, bestialForm: 15, xenoResDamage: 15 },
      1: { elaineXenoResDamage: 25 },
      2: { atkHero: 600 },
      3: { wolfclaw: 1 },
      4: { atkHero: 1500 },
      6: { wolfclaw: 1 },
      7: { bestialForm: 7.5, xenoResDamage: 7.5 },
      9: { bestialForm: 11.25, xenoResDamage: 11.25 },
      11: { bestialForm: 26.25, xenoResDamage: 11.25 },
      13: { elaineXenoResDamage: 50, xenoResDamage: 35, wolfclaw: 1 },
    },
  },
  'Master Yang': {
    id: 'Master Yang',
    nameZh: '杨大师',
    rarity: 'S',
    starsLimit: 14,
    defaultStars: 9,
    level: { 40: { atkHeroPercent: 10 }, 120: { critRate: 10 } },
    stars: {
      5: { atkHeroPercent: 8 },
      7: { critRate: 5, critDamage: 5 },
      8: { skillDamage: 15 },
      10: { critRate: 10, critDamage: 10 },
      12: { critRate: 15, critDamage: 25, skillDamage: 15 },
      14: { critRate: 30, critDamage: 50, skillDamage: 30 },
    },
    passives: {
      0: { critRate: 20, atkHero: 19515 },
      1: { vulnerability: 25 },
      2: { atkHero: 600 },
      3: { vulnerability: 50 },
      4: { atkHero: 1500 },
      6: { atkHeroPercent: 20 },
      9: { vulnerability: 10 },
      11: { vulnerability: 15 },
      13: { vulnerability: 30 },
    },
  },
  Metalia: {
    id: 'Metalia',
    nameZh: '凛音',
    rarity: 'S',
    starsLimit: 14,
    defaultStars: 6,
    level: { 40: { atkHeroPercent: 10 }, 120: { critDamage: 10 } },
    stars: {
      5: { atkHeroPercent: 8 },
      7: { shieldDamage: 10 },
      8: { poisoned: 5 },
      10: { chilled: 5 },
      12: { chilled: 15 },
      14: { shieldDamage: 25, poisoned: 80, chilled: 40 },
    },
    passives: {
      0: { metaliaPoisoned: 60, metaliaChilled: 30, atkHero: 19515 },
      2: { atkHero: 600 },
      4: { atkHero: 1500 },
      6: { atkHeroPercent: 20 },
      7: { critDamage: 20 },
      9: { critDamage: 20 },
      11: { critDamage: 20 },
      13: { critDamage: 60 },
    },
  },
  Joey: {
    id: 'Joey',
    nameZh: '乔伊',
    rarity: 'S',
    starsLimit: 14,
    defaultStars: 6,
    level: { 40: { atkHeroPercent: 10 }, 120: { critDamage: 10 } },
    stars: {
      5: { atkHeroPercent: 8 },
      8: { exposedDamage: 2 },
      12: { exposedDamage: 3 },
      14: { exposedDamage: 4 },
    },
    passives: {
      0: {
        exposedDamage: 3,
        joeyWeakSpot: 15,
        flashriftRipFinal: 200,
        flashriftRipEfficiency: 800,
        atkHero: 19515,
      },
      2: { atkHero: 600 },
      4: { atkHero: 1500 },
      6: { joeyWeakSpot: 10, atkHeroPercent: 20 },
      7: { skillDamage: 60, joeyWeakSpot: 10, flashriftRipFinal: 400 },
      9: { joeyWeakSpot: 10, flashriftRipFinal: 500, flashriftRipEfficiency: 200 },
      11: { critDamage: 60, flashriftRipFinal: 525 },
      13: { critDamage: 30, flashriftRipFinal: 1000 },
    },
  },

  // ===== SP 级特工 (9) =====
  Raphael: {
    id: 'Raphael',
    nameZh: '拉斐尔',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 11,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { critRate: 8 },
      7: { laceration: 10 },
      8: { laceration: 10 },
      10: { laceration: 10 },
      12: { laceration: 20 },
    },
  },
  Leonardo: {
    id: 'Leonardo',
    nameZh: '莱昂纳多',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 6,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { critRate: 8 },
      7: { laceration: 2, lacerationUptime: 1 },
      8: { laceration: 2 },
      10: { laceration: 3 },
      12: { laceration: 3 },
    },
  },
  Loki: {
    id: 'Loki',
    nameZh: '洛基',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 6,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { critRate: 8 },
      7: { ...LOKI_7, emberUptime: 0.125 },
      8: lokiDiff(LOKI_7, LOKI_8),
      10: { ...lokiDiff(LOKI_8, LOKI_10), emberUptime: 0.125 },
      12: lokiDiff(LOKI_10, LOKI_12),
    },
  },
  Nezha: {
    id: 'Nezha',
    nameZh: '哪吒',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 6,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { critRate: 8 },
      7: { divineFire: 20, divineFireUptime: 0.25 },
      8: { divineFire: 20 },
      10: { divineFire: 30 },
      12: { divineFire: 30, divineFireUptime: 0.25 },
    },
  },
  Vulcan: {
    id: 'Vulcan',
    nameZh: '伏尔甘',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 6,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { critRate: 8 },
      7: { divineFire: 20 },
      8: { critDamage: 30 },
      10: { critDamage: 30 },
      12: { divineFire: 30 },
    },
  },
  Donatello: {
    id: 'Donatello',
    nameZh: '多纳泰罗',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: { 5: { critRate: 8 }, 7: {}, 8: {}, 10: {}, 12: {} },
  },
  Michelangelo: {
    id: 'Michelangelo',
    nameZh: '米开朗基罗',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { critRate: 8 },
      7: { laceration: 10 },
      8: { laceration: 10 },
      10: { laceration: 10 },
      12: { laceration: 20 },
    },
  },
  Splinter: {
    id: 'Splinter',
    nameZh: '斯普林特',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: { 5: { critRate: 8 }, 7: {}, 8: {}, 10: {}, 12: {} },
  },
  April: {
    id: 'April',
    nameZh: '爱普莉尔',
    rarity: 'SP',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: { 5: { critRate: 8 }, 7: {}, 8: {}, 10: {}, 12: {} },
  },

  // ===== 普通特工 (7) =====
  Common: {
    id: 'Common',
    nameZh: '科萌',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 40: { critDamage: 5 }, 120: { critRate: 5 } },
    stars: { 8: { skillDamage: 5 }, 10: { critDamage: 10 }, 12: { skillDamage: 10 } },
  },
  King: {
    id: 'King',
    nameZh: '金',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 40: { atkHeroPercent: 5 }, 80: { critRate: 5 }, 120: { critDamage: 5 } },
    stars: { 8: { vulnerability: 5 }, 10: { vulnerability: 5 }, 12: { vulnerability: 10 } },
    passives: { 3: { critDamage: 25 }, 11: { critDamage: 30 } },
  },
  Tsukuyomi: {
    id: 'Tsukuyomi',
    nameZh: '月咏',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 40: { atkHeroPercent: 5 }, 80: { critRate: 5 }, 120: { critDamage: 5 } },
    stars: { 5: { atkHeroPercent: 4 } },
    passives: { 9: { vulnerability: 5 }, 10: { skillDamage: 20 }, 11: { vulnerability: 5 } },
  },
  Catnips: {
    id: 'Catnips',
    nameZh: '凯蒂斯',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: { 10: { critDamage: 20 } },
  },
  Worm: {
    id: 'Worm',
    nameZh: '沃尔默',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: {
      5: { atkHeroPercent: 4 },
      7: { critDamage: 10 },
      8: { critDamage: 10 },
      10: { skillDamage: 10 },
      12: { critDamage: 15, skillDamage: 15 },
    },
    passives: { 0: { vulnerability: 50 } },
  },
  Wesson: {
    id: 'Wesson',
    nameZh: '威彻',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 40: { atkHeroPercent: 5 }, 80: { critRate: 5 }, 120: { critDamage: 5 } },
    stars: { 5: { atkHeroPercent: 4 } },
    passives: { 7: { skillDamage: 10 }, 8: { skillDamage: 20 } },
  },
  Yelena: {
    id: 'Yelena',
    nameZh: '艾琳娜',
    rarity: 'Common',
    starsLimit: 12,
    defaultStars: 5,
    level: { 120: { atkHeroPercent: 5 } },
    stars: { 10: { critDamage: 20 }, 12: { critDamage: 25 } },
    passives: { 9: { vulnerability: 5 }, 11: { vulnerability: 5 } },
  },

  // ===== 海底联动特工 (4 - 底层保留，UI 默认不展示且默认 0 星) =====
  Spongebob: {
    id: 'Spongebob',
    nameZh: '海绵宝宝',
    rarity: 'SP',
    starsLimit: 6,
    isBikiniBottom: true,
    defaultStars: 0,
    level: { 40: { critDamage: 5 }, 120: { critRate: 5 } },
    stars: { 5: { atkHeroPercent: 4 } },
  },
  Patrick: {
    id: 'Patrick',
    nameZh: '派大星',
    rarity: 'SP',
    starsLimit: 6,
    isBikiniBottom: true,
    defaultStars: 0,
    level: { 40: { critDamage: 5 }, 120: { critRate: 5 } },
    stars: {},
  },
  Sandy: {
    id: 'Sandy',
    nameZh: '珊迪',
    rarity: 'SP',
    starsLimit: 6,
    isBikiniBottom: true,
    defaultStars: 0,
    level: { 40: { critDamage: 5 }, 120: { critRate: 5 } },
    stars: {},
  },
  Squidward: {
    id: 'Squidward',
    nameZh: '章鱼哥',
    rarity: 'SP',
    starsLimit: 6,
    isBikiniBottom: true,
    defaultStars: 0,
    level: { 40: { critDamage: 5 }, 120: { critRate: 5 } },
    stars: { 5: { atkHeroPercent: 4 } },
  },
};

export const ALL_HERO_IDS: readonly SurvivorHeroId[] = Object.keys(HERO_DATABASE) as SurvivorHeroId[];

/** 小程序 / Web 界面默认展示的 22 名常用特工（不含海绵宝宝 4 人） */
export const UI_VISIBLE_HERO_IDS: readonly SurvivorHeroId[] = ALL_HERO_IDS.filter(
  (id) => !HERO_DATABASE[id].isBikiniBottom,
);

export const S_HERO_IDS: readonly SurvivorHeroId[] = UI_VISIBLE_HERO_IDS.filter(
  (id) => HERO_DATABASE[id].rarity === 'S',
);

export const SP_HERO_IDS: readonly SurvivorHeroId[] = UI_VISIBLE_HERO_IDS.filter(
  (id) => HERO_DATABASE[id].rarity === 'SP',
);

export const COMMON_HERO_IDS: readonly SurvivorHeroId[] = UI_VISIBLE_HERO_IDS.filter(
  (id) => HERO_DATABASE[id].rarity === 'Common',
);

/** 海绵宝宝海底联动特工（4 人：海绵宝宝 / 派大星 / 珊迪 / 章鱼哥） */
export const BIKINI_BOTTOM_HERO_IDS: readonly SurvivorHeroId[] = ALL_HERO_IDS.filter(
  (id) => Boolean(HERO_DATABASE[id].isBikiniBottom),
);

/** 默认主战特工优化候选（维托尔、伊狑、塔洛西娅） */
export const DEFAULT_SURVIVOR_OPT_MAIN_IDS: readonly SurvivorHeroId[] = [
  'Venato',
  'Elaine',
  'Taloxa',
];

/** 可上协同槽的特工（全部 S + 全部普通，不含 SP） */
export const SYNERGY_ELIGIBLE_HERO_IDS: readonly SurvivorHeroId[] = [
  ...S_HERO_IDS,
  ...COMMON_HERO_IDS,
];

/** 默认协同特工优化候选（全部 S 特工 + 科萌、金） */
export const DEFAULT_SURVIVOR_OPT_SYNERGY_IDS: readonly SurvivorHeroId[] = [
  ...S_HERO_IDS,
  'Common',
  'King',
];

/** 后台常驻生效、不占用连携槽位的特工 */
export const BACKGROUND_PASSIVE_HERO_IDS: readonly SurvivorHeroId[] = [
  'Donatello',
  'Vulcan',
];

const BACKGROUND_PASSIVE_HERO_SET = new Set<SurvivorHeroId>(BACKGROUND_PASSIVE_HERO_IDS);

/** 虽未直接写入 stars[>=7] 静态属性但拥有特殊连携效果、可占用连携槽位的特工 */
export const SPECIAL_TEAMWORK_HERO_IDS: readonly SurvivorHeroId[] = [
  'Elaine',
  'April',
  'Splinter',
];

const SPECIAL_TEAMWORK_HERO_SET = new Set<SurvivorHeroId>(SPECIAL_TEAMWORK_HERO_IDS);

/** 判断特工是否具备连携槽位资格（排除伏尔甘、蓝龟等后台常驻及海底联动特工） */
export function isTeamworkEligibleHero(id: SurvivorHeroId): boolean {
  const def = HERO_DATABASE[id];
  if (!def || def.isBikiniBottom) return false;
  if (BACKGROUND_PASSIVE_HERO_SET.has(id)) return false;
  if (SPECIAL_TEAMWORK_HERO_SET.has(id)) return true;
  return Object.entries(def.stars).some(
    ([reqStr, statObj]) => Number(reqStr) >= 7 && statObj && Object.keys(statObj).length > 0,
  );
}

/** 默认连携技能优化候选（全部已解锁且可上连携槽的 SP 特工 + 全部 S 特工，排除蓝龟/伏尔甘） */
export function getDefaultSurvivorOptTeamworkPool(
  stars: Partial<Record<SurvivorHeroId, number>>,
): SurvivorHeroId[] {
  const unlockedSp = SP_HERO_IDS.filter(
    (id) => isTeamworkEligibleHero(id) && (stars[id] ?? 0) >= 1,
  );
  const eligibleS = S_HERO_IDS.filter((id) => isTeamworkEligibleHero(id));
  return Array.from(new Set<SurvivorHeroId>([...unlockedSp, ...eligibleS]));
}

/** 1:1 复刻 SIO DATABASE.harmony */
export const HARMONY_STAR_MILESTONES: Readonly<Record<number, PartialHeroStats>> = {
  1: { critRate: 2 },
  3: { critRate: 3 },
  6: { critRate: 5 },
  9: { critRate: 5 },
  12: { critRate: 5 },
  15: { critRate: 5 },
  18: { critRate: 5 },
};

export const HARMONY_LEVEL_STATS: Partial<
  Record<SurvivorHeroId, Readonly<Record<number, PartialHeroStats>>>
> = {
  Common: {
    1: { harmonyCommon: 30 },
    2: { harmonyCommon: 15 },
    4: { harmonyCommon: 15 },
    5: { skillDamage: 20 },
  },
  King: {
    1: { harmonyKing: 16.6544 },
    2: { harmonyKing: 16.6544 },
    3: { vulnerability: 5 },
    4: { harmonyKing: 16.6544 },
    5: { vulnerability: 5 },
  },
  'Master Yang': {
    1: { harmonyYang: 131 },
    2: { harmonyYang: 131 * 0.66 },
    3: { vulnerability: 25 },
    4: { harmonyYang: 131 * 0.17 },
    5: { vulnerability: 25 },
  },
  Metalia: {
    1: { harmonyMetalia: 35.68, poisonedUptime: 1 / 9, weakenedUptime: 1 / 9, chilledUptime: 1 / 9 },
    2: { weakened: 25, chilled: 25 },
    3: { poisoned: 25, chilled: 25 },
    4: { harmonyMetalia: 71.36, poisonedUptime: 1, weakenedUptime: 1, chilledUptime: 1 },
    5: { poisoned: 25, weakened: 25, harmonyMetalia: 35.68 * 1.5 },
  },
  Joey: {
    1: { harmonyJoey: 89.2 },
    2: { harmonyJoey: 89.2 * 0.133 },
    3: { exposedDamage: 1.5, harmonyJoey: 35.68, weakenedUptime: 5 / 8 },
    4: { harmonyJoey: 34.5204 },
    5: { exposedDamage: 1.5, harmonyJoey: 85.632 },
  },
  Taloxa: {
    1: { harmonyTaloxa: 33 },
    2: { harmonyTaloxa: 9.9 },
    3: { laceration: 20, harmonyTaloxa: 42.9 },
    4: { harmonyTaloxa: 33 },
    5: { laceration: 30, harmonyTaloxa: 9.9 },
  },
  Venato: {
    1: {},
    2: {},
    3: { damageBoss: 15 },
    4: {},
    5: { damageBoss: 25 },
  },
  Elaine: {
    1: {},
    2: {},
    3: { xenoResDamage: 20 },
    4: {},
    5: { xenoResDamage: 30 },
  },
};

/** 1:1 复刻 SIO DATABASE.synergy (同调等级 5~100 节点) */
export const SYNERGY_LEVEL_STATS: Readonly<Record<number, PartialHeroStats>> = {
  5: { critDamage: 5, skillDamage: 5, shieldDamage: 5 },
  10: { critDamage: 5, skillDamage: 5, weakened: 5 },
  15: { critDamage: 10, skillDamage: 10, poisoned: 10 },
  20: { critDamage: 10, skillDamage: 10, chilled: 10 },
  25: { critDamage: 15, skillDamage: 15, shieldDamage: 15 },
  30: { critDamage: 15, skillDamage: 15, weakened: 15 },
  35: { critDamage: 15, skillDamage: 15, poisoned: 15 },
  40: { critDamage: 15, skillDamage: 15, chilled: 15 },
  45: { critDamage: 25, skillDamage: 25, shieldDamage: 25 },
  50: { critDamage: 25, skillDamage: 25, weakened: 25 },
  55: { critDamage: 25, skillDamage: 25, poisoned: 25 },
  60: { critDamage: 25, skillDamage: 25, chilled: 25 },
  61: { weakened: 10 },
  62: { poisoned: 10 },
  63: { chilled: 10 },
  64: { shieldDamage: 5, laceration: 5 },
  65: { shieldDamage: 5, damageBoss: 5 },
  66: { weakened: 10 },
  67: { poisoned: 10 },
  68: { chilled: 10 },
  69: { shieldDamage: 5, laceration: 5 },
  70: { shieldDamage: 5, damageBoss: 5 },
  71: { weakened: 10 },
  72: { poisoned: 10 },
  73: { chilled: 10 },
  74: { shieldDamage: 5, laceration: 5 },
  75: { shieldDamage: 5, damageBoss: 5 },
  76: { weakened: 10 },
  77: { poisoned: 10 },
  78: { chilled: 10 },
  79: { shieldDamage: 5, laceration: 5 },
  80: { shieldDamage: 5, damageBoss: 5 },
  81: { critRate: 10, weakened: 15 },
  82: { critDamage: 15, poisoned: 15 },
  83: { skillDamage: 15, chilled: 15 },
  84: { shieldDamage: 10, laceration: 10 },
  85: { shieldDamage: 10, damageBoss: 10 },
  86: { critRate: 10, weakened: 15 },
  87: { critDamage: 15, poisoned: 15 },
  88: { skillDamage: 15, chilled: 15 },
  89: { shieldDamage: 10, laceration: 10 },
  90: { shieldDamage: 10, damageBoss: 10 },
  91: { critRate: 15, weakened: 20 },
  92: { critDamage: 20, poisoned: 20 },
  93: { skillDamage: 20, chilled: 20 },
  94: { shieldDamage: 15, laceration: 15 },
  95: { shieldDamage: 15, damageBoss: 15 },
  96: { critRate: 15, weakened: 20 },
  97: { critDamage: 20, poisoned: 20 },
  98: { skillDamage: 20, chilled: 20 },
  99: { shieldDamage: 15, laceration: 15 },
  100: { shieldDamage: 15, damageBoss: 15 },
};

/** 1:1 复刻 SIO DATABASE.matrix (1~11 级) */
export interface MatrixLevelEntry {
  level: number;
  needStars: number;
  stats?: PartialHeroStats;
  modes?: Partial<Record<'lme1' | 'lme2' | 'ee', PartialHeroStats>>;
}

export const MATRIX_DATABASE: readonly MatrixLevelEntry[] = [
  { level: 1, needStars: 3, stats: { matrixDamage: 6 } },
  { level: 2, needStars: 6, modes: { lme1: { damageBoss: 30, weakened: 50 } } },
  { level: 3, needStars: 9, modes: { lme2: { damageBoss: 10, poisoned: 75 } } },
  { level: 4, needStars: 12, stats: { matrixDamage: 8 } },
  { level: 5, needStars: 15, modes: { lme1: { damageBoss: 30, poisoned: 50 } } },
  { level: 6, needStars: 18, modes: { ee: { damageBoss: 15, chilled: 50 } } },
  { level: 7, needStars: 21 },
  { level: 8, needStars: 24, stats: { matrixDamage: 10 } },
  { level: 9, needStars: 26 },
  { level: 10, needStars: 28, modes: { lme2: { damageBoss: 30, chilled: 50 } } },
  { level: 11, needStars: 30, stats: { matrixDamage: 12 } },
];

export const MATRIX_MAX_LEVEL = 11;

/** 1:1 复刻 SIO 单阶与累计消耗表 */
function buildCumulated(arr: readonly number[]): readonly number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    out.push(sum);
  }
  return out;
}

const SYNERGY_AWAKEN_STEP: readonly number[] = [3, 3, 5, 5, 8, 8, 8, 8, 15, 15, 15, 15]
  .reduce<number[]>((acc, val) => [...acc, 0, 0, 0, 0, val], [0])
  .concat([
    2, 2, 2, 3, 6, 2, 2, 2, 3, 6, 2, 2, 2, 3, 6, 2, 2, 2, 3, 6,
    2, 2, 2, 3, 6, 2, 2, 2, 3, 6, 3, 3, 3, 4, 7, 3, 3, 3, 4, 7,
  ]);

const SYNERGY_SHARD_STEP: readonly number[] = [50, 80, 150, 200, 250, 300, 350, 400, 500, 600, 700, 800]
  .reduce<number[]>((acc, val) => [...acc, 0, 0, 0, 0, val], [0])
  .concat([
    100, 100, 100, 200, 300, 100, 100, 100, 200, 300, 100, 100, 100, 200, 300,
    100, 100, 100, 200, 300, 100, 100, 100, 200, 300, 100, 100, 100, 200, 300,
    100, 100, 100, 200, 300, 100, 100, 100, 200, 300,
  ]);

export const AWAKENING_CORES_COUNT = {
  Common: [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 5, 7, 12] as readonly number[],
  S: [0, 0, 0, 0, 0, 0, 0, 1, 2, 4, 8, 15, 30, 30, 30] as readonly number[],
  SP: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1] as readonly number[],
  matrix: [0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4] as readonly number[],
  synergy: SYNERGY_AWAKEN_STEP,
} as const;

export const AWAKENING_CORES_COUNT_CUMULATED = {
  Common: buildCumulated(AWAKENING_CORES_COUNT.Common),
  S: buildCumulated(AWAKENING_CORES_COUNT.S),
  SP: buildCumulated(AWAKENING_CORES_COUNT.SP),
  matrix: buildCumulated(AWAKENING_CORES_COUNT.matrix),
  synergy: buildCumulated(AWAKENING_CORES_COUNT.synergy),
} as const;

export const MATRIX_CORES_COUNT: readonly number[] = [0, 25, 30, 35, 40, 45, 55, 65, 75, 90, 90, 90];
export const MATRIX_CORES_COUNT_CUMULATED: readonly number[] = buildCumulated(MATRIX_CORES_COUNT);

export const SHARDS_COUNT = {
  Common: [0, 0, 10, 50, 100, 150, 300, 200, 250, 300, 350, 400, 500] as readonly number[],
  S: [0, 120, 40, 80, 120, 200, 400, 200, 250, 300, 350, 400, 500, 550, 600] as readonly number[],
  SP: [0, 0, 10, 20, 30, 60, 100, 30, 50, 70, 90, 120, 160] as readonly number[],
  synergy: SYNERGY_SHARD_STEP,
} as const;

export const SHARDS_COUNT_CUMULATED = {
  Common: buildCumulated(SHARDS_COUNT.Common),
  S: buildCumulated(SHARDS_COUNT.S),
  SP: buildCumulated(SHARDS_COUNT.SP),
  synergy: buildCumulated(SHARDS_COUNT.synergy),
} as const;

export const SYNERGY_MILESTONE_LEVELS: readonly number[] = SYNERGY_AWAKEN_STEP.map((c, lv) =>
  c !== 0 ? lv : 0,
).filter((lv, idx, arr) => idx === arr.indexOf(lv));

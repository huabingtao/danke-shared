/**
 * 《弹壳特攻队》收藏品套装（38 套）、自定义收藏组（4 组）与装备专属收藏品联动表
 * 1:1 对齐 sio-tools.exp0.dev mod 992677 + mod 305754 + mod 220783
 */

import type { StatMap, WhitelistedGearId } from './gear-whitelist';
import type { CollectibleId } from './collectible-database';

export type CollectibleSetThresholdKey = 'gold' | 'red' | 'total' | 'goldEach' | 'redEach';

export interface CollectibleSetStarsMap {
  gold?: Partial<Record<number, StatMap>>;
  red?: Partial<Record<number, StatMap>>;
  total?: Partial<Record<number, StatMap>>;
  goldEach?: Partial<Record<number, StatMap>>;
  redEach?: Partial<Record<number, StatMap>>;
}

export interface CollectibleSetDefinition {
  id: CollectibleSetId;
  nameZh: string;
  collectibles: readonly CollectibleId[];
  stars: CollectibleSetStarsMap;
}

export const COLLECTIBLE_SET_IDS = [
  "Impression Idols",
  "Open Void Gate",
  "Close to Creation",
  "Hyperrift Tech",
  "Realizing Childhood Dreams",
  "Summon the Divine Dragon",
  "Erudite Heirloom",
  "Conduct Experiments",
  "Otherworld Treasure",
  "Meaning of Life",
  "Interdimension Movement",
  "Transgalactic Tentacle",
  "Multiverse Perspective",
  "Rewriting the Stars' Memories",
  "Goldfinger",
  "Cyber Wonderland",
  "Summon the Stand-in!",
  "Try all possibilities",
  "Brewing Recipe",
  "Wind Totem",
  "When Cosmic Stars Shine",
  "Genesis",
  "Luck Through the Roof",
  "First Myth",
  "Parallel Dimension",
  "Uncontrollable Superpower",
  "Just Enough to Ignore the Fog",
  "Merfolk Disguise Attempt",
  "Drones are Safest",
  "Seeking the Door of Dimensions",
  "Unbreakable",
  "Extraterrestrial Ritual",
  "Dreamseeker Voyage",
  "Deleted Memories",
  "Inescapable",
  "Dream or Reality?",
  "Life Reboot Device",
  "Corner of the Universe I",
  "Corner of the Universe III"
] as const;
export type CollectibleSetId = (typeof COLLECTIBLE_SET_IDS)[number];

export const COLLECTIBLE_SETS: Record<CollectibleSetId, CollectibleSetDefinition> = {
  "Impression Idols": {"id":"Impression Idols","nameZh":"摹仿秀","collectibles":["Nano-Mimetic Mask","Clone Mirror","Cosmic Compass","Infinity Score"],"stars":{"gold":{"20":{"critDamage":15}},"red":{"20":{"critDamage":15,"skillDamage":20}},"total":{"25":{"atkPercent":6}}}},
  "Open Void Gate": {"id":"Open Void Gate","nameZh":"打开虚空之门","collectibles":["Angelic Tear Crystal","Otherworld Key","Micro Artificial Sun","Antiparticle Gourd"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}},"goldEach":{"3":{"shieldDamage":5}},"redEach":{"3":{"skillDamage":10}},"total":{"25":{"critDamage":10,"shieldDamage":10}}}},
  "Close to Creation": {"id":"Close to Creation","nameZh":"接近造物","collectibles":["Atomic Mech","Time Essence Bottle","Micro Artificial Sun","Antiparticle Gourd"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}},"redEach":{"3":{"shieldDamage":10}},"total":{"25":{"shieldDamage":15}}}},
  "Hyperrift Tech": {"id":"Hyperrift Tech","nameZh":"超维技术","collectibles":["Life Hourglass","Dimension Foil","Super Circuit Board","Comms Conch"],"stars":{"gold":{"20":{"laceration":5}},"red":{"20":{"laceration":5}},"total":{"25":{"atkPercent":6}}}},
  "Realizing Childhood Dreams": {"id":"Realizing Childhood Dreams","nameZh":"实现童年的梦想","collectibles":["Memory Editor","Temporal Rewinder","Spatial Rewinder","Holodream Fluid"],"stars":{"goldEach":{"3":{"xenoSyncRate":10}},"total":{"25":{"xenoResDuration":1}}}},
  "Summon the Divine Dragon": {"id":"Summon the Divine Dragon","nameZh":"召唤神龙","collectibles":["Atomic Mech","Time Essence Bottle","Dragon Tooth","Hyper Neuron"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}}}},
  "Erudite Heirloom": {"id":"Erudite Heirloom","nameZh":"智慧传承","collectibles":["Human Genome Mapping","Book of Ancient Wisdom","Otherworld Key","Starcore Diamond"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}}}},
  "Conduct Experiments": {"id":"Conduct Experiments","nameZh":"在安全的场地进行试验","collectibles":["Cyber Totem","Clone Mirror","Dreamscape Puzzle","Gene Splicer"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}}}},
  "Otherworld Treasure": {"id":"Otherworld Treasure","nameZh":"异界宝藏","collectibles":["Immortal Lucky Coin","Instellar Transition Matrix Design","Angelic Tear Crystal","Unicorn's Horn"],"stars":{}},
  "Meaning of Life": {"id":"Meaning of Life","nameZh":"生命的真谛","collectibles":["High-Lat Energy Cube","Void Bloom","Eye of True Vision","Life Hourglass"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}}}},
  "Interdimension Movement": {"id":"Interdimension Movement","nameZh":"跨维度行动","collectibles":["Nano-Mimetic Mask","Dice of Destiny","Dimension Foil","Mental Sync Helm"],"stars":{}},
  "Transgalactic Tentacle": {"id":"Transgalactic Tentacle","nameZh":"跨越星系的触手","collectibles":["Instellar Transition Matrix Design","Hyper Neuron","Hydraulic Flipper","Klein Bottle"],"stars":{"total":{"25":{"atkPercent":6}}}},
  "Multiverse Perspective": {"id":"Multiverse Perspective","nameZh":"多元宇宙视角","collectibles":["Eye of True Vision","Dreamscape Puzzle","Wildfire Furnace","Wormhole Detector"],"stars":{"total":{"25":{"atkPercent":6}}}},
  "Rewriting the Stars' Memories": {"id":"Rewriting the Stars' Memories","nameZh":"改写星系的记忆","collectibles":["Starcore Diamond","Memory Editor","Mini Dyson Sphere","Star-Rail Passenger Card"],"stars":{"total":{"25":{"atkPercent":6}}}},
  "Goldfinger": {"id":"Goldfinger","nameZh":"金手指","collectibles":["Dice of Destiny","Spatial Rewinder","Shuttle Capsule","Neurochip"],"stars":{"gold":{"10":{"skillDamage":20}},"red":{"10":{"skillDamage":20,"weakened":10},"20":{"weakened":20}},"total":{"25":{"atkPercent":6}}}},
  "Cyber Wonderland": {"id":"Cyber Wonderland","nameZh":"赛博仙境","collectibles":["Unicorn's Horn","Spatial Rewinder","Anti-Gravity Device","Portable Mech Case"],"stars":{"gold":{"20":{"skillDamage":10}},"red":{"10":{"poisoned":10},"20":{"poisoned":10,"skillDamage":10}},"total":{"25":{"atkPercent":6}}}},
  "Summon the Stand-in!": {"id":"Summon the Stand-in!","nameZh":"召唤替身！","collectibles":["Dark Matter Construct","Timeline Cube","Omni-Symbiote","Prophet's Tarot"],"stars":{"gold":{"20":{"atkPercent":4}},"red":{"20":{"atkPercent":6}}}},
  "Try all possibilities": {"id":"Try all possibilities","nameZh":"尝试所有可能性","collectibles":["Atomic Mech","Timeline Cube","Plasma Sword","Geocore Orb"],"stars":{"gold":{"10":{"critDamage":20},"20":{"shieldDamage":20,"poisoned":10}},"red":{"10":{"skillDamage":20},"20":{"critDamage":20,"poisoned":10}},"total":{"25":{"atkPercent":6}}}},
  "Brewing Recipe": {"id":"Brewing Recipe","nameZh":"酿酒偏方","collectibles":["Time Essence Bottle","Omni-Symbiote","Nuclear Battery","Aquacore Orb"],"stars":{"gold":{"10":{"shieldDamage":10},"20":{"skillDamage":20}},"red":{"10":{"critDamage":20},"20":{"shieldDamage":20}},"total":{"25":{"atkPercent":6}}}},
  "Wind Totem": {"id":"Wind Totem","nameZh":"风之图腾","collectibles":["Cyber Totem","Prophet's Tarot","Mystical Halo","Aerocore Orb"],"stars":{"total":{"25":{"atkPercent":6}}}},
  "When Cosmic Stars Shine": {"id":"When Cosmic Stars Shine","nameZh":"宇宙群星闪耀时","collectibles":["Aquarius Starlight","Pisces Starlight","Aries Starlight","Taurus Starlight"],"stars":{"goldEach":{"3":{"shieldDamage":30,"ssMiscPath":13}},"redEach":{"3":{"skillDamage":60,"ssMiscPath":25}},"total":{"25":{"shieldDamage":30,"damageBoss":20,"ssMiscPath":38}}}},
  "Genesis": {"id":"Genesis","nameZh":"创世纪","collectibles":["Human Genome Mapping","Old Medical Book","Savior's Memento"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Luck Through the Roof": {"id":"Luck Through the Roof","nameZh":"幸运值爆表","collectibles":["Immortal Lucky Coin","Lucky Charm","Mystical Halo"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "First Myth": {"id":"First Myth","nameZh":"最早的神话故事","collectibles":["Angelic Tear Crystal","Tablet of Epics","Primordial War Drum"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Parallel Dimension": {"id":"Parallel Dimension","nameZh":"平行宇宙","collectibles":["Otherworld Key","Flaming Plume","Astral Dewdrop"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Uncontrollable Superpower": {"id":"Uncontrollable Superpower","nameZh":"超能失控","collectibles":["High-Lat Energy Cube","Nuclear Battery","Plasma Sword"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Just Enough to Ignore the Fog": {"id":"Just Enough to Ignore the Fog","nameZh":"恰好能无视迷雾","collectibles":["Eye of True Vision","Nuclear Battery","Plasma Sword"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Merfolk Disguise Attempt": {"id":"Merfolk Disguise Attempt","nameZh":"试图冒充鲛人","collectibles":["Nano-Mimetic Mask","Hydraulic Flipper","Comms Conch"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Drones are Safest": {"id":"Drones are Safest","nameZh":"无人驾驶最安全","collectibles":["Mental Sync Helm","Hydraulic Flipper","Comms Conch"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Seeking the Door of Dimensions": {"id":"Seeking the Door of Dimensions","nameZh":"寻找维度之门","collectibles":["Dimension Foil","Anti-Gravity Device","Superhuman Pill"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Unbreakable": {"id":"Unbreakable","nameZh":"坚不可摧","collectibles":["Dragon Tooth","Mini Dyson Sphere","Micro Artificial Sun"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Extraterrestrial Ritual": {"id":"Extraterrestrial Ritual","nameZh":"异星仪式","collectibles":["Cyber Totem","Wildfire Furnace","Infinity Score"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Dreamseeker Voyage": {"id":"Dreamseeker Voyage","nameZh":"探梦之旅","collectibles":["Dreamscape Puzzle","Wildfire Furnace","Infinity Score"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Deleted Memories": {"id":"Deleted Memories","nameZh":"被删除的记忆","collectibles":["Memory Editor","Shuttle Capsule","Neurochip"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Inescapable": {"id":"Inescapable","nameZh":"无法摆脱","collectibles":["Spatial Rewinder","Shuttle Capsule","Neurochip"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Dream or Reality?": {"id":"Dream or Reality?","nameZh":"梦境还是现实？","collectibles":["Dark Matter Construct","Geocore Orb","Aquacore Orb"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Life Reboot Device": {"id":"Life Reboot Device","nameZh":"人生重开器","collectibles":["Omni-Symbiote","Geocore Orb","Aquacore Orb"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Corner of the Universe I": {"id":"Corner of the Universe I","nameZh":"宇宙的一隅Ⅰ","collectibles":["Aquarius Starlight","Gemini Starlight","Cancer Starlight"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
  "Corner of the Universe III": {"id":"Corner of the Universe III","nameZh":"宇宙的一隅Ⅲ","collectibles":["Aries Starlight","Gemini Starlight","Cancer Starlight"],"stars":{"gold":{"15":{"atkPercent":4}},"red":{"15":{"atkPercent":6}}}},
};

/** 动态装备联动所需的 4 套核心红品套装成员（1:1 对齐 SIO mod 992677） */
export const CORE_GEAR_SET_MEMBERS = {
  dragon: COLLECTIBLE_SETS['Summon the Divine Dragon'].collectibles,
  experiments: COLLECTIBLE_SETS['Conduct Experiments'].collectibles,
  standIn: COLLECTIBLE_SETS['Summon the Stand-in!'].collectibles,
  heirloom: COLLECTIBLE_SETS['Erudite Heirloom'].collectibles,
} as const;

// ==================== 自定义收藏组（5 组，1:1 对齐游戏 5.5.0 CollectionCustomSetValue.csv / EquipFeature.csv） ====================
export type CustomSetIndex = 0 | 1 | 2 | 3 | 4;

/** 满槽后强化槽进阶词条（type=2）对应的 1~8 阶星级门槛（与 CollectionCustomSetValue.csv 一致） */
export const CUSTOM_SET_ADVANCED_THRESHOLDS = [5, 12, 24, 36, 50, 60, 70, 80] as const;

export interface CustomSetDefinition {
  index: CustomSetIndex;
  nameZh: string;
  size: number;
  /** 当前游戏版本可升级的强化等级上限（第 5 组 5.5.0 暂未开放 advanced 强化槽，上限为 0） */
  maxLevel: number;
  /** type=1 tier=3：按组内传说红品数量（1..size）各档加成（单档与 epic 互斥取高） */
  legend: Record<number, StatMap>;
  /** type=1 tier=2：按组内史诗及以上数量（1..size）各档兜底加成（70% 终攻，用于 7 红 1 金等混搭场景） */
  epic: Record<number, StatMap>;
  /** type=2 tier=5：满槽后，按前 level 个强化槽内传奇红品星级总和（5/12/24/36/50/60/70/80）各档加成 */
  advanced: Record<number, StatMap>;
  /** type=2 tier=4：满槽后，按前 level 个强化槽内史诗及以上星级总和各档兜底终攻 */
  advancedEpic: Record<number, StatMap>;
  /** type=2 tier=1：满槽后，按已解锁强化槽数量（1..maxLevel）各档基础终攻 */
  advancedSlot: Record<number, StatMap>;
}

const CUSTOM_SET_8_LEGEND: Record<number, StatMap> = {
  1: { critDamage: 10, atkFinal: 800 },
  2: { skillDamage: 10, atkFinal: 1600 },
  3: { critDamage: 15, atkFinal: 2400 },
  4: { poisoned: 5, weakened: 5, chilled: 5, atkFinal: 3600 },
  5: { skillDamage: 30, atkFinal: 8000 },
  6: { poisoned: 10, weakened: 10, chilled: 10, atkFinal: 16000 },
  7: { critDamage: 30, atkFinal: 32000 },
  8: { poisoned: 10, weakened: 10, chilled: 10, atkFinal: 64000 },
};

const CUSTOM_SET_8_EPIC: Record<number, StatMap> = {
  1: { atkFinal: 560 },
  2: { atkFinal: 1120 },
  3: { atkFinal: 1680 },
  4: { atkFinal: 2520 },
  5: { atkFinal: 5600 },
  6: { atkFinal: 11200 },
  7: { atkFinal: 22400 },
  8: { atkFinal: 44800 },
};

const CUSTOM_SET_8_ADVANCED: Record<number, StatMap> = {
  5: { critDamage: 20, atkFinal: 3000 },
  12: { skillDamage: 20, atkFinal: 6500 },
  24: { poisoned: 10, weakened: 10, chilled: 10, atkFinal: 14500 },
  36: { critDamage: 40, atkFinal: 22000 },
  50: { atkFinal: 32000 },
  60: { poisoned: 15, weakened: 15, chilled: 15, atkFinal: 36000 },
  70: { skillDamage: 40, atkFinal: 39500 },
  80: { poisoned: 25, weakened: 25, chilled: 25, damageBoss: 20, atkFinal: 65000 },
};

const CUSTOM_SET_8_ADVANCED_EPIC: Record<number, StatMap> = {
  5: { atkFinal: 2500 },
  12: { atkFinal: 5500 },
  24: { atkFinal: 11000 },
  36: { atkFinal: 16500 },
  50: { atkFinal: 24000 },
  60: { atkFinal: 27000 },
  70: { atkFinal: 30500 },
  80: { atkFinal: 45800 },
};

const CUSTOM_SET_8_ADVANCED_SLOT: Record<number, StatMap> = {
  1: { atkFinal: 1500 },
  2: { atkFinal: 2500 },
  3: { atkFinal: 3000 },
  4: { atkFinal: 4000 },
  5: { atkFinal: 6000 },
  6: { atkFinal: 7000 },
  7: { atkFinal: 12200 },
  8: { atkFinal: 23400 },
};

export const CUSTOM_SET_DEFINITIONS: readonly CustomSetDefinition[] = [
  {
    index: 0,
    nameZh: '自定义典藏套装 1',
    size: 4,
    maxLevel: 4,
    legend: {
      1: { critDamage: 10, atkFinal: 800 },
      2: { skillDamage: 10, atkFinal: 1600 },
      3: { critDamage: 15, atkFinal: 2400 },
      4: { poisoned: 5, weakened: 5, chilled: 5, atkFinal: 3600 },
    },
    epic: {
      1: { atkFinal: 560 },
      2: { atkFinal: 1120 },
      3: { atkFinal: 1680 },
      4: { atkFinal: 2520 },
    },
    advanced: {
      5: { critDamage: 20, atkFinal: 3000 },
      12: { skillDamage: 20, atkFinal: 6500 },
      24: { poisoned: 10, weakened: 10, chilled: 10, atkFinal: 14500 },
      36: { critDamage: 40, atkFinal: 22000 },
    },
    advancedEpic: {
      5: { atkFinal: 2500 },
      12: { atkFinal: 5500 },
      24: { atkFinal: 11000 },
      36: { atkFinal: 16500 },
    },
    advancedSlot: {
      1: { atkFinal: 1500 },
      2: { atkFinal: 2500 },
      3: { atkFinal: 3000 },
      4: { atkFinal: 4000 },
    },
  },
  {
    index: 1,
    nameZh: '自定义典藏套装 2',
    size: 8,
    maxLevel: 8,
    legend: CUSTOM_SET_8_LEGEND,
    epic: CUSTOM_SET_8_EPIC,
    advanced: CUSTOM_SET_8_ADVANCED,
    advancedEpic: CUSTOM_SET_8_ADVANCED_EPIC,
    advancedSlot: CUSTOM_SET_8_ADVANCED_SLOT,
  },
  {
    index: 2,
    nameZh: '自定义典藏套装 3',
    size: 8,
    maxLevel: 8,
    legend: CUSTOM_SET_8_LEGEND,
    epic: CUSTOM_SET_8_EPIC,
    advanced: CUSTOM_SET_8_ADVANCED,
    advancedEpic: CUSTOM_SET_8_ADVANCED_EPIC,
    advancedSlot: CUSTOM_SET_8_ADVANCED_SLOT,
  },
  {
    index: 3,
    nameZh: '自定义典藏套装 4',
    size: 8,
    maxLevel: 8,
    legend: CUSTOM_SET_8_LEGEND,
    epic: CUSTOM_SET_8_EPIC,
    advanced: CUSTOM_SET_8_ADVANCED,
    advancedEpic: CUSTOM_SET_8_ADVANCED_EPIC,
    advancedSlot: CUSTOM_SET_8_ADVANCED_SLOT,
  },
  {
    index: 4,
    nameZh: '自定义典藏套装 5',
    size: 8,
    maxLevel: 0,
    legend: CUSTOM_SET_8_LEGEND,
    epic: CUSTOM_SET_8_EPIC,
    advanced: {},
    advancedEpic: {},
    advancedSlot: {},
  },
];

// ==================== 装备专属收藏品与套装静态联动表 ====================
export interface ItemCollectibleRule {
  stars: Record<number, StatMap>;
  ownAtkPercent?: Partial<Record<number, number>>;
  transmuteDamage?: { stars: number; perStack: number };
}

export interface ItemSetBonusRule {
  setId: CollectibleSetId;
  collectibles: readonly CollectibleId[];
  stars: CollectibleSetStarsMap;
}

export interface ItemCollectibleLinks {
  collectibles?: Partial<Record<CollectibleId, ItemCollectibleRule>>;
  sets?: readonly ItemSetBonusRule[];
}

export const ITEM_COLLECTIBLE_LINKS: Partial<Record<WhitelistedGearId | 'Eternal Suit' | 'Voidwaker Treads', ItemCollectibleLinks>> = {
  "Twin Lance": {
    "collectibles": {
      "Ultimate Infinite Source": {
        "stars": {
          "1": {
            "shieldDamage": 60
          },
          "5": {
            "damageTransmute": 3
          },
          "10": {
            "damageTransmute": 6
          }
        },
        "ownAtkPercent": {
          "2": 10,
          "4": 10,
          "7": 18,
          "9": 18
        },
        "transmuteDamage": {
          "stars": 8,
          "perStack": 2
        }
      }
    },
    "sets": [
      {
        "setId": "Erudite Heirloom",
        "collectibles": [
          "Human Genome Mapping",
          "Book of Ancient Wisdom",
          "Otherworld Key",
          "Starcore Diamond"
        ],
        "stars": {
          "total": {
            "25": {
              "vulnerability": 15
            }
          },
          "goldEach": {
            "3": {
              "ssMiscPath": 20
            }
          }
        }
      },
      {
        "setId": "Summon the Stand-in!",
        "collectibles": [
          "Dark Matter Construct",
          "Timeline Cube",
          "Omni-Symbiote",
          "Prophet's Tarot"
        ],
        "stars": {
          "redEach": {
            "3": {
              "damageBoss": 20
            }
          }
        }
      }
    ]
  },
  "Evervoid Armor": {
    "sets": [
      {
        "setId": "Otherworld Treasure",
        "collectibles": [
          "Immortal Lucky Coin",
          "Instellar Transition Matrix Design",
          "Angelic Tear Crystal",
          "Unicorn's Horn"
        ],
        "stars": {
          "goldEach": {
            "3": {
              "shieldDamage": 5
            }
          },
          "redEach": {
            "3": {
              "clarity": 10
            }
          },
          "total": {
            "25": {
              "skillDamage": 20
            }
          }
        }
      }
    ]
  },
  "Armor of Quietus": {
    "collectibles": {
      "Spatial Rewinder": {
        "stars": {
          "10": {
            "atkPercent": 20
          }
        }
      },
      "Tablet of Epics": {
        "stars": {
          "10": {
            "atkPercent": 10
          }
        }
      }
    }
  },
  "Eternal Suit": {
    "collectibles": {
      "High-Lat Energy Cube": {
        "stars": {
          "10": {
            "skillDamage": 20
          }
        }
      },
      "Klein Bottle": {
        "stars": {
          "10": {
            "skillDamage": 10
          }
        }
      },
      "Omni-Symbiote": {
        "stars": {
          "10": {
            "skillDamage": 20
          }
        }
      }
    }
  },
  "Judgment Necklace": {
    "sets": [
      {
        "setId": "Meaning of Life",
        "collectibles": [
          "High-Lat Energy Cube",
          "Void Bloom",
          "Eye of True Vision",
          "Life Hourglass"
        ],
        "stars": {
          "goldEach": {
            "3": {
              "skillDamage": 10
            }
          },
          "redEach": {
            "3": {
              "weakened": 10
            }
          },
          "total": {
            "25": {
              "critDamage": 18
            }
          }
        }
      }
    ]
  },
  "Voidwaker Emblem": {
    "collectibles": {
      "Lucky Charm": {
        "stars": {
          "5": {
            "voidNeckBoost": 10
          },
          "10": {
            "critRate": 10
          }
        }
      },
      "Memory Editor": {
        "stars": {
          "3": {
            "critRate": 20
          },
          "5": {
            "critRate": 20
          },
          "10": {
            "voidNeckBoost": 20
          }
        }
      }
    }
  },
  "Stardust Sash": {
    "collectibles": {
      "Gravity Singularity": {
        "stars": {
          "1": {
            "skillDamage": 80
          },
          "5": {
            "eternalMultiplier": 5
          },
          "10": {
            "eternalMultiplier": 5
          }
        },
        "transmuteDamage": {
          "stars": 8,
          "perStack": 2
        }
      }
    },
    "sets": [
      {
        "setId": "Interdimension Movement",
        "collectibles": [
          "Nano-Mimetic Mask",
          "Dice of Destiny",
          "Dimension Foil",
          "Mental Sync Helm"
        ],
        "stars": {
          "goldEach": {
            "3": {
              "shieldDamage": 10
            }
          },
          "redEach": {
            "3": {
              "skillDamage": 25
            }
          },
          "total": {
            "25": {
              "eternalMultiplier": 5
            }
          }
        }
      }
    ]
  },
  "Twisting Belt": {
    "collectibles": {
      "Safehouse Map": {
        "stars": {
          "5": {
            "maxEnergyFlux": 10
          },
          "10": {
            "maxEnergyFlux": 10
          }
        }
      },
      "Holodream Fluid": {
        "stars": {
          "3": {
            "maxEnergyFlux": 15
          },
          "5": {
            "maxEnergyFlux": 15
          },
          "10": {
            "maxEnergyFlux": 30
          }
        }
      },
      "Taurus Starlight": {
        "stars": {
          "3": {
            "maxEnergyFlux": 15
          },
          "5": {
            "maxEnergyFlux": 15
          },
          "10": {
            "maxEnergyFlux": 30
          }
        }
      }
    }
  },
  "Moonscar Bracer": {
    "sets": [
      {
        "setId": "Summon the Divine Dragon",
        "collectibles": [
          "Atomic Mech",
          "Time Essence Bottle",
          "Dragon Tooth",
          "Hyper Neuron"
        ],
        "stars": {
          "goldEach": {
            "3": {
              "shieldDamage": 10
            }
          }
        }
      }
    ]
  },
  "Voidwaker Handguards": {
    "collectibles": {
      "Savior's Memento": {
        "stars": {
          "5": {
            "damageBoss": 20
          }
        }
      },
      "Hyper Neuron": {
        "stars": {
          "10": {
            "damageBoss": 30
          }
        }
      }
    }
  },
  "Glacial Warboots": {
    "sets": [
      {
        "setId": "Conduct Experiments",
        "collectibles": [
          "Cyber Totem",
          "Clone Mirror",
          "Dreamscape Puzzle",
          "Gene Splicer"
        ],
        "stars": {
          "redEach": {
            "3": {
              "shieldDamage": 10,
              "glacialBloodline": 12
            }
          },
          "total": {
            "25": {
              "chilled": 50
            }
          }
        }
      }
    ]
  }
};

export interface OptimizerSetMilestone {
  setId: CollectibleSetId;
  key: CollectibleSetThresholdKey;
  value: number;
}

/** 全量红品套装里程碑索引（1:1 复刻 SIO mod 220783，供升星优化器生成 suit-combo 组合节点） */
export const ALL_OPTIMIZER_SET_MILESTONES: readonly OptimizerSetMilestone[] = [
  {
    "setId": "Realizing Childhood Dreams",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Realizing Childhood Dreams",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Impression Idols",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Impression Idols",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Impression Idols",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Open Void Gate",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Open Void Gate",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Open Void Gate",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Open Void Gate",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Open Void Gate",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Close to Creation",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Close to Creation",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Close to Creation",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Close to Creation",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Hyperrift Tech",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Hyperrift Tech",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Hyperrift Tech",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Summon the Divine Dragon",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Summon the Divine Dragon",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Erudite Heirloom",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Erudite Heirloom",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Conduct Experiments",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Conduct Experiments",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Meaning of Life",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Meaning of Life",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Transgalactic Tentacle",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Multiverse Perspective",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Rewriting the Stars' Memories",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Goldfinger",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Goldfinger",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Goldfinger",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Goldfinger",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Cyber Wonderland",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Cyber Wonderland",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Cyber Wonderland",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Cyber Wonderland",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Summon the Stand-in!",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Summon the Stand-in!",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Try all possibilities",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Try all possibilities",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Try all possibilities",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Try all possibilities",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Try all possibilities",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Brewing Recipe",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Brewing Recipe",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Brewing Recipe",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Brewing Recipe",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Brewing Recipe",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Wind Totem",
    "key": "total",
    "value": 25
  },
  {
    "setId": "When Cosmic Stars Shine",
    "key": "total",
    "value": 25
  },
  {
    "setId": "When Cosmic Stars Shine",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "When Cosmic Stars Shine",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Genesis",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Genesis",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Luck Through the Roof",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Luck Through the Roof",
    "key": "red",
    "value": 15
  },
  {
    "setId": "First Myth",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "First Myth",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Parallel Dimension",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Parallel Dimension",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Uncontrollable Superpower",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Uncontrollable Superpower",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Just Enough to Ignore the Fog",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Just Enough to Ignore the Fog",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Merfolk Disguise Attempt",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Merfolk Disguise Attempt",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Drones are Safest",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Drones are Safest",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Unbreakable",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Unbreakable",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Extraterrestrial Ritual",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Extraterrestrial Ritual",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Dreamseeker Voyage",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Dreamseeker Voyage",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Deleted Memories",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Deleted Memories",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Inescapable",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Inescapable",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Dream or Reality?",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Dream or Reality?",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Life Reboot Device",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Life Reboot Device",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Corner of the Universe I",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Corner of the Universe I",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Corner of the Universe III",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Corner of the Universe III",
    "key": "red",
    "value": 15
  },
  {
    "setId": "Erudite Heirloom",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Erudite Heirloom",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Summon the Stand-in!",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Otherworld Treasure",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Otherworld Treasure",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Otherworld Treasure",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Meaning of Life",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Meaning of Life",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Meaning of Life",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Interdimension Movement",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Interdimension Movement",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Interdimension Movement",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Summon the Divine Dragon",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Conduct Experiments",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Conduct Experiments",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Transgalactic Tentacle",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Transgalactic Tentacle",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Transgalactic Tentacle",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Transgalactic Tentacle",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Impression Idols",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Impression Idols",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Multiverse Perspective",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Multiverse Perspective",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Multiverse Perspective",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Multiverse Perspective",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Hyperrift Tech",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Hyperrift Tech",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Rewriting the Stars' Memories",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Rewriting the Stars' Memories",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Rewriting the Stars' Memories",
    "key": "red",
    "value": 10
  },
  {
    "setId": "Rewriting the Stars' Memories",
    "key": "red",
    "value": 20
  },
  {
    "setId": "Goldfinger",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Close to Creation",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Wind Totem",
    "key": "gold",
    "value": 10
  },
  {
    "setId": "Wind Totem",
    "key": "gold",
    "value": 20
  },
  {
    "setId": "Summon the Stand-in!",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Summon the Stand-in!",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Summon the Divine Dragon",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Summon the Divine Dragon",
    "key": "total",
    "value": 25
  },
  {
    "setId": "Conduct Experiments",
    "key": "goldEach",
    "value": 3
  },
  {
    "setId": "Erudite Heirloom",
    "key": "redEach",
    "value": 3
  },
  {
    "setId": "Seeking the Door of Dimensions",
    "key": "gold",
    "value": 15
  },
  {
    "setId": "Seeking the Door of Dimensions",
    "key": "red",
    "value": 15
  }
];

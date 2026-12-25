import type {
  IchibanBoxSpec,
  IchibanTemplateKey,
  IchibanTemplateSpec,
} from "./types";

export const ICHIBAN_DIAMOND_PER_TICKET = 300;
export const ICHIBAN_POINTS_PER_TICKET = 30;
export const ICHIBAN_JACKPOT_YIELD_THRESHOLD = 80;
export const ICHIBAN_RECOMMEND_YIELD_THRESHOLD = 70;
export const ICHIBAN_WATCH_YIELD_THRESHOLD = 55;
export const ICHIBAN_DEFAULT_BOX_ID = "206";
export const ICHIBAN_FEATURED_BOX_IDS = ["206", "207", "208", "216", "217", "212"] as const;

export const ICHIBAN_TEMPLATES: readonly IchibanTemplateSpec[] = [
  {
    key: "3p_160_core",
    label: "3票 · 160抽",
    ticketCost: 3,
    totalDraws: 160,
    maxStocks: { A: 1, B: 2, C: 5, D: 12, E: 40, F: 40, G: 60 },
    points: { A: 1080, B: 540, C: 216, D: 90, E: 27, F: 27, G: 18 },
    lastPoints: 1080,
  },
  {
    key: "3p_160_dual",
    label: "3票 · 160抽(双A)",
    ticketCost: 3,
    totalDraws: 160,
    maxStocks: { A: 2, B: 3, C: 6, D: 9, E: 40, F: 40, G: 60 },
    points: { A: 540, B: 360, C: 180, D: 120, E: 27, F: 27, G: 18 },
    lastPoints: 540,
  },
  {
    key: "2p_240_core",
    label: "2票 · 240抽",
    ticketCost: 2,
    totalDraws: 240,
    maxStocks: { A: 2, B: 4, C: 9, D: 15, E: 30, F: 90, G: 90 },
    points: { A: 540, B: 270, C: 120, D: 72, E: 36, F: 12, G: 12 },
    lastPoints: 540,
  },
  {
    key: "2p_120_epic",
    label: "2票 · 120抽",
    ticketCost: 2,
    totalDraws: 120,
    maxStocks: { A: 1, B: 3, C: 6, D: 10, E: 30, F: 30, G: 40 },
    points: { A: 540, B: 180, C: 90, D: 54, E: 18, F: 18, G: 12 },
    lastPoints: 540,
  },
  {
    key: "3p_80_epic",
    label: "3票 · 80抽",
    ticketCost: 3,
    totalDraws: 80,
    maxStocks: { A: 1, B: 2, C: 3, D: 4, E: 20, F: 20, G: 30 },
    points: { A: 540, B: 270, C: 180, D: 135, E: 27, F: 27, G: 18 },
    lastPoints: 540,
  },
  {
    key: "2p_80_suit",
    label: "2票 · 80抽",
    ticketCost: 2,
    totalDraws: 80,
    maxStocks: { A: 1, B: 2, C: 3, D: 4, E: 20, F: 20, G: 30 },
    points: { A: 360, B: 180, C: 120, D: 90, E: 18, F: 18, G: 12 },
    lastPoints: 360,
  },
];

export const ICHIBAN_BOXES: readonly IchibanBoxSpec[] = [
  {
    "id": "205",
    "boxId": 205,
    "seasonId": "20260504",
    "templateKey": "3p_160_core",
    "ticketCost": 3,
    "totalDraws": 160,
    "name": "核心自选宝箱",
    "tiers": {
      "A": {
        "itemId": 92,
        "name": "核心自选宝箱",
        "qty": 1,
        "maxStock": 1,
        "points": 1080,
        "icon": "seniorselectBox1",
        "quality": 7
      },
      "B": {
        "itemId": 31107,
        "name": "S级杰出装备自选礼包",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "equip_choose_S_4",
        "quality": 4
      },
      "C": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 15,
        "maxStock": 5,
        "points": 216,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "D": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 5,
        "maxStock": 12,
        "points": 90,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 2,
        "maxStock": 40,
        "points": 27,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 600,
        "maxStock": 40,
        "points": 27,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 600,
        "maxStock": 60,
        "points": 18,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 202,
      "name": "神炼核心",
      "qty": 1,
      "maxStock": 1,
      "points": 1080,
      "icon": "Surpass_core",
      "quality": 7
    },
    "shortTitle": "神炼核心"
  },
  {
    "id": "206",
    "boxId": 206,
    "seasonId": "20260504",
    "templateKey": "3p_160_core",
    "ticketCost": 3,
    "totalDraws": 160,
    "name": "核心自选宝箱",
    "tiers": {
      "A": {
        "itemId": 92,
        "name": "核心自选宝箱",
        "qty": 1,
        "maxStock": 1,
        "points": 1080,
        "icon": "seniorselectBox1",
        "quality": 7
      },
      "B": {
        "itemId": 31107,
        "name": "S级杰出装备自选礼包",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "equip_choose_S_4",
        "quality": 4
      },
      "C": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 15,
        "maxStock": 5,
        "points": 216,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "D": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 5,
        "maxStock": 12,
        "points": 90,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 2,
        "maxStock": 40,
        "points": 27,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 600,
        "maxStock": 40,
        "points": 27,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 600,
        "maxStock": 60,
        "points": 18,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 9002,
      "name": "幽焰逐影碎片",
      "qty": 30,
      "maxStock": 1,
      "points": 1080,
      "icon": "youlinglang",
      "quality": 11
    },
    "shortTitle": "幽焰逐影",
    "tabLabel": "幽焰逐影"
  },
  {
    "id": "207",
    "boxId": 207,
    "seasonId": "20260504",
    "templateKey": "3p_160_dual",
    "ticketCost": 3,
    "totalDraws": 160,
    "name": "核心自选宝箱",
    "tiers": {
      "A": {
        "itemId": 92,
        "name": "核心自选宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "seniorselectBox1",
        "quality": 7
      },
      "B": {
        "itemId": 32214,
        "name": "史诗收藏品自选礼包",
        "qty": 1,
        "maxStock": 3,
        "points": 360,
        "icon": "collection_choose_7",
        "quality": 7
      },
      "C": {
        "itemId": 32204,
        "name": "史诗收藏品宝箱",
        "qty": 1,
        "maxStock": 6,
        "points": 180,
        "icon": "collection_drop_7",
        "quality": 7
      },
      "D": {
        "itemId": 6120,
        "name": "乔伊碎片",
        "qty": 3,
        "maxStock": 9,
        "points": 120,
        "icon": "Frag_19",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 2,
        "maxStock": 40,
        "points": 27,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 600,
        "maxStock": 40,
        "points": 27,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 600,
        "maxStock": 60,
        "points": 18,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 92,
      "name": "核心自选宝箱",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "seniorselectBox1",
      "quality": 7
    },
    "shortTitle": "双A核心",
    "tabLabel": "3票(160)"
  },
  {
    "id": "208",
    "boxId": 208,
    "seasonId": "20260504",
    "templateKey": "2p_240_core",
    "ticketCost": 2,
    "totalDraws": 240,
    "name": "谐振芯片与传奇收藏品自选宝箱",
    "tiers": {
      "A": {
        "itemId": 90,
        "name": "谐振芯片与传奇收藏品自选宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "selectBox1_resonanceAccessory",
        "quality": 11
      },
      "B": {
        "itemId": 32214,
        "name": "史诗收藏品自选礼包",
        "qty": 1,
        "maxStock": 4,
        "points": 270,
        "icon": "collection_choose_7",
        "quality": 7
      },
      "C": {
        "itemId": 32234,
        "name": "随机史诗收藏品碎片",
        "qty": 12,
        "maxStock": 9,
        "points": 120,
        "icon": "collection_piece_drop_7",
        "quality": 7
      },
      "D": {
        "itemId": 32234,
        "name": "随机史诗收藏品碎片",
        "qty": 6,
        "maxStock": 15,
        "points": 72,
        "icon": "collection_piece_drop_7",
        "quality": 7
      },
      "E": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 2,
        "maxStock": 30,
        "points": 36,
        "icon": "CollectionKey",
        "quality": 4
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 300,
        "maxStock": 90,
        "points": 12,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 300,
        "maxStock": 90,
        "points": 12,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 90,
      "name": "谐振芯片与传奇收藏品自选宝箱",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "selectBox1_resonanceAccessory",
      "quality": 11
    },
    "shortTitle": "谐振与传奇",
    "tabLabel": "2票(240)"
  },
  {
    "id": "209",
    "boxId": 209,
    "seasonId": "20260504",
    "templateKey": "2p_240_core",
    "ticketCost": 2,
    "totalDraws": 240,
    "name": "特工觉醒核心自选宝箱",
    "tiers": {
      "A": {
        "itemId": 83,
        "name": "特工觉醒核心自选宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "selectBox_agentAwaken",
        "quality": 7
      },
      "B": {
        "itemId": 6123,
        "name": "维托尔碎片",
        "qty": 15,
        "maxStock": 4,
        "points": 270,
        "icon": "Frag_22",
        "quality": 7
      },
      "C": {
        "itemId": 6123,
        "name": "维托尔碎片",
        "qty": 5,
        "maxStock": 9,
        "points": 120,
        "icon": "Frag_22",
        "quality": 7
      },
      "D": {
        "itemId": 6123,
        "name": "维托尔碎片",
        "qty": 3,
        "maxStock": 15,
        "points": 72,
        "icon": "Frag_22",
        "quality": 7
      },
      "E": {
        "itemId": 6199,
        "name": "自选特工碎片",
        "qty": 2,
        "maxStock": 30,
        "points": 36,
        "icon": "Frag_S",
        "quality": 7
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 500,
        "maxStock": 90,
        "points": 12,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 500,
        "maxStock": 90,
        "points": 12,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 83,
      "name": "特工觉醒核心自选宝箱",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "selectBox_agentAwaken",
      "quality": 7
    },
    "shortTitle": "特工觉醒核"
  },
  {
    "id": "210",
    "boxId": 210,
    "seasonId": "20260504",
    "templateKey": "2p_240_core",
    "ticketCost": 2,
    "totalDraws": 240,
    "name": "神器核心自选宝箱",
    "tiers": {
      "A": {
        "itemId": 84,
        "name": "神器核心自选宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "selectBox_holyStone",
        "quality": 7
      },
      "B": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 10,
        "maxStock": 4,
        "points": 270,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "C": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 6,
        "maxStock": 9,
        "points": 120,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "D": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 3,
        "maxStock": 15,
        "points": 72,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 36,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 90,
        "points": 12,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      },
      "G": {
        "itemId": 1006,
        "name": "随机图纸礼包",
        "qty": 25,
        "maxStock": 90,
        "points": 12,
        "icon": "scroll_random",
        "quality": 1
      }
    },
    "lastTier": {
      "itemId": 84,
      "name": "神器核心自选宝箱",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "selectBox_holyStone",
      "quality": 7
    },
    "shortTitle": "神器核心"
  },
  {
    "id": "211",
    "boxId": 211,
    "seasonId": "20260504",
    "templateKey": "2p_240_core",
    "ticketCost": 2,
    "totalDraws": 240,
    "name": "谐振芯片自选宝箱",
    "tiers": {
      "A": {
        "itemId": 85,
        "name": "谐振芯片自选宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 540,
        "icon": "selectBox_resonanceAccessory",
        "quality": 7
      },
      "B": {
        "itemId": 32105,
        "name": "史诗配件自选礼包",
        "qty": 1,
        "maxStock": 4,
        "points": 270,
        "icon": "accessory_choose_7",
        "quality": 7
      },
      "C": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 6,
        "maxStock": 9,
        "points": 120,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "D": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 3,
        "maxStock": 15,
        "points": 72,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "E": {
        "itemId": 65,
        "name": "配件宝箱钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 36,
        "icon": "AccessoryKey",
        "quality": 4
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 300,
        "maxStock": 90,
        "points": 12,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 300,
        "maxStock": 90,
        "points": 12,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 85,
      "name": "谐振芯片自选宝箱",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "selectBox_resonanceAccessory",
      "quality": 7
    },
    "shortTitle": "谐振芯片"
  },
  {
    "id": "212",
    "boxId": 212,
    "seasonId": "20260504",
    "templateKey": "2p_80_suit",
    "ticketCost": 2,
    "totalDraws": 80,
    "name": "维托尔4周年套装",
    "tiers": {
      "A": {
        "itemId": 5927,
        "name": "维托尔4周年套装",
        "qty": 1,
        "maxStock": 1,
        "points": 360,
        "icon": "Suit_28",
        "quality": 7
      },
      "B": {
        "itemId": 6123,
        "name": "维托尔碎片",
        "qty": 6,
        "maxStock": 2,
        "points": 180,
        "icon": "Frag_22",
        "quality": 7
      },
      "C": {
        "itemId": 6123,
        "name": "维托尔碎片",
        "qty": 5,
        "maxStock": 3,
        "points": 120,
        "icon": "Frag_22",
        "quality": 7
      },
      "D": {
        "itemId": 6123,
        "name": "维托尔碎片",
        "qty": 2,
        "maxStock": 4,
        "points": 90,
        "icon": "Frag_22",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 18,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 18,
        "icon": "CollectionKey",
        "quality": 4
      },
      "G": {
        "itemId": 6,
        "name": "普通钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 12,
        "icon": "Currency_DiamondBoxSmall",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 6123,
      "name": "维托尔碎片",
      "qty": 15,
      "maxStock": 1,
      "points": 360,
      "icon": "Frag_22",
      "quality": 7
    },
    "shortTitle": "维托尔套装",
    "tabLabel": "2票(80)"
  },
  {
    "id": "213",
    "boxId": 213,
    "seasonId": "20260504",
    "templateKey": "2p_80_suit",
    "ticketCost": 2,
    "totalDraws": 80,
    "name": "塔洛西娅4周年套装",
    "tiers": {
      "A": {
        "itemId": 5928,
        "name": "塔洛西娅4周年套装",
        "qty": 1,
        "maxStock": 1,
        "points": 360,
        "icon": "Suit_27",
        "quality": 7
      },
      "B": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 6,
        "maxStock": 2,
        "points": 180,
        "icon": "Frag_20",
        "quality": 7
      },
      "C": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 5,
        "maxStock": 3,
        "points": 120,
        "icon": "Frag_20",
        "quality": 7
      },
      "D": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 2,
        "maxStock": 4,
        "points": 90,
        "icon": "Frag_20",
        "quality": 7
      },
      "E": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 18,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      },
      "F": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 18,
        "icon": "CollectionKey",
        "quality": 4
      },
      "G": {
        "itemId": 6,
        "name": "普通钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 12,
        "icon": "Currency_DiamondBoxSmall",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 6121,
      "name": "塔洛西娅碎片",
      "qty": 15,
      "maxStock": 1,
      "points": 360,
      "icon": "Frag_20",
      "quality": 7
    },
    "shortTitle": "塔洛西娅装"
  },
  {
    "id": "214",
    "boxId": 214,
    "seasonId": "20260504",
    "templateKey": "2p_80_suit",
    "ticketCost": 2,
    "totalDraws": 80,
    "name": "技能外观自选4号礼包",
    "tiers": {
      "A": {
        "itemId": 4220,
        "name": "技能外观自选4号礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 360,
        "icon": "SkillSkinselectBox4",
        "quality": 7
      },
      "B": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 5,
        "maxStock": 2,
        "points": 180,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "C": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 3,
        "maxStock": 3,
        "points": 120,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "D": {
        "itemId": 65,
        "name": "配件宝箱钥匙",
        "qty": 3,
        "maxStock": 4,
        "points": 90,
        "icon": "AccessoryKey",
        "quality": 4
      },
      "E": {
        "itemId": 65,
        "name": "配件宝箱钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 18,
        "icon": "AccessoryKey",
        "quality": 4
      },
      "F": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 18,
        "icon": "CollectionKey",
        "quality": 4
      },
      "G": {
        "itemId": 30311,
        "name": "随机配件宝箱（高级）",
        "qty": 2,
        "maxStock": 30,
        "points": 12,
        "icon": "accessory_drop2",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 32105,
      "name": "史诗配件自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 360,
      "icon": "accessory_choose_7",
      "quality": 7
    },
    "shortTitle": "技能外观4"
  },
  {
    "id": "215",
    "boxId": 215,
    "seasonId": "20260504",
    "templateKey": "3p_80_epic",
    "ticketCost": 3,
    "totalDraws": 80,
    "name": "自选杰出S装备",
    "tiers": {
      "A": {
        "itemId": 31107,
        "name": "S级杰出装备自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "equip_choose_S_4",
        "quality": 4
      },
      "B": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 10,
        "maxStock": 2,
        "points": 270,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "C": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 6,
        "maxStock": 3,
        "points": 180,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "D": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 3,
        "maxStock": 4,
        "points": 135,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      },
      "G": {
        "itemId": 1006,
        "name": "随机图纸礼包",
        "qty": 30,
        "maxStock": 30,
        "points": 18,
        "icon": "scroll_random",
        "quality": 1
      }
    },
    "lastTier": {
      "itemId": 31107,
      "name": "S级杰出装备自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "equip_choose_S_4",
      "quality": 4
    },
    "shortTitle": "杰出S(3票)"
  },
  {
    "id": "216",
    "boxId": 216,
    "seasonId": "20260504",
    "templateKey": "2p_120_epic",
    "ticketCost": 2,
    "totalDraws": 120,
    "name": "自选杰出S装备",
    "tiers": {
      "A": {
        "itemId": 31107,
        "name": "S级杰出装备自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "equip_choose_S_4",
        "quality": 4
      },
      "B": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 6,
        "maxStock": 3,
        "points": 180,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "C": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 3,
        "maxStock": 6,
        "points": 90,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "D": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 2,
        "maxStock": 10,
        "points": 54,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      },
      "G": {
        "itemId": 1006,
        "name": "随机图纸礼包",
        "qty": 10,
        "maxStock": 40,
        "points": 12,
        "icon": "scroll_random",
        "quality": 1
      }
    },
    "lastTier": {
      "itemId": 31107,
      "name": "S级杰出装备自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "equip_choose_S_4",
      "quality": 4
    },
    "shortTitle": "杰出S(2票)",
    "tabLabel": "2票(120)"
  },
  {
    "id": "217",
    "boxId": 217,
    "seasonId": "20260504",
    "templateKey": "3p_80_epic",
    "ticketCost": 3,
    "totalDraws": 80,
    "name": "自选史诗配件",
    "tiers": {
      "A": {
        "itemId": 32105,
        "name": "史诗配件自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "accessory_choose_7",
        "quality": 7
      },
      "B": {
        "itemId": 30305,
        "name": "史诗配件宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 270,
        "icon": "accessory_drop",
        "quality": 7
      },
      "C": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 10,
        "maxStock": 3,
        "points": 180,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "D": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 5,
        "maxStock": 4,
        "points": 135,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 65,
        "name": "配件宝箱钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "AccessoryKey",
        "quality": 4
      },
      "G": {
        "itemId": 43,
        "name": "高级宠物箱钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "PetKeyLarge",
        "quality": 4
      }
    },
    "lastTier": {
      "itemId": 32105,
      "name": "史诗配件自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "accessory_choose_7",
      "quality": 7
    },
    "shortTitle": "史诗配件(3票)",
    "tabLabel": "3票(80)"
  },
  {
    "id": "218",
    "boxId": 218,
    "seasonId": "20260504",
    "templateKey": "2p_120_epic",
    "ticketCost": 2,
    "totalDraws": 120,
    "name": "自选史诗配件",
    "tiers": {
      "A": {
        "itemId": 32105,
        "name": "史诗配件自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "accessory_choose_7",
        "quality": 7
      },
      "B": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 8,
        "maxStock": 3,
        "points": 180,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "C": {
        "itemId": 65,
        "name": "配件宝箱钥匙",
        "qty": 8,
        "maxStock": 6,
        "points": 90,
        "icon": "AccessoryKey",
        "quality": 4
      },
      "D": {
        "itemId": 30310,
        "name": "随机配件宝箱（顶级）",
        "qty": 2,
        "maxStock": 10,
        "points": 54,
        "icon": "accessory_drop3",
        "quality": 7
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 65,
        "name": "配件宝箱钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "AccessoryKey",
        "quality": 4
      },
      "G": {
        "itemId": 30312,
        "name": "随机配件宝箱（中级）",
        "qty": 3,
        "maxStock": 40,
        "points": 12,
        "icon": "accessory_drop1",
        "quality": 2
      }
    },
    "lastTier": {
      "itemId": 32105,
      "name": "史诗配件自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "accessory_choose_7",
      "quality": 7
    },
    "shortTitle": "史诗配件(2票)"
  },
  {
    "id": "219",
    "boxId": 219,
    "seasonId": "20260504",
    "templateKey": "3p_80_epic",
    "ticketCost": 3,
    "totalDraws": 80,
    "name": "自选史诗宠物",
    "tiers": {
      "A": {
        "itemId": 33105,
        "name": "史诗宠物自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "pet_choose_7",
        "quality": 7
      },
      "B": {
        "itemId": 30405,
        "name": "史诗宠物宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 270,
        "icon": "pet_drop_0",
        "quality": 7
      },
      "C": {
        "itemId": 700,
        "name": "觉醒水晶",
        "qty": 3,
        "maxStock": 3,
        "points": 180,
        "icon": "PetStone",
        "quality": 7
      },
      "D": {
        "itemId": 700,
        "name": "觉醒水晶",
        "qty": 1,
        "maxStock": 4,
        "points": 135,
        "icon": "PetStone",
        "quality": 7
      },
      "E": {
        "itemId": 32312,
        "name": "随机杰出宠物玩具",
        "qty": 3,
        "maxStock": 20,
        "points": 27,
        "icon": "PetToy_drop_4",
        "quality": 4
      },
      "F": {
        "itemId": 43,
        "name": "高级宠物箱钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "PetKeyLarge",
        "quality": 4
      },
      "G": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      }
    },
    "lastTier": {
      "itemId": 700,
      "name": "觉醒水晶",
      "qty": 10,
      "maxStock": 1,
      "points": 540,
      "icon": "PetStone",
      "quality": 7
    },
    "shortTitle": "史诗宠物(3票)"
  },
  {
    "id": "220",
    "boxId": 220,
    "seasonId": "20260504",
    "templateKey": "2p_120_epic",
    "ticketCost": 2,
    "totalDraws": 120,
    "name": "自选史诗宠物",
    "tiers": {
      "A": {
        "itemId": 33105,
        "name": "史诗宠物自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "pet_choose_7",
        "quality": 7
      },
      "B": {
        "itemId": 32303,
        "name": "自选史诗宠物玩具",
        "qty": 5,
        "maxStock": 3,
        "points": 180,
        "icon": "PetToy_choose_7",
        "quality": 7
      },
      "C": {
        "itemId": 43,
        "name": "高级宠物箱钥匙",
        "qty": 6,
        "maxStock": 6,
        "points": 90,
        "icon": "PetKeyLarge",
        "quality": 4
      },
      "D": {
        "itemId": 43,
        "name": "高级宠物箱钥匙",
        "qty": 3,
        "maxStock": 10,
        "points": 54,
        "icon": "PetKeyLarge",
        "quality": 4
      },
      "E": {
        "itemId": 32312,
        "name": "随机杰出宠物玩具",
        "qty": 2,
        "maxStock": 30,
        "points": 18,
        "icon": "PetToy_drop_4",
        "quality": 4
      },
      "F": {
        "itemId": 43,
        "name": "高级宠物箱钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "PetKeyLarge",
        "quality": 4
      },
      "G": {
        "itemId": 40,
        "name": "宠物饼干",
        "qty": 500,
        "maxStock": 40,
        "points": 12,
        "icon": "petiUI_Merchant_petExpItem1",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 700,
      "name": "觉醒水晶",
      "qty": 10,
      "maxStock": 1,
      "points": 540,
      "icon": "PetStone",
      "quality": 7
    },
    "shortTitle": "史诗宠物(2票)"
  },
  {
    "id": "221",
    "boxId": 221,
    "seasonId": "20260504",
    "templateKey": "3p_80_epic",
    "ticketCost": 3,
    "totalDraws": 80,
    "name": "自选史诗收藏品",
    "tiers": {
      "A": {
        "itemId": 32214,
        "name": "史诗收藏品自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "collection_choose_7",
        "quality": 7
      },
      "B": {
        "itemId": 32204,
        "name": "史诗收藏品宝箱",
        "qty": 1,
        "maxStock": 2,
        "points": 270,
        "icon": "collection_drop_7",
        "quality": 7
      },
      "C": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 15,
        "maxStock": 3,
        "points": 180,
        "icon": "CollectionKey",
        "quality": 4
      },
      "D": {
        "itemId": 32213,
        "name": "杰出收藏品自选礼包",
        "qty": 3,
        "maxStock": 4,
        "points": 135,
        "icon": "collection_choose_4",
        "quality": 4
      },
      "E": {
        "itemId": 31,
        "name": "S级军备钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "Currency_DiamondBoxSpecial",
        "quality": 7
      },
      "F": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 20,
        "points": 27,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      },
      "G": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "CollectionKey",
        "quality": 4
      }
    },
    "lastTier": {
      "itemId": 32214,
      "name": "史诗收藏品自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "collection_choose_7",
      "quality": 7
    },
    "shortTitle": "史诗收藏(3票)"
  },
  {
    "id": "222",
    "boxId": 222,
    "seasonId": "20260504",
    "templateKey": "2p_120_epic",
    "ticketCost": 2,
    "totalDraws": 120,
    "name": "自选史诗收藏品",
    "tiers": {
      "A": {
        "itemId": 32214,
        "name": "史诗收藏品自选礼包",
        "qty": 1,
        "maxStock": 1,
        "points": 540,
        "icon": "collection_choose_7",
        "quality": 7
      },
      "B": {
        "itemId": 32234,
        "name": "随机史诗收藏品碎片",
        "qty": 15,
        "maxStock": 3,
        "points": 180,
        "icon": "collection_piece_drop_7",
        "quality": 7
      },
      "C": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 9,
        "maxStock": 6,
        "points": 90,
        "icon": "CollectionKey",
        "quality": 4
      },
      "D": {
        "itemId": 32203,
        "name": "杰出收藏品宝箱",
        "qty": 1,
        "maxStock": 10,
        "points": 54,
        "icon": "collection_drop_4",
        "quality": 4
      },
      "E": {
        "itemId": 63,
        "name": "收藏品宝箱钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "CollectionKey",
        "quality": 4
      },
      "F": {
        "itemId": 7,
        "name": "高级钥匙",
        "qty": 1,
        "maxStock": 30,
        "points": 18,
        "icon": "Currency_DiamondBoxLarge",
        "quality": 4
      },
      "G": {
        "itemId": 43,
        "name": "高级宠物箱钥匙",
        "qty": 1,
        "maxStock": 40,
        "points": 12,
        "icon": "PetKeyLarge",
        "quality": 4
      }
    },
    "lastTier": {
      "itemId": 32214,
      "name": "史诗收藏品自选礼包",
      "qty": 1,
      "maxStock": 1,
      "points": 540,
      "icon": "collection_choose_7",
      "quality": 7
    },
    "shortTitle": "史诗收藏(2票)"
  },
  {
    "id": "223",
    "boxId": 223,
    "seasonId": "20260504",
    "templateKey": "3p_80_epic",
    "ticketCost": 3,
    "totalDraws": 80,
    "name": "塔洛西娅碎片",
    "tiers": {
      "A": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 25,
        "maxStock": 1,
        "points": 540,
        "icon": "Frag_20",
        "quality": 7
      },
      "B": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 10,
        "maxStock": 2,
        "points": 270,
        "icon": "Frag_20",
        "quality": 7
      },
      "C": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 6,
        "maxStock": 3,
        "points": 180,
        "icon": "Frag_20",
        "quality": 7
      },
      "D": {
        "itemId": 6121,
        "name": "塔洛西娅碎片",
        "qty": 3,
        "maxStock": 4,
        "points": 135,
        "icon": "Frag_20",
        "quality": 7
      },
      "E": {
        "itemId": 6199,
        "name": "自选特工碎片",
        "qty": 2,
        "maxStock": 20,
        "points": 27,
        "icon": "Frag_S",
        "quality": 7
      },
      "F": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 1000,
        "maxStock": 20,
        "points": 27,
        "icon": "Hero_Exp",
        "quality": 3
      },
      "G": {
        "itemId": 34,
        "name": "能量精华",
        "qty": 500,
        "maxStock": 30,
        "points": 18,
        "icon": "Hero_Exp",
        "quality": 3
      }
    },
    "lastTier": {
      "itemId": 6121,
      "name": "塔洛西娅碎片",
      "qty": 25,
      "maxStock": 1,
      "points": 540,
      "icon": "Frag_20",
      "quality": 7
    },
    "shortTitle": "塔洛西娅碎"
  }
];

export const ICHIBAN_FEATURED_BOXES: readonly IchibanBoxSpec[] =
  ICHIBAN_FEATURED_BOX_IDS.map((id) => getIchibanBoxById(id));

export function getIchibanBoxById(boxId: string): IchibanBoxSpec {
  return (
    ICHIBAN_BOXES.find((b) => b.id === boxId) ??
    ICHIBAN_BOXES.find((b) => b.id === ICHIBAN_DEFAULT_BOX_ID) ??
    ICHIBAN_BOXES[0]
  );
}

export function getIchibanTemplateByKey(
  key: IchibanTemplateKey,
): IchibanTemplateSpec {
  return ICHIBAN_TEMPLATES.find((t) => t.key === key) ?? ICHIBAN_TEMPLATES[0];
}

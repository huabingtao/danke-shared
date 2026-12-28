/**
 * 《弹壳特攻队》收藏品（Collectibles）全量数据库与资源成本表
 * 1:1 对齐 sio-tools.exp0.dev（78 件常规收藏品：2 至宝 + 36 传说红 + 40 史诗金）
 * 中文名称取自官方 Collection.csv / Language.csv，图标全部指向 danke-assets 真实 PNG
 */

import type { StatMap } from './gear-whitelist';

export type CollectibleRarity = 'Supreme' | 'Legend' | 'Epic' | 'Limited';

export const SUPREME_COLLECTIBLE_IDS = [
  "Gravity Singularity",
  "Ultimate Infinite Source"
] as const;

export const LEGEND_COLLECTIBLE_IDS = [
  "Human Genome Mapping",
  "Book of Ancient Wisdom",
  "Immortal Lucky Coin",
  "Instellar Transition Matrix Design",
  "Angelic Tear Crystal",
  "Unicorn's Horn",
  "Otherworld Key",
  "Starcore Diamond",
  "High-Lat Energy Cube",
  "Void Bloom",
  "Eye of True Vision",
  "Life Hourglass",
  "Nano-Mimetic Mask",
  "Dice of Destiny",
  "Dimension Foil",
  "Mental Sync Helm",
  "Atomic Mech",
  "Time Essence Bottle",
  "Dragon Tooth",
  "Hyper Neuron",
  "Cyber Totem",
  "Clone Mirror",
  "Dreamscape Puzzle",
  "Gene Splicer",
  "Memory Editor",
  "Temporal Rewinder",
  "Spatial Rewinder",
  "Holodream Fluid",
  "Dark Matter Construct",
  "Timeline Cube",
  "Omni-Symbiote",
  "Prophet's Tarot",
  "Aquarius Starlight",
  "Pisces Starlight",
  "Aries Starlight",
  "Taurus Starlight"
] as const;

export const EPIC_COLLECTIBLE_IDS = [
  "Golden Cutlery",
  "Old Medical Book",
  "Savior's Memento",
  "Safehouse Map",
  "Lucky Charm",
  "Scientific Luminary's Journal",
  "Super Circuit Board",
  "Mystical Halo",
  "Tablet of Epics",
  "Primordial War Drum",
  "Flaming Plume",
  "Astral Dewdrop",
  "Nuclear Battery",
  "Plasma Sword",
  "Golden Horn",
  "Elemental Ring",
  "Anti-Gravity Device",
  "Hydraulic Flipper",
  "Superhuman Pill",
  "Comms Conch",
  "Mini Dyson Sphere",
  "Micro Artificial Sun",
  "Klein Bottle",
  "Antiparticle Gourd",
  "Wildfire Furnace",
  "Infinity Score",
  "Cosmic Compass",
  "Wormhole Detector",
  "Shuttle Capsule",
  "Neurochip",
  "Star-Rail Passenger Card",
  "Portable Mech Case",
  "Geocore Orb",
  "Aquacore Orb",
  "Pyrocore Orb",
  "Aerocore Orb",
  "Gemini Starlight",
  "Cancer Starlight",
  "Leo Starlight",
  "Virgo Starlight"
] as const;

export const LIMITED_COLLECTIBLE_IDS = [
  "Mystery Star",
  "Grandiose Fireworks",
  "Passionate Diamond Ring",
  "Dreamheart Cake",
  "Limited Easter Egg",
  "Vitality Seed",
  "Unique Leaf",
  "Bizarre Crystal",
  "Aerosorb Watering Can",
  "Phantasmal Lure",
  "Auto Pump",
  "Sports Medal",
  "World Tree Leaf Sample",
  "Elephant Doll",
  "Birthday Crown",
  "Fruit Juicer",
  "Crystal Ball",
  "Dice Remote",
  "Collectible Card",
  "Lion Dancer",
  "Heart Candle",
  "Rare Moon Ore",
  "Lucky Knot",
  "Goldleaf Donut",
  "Bunny Ornament",
  "Needlework Kit",
  "Brand-new Compass",
  "Sorting Magic Hat",
  "Bionic Mechafin",
  "Firefly Bottle",
  "EM Cage",
  "Elemental Heart",
  "Lover's Lock",
  "Magic Succulent",
  "Yellow Duckie",
  "Hair Clipper",
  "Angel Fruit",
  "Film Reel",
  "Astronaut Helmet",
  "Childhood Puzzle",
  "Frozen Flame",
  "Photo Album",
  "Symbio-Bloom",
  "Mech Drivecore",
  "Solar Fruit",
  "Wasteland Crown",
  "Martial Arts Trophy",
  "Hemocoolant",
  "Compound No. 6",
  "Echo Doubler",
  "Shellverse",
  "Illusory Eye",
  "Universal Key",
  "Literary Medal",
  "Prehistoric Reactor",
  "Quark Blade",
  "Mirror Shield",
  "Micro-Void Amber",
  "Dominion Scepter"
] as const;


export type SupremeCollectibleId = (typeof SUPREME_COLLECTIBLE_IDS)[number];
export type LegendCollectibleId = (typeof LEGEND_COLLECTIBLE_IDS)[number];
export type EpicCollectibleId = (typeof EPIC_COLLECTIBLE_IDS)[number];
export type LimitedCollectibleId = (typeof LIMITED_COLLECTIBLE_IDS)[number];
export type CollectibleId =
  | SupremeCollectibleId
  | LegendCollectibleId
  | EpicCollectibleId
  | LimitedCollectibleId;

export const NORMAL_COLLECTIBLE_IDS: readonly CollectibleId[] = [
  ...LEGEND_COLLECTIBLE_IDS,
  ...SUPREME_COLLECTIBLE_IDS,
  ...EPIC_COLLECTIBLE_IDS,
];

export const ALL_COLLECTIBLE_IDS: readonly CollectibleId[] = [
  ...LEGEND_COLLECTIBLE_IDS,
  ...SUPREME_COLLECTIBLE_IDS,
  ...EPIC_COLLECTIBLE_IDS,
  ...LIMITED_COLLECTIBLE_IDS,
];

export const LEGEND_COLLECTIBLE_SET: ReadonlySet<string> = new Set(LEGEND_COLLECTIBLE_IDS);
export const SUPREME_COLLECTIBLE_SET: ReadonlySet<string> = new Set(SUPREME_COLLECTIBLE_IDS);
export const EPIC_COLLECTIBLE_SET: ReadonlySet<string> = new Set(EPIC_COLLECTIBLE_IDS);
export const LIMITED_COLLECTIBLE_SET: ReadonlySet<string> = new Set(LIMITED_COLLECTIBLE_IDS);

/** 优化器参与 1.33× 强化搜索的史诗金品（仅这两件含关键装备动态联动） */
export const CUSTOM_SET_EPIC_IDS: readonly EpicCollectibleId[] = ['Lucky Charm', 'Safehouse Map'];
/** 手动配置自定义收藏组时全部符合游戏规则的收藏品（所有传说红 + 史诗金 + 限定金，除至宝外） */
export const CUSTOM_SET_ELIGIBLE_IDS: readonly CollectibleId[] = [
  ...LEGEND_COLLECTIBLE_IDS,
  ...EPIC_COLLECTIBLE_IDS,
  ...LIMITED_COLLECTIBLE_IDS,
];
export const CUSTOM_SET_ELIGIBLE_SET: ReadonlySet<string> = new Set(CUSTOM_SET_ELIGIBLE_IDS);

export const COLLECTIBLE_EDITIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export type CollectibleEdition = (typeof COLLECTIBLE_EDITIONS)[number];

export interface CollectibleDefinition {
  id: CollectibleId;
  nameZh: string;
  rarity: CollectibleRarity;
  /** 0 表示至宝，1~10 表示第 1~10 期 */
  edition: number;
  icon: string;
  maxStars: number;
  canEnterCustomSet: boolean;
  /** 单品自身星级门槛加成（累积叠加，若位于自定义收藏组强化槽则 ×1.33） */
  stars: Record<number, StatMap>;
  /** 关联的装备 / 配件 / 系统中文标签 */
  affectedLabelsZh: readonly string[];
}

export const COLLECTIBLE_DATABASE: Record<CollectibleId, CollectibleDefinition> = {
  "Gravity Singularity": {"id":"Gravity Singularity","nameZh":"失重奇点","rarity":"Supreme","edition":0,"icon":"/game-assets/collectibles/supreme/zero-gravity-singularity.png","maxStars":10,"canEnterCustomSet":false,"stars":{"3":{"poisoned":20,"laceration":20},"6":{"poisoned":30,"laceration":30}},"affectedLabelsZh":["星辰束腰"]},
  "Ultimate Infinite Source": {"id":"Ultimate Infinite Source","nameZh":"终极无限源","rarity":"Supreme","edition":0,"icon":"/game-assets/collectibles/supreme/ultimate-infinite-source.png","maxStars":10,"canEnterCustomSet":false,"stars":{"3":{"critDamage":40,"damageBoss":10},"6":{"critDamage":60,"damageBoss":20}},"affectedLabelsZh":["双绝枪"]},
  "Human Genome Mapping": {"id":"Human Genome Mapping","nameZh":"人类基因图谱","rarity":"Legend","edition":1,"icon":"/game-assets/collectibles/legendary/s06/human-genome-mapping.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["双绝枪"]},
  "Book of Ancient Wisdom": {"id":"Book of Ancient Wisdom","nameZh":"远古智慧之书","rarity":"Legend","edition":1,"icon":"/game-assets/collectibles/legendary/s01/book-of-ancient-wisdom.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双绝枪"]},
  "Immortal Lucky Coin": {"id":"Immortal Lucky Coin","nameZh":"不朽的幸运硬币","rarity":"Legend","edition":2,"icon":"/game-assets/collectibles/legendary/s02/immortal-lucky-coin.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["天启战甲"]},
  "Instellar Transition Matrix Design": {"id":"Instellar Transition Matrix Design","nameZh":"星际跃迁矩阵图纸","rarity":"Legend","edition":2,"icon":"/game-assets/collectibles/legendary/s02/instellar-transition-matrix-design.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["天启战甲","双生无人机","无人机"]},
  "Angelic Tear Crystal": {"id":"Angelic Tear Crystal","nameZh":"天使之泪水晶","rarity":"Legend","edition":3,"icon":"/game-assets/collectibles/legendary/s03/angelic-tear-crystal.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["天启战甲","双生足球"]},
  "Unicorn's Horn": {"id":"Unicorn's Horn","nameZh":"独角兽的角","rarity":"Legend","edition":3,"icon":"/game-assets/collectibles/legendary/s03/unicorn-s-horn.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["天启战甲"]},
  "Otherworld Key": {"id":"Otherworld Key","nameZh":"异界奇钥","rarity":"Legend","edition":3,"icon":"/game-assets/collectibles/legendary/s03/otherworld-key.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双绝枪","双生足球"]},
  "Starcore Diamond": {"id":"Starcore Diamond","nameZh":"星核宝钻","rarity":"Legend","edition":3,"icon":"/game-assets/collectibles/legendary/s03/starcore-diamond.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双绝枪","双生雷电"]},
  "High-Lat Energy Cube": {"id":"High-Lat Energy Cube","nameZh":"高纬度能量魔方","rarity":"Legend","edition":4,"icon":"/game-assets/collectibles/legendary/s04/high-lat-energy-cube.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["永恒战衣","神罚项链"]},
  "Void Bloom": {"id":"Void Bloom","nameZh":"虚空之花","rarity":"Legend","edition":4,"icon":"/game-assets/collectibles/legendary/s04/void-bloom.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["神罚项链"]},
  "Eye of True Vision": {"id":"Eye of True Vision","nameZh":"真视之眼","rarity":"Legend","edition":4,"icon":"/game-assets/collectibles/legendary/s04/eye-of-true-vision.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["神罚项链","双生钻头","钻头"]},
  "Life Hourglass": {"id":"Life Hourglass","nameZh":"生命沙漏","rarity":"Legend","edition":4,"icon":"/game-assets/collectibles/legendary/s04/life-hourglass.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["神罚项链","双生火箭","火箭"]},
  "Nano-Mimetic Mask": {"id":"Nano-Mimetic Mask","nameZh":"纳米拟态面具","rarity":"Legend","edition":5,"icon":"/game-assets/collectibles/legendary/s05/nano-mimetic-mask.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["星辰束腰","双生力场"]},
  "Dice of Destiny": {"id":"Dice of Destiny","nameZh":"命运多面骰","rarity":"Legend","edition":5,"icon":"/game-assets/collectibles/legendary/s05/dice-of-destiny.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["星辰束腰","双生回旋镖"]},
  "Dimension Foil": {"id":"Dimension Foil","nameZh":"维度箔","rarity":"Legend","edition":5,"icon":"/game-assets/collectibles/legendary/s07/dimension-foil.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["星辰束腰","双生火箭"]},
  "Mental Sync Helm": {"id":"Mental Sync Helm","nameZh":"意识同步头盔","rarity":"Legend","edition":5,"icon":"/game-assets/collectibles/legendary/s05/mental-sync-helm.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["星辰束腰"]},
  "Atomic Mech": {"id":"Atomic Mech","nameZh":"原子机器人","rarity":"Legend","edition":6,"icon":"/game-assets/collectibles/legendary/s06/atomic-mech.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["月殇护手","双生榴莲","双生激光"]},
  "Time Essence Bottle": {"id":"Time Essence Bottle","nameZh":"时光气息瓶","rarity":"Legend","edition":6,"icon":"/game-assets/collectibles/legendary/s08/time-essence-bottle.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["月殇护手","双生榴莲","双生板砖"]},
  "Dragon Tooth": {"id":"Dragon Tooth","nameZh":"龙牙","rarity":"Legend","edition":6,"icon":"/game-assets/collectibles/legendary/s09/dragon-tooth.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["月殇护手"]},
  "Hyper Neuron": {"id":"Hyper Neuron","nameZh":"超能神经元","rarity":"Legend","edition":6,"icon":"/game-assets/collectibles/legendary/s06/hyper-neuron.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["月殇护手","破坏护手","双生无人机"]},
  "Cyber Totem": {"id":"Cyber Totem","nameZh":"赛博图腾柱","rarity":"Legend","edition":7,"icon":"/game-assets/collectibles/legendary/s07/cyber-totem.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["冰霜战靴","双生燃烧瓶","燃烧瓶"]},
  "Clone Mirror": {"id":"Clone Mirror","nameZh":"复制宝镜","rarity":"Legend","edition":7,"icon":"/game-assets/collectibles/legendary/s07/clone-mirror.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["冰霜战靴","双生力场","无人机"]},
  "Dreamscape Puzzle": {"id":"Dreamscape Puzzle","nameZh":"梦境拼图","rarity":"Legend","edition":7,"icon":"/game-assets/collectibles/legendary/s07/dreamscape-puzzle.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["冰霜战靴","双生钻头"]},
  "Gene Splicer": {"id":"Gene Splicer","nameZh":"基因编辑器","rarity":"Legend","edition":7,"icon":"/game-assets/collectibles/legendary/s01/gene-splicer.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["冰霜战靴","破坏战靴"]},
  "Memory Editor": {"id":"Memory Editor","nameZh":"记忆编辑器","rarity":"Legend","edition":8,"icon":"/game-assets/collectibles/legendary/s08/memory-editor.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["破坏项链","双生雷电","异宠谐振"]},
  "Temporal Rewinder": {"id":"Temporal Rewinder","nameZh":"时间回溯齿轮","rarity":"Legend","edition":8,"icon":"/game-assets/collectibles/legendary/s08/temporal-rewinder.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["异宠谐振"]},
  "Spatial Rewinder": {"id":"Spatial Rewinder","nameZh":"空间回溯齿轮","rarity":"Legend","edition":8,"icon":"/game-assets/collectibles/legendary/s08/spatial-rewinder.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双生回旋镖","异宠谐振"]},
  "Holodream Fluid": {"id":"Holodream Fluid","nameZh":"梦境显影液","rarity":"Legend","edition":8,"icon":"/game-assets/collectibles/legendary/s06/holodream-fluid.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["混乱腰带","异宠谐振"]},
  "Dark Matter Construct": {"id":"Dark Matter Construct","nameZh":"暗物质傀儡","rarity":"Legend","edition":9,"icon":"/game-assets/collectibles/legendary/s09/dark-matter-construct.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["双绝枪","无人机"]},
  "Timeline Cube": {"id":"Timeline Cube","nameZh":"时间线魔方","rarity":"Legend","edition":9,"icon":"/game-assets/collectibles/legendary/s07/timeline-cube.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["双绝枪","双生激光"]},
  "Omni-Symbiote": {"id":"Omni-Symbiote","nameZh":"百变共生体","rarity":"Legend","edition":9,"icon":"/game-assets/collectibles/legendary/s06/omni-symbiote.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双绝枪","永恒战衣","双生板砖"]},
  "Prophet's Tarot": {"id":"Prophet's Tarot","nameZh":"预言塔罗牌","rarity":"Legend","edition":9,"icon":"/game-assets/collectibles/legendary/s05/prophet-s-tarot.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双绝枪","双生燃烧瓶"]},
  "Aquarius Starlight": {"id":"Aquarius Starlight","nameZh":"水瓶座星辉","rarity":"Legend","edition":10,"icon":"/game-assets/collectibles/legendary/s10/aquarius-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["双绝枪","钻头"]},
  "Pisces Starlight": {"id":"Pisces Starlight","nameZh":"双鱼座星辉","rarity":"Legend","edition":10,"icon":"/game-assets/collectibles/legendary/s10/pisces-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":10}},"affectedLabelsZh":["双绝枪","雷电"]},
  "Aries Starlight": {"id":"Aries Starlight","nameZh":"白羊座星辉","rarity":"Legend","edition":10,"icon":"/game-assets/collectibles/legendary/s10/aries-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["双绝枪"]},
  "Taurus Starlight": {"id":"Taurus Starlight","nameZh":"金牛座星辉","rarity":"Legend","edition":10,"icon":"/game-assets/collectibles/legendary/s10/taurus-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":10}},"affectedLabelsZh":["混乱腰带","双绝枪"]},
  "Golden Cutlery": {"id":"Golden Cutlery","nameZh":"黄金餐具","rarity":"Epic","edition":1,"icon":"/game-assets/collectibles/epic/s01/golden-cutlery.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Old Medical Book": {"id":"Old Medical Book","nameZh":"古老的医学书籍","rarity":"Epic","edition":1,"icon":"/game-assets/collectibles/epic/s01/old-medical-book.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Savior's Memento": {"id":"Savior's Memento","nameZh":"救世主的遗物","rarity":"Epic","edition":1,"icon":"/game-assets/collectibles/epic/s01/savior-s-memento.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["破坏护手"]},
  "Safehouse Map": {"id":"Safehouse Map","nameZh":"藏身之所的地图","rarity":"Epic","edition":1,"icon":"/game-assets/collectibles/epic/s01/safehouse-map.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["混乱腰带"]},
  "Lucky Charm": {"id":"Lucky Charm","nameZh":"幸运护身符","rarity":"Epic","edition":2,"icon":"/game-assets/collectibles/epic/s02/lucky-charm.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["破坏项链"]},
  "Scientific Luminary's Journal": {"id":"Scientific Luminary's Journal","nameZh":"顶尖科学家的笔记","rarity":"Epic","edition":2,"icon":"/game-assets/collectibles/epic/s02/scientific-luminary-s-journal.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Super Circuit Board": {"id":"Super Circuit Board","nameZh":"超级电路板","rarity":"Epic","edition":2,"icon":"/game-assets/collectibles/epic/s02/super-circuit-board.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生火箭","火箭"]},
  "Mystical Halo": {"id":"Mystical Halo","nameZh":"神秘光环","rarity":"Epic","edition":2,"icon":"/game-assets/collectibles/epic/s02/mystical-halo.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生燃烧瓶","燃烧瓶"]},
  "Tablet of Epics": {"id":"Tablet of Epics","nameZh":"史诗泥板","rarity":"Epic","edition":3,"icon":"/game-assets/collectibles/epic/s03/tablet-of-epics.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Primordial War Drum": {"id":"Primordial War Drum","nameZh":"洪荒战鼓","rarity":"Epic","edition":3,"icon":"/game-assets/collectibles/epic/s03/primordial-war-drum.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Flaming Plume": {"id":"Flaming Plume","nameZh":"炽焰之羽","rarity":"Epic","edition":3,"icon":"/game-assets/collectibles/epic/s03/flaring-plume.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["破坏战靴"]},
  "Astral Dewdrop": {"id":"Astral Dewdrop","nameZh":"仙境玉露","rarity":"Epic","edition":3,"icon":"/game-assets/collectibles/epic/s03/astral-dewdrop.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Nuclear Battery": {"id":"Nuclear Battery","nameZh":"核能电池","rarity":"Epic","edition":4,"icon":"/game-assets/collectibles/epic/s04/nuclear-battery.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生板砖"]},
  "Plasma Sword": {"id":"Plasma Sword","nameZh":"等离子剑","rarity":"Epic","edition":4,"icon":"/game-assets/collectibles/epic/s04/plasma-sword.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生激光"]},
  "Golden Horn": {"id":"Golden Horn","nameZh":"黄金号角","rarity":"Epic","edition":4,"icon":"/game-assets/collectibles/epic/s04/golden-horn.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Elemental Ring": {"id":"Elemental Ring","nameZh":"元素指环","rarity":"Epic","edition":4,"icon":"/game-assets/collectibles/epic/s04/elemental-ring.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Anti-Gravity Device": {"id":"Anti-Gravity Device","nameZh":"反重力装置","rarity":"Epic","edition":5,"icon":"/game-assets/collectibles/epic/s05/anti-gravity-device.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Hydraulic Flipper": {"id":"Hydraulic Flipper","nameZh":"水力推动脚蹼","rarity":"Epic","edition":5,"icon":"/game-assets/collectibles/epic/s05/hydraulic-flipper.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生无人机","无人机"]},
  "Superhuman Pill": {"id":"Superhuman Pill","nameZh":"超人类药片","rarity":"Epic","edition":5,"icon":"/game-assets/collectibles/epic/s05/superhuman-pill.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Comms Conch": {"id":"Comms Conch","nameZh":"通讯海螺","rarity":"Epic","edition":5,"icon":"/game-assets/collectibles/epic/s05/comms-conch.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生火箭"]},
  "Mini Dyson Sphere": {"id":"Mini Dyson Sphere","nameZh":"迷你戴森球","rarity":"Epic","edition":6,"icon":"/game-assets/collectibles/epic/s06/mini-dyson-sphere.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生雷电"]},
  "Micro Artificial Sun": {"id":"Micro Artificial Sun","nameZh":"微型人造太阳","rarity":"Epic","edition":6,"icon":"/game-assets/collectibles/epic/s06/micro-artificial-sun.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生足球","双生榴莲"]},
  "Klein Bottle": {"id":"Klein Bottle","nameZh":"克莱因瓶","rarity":"Epic","edition":6,"icon":"/game-assets/collectibles/epic/s06/klein-bottle.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["永恒战衣","双生无人机"]},
  "Antiparticle Gourd": {"id":"Antiparticle Gourd","nameZh":"反粒子葫芦","rarity":"Epic","edition":6,"icon":"/game-assets/collectibles/epic/s06/antiparticle-gourd.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生足球","双生榴莲"]},
  "Wildfire Furnace": {"id":"Wildfire Furnace","nameZh":"兽火之炉","rarity":"Epic","edition":7,"icon":"/game-assets/collectibles/epic/s07/wildfire-furnace.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生钻头"]},
  "Infinity Score": {"id":"Infinity Score","nameZh":"无限音符","rarity":"Epic","edition":7,"icon":"/game-assets/collectibles/epic/s07/infinity-score.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生力场"]},
  "Cosmic Compass": {"id":"Cosmic Compass","nameZh":"宇宙罗盘","rarity":"Epic","edition":7,"icon":"/game-assets/collectibles/epic/s07/cosmic-compass.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生力场"]},
  "Wormhole Detector": {"id":"Wormhole Detector","nameZh":"虫洞探测器","rarity":"Epic","edition":7,"icon":"/game-assets/collectibles/epic/s07/wormhole-detector.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生钻头"]},
  "Shuttle Capsule": {"id":"Shuttle Capsule","nameZh":"飞行器胶囊","rarity":"Epic","edition":8,"icon":"/game-assets/collectibles/epic/s08/shuttle-capsule.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生回旋镖"]},
  "Neurochip": {"id":"Neurochip","nameZh":"脑机芯片","rarity":"Epic","edition":8,"icon":"/game-assets/collectibles/epic/s08/neurochip.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生回旋镖"]},
  "Star-Rail Passenger Card": {"id":"Star-Rail Passenger Card","nameZh":"星轨乘客卡","rarity":"Epic","edition":8,"icon":"/game-assets/collectibles/epic/s08/star-rail-passenger-card.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生雷电"]},
  "Portable Mech Case": {"id":"Portable Mech Case","nameZh":"便携式机甲箱","rarity":"Epic","edition":8,"icon":"/game-assets/collectibles/epic/s08/portable-mech-case.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["破坏护手"]},
  "Geocore Orb": {"id":"Geocore Orb","nameZh":"地元素之珠","rarity":"Epic","edition":9,"icon":"/game-assets/collectibles/epic/s09/geocore-orb.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生激光"]},
  "Aquacore Orb": {"id":"Aquacore Orb","nameZh":"水元素之珠","rarity":"Epic","edition":9,"icon":"/game-assets/collectibles/epic/s09/aquacore-orb.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":["双生板砖"]},
  "Pyrocore Orb": {"id":"Pyrocore Orb","nameZh":"火元素之珠","rarity":"Epic","edition":9,"icon":"/game-assets/collectibles/epic/s09/pyrocore-orb.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["榴莲"]},
  "Aerocore Orb": {"id":"Aerocore Orb","nameZh":"风元素之珠","rarity":"Epic","edition":9,"icon":"/game-assets/collectibles/epic/s09/aerocore-orb.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":["双生燃烧瓶"]},
  "Gemini Starlight": {"id":"Gemini Starlight","nameZh":"双子座星辉","rarity":"Epic","edition":10,"icon":"/game-assets/collectibles/epic/s10/gemini-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Cancer Starlight": {"id":"Cancer Starlight","nameZh":"巨蟹座星辉","rarity":"Epic","edition":10,"icon":"/game-assets/collectibles/epic/s10/cancer-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critDamage":5}},"affectedLabelsZh":[]},
  "Leo Starlight": {"id":"Leo Starlight","nameZh":"狮子座星辉","rarity":"Epic","edition":10,"icon":"/game-assets/collectibles/epic/s10/leo-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Virgo Starlight": {"id":"Virgo Starlight","nameZh":"处女座星辉","rarity":"Epic","edition":10,"icon":"/game-assets/collectibles/epic/s10/virgo-starlight.png","maxStars":10,"canEnterCustomSet":true,"stars":{"8":{"critRate":5}},"affectedLabelsZh":[]},
  "Mystery Star": {"id": "Mystery Star", "nameZh": "神秘星", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/mystery-star.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Grandiose Fireworks": {"id": "Grandiose Fireworks", "nameZh": "盛世烟火", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/grandiose-fireworks.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Passionate Diamond Ring": {"id": "Passionate Diamond Ring", "nameZh": "倾心钻戒", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/passionate-diamond-ring.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Dreamheart Cake": {"id": "Dreamheart Cake", "nameZh": "梦幻之心蛋糕", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/dreamheart-cake.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Limited Easter Egg": {"id": "Limited Easter Egg", "nameZh": "限量款彩蛋", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/limited-easter-egg.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Vitality Seed": {"id": "Vitality Seed", "nameZh": "活力种子", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/vitality-seed.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Unique Leaf": {"id": "Unique Leaf", "nameZh": "独一无二的叶子", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/unique-leaf.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Bizarre Crystal": {"id": "Bizarre Crystal", "nameZh": "奇异的晶石", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/bizarre-crystal.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Aerosorb Watering Can": {"id": "Aerosorb Watering Can", "nameZh": "空气浇水壶", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/aerosorb-watering-can.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Phantasmal Lure": {"id": "Phantasmal Lure", "nameZh": "魔幻鱼饵", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/phantasmal-lure.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Auto Pump": {"id": "Auto Pump", "nameZh": "自动打气筒", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/auto-pump.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Sports Medal": {"id": "Sports Medal", "nameZh": "运动会奖牌", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/sports-medal.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "World Tree Leaf Sample": {"id": "World Tree Leaf Sample", "nameZh": "世界树树叶标本", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/world-tree-leaf-sample.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Elephant Doll": {"id": "Elephant Doll", "nameZh": "大象玩偶", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/elephant-doll.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Birthday Crown": {"id": "Birthday Crown", "nameZh": "生日皇冠", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/birthday-crown.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Fruit Juicer": {"id": "Fruit Juicer", "nameZh": "水果榨汁机", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/fruit-juicer.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Crystal Ball": {"id": "Crystal Ball", "nameZh": "魔法水晶球", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/crystal-ball.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Dice Remote": {"id": "Dice Remote", "nameZh": "骰子遥控器", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/dice-remote.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Collectible Card": {"id": "Collectible Card", "nameZh": "珍藏卡牌", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/collectible-card.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Lion Dancer": {"id": "Lion Dancer", "nameZh": "舞狮", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/lion-dancer.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Heart Candle": {"id": "Heart Candle", "nameZh": "心形蜡烛", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/heart-candle.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Rare Moon Ore": {"id": "Rare Moon Ore", "nameZh": "稀有月矿", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/rare-moon-ore.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Lucky Knot": {"id": "Lucky Knot", "nameZh": "吉祥结", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/lucky-knot.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Goldleaf Donut": {"id": "Goldleaf Donut", "nameZh": "金箔甜甜圈", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/goldleaf-donut.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Bunny Ornament": {"id": "Bunny Ornament", "nameZh": "兔子摆件", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/bunny-ornament.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Needlework Kit": {"id": "Needlework Kit", "nameZh": "针线盒", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/needlework-kit.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Brand-new Compass": {"id": "Brand-new Compass", "nameZh": "崭新的圆规", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/brand-new-compass.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Sorting Magic Hat": {"id": "Sorting Magic Hat", "nameZh": "分院魔法帽", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/sorting-magic-hat.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Bionic Mechafin": {"id": "Bionic Mechafin", "nameZh": "仿生机械鱼", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/bionic-mechafin.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Firefly Bottle": {"id": "Firefly Bottle", "nameZh": "萤火虫之瓶", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/firefly-bottle.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "EM Cage": {"id": "EM Cage", "nameZh": "电磁之笼", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/em-cage.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Elemental Heart": {"id": "Elemental Heart", "nameZh": "元素之心", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/elemental-heart.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Lover's Lock": {"id": "Lover's Lock", "nameZh": "同心锁", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/lover-s-lock.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Magic Succulent": {"id": "Magic Succulent", "nameZh": "魔力多肉", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/magic-succulent.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Yellow Duckie": {"id": "Yellow Duckie", "nameZh": "小黄鸭", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/yellow-duckie.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Hair Clipper": {"id": "Hair Clipper", "nameZh": "理发器", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/hair-clipper.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Angel Fruit": {"id": "Angel Fruit", "nameZh": "天使果实", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/angel-fruit.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Film Reel": {"id": "Film Reel", "nameZh": "电影胶片", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/film-reel.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Astronaut Helmet": {"id": "Astronaut Helmet", "nameZh": "宇航员头盔", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/astronaut-helmet.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Childhood Puzzle": {"id": "Childhood Puzzle", "nameZh": "童趣拼图", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/childhood-puzzle.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Frozen Flame": {"id": "Frozen Flame", "nameZh": "冰封之焰", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/frozen-flame.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Photo Album": {"id": "Photo Album", "nameZh": "写真集", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/photo-album.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Symbio-Bloom": {"id": "Symbio-Bloom", "nameZh": "寄生蒲公英", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/symbio-bloom.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Mech Drivecore": {"id": "Mech Drivecore", "nameZh": "机甲驱动炉", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/mech-drivecore.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Solar Fruit": {"id": "Solar Fruit", "nameZh": "太阳果实", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/solar-fruit.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Wasteland Crown": {"id": "Wasteland Crown", "nameZh": "废土王冠", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/wasteland-crown.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Martial Arts Trophy": {"id": "Martial Arts Trophy", "nameZh": "武术冠军奖杯", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/martial-arts-trophy.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Hemocoolant": {"id": "Hemocoolant", "nameZh": "沸血抑制剂", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/hemocoolant.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Compound No. 6": {"id": "Compound No. 6", "nameZh": "六号化合物", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/compound-no-6.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Echo Doubler": {"id": "Echo Doubler", "nameZh": "回响替身", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/echo-doubler.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Shellverse": {"id": "Shellverse", "nameZh": "果壳宇宙", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/shellverse.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Illusory Eye": {"id": "Illusory Eye", "nameZh": "幻境之瞳", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/illusory-eye.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Universal Key": {"id": "Universal Key", "nameZh": "万能密钥", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/universal-key.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Literary Medal": {"id": "Literary Medal", "nameZh": "文学奖章", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/literary-medal.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Prehistoric Reactor": {"id": "Prehistoric Reactor", "nameZh": "史前反应堆", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/prehistoric-reactor.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Quark Blade": {"id": "Quark Blade", "nameZh": "夸克刀", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/quark-blade.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Mirror Shield": {"id": "Mirror Shield", "nameZh": "镜盾", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/mirror-shield.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Micro-Void Amber": {"id": "Micro-Void Amber", "nameZh": "微型黑洞琥珀", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/micro-void-amber.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
  "Dominion Scepter": {"id": "Dominion Scepter", "nameZh": "权能手杖", "rarity": "Limited", "edition": 0, "icon": "/game-assets/collectibles/epic/limited/dominion-scepter.png", "maxStars": 6, "canEnterCustomSet": true, "stars": {"6": {"atkFinal": 500}}, "affectedLabelsZh": []},
};

// ==================== SIO 资源成本常量表 ====================
export const MAX_COLLECTIBLE_STAR = 10;
export const SHARDS_PER_COLLECTIBLE_CHEST = 30;
export const HEARTS_PER_COLLECTIBLE_CHEST = 30;

/** 单件红/金收藏品升至每一星所需的增量宝箱数（下标 0~10） */
export const COLLECTIBLE_CHESTS_COUNT: readonly number[] = [0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4];
/** 单件红/金收藏品从 0 升至指定星级的累计宝箱数 */
export const COLLECTIBLE_CHESTS_COUNT_CUMULATED: readonly number[] = [0, 1, 2, 3, 4, 6, 8, 10, 13, 16, 20];
/** 单件红/金收藏品从 0 升至指定星级的累计碎片数（= 累计宝箱 × 30） */
export const COLLECTIBLE_SHARDS_COUNT_CUMULATED: readonly number[] = [
  0, 30, 60, 90, 120, 180, 240, 300, 390, 480, 600,
];

/** 至宝收藏品升至每一星所需的增量高级收藏家之心（下标 0~10） */
export const SUPREME_COLLECTIBLE_HEARTS_COUNT: readonly number[] = [0, 0, 10, 10, 10, 20, 20, 20, 30, 30, 40];
/** 至宝收藏品从 0 升至指定星级的累计高级收藏家之心 */
export const SUPREME_COLLECTIBLE_HEARTS_COUNT_CUMULATED: readonly number[] = [
  0, 0, 10, 20, 30, 50, 70, 90, 120, 150, 190,
];

/** 自定义收藏组 1 解锁第 1~4 槽所需增量收藏之心（CollectionCustomSet.csv：首槽免费） */
export const CUSTOM_SET_1_SHARDS_COUNT: readonly number[] = [0, 1000, 2000, 5000];
/** 自定义收藏组 1 解锁至第 k 槽（1-based，下标 k-1）累计收藏之心 */
export const CUSTOM_SET_1_SHARDS_COUNT_CUMULATED: readonly number[] = [0, 1000, 3000, 8000];

/** 自定义收藏组 2~5 解锁第 1~8 槽所需增量收藏之心（7999，单位个；界面按 K 录入） */
export const CUSTOM_SETS_SHARDS_COUNT: readonly number[] = [
  1000, 2000, 5000, 10000, 30000, 60000, 100000, 200000,
];
/** 自定义收藏组 2~5 解锁至第 k 槽（1-based，下标 k-1）累计收藏之心（7999） */
export const CUSTOM_SETS_SHARDS_COUNT_CUMULATED: readonly number[] = [
  1000, 3000, 8000, 18000, 48000, 108000, 208000, 408000,
];

/** 自定义收藏组强化等级 Lv.0~8 所需增量高级收藏之心（8000，单位个） */
export const CUSTOM_SETS_HEARTS_COUNT: readonly number[] = [
  0, 40, 70, 90, 120, 200, 250, 350, 500,
];
/** 自定义收藏组强化至 Lv.k 累计高级收藏之心（8000） */
export const CUSTOM_SETS_HEARTS_COUNT_CUMULATED: readonly number[] = [
  0, 40, 110, 200, 320, 520, 770, 1120, 1620,
];

export function collectibleStarCost(fromStar: number, toStar: number): number {
  const a = Math.max(0, Math.min(MAX_COLLECTIBLE_STAR, Math.floor(fromStar)));
  const b = Math.max(0, Math.min(MAX_COLLECTIBLE_STAR, Math.floor(toStar)));
  return COLLECTIBLE_SHARDS_COUNT_CUMULATED[b] - COLLECTIBLE_SHARDS_COUNT_CUMULATED[a];
}

export function collectibleResetRefund(star: number): number {
  const s = Math.max(1, Math.min(MAX_COLLECTIBLE_STAR, Math.floor(star)));
  return collectibleStarCost(1, s);
}

export function customSetsShardsForFilled(filledCount: number, setIndex?: number): number {
  const table =
    setIndex === 0 ? CUSTOM_SET_1_SHARDS_COUNT_CUMULATED : CUSTOM_SETS_SHARDS_COUNT_CUMULATED;
  const k = Math.max(0, Math.min(table.length, Math.floor(filledCount)));
  return k > 0 ? table[k - 1] : 0;
}

export function customSetsHeartsForLevel(level: number): number {
  const lv = Math.max(0, Math.min(CUSTOM_SETS_HEARTS_COUNT_CUMULATED.length - 1, Math.floor(level)));
  return CUSTOM_SETS_HEARTS_COUNT_CUMULATED[lv] ?? 0;
}

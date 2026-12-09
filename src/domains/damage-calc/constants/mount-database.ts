/**
 * 《弹壳特攻队》载具与载具零件紧凑字典（基于 5.4.1 解包表 + SIO 载具评分模型）
 *
 * 数据真源：danke-resource/extracted_5.4.1/tables/
 * - VehicleCfg.csv / VehicleStar.csv / VehicleSkill.csv
 * - VehiclePartCfg.csv / VehiclePartDesc.csv / VehicleConst.csv / Language.csv
 *
 * 单位约定：
 * - 各类增伤词条（critDamage / skillDamage / shieldDamage / poisoned / weakened / chilled / laceration / damageBoss / vulnerability）：百分数点，如 25 表示 +25%。
 * - 覆盖率（uptime）：0～1 比例。
 * - 同步率（syncRate）：非负比例，出战载具固定 1.0，未上场载具按星级查表（传奇 4★=1.12，8★=2.00，允许 > 1）。
 * - 固定攻击/生命（fixedAtk / fixedHp）：绝对数值。
 */

import type { StatKey } from './stat-keys';

export const MOUNT_DATA_VERSION = '5.4.1';
export const MOUNT_SIO_MODEL_VERSION = 'sio-mounts-v5-2026-04';
export const MOUNT_SIO_SNAPSHOT_HASH = '5.4.1-tables-aligned-v1';

/** 1:1 对齐 SIO `SIO_MOUNTS_ORDER` */
export const ALL_MOUNT_IDS = [
  'Doomsteed',
  'Tech Hoverboard',
  'Electric Scooter',
  'Netherflame Stalker',
  'Ruinous Warskitter',
] as const;

export type MountId = (typeof ALL_MOUNT_IDS)[number];

export type MountRarity = 'Rare' | 'Epic' | 'Legend';

export const MOUNT_BOARD_ROWS = 8;
export const MAX_MOUNT_STAR = 8;

/** 星级 0..8 对应的最大可激活横线数 */
export const MOUNT_STAR_MAX_LINES: readonly number[] = [4, 4, 5, 5, 6, 6, 7, 7, 8] as const;

export const MOUNT_PART_SHAPES = ['O', 'I', 'T', 'L', 'J'] as const;
export type MountPartShape = (typeof MOUNT_PART_SHAPES)[number];

export type MountPartRotation = 0 | 90 | 180 | 270;

export const MOUNT_PART_QUALITIES = [
  'green',
  'blue',
  'purple',
  'purple1',
  'gold',
  'gold1',
  'red',
] as const;

export type MountPartQuality = (typeof MOUNT_PART_QUALITIES)[number];

export const MOUNT_PART_QUALITY_RANK: Record<MountPartQuality, number> = {
  green: 1,
  blue: 2,
  purple: 3,
  purple1: 4,
  gold: 5,
  gold1: 6,
  red: 7,
};

export const MOUNT_PART_STAT_KEYS = [
  'critDamage',
  'weakened',
  'chilled',
  'poisoned',
  'shieldDamage',
  'damageBoss',
  'laceration',
  'skillDamage',
] as const;

export type MountPartStatKey = (typeof MOUNT_PART_STAT_KEYS)[number];

export const MOUNT_PART_STAT_LABELS_ZH: Record<MountPartStatKey, string> = {
  critDamage: '暴击伤害',
  weakened: '衰弱增伤',
  chilled: '冰缓增伤',
  poisoned: '中毒增伤',
  shieldDamage: '护盾增伤',
  damageBoss: '首领/精英增伤',
  laceration: '裂伤增伤',
  skillDamage: '技能伤害',
};

export interface MountPartQualityMeta {
  quality: MountPartQuality;
  /** VehiclePartCfg.csv quality 列（1..7） */
  tableQuality: number;
  labelZh: string;
  shortLabelZh: string;
  /** 紫色及以上（tableQuality >= 3）可洗练，绿/蓝不可洗练 */
  rerollable: boolean;
  fixedAtk: number;
  fixedHp: number;
  /** 该品质下 8 种随机词条各自提供的百分数点数值 */
  statValues: Record<MountPartStatKey, number>;
  /** UI 主题色 */
  color: string;
}

export const MOUNT_PART_QUALITY_DATABASE: Record<MountPartQuality, MountPartQualityMeta> = {
  green: {
    quality: 'green',
    tableQuality: 1,
    labelZh: '精良 (绿)',
    shortLabelZh: '绿',
    rerollable: false,
    fixedAtk: 200,
    fixedHp: 800,
    statValues: {
      critDamage: 8,
      weakened: 10,
      chilled: 10,
      poisoned: 10,
      shieldDamage: 5,
      damageBoss: 1,
      laceration: 2,
      skillDamage: 10,
    },
    color: '#4ade80',
  },
  blue: {
    quality: 'blue',
    tableQuality: 2,
    labelZh: '稀有 (蓝)',
    shortLabelZh: '蓝',
    rerollable: false,
    fixedAtk: 400,
    fixedHp: 1600,
    statValues: {
      critDamage: 12,
      weakened: 15,
      chilled: 15,
      poisoned: 15,
      shieldDamage: 7,
      damageBoss: 2,
      laceration: 3,
      skillDamage: 15,
    },
    color: '#60a5fa',
  },
  purple: {
    quality: 'purple',
    tableQuality: 3,
    labelZh: '史诗 (紫)',
    shortLabelZh: '紫',
    rerollable: true,
    fixedAtk: 600,
    fixedHp: 2400,
    statValues: {
      critDamage: 15,
      weakened: 19,
      chilled: 19,
      poisoned: 19,
      shieldDamage: 9,
      damageBoss: 2.5,
      laceration: 4,
      skillDamage: 19,
    },
    color: '#c084fc',
  },
  purple1: {
    quality: 'purple1',
    tableQuality: 4,
    labelZh: '史诗+1 (紫+1)',
    shortLabelZh: '紫+1',
    rerollable: true,
    fixedAtk: 800,
    fixedHp: 3200,
    statValues: {
      critDamage: 18,
      weakened: 23,
      chilled: 23,
      poisoned: 23,
      shieldDamage: 11,
      damageBoss: 3,
      laceration: 5,
      skillDamage: 23,
    },
    color: '#a855f7',
  },
  gold: {
    quality: 'gold',
    tableQuality: 5,
    labelZh: '卓越 (金)',
    shortLabelZh: '金',
    rerollable: true,
    fixedAtk: 1000,
    fixedHp: 4000,
    statValues: {
      critDamage: 22,
      weakened: 27,
      chilled: 27,
      poisoned: 27,
      shieldDamage: 14,
      damageBoss: 3.5,
      laceration: 6,
      skillDamage: 27,
    },
    color: '#fbbf24',
  },
  gold1: {
    quality: 'gold1',
    tableQuality: 6,
    labelZh: '卓越+1 (金+1)',
    shortLabelZh: '金+1',
    rerollable: true,
    fixedAtk: 1200,
    fixedHp: 4800,
    statValues: {
      critDamage: 28,
      weakened: 35,
      chilled: 35,
      poisoned: 35,
      shieldDamage: 18,
      damageBoss: 4,
      laceration: 7,
      skillDamage: 35,
    },
    color: '#f59e0b',
  },
  red: {
    quality: 'red',
    tableQuality: 7,
    labelZh: '传奇 (红)',
    shortLabelZh: '红',
    rerollable: true,
    fixedAtk: 1500,
    fixedHp: 6000,
    statValues: {
      critDamage: 33,
      weakened: 42,
      chilled: 42,
      poisoned: 42,
      shieldDamage: 21,
      damageBoss: 5,
      laceration: 8,
      skillDamage: 42,
    },
    color: '#f43f5e',
  },
};

export interface ShapeOrientationDef {
  rotation: MountPartRotation;
  /** 相对于包围盒左上角 (0, 0) 的 [row, col] 坐标列表 */
  cells: readonly (readonly [number, number])[];
  height: number;
  width: number;
}

/**
 * 5 种四格零件的 0° 初始朝向（已按 danke-assets/vehicles/parts/mount-component-*.png 核对）
 * 仅允许顺时针 0/90/180/270 旋转，禁止镜像翻转（L 与 J 互为手性镜像，独立建模）。
 */
const BASE_SHAPE_CELLS: Record<MountPartShape, readonly (readonly [number, number])[]> = {
  O: [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ],
  I: [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
  ],
  T: [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, 2],
  ],
  // mount-component-l.png: 底部三连 + 右上凸起
  L: [
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 2],
  ],
  // mount-component-j.png: 顶部三连 + 右下凸起
  J: [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
  ],
};

function rotateCellsClockwise(
  cells: readonly (readonly [number, number])[],
  times: number,
): readonly (readonly [number, number])[] {
  let cur = cells.map(([r, c]) => [r, c] as [number, number]);
  for (let t = 0; t < times; t++) {
    const maxR = Math.max(...cur.map(([r]) => r));
    cur = cur.map(([r, c]) => [c, maxR - r]);
  }
  const minR = Math.min(...cur.map(([r]) => r));
  const minC = Math.min(...cur.map(([, c]) => c));
  const norm = cur.map(([r, c]) => [r - minR, c - minC] as const);
  norm.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  return norm;
}

function buildUniqueOrientations(shape: MountPartShape): readonly ShapeOrientationDef[] {
  const base = BASE_SHAPE_CELLS[shape];
  const seen = new Set<string>();
  const out: ShapeOrientationDef[] = [];
  const rots: readonly MountPartRotation[] = [0, 90, 180, 270];
  for (let i = 0; i < rots.length; i++) {
    const cells = rotateCellsClockwise(base, i);
    const sig = cells.map(([r, c]) => `${r},${c}`).join(';');
    if (seen.has(sig)) continue;
    seen.add(sig);
    const height = Math.max(...cells.map(([r]) => r)) + 1;
    const width = Math.max(...cells.map(([, c]) => c)) + 1;
    out.push({
      rotation: rots[i],
      cells,
      height,
      width,
    });
  }
  return out;
}

export const MOUNT_SHAPE_ORIENTATIONS: Record<MountPartShape, readonly ShapeOrientationDef[]> = {
  O: buildUniqueOrientations('O'),
  I: buildUniqueOrientations('I'),
  T: buildUniqueOrientations('T'),
  L: buildUniqueOrientations('L'),
  J: buildUniqueOrientations('J'),
};

export function getShapeOrientationDef(
  shape: MountPartShape,
  rotation: MountPartRotation,
): ShapeOrientationDef {
  const list = MOUNT_SHAPE_ORIENTATIONS[shape];
  const exact = list.find((o) => o.rotation === rotation);
  if (exact) return exact;
  // 若传入等价旋转（如 O 的 90/180/270 或 I 的 180/270），归一化到对应的规范朝向
  const normIdx =
    shape === 'O' ? 0 : shape === 'I' ? (rotation === 90 || rotation === 270 ? 1 : 0) : 0;
  return list[normIdx] ?? list[0];
}

export interface MountDefinition {
  id: MountId;
  /** VehicleCfg.csv 主键 ID */
  cfgId: number;
  /** VehicleStar.csv innerId */
  innerId: number;
  nameZh: string;
  rarity: MountRarity;
  /** 棋盘行数（固定 8） */
  boardRows: number;
  /** 棋盘列数：红 12 / 紫 9 / 蓝 7 */
  boardCols: number;
  /** 最大可放零件数：红 24 / 紫 18 / 蓝 14 */
  maxParts: number;
  /** 星级 0..8 对应的未上场零件属性同步率（比例，传奇 4★=1.12, 8★=2.00） */
  syncRates: readonly number[];
  /** 图标路径（相对 game-assets） */
  iconPath: string;
  skillIconPath: string;
  /** SIO 估算主动技能直伤（按 0..8★ 索引，用于 damage 模式 mountDamage 乘区） */
  estimatedSkillDamageByStar: readonly number[];
  /** SIO 模型假设说明 */
  sioAssumptions: string;
}

export const MOUNT_DATABASE: Record<MountId, MountDefinition> = {
  Doomsteed: {
    id: 'Doomsteed',
    cfgId: 9007,
    innerId: 101,
    nameZh: '末世战马',
    rarity: 'Legend',
    boardRows: 8,
    boardCols: 12,
    maxParts: 24,
    syncRates: [0.6, 0.65, 0.75, 0.92, 1.12, 1.32, 1.52, 1.75, 2.0],
    iconPath: '/game-assets/vehicles/models/doomsteed.png',
    skillIconPath: '/game-assets/vehicles/skills/flame-charge-skill.png',
    // 奇数星 1★(破风+20%)/3★(撞击间隔0.5s→0.4s)/5★(禁足)/7★(破风上限+8层)，1:1 对齐 sio damage[stars] * BASE_DAMAGE(100)
    estimatedSkillDamageByStar: [32500, 34600, 36000, 36000, 38000, 38000, 38000, 44200, 44200],
    sioAssumptions:
      '4线充能按满5层(+150%技伤)估算；SIO快照模式8线固定+25%首领增伤，实盘模式按floor(总中毒/160)*5(上限25)计算；主动技能直伤按奇数星成长估算。',
  },
  'Netherflame Stalker': {
    id: 'Netherflame Stalker',
    cfgId: 9008,
    innerId: 201,
    nameZh: '幽焰逐影',
    rarity: 'Legend',
    boardRows: 8,
    boardCols: 12,
    maxParts: 24,
    syncRates: [0.6, 0.65, 0.75, 0.92, 1.12, 1.32, 1.52, 1.75, 2.0],
    iconPath: '/game-assets/vehicles/models/netherflame-stalker.png',
    skillIconPath: '/game-assets/vehicles/skills/phantom-domain-skill.png',
    // 1★(领域+80%)/3★(幽焰层数+2)/5★(爆炸+30%)/7★(冰缓+领域+35%+爆炸+20%)，1:1 对齐 sio damage[stars] * BASE_DAMAGE(100)
    estimatedSkillDamageByStar: [32800, 38000, 38800, 46000, 46200, 56200, 56200, 65000, 65000],
    sioAssumptions:
      '2线灵魂收割按满100层(+100%技伤)、5线满层额外+100%技伤估算；8线幽焰爆炸护盾增伤+120%按0.5覆盖率估算；7★附带冰缓覆盖。',
  },
  'Ruinous Warskitter': {
    id: 'Ruinous Warskitter',
    cfgId: 9032,
    innerId: 501,
    nameZh: '毁灭战甲',
    rarity: 'Legend',
    boardRows: 8,
    boardCols: 12,
    maxParts: 24,
    syncRates: [0.6, 0.65, 0.75, 0.92, 1.12, 1.32, 1.52, 1.75, 2.0],
    iconPath: '/game-assets/vehicles/models/ruinous-warskitter.png',
    skillIconPath: '/game-assets/vehicles/skills/annihilation-mode-skill.png',
    // 1★(追加追踪导弹)/3★(子弹+25%)/5★(导弹+100%)/7★(结束爆发)，1:1 对齐 sio damage[stars] * BASE_DAMAGE(100)
    estimatedSkillDamageByStar: [40500, 50000, 51400, 52900, 60700, 70000, 70000, 81500, 81500],
    sioAssumptions:
      '0★毁灭子弹附加30%易伤(基础覆盖率0.5，激活2线持续+5s后按0.85估算)；4线每层易伤+20%(5层)、8线再+20%/层；5线护盾增伤按满6层(+60%)估算。',
  },
  'Tech Hoverboard': {
    id: 'Tech Hoverboard',
    cfgId: 9009,
    innerId: 401,
    nameZh: '科技滑板',
    rarity: 'Epic',
    boardRows: 8,
    boardCols: 9,
    maxParts: 18,
    syncRates: [0.45, 0.48, 0.52, 0.57, 0.62, 0.69, 0.75, 0.82, 1.0],
    iconPath: '/game-assets/vehicles/models/tech-hoverboard.png',
    skillIconPath: '/game-assets/vehicles/skills/thorn-shield-skill.png',
    estimatedSkillDamageByStar: [19360, 19408.4, 19949.6, 20442.4, 20442.4, 38700, 38700, 50000, 50000],
    sioAssumptions:
      '4线护盾共鸣按满4层(+40%护盾增伤)、8线上限+6层(共+100%护盾增伤)估算；5线冲击波按满10层(+60%冰缓增伤)估算。',
  },
  'Electric Scooter': {
    id: 'Electric Scooter',
    cfgId: 9010,
    innerId: 301,
    nameZh: '电动平衡车',
    rarity: 'Rare',
    boardRows: 8,
    boardCols: 7,
    maxParts: 14,
    syncRates: [0.3, 0.32, 0.35, 0.4, 0.45, 0.52, 0.6, 0.7, 0.8],
    iconPath: '/game-assets/vehicles/models/electric-scooter.png',
    skillIconPath: '/game-assets/vehicles/skills/high-voltage-blade-skill.png',
    estimatedSkillDamageByStar: [11781, 12320, 12320, 13860, 13860, 15400, 15400, 17710, 17710],
    sioAssumptions:
      '4线电轮刃暴伤按满35层(+35%暴伤)估算；5线裂伤精通按满5层(+10%裂伤)、8线每层+4%(再+20%裂伤)估算。',
  },
};

export function isMountId(value: unknown): value is MountId {
  return typeof value === 'string' && (ALL_MOUNT_IDS as readonly string[]).includes(value);
}

export function isMountPartShape(value: unknown): value is MountPartShape {
  return typeof value === 'string' && (MOUNT_PART_SHAPES as readonly string[]).includes(value);
}

export function isMountPartQuality(value: unknown): value is MountPartQuality {
  return typeof value === 'string' && (MOUNT_PART_QUALITIES as readonly string[]).includes(value);
}

export function isMountPartStatKey(value: unknown): value is MountPartStatKey {
  return typeof value === 'string' && (MOUNT_PART_STAT_KEYS as readonly string[]).includes(value);
}

export function getMountStarMaxLines(stars: number): number {
  const s = Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(stars)));
  return MOUNT_STAR_MAX_LINES[s] ?? 4;
}

export function getMountSyncRate(mountId: MountId, stars: number, isActive: boolean): number {
  if (isActive) return 1;
  const s = Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(stars)));
  return MOUNT_DATABASE[mountId].syncRates[s] ?? 0;
}

/**
 * 末世战马 8 线实盘阈值函数：每有 160% 对中毒目标伤害，增加 5% 对 Boss 增伤，最多 25%。
 * 独立样例：159->0, 160->5, 319->5, 320->10, 799->20, 800->25, 960->25。
 */
export function calcDoomsteedLine8BossBonus(totalPoisonedPercent: number): number {
  if (!Number.isFinite(totalPoisonedPercent) || totalPoisonedPercent < 160) return 0;
  return Math.min(25, Math.floor(totalPoisonedPercent / 160) * 5);
}

export interface MountLineEvaluationInput {
  mountId: MountId;
  stars: number;
  /** 实际激活的横线数（已截断到 starMaxLines） */
  activeLines: number;
  /** 'sio' 模式 8 线战马固定 +25% Boss 伤；'board' 模式按总中毒阈值计算 */
  mode: 'sio' | 'board';
  /** 实盘模式下，计算战马 8 线前已累计的总中毒增伤（含其他系统 + 载具零件 + 战马 1/3/6/7 线） */
  preLine8PoisonedPercent?: number;
}

export interface MountLineContribution {
  stats: Partial<Record<StatKey, number>>;
  mountDamage: number;
  /** 标记是否使用了估算假设（如战马 8 线实盘取值时点假设） */
  isEstimated: boolean;
}

/**
 * 计算出战载具的横线效果（1..activeLines）及主动技能直伤（mountDamage）
 */
export function evaluateActiveMountLinesAndSkill(
  input: MountLineEvaluationInput,
): MountLineContribution {
  const { mountId, stars, activeLines, mode } = input;
  const clampedStars = Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(stars)));
  const maxLines = getMountStarMaxLines(clampedStars);
  const L = Math.max(0, Math.min(maxLines, Math.floor(activeLines)));
  const stats: Partial<Record<StatKey, number>> = {};
  const add = (k: StatKey, v: number) => {
    if (!v) return;
    stats[k] = (stats[k] ?? 0) + v;
  };

  let isEstimated = false;

  if (mountId === 'Doomsteed') {
    if (L >= 1) add('poisoned', 20);
    if (L >= 3) {
      add('poisoned', 40);
      add('skillDamage', 50);
    }
    if (L >= 4) {
      add('skillDamage', 150);
      isEstimated = true;
    }
    if (L >= 6) {
      add('poisoned', 60);
      add('laceration', 30);
    }
    if (L >= 7) {
      add('poisoned', 80);
      add('damageBoss', 5);
    }
    if (L >= 8) {
      if (mode === 'sio') {
        add('damageBoss', 25);
      } else {
        const totalPoisoned = (input.preLine8PoisonedPercent ?? 0) + (stats.poisoned ?? 0);
        add('damageBoss', calcDoomsteedLine8BossBonus(totalPoisoned));
        isEstimated = true;
      }
    }
  } else if (mountId === 'Netherflame Stalker') {
    if (L >= 1) add('chilled', 30);
    if (L >= 2) {
      add('skillDamage', 100);
      isEstimated = true;
    }
    if (L >= 3) {
      add('chilled', 70);
      add('damageBoss', 10);
    }
    if (L >= 5) {
      add('skillDamage', 100);
      isEstimated = true;
    }
    if (L >= 6) {
      add('chilled', 100);
      add('shieldDamage', 60);
    }
    if (L >= 7) add('damageBoss', 30);
    if (L >= 8) {
      // 触发幽焰爆炸时护盾增伤 +120%，按 SIO 估算覆盖率 0.5 折算
      add('shieldDamage', 120 * 0.5);
      isEstimated = true;
    }
    if (clampedStars >= 7) {
      add('chilledUptime', 0.2);
      isEstimated = true;
    }
  } else if (mountId === 'Ruinous Warskitter') {
    // 0★ 主动技能：毁灭子弹附加 30% 易伤（2 线持续+5s 提升覆盖率）
    const vulnUptime = L >= 2 ? 0.85 : 0.5;
    let totalVuln = 30;
    if (L >= 4) totalVuln += 100; // 5层 × 20%
    if (L >= 8) totalVuln += 100; // 5层 × 额外20%
    add('vulnerability', totalVuln * vulnUptime);
    isEstimated = true;

    if (L >= 1) {
      add('shieldDamage', 10);
      add('chilled', 40);
    }
    if (L >= 3) {
      add('shieldDamage', 15);
      add('damageBoss', 15);
    }
    if (L >= 5) {
      add('shieldDamage', 60); // 最多 6 层 × 10%
    }
    if (L >= 6) {
      add('shieldDamage', 20);
      add('chilled', 60);
    }
    if (L >= 7) {
      add('shieldDamage', 35);
      add('damageBoss', 25);
    }
  } else if (mountId === 'Tech Hoverboard') {
    if (L >= 1) {
      add('chilled', 15);
      add('skillDamage', 10);
    }
    if (L >= 3) {
      add('chilled', 25);
      add('skillDamage', 15);
    }
    if (L >= 4) {
      add('shieldDamage', 40);
      isEstimated = true;
    }
    if (L >= 5) {
      add('chilled', 60);
      isEstimated = true;
    }
    if (L >= 6) {
      add('chilled', 40);
      add('skillDamage', 30);
    }
    if (L >= 7) {
      add('chilled', 60);
      add('skillDamage', 45);
    }
    if (L >= 8) {
      add('shieldDamage', 60);
      isEstimated = true;
    }
  } else if (mountId === 'Electric Scooter') {
    if (L >= 1) add('weakened', 10);
    if (L >= 3) {
      add('weakened', 15);
      add('critDamage', 20);
    }
    if (L >= 4) {
      add('critDamage', 35);
      isEstimated = true;
    }
    if (L >= 5) {
      add('laceration', 10);
      isEstimated = true;
    }
    if (L >= 6) {
      add('weakened', 20);
      add('critDamage', 55);
    }
    if (L >= 7) {
      add('weakened', 35);
      add('critDamage', 90);
    }
    if (L >= 8) {
      add('laceration', 20);
      isEstimated = true;
    }
  }

  const mountDamage = MOUNT_DATABASE[mountId].estimatedSkillDamageByStar[clampedStars] ?? 0;

  return { stats, mountDamage, isEstimated };
}

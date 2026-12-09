/**
 * 《弹壳特攻队》全账号 10 大系统同构数据模型 (AccountProfile)
 * 1:1 对齐 sio-tools.exp0.dev 顶层配置结构，供：
 * - 第一期：默认留空基线（标准零值），预留后续填入外围基础数值
 * - 第二期：无缝支持粘贴 sio-tools 配置字符串一键导入与全分类独立录入页
 */

import type { StatKey } from '../constants/stat-keys';
import type { TurfStatKey } from '../constants/guild-database';
import type {
  TechMainRarity,
  TechModeId,
  TechSlotRarity,
} from '../constants/tech-database';
import type { XenoPetsConfigState } from '../engine/pet-eval';
import type { MountsConfigState } from '../engine/mount-eval';

export type SioGameMode = 'lme' | 'lme1' | 'lme2' | 'ee';
export type SioCalcMode = 'multiplier' | 'damage';

export interface AccountMetaConfig {
  /** 主战特工（留空表示不叠加特工加成） */
  mainHero?: string;
  /** 是否开启特工协同 */
  synergy?: boolean;
  /** 协同等级 */
  synergyLevel?: number;
  /** 特工矩阵等级 */
  matrixLevel?: number;
  /** 和谐左/右槽特工 */
  harmonyL?: string;
  harmonyR?: string;
  /** 团队协作槽位 */
  teamwork?: Record<string, string>;
  /** 战斗场景：远征(lme/lme1/lme2) | 回响(ee) */
  gameMode: SioGameMode;
  /** 远征遗嘱/词条数量 */
  lmeTestaments?: number;
  /** 回响局内技能配置 */
  eeSkills?: number[];
  /** 回响全能技能 */
  eeOmnipower?: string;
  /** 回响 Boss 类型 */
  eeBoss?: string;
  /** 面板基础攻击（除装备外或总基准） */
  atkBase: number;
  /** 面板最终攻击 */
  atkFinal: number;
  /** 装备等级上限（默认 230） */
  maxGear: number;
  /** 公会等级 */
  clanLevel?: number;
}

export interface AccountSettingsConfig {
  /** 计算模式：multiplier（纯倍率）| damage（含技能占比与被动池的绝对伤害） */
  calcMode: SioCalcMode;
  /** 复活时间点数组（单位秒，用于计算永恒战衣/破坏项链覆盖率，默认 [0, 0, 0]） */
  revives: number[];
}

export interface HeroEntryConfig {
  level?: number;
  stars?: number;
}

export interface CollectibleEntryConfig {
  stars?: number;
}

export interface TechEntryConfig {
  deployed?: boolean;
  mode?: TechModeId;
  rarity?: TechMainRarity;
  resonance?: number;
  overload?: number;
  slots?: [TechSlotRarity, TechSlotRarity, TechSlotRarity];
  multChips?: number;
  manualAssist?: boolean;
}

export interface AccountProfile {
  meta: AccountMetaConfig;
  settings: AccountSettingsConfig;
  /** 特工配置（第一期默认空对象） */
  heroes: Record<string, HeroEntryConfig>;
  /** 收藏品与至宝星级配置（第一期默认空对象） */
  collectibles: Record<string, CollectibleEntryConfig>;
  /** 自定义套装配置 */
  customSets: Record<string, { level?: number; collectibles?: string[] }>;
  /** 科技配件配置 */
  techs: Record<string, TechEntryConfig>;
  /** 局内激活的技能集合（用于判定异星神炼 6 级技能触发条件及被动池） */
  skills: Record<string, boolean>;
  /** 宠物配置 */
  pets: Record<string, unknown>;
  /** 异世宠物结构化配置（出战 + 6助战 + 星级 + 4技能 + 同步率） */
  xenoPets?: XenoPetsConfigState;
  /** 宠物技能配置 */
  petSkills: Record<string, unknown>;
  /** 进化树 */
  evoTree: Record<string, number>;
  /** 家园/领地 */
  turf: Partial<Record<TurfStatKey, number[]>>;
  /** 简单模式：攻击%/暴击/技伤已计入截图面板，仅叠加未计入的远征增伤与进化树冷却 */
  guildPanelBaked?: boolean;
  /** 载具（SIO 原始对象兼容槽） */
  mounts: Record<string, unknown>;
  /** 载具结构化配置（支持 SIO 汇总快照与实盘棋盘双模式） */
  mountsConfig?: MountsConfigState;
  /** 远征词条手动覆盖值 */
  lmeStatsOverrides: Partial<Record<StatKey, number>>;
  /**
   * 外部汇总属性直通注入槽（第一期留空，用户后续补基础数值表可直接填入此对象，
   * 引擎会在所有动态装备联动之前将其累加进 Float64Array 属性向量）
   */
  externalBaseStats: Partial<Record<StatKey, number>>;
}

/**
 * 创建标准空白 10 大系统档案（第一期默认基线：外围 9 类留空，仅保留 sio-tools 原版 baseStats）
 */
export function createEmptyAccountProfile(
  overrides?: Partial<AccountProfile>
): AccountProfile {
  return {
    meta: {
      gameMode: 'lme',
      atkBase: 120000,
      atkFinal: 10000,
      maxGear: 230,
      ...(overrides?.meta ?? {}),
    },
    settings: {
      calcMode: 'multiplier',
      revives: [0, 0, 0],
      ...(overrides?.settings ?? {}),
    },
    heroes: overrides?.heroes ?? {},
    collectibles: overrides?.collectibles ?? {},
    customSets: overrides?.customSets ?? {},
    techs: overrides?.techs ?? {},
    skills: overrides?.skills ?? {},
    pets: overrides?.pets ?? {},
    xenoPets: overrides?.xenoPets,
    petSkills: overrides?.petSkills ?? {},
    evoTree: overrides?.evoTree ?? {},
    turf: overrides?.turf ?? {},
    guildPanelBaked: overrides?.guildPanelBaked,
    mounts: overrides?.mounts ?? {},
    mountsConfig: overrides?.mountsConfig,
    lmeStatsOverrides: overrides?.lmeStatsOverrides ?? {},
    externalBaseStats: overrides?.externalBaseStats ?? {},
  };
}

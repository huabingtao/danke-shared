/**
 * 《弹壳特攻队》10 大系统外围属性聚合管线 (1:1 对齐 sio-tools 管线结构)
 *
 * 第一期：默认空 AccountProfile 时返回干净基线（零外围加成），保留 CombatContext 兼容桥接；
 * 用户后续补入基础数值（externalBaseStats / collectibles / skills 等）或二期接入 sio-tools 配置字符串时，
 * 引擎自动沿同一条静态/动态汇聚管线生效，无需改动任何优化器或公式代码。
 */

import { GEAR_SLOT_ORDER } from '../constants/gear-whitelist';
import {
  MATCH_DURATION,
  PASSIVE_AFFECTED_SKILLS,
  REVIVAL_INV_DURATION,
  SIO_BASE_STATS,
  SIO_TRANSMUTE_CONDITIONS,
  TOUGHENED_DURATION,
  ZEALOT_DURATION,
  bestTransmuteCondition,
  calcEeSkillStats,
  getTransmuteCdValue,
  getTransmuteEffectValue,
} from '../constants/sio-database';
import type { StatKey } from '../constants/stat-keys';
import type { TechModeId } from '../constants/tech-database';
import type { AccountProfile, SioCalcMode, SioGameMode } from '../types/account-profile';
import {
  aggregateTechsAndSkills,
  calcCooldownReduction,
  calcSkills,
  type CooldownExtraParams,
  type TechAggregationResult,
} from './tech-eval';
import { aggregateSurvivors } from './hero-eval';
import { aggregateXenoPetStats } from './pet-eval';
import { aggregateMountStats } from './mount-eval';
import {
  aggregateCollectibles,
  type CollectibleSetFlagsResult,
} from './collectible-eval';
import type { CollectibleEntryConfig } from '../types/account-profile';

export type CollectibleSetFlags = CollectibleSetFlagsResult;

export interface PrecomputedReviveOffsets {
  revivesShieldUptime: number;
  voidNeckShieldUptime: number;
  voidNeckBoostUptime: number;
}

export interface TechRuntimeSlice {
  cooldownReduction: number;
  resonanceMultiplier: number;
  techCeDamage: Partial<Record<TechModeId, number>>;
  passivePools: Float64Array;
  /** 与 PASSIVE_AFFECTED_SKILLS 对齐的科技直伤向量（ssWeapon 位由热路径实时写入） */
  passiveSkillCeValues: Float64Array;
}

export interface ResolvedCombatRuntime {
  gameMode: SioGameMode;
  calcMode: SioCalcMode;
  atkBase: number;
  atkFinal: number;
  equipLevel: number;
  revives: readonly number[];
  /** 主战特工是否为 Venato（维托尔，影响破坏项链扣覆盖率） */
  isVenato: boolean;
  /** 回响全能双绝枪激活标志 */
  eeOmnipowerTwinLance: boolean;
  /** 局内激活的技能集合（供异星神炼 6 级条件与被动池判定） */
  activeSkills: ReadonlySet<string>;
  /** 局内三项被动开关（供 mod 923650 Passive Pooling 热路径零对象查询） */
  ebOn: boolean;
  atOn: boolean;
  hfOn: boolean;
  /** 科技与被动池汇总切片（分别对应无进化与神罚项链进化两套） */
  techEvalBase: TechRuntimeSlice;
  techEvalEvolved: TechRuntimeSlice;
  /** 收藏品套装判定标志 */
  setFlags: CollectibleSetFlags;
  /** 收藏品星级表与自定义收藏组 1.33× 强化集合 */
  collectibles: Record<string, CollectibleEntryConfig>;
  upgradedCollectibles: ReadonlySet<string>;
  hasExplicitCollectibles: boolean;
  /** 至宝星级 */
  ultimateInfiniteSourceStars: number;
  gravitySingularityStars: number;
  /** 佩戴 SS 神罚项链时，伊莲娜 elaineXenoResDamage ×1.2 带来的额外异宠共鸣乘区增量 */
  xenoResMultDeltaEvolved: number;
  /** 外围 9 大系统汇总静态属性（直接写入初始 Float64Array） */
  baseStaticStats: Partial<Record<StatKey, number>>;
  /** 预编译神炼条件索引查表 [slotIdx + (noCrit ? 6 : 0)][xLv] (O(1) 零分配) */
  transmuteCondTable: readonly Int8Array[];
  /** 预编译神炼异常增益查表 [slotIdx + (noCrit ? 6 : 0)][xLv] */
  transmuteEffectTable: readonly Float64Array[];
  /** 预编译神炼覆盖率查表 [slotIdx + (noCrit ? 6 : 0)][xLv] */
  transmuteCdTable: readonly Float64Array[];
  /** 预编译复活护盾/破坏项链覆盖率偏移 */
  reviveOffsetsWithSSBelt: PrecomputedReviveOffsets;
  reviveOffsetsNoSSBelt: PrecomputedReviveOffsets;
}

function buildTechRuntimeSlice(agg: TechAggregationResult): TechRuntimeSlice {
  const passiveSkillCeValues = new Float64Array(PASSIVE_AFFECTED_SKILLS.length);
  for (let i = 0; i < PASSIVE_AFFECTED_SKILLS.length; i++) {
    const skill = PASSIVE_AFFECTED_SKILLS[i];
    if (skill === 'ssWeapon') continue;
    const dmg = agg.techCeDamage[skill as TechModeId];
    if (dmg) passiveSkillCeValues[i] = dmg;
  }
  return {
    cooldownReduction: agg.cooldownReduction,
    resonanceMultiplier: agg.resonanceMultiplier,
    techCeDamage: agg.techCeDamage,
    passivePools: agg.passivePools,
    passiveSkillCeValues,
  };
}

export interface CombatContextLike {
  atkBase?: number;
  atkFinal?: number;
  baseCritRate: number;
  baseCritDamage: number;
  baseSkillDamage: number;
  baseShieldDamage: number;
  baseVulnerability: number;
  basePoisoned?: number;
  baseWeakened?: number;
  baseChilled?: number;
  baseLaceration?: number;
  baseDamageBoss?: number;
  baseDamageDealt?: number;
  baseChilledUptime?: number;
  basePoisonedUptime?: number;
  baseWeakenedUptime?: number;
  baseLacerationUptime?: number;
  equipLevel: number;
  ultimateInfiniteSourceStars: number;
  gravitySingularityStars: number;
  redCollectibleSetsActive: boolean;
  gameMode: SioGameMode;
  calcMode?: SioCalcMode;
  activeSkills?: readonly string[];
  revives?: readonly number[];
  accountProfile?: AccountProfile;
}

/**
 * 将 CombatContext 与可选的完整 10 大系统 AccountProfile 统一归并为引擎运行时上下文
 */
export function resolveCombatRuntime(ctx: CombatContextLike): ResolvedCombatRuntime {
  const profile = ctx.accountProfile;
  const gameMode: SioGameMode = profile?.meta.gameMode ?? ctx.gameMode ?? 'lme';
  const calcMode: SioCalcMode = profile?.settings.calcMode ?? ctx.calcMode ?? 'multiplier';
  const atkBase = profile?.meta.atkBase ?? ctx.atkBase ?? 120000;
  const atkFinal = profile?.meta.atkFinal ?? ctx.atkFinal ?? 10000;
  const equipLevel = profile?.meta.maxGear ?? ctx.equipLevel ?? 230;
  const revives = profile?.settings.revives ?? ctx.revives ?? [0, 0, 0];

  const skillsRecord: Record<string, boolean> = { ...(profile?.skills ?? {}) };
  if (ctx.activeSkills) {
    for (const s of ctx.activeSkills) {
      if (!(s in skillsRecord)) {
        skillsRecord[s] = true;
      }
    }
  }
  const activeSkills = new Set<string>();
  for (const [skillName, enabled] of Object.entries(skillsRecord)) {
    if (enabled) activeSkills.add(skillName);
  }

  const ebOn = Boolean(skillsRecord['Exo Bracer']);
  const atOn = Boolean(skillsRecord['Ammo Thruster']);
  const hfOn = Boolean(skillsRecord['HE Fuel']);

  const cols = profile?.collectibles ?? {};
  const collectibleAgg = aggregateCollectibles(
    cols,
    profile?.customSets,
    ctx.redCollectibleSetsActive,
  );
  const ultimateInfiniteSourceStars =
    cols['Ultimate Infinite Source']?.stars ?? ctx.ultimateInfiniteSourceStars ?? 0;
  const gravitySingularityStars =
    cols['Gravity Singularity']?.stars ?? ctx.gravitySingularityStars ?? 0;

  const setFlags = collectibleAgg.setFlags;

  const baseStaticStats: Partial<Record<StatKey, number>> = {
    critDamage: SIO_BASE_STATS.critDamage,
    poisonedUptime: SIO_BASE_STATS.poisonedUptime,
    weakenedUptime: SIO_BASE_STATS.weakenedUptime,
    chilledUptime: SIO_BASE_STATS.chilledUptime,
    lacerationUptime: SIO_BASE_STATS.lacerationUptime,
    divineFireUptime: SIO_BASE_STATS.divineFireUptime,
    shieldDamageUptime: SIO_BASE_STATS.shieldDamageUptime,
    voidNeckBoostUptime: SIO_BASE_STATS.voidNeckBoostUptime,
  };

  const add = (key: StatKey, value: number | undefined) => {
    if (!value) return;
    baseStaticStats[key] = (baseStaticStats[key] ?? 0) + value;
  };

  // 叠加 CombatContext 显式基础面板（注意 critDamage 基线为 200%，若 ctx 传入 >=200 视为总底数）
  add('critRate', ctx.baseCritRate);
  if (ctx.baseCritDamage !== undefined) {
    baseStaticStats.critDamage = Math.max(200, ctx.baseCritDamage);
  }
  add('skillDamage', ctx.baseSkillDamage);
  add('shieldDamage', ctx.baseShieldDamage);
  add('vulnerability', ctx.baseVulnerability);
  add('poisoned', ctx.basePoisoned);
  add('weakened', ctx.baseWeakened);
  add('chilled', ctx.baseChilled);
  add('laceration', ctx.baseLaceration);
  add('damageBoss', ctx.baseDamageBoss);
  add('damageDealt', ctx.baseDamageDealt);
  add('chilledUptime', ctx.baseChilledUptime);
  add('poisonedUptime', ctx.basePoisonedUptime);
  add('weakenedUptime', ctx.baseWeakenedUptime);
  add('lacerationUptime', ctx.baseLacerationUptime);

  // 叠加局内被动技能 (HP Bullet -> hpBulletBoost: 50)
  const skillStats = calcSkills(skillsRecord);
  for (const [k, v] of Object.entries(skillStats)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      add(k as StatKey, v);
    }
  }

  // 叠加回响局内技能词条 (mod 78304)
  if (gameMode === 'ee' && profile?.meta.eeSkills?.length) {
    const eeStats = calcEeSkillStats(profile.meta.eeSkills);
    for (const [k, v] of Object.entries(eeStats)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        add(k as StatKey, v);
      }
    }
  }

  // 叠加特工系统（全员光环 / 主战被动 / 同调协同 / 连携技能 / 矩阵小队，含 Taloxa 裂伤覆盖率）
  const survivorAgg = aggregateSurvivors(profile, skillsRecord, gameMode);
  for (const [k, v] of Object.entries(survivorAgg.stats)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      add(k as StatKey, v);
    }
  }

  // 叠加收藏品系统（单品自身×1.33 / 全局 38 套装 / 4 组自定义收藏组）
  for (const [k, v] of Object.entries(collectibleAgg.stats)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      add(k as StatKey, v);
    }
  }

  // 叠加异世宠物系统（出战 + 6 助战槽技能 / 全员10星光环 / 10行觉醒矩阵 / 共鸣乘区 / 异宠直伤）
  let xenoResMultDeltaEvolved = 0;
  if (profile?.xenoPets?.active?.petId) {
    const elaineResDmg = survivorAgg.stats.elaineXenoResDamage ?? 0;
    const heroResDmgBase = (survivorAgg.stats.xenoResDamage ?? 0) + elaineResDmg;
    const heroResDmgEvolved = (survivorAgg.stats.xenoResDamage ?? 0) + elaineResDmg * 1.2;
    const externalSyncRate =
      (survivorAgg.stats.xenoSyncRate ?? 0) +
      (collectibleAgg.stats.xenoSyncRate ?? 0);
    const colResDur = collectibleAgg.stats.xenoResDuration ?? 0;
    const twValues = profile.meta.teamwork ? Object.values(profile.meta.teamwork) : undefined;
    const petStats = aggregateXenoPetStats(profile.xenoPets, {
      heroXenoResDamage: heroResDmgBase,
      externalSyncRate,
      collectibleXenoResDuration: colResDur,
      mainHero: profile.meta.mainHero,
      heroes: profile.heroes,
      teamwork: twValues,
    });
    if (elaineResDmg > 0) {
      const petStatsEvolved = aggregateXenoPetStats(profile.xenoPets, {
        heroXenoResDamage: heroResDmgEvolved,
        externalSyncRate,
        collectibleXenoResDuration: colResDur,
        mainHero: profile.meta.mainHero,
        heroes: profile.heroes,
        teamwork: twValues,
      });
      xenoResMultDeltaEvolved =
        (petStatsEvolved.xenoResMultiplier ?? 0) - (petStats.xenoResMultiplier ?? 0);
    }
    for (const [k, v] of Object.entries(petStats)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (k === 'xenoSyncRate') {
        baseStaticStats.xenoSyncRate = v;
      } else {
        add(k as StatKey, v);
      }
    }
  }

  const cooldownExtra: CooldownExtraParams | undefined = profile
    ? {
        mainHero: profile.meta.mainHero,
        synergy: profile.meta.synergy,
        teamwork: profile.meta.teamwork,
        heroes: profile.heroes,
        evoTree: profile.evoTree,
        pets: profile.pets,
        petSkills: profile.petSkills,
      }
    : undefined;

  const cdBase = calcCooldownReduction(skillsRecord, false, cooldownExtra);
  const cdEvolved = calcCooldownReduction(skillsRecord, true, cooldownExtra);
  const techsMap = profile?.techs ?? {};
  const techAggBase = aggregateTechsAndSkills({
    techs: techsMap,
    skills: skillsRecord,
    evolvePassives: false,
    cooldownReduction: cdBase,
    calcMode,
    gameMode,
    collectibles: profile?.collectibles,
    upgradedCollectibles: collectibleAgg.upgradedCollectibles,
    eeOmnipower: profile?.meta.eeOmnipower,
    eeSkills: profile?.meta.eeSkills,
    eeBoss: profile?.meta.eeBoss,
  });
  const techAggEvolved = aggregateTechsAndSkills({
    techs: techsMap,
    skills: skillsRecord,
    evolvePassives: true,
    cooldownReduction: cdEvolved,
    calcMode,
    gameMode,
    collectibles: profile?.collectibles,
    upgradedCollectibles: collectibleAgg.upgradedCollectibles,
    eeOmnipower: profile?.meta.eeOmnipower,
    eeSkills: profile?.meta.eeSkills,
    eeBoss: profile?.meta.eeBoss,
  });

  for (const [k, v] of Object.entries(techAggEvolved.globalStats)) {
    if (k === 'resonanceMultiplier') continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      add(k as StatKey, v);
    }
  }

  const techEvalBase = buildTechRuntimeSlice(techAggBase);
  const techEvalEvolved = buildTechRuntimeSlice(techAggEvolved);

  // 叠加载具系统（支持 SIO 汇总模式与实盘棋盘模式；放在外围其他系统之后以提供完整中毒基线供战马 8 线判定）
  if (profile?.mountsConfig) {
    const mountAgg = aggregateMountStats(profile.mountsConfig, {
      externalPoisonedPercent: baseStaticStats.poisoned ?? 0,
    });
    for (const [k, v] of Object.entries(mountAgg.stats)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        add(k as StatKey, v);
      }
    }
  }

  // 叠加 AccountProfile 外部汇总属性（用户后续补基础数值表或导入 sio-tools 配置时自动生效）
  if (profile?.externalBaseStats) {
    for (const [k, v] of Object.entries(profile.externalBaseStats)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        add(k as StatKey, v);
      }
    }
  }
  if (profile?.lmeStatsOverrides) {
    for (const [k, v] of Object.entries(profile.lmeStatsOverrides)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        add(k as StatKey, v);
      }
    }
  }

  const eeOmnipowerTwinLance =
    gameMode === 'ee' &&
    profile?.meta.eeSkills?.[1] !== -1 &&
    profile?.meta.eeOmnipower === 'Twin Lance';

  const isVenato = profile?.meta.mainHero === 'Venato';
  const hasSkillFn = (s: string) => activeSkills.has(s);
  const slotCount = GEAR_SLOT_ORDER.length;
  const transmuteCondTable: Int8Array[] = new Array(slotCount * 2);
  const transmuteEffectTable: Float64Array[] = new Array(slotCount * 2);
  const transmuteCdTable: Float64Array[] = new Array(slotCount * 2);
  for (let idx = 0; idx < slotCount * 2; idx++) {
    const slotName = GEAR_SLOT_ORDER[idx % slotCount];
    const noCrit = idx >= slotCount;
    const conds = SIO_TRANSMUTE_CONDITIONS[slotName];
    const cArr = new Int8Array(14);
    const eArr = new Float64Array(14);
    const cdArr = new Float64Array(14);
    for (let xLv = 0; xLv <= 13; xLv++) {
      const ci = bestTransmuteCondition(slotName, xLv, hasSkillFn, noCrit);
      const cd = ci >= 0 ? conds[ci]?.cd : undefined;
      cArr[xLv] = ci;
      eArr[xLv] = getTransmuteEffectValue(cd);
      cdArr[xLv] = getTransmuteCdValue(cd);
    }
    transmuteCondTable[idx] = cArr;
    transmuteEffectTable[idx] = eArr;
    transmuteCdTable[idx] = cdArr;
  }

  const computeReviveOffsets = (hasSSBelt: boolean): PrecomputedReviveOffsets => {
    const lastRevive = revives.length > 0 ? revives[revives.length - 1] : 0;
    const revivesShieldUptime =
      -(
        lastRevive -
        3 * REVIVAL_INV_DURATION -
        (ZEALOT_DURATION + (hasSSBelt ? TOUGHENED_DURATION * (1 + lastRevive / 60) : 0)) / 2
      ) / MATCH_DURATION;
    if (isVenato) {
      return { revivesShieldUptime, voidNeckShieldUptime: 0, voidNeckBoostUptime: 0 };
    }
    const idx180 = revives.indexOf(180);
    const divisor = idx180 + 1 || 3;
    const ratio = lastRevive / divisor / MATCH_DURATION;
    const factor = 0.5 + (setFlags.luckyCharm3 ? 0.25 : 0);
    const voidNeckBoostUptime = -ratio * (1 - factor) - (0.4 * ratio) / 2;
    const voidNeckShieldUptime = (revivesShieldUptime / 3) * (1 - (factor - 0.4));
    return { revivesShieldUptime, voidNeckShieldUptime, voidNeckBoostUptime };
  };

  return {
    gameMode,
    calcMode,
    atkBase,
    atkFinal,
    equipLevel,
    revives,
    isVenato,
    eeOmnipowerTwinLance,
    activeSkills,
    ebOn,
    atOn,
    hfOn,
    techEvalBase,
    techEvalEvolved,
    setFlags,
    collectibles: cols,
    upgradedCollectibles: collectibleAgg.upgradedCollectibles,
    hasExplicitCollectibles: collectibleAgg.hasExplicitCollectibles,
    ultimateInfiniteSourceStars,
    gravitySingularityStars,
    xenoResMultDeltaEvolved,
    baseStaticStats,
    transmuteCondTable,
    transmuteEffectTable,
    transmuteCdTable,
    reviveOffsetsWithSSBelt: computeReviveOffsets(true),
    reviveOffsetsNoSSBelt: computeReviveOffsets(false),
  };
}

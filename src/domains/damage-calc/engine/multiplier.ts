/**
 * 《弹壳特攻队》伤害与装备核心优化器 - 综合倍率与绝对伤害计算内核
 * 1:1 复刻 sio-tools.exp0.dev mod 827804 + mod 923650 + mod 692667
 */

import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  calcGearBaseAtk,
  calcSlotCoreCost,
  type GearSlotType,
  type StatMap,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import {
  LASER_MULTIPLIER,
  MATCH_DURATION,
  PASSIVE_AFFECTED_SKILLS,
  PASSIVE_SKILL_POOL_AT,
  PASSIVE_SKILL_POOL_EB,
  PASSIVE_SKILL_POOL_EC,
  PASSIVE_SKILL_POOL_HF,
  PASSIVE_SS_WEAPON_SKILL_IDX,
  REVIVAL_INV_DURATION,
  SIO_BASE_DAMAGE,
  SIO_PASSIVE_POOLING,
  SIO_TRANSMUTE_CONDITIONS,
  SS_MISC_PATH_SCALE,
  TOUGHENED_DURATION,
  WEAKSPOT_EFFICIENCY,
  ZEALOT_DURATION,
  calcReviveMultiplier,
  getTransmuteCdValue,
  getTransmuteEffectValue,
} from '../constants/sio-database';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  createEmptyAccountProfile,
  type AccountProfile,
  type SioCalcMode,
  type SioGameMode,
} from '../types/account-profile';
import { mergeStatMaps, sumThresholdStats } from './stat-vector';
import { evaluateItemCollectibleBonuses } from './collectible-eval';
import type { ExternalSubsystemContributor } from './subsystem-registry';
import { resolveCombatRuntime, type ResolvedCombatRuntime } from './subsystems';
import type { StatTracer } from './stat-tracer';

export interface GearSlotState {
  /** S 装备的 c 记录同部位背包 SS 的融合星数。 */
  stashChaos?: boolean;
  slot: GearSlotType;
  gearId: WhitelistedGearId;
  /** 永恒神铸等级 0~5 (仅SS有效) */
  e: number;
  /** 破坏神铸等级 0~5 (仅SS有效) */
  v: number;
  /** 混乱融合等级 0~10 (SS穿戴或S装背包SS有效) */
  c: number;
  /** 异星神炼等级 0~13 (仅SS且 e+v>=8 有效) */
  x: number;
  /** S级装备神铸等级 0~3 (仅S有效) */
  baseAf: number;
  /** 异星神炼所选效果索引 0~2 (0:冰缓, 1:中毒, 2:虚弱；-1表示未激活) */
  transmuteEffect?: number;
  /** 异星神炼所选触发条件索引 (0-based 对应 SIO_TRANSMUTE_CONDITIONS[slot]；优化器自动选最优) */
  transmuteCondition?: number;
}

export type LoadoutMap = Record<GearSlotType, GearSlotState>;

export interface CombatContext {
  /** 除装备外的基础攻击力 (默认 120000) */
  atkBase?: number;
  /** 除装备外的最终攻击力 (默认 10000) */
  atkFinal?: number;
  /** 除装备外的额外攻击百分比残差 (%)，简单模式由详细属性截图自动计算 */
  baseAtkPercent?: number;
  /** 除装备外的基础暴击率 (%)，第一期外围留空默认 0 */
  baseCritRate: number;
  /** 除装备外的基础暴击伤害 (%)，游戏基础默认 200 */
  baseCritDamage: number;
  /** 除装备外的基础技能伤害 (%)，第一期外围留空默认 0 */
  baseSkillDamage: number;
  /** 除装备外的基础护盾增伤 (%)，第一期外围留空默认 0 */
  baseShieldDamage: number;
  /** 除装备外的基础易伤 (%)，第一期外围留空默认 0 */
  baseVulnerability: number;
  /** 可选外围异常与首领基础数值（第一期留空） */
  basePoisoned?: number;
  baseWeakened?: number;
  baseChilled?: number;
  baseLaceration?: number;
  baseDivineFire?: number;
  baseDamageBoss?: number;
  baseDamageDealt?: number;
  baseChilledUptime?: number;
  basePoisonedUptime?: number;
  baseWeakenedUptime?: number;
  baseLacerationUptime?: number;
  baseDivineFireUptime?: number;
  /** 装备等级，默认 230 */
  equipLevel: number;
  /** 至宝收藏品【终极无限源】星级 (0~10，第一期外围留空默认 0；8星解锁额外神炼增伤) */
  ultimateInfiniteSourceStars: number;
  /** 至宝收藏品【失重奇点】星级 (0~10，第一期外围留空默认 0；8星解锁额外神炼增伤) */
  gravitySingularityStars: number;
  /** 核心红色收藏品套装是否已达成红3星 (神龙/实验/替身/传家宝)，第一期外围留空默认 false */
  redCollectibleSetsActive: boolean;
  /** 战斗场景：'lme' | 'lme1' | 'lme2' (远征) | 'ee' (回响)，默认 'lme' */
  gameMode: SioGameMode;
  /** 回响模式选中的排期条目 ID（为空时自动按当天日期匹配） */
  eeScheduleId?: string;
  /** 回响模式选中的组别（1=见习 2=新秀 3=精英 4=传说 5=王者，默认 5） */
  eeGroup?: 1 | 2 | 3 | 4 | 5;
  /** 远征对战模式（lme2）自定义 Boss 减益/词条覆盖（负值表示减益） */
  lmeStatsOverrides?: Partial<Record<StatKey, number>>;
  /** 计算模式：'multiplier' | 'damage'，默认 'multiplier' */
  calcMode?: SioCalcMode;
  /** 局内激活技能列表（供异星神炼 6 级条件与被动池判定） */
  activeSkills?: readonly string[];
  /** 复活时间点（默认 [0, 0, 0]） */
  revives?: readonly number[];
  /** 完整 10 大系统账号档案（可选；第一期留空，第二期接入配置码导入与独立分类页） */
  accountProfile?: AccountProfile;
  /** 面向未来新增配置分类的可扩展属性贡献器 */
  extraContributors?: readonly ExternalSubsystemContributor[];
}

/**
 * 第一期默认战斗上下文：外围 9 大分类保持干净空基线（等待用户后续补基础数值），
 * 仅保留游戏固有底数（baseCritDamage=200%）与默认装备等级/攻击面板。
 */
export const DEFAULT_COMBAT_CONTEXT: CombatContext = {
  atkBase: 120000,
  atkFinal: 10000,
  baseCritRate: 0,
  baseCritDamage: 200,
  baseSkillDamage: 0,
  baseShieldDamage: 0,
  baseVulnerability: 0,
  equipLevel: 230,
  ultimateInfiniteSourceStars: 0,
  gravitySingularityStars: 0,
  redCollectibleSetsActive: false,
  gameMode: 'lme',
  calcMode: 'multiplier',
};

export function createDefaultLoadout(): LoadoutMap {
  return {
    Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 1, v: 2, c: 2, x: 0, baseAf: 0 },
    Necklace: { slot: 'Necklace', gearId: 'Judgment Necklace', e: 1, v: 2, c: 0, x: 0, baseAf: 3 },
    Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 1, v: 2, c: 0, x: 0, baseAf: 3 },
    Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 3, v: 2, c: 2, x: 0, baseAf: 0 },
    Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 1, v: 2, c: 0, x: 0, baseAf: 3 },
    Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 1, v: 2, c: 0, x: 0, baseAf: 0 },
  };
}

const EPS_50 = 50 - 1e-9;
const EPS_100 = 100 - 1e-9;
const EPS_250 = 250 - 1e-9;

function clamp01(val: number): number {
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

function clampStar(val: number, max: number): number {
  return val <= 0 ? 0 : val >= max ? max : val | 0;
}

/**
 * 1:1 复刻 sio-tools mod 827804 u(deficit, hasV4, hasC6) 月殇护手动态暴击率覆盖率函数
 */
export function calcGlovesCritCoverage(
  deficit: number,
  hasV4: boolean,
  hasC6To9: boolean
): number {
  const cBonus = hasC6To9 ? 40 : 0;
  const vBonus = hasV4 ? 20 : 0;
  if (!hasC6To9) {
    return ((cBonus >= deficit ? 1 : 0) + (cBonus + vBonus >= deficit ? 1 : 0)) * 0.5;
  }
  const inv = 1 / cBonus;
  const r1 = (cBonus - deficit) * inv;
  const c1 = r1 <= 0 ? 0 : r1 >= 1 ? 1 : r1;
  const r2 = (cBonus + vBonus - deficit) * inv;
  const c2 = r2 <= 0 ? 0 : r2 >= 1 ? 1 : r2;
  return (c1 + c2) * 0.5;
}

/**
 * 计算复活相关的护盾与破坏项链覆盖率偏移 (1:1 复刻 sio-tools mod 692667 tm)
 */
export function calcReviveUptimeOffsets(
  revives: readonly number[],
  hasSSBelt: boolean,
  isVenato: boolean,
  hasLuckyCharm3: boolean
) {
  const lastRevive = revives.length > 0 ? revives[revives.length - 1] : 0;
  const revivesShieldUptime =
    -(
      lastRevive -
      3 * REVIVAL_INV_DURATION -
      (ZEALOT_DURATION + (hasSSBelt ? TOUGHENED_DURATION * (1 + lastRevive / 60) : 0)) / 2
    ) / MATCH_DURATION;

  if (isVenato) {
    return {
      revivesShieldUptime,
      voidNeckShieldUptime: 0,
      voidNeckBoostUptime: 0,
    };
  }

  const idx180 = revives.indexOf(180);
  const divisor = idx180 + 1 || 3;
  const ratio = lastRevive / divisor / MATCH_DURATION;
  const factor = 0.5 + (hasLuckyCharm3 ? 0.25 : 0);
  const voidNeckBoostUptime = -ratio * (1 - factor) - (0.4 * ratio) / 2;
  const voidNeckShieldUptime = (revivesShieldUptime / 3) * (1 - (factor - 0.4));

  return {
    revivesShieldUptime,
    voidNeckShieldUptime,
    voidNeckBoostUptime,
  };
}

function traceGearStatMap(tracer: StatTracer, map: StatMap | undefined, leaf?: string): void {
  if (!map) return;
  for (const [k, v] of Object.entries(map)) {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      tracer.add(k, v, leaf);
    }
  }
}

function traceGearThresholds(
  tracer: StatTracer,
  tierKey: string,
  table: Partial<Record<number, StatMap>> | undefined,
  maxLv: number,
): void {
  if (!table || maxLv <= 0) return;
  const levels = Object.keys(table)
    .map(Number)
    .filter((lv) => Number.isFinite(lv) && lv <= maxLv)
    .sort((a, b) => a - b);
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    const row = table[lv];
    if (!row) continue;
    tracer.enter(tierKey, { lv });
    traceGearStatMap(tracer, row, String(lv));
    tracer.leave();
  }
}

/**
 * 计算单件装备在指定星级下的静态属性包 (1:1 复刻 sio-tools，不含任何动态联动项)
 */
export function computeSlotStaticStats(
  state: GearSlotState,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  runtime?: ResolvedCombatRuntime,
  tracer?: StatTracer,
): StatMap {
  const gear = WHITELISTED_GEARS[state.gearId];
  if (!gear) return {};
  const rt = runtime ?? resolveCombatRuntime(ctx);
  const pieces: StatMap[] = [gear.baseStats];
  if (tracer) {
    tracer.enter('gear', { slot: gear.slot, gearId: gear.id });
    tracer.enter('base');
    traceGearStatMap(tracer, gear.baseStats);
    tracer.leave();
  }

  if (gear.rarity === 'SS') {
    const eLv = Math.min(5, Math.max(0, state.e));
    const vLv = Math.min(5, Math.max(0, state.v));
    const cLv = Math.min(10, Math.max(0, state.c));
    const xLv = eLv + vLv >= 8 ? Math.min(13, Math.max(0, state.x)) : 0;

    if (gear.af.e) {
      pieces.push(sumThresholdStats(gear.af.e, eLv));
      if (tracer) traceGearThresholds(tracer, 'e', gear.af.e, eLv);
    }
    if (gear.af.v) {
      pieces.push(sumThresholdStats(gear.af.v, vLv));
      if (tracer) traceGearThresholds(tracer, 'v', gear.af.v, vLv);
    }
    if (gear.af.c) {
      pieces.push(sumThresholdStats(gear.af.c, cLv));
      if (tracer) traceGearThresholds(tracer, 'c', gear.af.c, cLv);
    }
    if (gear.af.x && xLv > 0) {
      pieces.push(sumThresholdStats(gear.af.x, xLv));
      if (tracer) traceGearThresholds(tracer, 'x', gear.af.x, xLv);
    }

    const equipAtk = calcGearBaseAtk(gear, cLv, rt.equipLevel);
    if (equipAtk > 0) {
      pieces.push({ atkEquip: equipAtk });
      if (tracer) tracer.add('atkEquip', equipAtk, 'equipAtk');
    }

    if (rt.hasExplicitCollectibles) {
      pieces.push(
        evaluateItemCollectibleBonuses(
          gear.id,
          equipAtk,
          rt.collectibles,
          rt.upgradedCollectibles,
          tracer,
        ),
      );
    } else {
      // 兼容旧版空 AccountProfile 测试用例直接通过 CombatContext 传入至宝星级
      if (gear.id === 'Twin Lance' && rt.ultimateInfiniteSourceStars > 0) {
        const s = rt.ultimateInfiniteSourceStars;
        let ownAtkPct = 0;
        if (s >= 2) ownAtkPct += 10;
        if (s >= 4) ownAtkPct += 10;
        if (s >= 7) ownAtkPct += 18;
        if (s >= 9) ownAtkPct += 18;
        const patch: StatMap = {
          shieldDamage: s >= 1 ? 60 : 0,
          damageTransmute: (s >= 5 ? 3 : 0) + (s >= 10 ? 6 : 0),
          atkEquip: ownAtkPct > 0 ? (equipAtk * ownAtkPct) / 100 : 0,
        };
        pieces.push(patch);
        if (tracer) {
          tracer.enter('supSource', { stars: s });
          traceGearStatMap(tracer, patch);
          tracer.leave();
        }
      }
      if (gear.id === 'Stardust Sash' && rt.gravitySingularityStars > 0) {
        const s = rt.gravitySingularityStars;
        const patch: StatMap = {
          skillDamage: s >= 1 ? 80 : 0,
          eternalMultiplier: (s >= 5 ? 5 : 0) + (s >= 10 ? 5 : 0),
        };
        pieces.push(patch);
        if (tracer) {
          tracer.enter('supGravity', { stars: s });
          traceGearStatMap(tracer, patch);
          tracer.leave();
        }
      }
    }
  } else {
    const baseLv = Math.min(3, Math.max(0, state.baseAf));
    if (gear.af.base) {
      pieces.push(sumThresholdStats(gear.af.base, baseLv));
      if (tracer) traceGearThresholds(tracer, 'baseAf', gear.af.base, baseLv);
    }
    const equipAtk = calcGearBaseAtk(gear, 0, rt.equipLevel);
    if (equipAtk > 0) {
      pieces.push({ atkEquip: equipAtk });
      if (tracer) tracer.add('atkEquip', equipAtk, 'equipAtk');
    }
    if (rt.hasExplicitCollectibles) {
      pieces.push(
        evaluateItemCollectibleBonuses(
          gear.id,
          equipAtk,
          rt.collectibles,
          rt.upgradedCollectibles,
          tracer,
        ),
      );
    } else {
      // 红收藏品对 S 装备的静态强化（仅当空外围基线兼容 redCollectibleSetsActive 时生效）
      if (gear.id === 'Voidwaker Emblem' && rt.setFlags.dragonRed3) {
        const patch: StatMap = { voidNeckBoost: 30, critRate: 30 };
        pieces.push(patch);
        if (tracer) {
          tracer.enter('colSetFallback', { setId: 'Summon the Divine Dragon', gearId: gear.id });
          traceGearStatMap(tracer, patch);
          tracer.leave();
        }
      }
      if (gear.id === 'Voidwaker Handguards' && rt.setFlags.dragonRed3) {
        const patch: StatMap = { damageBoss: 50 };
        pieces.push(patch);
        if (tracer) {
          tracer.enter('colSetFallback', { setId: 'Summon the Divine Dragon', gearId: gear.id });
          traceGearStatMap(tracer, patch);
          tracer.leave();
        }
      }
      if (gear.id === 'Twisting Belt' && rt.setFlags.dragonRed3) {
        const patch: StatMap = { maxEnergyFlux: 50 };
        pieces.push(patch);
        if (tracer) {
          tracer.enter('colSetFallback', { setId: 'Summon the Divine Dragon', gearId: gear.id });
          traceGearStatMap(tracer, patch);
          tracer.leave();
        }
      }
    }
  }

  if (tracer) tracer.leave();
  return mergeStatMaps(pieces);
}

export interface SlotTransmuteAssignment {
  effectIndex: number; // 0: chilled, 1: poisoned, 2: weakened, -1: inactive
  conditionIndex: number; // 0-based index into SIO_TRANSMUTE_CONDITIONS[slot], -1: inactive
}

export type FinalStatsSnapshot = Partial<Record<StatKey, number>> & {
  critRateFlux?: number;
};

export interface EvaluationBreakdown {
  multiplier: number;
  calcMode: SioCalcMode;
  totalAtk: number;
  totalChaosStars: number;
  totalCores: {
    cores: number;
    eCores: number;
    vCores: number;
    cCores: number;
    transmuteCores: number;
  };
  /** 异星神炼自动/当前生效的触发条件与异常状态分配 */
  transmuteAssignments: Partial<Record<GearSlotType, SlotTransmuteAssignment>>;
  multipliers: {
    atk: number;
    crit: number;
    skill: number;
    shield: number;
    vulnerability: number;
    debuff: number;
    clarity: number;
    belt: number;
    boots: number;
    boss: number;
    specialS: number;
    transmute: number;
    ssWeaponPath: number;
  };
  finalStats: FinalStatsSnapshot;
}

export interface FastEvalWorkspace {
  activeSlotIndices: Int32Array;
  activeEffects: Float64Array;
  activeConds: Int32Array;
  activeEffectCounts: Int32Array;
  chosenEffects: Int32Array;
  trialEffects: Int32Array;
  debuffOrder: Int32Array;
  debuffUptimes: Float64Array;
  outEffects: Int8Array;
  outConditions: Int8Array;
  transmuteMask: number;
  activeCount: number;
}

export function createFastEvalWorkspace(): FastEvalWorkspace {
  return {
    activeSlotIndices: new Int32Array(6),
    activeEffects: new Float64Array(6),
    activeConds: new Int32Array(6),
    activeEffectCounts: new Int32Array(6),
    chosenEffects: new Int32Array(6),
    trialEffects: new Int32Array(6),
    debuffOrder: new Int32Array(3),
    debuffUptimes: new Float64Array(3),
    outEffects: new Int8Array(6).fill(-1),
    outConditions: new Int8Array(6).fill(-1),
    transmuteMask: 0,
    activeCount: 0,
  };
}

function registerTransmuteFast(
  work: FastEvalWorkspace,
  slotIdx: number,
  xLv: number,
  noCrit: boolean,
  rt: ResolvedCombatRuntime,
  explicitCond?: number
): number {
  const clampedX = clampStar(xLv, 13);
  const tabIdx = noCrit ? slotIdx + 6 : slotIdx;
  let eff = rt.transmuteEffectTable[tabIdx][clampedX];
  let cdVal = rt.transmuteCdTable[tabIdx][clampedX];
  let condIdx = rt.transmuteCondTable[tabIdx][clampedX];

  if (explicitCond !== undefined && explicitCond >= 0) {
    const slotName = GEAR_SLOT_ORDER[slotIdx];
    const condDef = SIO_TRANSMUTE_CONDITIONS[slotName]?.[explicitCond];
    if (
      condDef &&
      condDef.level <= clampedX &&
      !condDef.bossUnavailable &&
      !(condDef.lmeUnavailable && rt.gameMode !== 'ee') &&
      !(noCrit && condDef.crit) &&
      (!condDef.skills || condDef.skills.some((s) => rt.activeSkills.has(s)))
    ) {
      condIdx = explicitCond;
      eff = getTransmuteEffectValue(condDef.cd);
      cdVal = getTransmuteCdValue(condDef.cd);
    } else {
      // 用户显式选择的条件在当前场景下不可触发（如首领战无法触发/未带对应技能/星级不足），按未生效计 0，不静默兜底
      condIdx = -1;
      eff = 0;
      cdVal = 0;
    }
  }

  if (!eff) {
    work.outEffects[slotIdx] = -1;
    work.outConditions[slotIdx] = -1;
    work.transmuteMask |= 1 << slotIdx;
    return 0;
  }
  let dmgAdd = 0;
  if (cdVal > 0) {
    if (clampedX >= 5) dmgAdd += 3 * cdVal;
    if (clampedX >= 13) dmgAdd += cdVal;
    if (slotIdx === 0 && rt.ultimateInfiniteSourceStars >= 8) {
      dmgAdd += 2 * cdVal * (rt.upgradedCollectibles.has('Ultimate Infinite Source') ? 1.33 : 1);
    }
    if (slotIdx === 4 && rt.gravitySingularityStars >= 8) {
      dmgAdd += 2 * cdVal * (rt.upgradedCollectibles.has('Gravity Singularity') ? 1.33 : 1);
    }
  }
  const n = work.activeCount++;
  work.activeSlotIndices[n] = slotIdx;
  work.activeEffects[n] = eff;
  work.activeConds[n] = condIdx;
  work.activeEffectCounts[n] = clampedX >= 7 ? 3 : clampedX >= 3 ? 2 : 1;
  return dmgAdd;
}

function computeTotalAtkVal(buf: Float64Array, rt: ResolvedCombatRuntime): number {
  const atkEquipTotal =
    buf[STAT_INDEX.atkEquip] * (buf[STAT_INDEX.atkEquipPercent] / 100 + 1);
  const atkHeroTotal =
    buf[STAT_INDEX.atkHero] * (buf[STAT_INDEX.atkHeroPercent] / 100 + 1);
  return (
    (rt.atkBase + atkEquipTotal + atkHeroTotal) * (buf[STAT_INDEX.atkPercent] / 100 + 1) +
    rt.atkFinal +
    buf[STAT_INDEX.atkFinal]
  );
}

/**
 * 1:1 复刻 sio-tools mod 692667 核心热路径评分函数（零对象分配，支持直接被精确 DFS 叶节点高频调用）
 * @param buf 已累加了 baseStaticStats + 6部位 staticStats + 双绝枪 cfp 静态项的 Float64Array
 * @param slots 按 GEAR_SLOT_ORDER [Weapon, Necklace, Gloves, Armor, Belt, Boots] 排列的 6 部位状态
 * @param totalChaosStars 全局混沌融合总星数（含背包 SS）
 * @param rt 已解析的运行时上下文
 * @param ws 可复用的工作区（记录最优神炼触发条件与异常分配）
 */
export function evaluateBufferExact(
  buf: Float64Array,
  slots: readonly GearSlotState[],
  totalChaosStars: number,
  rt: ResolvedCombatRuntime,
  ws?: FastEvalWorkspace,
  outFinal?: FinalStatsSnapshot,
  tracer?: StatTracer,
): number {
  const weapon = slots[0];
  const necklace = slots[1];
  const gloves = slots[2];
  const armor = slots[3];
  const belt = slots[4];
  const boots = slots[5];

  const isSSWeapon = weapon.gearId === 'Twin Lance';
  const isSSNeck = necklace.gearId === 'Judgment Necklace';
  const isSSGloves = gloves.gearId === 'Moonscar Bracer';
  const isSSArmor = armor.gearId === 'Evervoid Armor';
  const isSSBelt = belt.gearId === 'Stardust Sash';
  const isSSBoots = boots.gearId === 'Glacial Warboots';

  const isDamageMode = rt.calcMode === 'damage';

  let critRate = buf[STAT_INDEX.critRate];
  let critDamage = buf[STAT_INDEX.critDamage];
  let skillDamage = buf[STAT_INDEX.skillDamage];
  let vulnerability = buf[STAT_INDEX.vulnerability];
  let shieldDamage = buf[STAT_INDEX.shieldDamage];
  let shieldDamageUptime = buf[STAT_INDEX.shieldDamageUptime];
  let poisoned = buf[STAT_INDEX.poisoned];
  const poisonedUptime = clamp01(buf[STAT_INDEX.poisonedUptime]);
  const metaliaPoisoned = buf[STAT_INDEX.metaliaPoisoned];
  let weakened = buf[STAT_INDEX.weakened];
  const weakenedUptime = clamp01(buf[STAT_INDEX.weakenedUptime]);
  let chilled = buf[STAT_INDEX.chilled];
  const chilledUptime = clamp01(buf[STAT_INDEX.chilledUptime]);
  const metaliaChilled = buf[STAT_INDEX.metaliaChilled];
  const exposedDamage = buf[STAT_INDEX.exposedDamage];
  const clarity = buf[STAT_INDEX.clarity];
  const eternalMultiplier = buf[STAT_INDEX.eternalMultiplier];
  let glacialBloodline = buf[STAT_INDEX.glacialBloodline];
  let laceration = buf[STAT_INDEX.laceration];
  const lacerationUptime = clamp01(buf[STAT_INDEX.lacerationUptime]);
  let divineFire = buf[STAT_INDEX.divineFire];
  const divineFireUptime = clamp01(buf[STAT_INDEX.divineFireUptime]);
  let joeyWeakSpot = buf[STAT_INDEX.joeyWeakSpot];
  const flashriftRip = buf[STAT_INDEX.flashriftRip];
  let ssGlovesLaser = buf[STAT_INDEX.ssGlovesLaser];
  const taloxaOverload = buf[STAT_INDEX.taloxaOverload];
  const taloxaBeam = buf[STAT_INDEX.taloxaBeam];
  const crimsonBat = buf[STAT_INDEX.crimsonBat];
  let eternalSuitBoost = buf[STAT_INDEX.eternalSuitBoost];
  let voidNeckBoost = buf[STAT_INDEX.voidNeckBoost];
  let voidNeckBoostUptime = buf[STAT_INDEX.voidNeckBoostUptime];
  const voidGlovesInstakill = buf[STAT_INDEX.voidGlovesInstakill];
  let voidBootsBoost = buf[STAT_INDEX.voidBootsBoost];
  let chaosBeltBoost = buf[STAT_INDEX.chaosBeltBoost];
  const minEnergyFlux = buf[STAT_INDEX.minEnergyFlux];
  const maxEnergyFlux = buf[STAT_INDEX.maxEnergyFlux];
  let hpBulletBoost = buf[STAT_INDEX.hpBulletBoost];
  const damageDealt = buf[STAT_INDEX.damageDealt];
  const bestialForm = buf[STAT_INDEX.bestialForm];
  let damageTransmute = buf[STAT_INDEX.damageTransmute];
  let damageBoss = buf[STAT_INDEX.damageBoss];
  const xenoResMultiplier =
    buf[STAT_INDEX.xenoResMultiplier] + (isSSNeck ? rt.xenoResMultDeltaEvolved : 0);
  if (tracer && isSSNeck && rt.xenoResMultDeltaEvolved !== 0) {
    tracer.enter('dynamic');
    tracer.add('xenoResMultiplier', rt.xenoResMultDeltaEvolved, 'ssNeckElaineXenoRes');
    tracer.leave();
  }
  let ssMiscPath = buf[STAT_INDEX.ssMiscPath];
  const resonanceMultiplier = buf[STAT_INDEX.resonanceMultiplier];
  const xenoDamage = buf[STAT_INDEX.xenoDamage];
  const elainePetDamage = buf[STAT_INDEX.elainePetDamage];
  const mountDamage = buf[STAT_INDEX.mountDamage];
  const cooldownReduction = buf[STAT_INDEX.cooldownReduction];
  let adrenaline = buf[STAT_INDEX.adrenaline];
  const lme1Damage = buf[STAT_INDEX.lme1Damage];
  const lme2Damage = buf[STAT_INDEX.lme2Damage];
  const matrixDamage = buf[STAT_INDEX.matrixDamage];

  const work = ws ?? createFastEvalWorkspace();
  work.transmuteMask = 0;
  work.activeCount = 0;

  // 统一将动态段使用的星级限制在合法范围内，与静态属性计算保持一致
  const ae = isSSArmor ? clampStar(armor.e, 5) : 0;
  const av = isSSArmor ? clampStar(armor.v, 5) : 0;
  const ac = isSSArmor ? clampStar(armor.c, 10) : 0;
  const ax = isSSArmor && ae + av >= 8 ? clampStar(armor.x, 13) : 0;
  const ne = isSSNeck ? clampStar(necklace.e, 5) : 0;
  const nv = isSSNeck ? clampStar(necklace.v, 5) : 0;
  const nc = isSSNeck ? clampStar(necklace.c, 10) : 0;
  const nx = isSSNeck && ne + nv >= 8 ? clampStar(necklace.x, 13) : 0;
  const beltE = isSSBelt ? clampStar(belt.e, 5) : 0;
  const beltV = isSSBelt ? clampStar(belt.v, 5) : 0;
  const beltC = isSSBelt ? clampStar(belt.c, 10) : 0;
  const beltX = isSSBelt && beltE + beltV >= 8 ? clampStar(belt.x, 13) : 0;

  // 1. 破坏项链与复活覆盖率偏移 (1:1 复刻 mod 692667 L927-940，零对象分配)
  if (necklace.gearId === 'Voidwaker Emblem') {
    const revOffsets = isSSBelt ? rt.reviveOffsetsWithSSBelt : rt.reviveOffsetsNoSSBelt;
    if (!isSSArmor || ae < 3) {
      shieldDamageUptime += revOffsets.voidNeckShieldUptime;
      voidNeckBoostUptime += revOffsets.voidNeckBoostUptime;
      if (tracer) {
        tracer.enter('dynamic', { hasSSArmor3: false });
        tracer.add('shieldDamageUptime', revOffsets.voidNeckShieldUptime, 'voidNeckShieldOffset');
        tracer.add('voidNeckBoostUptime', revOffsets.voidNeckBoostUptime, 'voidNeckBoostOffset');
        tracer.leave();
      }
    } else {
      voidNeckBoostUptime += 0.5 * revOffsets.voidNeckBoostUptime;
      if (tracer) {
        tracer.enter('dynamic', { hasSSArmor3: true });
        tracer.add('voidNeckBoostUptime', 0.5 * revOffsets.voidNeckBoostUptime, 'voidNeckBoostOffset');
        tracer.leave();
      }
    }
  }

  // 梅塔莉娅协同附加（当存在外部特工数据时自动生效）
  if (metaliaPoisoned) {
    poisoned += metaliaPoisoned + (isSSNeck ? 15 : 0);
    if (tracer) {
      tracer.enter('dynamic');
      tracer.add('poisoned', metaliaPoisoned, 'metaliaSynergy');
      if (isSSNeck) tracer.add('poisoned', 15, 'metaliaNeckAmp');
      tracer.leave();
    }
  }
  if (metaliaChilled) {
    chilled += metaliaChilled + (isSSNeck ? 15 : 0);
    if (tracer) {
      tracer.enter('dynamic');
      tracer.add('chilled', metaliaChilled, 'metaliaSynergy');
      if (isSSNeck) tracer.add('chilled', 15, 'metaliaNeckAmp');
      tracer.leave();
    }
  }

  // 2. 月殇护手动态暴击率阶梯 (1:1 复刻 mod 692667 L943-979，绝不与静态表重复)
  let glovesCritFlux = 0;
  const gc = isSSGloves ? clampStar(gloves.c, 10) : 0;
  if (isSSGloves) {
    const ge = clampStar(gloves.e, 5);
    const gv = clampStar(gloves.v, 5);
    const gx = ge + gv >= 8 ? clampStar(gloves.x, 13) : 0;
    glovesCritFlux = (gv >= 4 ? 10 : 0) + (gc >= 6 && gc < 10 ? 20 : 0);

    if (ge >= 1) {
      const e1Bonus = rt.setFlags.dragonRed3 ? 60 : 30;
      if (critRate >= 100) {
        critDamage += e1Bonus;
        if (tracer) {
          tracer.enter('dynamic');
          tracer.add('critDamage', e1Bonus, 'gear_Gloves_dyn_e1');
          tracer.leave();
        }
      } else {
        const cov = calcGlovesCritCoverage(100 - critRate, gv >= 4, gc >= 6 && gc < 10);
        if (cov > 0) {
          critDamage += e1Bonus * cov;
          if (tracer) {
            tracer.enter('dynamic');
            tracer.add('critDamage', e1Bonus * cov, 'gear_Gloves_dyn_e1');
            tracer.leave();
          }
        }
      }
      if (ge >= 3) {
        const e3Bonus = rt.setFlags.dragonTotal25 ? 60 : 30;
        if (critRate >= 130) {
          skillDamage += e3Bonus;
          if (tracer) {
            tracer.enter('dynamic');
            tracer.add('skillDamage', e3Bonus, 'gear_Gloves_dyn_e3');
            tracer.leave();
          }
        } else {
          const cov = calcGlovesCritCoverage(130 - critRate, gv >= 4, gc >= 6 && gc < 10);
          if (cov > 0) {
            skillDamage += e3Bonus * cov;
            if (tracer) {
              tracer.enter('dynamic');
              tracer.add('skillDamage', e3Bonus * cov, 'gear_Gloves_dyn_e3');
              tracer.leave();
            }
          }
        }
        if (ge >= 5) {
          if (critRate >= 150) {
            critDamage += 100;
            if (tracer) {
              tracer.enter('dynamic');
              tracer.add('critDamage', 100, 'gear_Gloves_dyn_e5');
              tracer.leave();
            }
          } else {
            const cov = calcGlovesCritCoverage(150 - critRate, gv >= 4, gc >= 6 && gc < 10);
            if (cov > 0) {
              critDamage += 100 * cov;
              if (tracer) {
                tracer.enter('dynamic');
                tracer.add('critDamage', 100 * cov, 'gear_Gloves_dyn_e5');
                tracer.leave();
              }
            }
          }
        }
      }
    }
    if (gx >= 8 && critRate >= 170) {
      critDamage += 120;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('critDamage', 120, 'gear_Gloves_dyn_x8');
        tracer.leave();
      }
    }
    if (gx > 0) {
      const dmgAdd = registerTransmuteFast(
        work,
        2,
        gx,
        critRate <= 0,
        rt,
        gloves.transmuteCondition
      );
      damageTransmute += dmgAdd;
      if (tracer && dmgAdd > 0) {
        tracer.enter('dynamic', { slot: 'Gloves', xLv: gx });
        tracer.add('damageTransmute', dmgAdd, 'transmute_dmg');
        tracer.leave();
      }
    }
    if (gv >= 4) {
      critRate += 10;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('critRate', 10, 'gear_Gloves_dyn_v4');
        tracer.leave();
      }
    }
    if (gc >= 6 && gc < 10) {
      critRate += 20;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('critRate', 20, 'gear_Gloves_dyn_c6');
        tracer.leave();
      }
    }
  }

  // 3. 冰霜战靴动态血脉与护盾 (1:1 复刻 mod 692667 L980-994)
  const bc = isSSBoots ? clampStar(boots.c, 10) : 0;
  if (isSSBoots) {
    const be = clampStar(boots.e, 5);
    const bv = clampStar(boots.v, 5);
    const bx = be + bv >= 8 ? clampStar(boots.x, 13) : 0;
    if (bx > 0) {
      const dmgAdd = registerTransmuteFast(work, 5, bx, false, rt, boots.transmuteCondition);
      damageTransmute += dmgAdd;
      if (tracer && dmgAdd > 0) {
        tracer.enter('dynamic', { slot: 'Boots', xLv: bx });
        tracer.add('damageTransmute', dmgAdd, 'transmute_dmg');
        tracer.leave();
      }
    }
    if (be >= 1 && rt.setFlags.experimentsGold3) {
      const addVal = be >= 5 ? 60 : 50;
      shieldDamage += addVal;
      if (tracer) {
        tracer.enter('dynamic', { setId: 'Conduct Experiments', slot: 'Boots' });
        tracer.add('shieldDamage', addVal, 'colSet_Boots_dyn');
        tracer.leave();
      }
    }
    const n = 5 + (be >= 5 ? 1 : 0) + (rt.setFlags.experimentsRed3 ? 1 : 0);
    if (bc >= 6) {
      glacialBloodline += n;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('glacialBloodline', n, 'gear_Boots_dyn_c6');
        tracer.leave();
      }
    }
    if (bc >= 10) {
      glacialBloodline += 1.1 * n;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('glacialBloodline', 1.1 * n, 'gear_Boots_dyn_c10');
        tracer.leave();
      }
    }
    if (bx >= 8) {
      glacialBloodline += 2 * n;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('glacialBloodline', 2 * n, 'gear_Boots_dyn_x8');
        tracer.leave();
      }
    }
    if (bx >= 9) {
      shieldDamage += 10 * n;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('shieldDamage', 10 * n, 'gear_Boots_dyn_x9');
        tracer.leave();
      }
    }
  }

  // 4. 神罚项链 + 天启战衣联动 (L995-1003)
  if (isSSNeck && isSSArmor && ne >= 5 && ae >= 5) {
    shieldDamage += 10;
    if (tracer) {
      tracer.enter('dynamic');
      tracer.add('shieldDamage', 10, 'gear_Necklace_armor_synergy');
      tracer.leave();
    }
  }

  // 5. 战衣 / 项链 / 腰带 异星神炼注册 (L1004-1021)
  if (ax > 0) {
    const dmgAdd = registerTransmuteFast(work, 3, ax, false, rt, armor.transmuteCondition);
    damageTransmute += dmgAdd;
    if (tracer && dmgAdd > 0) {
      tracer.enter('dynamic', { slot: 'Armor', xLv: ax });
      tracer.add('damageTransmute', dmgAdd, 'transmute_dmg');
      tracer.leave();
    }
  }
  if (nx > 0) {
    const dmgAdd = registerTransmuteFast(
      work,
      1,
      nx,
      false,
      rt,
      necklace.transmuteCondition
    );
    damageTransmute += dmgAdd;
    if (tracer && dmgAdd > 0) {
      tracer.enter('dynamic', { slot: 'Necklace', xLv: nx });
      tracer.add('damageTransmute', dmgAdd, 'transmute_dmg');
      tracer.leave();
    }
  }
  if (beltX > 0) {
    const dmgAdd = registerTransmuteFast(work, 4, beltX, false, rt, belt.transmuteCondition);
    damageTransmute += dmgAdd;
    if (tracer && dmgAdd > 0) {
      tracer.enter('dynamic', { slot: 'Belt', xLv: beltX });
      tracer.add('damageTransmute', dmgAdd, 'transmute_dmg');
      tracer.leave();
    }
  }

  // 6. 双绝枪与全局混沌总星数 (CFP) 动态联动 (1:1 复刻 mod 692667 L1022-1119)
  if (isSSWeapon) {
    const we = clampStar(weapon.e, 5);
    const wv = clampStar(weapon.v, 5);
    const wc = clampStar(weapon.c, 10);
    const wx = we + wv >= 8 ? clampStar(weapon.x, 13) : 0;

    if (wc >= 2) {
      if (rt.setFlags.standInGold3) {
        vulnerability += 30;
        if (tracer) {
          tracer.enter('dynamic', { setId: 'Summon the Stand-in!', slot: 'Weapon' });
          tracer.add('vulnerability', 30, 'colSet_Weapon_c2');
          tracer.leave();
        }
      }
      if (isDamageMode && rt.setFlags.standInTotal25) {
        ssMiscPath += 40; // c[2].ssMiscPath (80) * 0.5
        if (wc >= 6) ssMiscPath += 15; // c[6].ssMiscPath (30) * 0.5
        if (tracer) {
          tracer.enter('dynamic');
          tracer.add('ssMiscPath', wc >= 6 ? 55 : 40, 'gear_Weapon_dyn_c2_col');
          tracer.leave();
        }
      }
    }

    if (wx >= 8) {
      const addVal = we >= 5 ? 45 : 30;
      skillDamage += addVal;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('skillDamage', addVal, 'gear_Weapon_dyn_x8');
        tracer.leave();
      }
    }

    if (totalChaosStars >= 9) {
      const cfp9Val = we >= 5 ? 75 : 50;
      skillDamage += cfp9Val;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('skillDamage', cfp9Val, 'gear_Weapon_dyn_cfp9');
        tracer.leave();
      }
      if (totalChaosStars >= 24) {
        if (isSSNeck) {
          skillDamage += 30;
          if (tracer) {
            tracer.enter('dynamic');
            tracer.add('skillDamage', 30, 'gear_Weapon_dyn_cfp24_neck');
            tracer.leave();
          }
        }
        if (totalChaosStars >= 39) {
          let rFlag = false;
          let lFlag = false;
          let oFlag = false;
          for (let iter = 0; iter < 3; iter++) {
            let progressed = false;
            if (!rFlag && critDamage >= EPS_250) {
              rFlag = true;
              progressed = true;
              skillDamage += 30;
              if (tracer) {
                tracer.enter('dynamic');
                tracer.add('skillDamage', 30, 'gear_Weapon_dyn_cfp39_r');
                tracer.leave();
              }
            }
            if (!lFlag && skillDamage >= EPS_50) {
              lFlag = true;
              progressed = true;
              shieldDamage += 30;
              if (tracer) {
                tracer.enter('dynamic');
                tracer.add('shieldDamage', 30, 'gear_Weapon_dyn_cfp39_l');
                tracer.leave();
              }
            }
            if (!oFlag && shieldDamage >= EPS_50) {
              oFlag = true;
              progressed = true;
              critDamage += 30;
              if (tracer) {
                tracer.enter('dynamic');
                tracer.add('critDamage', 30, 'gear_Weapon_dyn_cfp39_o');
                tracer.leave();
              }
            }
            if (!progressed) break;
          }
          if (totalChaosStars >= 48) {
            const w10 = wc >= 10;
            const a10 = ac >= 10;
            const n10 = nc >= 10;
            const b10 = beltC >= 10;
            const g10 = gc >= 10;
            const bo10 = bc >= 10;
            if (w10 || a10 || n10 || b10 || g10 || bo10) {
              shieldDamage += 30;
              skillDamage += 30;
              poisoned += 30;
              if (tracer) {
                tracer.enter('dynamic');
                tracer.add('shieldDamage', 30, 'gear_Weapon_dyn_cfp48');
                tracer.add('skillDamage', 30, 'gear_Weapon_dyn_cfp48');
                tracer.add('poisoned', 30, 'gear_Weapon_dyn_cfp48');
                tracer.leave();
              }
            }
            if (totalChaosStars >= 51 && w10) {
              damageBoss += 12;
              if (isDamageMode) ssMiscPath += 5;
              if (tracer) {
                tracer.enter('dynamic');
                tracer.add('damageBoss', 12, 'gear_Weapon_dyn_cfp51');
                if (isDamageMode) tracer.add('ssMiscPath', 5, 'gear_Weapon_dyn_cfp51');
                tracer.leave();
              }
            }
            if (totalChaosStars >= 54) {
              const count10 =
                (w10 ? 1 : 0) +
                (a10 ? 1 : 0) +
                (n10 ? 1 : 0) +
                (b10 ? 1 : 0) +
                (g10 ? 1 : 0) +
                (bo10 ? 1 : 0);
              damageBoss += 4 * count10;
              if (isDamageMode) ssMiscPath += 2 * count10;
              if (tracer && count10 > 0) {
                tracer.enter('dynamic', { count10 });
                tracer.add('damageBoss', 4 * count10, 'gear_Weapon_dyn_cfp54');
                if (isDamageMode) tracer.add('ssMiscPath', 2 * count10, 'gear_Weapon_dyn_cfp54');
                tracer.leave();
              }
            }
          }
        }
      }
    }

    if (wx > 0) {
      const dmgAdd = registerTransmuteFast(work, 0, wx, false, rt, weapon.transmuteCondition);
      damageTransmute += dmgAdd;
      if (tracer && dmgAdd > 0) {
        tracer.enter('dynamic', { slot: 'Weapon', xLv: wx });
        tracer.add('damageTransmute', dmgAdd, 'transmute_dmg');
        tracer.leave();
      }
    }

    // 双绝枪过载 ssMiscPath 动态段（在 damage 模式下直接作用于 ssWeapon^0.72；在 multiplier 模式下也累计以保持单调与展示一致）
    if (totalChaosStars >= 9) {
      const overloadStep = 60 + 2 * (wv >= 4 ? 80 : 55);
      let ssMiscAdd = 0;
      if (we >= 1) {
        ssMiscAdd += wx >= 8 ? (we >= 5 ? 120 : 80) : we >= 5 ? 75 : 50;
      }
      if (totalChaosStars >= 18) {
        ssMiscAdd += overloadStep;
        if (totalChaosStars >= 24) {
          if (isSSNeck) ssMiscAdd += 36;
          if (totalChaosStars >= 27) {
            ssMiscAdd += overloadStep;
            if (totalChaosStars >= 36) {
              ssMiscAdd += overloadStep;
              if (totalChaosStars >= 42) {
                if (critRate >= EPS_50) ssMiscAdd += 10;
                if (critRate >= EPS_100) ssMiscAdd += 20;
                if (totalChaosStars >= 45) {
                  ssMiscAdd += overloadStep;
                }
              }
            }
          }
        }
      }
      if (ssMiscAdd !== 0) {
        ssMiscPath += ssMiscAdd;
        if (tracer) {
          tracer.enter('dynamic');
          tracer.add('ssMiscPath', ssMiscAdd, 'gear_Weapon_dyn_ssMiscPath');
          tracer.leave();
        }
      }
    }

    if (rt.setFlags.heirloomRed3) {
      const addVal = we >= 5 ? 30 : 20;
      skillDamage += addVal;
      if (tracer) {
        tracer.enter('dynamic');
        tracer.add('skillDamage', addVal, 'gear_Weapon_dyn_heirloom');
        tracer.leave();
      }
    }
  }

  // 7. 异星神炼异常状态动态最优分配 (1:1 复刻 mod 692667 L1120-1197)
  const activeTransmuteCount = work.activeCount;
  if (activeTransmuteCount > 0) {
    let maxChilledAdd = 0;
    let maxPoisonAdd = 0;
    let maxWeakAdd = 0;
    for (let i = 0; i < activeTransmuteCount; i++) {
      const eff = work.activeEffects[i];
      const cnt = work.activeEffectCounts[i];
      maxChilledAdd += eff;
      if (cnt >= 2) maxPoisonAdd += eff;
      if (cnt >= 3) maxWeakAdd += eff;
    }
    const crossZero =
      (chilled < 0 && chilled + maxChilledAdd >= 0) ||
      (poisoned < 0 && poisoned + maxPoisonAdd >= 0) ||
      (weakened < 0 && weakened + maxWeakAdd >= 0);

    if ((chilled >= 0 || poisoned >= 0 || weakened >= 0) && !crossZero) {
      let nPos = 0;
      if (chilled >= 0) {
        work.debuffOrder[nPos] = 0;
        work.debuffUptimes[nPos] = chilledUptime;
        nPos++;
      }
      if (poisoned >= 0) {
        work.debuffOrder[nPos] = 1;
        work.debuffUptimes[nPos] = poisonedUptime;
        nPos++;
      }
      if (weakened >= 0) {
        work.debuffOrder[nPos] = 2;
        work.debuffUptimes[nPos] = weakenedUptime;
        nPos++;
      }
      // 按覆盖率降序排序
      for (let i = 0; i < nPos - 1; i++) {
        let bestIdx = i;
        for (let j = i + 1; j < nPos; j++) {
          if (work.debuffUptimes[j] > work.debuffUptimes[bestIdx]) bestIdx = j;
        }
        if (bestIdx !== i) {
          const tmpO = work.debuffOrder[i];
          work.debuffOrder[i] = work.debuffOrder[bestIdx];
          work.debuffOrder[bestIdx] = tmpO;
          const tmpU = work.debuffUptimes[i];
          work.debuffUptimes[i] = work.debuffUptimes[bestIdx];
          work.debuffUptimes[bestIdx] = tmpU;
        }
      }
      for (let i = 0; i < activeTransmuteCount; i++) {
        const cnt = work.activeEffectCounts[i];
        const explicitEff = slots[work.activeSlotIndices[i]].transmuteEffect;
        if (explicitEff !== undefined && explicitEff >= 0 && explicitEff < cnt) {
          work.chosenEffects[i] = explicitEff;
          continue;
        }
        let pick = 0;
        for (let j = 0; j < nPos; j++) {
          if (work.debuffOrder[j] < cnt) {
            pick = work.debuffOrder[j];
            break;
          }
        }
        work.chosenEffects[i] = pick;
      }
    } else {
      let totalCombos = 1;
      for (let i = 0; i < activeTransmuteCount; i++) {
        const cnt = work.activeEffectCounts[i];
        const explicitEff = slots[work.activeSlotIndices[i]].transmuteEffect;
        const isPinned = explicitEff !== undefined && explicitEff >= 0 && explicitEff < cnt;
        totalCombos *= isPinned ? 1 : cnt;
      }
      let bestDebuffScore = -Infinity;
      for (let mask = 0; mask < totalCombos; mask++) {
        let tmp = mask;
        let addC = 0;
        let addP = 0;
        let addW = 0;
        for (let i = 0; i < activeTransmuteCount; i++) {
          const cnt = work.activeEffectCounts[i];
          const explicitEff = slots[work.activeSlotIndices[i]].transmuteEffect;
          let r: number;
          if (explicitEff !== undefined && explicitEff >= 0 && explicitEff < cnt) {
            r = explicitEff;
          } else {
            r = tmp % cnt;
            tmp = (tmp / cnt) | 0;
          }
          work.trialEffects[i] = r;
          const eff = work.activeEffects[i];
          if (r === 0) addC += eff;
          else if (r === 1) addP += eff;
          else addW += eff;
        }
        const score =
          Math.max(0, chilled + addC) * chilledUptime +
          Math.max(0, poisoned + addP) * poisonedUptime +
          Math.max(0, weakened + addW) * weakenedUptime;
        if (score > bestDebuffScore) {
          bestDebuffScore = score;
          for (let i = 0; i < activeTransmuteCount; i++) {
            work.chosenEffects[i] = work.trialEffects[i];
          }
        }
      }
    }

    for (let i = 0; i < activeTransmuteCount; i++) {
      const slotIdx = work.activeSlotIndices[i];
      const eff = work.activeEffects[i];
      const condIdx = work.activeConds[i];
      const chosen = work.chosenEffects[i];
      if (chosen === 0) chilled += eff;
      else if (chosen === 1) poisoned += eff;
      else weakened += eff;
      work.outEffects[slotIdx] = chosen;
      work.outConditions[slotIdx] = condIdx;
      work.transmuteMask |= 1 << slotIdx;
      if (tracer) {
        const sState = slots[slotIdx];
        const xLv =
          sState.e + sState.v >= 8 ? Math.min(13, Math.max(0, sState.x)) : 0;
        tracer.enter('dynamic', { slot: GEAR_SLOT_ORDER[slotIdx], xLv });
        tracer.add(
          chosen === 0 ? 'chilled' : chosen === 1 ? 'poisoned' : 'weakened',
          eff,
          'transmute_eff',
        );
        tracer.leave();
      }
    }
  }

  // 8. 各项特殊乘区收口 (1:1 复刻 mod 692667 L1198-1271)
  if (ssGlovesLaser) {
    ssGlovesLaser *= LASER_MULTIPLIER;
    if (tracer) tracer.scale('ssGlovesLaser', LASER_MULTIPLIER, 'all');
  }
  if (eternalSuitBoost) {
    eternalSuitBoost = calcReviveMultiplier(MATCH_DURATION, rt.revives, eternalSuitBoost);
  }
  if (voidNeckBoost) {
    voidNeckBoost = ((voidNeckBoost + 100) / 100) * (rt.gameMode === 'ee' ? 1.4 : 1);
  }
  if (voidBootsBoost) voidBootsBoost = (voidBootsBoost + 100) / 100;
  if (minEnergyFlux && maxEnergyFlux) {
    chaosBeltBoost = ((maxEnergyFlux - minEnergyFlux) / 2 + minEnergyFlux) / 100;
  }
  if (hpBulletBoost) {
    hpBulletBoost = (hpBulletBoost + (isSSNeck ? 10 : 0) + 100) / 100;
  }
  if (adrenaline && isSSNeck) {
    const adrBonus = adrenaline * 0.2;
    adrenaline *= 1.2;
    if (tracer) {
      tracer.enter('dynamic');
      tracer.add('adrenaline', adrBonus, 'ssNeckAdrenaline');
      tracer.leave();
    }
  }
  if (joeyWeakSpot && isSSNeck) {
    const wsBonus = 5 * WEAKSPOT_EFFICIENCY;
    joeyWeakSpot += wsBonus;
    if (tracer) {
      tracer.enter('dynamic');
      tracer.add('joeyWeakSpot', wsBonus, 'ssNeckWeakspot');
      tracer.leave();
    }
  }

  const rawCritDamage = Math.max(200, critDamage || 200);
  const rawSkillDamage = Math.max(0, skillDamage);
  const rawVulnerability = Math.max(0, vulnerability);
  const rawLaceration = Math.max(0, laceration);
  const rawShieldDamage = Math.max(0, shieldDamage);
  const rawPoisoned = Math.max(0, poisoned);
  const rawWeakened = Math.max(0, weakened);
  const rawChilled = Math.max(0, chilled);

  if (tracer) {
    tracer.enter('clamp');
    if (rawCritDamage !== critDamage) tracer.clamp('critDamage', critDamage, rawCritDamage, 'floor200');
    if (rawSkillDamage !== skillDamage) tracer.clamp('skillDamage', skillDamage, rawSkillDamage, 'floor0');
    if (rawVulnerability !== vulnerability) tracer.clamp('vulnerability', vulnerability, rawVulnerability, 'floor0');
    if (rawLaceration !== laceration) tracer.clamp('laceration', laceration, rawLaceration, 'floor0');
    if (rawShieldDamage !== shieldDamage) tracer.clamp('shieldDamage', shieldDamage, rawShieldDamage, 'floor0');
    if (rawPoisoned !== poisoned) tracer.clamp('poisoned', poisoned, rawPoisoned, 'floor0');
    if (rawWeakened !== weakened) tracer.clamp('weakened', weakened, rawWeakened, 'floor0');
    if (rawChilled !== chilled) tracer.clamp('chilled', chilled, rawChilled, 'floor0');
    const cShieldUptime = clamp01(shieldDamageUptime);
    const cVoidUptime = clamp01(voidNeckBoostUptime);
    if (cShieldUptime !== shieldDamageUptime) tracer.clamp('shieldDamageUptime', shieldDamageUptime, cShieldUptime, 'clamp01');
    if (cVoidUptime !== voidNeckBoostUptime) tracer.clamp('voidNeckBoostUptime', voidNeckBoostUptime, cVoidUptime, 'clamp01');
    const rawPoisonUptime = buf[STAT_INDEX.poisonedUptime];
    const rawWeakUptime = buf[STAT_INDEX.weakenedUptime];
    const rawChillUptime = buf[STAT_INDEX.chilledUptime];
    const rawLacUptime = buf[STAT_INDEX.lacerationUptime];
    const rawFireUptime = buf[STAT_INDEX.divineFireUptime];
    if (poisonedUptime !== rawPoisonUptime) tracer.clamp('poisonedUptime', rawPoisonUptime, poisonedUptime, 'clamp01');
    if (weakenedUptime !== rawWeakUptime) tracer.clamp('weakenedUptime', rawWeakUptime, weakenedUptime, 'clamp01');
    if (chilledUptime !== rawChillUptime) tracer.clamp('chilledUptime', rawChillUptime, chilledUptime, 'clamp01');
    if (lacerationUptime !== rawLacUptime) tracer.clamp('lacerationUptime', rawLacUptime, lacerationUptime, 'clamp01');
    if (divineFireUptime !== rawFireUptime) tracer.clamp('divineFireUptime', rawFireUptime, divineFireUptime, 'clamp01');
    tracer.leave();
  }

  let ssMiscPathScaled = ssMiscPath;
  if (isSSWeapon) {
    ssMiscPathScaled = ((ssMiscPath + 100) / 100) * SS_MISC_PATH_SCALE;
    if (rt.eeOmnipowerTwinLance) ssMiscPathScaled *= 1.5;
  }

  const effCritRate = clamp01(critRate / 100);
  const critMult = (rawCritDamage / 100) * effCritRate + (1 - effCritRate);

  const effLaceration = rawLaceration * lacerationUptime;
  const effDivineFire = Math.max(0, divineFire * divineFireUptime);
  const effPoisoned = rawPoisoned * poisonedUptime;
  const effWeakened = rawWeakened * weakenedUptime;
  const effChilled = rawChilled * chilledUptime;
  const effShieldDamage = rawShieldDamage * clamp01(shieldDamageUptime);
  const effVoidNeck = voidNeckBoost ? voidNeckBoost * clamp01(voidNeckBoostUptime) : 1;

  const totalAtkVal = computeTotalAtkVal(buf, rt);
  const baselineAtkRef = rt.atkBase + rt.atkFinal;
  const atkFactor = isDamageMode
    ? totalAtkVal
    : baselineAtkRef > 0
      ? totalAtkVal / baselineAtkRef
      : 1;

  const damageDealtFloor = rt.gameMode === 'lme2' ? -100 : -Infinity;
  const damageBossFloor = rt.gameMode === 'lme2' ? 0 : -Infinity;

  let result =
    atkFactor *
    critMult *
    (rawSkillDamage / 100 + 1) *
    (rawVulnerability / 100 + 1) *
    (effShieldDamage / 100 + 1) *
    ((effPoisoned + effWeakened + effChilled + exposedDamage) / 100 + 1) *
    (clarity / 100 + 1) *
    (eternalMultiplier / 100 + 1) *
    (glacialBloodline / 100 + 1) *
    ((effLaceration + effDivineFire) / 100 + 1) *
    (joeyWeakSpot / 100 + 1) *
    (ssGlovesLaser / 100 + 1) *
    (flashriftRip / 100 + 1) *
    (taloxaOverload / 100 + 1) *
    (eternalSuitBoost || 1) *
    (effVoidNeck || 1) *
    (rt.gameMode === 'ee' ? 1 : voidGlovesInstakill || 1) *
    (voidBootsBoost || 1) *
    (chaosBeltBoost || 1) *
    (hpBulletBoost || 1) *
    (adrenaline / 100 + 1) *
    (Math.max(damageDealtFloor, damageDealt) / 100 + 1) *
    (bestialForm / 100 + 1) *
    (damageTransmute / 100 + 1) *
    (Math.max(damageBossFloor, damageBoss) / 100 + 1) *
    (xenoResMultiplier / 100 + 1) *
    (matrixDamage / 100 + 1);

  if (rt.gameMode === 'lme1' || rt.gameMode === 'lme') {
    result *= lme1Damage / 100 + 1;
  } else if (rt.gameMode === 'lme2') {
    result *= lme2Damage / 100 + 1;
  }

  // 双绝枪 ssMiscPath 技能权重、科技直伤与非线性被动池 (1:1 复刻 mod 923650 O() + P()：仅在 damage 模式下乘入)
  if (isDamageMode) {
    const techSlice = isSSNeck ? rt.techEvalEvolved : rt.techEvalBase;
    const effCooldownReduction = cooldownReduction || techSlice.cooldownReduction || 1;

    let ssWeaponDmg = isSSWeapon
      ? Math.pow(Math.max(0, ssMiscPathScaled), 0.72) * SIO_BASE_DAMAGE.ssWeapon
      : 0;
    if (isSSWeapon && effCooldownReduction) {
      const ecFn = SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon;
      if (ecFn) ssWeaponDmg *= ecFn(effCooldownReduction) || 1;
    }

    const laserDiv = 0.01 * ssGlovesLaser + 1;
    const totalHarmony =
      (buf[STAT_INDEX.harmonyTaloxa] * SIO_BASE_DAMAGE.Taloxa +
        buf[STAT_INDEX.harmonyJoey] * SIO_BASE_DAMAGE.Joey +
        buf[STAT_INDEX.harmonyMetalia] * SIO_BASE_DAMAGE.Metalia +
        buf[STAT_INDEX.harmonyYang] * SIO_BASE_DAMAGE['Master Yang'] +
        buf[STAT_INDEX.harmonyKing] * SIO_BASE_DAMAGE.King +
        buf[STAT_INDEX.harmonyCommon] * SIO_BASE_DAMAGE.Common) /
      laserDiv;

    const totalCeDamage =
      ssWeaponDmg +
      resonanceMultiplier +
      techSlice.resonanceMultiplier +
      taloxaBeam * SIO_BASE_DAMAGE.taloxaOverload +
      crimsonBat * SIO_BASE_DAMAGE.crimsonBat +
      buf[STAT_INDEX.wolfclaw] * SIO_BASE_DAMAGE.wolfclaw +
      totalHarmony +
      (xenoDamage + elainePetDamage + mountDamage) / laserDiv;

    const invS = 1 / (totalCeDamage || 1);
    let eb = 0;
    let at = 0;
    let hf = 0;
    let ec = 0;
    let normale = 0;
    const hasCd = Boolean(effCooldownReduction);
    const ebOn = rt.ebOn;
    const atOn = rt.atOn;
    const hfOn = rt.hfOn;
    const pools = techSlice.passivePools;
    const ceVals = techSlice.passiveSkillCeValues;
    const skillCount = PASSIVE_AFFECTED_SKILLS.length;

    for (let i = 0; i < skillCount; i++) {
      const e = i === PASSIVE_SS_WEAPON_SKILL_IDX ? ssWeaponDmg : ceVals[i];
      if (!e) continue;
      let prod = 1;
      if (ebOn) {
        const t = pools[PASSIVE_SKILL_POOL_EB[i]];
        eb += e * (t - 1);
        prod *= t;
      }
      if (atOn) {
        const t = pools[PASSIVE_SKILL_POOL_AT[i]];
        at += e * (t - 1);
        prod *= t;
      }
      if (hfOn) {
        const t = pools[PASSIVE_SKILL_POOL_HF[i]];
        hf += e * (t - 1);
        prod *= t;
      }
      if (hasCd) {
        const t = pools[PASSIVE_SKILL_POOL_EC[i]];
        ec += e * (t - 1);
        prod *= t;
      }
      normale += e / prod - e;
    }

    if (ebOn) eb = eb * invS + 1;
    if (atOn) at = at * invS + 1;
    if (hfOn) hf = hf * invS + 1;
    if (hasCd) ec = ec * invS + 1;
    normale = normale * invS + 1;

    result *=
      (totalCeDamage || 1) *
      (normale || 1) *
      (eb || 1) *
      (at || 1) *
      (hf || 1) *
      (ec || 1);
  }

  if (outFinal) {
    outFinal.atkPercent = buf[STAT_INDEX.atkPercent];
    outFinal.critRate = critRate;
    if (glovesCritFlux > 0) outFinal.critRateFlux = glovesCritFlux;
    outFinal.critDamage = rawCritDamage;
    outFinal.skillDamage = rawSkillDamage;
    outFinal.shieldDamage = rawShieldDamage;
    outFinal.shieldDamageUptime = clamp01(shieldDamageUptime);
    outFinal.vulnerability = rawVulnerability;
    outFinal.weakened = rawWeakened;
    outFinal.weakenedUptime = weakenedUptime;
    outFinal.chilled = rawChilled;
    outFinal.chilledUptime = chilledUptime;
    outFinal.poisoned = rawPoisoned;
    outFinal.poisonedUptime = poisonedUptime;
    outFinal.laceration = rawLaceration;
    outFinal.lacerationUptime = lacerationUptime;
    if (divineFire !== 0) {
      outFinal.divineFire = divineFire;
      outFinal.divineFireUptime = divineFireUptime;
    }
    const techSliceForOut = isSSNeck ? rt.techEvalEvolved : rt.techEvalBase;
    const effCdOut = cooldownReduction || techSliceForOut.cooldownReduction || 0;
    if (effCdOut !== 0) outFinal.cooldownReduction = effCdOut;
    outFinal.damageBoss = damageBoss;
    outFinal.clarity = clarity;
    outFinal.eternalMultiplier = eternalMultiplier;
    outFinal.glacialBloodline = glacialBloodline;
    outFinal.ssGlovesLaser = ssGlovesLaser;
    outFinal.voidNeckBoost = buf[STAT_INDEX.voidNeckBoost];
    outFinal.voidNeckBoostUptime = clamp01(voidNeckBoostUptime);
    outFinal.voidGlovesInstakill = voidGlovesInstakill;
    if (eternalSuitBoost && eternalSuitBoost !== 1) outFinal.eternalSuitBoost = eternalSuitBoost;
    if (voidBootsBoost && voidBootsBoost !== 1) outFinal.voidBootsBoost = voidBootsBoost;
    if (chaosBeltBoost && chaosBeltBoost !== 1) outFinal.chaosBeltBoost = chaosBeltBoost;
    outFinal.minEnergyFlux = minEnergyFlux;
    outFinal.maxEnergyFlux = maxEnergyFlux;
    outFinal.ssMiscPath = ssMiscPath;
    outFinal.damageTransmute = damageTransmute;
    if (damageDealt !== 0) {
      outFinal.damageDealt = damageDealt;
    }
    if (matrixDamage !== 0) outFinal.matrixDamage = matrixDamage;
    if (lme1Damage !== 0) outFinal.lme1Damage = lme1Damage;
    if (lme2Damage !== 0) outFinal.lme2Damage = lme2Damage;
    if (adrenaline !== 0) outFinal.adrenaline = adrenaline;
    if (bestialForm !== 0) outFinal.bestialForm = bestialForm;
    if (crimsonBat !== 0) outFinal.crimsonBat = crimsonBat;
    if (buf[STAT_INDEX.wolfclaw] !== 0) outFinal.wolfclaw = buf[STAT_INDEX.wolfclaw];
    if (taloxaOverload !== 0) outFinal.taloxaOverload = taloxaOverload;
    if (taloxaBeam !== 0) outFinal.taloxaBeam = taloxaBeam;
    if (buf[STAT_INDEX.taloxaMaxSync] !== 0) outFinal.taloxaMaxSync = buf[STAT_INDEX.taloxaMaxSync];
    if (buf[STAT_INDEX.taloxaSyncLoss] !== 0) outFinal.taloxaSyncLoss = buf[STAT_INDEX.taloxaSyncLoss];
    if (joeyWeakSpot !== 0) outFinal.joeyWeakSpot = joeyWeakSpot;
    if (flashriftRip !== 0) outFinal.flashriftRip = flashriftRip;
    if (buf[STAT_INDEX.flashriftRipFinal] !== 0) outFinal.flashriftRipFinal = buf[STAT_INDEX.flashriftRipFinal];
    if (exposedDamage !== 0) outFinal.exposedDamage = exposedDamage;
    if (buf[STAT_INDEX.xenoSyncRate] !== 0) outFinal.xenoSyncRate = buf[STAT_INDEX.xenoSyncRate];
    if (xenoResMultiplier !== 0) outFinal.xenoResMultiplier = xenoResMultiplier;
    if (buf[STAT_INDEX.xenoResDamage] !== 0) outFinal.xenoResDamage = buf[STAT_INDEX.xenoResDamage];
    if (xenoDamage !== 0) outFinal.xenoDamage = xenoDamage;
    if (elainePetDamage !== 0) outFinal.elainePetDamage = elainePetDamage;
    if (mountDamage !== 0) outFinal.mountDamage = mountDamage;
    if (resonanceMultiplier !== 0) outFinal.resonanceMultiplier = resonanceMultiplier;
    outFinal.atkFinal = buf[STAT_INDEX.atkFinal];
    outFinal.atkEquip = buf[STAT_INDEX.atkEquip];
    outFinal.atkEquipPercent = buf[STAT_INDEX.atkEquipPercent];
    outFinal.atkHero = buf[STAT_INDEX.atkHero];
    outFinal.atkHeroPercent = buf[STAT_INDEX.atkHeroPercent];
  }

  return result;
}

export interface BoundEvalContext {
  raw: number[];
  ranges?: Array<[number, number]>;
  factors: number[];
  path: number;
  laser: number;
  tail?: (path: number, laser: number, out: number[]) => number;
}

function boundSlopeAboveFloor(range: [number, number], floor: number): number {
  const [lo, hi] = range;
  if (lo >= floor) return 1;
  if (hi <= floor || hi - lo < 1 / 256) return 0;
  return (hi - floor) / (hi - lo);
}

function boundSecantAboveFloor(val: number, range: [number, number], floor: number): number {
  const [lo, hi] = range;
  if (lo >= floor) return val;
  if (hi <= floor) return floor;
  if (hi - lo < 1 / 256) return hi;
  return floor + (val - lo) * boundSlopeAboveFloor(range, floor);
}

/**
 * 1:1 复刻 sio-tools mod 692667 eu() 的认证上界求值模式（两阶段：Pass1 采样 raw 区间；Pass2 输出可加乘区因子与非线性尾部函数）
 * 严格保证对同一 (装备组合 F, 混沌星数区间 [cLo, cHi]) 内任意合法组合均构成数学无损上界。
 */
export function evaluateBufferForBound(
  buf: Float64Array,
  slots: readonly GearSlotState[],
  totalChaosStars: number,
  rt: ResolvedCombatRuntime,
  ws: FastEvalWorkspace,
  bound: BoundEvalContext,
  critLo: number,
  critHi: number,
): void {
  const weapon = slots[0];
  const necklace = slots[1];
  const gloves = slots[2];
  const armor = slots[3];
  const belt = slots[4];
  const boots = slots[5];

  const isSSWeapon = weapon.gearId === 'Twin Lance';
  const isSSNeck = necklace.gearId === 'Judgment Necklace';
  const isSSGloves = gloves.gearId === 'Moonscar Bracer';
  const isSSArmor = armor.gearId === 'Evervoid Armor';
  const isSSBelt = belt.gearId === 'Stardust Sash';
  const isSSBoots = boots.gearId === 'Glacial Warboots';

  const isDamageMode = rt.calcMode === 'damage';

  let critRate = critLo;
  let critDamage = buf[STAT_INDEX.critDamage];
  let skillDamage = buf[STAT_INDEX.skillDamage];
  let vulnerability = buf[STAT_INDEX.vulnerability];
  let shieldDamage = buf[STAT_INDEX.shieldDamage];
  let shieldDamageUptime = buf[STAT_INDEX.shieldDamageUptime];
  let poisoned = buf[STAT_INDEX.poisoned];
  const poisonedUptime = clamp01(buf[STAT_INDEX.poisonedUptime]);
  const metaliaPoisoned = buf[STAT_INDEX.metaliaPoisoned];
  let weakened = buf[STAT_INDEX.weakened];
  const weakenedUptime = clamp01(buf[STAT_INDEX.weakenedUptime]);
  let chilled = buf[STAT_INDEX.chilled];
  const chilledUptime = clamp01(buf[STAT_INDEX.chilledUptime]);
  const metaliaChilled = buf[STAT_INDEX.metaliaChilled];
  const exposedDamage = buf[STAT_INDEX.exposedDamage];
  const clarity = buf[STAT_INDEX.clarity];
  const eternalMultiplier = buf[STAT_INDEX.eternalMultiplier];
  let glacialBloodline = buf[STAT_INDEX.glacialBloodline];
  let laceration = buf[STAT_INDEX.laceration];
  const lacerationUptime = clamp01(buf[STAT_INDEX.lacerationUptime]);
  let divineFire = buf[STAT_INDEX.divineFire];
  const divineFireUptime = clamp01(buf[STAT_INDEX.divineFireUptime]);
  let joeyWeakSpot = buf[STAT_INDEX.joeyWeakSpot];
  const flashriftRip = buf[STAT_INDEX.flashriftRip];
  let ssGlovesLaser = buf[STAT_INDEX.ssGlovesLaser];
  const taloxaOverload = buf[STAT_INDEX.taloxaOverload];
  const taloxaBeam = buf[STAT_INDEX.taloxaBeam];
  const crimsonBat = buf[STAT_INDEX.crimsonBat];
  let eternalSuitBoost = buf[STAT_INDEX.eternalSuitBoost];
  let voidNeckBoost = buf[STAT_INDEX.voidNeckBoost];
  let voidNeckBoostUptime = buf[STAT_INDEX.voidNeckBoostUptime];
  const voidGlovesInstakill = buf[STAT_INDEX.voidGlovesInstakill];
  let voidBootsBoost = buf[STAT_INDEX.voidBootsBoost];
  let chaosBeltBoost = buf[STAT_INDEX.chaosBeltBoost];
  const minEnergyFlux = buf[STAT_INDEX.minEnergyFlux];
  const maxEnergyFlux = buf[STAT_INDEX.maxEnergyFlux];
  let hpBulletBoost = buf[STAT_INDEX.hpBulletBoost];
  const damageDealt = buf[STAT_INDEX.damageDealt];
  const bestialForm = buf[STAT_INDEX.bestialForm];
  let damageTransmute = buf[STAT_INDEX.damageTransmute];
  let damageBoss = buf[STAT_INDEX.damageBoss];
  const xenoResMultiplier =
    buf[STAT_INDEX.xenoResMultiplier] + (isSSNeck ? rt.xenoResMultDeltaEvolved : 0);
  let ssMiscPath = buf[STAT_INDEX.ssMiscPath];
  const resonanceMultiplier = buf[STAT_INDEX.resonanceMultiplier];
  const xenoDamage = buf[STAT_INDEX.xenoDamage];
  const elainePetDamage = buf[STAT_INDEX.elainePetDamage];
  const mountDamage = buf[STAT_INDEX.mountDamage];
  const cooldownReduction = buf[STAT_INDEX.cooldownReduction];
  let adrenaline = buf[STAT_INDEX.adrenaline];
  const lme1Damage = buf[STAT_INDEX.lme1Damage];
  const lme2Damage = buf[STAT_INDEX.lme2Damage];
  const matrixDamage = buf[STAT_INDEX.matrixDamage];

  ws.activeCount = 0;

  const registerBoundTransmute = (slotIdx: number, xLv: number) => {
    const clampedX = clampStar(xLv, 13);
    const eff = Math.max(
      rt.transmuteEffectTable[slotIdx][clampedX],
      rt.transmuteEffectTable[slotIdx + 6][clampedX],
    );
    if (!eff) return;
    const cdVal = Math.max(
      rt.transmuteCdTable[slotIdx][clampedX],
      rt.transmuteCdTable[slotIdx + 6][clampedX],
    );
    if (cdVal > 0) {
      if (clampedX >= 5) damageTransmute += 3 * cdVal;
      if (clampedX >= 13) damageTransmute += cdVal;
      if (slotIdx === 0 && rt.ultimateInfiniteSourceStars >= 8) {
        damageTransmute +=
          2 * cdVal * (rt.upgradedCollectibles.has('Ultimate Infinite Source') ? 1.33 : 1);
      }
      if (slotIdx === 4 && rt.gravitySingularityStars >= 8) {
        damageTransmute +=
          2 * cdVal * (rt.upgradedCollectibles.has('Gravity Singularity') ? 1.33 : 1);
      }
    }
    const n = ws.activeCount++;
    ws.activeEffects[n] = eff;
    ws.activeEffectCounts[n] = clampedX >= 7 ? 3 : clampedX >= 3 ? 2 : 1;
  };

  const ae = isSSArmor ? clampStar(armor.e, 5) : 0;
  const av = isSSArmor ? clampStar(armor.v, 5) : 0;
  const ac = isSSArmor ? clampStar(armor.c, 10) : 0;
  const ax = isSSArmor && ae + av >= 8 ? clampStar(armor.x, 13) : 0;
  const ne = isSSNeck ? clampStar(necklace.e, 5) : 0;
  const nv = isSSNeck ? clampStar(necklace.v, 5) : 0;
  const nc = isSSNeck ? clampStar(necklace.c, 10) : 0;
  const nx = isSSNeck && ne + nv >= 8 ? clampStar(necklace.x, 13) : 0;
  const beltE = isSSBelt ? clampStar(belt.e, 5) : 0;
  const beltV = isSSBelt ? clampStar(belt.v, 5) : 0;
  const beltC = isSSBelt ? clampStar(belt.c, 10) : 0;
  const beltX = isSSBelt && beltE + beltV >= 8 ? clampStar(belt.x, 13) : 0;

  if (necklace.gearId === 'Voidwaker Emblem') {
    const revOffsets = isSSBelt ? rt.reviveOffsetsWithSSBelt : rt.reviveOffsetsNoSSBelt;
    if (!isSSArmor || ae < 3) {
      shieldDamageUptime += revOffsets.voidNeckShieldUptime;
      voidNeckBoostUptime += revOffsets.voidNeckBoostUptime;
    } else {
      voidNeckBoostUptime += 0.5 * revOffsets.voidNeckBoostUptime;
    }
  }

  if (metaliaPoisoned) poisoned += metaliaPoisoned + (isSSNeck ? 15 : 0);
  if (metaliaChilled) chilled += metaliaChilled + (isSSNeck ? 15 : 0);

  const gc = isSSGloves ? clampStar(gloves.c, 10) : 0;
  if (isSSGloves) {
    const ge = clampStar(gloves.e, 5);
    const gv = clampStar(gloves.v, 5);
    const gx = ge + gv >= 8 ? clampStar(gloves.x, 13) : 0;
    if (ge >= 1) {
      const e1Bonus = rt.setFlags.dragonRed3 ? 60 : 30;
      if (critRate >= 100) {
        critDamage += e1Bonus;
      } else {
        const cov = calcGlovesCritCoverage(100 - critRate, gv >= 4, gc >= 6 && gc < 10);
        if (cov > 0) critDamage += e1Bonus * cov;
      }
      if (ge >= 3) {
        const e3Bonus = rt.setFlags.dragonTotal25 ? 60 : 30;
        if (critRate >= 130) {
          skillDamage += e3Bonus;
        } else {
          const cov = calcGlovesCritCoverage(130 - critRate, gv >= 4, gc >= 6 && gc < 10);
          if (cov > 0) skillDamage += e3Bonus * cov;
        }
        if (ge >= 5) {
          if (critRate >= 150) {
            critDamage += 100;
          } else {
            const cov = calcGlovesCritCoverage(150 - critRate, gv >= 4, gc >= 6 && gc < 10);
            if (cov > 0) critDamage += 100 * cov;
          }
        }
      }
    }
    if (gx >= 8 && critRate >= 170) critDamage += 120;
    if (gx > 0) registerBoundTransmute(2, gx);
    if (gv >= 4) critRate += 10;
    if (gc >= 6 && gc < 10) critRate += 20;
  }

  const bc = isSSBoots ? clampStar(boots.c, 10) : 0;
  if (isSSBoots) {
    const be = clampStar(boots.e, 5);
    const bv = clampStar(boots.v, 5);
    const bx = be + bv >= 8 ? clampStar(boots.x, 13) : 0;
    if (bx > 0) registerBoundTransmute(5, bx);
    if (be >= 1 && rt.setFlags.experimentsGold3) shieldDamage += be >= 5 ? 60 : 50;
    const n = 5 + (be >= 5 ? 1 : 0) + (rt.setFlags.experimentsRed3 ? 1 : 0);
    if (bc >= 6) glacialBloodline += n;
    if (bc >= 10) glacialBloodline += 1.1 * n;
    if (bx >= 8) glacialBloodline += 2 * n;
    if (bx >= 9) shieldDamage += 10 * n;
  }

  // 上界模式：项链+战衣联动仅依赖战衣 ae>=5（放松 ne>=5 为恒真，保证跨槽位完全可加）
  if (isSSNeck && isSSArmor && ae >= 5) {
    shieldDamage += 10;
  }

  if (ax > 0) registerBoundTransmute(3, ax);
  if (nx > 0) registerBoundTransmute(1, nx);
  if (beltX > 0) registerBoundTransmute(4, beltX);

  if (isSSWeapon) {
    const we = clampStar(weapon.e, 5);
    const wv = clampStar(weapon.v, 5);
    const wc = clampStar(weapon.c, 10);
    const wx = we + wv >= 8 ? clampStar(weapon.x, 13) : 0;

    if (wc >= 2) {
      if (rt.setFlags.standInGold3) vulnerability += 30;
      if (isDamageMode && rt.setFlags.standInTotal25) {
        ssMiscPath += 40;
        if (wc >= 6) ssMiscPath += 15;
      }
    }
    if (wx >= 8) skillDamage += we >= 5 ? 45 : 30;

    if (totalChaosStars >= 9) {
      skillDamage += we >= 5 ? 75 : 50;
      if (totalChaosStars >= 24) {
        if (isSSNeck) skillDamage += 30;
        if (totalChaosStars >= 39) {
          // 上界模式：CFP 39 始终放行三项 +30（完全常数，不引入跨槽非线性）
          skillDamage += 30;
          shieldDamage += 30;
          critDamage += 30;
          if (totalChaosStars >= 48) {
            // 上界模式：CFP 48 始终放行 +30/+30/+30
            shieldDamage += 30;
            skillDamage += 30;
            poisoned += 30;
            const w10 = wc >= 10;
            if (totalChaosStars >= 51 && w10) {
              damageBoss += 12;
              if (isDamageMode) ssMiscPath += 5;
            }
            if (totalChaosStars >= 54) {
              const count10 =
                (w10 ? 1 : 0) +
                (ac >= 10 ? 1 : 0) +
                (nc >= 10 ? 1 : 0) +
                (beltC >= 10 ? 1 : 0) +
                (gc >= 10 ? 1 : 0) +
                (bc >= 10 ? 1 : 0);
              damageBoss += 4 * count10;
              if (isDamageMode) ssMiscPath += 2 * count10;
            }
          }
        }
      }
    }

    if (wx > 0) registerBoundTransmute(0, wx);

    if (totalChaosStars >= 9) {
      const overloadStep = 60 + 2 * (wv >= 4 ? 80 : 55);
      if (we >= 1) ssMiscPath += wx >= 8 ? (we >= 5 ? 120 : 80) : we >= 5 ? 75 : 50;
      if (totalChaosStars >= 18) {
        ssMiscPath += overloadStep;
        if (totalChaosStars >= 24) {
          if (isSSNeck) ssMiscPath += 36;
          if (totalChaosStars >= 27) {
            ssMiscPath += overloadStep;
            if (totalChaosStars >= 36) {
              ssMiscPath += overloadStep;
              if (totalChaosStars >= 42) {
                // 上界模式：放行暴击门槛
                ssMiscPath += 30;
                if (totalChaosStars >= 45) ssMiscPath += overloadStep;
              }
            }
          }
        }
      }
    }

    if (rt.setFlags.heirloomRed3) skillDamage += we >= 5 ? 30 : 20;
  }

  const atkBasePart =
    rt.atkBase +
    buf[STAT_INDEX.atkEquip] * (buf[STAT_INDEX.atkEquipPercent] / 100 + 1) +
    buf[STAT_INDEX.atkHero] * (buf[STAT_INDEX.atkHeroPercent] / 100 + 1);
  const atkFinalPart = rt.atkFinal + buf[STAT_INDEX.atkFinal];
  const atkPctFactor = buf[STAT_INDEX.atkPercent] / 100 + 1;

  if (!bound.ranges) {
    let pMax = poisoned;
    let wMax = weakened;
    let cMax = chilled;
    for (let i = 0; i < ws.activeCount; i++) {
      const eff = ws.activeEffects[i];
      const cnt = ws.activeEffectCounts[i];
      if (cnt >= 2) pMax += eff;
      if (cnt >= 3) wMax += eff;
      cMax += eff;
    }
    bound.raw = [
      critDamage,
      skillDamage,
      vulnerability,
      shieldDamage,
      poisoned,
      weakened,
      chilled,
      laceration,
      damageBoss,
      shieldDamageUptime,
      atkBasePart,
      atkFinalPart,
      atkPctFactor,
      exposedDamage,
      buf[STAT_INDEX.damageTransmute],
      pMax,
      wMax,
      cMax,
    ];
    return;
  }

  const damageDealtFloor = rt.gameMode === 'lme2' ? -100 : -Infinity;
  const damageBossFloor = rt.gameMode === 'lme2' ? 0 : -Infinity;
  const [
    rCrit,
    rSkill,
    rVuln,
    rShield,
    rPois,
    rWeak,
    rChill,
    rLac,
    rBoss,
    rShieldUp,
    rAtkBase,
    rAtkFinal,
  ] = bound.ranges;

  critRate = critHi;
  critDamage = boundSecantAboveFloor(critDamage, rCrit, 200);
  skillDamage = boundSecantAboveFloor(skillDamage, rSkill, 0);
  vulnerability = boundSecantAboveFloor(vulnerability, rVuln, 0);
  shieldDamage = boundSecantAboveFloor(shieldDamage, rShield, 0);
  poisoned = boundSecantAboveFloor(poisoned, rPois, 0);
  weakened = boundSecantAboveFloor(weakened, rWeak, 0);
  chilled = boundSecantAboveFloor(chilled, rChill, 0);
  laceration = boundSecantAboveFloor(laceration, rLac, 0);
  if (Number.isFinite(damageBossFloor)) {
    damageBoss = boundSecantAboveFloor(damageBoss, rBoss, damageBossFloor);
  }
  shieldDamageUptime = rShieldUp[1];

  let extraDebuffBound = 0;
  for (let i = 0; i < ws.activeCount; i++) {
    const cnt = ws.activeEffectCounts[i];
    const eff = ws.activeEffects[i];
    const bestSlope = Math.max(
      chilledUptime * boundSlopeAboveFloor(rChill, 0),
      cnt >= 2 ? poisonedUptime * boundSlopeAboveFloor(rPois, 0) : 0,
      cnt >= 3 ? weakenedUptime * boundSlopeAboveFloor(rWeak, 0) : 0,
    );
    extraDebuffBound += eff * bestSlope;
  }

  if (ssGlovesLaser) ssGlovesLaser *= LASER_MULTIPLIER;
  if (eternalSuitBoost) {
    eternalSuitBoost = calcReviveMultiplier(MATCH_DURATION, rt.revives, eternalSuitBoost);
  }
  if (voidNeckBoost) {
    voidNeckBoost = ((voidNeckBoost + 100) / 100) * (rt.gameMode === 'ee' ? 1.4 : 1);
  }
  if (voidBootsBoost) voidBootsBoost = (voidBootsBoost + 100) / 100;
  if (minEnergyFlux && maxEnergyFlux) {
    chaosBeltBoost = ((maxEnergyFlux - minEnergyFlux) / 2 + minEnergyFlux) / 100;
  }
  if (hpBulletBoost) hpBulletBoost = (hpBulletBoost + (isSSNeck ? 10 : 0) + 100) / 100;
  if (adrenaline && isSSNeck) adrenaline *= 1.2;
  if (joeyWeakSpot && isSSNeck) joeyWeakSpot += 5 * WEAKSPOT_EFFICIENCY;

  const rawCritDamage = Math.max(200, critDamage || 200);
  const rawSkillDamage = Math.max(0, skillDamage);
  const rawVulnerability = Math.max(0, vulnerability);
  const rawLaceration = Math.max(0, laceration);
  const rawShieldDamage = Math.max(0, shieldDamage);
  const rawPoisoned = Math.max(0, poisoned);
  const rawWeakened = Math.max(0, weakened);
  const rawChilled = Math.max(0, chilled);

  const effCritRate = clamp01(critRate / 100);
  const critMult = (rawCritDamage / 100) * effCritRate + (1 - effCritRate);
  const effLaceration = rawLaceration * lacerationUptime;
  const effDivineFire = Math.max(0, divineFire * divineFireUptime);
  const effPoisoned = rawPoisoned * poisonedUptime;
  const effWeakened = rawWeakened * weakenedUptime;
  const effChilled = rawChilled * chilledUptime;
  const effShieldDamage = rawShieldDamage * clamp01(shieldDamageUptime);
  const effVoidNeck = voidNeckBoost ? voidNeckBoost * clamp01(voidNeckBoostUptime) : 1;

  const baselineAtkRef = rt.atkBase + rt.atkFinal;
  const atkFactor0 = isDamageMode
    ? atkBasePart
    : baselineAtkRef > 0
      ? atkBasePart / baselineAtkRef
      : 1;
  const atkFactor1 = atkPctFactor + (atkFinalPart + Math.max(0, -rAtkFinal[0])) / rAtkBase[0];

  const factors: number[] = [
    atkFactor0,
    atkFactor1,
    critMult,
    rawSkillDamage / 100 + 1,
    rawVulnerability / 100 + 1,
    effShieldDamage / 100 + 1,
    (effPoisoned + effWeakened + effChilled + exposedDamage + extraDebuffBound) / 100 + 1,
    clarity / 100 + 1,
    eternalMultiplier / 100 + 1,
    glacialBloodline / 100 + 1,
    (effLaceration + effDivineFire) / 100 + 1,
    joeyWeakSpot / 100 + 1,
    flashriftRip / 100 + 1,
    taloxaOverload / 100 + 1,
    eternalSuitBoost || 1,
    effVoidNeck || 1,
    rt.gameMode === 'ee' ? 1 : voidGlovesInstakill || 1,
    voidBootsBoost || 1,
    chaosBeltBoost || 1,
    hpBulletBoost || 1,
    adrenaline / 100 + 1,
    Math.max(damageDealtFloor, damageDealt) / 100 + 1,
    bestialForm / 100 + 1,
    damageTransmute / 100 + 1,
    Math.max(damageBossFloor, damageBoss) / 100 + 1,
    xenoResMultiplier / 100 + 1,
    matrixDamage / 100 + 1,
  ];
  if (!isDamageMode) {
    factors.push(ssGlovesLaser / 100 + 1);
  }
  if (rt.gameMode === 'lme1' || rt.gameMode === 'lme') {
    factors.push(lme1Damage / 100 + 1);
  } else if (rt.gameMode === 'lme2') {
    factors.push(lme2Damage / 100 + 1);
  }

  bound.factors = factors;
  bound.path = ssMiscPath;
  bound.laser = ssGlovesLaser;

  if (isDamageMode && !bound.tail) {
    const techSlice = isSSNeck ? rt.techEvalEvolved : rt.techEvalBase;
    const effCooldownReduction = cooldownReduction || techSlice.cooldownReduction || 1;
    const ecFn = SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon;
    const ecScale = isSSWeapon && effCooldownReduction && ecFn ? ecFn(effCooldownReduction) || 1 : 1;
    const harmonyNum =
      buf[STAT_INDEX.harmonyTaloxa] * SIO_BASE_DAMAGE.Taloxa +
      buf[STAT_INDEX.harmonyJoey] * SIO_BASE_DAMAGE.Joey +
      buf[STAT_INDEX.harmonyMetalia] * SIO_BASE_DAMAGE.Metalia +
      buf[STAT_INDEX.harmonyYang] * SIO_BASE_DAMAGE['Master Yang'] +
      buf[STAT_INDEX.harmonyKing] * SIO_BASE_DAMAGE.King +
      buf[STAT_INDEX.harmonyCommon] * SIO_BASE_DAMAGE.Common;
    const laserDivNum = harmonyNum + xenoDamage + elainePetDamage + mountDamage;
    const fixedCe =
      resonanceMultiplier +
      techSlice.resonanceMultiplier +
      taloxaBeam * SIO_BASE_DAMAGE.taloxaOverload +
      crimsonBat * SIO_BASE_DAMAGE.crimsonBat +
      buf[STAT_INDEX.wolfclaw] * SIO_BASE_DAMAGE.wolfclaw;
    const hasCd = Boolean(effCooldownReduction);
    const ebOn = rt.ebOn;
    const atOn = rt.atOn;
    const hfOn = rt.hfOn;
    const pools = techSlice.passivePools;
    const ceVals = techSlice.passiveSkillCeValues;
    const skillCount = PASSIVE_AFFECTED_SKILLS.length;

    let baseEb = 0;
    let baseAt = 0;
    let baseHf = 0;
    let baseEc = 0;
    let baseNormale = 0;
    for (let i = 0; i < skillCount; i++) {
      if (i === PASSIVE_SS_WEAPON_SKILL_IDX) continue;
      const eVal = ceVals[i];
      if (!eVal) continue;
      let prod = 1;
      if (ebOn) {
        const t = pools[PASSIVE_SKILL_POOL_EB[i]];
        baseEb += eVal * (t - 1);
        prod *= t;
      }
      if (atOn) {
        const t = pools[PASSIVE_SKILL_POOL_AT[i]];
        baseAt += eVal * (t - 1);
        prod *= t;
      }
      if (hfOn) {
        const t = pools[PASSIVE_SKILL_POOL_HF[i]];
        baseHf += eVal * (t - 1);
        prod *= t;
      }
      if (hasCd) {
        const t = pools[PASSIVE_SKILL_POOL_EC[i]];
        baseEc += eVal * (t - 1);
        prod *= t;
      }
      baseNormale += eVal / prod - eVal;
    }

    const ssEbPool = ebOn ? pools[PASSIVE_SKILL_POOL_EB[PASSIVE_SS_WEAPON_SKILL_IDX]] : 1;
    const ssAtPool = atOn ? pools[PASSIVE_SKILL_POOL_AT[PASSIVE_SS_WEAPON_SKILL_IDX]] : 1;
    const ssHfPool = hfOn ? pools[PASSIVE_SKILL_POOL_HF[PASSIVE_SS_WEAPON_SKILL_IDX]] : 1;
    const ssEcPool = hasCd ? pools[PASSIVE_SKILL_POOL_EC[PASSIVE_SS_WEAPON_SKILL_IDX]] : 1;
    const ssProd = ssEbPool * ssAtPool * ssHfPool * ssEcPool;

    bound.tail = (pathVal: number, laserVal: number, out: number[]) => {
      let scaled = pathVal;
      if (isSSWeapon) {
        scaled = ((pathVal + 100) / 100) * SS_MISC_PATH_SCALE;
        if (rt.eeOmnipowerTwinLance) scaled *= 1.5;
      }
      const ssWeaponDmg = isSSWeapon
        ? Math.pow(Math.max(0, scaled), 0.72) * SIO_BASE_DAMAGE.ssWeapon * ecScale
        : 0;
      const totalCe = ssWeaponDmg + fixedCe + laserDivNum / (0.01 * laserVal + 1) || 1;
      const invS = 1 / totalCe;
      const eb = ebOn ? (baseEb + ssWeaponDmg * (ssEbPool - 1)) * invS + 1 : 1;
      const at = atOn ? (baseAt + ssWeaponDmg * (ssAtPool - 1)) * invS + 1 : 1;
      const hf = hfOn ? (baseHf + ssWeaponDmg * (ssHfPool - 1)) * invS + 1 : 1;
      const ec = hasCd ? (baseEc + ssWeaponDmg * (ssEcPool - 1)) * invS + 1 : 1;
      const normale = (baseNormale + ssWeaponDmg / ssProd - ssWeaponDmg) * invS + 1;
      out.push(laserVal / 100 + 1, totalCe, normale || 1, eb || 1, at || 1, hf || 1, ec || 1);
      return (laserVal / 100 + 1) * totalCe * (normale || 1) * (eb || 1) * (at || 1) * (hf || 1) * (ec || 1);
    };
  }
}

/**
 * 兼容导出：直接对 Float64Array 调用核心评估（供单测与外部调用）
 */
export function evaluateBufferMultiplier(
  buf: Float64Array,
  slots: readonly GearSlotState[],
  totalChaosStars: number,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT
): number {
  const rt = resolveCombatRuntime(ctx);
  // 拷贝一份并注入 baseStaticStats，避免污染外部传入的 buf
  const copy = new Float64Array(buf);
  for (const [k, v] of Object.entries(rt.baseStaticStats)) {
    if (v) copy[STAT_INDEX[k as StatKey]] += v;
  }
  return evaluateBufferExact(copy, slots, totalChaosStars, rt);
}

/**
 * 单源真值：计算当前 6 件配装的全局混沌融合总星数（包含穿戴 S 装时同部位背包 SS 的 stashChaos）。
 * 严禁在引擎外手写重复的混沌星数求和逻辑。
 */
export function calcTotalChaosStars(loadout: LoadoutMap): number {
  let total = 0;
  for (const slot of GEAR_SLOT_ORDER) {
    const s = loadout[slot];
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS' || s.stashChaos) {
      total += Math.min(10, Math.max(0, Math.floor(s.c || 0)));
    }
  }
  return total;
}

/**
 * 完整评估一套 6 部位配装，返回详细拆解指标与神炼最优分配 (供 UI 对比面板展示)
 */
export function evaluateLoadout(
  loadout: LoadoutMap,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  tracer?: StatTracer,
): EvaluationBreakdown {
  const rt = resolveCombatRuntime(ctx, tracer);
  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  const buf = createStatBuffer();

  for (const [k, v] of Object.entries(rt.baseStaticStats)) {
    if (v) buf[STAT_INDEX[k as StatKey]] += v;
  }

  const totalChaosStars = calcTotalChaosStars(loadout);
  const totalCores = {
    cores: 0,
    eCores: 0,
    vCores: 0,
    cCores: 0,
    transmuteCores: 0,
  };

  for (const s of slots) {
    const cost = calcSlotCoreCost(s);
    totalCores.cores += cost.cores;
    totalCores.eCores += cost.eCores;
    totalCores.vCores += cost.vCores;
    totalCores.cCores += cost.cCores;
    totalCores.transmuteCores += cost.transmuteCores;

    const staticMap = computeSlotStaticStats(s, ctx, rt, tracer);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) {
        buf[STAT_INDEX[k as StatKey]] += v;
      }
    }
  }

  // 叠加双绝枪 CFP 静态里程碑（仅静态项，动态项由 evaluateBufferExact 唯一计算）
  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    if (tracer) {
      tracer.enter('gear', { slot: 'Weapon', gearId: weaponGear.id });
      traceGearThresholds(tracer, 'cfp', weaponGear.af.cfp, totalChaosStars);
      tracer.leave();
    }
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) {
        buf[STAT_INDEX[k as StatKey]] += v;
      }
    }
  }

  const ws = createFastEvalWorkspace();
  const finalStats: Partial<Record<StatKey, number>> = {};
  const multiplier = evaluateBufferExact(buf, slots, totalChaosStars, rt, ws, finalStats, tracer);

  const transmuteAssignments: Partial<Record<GearSlotType, SlotTransmuteAssignment>> = {};
  for (let i = 0; i < GEAR_SLOT_ORDER.length; i++) {
    if (ws.transmuteMask & (1 << i)) {
      transmuteAssignments[GEAR_SLOT_ORDER[i]] = {
        effectIndex: ws.outEffects[i],
        conditionIndex: ws.outConditions[i],
      };
    }
  }

  const effCR = clamp01((finalStats.critRate ?? 0) / 100);
  const totalAtkVal = computeTotalAtkVal(buf, rt);
  const baseAtkRef = rt.atkBase + rt.atkFinal;
  const ssScaled =
    loadout.Weapon.gearId === 'Twin Lance'
      ? (((finalStats.ssMiscPath ?? 0) + 100) / 100) * SS_MISC_PATH_SCALE
      : SS_MISC_PATH_SCALE;

  return {
    multiplier,
    calcMode: rt.calcMode,
    totalAtk: totalAtkVal,
    totalChaosStars,
    totalCores,
    transmuteAssignments,
    multipliers: {
      atk: baseAtkRef > 0 ? totalAtkVal / baseAtkRef : 1,
      crit: (Math.max(200, finalStats.critDamage ?? 200) / 100) * effCR + (1 - effCR),
      skill: 1 + Math.max(0, finalStats.skillDamage ?? 0) / 100,
      shield:
        1 +
        (Math.max(0, finalStats.shieldDamage ?? 0) * (finalStats.shieldDamageUptime ?? 1)) / 100,
      vulnerability: 1 + Math.max(0, finalStats.vulnerability ?? 0) / 100,
      debuff:
        (1 +
          (Math.max(0, finalStats.weakened ?? 0) * (finalStats.weakenedUptime ?? 0) +
            Math.max(0, finalStats.chilled ?? 0) * (finalStats.chilledUptime ?? 0) +
            Math.max(0, finalStats.poisoned ?? 0) * (finalStats.poisonedUptime ?? 0)) /
          100) *
        (1 +
          (Math.max(0, finalStats.laceration ?? 0) * (finalStats.lacerationUptime ?? 0)) / 100),
      clarity: 1 + Math.max(0, finalStats.clarity ?? 0) / 100,
      belt:
        loadout.Belt.gearId === 'Stardust Sash'
          ? 1 + Math.max(0, finalStats.eternalMultiplier ?? 0) / 100
          : ((finalStats.minEnergyFlux ?? 100) + (finalStats.maxEnergyFlux ?? 100)) / 200,
      boots: 1 + Math.max(0, finalStats.glacialBloodline ?? 0) / 100,
      boss: 1 + Math.max(0, finalStats.damageBoss ?? 0) / 100,
      specialS:
        (loadout.Necklace.gearId === 'Voidwaker Emblem'
          ? (1 + (finalStats.voidNeckBoost ?? 0) / 100) * (finalStats.voidNeckBoostUptime ?? 1)
          : 1) *
        (loadout.Gloves.gearId === 'Voidwaker Handguards' && rt.gameMode !== 'ee'
          ? finalStats.voidGlovesInstakill || 1
          : 1),
      transmute: 1 + Math.max(0, finalStats.damageTransmute ?? 0) / 100,
      ssWeaponPath: rt.calcMode === 'damage' ? Math.pow(ssScaled / SS_MISC_PATH_SCALE, 0.72) : 1,
    },
    finalStats,
  };
}

export type DamageShareGroupKey =
  | 'weapon'
  | 'taloxaOverload'
  | 'crimsonBat'
  | 'wolfclaw'
  | 'tech'
  | 'harmony'
  | 'xenoPet'
  | 'elainePet'
  | 'mount';

export interface RawDamageShareItem {
  key: string;
  label: string;
  roleTag: string;
  groupKey: DamageShareGroupKey;
  /** 1:1 sio 进度条展示宽度百分比（含 min 1.3%） */
  barWidthPercent: number;
  /** 黄色基础段宽度百分比 */
  baseBarPercent: number;
  /** 绿色激光效率增益段宽度百分比 */
  boostBarPercent: number;
  /** 真实占比百分比（如 11.4 / 57 / 0.4 / 0） */
  totalPercent: number;
  /** 是否受到 SS 手套激光效率增益 */
  isLaserBoosted: boolean;
  /** crimsonBat / wolfclaw 在 sio 中以灰调显示且不计入 100% 分母 */
  desaturated: boolean;
  /** 供 elainePet 读取真实助战宠 ID */
  assistPetId?: string;
}

export interface RawDamageShareGroup {
  groupKey: DamageShareGroupKey;
  items: RawDamageShareItem[];
}

/**
 * 1:1 复刻 sio-tools mod 167117 + mod 845100 + mod 320755/L：
 * 按 9 大分组（双绝枪 / 塔洛莎过载 / 深红蝙蝠 / 狼爪 / 局内科技 / 同调特工 / 出战异宠 / 伊狑助战宠 / 载具）
 * 严格联动真实上阵阵容输出伤害占比与黄绿双段进度条。
 */
export function evaluateDamageShares(
  loadout: LoadoutMap,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT
): RawDamageShareGroup[] {
  const rt = resolveCombatRuntime(ctx);
  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  const buf = createStatBuffer();

  for (const [k, v] of Object.entries(rt.baseStaticStats)) {
    if (v) buf[STAT_INDEX[k as StatKey]] += v;
  }

  const totalChaosStars = calcTotalChaosStars(loadout);
  for (const s of slots) {
    const staticMap = computeSlotStaticStats(s, ctx, rt);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) buf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) buf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  const finalStats: FinalStatsSnapshot = {};
  evaluateBufferExact(buf, slots, totalChaosStars, rt, undefined, finalStats);

  const isSSWeapon = loadout.Weapon.gearId === 'Twin Lance';
  const isSSNeck = loadout.Necklace.gearId === 'Judgment Necklace';
  const techSlice = isSSNeck ? rt.techEvalEvolved : rt.techEvalBase;
  const cooldownReduction = buf[STAT_INDEX.cooldownReduction];
  const effCooldownReduction = cooldownReduction || techSlice.cooldownReduction || 1;
  const ssGlovesLaser = finalStats.ssGlovesLaser ?? 0;
  const laserDiv = 0.01 * ssGlovesLaser + 1;

  let ssMiscPathScaled = finalStats.ssMiscPath ?? 0;
  if (isSSWeapon) {
    ssMiscPathScaled = ((ssMiscPathScaled + 100) / 100) * SS_MISC_PATH_SCALE;
    if (rt.eeOmnipowerTwinLance) ssMiscPathScaled *= 1.5;
  }

  let ssWeaponDmg = isSSWeapon
    ? Math.pow(Math.max(0, ssMiscPathScaled), 0.72) * SIO_BASE_DAMAGE.ssWeapon
    : 0;
  if (isSSWeapon && effCooldownReduction) {
    const ecFn = SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon;
    if (ecFn) ssWeaponDmg *= ecFn(effCooldownReduction) || 1;
  }

  const resonanceMult = buf[STAT_INDEX.resonanceMultiplier];
  const taloxaOverloadCe = buf[STAT_INDEX.taloxaBeam] * SIO_BASE_DAMAGE.taloxaOverload;
  const crimsonBatCe = buf[STAT_INDEX.crimsonBat] * SIO_BASE_DAMAGE.crimsonBat;
  const wolfclawCe = buf[STAT_INDEX.wolfclaw] * SIO_BASE_DAMAGE.wolfclaw;
  const harmonyCeMap: Record<string, number> = {
    Taloxa: (buf[STAT_INDEX.harmonyTaloxa] * SIO_BASE_DAMAGE.Taloxa) / laserDiv,
    Joey: (buf[STAT_INDEX.harmonyJoey] * SIO_BASE_DAMAGE.Joey) / laserDiv,
    Metalia: (buf[STAT_INDEX.harmonyMetalia] * SIO_BASE_DAMAGE.Metalia) / laserDiv,
    'Master Yang': (buf[STAT_INDEX.harmonyYang] * SIO_BASE_DAMAGE['Master Yang']) / laserDiv,
    King: (buf[STAT_INDEX.harmonyKing] * SIO_BASE_DAMAGE.King) / laserDiv,
    Common: (buf[STAT_INDEX.harmonyCommon] * SIO_BASE_DAMAGE.Common) / laserDiv,
  };
  const totalHarmony =
    harmonyCeMap.Taloxa +
    harmonyCeMap.Joey +
    harmonyCeMap.Metalia +
    harmonyCeMap['Master Yang'] +
    harmonyCeMap.King +
    harmonyCeMap.Common;

  const xenoCe = buf[STAT_INDEX.xenoDamage] / laserDiv;
  const elaineCe = buf[STAT_INDEX.elainePetDamage] / laserDiv;
  const mountCe = buf[STAT_INDEX.mountDamage] / laserDiv;

  const totalCeDamage =
    ssWeaponDmg +
    resonanceMult +
    techSlice.resonanceMultiplier +
    taloxaOverloadCe +
    crimsonBatCe +
    wolfclawCe +
    totalHarmony +
    xenoCe +
    elaineCe +
    mountCe;

  const denom = totalCeDamage - crimsonBatCe - wolfclawCe;
  if (denom <= 0) return [];

  const profile = ctx.accountProfile;
  const mainHero = profile?.meta.mainHero ?? '';
  const synergyEnabled = Boolean(profile?.meta.synergy);
  const harmonyL = profile?.meta.harmonyL;
  const harmonyR = profile?.meta.harmonyR;
  const activePetId = profile?.xenoPets?.active?.petId;
  const assistPetId = profile?.xenoPets?.assists?.[0]?.petId;
  const activeMountId = profile?.mountsConfig?.activeMountId;

  const makeItem = (params: {
    key: string;
    label: string;
    roleTag: string;
    groupKey: DamageShareGroupKey;
    ce: number;
    assistPetId?: string;
  }): RawDamageShareItem | null => {
    if (!params.ce || params.ce <= 0) return null;
    const ratio = params.ce / denom;
    const totalPercent = Number((ratio * 100).toFixed(1));
    const barWidthPercent = Math.max(1.3, totalPercent);
    const isHeroPetOrMount =
      params.groupKey === 'harmony' ||
      params.groupKey === 'xenoPet' ||
      params.groupKey === 'elainePet' ||
      params.groupKey === 'mount';
    const isLaserBoosted = ssGlovesLaser > 0 && !isHeroPetOrMount;
    const baseBarPercent = isLaserBoosted
      ? barWidthPercent / (1 + ssGlovesLaser / 100)
      : barWidthPercent;
    const boostBarPercent = isLaserBoosted
      ? Math.max(0, barWidthPercent - baseBarPercent)
      : 0;
    return {
      key: params.key,
      label: params.label,
      roleTag: params.roleTag,
      groupKey: params.groupKey,
      barWidthPercent,
      baseBarPercent,
      boostBarPercent,
      totalPercent,
      isLaserBoosted,
      desaturated: params.groupKey === 'crimsonBat' || params.groupKey === 'wolfclaw',
      assistPetId: params.assistPetId,
    };
  };

  const groups: RawDamageShareGroup[] = [];
  const pushGroup = (groupKey: DamageShareGroupKey, items: Array<RawDamageShareItem | null>) => {
    const valid = items.filter((x): x is RawDamageShareItem => x !== null);
    if (valid.length > 0) {
      groups.push({ groupKey, items: valid });
    }
  };

  // 1. 主武器：双绝枪
  if (isSSWeapon) {
    pushGroup('weapon', [
      makeItem({
        key: 'ssWeapon',
        label: '双绝枪',
        roleTag: '主武器',
        groupKey: 'weapon',
        ce: ssWeaponDmg,
      }),
    ]);
  }

  // 2. 主战特工专属技能：塔洛莎射线 / 维纳托深红蝙蝠 / 伊狑狼爪
  if (mainHero === 'Taloxa') {
    pushGroup('taloxaOverload', [
      makeItem({
        key: 'taloxaOverload',
        label: '塔洛莎 · 射线过载',
        roleTag: '主战特工',
        groupKey: 'taloxaOverload',
        ce: taloxaOverloadCe,
      }),
    ]);
  }
  if (mainHero === 'Venato') {
    pushGroup('crimsonBat', [
      makeItem({
        key: 'crimsonBat',
        label: '维纳托 · 深红蝙蝠',
        roleTag: '主战特工（独立系数）',
        groupKey: 'crimsonBat',
        ce: crimsonBatCe,
      }),
    ]);
  }
  if (mainHero === 'Elaine') {
    pushGroup('wolfclaw', [
      makeItem({
        key: 'wolfclaw',
        label: '伊狑 · 狼爪',
        roleTag: '主战特工（独立系数）',
        groupKey: 'wolfclaw',
        ce: wolfclawCe,
      }),
    ]);
  }

  // 3. 局内激活科技技能
  const techItems: Array<RawDamageShareItem | null> = [];
  for (const [mode, dmg] of Object.entries(techSlice.techCeDamage)) {
    if (!dmg || dmg <= 0) continue;
    techItems.push(
      makeItem({
        key: mode,
        label: mode,
        roleTag: '科技技能',
        groupKey: 'tech',
        ce: dmg,
      })
    );
  }
  pushGroup('tech', techItems);

  // 4. 同调协同特工（严格只取实际配置的 [harmonyL, harmonyR]）
  if (synergyEnabled) {
    const harmonyOrder: string[] = [];
    if (harmonyL && harmonyL in harmonyCeMap) harmonyOrder.push(harmonyL);
    if (harmonyR && harmonyR in harmonyCeMap && !harmonyOrder.includes(harmonyR)) {
      harmonyOrder.push(harmonyR);
    }
    const HERO_ZH: Record<string, string> = {
      Taloxa: '塔洛莎',
      Joey: '乔伊',
      Metalia: '梅塔莉亚',
      'Master Yang': '杨大师',
      King: '金',
      Common: '特工',
    };
    pushGroup(
      'harmony',
      harmonyOrder.map((hId) =>
        makeItem({
          key: hId,
          label: `${HERO_ZH[hId] ?? hId}（同调）`,
          roleTag: '同调协同',
          groupKey: 'harmony',
          ce: harmonyCeMap[hId] ?? 0,
        })
      )
    );
  }

  // 5. 出战异宠
  if (activePetId && (activePetId as string) !== 'None') {
    pushGroup('xenoPet', [
      makeItem({
        key: 'xenoPet',
        label: activePetId,
        roleTag: '出战异宠',
        groupKey: 'xenoPet',
        ce: xenoCe,
      }),
    ]);
  }

  // 6. 伊狑觉醒助战宠（elainePet）
  if (
    elaineCe > 0 &&
    assistPetId &&
    (assistPetId as string) !== 'None' &&
    assistPetId !== activePetId
  ) {
    pushGroup('elainePet', [
      makeItem({
        key: 'elainePet',
        label: assistPetId,
        roleTag: '伊狑助战宠',
        groupKey: 'elainePet',
        ce: elaineCe,
        assistPetId,
      }),
    ]);
  }

  // 7. 出战载具
  if (activeMountId && (activeMountId as string) !== 'None') {
    pushGroup('mount', [
      makeItem({
        key: 'mount',
        label: activeMountId,
        roleTag: '出战载具',
        groupKey: 'mount',
        ce: mountCe,
      }),
    ]);
  }

  return groups;
}

/**
 * 批量计算切换指定主动/被动技能后的边际伤害变化百分比（保留 2 位小数，1:1 复刻 mod 221514）
 */
export function evaluateSkillMarginalDeltas(
  loadout: LoadoutMap,
  ctx: CombatContext,
  skillKeys: readonly string[]
): Record<string, number> {
  const baseMult = evaluateLoadout(loadout, ctx).multiplier;
  const out: Record<string, number> = {};
  if (skillKeys.length === 0) return out;

  const baseProfile = ctx.accountProfile;
  const baseProfileSkills = baseProfile?.skills ?? {};
  const baseActiveList = ctx.activeSkills;

  for (let i = 0; i < skillKeys.length; i++) {
    const key = skillKeys[i];
    const curEnabled = Boolean(
      key in baseProfileSkills ? baseProfileSkills[key] : baseActiveList?.includes(key)
    );
    const nextEnabled = !curEnabled;

    const nextSkills = { ...baseProfileSkills, [key]: nextEnabled };
    const nextActiveSkills = baseActiveList
      ? nextEnabled
        ? baseActiveList.includes(key)
          ? baseActiveList
          : [...baseActiveList, key]
        : baseActiveList.filter((s) => s !== key)
      : undefined;

    const nextProfile: AccountProfile = baseProfile
      ? { ...baseProfile, skills: nextSkills }
      : createEmptyAccountProfile({
        meta: {
          gameMode: ctx.gameMode,
          atkBase: ctx.atkBase ?? 120000,
          atkFinal: ctx.atkFinal ?? 10000,
          maxGear: ctx.equipLevel,
        },
        settings: {
          calcMode: ctx.calcMode ?? 'multiplier',
          revives: [...(ctx.revives ?? [0, 0, 0])],
        },
        skills: nextSkills,
      });

    const toggledCtx: CombatContext = {
      ...ctx,
      ...(nextActiveSkills !== undefined ? { activeSkills: nextActiveSkills } : {}),
      accountProfile: nextProfile,
    };
    const toggledMult = evaluateLoadout(loadout, toggledCtx).multiplier;
    const rawPct = baseMult > 0 ? ((toggledMult - baseMult) / baseMult) * 100 : 0;
    const rounded = Number.isFinite(rawPct) ? Number(rawPct.toFixed(2)) : 0;
    out[key] = rounded === 0 ? 0 : rounded;
  }

  return out;
}

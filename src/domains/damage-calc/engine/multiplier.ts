/**
 * 《弹壳特攻队》伤害与装备核心优化器 - 综合倍率计算内核 (1:1 复刻模块 94217, 67727 & 88426)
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
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import { mergeStatMaps, sumThresholdStats } from './stat-vector';

export interface GearSlotState {
  slot: GearSlotType;
  gearId: WhitelistedGearId;
  /** 永恒神铸等级 0~5 (仅SS有效) */
  e: number;
  /** 破坏神铸等级 0~5 (仅SS有效) */
  v: number;
  /** 混乱融合等级 0~10 (仅SS有效) */
  c: number;
  /** 异星神炼等级 0~13 (仅SS且 e+v>=8 有效) */
  x: number;
  /** S级装备神铸等级 0~3 (仅S有效) */
  baseAf: number;
  /** 异星神炼所选效果索引 0~2 (0:攻击与增伤, 1:易伤, 2:异常增伤) */
  transmuteEffect?: number;
  /** 异星神炼所选触发条件索引 (0 表示未启用触发条件，>=1 表示已选中对应阶段条件) */
  transmuteCondition?: number;
}

export type LoadoutMap = Record<GearSlotType, GearSlotState>;

export interface CombatContext {
  /** 除装备外的基础攻击力 (默认 120000) */
  atkBase?: number;
  /** 除装备外的最终攻击力 (默认 10000) */
  atkFinal?: number;
  /** 除装备外的基础暴击率 (%)，默认 85 */
  baseCritRate: number;
  /** 除装备外的基础暴击伤害 (%)，默认 260 */
  baseCritDamage: number;
  /** 除装备外的基础技能伤害 (%)，默认 140 */
  baseSkillDamage: number;
  /** 除装备外的基础护盾增伤 (%)，默认 70 */
  baseShieldDamage: number;
  /** 除装备外的基础易伤 (%)，默认 45 */
  baseVulnerability: number;
  /** 装备等级，默认 230 */
  equipLevel: number;
  /** 至宝收藏品【终极无限源】星级 (0~10，默认 5；8星解锁神炼层数额外增伤) */
  ultimateInfiniteSourceStars: number;
  /** 至宝收藏品【失重奇点】星级 (0~10，默认 5；8星解锁神炼层数额外增伤) */
  gravitySingularityStars: number;
  /** 核心红色收藏品套装是否已达成红3星 (神龙/实验/传家宝)，默认 true */
  redCollectibleSetsActive: boolean;
  /** 战斗场景：'lme' (远征/矿洞) | 'ee' (回响)，默认 'lme' */
  gameMode: 'lme' | 'ee';
}

export const DEFAULT_COMBAT_CONTEXT: CombatContext = {
  atkBase: 120000,
  atkFinal: 10000,
  baseCritRate: 85,
  baseCritDamage: 260,
  baseSkillDamage: 140,
  baseShieldDamage: 70,
  baseVulnerability: 45,
  equipLevel: 230,
  ultimateInfiniteSourceStars: 5,
  gravitySingularityStars: 5,
  redCollectibleSetsActive: true,
  gameMode: 'lme',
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

function clamp01(val: number): number {
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

/**
 * 复刻模块 94217 中的 el(deficit, hasV4, hasC6) 月殇护手动态暴击率覆盖率函数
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
 * 计算单件装备在指定星级下的静态属性包 (不含跨部位联动)
 */
export function computeSlotStaticStats(
  state: GearSlotState,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT
): StatMap {
  const gear = WHITELISTED_GEARS[state.gearId];
  if (!gear) return {};

  const pieces: StatMap[] = [gear.baseStats];

  if (gear.rarity === 'SS') {
    const eLv = Math.min(5, Math.max(0, state.e));
    const vLv = Math.min(5, Math.max(0, state.v));
    const cLv = Math.min(10, Math.max(0, state.c));
    const xLv = eLv + vLv >= 8 ? Math.min(13, Math.max(0, state.x)) : 0;

    if (gear.af.e) pieces.push(sumThresholdStats(gear.af.e, eLv));
    if (gear.af.v) pieces.push(sumThresholdStats(gear.af.v, vLv));
    if (gear.af.c) pieces.push(sumThresholdStats(gear.af.c, cLv));
    if (gear.af.x && xLv > 0) pieces.push(sumThresholdStats(gear.af.x, xLv));

    const equipAtk = calcGearBaseAtk(gear, cLv, ctx.equipLevel);
    if (equipAtk > 0) {
      pieces.push({ atkEquip: equipAtk });
    }

    // 至宝收藏品专属静态加成
    if (gear.id === 'Twin Lance' && ctx.ultimateInfiniteSourceStars > 0) {
      const s = ctx.ultimateInfiniteSourceStars;
      pieces.push({
        shieldDamage: s >= 1 ? 60 : 0,
        damageTransmute: (s >= 5 ? 3 : 0) + (s >= 10 ? 6 : 0),
      });
    }
    if (gear.id === 'Stardust Sash' && ctx.gravitySingularityStars > 0) {
      const s = ctx.gravitySingularityStars;
      pieces.push({
        skillDamage: s >= 1 ? 80 : 0,
        eternalMultiplier: (s >= 5 ? 5 : 0) + (s >= 10 ? 5 : 0),
      });
    }
  } else {
    // S级装备 (破坏项链 / 破坏手套 / 混乱腰带)
    const baseLv = Math.min(3, Math.max(0, state.baseAf));
    if (gear.af.base) {
      pieces.push(sumThresholdStats(gear.af.base, baseLv));
    }
    const equipAtk = calcGearBaseAtk(gear, 0, ctx.equipLevel);
    if (equipAtk > 0) {
      pieces.push({ atkEquip: equipAtk });
    }
    if (gear.id === 'Voidwaker Emblem' && ctx.redCollectibleSetsActive) {
      pieces.push({ voidNeckBoost: 30, critRate: 30 });
    }
    if (gear.id === 'Voidwaker Handguards' && ctx.redCollectibleSetsActive) {
      pieces.push({ damageBoss: 50 });
    }
    if (gear.id === 'Twisting Belt' && ctx.redCollectibleSetsActive) {
      pieces.push({ maxEnergyFlux: 50 });
    }
  }

  return mergeStatMaps(pieces);
}

export interface EvaluationBreakdown {
  multiplier: number;
  totalChaosStars: number;
  totalCores: {
    cores: number;
    eCores: number;
    vCores: number;
    cCores: number;
    transmuteCores: number;
  };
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
  finalStats: Partial<Record<StatKey, number>>;
}

/**
 * 在预分配的 Float64Array(78) 上快速计算综合伤害倍率 (复刻模块 94217 核心内循环 o(e, t))
 * 该函数在优化器 DFS 叶节点中被调用数万次，做到零对象分配
 */
export function evaluateBufferMultiplier(
  buf: Float64Array,
  slots: readonly GearSlotState[],
  totalChaosStars: number,
  ctx: CombatContext
): number {
  let critRate = ctx.baseCritRate + buf[STAT_INDEX.critRate];
  let critDamage = ctx.baseCritDamage + buf[STAT_INDEX.critDamage];
  let skillDamage = ctx.baseSkillDamage + buf[STAT_INDEX.skillDamage];
  let shieldDamage = ctx.baseShieldDamage + buf[STAT_INDEX.shieldDamage];
  let vulnerability = ctx.baseVulnerability + buf[STAT_INDEX.vulnerability];
  const poisoned = buf[STAT_INDEX.poisoned];
  let weakened = buf[STAT_INDEX.weakened];
  let chilled = buf[STAT_INDEX.chilled];
  const laceration = buf[STAT_INDEX.laceration];
  let damageBoss = buf[STAT_INDEX.damageBoss];
  const clarity = buf[STAT_INDEX.clarity];
  const eternalMultiplier = buf[STAT_INDEX.eternalMultiplier];
  const glacialBloodline = buf[STAT_INDEX.glacialBloodline];
  const atkPercent = buf[STAT_INDEX.atkPercent];
  const atkFinal = buf[STAT_INDEX.atkFinal];
  const atkEquip = buf[STAT_INDEX.atkEquip];
  let ssMiscPath = buf[STAT_INDEX.ssMiscPath];
  let ssOverload = buf[STAT_INDEX.ssOverload];
  let damageTransmute = buf[STAT_INDEX.damageTransmute];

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

  // 1. 神罚项链被动增强
  if (isSSNeck) {
    weakened += 15;
    chilled += 15;
    if (necklace.e >= 5 && isSSArmor && armor.e >= 5) {
      shieldDamage += 10;
    }
  }

  // 2. 月殇护手动态暴击率阶梯 (100% / 130% / 150% / 170%)
  if (isSSGloves) {
    const ge = gloves.e;
    const gv = gloves.v;
    const gc = gloves.c;
    const gx = ge + gv >= 8 ? gloves.x : 0;

    if (ge >= 1) {
      const bonus1 = ctx.redCollectibleSetsActive ? 60 : 30;
      if (critRate >= 100) {
        critDamage += bonus1;
      } else {
        const cov = calcGlovesCritCoverage(100 - critRate, gv >= 4, gc >= 6 && gc < 10);
        if (cov > 0) critDamage += bonus1 * cov;
      }

      if (ge >= 3) {
        const bonus3 = ctx.redCollectibleSetsActive ? 60 : 30;
        if (critRate >= 130) {
          skillDamage += bonus3;
        } else {
          const cov = calcGlovesCritCoverage(130 - critRate, gv >= 4, gc >= 6 && gc < 10);
          if (cov > 0) skillDamage += bonus3 * cov;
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
    if (gx >= 8 && critRate >= 170) {
      critDamage += 120;
    }
    if (gv >= 4) critRate += 10;
    if (gc >= 6 && gc < 10) critRate += 20;
  }

  // 3. 冰霜战靴联动
  if (isSSBoots) {
    const be = boots.e;
    const bc = boots.c;
    if (be >= 1 && ctx.redCollectibleSetsActive) {
      shieldDamage += be >= 5 ? 60 : 50;
    }
    if (bc >= 6) {
      const bossAdd = 5 + (be >= 5 ? 1 : 0) + (ctx.redCollectibleSetsActive ? 1 : 0);
      damageBoss += bossAdd;
      if (bc >= 10) {
        damageBoss += 1.1 * bossAdd;
      }
    }
  }

  // 4. 双绝枪与全局混沌总星数 (CFP) 里程碑联动 (复刻模块 94217 h 分支)
  if (isSSWeapon) {
    const we = weapon.e;
    const wv = weapon.v;
    const wc = weapon.c;
    const wx = we + wv >= 8 ? weapon.x : 0;

    if (wc >= 2 && ctx.redCollectibleSetsActive) {
      vulnerability += 30;
      ssMiscPath += 40;
      if (wc >= 6) ssMiscPath += 15;
    }
    if (wx >= 8) {
      skillDamage += we >= 5 ? 45 : 30;
    }

    if (totalChaosStars >= 9) {
      skillDamage += we >= 5 ? 75 : 50;
      if (we >= 1) {
        ssOverload += wx >= 8 ? (we >= 5 ? 120 : 80) : we >= 5 ? 75 : 50;
      }
      if (totalChaosStars >= 18) {
        ssOverload += 60 + 2 * (wv >= 4 ? 80 : 55);
      }
      if (totalChaosStars >= 24) {
        if (isSSNeck) {
          skillDamage += 30;
          ssOverload += 36;
        }
        if (totalChaosStars >= 27) {
          ssOverload += 60 + 2 * (wv >= 4 ? 80 : 55);
        }
        if (totalChaosStars >= 36) {
          ssOverload += 60 + 2 * (wv >= 4 ? 80 : 55);
        }
        if (totalChaosStars >= 39) {
          let rFlag = false;
          let lFlag = false;
          let oFlag = false;
          for (let iter = 0; iter < 3; iter++) {
            let progressed = false;
            if (!rFlag && critDamage >= 250) {
              rFlag = true;
              progressed = true;
              skillDamage += 30;
            }
            if (!lFlag && skillDamage >= 50) {
              lFlag = true;
              progressed = true;
              shieldDamage += 30;
            }
            if (!oFlag && shieldDamage >= 50) {
              oFlag = true;
              progressed = true;
              critDamage += 30;
            }
            if (!progressed) break;
          }
          if (totalChaosStars >= 42) {
            if (critRate >= 50) ssOverload += 10;
            if (critRate >= 100) ssOverload += 20;
          }
          if (totalChaosStars >= 45) {
            ssOverload += 60 + 2 * (wv >= 4 ? 80 : 55);
          }
          if (totalChaosStars >= 48) {
            let c10Count = 0;
            for (let i = 0; i < 6; i++) {
              const s = slots[i];
              if (WHITELISTED_GEARS[s.gearId]?.rarity === 'SS' && s.c >= 10) {
                c10Count++;
              }
            }
            if (c10Count > 0) {
              shieldDamage += 30;
              skillDamage += 30;
              weakened += 30;
            }
            if (totalChaosStars >= 51 && wc >= 10) {
              damageTransmute += 12;
              ssOverload += 5;
            }
            if (totalChaosStars >= 54 && c10Count > 0) {
              damageTransmute += 4 * c10Count;
              ssOverload += 2 * c10Count;
            }
          }
        }
      }
    }
    if (ctx.redCollectibleSetsActive) {
      skillDamage += we >= 5 ? 30 : 20;
    }
  }

  // 5. 异星神炼 (Transmute) 层数与至宝收藏品增伤联动
  let transmuteActiveSlots = 0;
  const hasSupremeTransmuteBoost =
    ctx.ultimateInfiniteSourceStars >= 8 || ctx.gravitySingularityStars >= 8;
  for (let i = 0; i < 6; i++) {
    const s = slots[i];
    if (WHITELISTED_GEARS[s.gearId]?.rarity === 'SS' && s.e + s.v >= 8 && s.x > 0) {
      transmuteActiveSlots++;
      const xLv = s.x;
      if (hasSupremeTransmuteBoost) {
        if (xLv >= 5) damageTransmute += 6;
        if (xLv >= 13) damageTransmute += 2;
      }
      // 神炼共鸣槽位额外对寒意/虚弱/中毒的增益
      const stackBoost = xLv >= 7 ? 30 : xLv >= 3 ? 20 : 10;
      chilled += stackBoost;
    }
  }
  if (transmuteActiveSlots > 0) {
    damageTransmute += transmuteActiveSlots * 4;
  }

  // 6. 计算各独立乘区
  const userBaseAtk = Math.max(10000, ctx.atkBase ?? 120000);
  const userFinalAtk = Math.max(0, ctx.atkFinal ?? 10000);
  const totalAtkVal =
    (userBaseAtk + atkEquip) * (1 + atkPercent / 100) + userFinalAtk + atkFinal;
  const baselineAtkRef = userBaseAtk + userFinalAtk;
  const atkMult = baselineAtkRef > 0 ? totalAtkVal / baselineAtkRef : 1;

  const effectiveCritRate = clamp01(critRate / 100);
  const effectiveCritDmg = Math.max(200, critDamage);
  const critMult = (effectiveCritDmg / 100) * effectiveCritRate + (1 - effectiveCritRate);

  const skillMult = 1 + Math.max(0, skillDamage) / 100;

  // 护盾覆盖率：SS星辰束腰/天启战衣下常驻 1.0，破坏项链略微降低护盾覆盖但提供狂暴增伤
  const shieldUptime = !isSSNeck && armor.e < 3 ? 0.92 : 1.0;
  const shieldMult = 1 + (Math.max(0, shieldDamage) * shieldUptime) / 100;

  const vulnMult = 1 + Math.max(0, vulnerability) / 100;

  // 异常状态综合乘区 (虚弱 + 寒意 + 中毒 + 裂伤)
  const debuffMult =
    (1 + (Math.max(0, weakened) + Math.max(0, chilled) + Math.max(0, poisoned)) / 100) *
    (1 + Math.max(0, laceration) / 100);

  const clarityMult = 1 + Math.max(0, clarity) / 100;

  // 腰带乘区：SS 星辰束腰 vs S 扭曲腰带
  let beltMult = 1;
  if (isSSBelt) {
    beltMult = 1 + Math.max(0, eternalMultiplier) / 100;
  } else {
    const minFlux = buf[STAT_INDEX.minEnergyFlux];
    const maxFlux = buf[STAT_INDEX.maxEnergyFlux];
    if (maxFlux > 0) {
      beltMult = (minFlux + (maxFlux - minFlux) * 0.5) / 100;
    }
  }

  const bootsMult = 1 + Math.max(0, glacialBloodline) / 100;
  const bossMult = 1 + Math.max(0, damageBoss) / 100;

  // S装备特殊乘区：破坏项链狂暴 & 破坏手套首领斩杀
  let specialSMult = 1;
  if (!isSSNeck) {
    const voidNeckBoost = buf[STAT_INDEX.voidNeckBoost];
    const uptime = armor.e >= 3 ? 0.45 : 0.75;
    const modeFactor = ctx.gameMode === 'ee' ? 1.25 : 1.0;
    specialSMult *= 1 + (voidNeckBoost * uptime * modeFactor) / 100;
  }
  if (!isSSGloves) {
    const instakill = buf[STAT_INDEX.voidGlovesInstakill];
    if (instakill > 1 && ctx.gameMode === 'lme') {
      specialSMult *= instakill;
    }
  }

  const transmuteMult = 1 + Math.max(0, damageTransmute) / 100;

  // 双绝枪/过载技能伤害占比乘区
  const overloadFactor = Math.pow(Math.max(100, 100 + ssOverload) / 100, 0.72);
  const ssWeaponPathMult = 1 + ((ssMiscPath / 100) * 0.35 + (overloadFactor - 1) * 0.45);

  return (
    atkMult *
    critMult *
    skillMult *
    shieldMult *
    vulnMult *
    debuffMult *
    clarityMult *
    beltMult *
    bootsMult *
    bossMult *
    specialSMult *
    transmuteMult *
    ssWeaponPathMult
  );
}

/**
 * 完整评估一套 6 部位配装，返回详细拆解指标 (供 UI 对比面板展示)
 */
export function evaluateLoadout(
  loadout: LoadoutMap,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT
): EvaluationBreakdown {
  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  const buf = createStatBuffer();

  let totalChaosStars = 0;
  const totalCores = {
    cores: 0,
    eCores: 0,
    vCores: 0,
    cCores: 0,
    transmuteCores: 0,
  };

  for (const s of slots) {
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS') {
      totalChaosStars += Math.min(10, Math.max(0, s.c));
    }
    const cost = calcSlotCoreCost(s);
    totalCores.cores += cost.cores;
    totalCores.eCores += cost.eCores;
    totalCores.vCores += cost.vCores;
    totalCores.cCores += cost.cCores;
    totalCores.transmuteCores += cost.transmuteCores;

    const staticMap = computeSlotStaticStats(s, ctx);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) {
        buf[STAT_INDEX[k as StatKey]] += v;
      }
    }
  }

  // 叠加双绝枪 CFP 静态里程碑
  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) {
        buf[STAT_INDEX[k as StatKey]] += v;
      }
    }
  }

  const multiplier = evaluateBufferMultiplier(buf, slots, totalChaosStars, ctx);

  const finalStats: Partial<Record<StatKey, number>> = {
    atkPercent: buf[STAT_INDEX.atkPercent],
    critRate: ctx.baseCritRate + buf[STAT_INDEX.critRate],
    critDamage: ctx.baseCritDamage + buf[STAT_INDEX.critDamage],
    skillDamage: ctx.baseSkillDamage + buf[STAT_INDEX.skillDamage],
    shieldDamage: ctx.baseShieldDamage + buf[STAT_INDEX.shieldDamage],
    vulnerability: ctx.baseVulnerability + buf[STAT_INDEX.vulnerability],
    weakened: buf[STAT_INDEX.weakened],
    chilled: buf[STAT_INDEX.chilled],
    poisoned: buf[STAT_INDEX.poisoned],
    laceration: buf[STAT_INDEX.laceration],
    damageBoss: buf[STAT_INDEX.damageBoss],
    clarity: buf[STAT_INDEX.clarity],
    eternalMultiplier: buf[STAT_INDEX.eternalMultiplier],
    glacialBloodline: buf[STAT_INDEX.glacialBloodline],
    ssGlovesLaser: buf[STAT_INDEX.ssGlovesLaser],
    voidNeckBoost: buf[STAT_INDEX.voidNeckBoost],
    voidGlovesInstakill: buf[STAT_INDEX.voidGlovesInstakill],
    minEnergyFlux: buf[STAT_INDEX.minEnergyFlux],
    maxEnergyFlux: buf[STAT_INDEX.maxEnergyFlux],
    ssMiscPath: buf[STAT_INDEX.ssMiscPath],
    damageTransmute: buf[STAT_INDEX.damageTransmute],
    atkFinal: buf[STAT_INDEX.atkFinal],
    atkEquip: buf[STAT_INDEX.atkEquip],
  };

  return {
    multiplier,
    totalChaosStars,
    totalCores,
    multipliers: {
      atk:
        (120000 +
          (finalStats.atkEquip ?? 0) * (1 + (finalStats.atkPercent ?? 0) / 100) +
          (finalStats.atkFinal ?? 0) * 3.5) /
        120000,
      crit:
        (Math.max(200, finalStats.critDamage ?? 200) / 100) *
          clamp01((finalStats.critRate ?? 0) / 100) +
        (1 - clamp01((finalStats.critRate ?? 0) / 100)),
      skill: 1 + Math.max(0, finalStats.skillDamage ?? 0) / 100,
      shield: 1 + Math.max(0, finalStats.shieldDamage ?? 0) / 100,
      vulnerability: 1 + Math.max(0, finalStats.vulnerability ?? 0) / 100,
      debuff:
        (1 +
          (Math.max(0, finalStats.weakened ?? 0) +
            Math.max(0, finalStats.chilled ?? 0) +
            Math.max(0, finalStats.poisoned ?? 0)) /
            100) *
        (1 + Math.max(0, finalStats.laceration ?? 0) / 100),
      clarity: 1 + Math.max(0, finalStats.clarity ?? 0) / 100,
      belt:
        loadout.Belt.gearId === 'Stardust Sash'
          ? 1 + Math.max(0, finalStats.eternalMultiplier ?? 0) / 100
          : (buf[STAT_INDEX.minEnergyFlux] +
              (buf[STAT_INDEX.maxEnergyFlux] - buf[STAT_INDEX.minEnergyFlux]) * 0.5) /
            100,
      boots: 1 + Math.max(0, finalStats.glacialBloodline ?? 0) / 100,
      boss: 1 + Math.max(0, finalStats.damageBoss ?? 0) / 100,
      specialS: 1,
      transmute: 1 + Math.max(0, buf[STAT_INDEX.damageTransmute]) / 100,
      ssWeaponPath: 1 + Math.max(0, buf[STAT_INDEX.ssMiscPath]) / 280,
    },
    finalStats,
  };
}


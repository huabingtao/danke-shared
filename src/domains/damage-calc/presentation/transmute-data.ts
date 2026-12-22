import { WHITELISTED_GEARS, type GearSlotType } from '../constants/gear-whitelist';
import type { GearSlotState } from '../engine/multiplier';
import { DAMAGE_CALC_ICONS } from './icons';

/**
 * 依据 5.5.0 官方解包表（SurpassLevel / SurpassTrigger / SurpassBuff）整理的全 6 部位异星神炼触发效果与触发条件表
 */
export const TRANSMUTE_EFFECTS = [
  {
    index: 0,
    id: 'chilled',
    unlockLevel: 1,
    icon: DAMAGE_CALC_ICONS.statusChilled,
    label: '冰缓增伤',
    desc: '本场战斗中冰缓增伤+35%，最多提升6次',
  },
  {
    index: 1,
    id: 'poisoned',
    unlockLevel: 3,
    icon: DAMAGE_CALC_ICONS.statusPoisoned,
    label: '中毒增伤',
    desc: '本场战斗中中毒增伤+35%，最多提升6次',
  },
  {
    index: 2,
    id: 'weakened',
    unlockLevel: 7,
    icon: DAMAGE_CALC_ICONS.statusWeakened,
    label: '衰弱增伤',
    desc: '本场战斗中衰弱增伤+35%，最多提升6次',
  },
] as const;

export interface TransmuteConditionDef {
  key: number;
  level: number;
  cd: 10 | 15;
  icon: string;
  text: string;
  /** 纯首领战（远征/回响）中均无法触发 */
  bossUnavailable?: boolean;
  /** 仅远征模式无法触发，回响模式可触发 */
  lmeUnavailable?: boolean;
}

export const SLOT_TRANSMUTE_CONDITIONS: Record<GearSlotType, TransmuteConditionDef[]> = {
  Weapon: [
    { key: 0, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.skillTwinLanceV, text: '破坏能量命中50次，冷却15秒' },
    { key: 1, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.techTwinbornForcefield, text: '力场命中10次，冷却15秒' },
    { key: 2, level: 2, cd: 15, icon: DAMAGE_CALC_ICONS.monsterBoss, text: '击杀100个敌人，冷却15秒', bossUnavailable: true },
    { key: 3, level: 6, cd: 10, icon: DAMAGE_CALC_ICONS.skillDroneE, text: '无人机命中100次，冷却10秒' },
    { key: 4, level: 10, cd: 10, icon: DAMAGE_CALC_ICONS.skillTwinLanceE, text: '触发20次能量过载，冷却10秒' },
  ],
  Armor: [
    { key: 0, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.statShieldUp, text: '护盾上限后，累计获得30%护盾，冷却15秒' },
    { key: 1, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.techTwinbornBoomerang, text: '回旋镖命中10次，冷却15秒' },
    { key: 2, level: 2, cd: 15, icon: DAMAGE_CALC_ICONS.statShieldPercent, text: '护盾值高于血量值30%，冷却15秒' },
    { key: 3, level: 6, cd: 10, icon: DAMAGE_CALC_ICONS.skillLightningE, text: '雷电命中10次，冷却10秒' },
    { key: 4, level: 10, cd: 10, icon: DAMAGE_CALC_ICONS.statShieldPercent, text: '累计获得60%护盾，冷却10秒' },
  ],
  Necklace: [
    { key: 0, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.gearJudgmentNecklace, text: '狂怒状态下，命中500次，冷却15秒' },
    { key: 1, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.techTwinbornSoccer, text: '足球命中30次，冷却15秒' },
    { key: 2, level: 2, cd: 15, icon: DAMAGE_CALC_ICONS.expBean, text: '拾取10个经验豆，冷却15秒', lmeUnavailable: true },
    { key: 3, level: 6, cd: 10, icon: DAMAGE_CALC_ICONS.skillDurianE, text: '榴莲命中10次，冷却10秒' },
    { key: 4, level: 10, cd: 10, icon: DAMAGE_CALC_ICONS.lv20Badge, text: '技能等级高于20级时，命中300次，冷却10秒' },
  ],
  Belt: [
    { key: 0, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.gearStardustSash, text: '拾取3个能量球，冷却15秒' },
    { key: 1, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.techTwinbornRocket, text: '火箭弹命中10次，冷却15秒' },
    { key: 2, level: 2, cd: 15, icon: DAMAGE_CALC_ICONS.gearStardustSash, text: '获得100能量，冷却15秒' },
    { key: 3, level: 6, cd: 10, icon: DAMAGE_CALC_ICONS.skillDrillShotE, text: '钻头弹命中10次，冷却10秒' },
    { key: 4, level: 10, cd: 10, icon: DAMAGE_CALC_ICONS.statAtk, text: '命中500次，冷却10秒' },
  ],
  Gloves: [
    { key: 0, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.monsterBoss, text: '暴击击杀500个敌人，冷却15秒', bossUnavailable: true },
    { key: 1, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.skillGuardianE, text: '守卫者命中30次，冷却15秒' },
    { key: 2, level: 2, cd: 15, icon: DAMAGE_CALC_ICONS.statCritRate, text: '进入战斗后，暴击率增加30%，冷却15秒' },
    { key: 3, level: 6, cd: 10, icon: DAMAGE_CALC_ICONS.skillLaserE, text: '激光发射器命中10次，冷却10秒' },
    { key: 4, level: 10, cd: 10, icon: DAMAGE_CALC_ICONS.statCritRate, text: '暴击300次，冷却10秒' },
  ],
  Boots: [
    { key: 0, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.gearGlacialWarboots, text: '移动200距离，冷却15秒' },
    { key: 1, level: 1, cd: 15, icon: DAMAGE_CALC_ICONS.techTwinbornBrick, text: '板砖命中20次，冷却15秒' },
    { key: 2, level: 2, cd: 15, icon: DAMAGE_CALC_ICONS.skillIceArrow, text: '追踪冰箭命中30次，冷却15秒' },
    { key: 3, level: 6, cd: 10, icon: DAMAGE_CALC_ICONS.skillMolotovE, text: '燃烧瓶命中30次，冷却10秒' },
    { key: 4, level: 10, cd: 10, icon: DAMAGE_CALC_ICONS.mineCrystal, text: '生成30个冰晶路径，冷却10秒' },
  ],
};

/**
 * 1:1 复刻模块 22513 永恒/破坏/混乱/异星神炼联动修正算法
 */
export function applyLinkedStarChange(
  state: GearSlotState,
  field: 'e' | 'v' | 'c' | 'x' | 'baseAf',
  nextVal: number
): GearSlotState {
  if (field === 'baseAf') {
    return { ...state, baseAf: Math.max(0, Math.min(3, nextVal)) };
  }

  if (field === 'e') {
    const e = Math.max(0, Math.min(5, nextVal));
    let v = state.v;
    if (e > 3 && v < e - 1) v = e - 1;
    else if (e < v - 1 && v > 3) v = Math.max(3, e + 1);
    const sum = e + v;
    const c = sum < 3 ? 0 : Math.min(sum, state.c);
    const x = sum < 8 ? 0 : state.x;
    return { ...state, e, v, c, x };
  }

  if (field === 'v') {
    const v = Math.max(0, Math.min(5, nextVal));
    let e = state.e;
    if (v > 3 && e < v - 1) e = v - 1;
    else if (v < e - 1 && e > 3) e = Math.max(3, v + 1);
    const sum = e + v;
    const c = sum < 3 ? 0 : Math.min(sum, state.c);
    const x = sum < 8 ? 0 : state.x;
    return { ...state, e, v, c, x };
  }

  if (field === 'c') {
    const e = Math.max(0, Math.min(10, nextVal));
    // 非 SS（S级）装备的 c 表示同部位背包 SS 装备的混沌融合等级，不触发 E/V 联动
    if (WHITELISTED_GEARS[state.gearId]?.rarity === 'S') {
      return {
        ...state,
        e: 0,
        v: 0,
        c: e,
        x: 0,
        stashChaos: e > 0,
      };
    }
    const l = state.e ?? 0;
    const s = state.v ?? 0;
    const n = Math.max(0, Math.max(e, 3) - (l + s));
    const r = Math.min(Math.abs(l - s), n);
    const i = l < s ? r : 0;
    const a = s < l ? r : 0;
    const o = n - r;
    if (o <= 0) {
      return { ...state, c: e, e: l + i, v: s + a };
    }
    const c = Math.floor(o / 2);
    const d = o % 2 ? 1 : 0;
    const u = Math.floor(Math.max(e - 3, 0) / 2) % 2 === 0;
    return {
      ...state,
      c: e,
      e: Math.min(5, l + i + c + (u ? 0 : d)),
      v: Math.min(5, s + a + c + (u ? d : 0)),
    };
  }

  const x = Math.max(0, Math.min(13, nextVal));
  const e = x > 0 ? Math.max(4, state.e) : state.e;
  const v = x > 0 ? Math.max(4, state.v) : state.v;
  const maxEffects = x >= 7 ? 3 : x >= 3 ? 2 : 1;
  const clampedEffect = Math.min(Math.max(0, state.transmuteEffect ?? 0), maxEffects - 1);
  const conditions = SLOT_TRANSMUTE_CONDITIONS[state.slot] ?? [];
  const unlockedConds = conditions.filter((cond) => x >= cond.level);
  const usableConds = unlockedConds.filter((cond) => !cond.bossUnavailable);
  const prevCondValid =
    state.transmuteCondition !== undefined &&
    usableConds.some((cond) => cond.key === state.transmuteCondition);
  const nextCond = prevCondValid
    ? state.transmuteCondition!
    : usableConds.length > 0
      ? usableConds[usableConds.length - 1].key
      : unlockedConds.length > 0
        ? unlockedConds[0].key
        : -1;
  return {
    ...state,
    e,
    v,
    x,
    transmuteEffect: x > 0 ? clampedEffect : -1,
    transmuteCondition: x > 0 ? nextCond : -1,
  };
}

import type { GearSlotType } from '../constants/gear-whitelist';
import type { GearSlotState } from '../engine/multiplier';

/**
 * 1:1 复刻 sio-tools.exp0.dev 模块 41065 异星神炼效果与部位触发条件表 ($t & pv)
 */
export const TRANSMUTE_EFFECTS = [
  { index: 0, id: 'chilled', icon: '/sio-icons/status/chilled.webp', label: '冰缓增伤' },
  { index: 1, id: 'poisoned', icon: '/sio-icons/status/poisoned.webp', label: '中毒增伤' },
  { index: 2, id: 'weakened', icon: '/sio-icons/status/weakened.webp', label: '虚弱增伤' },
] as const;

export interface TransmuteConditionDef {
  key: number;
  level: number;
  icon: string;
  text: string;
}

export const SLOT_TRANSMUTE_CONDITIONS: Partial<Record<GearSlotType, TransmuteConditionDef[]>> = {
  Weapon: [
    { key: 0, level: 1, icon: '/sio-icons/items/twin_lance_v.webp', text: '破坏能量命中50次, 冷却时间15秒' },
    { key: 1, level: 6, icon: '/sio-icons/skill/drone_mode_e.webp', text: '无人机命中100次, 冷却时间10秒' },
    { key: 2, level: 10, icon: '/sio-icons/items/twin_lance_e.webp', text: '能量过载20次, 冷却时间10秒' },
  ],
  Armor: [
    { key: 0, level: 1, icon: '/sio-icons/stats/shield_up.webp', text: '护盾值高于血量值30%，冷却15秒' },
    { key: 1, level: 6, icon: '/sio-icons/skill/lightning_mode_e.webp', text: '雷电命中10次，冷却10秒' },
    { key: 2, level: 10, icon: '/sio-icons/stats/shield_percent.webp', text: '累计获得60%护盾，冷却10秒' },
  ],
  Necklace: [
    { key: 0, level: 1, icon: '/sio-icons/items/judgment_necklace.webp', text: '狂暴生效时命中 500 次，冷却 15 秒' },
    { key: 1, level: 6, icon: '/sio-icons/skill/durian_mode_e.webp', text: '榴莲命中 10 次，冷却 10 秒' },
    { key: 2, level: 10, icon: '/sio-icons/star_2.webp', text: '等级 20 以上，命中 300 次，冷却 10 秒' },
  ],
  Belt: [
    { key: 0, level: 1, icon: '/sio-icons/items/stardust_sash.webp', text: '拾取 3 颗能量球，冷却 15 秒' },
    { key: 1, level: 6, icon: '/sio-icons/skill/drill_shot_mode_e.webp', text: '钻头命中 10 次，冷却 10 秒' },
    { key: 2, level: 10, icon: '/sio-icons/pets/skills/atk.webp', text: '命中 500 次，冷却 10 秒' },
  ],
  Gloves: [
    { key: 0, level: 1, icon: '/sio-icons/skill/guardian_mode_e.webp', text: '守卫者命中 30 次，冷却 15 秒' },
    { key: 1, level: 2, icon: '/sio-icons/pets/skills/motivation.webp', text: '暴击率 +30%，冷却 15 秒' },
    { key: 2, level: 6, icon: '/sio-icons/skill/laser_mode_e.webp', text: '激光命中 10 次，冷却 10 秒' },
    { key: 3, level: 10, icon: '/sio-icons/pets/skills/motivation.webp', text: '暴击 300 次，冷却 10 秒' },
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
  const clampedEffect = Math.min(state.transmuteEffect ?? 0, maxEffects - 1);
  const conditions = SLOT_TRANSMUTE_CONDITIONS[state.slot] ?? [];
  const unlockedConds = conditions.filter((cond) => x >= cond.level);
  const nextCond = unlockedConds.length > 0 ? unlockedConds.length : 1;
  return {
    ...state,
    e,
    v,
    x,
    transmuteEffect: clampedEffect,
    transmuteCondition: nextCond,
  };
}


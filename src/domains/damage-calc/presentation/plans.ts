import type { GearSlotType } from '../constants/gear-whitelist';
import { createDefaultLoadout, type LoadoutMap } from '../engine/multiplier';
import { DAMAGE_CALC_ICONS } from './icons';

export const PLAN_KEYS = ['A', 'B', 'C', 'D', 'E'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

/**
 * 1:1 复刻 sio-tools.exp0.dev 装备部位渲染顺序 (模块 85397 z.w$)
 */
export const SIO_SLOT_ORDER: GearSlotType[] = [
  'Weapon',
  'Armor',
  'Necklace',
  'Belt',
  'Gloves',
  'Boots',
];

export type ScenarioMode = 'lme1' | 'lme2' | 'ee';
export type EeBossType = 'normal' | 'boar' | 'shark' | 'mechascout' | 'soldier';

export const EE_BOSS_OPTIONS: { value: EeBossType; label: string; icon?: string }[] = [
  { value: 'normal', label: '普通 Boss' },
  { value: 'boar', label: 'Raging Steel Fang', icon: DAMAGE_CALC_ICONS.bossBoar },
  { value: 'shark', label: 'Ancient Megalodon', icon: DAMAGE_CALC_ICONS.bossShark },
  { value: 'mechascout', label: 'Mech Tyrant', icon: DAMAGE_CALC_ICONS.bossMechascout },
  { value: 'soldier', label: 'Killer Shaun', icon: DAMAGE_CALC_ICONS.bossSoldier },
];

export function cloneLoadout(src: LoadoutMap): LoadoutMap {
  return {
    Weapon: { ...src.Weapon },
    Armor: { ...src.Armor },
    Necklace: { ...src.Necklace },
    Belt: { ...src.Belt },
    Gloves: { ...src.Gloves },
    Boots: { ...src.Boots },
  };
}

export function createInitialPlans(): Record<PlanKey, LoadoutMap> {
  const base = createDefaultLoadout();
  return {
    A: cloneLoadout(base),
    B: cloneLoadout(base),
    C: cloneLoadout(base),
    D: cloneLoadout(base),
    E: cloneLoadout(base),
  };
}

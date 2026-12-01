import { WHITELISTED_GEARS, type GearSlotType, type WhitelistedGearId } from '../constants/gear-whitelist';
import type { ItemOptimizeMap } from '../optimizer/candidate-builder';

/**
 * 1:1 复刻 sio-tools.exp0.dev 模块 rS 计算耗时格式化函数
 */
export function formatSioElapsed(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const SIO_MODAL_GEAR_ORDER: WhitelistedGearId[] = [
  'Twin Lance',
  'Evervoid Armor',
  'Judgment Necklace',
  'Voidwaker Emblem',
  'Stardust Sash',
  'Twisting Belt',
  'Moonscar Bracer',
  'Voidwaker Handguards',
  'Glacial Warboots',
];

export const SIO_SLOT_DISPLAY_ORDER: GearSlotType[] = [
  'Weapon',
  'Armor',
  'Necklace',
  'Belt',
  'Gloves',
  'Boots',
];

export function createDefaultItemOptimizeMap(): ItemOptimizeMap {
  const map: ItemOptimizeMap = {};
  for (const gid of SIO_MODAL_GEAR_ORDER) {
    const gear = WHITELISTED_GEARS[gid];
    map[gid] = {
      state: 'enabled',
      min: { e: 0, v: 0, c: 0, x: 0, base: 0 },
      max: {
        e: gear.rarity === 'SS' ? 5 : 0,
        v: gear.rarity === 'SS' ? 5 : 0,
        c: gear.rarity === 'SS' && gear.af.c ? 10 : 0,
        x: gear.rarity === 'SS' && gear.af.x ? 13 : 0,
        base: gear.rarity === 'S' ? 3 : 0,
      },
    };
  }
  return map;
}


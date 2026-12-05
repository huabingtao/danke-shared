/**
 * 伤害计算器本地 + 云端双轨同步公共契约与指纹算法（平台无关，供小程序与 Web 共享）
 */

import { ALL_COLLECTIBLE_IDS } from '../constants/collectible-database';
import { GEAR_SLOT_ORDER, calcSlotCoreCost } from '../constants/gear-whitelist';
import { ALL_HERO_IDS } from '../constants/hero-database';
import type { PersistedDamageCalcState } from './schema';

export type DamageCalcConfigSource = 'manual' | 'sio_import';

export type DamageCalcSyncStatus =
  | 'guest'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'conflict'
  | 'error';

export interface DamageCalcSyncMeta {
  /** 绑定归属的玩家 ID，切换账号时用于强制隔离本地缓存 */
  playerId: string;
  /** 最近一次与服务端对齐的乐观锁版本号 */
  baseRevision: number;
  /** 最近一次成功落云的状态内容指纹 */
  syncedHash: string;
  /** 当前本机最新状态内容指纹 */
  localHash: string;
  /** 本机是否存在尚未成功推送至云端的修改 */
  dirty: boolean;
  /** 最近一次同步成功时间 ISO */
  lastSyncedAt: string | null;
}

export interface DamageCalcDiffSummary {
  atkBase: number;
  atkFinal: number;
  relicCores: number;
  transmuteCores: number;
  heroUnlockedCount: number;
  collectibleUnlockedCount: number;
}

export interface DamageCalcConflictInfo {
  localState: PersistedDamageCalcState;
  cloudState: PersistedDamageCalcState;
  localSummary: DamageCalcDiffSummary;
  cloudSummary: DamageCalcDiffSummary;
  cloudRevision: number;
  cloudUpdatedAt: string | null;
  cloudSource: DamageCalcConfigSource | string;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const entries: string[] = [];
  for (const k of keys) {
    const v = (value as Record<string, unknown>)[k];
    if (v === undefined) continue;
    entries.push(`${JSON.stringify(k)}:${stableStringify(v)}`);
  }
  return `{${entries.join(',')}}`;
}

/**
 * 确定性 16 位十六进制状态指纹（FNV-1a + djb2 双 32 位哈希拼接，忽略 UI 折叠态 collapsed）
 */
export function computeDamageCalcStateHash(state: PersistedDamageCalcState): string {
  const { collapsed: _ignoreCollapsed, ...semantic } = state;
  const serialized = stableStringify(semantic);
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = ((h2 << 5) + h2 + ch) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * 生成用于多设备冲突对比弹窗的轻量摘要
 */
export function summarizeCalcConfigForDiff(
  state: PersistedDamageCalcState,
): DamageCalcDiffSummary {
  let relicCores = 0;
  let transmuteCores = 0;
  for (const slot of GEAR_SLOT_ORDER) {
    const cost = calcSlotCoreCost(state.loadout[slot]);
    relicCores += cost.cores;
    transmuteCores += cost.transmuteCores;
  }
  let heroUnlockedCount = 0;
  for (const id of ALL_HERO_IDS) {
    if ((state.survivors.stars[id] ?? 0) > 0) heroUnlockedCount++;
  }
  let collectibleUnlockedCount = 0;
  for (const id of ALL_COLLECTIBLE_IDS) {
    if ((state.collectibles.stars[id] ?? 0) > 0) collectibleUnlockedCount++;
  }
  return {
    atkBase: Math.round(state.context.atkBase ?? 0),
    atkFinal: Math.round(state.context.atkFinal ?? 0),
    relicCores,
    transmuteCores,
    heroUnlockedCount,
    collectibleUnlockedCount,
  };
}

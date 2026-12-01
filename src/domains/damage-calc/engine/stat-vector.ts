/**
 * 《弹壳特攻队》伤害与装备核心优化器 - 零内存分配紧凑属性向量操作 (1:1 复刻模块 40024 & 13091)
 */

import { STAT_INDEX, type StatKey } from '../constants/stat-keys';
import type { StatMap } from '../constants/gear-whitelist';

export type StatPair = readonly [number, number];

export interface PackedStatPairs {
  indices: Int32Array;
  values: Float64Array;
  length: number;
}

/**
 * 将阈值映射表 (例如 { 1: { skillDamage: 10 }, 3: { skillDamage: 20 } })
 * 累加到指定等级 threshold (复刻模块 13091 nX)
 */
export function sumThresholdStats(
  thresholdMap: Record<number, StatMap> | undefined,
  level: number
): StatMap {
  const result: StatMap = {};
  if (!thresholdMap || level <= 0) return result;

  for (const [k, stats] of Object.entries(thresholdMap)) {
    const reqLevel = Number(k);
    if (reqLevel <= level && stats) {
      for (const [statKey, val] of Object.entries(stats)) {
        if (val) {
          const key = statKey as StatKey;
          result[key] = (result[key] ?? 0) + val;
        }
      }
    }
  }
  return result;
}

/**
 * 合并多个 StatMap
 */
export function mergeStatMaps(maps: readonly (StatMap | undefined)[]): StatMap {
  const out: StatMap = {};
  for (let i = 0; i < maps.length; i++) {
    const m = maps[i];
    if (!m) continue;
    for (const [k, v] of Object.entries(m)) {
      if (v) {
        const key = k as StatKey;
        out[key] = (out[key] ?? 0) + v;
      }
    }
  }
  return out;
}

/**
 * 将 StatMap 编译为紧凑的 TypedArray 索引-数值对，用于 DFS 回溯内循环零分配加减
 */
export function packStatMap(map: StatMap): PackedStatPairs {
  const entries: StatPair[] = [];
  for (const [k, v] of Object.entries(map)) {
    if (v !== undefined && v !== 0) {
      const idx = STAT_INDEX[k as StatKey];
      if (idx !== undefined) {
        entries.push([idx, v]);
      }
    }
  }
  const len = entries.length;
  const indices = new Int32Array(len);
  const values = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    indices[i] = entries[i][0];
    values[i] = entries[i][1];
  }
  return { indices, values, length: len };
}

/**
 * 零分配向量加法 (复刻模块 40024 N)
 */
export function addPackedStats(buffer: Float64Array, packed: PackedStatPairs): void {
  const { indices, values, length } = packed;
  for (let i = 0; i < length; i++) {
    buffer[indices[i]] += values[i];
  }
}

/**
 * 零分配向量减法 (复刻模块 40024 B)
 */
export function subPackedStats(buffer: Float64Array, packed: PackedStatPairs): void {
  const { indices, values, length } = packed;
  for (let i = 0; i < length; i++) {
    buffer[indices[i]] -= values[i];
  }
}


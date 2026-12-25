/**
 * 《弹壳特攻队》自定义收藏组优化器（1:1 复刻 sio-tools 352o_p4c2n5mv.js mod 808875）
 *
 * 支持两种模式：
 * 1. 免费重排（reassignCustomSetsBest / 0 预算）：仅优化当前已开槽与强化等级下的收藏品摆放位置；
 * 2. 预算优化（runCustomSetsOptimizerAsync）：在碎片（开槽）与收藏家之心（强化 level）预算内，
 *    枚举 4 组 (depth, level) 结构 -> 贪心初始化 + 3 种邻域局部搜索 -> 等价签名缓存 -> 多起点随机重启打磨。
 */

import {
  COLLECTIBLE_DATABASE,
  CUSTOM_SET_EPIC_IDS,
  LEGEND_COLLECTIBLE_IDS,
  LEGEND_COLLECTIBLE_SET,
  customSetsHeartsForLevel,
  customSetsShardsForFilled,
  type CollectibleId,
} from '../constants/collectible-database';
import {
  CUSTOM_SET_DEFINITIONS,
  ITEM_COLLECTIBLE_LINKS,
} from '../constants/collectible-sets';
import { ALL_TECH_PARTS, TECH_PART_META, getTechModeDatabaseEntry } from '../constants/tech-database';
import { RESONANCE_STATS, lookupResonanceDpsStep } from '../constants/tech-resonance-stats';
import {
  COLLECTIBLE_NONE,
  type CustomSetEntryLike,
} from '../engine/collectible-eval';
import { createCollectibleFastEvaluator } from '../engine/collectible-fast-evaluator';
import {
  type CombatContext,
  type LoadoutMap,
} from '../engine/multiplier';
import { sumThresholdStats } from '../engine/stat-vector';
import { lookupCumulativeStats } from '../constants/tech-database';
import type { CollectibleEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

export interface CustomSetSlotState {
  level: number;
  collectibles: string[];
}

export interface CustomSetDiffEntry {
  setIndex: 0 | 1 | 2 | 3 | 4;
  before: string[];
  after: string[];
  levelFrom: number;
  levelTo: number;
}

export interface CustomSetOptimizeCandidate {
  customSets: CustomSetSlotState[];
  changes: CustomSetDiffEntry[];
  shards: number;
  hearts: number;
  multiplier: number;
  gainPercent: number;
}

export interface CustomSetOptimizeProgress {
  phase: 'structure' | 'polish';
  percent: number;
  evaluated: number;
  elapsedMs: number;
}

export interface CustomSetOptimizeResult {
  baselineMultiplier: number;
  candidates: CustomSetOptimizeCandidate[];
  elapsedMs: number;
  evaluated: number;
}

export interface CustomSetOptimizeInput {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  collectibles: Record<string, CollectibleEntryConfig>;
  currentCustomSets: readonly CustomSetSlotState[];
  shardsBudget: number;
  heartsBudget: number;
  topN?: number;
  maxStructures?: number;
  polishRestarts?: number;
}

interface SetStructure {
  depth: number;
  level: number;
}

const REL_EPS = 1 + 1e-9;

export function createEmptyCustomSets(): CustomSetSlotState[] {
  return CUSTOM_SET_DEFINITIONS.map((def) => ({
    level: 0,
    collectibles: Array<string>(def.size).fill(COLLECTIBLE_NONE),
  }));
}

export function normalizeCustomSets(
  raw: readonly CustomSetEntryLike[] | Record<string, CustomSetEntryLike> | undefined,
): CustomSetSlotState[] {
  const out = createEmptyCustomSets();
  if (!raw) return out;
  for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
    const def = CUSTOM_SET_DEFINITIONS[i];
    const entry = Array.isArray(raw) ? raw[i] : (raw as Record<string, CustomSetEntryLike>)[String(i)];
    if (!entry) continue;
    const cols = Array<string>(def.size).fill(COLLECTIBLE_NONE);
    const src = entry.collectibles ?? [];
    let filled = 0;
    for (let j = 0; j < def.size && j < src.length; j++) {
      const name = src[j];
      if (name && name !== COLLECTIBLE_NONE) {
        cols[j] = name;
        filled++;
      }
    }
    const rawLevel = Math.max(0, Math.min(def.maxLevel, Math.floor(entry.level ?? 0)));
    out[i] = {
      level: filled === def.size ? rawLevel : 0,
      collectibles: cols,
    };
  }
  return out;
}

export function customSetsToProfileRecord(
  sets: readonly CustomSetSlotState[],
): Record<string, { level: number; collectibles: string[] }> {
  const rec: Record<string, { level: number; collectibles: string[] }> = {};
  for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
    const s = sets[i];
    rec[String(i)] = {
      level: s?.level ?? 0,
      collectibles: s ? s.collectibles.slice() : Array<string>(CUSTOM_SET_DEFINITIONS[i].size).fill(COLLECTIBLE_NONE),
    };
  }
  return rec;
}

function getStructures(sets: readonly CustomSetSlotState[]): SetStructure[] {
  return CUSTOM_SET_DEFINITIONS.map((def, idx) => {
    const entry = sets[idx];
    const cols = entry?.collectibles ?? [];
    let depth = 0;
    for (let i = 0; i < cols.length; i++) {
      if (cols[i] && cols[i] !== COLLECTIBLE_NONE) depth++;
    }
    const level =
      depth === def.size
        ? Math.max(0, Math.min(def.maxLevel, Math.floor(entry?.level ?? 0)))
        : 0;
    return { depth, level };
  });
}

function getEligiblePool(collectibles: Record<string, CollectibleEntryConfig>): CollectibleId[] {
  const pool: CollectibleId[] = [];
  for (const id of LEGEND_COLLECTIBLE_IDS) {
    if ((collectibles[id]?.stars ?? 0) > 0) pool.push(id);
  }
  for (const id of CUSTOM_SET_EPIC_IDS) {
    if ((collectibles[id]?.stars ?? 0) > 0) pool.push(id);
  }
  return pool;
}

function stableObjKey(obj: unknown): string {
  if (obj == null) return '';
  if (typeof obj !== 'object') return String(obj);
  const rec = obj as Record<string, unknown>;
  return Object.keys(rec)
    .sort()
    .map((k) => `${k}:${String(rec[k])}`)
    .join(',');
}

/**
 * 构建收藏品属性等价签名（1:1 复刻 mod 808875 R 函数）：
 * 属性/星级/联动完全同构的两件收藏品互换不会产生新评估开销。
 */
function buildEquivalenceSignatures(
  collectibles: Record<string, CollectibleEntryConfig>,
  loadout: LoadoutMap,
): Map<string, string> {
  const gearLinks: Array<[string, NonNullable<(typeof ITEM_COLLECTIBLE_LINKS)[keyof typeof ITEM_COLLECTIBLE_LINKS]>['collectibles']]> = [];
  for (const slot of Object.values(loadout)) {
    const link = ITEM_COLLECTIBLE_LINKS[slot.gearId as keyof typeof ITEM_COLLECTIBLE_LINKS];
    if (link?.collectibles) {
      gearLinks.push([`i:${slot.gearId}`, link.collectibles]);
    }
  }

  const dbTechLinks: Array<{
    tag: string;
    map: NonNullable<NonNullable<ReturnType<typeof getTechModeDatabaseEntry>>['collectibles']>;
  }> = [];
  const resTechLinks: Array<{
    tag: string;
    map: NonNullable<NonNullable<(typeof RESONANCE_STATS)[keyof typeof RESONANCE_STATS]>['collectibles']>;
  }> = [];
  for (const techId of ALL_TECH_PARTS) {
    const meta = TECH_PART_META[techId];
    for (const mode of meta.modes) {
      const dbEntry = getTechModeDatabaseEntry(techId, mode);
      if (dbEntry?.collectibles) {
        dbTechLinks.push({ tag: `t:${techId}:${mode}`, map: dbEntry.collectibles });
      }
      const resEntry = RESONANCE_STATS[mode];
      if (resEntry?.collectibles) {
        resTechLinks.push({ tag: `r:${mode}`, map: resEntry.collectibles });
      }
    }
  }

  const sigMap = new Map<string, string>();
  const allEligible: CollectibleId[] = [...LEGEND_COLLECTIBLE_IDS, ...CUSTOM_SET_EPIC_IDS];
  for (const id of allEligible) {
    const stars = collectibles[id]?.stars ?? 0;
    const def = COLLECTIBLE_DATABASE[id];
    const parts: string[] = [
      LEGEND_COLLECTIBLE_SET.has(id) ? 'L' : 'E',
      String(stars),
      stableObjKey(sumThresholdStats(def.stars, stars)),
    ];
    for (const [tag, map] of gearLinks) {
      const rule = map?.[id];
      if (!rule) continue;
      parts.push(`${tag}=${stableObjKey(sumThresholdStats(rule.stars, stars))}`);
    }
    for (const tl of dbTechLinks) {
      const rule = tl.map[id];
      if (!rule) continue;
      const val = lookupCumulativeStats(rule.stars, stars);
      if (val !== undefined) {
        parts.push(`${tl.tag}=${stableObjKey(val)}`);
      }
    }
    for (const tl of resTechLinks) {
      const rule = tl.map[id];
      if (!rule) continue;
      const val = lookupResonanceDpsStep(rule.stars, stars);
      if (val !== undefined) {
        parts.push(`${tl.tag}=${stableObjKey(val)}`);
      }
    }
    sigMap.set(id, JSON.stringify(parts));
  }
  return sigMap;
}

function buildEvaluator(
  loadout: LoadoutMap,
  baseContext: CombatContext,
  collectibles: Record<string, CollectibleEntryConfig>,
  sigMap: Map<string, string>,
): { evalSets: (sets: readonly CustomSetSlotState[]) => number; getEvalCount: () => number } {
  const fastEval = createCollectibleFastEvaluator(loadout, baseContext);
  const cache = new Map<string, number>();
  let evalCount = 0;

  const evalSets = (sets: readonly CustomSetSlotState[]): number => {
    let key = '';
    for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
      const def = CUSTOM_SET_DEFINITIONS[i];
      const entry = sets[i];
      if (!entry) {
        key += '|';
        continue;
      }
      const cols = entry.collectibles;
      let filled = 0;
      let legends = 0;
      for (let j = 0; j < cols.length; j++) {
        const c = cols[j];
        if (c && c !== COLLECTIBLE_NONE) {
          filled++;
          if (LEGEND_COLLECTIBLE_SET.has(c)) legends++;
        }
      }
      if (filled === def.size) {
        const lv = Math.max(0, Math.min(def.maxLevel, entry.level));
        const upSigs = cols
          .slice(0, lv)
          .filter((c) => Boolean(c) && c !== COLLECTIBLE_NONE)
          .map((c) => sigMap.get(c) ?? c)
          .sort();
        key += `${filled}/${legends}:${lv}:${upSigs.join(',')}|`;
      } else {
        key += `${filled}/${legends}|`;
      }
    }

    const hit = cache.get(key);
    if (hit !== undefined) return hit;

    evalCount++;
    const score = fastEval.evaluate(collectibles, sets);
    cache.set(key, score);
    return score;
  };

  return { evalSets, getEvalCount: () => evalCount };
}

function assemblePlacement(
  structure: readonly SetStructure[],
  upgraders: readonly string[][],
  plains: readonly string[][],
): CustomSetSlotState[] {
  return CUSTOM_SET_DEFINITIONS.map((def, i) => {
    const cols = Array<string>(def.size).fill(COLLECTIBLE_NONE);
    let idx = 0;
    for (let j = 0; j < upgraders[i].length && idx < def.size; j++) {
      cols[idx++] = upgraders[i][j];
    }
    for (let j = 0; j < plains[i].length && idx < def.size; j++) {
      cols[idx++] = plains[i][j];
    }
    return { level: structure[i].level, collectibles: cols };
  });
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 0x100000000;
  };
}

function shuffleWithRng<T>(arr: readonly T[], rng: () => number): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * 尽量保留原槽位索引以减少玩家操作改动（1:1 复刻 mod 808875 尾部最小扰动排布）
 */
function finalizeMinimalChurnPlacement(
  baselineSets: readonly CustomSetSlotState[],
  plan: readonly { depth: number; level: number; upgraders: string[] }[],
  pool: readonly CollectibleId[],
): CustomSetSlotState[] {
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const used = new Set<string>();
  for (let i = 0; i < setCount; i++) {
    for (const c of plan[i].upgraders) used.add(c);
  }

  const plainCap = (idx: number) => Math.max(0, plan[idx].depth - plan[idx].level);
  const plains: string[][] = Array.from({ length: setCount }, () => []);

  const remainingLegends = new Set<string>();
  for (const c of pool) {
    if (LEGEND_COLLECTIBLE_SET.has(c) && !used.has(c)) remainingLegends.add(c);
  }
  let totalPlainNeeded = 0;
  for (let i = 0; i < setCount; i++) {
    totalPlainNeeded += plainCap(i);
    for (const c of baselineSets[i]?.collectibles ?? []) {
      if (c && c !== COLLECTIBLE_NONE && LEGEND_COLLECTIBLE_SET.has(c) && !used.has(c)) {
        remainingLegends.add(c);
      }
    }
  }

  // 若红品不够填满全部普通槽，优先沿用原普通槽中的金品
  let nonLegendQuota = Math.max(0, totalPlainNeeded - remainingLegends.size);
  for (let i = 0; i < setCount && nonLegendQuota > 0; i++) {
    for (const c of baselineSets[i]?.collectibles ?? []) {
      if (nonLegendQuota <= 0 || plains[i].length >= plainCap(i)) break;
      if (
        c &&
        c !== COLLECTIBLE_NONE &&
        !LEGEND_COLLECTIBLE_SET.has(c) &&
        !used.has(c) &&
        pool.includes(c as CollectibleId)
      ) {
        plains[i].push(c);
        used.add(c);
        nonLegendQuota--;
      }
    }
  }

  // 沿用原普通槽中的红品
  for (let i = 0; i < setCount; i++) {
    for (const c of baselineSets[i]?.collectibles ?? []) {
      if (plains[i].length >= plainCap(i)) break;
      if (
        c &&
        c !== COLLECTIBLE_NONE &&
        LEGEND_COLLECTIBLE_SET.has(c) &&
        !used.has(c) &&
        pool.includes(c as CollectibleId)
      ) {
        plains[i].push(c);
        used.add(c);
      }
    }
  }

  // 补齐剩余普通槽（红品优先）
  const leftover = pool.filter((c) => !used.has(c));
  let ptr = 0;
  for (let i = 0; i < setCount; i++) {
    const cap = plainCap(i);
    while (plains[i].length < cap && ptr < leftover.length) {
      const next = leftover[ptr++];
      plains[i].push(next);
      used.add(next);
    }
  }

  // 逐组按原槽位索引稳定对齐
  return CUSTOM_SET_DEFINITIONS.map((def, i) => {
    const level = plan[i].level;
    const upgraders = plan[i].upgraders;
    const plainList = plains[i];
    const totalFill = level + plainList.length;
    const baseCols = baselineSets[i]?.collectibles ?? [];
    const result = Array<string>(def.size).fill(COLLECTIBLE_NONE);

    const upSet = new Set(upgraders);
    for (let j = 0; j < level; j++) {
      const orig = baseCols[j];
      if (orig && orig !== COLLECTIBLE_NONE && upSet.has(orig)) {
        result[j] = orig;
        upSet.delete(orig);
      }
    }
    const upRest = upgraders.filter((c) => upSet.has(c));
    let uPtr = 0;
    for (let j = 0; j < level; j++) {
      if (result[j] === COLLECTIBLE_NONE && uPtr < upRest.length) {
        result[j] = upRest[uPtr++];
      }
    }

    const plainSet = new Set(plainList);
    for (let j = level; j < totalFill; j++) {
      const orig = baseCols[j];
      if (orig && orig !== COLLECTIBLE_NONE && plainSet.has(orig)) {
        result[j] = orig;
        plainSet.delete(orig);
      }
    }
    const plainRest = plainList.filter((c) => plainSet.has(c));
    let pPtr = 0;
    for (let j = level; j < totalFill; j++) {
      if (result[j] === COLLECTIBLE_NONE && pPtr < plainRest.length) {
        result[j] = plainRest[pPtr++];
      }
    }

    return { level, collectibles: result };
  });
}

function optimizePlacementForStructure(
  structure: readonly SetStructure[],
  baselineSets: readonly CustomSetSlotState[],
  pool: readonly CollectibleId[],
  starsOf: (id: string) => number,
  evalSets: (sets: readonly CustomSetSlotState[]) => number,
  rng?: () => number,
): { customSets: CustomSetSlotState[]; multiplier: number } | null {
  const totalDepth = structure.reduce((acc, s) => acc + s.depth, 0);
  if (totalDepth > pool.length) return null;

  const poolSet = new Set<string>(pool);
  const cmpItem = (a: string, b: string) =>
    Number(LEGEND_COLLECTIBLE_SET.has(b)) - Number(LEGEND_COLLECTIBLE_SET.has(a)) ||
    starsOf(b) - starsOf(a) ||
    (a < b ? -1 : 1);

  const orderedPool = rng ? shuffleWithRng(pool, rng) : pool.slice().sort(cmpItem);
  const picked = new Set<string>();
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const buckets: string[][] = Array.from({ length: setCount }, () => []);

  if (!rng) {
    for (let i = 0; i < setCount; i++) {
      const cols = baselineSets[i]?.collectibles ?? [];
      for (let j = 0; j < cols.length && buckets[i].length < structure[i].depth; j++) {
        const c = cols[j];
        if (c && c !== COLLECTIBLE_NONE && poolSet.has(c) && !picked.has(c)) {
          buckets[i].push(c);
          picked.add(c);
        }
      }
    }
  }

  let ptr = 0;
  for (let i = 0; i < setCount; i++) {
    while (buckets[i].length < structure[i].depth && ptr < orderedPool.length) {
      const c = orderedPool[ptr++];
      if (!picked.has(c)) {
        buckets[i].push(c);
        picked.add(c);
      }
    }
  }

  const prevUpgradedSets: Set<string>[] = CUSTOM_SET_DEFINITIONS.map((def, i) => {
    const s = new Set<string>();
    const cols = baselineSets[i]?.collectibles ?? [];
    let filled = 0;
    for (const c of cols) if (c && c !== COLLECTIBLE_NONE) filled++;
    if (filled !== def.size) return s;
    const lv = Math.min(cols.length, baselineSets[i]?.level ?? 0);
    for (let j = 0; j < lv; j++) {
      const c = cols[j];
      if (c && c !== COLLECTIBLE_NONE) s.add(c);
    }
    return s;
  });

  const upgraders: string[][] = Array.from({ length: setCount }, () => []);
  const plains: string[][] = Array.from({ length: setCount }, () => []);
  for (let i = 0; i < setCount; i++) {
    const sortedBucket = rng
      ? shuffleWithRng(buckets[i], rng)
      : buckets[i]
          .slice()
          .sort(
            (a, b) =>
              Number(prevUpgradedSets[i].has(b)) - Number(prevUpgradedSets[i].has(a)) ||
              cmpItem(a, b),
          );
    upgraders[i] = sortedBucket.slice(0, structure[i].level);
    plains[i] = sortedBucket.slice(structure[i].level);
  }

  let bestScore = evalSets(assemblePlacement(structure, upgraders, plains));
  const unused = pool.filter((c) => !picked.has(c)) as string[];

  // 最多 6 轮 3 邻域局部搜索（1:1 复刻 mod 808875 K 函数）
  for (let round = 0; round < 6; round++) {
    let improved = false;

    // 邻域 1：强化槽 ↔ 未使用池
    for (let i = 0; i < setCount; i++) {
      for (let j = 0; j < upgraders[i].length; j++) {
        for (let k = 0; k < unused.length; k++) {
          const prev = upgraders[i][j];
          const cand = unused[k];
          upgraders[i][j] = cand;
          const score = evalSets(assemblePlacement(structure, upgraders, plains));
          if (score > bestScore * REL_EPS) {
            bestScore = score;
            unused[k] = prev;
            improved = true;
          } else {
            upgraders[i][j] = prev;
          }
        }
      }
    }

    // 邻域 2：跨组强化槽互换
    for (let i = 0; i < setCount; i++) {
      for (let j = i + 1; j < setCount; j++) {
        for (let a = 0; a < upgraders[i].length; a++) {
          for (let b = 0; b < upgraders[j].length; b++) {
            const tmp = upgraders[i][a];
            upgraders[i][a] = upgraders[j][b];
            upgraders[j][b] = tmp;
            const score = evalSets(assemblePlacement(structure, upgraders, plains));
            if (score > bestScore * REL_EPS) {
              bestScore = score;
              improved = true;
            } else {
              upgraders[j][b] = upgraders[i][a];
              upgraders[i][a] = tmp;
            }
          }
        }
      }
    }

    // 邻域 3：强化槽 ↔ 普通槽
    for (let i = 0; i < setCount; i++) {
      for (let a = 0; a < upgraders[i].length; a++) {
        for (let j = 0; j < setCount; j++) {
          for (let b = 0; b < plains[j].length; b++) {
            const uItem = upgraders[i][a];
            const pItem = plains[j][b];
            upgraders[i][a] = pItem;
            plains[j][b] = uItem;
            const score = evalSets(assemblePlacement(structure, upgraders, plains));
            if (score > bestScore * REL_EPS) {
              bestScore = score;
              improved = true;
            } else {
              upgraders[i][a] = uItem;
              plains[j][b] = pItem;
            }
          }
        }
      }
    }

    if (!improved) break;
  }

  const finalSets = finalizeMinimalChurnPlacement(
    baselineSets,
    structure.map((st, i) => ({ depth: st.depth, level: st.level, upgraders: upgraders[i] })),
    pool,
  );
  return { customSets: finalSets, multiplier: evalSets(finalSets) };
}

function polishPlacementMultiStart(
  structure: readonly SetStructure[],
  baselineSets: readonly CustomSetSlotState[],
  pool: readonly CollectibleId[],
  starsOf: (id: string) => number,
  evalSets: (sets: readonly CustomSetSlotState[]) => number,
  restarts: number,
  initial?: { customSets: CustomSetSlotState[]; multiplier: number },
): { customSets: CustomSetSlotState[]; multiplier: number } | null {
  let best =
    initial ?? optimizePlacementForStructure(structure, baselineSets, pool, starsOf, evalSets);
  let seed = 0x9e3779b9;
  for (let i = 0; i < structure.length; i++) {
    seed = (31 * seed + 17 * structure[i].depth + structure[i].level) >>> 0;
  }
  let stale = 0;
  for (let r = 0; r < restarts && stale < 5; r++) {
    const rng = mulberry32((seed + Math.imul(0x85ebca6b, r)) >>> 0);
    const trial = optimizePlacementForStructure(structure, baselineSets, pool, starsOf, evalSets, rng);
    if (trial && (!best || trial.multiplier > best.multiplier * REL_EPS)) {
      best = trial;
      stale = 0;
    } else {
      stale++;
    }
  }
  return best;
}

export function diffCustomSets(
  before: readonly CustomSetSlotState[],
  after: readonly CustomSetSlotState[],
): CustomSetDiffEntry[] {
  const bStruct = getStructures(before);
  const aStruct = getStructures(after);
  const changes: CustomSetDiffEntry[] = [];
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  for (let i = 0; i < setCount; i++) {
    const bCols = (before[i]?.collectibles ?? []).map((c) => c || COLLECTIBLE_NONE);
    const aCols = (after[i]?.collectibles ?? []).map((c) => c || COLLECTIBLE_NONE);
    const sameCols = bCols.length === aCols.length && bCols.every((c, idx) => c === aCols[idx]);
    if (!sameCols || bStruct[i].level !== aStruct[i].level) {
      changes.push({
        setIndex: i as 0 | 1 | 2 | 3 | 4,
        before: bCols,
        after: aCols,
        levelFrom: bStruct[i].level,
        levelTo: aStruct[i].level,
      });
    }
  }
  return changes;
}

/**
 * 同步免费重排当前已解锁自定义收藏组的摆放位置（1:1 复刻 mod 808875.S）
 */
export function reassignCustomSetsBest(params: {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  collectibles: Record<string, CollectibleEntryConfig>;
  currentCustomSets: readonly CustomSetSlotState[];
  restarts?: number;
}): {
  customSets: CustomSetSlotState[];
  changes: CustomSetDiffEntry[];
  baselineMultiplier: number;
  multiplier: number;
  improved: boolean;
} {
  const normalized = normalizeCustomSets(params.currentCustomSets);
  const structure = getStructures(normalized);
  const pool = getEligiblePool(params.collectibles);
  const sigMap = buildEquivalenceSignatures(params.collectibles, params.loadout);
  const { evalSets } = buildEvaluator(params.loadout, params.baseContext, params.collectibles, sigMap);
  const baselineMultiplier = evalSets(normalized);

  if (!structure.some((s) => s.level > 0) || pool.length === 0) {
    return {
      customSets: normalized,
      changes: [],
      baselineMultiplier,
      multiplier: baselineMultiplier,
      improved: false,
    };
  }

  const starsOf = (id: string) => params.collectibles[id]?.stars ?? 0;
  const best = polishPlacementMultiStart(
    structure,
    normalized,
    pool,
    starsOf,
    evalSets,
    params.restarts ?? 8,
  );
  if (!best || best.multiplier <= baselineMultiplier * REL_EPS) {
    return {
      customSets: normalized,
      changes: [],
      baselineMultiplier,
      multiplier: baselineMultiplier,
      improved: false,
    };
  }

  const changes = diffCustomSets(normalized, best.customSets);
  return {
    customSets: best.customSets,
    changes,
    baselineMultiplier,
    multiplier: best.multiplier,
    improved: changes.length > 0,
  };
}

/**
 * 异步时间片自定义收藏组优化器（支持开槽碎片 + 强化爱心预算与进度/暂停/取消）
 */
export async function runCustomSetsOptimizerAsync(
  input: CustomSetOptimizeInput,
  hooks: TimeSliceOptions & { onProgress?: (p: CustomSetOptimizeProgress) => void } = {},
): Promise<CustomSetOptimizeResult | null> {
  const startTime = nowMs();
  const shardsBudget = Math.max(0, Math.floor(input.shardsBudget));
  const heartsBudget = Math.max(0, Math.floor(input.heartsBudget));
  const topN = Math.max(1, input.topN ?? 6);
  const maxStructures = Math.max(50, input.maxStructures ?? 240);
  const polishRestarts = Math.max(2, input.polishRestarts ?? 8);

  const normalized = normalizeCustomSets(input.currentCustomSets);
  const baseStruct = getStructures(normalized);
  const pool = getEligiblePool(input.collectibles);
  const sigMap = buildEquivalenceSignatures(input.collectibles, input.loadout);
  const { evalSets, getEvalCount } = buildEvaluator(
    input.loadout,
    input.baseContext,
    input.collectibles,
    sigMap,
  );
  const starsOf = (id: string) => input.collectibles[id]?.stars ?? 0;
  const baselineMultiplier = evalSets(normalized);

  if (pool.length === 0) {
    hooks.onProgress?.({ phase: 'polish', percent: 100, evaluated: 0, elapsedMs: nowMs() - startTime });
    return {
      baselineMultiplier,
      candidates: [],
      elapsedMs: nowMs() - startTime,
      evaluated: 0,
    };
  }

  // 生成每组的可行 (depth, level) 选项（仅在当前进度上只增不减）
  const baseFits = baseStruct.reduce((acc, s) => acc + s.depth, 0) <= pool.length;
  const perSetOptions: SetStructure[][] = CUSTOM_SET_DEFINITIONS.map((def, i) => {
    const start = baseFits ? baseStruct[i] : { depth: 0, level: 0 };
    const opts: SetStructure[] = [];
    for (let d = start.depth; d <= def.size; d++) {
      if (d === def.size) {
        for (let lv = start.level; lv <= def.maxLevel; lv++) {
          opts.push({ depth: d, level: lv });
        }
      } else {
        opts.push({ depth: d, level: 0 });
      }
    }
    return opts;
  });

  interface EnumeratedStructure {
    structure: SetStructure[];
    shards: number;
    hearts: number;
    fill: number;
  }

  const validStructures: EnumeratedStructure[] = [];
  const cur: SetStructure[] = [];
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const dfs = (idx: number) => {
    if (idx === setCount) {
      let shardsCost = 0;
      let heartsCost = 0;
      let totalDepth = 0;
      let totalLevel = 0;
      for (let i = 0; i < setCount; i++) {
        shardsCost += Math.max(
          0,
          customSetsShardsForFilled(cur[i].depth) - customSetsShardsForFilled(baseStruct[i].depth),
        );
        heartsCost += Math.max(
          0,
          customSetsHeartsForLevel(cur[i].level) - customSetsHeartsForLevel(baseStruct[i].level),
        );
        totalDepth += cur[i].depth;
        totalLevel += cur[i].level;
      }
      if (shardsCost > shardsBudget || heartsCost > heartsBudget || totalDepth > pool.length) return;
      validStructures.push({
        structure: cur.map((x) => ({ ...x })),
        shards: shardsCost,
        hearts: heartsCost,
        fill: totalDepth + totalLevel,
      });
      return;
    }
    for (const opt of perSetOptions[idx]) {
      cur.push(opt);
      dfs(idx + 1);
      cur.pop();
    }
  };
  dfs(0);

  validStructures.sort((a, b) => b.fill - a.fill || a.hearts - b.hearts || a.shards - b.shards);
  const candidatesToScan = validStructures.slice(0, maxStructures);

  interface RawResult {
    customSets: CustomSetSlotState[];
    multiplier: number;
    shards: number;
    hearts: number;
    structure: SetStructure[];
  }

  const found: RawResult[] = [];
  const totalWork = Math.max(1, candidatesToScan.length);

  const result = await runGeneratorTimeSliced<CustomSetOptimizeResult>(function* () {
    for (let i = 0; i < candidatesToScan.length; i++) {
      const item = candidatesToScan[i];
      const res = optimizePlacementForStructure(
        item.structure,
        normalized,
        pool,
        starsOf,
        evalSets,
      );
      if (res && res.multiplier > baselineMultiplier * REL_EPS) {
        found.push({
          customSets: res.customSets,
          multiplier: res.multiplier,
          shards: item.shards,
          hearts: item.hearts,
          structure: item.structure,
        });
      }
      if (i % 8 === 0) {
        hooks.onProgress?.({
          phase: 'structure',
          percent: Math.min(82, Math.round(((i + 1) / totalWork) * 82)),
          evaluated: getEvalCount(),
          elapsedMs: nowMs() - startTime,
        });
      }
      yield;
    }

    found.sort((a, b) => b.multiplier - a.multiplier || a.hearts - b.hearts || a.shards - b.shards);

    const polishCount = Math.min(topN, found.length);
    for (let i = 0; i < polishCount; i++) {
      const item = found[i];
      const polished = polishPlacementMultiStart(
        item.structure,
        normalized,
        pool,
        starsOf,
        evalSets,
        polishRestarts,
        { customSets: item.customSets, multiplier: item.multiplier },
      );
      if (polished && polished.multiplier > item.multiplier * REL_EPS) {
        item.customSets = polished.customSets;
        item.multiplier = polished.multiplier;
      }
      hooks.onProgress?.({
        phase: 'polish',
        percent: 82 + Math.round(((i + 1) / Math.max(1, polishCount)) * 18),
        evaluated: getEvalCount(),
        elapsedMs: nowMs() - startTime,
      });
      yield;
    }

    found.sort((a, b) => b.multiplier - a.multiplier || a.hearts - b.hearts || a.shards - b.shards);

    const seenScores = new Set<string>();
    const topCandidates: CustomSetOptimizeCandidate[] = [];
    for (const item of found) {
      const changes = diffCustomSets(normalized, item.customSets);
      if (changes.length === 0) continue;
      const dedupKey = `${Math.round(item.multiplier * 1e4)}|${item.shards}|${item.hearts}`;
      if (seenScores.has(dedupKey)) continue;
      seenScores.add(dedupKey);
      topCandidates.push({
        customSets: item.customSets,
        changes,
        shards: item.shards,
        hearts: item.hearts,
        multiplier: item.multiplier,
        gainPercent:
          baselineMultiplier > 0
            ? ((item.multiplier - baselineMultiplier) / baselineMultiplier) * 100
            : 0,
      });
      if (topCandidates.length >= topN) break;
    }

    hooks.onProgress?.({
      phase: 'polish',
      percent: 100,
      evaluated: getEvalCount(),
      elapsedMs: nowMs() - startTime,
    });

    return {
      baselineMultiplier,
      candidates: topCandidates,
      elapsedMs: nowMs() - startTime,
      evaluated: getEvalCount(),
    };
  }, hooks);

  return result;
}

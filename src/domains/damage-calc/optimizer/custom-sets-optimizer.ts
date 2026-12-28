/**
 * 《弹壳特攻队》自定义收藏组优化器（5 组 5.5.0 官方数据 + 全量合规史诗/限定等价类凑数 + 5 邻域跨组归拢）
 *
 * 支持两种模式：
 * 1. 免费重排（reassignCustomSetsBest / 0 预算）：优化当前已开槽与强化等级下的红品集中度与 1.33× 强化位；
 * 2. 预算优化（runCustomSetsOptimizerAsync）：在收藏之心（开槽）与高级收藏之心（强化 level）预算内，
 *    按 5 组精确槽位/强化上界 DP 排序候选结构 -> 5 邻域等价类剪枝局部搜索 -> 零扰动保真排布 -> 多起点打磨。
 */

import {
  COLLECTIBLE_DATABASE,
  CUSTOM_SET_ELIGIBLE_IDS,
  LEGEND_COLLECTIBLE_SET,
  customSetsHeartsForLevel,
  customSetsShardsForFilled,
  type CollectibleId,
} from '../constants/collectible-database';
import {
  CUSTOM_SET_ADVANCED_THRESHOLDS,
  CUSTOM_SET_DEFINITIONS,
  ITEM_COLLECTIBLE_LINKS,
} from '../constants/collectible-sets';
import {
  ALL_TECH_PARTS,
  TECH_PART_META,
  getTechModeDatabaseEntry,
  lookupCumulativeStats,
  type TechModeId,
  type TechPartId,
} from '../constants/tech-database';
import { RESONANCE_STATS, lookupResonanceDpsStep } from '../constants/tech-resonance-stats';
import {
  COLLECTIBLE_NONE,
  type CustomSetEntryLike,
} from '../engine/collectible-eval';
import {
  createCollectibleFastEvaluator,
  type CollectibleFastEvaluator,
} from '../engine/collectible-fast-evaluator';
import {
  type CombatContext,
  type LoadoutMap,
} from '../engine/multiplier';
import { sumThresholdStats } from '../engine/stat-vector';
import { collectDeployedTechItems } from '../engine/tech-eval';
import type { StatMap } from '../constants/gear-whitelist';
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

export interface CustomSetStructurePoint {
  depth: number;
  level: number;
}

export interface CustomSetOptimizeResult {
  baselineMultiplier: number;
  candidates: CustomSetOptimizeCandidate[];
  elapsedMs: number;
  evaluated: number;
  /** 在不限制当前已拥有收藏品总数的前提下，预算可支撑的最高价值结构（供联合优化判断开 1★ 新红填槽） */
  maxAffordableStructure?: CustomSetStructurePoint[];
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
  /** 可选复用外部已构建的快速求值器（联合优化单 Worker 共享，避免重复预编译） */
  fastEvaluator?: CollectibleFastEvaluator;
}

interface SetStructure {
  depth: number;
  level: number;
}

interface EquivalenceInfo {
  sigMap: Map<string, string>;
  sigIdMap: Map<string, number>;
  hasUpgradeBonus: Set<string>;
  numSigs: number;
}

const REL_EPS = 1 + 1e-9;
const MAX_TOTAL_CUSTOM_SLOTS = CUSTOM_SET_DEFINITIONS.reduce((acc, d) => acc + d.size, 0);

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
      collectibles: s
        ? s.collectibles.slice()
        : Array<string>(CUSTOM_SET_DEFINITIONS[i].size).fill(COLLECTIBLE_NONE),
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

function stableObjKey(obj: unknown): string {
  if (obj == null) return '';
  if (typeof obj !== 'object') return String(obj);
  const rec = obj as Record<string, unknown>;
  const keys = Object.keys(rec);
  if (keys.length === 0) return '';
  keys.sort();
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = rec[k];
    if (v === 0 || v === undefined) continue;
    if (out) out += ',';
    out += `${k}:${String(v)}`;
  }
  return out;
}

function sumOwnAtkPct(table: Partial<Record<number, number>> | undefined, stars: number): number {
  if (!table || stars <= 0) return 0;
  let pct = 0;
  for (const [lvStr, val] of Object.entries(table)) {
    if (typeof val === 'number' && Number(lvStr) <= stars) pct += val;
  }
  return pct;
}

/**
 * 为全部 135 件可入自定义组的收藏品（36 传奇 + 40 史诗 + 59 限定）构建精确等价签名：
 * 同一等价类（品质档位、星数、自身词条、当前穿戴装备与已装配科技联动完全相同）在任意槽位可无损互换。
 */
function buildEquivalenceInfo(
  collectibles: Record<string, CollectibleEntryConfig>,
  loadout: LoadoutMap,
  baseContext: CombatContext,
): EquivalenceInfo {
  const gearLinks: Array<
    [
      string,
      NonNullable<(typeof ITEM_COLLECTIBLE_LINKS)[keyof typeof ITEM_COLLECTIBLE_LINKS]>['collectibles'],
    ]
  > = [];
  for (const slot of Object.values(loadout)) {
    const link = ITEM_COLLECTIBLE_LINKS[slot.gearId as keyof typeof ITEM_COLLECTIBLE_LINKS];
    if (link?.collectibles) {
      gearLinks.push([`i:${slot.gearId}`, link.collectibles]);
    }
  }

  const activeTechModes: Array<{ techId: TechPartId; mode: TechModeId }> = [];
  const seenTechMode = new Set<string>();
  const addTechMode = (techId: TechPartId, mode: TechModeId) => {
    const k = `${techId}:${mode}`;
    if (!seenTechMode.has(k)) {
      seenTechMode.add(k);
      activeTechModes.push({ techId, mode });
    }
  };

  const techsMap = baseContext.accountProfile?.techs;
  if (techsMap) {
    for (const item of collectDeployedTechItems(techsMap)) {
      addTechMode(item.techId, item.mode);
    }
    for (const [techId, entry] of Object.entries(techsMap)) {
      if (!entry || !entry.deployed) continue;
      const meta = TECH_PART_META[techId as TechPartId];
      if (!meta) continue;
      for (const mode of meta.modes) {
        addTechMode(techId as TechPartId, mode);
      }
    }
  } else {
    for (const techId of ALL_TECH_PARTS) {
      for (const mode of TECH_PART_META[techId].modes) {
        addTechMode(techId, mode);
      }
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
  for (const { techId, mode } of activeTechModes) {
    const dbEntry = getTechModeDatabaseEntry(techId, mode);
    if (dbEntry?.collectibles) {
      dbTechLinks.push({ tag: `t:${techId}:${mode}`, map: dbEntry.collectibles });
    }
    const resEntry = RESONANCE_STATS[mode];
    if (resEntry?.collectibles) {
      resTechLinks.push({ tag: `r:${mode}`, map: resEntry.collectibles });
    }
  }

  const sigMap = new Map<string, string>();
  const sigIdMap = new Map<string, number>();
  const uniqueSigToId = new Map<string, number>();
  const hasUpgradeBonus = new Set<string>();

  for (const id of CUSTOM_SET_ELIGIBLE_IDS) {
    const stars = collectibles[id]?.stars ?? 0;
    const def = COLLECTIBLE_DATABASE[id];
    const selfKey = stars > 0 ? stableObjKey(sumThresholdStats(def.stars, stars)) : '';
    const parts: string[] = [
      LEGEND_COLLECTIBLE_SET.has(id) ? 'L' : 'E',
      String(stars),
      selfKey,
    ];
    let upgradeRelevant = selfKey.length > 0;

    if (stars > 0) {
      for (const [tag, map] of gearLinks) {
        const rule = map?.[id];
        if (!rule) continue;
        const stKey = stableObjKey(sumThresholdStats(rule.stars, stars));
        const atkPct = sumOwnAtkPct(rule.ownAtkPercent, stars);
        if (stKey || atkPct > 0) {
          parts.push(`${tag}=${stKey}/${atkPct}`);
          upgradeRelevant = true;
        }
      }
      for (const tl of dbTechLinks) {
        const rule = tl.map[id];
        if (!rule) continue;
        const val = lookupCumulativeStats(rule.stars, stars);
        const vk = stableObjKey(val);
        if (vk) {
          parts.push(`${tl.tag}=${vk}`);
          upgradeRelevant = true;
        }
      }
      for (const tl of resTechLinks) {
        const rule = tl.map[id];
        if (!rule) continue;
        const val = lookupResonanceDpsStep(rule.stars, stars);
        const vk = stableObjKey(val);
        if (vk) {
          parts.push(`${tl.tag}=${vk}`);
          upgradeRelevant = true;
        }
      }
    }

    if (upgradeRelevant) hasUpgradeBonus.add(id);
    const sig = parts.join(';');
    sigMap.set(id, sig);
    let sid = uniqueSigToId.get(sig);
    if (sid === undefined) {
      sid = uniqueSigToId.size;
      uniqueSigToId.set(sig, sid);
    }
    sigIdMap.set(id, sid);
  }

  return {
    sigMap,
    sigIdMap,
    hasUpgradeBonus,
    numSigs: uniqueSigToId.size,
  };
}

/**
 * 构建全量已拥有候选池（传奇 + 全部史诗 + 限定），并对无强化差异的纯凑数史诗/限定按等价类截断至最大槽位需求，
 * 既保证红品不足玩家能用任意史诗/限定填满 36 槽激活强化，又避免冗余等价件拖慢局部搜索。
 */
function buildCompactEligiblePool(
  collectibles: Record<string, CollectibleEntryConfig>,
  baselineSets: readonly CustomSetSlotState[],
  eqInfo: EquivalenceInfo,
): CollectibleId[] {
  const inBaseline = new Set<string>();
  for (const s of baselineSets) {
    for (const c of s?.collectibles ?? []) {
      if (c && c !== COLLECTIBLE_NONE) inBaseline.add(c);
    }
  }

  const owned: CollectibleId[] = [];
  for (const id of CUSTOM_SET_ELIGIBLE_IDS) {
    if ((collectibles[id]?.stars ?? 0) > 0) {
      owned.push(id);
    }
  }

  owned.sort((a, b) => {
    const legDiff = Number(LEGEND_COLLECTIBLE_SET.has(b)) - Number(LEGEND_COLLECTIBLE_SET.has(a));
    if (legDiff !== 0) return legDiff;
    const bonusDiff = Number(eqInfo.hasUpgradeBonus.has(b)) - Number(eqInfo.hasUpgradeBonus.has(a));
    if (bonusDiff !== 0) return bonusDiff;
    const baseDiff = Number(inBaseline.has(b)) - Number(inBaseline.has(a));
    if (baseDiff !== 0) return baseDiff;
    const starDiff = (collectibles[b]?.stars ?? 0) - (collectibles[a]?.stars ?? 0);
    if (starDiff !== 0) return starDiff;
    return a < b ? -1 : 1;
  });

  const pool: CollectibleId[] = [];
  const sigCounts = new Int32Array(eqInfo.numSigs);
  let legendOwnedCount = 0;
  for (const id of owned) {
    if (LEGEND_COLLECTIBLE_SET.has(id)) legendOwnedCount++;
  }
  const maxNonLegendPerClass = Math.max(8, MAX_TOTAL_CUSTOM_SLOTS - legendOwnedCount + 4);

  for (const id of owned) {
    if (LEGEND_COLLECTIBLE_SET.has(id) || inBaseline.has(id) || eqInfo.hasUpgradeBonus.has(id)) {
      pool.push(id);
      const sid = eqInfo.sigIdMap.get(id) ?? 0;
      sigCounts[sid]++;
      continue;
    }
    const sid = eqInfo.sigIdMap.get(id) ?? 0;
    if (sigCounts[sid] < maxNonLegendPerClass && pool.length < MAX_TOTAL_CUSTOM_SLOTS + 12) {
      pool.push(id);
      sigCounts[sid]++;
    }
  }

  return pool;
}

function buildEvaluator(
  loadout: LoadoutMap,
  baseContext: CombatContext,
  collectibles: Record<string, CollectibleEntryConfig>,
  eqInfo: EquivalenceInfo,
  sharedFastEval?: CollectibleFastEvaluator,
): { evalSets: (sets: readonly CustomSetSlotState[]) => number; getEvalCount: () => number } {
  const fastEval = sharedFastEval ?? createCollectibleFastEvaluator(loadout, baseContext);
  const evalFixed = fastEval.bindFixedCollectibles(collectibles);
  const cache = new Map<string, number>();
  const upBuf = new Int32Array(16);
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
      for (let j = 0; j < def.size && j < cols.length; j++) {
        const c = cols[j];
        if (c && c !== COLLECTIBLE_NONE) {
          filled++;
          if (LEGEND_COLLECTIBLE_SET.has(c)) legends++;
        }
      }
      if (filled === def.size) {
        const lv = Math.max(0, Math.min(def.maxLevel, entry.level));
        if (lv > 0) {
          let uLen = 0;
          for (let j = 0; j < lv && j < cols.length; j++) {
            const c = cols[j];
            if (c && c !== COLLECTIBLE_NONE) {
              upBuf[uLen++] = eqInfo.sigIdMap.get(c) ?? -1;
            }
          }
          // 小数组插入排序（lv <= 8，零临时数组分配）
          for (let a = 1; a < uLen; a++) {
            const v = upBuf[a];
            let b = a - 1;
            while (b >= 0 && upBuf[b] > v) {
              upBuf[b + 1] = upBuf[b];
              b--;
            }
            upBuf[b + 1] = v;
          }
          let upStr = '';
          for (let a = 0; a < uLen; a++) {
            if (a > 0) upStr += ',';
            upStr += String(upBuf[a]);
          }
          key += `${filled}/${legends}:${lv}:${upStr}|`;
        } else {
          key += `${filled}/${legends}:0|`;
        }
      } else {
        key += `${filled}/${legends}|`;
      }
    }

    const hit = cache.get(key);
    if (hit !== undefined) return hit;

    evalCount++;
    const score = evalFixed(sets);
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
 * 严格保留每组已优化的强化槽集合与普通槽「红品数 / 非红品数」配额，同时最大化复用原槽位下标以减少玩家搬运步数。
 */
function finalizeMinimalChurnPlacement(
  baselineSets: readonly CustomSetSlotState[],
  plan: readonly { depth: number; level: number; upgraders: string[]; plains: string[] }[],
  pool: readonly CollectibleId[],
): CustomSetSlotState[] {
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const poolSet = new Set<string>(pool);
  const used = new Set<string>();

  for (let i = 0; i < setCount; i++) {
    for (const c of plan[i].upgraders) used.add(c);
  }

  const wantPlainLeg = new Int32Array(setCount);
  const wantPlainNonLeg = new Int32Array(setCount);
  for (let i = 0; i < setCount; i++) {
    let leg = 0;
    let nonLeg = 0;
    for (const c of plan[i].plains) {
      if (LEGEND_COLLECTIBLE_SET.has(c)) leg++;
      else nonLeg++;
    }
    wantPlainLeg[i] = leg;
    wantPlainNonLeg[i] = nonLeg;
  }

  const assignedPlains: string[][] = Array.from({ length: setCount }, () => []);

  // 1. 优先保留原组内相同品质类型的未占用收藏品
  for (let i = 0; i < setCount; i++) {
    for (const c of baselineSets[i]?.collectibles ?? []) {
      if (!c || c === COLLECTIBLE_NONE || used.has(c) || !poolSet.has(c)) continue;
      if (LEGEND_COLLECTIBLE_SET.has(c)) {
        if (wantPlainLeg[i] > 0) {
          assignedPlains[i].push(c);
          used.add(c);
          wantPlainLeg[i]--;
        }
      } else if (wantPlainNonLeg[i] > 0) {
        assignedPlains[i].push(c);
        used.add(c);
        wantPlainNonLeg[i]--;
      }
    }
  }

  // 2. 从该组优化得到的 plains 自身优先取剩余未分配项，最后从全局池补齐相同品质配额
  const leftoverLegends: string[] = [];
  const leftoverNonLegends: string[] = [];
  for (let i = 0; i < setCount; i++) {
    for (const c of plan[i].plains) {
      if (!c || used.has(c)) continue;
      if (LEGEND_COLLECTIBLE_SET.has(c) && wantPlainLeg[i] > 0) {
        assignedPlains[i].push(c);
        used.add(c);
        wantPlainLeg[i]--;
      } else if (!LEGEND_COLLECTIBLE_SET.has(c) && wantPlainNonLeg[i] > 0) {
        assignedPlains[i].push(c);
        used.add(c);
        wantPlainNonLeg[i]--;
      }
    }
  }
  for (const c of pool) {
    if (used.has(c)) continue;
    if (LEGEND_COLLECTIBLE_SET.has(c)) leftoverLegends.push(c);
    else leftoverNonLegends.push(c);
  }
  let legPtr = 0;
  let nonLegPtr = 0;
  for (let i = 0; i < setCount; i++) {
    while (wantPlainLeg[i] > 0 && legPtr < leftoverLegends.length) {
      const c = leftoverLegends[legPtr++];
      assignedPlains[i].push(c);
      used.add(c);
      wantPlainLeg[i]--;
    }
    while (wantPlainNonLeg[i] > 0 && nonLegPtr < leftoverNonLegends.length) {
      const c = leftoverNonLegends[nonLegPtr++];
      assignedPlains[i].push(c);
      used.add(c);
      wantPlainNonLeg[i]--;
    }
  }

  // 3. 逐组按原槽位索引稳定对齐（强化槽对齐 0..level-1，普通槽对齐 level..totalFill-1）
  return CUSTOM_SET_DEFINITIONS.map((def, i) => {
    const level = plan[i].level;
    const upgraders = plan[i].upgraders;
    const plainList = assignedPlains[i];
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
  eqInfo: EquivalenceInfo,
  evalSets: (sets: readonly CustomSetSlotState[]) => number,
  rng?: () => number,
): { customSets: CustomSetSlotState[]; multiplier: number } | null {
  const totalDepth = structure.reduce((acc, s) => acc + s.depth, 0);
  if (totalDepth > pool.length) return null;

  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const cmpItem = (a: string, b: string) =>
    Number(LEGEND_COLLECTIBLE_SET.has(b)) - Number(LEGEND_COLLECTIBLE_SET.has(a)) ||
    Number(eqInfo.hasUpgradeBonus.has(b)) - Number(eqInfo.hasUpgradeBonus.has(a)) ||
    starsOf(b) - starsOf(a) ||
    (a < b ? -1 : 1);

  const orderedPool = rng ? shuffleWithRng(pool, rng) : pool.slice().sort(cmpItem);
  const picked = new Set<string>();
  const buckets: string[][] = Array.from({ length: setCount }, () => []);

  // 启发式初始化：非随机轮按高槽位组（8 槽组优先于 4 槽组）优先分配红品，天然倾向凑满 8 红高档位
  const initSetOrder = [0, 1, 2, 3, 4].sort(
    (a, b) =>
      structure[b].depth - structure[a].depth ||
      structure[b].level - structure[a].level ||
      a - b,
  );

  if (!rng) {
    const poolSet = new Set<string>(pool);
    // 先保留原组中的红品（按大槽组优先），避免初始把金品锁死在 8 槽组
    for (const i of initSetOrder) {
      const cols = baselineSets[i]?.collectibles ?? [];
      for (let j = 0; j < cols.length && buckets[i].length < structure[i].depth; j++) {
        const c = cols[j];
        if (c && c !== COLLECTIBLE_NONE && LEGEND_COLLECTIBLE_SET.has(c) && poolSet.has(c) && !picked.has(c)) {
          buckets[i].push(c);
          picked.add(c);
        }
      }
    }
  }

  let ptr = 0;
  for (const i of rng ? [0, 1, 2, 3, 4] : initSetOrder) {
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
  const triedSigs = new Uint8Array(eqInfo.numSigs);
  const sigOf = (id: string) => eqInfo.sigIdMap.get(id) ?? 0;

  // 最多 6 轮 5 邻域等价类剪枝局部搜索
  for (let round = 0; round < 6; round++) {
    let improved = false;

    // 邻域 4（极低开销前置）：普通槽非红品 ↔ 未使用池红品（普通槽内红品恒优于非红品）
    for (let i = 0; i < setCount; i++) {
      for (let b = 0; b < plains[i].length; b++) {
        if (LEGEND_COLLECTIBLE_SET.has(plains[i][b])) continue;
        let legUnusedIdx = -1;
        for (let k = 0; k < unused.length; k++) {
          if (LEGEND_COLLECTIBLE_SET.has(unused[k])) {
            legUnusedIdx = k;
            break;
          }
        }
        if (legUnusedIdx < 0) break;
        const prev = plains[i][b];
        plains[i][b] = unused[legUnusedIdx];
        const score = evalSets(assemblePlacement(structure, upgraders, plains));
        if (score > bestScore * REL_EPS) {
          bestScore = score;
          unused[legUnusedIdx] = prev;
          improved = true;
        } else {
          plains[i][b] = prev;
        }
      }
    }

    // 邻域 5：跨组普通槽多步红品归拢（例如 6+6 -> 8+4 或 5+5 -> 8+2，一次性跨越中间低谷档位）
    for (let i = 0; i < setCount; i++) {
      for (let j = 0; j < setCount; j++) {
        if (i === j || plains[i].length === 0 || plains[j].length === 0) continue;
        const nonLegI: number[] = [];
        const legJ: number[] = [];
        for (let a = 0; a < plains[i].length; a++) {
          if (!LEGEND_COLLECTIBLE_SET.has(plains[i][a])) nonLegI.push(a);
        }
        for (let b = 0; b < plains[j].length; b++) {
          if (LEGEND_COLLECTIBLE_SET.has(plains[j][b])) legJ.push(b);
        }
        const maxT = Math.min(nonLegI.length, legJ.length);
        if (maxT === 0) continue;

        let bestT = 0;
        let bestTransferScore = bestScore;
        for (let t = 1; t <= maxT; t++) {
          const idxI = nonLegI[t - 1];
          const idxJ = legJ[t - 1];
          const tmp = plains[i][idxI];
          plains[i][idxI] = plains[j][idxJ];
          plains[j][idxJ] = tmp;
          const score = evalSets(assemblePlacement(structure, upgraders, plains));
          if (score > bestTransferScore * REL_EPS) {
            bestTransferScore = score;
            bestT = t;
          }
        }
        // 回滚多余步数，仅保留最优步数 bestT
        for (let t = maxT; t > bestT; t--) {
          const idxI = nonLegI[t - 1];
          const idxJ = legJ[t - 1];
          const tmp = plains[i][idxI];
          plains[i][idxI] = plains[j][idxJ];
          plains[j][idxJ] = tmp;
        }
        if (bestT > 0) {
          bestScore = bestTransferScore;
          improved = true;
        }
      }
    }

    // 邻域 1：强化槽 ↔ 未使用池（按等价签名 O(1) 跳过同构候选）
    for (let i = 0; i < setCount; i++) {
      for (let j = 0; j < upgraders[i].length; j++) {
        triedSigs.fill(0);
        triedSigs[sigOf(upgraders[i][j])] = 1;
        for (let k = 0; k < unused.length; k++) {
          const cand = unused[k];
          const cSig = sigOf(cand);
          if (triedSigs[cSig]) continue;
          triedSigs[cSig] = 1;
          const prev = upgraders[i][j];
          upgraders[i][j] = cand;
          const score = evalSets(assemblePlacement(structure, upgraders, plains));
          if (score > bestScore * REL_EPS) {
            bestScore = score;
            unused[k] = prev;
            improved = true;
            triedSigs.fill(0);
            triedSigs[cSig] = 1;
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
            if (sigOf(upgraders[i][a]) === sigOf(upgraders[j][b])) continue;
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

    // 邻域 3：强化槽 ↔ 普通槽（含同组与跨组，按等价签名去重）
    for (let i = 0; i < setCount; i++) {
      for (let a = 0; a < upgraders[i].length; a++) {
        for (let j = 0; j < setCount; j++) {
          if (plains[j].length === 0) continue;
          triedSigs.fill(0);
          triedSigs[sigOf(upgraders[i][a])] = 1;
          for (let b = 0; b < plains[j].length; b++) {
            const pItem = plains[j][b];
            const pSig = sigOf(pItem);
            if (triedSigs[pSig]) continue;
            triedSigs[pSig] = 1;
            const uItem = upgraders[i][a];
            upgraders[i][a] = pItem;
            plains[j][b] = uItem;
            const score = evalSets(assemblePlacement(structure, upgraders, plains));
            if (score > bestScore * REL_EPS) {
              bestScore = score;
              improved = true;
              triedSigs.fill(0);
              triedSigs[pSig] = 1;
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
    structure.map((st, i) => ({
      depth: st.depth,
      level: st.level,
      upgraders: upgraders[i],
      plains: plains[i],
    })),
    pool,
  );
  const finalScore = evalSets(finalSets);
  if (finalScore + 1e-9 < bestScore) {
    const rawSets = assemblePlacement(structure, upgraders, plains);
    return { customSets: rawSets, multiplier: bestScore };
  }
  return { customSets: finalSets, multiplier: finalScore };
}

function polishPlacementMultiStart(
  structure: readonly SetStructure[],
  baselineSets: readonly CustomSetSlotState[],
  pool: readonly CollectibleId[],
  starsOf: (id: string) => number,
  eqInfo: EquivalenceInfo,
  evalSets: (sets: readonly CustomSetSlotState[]) => number,
  restarts: number,
  initial?: { customSets: CustomSetSlotState[]; multiplier: number },
): { customSets: CustomSetSlotState[]; multiplier: number } | null {
  let best =
    initial ?? optimizePlacementForStructure(structure, baselineSets, pool, starsOf, eqInfo, evalSets);
  let seed = 0x9e3779b9;
  for (let i = 0; i < structure.length; i++) {
    seed = (31 * seed + 17 * structure[i].depth + structure[i].level) >>> 0;
  }
  let stale = 0;
  for (let r = 0; r < restarts && stale < 5; r++) {
    const rng = mulberry32((seed + Math.imul(0x85ebca6b, r)) >>> 0);
    const trial = optimizePlacementForStructure(
      structure,
      baselineSets,
      pool,
      starsOf,
      eqInfo,
      evalSets,
      rng,
    );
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

function statMapHeuristicValue(map: StatMap | undefined): number {
  if (!map) return 0;
  let score = 0;
  for (const [k, v] of Object.entries(map)) {
    if (typeof v !== 'number' || v <= 0) continue;
    if (k === 'atkFinal') score += v;
    else if (k === 'damageBoss') score += v * 2200;
    else if (k === 'critDamage' || k === 'skillDamage') score += v * 1400;
    else score += v * 900;
  }
  return score;
}

/**
 * 预编译每组各槽数 / 强化等级的精确收益上界查表，避免廉价低阶槽（+800 终攻）在结构截断时挤掉第 7/8 槽（+32000/+64000 终攻）
 */
const PRECOMPILED_EPIC_PREFIX_VALUE: readonly Float64Array[] = CUSTOM_SET_DEFINITIONS.map((def) => {
  const arr = new Float64Array(def.size + 1);
  for (let k = 1; k <= def.size; k++) {
    arr[k] = arr[k - 1] + statMapHeuristicValue(def.epic[k]);
  }
  return arr;
});

const PRECOMPILED_LEGEND_EXTRA_PREFIX: readonly Float64Array[] = CUSTOM_SET_DEFINITIONS.map((def) => {
  const arr = new Float64Array(def.size + 1);
  for (let k = 1; k <= def.size; k++) {
    const legVal = statMapHeuristicValue(def.legend[k]);
    const epicVal = statMapHeuristicValue(def.epic[k]);
    arr[k] = arr[k - 1] + Math.max(0, legVal - epicVal);
  }
  return arr;
});

const PRECOMPILED_LEVEL_UPPER_VALUE: readonly Float64Array[] = CUSTOM_SET_DEFINITIONS.map((def) => {
  const arr = new Float64Array(def.maxLevel + 1);
  for (let m = 1; m <= def.maxLevel; m++) {
    const req = CUSTOM_SET_ADVANCED_THRESHOLDS[m - 1];
    arr[m] = arr[m - 1] + statMapHeuristicValue(def.advanced[req]) + 16000;
  }
  return arr;
});

function estimateStructureUpperBound(
  struct: readonly SetStructure[],
  ownedLegendCount: number,
): number {
  let baseEpicSum = 0;
  let levelSum = 0;
  // 5 组背包 DP：把 ownedLegendCount 件红品分配给 5 组（每组 0..struct[i].depth 件）的最大传奇额外收益
  const maxL = Math.min(ownedLegendCount, MAX_TOTAL_CUSTOM_SLOTS);
  const dp = new Float64Array(maxL + 1);
  let capSoFar = 0;

  for (let i = 0; i < struct.length; i++) {
    const d = struct[i].depth;
    const lv = struct[i].level;
    baseEpicSum += PRECOMPILED_EPIC_PREFIX_VALUE[i][d];
    levelSum += PRECOMPILED_LEVEL_UPPER_VALUE[i][lv];
    if (d === 0 || maxL === 0) continue;

    const extraArr = PRECOMPILED_LEGEND_EXTRA_PREFIX[i];
    const maxTake = Math.min(d, maxL);
    const nextCap = Math.min(maxL, capSoFar + maxTake);
    for (let tot = nextCap; tot >= 1; tot--) {
      let best = dp[tot];
      const hi = Math.min(maxTake, tot);
      for (let take = 1; take <= hi; take++) {
        const cand = dp[tot - take] + extraArr[take];
        if (cand > best) best = cand;
      }
      dp[tot] = best;
    }
    capSoFar = nextCap;
  }

  return baseEpicSum + levelSum + dp[capSoFar];
}

/**
 * 同步免费重排当前已解锁自定义收藏组的摆放位置（支持 Lv.0 跨组红品归拢与 1.33× 强化位重排）
 */
export function reassignCustomSetsBest(params: {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  collectibles: Record<string, CollectibleEntryConfig>;
  currentCustomSets: readonly CustomSetSlotState[];
  restarts?: number;
  fastEvaluator?: CollectibleFastEvaluator;
}): {
  customSets: CustomSetSlotState[];
  changes: CustomSetDiffEntry[];
  baselineMultiplier: number;
  multiplier: number;
  improved: boolean;
} {
  const normalized = normalizeCustomSets(params.currentCustomSets);
  const structure = getStructures(normalized);
  const eqInfo = buildEquivalenceInfo(params.collectibles, params.loadout, params.baseContext);
  const pool = buildCompactEligiblePool(params.collectibles, normalized, eqInfo);
  const { evalSets } = buildEvaluator(
    params.loadout,
    params.baseContext,
    params.collectibles,
    eqInfo,
    params.fastEvaluator,
  );
  const baselineMultiplier = evalSets(normalized);

  if (!structure.some((s) => s.depth > 0) || pool.length === 0) {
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
    eqInfo,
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
 * 异步时间片自定义收藏组优化器（支持开槽收藏之心 + 强化高级收藏之心预算与进度/暂停/取消）
 */
export async function runCustomSetsOptimizerAsync(
  input: CustomSetOptimizeInput,
  hooks: TimeSliceOptions & { onProgress?: (p: CustomSetOptimizeProgress) => void } = {},
): Promise<CustomSetOptimizeResult | null> {
  const startTime = nowMs();
  const shardsBudget = Math.max(0, Math.floor(input.shardsBudget));
  const heartsBudget = Math.max(0, Math.floor(input.heartsBudget));
  const topN = Math.max(1, input.topN ?? 6);
  const maxStructures = Math.max(50, input.maxStructures ?? 320);
  const polishRestarts = Math.max(2, input.polishRestarts ?? 8);

  const normalized = normalizeCustomSets(input.currentCustomSets);
  const baseStruct = getStructures(normalized);
  const eqInfo = buildEquivalenceInfo(input.collectibles, input.loadout, input.baseContext);
  const pool = buildCompactEligiblePool(input.collectibles, normalized, eqInfo);
  const { evalSets, getEvalCount } = buildEvaluator(
    input.loadout,
    input.baseContext,
    input.collectibles,
    eqInfo,
    input.fastEvaluator,
  );
  const starsOf = (id: string) => input.collectibles[id]?.stars ?? 0;
  const baselineMultiplier = evalSets(normalized);

  let ownedLegendCount = 0;
  for (const id of pool) {
    if (LEGEND_COLLECTIBLE_SET.has(id)) ownedLegendCount++;
  }

  // 生成每组的可行 (depth, level) 选项（仅在当前进度上只增不减，带单项增量成本供 DFS 剪枝）
  const baseFits = baseStruct.reduce((acc, s) => acc + s.depth, 0) <= pool.length;
  interface OptionWithCost {
    depth: number;
    level: number;
    shardsCost: number;
    heartsCost: number;
    orderIdx: number;
  }
  const perSetOptions: OptionWithCost[][] = CUSTOM_SET_DEFINITIONS.map((def, i) => {
    const start = baseFits ? baseStruct[i] : { depth: 0, level: 0 };
    const baseShards = customSetsShardsForFilled(baseStruct[i].depth, i);
    const baseHearts = customSetsHeartsForLevel(baseStruct[i].level);
    const opts: OptionWithCost[] = [];
    let orderIdx = 0;
    for (let d = start.depth; d <= def.size; d++) {
      const sCost = Math.max(0, customSetsShardsForFilled(d, i) - baseShards);
      if (sCost > shardsBudget) continue;
      if (d === def.size) {
        for (let lv = start.level; lv <= def.maxLevel; lv++) {
          const hCost = Math.max(0, customSetsHeartsForLevel(lv) - baseHearts);
          if (hCost > heartsBudget) continue;
          opts.push({ depth: d, level: lv, shardsCost: sCost, heartsCost: hCost, orderIdx: orderIdx++ });
        }
      } else {
        opts.push({ depth: d, level: 0, shardsCost: sCost, heartsCost: 0, orderIdx: orderIdx++ });
      }
    }
    if (opts.length === 0) {
      opts.push({ depth: start.depth, level: start.level, shardsCost: 0, heartsCost: 0, orderIdx: 0 });
    }
    return opts;
  });

  interface EnumeratedStructure {
    structure: SetStructure[];
    shards: number;
    hearts: number;
    upperScore: number;
  }

  const validStructures: EnumeratedStructure[] = [];
  let bestAffordableUpper = -1;
  let maxAffordableStructure: CustomSetStructurePoint[] = baseStruct.map((x) => ({ ...x }));

  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const cur: OptionWithCost[] = [];
  // 第 2/3/4 组（下标 1, 2, 3）完全同构，当相邻两组均从空槽 (0,0) 起步时启用无损对称破除
  const symmetricWithPrev = [
    false,
    false,
    baseStruct[2].depth === 0 && baseStruct[1].depth === 0,
    baseStruct[3].depth === 0 && baseStruct[2].depth === 0,
    false,
  ];

  const dfs = (idx: number, shardsSoFar: number, heartsSoFar: number, depthSoFar: number) => {
    if (idx === setCount) {
      const struct = cur.map((x) => ({ depth: x.depth, level: x.level }));
      // 记录即便未来通过红箱多开 1★ 新红填槽时，当前收藏之心预算可支撑的最高价值结构
      const idealUpper = estimateStructureUpperBound(struct, Math.max(ownedLegendCount, depthSoFar));
      if (idealUpper > bestAffordableUpper) {
        bestAffordableUpper = idealUpper;
        maxAffordableStructure = struct;
      }
      if (depthSoFar > pool.length) return;
      const upperScore = estimateStructureUpperBound(struct, ownedLegendCount);
      validStructures.push({
        structure: struct,
        shards: shardsSoFar,
        hearts: heartsSoFar,
        upperScore,
      });
      return;
    }

    const opts = perSetOptions[idx];
    const maxOrder = symmetricWithPrev[idx] ? cur[idx - 1].orderIdx : Infinity;
    for (let k = 0; k < opts.length; k++) {
      const opt = opts[k];
      if (opt.orderIdx > maxOrder) break;
      const nextShards = shardsSoFar + opt.shardsCost;
      if (nextShards > shardsBudget) continue;
      const nextHearts = heartsSoFar + opt.heartsCost;
      if (nextHearts > heartsBudget) continue;
      cur.push(opt);
      dfs(idx + 1, nextShards, nextHearts, depthSoFar + opt.depth);
      cur.pop();
    }
  };
  dfs(0, 0, 0, 0);

  if (pool.length === 0 || validStructures.length === 0) {
    hooks.onProgress?.({ phase: 'polish', percent: 100, evaluated: 0, elapsedMs: nowMs() - startTime });
    return {
      baselineMultiplier,
      candidates: [],
      elapsedMs: nowMs() - startTime,
      evaluated: 0,
      maxAffordableStructure,
    };
  }

  validStructures.sort(
    (a, b) => b.upperScore - a.upperScore || a.hearts - b.hearts || a.shards - b.shards,
  );

  // 兼顾最高上界结构与低消耗帕累托阶梯结构
  const candidatesToScan: EnumeratedStructure[] = [];
  if (validStructures.length <= maxStructures) {
    candidatesToScan.push(...validStructures);
  } else {
    const primaryCount = Math.floor(maxStructures * 0.8);
    const pickedSet = new Set<EnumeratedStructure>();
    for (let i = 0; i < primaryCount; i++) {
      candidatesToScan.push(validStructures[i]);
      pickedSet.add(validStructures[i]);
    }
    // 补充预算帕累托前沿结构（省收藏之心/高级心的阶梯方案）
    const byCost = validStructures
      .slice()
      .sort((a, b) => a.hearts - b.hearts || a.shards - b.shards || b.upperScore - a.upperScore);
    let bestUpperSeen = -1;
    for (const item of byCost) {
      if (candidatesToScan.length >= maxStructures) break;
      if (item.upperScore > bestUpperSeen) {
        bestUpperSeen = item.upperScore;
        if (!pickedSet.has(item)) {
          candidatesToScan.push(item);
          pickedSet.add(item);
        }
      }
    }
  }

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
        eqInfo,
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
      if (i % 12 === 0) {
        hooks.onProgress?.({
          phase: 'structure',
          percent: Math.min(82, Math.round(((i + 1) / totalWork) * 82)),
          evaluated: getEvalCount(),
          elapsedMs: nowMs() - startTime,
        });
      }
      if (i % 4 === 3) yield;
    }

    found.sort((a, b) => b.multiplier - a.multiplier || a.hearts - b.hearts || a.shards - b.shards);

    // 对最高伤害前 topN 个方案 + 帕累托省资源代表方案进行多起点打磨
    const polishIndices: number[] = [];
    const polishIdxSet = new Set<number>();
    for (let i = 0; i < found.length && polishIndices.length < topN; i++) {
      polishIndices.push(i);
      polishIdxSet.add(i);
    }
    let minCostSeen = Infinity;
    for (let i = 0; i < found.length && polishIndices.length < topN + 4; i++) {
      const costWeight = found[i].hearts * 1000 + found[i].shards;
      if (costWeight < minCostSeen) {
        minCostSeen = costWeight;
        if (!polishIdxSet.has(i)) {
          polishIndices.push(i);
          polishIdxSet.add(i);
        }
      }
    }

    for (let pi = 0; pi < polishIndices.length; pi++) {
      const item = found[polishIndices[pi]];
      const polished = polishPlacementMultiStart(
        item.structure,
        normalized,
        pool,
        starsOf,
        eqInfo,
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
        percent: 82 + Math.round(((pi + 1) / Math.max(1, polishIndices.length)) * 18),
        evaluated: getEvalCount(),
        elapsedMs: nowMs() - startTime,
      });
      yield;
    }

    found.sort((a, b) => b.multiplier - a.multiplier || a.hearts - b.hearts || a.shards - b.shards);

    const buildCand = (item: RawResult): CustomSetOptimizeCandidate | null => {
      const changes = diffCustomSets(normalized, item.customSets);
      if (changes.length === 0) return null;
      return {
        customSets: item.customSets,
        changes,
        shards: item.shards,
        hearts: item.hearts,
        multiplier: item.multiplier,
        gainPercent:
          baselineMultiplier > 0
            ? ((item.multiplier - baselineMultiplier) / baselineMultiplier) * 100
            : 0,
      };
    };

    // 优先选出非支配（帕累托有效）阶梯方案（方案 A 为最高伤害，后续优先纳入更省资源的阶梯方案），不足 topN 再补异构次优方案
    const validCands: CustomSetOptimizeCandidate[] = [];
    const seenKeys = new Set<string>();
    for (const item of found) {
      const dedupKey = `${Math.round(item.multiplier * 1e4)}|${item.shards}|${item.hearts}`;
      if (seenKeys.has(dedupKey)) continue;
      const cand = buildCand(item);
      if (!cand) continue;
      seenKeys.add(dedupKey);
      validCands.push(cand);
    }

    const pareto: CustomSetOptimizeCandidate[] = [];
    const fallbackRest: CustomSetOptimizeCandidate[] = [];
    for (let i = 0; i < validCands.length; i++) {
      const c = validCands[i];
      let dominated = false;
      for (let j = 0; j < i; j++) {
        const better = validCands[j];
        if (
          better.multiplier >= c.multiplier * (1 - 1e-9) &&
          better.shards <= c.shards &&
          better.hearts <= c.hearts
        ) {
          dominated = true;
          break;
        }
      }
      if (!dominated) pareto.push(c);
      else fallbackRest.push(c);
    }

    const topCandidates = pareto.slice(0, topN);
    for (let i = 0; i < fallbackRest.length && topCandidates.length < topN; i++) {
      topCandidates.push(fallbackRest[i]);
    }
    topCandidates.sort(
      (a, b) => b.multiplier - a.multiplier || a.hearts - b.hearts || a.shards - b.shards,
    );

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
      maxAffordableStructure,
    };
  }, hooks);

  return result;
}

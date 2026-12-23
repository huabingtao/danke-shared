/**
 * 《弹壳特攻队》特工分配优化器（SIO 1:1 联合搜索 + 帕累托/Matrix DP + 双速模式）
 * 核心业务约束：
 * 1. 特工觉醒核心：按账号所有核心总数（含已投入）全局重分配（覆盖 S/SP/普通觉醒 + 同调 + 矩阵）。
 * 2. S 特工碎片：自动叠加上阵/已投入的 S 碎片 + 背包剩余 S 碎片，S 特工支持完全重置重分配。
 * 3. SP 特工碎片：SP 特工不可重置降星（严格保持 stars >= 当前星级），仅用背包剩余 SP 碎片向上升星。
 * 4. 协同槽严格排除 SP 特工（只允许 S + 普通）；同人同时出现在同调与连携槽时共用星级、不重复扣费。
 * 5. 同调等级严格落在 [minHarmonyLevel, maxHarmonyLevel] 区间内，绝不越界。
 * 6. 默认 speedMode='fast'（SIO 同款激进剪枝）；单测/高精度场景可传 speedMode='normal'。
 */

import {
  ALL_HERO_IDS,
  AWAKENING_CORES_COUNT_CUMULATED,
  COMMON_HERO_IDS,
  DEFAULT_SURVIVOR_OPT_MAIN_IDS,
  HARMONY_LEVEL_STATS,
  HERO_DATABASE,
  isTeamworkEligibleHero,
  MATRIX_CORES_COUNT_CUMULATED,
  MATRIX_DATABASE,
  MATRIX_MAX_LEVEL,
  SHARDS_COUNT_CUMULATED,
  SYNERGY_ELIGIBLE_HERO_IDS,
  SYNERGY_MILESTONE_LEVELS,
  S_HERO_IDS,
  UI_VISIBLE_HERO_IDS,
  type SurvivorHeroId,
} from '../constants/hero-database';
import {
  calcHarmonyLevels,
  calcSingleHeroCost,
  calcSurvivorResourceSummary,
  calcTeamworkSlotCount,
  resolveMatrixSquadState,
} from '../engine/hero-eval';
import type { CombatContext, LoadoutMap } from '../engine/multiplier';
import type { HeroEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import { createFastHeroEvaluator } from './survivor-fast-eval';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

export type SurvivorOptimizerSpeedMode = 'fast' | 'normal';

export interface SurvivorOptimizeInput {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  /** 当前外部各特工星级（SP 不降星基线 & 计算当前已投入 S 碎片） */
  currentStars: Partial<Record<SurvivorHeroId, number>>;
  currentSynergyEnabled: boolean;
  currentSynergyLevel: number;
  currentMainId: SurvivorHeroId;
  currentLeftSynergyId: SurvivorHeroId;
  currentRightSynergyId: SurvivorHeroId;
  currentTeamworkIds: readonly SurvivorHeroId[];
  currentMatrixCores: number;
  /** 预算 */
  totalAwakeningCores: number;
  remainSShards: number;
  remainSpShards: number;
  minHarmonyLevel?: number;
  maxHarmonyLevel: number;
  /** 背包剩余矩阵能量（优化器自动叠加外部当前已投入的矩阵能量） */
  matrixCoresBudget: number;
  /** 候选池 */
  mainPool: readonly SurvivorHeroId[];
  synergyPool: readonly SurvivorHeroId[];
  teamworkPool: readonly SurvivorHeroId[];
  topN?: number;
  /** 搜索速度档位：默认 'fast'（对齐 SIO 默认） */
  speedMode?: SurvivorOptimizerSpeedMode;
}

export interface SurvivorOptimizeProgress {
  phase: 'lineup' | 'allocate' | 'refine';
  percent: number;
  evaluated: number;
  elapsedMs: number;
}

export interface SurvivorOptimizedBuild {
  mainId: SurvivorHeroId;
  leftSynergyId: SurvivorHeroId;
  rightSynergyId: SurvivorHeroId;
  /** 按主战觉醒星级实际激活的连携槽位（觉2~3=1格, 觉4~5=2格, 觉6~7=3格, 觉8/14★=4格） */
  teamworkIds: SurvivorHeroId[];
  synergyEnabled: boolean;
  synergyLevel: number;
  matrixCores: number;
  matrixLevel: number;
  stars: Record<SurvivorHeroId, number>;
  score: number;
  gainPercent: number;
  awakeningCoresUsed: number;
  sShardsUsed: number;
  spShardsUsed?: number;
  sShardsAdded: number;
  spShardsAdded: number;
  matrixCoresUsed: number;
}

export interface SurvivorOptimizeResult {
  baselineScore: number;
  totalAwakeningCores: number;
  totalSShardsPool: number;
  remainSpShards: number;
  topBuilds: SurvivorOptimizedBuild[];
  evaluated: number;
  elapsedMs: number;
}

interface StarChoice {
  stars: number;
  cores: number;
  sShards: number;
  spShards: number;
}

interface BenchUpgradePlan {
  mask: number;
  shards: number;
  stars: Int8Array; // indexed by S_HERO_IDS position (0..5)
  atkHeroPct: number;
}

interface MatrixDpPlan {
  stars: number[];
  cores: number;
  shards: number;
  level: number;
  statsId: number;
}

interface MatrixDpResult {
  names: SurvivorHeroId[];
  indices: number[];
  plans: MatrixDpPlan[];
}

interface HeapBuildEntry {
  mainIdx: number;
  leftIdx: number;
  rightIdx: number;
  teamworkIds: SurvivorHeroId[];
  synergyLevel: number;
  matrixLevel: number;
  matrixCores: number;
  stars: Int32Array;
  score: number;
  awakeningCoresUsed: number;
  sShardsUsed: number;
  spShardsAdded: number;
  tieKey: string;
}

const S_COUNT = S_HERO_IDS.length;
const MATRIX_CACHE_LIMIT = 4096;
const SCORE_EPS = 1e-12;
const MATRIX_RED_NEED: readonly number[] = MATRIX_DATABASE.map((m) => m.needStars);

function sanitizeHeroStar(id: SurvivorHeroId, value: number | undefined): number {
  const def = HERO_DATABASE[id];
  return Math.max(0, Math.min(def.starsLimit, Math.floor(value ?? 0)));
}

function buildHeroesMap(stars: Record<SurvivorHeroId, number>): Record<string, HeroEntryConfig> {
  const out: Record<string, HeroEntryConfig> = {};
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    const st = stars[id] ?? 0;
    if (st > 0) {
      out[id] = { stars: st, level: 120 };
    }
  }
  return out;
}

function compareBuildBetter(a: HeapBuildEntry, b: HeapBuildEntry): number {
  const diff = a.score - b.score;
  const tol = SCORE_EPS * Math.max(1, Math.abs(a.score), Math.abs(b.score));
  if (Math.abs(diff) > tol) return diff > 0 ? 1 : -1;
  if (a.awakeningCoresUsed !== b.awakeningCoresUsed) {
    return a.awakeningCoresUsed < b.awakeningCoresUsed ? 1 : -1;
  }
  if (a.sShardsUsed !== b.sShardsUsed) {
    return a.sShardsUsed < b.sShardsUsed ? 1 : -1;
  }
  if (a.tieKey !== b.tieKey) {
    return a.tieKey < b.tieKey ? 1 : -1;
  }
  return 0;
}

/**
 * 打包除主战外的 4 个最高红星值为 16-bit 整数（对齐 SIO en()）
 */
function packTop4Red(packed: number, val: number): number {
  let out = 0;
  let cur = val;
  for (let shift = 12; shift >= 0; shift -= 4) {
    const slot = (packed >> shift) & 15;
    out |= Math.max(cur, slot) << shift;
    cur = Math.min(cur, slot);
  }
  return out;
}

function unpackTop4Sum(packed: number): number {
  let sum = 0;
  for (let shift = 12; shift >= 0; shift -= 4) {
    sum += (packed >> shift) & 15;
  }
  return sum;
}

function resolveMatrixRedLevelForStars(
  stars: Int32Array,
  heroIndex: Record<SurvivorHeroId, number>,
  mainId: SurvivorHeroId,
  maxFundedMatrixLv: number,
): number {
  let sixCount = 0;
  let mainRed = 0;
  let top4 = 0;
  for (let i = 0; i < S_COUNT; i++) {
    const id = S_HERO_IDS[i];
    const st = Math.min(stars[heroIndex[id]], HERO_DATABASE[id].starsLimit);
    if (st >= 6) sixCount++;
    const red = Math.max(0, st - 6);
    if (id === mainId) mainRed = red;
    else top4 = packTop4Red(top4, red);
  }
  if (sixCount < 3) return 0;
  const totalRed = mainRed + unpackTop4Sum(top4);
  let lv = 0;
  for (let m = 0; m < MATRIX_RED_NEED.length; m++) {
    const mlv = m + 1;
    if (mlv <= maxFundedMatrixLv && MATRIX_RED_NEED[m] <= totalRed) lv = mlv;
  }
  return lv;
}

function makeStarChoice(id: SurvivorHeroId, stars: number, baseStars: number): StarChoice {
  const def = HERO_DATABASE[id];
  const cur = calcSingleHeroCost(id, baseStars);
  const nxt = calcSingleHeroCost(id, stars);
  if (def.rarity === 'S') {
    // S 特工可重置：按绝对累计消耗计算
    return { stars, cores: nxt.cores, sShards: nxt.shards, spShards: 0 };
  }
  if (def.rarity === 'SP') {
    // SP 特工不可降星：核心按绝对累计计入全局核心池，SP 碎片按增量计入 remainSpShards
    return {
      stars,
      cores: nxt.cores,
      sShards: 0,
      spShards: Math.max(0, nxt.shards - cur.shards),
    };
  }
  // 普通特工：不耗 S/SP 碎片，仅核心计入全局池
  return { stars, cores: nxt.cores, sShards: 0, spShards: 0 };
}

function getMainStarChoices(id: SurvivorHeroId, curStars: number): StarChoice[] {
  const def = HERO_DATABASE[id];
  const minSt =
    def.rarity === 'SP'
      ? curStars
      : def.rarity === 'Common'
        ? Math.min(6, curStars)
        : curStars >= 1
          ? 1
          : 0;
  const raw =
    def.rarity === 'S'
      ? [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
      : def.rarity === 'SP'
        ? [5, 6, 7, 8, 9, 10, 11, 12]
        : [5, 6, 7, 8, 9, 10, 11, 12];
  const set = new Set<number>();
  if (minSt <= def.starsLimit) set.add(minSt);
  for (const st of raw) {
    if (st >= minSt && st <= def.starsLimit) set.add(st);
  }
  return Array.from(set)
    .sort((a, b) => a - b)
    .map((st) => makeStarChoice(id, st, curStars))
    .sort((a, b) => a.cores - b.cores || a.stars - b.stars);
}

function getHarmonyStarChoices(id: SurvivorHeroId, curStars: number): StarChoice[] {
  const def = HERO_DATABASE[id];
  const minSt =
    def.rarity === 'SP'
      ? curStars
      : def.rarity === 'Common'
        ? Math.min(6, curStars)
        : curStars >= 1
          ? 1
          : 0;
  const raw = def.rarity === 'S' ? [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] : [5, 6, 7, 8, 9, 10, 11, 12];
  const set = new Set<number>();
  if (minSt <= def.starsLimit) set.add(minSt);
  for (const st of raw) {
    if (st >= minSt && st <= def.starsLimit) set.add(st);
  }
  return Array.from(set)
    .sort((a, b) => a - b)
    .map((st) => makeStarChoice(id, st, curStars))
    .sort((a, b) => a.cores - b.cores || a.stars - b.stars);
}

function getTeamworkStarChoices(id: SurvivorHeroId, curStars: number): StarChoice[] {
  const def = HERO_DATABASE[id];
  const minSt = def.rarity === 'SP' ? Math.max(curStars, 7) : 7;
  const raw =
    def.rarity === 'S'
      ? [7, 8, 10, 12, 14]
      : def.rarity === 'SP'
        ? [7, 8, 10, 12]
        : [7, 8, 10, 12];
  const set = new Set<number>();
  if (def.rarity === 'SP' && curStars >= 7 && curStars <= def.starsLimit) {
    set.add(curStars);
  }
  for (const st of raw) {
    if (st >= minSt && st <= def.starsLimit) set.add(st);
  }
  return Array.from(set)
    .sort((a, b) => a - b)
    .map((st) => makeStarChoice(id, st, curStars))
    .sort((a, b) => a.cores - b.cores || a.stars - b.stars);
}

function getExtraSpStarChoices(id: SurvivorHeroId, curStars: number): StarChoice[] {
  const def = HERO_DATABASE[id];
  const set = new Set<number>([curStars]);
  for (const st of [5, 7, 8, 10, 12]) {
    if (st > curStars && st <= def.starsLimit) set.add(st);
  }
  return Array.from(set)
    .sort((a, b) => a - b)
    .map((st) => makeStarChoice(id, st, curStars))
    .sort((a, b) => a.cores - b.cores || a.spShards - b.spShards || a.stars - b.stars);
}

/**
 * 构建非 Matrix 模式下的 S 特工 1~5★ 帕累托支配表（对齐 SIO le()）
 * 仅保留 S 特工 0 / 1 / 5 星的碎片升级组合（0 核心消耗），按 shards 升序。
 */
function buildBenchSParetoTable(
  unlockedSMask: number,
): (mask: number, remShards: number) => BenchUpgradePlan[] {
  const sCost1 = SHARDS_COUNT_CUMULATED.S[1];
  const sCost5 = SHARDS_COUNT_CUMULATED.S[5];

  let all: BenchUpgradePlan[] = [
    { mask: 0, shards: 0, stars: new Int8Array(S_COUNT), atkHeroPct: 0 },
  ];

  for (let i = 0; i < S_COUNT; i++) {
    const bit = 1 << i;
    const extraTo5 = (unlockedSMask & bit) !== 0 ? sCost5 - sCost1 : sCost5;
    const next: BenchUpgradePlan[] = [];
    for (let j = 0; j < all.length; j++) {
      const p = all[j];
      next.push(p);
      // 5★ 仅增加 +8% atkHeroPercent
      const st5 = new Int8Array(p.stars);
      st5[i] = 5;
      next.push({
        mask: p.mask | bit,
        shards: p.shards + extraTo5,
        stars: st5,
        atkHeroPct: p.atkHeroPct + 8,
      });
    }
    all = next;
  }

  all.sort((a, b) => a.shards - b.shards || b.atkHeroPct - a.atkHeroPct);

  const cache: Array<Array<{ shards: number; plans: BenchUpgradePlan[] }> | undefined> = new Array(
    1 << S_COUNT,
  );

  return (mask: number, remShards: number): BenchUpgradePlan[] => {
    let entries = cache[mask];
    if (!entries) {
      entries = [];
      let bestAtk = -1;
      for (let i = 0; i < all.length; i++) {
        const p = all[i];
        if ((p.mask & mask) !== 0) continue;
        if (p.atkHeroPct <= bestAtk) continue;
        bestAtk = p.atkHeroPct;
        if (entries.length > 0 && entries[entries.length - 1].shards === p.shards) {
          entries.pop();
        }
        entries.push({ shards: p.shards, plans: [p] });
      }
      if (entries.length === 0) {
        entries.push({
          shards: 0,
          plans: [{ mask: 0, shards: 0, stars: new Int8Array(S_COUNT), atkHeroPct: 0 }],
        });
      }
      cache[mask] = entries;
    }
    // 二分或顺序找最后一个 shards <= remShards
    let picked = entries[0].plans;
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].shards <= remShards) picked = entries[i].plans;
      else break;
    }
    return picked;
  };
}

/**
 * 构建 SIO 对齐的同调候选等级表（严格限定在 [floorLv, capLv] 内，含 <60 的免费核心 +4 档位）
 */
function buildSynergyCandidateTable(
  enabled: boolean,
  minLv: number,
  maxLv: number,
): { floorLv: number; capLv: number; levels: number[]; cores: number[]; shards: number[] } {
  if (!enabled) {
    return { floorLv: 0, capLv: 0, levels: [0], cores: [0], shards: [0] };
  }
  const floorLv = Math.max(0, Math.min(100, Math.floor(minLv)));
  const capLv = Math.max(floorLv, Math.min(100, Math.floor(maxLv)));
  const set = new Set<number>([floorLv, capLv]);

  for (let i = 0; i < SYNERGY_MILESTONE_LEVELS.length; i++) {
    const lv = SYNERGY_MILESTONE_LEVELS[i];
    if (lv >= floorLv && lv <= capLv) {
      set.add(lv);
      if (lv < 60) {
        const plus4 = Math.min(capLv, lv + 4);
        if (plus4 >= floorLv) set.add(plus4);
      }
    }
  }

  const levels = Array.from(set).sort((a, b) => a - b);
  const cores = levels.map((lv) => AWAKENING_CORES_COUNT_CUMULATED.synergy[lv] ?? 0);
  const shards = levels.map((lv) => SHARDS_COUNT_CUMULATED.synergy[lv] ?? 0);
  return { floorLv, capLv, levels, cores, shards };
}

/**
 * Matrix 模式 DP 压缩表（对齐 SIO to cache）
 */
function buildMatrixBenchDp(
  heroIndex: Record<SurvivorHeroId, number>,
  assignedMask: number,
  assignedStars: Int32Array,
  mainHero: SurvivorHeroId,
  maxFundedMatrixLv: number,
  maxCores: number,
  maxShards: number,
): MatrixDpResult {
  const names: SurvivorHeroId[] = [];
  const indices: number[] = [];
  let top4 = 0;
  let sixCount = 0;
  let mainRed = 0;

  for (let i = 0; i < S_COUNT; i++) {
    const id = S_HERO_IDS[i];
    if ((assignedMask & (1 << i)) === 0) {
      names.push(id);
      indices.push(heroIndex[id]);
      continue;
    }
    const st = Math.min(assignedStars[heroIndex[id]], HERO_DATABASE[id].starsLimit);
    if (st >= 6) sixCount++;
    const red = Math.max(0, st - 6);
    if (id === mainHero) mainRed = red;
    else top4 = packTop4Red(top4, red);
  }

  const choices: StarChoice[] = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((st) => ({
    stars: st,
    cores: AWAKENING_CORES_COUNT_CUMULATED.S[st] ?? 0,
    sShards: SHARDS_COUNT_CUMULATED.S[st] ?? 0,
    spShards: 0,
  }));
  // 剪掉不可能负担的板凳星级
  const affordableChoices = choices.filter((ch) => ch.cores <= maxCores && ch.sShards <= maxShards);
  const needForMaxLv =
    maxFundedMatrixLv > 0 ? (MATRIX_RED_NEED[maxFundedMatrixLv - 1] ?? 999) : 0;
  const benchAlreadyMaxed =
    sixCount >= 3 && mainRed + unpackTop4Sum(top4) >= needForMaxLv;
  const dpChoices = benchAlreadyMaxed
    ? affordableChoices.filter((ch) => ch.stars <= 5)
    : affordableChoices;

  interface DpState {
    stars: number[];
    cores: number;
    shards: number;
    top4: number;
    six: number;
    fiveSig: number;
  }

  let states: DpState[] = [
    { stars: [], cores: 0, shards: 0, top4, six: Math.min(3, sixCount), fiveSig: 0 },
  ];

  const minOneChoice: StarChoice = {
    stars: 1,
    cores: AWAKENING_CORES_COUNT_CUMULATED.S[1] ?? 0,
    sShards: SHARDS_COUNT_CUMULATED.S[1] ?? 0,
    spShards: 0,
  };

  for (let ui = 0; ui < names.length; ui++) {
    const heroMinStar = assignedStars[indices[ui]] >= 1 ? 1 : 0;
    const heroDpChoices =
      heroMinStar > 0
        ? [minOneChoice, ...dpChoices.filter((ch) => ch.stars > heroMinStar)]
        : dpChoices;
    const nextMap = new Map<string, DpState>();
    for (let si = 0; si < states.length; si++) {
      const cur = states[si];
      for (let ci = 0; ci < heroDpChoices.length; ci++) {
        const ch = heroDpChoices[ci];
        const nc = cur.cores + ch.cores;
        if (nc > maxCores) break;
        const ns = cur.shards + ch.sShards;
        if (ns > maxShards) continue;

        const curSix = cur.six;
        const curRedSum = mainRed + unpackTop4Sum(cur.top4);
        if (ch.stars > 5 && curSix >= 3 && curRedSum >= needForMaxLv) continue;
        const nTop = packTop4Red(cur.top4, Math.max(0, ch.stars - 6));
        const nSix = Math.min(3, cur.six + (ch.stars >= 6 ? 1 : 0));
        // 5★ 以上板凳 S 特工均提供 +8% atkHeroPercent，记录人数即可
        const nFive = cur.fiveSig + (ch.stars >= 5 ? 1 : 0);
        const key = `${nc}/${nTop}/${nSix}/${nFive}`;
        const prev = nextMap.get(key);
        if (!prev || ns < prev.shards) {
          nextMap.set(key, {
            stars: [...cur.stars, ch.stars],
            cores: nc,
            shards: ns,
            top4: nTop,
            six: nSix,
            fiveSig: nFive,
          });
        }
      }
    }
    states = Array.from(nextMap.values());
    if (states.length === 0) break;
  }

  const outMap = new Map<string, MatrixDpPlan>();
  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    const totalRed = mainRed + unpackTop4Sum(st.top4);
    let lv = 0;
    if (st.six >= 3) {
      for (let m = 0; m < MATRIX_RED_NEED.length; m++) {
        const mlv = m + 1;
        if (mlv <= maxFundedMatrixLv && MATRIX_RED_NEED[m] <= totalRed) {
          lv = mlv;
        }
      }
    }
    const key = `${st.cores}/${lv}/${st.fiveSig}`;
    const prev = outMap.get(key);
    if (!prev || st.shards < prev.shards) {
      outMap.set(key, {
        stars: st.stars,
        cores: st.cores,
        shards: st.shards,
        level: lv,
        statsId: st.fiveSig,
      });
    }
  }
  // 进一步按 (lv, fiveSig) 支配压缩：同等级同 5★ 人数下只保留最少 cores 的方案
  const bestByLvFive = new Map<string, MatrixDpPlan>();
  for (const p of outMap.values()) {
    const k = `${p.level}/${p.statsId}`;
    const prev = bestByLvFive.get(k);
    if (!prev || p.cores < prev.cores || (p.cores === prev.cores && p.shards < prev.shards)) {
      bestByLvFive.set(k, p);
    }
  }

  return { names, indices, plans: Array.from(bestByLvFive.values()) };
}

/**
 * 异步时间片特工优化器（SIO 1:1 联合搜索 + 帕累托/Matrix DP + speedMode 'fast' | 'normal'）
 */
export async function runSurvivorOptimizerAsync(
  input: SurvivorOptimizeInput,
  options: TimeSliceOptions & {
    onProgress?: (progress: SurvivorOptimizeProgress) => void;
  } = {},
): Promise<SurvivorOptimizeResult | null> {
  const startedAt = nowMs();
  const topN = Math.max(1, Math.min(5, input.topN ?? 3));
  const speedMode: SurvivorOptimizerSpeedMode = input.speedMode ?? 'fast';
  const isFast = speedMode === 'fast';

  const currentStars = {} as Record<SurvivorHeroId, number>;
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    currentStars[id] = sanitizeHeroStar(id, input.currentStars[id]);
  }

  const fastEval = createFastHeroEvaluator({
    loadout: input.loadout,
    baseContext: input.baseContext,
    synergyEnabled: input.currentSynergyEnabled,
  });
  const H_IDX = fastEval.heroIndex;

  const currentCost = calcSurvivorResourceSummary({
    heroes: buildHeroesMap(currentStars),
    synergyEnabled: input.currentSynergyEnabled,
    synergyLevel: input.currentSynergyLevel,
    mainHero: input.currentMainId,
    matrixCores: input.currentMatrixCores,
  });

  const baselineMatrixState = resolveMatrixSquadState(
    buildHeroesMap(currentStars),
    input.currentMainId,
    input.currentSynergyEnabled,
    { matrixCores: input.currentMatrixCores },
  );
  const baselineScore = fastEval.scoreExact(
    currentStars,
    input.currentMainId,
    input.currentLeftSynergyId,
    input.currentRightSynergyId,
    input.currentTeamworkIds,
    input.currentSynergyEnabled,
    input.currentSynergyLevel,
    baselineMatrixState.effectiveLevel,
  );

  const totalSShardsPool = currentCost.sShards + Math.max(0, Math.floor(input.remainSShards || 0));
  const totalAwakeningCores = Math.max(0, Math.floor(input.totalAwakeningCores || 0));
  const remainSpShards = Math.max(0, Math.floor(input.remainSpShards || 0));
  const matrixCoresBudget =
    Math.max(0, Math.floor(input.currentMatrixCores || 0)) +
    Math.max(0, Math.floor(input.matrixCoresBudget || 0));
  const maxFundedMatrixLv = (() => {
    if (!input.currentSynergyEnabled) return 0;
    let lv = 0;
    while (lv < MATRIX_MAX_LEVEL && MATRIX_CORES_COUNT_CUMULATED[lv + 1] <= matrixCoresBudget) {
      lv++;
    }
    return lv;
  })();
  const matrixAvailable = input.currentSynergyEnabled && maxFundedMatrixLv > 0;

  const synTable = buildSynergyCandidateTable(
    input.currentSynergyEnabled,
    input.minHarmonyLevel ?? 0,
    input.maxHarmonyLevel ?? 100,
  );
  const minSynCores = synTable.cores[0] ?? 0;
  const minSynShards = synTable.shards[0] ?? 0;

  const sBitByHero = new Int32Array(ALL_HERO_IDS.length);
  for (let i = 0; i < S_COUNT; i++) {
    sBitByHero[H_IDX[S_HERO_IDS[i]]] = 1 << i;
  }
  const sIndices = S_HERO_IDS.map((id) => H_IDX[id]);

  // 锁定 SP 基础核心（SP 特工不可降星，且 Donatello/Vulcan 单独在最内层循环枚举）
  const baseStarsArr = new Int32Array(ALL_HERO_IDS.length);
  let lockedOtherSpCores = 0;
  let unlockedSMask = 0;
  const sCost1 = SHARDS_COUNT_CUMULATED.S[1];
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    const def = HERO_DATABASE[id];
    if (def.rarity === 'SP') {
      baseStarsArr[i] = currentStars[id];
      if (id !== 'Donatello' && id !== 'Vulcan') {
        lockedOtherSpCores += AWAKENING_CORES_COUNT_CUMULATED.SP[currentStars[id]] ?? 0;
      }
    } else if (def.rarity === 'Common') {
      // 普通特工金星不消耗觉醒核心，不建议无意义降星/升星，锁定不超过 6 的当前星级
      baseStarsArr[i] = Math.min(6, currentStars[id]);
    } else {
      // S 特工：已解锁的最低只能回退到金 1★，未解锁的保持 0★
      baseStarsArr[i] = currentStars[id] >= 1 ? 1 : 0;
      if (currentStars[id] >= 1) {
        unlockedSMask |= sBitByHero[i];
      }
    }
  }

  // SP 替补贪心池（对齐 SIO spBench）：未满 5★ 的可见 SP 特工，按升至 5★ 所需 SP 碎片升序
  const spBench = UI_VISIBLE_HERO_IDS.filter(
    (id) =>
      HERO_DATABASE[id].rarity === 'SP' &&
      currentStars[id] < 5 &&
      id !== 'Donatello' &&
      id !== 'Vulcan',
  )
    .map((id) => ({
      id,
      idx: H_IDX[id],
      cost: (SHARDS_COUNT_CUMULATED.SP[5] ?? 0) - (SHARDS_COUNT_CUMULATED.SP[currentStars[id]] ?? 0),
    }))
    .sort((a, b) => a.cost - b.cost);

  const mainPool = Array.from(
    new Set(
      (input.mainPool.length > 0 ? input.mainPool : DEFAULT_SURVIVOR_OPT_MAIN_IDS).filter(
        (id) => id in HERO_DATABASE,
      ),
    ),
  );

  // 协同池：严格排除 SP，保留所有有协同词条的候选（及用户显式传入的普通特工）
  const rawSynPool = (
    input.synergyPool.length > 0 ? input.synergyPool : SYNERGY_ELIGIBLE_HERO_IDS
  ).filter((id) => id in HERO_DATABASE && HERO_DATABASE[id].rarity !== 'SP');
  const uniqueSyn = Array.from(new Set(rawSynPool));
  const withHarmony = uniqueSyn.filter((id) => id in HARMONY_LEVEL_STATS);
  const withoutHarmony = uniqueSyn.filter((id) => !(id in HARMONY_LEVEL_STATS));
  const harmonyPool: SurvivorHeroId[] = [
    ...withHarmony,
    ...(withoutHarmony.length > 0 ? [withoutHarmony[0]] : []),
  ];

  // 连携池：排除蓝龟/伏尔甘/海底联动；SP 需已解锁(>=1★)，普通特工需已觉醒(>=7★)才可作为连携候选
  const rawTwPool =
    input.teamworkPool.length > 0 ? input.teamworkPool : input.currentTeamworkIds;
  const twPool = Array.from(
    new Set(
      rawTwPool.filter((id) => {
        if (!isTeamworkEligibleHero(id)) return false;
        const def = HERO_DATABASE[id];
        if (def.rarity === 'SP' && currentStars[id] < 1) return false;
        if (def.rarity === 'Common' && currentStars[id] < 7) return false;
        return true;
      }),
    ),
  );

  // 预计算候选星级表（全部按 cores 升序）
  const mainChoicesMap = new Map<SurvivorHeroId, StarChoice[]>();
  for (const id of mainPool) {
    const ch = getMainStarChoices(id, currentStars[id]);
    // 快速模式下优先让高星主战先入堆，尽快建立强下界
    mainChoicesMap.set(id, ch);
  }

  const harmonyChoicesMap = new Map<SurvivorHeroId, StarChoice[]>();
  for (const id of harmonyPool) {
    harmonyChoicesMap.set(id, getHarmonyStarChoices(id, currentStars[id]));
  }

  const twChoicesMap = new Map<SurvivorHeroId, StarChoice[]>();
  for (const id of twPool) {
    twChoicesMap.set(id, getTeamworkStarChoices(id, currentStars[id]));
  }

  // Donatello & Vulcan 仅在 UI 可见且在用户候选/已有星级相关时向上枚举
  const donBase = currentStars.Donatello;
  const vulBase = currentStars.Vulcan;
  // 快速模式：预过滤 Donatello / Vulcan 不可负担的星级，避免无效内层双循环
  const donChoices = getExtraSpStarChoices('Donatello', donBase).filter(
    (c) => c.spShards <= remainSpShards && c.cores + lockedOtherSpCores + minSynCores <= totalAwakeningCores,
  );
  const vulChoices = getExtraSpStarChoices('Vulcan', vulBase).filter(
    (c) => c.spShards <= remainSpShards && c.cores + lockedOtherSpCores + minSynCores <= totalAwakeningCores,
  );
  const maxDonVulExtraCores =
    (donChoices[donChoices.length - 1]?.cores ?? 0) +
    (vulChoices[vulChoices.length - 1]?.cores ?? 0);

  const benchParetoLookup = buildBenchSParetoTable(unlockedSMask);
  const matrixDpCache = new Map<string, MatrixDpResult>();

  // Top-K 结果容器（维护堆大小用于上界剪枝 + 按阵型去重）
  const HEAP_LIMIT = Math.max(6, topN * 2);
  const heap: HeapBuildEntry[] = [];
  let worstHeapEntry: HeapBuildEntry | null = null;
  let evaluated = 0;

  const isSpByIdx = ALL_HERO_IDS.map((id) => HERO_DATABASE[id].rarity === 'SP');
  const donIdx = H_IDX.Donatello;
  const vulIdx = H_IDX.Vulcan;
  const nezhaIdx = H_IDX.Nezha;
  const venatoIdx = H_IDX.Venato;

  const pushHeap = (entry: HeapBuildEntry) => {
    if (heap.length >= HEAP_LIMIT && worstHeapEntry && compareBuildBetter(entry, worstHeapEntry) <= 0) {
      return;
    }
    const existingIdx = heap.findIndex((h) => h.tieKey === entry.tieKey);
    if (existingIdx >= 0) {
      if (compareBuildBetter(entry, heap[existingIdx]) > 0) {
        heap[existingIdx] = entry;
      }
    } else {
      heap.push(entry);
    }
    heap.sort((a, b) => compareBuildBetter(b, a));
    if (heap.length > HEAP_LIMIT) heap.length = HEAP_LIMIT;
    worstHeapEntry = heap.length >= HEAP_LIMIT ? heap[heap.length - 1] : null;
  };

  const buildTieKey = (
    mainId: SurvivorHeroId,
    leftId: SurvivorHeroId,
    rightId: SurvivorHeroId,
    tw: readonly SurvivorHeroId[],
    synLv: number,
    matLv: number,
    stars: Int32Array,
  ): string => {
    return `${mainId}|${leftId}|${rightId}|${[...tw].sort().join(',')}|${synLv}|${matLv}|${stars[H_IDX[mainId]]}-${stars[H_IDX[leftId]]}-${stars[H_IDX[rightId]]}`;
  };

  const tryCommitBuild = (
    stars: Int32Array,
    mainId: SurvivorHeroId,
    leftId: SurvivorHeroId,
    rightId: SurvivorHeroId,
    activeTw: SurvivorHeroId[],
    synLv: number,
    matLv: number,
    totalCores: number,
    totalSShards: number,
    spAdded: number,
    score: number,
  ) => {
    // 硬不变量：未觉醒（<7★）或不符合连携资格的特工绝不能进入 teamworkIds
    const safeTw = activeTw.filter(
      (id) => isTeamworkEligibleHero(id) && stars[H_IDX[id]] >= 7,
    );
    const tieKey = buildTieKey(mainId, leftId, rightId, safeTw, synLv, matLv, stars);
    if (
      worstHeapEntry &&
      score < worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))
    ) {
      return;
    }
    const starsCopy = new Int32Array(stars);
    pushHeap({
      mainIdx: H_IDX[mainId],
      leftIdx: H_IDX[leftId],
      rightIdx: H_IDX[rightId],
      teamworkIds: [...safeTw],
      synergyLevel: synLv,
      matrixLevel: matLv,
      matrixCores: MATRIX_CORES_COUNT_CUMULATED[matLv] ?? 0,
      stars: starsCopy,
      score,
      awakeningCoresUsed: totalCores,
      sShardsUsed: totalSShards,
      spShardsAdded: Math.max(0, spAdded),
      tieKey,
    });
  };

  // 工作缓冲（复用减少 GC）
  const workStars = new Int32Array(ALL_HERO_IDS.length);
  const heroBaseBuf = new Float64Array(97); // >= STAT_COUNT
  const benchBufIdx = new Int32Array(spBench.length);
  const benchSavedStars = new Int32Array(spBench.length);

  const fillSpBench = (stars: Int32Array, remSp: number): number => {
    let left = remSp;
    let count = 0;
    for (let i = 0; i < spBench.length; i++) {
      const b = spBench[i];
      // 跳过已在连携/主战中升至 >=5★ 的 SP 特工，防止 spBench 将其降星覆盖或重复叠加属性
      if (stars[b.idx] >= 5) continue;
      if (b.cost > left) continue;
      left -= b.cost;
      benchBufIdx[count] = b.idx;
      benchSavedStars[count] = stars[b.idx];
      count++;
    }
    return count;
  };

  const evaluateLeafWithDonVul = (
    stars: Int32Array,
    mainId: SurvivorHeroId,
    leftId: SurvivorHeroId,
    rightId: SurvivorHeroId,
    twIds: SurvivorHeroId[],
    twIdxList: number[],
    twLen: number,
    synLv: number,
    matLv: number,
    baseCoresNoDonVul: number,
    baseSShards: number,
    baseSpAdded: number,
  ): number => {
    const mainIdx = H_IDX[mainId];
    const leftIdx = H_IDX[leftId];
    const rightIdx = H_IDX[rightId];
    const mainIsVenato = mainIdx === venatoIdx;

    const synPacked = fastEval.getSynergyPacked(synLv);
    const matPacked = fastEval.getMatrixPacked(matLv);
    void synPacked;
    void matPacked;

    let harmGold = 0;
    let lvL = 0;
    let lvR = 0;
    if (input.currentSynergyEnabled) {
      harmGold =
        Math.min(6, Math.max(0, stars[mainIdx])) +
        Math.min(6, Math.max(0, stars[leftIdx])) +
        Math.min(6, Math.max(0, stars[rightIdx]));
      const red =
        harmGold === 18
          ? Math.max(0, stars[mainIdx] - 6) +
            Math.max(0, stars[leftIdx] - 6) +
            Math.max(0, stars[rightIdx] - 6)
          : 0;
      lvL = red > 0 ? Math.min(6, Math.floor(red / 4) + 1) : 0;
      lvR = red > 0 ? Math.min(6, Math.floor((red + 2) / 4)) : 0;
    }

    const harmMilestones = fastEval.getHarmonyMilestonePacked(harmGold);
    const hL1 = input.currentSynergyEnabled ? fastEval.getHarmonyLevelPacked(leftId, lvL) : fastEval.getHarmonyLevelPacked(leftId, 0);
    const hR1 = input.currentSynergyEnabled ? fastEval.getHarmonyLevelPacked(rightId, lvR) : fastEval.getHarmonyLevelPacked(rightId, 0);
    const canSwap = input.currentSynergyEnabled && leftId !== rightId && lvL !== lvR;
    const hL2 = canSwap ? fastEval.getHarmonyLevelPacked(rightId, lvL) : hL1;
    const hR2 = canSwap ? fastEval.getHarmonyLevelPacked(leftId, lvR) : hR1;

    // 预计算 SP 连携数量（不包含 Donatello/Vulcan）
    let spCount = 0;
    for (let i = 0; i < twLen; i++) {
      if (isSpByIdx[twIdxList[i]]) spCount++;
    }

    const basePost = fastEval.fillBaseHeroesBuf(
      heroBaseBuf,
      stars,
      mainIdx,
      twIdxList,
      twLen,
      true,
      true,
    );
    const nezhaStars = stars[nezhaIdx];

    // 快速上界：若 heap 已满且最高配 Donatello/Vulcan + 全 spBench 仍不及堆顶，整支跳过
    if (worstHeapEntry && isFast) {
      const maxDon = donChoices[donChoices.length - 1].stars;
      const maxVul = vulChoices[vulChoices.length - 1].stars;
      const maxBenchLen = fillSpBench(stars, Infinity);
      const ub1 = fastEval.scoreWithDonVulBench(
        heroBaseBuf,
        basePost,
        maxDon,
        maxVul,
        spCount,
        nezhaStars,
        benchBufIdx,
        maxBenchLen,
        mainIsVenato,
        synLv,
        matLv,
        hL1,
        hR1,
        harmMilestones,
        benchSavedStars,
      );
      let ub = ub1;
      if (canSwap) {
        const ub2 = fastEval.scoreWithDonVulBench(
          heroBaseBuf,
          basePost,
          maxDon,
          maxVul,
          spCount,
          nezhaStars,
          benchBufIdx,
          maxBenchLen,
          mainIsVenato,
          synLv,
          matLv,
          hL2,
          hR2,
          harmMilestones,
          benchSavedStars,
        );
        if (ub2 > ub) ub = ub2;
      }
      if (ub < worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))) {
        return ub;
      }
    }

    let bestScore = -1;
    const prevDon = stars[donIdx];
    const prevVul = stars[vulIdx];

    for (let di = 0; di < donChoices.length; di++) {
      const dc = donChoices[di];
      const coresAfterDon = baseCoresNoDonVul + dc.cores;
      if (coresAfterDon > totalAwakeningCores) break;
      const spAfterDon = baseSpAdded + dc.spShards;
      if (spAfterDon > remainSpShards) break;
      // Donatello 的高星连携仅在 spCount > 0 时有收益，spCount === 0 时只评估基准档位
      if (spCount === 0 && dc.stars > Math.max(donBase, 5)) continue;

      for (let vi = 0; vi < vulChoices.length; vi++) {
        const vc = vulChoices[vi];
        const totalCores = coresAfterDon + vc.cores;
        if (totalCores > totalAwakeningCores) break;
        const totalSpAdded = spAfterDon + vc.spShards;
        if (totalSpAdded > remainSpShards) break;

        const benchLen = fillSpBench(stars, remainSpShards - totalSpAdded);
        evaluated++;
        const sc1 = fastEval.scoreWithDonVulBench(
          heroBaseBuf,
          basePost,
          dc.stars,
          vc.stars,
          spCount,
          nezhaStars,
          benchBufIdx,
          benchLen,
          mainIsVenato,
          synLv,
          matLv,
          hL1,
          hR1,
          harmMilestones,
          benchSavedStars,
        );
        if (sc1 > bestScore) bestScore = sc1;

        stars[donIdx] = dc.stars;
        stars[vulIdx] = vc.stars;
        for (let bi = 0; bi < benchLen; bi++) stars[benchBufIdx[bi]] = 5;

        if (!worstHeapEntry || sc1 >= worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))) {
          tryCommitBuild(
            stars,
            mainId,
            leftId,
            rightId,
            twIds,
            synLv,
            matLv,
            totalCores,
            baseSShards,
            totalSpAdded,
            sc1,
          );
        }

        if (canSwap) {
          evaluated++;
          const sc2 = fastEval.scoreWithDonVulBench(
            heroBaseBuf,
            basePost,
            dc.stars,
            vc.stars,
            spCount,
            nezhaStars,
            benchBufIdx,
            benchLen,
            mainIsVenato,
            synLv,
            matLv,
            hL2,
            hR2,
            harmMilestones,
            benchSavedStars,
          );
          if (sc2 > bestScore) bestScore = sc2;
          if (!worstHeapEntry || sc2 >= worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))) {
            tryCommitBuild(
              stars,
              mainId,
              rightId,
              leftId,
              twIds,
              synLv,
              matLv,
              totalCores,
              baseSShards,
              totalSpAdded,
              sc2,
            );
          }
        }

        for (let bi = 0; bi < benchLen; bi++) stars[benchBufIdx[bi]] = benchSavedStars[bi];
      }
    }

    stars[donIdx] = prevDon;
    stars[vulIdx] = prevVul;
    return bestScore;
  };

  /**
   * 评估一个已固定 (main, harmonyL, harmonyR, teamwork[0..k]) 的组合
   */
  const evaluateCoreCombo = (
    mainId: SurvivorHeroId,
    leftId: SurvivorHeroId,
    rightId: SurvivorHeroId,
    twIds: SurvivorHeroId[],
    twIdxList: number[],
    twLen: number,
    assignedMask: number,
    baseCores: number,
    baseSShards: number,
    baseSpAdded: number,
  ) => {
    if (!matrixAvailable) {
      // 未上阵且已解锁的 S 特工保底 1★，其碎片消耗固定计入
      let unassignedFloorShards = 0;
      for (let i = 0; i < S_COUNT; i++) {
        if ((assignedMask & (1 << i)) === 0 && (unlockedSMask & (1 << i)) !== 0) {
          unassignedFloorShards += sCost1;
        }
      }
      let maxFeasibleSynIdx = -1;
      for (let si = synTable.levels.length - 1; si >= 0; si--) {
        if (
          baseCores + synTable.cores[si] <= totalAwakeningCores &&
          baseSShards + synTable.shards[si] + unassignedFloorShards <= totalSShardsPool
        ) {
          maxFeasibleSynIdx = si;
          break;
        }
      }
      if (maxFeasibleSynIdx < 0) return;

      // 快速模式上界预检：未上阵 S 全拉满 5★ + 最高可行同调 + 最高可负担 Don/Vul + 全 SP 板凳 5★（覆盖左右协同互换）
      if (isFast && worstHeapEntry) {
        const ubSynLv = synTable.levels[maxFeasibleSynIdx];
        const savedS: number[] = [];
        for (let i = 0; i < S_COUNT; i++) {
          const sIdx = sIndices[i];
          savedS.push(workStars[sIdx]);
          if ((assignedMask & (1 << i)) === 0 && workStars[sIdx] < 5) workStars[sIdx] = 5;
        }
        const savedDon = workStars[donIdx];
        const savedVul = workStars[vulIdx];
        if (donChoices.length > 0) workStars[donIdx] = donChoices[donChoices.length - 1].stars;
        if (vulChoices.length > 0) workStars[vulIdx] = vulChoices[vulChoices.length - 1].stars;
        const maxBenchLen = fillSpBench(workStars, remainSpShards - baseSpAdded);
        for (let bi = 0; bi < maxBenchLen; bi++) workStars[benchBufIdx[bi]] = 5;

        const mIdx = H_IDX[mainId];
        const lIdx = H_IDX[leftId];
        const rIdx = H_IDX[rightId];
        let ub = fastEval.scoreFast(workStars, mIdx, lIdx, rIdx, twIdxList, twLen, ubSynLv, 0);
        if (input.currentSynergyEnabled && leftId !== rightId) {
          const ubSwap = fastEval.scoreFast(
            workStars,
            mIdx,
            rIdx,
            lIdx,
            twIdxList,
            twLen,
            ubSynLv,
            0,
          );
          if (ubSwap > ub) ub = ubSwap;
        }

        for (let bi = 0; bi < maxBenchLen; bi++) workStars[benchBufIdx[bi]] = benchSavedStars[bi];
        workStars[donIdx] = savedDon;
        workStars[vulIdx] = savedVul;
        for (let i = 0; i < S_COUNT; i++) workStars[sIndices[i]] = savedS[i];

        if (ub < worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))) {
          return;
        }
      }

      // 非 Matrix：同调等级倒序遍历 + S 板凳 1~5★ 帕累托表 le()
      let lastPlans: BenchUpgradePlan[] | null = null;
      let lastScore = -1;
      for (let si = maxFeasibleSynIdx; si >= 0; si--) {
        const synLv = synTable.levels[si];
        const synC = synTable.cores[si];
        const synS = synTable.shards[si];
        const coresWithSyn = baseCores + synC;
        if (coresWithSyn > totalAwakeningCores) continue;
        const shardsWithSyn = baseSShards + synS + unassignedFloorShards;
        if (shardsWithSyn > totalSShardsPool) continue;

        const plans = benchParetoLookup(assignedMask, totalSShardsPool - shardsWithSyn);
        if (isFast && plans === lastPlans && worstHeapEntry && lastScore < worstHeapEntry.score) {
          // 帕累托板凳方案没变且同调降级只降属性 → 继续往下只会更弱
          break;
        }
        lastPlans = plans;
        let tierBest = -1;
        for (let pi = 0; pi < plans.length; pi++) {
          const p = plans[pi];
          for (let i = 0; i < S_COUNT; i++) {
            if ((p.mask & (1 << i)) !== 0) workStars[sIndices[i]] = p.stars[i];
          }
          const sc = evaluateLeafWithDonVul(
            workStars,
            mainId,
            leftId,
            rightId,
            twIds,
            twIdxList,
            twLen,
            synLv,
            0,
            coresWithSyn,
            shardsWithSyn + p.shards,
            baseSpAdded,
          );
          if (sc > tierBest) tierBest = sc;
          for (let i = 0; i < S_COUNT; i++) {
            if ((p.mask & (1 << i)) !== 0) workStars[sIndices[i]] = baseStarsArr[sIndices[i]];
          }
        }
        const lastScoreAtTier = tierBest;
        lastScore = lastScoreAtTier;
        // 快速模式下：最高可行同调若剩余核心已足够覆盖 Don/Vul，无需继续降同调重复试同一帕累托方案
        if (isFast && totalAwakeningCores - coresWithSyn >= maxDonVulExtraCores) {
          break;
        }
      }
      return;
    }

    // Matrix 模式：先用 SIO 上界预检（未上阵 S 全按 5★ + 满 Funded 矩阵 + 最高可行同调），不及堆顶则跳过 DP
    if (isFast && worstHeapEntry) {
      let maxSynIdx = -1;
      for (let si = synTable.levels.length - 1; si >= 0; si--) {
        if (
          baseCores + synTable.cores[si] <= totalAwakeningCores &&
          baseSShards + synTable.shards[si] <= totalSShardsPool
        ) {
          maxSynIdx = si;
          break;
        }
      }
      if (maxSynIdx >= 0) {
        const savedS: number[] = [];
        for (let i = 0; i < S_COUNT; i++) {
          const sIdx = sIndices[i];
          savedS.push(workStars[sIdx]);
          if ((assignedMask & (1 << i)) === 0) workStars[sIdx] = 5;
        }
        const savedDon = workStars[donIdx];
        const savedVul = workStars[vulIdx];
        workStars[donIdx] = donChoices[donChoices.length - 1].stars;
        workStars[vulIdx] = vulChoices[vulChoices.length - 1].stars;
        const ubSynLv = synTable.levels[maxSynIdx];
        const ub = fastEval.scoreFast(
          workStars,
          mainId ? H_IDX[mainId] : -1,
          H_IDX[leftId],
          H_IDX[rightId],
          twIdxList,
          twLen,
          ubSynLv,
          maxFundedMatrixLv,
        );
        workStars[donIdx] = savedDon;
        workStars[vulIdx] = savedVul;
        for (let i = 0; i < S_COUNT; i++) {
          workStars[sIndices[i]] = savedS[i];
        }
        if (ub < worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))) {
          return;
        }
      }
    }

    // Matrix 模式：使用 DP 状态压缩 + 缓存
    const cacheKey = `${mainId}/${S_HERO_IDS.map((id) => ((assignedMask & sBitByHero[H_IDX[id]]) !== 0 ? workStars[H_IDX[id]] : -1)).join(',')}`;
    let dp = matrixDpCache.get(cacheKey);
    if (!dp) {
      dp = buildMatrixBenchDp(
        H_IDX,
        assignedMask,
        workStars,
        mainId,
        maxFundedMatrixLv,
        totalAwakeningCores - baseCores,
        totalSShardsPool - baseSShards,
      );
      if (matrixDpCache.size >= MATRIX_CACHE_LIMIT) matrixDpCache.clear();
      matrixDpCache.set(cacheKey, dp);
    }

        for (let pi = 0; pi < dp.plans.length; pi++) {
      const plan = dp.plans[pi];
      const coresAfterDp = baseCores + plan.cores;
      const shardsAfterDp = baseSShards + plan.shards;
      if (coresAfterDp > totalAwakeningCores || shardsAfterDp > totalSShardsPool) continue;

      for (let i = 0; i < dp.indices.length; i++) {
        workStars[dp.indices[i]] = plan.stars[i];
      }

      const startMatLv = plan.level;
      const endMatLv = isFast ? plan.level : 0;
      for (let matLv = startMatLv; matLv >= endMatLv; matLv--) {
        const matAwk = AWAKENING_CORES_COUNT_CUMULATED.matrix[matLv] ?? 0;
        const coresWithMat = coresAfterDp + matAwk;
        if (coresWithMat > totalAwakeningCores) continue;

        let triedSyn = 0;
        let lastSynCoreCost = Infinity;
        for (let si = synTable.levels.length - 1; si >= 0; si--) {
          const synLv = synTable.levels[si];
          const synC = synTable.cores[si];
          const coresTotal = coresWithMat + synC;
          if (coresTotal > totalAwakeningCores) continue;
          const shardsTotal = shardsAfterDp + synTable.shards[si];
          if (shardsTotal > totalSShardsPool) continue;
          if (isFast && triedSyn > 0 && synC >= lastSynCoreCost) continue;

          evaluateLeafWithDonVul(
            workStars,
            mainId,
            leftId,
            rightId,
            twIds,
            twIdxList,
            twLen,
            synLv,
            matLv,
            coresTotal,
            shardsTotal,
            baseSpAdded,
          );
          triedSyn++;
          lastSynCoreCost = synC;
          if (isFast && totalAwakeningCores - coresTotal >= maxDonVulExtraCores) break;
          if (isFast && triedSyn >= 2) break;
        }
      }

      for (let i = 0; i < dp.indices.length; i++) {
        workStars[dp.indices[i]] = baseStarsArr[dp.indices[i]];
      }
    }
  };

  const result = await runGeneratorTimeSliced<SurvivorOptimizeResult>(
    function* () {
      // 准备无序协同对（若关闭同调则仅 [left, right] 占位）
      const harmonyPairs: Array<[SurvivorHeroId, SurvivorHeroId]> = [];
      if (!input.currentSynergyEnabled) {
        harmonyPairs.push([input.currentLeftSynergyId, input.currentRightSynergyId]);
      } else {
        for (let i = 0; i < harmonyPool.length; i++) {
          for (let j = i + 1; j < harmonyPool.length; j++) {
            harmonyPairs.push([harmonyPool[i], harmonyPool[j]]);
          }
        }
        if (harmonyPairs.length === 0) {
          harmonyPairs.push([input.currentLeftSynergyId, input.currentRightSynergyId]);
        }
      }

      // 兜底：若当前外部配置满足预算与全部池约束，先入堆
      const curSynAllowed =
        !input.currentSynergyEnabled ||
        (input.currentSynergyLevel >= synTable.floorLv && input.currentSynergyLevel <= synTable.capLv);
      const curMainAllowed = mainPool.includes(input.currentMainId);
      const curSynHeroesAllowed =
        !input.currentSynergyEnabled ||
        (harmonyPool.includes(input.currentLeftSynergyId) &&
          harmonyPool.includes(input.currentRightSynergyId));
      if (curSynAllowed && curMainAllowed && curSynHeroesAllowed) {
        const curStarsArr = new Int32Array(ALL_HERO_IDS.length);
        for (let i = 0; i < ALL_HERO_IDS.length; i++) curStarsArr[i] = currentStars[ALL_HERO_IDS[i]];
        const curMatState = resolveMatrixSquadState(
          buildHeroesMap(currentStars),
          input.currentMainId,
          input.currentSynergyEnabled,
          { matrixCores: input.currentMatrixCores },
        );
        if (
          currentCost.awakeningCores <= totalAwakeningCores &&
          currentCost.sShards <= totalSShardsPool &&
          currentCost.matrixCores <= matrixCoresBudget
        ) {
          const activeCap = calcTeamworkSlotCount(currentStars[input.currentMainId]);
          const activeTw = input.currentTeamworkIds
            .filter(
              (id) =>
                id !== input.currentMainId &&
                isTeamworkEligibleHero(id) &&
                currentStars[id] >= 7,
            )
            .slice(0, activeCap);
          tryCommitBuild(
            curStarsArr,
            input.currentMainId,
            input.currentLeftSynergyId,
            input.currentRightSynergyId,
            activeTw,
            input.currentSynergyEnabled ? input.currentSynergyLevel : 0,
            curMatState.effectiveLevel,
            currentCost.awakeningCores,
            currentCost.sShards,
            0,
            baselineScore,
          );
        }
      }

      // 预计算各主战可负担星级档位与总工作量，用于平滑单调进度条
      const planByMain = mainPool.map((mainId) => {
        const mainChoices = mainChoicesMap.get(mainId) ?? [];
        const validPairs = input.currentSynergyEnabled
          ? harmonyPairs.filter(([a, b]) => a !== mainId && b !== mainId)
          : harmonyPairs;
        const twCandidates = twPool.filter((id) => id !== mainId);
        const affordableMain = mainChoices
          .filter(
            (mc) =>
              mc.cores + lockedOtherSpCores + minSynCores <= totalAwakeningCores &&
              mc.sShards + minSynShards <= totalSShardsPool &&
              mc.spShards <= remainSpShards,
          )
          .reverse();
        return { mainId, validPairs, twCandidates, affordableMain };
      });
      const totalPairWork = Math.max(
        1,
        planByMain.reduce((acc, p) => acc + p.affordableMain.length * Math.max(1, p.validPairs.length), 0),
      );
      let completedPairWork = 0;
      let maxReportedPercent = 2;
      let lastProgressAt = nowMs();

      const reportProgress = (
        phase: SurvivorOptimizeProgress['phase'],
        rawPercent: number,
        force = false,
      ) => {
        const now = nowMs();
        if (!force && now - lastProgressAt < 40) return;
        lastProgressAt = now;
        const clamped = Math.max(maxReportedPercent, Math.min(phase === 'refine' ? 99 : 95, Math.round(rawPercent)));
        if (!force && clamped === maxReportedPercent) return;
        maxReportedPercent = clamped;
        options.onProgress?.({
          phase,
          percent: clamped,
          evaluated,
          elapsedMs: Math.round(now - startedAt),
        });
      };

      reportProgress('lineup', 2, true);
      let iter = 0;

      for (let mi = 0; mi < planByMain.length; mi++) {
        const { mainId, validPairs, twCandidates, affordableMain } = planByMain[mi];
        const mainIdx = H_IDX[mainId];

        for (let mci = 0; mci < affordableMain.length; mci++) {
          const mc = affordableMain[mci];
          // 快速模式：核心充裕且堆已有强解时，跳过 0~5★ 无连携槽的弱主战星级
          if (
            isFast &&
            worstHeapEntry &&
            mc.stars < 6 &&
            totalAwakeningCores - lockedOtherSpCores - minSynCores >= 15
          ) {
            completedPairWork += Math.max(1, validPairs.length);
            continue;
          }
          const slotCap = calcTeamworkSlotCount(mc.stars);
          const mCores = mc.cores + lockedOtherSpCores;

          // 基础星级归位
          workStars.set(baseStarsArr);
          workStars[mainIdx] = mc.stars;
          const mMask = sBitByHero[mainIdx];

          for (let pi = 0; pi < validPairs.length; pi++) {
            const [leftId, rightId] = validPairs[pi];
            const pairBaseWork = completedPairWork;
            const leftIdx = H_IDX[leftId];
            const rightIdx = H_IDX[rightId];
            const leftInTwPool = twCandidates.includes(leftId);
            const rightInTwPool = twCandidates.includes(rightId);
            const lChoices = input.currentSynergyEnabled
              ? (harmonyChoicesMap.get(leftId) ?? [{ stars: 0, cores: 0, sShards: 0, spShards: 0 }])
              : [{ stars: currentStars[leftId], cores: 0, sShards: 0, spShards: 0 }];
            const rChoices = input.currentSynergyEnabled
              ? (harmonyChoicesMap.get(rightId) ?? [{ stars: 0, cores: 0, sShards: 0, spShards: 0 }])
              : [{ stars: currentStars[rightId], cores: 0, sShards: 0, spShards: 0 }];

            let lastLHarmSig = '';
            const prevLeftTmp = workStars[leftIdx];
            for (let lci = 0; lci < lChoices.length; lci++) {
              const lc = lChoices[lci];
              const mlCores = mCores + lc.cores;
              if (mlCores + minSynCores > totalAwakeningCores) break;
              const mlShards = mc.sShards + lc.sShards;
              if (mlShards + minSynShards > totalSShardsPool) continue;

              // 快速模式：S 碎片充足时，协同位 0★ 被 5★ 严格支配（0 核心、+8% 攻、+5 金星）
              if (
                isFast &&
                input.currentSynergyEnabled &&
                lc.stars === 0 &&
                HERO_DATABASE[leftId].rarity === 'S' &&
                totalSShardsPool >= 1680
              ) {
                continue;
              }

              // 快速模式：左协同不在连携池且 >=7★ 时，若无法改变同调金星/红星档位或实际 5 人矩阵门槛则跳过冗余中间星级
              if (isFast && input.currentSynergyEnabled && !leftInTwPool && lc.stars >= 7) {
                const lRed = lc.stars - 6;
                let matTag = 0;
                if (matrixAvailable) {
                  workStars[leftIdx] = lc.stars;
                  matTag = resolveMatrixRedLevelForStars(workStars, H_IDX, mainId, maxFundedMatrixLv);
                  workStars[leftIdx] = prevLeftTmp;
                }
                const sig = `${Math.min(6, mc.stars) + Math.min(6, lc.stars)}|${Math.floor(lRed / 2)}|${matTag}`;
                if (sig === lastLHarmSig) continue;
                lastLHarmSig = sig;
              }

              const prevLeftStar = workStars[leftIdx];
              if (input.currentSynergyEnabled) workStars[leftIdx] = lc.stars;
              const mlMask = input.currentSynergyEnabled ? mMask | sBitByHero[leftIdx] : mMask;

              let lastRHarmSig = '';
              for (let rci = 0; rci < rChoices.length; rci++) {
                const rc = rChoices[rci];
                const trioCores = mlCores + rc.cores;
                if (trioCores + minSynCores > totalAwakeningCores) break;
                const trioShards = mlShards + rc.sShards;
                if (trioShards + minSynShards > totalSShardsPool) continue;

                // 快速模式：S 碎片充足时，协同位 0★ 被 5★ 严格支配（0 核心、+8% 攻、+5 金星）
                if (
                  isFast &&
                  input.currentSynergyEnabled &&
                  rc.stars === 0 &&
                  HERO_DATABASE[rightId].rarity === 'S' &&
                  totalSShardsPool >= 1680
                ) {
                  continue;
                }

                // 快速模式：当左右协同均不在连携池且非矩阵模式时，仅保留能跨过左右协同 Lv.1~6 的星级档位
                if (isFast && input.currentSynergyEnabled && !rightInTwPool && rc.stars >= 7 && !matrixAvailable) {
                  const gSum = Math.min(6, mc.stars) + Math.min(6, lc.stars) + Math.min(6, rc.stars);
                  const rSum = gSum === 18 ? Math.max(0, mc.stars - 6) + Math.max(0, lc.stars - 6) + Math.max(0, rc.stars - 6) : 0;
                  const lvL = rSum > 0 ? Math.min(6, Math.floor(rSum / 4) + 1) : 0;
                  const lvR = rSum > 0 ? Math.min(6, Math.floor((rSum + 2) / 4)) : 0;
                  const rSig = `${gSum}|${lvL}|${lvR}`;
                  if (rSig === lastRHarmSig) continue;
                  lastRHarmSig = rSig;
                }

                // 矩阵模式快速剪枝：右协同不在连携池且 >=7★ 时，若不跨过左右协同 Lv.1~6 且不跨过实际 5 人矩阵门槛则跳过
                if (isFast && input.currentSynergyEnabled && !rightInTwPool && rc.stars >= 7 && matrixAvailable) {
                  const gSum = Math.min(6, mc.stars) + Math.min(6, lc.stars) + Math.min(6, rc.stars);
                  const rSum = gSum === 18 ? Math.max(0, mc.stars - 6) + Math.max(0, lc.stars - 6) + Math.max(0, rc.stars - 6) : 0;
                  const lvL = rSum > 0 ? Math.min(6, Math.floor(rSum / 4) + 1) : 0;
                  const lvR = rSum > 0 ? Math.min(6, Math.floor((rSum + 2) / 4)) : 0;
                  const prevStarTmp = workStars[rightIdx];
                  workStars[rightIdx] = rc.stars;
                  const matLvNow = resolveMatrixRedLevelForStars(workStars, H_IDX, mainId, maxFundedMatrixLv);
                  workStars[rightIdx] = prevStarTmp;
                  const rSig = `${gSum}|${lvL}|${lvR}|${matLvNow}`;
                  if (rSig === lastRHarmSig) continue;
                  lastRHarmSig = rSig;
                }

                const prevRightStar = workStars[rightIdx];
                if (input.currentSynergyEnabled) workStars[rightIdx] = rc.stars;
                const trioMask = input.currentSynergyEnabled ? mlMask | sBitByHero[rightIdx] : mlMask;

                // 递归组合连携槽位（严格递增索引去重；若与 left/right 重合则复用同一星级；放不满时自动作为 NONE 槽结算）
                const twIds: SurvivorHeroId[] = [];
                const twIdxList: number[] = [];

                let innerComboTicks = 0;
                const subFracNow =
                  (lci + (rci + 1) / Math.max(1, rChoices.length)) /
                  Math.max(1, lChoices.length);
                const pctNow = 2 + ((pairBaseWork + subFracNow) / totalPairWork) * 93;

                function* recurseTw(
                  startIdx: number,
                  depth: number,
                  curC: number,
                  curS: number,
                  curSp: number,
                  curMask: number,
                ): Generator<void, void, void> {
                  if (depth === slotCap || startIdx >= twCandidates.length) {
                    evaluateCoreCombo(
                      mainId,
                      leftId,
                      rightId,
                      twIds,
                      twIdxList,
                      depth,
                      curMask,
                      curC,
                      curS,
                      curSp,
                    );
                    if ((++innerComboTicks & 255) === 0) {
                      reportProgress('allocate', pctNow);
                      yield;
                    }
                    return;
                  }

                  let branched = false;
                  for (let ti = startIdx; ti < twCandidates.length; ti++) {
                    const tid = twCandidates[ti];
                    const tIdx = H_IDX[tid];
                    const sharedWithL = input.currentSynergyEnabled && tid === leftId;
                    const sharedWithR = input.currentSynergyEnabled && tid === rightId;

                    if (sharedWithL || sharedWithR) {
                      const sharedStar = sharedWithL ? lc.stars : rc.stars;
                      if (sharedStar < 7) continue;
                      branched = true;
                      twIds.push(tid);
                      twIdxList.push(tIdx);
                      yield* recurseTw(ti + 1, depth + 1, curC, curS, curSp, curMask);
                      twIds.pop();
                      twIdxList.pop();
                      continue;
                    }

                    const tChoices = twChoicesMap.get(tid) ?? [];
                    const prevTStar = workStars[tIdx];
                    const spBaseCoreRefund =
                      HERO_DATABASE[tid].rarity === 'SP'
                        ? (AWAKENING_CORES_COUNT_CUMULATED.SP[currentStars[tid]] ?? 0)
                        : 0;
                    for (let tci = 0; tci < tChoices.length; tci++) {
                      const tc = tChoices[tci];
                      const adjustedC = curC + tc.cores - spBaseCoreRefund;
                      if (adjustedC + minSynCores > totalAwakeningCores) break;
                      const nextS = curS + tc.sShards;
                      if (nextS + minSynShards > totalSShardsPool) continue;
                      const nextSp = curSp + tc.spShards;
                      if (nextSp > remainSpShards) continue;

                      branched = true;
                      workStars[tIdx] = tc.stars;
                      twIds.push(tid);
                      twIdxList.push(tIdx);
                      yield* recurseTw(
                        ti + 1,
                        depth + 1,
                        adjustedC,
                        nextS,
                        nextSp,
                        curMask | sBitByHero[tIdx],
                      );
                      twIds.pop();
                      twIdxList.pop();
                    }
                    workStars[tIdx] = prevTStar;
                  }

                  if (!branched) {
                    evaluateCoreCombo(
                      mainId,
                      leftId,
                      rightId,
                      twIds,
                      twIdxList,
                      depth,
                      curMask,
                      curC,
                      curS,
                      curSp,
                    );
                    if ((++innerComboTicks & 255) === 0) {
                      reportProgress('allocate', pctNow);
                      yield;
                    }
                  }
                }

                // 快速模式：进入 recurseTw 前做乐观上界剪枝（所有未选候选与板凳全拉到预算允许上限）
                if (isFast && worstHeapEntry && twCandidates.length > 0 && slotCap > 0) {
                  let ubSynIdx = -1;
                  for (let si = synTable.levels.length - 1; si >= 0; si--) {
                    if (
                      trioCores + synTable.cores[si] <= totalAwakeningCores &&
                      trioShards + synTable.shards[si] <= totalSShardsPool
                    ) {
                      ubSynIdx = si;
                      break;
                    }
                  }
                  if (ubSynIdx >= 0) {
                    const ubSynLv = synTable.levels[ubSynIdx];
                    const savedArr: number[] = [];
                    const ubTwIdx: number[] = [];
                    for (let ti = 0; ti < twCandidates.length && ubTwIdx.length < 4; ti++) {
                      const tid = twCandidates[ti];
                      const tIdx = H_IDX[tid];
                      const tCh = twChoicesMap.get(tid) ?? [];
                      if (tCh.length > 0 && tid !== leftId && tid !== rightId) {
                        savedArr.push(tIdx, workStars[tIdx]);
                        workStars[tIdx] = tCh[tCh.length - 1].stars;
                        ubTwIdx.push(tIdx);
                      } else if (tid === leftId && lc.stars >= 7) {
                        ubTwIdx.push(tIdx);
                      } else if (tid === rightId && rc.stars >= 7) {
                        ubTwIdx.push(tIdx);
                      }
                    }
                    const savedS: number[] = [];
                    for (let i = 0; i < S_COUNT; i++) {
                      const sIdx = sIndices[i];
                      savedS.push(workStars[sIdx]);
                      if ((trioMask & (1 << i)) === 0 && workStars[sIdx] < 5) workStars[sIdx] = 5;
                    }
                    const savedDon = workStars[donIdx];
                    const savedVul = workStars[vulIdx];
                    if (donChoices.length > 0) workStars[donIdx] = donChoices[donChoices.length - 1].stars;
                    if (vulChoices.length > 0) workStars[vulIdx] = vulChoices[vulChoices.length - 1].stars;

                    const ub = fastEval.scoreFast(
                      workStars,
                      mainIdx,
                      leftIdx,
                      rightIdx,
                      ubTwIdx,
                      Math.min(slotCap, ubTwIdx.length),
                      ubSynLv,
                      maxFundedMatrixLv,
                    );
                    workStars[donIdx] = savedDon;
                    workStars[vulIdx] = savedVul;
                    for (let i = 0; i < S_COUNT; i++) workStars[sIndices[i]] = savedS[i];
                    for (let i = 0; i < savedArr.length; i += 2) workStars[savedArr[i]] = savedArr[i + 1];

                    if (ub < worstHeapEntry.score - SCORE_EPS * Math.max(1, Math.abs(worstHeapEntry.score))) {
                      workStars[rightIdx] = prevRightStar;
                      continue;
                    }
                  }
                }

                yield* recurseTw(0, 0, trioCores, trioShards, mc.spShards, trioMask);

                workStars[rightIdx] = prevRightStar;
                iter++;
                if ((iter & 7) === 7) {
                  reportProgress('allocate', pctNow);
                  yield;
                }
              }

              workStars[leftIdx] = prevLeftStar;
            }
            completedPairWork += 1;
            const pct = 2 + (completedPairWork / totalPairWork) * 93;
            reportProgress('allocate', pct);
          }
        }
      }

      // Stage 3: 按阵型去重取 Top-N，再用完整 evaluateLoadout 做 1:1 终审校验
      reportProgress('refine', 96, true);
      const bestByLineup = new Map<string, HeapBuildEntry>();
      for (let i = 0; i < heap.length; i++) {
        const e = heap[i];
        const sig = `${e.mainIdx}|${e.leftIdx}|${e.rightIdx}|${[...e.teamworkIds].sort().join(',')}`;
        const prev = bestByLineup.get(sig);
        if (!prev || compareBuildBetter(e, prev) > 0) {
          bestByLineup.set(sig, e);
        }
      }

      const chosenEntries: HeapBuildEntry[] = Array.from(bestByLineup.values())
        .sort((a, b) => compareBuildBetter(b, a))
        .slice(0, topN);

      if (chosenEntries.length < topN) {
        for (let i = 0; i < heap.length && chosenEntries.length < topN; i++) {
          if (!chosenEntries.includes(heap[i])) chosenEntries.push(heap[i]);
        }
      }

      const topBuilds: SurvivorOptimizedBuild[] = chosenEntries
        .map((e) => {
          const starsObj = {} as Record<SurvivorHeroId, number>;
          for (let i = 0; i < ALL_HERO_IDS.length; i++) {
            starsObj[ALL_HERO_IDS[i]] = e.stars[i];
          }
          const mainId = ALL_HERO_IDS[e.mainIdx];
          const leftId = ALL_HERO_IDS[e.leftIdx];
          const rightId = ALL_HERO_IDS[e.rightIdx];
          const exactScore = fastEval.scoreExact(
            starsObj,
            mainId,
            leftId,
            rightId,
            e.teamworkIds,
            input.currentSynergyEnabled,
            e.synergyLevel,
            e.matrixLevel,
          );
          const cost = calcSurvivorResourceSummary({
            heroes: buildHeroesMap(starsObj),
            synergyEnabled: input.currentSynergyEnabled,
            synergyLevel: e.synergyLevel,
            mainHero: mainId,
            matrixCores: e.matrixCores,
          });
          return {
            mainId,
            leftSynergyId: leftId,
            rightSynergyId: rightId,
            teamworkIds: [...e.teamworkIds],
            synergyEnabled: input.currentSynergyEnabled,
            synergyLevel: e.synergyLevel,
            matrixCores: e.matrixCores,
            matrixLevel: e.matrixLevel,
            stars: starsObj,
            score: exactScore,
            gainPercent: baselineScore > 0 ? (exactScore / baselineScore - 1) * 100 : 0,
            awakeningCoresUsed: cost.awakeningCores,
            sShardsUsed: cost.sShards,
            spShardsUsed: cost.spShards,
            sShardsAdded: Math.max(0, cost.sShards - currentCost.sShards),
            spShardsAdded: Math.max(0, e.spShardsAdded),
            matrixCoresUsed: cost.matrixCores,
          };
        })
        .sort((a, b) => {
          const diff = b.score - a.score;
          const tol = SCORE_EPS * Math.max(1, Math.abs(a.score), Math.abs(b.score));
          if (Math.abs(diff) > tol) return diff;
          if (a.awakeningCoresUsed !== b.awakeningCoresUsed) {
            return a.awakeningCoresUsed - b.awakeningCoresUsed;
          }
          return a.sShardsUsed - b.sShardsUsed;
        });

      const elapsedMs = Math.round(nowMs() - startedAt);
      options.onProgress?.({
        phase: 'refine',
        percent: 100,
        evaluated,
        elapsedMs,
      });

      return {
        baselineScore,
        totalAwakeningCores,
        totalSShardsPool,
        remainSpShards,
        topBuilds,
        evaluated,
        elapsedMs,
      };
    },
    options,
  );

  return result;
}

export { calcHarmonyLevels };

/**
 * 《弹壳特攻队》特工分配优化器（SIO 同款精确星级组合 + 同调区间内寻优 + 时间片异步调度）
 * 核心业务约束：
 * 1. 特工觉醒核心：按账号所有核心总数（含已投入）全局重分配（覆盖 S/SP/普通觉醒 + 同调 + 矩阵）。
 * 2. S 特工碎片：自动叠加上阵/已投入的 S 碎片 + 背包剩余 S 碎片，S 特工支持完全重置重分配。
 * 3. SP 特工碎片：SP 特工不可重置降星（严格保持 stars >= 当前星级），仅用背包剩余 SP 碎片向上升星。
 * 4. 协同槽严格排除 SP 特工（只允许 S + 普通）；所有有协同词条的特工无截断全量配对并双向评估左右槽。
 * 5. 同调等级严格落在 [minHarmonyLevel, maxHarmonyLevel] 区间内，绝不越界。
 */

import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
} from '../constants/gear-whitelist';
import {
  ALL_HERO_IDS,
  AWAKENING_CORES_COUNT_CUMULATED,
  COMMON_HERO_IDS,
  DEFAULT_SURVIVOR_OPT_MAIN_IDS,
  HARMONY_LEVEL_STATS,
  HERO_DATABASE,
  MATRIX_CORES_COUNT_CUMULATED,
  MATRIX_DATABASE,
  SHARDS_COUNT_CUMULATED,
  SYNERGY_ELIGIBLE_HERO_IDS,
  SYNERGY_MILESTONE_LEVELS,
  S_HERO_IDS,
  UI_VISIBLE_HERO_IDS,
  type SurvivorHeroId,
} from '../constants/hero-database';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  aggregateSurvivors,
  calcHarmonyLevels,
  calcSingleHeroCost,
  calcSurvivorResourceSummary,
  calcTeamworkSlotCount,
  resolveMatrixSquadState,
} from '../engine/hero-eval';
import {
  computeSlotStaticStats,
  createFastEvalWorkspace,
  evaluateBufferExact,
  evaluateLoadout,
  type CombatContext,
  type LoadoutMap,
} from '../engine/multiplier';
import { sumThresholdStats } from '../engine/stat-vector';
import { resolveCombatRuntime } from '../engine/subsystems';
import { createEmptyAccountProfile, type HeroEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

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

const S_TRIO_STARS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;
const COMMON_TRIO_STARS = [5, 6, 7, 8, 9, 10, 11, 12] as const;
const SP_MILESTONES = [5, 6, 7, 8, 9, 10, 11, 12] as const;
const S_TEAMWORK_MILESTONES = [5, 6, 7, 8, 10, 12, 14] as const;
const MATRIX_RED_THRESHOLDS = new Set<number>(MATRIX_DATABASE.map((m) => m.needStars));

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

function getHeroTrioStars(id: SurvivorHeroId, minStar: number): number[] {
  const def = HERO_DATABASE[id];
  const raw = def.rarity === 'S' ? S_TRIO_STARS : COMMON_TRIO_STARS;
  const out: number[] = [];
  if (minStar >= 0 && minStar <= def.starsLimit) {
    out.push(minStar);
  }
  for (let i = 0; i < raw.length; i++) {
    const st = raw[i];
    if (st >= minStar && st <= def.starsLimit && !out.includes(st)) {
      out.push(st);
    }
  }
  out.sort((a, b) => a - b);
  return out;
}

function getHeroExtraMilestones(id: SurvivorHeroId, minStar: number): number[] {
  const def = HERO_DATABASE[id];
  const raw =
    def.rarity === 'S'
      ? S_TEAMWORK_MILESTONES
      : def.rarity === 'SP'
        ? SP_MILESTONES
        : COMMON_TRIO_STARS;
  const out: number[] = [];
  if (minStar >= 0 && minStar <= def.starsLimit) out.push(minStar);
  for (let i = 0; i < raw.length; i++) {
    const st = raw[i];
    if (st >= minStar && st <= def.starsLimit && !out.includes(st)) {
      out.push(st);
    }
  }
  out.sort((a, b) => a - b);
  return out;
}

interface LineupCandidate {
  mainId: SurvivorHeroId;
  leftId: SurvivorHeroId;
  rightId: SurvivorHeroId;
  /** 有序候选连携槽列表（最多 4 格，实际按 calcTeamworkSlotCount(mainStars) 截取生效） */
  teamworkIds: SurvivorHeroId[];
}

function toTeamworkRecord(ids: readonly SurvivorHeroId[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < ids.length; i++) {
    out[String(i)] = ids[i];
  }
  return out;
}

function generateTeamworkCombosForMain(
  pool: readonly SurvivorHeroId[],
  currentTeamwork: readonly SurvivorHeroId[],
  baseStars: Record<SurvivorHeroId, number>,
  mainId: SurvivorHeroId,
): SurvivorHeroId[][] {
  const rawUnique = Array.from(
    new Set(pool.filter((id) => id in HERO_DATABASE && id !== mainId)),
  );
  // 伏尔甘/多纳泰罗不占连携格即可全局生效，候选充足时优先把连携格留给必须上槽的强力特工
  const nonGlobal = rawUnique.filter((id) => id !== 'Vulcan' && id !== 'Donatello');
  const unique = nonGlobal.length >= 4 ? nonGlobal : rawUnique;

  if (unique.length === 0) {
    return [currentTeamwork.filter((id) => id !== mainId).slice(0, 4)];
  }

  const priorityScore = (id: SurvivorHeroId): number => {
    let sc = baseStars[id] ?? 0;
    if (currentTeamwork.includes(id)) sc += 25;
    if (id === 'Taloxa' || id === 'Venato') sc += 22;
    if (id === 'Raphael' || id === 'Michelangelo' || id === 'Nezha' || id === 'Loki') {
      sc += 21;
    }
    if (id === 'Master Yang' || id === 'Metalia' || id === 'Joey') sc += 16;
    if (id === 'Elaine') sc += 14;
    if (id === 'King' || id === 'Worm' || id === 'Common') sc += 8;
    return sc;
  };

  const sorted = [...unique].sort((a, b) => priorityScore(b) - priorityScore(a));
  if (sorted.length <= 4) {
    return [sorted];
  }

  const trimmed = sorted.slice(0, 7);
  const combos: SurvivorHeroId[][] = [];
  const seen = new Set<string>();

  const pushCombo = (arr: SurvivorHeroId[]) => {
    const uniq = Array.from(new Set(arr)).slice(0, 4);
    if (uniq.length === 0) return;
    const key = [...uniq].sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);
    // 保持按价值降序，确保 12~13★ 取前 3 格、14★ 觉8 展开全部 4 格均是最优顺序
    uniq.sort((a, b) => priorityScore(b) - priorityScore(a));
    combos.push(uniq);
  };

  const curValid = currentTeamwork.filter((id) => unique.includes(id));
  if (curValid.length >= 4) {
    pushCombo(curValid.slice(0, 4));
  } else if (curValid.length > 0) {
    const fill = sorted.filter((id) => !curValid.includes(id));
    pushCombo([...curValid, ...fill].slice(0, 4));
  }

  for (let i = 0; i < trimmed.length; i++) {
    for (let j = i + 1; j < trimmed.length; j++) {
      for (let k = j + 1; k < trimmed.length; k++) {
        for (let l = k + 1; l < trimmed.length; l++) {
          pushCombo([trimmed[i], trimmed[j], trimmed[k], trimmed[l]]);
          if (combos.length >= 20) return combos;
        }
      }
    }
  }
  return combos;
}

/**
 * 构建协同槽候选列表（严格排除 SP；完整保留全部有协同词条的特工，绝不截断丢弃凛音/塔洛西娅等）
 */
function buildHarmonyCandidates(
  synergyPool: readonly SurvivorHeroId[],
  baseStars: Record<SurvivorHeroId, number>,
): SurvivorHeroId[] {
  const rawSynPool = (
    synergyPool.length > 0 ? synergyPool : SYNERGY_ELIGIBLE_HERO_IDS
  ).filter((id) => id in HERO_DATABASE && HERO_DATABASE[id].rarity !== 'SP');

  const unique = Array.from(new Set(rawSynPool));
  const withHarmony = unique.filter((id) => id in HARMONY_LEVEL_STATS);
  const withoutHarmony = unique
    .filter((id) => !(id in HARMONY_LEVEL_STATS))
    .sort((a, b) => (baseStars[b] ?? 0) - (baseStars[a] ?? 0));

  // 有协同词条的全部保留（最多 8 个），无协同词条的普通特工最多补 1 个高星代表即可
  const result = [...withHarmony];
  if (withoutHarmony.length > 0 && result.length < 9) {
    result.push(withoutHarmony[0]);
  }
  return result;
}

/**
 * 构建 SIO 对齐的同调候选等级表（严格限定在 [floorLv, capLv] 内，含 <60 的免费核心 +4 档位）
 */
function buildSynergyCandidateTable(
  enabled: boolean,
  minLv: number,
  maxLv: number,
): { floorLv: number; capLv: number; levels: number[] } {
  if (!enabled) {
    return { floorLv: 0, capLv: 0, levels: [0] };
  }
  const floorLv = Math.max(0, Math.min(100, Math.floor(minLv)));
  const capLv = Math.max(floorLv, Math.min(100, Math.floor(maxLv)));
  const set = new Set<number>([floorLv, capLv]);

  for (let i = 0; i < SYNERGY_MILESTONE_LEVELS.length; i++) {
    const lv = SYNERGY_MILESTONE_LEVELS[i];
    if (lv >= floorLv && lv <= capLv) {
      set.add(lv);
      // 对齐 SIO 2v3xpd4d2a2q6.js L291：60 级前每 5 级才耗核心，+4 级可低成本白嫖攻击力
      if (lv < 60) {
        const plus4 = Math.min(capLv, lv + 4);
        if (plus4 >= floorLv) set.add(plus4);
      }
    }
  }

  // 若区间极窄（例如 21~25），确保区间内关键整5点/边界都在表内
  const levels = Array.from(set).sort((a, b) => a - b);
  return { floorLv, capLv, levels };
}

function findMaxSynergyLevel(
  remCores: number,
  remSShards: number,
  levels: readonly number[],
): number {
  for (let i = levels.length - 1; i >= 0; i--) {
    const lv = levels[i];
    if (
      (AWAKENING_CORES_COUNT_CUMULATED.synergy[lv] ?? Infinity) <= remCores &&
      (SHARDS_COUNT_CUMULATED.synergy[lv] ?? Infinity) <= remSShards
    ) {
      return lv;
    }
  }
  return -1;
}

/**
 * 选取若干个不同核心消耗台阶的同调等级（最高可行 + 向下退 1~3 个核心台阶，供精调权衡同调 vs 连携/矩阵）
 */
function pickSteppedSynergyLevels(
  remCores: number,
  remSShards: number,
  levels: readonly number[],
  maxCount = 4,
): number[] {
  const out: number[] = [];
  let lastCoreCost = Infinity;
  for (let i = levels.length - 1; i >= 0; i--) {
    const lv = levels[i];
    const c = AWAKENING_CORES_COUNT_CUMULATED.synergy[lv] ?? Infinity;
    const s = SHARDS_COUNT_CUMULATED.synergy[lv] ?? Infinity;
    if (c > remCores || s > remSShards) continue;
    if (out.length === 0 || c < lastCoreCost) {
      out.push(lv);
      lastCoreCost = c;
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

/**
 * 预编译固定装备 + 科技 + 技能运行时基座，避免热路径反复执行 resolveCombatRuntime
 */
function createFastHeroEvaluator(loadout: LoadoutMap, baseContext: CombatContext) {
  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  let totalChaosStars = 0;
  for (const s of slots) {
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS' || s.stashChaos) {
      totalChaosStars += Math.min(10, Math.max(0, s.c));
    }
  }

  const baseProfile = baseContext.accountProfile ?? createEmptyAccountProfile();
  const skillsRecord: Record<string, boolean> = { ...(baseProfile.skills ?? {}) };

  const makeBlankHeroCtx = (mainHero?: string): CombatContext => ({
    ...baseContext,
    accountProfile: {
      ...baseProfile,
      meta: {
        ...baseProfile.meta,
        mainHero,
        synergy: false,
        synergyLevel: 0,
        harmonyL: undefined,
        harmonyR: undefined,
        teamwork: undefined,
        matrixLevel: 0,
      },
      heroes: {},
    },
  });

  const ctxNormal = makeBlankHeroCtx(undefined);
  const rtNormal = resolveCombatRuntime(ctxNormal);
  const rtVenato = resolveCombatRuntime(makeBlankHeroCtx('Venato'));

  const baseBuf = createStatBuffer();
  for (const [k, v] of Object.entries(rtNormal.baseStaticStats)) {
    if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
  }
  for (const s of slots) {
    const staticMap = computeSlotStaticStats(s, ctxNormal, rtNormal);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }
  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  const workBuf = createStatBuffer();
  const ws = createFastEvalWorkspace();

  return {
    scoreFast(
      stars: Record<SurvivorHeroId, number>,
      mainId: SurvivorHeroId,
      leftId: SurvivorHeroId,
      rightId: SurvivorHeroId,
      teamworkIds: readonly SurvivorHeroId[],
      synergyEnabled: boolean,
      synergyLevel: number,
      matrixCores: number,
    ): { score: number; matrixLevel: number } {
      const heroes = buildHeroesMap(stars);
      const matrixState = resolveMatrixSquadState(heroes, mainId, synergyEnabled, { matrixCores });
      const heroProfile = {
        ...baseProfile,
        meta: {
          ...baseProfile.meta,
          mainHero: mainId,
          synergy: synergyEnabled,
          synergyLevel: synergyEnabled ? synergyLevel : 0,
          harmonyL: synergyEnabled ? leftId : undefined,
          harmonyR: synergyEnabled ? rightId : undefined,
          teamwork: toTeamworkRecord(teamworkIds),
          matrixLevel: matrixState.effectiveLevel,
        },
        heroes,
      };
      const agg = aggregateSurvivors(heroProfile, skillsRecord, rtNormal.gameMode);

      workBuf.set(baseBuf);
      for (const [k, v] of Object.entries(agg.stats)) {
        if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
          workBuf[STAT_INDEX[k as StatKey]] += v;
        }
      }
      const rt = mainId === 'Venato' ? rtVenato : rtNormal;
      const score = evaluateBufferExact(workBuf, slots, totalChaosStars, rt, ws);
      return { score, matrixLevel: matrixState.effectiveLevel };
    },
    scoreExact(
      stars: Record<SurvivorHeroId, number>,
      mainId: SurvivorHeroId,
      leftId: SurvivorHeroId,
      rightId: SurvivorHeroId,
      teamworkIds: readonly SurvivorHeroId[],
      synergyEnabled: boolean,
      synergyLevel: number,
      matrixCores: number,
    ): { score: number; matrixLevel: number } {
      const heroes = buildHeroesMap(stars);
      const matrixState = resolveMatrixSquadState(heroes, mainId, synergyEnabled, { matrixCores });
      const ctx: CombatContext = {
        ...baseContext,
        accountProfile: {
          ...baseProfile,
          meta: {
            ...baseProfile.meta,
            mainHero: mainId,
            synergy: synergyEnabled,
            synergyLevel: synergyEnabled ? synergyLevel : 0,
            harmonyL: synergyEnabled ? leftId : undefined,
            harmonyR: synergyEnabled ? rightId : undefined,
            teamwork: toTeamworkRecord(teamworkIds),
            matrixLevel: matrixState.effectiveLevel,
          },
          heroes,
        },
      };
      const ev = evaluateLoadout(loadout, ctx);
      return { score: ev.multiplier, matrixLevel: matrixState.effectiveLevel };
    },
  };
}

/**
 * 异步时间片特工优化器（SIO 同款三特工星级联合枚举 + 协同双向评估 + 同调区间内精确填充）
 */
export async function runSurvivorOptimizerAsync(
  input: SurvivorOptimizeInput,
  options: TimeSliceOptions & {
    onProgress?: (progress: SurvivorOptimizeProgress) => void;
  } = {},
): Promise<SurvivorOptimizeResult | null> {
  const startedAt = nowMs();
  const topN = Math.max(1, Math.min(5, input.topN ?? 3));

  const currentStars = {} as Record<SurvivorHeroId, number>;
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    currentStars[id] = sanitizeHeroStar(id, input.currentStars[id]);
  }

  const fastEval = createFastHeroEvaluator(input.loadout, input.baseContext);

  const currentCost = calcSurvivorResourceSummary({
    heroes: buildHeroesMap(currentStars),
    synergyEnabled: input.currentSynergyEnabled,
    synergyLevel: input.currentSynergyLevel,
    mainHero: input.currentMainId,
    matrixCores: input.currentMatrixCores,
  });

  const baselineScore = fastEval.scoreExact(
    currentStars,
    input.currentMainId,
    input.currentLeftSynergyId,
    input.currentRightSynergyId,
    input.currentTeamworkIds,
    input.currentSynergyEnabled,
    input.currentSynergyLevel,
    input.currentMatrixCores,
  ).score;

  // S 特工可重置：总 S 碎片池 = 当前已投入 S 碎片（含当前同调） + 背包剩余 S 碎片
  // 矩阵能量：总矩阵能量池 = 外部已投入矩阵能量 + 背包剩余矩阵能量
  const totalSShardsPool = currentCost.sShards + Math.max(0, Math.floor(input.remainSShards || 0));
  const totalAwakeningCores = Math.max(0, Math.floor(input.totalAwakeningCores || 0));
  const remainSpShards = Math.max(0, Math.floor(input.remainSpShards || 0));
  const matrixCoresBudget =
    Math.max(0, Math.floor(input.currentMatrixCores || 0)) +
    Math.max(0, Math.floor(input.matrixCoresBudget || 0));

  let lockedSpCores = 0;
  let lockedSpShardsBase = 0;
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    if (HERO_DATABASE[id].rarity === 'SP') {
      const c = calcSingleHeroCost(id, currentStars[id]);
      lockedSpCores += c.cores;
      lockedSpShardsBase += c.shards;
    }
  }

  const rawMinLv = input.minHarmonyLevel ?? 0;
  const rawMaxLv = input.maxHarmonyLevel ?? 100;
  const synTable = buildSynergyCandidateTable(input.currentSynergyEnabled, rawMinLv, rawMaxLv);
  const minSynCores = input.currentSynergyEnabled
    ? (AWAKENING_CORES_COUNT_CUMULATED.synergy[synTable.floorLv] ?? 0)
    : 0;
  const minSynShards = input.currentSynergyEnabled
    ? (SHARDS_COUNT_CUMULATED.synergy[synTable.floorLv] ?? 0)
    : 0;

  const mainPool = (
    input.mainPool.length > 0 ? input.mainPool : DEFAULT_SURVIVOR_OPT_MAIN_IDS
  ).filter((id) => id in HERO_DATABASE);
  const harmonyCandidates = buildHarmonyCandidates(input.synergyPool, currentStars);
  const effectiveTwPool =
    input.teamworkPool.length > 0 ? input.teamworkPool : input.currentTeamworkIds;

  // 空基底星级（SP 锁定当前星级，普通特工默认金 5，其余 S 为 0）
  const baseBlankStars = {} as Record<SurvivorHeroId, number>;
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    const def = HERO_DATABASE[id];
    if (def.rarity === 'SP') baseBlankStars[id] = currentStars[id];
    else if (def.rarity === 'Common') baseBlankStars[id] = COMMON_HERO_IDS.includes(id) ? 5 : 0;
    else baseBlankStars[id] = 0;
  }

  let evaluated = 0;
  const bestBySignature = new Map<string, SurvivorOptimizedBuild>();
  const variantPool: SurvivorOptimizedBuild[] = [];

  const registerBuild = (plan: SurvivorOptimizedBuild) => {
    const sig = `${plan.mainId}|${plan.leftSynergyId}|${plan.rightSynergyId}|${[...plan.teamworkIds].sort().join(',')}`;
    const existing = bestBySignature.get(sig);
    if (!existing || plan.score > existing.score) {
      bestBySignature.set(sig, plan);
    }
    if (variantPool.length < 24 || plan.score > variantPool[variantPool.length - 1].score) {
      const starSig = `${sig}|${plan.synergyLevel}|${plan.stars[plan.mainId]}-${plan.stars[plan.leftSynergyId]}-${plan.stars[plan.rightSynergyId]}`;
      const idx = variantPool.findIndex(
        (v) =>
          `${v.mainId}|${v.leftSynergyId}|${v.rightSynergyId}|${[...v.teamworkIds].sort().join(',')}|${v.synergyLevel}|${v.stars[v.mainId]}-${v.stars[v.leftSynergyId]}-${v.stars[v.rightSynergyId]}` ===
          starSig,
      );
      if (idx >= 0) {
        if (plan.score > variantPool[idx].score) variantPool[idx] = plan;
      } else {
        variantPool.push(plan);
      }
      variantPool.sort((a, b) => b.score - a.score);
      if (variantPool.length > 24) variantPool.length = 24;
    }
  };

  /**
   * 严格校验预算与同调区间 [floorLv, capLv]，并构建方案对象
   */
  const checkBudgetAndBuild = (
    stars: Record<SurvivorHeroId, number>,
    lineup: LineupCandidate,
    synLv: number,
    matrixCapCores: number,
  ): SurvivorOptimizedBuild | null => {
    if (input.currentSynergyEnabled) {
      if (synLv < synTable.floorLv || synLv > synTable.capLv) return null;
    } else if (synLv !== 0) {
      return null;
    }

    for (let i = 0; i < ALL_HERO_IDS.length; i++) {
      const id = ALL_HERO_IDS[i];
      if (HERO_DATABASE[id].rarity === 'SP' && stars[id] < currentStars[id]) {
        return null;
      }
    }

    const cost = calcSurvivorResourceSummary({
      heroes: buildHeroesMap(stars),
      synergyEnabled: input.currentSynergyEnabled,
      synergyLevel: synLv,
      mainHero: lineup.mainId,
      matrixCores: matrixCapCores,
    });

    const spAdded = cost.spShards - lockedSpShardsBase;
    if (
      cost.awakeningCores > totalAwakeningCores ||
      cost.sShards > totalSShardsPool ||
      spAdded > remainSpShards ||
      cost.matrixCores > matrixCoresBudget
    ) {
      return null;
    }

    const activeSlotCount = calcTeamworkSlotCount(stars[lineup.mainId] ?? 0);
    const activeTw = lineup.teamworkIds
      .filter((id) => id !== lineup.mainId)
      .slice(0, activeSlotCount);

    evaluated++;
    const ev = fastEval.scoreFast(
      stars,
      lineup.mainId,
      lineup.leftId,
      lineup.rightId,
      activeTw,
      input.currentSynergyEnabled,
      synLv,
      cost.matrixCores,
    );

    const gainPercent = baselineScore > 0 ? (ev.score / baselineScore - 1) * 100 : 0;
    return {
      mainId: lineup.mainId,
      leftSynergyId: lineup.leftId,
      rightSynergyId: lineup.rightId,
      teamworkIds: activeTw,
      synergyEnabled: input.currentSynergyEnabled,
      synergyLevel: synLv,
      matrixCores: cost.matrixCores,
      matrixLevel: ev.matrixLevel,
      stars: { ...stars },
      score: ev.score,
      gainPercent,
      awakeningCoresUsed: cost.awakeningCores,
      sShardsUsed: cost.sShards,
      sShardsAdded: Math.max(0, cost.sShards - currentCost.sShards),
      spShardsAdded: Math.max(0, spAdded),
      matrixCoresUsed: cost.matrixCores,
    };
  };

  /**
   * 剩余 S 碎片自动补齐板凳 S 特工到 5★（每名 +8% atkHeroPercent 且 0 核心消耗，对齐 SIO L1109-1119）
   */
  const fillBenchS5Stars = (stars: Record<SurvivorHeroId, number>, remSShards: number): number => {
    const cost5 = SHARDS_COUNT_CUMULATED.S[5];
    let left = remSShards;
    if (left < cost5) return left;
    for (let i = 0; i < S_HERO_IDS.length; i++) {
      const id = S_HERO_IDS[i];
      if (stars[id] >= 5) continue;
      const need = cost5 - SHARDS_COUNT_CUMULATED.S[stars[id]];
      if (need <= left) {
        stars[id] = 5;
        left -= need;
      }
    }
    return left;
  };

  /**
   * 计算给定星级分布的静态核心与 S 碎片开销（不含同调与矩阵）
   */
  const computeHeroCoresAndS = (stars: Record<SurvivorHeroId, number>) => {
    let cores = 0;
    let sShards = 0;
    let spAdded = 0;
    for (let i = 0; i < ALL_HERO_IDS.length; i++) {
      const id = ALL_HERO_IDS[i];
      const st = stars[id];
      if (st <= 0) continue;
      const def = HERO_DATABASE[id];
      const c = calcSingleHeroCost(id, st);
      cores += c.cores;
      if (def.rarity === 'S') sShards += c.shards;
      else if (def.rarity === 'SP') spAdded += c.shards;
    }
    return { cores, sShards, spAdded: spAdded - lockedSpShardsBase };
  };

  /**
   * 根据矩阵能量预算计算有效矩阵核心消耗（若矩阵觉醒核心超预算则自动降档或置 0）
   */
  const resolveAffordableMatrix = (
    stars: Record<SurvivorHeroId, number>,
    mainId: SurvivorHeroId,
    remCoresBeforeMatrix: number,
  ): { matrixCores: number; matrixAwakeCores: number } => {
    if (!input.currentSynergyEnabled || matrixCoresBudget < MATRIX_CORES_COUNT_CUMULATED[1]) {
      return { matrixCores: 0, matrixAwakeCores: 0 };
    }
    const st = resolveMatrixSquadState(buildHeroesMap(stars), mainId, true, {
      matrixCores: matrixCoresBudget,
    });
    for (let lv = st.effectiveLevel; lv >= 1; lv--) {
      const awk = AWAKENING_CORES_COUNT_CUMULATED.matrix[lv] ?? 0;
      if (awk <= remCoresBeforeMatrix) {
        return { matrixCores: MATRIX_CORES_COUNT_CUMULATED[lv] ?? 0, matrixAwakeCores: awk };
      }
    }
    return { matrixCores: 0, matrixAwakeCores: 0 };
  };

  /**
   * 对一条入围阵型做 SIO 风格的三人星级精确组合枚举 + 双向协同判定 + 最优同调填充 + 连携/矩阵精调
   */
  function* optimizeLineupExactGen(
    lineup: LineupCandidate,
    checkBothDirections: boolean,
  ): Generator<void, void, void> {
    const mStars = getHeroTrioStars(lineup.mainId, 0);
    const lStars = input.currentSynergyEnabled ? getHeroTrioStars(lineup.leftId, 0) : [0];
    const rStars = input.currentSynergyEnabled ? getHeroTrioStars(lineup.rightId, 0) : [0];

    const leftInTw = lineup.teamworkIds.includes(lineup.leftId);
    const rightInTw = lineup.teamworkIds.includes(lineup.rightId);
    const hasMatrixBudget =
      input.currentSynergyEnabled && matrixCoresBudget >= MATRIX_CORES_COUNT_CUMULATED[1];

    // 除三人阵外的独立连携特工（例如第 3 个连携槽的 SP/S 特工）
    const extraTwIds = lineup.teamworkIds.filter(
      (id) =>
        id !== lineup.mainId &&
        (!input.currentSynergyEnabled || (id !== lineup.leftId && id !== lineup.rightId)),
    );

    interface SeedWinner {
      stars: Record<SurvivorHeroId, number>;
      lineup: LineupCandidate;
      synLv: number;
      matrixCores: number;
      score: number;
    }
    const topSeeds: SeedWinner[] = [];
    const pushSeed = (w: SeedWinner) => {
      if (topSeeds.length < 5 || w.score > topSeeds[topSeeds.length - 1].score) {
        topSeeds.push(w);
        topSeeds.sort((a, b) => b.score - a.score);
        if (topSeeds.length > 5) topSeeds.length = 5;
      }
    };

    const swappedLineup: LineupCandidate = {
      mainId: lineup.mainId,
      leftId: lineup.rightId,
      rightId: lineup.leftId,
      teamworkIds: lineup.teamworkIds,
    };

    const workStars = { ...baseBlankStars };
    let iter = 0;

    for (let mi = 0; mi < mStars.length; mi++) {
      const mS = mStars[mi];
      const mCost = calcSingleHeroCost(lineup.mainId, mS);
      const mCores = mCost.cores;
      const mShards = HERO_DATABASE[lineup.mainId].rarity === 'S' ? mCost.shards : 0;
      if (mCores + lockedSpCores + minSynCores > totalAwakeningCores) break;
      if (mShards + minSynShards > totalSShardsPool) continue;

      for (let ri = 0; ri < rStars.length; ri++) {
        const rS = rStars[ri];
        const rCost = input.currentSynergyEnabled
          ? calcSingleHeroCost(lineup.rightId, rS)
          : { cores: 0, shards: 0 };
        const mrCores = mCores + rCost.cores;
        const mrShards =
          mShards + (input.currentSynergyEnabled && HERO_DATABASE[lineup.rightId].rarity === 'S' ? rCost.shards : 0);
        if (mrCores + lockedSpCores + minSynCores > totalAwakeningCores) break;
        if (mrShards + minSynShards > totalSShardsPool) continue;

        // 剪枝：若左协同特工不在连携槽，仅保留 5/6★ 及能跨越左右协同 Lv.1~6 或矩阵红星门槛的星级
        let lastHarmKey = '';
        for (let li = 0; li < lStars.length; li++) {
          const lS = lStars[li];
          const lCost = input.currentSynergyEnabled
            ? calcSingleHeroCost(lineup.leftId, lS)
            : { cores: 0, shards: 0 };
          const trioCores = mrCores + lCost.cores;
          const trioShards =
            mrShards + (input.currentSynergyEnabled && HERO_DATABASE[lineup.leftId].rarity === 'S' ? lCost.shards : 0);
          if (trioCores + lockedSpCores + minSynCores > totalAwakeningCores) break;
          if (trioShards + minSynShards > totalSShardsPool) continue;

          if (input.currentSynergyEnabled && !leftInTw && lS >= 7) {
            const gSum = Math.min(6, mS) + Math.min(6, lS) + Math.min(6, rS);
            const rSum = gSum === 18 ? Math.max(0, mS - 6) + Math.max(0, lS - 6) + Math.max(0, rS - 6) : 0;
            const lvL = rSum > 0 ? Math.min(6, Math.floor(rSum / 4) + 1) : 0;
            const lvR = rSum > 0 ? Math.min(6, Math.floor((rSum + 2) / 4)) : 0;
            const hitMatrix =
              hasMatrixBudget && HERO_DATABASE[lineup.leftId].rarity === 'S' && MATRIX_RED_THRESHOLDS.has(rSum);
            const hKey = `${gSum}|${lvL}|${lvR}|${hitMatrix ? rSum : 0}`;
            if (hKey === lastHarmKey) continue;
            lastHarmKey = hKey;
          }

          // 若右协同不在连携槽且两槽同级被对称覆盖，仍由上面逻辑完整覆盖
          void rightInTw;

          // 构造完整星级表
          Object.assign(workStars, baseBlankStars);
          workStars[lineup.mainId] = mS;
          if (input.currentSynergyEnabled) {
            workStars[lineup.leftId] = lS;
            workStars[lineup.rightId] = rS;
          }

          const remCoresBeforeSyn = totalAwakeningCores - (trioCores + lockedSpCores);
          const remSBeforeSyn = totalSShardsPool - trioShards;
          const mat = resolveAffordableMatrix(
            workStars,
            lineup.mainId,
            Math.max(0, remCoresBeforeSyn - minSynCores),
          );
          const synLv = findMaxSynergyLevel(
            remCoresBeforeSyn - mat.matrixAwakeCores,
            remSBeforeSyn,
            synTable.levels,
          );
          if (synLv < 0) continue;

          const synShards = input.currentSynergyEnabled
            ? (SHARDS_COUNT_CUMULATED.synergy[synLv] ?? 0)
            : 0;
          fillBenchS5Stars(workStars, remSBeforeSyn - synShards);

          evaluated++;
          const ev1 = fastEval.scoreFast(
            workStars,
            lineup.mainId,
            lineup.leftId,
            lineup.rightId,
            lineup.teamworkIds,
            input.currentSynergyEnabled,
            synLv,
            mat.matrixCores,
          );
          pushSeed({
            stars: { ...workStars },
            lineup,
            synLv,
            matrixCores: mat.matrixCores,
            score: ev1.score,
          });

          if (checkBothDirections && input.currentSynergyEnabled) {
            const hLv = calcHarmonyLevels(
              buildHeroesMap(workStars),
              lineup.mainId,
              lineup.leftId,
              lineup.rightId,
            );
            if (hLv.leftLevel !== hLv.rightLevel) {
              evaluated++;
              const ev2 = fastEval.scoreFast(
                workStars,
                swappedLineup.mainId,
                swappedLineup.leftId,
                swappedLineup.rightId,
                swappedLineup.teamworkIds,
                true,
                synLv,
                mat.matrixCores,
              );
              pushSeed({
                stars: { ...workStars },
                lineup: swappedLineup,
                synLv,
                matrixCores: mat.matrixCores,
                score: ev2.score,
              });
            }
          }

          iter++;
          if ((iter & 31) === 31) yield;
        }
      }
    }

    // 精调阶段：对 Top 5 种子尝试降档同调换取连携/SP/矩阵升星，并正式校验入库
    const refineCandidates: SurvivorHeroId[] = [...extraTwIds];
    if (remainSpShards > 0 && UI_VISIBLE_HERO_IDS.includes('Vulcan') && !refineCandidates.includes('Vulcan')) {
      refineCandidates.push('Vulcan');
    }
    if (
      remainSpShards > 0 &&
      UI_VISIBLE_HERO_IDS.includes('Donatello') &&
      !refineCandidates.includes('Donatello') &&
      lineup.teamworkIds.some((id) => HERO_DATABASE[id].rarity === 'SP')
    ) {
      refineCandidates.push('Donatello');
    }

    for (let si = 0; si < topSeeds.length; si++) {
      const seed = topSeeds[si];
      const basePlan = checkBudgetAndBuild(seed.stars, seed.lineup, seed.synLv, seed.matrixCores);
      if (basePlan) registerBuild(basePlan);

      // 尝试将同调往下降 0~2 个核心台阶，把省出的核心/碎片分给非三人阵连携特工或矩阵板凳 S 特工
      const heroBaseCost = computeHeroCoresAndS(seed.stars);
      const steppedSyns = pickSteppedSynergyLevels(
        totalAwakeningCores - heroBaseCost.cores,
        totalSShardsPool - heroBaseCost.sShards,
        synTable.levels,
        3,
      );

      for (let ti = 0; ti < steppedSyns.length; ti++) {
        const synLv = steppedSyns[ti];
        const trialStars = { ...seed.stars };

        // 依次贪心强化额外连携 / 伏尔甘 / 多纳泰罗
        for (let round = 0; round < 3; round++) {
          let bestStep: { id: SurvivorHeroId; nextSt: number; plan: SurvivorOptimizedBuild } | null = null;
          const curPlan = checkBudgetAndBuild(trialStars, seed.lineup, synLv, matrixCoresBudget);
          if (!curPlan) break;
          registerBuild(curPlan);

          for (let ci = 0; ci < refineCandidates.length; ci++) {
            const id = refineCandidates[ci];
            const curSt = trialStars[id];
            const minSt = HERO_DATABASE[id].rarity === 'SP' ? currentStars[id] : 0;
            const ms = getHeroExtraMilestones(id, minSt);
            for (let k = 0; k < ms.length; k++) {
              const nextSt = ms[k];
              if (nextSt <= curSt) continue;
              trialStars[id] = nextSt;
              const cand = checkBudgetAndBuild(trialStars, seed.lineup, synLv, matrixCoresBudget);
              trialStars[id] = curSt;
              if (!cand) break;
              if (cand.score > curPlan.score && (!bestStep || cand.score > bestStep.plan.score)) {
                bestStep = { id, nextSt, plan: cand };
              }
            }
          }

          if (!bestStep) break;
          trialStars[bestStep.id] = bestStep.nextSt;
          registerBuild(bestStep.plan);
        }

        // 若有矩阵能量预算，尝试升级 1 名板凳 S 特工凑更高矩阵等级
        if (hasMatrixBudget) {
          const benchS = S_HERO_IDS.filter(
            (id) =>
              id !== seed.lineup.mainId &&
              id !== seed.lineup.leftId &&
              id !== seed.lineup.rightId,
          );
          const curPlan = checkBudgetAndBuild(trialStars, seed.lineup, synLv, matrixCoresBudget);
          if (curPlan) {
            for (let bi = 0; bi < benchS.length; bi++) {
              const bid = benchS[bi];
              const prevSt = trialStars[bid];
              for (const nextSt of [6, 7, 8, 9, 10]) {
                if (nextSt <= prevSt) continue;
                trialStars[bid] = nextSt;
                const cand = checkBudgetAndBuild(trialStars, seed.lineup, synLv, matrixCoresBudget);
                trialStars[bid] = prevSt;
                if (!cand) break;
                if (cand.score > curPlan.score) {
                  registerBuild(cand);
                }
              }
            }
          }
        }
      }
      yield;
    }
  }

  const result = await runGeneratorTimeSliced<SurvivorOptimizeResult>(
    function* () {
      // Stage 1: 全量协同对无截断双向粗筛（分别用 12 红星与 16 红星双代理档，精准捕获左凛音 Lv.4 等质变点）
      const proxySynLv = findMaxSynergyLevel(
        Math.max(0, totalAwakeningCores - lockedSpCores),
        totalSShardsPool,
        synTable.levels,
      );
      const effectiveProxySyn = proxySynLv >= 0 ? proxySynLv : synTable.floorLv;

      // Step 1a: 为每个主战选出 Top 3 连携组合（按 13★ 3槽 与 14★觉8 4槽 分别筛选，兼顾 3 槽和 4 槽最优解）
      const topTwByMain = new Map<SurvivorHeroId, SurvivorHeroId[][]>();
      for (let mi = 0; mi < mainPool.length; mi++) {
        const mainId = mainPool[mi];
        const twCandidatesForMain = generateTeamworkCombosForMain(
          effectiveTwPool,
          input.currentTeamworkIds,
          currentStars,
          mainId,
        );
        const scoredTw: Array<{ tw: SurvivorHeroId[]; sc: number }> = [];
        const pStars = { ...baseBlankStars };
        for (const id of S_HERO_IDS) pStars[id] = 10;

        const defaultL: SurvivorHeroId =
          harmonyCandidates.find((id) => id !== mainId && id === 'Metalia') ??
          harmonyCandidates.find((id) => id !== mainId) ??
          input.currentLeftSynergyId;
        const defaultR: SurvivorHeroId =
          harmonyCandidates.find((id) => id !== mainId && id !== defaultL && id === 'Taloxa') ??
          harmonyCandidates.find((id) => id !== mainId && id !== defaultL) ??
          input.currentRightSynergyId;

        const canReach14 =
          HERO_DATABASE[mainId].starsLimit >= 14 &&
          AWAKENING_CORES_COUNT_CUMULATED[HERO_DATABASE[mainId].rarity][14] + lockedSpCores + minSynCores <=
            totalAwakeningCores;

        for (let ti = 0; ti < twCandidatesForMain.length; ti++) {
          const tw = twCandidatesForMain[ti];
          pStars[mainId] = Math.min(HERO_DATABASE[mainId].starsLimit, canReach14 ? 14 : 13);
          evaluated++;
          const sc = fastEval.scoreFast(
            pStars,
            mainId,
            defaultL,
            defaultR,
            tw,
            input.currentSynergyEnabled,
            effectiveProxySyn,
            matrixCoresBudget,
          ).score;
          scoredTw.push({ tw, sc });
        }
        scoredTw.sort((a, b) => b.sc - a.sc);
        const picked: SurvivorHeroId[][] = [];
        for (const item of scoredTw.slice(0, 2)) picked.push(item.tw);

        const curFiltered = input.currentTeamworkIds.filter(
          (id) => id !== mainId && effectiveTwPool.includes(id),
        );
        if (curFiltered.length > 0) {
          const curKey = [...curFiltered].sort().join('|');
          if (!picked.some((t) => [...t].sort().join('|') === curKey)) {
            picked.push(curFiltered.slice(0, 4));
          }
        }
        topTwByMain.set(mainId, picked.slice(0, 3));
      }

      // Step 1b: 遍历全部无序协同对 {h1, h2}（无截断！），同时评估左右两方向，取 12红/16红/觉8代理最高分
      interface ScreenedPairTask {
        lineup: LineupCandidate;
        checkBothDirections: boolean;
        score: number;
      }
      const screenedByMain = new Map<SurvivorHeroId, ScreenedPairTask[]>();
      let screenSteps = 0;

      // 估算代理红星档（贴合真实核心预算）
      const availForTrio = Math.max(0, totalAwakeningCores - lockedSpCores - minSynCores);
      const proxyPresets: Array<[number, number, number]> =
        availForTrio >= 136
          ? [
              [13, 7, 10], // 12 红星经典质变档（维托尔红7 + 左凛音红1 + 右塔洛西娅红4）
              [14, 10, 10], // 觉8 + 4连携槽 + 16红星高核档
            ]
          : availForTrio >= 31
            ? [
                [13, 7, 10],
                [13, 10, 11],
              ]
            : availForTrio >= 16
              ? [
                  [10, 7, 9],
                  [11, 7, 7],
                ]
              : [[7, 6, 7]];

      for (let mi = 0; mi < mainPool.length; mi++) {
        const mainId = mainPool[mi];
        const twList = topTwByMain.get(mainId) ?? [
          generateTeamworkCombosForMain(effectiveTwPool, input.currentTeamworkIds, currentStars, mainId)[0],
        ];
        const bucket: ScreenedPairTask[] = [];

        if (!input.currentSynergyEnabled) {
          for (const tw of twList) {
            const pStars = { ...baseBlankStars };
            pStars[mainId] = 13;
            for (const id of tw) {
              if (HERO_DATABASE[id].rarity === 'S') pStars[id] = Math.max(pStars[id], 10);
            }
            evaluated++;
            const sc = fastEval.scoreFast(
              pStars,
              mainId,
              input.currentLeftSynergyId,
              input.currentRightSynergyId,
              tw,
              false,
              0,
              0,
            ).score;
            bucket.push({
              lineup: {
                mainId,
                leftId: input.currentLeftSynergyId,
                rightId: input.currentRightSynergyId,
                teamworkIds: tw,
              },
              checkBothDirections: false,
              score: sc,
            });
          }
          screenedByMain.set(mainId, bucket);
          continue;
        }

        const eligibleSyn = harmonyCandidates.filter((id) => id !== mainId);
        const unorderedPairs: [SurvivorHeroId, SurvivorHeroId][] = [];
        for (let i = 0; i < eligibleSyn.length; i++) {
          for (let j = i + 1; j < eligibleSyn.length; j++) {
            unorderedPairs.push([eligibleSyn[i], eligibleSyn[j]]);
          }
        }
        // 确保当前外部左右协同对（若非 SP 且不等于主战）也在列表内
        if (
          input.currentLeftSynergyId !== mainId &&
          input.currentRightSynergyId !== mainId &&
          input.currentLeftSynergyId !== input.currentRightSynergyId &&
          HERO_DATABASE[input.currentLeftSynergyId].rarity !== 'SP' &&
          HERO_DATABASE[input.currentRightSynergyId].rarity !== 'SP' &&
          !unorderedPairs.some(
            ([a, b]) =>
              (a === input.currentLeftSynergyId && b === input.currentRightSynergyId) ||
              (a === input.currentRightSynergyId && b === input.currentLeftSynergyId),
          )
        ) {
          unorderedPairs.push([input.currentLeftSynergyId, input.currentRightSynergyId]);
        }

        for (let pi = 0; pi < unorderedPairs.length; pi++) {
          const [h1, h2] = unorderedPairs[pi];
          for (let ti = 0; ti < twList.length; ti++) {
            const tw = twList[ti];
            let bestScore = -1;
            let bestLeft: SurvivorHeroId = h1;
            let bestRight: SurvivorHeroId = h2;

            for (let ki = 0; ki < proxyPresets.length; ki++) {
              const [pm, pl, pr] = proxyPresets[ki];
              const pStars = { ...baseBlankStars };
              for (const id of S_HERO_IDS) pStars[id] = 5;
              for (const id of tw) {
                if (HERO_DATABASE[id].rarity === 'S') pStars[id] = Math.max(pStars[id], 10);
              }
              pStars[mainId] = Math.min(HERO_DATABASE[mainId].starsLimit, pm);
              pStars[h1] = Math.min(HERO_DATABASE[h1].starsLimit, tw.includes(h1) ? Math.max(pl, 10) : pl);
              pStars[h2] = Math.min(HERO_DATABASE[h2].starsLimit, tw.includes(h2) ? Math.max(pr, 10) : pr);

              evaluated++;
              const sc1 = fastEval.scoreFast(
                pStars,
                mainId,
                h1,
                h2,
                tw,
                true,
                effectiveProxySyn,
                matrixCoresBudget,
              ).score;
              if (sc1 > bestScore) {
                bestScore = sc1;
                bestLeft = h1;
                bestRight = h2;
              }

              // 反向 (左=h2, 右=h1) 同样在代理星级下公平评估
              pStars[h2] = Math.min(HERO_DATABASE[h2].starsLimit, tw.includes(h2) ? Math.max(pl, 10) : pl);
              pStars[h1] = Math.min(HERO_DATABASE[h1].starsLimit, tw.includes(h1) ? Math.max(pr, 10) : pr);
              evaluated++;
              const sc2 = fastEval.scoreFast(
                pStars,
                mainId,
                h2,
                h1,
                tw,
                true,
                effectiveProxySyn,
                matrixCoresBudget,
              ).score;
              if (sc2 > bestScore) {
                bestScore = sc2;
                bestLeft = h2;
                bestRight = h1;
              }
            }

            bucket.push({
              lineup: { mainId, leftId: bestLeft, rightId: bestRight, teamworkIds: tw },
              checkBothDirections: true,
              score: bestScore,
            });
            screenSteps++;
            if ((screenSteps & 15) === 15) {
              options.onProgress?.({
                phase: 'lineup',
                percent: Math.min(18, Math.round((screenSteps / Math.max(1, mainPool.length * 40)) * 18)),
                evaluated,
                elapsedMs: Math.round(nowMs() - startedAt),
              });
              yield;
            }
          }
        }

        bucket.sort((a, b) => b.score - a.score);
        screenedByMain.set(mainId, bucket);
      }

      // 每个主战保留 Top 4 协同阵型（全局最多 12 组，且覆盖不同协同对）
      const finalTasks: ScreenedPairTask[] = [];
      const pickedPairKeys = new Set<string>();
      for (const bucket of screenedByMain.values()) {
        let countForMain = 0;
        for (const item of bucket) {
          const pairKey = `${item.lineup.mainId}|${[item.lineup.leftId, item.lineup.rightId].sort().join(',')}|${[...item.lineup.teamworkIds].sort().join(',')}`;
          if (pickedPairKeys.has(pairKey)) continue;
          pickedPairKeys.add(pairKey);
          finalTasks.push(item);
          countForMain++;
          if (countForMain >= 4) break;
        }
      }
      finalTasks.sort((a, b) => b.score - a.score);
      const selectedTasks = finalTasks.slice(0, 12);

      // 兜底：仅当当前外部配置完全满足主战池、协同池与 [minHarmonyLevel, maxHarmonyLevel] 约束时才纳入
      const curSynAllowed =
        !input.currentSynergyEnabled ||
        (input.currentSynergyLevel >= synTable.floorLv && input.currentSynergyLevel <= synTable.capLv);
      const curMainAllowed = mainPool.includes(input.currentMainId);
      const curSynHeroesAllowed =
        !input.currentSynergyEnabled ||
        (harmonyCandidates.includes(input.currentLeftSynergyId) &&
          harmonyCandidates.includes(input.currentRightSynergyId));
      if (curSynAllowed && curMainAllowed && curSynHeroesAllowed) {
        const curCandidate = checkBudgetAndBuild(
          currentStars,
          {
            mainId: input.currentMainId,
            leftId: input.currentLeftSynergyId,
            rightId: input.currentRightSynergyId,
            teamworkIds: [...input.currentTeamworkIds],
          },
          input.currentSynergyEnabled ? input.currentSynergyLevel : 0,
          input.currentMatrixCores,
        );
        if (curCandidate) registerBuild(curCandidate);
      }

      // Stage 2: 对入围阵型做 SIO 风格三人星级精确联合寻优 + 同调区间内精确填充
      const totalTasks = Math.max(1, selectedTasks.length);
      for (let i = 0; i < selectedTasks.length; i++) {
        const task = selectedTasks[i];
        const gen = optimizeLineupExactGen(task.lineup, task.checkBothDirections);
        let step = gen.next();
        while (!step.done) {
          yield;
          step = gen.next();
        }
        options.onProgress?.({
          phase: i + 1 < totalTasks ? 'allocate' : 'refine',
          percent: Math.min(96, 18 + Math.round(((i + 1) / totalTasks) * 78)),
          evaluated,
          elapsedMs: Math.round(nowMs() - startedAt),
        });
        yield;
      }

      // Stage 3: 用完整 evaluateLoadout 对 Top-N 做最终精确复核，确保与主面板 1:1 一致
      const uniqueLineupTop = Array.from(bestBySignature.values()).sort((a, b) => b.score - a.score);
      const chosenRaw: SurvivorOptimizedBuild[] = uniqueLineupTop.slice(0, topN);
      if (chosenRaw.length < topN) {
        for (const v of variantPool) {
          if (chosenRaw.length >= topN) break;
          if (!chosenRaw.includes(v)) chosenRaw.push(v);
        }
      }

      const sorted = chosenRaw
        .map((plan) => {
          const exact = fastEval.scoreExact(
            plan.stars,
            plan.mainId,
            plan.leftSynergyId,
            plan.rightSynergyId,
            plan.teamworkIds,
            plan.synergyEnabled,
            plan.synergyLevel,
            plan.matrixCores,
          );
          return {
            ...plan,
            score: exact.score,
            matrixLevel: exact.matrixLevel,
            gainPercent: baselineScore > 0 ? (exact.score / baselineScore - 1) * 100 : 0,
          };
        })
        .sort((a, b) => b.score - a.score);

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
        topBuilds: sorted,
        evaluated,
        elapsedMs,
      };
    },
    options,
  );

  return result;
}

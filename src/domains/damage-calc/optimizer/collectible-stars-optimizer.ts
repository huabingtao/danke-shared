/**
 * 《弹壳特攻队》传说收藏品升星与拆解器优化器
 *
 * 核心能力：
 * 1. 动作节点生成：
 *    - unlock-1★：当玩家传奇收藏品不足以填满目标自定义槽位（存在凑数史诗或待填新槽）或 1★ 可直触套装门槛时，
 *      按当前配装/配件协同潜力排序并施加规范偏序剪枝，将「30 片开 1★ 新红填自定义」纳入同台比价；
 *    - static：单件红品升至关键星级节点（3★ / 5★ / 8★ / 10★）；
 *    - suit-combo：遍历 ALL_OPTIMIZER_SET_MILESTONES，DFS 生成低成本套装里程碑红品组合；
 *    - reset：使用传说拆解器将红品重置回 1★ 返还通用碎片；
 * 2. 动态自定义槽位投影求值：求值时自动将新解锁的 1★+ 红品按边际收益顺序顶替自定义组中的凑数史诗/空槽（含满槽强化激活）；
 * 3. 宽束搜索（48 / 24 / 20, depth=20）+ 单件 6 轮坐标下降 + 同套装/同组双件多轮即时贪心打磨 + 帕累托预算分层。
 */

import {
  COLLECTIBLE_DATABASE,
  CUSTOM_SET_ELIGIBLE_IDS,
  LEGEND_COLLECTIBLE_IDS,
  LEGEND_COLLECTIBLE_SET,
  MAX_COLLECTIBLE_STAR,
  collectibleStarCost,
  type CollectibleId,
  type LegendCollectibleId,
} from '../constants/collectible-database';
import {
  ALL_OPTIMIZER_SET_MILESTONES,
  COLLECTIBLE_SETS,
  CUSTOM_SET_DEFINITIONS,
  type CollectibleSetThresholdKey,
} from '../constants/collectible-sets';
import { COLLECTIBLE_NONE } from '../engine/collectible-eval';
import {
  createCollectibleFastEvaluator,
  type CollectibleFastEvaluator,
} from '../engine/collectible-fast-evaluator';
import {
  type CombatContext,
  type LoadoutMap,
} from '../engine/multiplier';
import type { CollectibleEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import {
  normalizeCustomSets,
  reassignCustomSetsBest,
  type CustomSetDiffEntry,
  type CustomSetSlotState,
  type CustomSetStructurePoint,
} from './custom-sets-optimizer';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

const RESET_MIN_STAR = 1;
const REL_EPS = 1 + 1e-9;

export interface CollectibleStarChange {
  collectible: LegendCollectibleId;
  from: number;
  to: number;
}

export interface CollectibleStarsOptimizeCandidate {
  changes: CollectibleStarChange[];
  /** 净耗通用红品碎片（spent - refund，可为负表示倒赚） */
  netShards: number;
  spent: number;
  refund: number;
  /** 过程中最高净投入碎片峰值（必须 <= 预算 shards） */
  peak: number;
  /** 使用的传说拆解器数量 */
  deconstructorsUsed: number;
  multiplier: number;
  gainPercent: number;
  /** 应用该方案后的完整红品星级表 */
  nextLegendStars: Record<LegendCollectibleId, number>;
  /** 若开启联动重排自定义组，附带最优自定义组方案 */
  nextCustomSets?: CustomSetSlotState[];
  customSetChanges?: CustomSetDiffEntry[];
}

export interface CollectibleStarsOptimizeProgress {
  phase: 'beam' | 'polish' | 'reassign';
  percent: number;
  evaluated: number;
  elapsedMs: number;
}

export interface CollectibleStarsOptimizeResult {
  baselineMultiplier: number;
  candidates: CollectibleStarsOptimizeCandidate[];
  elapsedMs: number;
  evaluated: number;
}

export interface CollectibleStarsOptimizeInput {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  collectibles: Record<string, CollectibleEntryConfig>;
  currentCustomSets: readonly CustomSetSlotState[];
  /** 可用通用红品碎片总预算（含宝箱折算） */
  shards: number;
  /** 可用传说收藏品拆解器数量 */
  deconstructors: number;
  /** 是否在结果阶段联动免费重排自定义收藏组 */
  reassignCustomSets?: boolean;
  topN?: number;
  /** 可选：联合优化阶段预判的目标自定义收藏组结构（含收藏之心即将解锁的新槽位与强化等级） */
  projectedTargetStructure?: readonly CustomSetStructurePoint[];
  /** 可选：复用外部已构建的零分配快速求值器 */
  fastEvaluator?: CollectibleFastEvaluator;
}

interface ActionTarget {
  index: number;
  targetStar: number;
}

interface SearchAction {
  id: string;
  kind: 'set' | 'suit-combo';
  label: string;
  dec?: boolean;
  /** 若 >= 0，要求该前驱红品已解锁（stars >= 1）方可触发，用于消除等价 0★->1★ 排列爆炸 */
  requireUnlockedIndex?: number;
  targets: ActionTarget[];
}

interface BeamNode {
  stars: number[];
  starKey: string;
  budget: number;
  spent: number;
  refund: number;
  resetCount: number;
  damage: number;
  damageScore: number;
  efficiencyScore: number;
  pathKey: string;
  lastNodeOrder: number;
}

interface ReplaceableSlot {
  setIdx: number;
  slotIdx: number;
  origItem: string;
}

function progressValue(star: number, key: CollectibleSetThresholdKey): number {
  if (key === 'gold') return Math.min(star, 5);
  if (key === 'red') return Math.max(0, star - 5);
  if (key === 'total') return star;
  if (key === 'goldEach') return star >= 3 ? 1 : 0;
  if (key === 'redEach') return star >= 8 ? 1 : 0;
  return 0;
}

function minUpgradeStar(key: CollectibleSetThresholdKey, curStar: number): number {
  if (key === 'red') return Math.max(curStar + 1, 6);
  if (key === 'goldEach') return Math.max(curStar + 1, 3);
  if (key === 'redEach') return Math.max(curStar + 1, 8);
  return curStar + 1;
}

function maxUpgradeStar(key: CollectibleSetThresholdKey): number {
  if (key === 'gold') return 5;
  if (key === 'goldEach') return 3;
  if (key === 'redEach') return 8;
  return MAX_COLLECTIBLE_STAR;
}

function cmpDamage(a: BeamNode, b: BeamNode): number {
  if (a.damageScore !== b.damageScore) return b.damageScore - a.damageScore;
  if (a.spent !== b.spent) return a.spent - b.spent;
  if (a.refund !== b.refund) return a.refund - b.refund;
  if (a.budget !== b.budget) return b.budget - a.budget;
  if (a.starKey !== b.starKey) return a.starKey < b.starKey ? -1 : 1;
  if (a.pathKey !== b.pathKey) return a.pathKey < b.pathKey ? -1 : 1;
  return 0;
}

function cmpEfficiency(a: BeamNode, b: BeamNode): number {
  if (a.efficiencyScore !== b.efficiencyScore) return b.efficiencyScore - a.efficiencyScore;
  return cmpDamage(a, b);
}

/**
 * 为升星搜索构建自定义收藏组动态投影底座：
 * 1. 先把玩家已有的红品按高槽位组优先集中排好（避免假缺口：若背包已有闲置红品则先填完）；
 * 2. 若目标总槽位数 > 已拥有红品数（真红品缺口），按真实求值边际提升顺序排出待替换的史诗槽/空槽列表，
 *    供 evalStars 在测试 0★ -> 1★+ 新红品时 O(K) 实时填入（满槽时同步激活目标强化等级）。
 */
function buildSearchCustomSetProjection(params: {
  normalizedCustomSets: readonly CustomSetSlotState[];
  projectedTargetStructure?: readonly CustomSetStructurePoint[];
  collectibles: Record<string, CollectibleEntryConfig>;
  baseStars: readonly number[];
  fastEval: CollectibleFastEvaluator;
  allowProjection: boolean;
}): {
  projectionBaseSets: CustomSetSlotState[];
  targetLevels: Int32Array;
  filledCountsBase: Int32Array;
  replaceableSlots: ReplaceableSlot[];
  placedBaseLegendMask: Uint8Array;
  trueLegendDeficit: number;
} {
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const legendCount = LEGEND_COLLECTIBLE_IDS.length;
  const placedBaseLegendMask = new Uint8Array(legendCount);
  const targetLevels = new Int32Array(setCount);
  const targetDepths = new Int32Array(setCount);
  const filledCountsBase = new Int32Array(setCount);

  for (let i = 0; i < setCount; i++) {
    const def = CUSTOM_SET_DEFINITIONS[i];
    const curCols = params.normalizedCustomSets[i]?.collectibles ?? [];
    let curFill = 0;
    for (let j = 0; j < def.size && j < curCols.length; j++) {
      if (curCols[j] && curCols[j] !== COLLECTIBLE_NONE) curFill++;
    }
    const proj = params.projectedTargetStructure?.[i];
    const tDepth = Math.min(def.size, Math.max(curFill, proj?.depth ?? curFill));
    const tLevel = Math.min(
      def.maxLevel,
      Math.max(params.normalizedCustomSets[i]?.level ?? 0, proj?.level ?? 0),
    );
    targetDepths[i] = tDepth;
    targetLevels[i] = tLevel;
  }

  if (!params.allowProjection) {
    const copySets = params.normalizedCustomSets.map((s, i) => {
      let fill = 0;
      for (const c of s.collectibles) if (c && c !== COLLECTIBLE_NONE) fill++;
      filledCountsBase[i] = fill;
      return { level: s.level, collectibles: s.collectibles.slice() };
    });
    for (let li = 0; li < legendCount; li++) {
      if (params.baseStars[li] > 0) placedBaseLegendMask[li] = 1;
    }
    return {
      projectionBaseSets: copySets,
      targetLevels,
      filledCountsBase,
      replaceableSlots: [],
      placedBaseLegendMask,
      trueLegendDeficit: 0,
    };
  }

  // 收集已拥有红品与非红品，构造紧凑投影基座
  const ownedLegends: CollectibleId[] = [];
  let ownedLegendTotal = 0;
  for (let li = 0; li < legendCount; li++) {
    if (params.baseStars[li] > 0) {
      ownedLegends.push(LEGEND_COLLECTIBLE_IDS[li]);
      placedBaseLegendMask[li] = 1;
      ownedLegendTotal++;
    }
  }
  ownedLegends.sort(
    (a, b) => (params.collectibles[b]?.stars ?? 0) - (params.collectibles[a]?.stars ?? 0),
  );

  const ownedFillers: CollectibleId[] = [];
  for (const id of CUSTOM_SET_ELIGIBLE_IDS) {
    if (LEGEND_COLLECTIBLE_SET.has(id)) continue;
    if ((params.collectibles[id]?.stars ?? 0) > 0) {
      ownedFillers.push(id);
    }
  }
  ownedFillers.sort(
    (a, b) => (params.collectibles[b]?.stars ?? 0) - (params.collectibles[a]?.stars ?? 0),
  );

  let totalTargetSlots = 0;
  for (let i = 0; i < setCount; i++) totalTargetSlots += targetDepths[i];
  const trueLegendDeficit = Math.max(0, totalTargetSlots - ownedLegendTotal);

  // 若当前已拥有足够的红品填满全部目标槽位，只需沿用现有（或由后续重排阶段精排），无需在 evalStars 内动态插槽
  const projectionBaseSets: CustomSetSlotState[] = CUSTOM_SET_DEFINITIONS.map((def, i) => ({
    level: params.normalizedCustomSets[i]?.level ?? 0,
    collectibles: (params.normalizedCustomSets[i]?.collectibles ?? []).slice(0, def.size),
  }));

  if (trueLegendDeficit === 0) {
    for (let i = 0; i < setCount; i++) {
      let fill = 0;
      for (const c of projectionBaseSets[i].collectibles) {
        if (c && c !== COLLECTIBLE_NONE) fill++;
      }
      filledCountsBase[i] = fill;
    }
    return {
      projectionBaseSets,
      targetLevels,
      filledCountsBase,
      replaceableSlots: [],
      placedBaseLegendMask,
      trueLegendDeficit: 0,
    };
  }

  // 存在真红品缺口：先将已有红品按大槽组优先摆入（保留原强化槽红品），再用已有史诗/限定补至 targetDepths，剩余留空待新红品填入
  const used = new Set<string>();
  const freshSets: CustomSetSlotState[] = CUSTOM_SET_DEFINITIONS.map((def) => ({
    level: 0,
    collectibles: Array<string>(def.size).fill(COLLECTIBLE_NONE),
  }));
  const fillCount = new Int32Array(setCount);

  const setPriority = [0, 1, 2, 3, 4].sort(
    (a, b) => targetDepths[b] - targetDepths[a] || targetLevels[b] - targetLevels[a] || a - b,
  );

  // 先保留各组原位中的已拥有红品
  for (const si of setPriority) {
    const baseCols = params.normalizedCustomSets[si]?.collectibles ?? [];
    for (let j = 0; j < baseCols.length && fillCount[si] < targetDepths[si]; j++) {
      const c = baseCols[j];
      if (
        c &&
        c !== COLLECTIBLE_NONE &&
        LEGEND_COLLECTIBLE_SET.has(c) &&
        (params.collectibles[c]?.stars ?? 0) > 0 &&
        !used.has(c)
      ) {
        freshSets[si].collectibles[fillCount[si]++] = c;
        used.add(c);
      }
    }
  }
  // 放入尚未入组的已拥有红品
  let legPtr = 0;
  for (const si of setPriority) {
    while (fillCount[si] < targetDepths[si] && legPtr < ownedLegends.length) {
      const c = ownedLegends[legPtr++];
      if (!used.has(c)) {
        freshSets[si].collectibles[fillCount[si]++] = c;
        used.add(c);
      }
    }
  }
  // 用已拥有史诗/限定补齐剩余槽位以尽量激活强化等级
  let filPtr = 0;
  for (const si of setPriority) {
    // 先保留原组已放入的非红品
    const baseCols = params.normalizedCustomSets[si]?.collectibles ?? [];
    for (let j = 0; j < baseCols.length && fillCount[si] < targetDepths[si]; j++) {
      const c = baseCols[j];
      if (
        c &&
        c !== COLLECTIBLE_NONE &&
        !LEGEND_COLLECTIBLE_SET.has(c) &&
        (params.collectibles[c]?.stars ?? 0) > 0 &&
        !used.has(c)
      ) {
        freshSets[si].collectibles[fillCount[si]++] = c;
        used.add(c);
      }
    }
    while (fillCount[si] < targetDepths[si] && filPtr < ownedFillers.length) {
      const c = ownedFillers[filPtr++];
      if (!used.has(c)) {
        freshSets[si].collectibles[fillCount[si]++] = c;
        used.add(c);
      }
    }
    const def = CUSTOM_SET_DEFINITIONS[si];
    freshSets[si].level = fillCount[si] === def.size ? targetLevels[si] : 0;
    filledCountsBase[si] = fillCount[si];
  }

  // 收集全部待替换槽位（史诗凑数槽或未填满的目标空槽），并用真实求值贪心排定替换先后顺序
  const candidateSlots: ReplaceableSlot[] = [];
  for (let si = 0; si < setCount; si++) {
    for (let j = 0; j < targetDepths[si]; j++) {
      const c = freshSets[si].collectibles[j];
      if (!c || c === COLLECTIBLE_NONE || !LEGEND_COLLECTIBLE_SET.has(c)) {
        candidateSlots.push({ setIdx: si, slotIdx: j, origItem: c || COLLECTIBLE_NONE });
      }
    }
  }

  // 找一件未解锁红品做 1★ 虚拟探针（仅用于给替换槽位排序）
  let dummyLegendId: string = LEGEND_COLLECTIBLE_IDS[0];
  for (let li = 0; li < legendCount; li++) {
    if (params.baseStars[li] === 0) {
      dummyLegendId = LEGEND_COLLECTIBLE_IDS[li];
      break;
    }
  }
  const probeCols: Record<string, CollectibleEntryConfig> = {
    ...params.collectibles,
    [dummyLegendId]: { stars: 1 },
  };
  const probeSets = freshSets.map((s) => ({ level: s.level, collectibles: s.collectibles.slice() }));
  const probeFill = Int32Array.from(filledCountsBase);
  const orderedReplaceable: ReplaceableSlot[] = [];
  const remaining = candidateSlots.slice();

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestVal = -Infinity;
    for (let r = 0; r < remaining.length; r++) {
      const slot = remaining[r];
      const def = CUSTOM_SET_DEFINITIONS[slot.setIdx];
      const prevItem = probeSets[slot.setIdx].collectibles[slot.slotIdx];
      const prevLv = probeSets[slot.setIdx].level;
      const wasEmpty = prevItem === COLLECTIBLE_NONE;
      const nextFill = probeFill[slot.setIdx] + (wasEmpty ? 1 : 0);

      probeSets[slot.setIdx].collectibles[slot.slotIdx] = dummyLegendId;
      probeSets[slot.setIdx].level = nextFill === def.size ? targetLevels[slot.setIdx] : 0;
      const val = params.fastEval.evaluate(probeCols, probeSets);

      probeSets[slot.setIdx].collectibles[slot.slotIdx] = prevItem;
      probeSets[slot.setIdx].level = prevLv;

      if (val > bestVal) {
        bestVal = val;
        bestIdx = r;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0];
    orderedReplaceable.push(chosen);
    const def = CUSTOM_SET_DEFINITIONS[chosen.setIdx];
    if (probeSets[chosen.setIdx].collectibles[chosen.slotIdx] === COLLECTIBLE_NONE) {
      probeFill[chosen.setIdx]++;
    }
    probeSets[chosen.setIdx].collectibles[chosen.slotIdx] = dummyLegendId;
    probeSets[chosen.setIdx].level =
      probeFill[chosen.setIdx] === def.size ? targetLevels[chosen.setIdx] : 0;
  }

  return {
    projectionBaseSets: freshSets,
    targetLevels,
    filledCountsBase,
    replaceableSlots: orderedReplaceable,
    placedBaseLegendMask,
    trueLegendDeficit,
  };
}

/**
 * 异步时间片红品收藏品升星与拆解器优化器
 */
export async function runCollectibleStarsOptimizerAsync(
  input: CollectibleStarsOptimizeInput,
  hooks: TimeSliceOptions & { onProgress?: (p: CollectibleStarsOptimizeProgress) => void } = {},
): Promise<CollectibleStarsOptimizeResult | null> {
  const startTime = nowMs();
  const budgetShards = Math.max(0, Math.floor(input.shards));
  const maxDecs = Math.max(0, Math.floor(input.deconstructors));
  const topN = Math.max(1, input.topN ?? 6);
  const normalizedCustomSets = normalizeCustomSets(input.currentCustomSets);

  const legendCount = LEGEND_COLLECTIBLE_IDS.length;
  const legendIndexMap = new Map<string, number>();
  for (let i = 0; i < legendCount; i++) legendIndexMap.set(LEGEND_COLLECTIBLE_IDS[i], i);

  const baseStars = LEGEND_COLLECTIBLE_IDS.map((id) => {
    const raw = input.collectibles[id]?.stars ?? 0;
    return raw > 0 ? Math.min(Math.floor(raw), MAX_COLLECTIBLE_STAR) : 0;
  });

  // 预编译零分配快速求值器 + 复用单份 workCols / workCustomSets
  const fastEval = input.fastEvaluator ?? createCollectibleFastEvaluator(input.loadout, input.baseContext);
  const workCols: Record<string, CollectibleEntryConfig> = { ...input.collectibles };
  const legendWorkEntries: CollectibleEntryConfig[] = new Array(legendCount);
  for (let i = 0; i < legendCount; i++) {
    const id = LEGEND_COLLECTIBLE_IDS[i];
    const entry: CollectibleEntryConfig = { stars: baseStars[i] };
    legendWorkEntries[i] = entry;
    workCols[id] = entry;
  }

  // 真实起始基线（严格对应用户当前未改动的星级与自定义组）
  const baselineMultiplier = fastEval.evaluate(workCols, normalizedCustomSets);

  const allowProjection = Boolean(input.reassignCustomSets || input.projectedTargetStructure);
  const projection = buildSearchCustomSetProjection({
    normalizedCustomSets,
    projectedTargetStructure: input.projectedTargetStructure,
    collectibles: input.collectibles,
    baseStars,
    fastEval,
    allowProjection,
  });

  const workCustomSets: CustomSetSlotState[] = projection.projectionBaseSets.map((s) => ({
    level: s.level,
    collectibles: s.collectibles.slice(),
  }));
  const workFilledCounts = new Int32Array(projection.filledCountsBase.length);
  const replaceableSlots = projection.replaceableSlots;
  const hasLiveSlotProjection = replaceableSlots.length > 0;

  const evalCache = new Map<string, number>();
  let evalCount = 0;
  const evalStars = (starsArr: readonly number[], starKey = starsArr.join(',')): number => {
    const hit = evalCache.get(starKey);
    if (hit !== undefined) return hit;

    evalCount++;
    for (let i = 0; i < legendCount; i++) {
      legendWorkEntries[i].stars = starsArr[i];
    }

    if (hasLiveSlotProjection) {
      workFilledCounts.set(projection.filledCountsBase);
      let slotPtr = 0;
      for (let i = 0; i < legendCount && slotPtr < replaceableSlots.length; i++) {
        if (starsArr[i] > 0 && projection.placedBaseLegendMask[i] === 0) {
          const slot = replaceableSlots[slotPtr++];
          if (slot.origItem === COLLECTIBLE_NONE) {
            workFilledCounts[slot.setIdx]++;
          }
          workCustomSets[slot.setIdx].collectibles[slot.slotIdx] = LEGEND_COLLECTIBLE_IDS[i];
        }
      }
      for (let r = slotPtr; r < replaceableSlots.length; r++) {
        const slot = replaceableSlots[r];
        workCustomSets[slot.setIdx].collectibles[slot.slotIdx] = slot.origItem;
      }
      for (let si = 0; si < CUSTOM_SET_DEFINITIONS.length; si++) {
        const def = CUSTOM_SET_DEFINITIONS[si];
        workCustomSets[si].level =
          workFilledCounts[si] === def.size ? projection.targetLevels[si] : 0;
      }
    }

    const score = fastEval.evaluate(workCols, workCustomSets);
    evalCache.set(starKey, score);
    return score;
  };

  const baseKey = baseStars.join(',');
  const searchBaseline = evalStars(baseStars, baseKey);

  // 1. 动作节点生成：0★ -> 1★（红品缺口自动补位 + 规范偏序剪枝） + 静态单件节点 [3, 5, 8, 10]
  const staticActions: SearchAction[] = [];

  if (budgetShards >= 30 || maxDecs > 0) {
    // 评估所有 0★ 未解锁红品的 1★ 直触收益与 3★/5★/8★ 配装协同潜力
    const zeroLegendInfos: Array<{
      idx: number;
      direct1Gain: number;
      synergyScore: number;
    }> = [];

    const evalFixedNoSlot = (idx: number, st: number): number => {
      for (let i = 0; i < legendCount; i++) legendWorkEntries[i].stars = baseStars[i];
      legendWorkEntries[idx].stars = st;
      const v = fastEval.evaluate(workCols, projection.projectionBaseSets);
      legendWorkEntries[idx].stars = baseStars[idx];
      return v;
    };
    const fixedBaseScore = fastEval.evaluate(workCols, projection.projectionBaseSets);

    for (let i = 0; i < legendCount; i++) {
      if (baseStars[i] !== 0) continue;
      const s1 = evalFixedNoSlot(i, 1);
      const s3 = evalFixedNoSlot(i, 3);
      const s5 = evalFixedNoSlot(i, 5);
      const s8 = evalFixedNoSlot(i, 8);
      const direct1Gain = Math.max(0, s1 - fixedBaseScore);
      const synergyScore =
        direct1Gain * 1e6 +
        Math.max(0, s3 - fixedBaseScore) * 1e3 +
        Math.max(0, s5 - fixedBaseScore) * 10 +
        Math.max(0, s8 - fixedBaseScore);
      zeroLegendInfos.push({ idx: i, direct1Gain, synergyScore });
    }

    zeroLegendInfos.sort((a, b) => b.synergyScore - a.synergyScore || a.idx - b.idx);

    const maxRefundPool =
      maxDecs > 0
        ? baseStars.reduce(
            (acc, st) => acc + (st > RESET_MIN_STAR ? collectibleStarCost(RESET_MIN_STAR, st) : 0),
            0,
          )
        : 0;
    const maxUnlockableByBudget = Math.floor((budgetShards + maxRefundPool) / 30);
    const maxFillerUnlocks = Math.min(
      projection.trueLegendDeficit,
      maxUnlockableByBudget,
      10,
    );

    let prevPureFillerIdx = -1;
    let fillerAdded = 0;
    for (const info of zeroLegendInfos) {
      if (info.direct1Gain > fixedBaseScore * 1e-9) {
        staticActions.push({
          id: `unlock1:${info.idx}`,
          kind: 'set',
          label: `unlock1:${info.idx}`,
          targets: [{ index: info.idx, targetStar: 1 }],
        });
      } else if (fillerAdded < maxFillerUnlocks) {
        staticActions.push({
          id: `unlock1:${info.idx}`,
          kind: 'set',
          label: `unlock1:${info.idx}`,
          requireUnlockedIndex: prevPureFillerIdx >= 0 ? prevPureFillerIdx : undefined,
          targets: [{ index: info.idx, targetStar: 1 }],
        });
        prevPureFillerIdx = info.idx;
        fillerAdded++;
      }
    }
  }

  const staticTargets = [3, 5, 8, MAX_COLLECTIBLE_STAR];
  for (let i = 0; i < legendCount; i++) {
    for (const targetStar of staticTargets) {
      if (targetStar <= baseStars[i]) continue;
      staticActions.push({
        id: `static:${i}:${targetStar}`,
        kind: 'set',
        label: `static:${i}:${targetStar}`,
        targets: [{ index: i, targetStar }],
      });
    }
  }

  // 2. 拆解器重置节点
  const resetActions: SearchAction[] = [];
  if (maxDecs > 0) {
    for (let i = 0; i < legendCount; i++) {
      if (baseStars[i] > RESET_MIN_STAR) {
        resetActions.push({
          id: `reset:${i}`,
          kind: 'set',
          dec: true,
          label: `reset:${i}`,
          targets: [{ index: i, targetStar: RESET_MIN_STAR }],
        });
      }
    }
  }

  // 3. 套装里程碑元数据
  interface CompiledMilestone {
    setId: string;
    key: CollectibleSetThresholdKey;
    value: number;
    members: number[];
    fixedSum: number;
    perItemCap: number;
  }

  const compiledMilestones: CompiledMilestone[] = [];
  for (const m of ALL_OPTIMIZER_SET_MILESTONES) {
    const setDef = COLLECTIBLE_SETS[m.setId];
    if (!setDef) continue;
    const legendMembers: number[] = [];
    const nonLegendMembers: string[] = [];
    for (const colId of setDef.collectibles) {
      const idx = legendIndexMap.get(colId);
      if (idx !== undefined && COLLECTIBLE_DATABASE[colId]?.rarity === 'Legend') {
        legendMembers.push(idx);
      } else {
        nonLegendMembers.push(colId);
      }
    }
    if (legendMembers.length === 0) continue;

    const targetVal =
      m.key === 'goldEach' || m.key === 'redEach' ? setDef.collectibles.length : m.value;
    let fixedSum = 0;
    for (const nonId of nonLegendMembers) {
      fixedSum += progressValue(input.collectibles[nonId]?.stars ?? 0, m.key);
    }
    compiledMilestones.push({
      setId: m.setId,
      key: m.key,
      value: targetVal,
      members: legendMembers,
      fixedSum,
      perItemCap: progressValue(MAX_COLLECTIBLE_STAR, m.key),
    });
  }

  // 自定义典藏满槽后的强化进阶里程碑（前 level 个强化槽内传奇红品星级总和 5/12/24/36/50/60/70/80）
  // 对齐 SIO 线上 stars.worker 的 combo:custom:*:total:* 动作：一次性多件联合冲档，避免 beam 逐件试探漏掉跨档收益
  for (let si = 0; si < CUSTOM_SET_DEFINITIONS.length; si++) {
    const def = CUSTOM_SET_DEFINITIONS[si];
    const setState = projection.projectionBaseSets[si];
    const level = Math.min(setState?.level ?? 0, def.maxLevel);
    if (!setState || level <= 0) continue;
    const cols = setState.collectibles;
    let filled = 0;
    for (const c of cols) if (c && c !== 'None') filled++;
    if (filled < def.size) continue;
    const members: number[] = [];
    for (let k = 0; k < level && k < cols.length; k++) {
      const idx = legendIndexMap.get(cols[k]);
      if (idx !== undefined) members.push(idx);
    }
    if (members.length === 0) continue;
    for (const thrKey of Object.keys(def.advanced)) {
      const thr = Number(thrKey);
      if (!(thr > 0) || thr > members.length * MAX_COLLECTIBLE_STAR) continue;
      compiledMilestones.push({
        setId: `custom:${si}`,
        key: 'total',
        value: thr,
        members,
        fixedSum: 0,
        perItemCap: progressValue(MAX_COLLECTIBLE_STAR, 'total'),
      });
    }
  }

  // 动作全局偏序索引（避免重复排列搜索）
  const orderMap = new Map<string, number>();
  let orderSeq = 0;
  for (const a of resetActions) orderMap.set(a.id, orderSeq++);
  for (const a of staticActions) orderMap.set(a.id, orderSeq++);
  for (const m of compiledMilestones) {
    orderMap.set(`combo:${m.setId}:${m.key}:${m.value}`, orderSeq++);
  }
  const getActionOrder = (a: SearchAction) =>
    a.kind === 'set' ? (orderMap.get(a.id) ?? -1) : (orderMap.get(a.label) ?? -1);

  const decActionById = new Map<string, SearchAction>();
  for (const a of resetActions) decActionById.set(a.id, a);

  const comboCache = new Map<string, SearchAction[]>();
  const getSuitComboActions = (node: BeamNode): SearchAction[] => {
    const cacheKey = `${node.starKey}|${node.budget}`;
    const hit = comboCache.get(cacheKey);
    if (hit) return hit;

    const out: SearchAction[] = [];
    for (let mi = 0; mi < compiledMilestones.length; mi++) {
      const m = compiledMilestones[mi];
      const len = m.members.length;
      const suffixCap = new Array<number>(len + 1).fill(0);
      for (let i = len - 1; i >= 0; i--) {
        const curS = node.stars[m.members[i]];
        const curP = progressValue(curS, m.key);
        const addP = curS < MAX_COLLECTIBLE_STAR ? m.perItemCap - curP : 0;
        suffixCap[i] = suffixCap[i + 1] + addP;
      }
      let curSum = m.fixedSum;
      for (let i = 0; i < len; i++) curSum += progressValue(node.stars[m.members[i]], m.key);
      if (curSum >= m.value || curSum + suffixCap[0] < m.value) continue;

      const solutions: Array<{ assignment: Map<number, number>; cost: number; raise: number }> = [];
      const curMap = new Map<number, number>();
      const dfsCombo = (pos: number, sum: number, cost: number, raise: number) => {
        if (solutions.length >= 20 || cost > node.budget) return;
        if (sum >= m.value) {
          solutions.push({ assignment: new Map(curMap), cost, raise });
          return;
        }
        if (sum + suffixCap[pos] < m.value || pos >= len) return;

        const memberIdx = m.members[pos];
        const curS = node.stars[memberIdx];
        dfsCombo(pos + 1, sum, cost, raise);
        const curP = progressValue(curS, m.key);
        if (curP >= m.perItemCap) return;

        const capStar = maxUpgradeStar(m.key);
        for (let tStar = minUpgradeStar(m.key, curS); tStar <= capStar; tStar++) {
          const dp = progressValue(tStar, m.key) - curP;
          const dc = collectibleStarCost(curS, tStar);
          if (cost + dc > node.budget) break;
          curMap.set(memberIdx, tStar);
          dfsCombo(pos + 1, sum + dp, cost + dc, raise + (tStar - curS));
          curMap.delete(memberIdx);
        }
      };

      dfsCombo(0, curSum, 0, 0);
      solutions.sort((a, b) => a.cost - b.cost || a.raise - b.raise);

      const dedup = new Set<string>();
      for (const sol of solutions) {
        const entries = Array.from(sol.assignment.entries()).sort((a, b) => a[0] - b[0]);
        if (entries.length === 0) continue;
        const targets: ActionTarget[] = entries.map(([index, targetStar]) => ({ index, targetStar }));
        const sig = targets.map((t) => `${t.index}:${t.targetStar}`).join('|');
        if (dedup.has(sig)) continue;
        dedup.add(sig);
        out.push({
          id: `combo:${m.setId}:${m.key}:${m.value}:${sig}`,
          kind: 'suit-combo',
          label: `combo:${m.setId}:${m.key}:${m.value}`,
          targets,
        });
      }
    }

    comboCache.set(cacheKey, out);
    return out;
  };

  const applyAction = (node: BeamNode, action: SearchAction) => {
    if (
      action.requireUnlockedIndex !== undefined &&
      node.stars[action.requireUnlockedIndex] <= 0
    ) {
      return null;
    }

    const nextStars = node.stars.slice();
    let cost = 0;
    let refund = 0;
    let changed = false;

    if (action.dec) {
      const target = action.targets[0];
      const curS = nextStars[target.index];
      if (curS <= target.targetStar) return null;
      refund = collectibleStarCost(target.targetStar, curS);
      nextStars[target.index] = target.targetStar;
      changed = true;
    } else {
      for (const target of action.targets) {
        const curS = nextStars[target.index];
        if (curS >= target.targetStar) continue;
        cost += collectibleStarCost(curS, target.targetStar);
        nextStars[target.index] = target.targetStar;
        changed = true;
      }
    }

    if (!changed || cost - refund > node.budget) return null;
    return { nextStars, cost, refund };
  };

  const makeNode = (
    stars: number[],
    starKey: string,
    budget: number,
    spent: number,
    refund: number,
    resetCount: number,
    pathKey: string,
    damage: number,
    lastNodeOrder: number,
  ): BeamNode => {
    const damageScore = Math.round(damage * 1e6);
    const netCost = Math.max(15, spent - refund);
    const eff = spent > 0 ? (damage - searchBaseline) / netCost : -Infinity;
    const efficiencyScore = spent > 0 ? Math.round(eff * 1e9) : -Infinity;
    return {
      stars,
      starKey,
      budget,
      spent,
      refund,
      resetCount,
      damage,
      damageScore,
      efficiencyScore,
      pathKey,
      lastNodeOrder,
    };
  };

  const nodeStateKey = (n: BeamNode): string => `${n.starKey}|${n.budget}|${n.lastNodeOrder}`;

  const rootNode = makeNode(
    baseStars,
    baseKey,
    budgetShards,
    0,
    0,
    0,
    '',
    searchBaseline,
    -1,
  );

  const pruneBeam = (
    nodes: BeamNode[],
    effKeep: number,
    dmgKeep: number,
    budgetKeep: number,
  ): BeamNode[] => {
    const byReset = new Map<number, BeamNode[]>();
    for (const n of nodes) {
      const bucket = byReset.get(n.resetCount);
      if (bucket) bucket.push(n);
      else byReset.set(n.resetCount, [n]);
    }

    const merged = new Map<string, BeamNode>();
    for (const bucket of byReset.values()) {
      const dedup = new Map<string, BeamNode>();
      for (const n of bucket) {
        const k = nodeStateKey(n);
        const prev = dedup.get(k);
        if (!prev || cmpDamage(n, prev) < 0) dedup.set(k, n);
      }
      const unique = Array.from(dedup.values());
      const picks = [
        ...unique.slice().sort(cmpEfficiency).slice(0, effKeep),
        ...unique.slice().sort(cmpDamage).slice(0, dmgKeep),
        ...(budgetKeep > 0
          ? unique
              .slice()
              .sort((a, b) => b.budget - a.budget || cmpDamage(a, b))
              .slice(0, budgetKeep)
          : []),
      ];
      for (const n of picks) {
        const k = nodeStateKey(n);
        const prev = merged.get(k);
        if (!prev || cmpDamage(n, prev) < 0) merged.set(k, n);
      }
    }
    return Array.from(merged.values()).sort(cmpDamage);
  };

  // 构建真正存在星级阈值耦合的红品对（仅含带词条的官方套装 + 自定义组前 level 个强化槽，排除无星级耦合的普通槽）
  const coupledPairs: number[] = [];
  {
    const seenPair = new Set<number>();
    const addPairs = (cols: readonly string[]) => {
      const idxs: number[] = [];
      for (const c of cols) {
        const idx = legendIndexMap.get(c);
        if (idx !== undefined) idxs.push(idx);
      }
      for (let i = 0; i < idxs.length; i++) {
        for (let j = i + 1; j < idxs.length; j++) {
          const a = idxs[i] < idxs[j] ? idxs[i] : idxs[j];
          const b = idxs[i] < idxs[j] ? idxs[j] : idxs[i];
          const key = a * 1024 + b;
          if (!seenPair.has(key)) {
            seenPair.add(key);
            coupledPairs.push(a, b);
          }
        }
      }
    };
    // 全部 39 套红品关联套装（含天启战甲专属「异界宝藏」、星辰束腰专属「跨维度行动」及 12 套双生/科技专属套装）
    for (const s of Object.values(COLLECTIBLE_SETS)) {
      addPairs(s.collectibles);
    }
    for (const cs of normalizedCustomSets) {
      if (cs.level > 1) addPairs(cs.collectibles.slice(0, cs.level));
    }
    for (const cs of projection.projectionBaseSets) {
      if (cs.level > 1) addPairs(cs.collectibles.slice(0, cs.level));
    }
  }

  // 单项星级相对 baseStars[idx] 的增量成本（供 O(1) 差分预算校验，避免双层循环内重复扫 36 项）
  const itemDeltaCost = (idx: number, st: number) => {
    const base = baseStars[idx];
    if (st > base) {
      return { spent: collectibleStarCost(base, st), refund: 0, dec: 0 };
    }
    if (st < base) {
      return {
        spent: collectibleStarCost(RESET_MIN_STAR, st),
        refund: collectibleStarCost(RESET_MIN_STAR, base),
        dec: 1,
      };
    }
    return { spent: 0, refund: 0, dec: 0 };
  };

  // 精确重算任意星级向量的 spent / refund / decs / peak（先拆解后升星，峰值为 max(0, spent - refund)）
  const recomputeCostAndPeak = (starsArr: readonly number[]) => {
    let spent = 0;
    let refund = 0;
    let decs = 0;
    for (let i = 0; i < legendCount; i++) {
      if (starsArr[i] > baseStars[i]) {
        spent += collectibleStarCost(baseStars[i], starsArr[i]);
      } else if (starsArr[i] < baseStars[i]) {
        spent += collectibleStarCost(RESET_MIN_STAR, starsArr[i]);
        refund += collectibleStarCost(RESET_MIN_STAR, baseStars[i]);
        decs++;
      }
    }
    const net = spent - refund;
    return { spent, refund, decs, peak: net > 0 ? net : 0 };
  };

  // 构建前缀任务（空前缀 + 按“返还碎片 / 战力损失”择优截断的拆解前缀）
  const prefixes: string[][] = [[]];
  let topResetActions: SearchAction[] = resetActions;
  if (maxDecs > 0) {
    const scoredResets: Array<{ action: SearchAction; score: number }> = [];
    for (const a of resetActions) {
      const idx = a.targets[0].index;
      const refund = collectibleStarCost(RESET_MIN_STAR, baseStars[idx]);
      const probe = baseStars.slice();
      probe[idx] = RESET_MIN_STAR;
      const loss = Math.max(0, searchBaseline - evalStars(probe));
      const relLoss = searchBaseline > 0 ? loss / searchBaseline : 0;
      scoredResets.push({ action: a, score: refund / (0.005 + relLoss) });
    }
    scoredResets.sort((a, b) => b.score - a.score);
    topResetActions = scoredResets.slice(0, 10).map((x) => x.action);
    const maxResetPrefixes = Math.min(scoredResets.length, 4);
    for (let i = 0; i < maxResetPrefixes; i++) {
      prefixes.push([scoredResets[i].action.id]);
    }
  }

  // 按拆解前缀分支数自适应束宽，确保小程序单线程在 0/1/2+ 拆解器下均保持亚秒级流畅响应
  const beamEffKeep = maxDecs === 0 ? 42 : maxDecs === 1 ? 26 : 18;
  const beamDmgKeep = maxDecs === 0 ? 20 : maxDecs === 1 ? 13 : 9;
  const beamBudgetKeep = maxDecs === 0 ? 0 : maxDecs === 1 ? 10 : 7;
  const maxDepth = maxDecs === 0 ? 18 : 15;

  interface SeedEntry {
    stars: number[];
    damage: number;
    shardCap: number;
    decCap: number;
  }
  const rawPool: SeedEntry[] = [];

  const result = await runGeneratorTimeSliced<CollectibleStarsOptimizeResult>(function* () {
    const totalPrefixes = Math.max(1, prefixes.length);

    for (let pi = 0; pi < prefixes.length; pi++) {
      const prefix = prefixes[pi];
      const resetLimit = prefix.length > 0 ? maxDecs : 0;
      const budgetKeep = prefix.length >= resetLimit ? 0 : beamBudgetKeep;
      let startNode = rootNode;
      let prefixOk = true;

      for (const actId of prefix) {
        const act = decActionById.get(actId);
        if (!act) {
          prefixOk = false;
          break;
        }
        const applied = applyAction(startNode, act);
        if (!applied) {
          prefixOk = false;
          break;
        }
        const ord = getActionOrder(act);
        if (ord <= startNode.lastNodeOrder) {
          prefixOk = false;
          break;
        }
        const nSpent = startNode.spent + applied.cost;
        const nRefund = startNode.refund + applied.refund;
        const nKey = applied.nextStars.join(',');
        const nPathKey = startNode.pathKey ? `${startNode.pathKey}|${act.id}` : act.id;
        startNode = makeNode(
          applied.nextStars,
          nKey,
          startNode.budget - applied.cost + applied.refund,
          nSpent,
          nRefund,
          startNode.resetCount + 1,
          nPathKey,
          evalStars(applied.nextStars, nKey),
          ord,
        );
      }

      if (!prefixOk) continue;

      const bestByState = new Map<string, BeamNode>();
      bestByState.set(nodeStateKey(rootNode), rootNode);
      bestByState.set(nodeStateKey(startNode), startNode);

      let frontier: BeamNode[] = [startNode];
      let depth = prefix.length;

      while (frontier.length > 0 && depth < maxDepth) {
        comboCache.clear();
        const nextList: BeamNode[] = [];
        for (let fi = 0; fi < frontier.length; fi++) {
          const curNode = frontier[fi];
          const combos = getSuitComboActions(curNode);
          const actions = staticActions.concat(combos);
          if (curNode.resetCount < resetLimit) {
            actions.push(...topResetActions);
          }

          for (let ai = 0; ai < actions.length; ai++) {
            const act = actions[ai];
            const ord = getActionOrder(act);
            if (ord <= curNode.lastNodeOrder) continue;
            const applied = applyAction(curNode, act);
            if (!applied) continue;
            const nBudget = curNode.budget - applied.cost + applied.refund;
            const nSpent = curNode.spent + applied.cost;
            const nRefund = curNode.refund + applied.refund;
            const nReset = curNode.resetCount + (act.dec ? 1 : 0);
            const nKey = applied.nextStars.join(',');
            const nDamage = evalStars(applied.nextStars, nKey);
            const nPathKey = curNode.pathKey ? `${curNode.pathKey}|${act.id}` : act.id;
            nextList.push(
              makeNode(
                applied.nextStars,
                nKey,
                nBudget,
                nSpent,
                nRefund,
                nReset,
                nPathKey,
                nDamage,
                ord,
              ),
            );
          }
          if (fi % 3 === 2) yield;
        }

        if (nextList.length === 0) break;
        frontier = pruneBeam(nextList, beamEffKeep, beamDmgKeep, budgetKeep);
        for (const n of frontier) {
          const k = nodeStateKey(n);
          const prev = bestByState.get(k);
          if (!prev || cmpDamage(n, prev) < 0) bestByState.set(k, n);
        }
        depth++;

        const pct = Math.min(78, Math.round(((pi + depth / maxDepth) / totalPrefixes) * 78));
        hooks.onProgress?.({
          phase: 'beam',
          percent: pct,
          evaluated: evalCount,
          elapsedMs: nowMs() - startTime,
        });
      }

      // 提取当前前缀的满预算最高伤害种子 + 低成本帕累托阶梯种子
      const allNodes = Array.from(bestByState.values()).filter(
        (n) => n.damageScore > rootNode.damageScore,
      );
      allNodes.sort(cmpDamage);

      const seenScores = new Set<number>();
      let picked = 0;
      for (const n of allNodes) {
        if (picked >= topN) break;
        if (seenScores.has(n.damageScore)) continue;
        seenScores.add(n.damageScore);
        picked++;
        rawPool.push({
          stars: n.stars,
          damage: n.damage,
          shardCap: budgetShards,
          decCap: maxDecs,
        });
      }

      // 额外抽取至多 2 个显著省碎片 / 省拆解器的帕累托阶梯节点（打磨时锁在各自消耗上限内，保留省材料梯度方案）
      const byAscCost = allNodes
        .slice()
        .sort(
          (a, b) =>
            a.resetCount - b.resetCount ||
            a.spent - a.refund - (b.spent - b.refund) ||
            cmpDamage(a, b),
        );
      let bestParetoDmg = searchBaseline;
      const paretoTierNodes: BeamNode[] = [];
      for (const n of byAscCost) {
        if (n.damage > bestParetoDmg * 1.001) {
          bestParetoDmg = n.damage;
          const net = Math.max(0, n.spent - n.refund);
          if (net <= budgetShards - 60 || n.resetCount < maxDecs) {
            paretoTierNodes.push(n);
          }
        }
      }
      if (paretoTierNodes.length > 0) {
        const picks =
          paretoTierNodes.length <= 2
            ? paretoTierNodes
            : [
                paretoTierNodes[Math.floor(paretoTierNodes.length / 2)],
                paretoTierNodes[paretoTierNodes.length - 1],
              ];
        for (const pNode of picks) {
          rawPool.push({
            stars: pNode.stars,
            damage: pNode.damage,
            shardCap: Math.min(budgetShards, Math.max(0, pNode.spent - pNode.refund)),
            decCap: pNode.resetCount,
          });
        }
      }
    }

    // 去重并选取 Top 满预算种子 + 阶梯预算种子进行局部打磨
    rawPool.sort((a, b) => b.damage - a.damage || b.shardCap - a.shardCap);
    const dedupPool: SeedEntry[] = [];
    const seenSeedKey = new Set<string>();
    let fullCapCount = 0;
    let subCapCount = 0;
    const maxFullSeeds = Math.min(Math.max(topN, 3), 4);
    for (const item of rawPool) {
      const isFull = item.shardCap === budgetShards && item.decCap === maxDecs;
      if (isFull && fullCapCount >= maxFullSeeds) continue;
      if (!isFull && subCapCount >= 2) continue;
      const k = `${item.stars.join(',')}|${item.shardCap}|${item.decCap}`;
      if (seenSeedKey.has(k)) continue;
      seenSeedKey.add(k);
      dedupPool.push(item);
      if (isFull) fullCapCount++;
      else subCapCount++;
    }

    // 兜底：从基线也做一次满预算局部打磨（覆盖仅够开 1~2 件 1★ 或单升 1~4★ 的小预算）
    if (fullCapCount === 0) {
      dedupPool.unshift({
        stars: baseStars.slice(),
        damage: searchBaseline,
        shardCap: budgetShards,
        decCap: maxDecs,
      });
    }

    const polishedCandidates: CollectibleStarsOptimizeCandidate[] = [];
    const minStarOf = (idx: number) => (baseStars[idx] >= RESET_MIN_STAR ? RESET_MIN_STAR : 0);

    for (let ci = 0; ci < dedupPool.length; ci++) {
      const entry = dedupPool[ci];
      const localBudget = entry.shardCap;
      const localMaxDecs = entry.decCap;
      let curStars = entry.stars.slice();
      let curDamage = evalStars(curStars);
      const trialBuf = curStars.slice();

      const isFeasible = (arr: readonly number[]) => {
        const { peak, decs } = recomputeCostAndPeak(arr);
        return peak <= localBudget && decs <= localMaxDecs;
      };

      // 单件最多 6 轮坐标下降（O(1) 增量成本校验，含 0★ -> 1★ 开新红补位测试）
      for (let round = 0; round < 6; round++) {
        const curCost = recomputeCostAndPeak(curStars);
        let bestNext: number[] | null = null;
        let bestDmg = curDamage;
        for (let i = 0; i < legendCount; i++) {
          const origI = curStars[i];
          const minS = minStarOf(i);
          const origDelta = itemDeltaCost(i, origI);
          const restNet = curCost.spent - origDelta.spent - (curCost.refund - origDelta.refund);
          const restDecs = curCost.decs - origDelta.dec;

          for (let s = minS; s <= MAX_COLLECTIBLE_STAR; s++) {
            if (s === origI) continue;
            const dCost = itemDeltaCost(i, s);
            if (restDecs + dCost.dec > localMaxDecs) continue;
            const nextNet = restNet + dCost.spent - dCost.refund;
            if (nextNet > localBudget) {
              if (s >= baseStars[i]) break;
              continue;
            }
            trialBuf[i] = s;
            const d = evalStars(trialBuf);
            if (d > bestDmg * REL_EPS) {
              bestDmg = d;
              bestNext = trialBuf.slice();
            }
          }
          trialBuf[i] = origI;
        }
        yield;
        if (!bestNext) break;
        curStars = bestNext;
        for (let i = 0; i < legendCount; i++) trialBuf[i] = curStars[i];
        curDamage = bestDmg;
      }

      // 真正存在星级阈值耦合的红品对：最多 2 轮即时贪心接受（O(1) 增量成本与单调上界早停）
      for (let pairRound = 0; pairRound < 2; pairRound++) {
        let pairImproved = false;
        let curCost = recomputeCostAndPeak(curStars);

        for (let pi = 0; pi < coupledPairs.length; pi += 2) {
          const a = coupledPairs[pi];
          const b = coupledPairs[pi + 1];
          const origA = curStars[a];
          const origB = curStars[b];
          const minA = minStarOf(a);
          const minB = minStarOf(b);
          const origDA = itemDeltaCost(a, origA);
          const origDB = itemDeltaCost(b, origB);
          const restNet =
            curCost.spent -
            origDA.spent -
            origDB.spent -
            (curCost.refund - origDA.refund - origDB.refund);
          const restDecs = curCost.decs - origDA.dec - origDB.dec;

          let bestSa = origA;
          let bestSb = origB;
          let bestPairDmg = curDamage;

          for (let sa = minA; sa <= MAX_COLLECTIBLE_STAR; sa++) {
            const dA = itemDeltaCost(a, sa);
            if (restDecs + dA.dec > localMaxDecs) continue;
            const netAfterA = restNet + dA.spent - dA.refund;
            // sb 在 >= baseStars[b] 区间内净消耗随 sb 单调递增；即便 sb=RESET_MIN_STAR 仍超预算时可直接跳过
            trialBuf[a] = sa;
            for (let sb = minB; sb <= MAX_COLLECTIBLE_STAR; sb++) {
              if (sa === origA && sb === origB) continue;
              const dB = itemDeltaCost(b, sb);
              if (restDecs + dA.dec + dB.dec > localMaxDecs) continue;
              const totalNet = netAfterA + dB.spent - dB.refund;
              if (totalNet > localBudget) {
                if (sb >= baseStars[b]) break;
                continue;
              }
              trialBuf[b] = sb;
              const d = evalStars(trialBuf);
              if (d > bestPairDmg * REL_EPS) {
                bestPairDmg = d;
                bestSa = sa;
                bestSb = sb;
              }
            }
            trialBuf[b] = origB;
          }
          trialBuf[a] = origA;

          if (bestSa !== origA || bestSb !== origB) {
            curStars[a] = bestSa;
            curStars[b] = bestSb;
            trialBuf[a] = bestSa;
            trialBuf[b] = bestSb;
            curDamage = bestPairDmg;
            curCost = recomputeCostAndPeak(curStars);
            pairImproved = true;
          }
          if (pi % 32 === 0) yield;
        }
        if (!pairImproved) break;
      }

      const { spent, refund, decs, peak } = recomputeCostAndPeak(curStars);
      if (peak > budgetShards || decs > maxDecs) continue;

      const changes: CollectibleStarChange[] = [];
      const nextLegendStars = {} as Record<LegendCollectibleId, number>;
      for (let i = 0; i < legendCount; i++) {
        const id = LEGEND_COLLECTIBLE_IDS[i];
        nextLegendStars[id] = curStars[i];
        if (curStars[i] !== baseStars[i]) {
          changes.push({
            collectible: id,
            from: baseStars[i],
            to: curStars[i],
          });
        }
      }
      if (changes.length === 0) continue;

      // 若未开联动重排，用玩家真实原始 normalizedCustomSets 精确核验实际倍率提升
      let actualMultiplier = curDamage;
      if (!allowProjection) {
        actualMultiplier = curDamage;
      } else if (!input.reassignCustomSets && !input.projectedTargetStructure) {
        for (let i = 0; i < legendCount; i++) legendWorkEntries[i].stars = curStars[i];
        actualMultiplier = fastEval.evaluate(workCols, normalizedCustomSets);
      }

      if (actualMultiplier <= baselineMultiplier * REL_EPS && !input.projectedTargetStructure) {
        continue;
      }

      const netShards = spent - refund;
      polishedCandidates.push({
        changes,
        netShards,
        spent,
        refund,
        peak,
        deconstructorsUsed: decs,
        multiplier: actualMultiplier,
        gainPercent:
          baselineMultiplier > 0
            ? ((actualMultiplier - baselineMultiplier) / baselineMultiplier) * 100
            : 0,
        nextLegendStars,
      });

      hooks.onProgress?.({
        phase: 'polish',
        percent: 78 + Math.round(((ci + 1) / Math.max(1, dedupPool.length)) * 16),
        evaluated: evalCount,
        elapsedMs: nowMs() - startTime,
      });
    }

    // 先去重相同星级向量
    polishedCandidates.sort(
      (a, b) =>
        b.multiplier - a.multiplier ||
        a.netShards - b.netShards ||
        a.deconstructorsUsed - b.deconstructorsUsed,
    );
    const dedupByStars: CollectibleStarsOptimizeCandidate[] = [];
    const seenFinal = new Set<string>();
    for (const c of polishedCandidates) {
      const k = LEGEND_COLLECTIBLE_IDS.map((id) => c.nextLegendStars[id]).join(',');
      if (seenFinal.has(k)) continue;
      seenFinal.add(k);
      dedupByStars.push(c);
    }

    // 若开启自定义收藏品重新排列，对每个候选执行精确自定义组重排（把新解锁的 1★ 红品与强化位落到真实自定义组方案中）
    if (input.reassignCustomSets && dedupByStars.length > 0) {
      for (let i = 0; i < dedupByStars.length; i++) {
        const cand = dedupByStars[i];
        const nextCols: Record<string, CollectibleEntryConfig> = { ...input.collectibles };
        for (const id of LEGEND_COLLECTIBLE_IDS) {
          nextCols[id] = { stars: cand.nextLegendStars[id] };
        }
        const re = reassignCustomSetsBest({
          loadout: input.loadout,
          baseContext: input.baseContext,
          collectibles: nextCols,
          currentCustomSets: normalizedCustomSets,
          restarts: 6,
          fastEvaluator: fastEval,
        });
        if (re.changes.length > 0) {
          cand.nextCustomSets = re.customSets;
          cand.customSetChanges = re.changes;
        }
        cand.multiplier = re.changes.length > 0 ? re.multiplier : re.baselineMultiplier;
        cand.gainPercent =
          baselineMultiplier > 0
            ? ((cand.multiplier - baselineMultiplier) / baselineMultiplier) * 100
            : 0;

        hooks.onProgress?.({
          phase: 'reassign',
          percent: 94 + Math.round(((i + 1) / dedupByStars.length) * 6),
          evaluated: evalCount,
          elapsedMs: nowMs() - startTime,
        });
        yield;
      }
    }

    // 过滤未产生真实正提升的候选，并优先保留帕累托非支配方案（#1 最高伤害 + 更省碎片/拆解器的阶梯方案）
    const positiveCands = dedupByStars
      .filter((c) => c.multiplier > baselineMultiplier * REL_EPS || Boolean(input.projectedTargetStructure))
      .sort(
        (a, b) =>
          b.multiplier - a.multiplier ||
          a.netShards - b.netShards ||
          a.deconstructorsUsed - b.deconstructorsUsed,
      );

    const pareto: CollectibleStarsOptimizeCandidate[] = [];
    const nonPareto: CollectibleStarsOptimizeCandidate[] = [];
    for (let i = 0; i < positiveCands.length; i++) {
      const c = positiveCands[i];
      let dominated = false;
      for (let j = 0; j < i; j++) {
        const better = positiveCands[j];
        if (
          better.multiplier >= c.multiplier * (1 - 1e-9) &&
          better.netShards <= c.netShards &&
          better.deconstructorsUsed <= c.deconstructorsUsed
        ) {
          dominated = true;
          break;
        }
      }
      if (!dominated) pareto.push(c);
      else nonPareto.push(c);
    }

    const uniqueFinal = pareto.slice(0, topN);
    for (let i = 0; i < nonPareto.length && uniqueFinal.length < topN; i++) {
      uniqueFinal.push(nonPareto[i]);
    }
    uniqueFinal.sort(
      (a, b) =>
        b.multiplier - a.multiplier ||
        a.netShards - b.netShards ||
        a.deconstructorsUsed - b.deconstructorsUsed,
    );

    hooks.onProgress?.({
      phase: input.reassignCustomSets ? 'reassign' : 'polish',
      percent: 100,
      evaluated: evalCount,
      elapsedMs: nowMs() - startTime,
    });

    return {
      baselineMultiplier,
      candidates: uniqueFinal,
      elapsedMs: nowMs() - startTime,
      evaluated: evalCount,
    };
  }, hooks);

  return result;
}

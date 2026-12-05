/**
 * 《弹壳特攻队》传说收藏品升星与拆解器优化器
 * 对齐 sio-tools 束搜索 + 套装里程碑 DFS + 局部坐标打磨架构：
 *
 * 1. 动作节点生成：
 *    - static：单件红品升至关键星级节点（5★ / 8★ / 10★）
 *    - suit-combo：遍历 ALL_OPTIMIZER_SET_MILESTONES，DFS 生成低成本套装里程碑红品组合
 *    - reset：使用传说拆解器将红品重置回 1★ 返还通用碎片
 * 2. Beam Search（按 resetCount 分桶，保留高性价比 / 高伤害 / 高余量状态）；
 * 3. 局部打磨（单件全星级 1~10 坐标下降 + 同套装/同自定义组双件联动枚举）；
 * 4. 可选联动重排自定义收藏组（reassignCustomSetsBest）。
 */

import {
  COLLECTIBLE_DATABASE,
  LEGEND_COLLECTIBLE_IDS,
  MAX_COLLECTIBLE_STAR,
  collectibleStarCost,
  type LegendCollectibleId,
} from '../constants/collectible-database';
import {
  ALL_OPTIMIZER_SET_MILESTONES,
  COLLECTIBLE_SETS,
  type CollectibleSetThresholdKey,
} from '../constants/collectible-sets';
import { createCollectibleFastEvaluator } from '../engine/collectible-fast-evaluator';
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
} from './custom-sets-optimizer';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

const RESET_MIN_STAR = 1;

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

  // 预编译零分配快速求值器 + 记忆化缓存（复用单份 workCols，杜绝高频对象分配）
  const fastEval = createCollectibleFastEvaluator(input.loadout, input.baseContext);
  const workCols: Record<string, CollectibleEntryConfig> = { ...input.collectibles };
  const legendWorkEntries: CollectibleEntryConfig[] = new Array(legendCount);
  for (let i = 0; i < legendCount; i++) {
    const id = LEGEND_COLLECTIBLE_IDS[i];
    const entry: CollectibleEntryConfig = { stars: baseStars[i] };
    legendWorkEntries[i] = entry;
    workCols[id] = entry;
  }

  const evalCache = new Map<string, number>();
  let evalCount = 0;
  const evalStars = (starsArr: readonly number[], starKey = starsArr.join(',')): number => {
    const hit = evalCache.get(starKey);
    if (hit !== undefined) return hit;

    evalCount++;
    for (let i = 0; i < legendCount; i++) {
      legendWorkEntries[i].stars = starsArr[i];
    }

    const score = fastEval.evaluate(workCols, normalizedCustomSets);
    evalCache.set(starKey, score);
    return score;
  };

  const baseKey = baseStars.join(',');
  const baselineMultiplier = evalStars(baseStars, baseKey);

  // 1. 静态单件节点（金3 / 金5 / 红3 / 红5，覆盖装备/科技 3★ 关键增强门槛）
  const staticTargets = [3, 5, 8, MAX_COLLECTIBLE_STAR];
  const staticActions: SearchAction[] = [];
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

    const targetVal = m.key === 'goldEach' || m.key === 'redEach' ? setDef.collectibles.length : m.value;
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
    const eff = spent > 0 ? (damage - baselineMultiplier) / spent : -Infinity;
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
    baselineMultiplier,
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

  // 构建同套装/同自定义组红品对（供局部双件打磨）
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
    for (const s of Object.values(COLLECTIBLE_SETS)) addPairs(s.collectibles);
    for (const cs of normalizedCustomSets) addPairs(cs.collectibles);
  }

  // 精确重算任意星级向量的 spent / refund / decs / peak（可先拆解后升星，故峰值为 max(0, spent - refund)）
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
      const loss = Math.max(0, baselineMultiplier - evalStars(probe));
      const relLoss = baselineMultiplier > 0 ? loss / baselineMultiplier : 0;
      scoredResets.push({ action: a, score: refund / (0.005 + relLoss) });
    }
    scoredResets.sort((a, b) => b.score - a.score);
    topResetActions = scoredResets.slice(0, 12).map((x) => x.action);
    const maxResetPrefixes = Math.min(scoredResets.length, 6);
    for (let i = 0; i < maxResetPrefixes; i++) {
      prefixes.push([scoredResets[i].action.id]);
    }
  }

  const beamEffKeep = 24;
  const beamDmgKeep = 12;
  const beamBudgetKeep = 12;
  const maxDepth = 16;

  const rawPool: Array<{
    stars: number[];
    damage: number;
  }> = [];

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
          yield;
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

      // 提取当前前缀的 Top 候选进入全局池
      const sortedNodes = Array.from(bestByState.values()).sort(cmpDamage);
      const seenScores = new Set<number>();
      let picked = 0;
      for (const n of sortedNodes) {
        if (picked >= topN) break;
        if (n.damageScore <= rootNode.damageScore || seenScores.has(n.damageScore)) continue;
        seenScores.add(n.damageScore);
        picked++;
        rawPool.push({ stars: n.stars, damage: n.damage });
      }
    }

    // 去重并排序取 Top 候选进行局部打磨（单件 1~10 + 联动双件）
    rawPool.sort((a, b) => b.damage - a.damage);
    const dedupPool: typeof rawPool = [];
    const seenStarKey = new Set<string>();
    for (const item of rawPool) {
      const k = item.stars.join(',');
      if (seenStarKey.has(k)) continue;
      seenStarKey.add(k);
      dedupPool.push(item);
      if (dedupPool.length >= Math.min(Math.max(topN, 4), 6)) break;
    }

    // 即使 Beam 为空（例如预算只够升 1~4 星），从基线也做一次局部打磨兜底
    if (dedupPool.length === 0) {
      dedupPool.push({ stars: baseStars.slice(), damage: baselineMultiplier });
    }

    const polishedCandidates: CollectibleStarsOptimizeCandidate[] = [];
    const minStarOf = (idx: number) => (baseStars[idx] >= RESET_MIN_STAR ? RESET_MIN_STAR : 0);

    for (let ci = 0; ci < dedupPool.length; ci++) {
      const entry = dedupPool[ci];
      let curStars = entry.stars.slice();
      let curDamage = evalStars(curStars);
      const trialBuf = curStars.slice();

      const isFeasible = (arr: readonly number[]) => {
        const { peak, decs } = recomputeCostAndPeak(arr);
        return peak <= budgetShards && decs <= maxDecs;
      };

      // 单件最多 6 轮坐标下降（复用 trialBuf，先剪枝明显超预算/超拆解再求值）
      for (let round = 0; round < 6; round++) {
        const curCost = recomputeCostAndPeak(curStars);
        const remHeadroom = budgetShards - (curCost.spent - curCost.refund);
        let bestNext: number[] | null = null;
        let bestDmg = curDamage;
        for (let i = 0; i < legendCount; i++) {
          const origI = curStars[i];
          const minS = minStarOf(i);
          for (let s = minS; s <= MAX_COLLECTIBLE_STAR; s++) {
            if (s === origI) continue;
            if (s > origI && origI >= baseStars[i]) {
              if (collectibleStarCost(origI, s) > remHeadroom) break;
            }
            if (s < baseStars[i] && origI >= baseStars[i] && curCost.decs >= maxDecs) continue;
            trialBuf[i] = s;
            if (isFeasible(trialBuf)) {
              const d = evalStars(trialBuf);
              if (d > bestDmg * (1 + 1e-9)) {
                bestDmg = d;
                bestNext = trialBuf.slice();
              }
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

      // 同套装/同组红品双件联动微调（复用 trialBuf + 预算早停剪枝）
      const postSingleCost = recomputeCostAndPeak(curStars);
      const pairHeadroom = budgetShards - (postSingleCost.spent - postSingleCost.refund);
      let pairBest: number[] | null = null;
      let pairDmg = curDamage;
      for (let pi = 0; pi < coupledPairs.length; pi += 2) {
        const a = coupledPairs[pi];
        const b = coupledPairs[pi + 1];
        const origA = curStars[a];
        const origB = curStars[b];
        const minA = minStarOf(a);
        const minB = minStarOf(b);
        for (let sa = minA; sa <= MAX_COLLECTIBLE_STAR; sa++) {
          if (sa < baseStars[a] && origA >= baseStars[a] && postSingleCost.decs >= maxDecs) continue;
          const incA =
            sa > origA && origA >= baseStars[a] ? collectibleStarCost(origA, sa) : 0;
          trialBuf[a] = sa;
          for (let sb = minB; sb <= MAX_COLLECTIBLE_STAR; sb++) {
            if (sa === origA && sb === origB) continue;
            if (sb < baseStars[b] && origB >= baseStars[b] && postSingleCost.decs >= maxDecs) continue;
            if (sa > origA && sb > origB && origA >= baseStars[a] && origB >= baseStars[b]) {
              if (incA + collectibleStarCost(origB, sb) > pairHeadroom) break;
            }
            trialBuf[b] = sb;
            if (isFeasible(trialBuf)) {
              const d = evalStars(trialBuf);
              if (d > pairDmg * (1 + 1e-9)) {
                pairDmg = d;
                pairBest = trialBuf.slice();
              }
            }
          }
          trialBuf[b] = origB;
        }
        trialBuf[a] = origA;
        if (pi % 24 === 0) yield;
      }
      if (pairBest) {
        curStars = pairBest;
        curDamage = pairDmg;
      }

      if (curDamage <= baselineMultiplier * (1 + 1e-9)) continue;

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

      const netShards = spent - refund;
      polishedCandidates.push({
        changes,
        netShards,
        spent,
        refund,
        peak,
        deconstructorsUsed: decs,
        multiplier: curDamage,
        gainPercent:
          baselineMultiplier > 0
            ? ((curDamage - baselineMultiplier) / baselineMultiplier) * 100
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

    // 排序去重取 Top N
    polishedCandidates.sort(
      (a, b) =>
        b.multiplier - a.multiplier ||
        a.netShards - b.netShards ||
        a.deconstructorsUsed - b.deconstructorsUsed,
    );
    const uniqueFinal: CollectibleStarsOptimizeCandidate[] = [];
    const seenFinal = new Set<string>();
    for (const c of polishedCandidates) {
      const k = LEGEND_COLLECTIBLE_IDS.map((id) => c.nextLegendStars[id]).join(',');
      if (seenFinal.has(k)) continue;
      seenFinal.add(k);
      uniqueFinal.push(c);
      if (uniqueFinal.length >= topN) break;
    }

    // 若开启自定义收藏品重新排列，对每个最终候选执行一次免费重排
    if (input.reassignCustomSets && uniqueFinal.length > 0) {
      for (let i = 0; i < uniqueFinal.length; i++) {
        const cand = uniqueFinal[i];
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
        });
        if (re.improved) {
          cand.nextCustomSets = re.customSets;
          cand.customSetChanges = re.changes;
          cand.multiplier = re.multiplier;
          cand.gainPercent =
            baselineMultiplier > 0
              ? ((re.multiplier - baselineMultiplier) / baselineMultiplier) * 100
              : 0;
        }
        hooks.onProgress?.({
          phase: 'reassign',
          percent: 94 + Math.round(((i + 1) / uniqueFinal.length) * 6),
          evaluated: evalCount,
          elapsedMs: nowMs() - startTime,
        });
        yield;
      }
      uniqueFinal.sort((a, b) => b.multiplier - a.multiplier || a.netShards - b.netShards);
    }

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

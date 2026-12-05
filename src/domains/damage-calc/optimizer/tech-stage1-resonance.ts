import {
  RESONANCE_CHIP_STEPS_TWIN,
  RESONANCE_COST,
  RESONANCE_OVERLOAD_ENERGY,
  RESONANCE_TARGETS,
  RESONANCE_TARGETS_RICH,
  type TechSlotRarity,
} from '../constants/tech-database';

export interface Stage1FrontierPlan {
  groups: [TechSlotRarity, TechSlotRarity, TechSlotRarity][];
  chips: number[];
  resonances: number[];
  targets: number[];
  targetsRich: number[];
  chipRemainder: number;
  legendRemainder: number;
}

export interface Stage1ResonanceInput {
  robotCount: number;
  parts: TechSlotRarity[];
  chips: number;
  extraLegends: number;
  minOverloadReserve: number;
  maxOverloadReserve: number;
  globalMinResonance: number;
  globalMaxResonance: number;
  modeThresholds?: readonly number[];
  speedMode: 'fast' | 'normal';
  runtimeProfile?: 'miniapp' | 'web';
  isProbe?: boolean;
  onProgress?: (percent: number) => void;
}

interface ChipCandidate {
  chips: number;
  mult: number;
  extraLegends: number;
  resonance: number;
  rung: number;
  target: number;
  targetRich: number;
}

const SMALL_PRIMES = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
  59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113,
  127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181,
];

const STAGE1_LRU_CAP = 8;
const stage1LruCache = new Map<string, Stage1FrontierPlan[]>();

export function clearStage1Cache(): void {
  stage1LruCache.clear();
}

function floorTargetIndex(table: readonly number[], value: number): number {
  const v = value + 0.5;
  let lo = 0;
  let hi = table.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (table[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function buildLadder(
  globalMin: number,
  globalMax: number,
  modeThresholds?: readonly number[],
): number[] {
  const set = new Set<number>(RESONANCE_TARGETS_RICH);
  for (const e of Object.values(RESONANCE_OVERLOAD_ENERGY)) set.add(e);
  set.add(Math.max(0, Math.floor(globalMin)));
  set.add(Math.max(0, Math.floor(globalMax)));
  if (modeThresholds) {
    for (const t of modeThresholds) {
      if (Number.isFinite(t) && t >= 0) set.add(Math.floor(t));
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * 窗口化狗粮 3 槽划分：按 lookupDepth 限制头部窗口，并对叶子按降序基础分向量 sums.join(',') 去重
 */
function enumerateUniqueBaseVectors(
  parts: readonly TechSlotRarity[],
  robotCount: number,
  lookupDepth: number,
): Array<{ sums: number[]; groups: [TechSlotRarity, TechSlotRarity, TechSlotRarity][] }> {
  const rleTiers: TechSlotRarity[] = [];
  const rleCounts: number[] = [];
  for (const p of parts) {
    const lastIdx = rleTiers.length - 1;
    if (lastIdx >= 0 && rleTiers[lastIdx] === p) {
      rleCounts[lastIdx]++;
    } else {
      rleTiers.push(p);
      rleCounts.push(1);
    }
  }

  const counts = rleCounts.slice();
  const s = rleTiers.length;
  const chosenGroups: [TechSlotRarity, TechSlotRarity, TechSlotRarity][] = new Array(robotCount);
  const chosenSums: number[] = new Array(robotCount);
  const seen = new Set<string>();
  const out: Array<{ sums: number[]; groups: [TechSlotRarity, TechSlotRarity, TechSlotRarity][] }> = [];

  function dfs(robotIdx: number): void {
    if (robotIdx === robotCount) {
      const order = Array.from({ length: robotCount }, (_, i) => i).sort(
        (a, b) => chosenSums[b] - chosenSums[a],
      );
      const sortedSums = order.map((i) => chosenSums[i]);
      const key = sortedSums.join(',');
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        sums: sortedSums,
        groups: order.map((i) => chosenGroups[i]),
      });
      return;
    }

    // 计算当前剩余库存的头部窗口宽度（对齐 mod 233300）
    let idx = 0;
    let total = 0;
    while (idx < s && total < 3) {
      if (counts[idx] > 0) total += counts[idx];
      idx++;
    }
    if (lookupDepth > 0) {
      let extra = lookupDepth - (total > 3 ? 1 : 0);
      while (idx < s && extra > 0) {
        if (counts[idx] > 0) extra--;
        idx++;
      }
    }
    const win = Math.min(s, idx);

    for (let a = 0; a < win; a++) {
      if (counts[a] <= 0) continue;
      counts[a]--;
      for (let b = a; b < win; b++) {
        if (counts[b] <= 0) continue;
        counts[b]--;
        for (let c = b; c < win; c++) {
          if (counts[c] <= 0) continue;
          counts[c]--;
          const ta = rleTiers[a];
          const tb = rleTiers[b];
          const tc = rleTiers[c];
          chosenGroups[robotIdx] = [ta, tb, tc];
          chosenSums[robotIdx] = RESONANCE_COST[ta] + RESONANCE_COST[tb] + RESONANCE_COST[tc];
          dfs(robotIdx + 1);
          counts[c]++;
        }
        counts[b]++;
      }
      counts[a]++;
    }
  }

  dfs(0);
  return out;
}

function dominatesOrEquals(
  a: Stage1FrontierPlan,
  b: Stage1FrontierPlan,
  useRich: boolean,
): boolean {
  if (a.chipRemainder < b.chipRemainder || a.legendRemainder < b.legendRemainder) {
    return false;
  }
  const ta = useRich ? a.targetsRich : a.targets;
  const tb = useRich ? b.targetsRich : b.targets;
  for (let i = 0; i < ta.length; i++) {
    if (ta[i] < tb[i]) return false;
  }
  return true;
}

function* paretoFilterGenerator(
  plans: Stage1FrontierPlan[],
  useRich: boolean,
): Generator<void, Stage1FrontierPlan[], void> {
  // 按 chipRemainder 降序、legendRemainder 降序、目标字典序降序排列：
  // 排在后面的 cand 永远不可能严格支配排在前面的 frontier[i]，只需单向检查并去重即可
  plans.sort((a, b) => {
    if (b.chipRemainder !== a.chipRemainder) return b.chipRemainder - a.chipRemainder;
    if (b.legendRemainder !== a.legendRemainder) return b.legendRemainder - a.legendRemainder;
    const ta = useRich ? a.targetsRich : a.targets;
    const tb = useRich ? b.targetsRich : b.targets;
    for (let i = 0; i < ta.length; i++) {
      if (tb[i] !== ta[i]) return tb[i] - ta[i];
    }
    return 0;
  });

  const frontier: Stage1FrontierPlan[] = [];
  let checks = 0;
  for (let p = 0; p < plans.length; p++) {
    const cand = plans[p];
    let dominated = false;
    for (let i = 0; i < frontier.length; i++) {
      checks++;
      if ((checks & 4095) === 0) yield;
      if (dominatesOrEquals(frontier[i], cand, useRich)) {
        dominated = true;
        break;
      }
    }
    if (!dominated) {
      frontier.push(cand);
    }
  }
  return frontier;
}

function stratifiedTruncate(plans: Stage1FrontierPlan[], maxPlans: number): Stage1FrontierPlan[] {
  if (plans.length <= maxPlans) return plans;
  const buckets = new Map<number, Stage1FrontierPlan[]>();
  for (const p of plans) {
    const arr = buckets.get(p.chipRemainder);
    if (arr) arr.push(p);
    else buckets.set(p.chipRemainder, [p]);
  }
  const keys = Array.from(buckets.keys()).sort((a, b) => b - a);
  const out: Stage1FrontierPlan[] = [];
  let idx = 0;
  while (out.length < maxPlans) {
    let added = false;
    for (const k of keys) {
      const arr = buckets.get(k)!;
      if (idx < arr.length) {
        out.push(arr[idx]);
        added = true;
        if (out.length >= maxPlans) break;
      }
    }
    if (!added) break;
    idx++;
  }
  return out;
}

/**
 * Stage 1 匿名谐振分配 Generator：窗口化 3 槽划分 + 5 重剪枝芯片倍率 DFS + 在线 Pareto 前沿
 * 每处理 1 个基础分向量或每 4096 个 DFS 节点 yield 一次，保证 12ms 时间片内及时让出主线程
 */
export function* runStage1ResonanceGenerator(
  input: Stage1ResonanceInput,
): Generator<void, Stage1FrontierPlan[], void> {
  const {
    robotCount,
    parts,
    chips,
    extraLegends,
    minOverloadReserve,
    maxOverloadReserve,
    globalMinResonance,
    globalMaxResonance,
    modeThresholds,
    speedMode,
    runtimeProfile = 'miniapp',
    isProbe = false,
    onProgress,
  } = input;

  if (robotCount <= 0 || chips < 0 || globalMinResonance > globalMaxResonance) {
    onProgress?.(100);
    return [];
  }

  const cacheKey = JSON.stringify([
    robotCount,
    parts,
    chips,
    extraLegends,
    minOverloadReserve,
    maxOverloadReserve,
    globalMinResonance,
    globalMaxResonance,
    modeThresholds ?? [],
    speedMode,
    runtimeProfile,
  ]);
  const cached = stage1LruCache.get(cacheKey);
  if (cached) {
    stage1LruCache.delete(cacheKey);
    stage1LruCache.set(cacheKey, cached);
    onProgress?.(100);
    return cached;
  }

  const maxNodes =
    runtimeProfile === 'web'
      ? 40_000_000
      : isProbe
        ? 300_000
        : speedMode === 'fast'
          ? 1_200_000
          : 4_000_000;
  const maxFrontierPlans =
    runtimeProfile === 'web' ? 4_000 : isProbe ? 64 : speedMode === 'fast' ? 180 : 1_000;
  const lookupDepth = speedMode === 'fast' ? 1 : 2;

  const baseVectors = enumerateUniqueBaseVectors(parts, robotCount, lookupDepth);
  if (baseVectors.length === 0) {
    onProgress?.(100);
    return [];
  }

  const ladder = buildLadder(globalMinResonance, globalMaxResonance, modeThresholds);
  const usePrimeHash =
    ladder.length <= SMALL_PRIMES.length &&
    Math.pow(SMALL_PRIMES[ladder.length - 1], robotCount) <= Number.MAX_SAFE_INTEGER;

  // 单机器人候选缓存 g(baseSum)
  const candCache = new Map<number, ChipCandidate[]>();
  const getCandidates = (baseSum: number): ChipCandidate[] => {
    const hit = candCache.get(baseSum);
    if (hit) return hit;

    const byRung = new Map<number, ChipCandidate>();
    for (const step of RESONANCE_CHIP_STEPS_TWIN) {
      if (step.chips > chips) break;
      if (step.extraLegends > extraLegends) continue;
      const res = Math.round(baseSum * step.mult);
      if (res < globalMinResonance - 0.5 || res > globalMaxResonance + 0.5) continue;
      const rung = floorTargetIndex(ladder, res);
      const prev = byRung.get(rung);
      if (
        !prev ||
        step.chips < prev.chips ||
        (step.chips === prev.chips && step.extraLegends < prev.extraLegends)
      ) {
        byRung.set(rung, {
          chips: step.chips,
          mult: step.mult,
          extraLegends: step.extraLegends,
          resonance: res,
          rung,
          target: floorTargetIndex(RESONANCE_TARGETS, res),
          targetRich: floorTargetIndex(RESONANCE_TARGETS_RICH, res),
        });
      }
    }
    const list = Array.from(byRung.values()).sort(
      (a, b) => a.chips - b.chips || a.extraLegends - b.extraLegends,
    );
    candCache.set(baseSum, list);
    return list;
  };

  // 全局质数乘积多重集去重表（保留最大 chipRemainder，平局保最大 legendRemainder）
  const bestByHash = new Map<number, Stage1FrontierPlan>();
  const collected: Stage1FrontierPlan[] = [];
  let nodesVisited = 0;

  for (let vIdx = 0; vIdx < baseVectors.length; vIdx++) {
    if (nodesVisited >= maxNodes) break;
    const { sums, groups } = baseVectors[vIdx];
    const candsPerRobot = sums.map(getCandidates);
    if (candsPerRobot.some((arr) => arr.length === 0)) {
      yield;
      continue;
    }

    // 预计算后缀界：最少芯片 L、最少红配 b、最多可花芯片 P
    const minChipSuffix = new Int32Array(robotCount + 1);
    const minLegSuffix = new Int32Array(robotCount + 1);
    const maxChipSuffix = new Int32Array(robotCount + 1);
    for (let i = robotCount - 1; i >= 0; i--) {
      const arr = candsPerRobot[i];
      let minC = Infinity;
      let maxC = 0;
      let minL = Infinity;
      for (const c of arr) {
        if (c.chips < minC) minC = c.chips;
        if (c.chips > maxC) maxC = c.chips;
        if (c.extraLegends < minL) minL = c.extraLegends;
      }
      minChipSuffix[i] = minChipSuffix[i + 1] + minC;
      minLegSuffix[i] = minLegSuffix[i + 1] + minL;
      maxChipSuffix[i] = maxChipSuffix[i + 1] + maxC;
    }

    const picked: ChipCandidate[] = new Array(robotCount);
    const orderBuf: number[] = Array.from({ length: robotCount }, (_, i) => i);

    function* dfs(
      idx: number,
      remChips: number,
      remLegends: number,
      prevChoiceIdx: number,
      hash: number,
    ): Generator<void, void, unknown> {
      if (nodesVisited >= maxNodes) return;
      nodesVisited++;
      if ((nodesVisited & 2047) === 0) {
        if ((nodesVisited & 16383) === 0) {
          const vPct = ((vIdx + 1) / baseVectors.length) * 95;
          const nPct = (nodesVisited / maxNodes) * 95;
          onProgress?.(Math.min(95, Math.round(Math.max(vPct, nPct))));
        }
        yield;
      }

      if (idx === robotCount) {
        if (remChips < minOverloadReserve || remChips > maxOverloadReserve) return;
        if (usePrimeHash) {
          const prev = bestByHash.get(hash);
          if (
            prev &&
            (remChips < prev.chipRemainder ||
              (remChips === prev.chipRemainder && remLegends <= prev.legendRemainder))
          ) {
            return;
          }
        }
        // 原地插入排序 orderBuf（robotCount <= 6，无闭包数组分配）
        for (let i = 0; i < robotCount; i++) orderBuf[i] = i;
        for (let i = 1; i < robotCount; i++) {
          const key = orderBuf[i];
          const kRes = picked[key].resonance;
          const kChips = picked[key].chips;
          let j = i - 1;
          while (j >= 0) {
            const oj = orderBuf[j];
            const jRes = picked[oj].resonance;
            if (jRes > kRes || (jRes === kRes && picked[oj].chips >= kChips)) break;
            orderBuf[j + 1] = oj;
            j--;
          }
          orderBuf[j + 1] = key;
        }
        const plan: Stage1FrontierPlan = {
          groups: orderBuf.map((i) => groups[i]),
          chips: orderBuf.map((i) => picked[i].chips),
          resonances: orderBuf.map((i) => picked[i].resonance),
          targets: orderBuf.map((i) => picked[i].target),
          targetsRich: orderBuf.map((i) => picked[i].targetRich),
          chipRemainder: remChips,
          legendRemainder: remLegends,
        };
        if (usePrimeHash) {
          bestByHash.set(hash, plan);
        } else {
          collected.push(plan);
        }
        return;
      }

      // 剪枝 1：剩余芯片上限剪枝
      if (remChips - maxChipSuffix[idx] > maxOverloadReserve) return;

      const arr = candsPerRobot[idx];
      // 剪枝 4：同基础分对称破缺
      const start = idx > 0 && sums[idx] === sums[idx - 1] ? prevChoiceIdx : 0;

      for (let ci = start; ci < arr.length; ci++) {
        const cand = arr[ci];
        // 剪枝 2：剩余芯片下限截断（候选按 chips 升序）
        if (remChips - cand.chips < minOverloadReserve + minChipSuffix[idx + 1]) break;
        // 剪枝 3：红配下界剪枝
        if (remLegends - cand.extraLegends < minLegSuffix[idx + 1]) continue;
        picked[idx] = cand;
        const nextHash = usePrimeHash ? hash * SMALL_PRIMES[cand.rung] : 1;
        yield* dfs(
          idx + 1,
          remChips - cand.chips,
          remLegends - cand.extraLegends,
          ci,
          nextHash,
        );
      }
    }

    yield* dfs(0, chips, extraLegends, 0, 1);
    onProgress?.(Math.min(95, Math.round(((vIdx + 1) / baseVectors.length) * 95)));
    yield;
  }

  let rawPlans = usePrimeHash ? Array.from(bestByHash.values()) : collected;
  // 小程序高芯片/多技能场景下 rawPlans 可能达到数万条，先按 chipRemainder 分层预截断再做 Pareto，避免 O(N*F) 卡顿
  const preParetoCap = runtimeProfile === 'web' ? 40_000 : Math.max(2_400, maxFrontierPlans * 12);
  if (rawPlans.length > preParetoCap) {
    rawPlans.sort((a, b) => {
      for (let i = 0; i < a.targetsRich.length; i++) {
        if (b.targetsRich[i] !== a.targetsRich[i]) return b.targetsRich[i] - a.targetsRich[i];
      }
      if (b.chipRemainder !== a.chipRemainder) return b.chipRemainder - a.chipRemainder;
      return b.legendRemainder - a.legendRemainder;
    });
    rawPlans = stratifiedTruncate(rawPlans, preParetoCap);
  }
  yield;

  let frontier: Stage1FrontierPlan[];
  if (modeThresholds && modeThresholds.length > 0) {
    // 高级模式按 modeThresholds 档位签名分桶独立 Pareto 过滤，防止高能量方案误剪受 maxResonance 限制的合法方案
    const buckets = new Map<string, Stage1FrontierPlan[]>();
    for (const plan of rawPlans) {
      const sig = plan.resonances
        .map((r) => floorTargetIndex(modeThresholds, r))
        .join(',');
      const arr = buckets.get(sig);
      if (arr) arr.push(plan);
      else buckets.set(sig, [plan]);
    }
    frontier = [];
    for (const arr of buckets.values()) {
      let sub = yield* paretoFilterGenerator(arr, true);
      if (sub.length > maxFrontierPlans) sub = yield* paretoFilterGenerator(sub, false);
      frontier.push(...sub);
    }
  } else {
    frontier = yield* paretoFilterGenerator(rawPlans, true);
    if (frontier.length > maxFrontierPlans) {
      frontier = yield* paretoFilterGenerator(frontier, false);
    }
  }
  frontier = stratifiedTruncate(frontier, maxFrontierPlans);

  // 最终按 targetRich 字典序 DESC + chipRemainder DESC 排序
  frontier.sort((a, b) => {
    for (let i = 0; i < a.targetsRich.length; i++) {
      if (b.targetsRich[i] !== a.targetsRich[i]) return b.targetsRich[i] - a.targetsRich[i];
    }
    return b.chipRemainder - a.chipRemainder;
  });

  if (stage1LruCache.size >= STAGE1_LRU_CAP) {
    const oldest = stage1LruCache.keys().next().value;
    if (oldest !== undefined) stage1LruCache.delete(oldest);
  }
  stage1LruCache.set(cacheKey, frontier);
  onProgress?.(100);
  return frontier;
}

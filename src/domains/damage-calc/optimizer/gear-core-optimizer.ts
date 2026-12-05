/**
 * 《弹壳特攻队》装备核心优化器 - 6部位精确分支定界 DFS + 末尾打包支配剪枝求解器
 * 1:1 复刻 sio-tools.exp0.dev mod 692667 (items optimizer worker)
 *
 * 相比原近似 Beam-DP：
 * - 100% 精确全局最优解（绝不漏解，包含 X=5 与冰霜战靴神炼、双绝枪 CFP 联动、动态异常分配）
 * - 4 重无损精确剪枝：核心上下界 O(1) 查表 + 神炼核心跳过表 + 末尾 2 槽位打包位运算支配剪枝 + 奇数混沌剪枝
 * - 支持同步与 12ms 异步分片生成器（小程序单线程不卡顿、可随时取消、实时进度回调）
 */

import {
  GEAR_SLOT_LABELS_ZH,
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  calcSlotCoreCost,
  type GearSlotType,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  DEFAULT_COMBAT_CONTEXT,
  createFastEvalWorkspace,
  evaluateBufferExact,
  evaluateLoadout,
  type CombatContext,
  type EvaluationBreakdown,
  type GearSlotState,
  type LoadoutMap,
} from '../engine/multiplier';
import {
  addPackedStats,
  packStatMap,
  subPackedStats,
  sumThresholdStats,
  type PackedStatPairs,
} from '../engine/stat-vector';
import { resolveCombatRuntime } from '../engine/subsystems';
import {
  buildAllSlotCandidates,
  type CompiledSlotCandidate,
  type ItemOptimizeMap,
  type ResourceBudget,
  type SlotRuleMap,
} from './candidate-builder';
import { nowMs } from '../utils/now';

export interface SlotDiffItem {
  slot: GearSlotType;
  slotLabelZh: string;
  fromGearId: WhitelistedGearId;
  toGearId: WhitelistedGearId;
  gearChanged: boolean;
  fromState: GearSlotState;
  toState: GearSlotState;
  deltaRelicCores: number;
  deltaTransmuteCores: number;
  changed: boolean;
  summaryZh: string;
}

export interface OptimizedBuildResult {
  rank: number;
  loadout: LoadoutMap;
  multiplier: number;
  /** 相比玩家当前配装的综合提升百分比 (例如 +18.45%) */
  gainPercent: number;
  totalChaosStars: number;
  usedCores: {
    relicCores: number;
    transmuteCores: number;
    eCores: number;
    vCores: number;
    cCores: number;
  };
  remainingCores: {
    relicCores: number;
    transmuteCores: number;
  };
  diffs: SlotDiffItem[];
  breakdown: EvaluationBreakdown;
}

export interface CoreCurvePoint {
  relicCores: number;
  multiplier: number;
  gainFromBasePercent: number;
  stepGainPercent: number;
  totalChaosStars: number;
  highlightNoteZh?: string;
  loadoutSummary: Record<GearSlotType, string>;
}

export interface OptimizeRequest {
  currentLoadout: LoadoutMap;
  budget: ResourceBudget;
  context?: CombatContext;
  slotRules?: SlotRuleMap;
  itemEntries?: ItemOptimizeMap;
  topN?: number;
  generateCurve?: boolean;
  curveMaxCores?: number;
  onProgress?: (percent: number) => void;
}

export interface OptimizeResponse {
  baseline: EvaluationBreakdown;
  topBuilds: OptimizedBuildResult[];
  curve: CoreCurvePoint[];
  stats: {
    evaluatedStates: number;
    elapsedMs: number;
    mode: 'local';
  };
}

export interface AsyncOptimizeOptions {
  /** 每次让出事件循环前的时间片上限（毫秒，默认 12ms） */
  chunkMs?: number;
  /** 返回 true 时立即中止搜索并返回 null */
  isCancelled?: () => boolean;
  /** 返回 true 时暂停搜索（保留 DFS 进度），恢复为 false 后从断点继续 */
  isPaused?: () => boolean;
}

class TopKMinHeap<T> {
  private data: T[] = [];
  constructor(
    private readonly maxSize: number,
    private readonly cmp: (a: T, b: T) => number
  ) {}

  size(): number {
    return this.data.length;
  }

  peek(): T | undefined {
    return this.data[0];
  }

  tryPush(item: T): void {
    if (this.data.length < this.maxSize) {
      this.data.push(item);
      this.bubbleUp(this.data.length - 1);
    } else if (this.cmp(item, this.data[0]) > 0) {
      this.data[0] = item;
      this.bubbleDown(0);
    }
  }

  toSortedDescending(): T[] {
    return [...this.data].sort((a, b) => this.cmp(b, a));
  }

  private bubbleUp(idx: number): void {
    const d = this.data;
    while (idx > 0) {
      const parent = (idx - 1) >>> 1;
      if (this.cmp(d[idx], d[parent]) >= 0) break;
      const tmp = d[idx];
      d[idx] = d[parent];
      d[parent] = tmp;
      idx = parent;
    }
  }

  private bubbleDown(idx: number): void {
    const d = this.data;
    const len = d.length;
    while (true) {
      const left = 2 * idx + 1;
      const right = left + 1;
      let smallest = idx;
      if (left < len && this.cmp(d[left], d[smallest]) < 0) smallest = left;
      if (right < len && this.cmp(d[right], d[smallest]) < 0) smallest = right;
      if (smallest === idx) break;
      const tmp = d[idx];
      d[idx] = d[smallest];
      d[smallest] = tmp;
      idx = smallest;
    }
  }
}

/**
 * 预编译双绝枪 CFP 混沌总星数 (0~60星) 的静态紧凑属性向量表
 */
const PRECOMPILED_CFP_PACKED: PackedStatPairs[] = (() => {
  const twinCfp = WHITELISTED_GEARS['Twin Lance'].af.cfp;
  const arr: PackedStatPairs[] = [];
  for (let stars = 0; stars <= 60; stars++) {
    const statMap = sumThresholdStats(twinCfp, stars);
    arr.push(packStatMap(statMap));
  }
  return arr;
})();

function formatStateShort(s: GearSlotState): string {
  const gear = WHITELISTED_GEARS[s.gearId];
  if (!gear) return '';
  if (gear.rarity === 'S') {
    return s.stashChaos && s.c > 0
      ? `${gear.shortNameZh} AF${s.baseAf} (背C${s.c})`
      : `${gear.shortNameZh} AF${s.baseAf}`;
  }
  const parts = [`E${s.e}V${s.v}`];
  if (s.c > 0) parts.push(`C${s.c}`);
  if (s.x > 0 && s.e + s.v >= 8) parts.push(`X${s.x}`);
  return `${gear.shortNameZh} ${parts.join(' ')}`;
}

function buildSlotDiffs(currentLoadout: LoadoutMap, targetLoadout: LoadoutMap): SlotDiffItem[] {
  return GEAR_SLOT_ORDER.map((slot) => {
    const fromState = currentLoadout[slot];
    const toState = targetLoadout[slot];
    const gearChanged = fromState.gearId !== toState.gearId;
    const fromCost = calcSlotCoreCost(fromState);
    const toCost = calcSlotCoreCost(toState);

    const changed =
      gearChanged ||
      fromState.e !== toState.e ||
      fromState.v !== toState.v ||
      fromState.c !== toState.c ||
      fromState.x !== toState.x ||
      fromState.baseAf !== toState.baseAf ||
      Boolean(fromState.stashChaos) !== Boolean(toState.stashChaos);

    const summaryZh = changed
      ? `${formatStateShort(fromState)} ➔ ${formatStateShort(toState)}`
      : `${formatStateShort(toState)} (保持不变)`;

    return {
      slot,
      slotLabelZh: GEAR_SLOT_LABELS_ZH[slot],
      fromGearId: fromState.gearId,
      toGearId: toState.gearId,
      gearChanged,
      fromState,
      toState,
      deltaRelicCores: toCost.cores - fromCost.cores,
      deltaTransmuteCores: toCost.transmuteCores - fromCost.transmuteCores,
      changed,
      summaryZh,
    };
  });
}

interface DominanceBucket {
  buf: Int32Array;
  size: number;
}

/**
 * 内部生成器：1:1 复刻 sio-tools mod 692667 精确分支定界 DFS 求解器
 * - `syncMode = true` 时直接走零生成器开销的纯同步 `dfsSync`
 * - `syncMode = false` 时仅在外层深度（yieldDepth）周期性 yield，内层 100% 纯同步执行，兼顾极速与单线程小程序响应性
 */
function* optimizeGearCoreGenerator(
  req: OptimizeRequest,
  syncMode: boolean
): Generator<void, OptimizeResponse, void> {
  const startTime = nowMs();
  const ctx = req.context ?? DEFAULT_COMBAT_CONTEXT;
  const rt = resolveCombatRuntime(ctx);
  const topN = req.topN ?? 5;

  const rawRelicBudget = Math.max(0, Math.floor(req.budget.relicCores));
  const rawTransmuteBudget = Math.max(0, Math.floor(req.budget.transmuteCores));
  const minRelicCores = Math.max(0, Math.floor(req.budget.minRelicCores ?? 0));
  const minTransmuteCores = Math.max(0, Math.floor(req.budget.minTransmuteCores ?? 0));
  const limitE = req.budget.eCores > 0 ? Math.floor(req.budget.eCores) : 1e9;
  const limitV = req.budget.vCores > 0 ? Math.floor(req.budget.vCores) : 1e9;
  const limitC = req.budget.cCores > 0 ? Math.floor(req.budget.cCores) : 1e9;
  const maxTotalCores =
    req.budget.maxTotalCores && req.budget.maxTotalCores > 0
      ? Math.floor(req.budget.maxTotalCores)
      : 1e9;
  const noTotalCap = maxTotalCores >= 1e9;

  const baseline = evaluateLoadout(req.currentLoadout, ctx);
  const slotCount = GEAR_SLOT_ORDER.length;

  const maxCurveCores = req.generateCurve
    ? Math.min(
        180,
        Math.max(rawRelicBudget, req.curveMaxCores ?? Math.min(rawRelicBudget + 20, 80))
      )
    : rawRelicBudget;

  const searchBudget: ResourceBudget = {
    minRelicCores,
    relicCores: Math.min(maxCurveCores, 600),
    minTransmuteCores,
    transmuteCores: Math.min(rawTransmuteBudget, 400),
    eCores: limitE,
    vCores: limitV,
    cCores: limitC,
    maxTotalCores,
    exchangeMode: req.budget.exchangeMode ?? 'none',
  };

  // 1. 生成 6 部位候选列表（先按 GEAR_SLOT_ORDER）
  const canonicalCandidates = buildAllSlotCandidates(
    req.currentLoadout,
    searchBudget,
    ctx,
    req.slotRules,
    req.itemEntries,
    rt
  );

  if (canonicalCandidates.some((cands) => cands.length === 0)) {
    return {
      baseline,
      topBuilds: [],
      curve: [],
      stats: { evaluatedStates: 0, elapsedMs: nowMs() - startTime, mode: 'local' },
    };
  }

  // 2. 按候选数升序排列搜索槽位（1:1 对齐 sio-tools mod 619194 L541，极大压缩搜索树前几层分支数）
  const searchOrder = Array.from({ length: slotCount }, (_, i) => i).sort(
    (a, b) => canonicalCandidates[a].length - canonicalCandidates[b].length
  );
  const TAIL_SKIP_START = slotCount - Math.min(2, slotCount);
  // 末尾 2 槽位按 (cores ASC, transmuteCores ASC) 排布，使倒序 DFS 先访问高 X，触发 domMap 对低 X 的无损支配剪枝
  const slotCands: CompiledSlotCandidate[][] = [];
  const searchToCanonIdx: Int32Array[] = [];
  for (let s = 0; s < slotCount; s++) {
    const origCands = canonicalCandidates[searchOrder[s]];
    if (s >= TAIL_SKIP_START) {
      const order = Array.from({ length: origCands.length }, (_, idx) => idx).sort((a, b) => {
        const ca = origCands[a];
        const cb = origCands[b];
        if (ca.cores !== cb.cores) return ca.cores - cb.cores;
        return ca.transmuteCores - cb.transmuteCores;
      });
      slotCands.push(order.map((idx) => origCands[idx]));
      searchToCanonIdx.push(Int32Array.from(order));
    } else {
      slotCands.push(origCands);
      searchToCanonIdx.push(Int32Array.from({ length: origCands.length }, (_, idx) => idx));
    }
  }
  const bootsSearchPos = searchOrder.indexOf(5); // Boots 在 GEAR_SLOT_ORDER 下标为 5

  // 收束搜索预算上限至实际最大可达核心数，避免极大预算（如 99999999）导致查表数组 OOM
  const maxAchievableCores = slotCands.reduce(
    (sum, cands) => sum + (cands[cands.length - 1]?.cores ?? 0),
    0
  );
  const maxAchievableTransmute = slotCands.reduce((sum, cands) => {
    let m = 0;
    for (let i = 0; i < cands.length; i++) {
      if (cands[i].transmuteCores > m) m = cands[i].transmuteCores;
    }
    return sum + m;
  }, 0);

  const targetRelicCores = Math.min(rawRelicBudget, maxAchievableCores);
  const effectiveSearchMaxCores = Math.min(maxCurveCores, maxAchievableCores);
  const targetTransmuteCores = Math.min(rawTransmuteBudget, maxAchievableTransmute);
  const effectiveMaxTotal = Math.min(maxTotalCores, effectiveSearchMaxCores + targetTransmuteCores);

  // 3. 预构建 4 重剪枝辅助数组 (1:1 复刻 sio-tools mod 692667 L312-431 & L553-579 & L728-749)
  const lengths = slotCands.map((c) => c.length);
  const coresArr = slotCands.map((c) => c.map((x) => x.cores));
  const eCoresArr = slotCands.map((c) => c.map((x) => x.eCores));
  const vCoresArr = slotCands.map((c) => c.map((x) => x.vCores));
  const cCoresArr = slotCands.map((c) => c.map((x) => x.cCores));
  const tCoresArr = slotCands.map((c) => c.map((x) => x.transmuteCores));
  const oddDeltaArr = slotCands.map((c) => c.map((x) => x.oddChaosDelta));

  // sameCoreZeroT[s][i]: 在同 cores 组内指向 transmuteCores === 0 的最小下标，用于神炼超限时 O(1) 跳过整段
  const sameCoreZeroT: Int32Array[] = slotCands.map((_, s) => {
    const tArr = tCoresArr[s];
    const cArr = coresArr[s];
    const out = new Int32Array(tArr.length);
    let lastZeroIdx = -1;
    let lastZeroCore = -1;
    for (let i = 0; i < tArr.length; i++) {
      if (tArr[i] === 0) {
        lastZeroIdx = i;
        lastZeroCore = cArr[i];
      }
      out[i] = lastZeroIdx >= 0 && lastZeroCore === cArr[i] ? lastZeroIdx : i;
    }
    return out;
  });

  // 后缀最大神器核心、最大神炼核心与最大材料核心
  const suffixMaxCores = new Int32Array(slotCount + 1);
  const suffixMaxTransmute = new Int32Array(slotCount + 1);
  const suffixMaxE = new Int32Array(slotCount + 1);
  const suffixMaxV = new Int32Array(slotCount + 1);
  const suffixMaxC = new Int32Array(slotCount + 1);
  for (let s = slotCount - 1; s >= 0; s--) {
    let mc = 0;
    let mt = 0;
    let me = 0;
    let mv = 0;
    let mch = 0;
    for (let i = 0; i < lengths[s]; i++) {
      if (coresArr[s][i] > mc) mc = coresArr[s][i];
      if (tCoresArr[s][i] > mt) mt = tCoresArr[s][i];
      if (eCoresArr[s][i] > me) me = eCoresArr[s][i];
      if (vCoresArr[s][i] > mv) mv = vCoresArr[s][i];
      if (cCoresArr[s][i] > mch) mch = cCoresArr[s][i];
    }
    suffixMaxCores[s] = suffixMaxCores[s + 1] + mc;
    suffixMaxTransmute[s] = suffixMaxTransmute[s + 1] + mt;
    suffixMaxE[s] = suffixMaxE[s + 1] + me;
    suffixMaxV[s] = suffixMaxV[s + 1] + mv;
    suffixMaxC[s] = suffixMaxC[s + 1] + mch;
  }
  const hasLimitE = limitE < suffixMaxE[0];
  const hasLimitV = limitV < suffixMaxV[0];
  const hasLimitC = limitC < suffixMaxC[0];
  const hasMatLimit = hasLimitE || hasLimitV || hasLimitC;

  // O(1) 核心上界查表 coresLookup[s][rem] = 最大下标 i 满足 coresArr[s][i] <= rem
  const coresLookup: Int32Array[] = slotCands.map((_, s) => {
    const cArr = coresArr[s];
    const maxC = cArr[cArr.length - 1] ?? 0;
    const table = new Int32Array(maxC);
    let ptr = 0;
    for (let r = 0; r < maxC; r++) {
      while (ptr < cArr.length && cArr[ptr] <= r) ptr++;
      table[r] = ptr - 1;
    }
    return table;
  });

  // nextDominated[s][i]: 同槽位内比 i 严格更优（同装备、非奇数增量、e/v/c 材料全 >=、x >= 且神炼消耗 <=）的最小下标 u > i
  const nextDominated: Int32Array[] = slotCands.map((cands, s) => {
    const len = lengths[s];
    const dom = new Int32Array(len).fill(-1);
    const strictT = s === bootsSearchPos || minTransmuteCores !== 0;
    for (let i = 0; i < len; i++) {
      for (let u = i + 1; u < len; u++) {
        if (
          cands[u].gearIndex === cands[i].gearIndex &&
          oddDeltaArr[s][u] === 0 &&
          eCoresArr[s][u] >= eCoresArr[s][i] &&
          vCoresArr[s][u] >= vCoresArr[s][i] &&
          cCoresArr[s][u] >= cCoresArr[s][i] &&
          cands[u].state.x >= cands[i].state.x &&
          tCoresArr[s][u] <= tCoresArr[s][i] &&
          (!strictT || tCoresArr[s][u] === tCoresArr[s][i])
        ) {
          dom[i] = u;
          break;
        }
      }
    }
    return dom;
  });

  // nextSlackDominated[s][i]: 当剩余神器+神炼预算足够让后续全部槽位满配时，任意严格更优的候选 u（含更高 X）均可无损剪掉 i
  const nextSlackDominated: Int32Array[] = slotCands.map((cands, s) => {
    const len = lengths[s];
    const dom = new Int32Array(len).fill(-1);
    for (let i = 0; i < len; i++) {
      const ci = cands[i];
      for (let u = len - 1; u >= 0; u--) {
        if (u === i) continue;
        const cu = cands[u];
        if (
          cu.gearIndex === ci.gearIndex &&
          oddDeltaArr[s][u] === 0 &&
          cu.state.e >= ci.state.e &&
          cu.state.v >= ci.state.v &&
          cu.state.c >= ci.state.c &&
          cu.state.x >= ci.state.x &&
          cu.state.baseAf >= ci.state.baseAf &&
          (cu.state.e > ci.state.e ||
            cu.state.v > ci.state.v ||
            cu.state.c > ci.state.c ||
            cu.state.x > ci.state.x ||
            cu.state.baseAf > ci.state.baseAf)
        ) {
          dom[i] = u;
          break;
        }
      }
    }
    return dom;
  });

  // 末尾 2 槽位的神炼核心合法跳过表 transmuteSkipTable[s][usedT][i]（对任意 tArr 排列均 100% 精确）
  const transmuteSkipTable: Array<Int32Array[] | undefined> = new Array(slotCount);
  for (let s = TAIL_SKIP_START; s < slotCount; s++) {
    const tArr = tCoresArr[s];
    const remMaxT = suffixMaxTransmute[s + 1];
    const maxUsedBefore = Math.min(targetTransmuteCores, suffixMaxTransmute[0] - suffixMaxTransmute[s]);
    const table: Int32Array[] = [];
    for (let usedT = 0; usedT <= maxUsedBefore; usedT++) {
      const row = new Int32Array(tArr.length);
      let lastOk = -1;
      for (let i = 0; i < tArr.length; i++) {
        const nextT = usedT + tArr[i];
        const maxReachT = nextT + remMaxT;
        if (nextT <= targetTransmuteCores && (maxReachT === 0 || maxReachT >= minTransmuteCores)) {
          lastOk = i;
        }
        row[i] = lastOk;
      }
      table.push(row);
    }
    transmuteSkipTable[s] = table;
  }

  // 4. 末尾 2 槽位打包位运算支配剪枝数据结构 (1:1 复刻 sio-tools DOMINANCE_TAIL = 2 & mod 287644 curvePrunes)
  let curvePrunes = 0;
  if (req.generateCurve) {
    let counts = new Map<number, number>([[0, 1]]);
    let totalWithinCap = 0;
    let exceeded = false;
    for (let s = 0; s < slotCount; s++) {
      const slotMap = new Map<number, number>();
      for (let i = 0; i < lengths[s]; i++) {
        const c = coresArr[s][i];
        if (c <= effectiveSearchMaxCores) {
          slotMap.set(c, (slotMap.get(c) ?? 0) + 1);
        }
      }
      const next = new Map<number, number>();
      for (const [sumC, cntA] of counts) {
        for (const [c, cntB] of slotMap) {
          const sum = sumC + c;
          if (sum > effectiveSearchMaxCores) continue;
          const prod = cntA * cntB;
          totalWithinCap += prod;
          if (totalWithinCap > 250_000) {
            exceeded = true;
            break;
          }
          next.set(sum, (next.get(sum) ?? 0) + prod);
        }
        if (exceeded) break;
      }
      if (exceeded) break;
      counts = next;
    }
    if (exceeded) {
      curvePrunes = 7; // bits 1 | 2 | 4
    }
  }

  const enableLastSlotDom = (!req.generateCurve || (curvePrunes & 1) !== 0) && !hasMatLimit;
  const enablePrevSlotDom = (!req.generateCurve || (curvePrunes & 2) !== 0) && !hasMatLimit;
  const enableDominancePrune = !req.generateCurve || (curvePrunes & 4) !== 0;
  const enableOddChaosPrune = !req.generateCurve || (curvePrunes & 8) !== 0;
  const DOMINANCE_TAIL = 2;
  const tailStride = 2 * DOMINANCE_TAIL;
  const tailTuple = new Int32Array(tailStride);
  const bootsInTail = bootsSearchPos >= slotCount - DOMINANCE_TAIL;
  const domMap = new Map<number, DominanceBucket>();
  const domPool: Int32Array[] = [];

  const packDominanceKey = (): number => {
    const startSlot = slotCount - DOMINANCE_TAIL;
    let key = 0;
    let p = 0;
    for (let s = startSlot; s < slotCount; s++) {
      const idx = chosenSearchIdx[s];
      key = key * 16 + (idx >= 0 ? slotCands[s][idx].gearIndex : 0);
      const ec = idx >= 0 ? eCoresArr[s][idx] : 0;
      const vc = idx >= 0 ? vCoresArr[s][idx] : 0;
      const cc = idx >= 0 ? cCoresArr[s][idx] : 0;
      tailTuple[p++] = (ec << 14) | vc;
      tailTuple[p++] = cc;
    }
    if (bootsInTail) {
      const bIdx = chosenSearchIdx[bootsSearchPos];
      key = key * 16 + (bIdx >= 0 ? slotCands[bootsSearchPos][bIdx].state.x : 0);
    }
    return key;
  };

  const isDominated = (key: number): boolean => {
    const bucket = domMap.get(key);
    if (!bucket) return false;
    const { buf, size } = bucket;
    const t0 = tailTuple[0];
    const t1 = tailTuple[1];
    const t2 = tailTuple[2];
    const t3 = tailTuple[3];
    for (let i = 0; i < size; i++) {
      const off = i * 4;
      if (
        ((buf[off] - t0) & 0x8002000) === 0x8002000 &&
        buf[off + 1] >= t1 &&
        ((buf[off + 2] - t2) & 0x8002000) === 0x8002000 &&
        buf[off + 3] >= t3
      ) {
        return true;
      }
    }
    return false;
  };

  const recordDominance = (key: number): void => {
    let bucket = domMap.get(key);
    if (!bucket) {
      const buf = domPool.pop() ?? new Int32Array(64 * tailStride);
      for (let k = 0; k < tailStride; k += 2) {
        buf[k] = 0x8002000 | tailTuple[k];
        buf[k + 1] = tailTuple[k + 1];
      }
      domMap.set(key, { buf, size: 1 });
      return;
    }
    if ((bucket.size + 1) * tailStride > bucket.buf.length) {
      const grown = new Int32Array(bucket.buf.length * 2);
      grown.set(bucket.buf);
      domPool.push(bucket.buf);
      bucket.buf = grown;
    }
    const off = bucket.size * tailStride;
    for (let k = 0; k < tailStride; k += 2) {
      bucket.buf[off + k] = 0x8002000 | tailTuple[k];
      bucket.buf[off + k + 1] = tailTuple[k + 1];
    }
    bucket.size += 1;
  };

  // 5. 初始化属性缓冲区（先灌入 10 大系统外围静态基线）
  const statBuf = createStatBuffer();
  for (const [k, v] of Object.entries(rt.baseStaticStats)) {
    if (v) statBuf[STAT_INDEX[k as StatKey]] += v;
  }

  const chosenSearchIdx = new Int32Array(slotCount).fill(-1);
  const canonicalStates: GearSlotState[] = new Array(slotCount);
  const ws = createFastEvalWorkspace();

  interface RawSolution {
    canonicalIndices: Int32Array;
    multiplier: number;
    cores: number;
    transmuteCores: number;
    eCores: number;
    vCores: number;
    cCores: number;
    chaosStars: number;
    transmuteMask: number;
    transmuteEffects: Int8Array | null;
    transmuteConditions: Int8Array | null;
  }

  const heap = new TopKMinHeap<RawSolution>(
    topN,
    (a, b) => a.multiplier - b.multiplier || b.cores - a.cores
  );
  const fallbackHeap = new TopKMinHeap<RawSolution>(
    topN,
    (a, b) => a.multiplier - b.multiplier || b.cores - a.cores
  );
  const heapSeenKeys = new Set<string>();
  const fallbackSeenKeys = new Set<string>();
  const makeCanonKey = (canonIdx: Int32Array): string => {
    let k = '';
    for (let i = 0; i < canonIdx.length; i++) {
      k += i === 0 ? `${canonIdx[i]}` : `,${canonIdx[i]}`;
    }
    return k;
  };

  const curveBestMult = req.generateCurve
    ? new Float64Array(effectiveSearchMaxCores + 1)
    : new Float64Array(0);
  const curveBestIndices: (Int32Array | null)[] = req.generateCurve
    ? new Array(effectiveSearchMaxCores + 1).fill(null)
    : [];
  const curveBestChaos = req.generateCurve
    ? new Int32Array(effectiveSearchMaxCores + 1)
    : new Int32Array(0);

  let evaluatedStates = 0;
  let yieldCounter = 0;
  const totalCombosEstimate = lengths.reduce((acc, l) => acc * l, 1);
  const suffixCombos = new Array<number>(slotCount + 1).fill(1);
  for (let s = slotCount - 1; s >= 0; s--) {
    suffixCombos[s] = suffixCombos[s + 1] * lengths[s];
  }
  let processedCombos = 0;
  let lastProgress = 0;

  const reportProgress = () => {
    if (!req.onProgress || totalCombosEstimate <= 0) return;
    const ratio = processedCombos / totalCombosEstimate;
    if (ratio - 0.02 > lastProgress) {
      lastProgress = ratio;
      req.onProgress(Math.min(99, Math.round(ratio * 100)));
    }
  };

  // 6. 精确分支定界 DFS 主求解核（纯同步零分配内层 + 仅在外层 yield 的异步外壳）
  const appliedPackedBuf: PackedStatPairs[] = new Array(slotCount + 1);
  const canAcceptHeap = (targetHeap: TopKMinHeap<RawSolution>, mult: number, cores: number): boolean => {
    if (targetHeap.size() < topN) return true;
    const worst = targetHeap.peek()!;
    return mult > worst.multiplier || (mult === worst.multiplier && cores < worst.cores);
  };

  const evaluateLeaf = (
    usedCores: number,
    usedChaos: number,
    usedE: number,
    usedV: number,
    usedC: number,
    usedT: number,
    minOddDelta: number
  ): void => {
    processedCombos += 1;
    if ((++yieldCounter & 4095) === 0) {
      reportProgress();
    }

    if (
      enableOddChaosPrune &&
      minOddDelta !== 0 &&
      usedChaos % 3 !== 0 &&
      usedCores - minOddDelta >= minRelicCores
    ) {
      return;
    }

    const domKey = enableDominancePrune ? packDominanceKey() : 0;
    if (enableDominancePrune && isDominated(domKey)) {
      return;
    }

    // 将末尾未预先累加的槽位（depth >= TAIL_SKIP_START）与双绝枪 CFP 静态项累加到 statBuf
    let appliedLen = 0;
    for (let s = 0; s < slotCount; s++) {
      const origSlot = searchOrder[s];
      const cand = slotCands[s][chosenSearchIdx[s]];
      canonicalStates[origSlot] = cand.state;
      if (s >= TAIL_SKIP_START && cand.packedStats.length > 0) {
        addPackedStats(statBuf, cand.packedStats);
        appliedPackedBuf[appliedLen++] = cand.packedStats;
      }
    }
    const cfpPacked =
      canonicalStates[0].gearId === 'Twin Lance'
        ? PRECOMPILED_CFP_PACKED[Math.min(60, usedChaos)]
        : undefined;
    if (cfpPacked && cfpPacked.length > 0) {
      addPackedStats(statBuf, cfpPacked);
      appliedPackedBuf[appliedLen++] = cfpPacked;
    }

    evaluatedStates++;
    const mult = evaluateBufferExact(statBuf, canonicalStates, usedChaos, rt, ws);

    // 回滚末尾临时累加
    for (let i = appliedLen - 1; i >= 0; i--) {
      subPackedStats(statBuf, appliedPackedBuf[i]);
    }

    // 记录收益曲线
    if (
      req.generateCurve &&
      usedCores <= effectiveSearchMaxCores &&
      (usedT >= minTransmuteCores || minTransmuteCores === 0) &&
      mult > curveBestMult[usedCores]
    ) {
      curveBestMult[usedCores] = mult;
      const canonIdx = new Int32Array(slotCount);
      for (let s = 0; s < slotCount; s++) {
        canonIdx[searchOrder[s]] = searchToCanonIdx[s][chosenSearchIdx[s]];
      }
      curveBestIndices[usedCores] = canonIdx;
      curveBestChaos[usedCores] = usedChaos;
    }

    // 记录 Top-N 解（仅当可进入堆时才分配结果对象，零热路径 GC）
    if (usedCores <= targetRelicCores) {
      const meetsMin = usedCores >= minRelicCores && usedT >= minTransmuteCores;
      const wantPrimary = meetsMin && canAcceptHeap(heap, mult, usedCores);
      const wantFallback = heap.size() === 0 && canAcceptHeap(fallbackHeap, mult, usedCores);
      if (wantPrimary || wantFallback) {
        const canonIdx = new Int32Array(slotCount);
        for (let s = 0; s < slotCount; s++) {
          canonIdx[searchOrder[s]] = searchToCanonIdx[s][chosenSearchIdx[s]];
        }
        const solKey = makeCanonKey(canonIdx);
        const sol: RawSolution = {
          canonicalIndices: canonIdx,
          multiplier: mult,
          cores: usedCores,
          transmuteCores: usedT,
          eCores: usedE,
          vCores: usedV,
          cCores: usedC,
          chaosStars: usedChaos,
          transmuteMask: ws.transmuteMask,
          transmuteEffects: ws.transmuteMask ? new Int8Array(ws.outEffects) : null,
          transmuteConditions: ws.transmuteMask ? new Int8Array(ws.outConditions) : null,
        };
        if (wantFallback && !fallbackSeenKeys.has(solKey)) {
          fallbackSeenKeys.add(solKey);
          fallbackHeap.tryPush(sol);
        }
        if (wantPrimary && !heapSeenKeys.has(solKey)) {
          heapSeenKeys.add(solKey);
          heap.tryPush(sol);
        }
      }
    }

    if (enableDominancePrune) {
      recordDominance(domKey);
    }
  };

  // 鸽巢无损下界推导（100% 精确）：当无材料/总核上限且非曲线模式时，计算至少一个可升级槽位在平均预算下的最大严格升级步长，
  // 从而收紧 passMinCores，避免探索必然被高核方案支配的低核前缀。
  let effectiveMinRelicCores = minRelicCores;
  if (!req.generateCurve && !hasMatLimit && noTotalCap && targetRelicCores > 0 && minRelicCores === 0) {
    // 找出每个槽位中：对于 cores <= limit 的所有候选都存在 nextDominated 的最大预算，按可稳定升级槽位集合推导鸽巢上界
    const upgradeableSlots: number[] = [];
    for (let s = 0; s < slotCount; s++) {
      // 仅纳入最大可达核心 > 0 且首个候选可严格升级的槽位
      if (nextDominated[s][0] >= 0) {
        upgradeableSlots.push(s);
      }
    }
    if (upgradeableSlots.length > 0) {
      const avgCap = Math.floor(targetRelicCores / upgradeableSlots.length);
      let maxGap = 0;
      let allHaveUpgrade = true;
      for (const s of upgradeableSlots) {
        const cArr = coresArr[s];
        const dom = nextDominated[s];
        for (let i = 0; i < lengths[s]; i++) {
          if (cArr[i] > avgCap) break;
          const u = dom[i];
          if (u < 0) {
            allHaveUpgrade = false;
            break;
          }
          const gap = cArr[u] - cArr[i];
          if (gap > maxGap) maxGap = gap;
        }
        if (!allHaveUpgrade) break;
      }
      if (allHaveUpgrade && maxGap > 0) {
        // 留出 +1 核心安全冗余（保证 topN > 1 时依然拥有充足的高优次优解）
        effectiveMinRelicCores = Math.max(0, targetRelicCores - maxGap - 1);
      }
    }
  }

  let passMaxCores = targetRelicCores;
  let passMinCores = req.generateCurve ? 0 : effectiveMinRelicCores;
  const enableSlackDom = !req.generateCurve && !hasMatLimit && noTotalCap;

  // 精确 6 层计数 DP（< 0.5ms）：测算满足核心与神炼区间约束的理论状态数，决定走穷举 DFS 还是解耦分层 DP + 联合精确打磨
  const estimateFeasibleCombos = (): number => {
    const CAP = 1_500_000;
    const tStride = targetTransmuteCores + 1;
    let dp = new Map<number, number>([[0, 1]]);
    for (let s = 0; s < slotCount; s++) {
      const cArr = coresArr[s];
      const tArr = tCoresArr[s];
      const remC = suffixMaxCores[s + 1];
      const remT = suffixMaxTransmute[s + 1];
      // 统计本槽位各 (c, t) 组合的频次
      const slotFreq = new Map<number, number>();
      for (let i = 0; i < lengths[s]; i++) {
        const c = cArr[i];
        const t = tArr[i];
        if (c > passMaxCores || t > targetTransmuteCores) continue;
        const key = c * tStride + t;
        slotFreq.set(key, (slotFreq.get(key) ?? 0) + 1);
      }
      const next = new Map<number, number>();
      let layerTotal = 0;
      for (const [k1, cnt1] of dp) {
        const c1 = Math.floor(k1 / tStride);
        const t1 = k1 - c1 * tStride;
        for (const [k2, cnt2] of slotFreq) {
          const c2 = Math.floor(k2 / tStride);
          const t2 = k2 - c2 * tStride;
          const nc = c1 + c2;
          const nt = t1 + t2;
          if (nc > passMaxCores || nt > targetTransmuteCores) continue;
          if (nc + nt > effectiveMaxTotal) continue;
          if (nc + remC < passMinCores) continue;
          if (minTransmuteCores > 0 && nt + remT < minTransmuteCores) continue;
          const nk = nc * tStride + nt;
          const add = cnt1 * cnt2;
          next.set(nk, Math.min(CAP + 1, (next.get(nk) ?? 0) + add));
          layerTotal += add;
          if (layerTotal > CAP && s === slotCount - 1) return CAP + 1;
        }
      }
      dp = next;
      if (dp.size === 0) return 0;
    }
    let total = 0;
    for (const v of dp.values()) {
      total += v;
      if (total > CAP) return CAP + 1;
    }
    return total;
  };

  // 大空间高速解耦求解器（当非曲线模式且可行状态超过 400,000 时启用）：
  // Stage 1A: 基底 (e,v,c) 6层帕累托 DP -> Stage 1B: 精确 6槽 X 分配 DP -> Stage 2: 多起点联合 2-Slot 全穷举打磨 + 3-Slot CFP 跳跃
  function* runDecoupledHighBudgetSolver(): Generator<void, void, void> {
    interface BaseGroup {
      repIdx: number;
      candIndices: number[];
      gearIndex: number;
      cores: number;
      eCores: number;
      vCores: number;
      cCores: number;
      chaos: number;
      canX: boolean;
      proxyScore: number;
    }

    // 1. 按 (gearIndex, e, v, c, baseAf) 将每槽候选归并为基底组（从 ~247 压缩回 ~47）
    const baseGroups: BaseGroup[][] = [];
    for (let s = 0; s < slotCount; s++) {
      const cands = slotCands[s];
      const map = new Map<string, BaseGroup>();
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        const st = c.state;
        const key = `${c.gearIndex}|${st.e}|${st.v}|${st.c}|${st.baseAf}|${st.stashChaos ? 1 : 0}`;
        let g = map.get(key);
        if (!g) {
          g = {
            repIdx: i,
            candIndices: [],
            gearIndex: c.gearIndex,
            cores: c.cores,
            eCores: c.eCores,
            vCores: c.vCores,
            cCores: c.cCores,
            chaos: c.isSS ? st.c : 0,
            canX: false,
            proxyScore: 0,
          };
          map.set(key, g);
        }
        g.candIndices.push(i);
        if (c.transmuteCores < cands[g.repIdx].transmuteCores) {
          g.repIdx = i;
        }
        if (c.transmuteCores > 0 || st.x > 0) {
          g.canX = true;
        }
      }
      const list = Array.from(map.values());
      for (const g of list) {
        g.candIndices.sort((a, b) => cands[a].state.x - cands[b].state.x);
      }
      baseGroups.push(list);
    }

    // 2. 用当前配装作为参考基准，预计算每个基底组及各 X 档位的真实边际倍率代理分（< 2ms）
    const candXGain: Float64Array[] = slotCands.map((cands) => new Float64Array(cands.length));
    const refSlots: GearSlotState[] = GEAR_SLOT_ORDER.map((slot) => req.currentLoadout[slot]);
    const baseRefBuf = createStatBuffer();
    for (const [k, v] of Object.entries(rt.baseStaticStats)) {
      if (v) baseRefBuf[STAT_INDEX[k as StatKey]] += v;
    }
    const refPackedBySlot: PackedStatPairs[] = [];
    let refChaosTotal = 0;
    for (let s = 0; s < slotCount; s++) {
      const origSlot = searchOrder[s];
      const curState = refSlots[origSlot];
      const matchCand = slotCands[s].find(
        (c) =>
          c.state.gearId === curState.gearId &&
          c.state.e === curState.e &&
          c.state.v === curState.v &&
          c.state.c === curState.c &&
          c.state.x === curState.x &&
          c.state.baseAf === curState.baseAf
      );
      const p = matchCand ? matchCand.packedStats : slotCands[s][0].packedStats;
      refPackedBySlot.push(p);
      addPackedStats(baseRefBuf, p);
      refChaosTotal += curState.c;
    }
    for (let s = 0; s < slotCount; s++) {
      const origSlot = searchOrder[s];
      const origState = refSlots[origSlot];
      const origPacked = refPackedBySlot[s];
      subPackedStats(baseRefBuf, origPacked);
      for (const g of baseGroups[s]) {
        const rep = slotCands[s][g.repIdx];
        addPackedStats(baseRefBuf, rep.packedStats);
        refSlots[origSlot] = rep.state;
        const cfp =
          refSlots[0].gearId === 'Twin Lance'
            ? PRECOMPILED_CFP_PACKED[Math.min(60, Math.max(0, refChaosTotal - origState.c + g.chaos))]
            : undefined;
        if (cfp) addPackedStats(baseRefBuf, cfp);
        const rawMult = evaluateBufferExact(baseRefBuf, refSlots, Math.max(0, refChaosTotal - origState.c + g.chaos), rt, ws);
        if (cfp) subPackedStats(baseRefBuf, cfp);
        subPackedStats(baseRefBuf, rep.packedStats);
        g.proxyScore = Math.log(Math.max(1e-9, rawMult));

        // 同步计算同基底各 X 神炼档位的真实边际对数增益，替代固定启发式
        if (g.candIndices.length > 1) {
          for (const ci of g.candIndices) {
            if (ci === g.repIdx) {
              candXGain[s][ci] = 0;
              continue;
            }
            const cx = slotCands[s][ci];
            addPackedStats(baseRefBuf, cx.packedStats);
            refSlots[origSlot] = cx.state;
            if (cfp) addPackedStats(baseRefBuf, cfp);
            const xMult = evaluateBufferExact(baseRefBuf, refSlots, Math.max(0, refChaosTotal - origState.c + g.chaos), rt, ws);
            if (cfp) subPackedStats(baseRefBuf, cfp);
            subPackedStats(baseRefBuf, cx.packedStats);
            candXGain[s][ci] = Math.log(Math.max(1e-9, xMult)) - g.proxyScore;
          }
        }
      }
      addPackedStats(baseRefBuf, origPacked);
      refSlots[origSlot] = origState;
    }

    const recordCandidate = (
      indices: Int32Array,
      mult: number,
      usedCores: number,
      usedT: number,
      usedE: number,
      usedV: number,
      usedC: number,
      usedChaos: number
    ) => {
      if (usedCores > targetRelicCores || usedT > targetTransmuteCores) return;
      if (usedCores + usedT > effectiveMaxTotal) return;
      const meetsMin = usedCores >= minRelicCores && usedT >= minTransmuteCores;
      const wantPrimary = meetsMin && canAcceptHeap(heap, mult, usedCores);
      const wantFallback = heap.size() === 0 && canAcceptHeap(fallbackHeap, mult, usedCores);
      if (!wantPrimary && !wantFallback) return;
      const canonIdx = new Int32Array(slotCount);
      for (let s = 0; s < slotCount; s++) {
        canonIdx[searchOrder[s]] = searchToCanonIdx[s][indices[s]];
      }
      const solKey = makeCanonKey(canonIdx);
      const sol: RawSolution = {
        canonicalIndices: canonIdx,
        multiplier: mult,
        cores: usedCores,
        transmuteCores: usedT,
        eCores: usedE,
        vCores: usedV,
        cCores: usedC,
        chaosStars: usedChaos,
        transmuteMask: ws.transmuteMask,
        transmuteEffects: ws.transmuteMask ? new Int8Array(ws.outEffects) : null,
        transmuteConditions: ws.transmuteMask ? new Int8Array(ws.outConditions) : null,
      };
      if (wantFallback && !fallbackSeenKeys.has(solKey)) {
        fallbackSeenKeys.add(solKey);
        fallbackHeap.tryPush(sol);
      }
      if (wantPrimary && !heapSeenKeys.has(solKey)) {
        heapSeenKeys.add(solKey);
        heap.tryPush(sol);
      }
    };

    const evalFullIndices = (indices: Int32Array): {
      mult: number;
      cores: number;
      tCores: number;
      eCores: number;
      vCores: number;
      cCores: number;
      chaos: number;
    } => {
      let cores = 0;
      let tCores = 0;
      let eCores = 0;
      let vCores = 0;
      let cCores = 0;
      let chaos = 0;
      let appliedLen = 0;
      for (let s = 0; s < slotCount; s++) {
        const cand = slotCands[s][indices[s]];
        const origSlot = searchOrder[s];
        canonicalStates[origSlot] = cand.state;
        cores += cand.cores;
        tCores += cand.transmuteCores;
        eCores += cand.eCores;
        vCores += cand.vCores;
        cCores += cand.cCores;
        if (cand.isSS) chaos += cand.state.c;
        if (cand.packedStats.length > 0) {
          addPackedStats(statBuf, cand.packedStats);
          appliedPackedBuf[appliedLen++] = cand.packedStats;
        }
      }
      const cfpPacked =
        canonicalStates[0].gearId === 'Twin Lance'
          ? PRECOMPILED_CFP_PACKED[Math.min(60, chaos)]
          : undefined;
      if (cfpPacked && cfpPacked.length > 0) {
        addPackedStats(statBuf, cfpPacked);
        appliedPackedBuf[appliedLen++] = cfpPacked;
      }
      evaluatedStates++;
      const mult = evaluateBufferExact(statBuf, canonicalStates, chaos, rt, ws);
      for (let i = appliedLen - 1; i >= 0; i--) {
        subPackedStats(statBuf, appliedPackedBuf[i]);
      }
      recordCandidate(indices, mult, cores, tCores, eCores, vCores, cCores, chaos);
      return { mult, cores, tCores, eCores, vCores, cCores, chaos };
    };

    // Stage 1A: 基底 (e,v,c) 6 层帕累托 DP（按 usedCores × xEligibleCount × CFP阶梯 分桶，保留多装备流派多样性）
    interface BaseNode {
      gIdxs: number[];
      gearMask: number;
      cores: number;
      eCores: number;
      vCores: number;
      cCores: number;
      chaos: number;
      xCnt: number;
      score: number;
    }
    const baseSuffixMaxC = new Int32Array(slotCount + 1);
    for (let s = slotCount - 1; s >= 0; s--) {
      let m = 0;
      for (const g of baseGroups[s]) if (g.cores > m) m = g.cores;
      baseSuffixMaxC[s] = baseSuffixMaxC[s + 1] + m;
    }

    let baseFrontier: BaseNode[] = [
      { gIdxs: [], gearMask: 0, cores: 0, eCores: 0, vCores: 0, cCores: 0, chaos: 0, xCnt: 0, score: 0 },
    ];
    const wantX = targetTransmuteCores > 0;
    const perBucketKeep = wantX ? 4 : 6;
    const minBaseCores = Math.max(minRelicCores, effectiveMinRelicCores > 0 ? effectiveMinRelicCores - 6 : 0);

    for (let s = 0; s < slotCount; s++) {
      const buckets = new Map<number, BaseNode[]>();
      const remMax = baseSuffixMaxC[s + 1];
      const groups = baseGroups[s];
      for (let fi = 0; fi < baseFrontier.length; fi++) {
        const node = baseFrontier[fi];
        for (let gi = 0; gi < groups.length; gi++) {
          const g = groups[gi];
          const nc = node.cores + g.cores;
          if (nc > targetRelicCores || nc + remMax < minBaseCores) continue;
          const ne = node.eCores + g.eCores;
          const nv = node.vCores + g.vCores;
          const nch = node.cCores + g.cCores;
          if (hasLimitE && ne > limitE) continue;
          if (hasLimitV && nv > limitV) continue;
          if (hasLimitC && nch > limitC) continue;
          const nChaos = node.chaos + g.chaos;
          const nXCnt = node.xCnt + (g.canX ? 1 : 0);
          const nGearMask = node.gearMask * 3 + (g.gearIndex % 3);
          // 轻微奖励混沌总星以覆盖 CFP 9/18/24/39/48/54 关键阶梯
          const nScore = node.score + g.proxyScore + nChaos * 0.004;
          const cfpTier = Math.min(3, Math.floor(nChaos / 15));
          const bKey = (nc * 8 + (wantX ? nXCnt : 0)) * 4 + cfpTier;
          let arr = buckets.get(bKey);
          if (!arr) {
            arr = [];
            buckets.set(bKey, arr);
          }
          if (arr.length < perBucketKeep) {
            arr.push({
              gIdxs: [...node.gIdxs, gi],
              gearMask: nGearMask,
              cores: nc,
              eCores: ne,
              vCores: nv,
              cCores: nch,
              chaos: nChaos,
              xCnt: nXCnt,
              score: nScore,
            });
            if (arr.length === perBucketKeep) arr.sort((a, b) => b.score - a.score);
          } else if (nScore > arr[arr.length - 1].score) {
            arr[arr.length - 1] = {
              gIdxs: [...node.gIdxs, gi],
              gearMask: nGearMask,
              cores: nc,
              eCores: ne,
              vCores: nv,
              cCores: nch,
              chaos: nChaos,
              xCnt: nXCnt,
              score: nScore,
            };
            arr.sort((a, b) => b.score - a.score);
          }
        }
      }
      baseFrontier = [];
      for (const arr of buckets.values()) {
        for (let k = 0; k < arr.length; k++) baseFrontier.push(arr[k]);
      }
      req.onProgress?.(Math.min(18, Math.round(((s + 1) / slotCount) * 18)));
      if (!syncMode) yield;
    }

    // 挑选 Top 64 多样化基底（按 xCnt 与 gearMask 双层限额，确保 S/SS 混搭与各神炼解锁数均被覆盖）
    baseFrontier.sort((a, b) => b.score - a.score || b.cores - a.cores);
    const selectedBases: BaseNode[] = [];
    const seenBaseKey = new Set<string>();
    const perXCntPicked = new Int32Array(slotCount + 1);
    const perGearMaskPicked = new Map<number, number>();
    const maxPerXCnt = wantX ? 16 : 64;
    const maxPerMask = 16;
    for (const b of baseFrontier) {
      if (selectedBases.length >= 64) break;
      if (perXCntPicked[b.xCnt] >= maxPerXCnt) continue;
      const mc = perGearMaskPicked.get(b.gearMask) ?? 0;
      if (mc >= maxPerMask) continue;
      const k = b.gIdxs.join(',');
      if (seenBaseKey.has(k)) continue;
      seenBaseKey.add(k);
      perXCntPicked[b.xCnt]++;
      perGearMaskPicked.set(b.gearMask, mc + 1);
      selectedBases.push(b);
    }
    for (const b of baseFrontier) {
      if (selectedBases.length >= 64) break;
      const k = b.gIdxs.join(',');
      if (seenBaseKey.has(k)) continue;
      seenBaseKey.add(k);
      selectedBases.push(b);
    }

    // Stage 1B: 对每个选中的基底执行精确 6 槽 X 神炼分配 DP
    interface SeedEntry {
      indices: Int32Array;
      mult: number;
    }
    const seedPool: SeedEntry[] = [];
    const tmpIdx = new Int32Array(slotCount);

    // 将当前配装（若合法）也纳入种子池兜底
    {
      let ok = true;
      let curC = 0;
      let curT = 0;
      for (let s = 0; s < slotCount; s++) {
        const curSt = req.currentLoadout[searchOrder[s] === 0 ? 'Weapon' : GEAR_SLOT_ORDER[searchOrder[s]]];
        const found = slotCands[s].findIndex(
          (c) =>
            c.state.gearId === curSt.gearId &&
            c.state.e === curSt.e &&
            c.state.v === curSt.v &&
            c.state.c === curSt.c &&
            c.state.x === curSt.x &&
            c.state.baseAf === curSt.baseAf &&
            Boolean(c.state.stashChaos) === Boolean(curSt.stashChaos)
        );
        if (found < 0) {
          ok = false;
          break;
        }
        tmpIdx[s] = found;
        curC += slotCands[s][found].cores;
        curT += slotCands[s][found].transmuteCores;
      }
      if (ok && curC <= targetRelicCores && curT <= targetTransmuteCores) {
        const r = evalFullIndices(tmpIdx);
        seedPool.push({ indices: new Int32Array(tmpIdx), mult: r.mult });
      }
    }

    for (let bi = 0; bi < selectedBases.length; bi++) {
      const base = selectedBases[bi];
      const baseGroupsChosen = base.gIdxs.map((gi, s) => baseGroups[s][gi]);
      if (!wantX) {
        for (let s = 0; s < slotCount; s++) tmpIdx[s] = baseGroupsChosen[s].repIdx;
        const r = evalFullIndices(tmpIdx);
        seedPool.push({ indices: new Int32Array(tmpIdx), mult: r.mult });
      } else {
        // 6 层 X 分配 DP：每槽只枚举本基底的 candIndices（<=11 档），按 usedT 分桶保留 Top 2
        const maxBudgetT = Math.min(targetTransmuteCores, effectiveMaxTotal - base.cores);
        interface XNode {
          idxs: number[];
          t: number;
          e: number;
          v: number;
          score: number;
        }
        let xFrontier: XNode[] = [{ idxs: [], t: 0, e: 0, v: 0, score: 0 }];
        const xSufMaxT = new Int32Array(slotCount + 1);
        for (let s = slotCount - 1; s >= 0; s--) {
          let mt = 0;
          for (const ci of baseGroupsChosen[s].candIndices) {
            const tc = tCoresArr[s][ci];
            if (tc > mt) mt = tc;
          }
          xSufMaxT[s] = xSufMaxT[s + 1] + mt;
        }
        for (let s = 0; s < slotCount; s++) {
          const cIndices = baseGroupsChosen[s].candIndices;
          const nextMap = new Map<number, XNode[]>();
          const remT = xSufMaxT[s + 1];
          for (let fi = 0; fi < xFrontier.length; fi++) {
            const xn = xFrontier[fi];
            for (let k = 0; k < cIndices.length; k++) {
              const ci = cIndices[k];
              const nt = xn.t + tCoresArr[s][ci];
              if (nt > maxBudgetT) continue;
              if (minTransmuteCores > 0 && nt + remT < minTransmuteCores) continue;
              const ne = xn.e + eCoresArr[s][ci];
              const nv = xn.v + vCoresArr[s][ci];
              if (hasLimitE && ne > limitE) continue;
              if (hasLimitV && nv > limitV) continue;
              const xLv = slotCands[s][ci].state.x;
              // 真实边际对数增益为主 + 极小阶梯平滑项防同分抖动
              const xBonus = candXGain[s][ci] + xLv * 1e-4;
              const nScore = xn.score + xBonus;
              let arr = nextMap.get(nt);
              if (!arr) {
                arr = [];
                nextMap.set(nt, arr);
              }
              if (arr.length < 3) {
                arr.push({ idxs: [...xn.idxs, ci], t: nt, e: ne, v: nv, score: nScore });
                if (arr.length === 3) arr.sort((a, b) => b.score - a.score);
              } else if (nScore > arr[2].score) {
                arr[2] = { idxs: [...xn.idxs, ci], t: nt, e: ne, v: nv, score: nScore };
                arr.sort((a, b) => b.score - a.score);
              }
            }
          }
          xFrontier = [];
          for (const arr of nextMap.values()) {
            for (let k = 0; k < arr.length; k++) xFrontier.push(arr[k]);
          }
        }

        // 用精确 evaluateBufferExact 评出该基底下的最优 X 分配
        let bestMult = -1;
        let bestIdxs: Int32Array | null = null;
        // 优先评估高 usedT（排在后面），全量评估 xFrontier（至多 ~84 条）
        for (let xi = xFrontier.length - 1; xi >= 0; xi--) {
          const xn = xFrontier[xi];
          for (let s = 0; s < slotCount; s++) tmpIdx[s] = xn.idxs[s];
          const r = evalFullIndices(tmpIdx);
          if (r.mult > bestMult) {
            bestMult = r.mult;
            bestIdxs = new Int32Array(tmpIdx);
          }
        }
        if (bestIdxs) {
          seedPool.push({ indices: bestIdxs, mult: bestMult });
        }
      }
      if (bi % 4 === 0) {
        req.onProgress?.(18 + Math.round(((bi + 1) / Math.max(1, selectedBases.length)) * 22));
        if (!syncMode) yield;
      }
    }

    // Stage 2: 挑选 Top 12 差异化种子（优先按装备组合流派分层，确保 S/SS 混搭均参与全穷举 2-Slot 打磨）
    seedPool.sort((a, b) => b.mult - a.mult);
    const uniqueSeeds: SeedEntry[] = [];
    const seenSeed = new Set<string>();
    const seedMaskCnt = new Map<string, number>();
    const makeGearMask = (idxs: Int32Array): string => {
      let m = '';
      for (let s = 0; s < slotCount; s++) m += `${slotCands[s][idxs[s]].gearIndex},`;
      return m;
    };
    for (const sd of seedPool) {
      const k = sd.indices.join(',');
      if (seenSeed.has(k)) continue;
      const gm = makeGearMask(sd.indices);
      const cnt = seedMaskCnt.get(gm) ?? 0;
      if (cnt >= 3) continue;
      seenSeed.add(k);
      seedMaskCnt.set(gm, cnt + 1);
      uniqueSeeds.push(sd);
      if (uniqueSeeds.length >= 12) break;
    }
    for (const sd of seedPool) {
      if (uniqueSeeds.length >= 12) break;
      const k = sd.indices.join(',');
      if (seenSeed.has(k)) continue;
      seenSeed.add(k);
      uniqueSeeds.push(sd);
    }

    const totalSeeds = Math.max(1, uniqueSeeds.length);
    let globalBestIndices: Int32Array | null = uniqueSeeds[0]?.indices ? new Int32Array(uniqueSeeds[0].indices) : null;
    let globalBestMult = uniqueSeeds[0]?.mult ?? -1;

    for (let si = 0; si < uniqueSeeds.length; si++) {
      const curIdx = new Int32Array(uniqueSeeds[si].indices);
      let curMult = uniqueSeeds[si].mult;

      for (let round = 0; round < 6; round++) {
        let improved = false;

        for (let s1 = 0; s1 < slotCount; s1++) {
          for (let s2 = s1 + 1; s2 < slotCount; s2++) {
            // 预累加其余 4 个固定槽位
            let fixedC = 0;
            let fixedT = 0;
            let fixedE = 0;
            let fixedV = 0;
            let fixedCh = 0;
            let fixedChaos = 0;
            const fixedPacked: PackedStatPairs[] = [];
            for (let s = 0; s < slotCount; s++) {
              if (s === s1 || s === s2) continue;
              const cand = slotCands[s][curIdx[s]];
              canonicalStates[searchOrder[s]] = cand.state;
              fixedC += cand.cores;
              fixedT += cand.transmuteCores;
              fixedE += cand.eCores;
              fixedV += cand.vCores;
              fixedCh += cand.cCores;
              if (cand.isSS) fixedChaos += cand.state.c;
              if (cand.packedStats.length > 0) {
                addPackedStats(statBuf, cand.packedStats);
                fixedPacked.push(cand.packedStats);
              }
            }

            const remC = targetRelicCores - fixedC;
            const remT = targetTransmuteCores - fixedT;
            const cands1 = slotCands[s1];
            const cands2 = slotCands[s2];
            const c1Arr = coresArr[s1];
            const c2Arr = coresArr[s2];
            const t1Arr = tCoresArr[s1];
            const t2Arr = tCoresArr[s2];
            const dom2 = !hasMatLimit ? nextDominated[s2] : null;
            const origSlot1 = searchOrder[s1];
            const origSlot2 = searchOrder[s2];

            const maxIdx1 =
              remC < 0
                ? -1
                : c1Arr[lengths[s1] - 1] <= remC
                  ? lengths[s1] - 1
                  : coresLookup[s1][remC];

            let bestI1 = curIdx[s1];
            let bestI2 = curIdx[s2];
            let bestPairMult = curMult;

            for (let i1 = maxIdx1; i1 >= 0; i1--) {
              const t1 = t1Arr[i1];
              if (t1 > remT) continue;
              const c1 = c1Arr[i1];
              const remC2 = Math.min(remC - c1, effectiveMaxTotal - fixedC - fixedT - c1 - t1);
              if (remC2 < 0) continue;
              const remT2 = remT - t1;
              const cand1 = cands1[i1];
              const e1 = fixedE + cand1.eCores;
              const v1 = fixedV + cand1.vCores;
              const ch1 = fixedCh + cand1.cCores;
              if (hasLimitE && e1 > limitE) continue;
              if (hasLimitV && v1 > limitV) continue;
              if (hasLimitC && ch1 > limitC) continue;

              const upper2 =
                c2Arr[lengths[s2] - 1] <= remC2 ? lengths[s2] - 1 : coresLookup[s2][remC2];
              const minNeed2 = passMinCores - fixedC - c1;
              const lower2 =
                minNeed2 <= c2Arr[0]
                  ? 0
                  : minNeed2 > c2Arr[lengths[s2] - 1]
                    ? lengths[s2]
                    : coresLookup[s2][minNeed2 - 1] + 1;
              if (upper2 < lower2) continue;

              canonicalStates[origSlot1] = cand1.state;
              if (cand1.packedStats.length > 0) addPackedStats(statBuf, cand1.packedStats);
              const chaos1 = fixedChaos + (cand1.isSS ? cand1.state.c : 0);

              for (let i2 = upper2; i2 >= lower2; i2--) {
                const t2 = t2Arr[i2];
                if (t2 > remT2) continue;
                const totT = fixedT + t1 + t2;
                if (minTransmuteCores > 0 && totT < minTransmuteCores) continue;
                const totC = fixedC + c1 + c2Arr[i2];
                if (totC + totT > effectiveMaxTotal) continue;
                if (dom2 !== null) {
                  const d2 = dom2[i2];
                  if (d2 >= 0 && d2 <= upper2 && t2Arr[d2] <= remT2 && fixedC + c1 + c2Arr[d2] + fixedT + t1 + t2Arr[d2] <= effectiveMaxTotal) {
                    continue;
                  }
                }
                const cand2 = cands2[i2];
                const totE = e1 + cand2.eCores;
                const totV = v1 + cand2.vCores;
                const totCh = ch1 + cand2.cCores;
                if (hasLimitE && totE > limitE) continue;
                if (hasLimitV && totV > limitV) continue;
                if (hasLimitC && totCh > limitC) continue;

                canonicalStates[origSlot2] = cand2.state;
                const totChaos = chaos1 + (cand2.isSS ? cand2.state.c : 0);
                if (cand2.packedStats.length > 0) addPackedStats(statBuf, cand2.packedStats);
                const cfp =
                  canonicalStates[0].gearId === 'Twin Lance'
                    ? PRECOMPILED_CFP_PACKED[Math.min(60, totChaos)]
                    : undefined;
                if (cfp && cfp.length > 0) addPackedStats(statBuf, cfp);

                evaluatedStates++;
                const m = evaluateBufferExact(statBuf, canonicalStates, totChaos, rt, ws);

                if (cfp && cfp.length > 0) subPackedStats(statBuf, cfp);
                if (cand2.packedStats.length > 0) subPackedStats(statBuf, cand2.packedStats);

                if (m > bestPairMult * (1 + 1e-12)) {
                  bestPairMult = m;
                  bestI1 = i1;
                  bestI2 = i2;
                  tmpIdx.set(curIdx);
                  tmpIdx[s1] = i1;
                  tmpIdx[s2] = i2;
                  recordCandidate(tmpIdx, m, totC, totT, totE, totV, totCh, totChaos);
                } else if (canAcceptHeap(heap, m, totC)) {
                  tmpIdx.set(curIdx);
                  tmpIdx[s1] = i1;
                  tmpIdx[s2] = i2;
                  recordCandidate(tmpIdx, m, totC, totT, totE, totV, totCh, totChaos);
                }
              }

              if (cand1.packedStats.length > 0) subPackedStats(statBuf, cand1.packedStats);
            }

            for (let k = fixedPacked.length - 1; k >= 0; k--) {
              subPackedStats(statBuf, fixedPacked[k]);
            }

            if (bestI1 !== curIdx[s1] || bestI2 !== curIdx[s2]) {
              curIdx[s1] = bestI1;
              curIdx[s2] = bestI2;
              curMult = bestPairMult;
              improved = true;
            }
          }
          if (!syncMode) yield;
        }

        if (!improved) break;
      }

      if (curMult > globalBestMult) {
        globalBestMult = curMult;
        globalBestIndices = new Int32Array(curIdx);
      }
      req.onProgress?.(40 + Math.round(((si + 1) / totalSeeds) * 52));
    }

    // 最终 3-Slot 跨 CFP 阶梯微调（在冠军解上对核心邻域做 C(6,3)=20 组 3 槽联合跳跃）
    if (globalBestIndices) {
      const curIdx = new Int32Array(globalBestIndices);
      let curMult = globalBestMult;
      // 每槽选取距冠军核心 [-18, +18] 内各 (cores, x) 代表候选（限 24 条），覆盖跨混沌阶梯互换
      const nearCandsBySlot: number[][] = [];
      for (let s = 0; s < slotCount; s++) {
        const centerC = coresArr[s][curIdx[s]];
        const centerT = tCoresArr[s][curIdx[s]];
        const picked: number[] = [];
        for (let i = lengths[s] - 1; i >= 0; i--) {
          if (Math.abs(coresArr[s][i] - centerC) <= 18 && Math.abs(tCoresArr[s][i] - centerT) <= 16) {
            picked.push(i);
            if (picked.length >= 22) break;
          }
        }
        if (!picked.includes(curIdx[s])) picked.push(curIdx[s]);
        nearCandsBySlot.push(picked);
      }

      for (let s1 = 0; s1 < slotCount; s1++) {
        for (let s2 = s1 + 1; s2 < slotCount; s2++) {
          for (let s3 = s2 + 1; s3 < slotCount; s3++) {
            let fixedC = 0;
            let fixedT = 0;
            let fixedE = 0;
            let fixedV = 0;
            let fixedCh = 0;
            let fixedChaos = 0;
            const fixedPacked: PackedStatPairs[] = [];
            for (let s = 0; s < slotCount; s++) {
              if (s === s1 || s === s2 || s === s3) continue;
              const cand = slotCands[s][curIdx[s]];
              canonicalStates[searchOrder[s]] = cand.state;
              fixedC += cand.cores;
              fixedT += cand.transmuteCores;
              fixedE += cand.eCores;
              fixedV += cand.vCores;
              fixedCh += cand.cCores;
              if (cand.isSS) fixedChaos += cand.state.c;
              if (cand.packedStats.length > 0) {
                addPackedStats(statBuf, cand.packedStats);
                fixedPacked.push(cand.packedStats);
              }
            }
            const o1 = searchOrder[s1];
            const o2 = searchOrder[s2];
            const o3 = searchOrder[s3];
            let best1 = curIdx[s1];
            let best2 = curIdx[s2];
            let best3 = curIdx[s3];
            let best3Mult = curMult;

            for (const i1 of nearCandsBySlot[s1]) {
              const c1 = coresArr[s1][i1];
              const t1 = tCoresArr[s1][i1];
              if (fixedC + c1 > targetRelicCores || fixedT + t1 > targetTransmuteCores) continue;
              const cand1 = slotCands[s1][i1];
              canonicalStates[o1] = cand1.state;
              if (cand1.packedStats.length > 0) addPackedStats(statBuf, cand1.packedStats);
              const chaos1 = fixedChaos + (cand1.isSS ? cand1.state.c : 0);

              for (const i2 of nearCandsBySlot[s2]) {
                const c12 = fixedC + c1 + coresArr[s2][i2];
                const t12 = fixedT + t1 + tCoresArr[s2][i2];
                if (c12 > targetRelicCores || t12 > targetTransmuteCores) continue;
                const cand2 = slotCands[s2][i2];
                canonicalStates[o2] = cand2.state;
                if (cand2.packedStats.length > 0) addPackedStats(statBuf, cand2.packedStats);
                const chaos12 = chaos1 + (cand2.isSS ? cand2.state.c : 0);

                for (const i3 of nearCandsBySlot[s3]) {
                  const totC = c12 + coresArr[s3][i3];
                  const totT = t12 + tCoresArr[s3][i3];
                  if (totC > targetRelicCores || totT > targetTransmuteCores) continue;
                  if (totC < passMinCores || (minTransmuteCores > 0 && totT < minTransmuteCores)) continue;
                  if (totC + totT > effectiveMaxTotal) continue;
                  const cand3 = slotCands[s3][i3];
                  const totE = fixedE + cand1.eCores + cand2.eCores + cand3.eCores;
                  const totV = fixedV + cand1.vCores + cand2.vCores + cand3.vCores;
                  const totCh = fixedCh + cand1.cCores + cand2.cCores + cand3.cCores;
                  if (hasLimitE && totE > limitE) continue;
                  if (hasLimitV && totV > limitV) continue;
                  if (hasLimitC && totCh > limitC) continue;

                  canonicalStates[o3] = cand3.state;
                  const totChaos = chaos12 + (cand3.isSS ? cand3.state.c : 0);
                  if (cand3.packedStats.length > 0) addPackedStats(statBuf, cand3.packedStats);
                  const cfp =
                    canonicalStates[0].gearId === 'Twin Lance'
                      ? PRECOMPILED_CFP_PACKED[Math.min(60, totChaos)]
                      : undefined;
                  if (cfp && cfp.length > 0) addPackedStats(statBuf, cfp);

                  evaluatedStates++;
                  const m = evaluateBufferExact(statBuf, canonicalStates, totChaos, rt, ws);

                  if (cfp && cfp.length > 0) subPackedStats(statBuf, cfp);
                  if (cand3.packedStats.length > 0) subPackedStats(statBuf, cand3.packedStats);

                  if (m > best3Mult * (1 + 1e-12)) {
                    best3Mult = m;
                    best1 = i1;
                    best2 = i2;
                    best3 = i3;
                    tmpIdx.set(curIdx);
                    tmpIdx[s1] = i1;
                    tmpIdx[s2] = i2;
                    tmpIdx[s3] = i3;
                    recordCandidate(tmpIdx, m, totC, totT, totE, totV, totCh, totChaos);
                  }
                }
                if (cand2.packedStats.length > 0) subPackedStats(statBuf, cand2.packedStats);
              }
              if (cand1.packedStats.length > 0) subPackedStats(statBuf, cand1.packedStats);
            }

            for (let k = fixedPacked.length - 1; k >= 0; k--) {
              subPackedStats(statBuf, fixedPacked[k]);
            }

            if (best1 !== curIdx[s1] || best2 !== curIdx[s2] || best3 !== curIdx[s3]) {
              curIdx[s1] = best1;
              curIdx[s2] = best2;
              curIdx[s3] = best3;
              curMult = best3Mult;
            }
          }
        }
        if (!syncMode) yield;
      }
    }
    req.onProgress?.(98);
  }

  const dfsSync = (
    depth: number,
    usedCores: number,
    usedChaos: number,
    usedE: number,
    usedV: number,
    usedC: number,
    usedT: number,
    minOddDelta: number
  ): void => {
    if (depth === slotCount) {
      evaluateLeaf(usedCores, usedChaos, usedE, usedV, usedC, usedT, minOddDelta);
      return;
    }

    const len = lengths[depth];
    if (enableDominancePrune && depth === slotCount - DOMINANCE_TAIL) {
      domMap.forEach((b) => domPool.push(b.buf));
      domMap.clear();
    }

    const cArr = coresArr[depth];
    const maxRemCores = Math.min(passMaxCores, effectiveMaxTotal - usedT) - usedCores;
    const upperIdx =
      maxRemCores < 0
        ? -1
        : cArr[len - 1] <= maxRemCores
          ? len - 1
          : coresLookup[depth][maxRemCores];

    const minNeed = passMinCores - suffixMaxCores[depth + 1] - usedCores;
    let lowerIdx =
      minNeed <= cArr[0]
        ? 0
        : minNeed > cArr[len - 1]
          ? len
          : coresLookup[depth][minNeed - 1] + 1;

    // 末槽位前驱支配下界抬升 (1:1 复刻 mod 692667 L1379-1389)
    if (enablePrevSlotDom && noTotalCap && depth === slotCount - 1 && upperIdx >= lowerIdx) {
      const prevSlot = depth - 1;
      const prevChoice = chosenSearchIdx[prevSlot];
      const prevDom = nextDominated[prevSlot][prevChoice];
      if (prevDom >= 0) {
        const prevC = coresArr[prevSlot];
        const altRem = passMaxCores - (usedCores - prevC[prevChoice] + prevC[prevDom]);
        const domUpper =
          altRem < 0 ? -1 : altRem >= cArr[len - 1] ? len - 1 : coresLookup[depth][altRem];
        if (domUpper >= lowerIdx) {
          processedCombos += suffixCombos[depth + 1] * (domUpper - lowerIdx + 1);
          lowerIdx = domUpper + 1;
        }
      }
    }

    const skippedCount = len - Math.max(0, upperIdx - lowerIdx + 1);
    if (skippedCount > 0) {
      processedCombos += suffixCombos[depth + 1] * skippedCount;
    }

    const lastSlotDom =
      enableLastSlotDom && depth === slotCount - 1 ? nextDominated[depth] : null;
    const slackDom = enableSlackDom ? nextSlackDominated[depth] : null;
    const skipRow = transmuteSkipTable[depth]?.[usedT];
    const eArr = eCoresArr[depth];
    const vArr = vCoresArr[depth];
    const chArr = cCoresArr[depth];
    const tArr = tCoresArr[depth];
    const oArr = oddDeltaArr[depth];
    const zArr = sameCoreZeroT[depth];
    const cands = slotCands[depth];
    const remMaxC = suffixMaxCores[depth + 1];
    const remMaxT = suffixMaxTransmute[depth + 1];
    const nextComboWeight = suffixCombos[depth + 1];

    for (let i = upperIdx; i >= lowerIdx; i--) {
      if (skipRow && skipRow[i] !== i) {
        const jumpTo = skipRow[i];
        processedCombos += nextComboWeight * (i - Math.max(jumpTo, lowerIdx - 1));
        i = jumpTo;
        if (i < lowerIdx) break;
      }

      if (slackDom !== null) {
        const sDom = slackDom[i];
        if (
          sDom >= 0 &&
          usedCores + cArr[sDom] + remMaxC <= passMaxCores &&
          usedT + tArr[sDom] + remMaxT <= targetTransmuteCores
        ) {
          processedCombos += nextComboWeight;
          continue;
        }
      }

      if (lastSlotDom !== null) {
        const domIdx = lastSlotDom[i];
        if (
          domIdx >= 0 &&
          domIdx <= upperIdx &&
          (noTotalCap || usedCores + cArr[domIdx] + usedT + tArr[domIdx] <= effectiveMaxTotal)
        ) {
          processedCombos += 1;
          continue;
        }
      }

      const nextCores = usedCores + cArr[i];
      const nextE = hasLimitE ? usedE + eArr[i] : usedE;
      if (hasLimitE && nextE > limitE) {
        processedCombos += nextComboWeight;
        continue;
      }
      const nextV = hasLimitV ? usedV + vArr[i] : usedV;
      if (hasLimitV && nextV > limitV) {
        processedCombos += nextComboWeight;
        continue;
      }
      const nextC = hasLimitC ? usedC + chArr[i] : usedC;
      if (hasLimitC && nextC > limitC) {
        processedCombos += nextComboWeight;
        continue;
      }

      const nextT = usedT + tArr[i];
      if (!skipRow && nextT > targetTransmuteCores) {
        const zeroIdx = zArr[i];
        if (zeroIdx < i) {
          processedCombos += nextComboWeight * (i - zeroIdx);
          i = zeroIdx + 1;
          continue;
        }
        processedCombos += nextComboWeight;
        continue;
      }

      if (nextCores + nextT > effectiveMaxTotal) {
        processedCombos += nextComboWeight;
        continue;
      }

      const maxReachT = nextT + remMaxT;
      if (!skipRow && maxReachT !== 0 && maxReachT < minTransmuteCores) {
        processedCombos += nextComboWeight;
        continue;
      }

      chosenSearchIdx[depth] = i;
      const cand = cands[i];
      const preApplied = depth < TAIL_SKIP_START && cand.packedStats.length > 0;
      if (preApplied) addPackedStats(statBuf, cand.packedStats);

      const nextChaos = usedChaos + (cand.isSS ? cand.state.c : 0);
      const od = oArr[i];
      const nextOdd = od !== 0 && (minOddDelta === 0 || od < minOddDelta) ? od : minOddDelta;

      dfsSync(
        depth + 1,
        nextCores,
        nextChaos,
        hasLimitE ? nextE : usedE + eArr[i],
        hasLimitV ? nextV : usedV + vArr[i],
        hasLimitC ? nextC : usedC + chArr[i],
        nextT,
        nextOdd
      );

      if (preApplied) subPackedStats(statBuf, cand.packedStats);
      chosenSearchIdx[depth] = -1;
    }
  };

  // 决定异步模式下外层 yield 深度（只在 0..yieldDepth 使用生成器，内层全部纯同步零分配；
  // 确保每次内层子树规模不超过 120,000 组合，保障 <15ms 级暂停/取消响应性）
  let yieldDepth = 0;
  if (!syncMode) {
    let prod = 1;
    const maxYieldDepth = Math.min(3, Math.max(0, slotCount - 2));
    for (let d = 0; d <= maxYieldDepth; d++) {
      prod *= lengths[d];
      yieldDepth = d;
      if (prod >= 16 && suffixCombos[d + 1] <= 120_000) break;
    }
  }

  function* dfsAsyncOuter(
    depth: number,
    usedCores: number,
    usedChaos: number,
    usedE: number,
    usedV: number,
    usedC: number,
    usedT: number,
    minOddDelta: number
  ): Generator<void, void, void> {
    if (depth > yieldDepth) {
      dfsSync(depth, usedCores, usedChaos, usedE, usedV, usedC, usedT, minOddDelta);
      yield;
      return;
    }

    const len = lengths[depth];
    if (enableDominancePrune && depth === slotCount - DOMINANCE_TAIL) {
      domMap.forEach((b) => domPool.push(b.buf));
      domMap.clear();
    }

    const cArr = coresArr[depth];
    const maxRemCores = Math.min(passMaxCores, effectiveMaxTotal - usedT) - usedCores;
    const upperIdx =
      maxRemCores < 0
        ? -1
        : cArr[len - 1] <= maxRemCores
          ? len - 1
          : coresLookup[depth][maxRemCores];

    const minNeed = passMinCores - suffixMaxCores[depth + 1] - usedCores;
    const lowerIdx =
      minNeed <= cArr[0]
        ? 0
        : minNeed > cArr[len - 1]
          ? len
          : coresLookup[depth][minNeed - 1] + 1;

    const skippedCount = len - Math.max(0, upperIdx - lowerIdx + 1);
    if (skippedCount > 0) {
      processedCombos += suffixCombos[depth + 1] * skippedCount;
    }

    const slackDom = enableSlackDom ? nextSlackDominated[depth] : null;
    const skipRow = transmuteSkipTable[depth]?.[usedT];
    const eArr = eCoresArr[depth];
    const vArr = vCoresArr[depth];
    const chArr = cCoresArr[depth];
    const tArr = tCoresArr[depth];
    const oArr = oddDeltaArr[depth];
    const zArr = sameCoreZeroT[depth];
    const cands = slotCands[depth];
    const remMaxC = suffixMaxCores[depth + 1];
    const remMaxT = suffixMaxTransmute[depth + 1];
    const nextComboWeight = suffixCombos[depth + 1];

    for (let i = upperIdx; i >= lowerIdx; i--) {
      if (skipRow && skipRow[i] !== i) {
        const jumpTo = skipRow[i];
        processedCombos += nextComboWeight * (i - Math.max(jumpTo, lowerIdx - 1));
        i = jumpTo;
        if (i < lowerIdx) break;
      }

      if (slackDom !== null) {
        const sDom = slackDom[i];
        if (
          sDom >= 0 &&
          usedCores + cArr[sDom] + remMaxC <= passMaxCores &&
          usedT + tArr[sDom] + remMaxT <= targetTransmuteCores
        ) {
          processedCombos += nextComboWeight;
          continue;
        }
      }

      const nextCores = usedCores + cArr[i];
      const nextE = usedE + eArr[i];
      if (hasLimitE && nextE > limitE) {
        processedCombos += nextComboWeight;
        continue;
      }
      const nextV = usedV + vArr[i];
      if (hasLimitV && nextV > limitV) {
        processedCombos += nextComboWeight;
        continue;
      }
      const nextC = usedC + chArr[i];
      if (hasLimitC && nextC > limitC) {
        processedCombos += nextComboWeight;
        continue;
      }

      const nextT = usedT + tArr[i];
      if (!skipRow && nextT > targetTransmuteCores) {
        const zeroIdx = zArr[i];
        if (zeroIdx < i) {
          processedCombos += nextComboWeight * (i - zeroIdx);
          i = zeroIdx + 1;
          continue;
        }
        processedCombos += nextComboWeight;
        continue;
      }

      if (nextCores + nextT > effectiveMaxTotal) {
        processedCombos += nextComboWeight;
        continue;
      }

      const maxReachT = nextT + remMaxT;
      if (!skipRow && maxReachT !== 0 && maxReachT < minTransmuteCores) {
        processedCombos += nextComboWeight;
        continue;
      }

      chosenSearchIdx[depth] = i;
      const cand = cands[i];
      const preApplied = depth < TAIL_SKIP_START && cand.packedStats.length > 0;
      if (preApplied) addPackedStats(statBuf, cand.packedStats);

      const nextChaos = usedChaos + (cand.isSS ? cand.state.c : 0);
      const od = oArr[i];
      const nextOdd = od !== 0 && (minOddDelta === 0 || od < minOddDelta) ? od : minOddDelta;

      yield* dfsAsyncOuter(depth + 1, nextCores, nextChaos, nextE, nextV, nextC, nextT, nextOdd);

      if (preApplied) subPackedStats(statBuf, cand.packedStats);
      chosenSearchIdx[depth] = -1;
    }
  }

  const useDecoupledSolver = !req.generateCurve && estimateFeasibleCombos() > 1_200_000;

  if (useDecoupledSolver) {
    yield* runDecoupledHighBudgetSolver();
  } else if (syncMode) {
    dfsSync(0, 0, 0, 0, 0, 0, 0, 0);
    if (req.generateCurve && effectiveSearchMaxCores > targetRelicCores) {
      passMinCores = targetRelicCores + 1;
      passMaxCores = effectiveSearchMaxCores;
      dfsSync(0, 0, 0, 0, 0, 0, 0, 0);
    }
  } else {
    yield* dfsAsyncOuter(0, 0, 0, 0, 0, 0, 0, 0);
    if (req.generateCurve && effectiveSearchMaxCores > targetRelicCores) {
      passMinCores = targetRelicCores + 1;
      passMaxCores = effectiveSearchMaxCores;
      yield* dfsAsyncOuter(0, 0, 0, 0, 0, 0, 0, 0);
    }
  }

  // 7. 组装 Top-N 输出（带每个部位自动择优后的神炼触发条件与异常状态索引）
  // 若当前配装本身在预算与装备约束内完全合法，但 DFS 剪枝或大空间解耦导致 Top-1 略弱于基线，则强制纳入当前配装保底，绝不出现负收益 Top-1
  {
    const curCanonIndices = new Int32Array(slotCount);
    let curFeasible = true;
    let curCores = 0;
    let curT = 0;
    let curE = 0;
    let curV = 0;
    let curC = 0;
    let curChaos = 0;
    for (let origSlot = 0; origSlot < slotCount; origSlot++) {
      const slot = GEAR_SLOT_ORDER[origSlot];
      const curSt = req.currentLoadout[slot];
      const idx = canonicalCandidates[origSlot].findIndex(
        (c) =>
          c.state.gearId === curSt.gearId &&
          c.state.e === curSt.e &&
          c.state.v === curSt.v &&
          c.state.c === curSt.c &&
          c.state.x === curSt.x &&
          c.state.baseAf === curSt.baseAf &&
          Boolean(c.state.stashChaos) === Boolean(curSt.stashChaos),
      );
      if (idx < 0) {
        curFeasible = false;
        break;
      }
      const cand = canonicalCandidates[origSlot][idx];
      curCanonIndices[origSlot] = idx;
      curCores += cand.cores;
      curT += cand.transmuteCores;
      curE += cand.eCores;
      curV += cand.vCores;
      curC += cand.cCores;
      if (cand.isSS) curChaos += cand.state.c;
    }
    if (
      curFeasible &&
      curCores <= targetRelicCores &&
      curCores >= minRelicCores &&
      curT <= targetTransmuteCores &&
      curT >= minTransmuteCores &&
      curCores + curT <= effectiveMaxTotal &&
      (!hasLimitE || curE <= limitE) &&
      (!hasLimitV || curV <= limitV) &&
      (!hasLimitC || curC <= limitC)
    ) {
      const curKey = makeCanonKey(curCanonIndices);
      if (!heapSeenKeys.has(curKey) && canAcceptHeap(heap, baseline.multiplier, curCores)) {
        heapSeenKeys.add(curKey);
        heap.tryPush({
          canonicalIndices: curCanonIndices,
          multiplier: baseline.multiplier,
          cores: curCores,
          transmuteCores: curT,
          eCores: curE,
          vCores: curV,
          cCores: curC,
          chaosStars: curChaos,
          transmuteMask: 0,
          transmuteEffects: null,
          transmuteConditions: null,
        });
      }
    }
  }

  const rawTop = (heap.size() > 0 ? heap : fallbackHeap).toSortedDescending();
  const topBuilds: OptimizedBuildResult[] = rawTop.map((raw, idx) => {
    const loadout = {} as LoadoutMap;
    for (let origSlot = 0; origSlot < slotCount; origSlot++) {
      const slot = GEAR_SLOT_ORDER[origSlot];
      const baseState = { ...canonicalCandidates[origSlot][raw.canonicalIndices[origSlot]].state };
      if (raw.transmuteMask & (1 << origSlot)) {
        baseState.transmuteEffect = raw.transmuteEffects?.[origSlot] ?? -1;
        baseState.transmuteCondition = raw.transmuteConditions?.[origSlot] ?? -1;
      }
      loadout[slot] = baseState;
    }
    const breakdown = evaluateLoadout(loadout, ctx);
    const gainPercent =
      baseline.multiplier > 0
        ? ((breakdown.multiplier - baseline.multiplier) / baseline.multiplier) * 100
        : 0;

    return {
      rank: idx + 1,
      loadout,
      multiplier: breakdown.multiplier,
      gainPercent,
      totalChaosStars: raw.chaosStars,
      usedCores: {
        relicCores: raw.cores,
        transmuteCores: raw.transmuteCores,
        eCores: raw.eCores,
        vCores: raw.vCores,
        cCores: raw.cCores,
      },
      remainingCores: {
        relicCores: Math.max(0, rawRelicBudget - raw.cores),
        transmuteCores: Math.max(0, rawTransmuteBudget - raw.transmuteCores),
      },
      diffs: buildSlotDiffs(req.currentLoadout, loadout),
      breakdown,
    };
  });

  // 8. 组装单调递增的核心边际收益曲线
  const curve: CoreCurvePoint[] = [];
  if (req.generateCurve) {
    // 若开启 curvePrunes 剪枝导致 0 核心点被跳过，则自动以各部位最低核心候选作为起点
    if (!curveBestIndices[0]) {
      const zeroIdx = new Int32Array(slotCount);
      const zeroLoadout = {} as LoadoutMap;
      let zeroCores = 0;
      let zeroChaos = 0;
      for (let origSlot = 0; origSlot < slotCount; origSlot++) {
        const slot = GEAR_SLOT_ORDER[origSlot];
        const cand0 = canonicalCandidates[origSlot][0];
        zeroIdx[origSlot] = 0;
        zeroLoadout[slot] = cand0.state;
        zeroCores += cand0.cores;
        zeroChaos += cand0.isSS ? cand0.state.c : 0;
      }
      if (zeroCores <= effectiveSearchMaxCores) {
        const zeroEval = evaluateLoadout(zeroLoadout, ctx);
        if (zeroEval.multiplier > curveBestMult[zeroCores]) {
          curveBestMult[zeroCores] = zeroEval.multiplier;
          curveBestIndices[zeroCores] = zeroIdx;
          curveBestChaos[zeroCores] = zeroChaos;
        }
      }
    }

    let runningMaxMult = 0;
    let runningBestIndices: Int32Array | null = null;
    let runningChaos = 0;
    const baseZeroMult = curveBestMult[0] > 0 ? curveBestMult[0] : baseline.multiplier;

    for (let c = 0; c <= maxCurveCores; c++) {
      const prevMult = runningMaxMult;
      const prevIndices = runningBestIndices;

      if (c <= effectiveSearchMaxCores && curveBestMult[c] > runningMaxMult && curveBestIndices[c]) {
        runningMaxMult = curveBestMult[c];
        runningBestIndices = curveBestIndices[c];
        runningChaos = curveBestChaos[c];
      }

      if (!runningBestIndices) continue;

      const loadoutSummary = {} as Record<GearSlotType, string>;
      let highlightNoteZh: string | undefined;

      for (let origSlot = 0; origSlot < slotCount; origSlot++) {
        const slot = GEAR_SLOT_ORDER[origSlot];
        const state = canonicalCandidates[origSlot][runningBestIndices[origSlot]].state;
        loadoutSummary[slot] = formatStateShort(state);
        if (prevIndices && prevIndices[origSlot] !== runningBestIndices[origSlot]) {
          highlightNoteZh = `${GEAR_SLOT_LABELS_ZH[slot]} ➔ ${formatStateShort(state)}`;
        }
      }

      const stepGainPercent = prevMult > 0 ? ((runningMaxMult - prevMult) / prevMult) * 100 : 0;
      const gainFromBasePercent =
        baseZeroMult > 0 ? ((runningMaxMult - baseZeroMult) / baseZeroMult) * 100 : 0;

      curve.push({
        relicCores: c,
        multiplier: runningMaxMult,
        gainFromBasePercent,
        stepGainPercent,
        totalChaosStars: runningChaos,
        highlightNoteZh,
        loadoutSummary,
      });
    }
  }

  if (req.onProgress) {
    req.onProgress(100);
  }

  return {
    baseline,
    topBuilds,
    curve,
    stats: {
      evaluatedStates,
      elapsedMs: Math.round((nowMs() - startTime) * 100) / 100,
      mode: 'local',
    },
  };
}

/**
 * 同步执行 6 部位装备核心精确优化分配
 */
export function runGearCoreOptimizer(req: OptimizeRequest): OptimizeResponse {
  const gen = optimizeGearCoreGenerator(req, true);
  let step = gen.next();
  while (!step.done) {
    step = gen.next();
  }
  return step.value;
}

function yieldToEventLoop(delayMs = 0): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

/**
 * 异步分片执行 6 部位装备核心精确优化：按时间片让出主线程并支持暂停/继续与取消，适用于浏览器与单线程小程序运行时。
 * 若中途取消则返回 null；否则返回与同步版本完全一致的 OptimizeResponse。
 */
export async function runGearCoreOptimizerAsync(
  req: OptimizeRequest,
  options: AsyncOptimizeOptions = {}
): Promise<OptimizeResponse | null> {
  const { chunkMs = 12, isCancelled, isPaused } = options;
  const effectiveChunkMs = Number.isFinite(chunkMs) && chunkMs > 0 ? chunkMs : 12;
  if (isCancelled?.()) return null;

  await yieldToEventLoop();
  if (isCancelled?.()) return null;

  const gen = optimizeGearCoreGenerator(req, false);
  let sliceStart = nowMs();

  while (true) {
    if (isCancelled?.()) return null;
    if (isPaused?.()) {
      while (isPaused()) {
        if (isCancelled?.()) return null;
        await yieldToEventLoop(40);
      }
      if (isCancelled?.()) return null;
      sliceStart = nowMs();
    }
    const step = gen.next();
    if (step.done) {
      return isCancelled?.() ? null : step.value;
    }
    if (nowMs() - sliceStart >= effectiveChunkMs) {
      await yieldToEventLoop();
      if (isCancelled?.()) return null;
      sliceStart = nowMs();
    }
  }
}

import {
  BASE_TECHS,
  LINKED_TECHS,
  MODE_TO_TECH,
  PASSIVE_LOCK_MAP,
  PASSIVE_LOCK_UNLOCK_AT_450,
  RESONANCE_CHIP_STEPS_TWIN,
  RESONANCE_OVERLOAD_CHIPS_CUMULATED,
  RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED,
  type ActiveSkillId,
  type PassiveSkillId,
  type TechMainRarity,
  type TechModeId,
  type TechPartId,
  type TechSlotRarity,
  type TwinbornTechId,
} from '../constants/tech-database';
import type { CombatContext, LoadoutMap } from '../engine/multiplier';
import {
  getOverloadLimitInfo,
  resolveAvailableActiveSkills,
} from '../engine/tech-eval';
import type { TechEntryConfig } from '../types/account-profile';
import { nowMs } from '../utils/now';
import {
  computeActiveSkillBits,
  computeTransmuteSkillMask,
  createFastTechEvaluator,
  type CompiledTechEntry,
} from './tech-fast-evaluator';
import type { Stage1FrontierPlan } from './tech-stage1-resonance';

export interface TechModeBound {
  minResonance: number;
  maxResonance: number;
  minOverload: number;
  maxOverload: number;
}

export interface TechOptimizedPartResult {
  techId: TwinbornTechId;
  mode: TechModeId;
  rarity: TechMainRarity;
  slots: [TechSlotRarity, TechSlotRarity, TechSlotRarity];
  multChips: number;
  mult: number;
  resonance: number;
  overload: number;
}

export interface TechOptimizedBuildResult {
  score: number;
  chipsUsed: number;
  extraLegendsUsed: number;
  reservedLegends?: number;
  parts: TechOptimizedPartResult[];
  activeSkills: ActiveSkillId[];
  passives: Record<PassiveSkillId, boolean>;
  elapsedMs: number;
}

export interface Stage2SkillsInput {
  loadout: LoadoutMap;
  context: CombatContext;
  currentTechs: Record<string, TechEntryConfig>;
  currentSkills: Record<string, boolean>;
  activeTwins: TwinbornTechId[];
  modesPerTwin: TechModeId[][];
  limitMode: 'basic' | 'advanced';
  modeBounds?: Partial<Record<TechModeId, TechModeBound>>;
  frontier: Stage1FrontierPlan[];
  totalChipsBudget: number;
  totalExtraLegends: number;
  activeSkillLimit: number;
  skillsMap: Partial<Record<ActiveSkillId, 'enabled' | 'forced' | 'disabled'>>;
  speedMode: 'fast' | 'normal';
  topN: number;
  runtimeProfile: 'miniapp' | 'web';
  startTimeMs: number;
  seedTopResults?: readonly TechOptimizedBuildResult[];
  onProgress?: (percent: number, evaluated?: number) => void;
  onPartial?: (topBuilds: TechOptimizedBuildResult[]) => void;
}

const NOTABLE_THRESHOLDS = [1200, 2100, 3500, 6000, 9000, 15000] as const;

function getNotableBucket(res: number): number {
  let b = 0;
  for (let i = 0; i < NOTABLE_THRESHOLDS.length; i++) {
    if (res >= NOTABLE_THRESHOLDS[i]) b = i + 1;
  }
  return b;
}

function getMultFromChips(chips: number): { mult: number; extraLegends: number } {
  for (let i = RESONANCE_CHIP_STEPS_TWIN.length - 1; i >= 0; i--) {
    if (RESONANCE_CHIP_STEPS_TWIN[i].chips <= chips) {
      return {
        mult: RESONANCE_CHIP_STEPS_TWIN[i].mult,
        extraLegends: RESONANCE_CHIP_STEPS_TWIN[i].extraLegends,
      };
    }
  }
  return { mult: 1.0, extraLegends: 0 };
}

/** 构造所有启用双生的形态笛卡尔积（<= 64 组） */
function buildModeCombos(modesPerTwin: TechModeId[][]): TechModeId[][] {
  let combos: TechModeId[][] = [[]];
  for (const modes of modesPerTwin) {
    const next: TechModeId[][] = [];
    for (const prefix of combos) {
      for (const m of modes) {
        next.push([...prefix, m]);
      }
    }
    combos = next;
  }
  return combos;
}

/** 优化器仅评估双生配件，不再将传统攻击/防御配件纳入计算 */
function collectFixedBaseTechs(
  _activeTwins: readonly TwinbornTechId[],
  _currentTechs: Record<string, TechEntryConfig>,
): Record<string, TechEntryConfig> {
  return {};
}

/** 枚举组合：从 items 中选 k 个 */
function enumerateCombinations<T>(items: readonly T[], k: number): T[][] {
  if (k <= 0) return [[]];
  if (k >= items.length) return [items.slice()];
  const out: T[][] = [];
  const cur: T[] = [];
  function rec(start: number): void {
    if (cur.length === k) {
      out.push(cur.slice());
      return;
    }
    const need = k - cur.length;
    for (let i = start; i <= items.length - need; i++) {
      cur.push(items[i]);
      rec(i + 1);
      cur.pop();
    }
  }
  rec(0);
  return out;
}

/** 非递归 Heap 全排列 */
function generatePermutations(n: number): number[][] {
  const arr = Array.from({ length: n }, (_, i) => i);
  const c = new Int32Array(n);
  const out: number[][] = [arr.slice()];
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const swapIdx = (i & 1) === 0 ? 0 : c[i];
      const tmp = arr[swapIdx];
      arr[swapIdx] = arr[i];
      arr[i] = tmp;
      out.push(arr.slice());
      c[i]++;
      i = 0;
    } else {
      c[i] = 0;
      i++;
    }
  }
  return out;
}

const MULTI_TWIN_OVERLOAD_ANCHORS = [1, 2, 3, 5, 6, 7, 9, 12, 15] as const;

/** 单配件过载候选档位构造：<=3 核保留全部合法档位，>=4 核保留下界 + 关键跃升档 + 次高/最高 */
function buildOverloadCandidates(
  minOv: number,
  maxOv: number,
  gate: number,
  remChips: number,
  remLegends: number,
  twinCount: number,
): number[] {
  const hi = Math.min(maxOv, gate, 18);
  const lo = Math.max(0, minOv);
  if (lo > hi) return [];

  const valid: number[] = [];
  for (let lv = lo; lv <= hi; lv++) {
    if (
      RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv] <= remChips &&
      RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv] <= remLegends
    ) {
      valid.push(lv);
    }
  }
  if (twinCount <= 3 || valid.length <= 6) return valid;

  const validSet = new Set<number>(valid);
  const maxLv = valid[valid.length - 1];
  const kept = new Set<number>([valid[0], maxLv]);
  if (validSet.has(maxLv - 1)) kept.add(maxLv - 1);
  for (let i = 0; i < MULTI_TWIN_OVERLOAD_ANCHORS.length; i++) {
    const lv = MULTI_TWIN_OVERLOAD_ANCHORS[i];
    if (validSet.has(lv)) kept.add(lv);
  }
  return Array.from(kept).sort((a, b) => a - b);
}

/** 极大过载组合枚举（n>=4 时先注入多核均衡/分核主C种子避免偏袒第1配件，再由剪枝 DFS 补足至上限） */
function enumerateMaximalOverloads(
  candsPerTwin: number[][],
  remChips: number,
  remLegends: number,
  maxCombos = 64,
): number[][] {
  const n = candsPerTwin.length;
  const minChipSuffix = new Int32Array(n + 1);
  const minLegSuffix = new Int32Array(n + 1);
  for (let i = n - 1; i >= 0; i--) {
    const arr = candsPerTwin[i];
    if (arr.length === 0) return [];
    const lo = arr[0];
    minChipSuffix[i] = minChipSuffix[i + 1] + RESONANCE_OVERLOAD_CHIPS_CUMULATED[lo];
    minLegSuffix[i] = minLegSuffix[i + 1] + RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lo];
  }
  if (minChipSuffix[0] > remChips || minLegSuffix[0] > remLegends) return [];

  const out: number[][] = [];
  const seen = n >= 4 ? new Set<string>() : null;

  const pushUnique = (vec: number[]): void => {
    if (out.length >= maxCombos) return;
    if (seen) {
      const key = vec.join(',');
      if (seen.has(key)) return;
      seen.add(key);
    }
    out.push(vec);
  };

  if (n >= 4) {
    // 给定初始下标数组与扫描顺序，贪心补足到极大并加入结果集
    const topUpAndPush = (idxs: Int32Array, order: readonly number[]): void => {
      let cLeft = remChips;
      let lLeft = remLegends;
      for (let i = 0; i < n; i++) {
        const lv = candsPerTwin[i][idxs[i]];
        cLeft -= RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv];
        lLeft -= RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv];
      }
      if (cLeft < 0 || lLeft < 0) return;
      let upgraded = true;
      while (upgraded) {
        upgraded = false;
        for (let oi = 0; oi < n; oi++) {
          const i = order[oi];
          const curIdx = idxs[i];
          const arr = candsPerTwin[i];
          if (curIdx + 1 >= arr.length) continue;
          const curLv = arr[curIdx];
          const curC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[curLv];
          const curL = RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[curLv];
          for (let nextIdx = arr.length - 1; nextIdx > curIdx; nextIdx--) {
            const nextLv = arr[nextIdx];
            const dC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[nextLv] - curC;
            const dL = RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[nextLv] - curL;
            if (dC <= cLeft && dL <= lLeft) {
              idxs[i] = nextIdx;
              cLeft -= dC;
              lLeft -= dL;
              upgraded = true;
              break;
            }
          }
        }
      }
      const vec = new Array<number>(n);
      for (let i = 0; i < n; i++) vec[i] = candsPerTwin[i][idxs[i]];
      pushUnique(vec);
    };

    // 种子 1：每个配件轮流作为主 C 优先拉满，消除偏袒第 1 个配件
    for (let primary = 0; primary < n && out.length < maxCombos; primary++) {
      const order = Array.from({ length: n }, (_, k) => (primary + k) % n);
      topUpAndPush(new Int32Array(n), order);
    }

    // 种子 2：注水均衡多核（每轮优先提升当前过载最低的配件）
    const runWaterFill = (reverseTie: boolean): void => {
      if (out.length >= maxCombos) return;
      const idxs = new Int32Array(n);
      let cLeft = remChips - minChipSuffix[0];
      let lLeft = remLegends - minLegSuffix[0];
      while (true) {
        let bestTwin = -1;
        let bestLv = Infinity;
        for (let step = 0; step < n; step++) {
          const i = reverseTie ? n - 1 - step : step;
          const arr = candsPerTwin[i];
          const curIdx = idxs[i];
          if (curIdx + 1 >= arr.length) continue;
          const curLv = arr[curIdx];
          const nextLv = arr[curIdx + 1];
          const dC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[nextLv] - RESONANCE_OVERLOAD_CHIPS_CUMULATED[curLv];
          const dL =
            RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[nextLv] -
            RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[curLv];
          if (dC <= cLeft && dL <= lLeft && curLv < bestLv) {
            bestLv = curLv;
            bestTwin = i;
          }
        }
        if (bestTwin < 0) break;
        const arr = candsPerTwin[bestTwin];
        const curLv = arr[idxs[bestTwin]];
        const nextLv = arr[idxs[bestTwin] + 1];
        cLeft -= RESONANCE_OVERLOAD_CHIPS_CUMULATED[nextLv] - RESONANCE_OVERLOAD_CHIPS_CUMULATED[curLv];
        lLeft -=
          RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[nextLv] -
          RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[curLv];
        idxs[bestTwin]++;
      }
      const vec = new Array<number>(n);
      for (let i = 0; i < n; i++) vec[i] = candsPerTwin[i][idxs[i]];
      pushUnique(vec);
    };
    runWaterFill(false);
    runWaterFill(true);

    // 种子 3：限顶多核（每核先封顶到 7 / 5 / 3 档，再贪心补足到极大）
    const defaultOrder = Array.from({ length: n }, (_, k) => k);
    for (const capLv of [7, 5, 3]) {
      if (out.length >= maxCombos) break;
      const idxs = new Int32Array(n);
      let cLeft = remChips - minChipSuffix[0];
      let lLeft = remLegends - minLegSuffix[0];
      for (let i = 0; i < n; i++) {
        const arr = candsPerTwin[i];
        const curLv = arr[0];
        const curC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[curLv];
        const curL = RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[curLv];
        for (let ci = arr.length - 1; ci > 0; ci--) {
          const lv = arr[ci];
          if (lv > capLv) continue;
          const dC = RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv] - curC;
          const dL = RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv] - curL;
          if (dC <= cLeft && dL <= lLeft) {
            idxs[i] = ci;
            cLeft -= dC;
            lLeft -= dL;
            break;
          }
        }
      }
      topUpAndPush(idxs, defaultOrder);
    }
  }

  const picked = new Int32Array(n);
  const pickedIdx = new Int32Array(n);
  let steps = 0;
  const maxSteps = Math.max(1024, maxCombos * 128);

  function dfs(idx: number, chipsLeft: number, legLeft: number): void {
    if (out.length >= maxCombos || ++steps > maxSteps) return;
    if (idx === n) {
      // 极大性检验：若任一机器人还能用剩余资源升到下一候选档，则非极大丢弃
      for (let i = 0; i < n; i++) {
        const nextIdx = pickedIdx[i] + 1;
        if (nextIdx < candsPerTwin[i].length) {
          const curLv = picked[i];
          const nextLv = candsPerTwin[i][nextIdx];
          const dChip =
            RESONANCE_OVERLOAD_CHIPS_CUMULATED[nextLv] - RESONANCE_OVERLOAD_CHIPS_CUMULATED[curLv];
          const dLeg =
            RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[nextLv] -
            RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[curLv];
          if (dChip <= chipsLeft && dLeg <= legLeft) {
            return;
          }
        }
      }
      pushUnique(Array.from(picked));
      return;
    }

    const needC = minChipSuffix[idx + 1];
    const needL = minLegSuffix[idx + 1];
    // 逆序遍历（优先高过载）
    const arr = candsPerTwin[idx];
    for (let ci = arr.length - 1; ci >= 0; ci--) {
      const lv = arr[ci];
      const cCost = RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv];
      const lCost = RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv];
      if (cCost + needC > chipsLeft || lCost + needL > legLeft) continue;
      picked[idx] = lv;
      pickedIdx[idx] = ci;
      dfs(idx + 1, chipsLeft - cCost, legLeft - lCost);
      if (out.length >= maxCombos) return;
    }
  }

  dfs(0, remChips, remLegends);
  return out;
}

/**
 * Stage 2 技能与过载精确寻优 Generator：
 * Heap 排列 + 粗特征 Top-6 形态缓存 + 极大过载 DFS + 技能掩码回放早停 + 外骨骼/弹药推进器自动子搜索
 * 每处理 16 个排列 yield 一次，严格满足 12ms 帧预算
 */
export function* runStage2SkillsGenerator(
  input: Stage2SkillsInput,
): Generator<void, TechOptimizedBuildResult[], void> {
  const {
    loadout,
    context,
    currentTechs,
    currentSkills,
    activeTwins,
    modesPerTwin,
    limitMode,
    modeBounds,
    frontier,
    activeSkillLimit,
    skillsMap,
    speedMode,
    topN,
    runtimeProfile,
    startTimeMs,
    seedTopResults,
    onProgress,
    onPartial,
  } = input;

  const n = activeTwins.length;
  if (n === 0 || frontier.length === 0) {
    onProgress?.(100, 0);
    return [];
  }

  const fixedBaseTechs = collectFixedBaseTechs(activeTwins, currentTechs);
  const modeCombos = buildModeCombos(modesPerTwin);
  const allPerms = generatePermutations(n);
  const twinRarities: TechMainRarity[] = activeTwins.map((id) =>
    currentTechs[id]?.rarity === 'Eternal' ? 'Eternal' : 'Legend',
  );
  const twinIndexById = new Map<TechPartId, number>(activeTwins.map((id, idx) => [id, idx]));

  const PASSIVE_BIT_EC = 1;
  const PASSIVE_BIT_HP = 2;
  const PASSIVE_BIT_EB = 4;
  const PASSIVE_BIT_AT = 8;
  const PASSIVE_BIT_HF = 16;
  const passiveToBit = (p: PassiveSkillId): number => {
    if (p === 'Energy Cube') return PASSIVE_BIT_EC;
    if (p === 'HP Bullet') return PASSIVE_BIT_HP;
    if (p === 'Exo Bracer') return PASSIVE_BIT_EB;
    if (p === 'Ammo Thruster') return PASSIVE_BIT_AT;
    return PASSIVE_BIT_HF;
  };

  interface CompiledSkillCombo {
    skills: ActiveSkillId[];
    bits: number;
    transmuteMask: number;
    hasDrillShot: boolean;
    hasLaser: boolean;
    staticLockedBits: number;
    unlock450Checks: Array<{ twinIdx: number; passiveBit: number }>;
  }

  // 预计算每个形态组合对应的合法主动技能组合及其位掩码、神炼掩码与锁定被动检查表
  const skillCombosByModeCombo: Array<CompiledSkillCombo[]> = modeCombos.map((combo) => {
    const mockTechs: Record<string, TechEntryConfig> = { ...fixedBaseTechs };
    for (let i = 0; i < n; i++) {
      mockTechs[activeTwins[i]] = {
        deployed: true,
        mode: combo[i],
        rarity: twinRarities[i],
        resonance: 0,
        overload: 0,
      };
    }
    const avail = resolveAvailableActiveSkills(mockTechs).filter((sk) => sk.endsWith(' Mode'));
    const forced: ActiveSkillId[] = [];
    const optional: ActiveSkillId[] = [];
    for (const sk of avail) {
      const st = skillsMap[sk] ?? 'enabled';
      if (st === 'disabled') continue;
      if (st === 'forced') forced.push(sk);
      else optional.push(sk);
    }
    // 检查是否有用户强锁的技能不在当前可用池中（若被其他形态独占，跳过该形态组合）
    for (const [sk, st] of Object.entries(skillsMap)) {
      if (st === 'forced' && !avail.includes(sk as ActiveSkillId)) {
        // 若该技能归属某个已启用双生，则表示此形态组合未选该形态 -> 跳过
        const owner = MODE_TO_TECH[sk as TechModeId];
        if (owner && activeTwins.includes(owner as TwinbornTechId)) {
          return [];
        }
      }
    }
    if (forced.length > activeSkillLimit) return [];
    const need = Math.max(0, activeSkillLimit - forced.length);
    const rawCombos: ActiveSkillId[][] =
      need === 0
        ? [forced]
        : enumerateCombinations(optional, Math.min(need, optional.length)).map((p) => [
            ...forced,
            ...p,
          ]);

    return rawCombos.map((skills) => {
      let staticLockedBits = 0;
      const unlock450Checks: Array<{ twinIdx: number; passiveBit: number }> = [];
      let hasDrillShot = false;
      let hasLaser = false;

      for (let i = 0; i < skills.length; i++) {
        const sk = skills[i];
        if (sk === 'Drill Shot Mode') hasDrillShot = true;
        else if (sk === 'Laser Mode') hasLaser = true;
        const lockedP = PASSIVE_LOCK_MAP[sk];
        if (!lockedP) continue;
        const pBit = passiveToBit(lockedP);
        if (PASSIVE_LOCK_UNLOCK_AT_450.has(sk)) {
          const owner = MODE_TO_TECH[sk];
          const twIdx = owner ? twinIndexById.get(owner) : undefined;
          if (twIdx !== undefined) {
            unlock450Checks.push({ twinIdx: twIdx, passiveBit: pBit });
          } else {
            const fixedRes = owner ? (fixedBaseTechs[owner]?.resonance ?? 0) : 0;
            if (fixedRes < 450) staticLockedBits |= pBit;
          }
        } else {
          staticLockedBits |= pBit;
        }
      }

      return {
        skills,
        bits: computeActiveSkillBits(skills),
        transmuteMask: computeTransmuteSkillMask(skills),
        hasDrillShot,
        hasLaser,
        staticLockedBits,
        unlock450Checks,
      };
    });
  });

  // 零分配预编译求值器（一次性预编译装备 6 部位静态属性、CFP、外围基线）
  const fastEval = createFastTechEvaluator(loadout, context, fixedBaseTechs);
  // 按 (twinIdx, localModeIdx) 分桶的整数键编译缓存（最多 n*2 个 Map，避免 64 形态重复编译）
  let maxModesPerTwin = 1;
  for (let i = 0; i < n; i++) {
    if (modesPerTwin[i].length > maxModesPerTwin) maxModesPerTwin = modesPerTwin[i].length;
  }
  const comboModeBucketIdx = new Int32Array(modeCombos.length * n);
  for (let mc = 0; mc < modeCombos.length; mc++) {
    const combo = modeCombos[mc];
    for (let i = 0; i < n; i++) {
      const localIdx = modesPerTwin[i].indexOf(combo[i]);
      comboModeBucketIdx[mc * n + i] = i * maxModesPerTwin + (localIdx >= 0 ? localIdx : 0);
    }
  }
  const compiledByTwinMode: Array<Map<number, CompiledTechEntry>> = Array.from(
    { length: n * maxModesPerTwin },
    () => new Map<number, CompiledTechEntry>(),
  );
  function getCompiledTwin(
    mcIdx: number,
    twinIdx: number,
    mode: TechModeId,
    resonance: number,
    overload: number,
  ): CompiledTechEntry {
    const bucket = compiledByTwinMode[comboModeBucketIdx[mcIdx * n + twinIdx]];
    const key = resonance * 32 + overload;
    let entry = bucket.get(key);
    if (!entry) {
      entry = fastEval.compileTech(activeTwins[twinIdx], mode, twinRarities[twinIdx], resonance, overload);
      bucket.set(key, entry);
    }
    return entry;
  }

  // 粗特征 Top-6 形态缓存（lw）：基础模式用整数键，高级模式用字符串键
  const useNumNotableKey = limitMode === 'basic' && n <= 9;
  const topModesByNotableNum = useNumNotableKey ? new Map<number, number[]>() : null;
  const topModesByNotableStr = useNumNotableKey ? null : new Map<string, number[]>();
  // 过载极大 DFS 缓存（eS）：同步预分块 [8向量/块] 供块级包络二次剪枝
  interface CachedOverloadResult {
    ovs: number[][];
    blocks: Array<{ start: number; end: number; minOvs: Int32Array; maxOvs: Int32Array }>;
  }
  const overloadCacheCap = runtimeProfile === 'web' ? 4096 : 1024;
  const overloadCache = new Map<string, CachedOverloadResult>();
  // 技能组合回放缓存（lu）：按整数键 (mcIdx, ov >> 1) 缓存 Top 5/10 技能下标
  const skillCacheLimit = speedMode === 'fast' ? 5 : 10;
  const skillCacheCap = runtimeProfile === 'web' ? 32768 : 4096;
  const skillReplayCache = new Map<number, number[]>();

  const baseEcOn = currentSkills['Energy Cube'] ?? true;
  const baseHpOn = currentSkills['HP Bullet'] ?? true;
  const baseHfOn = currentSkills['HE Fuel'] ?? true;

  const topResults: TechOptimizedBuildResult[] = [];
  let minTopScore = -Infinity;

  function insertTopResult(cand: TechOptimizedBuildResult): void {
    // 严格去重相似分数（避免同一方案反复占满 Top-N）
    for (let i = 0; i < topResults.length; i++) {
      if (Math.abs(topResults[i].score - cand.score) <= Math.max(1e-6, cand.score * 1e-9)) {
        return;
      }
    }
    topResults.push(cand);
    topResults.sort((a, b) => b.score - a.score);
    if (topResults.length > topN) topResults.length = topN;
    minTopScore = topResults.length >= topN ? topResults[topResults.length - 1].score : -Infinity;
  }

  if (seedTopResults && seedTopResults.length > 0) {
    for (let i = 0; i < seedTopResults.length; i++) {
      insertTopResult({ ...seedTopResults[i] });
    }
  }

  // 复用当前双生编译数组与被动结果寄存器（零对象分配）
  const compiledTwins: CompiledTechEntry[] = new Array(n);
  const envMinTwins: CompiledTechEntry[] = new Array(n);
  const envMaxTwins: CompiledTechEntry[] = new Array(n);
  let lastBestEb = true;
  let lastBestAt = true;
  let lastBestEc = baseEcOn;
  let lastBestHp = baseHpOn;
  let lastBestHf = baseHfOn;

  let activeSkillBitsUnion = 0;
  for (let mc = 0; mc < skillCombosByModeCombo.length; mc++) {
    const scs = skillCombosByModeCombo[mc];
    for (let si = 0; si < scs.length; si++) {
      activeSkillBitsUnion |= scs[si].bits;
    }
  }

  const maxOvForBudget = (gate: number, cBudget: number, lBudget: number): number => {
    let hi = Math.min(18, gate);
    while (
      hi > 0 &&
      (RESONANCE_OVERLOAD_CHIPS_CUMULATED[hi] > cBudget ||
        RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[hi] > lBudget)
    ) {
      hi--;
    }
    return hi;
  };

  function evalAutoPassivesEnvelope(
    planResonances: readonly number[],
    perm: readonly number[],
    sc: CompiledSkillCombo,
  ): number {
    let lockedBits = sc.staticLockedBits;
    const checks = sc.unlock450Checks;
    for (let i = 0; i < checks.length; i++) {
      const chk = checks[i];
      if (planResonances[perm[chk.twinIdx]] < 450) {
        lockedBits |= chk.passiveBit;
      }
    }
    const ecOn = (lockedBits & PASSIVE_BIT_EC) !== 0 ? true : baseEcOn;
    const hpOn = (lockedBits & PASSIVE_BIT_HP) !== 0 ? true : baseHpOn;
    const hfOn = (lockedBits & PASSIVE_BIT_HF) !== 0 ? true : baseHfOn;
    const ebLocked = (lockedBits & PASSIVE_BIT_EB) !== 0;
    const atLocked = (lockedBits & PASSIVE_BIT_AT) !== 0;
    let bestScore = -Infinity;
    if (sc.hasLaser) {
      for (let ebI = 1; ebI >= (ebLocked ? 1 : 0); ebI--) {
        for (let atI = 1; atI >= (atLocked ? 1 : 0); atI--) {
          const s = fastEval.evalEnvelopeFast(
            envMinTwins,
            envMaxTwins,
            n,
            sc.bits,
            sc.transmuteMask,
            ebI === 1,
            atI === 1,
            hfOn,
            ecOn,
            hpOn,
          );
          if (s > bestScore) bestScore = s;
        }
      }
    } else {
      bestScore = fastEval.evalEnvelopeFast(
        envMinTwins,
        envMaxTwins,
        n,
        sc.bits,
        sc.transmuteMask,
        true,
        true,
        hfOn,
        ecOn,
        hpOn,
      );
      if (!ebLocked) {
        const s0 = fastEval.evalEnvelopeFast(
          envMinTwins,
          envMaxTwins,
          n,
          sc.bits,
          sc.transmuteMask,
          false,
          true,
          hfOn,
          ecOn,
          hpOn,
        );
        if (s0 > bestScore) bestScore = s0;
      }
    }
    return bestScore;
  }

  /** 内层 tZ：零分配自动评估外骨骼与弹药推进器开关（钻头 2 态 / 激光 4 态 / 其余 1 态） */
  function evalWithAutoPassivesFast(
    planResonances: readonly number[],
    perm: readonly number[],
    sc: CompiledSkillCombo,
  ): number {
    let lockedBits = sc.staticLockedBits;
    const checks = sc.unlock450Checks;
    for (let i = 0; i < checks.length; i++) {
      const chk = checks[i];
      if (planResonances[perm[chk.twinIdx]] < 450) {
        lockedBits |= chk.passiveBit;
      }
    }

    const ecOn = (lockedBits & PASSIVE_BIT_EC) !== 0 ? true : baseEcOn;
    const hpOn = (lockedBits & PASSIVE_BIT_HP) !== 0 ? true : baseHpOn;
    const hfOn = (lockedBits & PASSIVE_BIT_HF) !== 0 ? true : baseHfOn;
    const ebLocked = (lockedBits & PASSIVE_BIT_EB) !== 0;
    const atLocked = (lockedBits & PASSIVE_BIT_AT) !== 0;

    let bestScore = -Infinity;
    let bestEb = true;
    let bestAt = true;

    if (sc.hasLaser) {
      for (let ebI = 1; ebI >= (ebLocked ? 1 : 0); ebI--) {
        const eb = ebI === 1;
        for (let atI = 1; atI >= (atLocked ? 1 : 0); atI--) {
          const at = atI === 1;
          const s = fastEval.evalFast(
            compiledTwins,
            n,
            sc.bits,
            sc.transmuteMask,
            eb,
            at,
            hfOn,
            ecOn,
            hpOn,
          );
          if (s > bestScore) {
            bestScore = s;
            bestEb = eb;
            bestAt = at;
          }
        }
      }
    } else {
      // 全阵容评估 Exo Bracer = true / false（解决外骨骼对双绝枪/雷电态等阵容的负收益）
      bestScore = fastEval.evalFast(
        compiledTwins,
        n,
        sc.bits,
        sc.transmuteMask,
        true,
        true,
        hfOn,
        ecOn,
        hpOn,
      );
      bestEb = true;
      bestAt = true;
      if (!ebLocked) {
        const s0 = fastEval.evalFast(
          compiledTwins,
          n,
          sc.bits,
          sc.transmuteMask,
          false,
          true,
          hfOn,
          ecOn,
          hpOn,
        );
        if (s0 > bestScore) {
          bestScore = s0;
          bestEb = false;
        }
      }
    }

    lastBestEb = bestEb;
    lastBestAt = bestAt;
    lastBestEc = ecOn;
    lastBestHp = hpOn;
    lastBestHf = hfOn;
    return bestScore;
  }

  function materializeTopResult(
    score: number,
    totalChipsUsed: number,
    totalLegendsUsed: number,
    plan: Stage1FrontierPlan,
    perm: readonly number[],
    combo: readonly TechModeId[],
    ovVec: readonly number[],
    skills: readonly ActiveSkillId[],
  ): TechOptimizedBuildResult {
    return {
      score,
      chipsUsed: totalChipsUsed,
      extraLegendsUsed: totalLegendsUsed,
      parts: activeTwins.map((techId, i) => {
        const slotIdx = perm[i];
        const multChips = plan.chips[slotIdx];
        return {
          techId,
          mode: combo[i],
          rarity: twinRarities[i],
          slots: [...plan.groups[slotIdx]] as [TechSlotRarity, TechSlotRarity, TechSlotRarity],
          multChips,
          mult: getMultFromChips(multChips).mult,
          resonance: plan.resonances[slotIdx],
          overload: ovVec[i],
        };
      }),
      activeSkills: skills.slice(),
      passives: {
        'Energy Cube': lastBestEc,
        'HP Bullet': lastBestHp,
        'Exo Bracer': lastBestEb,
        'Ammo Thruster': lastBestAt,
        'HE Fuel': lastBestHf,
      },
      elapsedMs: Math.max(0, Math.round(nowMs() - startTimeMs)),
    };
  }

  let lastPartialMs = nowMs();
  let lastProgressPct = -1;
  let permCounter = 0;
  let evalYieldCounter = 0;
  const useFastTargetSig = speedMode === 'fast' && limitMode === 'basic';
  // basic 模式下 RESONANCE_TARGETS_RICH (30档) 已包含全部过载能量门槛，n<=6 时可用 30-bit 整数签名无损去重
  const useRichNumSig = !useFastTargetSig && limitMode === 'basic' && n <= 6;
  const maxOverloadCombos = runtimeProfile === 'miniapp' && speedMode === 'fast' ? 24 : 64;
  const allModeIndices = Array.from({ length: modeCombos.length }, (_, i) => i);
  const ovCandsPerTwin: number[][] = new Array(n);

  const orderedFrontier = frontier.slice().sort((a, b) => {
    const ca = a.usableChipRemainder ?? a.chipRemainder;
    const cb = b.usableChipRemainder ?? b.chipRemainder;
    return cb - ca;
  });

  const buildCachedOverloads = (
    candsPerTwin: number[][],
    remC: number,
    remL: number,
  ): CachedOverloadResult => {
    const ovs = enumerateMaximalOverloads(candsPerTwin, remC, remL, maxOverloadCombos);
    const blocks: CachedOverloadResult['blocks'] = [];
    const BLK = 8;
    for (let bStart = 0; bStart < ovs.length; bStart += BLK) {
      const bEnd = Math.min(ovs.length, bStart + BLK);
      const minOvs = new Int32Array(n).fill(18);
      const maxOvs = new Int32Array(n).fill(0);
      for (let oi = bStart; oi < bEnd; oi++) {
        const v = ovs[oi];
        for (let i = 0; i < n; i++) {
          if (v[i] < minOvs[i]) minOvs[i] = v[i];
          if (v[i] > maxOvs[i]) maxOvs[i] = v[i];
        }
      }
      blocks.push({ start: bStart, end: bEnd, minOvs, maxOvs });
    }
    return { ovs, blocks };
  };

  for (let fIdx = 0; fIdx < orderedFrontier.length; fIdx++) {
    const plan = orderedFrontier[fIdx];
    const gates = plan.resonances.map((r) => getOverloadLimitInfo(r).max);
    const notables = plan.resonances.map(getNotableBucket);
    const sigTargets = useFastTargetSig ? plan.targets : plan.targetsRich;
    const seenPermSigNum = useFastTargetSig || useRichNumSig ? new Set<number>() : null;
    const seenPermSigStr = seenPermSigNum ? null : new Set<string>();

    // 每条前沿预计算基础消耗与基础模式下的槽位过载候选，避免内层百万次重复构造
    let planBaseChips = 0;
    let planBaseLegends = 0;
    const slotSigCodes = useFastTargetSig ? new Int32Array(n) : null;
    const basicOvCands: number[][] | null = limitMode === 'basic' ? new Array(n) : null;
    const basicOvCandKey: string[] | null = limitMode === 'basic' ? new Array(n) : null;
    const planChipRem = plan.usableChipRemainder ?? plan.chipRemainder;
    const planLegRem = plan.usableLegendRemainder ?? plan.legendRemainder;
    for (let s = 0; s < n; s++) {
      planBaseChips += plan.chips[s];
      planBaseLegends += getMultFromChips(plan.chips[s]).extraLegends;
      if (slotSigCodes) slotSigCodes[s] = sigTargets[s] * 20 + gates[s];
      if (basicOvCands && basicOvCandKey) {
        const c = buildOverloadCandidates(0, 18, gates[s], planChipRem, planLegRem, n);
        basicOvCands[s] = c;
        basicOvCandKey[s] = c.join(',');
      }
    }

    // 基础模式下预计算三段式预算耦合上界档位（Band0: <=half, Band1: heavy 1..16, Band2: 17..18）
    const ovHalfCap = limitMode === 'basic' ? maxOvForBudget(18, planChipRem >> 1, planLegRem) : 18;
    const b1Min = Math.min(18, ovHalfCap + 1);
    const b1HiLimit = Math.max(ovHalfCap, 16);
    const remB1C = Math.max(0, planChipRem - RESONANCE_OVERLOAD_CHIPS_CUMULATED[b1Min]);
    const remB1L = Math.max(0, planLegRem - RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[b1Min]);
    const remB2C = Math.max(0, planChipRem - RESONANCE_OVERLOAD_CHIPS_CUMULATED[17]);
    const remB2L = Math.max(0, planLegRem - RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[17]);

    const slotMinOv = new Int32Array(n);
    const slotMaxOv = new Int32Array(n);
    const slotB0Hi = new Int32Array(n);
    const slotB1Lo = new Int32Array(n);
    const slotB1Hi = new Int32Array(n);
    const slotB1Rest = new Int32Array(n);
    const slotB2Lo = new Int32Array(n);
    const slotB2Hi = new Int32Array(n);
    const slotB2Rest = new Int32Array(n);
    const slotHasB1 = new Uint8Array(n);
    const slotHasB2 = new Uint8Array(n);
    if (basicOvCands) {
      for (let s = 0; s < n; s++) {
        const c = basicOvCands[s];
        if (c.length === 0) continue;
        const lo = c[0];
        const hi = c[c.length - 1];
        slotMinOv[s] = lo;
        slotMaxOv[s] = hi;
        slotB0Hi[s] = Math.max(lo, Math.min(hi, ovHalfCap));
        if (hi > ovHalfCap && b1Min <= Math.min(hi, b1HiLimit)) {
          slotHasB1[s] = 1;
          slotB1Lo[s] = Math.max(lo, b1Min);
          slotB1Hi[s] = Math.min(hi, b1HiLimit);
        }
        slotB1Rest[s] = Math.max(lo, Math.min(hi, maxOvForBudget(gates[s], remB1C, remB1L)));
        if (hi >= 17 && ovHalfCap < 17) {
          slotHasB2[s] = 1;
          slotB2Lo[s] = Math.max(lo, Math.max(17, b1Min));
          slotB2Hi[s] = hi;
        }
        slotB2Rest[s] = Math.max(lo, Math.min(hi, maxOvForBudget(gates[s], remB2C, remB2L)));
      }
    }

    for (let pIdx = 0; pIdx < allPerms.length; pIdx++) {
      const perm = allPerms[pIdx];
      // 按 targets/targetsRich + overloadGate 排列签名去重（targetsRich 已含全部 16 档过载门槛）
      if (seenPermSigNum) {
        let numSig = 0;
        if (slotSigCodes) {
          for (let i = 0; i < n; i++) {
            numSig = numSig * 340 + slotSigCodes[perm[i]];
          }
        } else {
          for (let i = 0; i < n; i++) {
            numSig = (numSig << 5) | sigTargets[perm[i]];
          }
        }
        if (seenPermSigNum.has(numSig)) continue;
        seenPermSigNum.add(numSig);
      } else if (seenPermSigStr) {
        let sig = '';
        for (let i = 0; i < n; i++) {
          sig += `${sigTargets[perm[i]]}:${gates[perm[i]]},`;
        }
        if (limitMode === 'advanced') {
          for (let i = 0; i < n; i++) sig += `|${plan.resonances[perm[i]]}`;
        }
        if (seenPermSigStr.has(sig)) continue;
        seenPermSigStr.add(sig);
      }

      permCounter++;
      if ((permCounter & 63) === 0) {
        const frac =
          (fIdx + (pIdx + 1) / Math.max(1, allPerms.length)) /
          Math.max(1, orderedFrontier.length);
        const pct = Math.min(99, Math.round(frac * 100));
        if (pct > lastProgressPct) {
          lastProgressPct = pct;
          onProgress?.(pct, permCounter);
        }
        const now = nowMs();
        if (onPartial && topResults.length > 0 && now - lastPartialMs >= 1200) {
          lastPartialMs = now;
          onPartial(topResults.slice());
        }
        yield;
      }

      // 粗特征键 -> 查询或计算 Top-6 形态组合（<= 6 形态时无需缓存，保留 modeBestScores 为 null 以启用全程剪枝）
      let notableNumKey = 0;
      let notableStrKey = '';
      let cachedModeIndices: number[] | undefined;
      if (modeCombos.length > 6) {
        if (topModesByNotableNum) {
          for (let i = 0; i < n; i++) notableNumKey = (notableNumKey << 3) | notables[perm[i]];
          cachedModeIndices = topModesByNotableNum.get(notableNumKey);
        } else {
          for (let i = 0; i < n; i++) notableStrKey += `${notables[perm[i]]}`;
          if (limitMode === 'advanced' && modeBounds) {
            let limitMask = 0;
            for (let i = 0; i < n; i++) {
              const res = plan.resonances[perm[i]];
              const modes = modesPerTwin[i];
              for (let mi = 0; mi < modes.length; mi++) {
                const b = modeBounds[modes[mi]];
                if (!b || (res >= b.minResonance && res <= b.maxResonance)) {
                  limitMask |= 1 << (i * 2 + mi);
                }
              }
            }
            notableStrKey += `:${limitMask}`;
          }
          cachedModeIndices = topModesByNotableStr!.get(notableStrKey);
        }
      }
      const modeIndicesToRun = cachedModeIndices ?? allModeIndices;
      const modeBestScores: Array<{ idx: number; score: number }> | null =
        modeCombos.length <= 6 || cachedModeIndices ? null : [];

      // 基础模式下若仅 1 组形态且满足标量包络条件，提前在过载构造前做排列级 3-Band 剪枝
      let precomputedBasicOvs: CachedOverloadResult | null = null;
      let precheckedSingleModeBnb = false;
      if (basicOvCands && basicOvCandKey) {
        let basicOk = true;
        for (let i = 0; i < n; i++) {
          if (basicOvCands[perm[i]].length === 0) {
            basicOk = false;
            break;
          }
        }
        if (!basicOk) continue;

        if (
          modeCombos.length === 1 &&
          topResults.length >= topN &&
          planChipRem > 0 &&
          skillCombosByModeCombo[0].length > 0
        ) {
          const combo0 = modeCombos[0];
          const scs0 = skillCombosByModeCombo[0];
          for (let i = 0; i < n; i++) {
            const s = perm[i];
            const res = plan.resonances[s];
            envMinTwins[i] = getCompiledTwin(0, i, combo0[i], res, slotMinOv[s]);
            envMaxTwins[i] = getCompiledTwin(0, i, combo0[i], res, slotB0Hi[s]);
          }
          if (fastEval.canUseScalarEnvelope(envMaxTwins, n, activeSkillBitsUnion)) {
            precheckedSingleModeBnb = true;
            let canBeat = false;
            for (let si = 0; si < scs0.length; si++) {
              if (evalAutoPassivesEnvelope(plan.resonances, perm, scs0[si]) > minTopScore) {
                canBeat = true;
                break;
              }
            }
            if (!canBeat) {
              for (let h = 0; h < n && !canBeat; h++) {
                const sh = perm[h];
                if (slotHasB1[sh]) {
                  for (let i = 0; i < n; i++) {
                    const s = perm[i];
                    const res = plan.resonances[s];
                    envMinTwins[i] = getCompiledTwin(0, i, combo0[i], res, i === h ? slotB1Lo[s] : slotMinOv[s]);
                    envMaxTwins[i] = getCompiledTwin(0, i, combo0[i], res, i === h ? slotB1Hi[s] : slotB1Rest[s]);
                  }
                  for (let si = 0; si < scs0.length; si++) {
                    if (evalAutoPassivesEnvelope(plan.resonances, perm, scs0[si]) > minTopScore) {
                      canBeat = true;
                      break;
                    }
                  }
                }
                if (!canBeat && slotHasB2[sh]) {
                  for (let i = 0; i < n; i++) {
                    const s = perm[i];
                    const res = plan.resonances[s];
                    envMinTwins[i] = getCompiledTwin(0, i, combo0[i], res, i === h ? slotB2Lo[s] : slotMinOv[s]);
                    envMaxTwins[i] = getCompiledTwin(0, i, combo0[i], res, i === h ? slotB2Hi[s] : slotB2Rest[s]);
                  }
                  for (let si = 0; si < scs0.length; si++) {
                    if (evalAutoPassivesEnvelope(plan.resonances, perm, scs0[si]) > minTopScore) {
                      canBeat = true;
                      break;
                    }
                  }
                }
              }
            }
            if (!canBeat) continue;
          }
        }

        let ovKey = `${planChipRem}:${planLegRem}`;
        for (let i = 0; i < n; i++) {
          const slotIdx = perm[i];
          ovCandsPerTwin[i] = basicOvCands[slotIdx];
          ovKey += `|${basicOvCandKey[slotIdx]}`;
        }
        let ovRes = overloadCache.get(ovKey);
        if (!ovRes) {
          ovRes = buildCachedOverloads(ovCandsPerTwin, planChipRem, planLegRem);
          if (overloadCache.size >= overloadCacheCap) overloadCache.clear();
          overloadCache.set(ovKey, ovRes);
        }
        precomputedBasicOvs = ovRes;
      }

      for (let mPos = 0; mPos < modeIndicesToRun.length; mPos++) {
        const mcIdx = modeIndicesToRun[mPos];
        const combo = modeCombos[mcIdx];
        const skillCombos = skillCombosByModeCombo[mcIdx];
        if (skillCombos.length === 0) continue;

        let ovRes: CachedOverloadResult;
        if (precomputedBasicOvs) {
          ovRes = precomputedBasicOvs;
        } else {
          // 高级模式：校验每形态谐振上下限 & 构造过载候选
          let boundsOk = true;
          let ovKey = `${planChipRem}:${planLegRem}`;
          for (let i = 0; i < n; i++) {
            const slotIdx = perm[i];
            const res = plan.resonances[slotIdx];
            const gate = gates[slotIdx];
            const bnd = modeBounds?.[combo[i]];
            const minRes = bnd?.minResonance ?? 0;
            const maxRes = bnd?.maxResonance ?? 15000;
            if (res < minRes || res > maxRes) {
              boundsOk = false;
              break;
            }
            const cands = buildOverloadCandidates(
              bnd?.minOverload ?? 0,
              bnd?.maxOverload ?? 18,
              gate,
              planChipRem,
              planLegRem,
              n,
            );
            if (cands.length === 0) {
              boundsOk = false;
              break;
            }
            ovCandsPerTwin[i] = cands;
            ovKey += `|${cands.join(',')}`;
          }
          if (!boundsOk) continue;

          let cachedOvs = overloadCache.get(ovKey);
          if (!cachedOvs) {
            cachedOvs = buildCachedOverloads(ovCandsPerTwin, planChipRem, planLegRem);
            if (overloadCache.size >= overloadCacheCap) overloadCache.clear();
            overloadCache.set(ovKey, cachedOvs);
          }
          ovRes = cachedOvs;
        }

        // 多形态（>1）基础模式下且未收集 modeBestScores 时，同样执行 3-Band 组合级上界剪枝
        let canScalarEnv = precheckedSingleModeBnb;
        if (!precheckedSingleModeBnb && !modeBestScores && topResults.length >= topN && ovRes.ovs.length > 0) {
          if (basicOvCands && planChipRem > 0) {
            for (let i = 0; i < n; i++) {
              const s = perm[i];
              const res = plan.resonances[s];
              envMinTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, slotMinOv[s]);
              envMaxTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, slotB0Hi[s]);
            }
            if (fastEval.canUseScalarEnvelope(envMaxTwins, n, activeSkillBitsUnion)) {
              canScalarEnv = true;
              let canBeat = false;
              for (let si = 0; si < skillCombos.length; si++) {
                if (evalAutoPassivesEnvelope(plan.resonances, perm, skillCombos[si]) > minTopScore) {
                  canBeat = true;
                  break;
                }
              }
              if (!canBeat) {
                for (let h = 0; h < n && !canBeat; h++) {
                  const sh = perm[h];
                  if (slotHasB1[sh]) {
                    for (let i = 0; i < n; i++) {
                      const s = perm[i];
                      const res = plan.resonances[s];
                      envMinTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, i === h ? slotB1Lo[s] : slotMinOv[s]);
                      envMaxTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, i === h ? slotB1Hi[s] : slotB1Rest[s]);
                    }
                    for (let si = 0; si < skillCombos.length; si++) {
                      if (evalAutoPassivesEnvelope(plan.resonances, perm, skillCombos[si]) > minTopScore) {
                        canBeat = true;
                        break;
                      }
                    }
                  }
                  if (!canBeat && slotHasB2[sh]) {
                    for (let i = 0; i < n; i++) {
                      const s = perm[i];
                      const res = plan.resonances[s];
                      envMinTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, i === h ? slotB2Lo[s] : slotMinOv[s]);
                      envMaxTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, i === h ? slotB2Hi[s] : slotB2Rest[s]);
                    }
                    for (let si = 0; si < skillCombos.length; si++) {
                      if (evalAutoPassivesEnvelope(plan.resonances, perm, skillCombos[si]) > minTopScore) {
                        canBeat = true;
                        break;
                      }
                    }
                  }
                }
              }
              if (!canBeat) continue;
            }
          } else {
            for (let i = 0; i < n; i++) {
              envMaxTwins[i] = getCompiledTwin(mcIdx, i, combo[i], plan.resonances[perm[i]], 0);
            }
            canScalarEnv = fastEval.canUseScalarEnvelope(envMaxTwins, n, activeSkillBitsUnion);
          }
        }

        let comboBestScore = -Infinity;
        const { ovs: ovVectors, blocks } = ovRes;

        for (let bi = 0; bi < blocks.length; bi++) {
          const blk = blocks[bi];
          if (canScalarEnv && !modeBestScores && topResults.length >= topN && blk.end - blk.start >= 3) {
            for (let i = 0; i < n; i++) {
              const res = plan.resonances[perm[i]];
              envMinTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, blk.minOvs[i]);
              envMaxTwins[i] = getCompiledTwin(mcIdx, i, combo[i], res, blk.maxOvs[i]);
            }
            let blockCanBeat = false;
            for (let si = 0; si < skillCombos.length; si++) {
              if (evalAutoPassivesEnvelope(plan.resonances, perm, skillCombos[si]) > minTopScore) {
                blockCanBeat = true;
                break;
              }
            }
            if (!blockCanBeat) continue;
          }

          for (let oi = blk.start; oi < blk.end; oi++) {
            if ((++evalYieldCounter & 511) === 0) yield;
            const ovVec = ovVectors[oi];
            let ovChips = 0;
            let ovLegends = 0;
            let skCacheKey = mcIdx;

            for (let i = 0; i < n; i++) {
              const slotIdx = perm[i];
              const ov = ovVec[i];
              ovChips += RESONANCE_OVERLOAD_CHIPS_CUMULATED[ov];
              ovLegends += RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[ov];
              skCacheKey = skCacheKey * 16 + (ov >> 1);
              compiledTwins[i] = getCompiledTwin(mcIdx, i, combo[i], plan.resonances[slotIdx], ov);
            }

            const totalChipsUsed = planBaseChips + ovChips;
            const totalLegendsUsed = planBaseLegends + ovLegends;
            const cachedSkIndices = skillReplayCache.get(skCacheKey);

            if (cachedSkIndices) {
              let bestLocal = -Infinity;
              for (let ri = 0; ri < cachedSkIndices.length; ri++) {
                const sc = skillCombos[cachedSkIndices[ri]];
                const score = evalWithAutoPassivesFast(plan.resonances, perm, sc);
                if (score > bestLocal) bestLocal = score;
                if (score > comboBestScore) comboBestScore = score;
                if (score > minTopScore) {
                  insertTopResult(
                    materializeTopResult(
                      score,
                      totalChipsUsed,
                      totalLegendsUsed,
                      plan,
                      perm,
                      combo,
                      ovVec,
                      sc.skills,
                    ),
                  );
                }
                // replayDepth = 2 早停：Top-N 已满且前 3 掩码均未破阈值
                if (ri === 2 && topResults.length >= topN && bestLocal <= minTopScore) {
                  break;
                }
              }
            } else {
              const scored: Array<{ idx: number; score: number }> = new Array(skillCombos.length);
              for (let si = 0; si < skillCombos.length; si++) {
                const sc = skillCombos[si];
                const score = evalWithAutoPassivesFast(plan.resonances, perm, sc);
                scored[si] = { idx: si, score };
                if (score > comboBestScore) comboBestScore = score;
                if (score > minTopScore) {
                  insertTopResult(
                    materializeTopResult(
                      score,
                      totalChipsUsed,
                      totalLegendsUsed,
                      plan,
                      perm,
                      combo,
                      ovVec,
                      sc.skills,
                    ),
                  );
                }
              }
              scored.sort((a, b) => b.score - a.score);
              if (skillReplayCache.size >= skillCacheCap) skillReplayCache.clear();
              skillReplayCache.set(
                skCacheKey,
                scored.slice(0, skillCacheLimit).map((x) => x.idx),
              );
            }
          }
        }

        if (modeBestScores) {
          modeBestScores.push({ idx: mcIdx, score: comboBestScore });
        }
      }

      if (modeBestScores && modeBestScores.length > 0) {
        modeBestScores.sort((a, b) => b.score - a.score);
        const top6 = modeBestScores.slice(0, 6).map((x) => x.idx);
        if (topModesByNotableNum) {
          topModesByNotableNum.set(notableNumKey, top6);
        } else {
          topModesByNotableStr!.set(notableStrKey, top6);
        }
      }
    }

    const pct = Math.min(100, Math.round(((fIdx + 1) / orderedFrontier.length) * 100));
    if (pct > lastProgressPct) {
      lastProgressPct = pct;
      onProgress?.(pct, permCounter);
    }
  }

  const totalElapsed = Math.max(0, Math.round(nowMs() - startTimeMs));
  for (const r of topResults) r.elapsedMs = totalElapsed;
  onProgress?.(100, permCounter);
  return topResults;
}

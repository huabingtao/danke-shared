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
  onProgress?: (percent: number) => void;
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

/** 单配件过载候选档位裁剪（对齐 mod 379638 u()：保留 [下界, 次高, 最高] 最多 3 档） */
function buildOverloadCandidates(
  minOv: number,
  maxOv: number,
  gate: number,
  remChips: number,
  remLegends: number,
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
  if (valid.length <= 3) return valid;
  const maxLv = valid[valid.length - 1];
  const kept = new Set<number>([valid[0], maxLv]);
  const floorKeep = maxLv === 18 ? 15 : maxLv - 1;
  for (let i = valid.length - 2; i >= 1; i--) {
    if (valid[i] >= floorKeep) {
      kept.add(valid[i]);
      if (kept.size >= 3) break;
    }
  }
  return Array.from(kept).sort((a, b) => a - b);
}

/** 极大过载组合 DFS（上限 64 组，仅输出不可再升级的极大向量） */
function enumerateMaximalOverloads(
  candsPerTwin: number[][],
  remChips: number,
  remLegends: number,
  maxCombos = 64,
): number[][] {
  const n = candsPerTwin.length;
  const out: number[][] = [];
  const picked = new Int32Array(n);
  const pickedIdx = new Int32Array(n);
  let steps = 0;
  const maxSteps = Math.max(512, maxCombos * 64);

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
      out.push(Array.from(picked));
      return;
    }

    // 逆序遍历（优先高过载）
    const arr = candsPerTwin[idx];
    for (let ci = arr.length - 1; ci >= 0; ci--) {
      const lv = arr[ci];
      const cCost = RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv];
      const lCost = RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv];
      if (cCost > chipsLeft || lCost > legLeft) continue;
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
    onProgress,
    onPartial,
  } = input;

  const n = activeTwins.length;
  if (n === 0 || frontier.length === 0) {
    onProgress?.(100);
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
  // 按 (twinIdx, modeComboIdx) 分桶的整数键编译缓存：key = resonance * 32 + overload（零字符串拼接）
  const compiledByTwinMode: Array<Map<number, CompiledTechEntry>> = Array.from(
    { length: n * modeCombos.length },
    () => new Map<number, CompiledTechEntry>(),
  );
  function getCompiledTwin(
    mcIdx: number,
    twinIdx: number,
    mode: TechModeId,
    resonance: number,
    overload: number,
  ): CompiledTechEntry {
    const bucket = compiledByTwinMode[mcIdx * n + twinIdx];
    const key = resonance * 32 + overload;
    let entry = bucket.get(key);
    if (!entry) {
      entry = fastEval.compileTech(activeTwins[twinIdx], mode, twinRarities[twinIdx], resonance, overload);
      bucket.set(key, entry);
    }
    return entry;
  }

  // 粗特征 Top-6 形态缓存（lw）
  const topModesByNotable = new Map<string, number[]>();
  // 过载极大 DFS 缓存（eS）
  const overloadCacheCap = runtimeProfile === 'web' ? 4096 : 1024;
  const overloadCache = new Map<string, number[][]>();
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

  // 复用当前双生编译数组与被动结果寄存器（零对象分配）
  const compiledTwins: CompiledTechEntry[] = new Array(n);
  let lastBestEb = true;
  let lastBestAt = true;
  let lastBestEc = baseEcOn;
  let lastBestHp = baseHpOn;
  let lastBestHf = baseHfOn;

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

    if (sc.hasDrillShot) {
      const s1 = fastEval.evalFast(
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
      bestScore = s1;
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
    } else if (sc.hasLaser) {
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
      // 对齐 sio-tools mod 379638 tZ：无钻头/激光时默认同时开启外骨骼与弹药推进器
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
  const maxOverloadCombos = runtimeProfile === 'miniapp' && speedMode === 'fast' ? 16 : 64;
  const allModeIndices = Array.from({ length: modeCombos.length }, (_, i) => i);
  const ovCandsPerTwin: number[][] = new Array(n);

  for (let fIdx = 0; fIdx < frontier.length; fIdx++) {
    const plan = frontier[fIdx];
    const gates = plan.resonances.map((r) => getOverloadLimitInfo(r).max);
    const notables = plan.resonances.map(getNotableBucket);
    const sigTargets = useFastTargetSig ? plan.targets : plan.targetsRich;
    const seenPermSigNum = useFastTargetSig ? new Set<number>() : null;
    const seenPermSigStr = useFastTargetSig ? null : new Set<string>();

    // 每条前沿预计算基础消耗与基础模式下的槽位过载候选，避免内层百万次重复构造
    let planBaseChips = 0;
    let planBaseLegends = 0;
    const slotSigCodes = useFastTargetSig ? new Int32Array(n) : null;
    const basicOvCands: number[][] | null = limitMode === 'basic' ? new Array(n) : null;
    const basicOvCandKey: string[] | null = limitMode === 'basic' ? new Array(n) : null;
    for (let s = 0; s < n; s++) {
      planBaseChips += plan.chips[s];
      planBaseLegends += getMultFromChips(plan.chips[s]).extraLegends;
      if (slotSigCodes) slotSigCodes[s] = sigTargets[s] * 20 + gates[s];
      if (basicOvCands && basicOvCandKey) {
        const c = buildOverloadCandidates(0, 18, gates[s], plan.chipRemainder, plan.legendRemainder);
        basicOvCands[s] = c;
        basicOvCandKey[s] = c.join(',');
      }
    }

    for (let pIdx = 0; pIdx < allPerms.length; pIdx++) {
      permCounter++;
      if ((permCounter & 3) === 0) {
        const now = nowMs();
        if (onPartial && topResults.length > 0 && now - lastPartialMs >= 1200) {
          lastPartialMs = now;
          onPartial(topResults.slice());
        }
        yield;
      }

      const perm = allPerms[pIdx];
      // 按 targets/targetsRich + overloadGate 排列签名去重（targets 已含 300/450 关键门槛）
      if (seenPermSigNum && slotSigCodes) {
        let numSig = 0;
        for (let i = 0; i < n; i++) {
          numSig = numSig * 340 + slotSigCodes[perm[i]];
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

      // 粗特征键 -> 查询或计算 Top-6 形态组合（高级模式附加 limitMask 防止边界冲突误缓存）
      let notableKey = '';
      for (let i = 0; i < n; i++) notableKey += `${notables[perm[i]]}`;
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
        notableKey += `:${limitMask}`;
      }
      const cachedModeIndices = topModesByNotable.get(notableKey);
      const modeIndicesToRun = cachedModeIndices ?? allModeIndices;
      const modeBestScores: Array<{ idx: number; score: number }> | null = cachedModeIndices
        ? null
        : [];

      for (let mPos = 0; mPos < modeIndicesToRun.length; mPos++) {
        const mcIdx = modeIndicesToRun[mPos];
        const combo = modeCombos[mcIdx];
        const skillCombos = skillCombosByModeCombo[mcIdx];
        if (skillCombos.length === 0) continue;

        // 校验每形态谐振上下限 & 构造过载候选
        let boundsOk = true;
        let ovKey = `${plan.chipRemainder}:${plan.legendRemainder}`;
        if (basicOvCands && basicOvCandKey) {
          for (let i = 0; i < n; i++) {
            const slotIdx = perm[i];
            const cands = basicOvCands[slotIdx];
            if (cands.length === 0) {
              boundsOk = false;
              break;
            }
            ovCandsPerTwin[i] = cands;
            ovKey += `|${basicOvCandKey[slotIdx]}`;
          }
        } else {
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
              plan.chipRemainder,
              plan.legendRemainder,
            );
            if (cands.length === 0) {
              boundsOk = false;
              break;
            }
            ovCandsPerTwin[i] = cands;
            ovKey += `|${cands.join(',')}`;
          }
        }
        if (!boundsOk) continue;

        let ovVectors = overloadCache.get(ovKey);
        if (!ovVectors) {
          ovVectors = enumerateMaximalOverloads(
            ovCandsPerTwin,
            plan.chipRemainder,
            plan.legendRemainder,
            maxOverloadCombos,
          );
          if (overloadCache.size >= overloadCacheCap) overloadCache.clear();
          overloadCache.set(ovKey, ovVectors);
        }

        let comboBestScore = -Infinity;

        for (let oi = 0; oi < ovVectors.length; oi++) {
          if ((++evalYieldCounter & 31) === 0) yield;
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

        if (modeBestScores) {
          modeBestScores.push({ idx: mcIdx, score: comboBestScore });
        }
      }

      if (modeBestScores && modeBestScores.length > 0) {
        modeBestScores.sort((a, b) => b.score - a.score);
        topModesByNotable.set(
          notableKey,
          modeBestScores.slice(0, 6).map((x) => x.idx),
        );
      }
    }

    const pct = Math.min(100, Math.round(((fIdx + 1) / frontier.length) * 100));
    if (pct !== lastProgressPct) {
      lastProgressPct = pct;
      onProgress?.(pct);
    }
  }

  const totalElapsed = Math.max(0, Math.round(nowMs() - startTimeMs));
  for (const r of topResults) r.elapsedMs = totalElapsed;
  onProgress?.(100);
  return topResults;
}

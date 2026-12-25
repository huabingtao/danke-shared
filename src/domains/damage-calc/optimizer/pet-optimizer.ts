/**
 * 《弹壳特攻队》异世宠物核心与觉醒水晶精确优化器（1:1 复刻 SIO `petsCoresOptimizer` worker）
 *
 * 核心原则（严格对齐 SIO 087cdw6aetjit.js）：
 * 1. 出战异宠与所有已有非空助战槽的物种、技能严格保持不变（绝不擅自更换出战宠或顶替玩家现有阵型）；
 * 2. 取消勾选的异宠锁定在当前星级（继续提供全局光环与觉醒矩阵计数，但不参与核心/水晶重分配）；
 * 3. 将参与优化的异宠拆分为 fixedEntries（已上阵物种，按上阵只数降序）与 freeEntries（未上阵物种）；
 * 4. 按 level10Mask(freeEntries) × firstFixedStar(0..10) 拆任务，自由宠（非 10★）强制星级非递增实现无损对称剪枝；
 * 5. 仅对“预算已耗尽（任意允许异宠再升 1★ 均超预算）”的叶节点求值；
 * 6. 同步率差分仅按出战宠自身星级变化计算（calcActiveStarSync），非出战宠升星绝不虚增同步率；
 * 7. fillNewSlots：当预算解锁了新的空助战槽（0/0/21/50/90/150 核）时，自动填入出战宠同物种并从 C(7,4)=35 组技能中暴力择优（带 512 缓存 + Top-8 精确复核）。
 */

import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
} from '../constants/gear-whitelist';
import {
  MAX_XENO_PET_STARS,
  XENO_ASSIST_SLOT_COUNT,
  XENO_PET_CORE_COST_CUMULATED,
  XENO_PET_CRYSTAL_COST_CUMULATED,
  XENO_PET_IDS,
  XENO_SKILL_IDS,
  XENO_SUPPORT_SLOTS_CORES,
  type XenoPetId,
  type XenoSkillId,
} from '../constants/pet-database';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  computeSlotStaticStats,
  createFastEvalWorkspace,
  evaluateBufferExact,
  evaluateLoadout,
  type CombatContext,
  type GearSlotState,
  type LoadoutMap,
} from '../engine/multiplier';
import {
  aggregateXenoPetStats,
  calcActiveStarSync,
  calcXenoPetResourceSummary,
  type XenoPetSlotConfig,
  type XenoPetsConfigState,
  type XenoSkillTuple,
} from '../engine/pet-eval';
import { sumThresholdStats } from '../engine/stat-vector';
import { resolveCombatRuntime } from '../engine/subsystems';
import { nowMs } from '../utils/now';
import { runGeneratorTimeSliced, type TimeSliceOptions } from './time-sliced-runner';

export interface PetOptimizeRequest {
  loadout: LoadoutMap;
  context: CombatContext;
  currentPets: XenoPetsConfigState;
  coreBudget: number;
  crystalBudget: number;
  allowedPets: readonly XenoPetId[];
  /** 是否自动填充预算新解锁的空助战槽（默认 true，对齐 SIO fillNewSlots） */
  fillNewSlots?: boolean;
  /** 可选最低核心消耗过滤（默认 0） */
  minCores?: number;
  topN?: number;
}

export interface PetOptimizeProgress {
  phase: 'seed' | 'search' | 'polish';
  percent: number;
  evaluated: number;
  elapsedMs: number;
}

export interface PetOptimizeFilledSlot {
  /** 助战槽下标（0..5，对应界面助战位 1..6） */
  slotIndex: number;
  petId: XenoPetId;
  skills: XenoSkillTuple;
}

export interface PetOptimizePlan {
  rank: number;
  pets: XenoPetsConfigState;
  usedCores: number;
  usedCrystals: number;
  unlockedAssistSlots: number;
  multiplier: number;
  gainPercent: number;
  activePetId: XenoPetId;
  activeStars: number;
  /** 本方案中自动填充的新解锁空助战槽列表 */
  filledSlots: PetOptimizeFilledSlot[];
}

export interface PetOptimizeResult {
  baseMultiplier: number;
  plans: PetOptimizePlan[];
  elapsedMs: number;
  evaluatedCount: number;
  isUnderCurrentBudget?: boolean;
  fastMode?: boolean;
}

/** 预生成全部 C(7,4) = 35 组互不相同的 4 技能组合（1:1 对齐 SIO eg） */
const ALL_SKILL_COMBOS_35: readonly XenoSkillTuple[] = (() => {
  const out: XenoSkillTuple[] = [];
  const list = XENO_SKILL_IDS;
  for (let a = 0; a < list.length; a++) {
    for (let b = a + 1; b < list.length; b++) {
      for (let c = b + 1; c < list.length; c++) {
        for (let d = c + 1; d < list.length; d++) {
          out.push([list[a], list[b], list[c], list[d]]);
        }
      }
    }
  }
  return out;
})();

const KEY_STAR_MILESTONES: readonly number[] = [0, 1, 2, 3, 4, 6, 8, 9, 10];
const MAX_FAST_MODE_FIXED = 5;

function calcBudgetUsage(stars: Record<XenoPetId, number>): { cores: number; crystals: number } {
  let cores = 0;
  let crystals = 0;
  for (const id of XENO_PET_IDS) {
    const s = stars[id] ?? 0;
    cores += XENO_PET_CORE_COST_CUMULATED[s] ?? 0;
    crystals += XENO_PET_CRYSTAL_COST_CUMULATED[s] ?? 0;
  }
  return { cores, crystals };
}

function calcUnlockedAssistSlots(totalCores: number): number {
  let count = 0;
  while (
    count < XENO_SUPPORT_SLOTS_CORES.length &&
    XENO_SUPPORT_SLOTS_CORES[count] <= totalCores
  ) {
    count++;
  }
  return count;
}

function computeActiveSyncOverride(
  basePets: XenoPetsConfigState,
  activePetId: XenoPetId,
  baseActiveStarSync: number,
  candStars: Record<XenoPetId, number>,
): number | null {
  if (basePets.syncRateOverride === null) return null;
  const delta = calcActiveStarSync(candStars, activePetId) - baseActiveStarSync;
  if (delta === 0) return basePets.syncRateOverride;
  return Math.max(0, Math.min(999, Math.round(basePets.syncRateOverride + delta)));
}

function clonePetsWithOverrides(
  basePets: XenoPetsConfigState,
  activePetId: XenoPetId,
  stars: Record<XenoPetId, number>,
  filledSlots: readonly PetOptimizeFilledSlot[],
  syncRateOverride: number | null,
): XenoPetsConfigState {
  const assists = basePets.assists.map((a) => ({
    petId: a.petId,
    skills: [...a.skills] as XenoSkillTuple,
  })) as XenoPetsConfigState['assists'];
  for (const f of filledSlots) {
    if (f.slotIndex >= 0 && f.slotIndex < XENO_ASSIST_SLOT_COUNT) {
      assists[f.slotIndex] = {
        petId: f.petId,
        skills: [...f.skills] as XenoSkillTuple,
      };
    }
  }
  return {
    active: {
      petId: activePetId,
      skills: [...basePets.active.skills] as XenoSkillTuple,
    },
    assists,
    stars: { ...stars },
    syncRateOverride,
  };
}

/**
 * 为结果去重生成对称归一化签名：
 * 固定宠与锁定宠按各自物种星级精确区分，自由未上阵宠（非 10★）按星级降序排列，
 * 避免“噗噗豚3/雪炮2”与“噗噗豚2/雪炮3”这类完全等价的噪声方案挤占 Top-5。
 */
function makeSymmetryPlanKey(
  stars: Record<XenoPetId, number>,
  fixedEntries: readonly XenoPetId[],
  lockedEntries: readonly XenoPetId[],
  freeEntries: readonly XenoPetId[],
  filledSlots: readonly PetOptimizeFilledSlot[],
): string {
  const fixedPart = fixedEntries.map((id) => `${id}:${stars[id] ?? 0}`).join(',');
  const lockedPart = lockedEntries.map((id) => `${id}:${stars[id] ?? 0}`).join(',');
  const freeFull: string[] = [];
  const freeSub: number[] = [];
  for (const id of freeEntries) {
    const s = stars[id] ?? 0;
    if (s >= MAX_XENO_PET_STARS) freeFull.push(id);
    else if (s > 0) freeSub.push(s);
  }
  freeSub.sort((a, b) => b - a);
  const fillPart = filledSlots.map((f) => `${f.slotIndex}:${f.skills.join('/')}`).join(';');
  return `${fixedPart}|${lockedPart}|${freeFull.join(',')}|${freeSub.join(',')}|${fillPart}`;
}

interface RawHeapEntry {
  stars: Record<XenoPetId, number>;
  usedCores: number;
  usedCrystals: number;
  unlockedAssistSlots: number;
  multiplier: number;
  filledSlots: PetOptimizeFilledSlot[];
  isBaseline?: boolean;
}

function* petOptimizerGenerator(
  req: PetOptimizeRequest,
  onProgress?: (p: PetOptimizeProgress) => void,
): Generator<void, PetOptimizeResult, void> {
  const t0 = nowMs();
  const topN = Math.max(1, Math.min(8, req.topN ?? 5));
  const coreBudget = Math.max(0, Math.floor(req.coreBudget || 0));
  const crystalBudget = Math.max(0, Math.floor(req.crystalBudget || 0));
  const minCores = Math.max(0, Math.floor(req.minCores || 0));
  const fillNewSlots = req.fillNewSlots ?? true;
  const allowedList = req.allowedPets.filter((id) => XENO_PET_IDS.includes(id));
  const allowedSet = new Set<XenoPetId>(allowedList);

  const profile = req.context.accountProfile;
  const twValues = profile?.meta?.teamwork ? Object.values(profile.meta.teamwork) : undefined;

  const baseUsage = calcBudgetUsage(req.currentPets.stars);
  const isUnderCurrentBudget =
    coreBudget < baseUsage.cores || crystalBudget < baseUsage.crystals;

  const evalPetsExact = (pets: XenoPetsConfigState): number => {
    const nextCtx: CombatContext = {
      ...req.context,
      accountProfile: req.context.accountProfile
        ? {
            ...req.context.accountProfile,
            xenoPets: pets,
          }
        : undefined,
    };
    return evaluateLoadout(req.loadout, nextCtx).multiplier;
  };

  const baseMultiplier = evalPetsExact(req.currentPets);

  // 确定出战异宠：严格固定玩家当前出战宠（仅在当前尚未选择出战宠时兜底取勾选列表首位）
  const activeId: XenoPetId | null = req.currentPets.active.petId ?? allowedList[0] ?? null;
  if (!activeId || allowedList.length === 0) {
    return {
      baseMultiplier,
      plans: [],
      elapsedMs: nowMs() - t0,
      evaluatedCount: 1,
      isUnderCurrentBudget,
    };
  }

  // 预编译零分配快速异宠求值器（装备 / 科技 / 特工 / 收藏品全部预烘焙一次）
  const ctxNoPets: CombatContext = {
    ...req.context,
    accountProfile: req.context.accountProfile
      ? {
          ...req.context.accountProfile,
          xenoPets: undefined,
        }
      : undefined,
  };
  const rtNoPets = resolveCombatRuntime(ctxNoPets);
  const slotsArr: GearSlotState[] = GEAR_SLOT_ORDER.map((s) => req.loadout[s]);
  const isSSNeck = req.loadout.Necklace.gearId === 'Judgment Necklace';
  const baseBuf = createStatBuffer();
  for (const [k, v] of Object.entries(rtNoPets.baseStaticStats)) {
    if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
  }
  let totalChaosStars = 0;
  for (const s of slotsArr) {
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS' || s.stashChaos) {
      totalChaosStars += Math.min(10, Math.max(0, s.c));
    }
    const slotStats = computeSlotStaticStats(s, ctxNoPets, rtNoPets);
    for (const [k, v] of Object.entries(slotStats)) {
      if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }
  const weaponGear = WHITELISTED_GEARS[req.loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }
  const elaineResDmg = baseBuf[STAT_INDEX.elaineXenoResDamage] ?? 0;
  const lmeXenoResDmg =
    req.context.gameMode === 'lme2' ? (profile?.lmeStatsOverrides?.xenoResDamage ?? 0) : 0;
  const heroResDmgForNeck =
    (baseBuf[STAT_INDEX.xenoResDamage] ?? 0) + elaineResDmg * (isSSNeck ? 1.2 : 1) + lmeXenoResDmg;

  let aprilSplinterSync = 0;
  if (profile?.heroes) {
    const activeTw = new Set<string>(twValues ?? []);
    if (profile.meta?.mainHero) activeTw.add(profile.meta.mainHero);
    for (const hid of ['April', 'Splinter'] as const) {
      if (!activeTw.has(hid)) continue;
      const st = profile.heroes[hid]?.stars ?? 0;
      if (st >= 7) aprilSplinterSync += 10;
      if (st >= 8) aprilSplinterSync += 10;
      if (st >= 10) aprilSplinterSync += 10;
      if (st >= 12) aprilSplinterSync += 20;
    }
  }
  const externalSyncBase = (baseBuf[STAT_INDEX.xenoSyncRate] ?? 0) + aprilSplinterSync;
  const colResDur = baseBuf[STAT_INDEX.xenoResDuration] ?? 0;
  const scratchBuf = createStatBuffer();
  const fastWs = createFastEvalWorkspace();

  const evalPetsFast = (pets: XenoPetsConfigState): number => {
    scratchBuf.set(baseBuf);
    if (pets.active.petId) {
      const petStats = aggregateXenoPetStats(pets, {
        heroXenoResDamage: heroResDmgForNeck,
        externalSyncRate: externalSyncBase,
        collectibleXenoResDuration: colResDur,
        mainHero: profile?.meta?.mainHero,
        heroes: profile?.heroes,
        teamwork: twValues,
      });
      for (const [k, v] of Object.entries(petStats)) {
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        const idx = STAT_INDEX[k as StatKey];
        if (k === 'xenoSyncRate') {
          scratchBuf[idx] = v;
        } else {
          scratchBuf[idx] += v;
        }
      }
    }
    return evaluateBufferExact(scratchBuf, slotsArr, totalChaosStars, rtNoPets, fastWs);
  };

  // 1. 拆分：lockedEntries（未勾选，锁定原星级）、fixedEntries（已上阵，按只数降序）、freeEntries（未上阵）
  const lockedEntries: XenoPetId[] = XENO_PET_IDS.filter((id) => !allowedSet.has(id));
  const deployCount = (id: XenoPetId): number => {
    let cnt = id === activeId ? 1 : 0;
    for (const a of req.currentPets.assists) {
      if (a.petId === id) cnt++;
    }
    return cnt;
  };
  const fixedEntries: XenoPetId[] = [];
  const freeEntries: XenoPetId[] = [];
  for (const id of allowedList) {
    if (deployCount(id) > 0) fixedEntries.push(id);
    else freeEntries.push(id);
  }
  fixedEntries.sort((a, b) => deployCount(b) - deployCount(a));

  // 计算锁定宠物的固定核心与水晶消耗
  let lockedCores = 0;
  let lockedCrystals = 0;
  const workStars = {} as Record<XenoPetId, number>;
  for (const id of XENO_PET_IDS) {
    if (allowedSet.has(id)) {
      workStars[id] = 0;
    } else {
      const s = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(req.currentPets.stars[id] ?? 0)));
      workStars[id] = s;
      lockedCores += XENO_PET_CORE_COST_CUMULATED[s] ?? 0;
      lockedCrystals += XENO_PET_CRYSTAL_COST_CUMULATED[s] ?? 0;
    }
  }

  const baseActiveStarSync = calcActiveStarSync(req.currentPets.stars, activeId);

  // 可变工作态阵容对象（供热路径零分配评估）
  const workAssists = req.currentPets.assists.map((a) => ({
    petId: a.petId,
    skills: [...a.skills] as XenoSkillTuple,
  })) as XenoPetsConfigState['assists'];
  const workPets: XenoPetsConfigState = {
    active: {
      petId: activeId,
      skills: [...req.currentPets.active.skills] as XenoSkillTuple,
    },
    assists: workAssists,
    stars: workStars,
    syncRateOverride: req.currentPets.syncRateOverride,
  };

  // 找出玩家当前为空的助战槽下标（0..5），用于 fillNewSlots
  const emptyAssistIndices: number[] = fillNewSlots
    ? workAssists
        .map((a, idx) => (a.petId === null ? idx : -1))
        .filter((idx) => idx >= 0)
    : [];

  // 35 组技能暴力择优 + 512 缓存（1:1 复刻 SIO eh / eE）
  let evaluatedCount = 1;
  const skillCacheByLineup = new Map<string, XenoSkillTuple>();
  const skillCacheByActiveStar = new Map<number, XenoSkillTuple>();

  const pickBestSkillsExactForSlot = (slotIndex: number): XenoSkillTuple => {
    const prev = workAssists[slotIndex];
    let bestCombo: XenoSkillTuple = ALL_SKILL_COMBOS_35[0];
    let bestMult = -Infinity;
    for (let i = 0; i < ALL_SKILL_COMBOS_35.length; i++) {
      const combo = ALL_SKILL_COMBOS_35[i];
      workAssists[slotIndex] = { petId: activeId, skills: combo };
      const m = evalPetsFast(workPets);
      evaluatedCount++;
      if (m > bestMult) {
        bestMult = m;
        bestCombo = combo;
      }
    }
    workAssists[slotIndex] = prev;
    return bestCombo;
  };

  const pickBestSkillsCached = (slotIndex: number, unlockedSlots: number): XenoSkillTuple => {
    const activeStar = workStars[activeId] ?? 0;
    let sig = `${slotIndex}|${activeStar}`;
    for (let i = 0; i < unlockedSlots; i++) {
      const pid = workAssists[i]?.petId;
      sig += `,${pid ? (workStars[pid] ?? 0) : -1}`;
    }
    const hit = skillCacheByLineup.get(sig);
    if (hit) return hit;
    const starHit = skillCacheByActiveStar.get(activeStar);
    if (starHit && skillCacheByLineup.size >= 512) return starHit;
    const best = pickBestSkillsExactForSlot(slotIndex);
    if (skillCacheByLineup.size < 512) skillCacheByLineup.set(sig, best);
    if (!starHit) skillCacheByActiveStar.set(activeStar, best);
    return best;
  };

  // Top-K 最小堆（容量 8，1:1 对齐 SIO er）
  const HEAP_CAP = Math.max(8, topN + 3);
  const heap: RawHeapEntry[] = [];
  const tryPushHeap = (entry: RawHeapEntry) => {
    if (heap.length < HEAP_CAP) {
      heap.push(entry);
      return;
    }
    let minIdx = 0;
    for (let i = 1; i < heap.length; i++) {
      if (heap[i].multiplier < heap[minIdx].multiplier) minIdx = i;
    }
    if (entry.multiplier > heap[minIdx].multiplier) {
      heap[minIdx] = entry;
    }
  };

  // 保底纳入当前配置（若当前配置在预算内），保证 Top-1 绝不弱于当前倍率
  if (
    req.currentPets.active.petId &&
    baseUsage.cores <= coreBudget &&
    baseUsage.crystals <= crystalBudget
  ) {
    const resSum = calcXenoPetResourceSummary(req.currentPets.stars);
    tryPushHeap({
      stars: { ...req.currentPets.stars },
      usedCores: baseUsage.cores,
      usedCrystals: baseUsage.crystals,
      unlockedAssistSlots: resSum.unlockedAssistSlots,
      multiplier: baseMultiplier,
      filledSlots: [],
      isBaseline: true,
    });
  }

  onProgress?.({ phase: 'seed', percent: 5, evaluated: evaluatedCount, elapsedMs: nowMs() - t0 });
  yield;

  const allMutable = [...fixedEntries, ...freeEntries];
  const coreCost = XENO_PET_CORE_COST_CUMULATED;
  const cryCost = XENO_PET_CRYSTAL_COST_CUMULATED;

  const canUpgradeAny = (usedCores: number, usedCrystals: number): boolean => {
    for (let i = 0; i < allMutable.length; i++) {
      const s = workStars[allMutable[i]];
      if (s >= MAX_XENO_PET_STARS) continue;
      const nc = usedCores + coreCost[s + 1] - coreCost[s];
      const nk = usedCrystals + cryCost[s + 1] - cryCost[s];
      if (nc <= coreBudget && nk <= crystalBudget) return true;
    }
    return false;
  };

  const evaluateLeaf = (usedCores: number, usedCrystals: number) => {
    if (usedCores < minCores) return;
    if (canUpgradeAny(usedCores, usedCrystals)) return;

    workPets.syncRateOverride = computeActiveSyncOverride(
      req.currentPets,
      activeId,
      baseActiveStarSync,
      workStars,
    );

    const unlocked = calcUnlockedAssistSlots(usedCores);
    let filled: PetOptimizeFilledSlot[] | null = null;
    if (emptyAssistIndices.length > 0) {
      for (let i = 0; i < emptyAssistIndices.length; i++) {
        const sIdx = emptyAssistIndices[i];
        if (sIdx >= unlocked) break;
        const bestCombo = pickBestSkillsCached(sIdx, unlocked);
        workAssists[sIdx] = { petId: activeId, skills: bestCombo };
        (filled ??= []).push({
          slotIndex: sIdx,
          petId: activeId,
          skills: [...bestCombo] as XenoSkillTuple,
        });
      }
    }

    const mult = evalPetsFast(workPets);
    evaluatedCount++;

    if (filled) {
      for (let i = 0; i < filled.length; i++) {
        const sIdx = filled[i].slotIndex;
        workAssists[sIdx] = { petId: null, skills: [null, null, null, null] };
      }
    }

    tryPushHeap({
      stars: { ...workStars },
      usedCores,
      usedCrystals,
      unlockedAssistSlots: unlocked,
      multiplier: mult,
      filledSlots: filled ?? [],
    });
  };

  // 当已上阵的不同物种 >= 5 种时自动切换关键星级档位（fastMode）防止组合爆炸
  const fastMode = fixedEntries.length >= MAX_FAST_MODE_FIXED;
  const fixedStarChoices: readonly number[] = fastMode
    ? KEY_STAR_MILESTONES
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  // 2. 构建任务列表：level10Mask(freeEntries) × firstFixedStar
  interface OptTask {
    level10Mask: number;
    firstFixedStar: number;
  }
  const tasks: OptTask[] = [];
  const maskCount = 1 << freeEntries.length;
  const firstFixedChoices = fixedEntries.length > 0 ? fixedStarChoices : [0];
  for (let mask = 0; mask < maskCount; mask++) {
    for (let fi = 0; fi < firstFixedChoices.length; fi++) {
      tasks.push({ level10Mask: mask, firstFixedStar: firstFixedChoices[fi] });
    }
  }

  const maxCore10 = coreCost[MAX_XENO_PET_STARS];
  const maxCry10 = cryCost[MAX_XENO_PET_STARS];
  const maxCore9 = coreCost[MAX_XENO_PET_STARS - 1];

  // 3. 逐任务执行对称剪枝全枚举（时间片让出）
  for (let ti = 0; ti < tasks.length; ti++) {
    const { level10Mask, firstFixedStar } = tasks[ti];
    const fullFree: XenoPetId[] = [];
    const subFree: XenoPetId[] = [];
    for (let i = 0; i < freeEntries.length; i++) {
      if ((level10Mask >>> i) & 1) fullFree.push(freeEntries[i]);
      else subFree.push(freeEntries[i]);
    }

    const hasFixed = fixedEntries.length > 0;
    const initCores =
      lockedCores + fullFree.length * maxCore10 + (hasFixed ? coreCost[firstFixedStar] : 0);
    const initCrystals =
      lockedCrystals + fullFree.length * maxCry10 + (hasFixed ? cryCost[firstFixedStar] : 0);
    const maxReachableCores =
      initCores +
      (hasFixed ? (fixedEntries.length - 1) * maxCore10 : 0) +
      subFree.length * maxCore9;

    if (initCores > coreBudget || initCrystals > crystalBudget || maxReachableCores < minCores) {
      continue;
    }

    for (let i = 0; i < fullFree.length; i++) workStars[fullFree[i]] = MAX_XENO_PET_STARS;
    for (let i = 0; i < subFree.length; i++) workStars[subFree[i]] = 0;
    if (hasFixed) workStars[fixedEntries[0]] = firstFixedStar;

    const totalDepth = fixedEntries.length + subFree.length;

    const dfs = (depth: number, usedC: number, usedK: number, prevSubStar: number) => {
      if (depth === totalDepth) {
        evaluateLeaf(usedC, usedK);
        return;
      }
      if (depth < fixedEntries.length) {
        const pid = fixedEntries[depth];
        for (let si = 0; si < fixedStarChoices.length; si++) {
          const s = fixedStarChoices[si];
          const nc = usedC + coreCost[s];
          if (nc > coreBudget) break;
          const nk = usedK + cryCost[s];
          if (nk > crystalBudget) break;
          workStars[pid] = s;
          dfs(depth + 1, nc, nk, prevSubStar);
        }
        workStars[pid] = 0;
      } else {
        const subIdx = depth - fixedEntries.length;
        const pid = subFree[subIdx];
        const maxStar = subIdx === 0 ? MAX_XENO_PET_STARS - 1 : prevSubStar;
        const isLast = depth === totalDepth - 1;
        for (let s = maxStar; s >= 0; s--) {
          const nc = usedC + coreCost[s];
          if (nc > coreBudget) continue;
          const nk = usedK + cryCost[s];
          if (nk > crystalBudget) continue;
          workStars[pid] = s;
          dfs(depth + 1, nc, nk, s);
          // 最后一个未上阵自由宠按从高到低枚举：一旦放得下最高星级，低星必然被支配（1:1 SIO L944-950）
          if (isLast) break;
        }
        workStars[pid] = 0;
      }
    };

    dfs(hasFixed ? 1 : 0, initCores, initCrystals, MAX_XENO_PET_STARS - 1);

    for (let i = 0; i < fullFree.length; i++) workStars[fullFree[i]] = 0;
    if (hasFixed) workStars[fixedEntries[0]] = 0;

    if (ti % 4 === 0 || ti === tasks.length - 1) {
      onProgress?.({
        phase: 'search',
        percent: Math.min(88, Math.round(5 + ((ti + 1) / Math.max(1, tasks.length)) * 83)),
        evaluated: evaluatedCount,
        elapsedMs: nowMs() - t0,
      });
      yield;
    }
  }

  onProgress?.({ phase: 'polish', percent: 90, evaluated: evaluatedCount, elapsedMs: nowMs() - t0 });
  yield;

  // 4. 精确复核 Top 堆（1:1 SIO eR：对每个候选无缓存重选新填充槽最优技能 + 用完整 evaluateLoadout 复核倍率）
  const refined: RawHeapEntry[] = heap.map((entry) => {
    if (entry.isBaseline || entry.filledSlots.length === 0) {
      return entry;
    }
    for (const id of XENO_PET_IDS) workStars[id] = entry.stars[id] ?? 0;
    workPets.syncRateOverride = computeActiveSyncOverride(
      req.currentPets,
      activeId,
      baseActiveStarSync,
      workStars,
    );
    const exactFilled: PetOptimizeFilledSlot[] = [];
    for (let i = 0; i < entry.filledSlots.length; i++) {
      const sIdx = entry.filledSlots[i].slotIndex;
      const bestCombo = pickBestSkillsExactForSlot(sIdx);
      workAssists[sIdx] = { petId: activeId, skills: bestCombo };
      exactFilled.push({
        slotIndex: sIdx,
        petId: activeId,
        skills: [...bestCombo] as XenoSkillTuple,
      });
    }
    const mult = evalPetsFast(workPets);
    evaluatedCount++;
    for (let i = 0; i < exactFilled.length; i++) {
      workAssists[exactFilled[i].slotIndex] = { petId: null, skills: [null, null, null, null] };
    }
    return {
      ...entry,
      filledSlots: exactFilled,
      multiplier: mult,
    };
  });

  // 按综合倍率降序、同倍率优先消耗更少排序，并按对称签名去重取 Top-N
  refined.sort((a, b) => {
    if (Math.abs(b.multiplier - a.multiplier) > 1e-9) return b.multiplier - a.multiplier;
    if (a.usedCores !== b.usedCores) return a.usedCores - b.usedCores;
    return a.usedCrystals - b.usedCrystals;
  });

  const picked: RawHeapEntry[] = [];
  const seenSig = new Set<string>();
  for (const item of refined) {
    const sig = makeSymmetryPlanKey(
      item.stars,
      fixedEntries,
      lockedEntries,
      freeEntries,
      item.filledSlots,
    );
    if (seenSig.has(sig)) continue;
    seenSig.add(sig);
    picked.push(item);
    if (picked.length >= topN) break;
  }

  const plans: PetOptimizePlan[] = picked.map((item, idx) => {
    const syncOverride = item.isBaseline
      ? req.currentPets.syncRateOverride
      : computeActiveSyncOverride(req.currentPets, activeId, baseActiveStarSync, item.stars);
    const petsState = item.isBaseline
      ? req.currentPets
      : clonePetsWithOverrides(
          req.currentPets,
          activeId,
          item.stars,
          item.filledSlots,
          syncOverride,
        );
    const exactMult = evalPetsExact(petsState);
    return {
      rank: idx + 1,
      pets: petsState,
      usedCores: item.usedCores,
      usedCrystals: item.usedCrystals,
      unlockedAssistSlots: item.unlockedAssistSlots,
      multiplier: exactMult,
      gainPercent:
        baseMultiplier > 0 ? ((exactMult - baseMultiplier) / baseMultiplier) * 100 : 0,
      activePetId: activeId,
      activeStars: petsState.stars[activeId] ?? 0,
      filledSlots: item.filledSlots,
    };
  });

  // 最终再按精确倍率排一次，避免快评与全评微小浮点差异导致排序倒挂
  plans.sort((a, b) => {
    if (Math.abs(b.multiplier - a.multiplier) > 1e-9) return b.multiplier - a.multiplier;
    if (a.usedCores !== b.usedCores) return a.usedCores - b.usedCores;
    return a.usedCrystals - b.usedCrystals;
  });
  plans.forEach((p, i) => {
    p.rank = i + 1;
  });

  onProgress?.({
    phase: 'polish',
    percent: 100,
    evaluated: evaluatedCount,
    elapsedMs: nowMs() - t0,
  });

  return {
    baseMultiplier,
    plans,
    elapsedMs: Math.round((nowMs() - t0) * 100) / 100,
    evaluatedCount,
    isUnderCurrentBudget,
    fastMode,
  };
}

/**
 * 同步版本异世宠物优化器（用于单元测试与服务端快速调用）
 */
export function runPetOptimizer(req: PetOptimizeRequest): PetOptimizeResult {
  const gen = petOptimizerGenerator(req);
  let step = gen.next();
  while (!step.done) {
    step = gen.next();
  }
  return step.value;
}

/**
 * 时间片异步版本异世宠物优化器（供小程序/Web UI 使用，支持进度回调、暂停与取消）
 */
export async function runPetOptimizerAsync(
  req: PetOptimizeRequest,
  options: TimeSliceOptions & { onProgress?: (p: PetOptimizeProgress) => void } = {},
): Promise<PetOptimizeResult | null> {
  return runGeneratorTimeSliced(
    () => petOptimizerGenerator(req, options.onProgress),
    options,
  );
}

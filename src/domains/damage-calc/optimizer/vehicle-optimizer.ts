/**
 * 《弹壳特攻队》载具跨车分配、棋盘拼图与理想洗练联合优化器
 *
 * 架构要点：
 * 1. 支持单车锁定与多车全局对比（最多 5 辆已解锁实盘车，仅汇总车自动冻结不参与搬动）。
 * 2. 每种出战候选生成多条跨车分配路径：当前实盘、横线优先+同步率降序、纯同步权重降序（支持 4★+/8★ 传奇副车 1.12x~2.00x > 1.00x），
 *    并在拼图后执行同形跨车升级件互换（不破坏横线的前提下把高品件移到高同步权重车）。
 * 3. 洗练层复用 Float64Array 工作区 + evaluateBufferExact 零分配快速求值（每次试算后撤销写入），
 *    仅对紫及以上可洗槽位执行：边际贪心 → 单槽 1-Opt → 双槽 2-Opt → 末世战马 8 线中毒门槛成组跃迁，
 *    最后用完整 evaluateDamageSnapshot 复算终分。
 * 4. 合作式 12ms 时间片异步执行，支持暂停、取消与预算内提前返回最佳合法解。
 */

import { GEAR_SLOT_ORDER, WHITELISTED_GEARS } from '../constants/gear-whitelist';
import {
  ALL_MOUNT_IDS,
  MOUNT_DATABASE,
  MOUNT_PART_QUALITY_DATABASE,
  MOUNT_PART_QUALITY_RANK,
  MOUNT_PART_SHAPES,
  MOUNT_PART_STAT_KEYS,
  calcDoomsteedLine8BossBonus,
  evaluateActiveMountLinesAndSkill,
  getMountStarMaxLines,
  getMountSyncRate,
  type MountId,
  type MountPartQuality,
  type MountPartShape,
  type MountPartStatKey,
} from '../constants/mount-database';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  aggregateMountStats,
  computeMountTotalFixedAtk,
  deriveMountInventory,
  validateMountBoard,
  type MountBoardPlacement,
  type MountPartInstance,
  type MountVehicleState,
  type MountsConfigState,
} from '../engine/mount-eval';
import {
  computeSlotStaticStats,
  createFastEvalWorkspace,
  evaluateBufferExact,
  type CombatContext,
  type GearSlotState,
  type LoadoutMap,
} from '../engine/multiplier';
import { resolveCombatRuntime, type ResolvedCombatRuntime } from '../engine/subsystems';
import { sumThresholdStats } from '../engine/stat-vector';
import { evaluateDamageSnapshot } from '../state/schema';
import { nowMs } from '../utils/now';
import { runGeneratorTimeSliced } from './time-sliced-runner';
import { packMountBoard } from './vehicle-packer';

export interface VehicleRerollGroup {
  mountId: MountId;
  quality: MountPartQuality;
  targetStat: MountPartStatKey;
  count: number;
  partIds: string[];
}

export interface VehicleOptimizePlan {
  id: string;
  activeMountId: MountId;
  strategyLabel: string;
  /** 仅含物理摆放变动（保留零件原词条）的状态 */
  physicalMounts: MountsConfigState;
  /** 含理想洗练目标词条的预览状态（确认完成洗练前不覆盖实际库存） */
  idealMounts: MountsConfigState;
  actualFullLines: number;
  effectiveLines: number;
  damage: number;
  multiplier: number;
  /** 相对当前基线的提升百分比（缺少完整当前基线时为 null） */
  gainPercent: number | null;
  rerollSummary: VehicleRerollGroup[];
  /** 相对当前盘面发生位置/归属变动的零件数量 */
  changedCount: number;
  isEstimated: boolean;
  budgetReached: boolean;
  /** 快速求值与完整引擎终分的最大相对误差（供测试校验一致性） */
  fastVsFullRelError: number;
}

export interface VehicleOptimizeProgress {
  phase: 'pack' | 'reroll' | 'verify' | 'done';
  percent: number;
  evaluatedCandidates: number;
  elapsedMs: number;
}

export interface VehicleOptimizeResult {
  plans: VehicleOptimizePlan[];
  baselineDamage: number | null;
  baselineMultiplier: number | null;
  participatingMounts: MountId[];
  frozenSummaryMounts: MountId[];
  totalInventoryCount: number;
  budgetReached: boolean;
  elapsedMs: number;
}

export interface VehicleOptimizeRequest {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  currentMounts: MountsConfigState;
  /** null/undefined 表示多车全局对比；指定 MountId 表示锁定该车出战 */
  lockedActiveMountId?: MountId | null;
  /** 每张棋盘的确定性搜索节点上限（默认 3000） */
  perBoardMaxNodes?: number;
  /** 副车累计搜索时间预算（ms，0 表示仅按节点预算） */
  subMountBudgetMs?: number;
  /** 合作式时间片目标（默认 12ms） */
  chunkMs?: number;
  isCancelled?: () => boolean;
  isPaused?: () => boolean;
  onProgress?: (progress: VehicleOptimizeProgress) => void;
}

const PART_STAT_TO_STAT_INDEX: readonly number[] = MOUNT_PART_STAT_KEYS.map(
  (k) => STAT_INDEX[k],
);
const POISONED_PART_IDX = MOUNT_PART_STAT_KEYS.indexOf('poisoned');
const BOSS_STAT_IDX = STAT_INDEX.damageBoss;

interface CompiledNonMountBase {
  rt: ResolvedCombatRuntime;
  slots: readonly GearSlotState[];
  totalChaosStars: number;
  baseBuf: Float64Array;
  externalPoisonedPercent: number;
}

function compileNonMountBase(
  loadout: LoadoutMap,
  baseContext: CombatContext,
  frozenMounts: MountsConfigState,
): CompiledNonMountBase {
  const ctxFrozen: CombatContext = {
    ...baseContext,
    accountProfile: baseContext.accountProfile
      ? {
          ...baseContext.accountProfile,
          mountsConfig: frozenMounts,
        }
      : undefined,
  };
  const rt = resolveCombatRuntime(ctxFrozen);
  const slots = GEAR_SLOT_ORDER.map((s) => loadout[s]);
  const baseBuf = createStatBuffer();
  for (const [k, v] of Object.entries(rt.baseStaticStats)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }
  let totalChaosStars = 0;
  for (const slotState of slots) {
    const gear = WHITELISTED_GEARS[slotState.gearId];
    if (gear?.rarity === 'SS' || slotState.stashChaos) {
      totalChaosStars += Math.min(10, Math.max(0, slotState.c));
    }
    const slotStats = computeSlotStaticStats(slotState, ctxFrozen, rt);
    for (const [k, v] of Object.entries(slotStats)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        baseBuf[STAT_INDEX[k as StatKey]] += v;
      }
    }
  }
  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        baseBuf[STAT_INDEX[k as StatKey]] += v;
      }
    }
  }
  return {
    rt,
    slots,
    totalChaosStars,
    baseBuf,
    externalPoisonedPercent: rt.baseStaticStats.poisoned ?? 0,
  };
}

/**
 * 校验五车候选盘面的严格合法性与库存守恒：
 * - 每辆参与车棋盘合法（不重叠、不越界、朝向合法）
 * - 每件实物 ID 全账号最多出现一次
 * - 盘上总数 + 背包总数 === 输入库存总数（且 ID 集合完全一致）
 */
export function verifyMultiMountPlanIntegrity(
  candidateMounts: MountsConfigState,
  participatingMounts: readonly MountId[],
  inputInventory: readonly MountPartInstance[],
): { valid: boolean; error?: string } {
  const expectedIds = new Set(inputInventory.map((p) => p.id));
  const seenIds = new Set<string>();

  for (const mountId of participatingMounts) {
    const m = candidateMounts.mounts[mountId];
    if (!m || m.source !== 'board') {
      return { valid: false, error: `参与车 ${mountId} 缺少实盘数据` };
    }
    const boardCheck = validateMountBoard(mountId, m.placements);
    if (!boardCheck.valid) {
      return { valid: false, error: `${mountId}: ${boardCheck.error}` };
    }
    for (const p of m.placements) {
      if (!expectedIds.has(p.id)) {
        return { valid: false, error: `未知零件 ID: ${p.id}` };
      }
      if (seenIds.has(p.id)) {
        return { valid: false, error: `零件 ${p.id} 在多辆车重复出现` };
      }
      seenIds.add(p.id);
    }
  }

  for (const p of candidateMounts.bag) {
    if (!expectedIds.has(p.id)) {
      return { valid: false, error: `背包出现未知零件 ID: ${p.id}` };
    }
    if (seenIds.has(p.id)) {
      return { valid: false, error: `零件 ${p.id} 同时出现在盘面与背包` };
    }
    seenIds.add(p.id);
  }

  if (seenIds.size !== expectedIds.size) {
    return {
      valid: false,
      error: `库存不守恒：期望 ${expectedIds.size} 件，实际 ${seenIds.size} 件`,
    };
  }

  return { valid: true };
}

/**
 * 同形跨车升级件互换：在不改变任何棋盘几何坐标与满行数的前提下，
 * 对每种形状收集全账号所有已摆位与背包件，按「目标车同步权重降序」分配「品质降序」零件。
 * 这样在传奇副车 4★(1.12x) / 8★(2.00x) 同步率高于出战车(1.00x)时，自动把红件放到高同步副车、金件放回出战车。
 */
function rebalanceSameShapeQualities(
  placementsByMount: Map<MountId, MountBoardPlacement[]>,
  bag: MountPartInstance[],
  activeMountId: MountId,
  mountsMeta: Record<MountId, MountVehicleState>,
): { placementsByMount: Map<MountId, MountBoardPlacement[]>; bag: MountPartInstance[] } {
  const nextMap = new Map<MountId, MountBoardPlacement[]>();
  for (const [mid, list] of placementsByMount.entries()) {
    nextMap.set(
      mid,
      list.map((p) => ({ ...p })),
    );
  }
  const nextBag = bag.map((p) => ({ ...p }));

  for (const shape of MOUNT_PART_SHAPES) {
    interface SlotRef {
      mountId: MountId;
      index: number;
      weight: number;
    }
    const slots: SlotRef[] = [];
    const pool: MountPartInstance[] = [];

    for (const [mid, list] of nextMap.entries()) {
      const weight = getMountSyncRate(mid, mountsMeta[mid].stars, mid === activeMountId);
      for (let i = 0; i < list.length; i++) {
        if (list[i].shape === shape) {
          slots.push({ mountId: mid, index: i, weight });
          pool.push({
            id: list[i].id,
            shape: list[i].shape,
            quality: list[i].quality,
            stat: list[i].stat,
          });
        }
      }
    }
    const bagIndices: number[] = [];
    for (let i = 0; i < nextBag.length; i++) {
      if (nextBag[i].shape === shape) {
        bagIndices.push(i);
        pool.push({ ...nextBag[i] });
      }
    }

    if (slots.length === 0 || pool.length <= 1) continue;

    // 槽位按同步权重降序，同权重出战车优先，再按车型确定性排序
    slots.sort((a, b) => {
      if (Math.abs(b.weight - a.weight) > 1e-9) return b.weight - a.weight;
      if (a.mountId === activeMountId && b.mountId !== activeMountId) return -1;
      if (b.mountId === activeMountId && a.mountId !== activeMountId) return 1;
      return a.mountId.localeCompare(b.mountId);
    });

    // 零件按品质降序（同品质优先可洗/有词条，再按 ID 稳定排序）
    pool.sort((a, b) => {
      const qa = MOUNT_PART_QUALITY_RANK[a.quality];
      const qb = MOUNT_PART_QUALITY_RANK[b.quality];
      if (qb !== qa) return qb - qa;
      const sa = a.stat ? 1 : 0;
      const sb = b.stat ? 1 : 0;
      if (sb !== sa) return sb - sa;
      return a.id.localeCompare(b.id);
    });

    for (let i = 0; i < slots.length; i++) {
      const ref = slots[i];
      const part = pool[i];
      const list = nextMap.get(ref.mountId)!;
      const orig = list[ref.index];
      list[ref.index] = {
        ...orig,
        id: part.id,
        quality: part.quality,
        stat: part.stat,
      };
    }
    for (let i = 0; i < bagIndices.length; i++) {
      nextBag[bagIndices[i]] = pool[slots.length + i];
    }
  }

  return { placementsByMount: nextMap, bag: nextBag };
}

function buildMountsStateFromPlacements(
  currentMounts: MountsConfigState,
  activeMountId: MountId,
  placementsByMount: Map<MountId, MountBoardPlacement[]>,
  bag: MountPartInstance[],
): MountsConfigState {
  const nextVehicles = {} as Record<MountId, MountVehicleState>;
  for (const id of ALL_MOUNT_IDS) {
    const prev = currentMounts.mounts[id];
    const pl = placementsByMount.get(id);
    if (pl) {
      nextVehicles[id] = {
        ...prev,
        enabled: true,
        source: 'board',
        placements: pl.map((p) => ({ ...p, mountId: id })),
      };
    } else {
      nextVehicles[id] = {
        ...prev,
        placements: prev.placements.map((p) => ({ ...p })),
      };
    }
  }
  return {
    ...currentMounts,
    activeMountId,
    mounts: nextVehicles,
    bag: bag.map((p) => ({ ...p })),
  };
}

function countPlacementChanges(
  currentMounts: MountsConfigState,
  candidateMounts: MountsConfigState,
  participatingMounts: readonly MountId[],
): number {
  const origPos = new Map<string, string>();
  for (const mid of participatingMounts) {
    for (const p of currentMounts.mounts[mid].placements) {
      origPos.set(p.id, `${mid}:${p.row}:${p.col}:${p.rotation}`);
    }
  }
  let changed = 0;
  for (const mid of participatingMounts) {
    for (const p of candidateMounts.mounts[mid].placements) {
      const nextKey = `${mid}:${p.row}:${p.col}:${p.rotation}`;
      if (origPos.get(p.id) !== nextKey) changed++;
    }
  }
  return changed;
}

interface RerollSlot {
  mountId: MountId;
  placementIdx: number;
  partId: string;
  quality: MountPartQuality;
  syncWeight: number;
  /** 8 种词条对应的有效增量（已乘同步率） */
  deltas: Float64Array;
  /** 当前选中的词条索引 0..7 */
  statIdx: number;
}

interface RerollOptimizeOutput {
  idealMounts: MountsConfigState;
  rerollSummary: VehicleRerollGroup[];
  fastScore: number;
  actualFullLines: number;
  effectiveLines: number;
  isEstimated: boolean;
}

/**
 * 阶段 3：在固定物理摆法下，复用 Float64Array 工作区求解可洗槽位的全局理想词条配比
 */
function optimizeRerollForCandidate(
  physicalMounts: MountsConfigState,
  participatingMounts: readonly MountId[],
  compiled: CompiledNonMountBase,
  ws: ReturnType<typeof createFastEvalWorkspace>,
): RerollOptimizeOutput {
  const activeId = physicalMounts.activeMountId!;
  const activeMount = physicalMounts.mounts[activeId];
  const activeVal = validateMountBoard(activeId, activeMount.placements);
  const actualFullLines = activeVal.valid ? activeVal.fullLines : 0;
  const effectiveLines = Math.min(actualFullLines, getMountStarMaxLines(activeMount.stars));

  // 1. 准备复用 Float64Array（拷贝非载具+冻结车基线，再写入不可洗零件与固定攻击差额）
  const workBuf = new Float64Array(compiled.baseBuf);
  const slots: RerollSlot[] = [];
  let fixedPoisonedFromBoard = 0;

  for (const mid of participatingMounts) {
    const m = physicalMounts.mounts[mid];
    const weight = getMountSyncRate(mid, m.stars, mid === activeId);
    for (let i = 0; i < m.placements.length; i++) {
      const p = m.placements[i];
      const qMeta = MOUNT_PART_QUALITY_DATABASE[p.quality];
      if (!qMeta.rerollable) {
        // 绿/蓝不可洗：保持原词条（未知则不加）
        if (p.stat) {
          const val = qMeta.statValues[p.stat] * weight;
          workBuf[STAT_INDEX[p.stat]] += val;
          if (p.stat === 'poisoned') fixedPoisonedFromBoard += val;
        }
      } else {
        const deltas = new Float64Array(8);
        for (let k = 0; k < 8; k++) {
          deltas[k] = qMeta.statValues[MOUNT_PART_STAT_KEYS[k]] * weight;
        }
        slots.push({
          mountId: mid,
          placementIdx: i,
          partId: p.id,
          quality: p.quality,
          syncWeight: weight,
          deltas,
          statIdx: -1,
        });
      }
    }
  }

  // 2. 叠加固定攻击差额（若有参考基线）
  if (physicalMounts.referenceFixedAtk != null) {
    const candFixedAtk = computeMountTotalFixedAtk(physicalMounts);
    const deltaAtk = candFixedAtk - physicalMounts.referenceFixedAtk;
    if (deltaAtk !== 0) {
      workBuf[STAT_INDEX.atkFinal] += deltaAtk;
    }
  }

  // 3. 叠加出战载具横线与主动技能（战马 8 线的动态 Boss 伤在评分函数里实时计算）
  const isDoomsteedL8 = activeId === 'Doomsteed' && effectiveLines >= 8;
  const lineContrib = evaluateActiveMountLinesAndSkill({
    mountId: activeId,
    stars: activeMount.stars,
    activeLines: isDoomsteedL8 ? 7 : effectiveLines,
    mode: 'board',
  });
  let activeLinePoisoned = 0;
  for (const [k, v] of Object.entries(lineContrib.stats)) {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      workBuf[STAT_INDEX[k as StatKey]] += v;
      if (k === 'poisoned') activeLinePoisoned += v;
    }
  }
  if (lineContrib.mountDamage > 0) {
    workBuf[STAT_INDEX.mountDamage] += lineContrib.mountDamage;
  }

  let curRerollPoisoned = 0;
  const evalCurrent = (): number => {
    let l8Boss = 0;
    if (isDoomsteedL8) {
      const totalPoisoned =
        compiled.externalPoisonedPercent +
        fixedPoisonedFromBoard +
        activeLinePoisoned +
        curRerollPoisoned;
      l8Boss = calcDoomsteedLine8BossBonus(totalPoisoned);
      workBuf[BOSS_STAT_IDX] += l8Boss;
    }
    const mult = evaluateBufferExact(
      workBuf,
      compiled.slots,
      compiled.totalChaosStars,
      compiled.rt,
      ws,
    );
    if (l8Boss !== 0) {
      workBuf[BOSS_STAT_IDX] -= l8Boss;
    }
    return mult;
  };

  // 按槽位影响力从大到小排序做边际贪心
  slots.sort((a, b) => {
    const wa = MOUNT_PART_QUALITY_RANK[a.quality] * a.syncWeight;
    const wb = MOUNT_PART_QUALITY_RANK[b.quality] * b.syncWeight;
    if (Math.abs(wb - wa) > 1e-9) return wb - wa;
    return a.partId.localeCompare(b.partId);
  });

  // 4. 边际贪心初解
  let bestScore = evalCurrent();
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    let bestK = 0;
    let bestKScore = -Infinity;
    for (let k = 0; k < 8; k++) {
      const d = slot.deltas[k];
      const sIdx = PART_STAT_TO_STAT_INDEX[k];
      workBuf[sIdx] += d;
      if (k === POISONED_PART_IDX) curRerollPoisoned += d;
      const sc = evalCurrent();
      workBuf[sIdx] -= d;
      if (k === POISONED_PART_IDX) curRerollPoisoned -= d;
      if (sc > bestKScore + 1e-12) {
        bestKScore = sc;
        bestK = k;
      }
    }
    slot.statIdx = bestK;
    const chosenD = slot.deltas[bestK];
    workBuf[PART_STAT_TO_STAT_INDEX[bestK]] += chosenD;
    if (bestK === POISONED_PART_IDX) curRerollPoisoned += chosenD;
    bestScore = bestKScore;
  }

  // 5. 1-Opt 单槽精修（按 (quality, syncWeight) 去重分组加速，同时支持任意单槽变化）
  for (let pass = 0; pass < 8; pass++) {
    let improved = false;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const oldK = slot.statIdx;
      const oldD = slot.deltas[oldK];
      workBuf[PART_STAT_TO_STAT_INDEX[oldK]] -= oldD;
      if (oldK === POISONED_PART_IDX) curRerollPoisoned -= oldD;

      let bestK = oldK;
      let bestKScore = bestScore;
      for (let k = 0; k < 8; k++) {
        if (k === oldK) continue;
        const d = slot.deltas[k];
        workBuf[PART_STAT_TO_STAT_INDEX[k]] += d;
        if (k === POISONED_PART_IDX) curRerollPoisoned += d;
        const sc = evalCurrent();
        workBuf[PART_STAT_TO_STAT_INDEX[k]] -= d;
        if (k === POISONED_PART_IDX) curRerollPoisoned -= d;
        if (sc > bestKScore + 1e-9) {
          bestKScore = sc;
          bestK = k;
        }
      }

      slot.statIdx = bestK;
      const newD = slot.deltas[bestK];
      workBuf[PART_STAT_TO_STAT_INDEX[bestK]] += newD;
      if (bestK === POISONED_PART_IDX) curRerollPoisoned += newD;
      if (bestK !== oldK) {
        bestScore = bestKScore;
        improved = true;
      }
    }
    if (!improved) break;
  }

  // 6. 2-Opt 双槽互换精修（按不同 (quality, syncWeight, statIdx) 代表槽位配对，避免 O(N^2) 膨胀）
  const repByKey = new Map<string, number>();
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const key = `${s.quality}:${s.syncWeight.toFixed(3)}:${s.statIdx}`;
    if (!repByKey.has(key)) repByKey.set(key, i);
  }
  const repIndices = Array.from(repByKey.values());
  for (let a = 0; a < repIndices.length; a++) {
    for (let b = a + 1; b < repIndices.length; b++) {
      const sa = slots[repIndices[a]];
      const sb = slots[repIndices[b]];
      if (sa.statIdx === sb.statIdx) continue;
      const ka = sa.statIdx;
      const kb = sb.statIdx;
      // 交换两者词条
      workBuf[PART_STAT_TO_STAT_INDEX[ka]] += sb.deltas[ka] - sa.deltas[ka];
      workBuf[PART_STAT_TO_STAT_INDEX[kb]] += sa.deltas[kb] - sb.deltas[kb];
      if (ka === POISONED_PART_IDX) curRerollPoisoned += sb.deltas[ka] - sa.deltas[ka];
      if (kb === POISONED_PART_IDX) curRerollPoisoned += sa.deltas[kb] - sb.deltas[kb];

      const sc = evalCurrent();
      if (sc > bestScore + 1e-9) {
        sa.statIdx = kb;
        sb.statIdx = ka;
        bestScore = sc;
      } else {
        // 撤销
        workBuf[PART_STAT_TO_STAT_INDEX[ka]] -= sb.deltas[ka] - sa.deltas[ka];
        workBuf[PART_STAT_TO_STAT_INDEX[kb]] -= sa.deltas[kb] - sb.deltas[kb];
        if (ka === POISONED_PART_IDX) curRerollPoisoned -= sb.deltas[ka] - sa.deltas[ka];
        if (kb === POISONED_PART_IDX) curRerollPoisoned -= sa.deltas[kb] - sb.deltas[kb];
      }
    }
  }

  // 7. 末世战马 8 线成组跃迁：尝试把足够多非中毒可洗槽位批量改为中毒以跨过下一个 160% 门槛
  if (isDoomsteedL8 && slots.length > 0) {
    const basePoisoned =
      compiled.externalPoisonedPercent + fixedPoisonedFromBoard + activeLinePoisoned;
    const currentTotalPoisoned = basePoisoned + curRerollPoisoned;
    const currentTier = Math.min(5, Math.floor(currentTotalPoisoned / 160));
    if (currentTier < 5) {
      const savedStats = slots.map((s) => s.statIdx);
      let globalBestStats = savedStats.slice();
      let globalBestScore = bestScore;

      for (let targetTier = currentTier + 1; targetTier <= 5; targetTier++) {
        const needed = targetTier * 160 - (basePoisoned + curRerollPoisoned);
        if (needed <= 0) continue;

        // 找非中毒槽位，按「每单位中毒增伤的伤害损失最小」排序
        const nonPoison = slots
          .map((s, idx) => {
            if (s.statIdx === POISONED_PART_IDX) return null;
            const oldK = s.statIdx;
            const oldD = s.deltas[oldK];
            const poisD = s.deltas[POISONED_PART_IDX];
            workBuf[PART_STAT_TO_STAT_INDEX[oldK]] -= oldD;
            workBuf[PART_STAT_TO_STAT_INDEX[POISONED_PART_IDX]] += poisD;
            curRerollPoisoned += poisD;
            const sc = evalCurrent();
            workBuf[PART_STAT_TO_STAT_INDEX[oldK]] += oldD;
            workBuf[PART_STAT_TO_STAT_INDEX[POISONED_PART_IDX]] -= poisD;
            curRerollPoisoned -= poisD;
            return { idx, poisD, lossPerPoison: (bestScore - sc) / Math.max(1e-6, poisD) };
          })
          .filter((x): x is { idx: number; poisD: number; lossPerPoison: number } => x !== null)
          .sort((a, b) => a.lossPerPoison - b.lossPerPoison);

        let gained = 0;
        const flipped: { idx: number; oldK: number }[] = [];
        for (const item of nonPoison) {
          const s = slots[item.idx];
          const oldK = s.statIdx;
          const oldD = s.deltas[oldK];
          const poisD = s.deltas[POISONED_PART_IDX];
          workBuf[PART_STAT_TO_STAT_INDEX[oldK]] -= oldD;
          workBuf[PART_STAT_TO_STAT_INDEX[POISONED_PART_IDX]] += poisD;
          curRerollPoisoned += poisD;
          s.statIdx = POISONED_PART_IDX;
          flipped.push({ idx: item.idx, oldK });
          gained += poisD;
          if (gained >= needed) break;
        }

        if (gained >= needed) {
          const jumpScore = evalCurrent();
          if (jumpScore > globalBestScore + 1e-9) {
            globalBestScore = jumpScore;
            globalBestStats = slots.map((s) => s.statIdx);
          }
        }

        // 恢复原状继续试下一档
        for (const f of flipped) {
          const s = slots[f.idx];
          const oldD = s.deltas[f.oldK];
          const poisD = s.deltas[POISONED_PART_IDX];
          workBuf[PART_STAT_TO_STAT_INDEX[POISONED_PART_IDX]] -= poisD;
          workBuf[PART_STAT_TO_STAT_INDEX[f.oldK]] += oldD;
          curRerollPoisoned -= poisD;
          s.statIdx = f.oldK;
        }
      }

      if (globalBestScore > bestScore + 1e-9) {
        bestScore = globalBestScore;
        for (let i = 0; i < slots.length; i++) {
          slots[i].statIdx = globalBestStats[i];
        }
      }
    }
  }

  // 8. 构建 idealMounts 与洗练分组摘要
  const idealVehicles = {} as Record<MountId, MountVehicleState>;
  for (const id of ALL_MOUNT_IDS) {
    const srcVehicle = physicalMounts.mounts[id];
    const cleanVehicle: MountVehicleState = {
      ...srcVehicle,
      placements: srcVehicle.placements.map((p) => ({ ...p })),
    };
    if (cleanVehicle.source === 'board') {
      delete cleanVehicle.sioStats;
    }
    idealVehicles[id] = cleanVehicle;
  }

  const groupMap = new Map<string, VehicleRerollGroup>();
  for (const s of slots) {
    const targetStat = MOUNT_PART_STAT_KEYS[s.statIdx];
    idealVehicles[s.mountId].placements[s.placementIdx].stat = targetStat;
    const key = `${s.mountId}:${s.quality}:${targetStat}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.partIds.push(s.partId);
    } else {
      groupMap.set(key, {
        mountId: s.mountId,
        quality: s.quality,
        targetStat,
        count: 1,
        partIds: [s.partId],
      });
    }
  }

  const rerollSummary = Array.from(groupMap.values()).sort((a, b) => {
    if (a.mountId === activeId && b.mountId !== activeId) return -1;
    if (b.mountId === activeId && a.mountId !== activeId) return 1;
    if (a.mountId !== b.mountId) return a.mountId.localeCompare(b.mountId);
    const qa = MOUNT_PART_QUALITY_RANK[a.quality];
    const qb = MOUNT_PART_QUALITY_RANK[b.quality];
    if (qb !== qa) return qb - qa;
    return b.count - a.count;
  });

  return {
    idealMounts: {
      ...physicalMounts,
      mounts: idealVehicles,
    },
    rerollSummary,
    fastScore: bestScore,
    actualFullLines,
    effectiveLines,
    isEstimated: lineContrib.isEstimated || isDoomsteedL8,
  };
}

function* createVehicleOptimizerGenerator(
  request: VehicleOptimizeRequest,
): Generator<void, VehicleOptimizeResult, void> {
  const startTime = nowMs();
  const { loadout, baseContext, currentMounts } = request;
  const perBoardMaxNodes = request.perBoardMaxNodes ?? 3000;
  const subMountBudgetMs = request.subMountBudgetMs ?? 0;

  // 1. 划分参与重分配的实盘车 vs 冻结的汇总车
  const participatingMounts: MountId[] = [];
  const frozenSummaryMounts: MountId[] = [];
  for (const id of ALL_MOUNT_IDS) {
    const m = currentMounts.mounts[id];
    if (!m || !m.enabled) continue;
    if (m.source === 'board') {
      participatingMounts.push(id);
    } else if (m.source === 'sio-summary') {
      frozenSummaryMounts.push(id);
    }
  }

  const inputInventory = deriveMountInventory(currentMounts);

  // 确定候选出战车集合
  const candidateActives: MountId[] = request.lockedActiveMountId
    ? participatingMounts.includes(request.lockedActiveMountId)
      ? [request.lockedActiveMountId]
      : []
    : participatingMounts.slice();

  // 计算当前基线分数（只要已有出战车即计算对比基线，便于在方案 A~E 下直观展示提升百分比）
  const canComputeBaseline = currentMounts.activeMountId != null;
  let baselineDamage: number | null = null;
  let baselineMultiplier: number | null = null;
  if (canComputeBaseline) {
    const ctxCur: CombatContext = {
      ...baseContext,
      accountProfile: baseContext.accountProfile
        ? { ...baseContext.accountProfile, mountsConfig: currentMounts }
        : undefined,
    };
    const snapCur = evaluateDamageSnapshot(loadout, ctxCur);
    baselineDamage = snapCur.damage;
    baselineMultiplier = snapCur.multiplier;
  }

  if (candidateActives.length === 0) {
    return {
      plans: [],
      baselineDamage,
      baselineMultiplier,
      participatingMounts,
      frozenSummaryMounts,
      totalInventoryCount: inputInventory.length,
      budgetReached: false,
      elapsedMs: nowMs() - startTime,
    };
  }

  // 构造仅含冻结车的基线，用于编译快速求值器
  const frozenOnlyVehicles = {} as Record<MountId, MountVehicleState>;
  for (const id of ALL_MOUNT_IDS) {
    if (frozenSummaryMounts.includes(id)) {
      frozenOnlyVehicles[id] = currentMounts.mounts[id];
    } else {
      frozenOnlyVehicles[id] = {
        ...currentMounts.mounts[id],
        enabled: false,
        source: 'empty',
        placements: [],
      };
    }
  }
  const frozenOnlyMounts: MountsConfigState = {
    activeMountId: null,
    mounts: frozenOnlyVehicles,
    bag: [],
    referenceFixedAtk: null,
    sioSnapshot: null,
  };

  const compiled = compileNonMountBase(loadout, baseContext, frozenOnlyMounts);
  const ws = createFastEvalWorkspace();

  let anyBudgetReached = false;
  let evaluatedCandidates = 0;
  const bestPlanPerActive: VehicleOptimizePlan[] = [];
  const totalSteps = Math.max(1, candidateActives.length * 3);

  for (let aIdx = 0; aIdx < candidateActives.length; aIdx++) {
    const activeId = candidateActives[aIdx];
    const subMounts = participatingMounts.filter((id) => id !== activeId);

    const rawCandidates: { label: string; physicalMounts: MountsConfigState; budgetReached: boolean }[] = [];

    // 路径 A：保留玩家当前实盘作为初始候选
    const curCheck = verifyMultiMountPlanIntegrity(
      { ...currentMounts, activeMountId: activeId },
      participatingMounts,
      inputInventory,
    );
    if (curCheck.valid) {
      rawCandidates.push({
        label: '当前摆法洗练',
        physicalMounts: { ...currentMounts, activeMountId: activeId },
        budgetReached: false,
      });
    }

    // 路径 B：出战车横线优先 → 副车按同步率降序 → 同形跨车升级件互换
    {
      let rem = inputInventory.slice();
      const mapB = new Map<MountId, MountBoardPlacement[]>();
      let hitBudget = false;

      const activePack = packMountBoard({
        mountId: activeId,
        availableParts: rem,
        prioritizeFullLines: true,
        targetMaxLines: getMountStarMaxLines(currentMounts.mounts[activeId].stars),
        maxNodes: perBoardMaxNodes,
      });
      mapB.set(activeId, activePack.placements);
      rem = activePack.remainingParts;
      if (activePack.budgetReached) hitBudget = true;
      yield;

      const sortedSubs = subMounts.slice().sort((x, y) => {
        const sx = getMountSyncRate(x, currentMounts.mounts[x].stars, false);
        const sy = getMountSyncRate(y, currentMounts.mounts[y].stars, false);
        if (Math.abs(sy - sx) > 1e-9) return sy - sx;
        return x.localeCompare(y);
      });
      const perSubBudget =
        subMountBudgetMs > 0 ? Math.max(15, Math.floor(subMountBudgetMs / Math.max(1, sortedSubs.length))) : 0;
      for (const sid of sortedSubs) {
        const sp = packMountBoard({
          mountId: sid,
          availableParts: rem,
          prioritizeFullLines: false,
          targetMaxLines: 0,
          maxNodes: perBoardMaxNodes,
          budgetMs: perSubBudget,
        });
        mapB.set(sid, sp.placements);
        rem = sp.remainingParts;
        if (sp.budgetReached) hitBudget = true;
        yield;
      }

      const rebalanced = rebalanceSameShapeQualities(
        mapB,
        rem,
        activeId,
        currentMounts.mounts,
      );
      const candB = buildMountsStateFromPlacements(
        currentMounts,
        activeId,
        rebalanced.placementsByMount,
        rebalanced.bag,
      );
      if (verifyMultiMountPlanIntegrity(candB, participatingMounts, inputInventory).valid) {
        rawCandidates.push({
          label: '横线优先重排',
          physicalMounts: candB,
          budgetReached: hitBudget,
        });
      }
    }

    // 路径 C：全部车辆按有效同步权重（含 4★+/8★ 传奇副车 > 1.00x）降序分配 → 同形跨车升级件互换
    const hasHighSyncSub = subMounts.some(
      (sid) => getMountSyncRate(sid, currentMounts.mounts[sid].stars, false) > 1.0,
    );
    if (hasHighSyncSub) {
      let rem = inputInventory.slice();
      const mapC = new Map<MountId, MountBoardPlacement[]>();
      let hitBudget = false;
      const orderByWeight = participatingMounts.slice().sort((x, y) => {
        const wx = getMountSyncRate(x, currentMounts.mounts[x].stars, x === activeId);
        const wy = getMountSyncRate(y, currentMounts.mounts[y].stars, y === activeId);
        if (Math.abs(wy - wx) > 1e-9) return wy - wx;
        if (x === activeId) return -1;
        if (y === activeId) return 1;
        return x.localeCompare(y);
      });

      for (const mid of orderByWeight) {
        const isAct = mid === activeId;
        const pRes = packMountBoard({
          mountId: mid,
          availableParts: rem,
          prioritizeFullLines: isAct,
          targetMaxLines: isAct ? getMountStarMaxLines(currentMounts.mounts[mid].stars) : 0,
          maxNodes: perBoardMaxNodes,
        });
        mapC.set(mid, pRes.placements);
        rem = pRes.remainingParts;
        if (pRes.budgetReached) hitBudget = true;
        yield;
      }

      const rebalanced = rebalanceSameShapeQualities(
        mapC,
        rem,
        activeId,
        currentMounts.mounts,
      );
      const candC = buildMountsStateFromPlacements(
        currentMounts,
        activeId,
        rebalanced.placementsByMount,
        rebalanced.bag,
      );
      if (verifyMultiMountPlanIntegrity(candC, participatingMounts, inputInventory).valid) {
        rawCandidates.push({
          label: '高同步优先重排',
          physicalMounts: candC,
          budgetReached: hitBudget,
        });
      }
    }

    // 对该出战车的所有合法摆放候选跑洗练优化 + 完整引擎复算，选最优
    let bestForActive: VehicleOptimizePlan | null = null;
    for (const cand of rawCandidates) {
      if (cand.budgetReached) anyBudgetReached = true;
      const rerollRes = optimizeRerollForCandidate(
        cand.physicalMounts,
        participatingMounts,
        compiled,
        ws,
      );

      // 完整引擎复算终分，验证快速评估一致性
      const fullCtx: CombatContext = {
        ...baseContext,
        accountProfile: baseContext.accountProfile
          ? { ...baseContext.accountProfile, mountsConfig: rerollRes.idealMounts }
          : undefined,
      };
      const fullSnap = evaluateDamageSnapshot(loadout, fullCtx);
      const relErr =
        fullSnap.multiplier > 0
          ? Math.abs(rerollRes.fastScore - fullSnap.multiplier) / fullSnap.multiplier
          : 0;

      const changedCount = countPlacementChanges(
        currentMounts,
        cand.physicalMounts,
        participatingMounts,
      );
      const gainPercent =
        baselineDamage != null && baselineDamage > 0
          ? ((fullSnap.damage / baselineDamage - 1) * 100)
          : null;

      const plan: VehicleOptimizePlan = {
        id: `${activeId}_${cand.label}`,
        activeMountId: activeId,
        strategyLabel: cand.label,
        physicalMounts: cand.physicalMounts,
        idealMounts: rerollRes.idealMounts,
        actualFullLines: rerollRes.actualFullLines,
        effectiveLines: rerollRes.effectiveLines,
        damage: fullSnap.damage,
        multiplier: fullSnap.multiplier,
        gainPercent,
        rerollSummary: rerollRes.rerollSummary,
        changedCount,
        isEstimated: rerollRes.isEstimated,
        budgetReached: cand.budgetReached,
        fastVsFullRelError: relErr,
      };

      if (
        !bestForActive ||
        plan.damage > bestForActive.damage + 1e-6 ||
        (Math.abs(plan.damage - bestForActive.damage) <= 1e-6 &&
          plan.changedCount < bestForActive.changedCount)
      ) {
        bestForActive = plan;
      }

      evaluatedCandidates++;
      request.onProgress?.({
        phase: 'reroll',
        percent: Math.min(95, Math.round((evaluatedCandidates / totalSteps) * 95)),
        evaluatedCandidates,
        elapsedMs: nowMs() - startTime,
      });
      yield;
    }

    if (bestForActive) {
      bestPlanPerActive.push(bestForActive);
    }
  }

  // 按总伤害降序 → 少改动优先 → 车型稳定排序，取 Top 5 (A~E)
  bestPlanPerActive.sort((a, b) => {
    if (Math.abs(b.damage - a.damage) > 1e-6) return b.damage - a.damage;
    if (a.changedCount !== b.changedCount) return a.changedCount - b.changedCount;
    return ALL_MOUNT_IDS.indexOf(a.activeMountId) - ALL_MOUNT_IDS.indexOf(b.activeMountId);
  });

  const finalResult: VehicleOptimizeResult = {
    plans: bestPlanPerActive.slice(0, 5),
    baselineDamage,
    baselineMultiplier,
    participatingMounts,
    frozenSummaryMounts,
    totalInventoryCount: inputInventory.length,
    budgetReached: anyBudgetReached,
    elapsedMs: nowMs() - startTime,
  };

  request.onProgress?.({
    phase: 'done',
    percent: 100,
    evaluatedCandidates,
    elapsedMs: finalResult.elapsedMs,
  });

  return finalResult;
}

/**
 * 同步版本载具优化器（供单元测试与确定性回归使用）
 */
export function runVehicleOptimizer(request: VehicleOptimizeRequest): VehicleOptimizeResult {
  const gen = createVehicleOptimizerGenerator(request);
  while (true) {
    const step = gen.next();
    if (step.done) return step.value;
  }
}

/**
 * 异步 12ms 合作式时间片载具优化器（供小程序/Web 主线程无卡顿调用）
 */
export async function runVehicleOptimizerAsync(
  request: VehicleOptimizeRequest,
): Promise<VehicleOptimizeResult | null> {
  return runGeneratorTimeSliced(() => createVehicleOptimizerGenerator(request), {
    chunkMs: request.chunkMs ?? 12,
    isCancelled: request.isCancelled,
    isPaused: request.isPaused,
  });
}

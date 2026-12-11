/**
 * 《弹壳特攻队》载具系统状态模型、盘面校验与属性聚合引擎
 *
 * 支持双模式评分契约：
 * 1. SIO 汇总导入模式（source === 'sio-summary'）：按 SIO 快照星级上限取横线加成，战马 8 线固定 +25% 首领增伤。
 * 2. 实盘棋盘模式（source === 'board'）：按零件坐标真实计算每行满格数，出战车仅激活 min(实际满行数, 星级上限)，
 *    副车按同步率提供零件随机属性，战马 8 线按总中毒增伤阈值计算（floor(总中毒/160)*5，上限 25%）。
 */

import {
  ALL_MOUNT_IDS,
  MAX_MOUNT_STAR,
  MOUNT_BOARD_ROWS,
  MOUNT_DATABASE,
  MOUNT_PART_QUALITIES,
  MOUNT_PART_QUALITY_DATABASE,
  MOUNT_PART_SHAPES,
  MOUNT_PART_STAT_KEYS,
  MOUNT_SIO_MODEL_VERSION,
  evaluateActiveMountLinesAndSkill,
  getMountStarMaxLines,
  getMountSyncRate,
  getShapeOrientationDef,
  isMountId,
  isMountPartQuality,
  isMountPartShape,
  isMountPartStatKey,
  type MountId,
  type MountPartQuality,
  type MountPartRotation,
  type MountPartShape,
  type MountPartStatKey,
} from '../constants/mount-database';
import type { StatKey } from '../constants/stat-keys';
import type { StatTracer } from './stat-tracer';

export type MountSourceKind = 'empty' | 'sio-summary' | 'board';

export interface MountPartInstance {
  /** 零件唯一实例标识（全账号所有权跟踪） */
  id: string;
  shape: MountPartShape;
  quality: MountPartQuality;
  /** 当前随机词条；null 表示未知（绿/蓝可补录，紫及以上可用于理想洗练规划） */
  stat: MountPartStatKey | null;
}

export interface MountBoardPlacement extends MountPartInstance {
  mountId: MountId;
  /** 旋转后包围盒左上角行坐标（0..7） */
  row: number;
  /** 旋转后包围盒左上角列坐标（0..boardCols-1） */
  col: number;
  rotation: MountPartRotation;
}

export interface MountVehicleState {
  /** 是否已解锁（允许 enabled=true 且 stars=0） */
  enabled: boolean;
  stars: number;
  source: MountSourceKind;
  /** SIO 导入的横线数（缺省时按星级上限计算） */
  sioLines?: number;
  /** SIO 导入的零件随机属性原始汇总（未乘同步率） */
  sioStats?: Partial<Record<MountPartStatKey, number>>;
  /** 实盘棋盘上的零件摆放清单 */
  placements: MountBoardPlacement[];
}

export interface SioMountsSnapshot {
  modelVersion: string;
  activeMountId: MountId | null;
  mounts: Record<
    MountId,
    {
      enabled: boolean;
      stars: number;
      lines?: number;
      stats: Partial<Record<MountPartStatKey, number>>;
    }
  >;
}

export interface MountsConfigState {
  activeMountId: MountId | null;
  mounts: Record<MountId, MountVehicleState>;
  /** 背包闲置零件清单 */
  bag: MountPartInstance[];
  /**
   * 账号面板 atkFinal 已计入的参考盘面有效固定攻击。
   * 候选盘面只增量叠加 (candidateFixedAtk - referenceFixedAtk)，避免重复计入面板攻击。
   * 为 null/undefined 时表示缺少面板基线，不额外加固定攻击并标记 missingAtkBaseline。
   */
  referenceFixedAtk?: number | null;
  /** 原始 SIO 导入快照（独立保留供参考分对照与还原） */
  sioSnapshot?: SioMountsSnapshot | null;
}

export interface MountBoardValidationResult {
  valid: boolean;
  error?: string;
  fullLines: number;
  occupiedCells: number;
  rowMasks: number[];
}

export interface MountVehicleContribution {
  mountId: MountId;
  enabled: boolean;
  isActive: boolean;
  stars: number;
  source: MountSourceKind;
  syncRate: number;
  actualFullLines: number;
  effectiveLines: number;
  partCount: number;
  fixedAtk: number;
  fixedHp: number;
  unknownPartCount: number;
  stats: Partial<Record<StatKey, number>>;
  mountDamage: number;
}

export interface MountAggregationResult {
  modelVersion: string;
  stats: Partial<Record<StatKey, number>>;
  mountDamage: number;
  activeMountId: MountId | null;
  activeActualFullLines: number;
  activeEffectiveLines: number;
  summaryOnlyMounts: MountId[];
  boardMounts: MountId[];
  perMount: Record<MountId, MountVehicleContribution>;
  totalFixedAtk: number;
  totalFixedHp: number;
  appliedFixedAtkDelta: number;
  missingAtkBaseline: boolean;
  unknownPartCount: number;
  isEstimated: boolean;
}

export function createEmptyMountVehicleState(): MountVehicleState {
  return {
    enabled: false,
    stars: 0,
    source: 'empty',
    placements: [],
  };
}

export function createEmptyMountsState(): MountsConfigState {
  const mounts = {} as Record<MountId, MountVehicleState>;
  for (const id of ALL_MOUNT_IDS) {
    mounts[id] = createEmptyMountVehicleState();
  }
  return {
    activeMountId: null,
    mounts,
    bag: [],
    referenceFixedAtk: null,
    sioSnapshot: null,
  };
}

export function hasAnyMountData(state: MountsConfigState | undefined | null): boolean {
  if (!state) return false;
  if (state.activeMountId) return true;
  if (state.bag.length > 0) return true;
  for (const id of ALL_MOUNT_IDS) {
    const m = state.mounts[id];
    if (!m) continue;
    if (m.enabled || m.source !== 'empty' || m.placements.length > 0) return true;
  }
  return false;
}

function sanitizeRotation(raw: unknown): MountPartRotation {
  if (raw === 0 || raw === 90 || raw === 180 || raw === 270) return raw;
  return 0;
}

function sanitizePartInstance(raw: unknown, fallbackId: string): MountPartInstance | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<MountPartInstance>;
  if (!isMountPartShape(obj.shape) || !isMountPartQuality(obj.quality)) return null;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id : fallbackId;
  const stat = isMountPartStatKey(obj.stat) ? obj.stat : null;
  return { id, shape: obj.shape, quality: obj.quality, stat };
}

function sanitizePlacement(
  raw: unknown,
  mountId: MountId,
  fallbackId: string,
): MountBoardPlacement | null {
  const base = sanitizePartInstance(raw, fallbackId);
  if (!base) return null;
  const obj = raw as Partial<MountBoardPlacement>;
  const row = typeof obj.row === 'number' && Number.isInteger(obj.row) ? obj.row : -1;
  const col = typeof obj.col === 'number' && Number.isInteger(obj.col) ? obj.col : -1;
  if (row < 0 || row >= MOUNT_BOARD_ROWS) return null;
  if (col < 0 || col >= MOUNT_DATABASE[mountId].boardCols) return null;
  return {
    ...base,
    mountId,
    row,
    col,
    rotation: sanitizeRotation(obj.rotation),
  };
}

export function sanitizeMountsState(raw: unknown): MountsConfigState {
  const defaults = createEmptyMountsState();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<MountsConfigState>;

  const activeMountId = isMountId(obj.activeMountId) ? obj.activeMountId : null;
  const mounts = {} as Record<MountId, MountVehicleState>;
  const rawMounts = (obj.mounts && typeof obj.mounts === 'object'
    ? obj.mounts
    : {}) as Record<string, unknown>;

  for (const id of ALL_MOUNT_IDS) {
    const rawM = rawMounts[id];
    if (!rawM || typeof rawM !== 'object') {
      mounts[id] = createEmptyMountVehicleState();
      continue;
    }
    const m = rawM as Partial<MountVehicleState>;
    const stars =
      typeof m.stars === 'number' && Number.isFinite(m.stars)
        ? Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(m.stars)))
        : 0;
    const enabled = Boolean(m.enabled);
    const source: MountSourceKind =
      m.source === 'board' || m.source === 'sio-summary' || m.source === 'empty'
        ? m.source
        : 'empty';

    const sioStats: Partial<Record<MountPartStatKey, number>> = {};
    if (m.sioStats && typeof m.sioStats === 'object') {
      for (const k of MOUNT_PART_STAT_KEYS) {
        const val = (m.sioStats as Record<string, unknown>)[k];
        if (typeof val === 'number' && Number.isFinite(val) && val !== 0) {
          sioStats[k] = val;
        }
      }
    }

    const sioLines =
      typeof m.sioLines === 'number' && Number.isFinite(m.sioLines)
        ? Math.max(0, Math.min(8, Math.floor(m.sioLines)))
        : undefined;

    const placements: MountBoardPlacement[] = [];
    if (Array.isArray(m.placements)) {
      m.placements.forEach((p, idx) => {
        const sp = sanitizePlacement(p, id, `${id}_p_${idx}`);
        if (sp) placements.push(sp);
      });
    }

    mounts[id] = {
      enabled,
      stars,
      source,
      ...(sioLines !== undefined ? { sioLines } : {}),
      ...(Object.keys(sioStats).length > 0 ? { sioStats } : {}),
      placements,
    };
  }

  const bag: MountPartInstance[] = [];
  if (Array.isArray(obj.bag)) {
    obj.bag.forEach((p, idx) => {
      const sp = sanitizePartInstance(p, `bag_p_${idx}`);
      if (sp) bag.push(sp);
    });
  }

  const referenceFixedAtk =
    typeof obj.referenceFixedAtk === 'number' && Number.isFinite(obj.referenceFixedAtk)
      ? Math.max(0, obj.referenceFixedAtk)
      : null;

  return {
    activeMountId,
    mounts,
    bag,
    referenceFixedAtk,
    sioSnapshot: obj.sioSnapshot ?? null,
  };
}

/**
 * 校验单辆载具棋盘摆放合法性（不越界、不重叠、朝向合法）并统计实际满格横行数
 */
export function validateMountBoard(
  mountId: MountId,
  placements: readonly MountBoardPlacement[],
): MountBoardValidationResult {
  const def = MOUNT_DATABASE[mountId];
  const fullRowMask = (1 << def.boardCols) - 1;
  const rowMasks = new Array<number>(MOUNT_BOARD_ROWS).fill(0);
  const seenIds = new Set<string>();
  let occupiedCells = 0;

  for (const p of placements) {
    if (seenIds.has(p.id)) {
      return {
        valid: false,
        error: `重复零件实例: ${p.id}`,
        fullLines: 0,
        occupiedCells,
        rowMasks,
      };
    }
    seenIds.add(p.id);
    const orient = getShapeOrientationDef(p.shape, p.rotation);
    for (const [dr, dc] of orient.cells) {
      const r = p.row + dr;
      const c = p.col + dc;
      if (r < 0 || r >= MOUNT_BOARD_ROWS || c < 0 || c >= def.boardCols) {
        return {
          valid: false,
          error: `零件 ${p.id} 越界 (${r},${c})`,
          fullLines: 0,
          occupiedCells,
          rowMasks,
        };
      }
      const bit = 1 << c;
      if ((rowMasks[r] & bit) !== 0) {
        return {
          valid: false,
          error: `零件 ${p.id} 在 (${r},${c}) 发生重叠`,
          fullLines: 0,
          occupiedCells,
          rowMasks,
        };
      }
      rowMasks[r] |= bit;
      occupiedCells++;
    }
  }

  let fullLines = 0;
  for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
    if (rowMasks[r] === fullRowMask) fullLines++;
  }

  return {
    valid: true,
    fullLines,
    occupiedCells,
    rowMasks,
  };
}

/**
 * 统计整套载具配置中，所有已确认实盘载具上的固定攻击总和
 */
export function computeMountTotalFixedAtk(state: MountsConfigState): number {
  let total = 0;
  for (const id of ALL_MOUNT_IDS) {
    const m = state.mounts[id];
    if (!m || !m.enabled || m.source !== 'board') continue;
    for (const p of m.placements) {
      total += MOUNT_PART_QUALITY_DATABASE[p.quality].fixedAtk;
    }
  }
  return total;
}

/**
 * 从当前载具盘面与背包派生全账号统一零件库存（按所有权去重）
 */
export function deriveMountInventory(state: MountsConfigState): MountPartInstance[] {
  const out: MountPartInstance[] = [];
  const seen = new Set<string>();
  for (const id of ALL_MOUNT_IDS) {
    const m = state.mounts[id];
    if (!m || m.source !== 'board') continue;
    for (const p of m.placements) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push({ id: p.id, shape: p.shape, quality: p.quality, stat: p.stat });
    }
  }
  for (const p of state.bag) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ id: p.id, shape: p.shape, quality: p.quality, stat: p.stat });
  }
  return out;
}

/**
 * 原子替换单辆载具的已确认实盘快照（保持其他车辆、背包及已有伤害面板数据不变）
 */
export function replaceMountBoardSnapshot(
  state: MountsConfigState,
  mountId: MountId,
  update: {
    enabled?: boolean;
    stars?: number;
    placements: MountBoardPlacement[];
    setActive?: boolean;
  },
): MountsConfigState {
  const prev = state.mounts[mountId] ?? createEmptyMountVehicleState();
  const nextVehicle: MountVehicleState = {
    ...prev,
    enabled: update.enabled ?? true,
    stars:
      update.stars !== undefined
        ? Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(update.stars)))
        : prev.stars,
    source: 'board',
    placements: update.placements.map((p) => ({ ...p, mountId })),
  };
  const nextMounts: Record<MountId, MountVehicleState> = {
    ...state.mounts,
    [mountId]: nextVehicle,
  };
  const nextActive = update.setActive ? mountId : state.activeMountId;
  const nextState: MountsConfigState = {
    ...state,
    activeMountId: nextActive,
    mounts: nextMounts,
  };
  return nextState;
}

/**
 * 写入单辆载具的伤害面板（零件随机属性汇总），若已有实盘棋盘则保留摆放并清空旧单件词条使新面板立即生效
 */
export function applyMountStatsSnapshot(
  state: MountsConfigState,
  mountId: MountId,
  update: {
    enabled?: boolean;
    stars?: number;
    stats: Partial<Record<MountPartStatKey, number>>;
    setActive?: boolean;
  },
): MountsConfigState {
  const prev = state.mounts[mountId] ?? createEmptyMountVehicleState();
  const cleanStats: Partial<Record<MountPartStatKey, number>> = {};
  for (const k of MOUNT_PART_STAT_KEYS) {
    const v = update.stats[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      cleanStats[k] = v;
    }
  }
  const hasBoard = prev.source === 'board' && prev.placements.length > 0;
  const nextVehicle: MountVehicleState = {
    enabled: update.enabled ?? true,
    stars:
      update.stars !== undefined
        ? Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(update.stars)))
        : prev.stars,
    source: hasBoard ? 'board' : 'sio-summary',
    ...(prev.sioLines !== undefined ? { sioLines: prev.sioLines } : {}),
    ...(Object.keys(cleanStats).length > 0 ? { sioStats: cleanStats } : {}),
    placements: hasBoard ? prev.placements.map((p) => ({ ...p, stat: null })) : [],
  };
  const nextMounts: Record<MountId, MountVehicleState> = {
    ...state.mounts,
    [mountId]: nextVehicle,
  };
  const nextActive = update.setActive ? mountId : state.activeMountId;
  return {
    ...state,
    activeMountId: nextActive,
    mounts: nextMounts,
  };
}

/**
 * 获取单辆载具用于展示的 8 项「零件随机属性（未乘同步率）」原值
 */
export function getMountRawPanelStats(
  vehicle: MountVehicleState | undefined | null,
): Record<MountPartStatKey, number> {
  const out = {} as Record<MountPartStatKey, number>;
  for (const k of MOUNT_PART_STAT_KEYS) {
    out[k] = 0;
  }
  if (!vehicle) return out;
  const hasPerPartStats =
    vehicle.source === 'board' && vehicle.placements.some((p) => p.stat !== null);
  if (hasPerPartStats) {
    for (const p of vehicle.placements) {
      if (p.stat) {
        out[p.stat] += MOUNT_PART_QUALITY_DATABASE[p.quality].statValues[p.stat];
      }
    }
    return out;
  }
  if (vehicle.sioStats) {
    for (const k of MOUNT_PART_STAT_KEYS) {
      const v = vehicle.sioStats[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = v;
      }
    }
  }
  return out;
}

export interface AggregateMountOptions {
  /**
   * 在进入载具系统前，账号其他系统已累计的总中毒增伤（%），
   * 用于实盘模式下末世战马 8 线阈值判定（floor(总中毒/160)*5，上限 25%）。
   */
  externalPoisonedPercent?: number;
}

/**
 * 聚合全部载具对角色面板的属性贡献与主动技能直伤（mountDamage）
 */
export function aggregateMountStats(
  state: MountsConfigState | undefined | null,
  options: AggregateMountOptions = {},
  tracer?: StatTracer,
): MountAggregationResult {
  const emptyPerMount = {} as Record<MountId, MountVehicleContribution>;
  for (const id of ALL_MOUNT_IDS) {
    emptyPerMount[id] = {
      mountId: id,
      enabled: false,
      isActive: false,
      stars: 0,
      source: 'empty',
      syncRate: 0,
      actualFullLines: 0,
      effectiveLines: 0,
      partCount: 0,
      fixedAtk: 0,
      fixedHp: 0,
      unknownPartCount: 0,
      stats: {},
      mountDamage: 0,
    };
  }

  if (!state) {
    return {
      modelVersion: MOUNT_SIO_MODEL_VERSION,
      stats: {},
      mountDamage: 0,
      activeMountId: null,
      activeActualFullLines: 0,
      activeEffectiveLines: 0,
      summaryOnlyMounts: [],
      boardMounts: [],
      perMount: emptyPerMount,
      totalFixedAtk: 0,
      totalFixedHp: 0,
      appliedFixedAtkDelta: 0,
      missingAtkBaseline: false,
      unknownPartCount: 0,
      isEstimated: false,
    };
  }

  const activeId =
    state.activeMountId && state.mounts[state.activeMountId]?.enabled
      ? state.activeMountId
      : null;

  const totalStats: Partial<Record<StatKey, number>> = {};
  if (tracer) tracer.enter('mounts', { activeMountId: activeId ?? '' });
  const addTotal = (k: StatKey, v: number) => {
    if (!v) return;
    totalStats[k] = (totalStats[k] ?? 0) + v;
    if (tracer) tracer.add(k, v);
  };

  const summaryOnlyMounts: MountId[] = [];
  const boardMounts: MountId[] = [];
  let totalFixedAtk = 0;
  let totalFixedHp = 0;
  let totalUnknownParts = 0;
  let totalMountDamage = 0;
  let isEstimated = false;

  // 第一遍：先累加所有启用车辆的零件随机属性（乘以各自同步率）和固定属性，以便战马 8 线拿到完整中毒基线
  const orderedMountIds: MountId[] = activeId
    ? [activeId, ...ALL_MOUNT_IDS.filter((id) => id !== activeId)]
    : [...ALL_MOUNT_IDS];

  for (const id of orderedMountIds) {
    const m = state.mounts[id];
    if (!m || !m.enabled) continue;
    const isActive = id === activeId;
    const syncRate = getMountSyncRate(id, m.stars, isActive);
    const contrib = emptyPerMount[id];
    contrib.enabled = true;
    contrib.isActive = isActive;
    contrib.stars = m.stars;
    contrib.source = m.source;
    contrib.syncRate = syncRate;

    if (tracer) tracer.enter('vehicle', { mountId: id, isActive });
    if (m.source === 'sio-summary') {
      summaryOnlyMounts.push(id);
      const rawStats = m.sioStats ?? {};
      for (const k of MOUNT_PART_STAT_KEYS) {
        const val = rawStats[k];
        if (typeof val === 'number' && Number.isFinite(val) && val !== 0) {
          const scaled = val * syncRate;
          contrib.stats[k] = (contrib.stats[k] ?? 0) + scaled;
          addTotal(k, scaled);
        }
      }
    } else if (m.source === 'board') {
      boardMounts.push(id);
      const valRes = validateMountBoard(id, m.placements);
      contrib.actualFullLines = valRes.valid ? valRes.fullLines : 0;
      contrib.partCount = m.placements.length;
      let knownPartCount = 0;
      for (const p of m.placements) {
        const qMeta = MOUNT_PART_QUALITY_DATABASE[p.quality];
        contrib.fixedAtk += qMeta.fixedAtk;
        contrib.fixedHp += qMeta.fixedHp;
        if (p.stat) {
          knownPartCount += 1;
          const scaled = qMeta.statValues[p.stat] * syncRate;
          contrib.stats[p.stat] = (contrib.stats[p.stat] ?? 0) + scaled;
          addTotal(p.stat, scaled);
        } else {
          contrib.unknownPartCount += 1;
          totalUnknownParts += 1;
        }
      }
      // 若实盘尚未指定单件洗练词条，但录入了伤害面板汇总属性，则按同步率计入面板随机属性
      if (knownPartCount === 0 && m.sioStats) {
        for (const k of MOUNT_PART_STAT_KEYS) {
          const val = m.sioStats[k];
          if (typeof val === 'number' && Number.isFinite(val) && val !== 0) {
            const scaled = val * syncRate;
            contrib.stats[k] = (contrib.stats[k] ?? 0) + scaled;
            addTotal(k, scaled);
          }
        }
      }
      totalFixedAtk += contrib.fixedAtk;
      totalFixedHp += contrib.fixedHp;
    }
    if (tracer) tracer.leave();
  }

  // 第二遍：计算唯一出战载具的横线效果与主动技能直伤
  let activeActualFullLines = 0;
  let activeEffectiveLines = 0;
  if (activeId) {
    if (tracer) tracer.enter('vehicle', { mountId: activeId, isActive: true });
    const m = state.mounts[activeId];
    const contrib = emptyPerMount[activeId];
    const starCap = getMountStarMaxLines(m.stars);
    if (m.source === 'sio-summary') {
      const rawLines = m.sioLines !== undefined ? m.sioLines : starCap;
      activeActualFullLines = rawLines;
      activeEffectiveLines = Math.min(rawLines, starCap);
      contrib.actualFullLines = rawLines;
      contrib.effectiveLines = activeEffectiveLines;
      const lineRes = evaluateActiveMountLinesAndSkill({
        mountId: activeId,
        stars: m.stars,
        activeLines: activeEffectiveLines,
        mode: 'sio',
      });
      for (const [k, v] of Object.entries(lineRes.stats)) {
        if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
          contrib.stats[k as StatKey] = (contrib.stats[k as StatKey] ?? 0) + v;
          addTotal(k as StatKey, v);
        }
      }
      contrib.mountDamage = lineRes.mountDamage;
      totalMountDamage += lineRes.mountDamage;
      if (lineRes.isEstimated) isEstimated = true;
    } else if (m.source === 'board') {
      activeActualFullLines = contrib.actualFullLines;
      activeEffectiveLines = Math.min(contrib.actualFullLines, starCap);
      contrib.effectiveLines = activeEffectiveLines;
      const preLine8PoisonedPercent =
        (options.externalPoisonedPercent ?? 0) + (totalStats.poisoned ?? 0);
      const lineRes = evaluateActiveMountLinesAndSkill({
        mountId: activeId,
        stars: m.stars,
        activeLines: activeEffectiveLines,
        mode: 'board',
        preLine8PoisonedPercent,
      });
      for (const [k, v] of Object.entries(lineRes.stats)) {
        if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
          contrib.stats[k as StatKey] = (contrib.stats[k as StatKey] ?? 0) + v;
          addTotal(k as StatKey, v);
        }
      }
      contrib.mountDamage = lineRes.mountDamage;
      totalMountDamage += lineRes.mountDamage;
      if (lineRes.isEstimated) isEstimated = true;
    } else {
      // enabled=true 但尚未录入盘面或汇总（例如纯0星刚解锁）：仅提供主动技能基线
      const lineRes = evaluateActiveMountLinesAndSkill({
        mountId: activeId,
        stars: m.stars,
        activeLines: 0,
        mode: 'board',
      });
      for (const [k, v] of Object.entries(lineRes.stats)) {
        if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
          contrib.stats[k as StatKey] = (contrib.stats[k as StatKey] ?? 0) + v;
          addTotal(k as StatKey, v);
        }
      }
      contrib.mountDamage = lineRes.mountDamage;
      totalMountDamage += lineRes.mountDamage;
      if (lineRes.isEstimated) isEstimated = true;
    }
    if (totalMountDamage > 0) {
      addTotal('mountDamage', totalMountDamage);
    }
    if (tracer) tracer.leave();
  }

  // 固定攻击差值：面板 atkFinal 已含旧盘面时，仅叠加 (候选有效固定攻击 - 参考有效固定攻击)
  const hasBoardMounts = boardMounts.length > 0;
  const missingAtkBaseline = hasBoardMounts && state.referenceFixedAtk == null;
  let appliedFixedAtkDelta = 0;
  if (hasBoardMounts && state.referenceFixedAtk != null) {
    appliedFixedAtkDelta = totalFixedAtk - state.referenceFixedAtk;
    if (appliedFixedAtkDelta !== 0) {
      addTotal('atkFinal', appliedFixedAtkDelta);
    }
  }

  if (tracer) tracer.leave();

  return {
    modelVersion: MOUNT_SIO_MODEL_VERSION,
    stats: totalStats,
    mountDamage: totalMountDamage,
    activeMountId: activeId,
    activeActualFullLines,
    activeEffectiveLines,
    summaryOnlyMounts,
    boardMounts,
    perMount: emptyPerMount,
    totalFixedAtk,
    totalFixedHp,
    appliedFixedAtkDelta,
    missingAtkBaseline,
    unknownPartCount: totalUnknownParts,
    isEstimated,
  };
}

/** 统计某个零件列表按「形状 × 品质」的数量矩阵 */
export function summarizePartsByShapeAndQuality(
  parts: readonly MountPartInstance[],
): Record<MountPartShape, Record<MountPartQuality, number>> {
  const mat = {} as Record<MountPartShape, Record<MountPartQuality, number>>;
  for (const s of MOUNT_PART_SHAPES) {
    mat[s] = {} as Record<MountPartQuality, number>;
    for (const q of MOUNT_PART_QUALITIES) {
      mat[s][q] = 0;
    }
  }
  for (const p of parts) {
    mat[p.shape][p.quality] += 1;
  }
  return mat;
}

/** 传奇载具升星累计消耗（VehicleStar.csv 5.4.1：0★解锁 80 碎片，1~8★ 增量依次 20/30/45/65/100/140/180/220 碎片与 1/1/2/2/4/4/4/6 核心） */
const LEGEND_MOUNT_CUMULATIVE_CORES = [0, 1, 2, 4, 6, 10, 14, 18, 24] as const;
const LEGEND_MOUNT_CUMULATIVE_SHARDS = [80, 100, 130, 175, 240, 340, 480, 660, 880] as const;

export interface MountResourceSummary {
  mountCores: number;
  legendMountShards: number;
  legendPartCount: number;
}

export function calcMountResourceSummary(
  state: MountsConfigState | undefined | null,
): MountResourceSummary {
  if (!state) {
    return { mountCores: 0, legendMountShards: 0, legendPartCount: 0 };
  }
  let mountCores = 0;
  let legendMountShards = 0;
  for (const id of ALL_MOUNT_IDS) {
    const m = state.mounts[id];
    if (!m || !m.enabled) continue;
    if (MOUNT_DATABASE[id].rarity === 'Legend') {
      const s = Math.max(0, Math.min(MAX_MOUNT_STAR, Math.floor(m.stars)));
      mountCores += LEGEND_MOUNT_CUMULATIVE_CORES[s] ?? 0;
      legendMountShards += LEGEND_MOUNT_CUMULATIVE_SHARDS[s] ?? 0;
    }
  }
  const inventory = deriveMountInventory(state);
  const legendPartCount = inventory.filter((p) => p.quality === 'red').length;
  return { mountCores, legendMountShards, legendPartCount };
}

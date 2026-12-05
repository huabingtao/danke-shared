/**
 * 《弹壳特攻队》载具棋盘位运算拼图求解器 (8×12 / 8×9 / 8×7)
 *
 * - 用 8 个行掩码（Uint16）表示棋盘，行列从 0 开始，坐标为旋转后形状包围盒左上角。
 * - 严格禁止镜像翻转（L 与 J 独立旋转，不可互换）。
 * - 使用 MRV（最小剩余值优先填最窄空位）+ 完美覆盖优先 + 允许空格降级回溯。
 * - 固定节点预算保证确定性回归，支持可选耗时预算避免真机卡顿。
 */

import {
  MOUNT_BOARD_ROWS,
  MOUNT_DATABASE,
  MOUNT_PART_QUALITY_DATABASE,
  MOUNT_PART_QUALITY_RANK,
  MOUNT_PART_SHAPES,
  MOUNT_SHAPE_ORIENTATIONS,
  type MountId,
  type MountPartRotation,
  type MountPartShape,
} from '../constants/mount-database';
import {
  validateMountBoard,
  type MountBoardPlacement,
  type MountPartInstance,
} from '../engine/mount-eval';
import { nowMs } from '../utils/now';

export interface PrecomputedPlacement {
  id: number;
  shape: MountPartShape;
  shapeIdx: number;
  rotation: MountPartRotation;
  row: number;
  col: number;
  /** 长度为 8 的行掩码切片（仅覆盖到的行非 0） */
  rowStart: number;
  rowEnd: number;
  masks: readonly number[];
  /** 覆盖到的格子线性索引 r * cols + c */
  cellIndices: readonly number[];
}

interface BoardPlacementCache {
  cols: number;
  fullRowMask: number;
  allPlacements: readonly PrecomputedPlacement[];
  byCell: readonly (readonly PrecomputedPlacement[])[];
}

const SHAPE_TO_IDX: Record<MountPartShape, number> = {
  O: 0,
  I: 1,
  T: 2,
  L: 3,
  J: 4,
};

interface MacroBlockPiece {
  shape: MountPartShape;
  shapeIdx: number;
  dr: number;
  dc: number;
  rotation: MountPartRotation;
}

interface MacroBlockDef {
  name: string;
  width: number;
  /** 长度为 5 的各形状消耗数 [O, I, T, L, J] */
  need: readonly [number, number, number, number, number];
  pieces: readonly MacroBlockPiece[];
}

function makeMacroBlock(
  name: string,
  width: number,
  raw: readonly (readonly [MountPartShape, number, number, MountPartRotation])[],
): MacroBlockDef {
  const need: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  const pieces: MacroBlockPiece[] = raw.map(([shape, dr, dc, rotation]) => {
    const shapeIdx = SHAPE_TO_IDX[shape];
    need[shapeIdx]++;
    return { shape, shapeIdx, dr, dc, rotation };
  });
  return { name, width, need, pieces };
}

/**
 * 经数学验证的零空洞 4 行高稳定矩形组合库（自动将 8 行棋盘整齐划分为上下两排 4 行带状块）：
 * - 同种 2 个一组：2L(4×2)、2J(4×2)、2O(4×2)、2I(4×2)
 * - 同种 4 个一组：4T(4×4)
 * - 2 种组合稳定块：2T+L(4×3)、2T+J(4×3)、L+J+O(4×3)
 * - 单件规整条：1I(4×1)
 */
const MACRO_BLOCKS_4H: readonly MacroBlockDef[] = [
  makeMacroBlock('4T_4x4', 4, [
    ['T', 0, 0, 90],
    ['T', 0, 1, 180],
    ['T', 1, 2, 270],
    ['T', 2, 0, 0],
  ]),
  makeMacroBlock('2T_L_4x3', 3, [
    ['T', 0, 0, 90],
    ['L', 0, 1, 270],
    ['T', 2, 0, 0],
  ]),
  makeMacroBlock('2T_J_4x3', 3, [
    ['T', 0, 0, 180],
    ['T', 1, 0, 90],
    ['J', 1, 1, 90],
  ]),
  makeMacroBlock('2L_4x2', 2, [
    ['L', 0, 0, 270],
    ['L', 1, 0, 90],
  ]),
  makeMacroBlock('2J_4x2', 2, [
    ['J', 0, 0, 270],
    ['J', 1, 0, 90],
  ]),
  makeMacroBlock('2O_4x2', 2, [
    ['O', 0, 0, 0],
    ['O', 2, 0, 0],
  ]),
  makeMacroBlock('2I_4x2', 2, [
    ['I', 0, 0, 90],
    ['I', 0, 1, 90],
  ]),
  makeMacroBlock('LJ_O_4x3', 3, [
    ['L', 0, 0, 180],
    ['O', 1, 1, 0],
    ['J', 2, 0, 180],
  ]),
  makeMacroBlock('1I_4x1', 1, [['I', 0, 0, 90]]),
];

const BOARD_CACHE = new Map<number, BoardPlacementCache>();

function getBoardCache(cols: number): BoardPlacementCache {
  const cached = BOARD_CACHE.get(cols);
  if (cached) return cached;

  const fullRowMask = (1 << cols) - 1;
  const allPlacements: PrecomputedPlacement[] = [];
  const byCell: PrecomputedPlacement[][] = Array.from(
    { length: MOUNT_BOARD_ROWS * cols },
    () => [],
  );

  let pid = 0;
  for (const shape of MOUNT_PART_SHAPES) {
    const shapeIdx = SHAPE_TO_IDX[shape];
    const orientations = MOUNT_SHAPE_ORIENTATIONS[shape];
    for (const orient of orientations) {
      for (let r = 0; r <= MOUNT_BOARD_ROWS - orient.height; r++) {
        for (let c = 0; c <= cols - orient.width; c++) {
          const masks = new Array<number>(orient.height).fill(0);
          const cellIndices: number[] = [];
          for (const [dr, dc] of orient.cells) {
            masks[dr] |= 1 << (c + dc);
            cellIndices.push((r + dr) * cols + (c + dc));
          }
          const p: PrecomputedPlacement = {
            id: pid++,
            shape,
            shapeIdx,
            rotation: orient.rotation,
            row: r,
            col: c,
            rowStart: r,
            rowEnd: r + orient.height - 1,
            masks,
            cellIndices,
          };
          allPlacements.push(p);
          for (const ci of cellIndices) {
            byCell[ci].push(p);
          }
        }
      }
    }
  }

  const built: BoardPlacementCache = {
    cols,
    fullRowMask,
    allPlacements,
    byCell,
  };
  BOARD_CACHE.set(cols, built);
  return built;
}

export interface PackMountBoardOptions {
  mountId: MountId;
  /** 可用于当前车辆的零件池（函数内部不会修改原数组） */
  availableParts: readonly MountPartInstance[];
  /** 是否优先追求填满已解锁横线（出战载具为 true，副车为 false） */
  prioritizeFullLines: boolean;
  /** 横线收益封顶（出战载具取星级上限 4..8，副车取 0） */
  targetMaxLines: number;
  /** 确定性搜索节点上限（默认 4000） */
  maxNodes?: number;
  /** 可选耗时预算（ms，0 或未设置表示仅按节点上限控制） */
  budgetMs?: number;
}

export interface PackMountBoardResult {
  mountId: MountId;
  placements: MountBoardPlacement[];
  remainingParts: MountPartInstance[];
  fullLines: number;
  effectiveLines: number;
  qualityScore: number;
  nodesVisited: number;
  budgetReached: boolean;
}

/** 零件品质基础价值（用于拼图剪枝与品质优先排序，近似对齐红/金+1/金/紫+1/紫/蓝/绿的词条档位） */
function getPartQualityWeight(part: MountPartInstance): number {
  const rank = MOUNT_PART_QUALITY_RANK[part.quality];
  const atk = MOUNT_PART_QUALITY_DATABASE[part.quality].fixedAtk;
  // 品质档位为主权重，兼顾固定攻击与是否有已知词条
  return rank * 100 + atk / 100 + (part.stat ? 0.5 : 0);
}

function popcount12(mask: number): number {
  let x = mask;
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

/**
 * 为单辆载具在给定零件池中求解合法且高质量的 8×C 拼图摆法
 */
export function packMountBoard(options: PackMountBoardOptions): PackMountBoardResult {
  const { mountId, availableParts, prioritizeFullLines, targetMaxLines } = options;
  const maxNodes = options.maxNodes ?? 4000;
  const budgetMs = options.budgetMs ?? 0;
  const startTime = budgetMs > 0 ? nowMs() : 0;

  const def = MOUNT_DATABASE[mountId];
  const cols = def.boardCols;
  const totalCells = MOUNT_BOARD_ROWS * cols;
  const cache = getBoardCache(cols);
  const fullRowMask = cache.fullRowMask;

  // 按形状分桶并按品质从高到低排序（同形状高品严格支配低品）
  const buckets: MountPartInstance[][] = [[], [], [], [], []];
  for (const p of availableParts) {
    buckets[SHAPE_TO_IDX[p.shape]].push(p);
  }
  for (let s = 0; s < 5; s++) {
    buckets[s].sort((a, b) => {
      const wa = getPartQualityWeight(a);
      const wb = getPartQualityWeight(b);
      if (wb !== wa) return wb - wa;
      return a.id.localeCompare(b.id);
    });
  }

  // 预计算每个形状的前缀品质和，供 O(1) 上界剪枝
  const bucketPrefixWeights: number[][] = buckets.map((list) => {
    const pref = new Array<number>(list.length + 1).fill(0);
    for (let i = 0; i < list.length; i++) {
      pref[i + 1] = pref[i] + getPartQualityWeight(list[i]);
    }
    return pref;
  });

  // 所有零件按品质降序的总前缀和（用于剩余格子数上限剪枝）
  const allSortedWeights = availableParts
    .map((p) => getPartQualityWeight(p))
    .sort((a, b) => b - a);
  const allPrefixWeights = new Array<number>(allSortedWeights.length + 1).fill(0);
  for (let i = 0; i < allSortedWeights.length; i++) {
    allPrefixWeights[i + 1] = allPrefixWeights[i] + allSortedWeights[i];
  }

  const usedCount = [0, 0, 0, 0, 0];
  const boardMasks = new Uint16Array(MOUNT_BOARD_ROWS);
  const skipMasks = new Uint16Array(MOUNT_BOARD_ROWS);
  const currentStack: { placement: PrecomputedPlacement; part: MountPartInstance }[] = [];

  let bestScore = -1;
  let bestFullLines = 0;
  let bestQualityScore = 0;
  let bestStack: { placement: PrecomputedPlacement; part: MountPartInstance }[] = [];
  let nodesVisited = 0;
  let budgetReached = false;

  const lineWeight = prioritizeFullLines && targetMaxLines > 0 ? 1_000_000 : 0;

  function computeCurrentFullLines(): number {
    let fl = 0;
    for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
      if (boardMasks[r] === fullRowMask) fl++;
    }
    return fl;
  }

  function scoreNeatness(p: PrecomputedPlacement): number {
    let score = 0;
    // 1. 优先对齐 2×2 / 4×1 / 1×4 规整带状网格（如 0..3 / 4..7 上下半区）
    if (p.shape === 'O') {
      if ((p.row & 1) === 0) score += 20;
      if ((p.col & 1) === 0) score += 16;
    } else if (p.shape === 'I') {
      if (p.rotation === 90 || p.rotation === 270) {
        // 竖直 4x1 I：优先放在上半区 (row=0) 或下半区 (row=4)
        if (p.row === 0 || p.row === 4) score += 24;
      } else {
        // 横向 1x4 I：优先对齐 4 列块边界
        if (p.col % 4 === 0) score += 20;
      }
    } else {
      if ((p.row & 1) === 0) score += 10;
    }

    // 2. 优先贴合棋盘边缘或已放置零件（减少锯齿空洞，形成方正矩形块）
    for (let i = 0; i < p.masks.length; i++) {
      const r = p.rowStart + i;
      const m = p.masks[i];
      if (r === 0 || r === MOUNT_BOARD_ROWS - 1) score += 4;
      if ((m & 1) !== 0 || (m & (1 << (cols - 1))) !== 0) score += 4;
      if (r > 0 && (boardMasks[r - 1] & m) !== 0) score += 6;
      if (r + 1 < MOUNT_BOARD_ROWS && (boardMasks[r + 1] & m) !== 0) score += 6;
      if ((boardMasks[r] & ((m << 1) | (m >>> 1))) !== 0) score += 6;
    }

    // 3. 偏好紧凑的左对齐扫描顺序
    score -= p.col * 0.5 + p.row * 0.2;
    return score;
  }

  function recordBest(curQualityScore: number): void {
    const fl = computeCurrentFullLines();
    const effFl = targetMaxLines > 0 ? Math.min(fl, targetMaxLines) : 0;
    const score = effFl * lineWeight + curQualityScore * 10 + currentStack.length;
    if (score > bestScore) {
      bestScore = score;
      bestFullLines = fl;
      bestQualityScore = curQualityScore;
      bestStack = currentStack.slice();
    }
  }

  function canPlace(p: PrecomputedPlacement): boolean {
    for (let i = 0; i < p.masks.length; i++) {
      const r = p.rowStart + i;
      if (((boardMasks[r] | skipMasks[r]) & p.masks[i]) !== 0) {
        return false;
      }
    }
    return true;
  }

  function computeUpperBound(
    curQualityScore: number,
    occupiedAndSkippedCells: number,
    remainParts: number,
  ): number {
    const freeCells = totalCells - occupiedAndSkippedCells;
    const maxAdditionalParts = Math.min(remainParts, Math.floor(freeCells / 4));

    // 计算还能被填满的横行上界（任何含 skip 格的行都无法满行）
    let maxPossibleLines = 0;
    if (lineWeight > 0) {
      let neededCellsForRows: number[] = [];
      for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
        if (boardMasks[r] === fullRowMask) {
          maxPossibleLines++;
        } else if (skipMasks[r] === 0) {
          neededCellsForRows.push(cols - popcount12(boardMasks[r]));
        }
      }
      if (neededCellsForRows.length > 0 && maxAdditionalParts > 0) {
        neededCellsForRows.sort((a, b) => a - b);
        let budgetCells = maxAdditionalParts * 4;
        for (const need of neededCellsForRows) {
          if (budgetCells >= need) {
            budgetCells -= need;
            maxPossibleLines++;
          } else {
            break;
          }
        }
      }
      if (maxPossibleLines > targetMaxLines) maxPossibleLines = targetMaxLines;
    }

    // 品质上界：取各桶剩余可用件中最高的 maxAdditionalParts 件之和（宽松上界）
    let maxExtraQuality = 0;
    if (maxAdditionalParts > 0) {
      // 简单 O(5) 上界：取每桶剩余前 maxAdditionalParts 的总和，与全局前 maxAdditionalParts 取较小值
      let sumBuckets = 0;
      for (let s = 0; s < 5; s++) {
        const rem = buckets[s].length - usedCount[s];
        if (rem <= 0) continue;
        const take = Math.min(rem, maxAdditionalParts);
        sumBuckets += bucketPrefixWeights[s][usedCount[s] + take] - bucketPrefixWeights[s][usedCount[s]];
      }
      const globalTop =
        allPrefixWeights[Math.min(allSortedWeights.length, currentStack.length + maxAdditionalParts)] -
        allPrefixWeights[Math.min(allSortedWeights.length, currentStack.length)];
      maxExtraQuality = Math.min(sumBuckets, Math.max(globalTop, sumBuckets));
    }

    return (
      maxPossibleLines * lineWeight +
      (curQualityScore + maxExtraQuality) * 10 +
      (currentStack.length + maxAdditionalParts)
    );
  }

  function dfs(
    curQualityScore: number,
    occupiedAndSkippedCells: number,
    remainParts: number,
    allowSkip: boolean,
  ): void {
    if (budgetReached) return;
    nodesVisited++;
    if (nodesVisited >= maxNodes) {
      budgetReached = true;
      return;
    }
    if (budgetMs > 0 && (nodesVisited & 63) === 0 && nowMs() - startTime >= budgetMs) {
      budgetReached = true;
      return;
    }

    recordBest(curQualityScore);

    if (remainParts <= 0 || totalCells - occupiedAndSkippedCells < 4) {
      return;
    }

    const ub = computeUpperBound(curQualityScore, occupiedAndSkippedCells, remainParts);
    if (ub <= bestScore + 1e-6) {
      return;
    }

    // MRV：找所有未占用且未跳过的格子中，合法覆盖放置数最少的格子
    let chosenCell = -1;
    let chosenOptions: PrecomputedPlacement[] | null = null;
    let minCount = Infinity;

    for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
      const rowBlocked = boardMasks[r] | skipMasks[r];
      if (rowBlocked === fullRowMask) continue;
      for (let c = 0; c < cols; c++) {
        if ((rowBlocked & (1 << c)) !== 0) continue;
        const ci = r * cols + c;
        const cands = cache.byCell[ci];
        let count = 0;
        for (let k = 0; k < cands.length; k++) {
          const p = cands[k];
          if (usedCount[p.shapeIdx] >= buckets[p.shapeIdx].length) continue;
          if (canPlace(p)) count++;
        }
        if (count === 0) {
          if (!allowSkip) {
            // 完美覆盖模式下遇到死格直接回溯
            return;
          }
          chosenCell = ci;
          chosenOptions = [];
          minCount = 0;
          break;
        }
        if (count < minCount) {
          minCount = count;
          chosenCell = ci;
          if (minCount === 1) break;
        }
      }
      if (minCount <= 1) break;
    }

    if (chosenCell === -1) return;

    if (chosenOptions === null) {
      chosenOptions = [];
      const cands = cache.byCell[chosenCell];
      for (let k = 0; k < cands.length; k++) {
        const p = cands[k];
        if (usedCount[p.shapeIdx] >= buckets[p.shapeIdx].length) continue;
        if (canPlace(p)) chosenOptions.push(p);
      }
      // 优先尝试高品零件，同品质按方正整洁度排序
      chosenOptions.sort((a, b) => {
        const qa = getPartQualityWeight(buckets[a.shapeIdx][usedCount[a.shapeIdx]]);
        const qb = getPartQualityWeight(buckets[b.shapeIdx][usedCount[b.shapeIdx]]);
        if (Math.abs(qb - qa) > 1e-6) return qb - qa;
        const na = scoreNeatness(a);
        const nb = scoreNeatness(b);
        if (Math.abs(nb - na) > 1e-6) return nb - na;
        return a.id - b.id;
      });
    }

    // 1. 尝试放置合法零件
    for (let i = 0; i < chosenOptions.length; i++) {
      const p = chosenOptions[i];
      const part = buckets[p.shapeIdx][usedCount[p.shapeIdx]];
      usedCount[p.shapeIdx]++;
      for (let m = 0; m < p.masks.length; m++) {
        boardMasks[p.rowStart + m] |= p.masks[m];
      }
      currentStack.push({ placement: p, part });

      dfs(
        curQualityScore + getPartQualityWeight(part),
        occupiedAndSkippedCells + 4,
        remainParts - 1,
        allowSkip,
      );

      currentStack.pop();
      for (let m = 0; m < p.masks.length; m++) {
        boardMasks[p.rowStart + m] ^= p.masks[m];
      }
      usedCount[p.shapeIdx]--;

      if (budgetReached) return;
      // 如果完美覆盖已经把整盘填满且达到最高理论品质，可提前结束
      if (!allowSkip && currentStack.length === 0 && bestStack.length === def.maxParts) {
        return;
      }
    }

    // 2. 允许空格降级模式下，尝试跳过该格
    if (allowSkip) {
      const sr = Math.floor(chosenCell / cols);
      const sc = chosenCell % cols;
      skipMasks[sr] |= 1 << sc;
      dfs(curQualityScore, occupiedAndSkippedCells + 1, remainParts, true);
      skipMasks[sr] ^= 1 << sc;
    }
  }

  // 第零阶段：优先尝试「4 行高稳定矩形组合（2个同种/2种稳定块）」铺满上下两排，生成最方正整洁的摆法
  if (availableParts.length >= def.maxParts) {
    const macroUsed = [0, 0, 0, 0, 0];
    const macroChosen: { band: number; col: number; block: MacroBlockDef }[] = [];
    let bestMacroQuality = -1;
    let bestMacroChosen: { band: number; col: number; block: MacroBlockDef }[] | null = null;
    let macroSteps = 0;

    const searchMacro = (band: number, col: number, curQ: number) => {
      if (macroSteps >= 2500) return;
      macroSteps++;
      if (col === cols) {
        if (band === 0) {
          searchMacro(1, 0, curQ);
          return;
        }
        if (curQ > bestMacroQuality + 1e-6) {
          bestMacroQuality = curQ;
          bestMacroChosen = macroChosen.slice();
        }
        return;
      }
      const remCols = cols - col;
      // 按当前可用最高品质增量排序候选组合块
      const cands: { block: MacroBlockDef; gainQ: number }[] = [];
      for (const blk of MACRO_BLOCKS_4H) {
        if (blk.width > remCols) continue;
        let ok = true;
        let gainQ = 0;
        for (let s = 0; s < 5; s++) {
          const n = blk.need[s];
          if (n === 0) continue;
          if (macroUsed[s] + n > buckets[s].length) {
            ok = false;
            break;
          }
          gainQ += bucketPrefixWeights[s][macroUsed[s] + n] - bucketPrefixWeights[s][macroUsed[s]];
        }
        if (ok) cands.push({ block: blk, gainQ });
      }
      cands.sort((a, b) => b.gainQ / b.block.width - a.gainQ / a.block.width);
      for (const { block, gainQ } of cands) {
        for (let s = 0; s < 5; s++) macroUsed[s] += block.need[s];
        macroChosen.push({ band, col, block });
        searchMacro(band, col + block.width, curQ + gainQ);
        macroChosen.pop();
        for (let s = 0; s < 5; s++) macroUsed[s] -= block.need[s];
        if (bestMacroChosen && macroSteps >= 800) return;
      }
    };

    searchMacro(0, 0, 0);

    if (bestMacroChosen) {
      const pickIdx = [0, 0, 0, 0, 0];
      const usedIds = new Set<string>();
      const placements: MountBoardPlacement[] = [];
      for (const item of bestMacroChosen as { band: number; col: number; block: MacroBlockDef }[]) {
        const baseR = item.band * 4;
        for (const piece of item.block.pieces) {
          const part = buckets[piece.shapeIdx][pickIdx[piece.shapeIdx]++];
          usedIds.add(part.id);
          placements.push({
            ...part,
            mountId,
            row: baseR + piece.dr,
            col: item.col + piece.dc,
            rotation: piece.rotation,
          });
        }
      }
      const check = validateMountBoard(mountId, placements);
      if (check.valid && check.fullLines === MOUNT_BOARD_ROWS) {
        const remainingParts = availableParts.filter((p) => !usedIds.has(p.id));
        return {
          mountId,
          placements,
          remainingParts,
          fullLines: check.fullLines,
          effectiveLines: targetMaxLines > 0 ? Math.min(check.fullLines, targetMaxLines) : 0,
          qualityScore: bestMacroQuality,
          nodesVisited: macroSteps,
          budgetReached: false,
        };
      }
    }
  }

  // 零号兜底：极速贪心预填充（< 0.5ms），确保任何时候（即使预算极紧）bestStack 都至少是一套完整/高填充率的合法摆法，绝不退化为只摆 1 件
  {
    const gUsed = [0, 0, 0, 0, 0];
    const gMasks = new Uint16Array(MOUNT_BOARD_ROWS);
    const gStack: { placement: PrecomputedPlacement; part: MountPartInstance }[] = [];
    let gQ = 0;

    for (let step = 0; step < def.maxParts; step++) {
      let bestP: PrecomputedPlacement | null = null;
      let bestPScore = -Infinity;

      // 找到第一个空格
      let targetCell = -1;
      for (let r = 0; r < MOUNT_BOARD_ROWS && targetCell === -1; r++) {
        if (gMasks[r] === fullRowMask) continue;
        for (let c = 0; c < cols; c++) {
          if ((gMasks[r] & (1 << c)) === 0) {
            targetCell = r * cols + c;
            break;
          }
        }
      }
      if (targetCell === -1) break;

      const tryList = cache.byCell[targetCell];
      for (let k = 0; k < tryList.length; k++) {
        const p = tryList[k];
        if (gUsed[p.shapeIdx] >= buckets[p.shapeIdx].length) continue;
        let ok = true;
        for (let m = 0; m < p.masks.length; m++) {
          if ((gMasks[p.rowStart + m] & p.masks[m]) !== 0) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const qw = getPartQualityWeight(buckets[p.shapeIdx][gUsed[p.shapeIdx]]);
        const sc = qw * 100 + scoreNeatness(p);
        if (sc > bestPScore) {
          bestPScore = sc;
          bestP = p;
        }
      }

      if (!bestP) {
        // 第一个空格无合法件时，在全盘找任意可放的最高品质合法件
        for (let k = 0; k < cache.allPlacements.length; k++) {
          const p = cache.allPlacements[k];
          if (gUsed[p.shapeIdx] >= buckets[p.shapeIdx].length) continue;
          let ok = true;
          for (let m = 0; m < p.masks.length; m++) {
            if ((gMasks[p.rowStart + m] & p.masks[m]) !== 0) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          const qw = getPartQualityWeight(buckets[p.shapeIdx][gUsed[p.shapeIdx]]);
          const sc = qw * 100 + scoreNeatness(p);
          if (sc > bestPScore) {
            bestPScore = sc;
            bestP = p;
          }
        }
      }
      if (!bestP) break;

      const part = buckets[bestP.shapeIdx][gUsed[bestP.shapeIdx]++];
      for (let m = 0; m < bestP.masks.length; m++) {
        gMasks[bestP.rowStart + m] |= bestP.masks[m];
      }
      gStack.push({ placement: bestP, part });
      gQ += getPartQualityWeight(part);
    }

    if (gStack.length > 0) {
      let gFl = 0;
      for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
        if (gMasks[r] === fullRowMask) gFl++;
      }
      const gEff = targetMaxLines > 0 ? Math.min(gFl, targetMaxLines) : 0;
      bestScore = gEff * lineWeight + gQ * 10 + gStack.length;
      bestFullLines = gFl;
      bestQualityScore = gQ;
      bestStack = gStack;
    }
  }

  // 第一阶段：当库存足够铺满整盘时，先用一半节点预算尝试快速完美覆盖（无空格）
  if (availableParts.length >= def.maxParts) {
    const savedMax = maxNodes;
    const perfectNodes = Math.max(400, Math.floor(savedMax * 0.45));
    // 临时跑完美覆盖
    const origBudgetReached = budgetReached;
    void origBudgetReached;
    const savedLimit = maxNodes;
    void savedLimit;
    // 用嵌套函数或直接限制节点
    const prevNodes = nodesVisited;
    const runPerfect = () => {
      const targetLimit = prevNodes + perfectNodes;
      const dfsPerfect = (curQ: number, occ: number, rem: number) => {
        if (nodesVisited >= targetLimit || bestStack.length === def.maxParts) return;
        if (budgetMs > 0 && (nodesVisited & 63) === 0 && nowMs() - startTime >= budgetMs) {
          budgetReached = true;
          return;
        }
        nodesVisited++;
        recordBest(curQ);
        if (rem <= 0 || totalCells - occ < 4) return;
        let chosenCell = -1;
        let minC = Infinity;
        for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
          if (boardMasks[r] === fullRowMask) continue;
          for (let c = 0; c < cols; c++) {
            if ((boardMasks[r] & (1 << c)) !== 0) continue;
            const ci = r * cols + c;
            const cands = cache.byCell[ci];
            let cnt = 0;
            for (let k = 0; k < cands.length; k++) {
              const p = cands[k];
              if (usedCount[p.shapeIdx] >= buckets[p.shapeIdx].length) continue;
              if (canPlace(p)) cnt++;
            }
            if (cnt === 0) return;
            if (cnt < minC) {
              minC = cnt;
              chosenCell = ci;
              if (minC === 1) break;
            }
          }
          if (minC === 1) break;
        }
        if (chosenCell === -1) return;
        const opts: PrecomputedPlacement[] = [];
        for (const p of cache.byCell[chosenCell]) {
          if (usedCount[p.shapeIdx] >= buckets[p.shapeIdx].length) continue;
          if (canPlace(p)) opts.push(p);
        }
        opts.sort((a, b) => {
          const qa = getPartQualityWeight(buckets[a.shapeIdx][usedCount[a.shapeIdx]]);
          const qb = getPartQualityWeight(buckets[b.shapeIdx][usedCount[b.shapeIdx]]);
          if (Math.abs(qb - qa) > 1e-6) return qb - qa;
          const na = scoreNeatness(a);
          const nb = scoreNeatness(b);
          if (Math.abs(nb - na) > 1e-6) return nb - na;
          return a.id - b.id;
        });
        for (const p of opts) {
          const part = buckets[p.shapeIdx][usedCount[p.shapeIdx]];
          usedCount[p.shapeIdx]++;
          for (let m = 0; m < p.masks.length; m++) boardMasks[p.rowStart + m] |= p.masks[m];
          currentStack.push({ placement: p, part });
          dfsPerfect(curQ + getPartQualityWeight(part), occ + 4, rem - 1);
          currentStack.pop();
          for (let m = 0; m < p.masks.length; m++) boardMasks[p.rowStart + m] ^= p.masks[m];
          usedCount[p.shapeIdx]--;
          if (bestStack.length === def.maxParts || nodesVisited >= targetLimit || budgetReached) {
            return;
          }
        }
      };
      dfsPerfect(0, 0, availableParts.length);
    };
    runPerfect();
  }

  // 第二阶段：若尚未找到全满覆盖（或库存不足 1 盘），进入允许空格的完整 MRV 分支定界搜索
  if (!budgetReached && bestStack.length < Math.min(def.maxParts, availableParts.length)) {
    dfs(0, 0, availableParts.length, true);
  }

  const usedIds = new Set<string>();
  const placements: MountBoardPlacement[] = bestStack.map(({ placement, part }) => {
    usedIds.add(part.id);
    return {
      ...part,
      mountId,
      row: placement.row,
      col: placement.col,
      rotation: placement.rotation,
    };
  });

  // 安全兜底校验
  const check = validateMountBoard(mountId, placements);
  if (!check.valid) {
    return {
      mountId,
      placements: [],
      remainingParts: availableParts.slice(),
      fullLines: 0,
      effectiveLines: 0,
      qualityScore: 0,
      nodesVisited,
      budgetReached,
    };
  }

  const remainingParts = availableParts.filter((p) => !usedIds.has(p.id));
  const effectiveLines = targetMaxLines > 0 ? Math.min(check.fullLines, targetMaxLines) : 0;

  return {
    mountId,
    placements,
    remainingParts,
    fullLines: check.fullLines,
    effectiveLines,
    qualityScore: bestQualityScore,
    nodesVisited,
    budgetReached,
  };
}

export * from './models';
export * from './solver';
export * from './recommendations';

import type { Board, Recommendation, SolveResult } from './models';

/**
 * Formats a 0-based board cell index as spreadsheet-style coordinates (e.g. A1, D5).
 */
export function formatCellCoord(idx: number, size: number): string {
  return `${String.fromCharCode(65 + (idx % size))}${Math.floor(idx / size) + 1}`;
}

/**
 * Maps a gem probability [0, 1] into an integer heatmap bucket [0, 10].
 */
export function getHeatBucket(probability: number): number {
  return Math.min(10, Math.max(0, Math.round(probability * 10)));
}

export interface TidemystSolveSummary {
  unknownIdx: number[];
  best: number[];
  maxProb: number;
  remaining: number;
  reviewCount: number;
  summaryText: string;
}

/**
 * Computes unified UI summary metrics and status text for a solved Tidemyst board.
 */
export function summarizeTidemystSolve(
  board: Pick<Board, 'size' | 'totalGems' | 'cells'>,
  solved: SolveResult,
  rec: Recommendation,
): TidemystSolveSummary {
  const unknownIdx = board.cells
    .map((c, i) => (c.observed === 'unknown' && !c.flagged ? i : -1))
    .filter((i) => i >= 0);
  const best = rec.next.length
    ? rec.next
    : rec.best.filter((i) => unknownIdx.includes(i));
  const maxProb = rec.max;
  const gemFoundCount = board.cells.filter((c) => c.observed === 'gem').length;
  const remaining = Math.max(0, board.totalGems - gemFoundCount);
  const reviewCount = board.cells.filter((c) => Boolean(c.recognition)).length;

  let summaryText = '';
  if (solved.status === 'conflict') {
    summaryText = solved.message || '当前线索存在数字冲突，请检查标记。';
  } else if (solved.status === 'limited') {
    summaryText = solved.message || '未知区域组合过多，请先翻开更多格子。';
  } else if (best.length) {
    summaryText = `下一步 ${formatCellCoord(best[0], board.size)} · 宝石概率 ${Math.round(maxProb * 100)}%`;
  } else if (unknownIdx.length) {
    summaryText =
      remaining <= 0
        ? '当前房间宝石已全部找到。'
        : '暂无高概率推荐格，可参考信息位或概率视图。';
  } else {
    summaryText = '当前没有待探索的未知格子。';
  }

  return {
    unknownIdx,
    best,
    maxProb,
    remaining,
    reviewCount,
    summaryText,
  };
}

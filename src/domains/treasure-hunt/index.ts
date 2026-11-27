export * from './models';
export * from './solver';

import type { Pixels } from '../tidemyst/recognition/pixels';
import { detectTreasureBoardWithMode, type DetectedChest } from './detector';
import {
  BOARD_COLS,
  CELL_COUNT,
  START_INDEX,
  createEmptyBoard,
  type ChestValue,
  type TreasureCell,
} from './models';
import { solveTreasurePath } from './solver';

export interface TreasureBoardRecognitionResult {
  detected: DetectedChest[];
  detectedPartyMode: boolean;
  cells: TreasureCell[];
}

export interface TreasureRouteStepSummary {
  row: number;
  col: number;
  gained: ChestValue;
}

export interface TreasureRouteSummary {
  profit: number;
  steps: TreasureRouteStepSummary[];
}

/**
 * Recognizes a treasure hunt screenshot and determines its mode from the board colors.
 */
export function recognizeTreasureBoard(
  pixels: Pixels,
  options: { preferredPartyMode?: boolean } = {},
): TreasureBoardRecognitionResult {
  const { detected, detectedPartyMode } = detectTreasureBoardWithMode(pixels, options);

  const cells = createEmptyBoard();
  for (const item of detected) {
    if (item.index >= 0 && item.index < CELL_COUNT && item.index !== START_INDEX) {
      cells[item.index] = { value: item.value, path: null };
    }
  }

  return { detected, detectedPartyMode, cells };
}

/**
 * Solves the optimal 15-step path and computes per-step chest gains.
 */
export function buildTreasureRouteSummary(
  chestValues: readonly ChestValue[],
): TreasureRouteSummary {
  const board: TreasureCell[] = chestValues.map((value) => ({ value, path: null }));
  const solved = solveTreasurePath(board);
  return {
    profit: solved.profit,
    steps: solved.steps.map((s, idx) => ({
      row: s.row,
      col: s.col,
      gained: idx === 0 ? 0 : (chestValues[s.row * BOARD_COLS + s.col] ?? 0),
    })),
  };
}

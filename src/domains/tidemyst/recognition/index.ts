import { createBoard, type Board, type BoardSize, type Cell } from '../models';
import { GAME_DIGIT_TEMPLATES } from './gameDigitTemplates';
import {
  cellRect,
  classifyCell,
  cropPixels,
  detectGrid,
  type GridDetection,
  type Pixels,
  type RecognitionCell,
} from './pixels';
import { classifyTidemystCellZScore } from './sioFusion';

export * from './pixels';
export * from './gameBoard';
export * from './glyph';
export * from './gameDigitTemplates';
export * from './dimensions';
export { recognizeRoomNumber } from './roomNumber';
export * from './sioFusion';

export interface TidemystPixelRecognitionResult {
  grid: GridDetection;
  cells: RecognitionCell[];
  reviewCount: number;
}

export interface TidemystRecognitionOptions {
  preferredSize?: BoardSize;
  minGridConfidence?: number;
}

export interface ImportedTidemystBoardResult {
  board: Board;
  detectedRoom: string | null;
  reviewCount: number;
}

/**
 * Pure pixel-based Tidemyst board recognition (zero DOM / Tesseract dependency).
 * Uses Z-score template fusion first for tidemyst boards, falling back to calibrated game digit templates.
 */
export function recognizeTidemystBoardFromPixels(
  image: Pixels,
  preferredSizeOrOptions?: BoardSize | TidemystRecognitionOptions,
): TidemystPixelRecognitionResult {
  const options: TidemystRecognitionOptions =
    typeof preferredSizeOrOptions === 'number'
      ? { preferredSize: preferredSizeOrOptions }
      : (preferredSizeOrOptions ?? {});
  const minGridConfidence = options.minGridConfidence ?? 0;

  const grid = detectGrid(image, options.preferredSize);
  if (minGridConfidence > 0 && grid.confidence < minGridConfidence) {
    throw new Error('未在截图中检测到完整的潮汐秘境棋盘');
  }

  const total = grid.size * grid.size;
  const cells: RecognitionCell[] = [];
  let reviewCount = 0;

  for (let i = 0; i < total; i++) {
    const patch = cropPixels(image, cellRect(grid.rect, grid.size, i));
    const zscore =
      grid.profile === 'tidemyst' ? classifyTidemystCellZScore(patch) : null;
    const recognized =
      zscore && !zscore.needsReview
        ? zscore
        : classifyCell(patch, GAME_DIGIT_TEMPLATES, grid.profile);
    if (recognized.needsReview) reviewCount += 1;
    cells.push(recognized);
  }

  return { grid, cells, reviewCount };
}

/**
 * Converts raw recognized cells into solver-safe board cells.
 * Low-confidence digit guesses stay `unknown` with `recognition` metadata so they never poison constraint solving.
 */
export function buildImportedTidemystCells(recognizedCells: RecognitionCell[]): {
  cells: Cell[];
  reviewCount: number;
} {
  let reviewCount = 0;
  const cells = recognizedCells.map((rc): Cell => {
    const confident =
      rc.cell.observed !== 'unknown' &&
      (!rc.needsReview || rc.confidence >= 0.9);
    const uncertain =
      (rc.cell.observed !== 'unknown' && !confident) || rc.needsReview;
    if (uncertain) reviewCount += 1;

    return {
      observed:
        rc.cell.observed === 'unknown' || confident
          ? rc.cell.observed
          : 'unknown',
      flagged:
        confident || rc.cell.observed === 'unknown' ? rc.cell.flagged : false,
      local: false,
      ...(uncertain
        ? {
            recognition: {
              suggested: rc.cell.observed,
              confidence: rc.confidence,
              reason: rc.reason,
            },
          }
        : {}),
    };
  });

  return { cells, reviewCount };
}

/**
 * Builds a complete solver-ready Board from recognized grid size and cell candidates.
 */
export function buildImportedTidemystBoard(
  size: BoardSize | number,
  detectedRoom: string | null,
  recognizedCells: RecognitionCell[],
): ImportedTidemystBoardResult {
  const board = createBoard(
    size as BoardSize,
    detectedRoom || '1',
    false,
  );
  const { cells, reviewCount } = buildImportedTidemystCells(recognizedCells);
  board.cells = cells;
  return { board, detectedRoom, reviewCount };
}

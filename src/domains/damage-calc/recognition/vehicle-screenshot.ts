/**
 * 《弹壳特攻队》载具棋盘截图纯视觉离线识别器（纯 TypeScript，零外部依赖，兼容微信小程序离屏画布）
 *
 * 识别管线（基于真实 5.4.1 游戏截图逐像素校准）：
 * 1. 自适应扫描棋盘高饱和度区域，精准定位 8×12 / 8×9 / 8×7 网格边界；
 * 2. 结合棋盘宽高比（1.5 / 1.125 / 0.875）与顶部载具栏高亮绿勾精准判定车型，采样星槽判定 0~8★；
 * 3. 逐格采样「内四角环」获取纯主体色（避开外亮边与中心菱形），对比「中心 3×3」L1 色差判定 +1 菱形纹理（金/金+1、紫/紫+1）；
 * 4. 逐对检测相邻同色格公共边中点与主体色 L1 差值（同一零件内部连续 < 55，不同零件亮黄/浅色外边分隔 > 100），
 *    BFS 聚合为 4 格连通块并严格按禁止镜像的 O/I/T/L/J 15 朝向匹配。
 */

import { CORE_DIGIT_TEMPLATES } from '../../cores/coreDigitTemplates';
import { matchGameDigit, normalizeMask } from '../../tidemyst/recognition/glyph';
import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  ALL_MOUNT_IDS,
  MOUNT_BOARD_ROWS,
  MOUNT_DATABASE,
  MOUNT_PART_SHAPES,
  MOUNT_SHAPE_ORIENTATIONS,
  type MountId,
  type MountPartQuality,
  type MountPartRotation,
  type MountPartShape,
  type MountPartStatKey,
} from '../constants/mount-database';
import type { MountBoardPlacement } from '../engine/mount-eval';
import {
  MOUNT_SKILL_ICON_TEMPLATES,
  MOUNT_SKILL_TEMPLATE_SIZE,
  MOUNT_STAT_PREFIX_H,
  MOUNT_STAT_PREFIX_TEMPLATES,
  MOUNT_STAT_PREFIX_W,
} from './vehicle-templates';

export interface VehicleBoardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RecognizedBoardCell {
  row: number;
  col: number;
  quality: MountPartQuality | null;
  confidence: number;
  meanR: number;
  meanG: number;
  meanB: number;
  diamondDiff: number;
}

export interface ReviewCellWarning {
  row: number;
  col: number;
  reason: 'low-confidence' | 'ambiguous-cluster' | 'residual-fragment' | 'invalid-shape';
}

export interface RecognizedVehiclePart {
  id: string;
  shape: MountPartShape;
  quality: MountPartQuality;
  row: number;
  col: number;
  rotation: MountPartRotation;
  confidence: number;
  needsReview: boolean;
}

export interface VehicleScreenshotRecognitionResult {
  mountId: MountId;
  mountConfidence: number;
  stars: number;
  starsConfidence: number;
  boardCols: number;
  boardRect: VehicleBoardRect;
  cells: RecognizedBoardCell[][];
  parts: RecognizedVehiclePart[];
  reviewCells: ReviewCellWarning[];
  overallConfidence: number;
  needsReview: boolean;
}

export interface VehicleScreenshotHints {
  mountId?: MountId;
  stars?: number;
}

export interface VehicleStatsRowResult {
  stat: MountPartStatKey;
  value: number;
  confidence: number;
}

export interface VehicleStatsRecognitionResult {
  kind: 'stats';
  mountId: MountId;
  mountConfidence: number;
  stars: number;
  starsConfidence: number;
  stats: Partial<Record<MountPartStatKey, number>>;
  rows: VehicleStatsRowResult[];
  overallConfidence: number;
  needsReview: boolean;
}

export interface VehicleBoardRecognitionWithKind extends VehicleScreenshotRecognitionResult {
  kind: 'board';
}

export type VehicleUnifiedRecognitionResult =
  | VehicleBoardRecognitionWithKind
  | VehicleStatsRecognitionResult;

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
}

function getPixelRgb(pixels: Pixels, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(pixels.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(pixels.height - 1, Math.round(y)));
  const idx = (cy * pixels.width + cx) * 4;
  return [pixels.data[idx], pixels.data[idx + 1], pixels.data[idx + 2]];
}

function sampleBoxMeanRgb(
  pixels: Pixels,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number, number] {
  const ix0 = Math.max(0, Math.floor(x0));
  const iy0 = Math.max(0, Math.floor(y0));
  const ix1 = Math.min(pixels.width - 1, Math.ceil(x1));
  const iy1 = Math.min(pixels.height - 1, Math.ceil(y1));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let cnt = 0;
  const stepX = Math.max(1, Math.floor((ix1 - ix0) / 5));
  const stepY = Math.max(1, Math.floor((iy1 - iy0) / 5));
  for (let y = iy0; y <= iy1; y += stepY) {
    for (let x = ix0; x <= ix1; x += stepX) {
      const idx = (y * pixels.width + x) * 4;
      sr += pixels.data[idx];
      sg += pixels.data[idx + 1];
      sb += pixels.data[idx + 2];
      cnt++;
    }
  }
  if (cnt === 0) return [0, 0, 0];
  return [sr / cnt, sg / cnt, sb / cnt];
}

/**
 * 基于主体环 HSV + 中心菱形 L1 色差区分空格与 7 档品质
 * （实测：金+1 / 紫+1 中心菱形 L1 差值 ~90..125，普通金 / 紫 ~4..14，阈值 40 区分度 > 6x）
 */
export function classifyCellQuality(
  r: number,
  g: number,
  b: number,
  diamondDiff = 0,
): { quality: MountPartQuality | null; confidence: number } {
  const [h, s, v] = rgbToHsv(r, g, b);

  // 暗色低饱和度 => 棋盘空格
  if (v < 0.28 || s < 0.22) {
    return { quality: null, confidence: v < 0.22 && s < 0.18 ? 0.94 : 0.68 };
  }

  // 传奇红 / 玫红 (hue 325..360 或 0..13)
  if (h >= 325 || h <= 13) {
    return { quality: 'red', confidence: s > 0.48 ? 0.94 : 0.78 };
  }
  // 卓越金 / 金+1 (hue 14..58)
  if (h > 13 && h <= 58) {
    const isGold1 = diamondDiff > 40;
    return { quality: isGold1 ? 'gold1' : 'gold', confidence: 0.92 };
  }
  // 精良绿 (hue 75..165)
  if (h >= 75 && h <= 165) {
    return { quality: 'green', confidence: 0.9 };
  }
  // 稀有蓝 (hue 180..245)
  if (h >= 180 && h <= 245) {
    return { quality: 'blue', confidence: 0.9 };
  }
  // 史诗紫 / 紫+1 (hue 246..324)
  if (h >= 246 && h < 325) {
    const isPurple1 = diamondDiff > 40;
    return { quality: isPurple1 ? 'purple1' : 'purple', confidence: 0.92 };
  }

  return { quality: null, confidence: 0.4 };
}

function getBaseColorFamily(q: MountPartQuality | null): string | null {
  if (!q) return null;
  if (q === 'gold' || q === 'gold1') return 'gold';
  if (q === 'purple' || q === 'purple1') return 'purple';
  return q;
}

/**
 * 精准定位游戏内载具棋盘矩形区域
 */
function locateVehicleBoardRect(pixels: Pixels): VehicleBoardRect {
  const { width, height } = pixels;
  const searchY0 = Math.floor(height * 0.39);
  const searchY1 = Math.floor(height * 0.74);
  const searchX0 = Math.floor(width * 0.03);
  const searchX1 = Math.floor(width * 0.97);

  let topY = -1;
  let botY = -1;
  for (let y = searchY0; y <= searchY1; y++) {
    let activeCols = 0;
    let totalSamples = 0;
    for (let x = searchX0; x <= searchX1; x += 2) {
      const [r, g, b] = getPixelRgb(pixels, x, y);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max > 0 ? (max - min) / max : 0;
      if (sat > 0.35 && max > 90) activeCols++;
      totalSamples++;
    }
    if (activeCols / Math.max(1, totalSamples) > 0.45) {
      if (topY === -1) topY = y;
      botY = y;
    }
  }

  if (topY === -1 || botY - topY < height * 0.14) {
    return {
      x: Math.round(width * 0.068),
      y: Math.round(height * 0.431),
      width: Math.round(width * 0.867),
      height: Math.round(height * 0.268),
    };
  }

  let leftX = searchX1;
  let rightX = searchX0;
  for (let x = searchX0; x <= searchX1; x++) {
    let activeRows = 0;
    let totalSamples = 0;
    for (let y = topY; y <= botY; y += 2) {
      const [r, g, b] = getPixelRgb(pixels, x, y);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max > 0 ? (max - min) / max : 0;
      if (sat > 0.35 && max > 90) activeRows++;
      totalSamples++;
    }
    if (activeRows / Math.max(1, totalSamples) > 0.45) {
      if (x < leftX) leftX = x;
      if (x > rightX) rightX = x;
    }
  }

  if (rightX - leftX < width * 0.35) {
    return {
      x: Math.round(width * 0.068),
      y: topY,
      width: Math.round(width * 0.867),
      height: Math.max(16, botY - topY + 1),
    };
  }

  return {
    x: leftX,
    y: topY,
    width: Math.max(16, rightX - leftX + 1),
    height: Math.max(16, botY - topY + 1),
  };
}

/**
 * 识别星级区（载具模型正下方 y ∈ [0.270H, 0.298H]，4 颗星槽：灰=0★，黄=1~4★，红=5~8★）
 */
function detectMountStars(pixels: Pixels): { stars: number; confidence: number } {
  const { width, height } = pixels;
  const y0 = Math.floor(height * 0.27);
  const y1 = Math.ceil(height * 0.298);
  const halfW = Math.max(8, Math.round(width * 0.025));
  let yellowCount = 0;
  let redCount = 0;

  for (let i = 0; i < 4; i++) {
    const cx = Math.round(width * (0.2 + i * 0.068));
    let yellowPx = 0;
    let redPx = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = cx - halfW; x <= cx + halfW; x++) {
        const [r, g, b] = getPixelRgb(pixels, x, y);
        if (r > 180 && g > 120 && b < 90) yellowPx++;
        else if (r > 180 && g < 90 && b < 120) redPx++;
      }
    }
    if (redPx >= 20) redCount++;
    else if (yellowPx >= 20) yellowCount++;
  }

  if (redCount > 0) {
    return { stars: Math.min(8, 4 + redCount), confidence: 0.92 };
  }
  return { stars: yellowCount, confidence: 0.92 };
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Bytes(b64: string): Uint8Array {
  const clean = b64.replace(/=+$/, '');
  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_CHARS.indexOf(clean[i]);
    const b = BASE64_CHARS.indexOf(clean[i + 1]);
    const c = i + 2 < clean.length ? BASE64_CHARS.indexOf(clean[i + 2]) : 0;
    const d = i + 3 < clean.length ? BASE64_CHARS.indexOf(clean[i + 3]) : 0;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (p < outLen) out[p++] = (triple >> 16) & 255;
    if (p < outLen) out[p++] = (triple >> 8) & 255;
    if (p < outLen) out[p++] = triple & 255;
  }
  return out;
}

let cachedSkillTemplates: Array<{ mountId: MountId; rgb: Uint8Array }> | null = null;
let cachedPrefixTemplates: Array<{ stat: MountPartStatKey; bits: Uint8Array }> | null = null;

function getMountSkillTemplates(): Array<{ mountId: MountId; rgb: Uint8Array }> {
  if (cachedSkillTemplates) return cachedSkillTemplates;
  cachedSkillTemplates = MOUNT_SKILL_ICON_TEMPLATES.map(([mountId, b64]) => ({
    mountId,
    rgb: decodeBase64Bytes(b64),
  }));
  return cachedSkillTemplates;
}

function getMountPrefixTemplates(): Array<{ stat: MountPartStatKey; bits: Uint8Array }> {
  if (cachedPrefixTemplates) return cachedPrefixTemplates;
  const total = MOUNT_STAT_PREFIX_W * MOUNT_STAT_PREFIX_H;
  cachedPrefixTemplates = MOUNT_STAT_PREFIX_TEMPLATES.map(([stat, b64]) => {
    const raw = decodeBase64Bytes(b64);
    const bits = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      bits[i] = (raw[i >> 3] >> (7 - (i & 7))) & 1;
    }
    return { stat, bits };
  });
  return cachedPrefixTemplates;
}

/**
 * 复用顶部载具信息卡右侧技能图标模板匹配车型（支持 5 辆载具，不受顶部头像栏绿勾影响）
 */
export function detectMountIdFromSkillIcon(
  pixels: Pixels,
  candidateIds?: readonly MountId[],
): { mountId: MountId; confidence: number } {
  const { width, height } = pixels;
  // 定位技能图标内框（基于实测：x ∈ [0.636W, 0.719W], y ∈ [0.238H, 0.277H]）
  const boxX0 = Math.round(width * 0.647);
  const boxY0 = Math.round(height * 0.243);
  const boxX1 = Math.round(width * 0.71);
  const boxY1 = Math.round(height * 0.272);
  const boxW = Math.max(8, boxX1 - boxX0);
  const boxH = Math.max(8, boxY1 - boxY0);

  const templates = getMountSkillTemplates().filter(
    (t) => !candidateIds || candidateIds.includes(t.mountId),
  );
  const N = MOUNT_SKILL_TEMPLATE_SIZE;
  let bestMount: MountId = templates[0]?.mountId ?? 'Doomsteed';
  let bestL1 = Number.POSITIVE_INFINITY;
  let secondL1 = Number.POSITIVE_INFINITY;

  for (const tpl of templates) {
    let minTplL1 = Number.POSITIVE_INFINITY;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        let sumL1 = 0;
        for (let ty = 0; ty < N; ty++) {
          const sy = boxY0 + dy + ((ty + 0.5) * boxH) / N;
          for (let tx = 0; tx < N; tx++) {
            const sx = boxX0 + dx + ((tx + 0.5) * boxW) / N;
            const [r, g, b] = getPixelRgb(pixels, sx, sy);
            const ti = (ty * N + tx) * 3;
            sumL1 +=
              Math.abs(r - tpl.rgb[ti]) +
              Math.abs(g - tpl.rgb[ti + 1]) +
              Math.abs(b - tpl.rgb[ti + 2]);
          }
        }
        const meanL1 = sumL1 / (N * N * 3);
        if (meanL1 < minTplL1) minTplL1 = meanL1;
      }
    }
    if (minTplL1 < bestL1) {
      secondL1 = bestL1;
      bestL1 = minTplL1;
      bestMount = tpl.mountId;
    } else if (minTplL1 < secondL1) {
      secondL1 = minTplL1;
    }
  }

  const margin = Number.isFinite(secondL1) ? secondL1 - bestL1 : 30;
  const confidence =
    bestL1 < 62 && margin >= 8 ? Math.min(0.98, 0.78 + margin / 80) : bestL1 < 80 ? 0.72 : 0.5;
  return { mountId: bestMount, confidence };
}

/**
 * 结合棋盘宽高比、技能图标模板与顶部载具栏高亮绿勾精准推断车型
 */
function inferMountIdFromBoardAndStrip(
  pixels: Pixels,
  rect: VehicleBoardRect,
  hintMountId?: MountId,
): { mountId: MountId; confidence: number } {
  if (hintMountId) return { mountId: hintMountId, confidence: 1.0 };

  const aspect = rect.width / Math.max(1, rect.height);
  if (aspect < 1.0) {
    return { mountId: 'Electric Scooter', confidence: 0.9 };
  }
  if (aspect < 1.3) {
    return { mountId: 'Tech Hoverboard', confidence: 0.9 };
  }

  const legendIds: MountId[] = ['Doomsteed', 'Netherflame Stalker', 'Ruinous Warskitter'];
  const bySkill = detectMountIdFromSkillIcon(pixels, legendIds);
  if (bySkill.confidence >= 0.75) {
    return bySkill;
  }

  // 兜底：统计顶部载具栏各槽位右下角亮绿色对勾像素数
  const { width, height } = pixels;
  const y0 = Math.floor(height * 0.33);
  const y1 = Math.floor(height * 0.39);
  const slotCenterRatios = [0.28, 0.44, 0.61];
  let bestIdx = 0;
  let bestGreenPx = 0;

  for (let i = 0; i < 3; i++) {
    const x0 = Math.floor(width * (slotCenterRatios[i] - 0.06));
    const x1 = Math.floor(width * (slotCenterRatios[i] + 0.08));
    let greenPx = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [r, g, b] = getPixelRgb(pixels, x, y);
        if (g > 170 && g - r > 20 && g - b > 80) {
          greenPx++;
        }
      }
    }
    if (greenPx > bestGreenPx) {
      bestGreenPx = greenPx;
      bestIdx = i;
    }
  }

  return {
    mountId: legendIds[bestIdx],
    confidence: bestGreenPx >= 20 ? 0.96 : 0.6,
  };
}

/**
 * 判断两个相邻同色系格子之间的公共边是否连续（无外框亮边分隔）
 * 实测：同件内部公共边与主体环色差 ~0..15；不同零件之间存在亮黄/浅色外框，色差 ~110..180。
 */
function isSharedEdgeConnected(
  pixels: Pixels,
  rect: VehicleBoardRect,
  cols: number,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  bodyColor: [number, number, number],
): boolean {
  const cellW = rect.width / cols;
  const cellH = rect.height / MOUNT_BOARD_ROWS;
  const mx = rect.x + ((c1 + c2 + 1) * 0.5) * cellW;
  const my = rect.y + ((r1 + r2 + 1) * 0.5) * cellH;

  // 在公共边中点采样 3 个点取最大色差（若遇到外框亮边或细暗线会立刻拉高色差）
  let maxDiff = 0;
  for (const offset of [-2, 0, 2]) {
    const sx = r1 === r2 ? mx + offset : mx;
    const sy = r1 === r2 ? my : my + offset;
    const [er, eg, eb] = getPixelRgb(pixels, sx, sy);
    const diff =
      Math.abs(er - bodyColor[0]) +
      Math.abs(eg - bodyColor[1]) +
      Math.abs(eb - bodyColor[2]);
    if (diff > maxDiff) maxDiff = diff;
  }

  return maxDiff < 55;
}

/**
 * 将 4 格坐标集合匹配到合法的 (shape, rotation, row, col)（严格禁止镜像）
 */
export function matchFourCellsToLegalShape(
  cells: readonly (readonly [number, number])[],
): { shape: MountPartShape; rotation: MountPartRotation; row: number; col: number } | null {
  if (cells.length !== 4) return null;
  const minR = Math.min(...cells.map(([r]) => r));
  const minC = Math.min(...cells.map(([, c]) => c));
  const norm = cells
    .map(([r, c]) => [r - minR, c - minC] as const)
    .sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const sig = norm.map(([r, c]) => `${r},${c}`).join(';');

  for (const shape of MOUNT_PART_SHAPES) {
    for (const orient of MOUNT_SHAPE_ORIENTATIONS[shape]) {
      const oSig = orient.cells.map(([r, c]) => `${r},${c}`).join(';');
      if (oSig === sig) {
        return { shape, rotation: orient.rotation, row: minR, col: minC };
      }
    }
  }
  return null;
}

/**
 * 主入口：识别游戏内载具棋盘截图
 */
export function recognizeVehicleBoardScreenshot(
  pixels: Pixels,
  hints: VehicleScreenshotHints = {},
): VehicleScreenshotRecognitionResult {
  const boardRect = locateVehicleBoardRect(pixels);
  const inferredMount = inferMountIdFromBoardAndStrip(pixels, boardRect, hints.mountId);
  const mountId = inferredMount.mountId;
  const boardCols = MOUNT_DATABASE[mountId].boardCols;
  const starInfo =
    hints.stars !== undefined
      ? { stars: Math.max(0, Math.min(8, Math.floor(hints.stars))), confidence: 1.0 }
      : detectMountStars(pixels);

  const cellW = boardRect.width / boardCols;
  const cellH = boardRect.height / MOUNT_BOARD_ROWS;

  // 1. 逐格采样内四角环（主体色）+ 中心 3×3（+1 菱形检测）
  const cells: RecognizedBoardCell[][] = [];
  const reviewCells: ReviewCellWarning[] = [];

  for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
    const rowArr: RecognizedBoardCell[] = [];
    for (let c = 0; c < boardCols; c++) {
      const qPts: [number, number][] = [
        [boardRect.x + (c + 0.28) * cellW, boardRect.y + (r + 0.28) * cellH],
        [boardRect.x + (c + 0.72) * cellW, boardRect.y + (r + 0.28) * cellH],
        [boardRect.x + (c + 0.28) * cellW, boardRect.y + (r + 0.72) * cellH],
        [boardRect.x + (c + 0.72) * cellW, boardRect.y + (r + 0.72) * cellH],
      ];
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (const [qx, qy] of qPts) {
        const [pr, pg, pb] = getPixelRgb(pixels, qx, qy);
        sr += pr;
        sg += pg;
        sb += pb;
      }
      const mr = sr / 4;
      const mg = sg / 4;
      const mb = sb / 4;

      const cx = boardRect.x + (c + 0.5) * cellW;
      const cy = boardRect.y + (r + 0.5) * cellH;
      const [cr, cg, cb] = sampleBoxMeanRgb(pixels, cx - 1, cy - 1, cx + 1, cy + 1);
      const diamondDiff = Math.abs(cr - mr) + Math.abs(cg - mg) + Math.abs(cb - mb);

      const cls = classifyCellQuality(mr, mg, mb, diamondDiff);
      if (cls.confidence < 0.7) {
        reviewCells.push({ row: r, col: c, reason: 'low-confidence' });
      }
      rowArr.push({
        row: r,
        col: c,
        quality: cls.quality,
        confidence: cls.confidence,
        meanR: mr,
        meanG: mg,
        meanB: mb,
        diamondDiff,
      });
    }
    cells.push(rowArr);
  }

  // 2. 基于公共边连通性做 BFS 分块（同色系内部连通，随后 4 格联合投票确定 +1 档位）
  const visited: boolean[][] = Array.from({ length: MOUNT_BOARD_ROWS }, () =>
    new Array<boolean>(boardCols).fill(false),
  );
  const parts: RecognizedVehiclePart[] = [];
  let partIdx = 0;

  const dirs = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];

  for (let r = 0; r < MOUNT_BOARD_ROWS; r++) {
    for (let c = 0; c < boardCols; c++) {
      const startCell = cells[r][c];
      const startFamily = getBaseColorFamily(startCell.quality);
      if (visited[r][c] || !startFamily) continue;

      const queue: [number, number][] = [[r, c]];
      visited[r][c] = true;
      const cluster: [number, number][] = [];

      while (queue.length > 0) {
        const [cr, cc] = queue.shift()!;
        cluster.push([cr, cc]);
        const cur = cells[cr][cc];
        for (const [dr, dc] of dirs) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (nr < 0 || nr >= MOUNT_BOARD_ROWS || nc < 0 || nc >= boardCols) continue;
          if (visited[nr][nc]) continue;
          const next = cells[nr][nc];
          if (getBaseColorFamily(next.quality) !== startFamily) continue;
          const avgBody: [number, number, number] = [
            (cur.meanR + next.meanR) * 0.5,
            (cur.meanG + next.meanG) * 0.5,
            (cur.meanB + next.meanB) * 0.5,
          ];
          if (
            isSharedEdgeConnected(pixels, boardRect, boardCols, cr, cc, nr, nc, avgBody)
          ) {
            visited[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }

      if (cluster.length === 4) {
        const matched = matchFourCellsToLegalShape(cluster);
        const avgConf =
          cluster.reduce((acc, [rr, cc]) => acc + cells[rr][cc].confidence, 0) / 4;
        // 4 格联合中位数 diamondDiff 投票，稳定区分 gold/gold1 与 purple/purple1
        const diffs = cluster
          .map(([rr, cc]) => cells[rr][cc].diamondDiff)
          .sort((a, b) => a - b);
        const medianDiamond = (diffs[1] + diffs[2]) * 0.5;
        let finalQuality: MountPartQuality = startCell.quality!;
        if (startFamily === 'gold') {
          finalQuality = medianDiamond > 40 ? 'gold1' : 'gold';
        } else if (startFamily === 'purple') {
          finalQuality = medianDiamond > 40 ? 'purple1' : 'purple';
        }

        if (matched) {
          parts.push({
            id: `${mountId}_scan_${partIdx++}`,
            shape: matched.shape,
            quality: finalQuality,
            row: matched.row,
            col: matched.col,
            rotation: matched.rotation,
            confidence: avgConf,
            needsReview: avgConf < 0.75,
          });
        } else {
          for (const [rr, cc] of cluster) {
            reviewCells.push({ row: rr, col: cc, reason: 'invalid-shape' });
          }
        }
      } else {
        const reason = cluster.length > 4 ? 'ambiguous-cluster' : 'residual-fragment';
        for (const [rr, cc] of cluster) {
          reviewCells.push({ row: rr, col: cc, reason });
        }
      }
    }
  }

  const seenReview = new Set<string>();
  const uniqueReviews = reviewCells.filter((w) => {
    const k = `${w.row},${w.col}`;
    if (seenReview.has(k)) return false;
    seenReview.add(k);
    return true;
  });

  const cellConfSum = cells.flat().reduce((acc, cell) => acc + cell.confidence, 0);
  const avgCellConf = cellConfSum / (MOUNT_BOARD_ROWS * boardCols);
  const overallConfidence = Math.min(
    inferredMount.confidence,
    starInfo.confidence,
    uniqueReviews.length > 0 ? Math.min(avgCellConf, 0.72) : avgCellConf,
  );

  return {
    mountId,
    mountConfidence: inferredMount.confidence,
    stars: starInfo.stars,
    starsConfidence: starInfo.confidence,
    boardCols,
    boardRect,
    cells,
    parts,
    reviewCells: uniqueReviews,
    overallConfidence,
    needsReview: uniqueReviews.length > 0 || overallConfidence < 0.8,
  };
}

/**
 * 将已核对的识别结果转换为可入库的 MountBoardPlacement[]
 */
export function recognizedPartsToPlacements(
  mountId: MountId,
  parts: readonly RecognizedVehiclePart[],
): MountBoardPlacement[] {
  return parts.map((p, idx) => ({
    id: `${mountId}_p_${idx}_${p.shape}_${p.quality}_${p.row}_${p.col}`,
    mountId,
    shape: p.shape,
    quality: p.quality,
    stat: null,
    row: p.row,
    col: p.col,
    rotation: p.rotation,
  }));
}

interface StatBarRect {
  y0: number;
  y1: number;
}

interface MountTextSpan {
  startX: number;
  endX: number;
  minY: number;
  maxY: number;
  pixelCount: number;
}

function isPlusSignSpan(
  data: Uint8Array,
  patchW: number,
  sp: MountTextSpan,
  digitH: number,
  digitMidY: number,
): boolean {
  const sw = sp.endX - sp.startX + 1;
  const sh = sp.maxY - sp.minY + 1;
  if (sw < 5 || sh < 5) return false;
  // '+' 号通常比数字矮（或等高但略矮），且宽高比接近 1:1
  if (sh > digitH * 0.92 || sw > digitH * 1.15 || sw / sh < 0.7) return false;
  const midY = (sp.minY + sp.maxY) * 0.5;
  if (Math.abs(midY - digitMidY) > digitH * 0.35) return false;

  // 十字特征：中心行与中心列像素高覆盖，且四角偏暗
  const cx = Math.floor((sp.startX + sp.endX) * 0.5);
  const cy = Math.floor((sp.minY + sp.maxY) * 0.5);
  let rowOn = 0;
  for (let x = sp.startX; x <= sp.endX; x++) {
    if (data[cy * patchW + x] || data[Math.max(0, cy - 1) * patchW + x]) rowOn++;
  }
  let colOn = 0;
  for (let y = sp.minY; y <= sp.maxY; y++) {
    if (data[y * patchW + cx] || data[y * patchW + Math.max(0, cx - 1)]) colOn++;
  }
  const corners =
    data[sp.minY * patchW + sp.startX] +
    data[sp.minY * patchW + sp.endX] +
    data[sp.maxY * patchW + sp.startX] +
    data[sp.maxY * patchW + sp.endX];
  return rowOn / sw >= 0.72 && colOn / sh >= 0.72 && corners <= 1;
}

function isSlateStatBarPixel(r: number, g: number, b: number): boolean {
  return r >= 75 && r <= 135 && g >= 85 && g <= 145 && b >= 100 && b <= 165 && b - r >= 6;
}

function isBrightWhiteTextPixel(r: number, g: number, b: number): boolean {
  return r > 190 && g > 190 && b > 190 && Math.abs(r - b) < 42;
}

function locateMountStatBars(pixels: Pixels): StatBarRect[] {
  const { width, height } = pixels;
  const yStart = Math.floor(height * 0.42);
  const yEnd = Math.floor(height * 0.92);
  const xStart = Math.floor(width * 0.62);
  const xEnd = Math.floor(width * 0.86);
  const minBarH = Math.max(12, Math.round(height * 0.015));

  const raw: StatBarRect[] = [];
  let segStart = -1;
  for (let y = yStart; y <= yEnd; y++) {
    let hit = 0;
    let total = 0;
    for (let x = xStart; x <= xEnd; x += 2) {
      const [r, g, b] = getPixelRgb(pixels, x, y);
      if (isSlateStatBarPixel(r, g, b)) hit++;
      total++;
    }
    const isBar = hit / Math.max(1, total) > 0.72;
    if (isBar) {
      if (segStart < 0) segStart = y;
    } else if (segStart >= 0) {
      if (y - segStart >= minBarH) raw.push({ y0: segStart, y1: y - 1 });
      segStart = -1;
    }
  }
  if (segStart >= 0 && yEnd + 1 - segStart >= minBarH) {
    raw.push({ y0: segStart, y1: yEnd });
  }
  if (raw.length === 0) return [];
  const heights = raw.map((b) => b.y1 - b.y0 + 1).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)];
  return raw.filter((b) => {
    const h = b.y1 - b.y0 + 1;
    return h >= medianH * 0.65 && h <= medianH * 1.35;
  });
}

function hasVehicleBoardRegion(pixels: Pixels): boolean {
  const { width, height } = pixels;
  const searchY0 = Math.floor(height * 0.39);
  const searchY1 = Math.floor(height * 0.74);
  const searchX0 = Math.floor(width * 0.03);
  const searchX1 = Math.floor(width * 0.97);
  let activeRows = 0;
  for (let y = searchY0; y <= searchY1; y += 2) {
    let activeCols = 0;
    let total = 0;
    for (let x = searchX0; x <= searchX1; x += 3) {
      const [r, g, b] = getPixelRgb(pixels, x, y);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max > 0 ? (max - min) / max : 0;
      if (sat > 0.35 && max > 90) activeCols++;
      total++;
    }
    if (activeCols / Math.max(1, total) > 0.45) activeRows++;
  }
  return activeRows * 2 >= height * 0.14;
}

function extractBarWhiteSpans(
  pixels: Pixels,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): { spans: MountTextSpan[]; patchW: number; patchH: number; data: Uint8Array } {
  const patchW = Math.max(1, x1 - x0 + 1);
  const patchH = Math.max(1, y1 - y0 + 1);
  const data = new Uint8Array(patchW * patchH);
  for (let y = 0; y < patchH; y++) {
    for (let x = 0; x < patchW; x++) {
      const [r, g, b] = getPixelRgb(pixels, x0 + x, y0 + y);
      if (isBrightWhiteTextPixel(r, g, b)) {
        data[y * patchW + x] = 1;
      }
    }
  }

  const spans: MountTextSpan[] = [];
  let startX = -1;
  for (let x = 0; x < patchW; x++) {
    let hasOn = false;
    for (let y = 0; y < patchH; y++) {
      if (data[y * patchW + x]) {
        hasOn = true;
        break;
      }
    }
    if (hasOn) {
      if (startX < 0) startX = x;
    } else if (startX >= 0) {
      let minY = patchH;
      let maxY = -1;
      let pixelCount = 0;
      for (let y = 0; y < patchH; y++) {
        for (let sx = startX; sx < x; sx++) {
          if (data[y * patchW + sx]) {
            pixelCount++;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (pixelCount >= 2) {
        spans.push({ startX, endX: x - 1, minY, maxY, pixelCount });
      }
      startX = -1;
    }
  }
  return { spans, patchW, patchH, data };
}

function matchStatLabelByPrefix(
  data: Uint8Array,
  patchW: number,
  patchH: number,
  labelSpans: readonly MountTextSpan[],
): { stat: MountPartStatKey; confidence: number } {
  let fullMinY = Number.POSITIVE_INFINITY;
  let fullMaxY = -1;
  for (const s of labelSpans) {
    if (s.minY < fullMinY) fullMinY = s.minY;
    if (s.maxY > fullMaxY) fullMaxY = s.maxY;
  }
  const fullCharH = Math.max(6, fullMaxY - fullMinY + 1);
  const labelStartX = labelSpans[0].startX;
  const labelEndX = labelSpans[labelSpans.length - 1].endX;
  const labelW = labelEndX - labelStartX + 1;
  const ratio = labelW / fullCharH;

  // 12字超长词条：对精英/首领敌人伤害增加
  if (ratio > 9.5) {
    return { stat: 'damageBoss', confidence: 0.96 };
  }

  const candidates: MountPartStatKey[] =
    ratio >= 6.0
      ? ['laceration', 'chilled', 'poisoned', 'weakened']
      : ['skillDamage', 'shieldDamage', 'critDamage'];

  // 仅取前 2 字局部 bbox 高度以对齐模板提取时的局部采样框
  const prefixSpans = labelSpans.slice(0, Math.min(4, labelSpans.length));
  let minY = Number.POSITIVE_INFINITY;
  let maxY = -1;
  for (const s of prefixSpans) {
    if (s.minY < minY) minY = s.minY;
    if (s.maxY > maxY) maxY = s.maxY;
  }
  const charH = Math.max(6, maxY - minY + 1);
  const px0 = labelStartX;
  const px1 = Math.min(patchW - 1, px0 + Math.round(charH * 2.05));
  const pw = Math.max(1, px1 - px0 + 1);
  const ph = charH;

  const templates = getMountPrefixTemplates().filter((t) => candidates.includes(t.stat));
  let bestStat: MountPartStatKey = candidates[0];
  let bestScore = -1;
  let secondScore = -1;

  for (const tpl of templates) {
    let maxTplScore = -1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        let both = 0;
        let either = 0;
        for (let ny = 0; ny < MOUNT_STAT_PREFIX_H; ny++) {
          const sy = Math.max(
            0,
            Math.min(patchH - 1, minY + dy + Math.floor(((ny + 0.5) * ph) / MOUNT_STAT_PREFIX_H)),
          );
          for (let nx = 0; nx < MOUNT_STAT_PREFIX_W; nx++) {
            const sx = Math.max(
              0,
              Math.min(patchW - 1, px0 + dx + Math.floor(((nx + 0.5) * pw) / MOUNT_STAT_PREFIX_W)),
            );
            const a = data[sy * patchW + sx];
            const b = tpl.bits[ny * MOUNT_STAT_PREFIX_W + nx];
            if (a && b) both++;
            if (a || b) either++;
          }
        }
        const iou = either > 0 ? both / either : 0;
        if (iou > maxTplScore) maxTplScore = iou;
      }
    }
    if (maxTplScore > bestScore) {
      secondScore = bestScore;
      bestScore = maxTplScore;
      bestStat = tpl.stat;
    } else if (maxTplScore > secondScore) {
      secondScore = maxTplScore;
    }
  }

  const margin = secondScore >= 0 ? bestScore - secondScore : 0.2;
  const confidence = Math.max(0.55, Math.min(0.97, bestScore * 0.8 + margin * 0.6));
  return { stat: bestStat, confidence };
}

function parseMountStatValueSpans(
  data: Uint8Array,
  patchW: number,
  spans: readonly MountTextSpan[],
  charH: number,
  digitMinY: number,
  digitMaxY: number,
): { value: number; confidence: number } | null {
  if (spans.length === 0) return null;
  let working = spans.slice();
  const last = working[working.length - 1];
  const lastW = last.endX - last.startX + 1;
  const lastH = last.maxY - last.minY + 1;
  // 去掉末尾 '%'
  if (working.length >= 2 && lastH >= charH * 0.55 && lastW / Math.max(1, lastH) >= 0.82) {
    working = working.slice(0, -1);
  }

  let text = '';
  let minConf = 1;
  let hasDot = false;

  for (const span of working) {
    const sw = span.endX - span.startX + 1;
    const sh = span.maxY - span.minY + 1;

    // 小数点检测
    if (sh <= charH * 0.45 && sw <= charH * 0.45) {
      const midY = (span.minY + span.maxY) * 0.5;
      const relY = (midY - digitMinY) / Math.max(1, digitMaxY - digitMinY);
      if (relY >= 0.55 && !hasDot && text.length > 0) {
        text += '.';
        hasDot = true;
      }
      continue;
    }
    if (sh < charH * 0.52) continue;

    const sub: number[] = [];
    for (let y = span.minY; y <= span.maxY; y++) {
      for (let x = span.startX; x <= span.endX; x++) {
        sub.push(data[y * patchW + x]);
      }
    }
    const norm = normalizeMask(sub, sw, sh);
    const match = matchGameDigit(norm, CORE_DIGIT_TEMPLATES);
    if (match.score < 0.3) return null;

    let digit = match.digit;
    if (digit === 0) {
      let centerOn = 0;
      for (let ny = 11; ny <= 16; ny++) {
        for (let nx = 7; nx <= 12; nx++) {
          if (norm[ny * 20 + nx]) centerOn++;
        }
      }
      if (centerOn / 36 >= 0.55) digit = 8;
    }
    minConf = Math.min(minConf, match.score);
    text += String(digit);
  }

  const parsed = Number(text);
  if (!text || !Number.isFinite(parsed) || parsed < 0) return null;
  return { value: parsed, confidence: minConf };
}

/**
 * 识别游戏内载具「零件随机属性（伤害面板）」截图
 */
export function recognizeVehicleStatsScreenshot(
  pixels: Pixels,
  hints: VehicleScreenshotHints = {},
): VehicleStatsRecognitionResult {
  const bars = locateMountStatBars(pixels);
  if (bars.length === 0) {
    throw new Error('未识别到「零件随机属性」面板，请上传完整载具伤害界面截图');
  }

  const mountInfo = hints.mountId
    ? { mountId: hints.mountId, confidence: 1.0 }
    : detectMountIdFromSkillIcon(pixels);
  const starInfo =
    hints.stars !== undefined
      ? { stars: Math.max(0, Math.min(8, Math.floor(hints.stars))), confidence: 1.0 }
      : detectMountStars(pixels);

  const x0 = Math.floor(pixels.width * 0.09);
  const x1 = Math.floor(pixels.width * 0.91);
  const stats: Partial<Record<MountPartStatKey, number>> = {};
  const rows: VehicleStatsRowResult[] = [];

  for (const bar of bars) {
    const { spans, patchW, patchH, data } = extractBarWhiteSpans(
      pixels,
      x0,
      x1,
      bar.y0 + 3,
      bar.y1 - 3,
    );
    if (spans.length < 4) continue;

    // 末尾跨度为 '%'，从倒数第 2 个跨度（即数字末尾）估计数字高度与垂直位置
    const tailDigitRef = spans[spans.length - 2];
    const digitMinY = tailDigitRef.minY;
    const digitMaxY = tailDigitRef.maxY;
    const digitH = Math.max(6, digitMaxY - digitMinY + 1);
    const digitMidY = (digitMinY + digitMaxY) * 0.5;

    let plusIdx = -1;
    for (let i = spans.length - 3; i >= 2; i--) {
      if (isPlusSignSpan(data, patchW, spans[i], digitH, digitMidY)) {
        plusIdx = i;
        break;
      }
    }
    if (plusIdx < 1 || plusIdx >= spans.length - 2) continue;

    const labelSpans = spans.slice(0, plusIdx);
    const valueSpans = spans.slice(plusIdx + 1);
    const labelRes = matchStatLabelByPrefix(data, patchW, patchH, labelSpans);
    const valRes = parseMountStatValueSpans(
      data,
      patchW,
      valueSpans,
      digitH,
      digitMinY,
      digitMaxY,
    );
    if (!valRes) continue;

    const conf = Math.min(labelRes.confidence, valRes.confidence);
    stats[labelRes.stat] = valRes.value;
    rows.push({
      stat: labelRes.stat,
      value: valRes.value,
      confidence: conf,
    });
  }

  if (rows.length === 0) {
    throw new Error('未能解析出有效的零件随机属性数值，请上传清晰载具截图');
  }

  const minRowConf = rows.reduce((acc, r) => Math.min(acc, r.confidence), 1);
  const overallConfidence = Math.min(mountInfo.confidence, starInfo.confidence, minRowConf);

  return {
    kind: 'stats',
    mountId: mountInfo.mountId,
    mountConfidence: mountInfo.confidence,
    stars: starInfo.stars,
    starsConfidence: starInfo.confidence,
    stats,
    rows,
    overallConfidence,
    needsReview: overallConfidence < 0.72,
  };
}

/**
 * 统一载具截图识别入口：自动区分「载具摆放棋盘图」与「零件随机属性（伤害面板）图」
 */
export function recognizeVehicleScreenshot(
  pixels: Pixels,
  hints: VehicleScreenshotHints = {},
): VehicleUnifiedRecognitionResult {
  const hasBoard = hasVehicleBoardRegion(pixels);
  const statBars = locateMountStatBars(pixels);
  if (!hasBoard && statBars.length >= 1) {
    return recognizeVehicleStatsScreenshot(pixels, hints);
  }
  if (hasBoard) {
    return {
      kind: 'board',
      ...recognizeVehicleBoardScreenshot(pixels, hints),
    };
  }
  throw new Error('未识别到载具棋盘或「零件随机属性」面板，请上传完整载具界面截图');
}

export { ALL_MOUNT_IDS };

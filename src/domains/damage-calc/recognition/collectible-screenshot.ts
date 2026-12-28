/**
 * 《弹壳特攻队》「我的收藏品」游戏截图离线多图识别器（纯 TypeScript，零外部依赖，兼容微信小程序离屏画布）
 *
 * 识别管线：
 * 1. 动态检测 4 列收藏品卡片网格（定位星级暗条与进度条周期，自适应任意手机分辨率与滚动偏移）；
 * 2. 对每张完整可见卡片采样四角背景色判定品质先验（至宝/传说红/史诗金/限定/未解锁灰暗）；
 * 3. 在多尺度与微偏移窗口内，用 Alpha 掩码均值归一化互相关 (NCC) + L1 匹配全部 137 件收藏品官方图标模板；
 * 4. 按目标收藏品最大星级（常规 10★ = 5 格，限定 6★ = 3 格）精准判定金星 / 红星颗数，并辅以底部黄色「已升满」条复核；
 * 5. 支持多张截图合并去重（重叠卡片自动保留置信度最高的结果）。
 */

import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  COLLECTIBLE_DATABASE,
  type CollectibleId,
  type CollectibleRarity,
} from '../constants/collectible-database';
import {
  COLLECTIBLE_ICON_TEMPLATES,
  COLLECTIBLE_TEMPLATE_SIZE,
} from './collectible-icon-templates';

export interface RecognizedCollectibleItem {
  id: CollectibleId;
  nameZh: string;
  rarity: CollectibleRarity;
  stars: number;
  maxStars: number;
  /** 匹配距离（越小越精准，通常 0.02~0.18） */
  distance: number;
  /** 置信度 0~1 */
  confidence: number;
  /** 来源图片序号（0-based） */
  sourceImageIndex?: number;
}

export type LowRarityCode = 'X' | 'B' | 'G';
export type LowRarityName = 'Excellent' | 'Better' | 'Good';
export type LowRarityTemplateTuple = readonly [string, LowRarityCode, 6 | 8, string];

export interface LowRarityMetaItem {
  readonly nameZh: string;
  readonly rarity: LowRarityName;
}

export interface RecognizedLowRarityItem {
  id: string;
  nameZh: string;
  rarity: LowRarityName;
  stars: number;
  maxStars: 6 | 8;
  distance: number;
  confidence: number;
  sourceImageIndex?: number;
}

export interface RecognizeCollectibleOptions {
  /** 可选的低品质（杰出 X / 优秀 B / 精良 G）14x14 RGB565 紧凑模板列表 */
  lowRarityTemplates?: readonly LowRarityTemplateTuple[];
  /** 可选的低品质元数据映射（id -> { nameZh, rarity }） */
  lowRarityMetaMap?: Readonly<Record<string, LowRarityMetaItem>>;
}

export interface CollectibleScreenshotResult {
  items: RecognizedCollectibleItem[];
  lowRarityItems?: RecognizedLowRarityItem[];
  detectedRows: number;
  scannedCells: number;
  skippedLowRarity: number;
  imageWidth: number;
  imageHeight: number;
}

export interface MergedCollectibleRecognitionResult {
  items: RecognizedCollectibleItem[];
  lowRarityItems: RecognizedLowRarityItem[];
  totalImages: number;
  matchedImages: number;
  totalScannedCells: number;
  skippedLowRarity: number;
}

interface DecodedTemplate {
  id: string;
  rarityCode: 'S' | 'L' | 'E' | 'M' | LowRarityCode;
  maxStars: 6 | 8 | 10;
  /** 掩码前景像素索引列表（0..195） */
  maskIndices: Uint16Array;
  /** 展平后的前景 RGB（长度 = maskIndices.length * 3） */
  rgb: Float32Array;
  /** 预计算的零均值向量与范数（加速 NCC） */
  centered: Float32Array;
  norm: number;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LUT = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LUT[B64_CHARS.charCodeAt(i)] = i;
}

function decodeBase64Pure(b64: string): Uint8Array {
  const clean = b64.replace(/=+$/, '');
  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let p = 0;
  let bits = 0;
  let bitCount = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const val = code < 128 ? B64_LUT[code] : -1;
    if (val < 0) continue;
    bits = (bits << 6) | val;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      if (p < outLen) {
        out[p++] = (bits >>> bitCount) & 0xff;
      }
    }
  }
  return out;
}

let cachedTemplates: DecodedTemplate[] | null = null;

function getDecodedTemplates(): DecodedTemplate[] {
  if (cachedTemplates) return cachedTemplates;
  const totalPixels = COLLECTIBLE_TEMPLATE_SIZE * COLLECTIBLE_TEMPLATE_SIZE;
  const maskByteLen = Math.ceil(totalPixels / 8);

  cachedTemplates = COLLECTIBLE_ICON_TEMPLATES.map(([id, rarityCode, maxStars, b64]) => {
    const raw = decodeBase64Pure(b64);
    const idxList: number[] = [];
    for (let i = 0; i < totalPixels; i++) {
      if ((raw[i >> 3] & (1 << (i & 7))) !== 0) {
        idxList.push(i);
      }
    }
    const n = idxList.length;
    const maskIndices = Uint16Array.from(idxList);
    const rgb = new Float32Array(n * 3);
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < n; i++) {
      const off = maskByteLen + i * 3;
      const r = raw[off] ?? 0;
      const g = raw[off + 1] ?? 0;
      const b = raw[off + 2] ?? 0;
      rgb[i * 3] = r;
      rgb[i * 3 + 1] = g;
      rgb[i * 3 + 2] = b;
      sumR += r;
      sumG += g;
      sumB += b;
    }
    const invN = n > 0 ? 1 / n : 0;
    const meanR = sumR * invN;
    const meanG = sumG * invN;
    const meanB = sumB * invN;
    const centered = new Float32Array(n * 3);
    let normSq = 0;
    for (let i = 0; i < n; i++) {
      const dr = rgb[i * 3] - meanR;
      const dg = rgb[i * 3 + 1] - meanG;
      const db = rgb[i * 3 + 2] - meanB;
      centered[i * 3] = dr;
      centered[i * 3 + 1] = dg;
      centered[i * 3 + 2] = db;
      normSq += dr * dr + dg * dg + db * db;
    }
    return {
      id,
      rarityCode,
      maxStars,
      maskIndices,
      rgb,
      centered,
      norm: Math.sqrt(normSq) + 1e-6,
    };
  });

  return cachedTemplates;
}

const lowRarityTemplateCache = new WeakMap<readonly LowRarityTemplateTuple[], DecodedTemplate[]>();

function getDecodedLowRarityTemplates(
  tuples: readonly LowRarityTemplateTuple[],
): DecodedTemplate[] {
  const cached = lowRarityTemplateCache.get(tuples);
  if (cached) return cached;
  const totalPixels = COLLECTIBLE_TEMPLATE_SIZE * COLLECTIBLE_TEMPLATE_SIZE;
  const maskByteLen = Math.ceil(totalPixels / 8);

  const decoded = tuples.map(([id, rarityCode, maxStars, b64]) => {
    const raw = decodeBase64Pure(b64);
    const idxList: number[] = [];
    for (let i = 0; i < totalPixels; i++) {
      if ((raw[i >> 3] & (1 << (i & 7))) !== 0) {
        idxList.push(i);
      }
    }
    const n = idxList.length;
    const maskIndices = Uint16Array.from(idxList);
    const rgb = new Float32Array(n * 3);
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < n; i++) {
      const off = maskByteLen + i * 2;
      const v = (raw[off] ?? 0) | ((raw[off + 1] ?? 0) << 8);
      const r = (((v >>> 11) & 0x1f) * 255) / 31;
      const g = (((v >>> 5) & 0x3f) * 255) / 63;
      const b = ((v & 0x1f) * 255) / 31;
      rgb[i * 3] = r;
      rgb[i * 3 + 1] = g;
      rgb[i * 3 + 2] = b;
      sumR += r;
      sumG += g;
      sumB += b;
    }
    const invN = n > 0 ? 1 / n : 0;
    const meanR = sumR * invN;
    const meanG = sumG * invN;
    const meanB = sumB * invN;
    const centered = new Float32Array(n * 3);
    let normSq = 0;
    for (let i = 0; i < n; i++) {
      const dr = rgb[i * 3] - meanR;
      const dg = rgb[i * 3 + 1] - meanG;
      const db = rgb[i * 3 + 2] - meanB;
      centered[i * 3] = dr;
      centered[i * 3 + 1] = dg;
      centered[i * 3 + 2] = db;
      normSq += dr * dr + dg * dg + db * db;
    }
    return {
      id,
      rarityCode,
      maxStars,
      maskIndices,
      rgb,
      centered,
      norm: Math.sqrt(normSq) + 1e-6,
    };
  });

  lowRarityTemplateCache.set(tuples, decoded);
  return decoded;
}

function isGoldStarPixel(r: number, g: number, b: number): boolean {
  return r > 195 && g > 150 && b < 95 && r - b > 115;
}

function isRedStarPixel(r: number, g: number, b: number): boolean {
  return r > 185 && g < 125 && b > 60 && b < 175 && r - g > 80;
}

function sampleBilinearCrop(
  pixels: Pixels,
  x0: number,
  y0: number,
  size: number,
  T: number,
  outRgb: Float32Array,
): void {
  const { width, height, data } = pixels;
  const maxX = width - 1;
  const maxY = height - 1;
  const step = size / T;

  for (let ty = 0; ty < T; ty++) {
    const sy = y0 + (ty + 0.5) * step;
    const iy0 = Math.max(0, Math.min(maxY, Math.floor(sy)));
    const iy1 = Math.max(0, Math.min(maxY, iy0 + 1));
    const fy = Math.max(0, Math.min(1, sy - iy0));
    const fy0 = 1 - fy;

    for (let tx = 0; tx < T; tx++) {
      const sx = x0 + (tx + 0.5) * step;
      const ix0 = Math.max(0, Math.min(maxX, Math.floor(sx)));
      const ix1 = Math.max(0, Math.min(maxX, ix0 + 1));
      const fx = Math.max(0, Math.min(1, sx - ix0));
      const fx0 = 1 - fx;

      const w00 = fx0 * fy0;
      const w10 = fx * fy0;
      const w01 = fx0 * fy;
      const w11 = fx * fy;

      const p00 = (iy0 * width + ix0) * 4;
      const p10 = (iy0 * width + ix1) * 4;
      const p01 = (iy1 * width + ix0) * 4;
      const p11 = (iy1 * width + ix1) * 4;

      const o = (ty * T + tx) * 3;
      outRgb[o] =
        data[p00] * w00 + data[p10] * w10 + data[p01] * w01 + data[p11] * w11;
      outRgb[o + 1] =
        data[p00 + 1] * w00 + data[p10 + 1] * w10 + data[p01 + 1] * w01 + data[p11 + 1] * w11;
      outRgb[o + 2] =
        data[p00 + 2] * w00 + data[p10 + 2] * w10 + data[p01 + 2] * w01 + data[p11 + 2] * w11;
    }
  }
}

/**
 * 自适应检测顶部紫色标题分隔线底边 & 底部标签栏顶边，避免被满碎片黄条或底栏裁切影响
 */
function detectHeaderFooterBounds(pixels: Pixels): { headerBot: number; footerTop: number } {
  const { width, height, data } = pixels;
  const xStart = Math.floor(width * 0.15);
  const xEnd = Math.floor(width * 0.85);
  const xStep = Math.max(2, Math.round(width / 110));

  const isPurpleBorderRow = (y: number): boolean => {
    const rowOff = y * width * 4;
    let hits = 0;
    let total = 0;
    for (let x = xStart; x < xEnd; x += xStep) {
      const p = rowOff + x * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      total++;
      if (r >= 55 && r <= 130 && g >= 45 && g <= 115 && b >= 175 && b - r >= 80) {
        hits++;
      }
    }
    return total > 0 && hits / total >= 0.65;
  };

  let headerBot = Math.floor(height * 0.12);
  const topLimit = Math.floor(height * 0.25);
  for (let y = 0; y < topLimit; y++) {
    if (isPurpleBorderRow(y)) headerBot = y + 2;
  }

  let footerTop = Math.floor(height * 0.845);
  const botStart = Math.floor(height * 0.72);
  for (let y = botStart; y < height; y++) {
    if (isPurpleBorderRow(y)) {
      // 「全部 295/295」标签栏顶边位于底部紫色分隔条上方约 0.076 * W
      footerTop = y - Math.round(width * 0.076);
      break;
    }
  }

  return { headerBot, footerTop };
}

function isNavySlotFrame(r: number, g: number, b: number): boolean {
  return r >= 22 && r <= 66 && g >= 26 && g <= 72 && b >= 44 && b <= 98 && b - r >= 12;
}

/**
 * 动态定位截图中的「我的收藏品」有效行（返回每行星级条中心 Y 坐标）
 *
 * 使用「深蓝夹层 + 黑色底缝 + 星槽/空星混合」特征定位星级条本身，
 * 彻底免疫满碎片亮黄进度条（如 179/30 / 已升满）对行峰值的劫持。
 */
function detectCardRowStarYs(pixels: Pixels): number[] {
  const { width, height, data } = pixels;
  const { headerBot, footerTop } = detectHeaderFooterBounds(pixels);
  const expectedPitch = width * 0.328;
  const minPitch = width * 0.27;
  const maxPitch = width * 0.39;

  const colXs = [0.141, 0.381, 0.62, 0.861].map((r) => r * width);
  const halfBw = width * 0.082;
  const dyNavy = Math.max(3, Math.round(width * 0.0175));
  const dyBlack = Math.max(5, Math.round(width * 0.024));
  const yStart = Math.max(dyNavy + 2, headerBot + Math.round(width * 0.08));
  const yEnd = Math.min(height - dyNavy - 2, footerTop + Math.round(width * 0.015));

  const rowScore = new Float32Array(height);
  const topRatios = new Float32Array(height);
  const midValid = new Uint8Array(height);

  for (let y = yStart; y < yEnd; y++) {
    let topNavy = 0;
    let botNavy = 0;
    let botBlack = 0;
    let midStar = 0;
    let midNavy = 0;
    let total = 0;

    const topOff = (y - dyNavy) * width * 4;
    const midOff = y * width * 4;
    const botOff = (y + dyNavy) * width * 4;

    for (let c = 0; c < 4; c++) {
      const lx = Math.max(0, Math.floor(colXs[c] - halfBw));
      const rx = Math.min(width - 1, Math.ceil(colXs[c] + halfBw));
      for (let x = lx; x <= rx; x += 2) {
        total++;
        const pt = topOff + x * 4;
        if (isNavySlotFrame(data[pt], data[pt + 1], data[pt + 2])) topNavy++;

        const pb = botOff + x * 4;
        if (isNavySlotFrame(data[pb], data[pb + 1], data[pb + 2])) botNavy++;

        for (let d = dyBlack - 1; d <= dyBlack + 1; d++) {
          const yk = y + d;
          if (yk < height) {
            const pk = (yk * width + x) * 4;
            if (data[pk] < 28 && data[pk + 1] < 30 && data[pk + 2] < 42) {
              botBlack++;
              break;
            }
          }
        }

        const pm = midOff + x * 4;
        const rm = data[pm];
        const gm = data[pm + 1];
        const bm = data[pm + 2];
        const isEmptyStar = rm < 28 && gm < 30 && bm < 40;
        if (isGoldStarPixel(rm, gm, bm) || isRedStarPixel(rm, gm, bm) || isEmptyStar) {
          midStar++;
        } else if (isNavySlotFrame(rm, gm, bm)) {
          midNavy++;
        }
      }
    }

    if (total === 0) continue;
    const tnR = topNavy / total;
    const bnR = botNavy / total;
    const bkR = botBlack / total;
    const msR = midStar / total;
    const mnR = midNavy / total;
    topRatios[y] = tnR;
    if (msR >= 0.08 && mnR >= 0.08) midValid[y] = 1;
    if (tnR >= 0.4 && bnR >= 0.3 && bkR >= 0.45 && msR >= 0.1 && mnR >= 0.1) {
      rowScore[y] = (tnR + bnR) * 50 + bkR * 30 + msR * 40;
    }
  }

  // 平滑并寻找局部峰值
  const smoothRadius = Math.max(1, Math.round(width * 0.006));
  const smooth = new Float32Array(height);
  for (let y = yStart; y < yEnd; y++) {
    let acc = 0;
    let cnt = 0;
    for (let dy = -smoothRadius; dy <= smoothRadius; dy++) {
      const yy = y + dy;
      if (yy >= yStart && yy < yEnd) {
        acc += rowScore[yy];
        cnt++;
      }
    }
    smooth[y] = cnt > 0 ? acc / cnt : 0;
  }

  const peaks: Array<{ y: number; score: number }> = [];
  const win = Math.max(8, Math.round(width * 0.06));
  for (let y = yStart + 2; y < yEnd - 2; y++) {
    const val = smooth[y];
    if (val < 30) continue;
    let isMax = true;
    for (let dy = -win; dy <= win; dy++) {
      const yy = y + dy;
      if (yy >= yStart && yy < yEnd && smooth[yy] > val) {
        isMax = false;
        break;
      }
    }
    if (isMax) {
      if (peaks.length === 0 || y - peaks[peaks.length - 1].y >= minPitch * 0.6) {
        peaks.push({ y, score: val });
      } else if (val > peaks[peaks.length - 1].score) {
        peaks[peaks.length - 1] = { y, score: val };
      }
    }
  }

  if (peaks.length === 0) return [];

  const refineY = (approxY: number): number => {
    const r = Math.max(4, Math.round(width * 0.02));
    let wSum = 0;
    let ySum = 0;
    for (let dy = -r; dy <= r; dy++) {
      const yy = Math.round(approxY + dy);
      if (yy < yStart || yy >= yEnd) continue;
      const sc = rowScore[yy];
      if (sc > 0) {
        wSum += sc;
        ySum += yy * sc;
      }
    }
    return wSum > 0 ? ySum / wSum : approxY;
  };

  const refined = peaks.map((p) => refineY(p.y)).sort((a, b) => a - b);

  const diffs: number[] = [];
  for (let i = 1; i < refined.length; i++) {
    const d = refined[i] - refined[i - 1];
    if (d >= minPitch && d <= maxPitch) diffs.push(d);
  }
  const pitch =
    diffs.length > 0
      ? diffs.reduce((a, b) => a + b, 0) / diffs.length
      : expectedPitch;

  let anchor = refined[0];
  let bestAnchorScore = -1;
  for (const p of peaks) {
    if (p.score > bestAnchorScore) {
      bestAnchorScore = p.score;
      anchor = refineY(p.y);
    }
  }

  // 允许图标完整可见但进度条被底栏遮挡的第 5 行进入扫描
  const minSafeStarY = headerBot + width * 0.155;
  const maxSafeStarY = footerTop + 2;

  const gridYs: number[] = [];
  for (let k = -6; k <= 8; k++) {
    const candY = anchor + k * pitch;
    if (candY < minSafeStarY || candY > maxSafeStarY) continue;
    let snapped = candY;
    for (const ry of refined) {
      if (Math.abs(ry - candY) < pitch * 0.18) {
        snapped = ry;
        break;
      }
    }
    const iy = Math.round(snapped);
    let ok = false;
    for (let d = -2; d <= 2; d++) {
      const yy = iy + d;
      if (yy >= 0 && yy < height && topRatios[yy] >= 0.28 && midValid[yy] === 1) {
        ok = true;
        break;
      }
    }
    if (ok) gridYs.push(snapped);
  }

  return gridYs.sort((a, b) => a - b);
}

type TileBgHint = 'S' | 'L' | 'E' | 'X' | 'B' | 'G' | 'D' | 'U';

/**
 * 采样卡片背景边缘（避开中心图标），估计卡片品质底色。
 * 杰出(紫 X) / 优秀(蓝 B) / 精良(绿 G) 直接作为低品质收藏品跳过。
 */
function detectTileBgHint(pixels: Pixels, cx: number, cy: number, width: number): TileBgHint {
  const { width: W, height: H, data } = pixels;
  // 采样卡片左右两侧棋盘格边缘（共 20 点，完全避开中心图标主体）
  const dxIn = width * 0.074;
  const dxOut = width * 0.086;
  const ys = [
    cy - width * 0.05,
    cy - width * 0.025,
    cy,
    cy + width * 0.025,
    cy + width * 0.046,
  ];
  let redScore = 0;
  let goldScore = 0;
  let purpleScore = 0;
  let blueScore = 0;
  let greenScore = 0;
  let darkScore = 0;
  let rainbowScore = 0;

  for (let yi = 0; yi < ys.length; yi++) {
    const y = Math.max(0, Math.min(H - 1, Math.round(ys[yi])));
    for (const dx of [-dxOut, -dxIn, dxIn, dxOut]) {
      const x = Math.max(0, Math.min(W - 1, Math.round(cx + dx)));
      const o = (y * W + x) * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const lum = (r + g + b) / 3;
      if (lum < 42) {
        darkScore++;
      } else if (r > 105 && r - g > 50 && r - b > 40) {
        redScore++;
      } else if (r > 100 && g > 95 && b < 80 && r - b > 42 && g - b > 38) {
        goldScore++;
      } else if (r > 70 && b > 95 && g < 85 && b - g > 42 && r - g > 22) {
        purpleScore++;
      } else if (b > 95 && r < 75 && b - r > 55 && b > g + 12) {
        blueScore++;
      } else if (g > 85 && r < 75 && b < 90 && g - r > 42 && g - b > 28) {
        greenScore++;
      } else if (b > 130 && (g > 130 || r > 130)) {
        rainbowScore++;
      }
    }
  }

  let bestHint: TileBgHint = 'U';
  let bestCount = 0;
  const candidates: Array<[TileBgHint, number]> = [
    ['L', redScore],
    ['E', goldScore],
    ['X', purpleScore],
    ['B', blueScore],
    ['G', greenScore],
    ['S', rainbowScore],
  ];
  for (const [hint, count] of candidates) {
    if (count > bestCount) {
      bestCount = count;
      bestHint = hint;
    }
  }
  if (bestCount >= 5) return bestHint;
  if (darkScore >= 14) return 'D';
  return 'U';
}

function classifyCellStars(
  pixels: Pixels,
  cx: number,
  yStar: number,
  maxStars: 6 | 8 | 10,
): number {
  const { width: W, height: H, data } = pixels;
  const bw = W * 0.18;
  const x0 = cx - bw / 2;
  const starSlots = maxStars === 6 ? 3 : maxStars === 8 ? 4 : 5;
  const halfH = Math.max(4, Math.round(W * 0.011));
  const halfW = Math.max(3, Math.round(bw * (starSlots === 3 ? 0.08 : starSlots === 4 ? 0.07 : 0.06)));
  const minHits = Math.max(3, Math.round(halfH * 2 * halfW * 2 * 0.045));

  let gold = 0;
  let red = 0;

  for (let k = 0; k < starSlots; k++) {
    // 实测星槽中心比例：
    // 3 格（限定/优秀/精良）≈ 0.165, 0.496, 0.828
    // 4 格（杰出）≈ 0.123, 0.371, 0.620, 0.869
    // 5 格（常规传说/史诗/至宝）≈ 0.096, 0.296, 0.496, 0.697, 0.897
    const frac =
      starSlots === 3
        ? 0.165 + k * 0.3315
        : starSlots === 4
          ? 0.123 + k * 0.2487
          : 0.096 + k * 0.2002;
    const scx = x0 + bw * frac;
    const sx0 = Math.max(0, Math.floor(scx - halfW));
    const sx1 = Math.min(W - 1, Math.ceil(scx + halfW));
    const sy0 = Math.max(0, Math.floor(yStar - halfH));
    const sy1 = Math.min(H - 1, Math.ceil(yStar + halfH));

    let gCnt = 0;
    let pCnt = 0;
    for (let y = sy0; y <= sy1; y++) {
      const rowOff = y * W * 4;
      for (let x = sx0; x <= sx1; x++) {
        const o = rowOff + x * 4;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        if (isRedStarPixel(r, g, b)) pCnt++;
        else if (isGoldStarPixel(r, g, b)) gCnt++;
      }
    }
    if (pCnt >= minHits) red++;
    else if (gCnt >= minHits) gold++;
  }

  // 不再使用下方黄色进度条强判满星（持有通用碎片如 179/30 也会显示全黄条）
  if (red > 0) {
    return starSlots + red;
  }
  return gold;
}

interface WeightedCrop {
  rgb: Float32Array;
  penalty: number;
}

function evalTemplateAgainstCrops(
  tpl: DecodedTemplate,
  crops: readonly WeightedCrop[],
  bgHint: TileBgHint,
): number {
  const mask = tpl.maskIndices;
  const n = mask.length;
  if (n < 10) return Infinity;
  const invN = 1 / n;
  const tRgb = tpl.rgb;
  const tCent = tpl.centered;
  const tNorm = tpl.norm;

  let tplBest = Infinity;
  for (let ci = 0; ci < crops.length; ci++) {
    const crop = crops[ci].rgb;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let l1Sum = 0;

    for (let i = 0; i < n; i++) {
      const p = mask[i] * 3;
      const cr = crop[p];
      const cg = crop[p + 1];
      const cb = crop[p + 2];
      sumR += cr;
      sumG += cg;
      sumB += cb;
      const ti3 = i * 3;
      l1Sum +=
        Math.abs(cr - tRgb[ti3]) +
        Math.abs(cg - tRgb[ti3 + 1]) +
        Math.abs(cb - tRgb[ti3 + 2]);
    }

    const meanR = sumR * invN;
    const meanG = sumG * invN;
    const meanB = sumB * invN;
    let dot = 0;
    let cNormSq = 0;
    for (let i = 0; i < n; i++) {
      const p = mask[i] * 3;
      const dr = crop[p] - meanR;
      const dg = crop[p + 1] - meanG;
      const db = crop[p + 2] - meanB;
      const ti3 = i * 3;
      dot += dr * tCent[ti3] + dg * tCent[ti3 + 1] + db * tCent[ti3 + 2];
      cNormSq += dr * dr + dg * dg + db * db;
    }

    const ncc = dot / (tNorm * (Math.sqrt(cNormSq) + 1e-6));
    const l1 = l1Sum / (n * 3 * 255);
    const dist =
      (bgHint === 'D' ? (1 - ncc) * 0.85 + l1 * 0.15 : (1 - ncc) * 0.65 + l1 * 0.35) +
      crops[ci].penalty;
    if (dist < tplBest) tplBest = dist;
  }

  let adjusted = tplBest;
  if (bgHint === 'L' && tpl.rarityCode !== 'L') adjusted += 0.045;
  else if (bgHint === 'E' && tpl.rarityCode !== 'E' && tpl.rarityCode !== 'M') adjusted += 0.045;
  else if (bgHint === 'S' && tpl.rarityCode !== 'S') adjusted += 0.045;
  else if (bgHint === 'X' && tpl.rarityCode !== 'X') adjusted += 0.045;
  else if (bgHint === 'B' && tpl.rarityCode !== 'B') adjusted += 0.045;
  else if (bgHint === 'G' && tpl.rarityCode !== 'G') adjusted += 0.045;
  return adjusted;
}

/**
 * 识别单张「我的收藏品」游戏截图
 */
export function recognizeCollectibleScreenshot(
  pixels: Pixels,
  options?: RecognizeCollectibleOptions,
): CollectibleScreenshotResult {
  const { width: W, height: H } = pixels;
  if (W < 200 || H < 300) {
    return {
      items: [],
      lowRarityItems: [],
      detectedRows: 0,
      scannedCells: 0,
      skippedLowRarity: 0,
      imageWidth: W,
      imageHeight: H,
    };
  }

  const templates = getDecodedTemplates();
  const lowRarityTemplates = options?.lowRarityTemplates?.length
    ? getDecodedLowRarityTemplates(options.lowRarityTemplates)
    : null;
  const lowRarityMetaMap = options?.lowRarityMetaMap;
  const T = COLLECTIBLE_TEMPLATE_SIZE;
  const rowStarYs = detectCardRowStarYs(pixels);
  if (rowStarYs.length === 0) {
    return {
      items: [],
      lowRarityItems: [],
      detectedRows: 0,
      scannedCells: 0,
      skippedLowRarity: 0,
      imageWidth: W,
      imageHeight: H,
    };
  }

  const colCxs = [0.141, 0.381, 0.62, 0.861].map((r) => r * W);
  const scales = [0.098, 0.11, 0.122, 0.134, 0.146];
  const d2 = Math.max(1, Math.round((2 * W) / 444));
  const d5 = Math.max(3, Math.round((5.5 * W) / 444));

  // 二阶段由粗到细裁剪槽位（复用 Float32Array 零 GC 抖动）
  const coarseDefs: Array<{ s: number; dx: number; dy: number; pen: number }> = [
    ...scales.map((s) => ({ s, dx: 0, dy: 0, pen: 0 })),
    { s: 0.122, dx: -d2, dy: 0, pen: 0 },
    { s: 0.122, dx: d2, dy: 0, pen: 0 },
    { s: 0.122, dx: 0, dy: -d2, pen: 0 },
    { s: 0.122, dx: 0, dy: d2, pen: 0 },
    { s: 0.105, dx: -d5, dy: d2, pen: 0.018 },
    { s: 0.105, dx: d5, dy: d2, pen: 0.018 },
    { s: 0.105, dx: -d5, dy: 0, pen: 0.018 },
    { s: 0.105, dx: d5, dy: 0, pen: 0.018 },
  ];
  const fineDefs: Array<{ s: number; dx: number; dy: number; pen: number }> = [];
  for (const s of scales) {
    fineDefs.push(
      { s, dx: -d2, dy: 0, pen: 0 },
      { s, dx: d2, dy: 0, pen: 0 },
      { s, dx: 0, dy: -d2, pen: 0 },
      { s, dx: 0, dy: 0, pen: 0 },
      { s, dx: 0, dy: d2, pen: 0 },
    );
  }
  for (const s of [0.102, 0.112]) {
    fineDefs.push(
      { s, dx: -d5, dy: 0, pen: 0.018 },
      { s, dx: d5, dy: 0, pen: 0.018 },
      { s, dx: -d5, dy: d2, pen: 0.018 },
      { s, dx: d5, dy: d2, pen: 0.018 },
    );
  }
  const coarseCrops: WeightedCrop[] = coarseDefs.map((d) => ({
    rgb: new Float32Array(T * T * 3),
    penalty: d.pen,
  }));
  const fineCrops: WeightedCrop[] = fineDefs.map((d) => ({
    rgb: new Float32Array(T * T * 3),
    penalty: d.pen,
  }));
  const topCandidates: Array<{ idx: number; score: number }> = [];

  const items: RecognizedCollectibleItem[] = [];
  const lowRarityItems: RecognizedLowRarityItem[] = [];
  let scannedCells = 0;
  let skippedLowRarity = 0;

  const matchTemplateSet = (
    pool: readonly DecodedTemplate[],
    bgHint: TileBgHint,
  ): { bestTpl: DecodedTemplate | null; bestScore: number; secondScore: number } => {
    topCandidates.length = 0;
    for (let ti = 0; ti < pool.length; ti++) {
      const score = evalTemplateAgainstCrops(pool[ti], coarseCrops, bgHint);
      if (topCandidates.length < 8) {
        topCandidates.push({ idx: ti, score });
        if (topCandidates.length === 8) topCandidates.sort((a, b) => a.score - b.score);
      } else if (score < topCandidates[7].score) {
        topCandidates[7] = { idx: ti, score };
        topCandidates.sort((a, b) => a.score - b.score);
      }
    }

    let bestScore = Infinity;
    let secondScore = Infinity;
    let bestTpl: DecodedTemplate | null = null;
    for (let ci = 0; ci < topCandidates.length; ci++) {
      const tpl = pool[topCandidates[ci].idx];
      const adjusted = evalTemplateAgainstCrops(tpl, fineCrops, bgHint);
      if (adjusted < bestScore) {
        secondScore = bestScore;
        bestScore = adjusted;
        bestTpl = tpl;
      } else if (adjusted < secondScore) {
        secondScore = adjusted;
      }
    }
    return { bestTpl, bestScore, secondScore };
  };

  for (let rIdx = 0; rIdx < rowStarYs.length; rIdx++) {
    const yStar = rowStarYs[rIdx];
    const cy = yStar - 0.101 * W;

    for (let cIdx = 0; cIdx < colCxs.length; cIdx++) {
      const cx = colCxs[cIdx];
      scannedCells++;

      const bgHint = detectTileBgHint(pixels, cx, cy, W);
      const isLowRarityBg = bgHint === 'X' || bgHint === 'B' || bgHint === 'G';

      // 未传入低品质模板时直接跳过，避免误匹配与无谓计算
      if (isLowRarityBg && !lowRarityTemplates) {
        skippedLowRarity++;
        continue;
      }

      for (let i = 0; i < coarseDefs.length; i++) {
        const d = coarseDefs[i];
        const bs = W * d.s;
        sampleBilinearCrop(pixels, cx + d.dx - bs / 2, cy + d.dy - bs / 2, bs, T, coarseCrops[i].rgb);
      }
      for (let i = 0; i < fineDefs.length; i++) {
        const d = fineDefs[i];
        const bs = W * d.s;
        sampleBilinearCrop(pixels, cx + d.dx - bs / 2, cy + d.dy - bs / 2, bs, T, fineCrops[i].rgb);
      }

      const maxDist = bgHint === 'D' ? 0.36 : 0.32;

      if (isLowRarityBg && lowRarityTemplates) {
        const { bestTpl, bestScore, secondScore } = matchTemplateSet(lowRarityTemplates, bgHint);
        if (!bestTpl || bestScore > maxDist) {
          skippedLowRarity++;
          continue;
        }
        const meta = lowRarityMetaMap?.[bestTpl.id];
        const rarity: LowRarityName =
          meta?.rarity ??
          (bestTpl.rarityCode === 'X'
            ? 'Excellent'
            : bestTpl.rarityCode === 'B'
              ? 'Better'
              : 'Good');
        const stars = classifyCellStars(pixels, cx, yStar, bestTpl.maxStars);
        const gap = Math.max(0, secondScore - bestScore);
        const confidence = Math.max(
          0.5,
          Math.min(0.99, 1 - bestScore * 1.4 + Math.min(0.15, gap * 0.5)),
        );
        lowRarityItems.push({
          id: bestTpl.id,
          nameZh: meta?.nameZh ?? bestTpl.id,
          rarity,
          stars,
          maxStars: bestTpl.maxStars === 8 ? 8 : 6,
          distance: Number(bestScore.toFixed(4)),
          confidence: Number(confidence.toFixed(3)),
        });
        continue;
      }

      const coreMatch = matchTemplateSet(templates, bgHint);

      // 暗底未解锁卡片若未命中核心收藏品，再尝试低品质模板
      if ((!coreMatch.bestTpl || coreMatch.bestScore > maxDist) && lowRarityTemplates && bgHint === 'D') {
        const lowMatch = matchTemplateSet(lowRarityTemplates, bgHint);
        if (lowMatch.bestTpl && lowMatch.bestScore <= maxDist) {
          const meta = lowRarityMetaMap?.[lowMatch.bestTpl.id];
          const rarity: LowRarityName =
            meta?.rarity ??
            (lowMatch.bestTpl.rarityCode === 'X'
              ? 'Excellent'
              : lowMatch.bestTpl.rarityCode === 'B'
                ? 'Better'
                : 'Good');
          const stars = classifyCellStars(pixels, cx, yStar, lowMatch.bestTpl.maxStars);
          const gap = Math.max(0, lowMatch.secondScore - lowMatch.bestScore);
          const confidence = Math.max(
            0.5,
            Math.min(0.99, 1 - lowMatch.bestScore * 1.4 + Math.min(0.15, gap * 0.5)),
          );
          lowRarityItems.push({
            id: lowMatch.bestTpl.id,
            nameZh: meta?.nameZh ?? lowMatch.bestTpl.id,
            rarity,
            stars,
            maxStars: lowMatch.bestTpl.maxStars === 8 ? 8 : 6,
            distance: Number(lowMatch.bestScore.toFixed(4)),
            confidence: Number(confidence.toFixed(3)),
          });
          continue;
        }
      }

      // 过滤遮挡/空白格
      if (!coreMatch.bestTpl || coreMatch.bestScore > maxDist) {
        skippedLowRarity++;
        continue;
      }

      const bestCoreId = coreMatch.bestTpl.id as CollectibleId;
      const def = COLLECTIBLE_DATABASE[bestCoreId];
      const stars = classifyCellStars(pixels, cx, yStar, coreMatch.bestTpl.maxStars);
      const gap = Math.max(0, coreMatch.secondScore - coreMatch.bestScore);
      const confidence = Math.max(
        0.5,
        Math.min(0.99, 1 - coreMatch.bestScore * 1.4 + Math.min(0.15, gap * 0.5)),
      );

      items.push({
        id: bestCoreId,
        nameZh: def.nameZh,
        rarity: def.rarity,
        stars,
        maxStars: coreMatch.bestTpl.maxStars,
        distance: Number(coreMatch.bestScore.toFixed(4)),
        confidence: Number(confidence.toFixed(3)),
      });
    }
  }

  return {
    items,
    lowRarityItems,
    detectedRows: rowStarYs.length,
    scannedCells,
    skippedLowRarity,
    imageWidth: W,
    imageHeight: H,
  };
}

/**
 * 合并多张截图的识别结果（同一收藏品在多张重叠截图中出现时，保留匹配距离最小/置信度最高的记录）
 */
export function mergeCollectibleRecognitions(
  results: readonly CollectibleScreenshotResult[],
): MergedCollectibleRecognitionResult {
  const bestById = new Map<CollectibleId, RecognizedCollectibleItem>();
  const bestLowById = new Map<string, RecognizedLowRarityItem>();
  let matchedImages = 0;
  let totalScannedCells = 0;
  let skippedLowRarity = 0;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    totalScannedCells += r.scannedCells;
    skippedLowRarity += r.skippedLowRarity;
    const lowItems = r.lowRarityItems ?? [];
    if (r.items.length > 0 || lowItems.length > 0) matchedImages++;

    for (const item of r.items) {
      const prev = bestById.get(item.id);
      if (!prev || item.distance < prev.distance) {
        bestById.set(item.id, { ...item, sourceImageIndex: i });
      }
    }
    for (const item of lowItems) {
      const prev = bestLowById.get(item.id);
      if (!prev || item.distance < prev.distance) {
        bestLowById.set(item.id, { ...item, sourceImageIndex: i });
      }
    }
  }

  // 按品质顺序（至宝 -> 传说红 -> 史诗金 -> 限定）+ 星级降序排列，方便用户核对
  const rarityRank: Record<CollectibleRarity, number> = {
    Supreme: 0,
    Legend: 1,
    Epic: 2,
    Limited: 3,
  };
  const merged = Array.from(bestById.values()).sort(
    (a, b) =>
      rarityRank[a.rarity] - rarityRank[b.rarity] ||
      b.stars - a.stars ||
      a.distance - b.distance,
  );

  const lowRarityRank: Record<LowRarityName, number> = {
    Excellent: 0,
    Better: 1,
    Good: 2,
  };
  const mergedLow = Array.from(bestLowById.values()).sort(
    (a, b) =>
      lowRarityRank[a.rarity] - lowRarityRank[b.rarity] ||
      b.stars - a.stars ||
      a.distance - b.distance,
  );

  return {
    items: merged,
    lowRarityItems: mergedLow,
    totalImages: results.length,
    matchedImages,
    totalScannedCells,
    skippedLowRarity,
  };
}

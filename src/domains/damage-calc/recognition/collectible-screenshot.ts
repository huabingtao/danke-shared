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

export interface CollectibleScreenshotResult {
  items: RecognizedCollectibleItem[];
  detectedRows: number;
  scannedCells: number;
  skippedLowRarity: number;
  imageWidth: number;
  imageHeight: number;
}

export interface MergedCollectibleRecognitionResult {
  items: RecognizedCollectibleItem[];
  totalImages: number;
  matchedImages: number;
  totalScannedCells: number;
  skippedLowRarity: number;
}

interface DecodedTemplate {
  id: CollectibleId;
  rarityCode: 'S' | 'L' | 'E' | 'M';
  maxStars: 6 | 10;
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
 * 动态定位截图中的「我的收藏品」有效行（返回每行星级条中心 Y 坐标）
 */
function detectCardRowStarYs(pixels: Pixels): number[] {
  const { width, height, data } = pixels;
  const yStart = Math.floor(height * 0.12);
  const yEnd = Math.floor(height * 0.855);
  const expectedPitch = width * 0.328;
  const minPitch = width * 0.27;
  const maxPitch = width * 0.39;

  // 1. 扫描每行的暗色星条槽背景 + 金星/红星像素数
  // 真实星条的特征：在 4 列星区中，每行同时包含大量暗蓝灰槽像素 + 金/红星像素，且紧贴下方为极黑/亮黄进度条
  const rowScore = new Float32Array(height);
  const colXs = [0.141, 0.381, 0.62, 0.861].map((r) => r * width);
  const halfBw = width * 0.088;

  for (let y = yStart; y < yEnd; y++) {
    let starHits = 0;
    let darkSlotHits = 0;
    const rowOff = y * width * 4;
    for (let c = 0; c < 4; c++) {
      const lx = Math.max(0, Math.floor(colXs[c] - halfBw));
      const rx = Math.min(width - 1, Math.ceil(colXs[c] + halfBw));
      for (let x = lx; x <= rx; x += 2) {
        const p = rowOff + x * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        if (isGoldStarPixel(r, g, b) || isRedStarPixel(r, g, b)) {
          starHits++;
        } else if (r < 75 && g < 75 && b < 105 && b >= r - 12) {
          darkSlotHits++;
        }
      }
    }
    // 检查下方进度条区域（+0.036*W .. +0.055*W）是否呈黑条或满星亮黄条
    const barY = Math.min(height - 1, Math.round(y + width * 0.044));
    const barOff = barY * width * 4;
    let barHits = 0;
    let barTotal = 0;
    for (let c = 0; c < 4; c++) {
      const lx = Math.max(0, Math.floor(colXs[c] - halfBw * 0.85));
      const rx = Math.min(width - 1, Math.ceil(colXs[c] + halfBw * 0.85));
      for (let x = lx; x <= rx; x += 3) {
        const p = barOff + x * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        barTotal++;
        const isBlackBar = r < 22 && g < 24 && b < 32;
        const isMaxYellowBar = r > 205 && g > 165 && b < 70;
        if (isBlackBar || isMaxYellowBar) barHits++;
      }
    }
    const barRatio = barTotal > 0 ? barHits / barTotal : 0;
    if (barRatio >= 0.45 && (starHits >= 4 || darkSlotHits >= 40)) {
      rowScore[y] = starHits * 4 + darkSlotHits * 0.25 + barRatio * 40;
    }
  }

  // 2. 平滑并寻找局部峰值
  const smoothRadius = Math.max(2, Math.round(width * 0.008));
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

  // 提取候选局部极大值（带最小间距约束）
  const peaks: Array<{ y: number; score: number }> = [];
  const win = Math.max(8, Math.round(width * 0.06));
  for (let y = yStart + 2; y < yEnd - 2; y++) {
    const val = smooth[y];
    if (val < 38) continue;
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

  // 3. 精修中心 Y 并用周期网格对齐（确保无星/全未解锁行也能按等距推断，且不重不漏）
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

  // 估算真实行距 pitch
  const diffs: number[] = [];
  for (let i = 1; i < refined.length; i++) {
    const d = refined[i] - refined[i - 1];
    if (d >= minPitch && d <= maxPitch) diffs.push(d);
  }
  const pitch =
    diffs.length > 0
      ? diffs.reduce((a, b) => a + b, 0) / diffs.length
      : expectedPitch;

  // 选择得分最高的峰作为网格锚点，向上下补全所有在安全可见区内的行
  let anchor = refined[0];
  let bestAnchorScore = -1;
  for (const p of peaks) {
    if (p.score > bestAnchorScore) {
      bestAnchorScore = p.score;
      anchor = refineY(p.y);
    }
  }

  // 安全可见区：图标顶部（yStar - 0.165*W）不能被顶部标题栏裁切，星条底部不能被底栏裁切
  const minSafeStarY = Math.max(height * 0.14 + width * 0.16, width * 0.25);
  const maxSafeStarY = height * 0.845;

  const gridYs: number[] = [];
  for (let k = -6; k <= 8; k++) {
    const candY = anchor + k * pitch;
    if (candY < minSafeStarY || candY > maxSafeStarY) continue;
    // 若附近已有实测峰，吸附到实测峰
    let snapped = candY;
    for (const ry of refined) {
      if (Math.abs(ry - candY) < pitch * 0.18) {
        snapped = ry;
        break;
      }
    }
    gridYs.push(snapped);
  }

  return gridYs.sort((a, b) => a - b);
}

type TileBgHint = 'S' | 'L' | 'E' | 'D' | 'U';

/**
 * 采样卡片背景边缘（避开中心图标），估计卡片品质底色作为温和先验
 */
function detectTileBgHint(pixels: Pixels, cx: number, cy: number, width: number): TileBgHint {
  const { width: W, height: H, data } = pixels;
  const dx = width * 0.072;
  const dy = width * 0.042;
  const pts: Array<[number, number]> = [
    [cx - dx, cy - dy],
    [cx + dx, cy - dy],
    [cx - dx, cy + dy],
    [cx + dx, cy + dy],
    [cx - dx, cy],
    [cx + dx, cy],
  ];
  let redScore = 0;
  let goldScore = 0;
  let darkScore = 0;
  let rainbowScore = 0;

  for (const [px, py] of pts) {
    const x = Math.max(0, Math.min(W - 1, Math.round(px)));
    const y = Math.max(0, Math.min(H - 1, Math.round(py)));
    const o = (y * W + x) * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const lum = (r + g + b) / 3;
    if (lum < 65) darkScore++;
    if (r > 110 && r - g > 55 && r - b > 45) redScore++;
    if (r > 150 && g > 115 && b < 85 && r - b > 70) goldScore++;
    if (b > 130 && (g > 130 || r > 130)) rainbowScore++;
  }

  if (redScore >= 3) return 'L';
  if (goldScore >= 3) return 'E';
  if (rainbowScore >= 3) return 'S';
  if (darkScore >= 5) return 'D';
  return 'U';
}

function classifyCellStars(
  pixels: Pixels,
  cx: number,
  yStar: number,
  maxStars: 6 | 10,
): number {
  const { width: W, height: H, data } = pixels;
  const bw = W * 0.18;
  const x0 = cx - bw / 2;
  const starSlots = maxStars === 6 ? 3 : 5;
  const halfH = Math.max(4, Math.round(W * 0.011));
  const halfW = Math.max(3, Math.round(bw * (starSlots === 3 ? 0.08 : 0.06)));
  const minHits = Math.max(3, Math.round((halfH * 2 * halfW * 2) * 0.045));

  let gold = 0;
  let red = 0;

  for (let k = 0; k < starSlots; k++) {
    const scx =
      starSlots === 3
        ? x0 + bw * (0.26 + k * 0.24)
        : x0 + bw * (0.1 + k * 0.2);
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

  // 复核下方黄色「已升满」进度条
  const barY = Math.min(H - 1, Math.round(yStar + W * 0.044));
  const bx0 = Math.max(0, Math.floor(cx - bw * 0.35));
  const bx1 = Math.min(W - 1, Math.ceil(cx + bw * 0.35));
  let yellowBar = 0;
  let totalBar = 0;
  const barRowOff = barY * W * 4;
  for (let x = bx0; x <= bx1; x++) {
    const o = barRowOff + x * 4;
    totalBar++;
    if (data[o] > 205 && data[o + 1] > 165 && data[o + 2] < 75) yellowBar++;
  }
  const isMaxedBar = totalBar > 0 && yellowBar / totalBar > 0.55;
  if (isMaxedBar) return maxStars;

  if (red > 0) {
    return (starSlots === 3 ? 3 : 5) + red;
  }
  return gold;
}

/**
 * 识别单张「我的收藏品」游戏截图
 */
export function recognizeCollectibleScreenshot(pixels: Pixels): CollectibleScreenshotResult {
  const { width: W, height: H } = pixels;
  if (W < 200 || H < 300) {
    return {
      items: [],
      detectedRows: 0,
      scannedCells: 0,
      skippedLowRarity: 0,
      imageWidth: W,
      imageHeight: H,
    };
  }

  const templates = getDecodedTemplates();
  const T = COLLECTIBLE_TEMPLATE_SIZE;
  const rowStarYs = detectCardRowStarYs(pixels);
  if (rowStarYs.length === 0) {
    return {
      items: [],
      detectedRows: 0,
      scannedCells: 0,
      skippedLowRarity: 0,
      imageWidth: W,
      imageHeight: H,
    };
  }

  const colCxs = [0.141, 0.381, 0.62, 0.861].map((r) => r * W);
  const scales = [0.125, 0.135, 0.145];
  const dyUnit = Math.max(1, Math.round((2 * W) / 473));
  const dys = [-dyUnit, 0, dyUnit];
  const crops: Float32Array[] = Array.from(
    { length: scales.length * dys.length },
    () => new Float32Array(T * T * 3),
  );

  const items: RecognizedCollectibleItem[] = [];
  let scannedCells = 0;
  let skippedLowRarity = 0;

  for (let rIdx = 0; rIdx < rowStarYs.length; rIdx++) {
    const yStar = rowStarYs[rIdx];
    const cy = yStar - 0.095 * W;

    for (let cIdx = 0; cIdx < colCxs.length; cIdx++) {
      const cx = colCxs[cIdx];
      scannedCells++;

      const bgHint = detectTileBgHint(pixels, cx, cy, W);

      // 预采样 9 组尺度/微移窗口
      let k = 0;
      for (let si = 0; si < scales.length; si++) {
        const boxSize = W * scales[si];
        const half = boxSize / 2;
        for (let di = 0; di < dys.length; di++) {
          sampleBilinearCrop(pixels, cx - half, cy + dys[di] - half, boxSize, T, crops[k++]);
        }
      }

      let bestScore = Infinity;
      let secondScore = Infinity;
      let bestTpl: DecodedTemplate | null = null;

      for (let ti = 0; ti < templates.length; ti++) {
        const tpl = templates[ti];
        const mask = tpl.maskIndices;
        const n = mask.length;
        if (n < 10) continue;
        const invN = 1 / n;
        const tRgb = tpl.rgb;
        const tCent = tpl.centered;
        const tNorm = tpl.norm;

        let tplBest = Infinity;
        for (let ci = 0; ci < crops.length; ci++) {
          const crop = crops[ci];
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
          // 若卡片明显变暗（未解锁），主要依赖亮度不变的 NCC
          const dist = bgHint === 'D' ? (1 - ncc) * 0.85 + l1 * 0.15 : (1 - ncc) * 0.65 + l1 * 0.35;
          if (dist < tplBest) tplBest = dist;
        }

        // 温和品质底色先验（不硬过滤，仅微调 0.03 打破偶发平手）
        let adjusted = tplBest;
        if (bgHint === 'L' && tpl.rarityCode !== 'L') adjusted += 0.035;
        else if (bgHint === 'E' && tpl.rarityCode !== 'E' && tpl.rarityCode !== 'M') adjusted += 0.035;
        else if (bgHint === 'S' && tpl.rarityCode !== 'S') adjusted += 0.035;

        if (adjusted < bestScore) {
          secondScore = bestScore;
          bestScore = adjusted;
          bestTpl = tpl;
        } else if (adjusted < secondScore) {
          secondScore = adjusted;
        }
      }

      // 过滤非图鉴内的绿/蓝/紫低品质收藏品或遮挡空白格
      const maxDist = bgHint === 'D' ? 0.36 : 0.32;
      if (!bestTpl || bestScore > maxDist) {
        skippedLowRarity++;
        continue;
      }

      const def = COLLECTIBLE_DATABASE[bestTpl.id];
      const stars = classifyCellStars(pixels, cx, yStar, bestTpl.maxStars);
      const gap = Math.max(0, secondScore - bestScore);
      const confidence = Math.max(
        0.5,
        Math.min(0.99, 1 - bestScore * 1.4 + Math.min(0.15, gap * 0.5)),
      );

      items.push({
        id: bestTpl.id,
        nameZh: def.nameZh,
        rarity: def.rarity,
        stars,
        maxStars: bestTpl.maxStars,
        distance: Number(bestScore.toFixed(4)),
        confidence: Number(confidence.toFixed(3)),
      });
    }
  }

  return {
    items,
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
  let matchedImages = 0;
  let totalScannedCells = 0;
  let skippedLowRarity = 0;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    totalScannedCells += r.scannedCells;
    skippedLowRarity += r.skippedLowRarity;
    if (r.items.length > 0) matchedImages++;

    for (const item of r.items) {
      const prev = bestById.get(item.id);
      if (!prev || item.distance < prev.distance) {
        bestById.set(item.id, { ...item, sourceImageIndex: i });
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

  return {
    items: merged,
    totalImages: results.length,
    matchedImages,
    totalScannedCells,
    skippedLowRarity,
  };
}

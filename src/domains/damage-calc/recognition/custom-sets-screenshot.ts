/**
 * 《弹壳特攻队》「自定典藏馆」游戏截图纯视觉离线多图识别器（纯 TypeScript，零外部依赖，兼容微信小程序离屏画布）
 *
 * 识别管线：
 * 1. 定位蓝紫色「自定义典藏套装N」组标题横条，并推算顶部可能被滚出标题栏的半截组块；
 * 2. 对标题横条尾部数字区进行 8×12 归一化位图模板匹配，识别组号 1~4；
 * 3. 在 4 列×1~2 行槽位中跳过空槽，对非空槽在 38 件可入组收藏品模板池中执行抗右上角红标「!」遮挡的 Masked NCC + L1 纯视觉匹配；
 * 4. 采样槽位下方星级条与金框判定强化槽（boosted），自动推导每组强化等级 level；
 * 5. 多图合并去重：支持相邻滚动截图重叠组自动对齐（含无标题顶组回溯匹配）、同槽择优与跨组唯一性校验。
 */

import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  COLLECTIBLE_DATABASE,
  CUSTOM_SET_ELIGIBLE_SET,
  type CollectibleId,
} from '../constants/collectible-database';
import { CUSTOM_SET_DEFINITIONS, type CustomSetIndex } from '../constants/collectible-sets';
import { COLLECTIBLE_NONE } from '../engine/collectible-eval';
import type { CustomSetSlotState } from '../optimizer/custom-sets-optimizer';
import {
  COLLECTIBLE_ICON_TEMPLATES,
  COLLECTIBLE_TEMPLATE_SIZE,
} from './collectible-icon-templates';

export interface RecognizedCustomSlot {
  slotIndex: number;
  collectibleId: CollectibleId;
  nameZh: string;
  boosted: boolean;
  distance: number;
  confidence: number;
  sourceImageIndex?: number;
  /** 备选次优匹配（用于跨组全局唯一性冲突时自动回退） */
  alternates?: Array<{ id: CollectibleId; distance: number; confidence: number }>;
}

export interface RecognizedCustomGroupBlock {
  /** 0..4 对应自定义典藏套装 1..5；null 表示标题栏已滚出顶部，待多图合并阶段对齐 */
  setIndex: CustomSetIndex | null;
  /** 若当前组下方紧邻已识别组号，用于辅助回溯无标题顶组 */
  hintSetIndex: CustomSetIndex | null;
  slots: RecognizedCustomSlot[];
  detectedLevel: number;
  visibleRows: number;
  sourceImageIndex?: number;
}

export interface CustomSetsScreenshotResult {
  groups: RecognizedCustomGroupBlock[];
  imageWidth: number;
  imageHeight: number;
}

export interface MergedCustomSetGroup {
  setIndex: CustomSetIndex;
  nameZh: string;
  size: number;
  maxLevel: number;
  level: number;
  slots: Array<RecognizedCustomSlot | null>;
  recognizedCount: number;
}

export interface MergedCustomSetsRecognitionResult {
  groups: MergedCustomSetGroup[];
  customSets: CustomSetSlotState[];
  totalImages: number;
  matchedImages: number;
  totalRecognizedSlots: number;
  duplicateResolvedCount: number;
}

interface DecodedCustomTemplate {
  id: CollectibleId;
  rarityCode: 'S' | 'L' | 'E' | 'M';
  maskIndices: Uint16Array;
  rgb: Float32Array;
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

let cachedCustomTemplates: DecodedCustomTemplate[] | null = null;

function getCustomEligibleTemplates(): DecodedCustomTemplate[] {
  if (cachedCustomTemplates) return cachedCustomTemplates;
  const T = COLLECTIBLE_TEMPLATE_SIZE;
  const totalPixels = T * T;
  const maskByteLen = Math.ceil(totalPixels / 8);

  const out: DecodedCustomTemplate[] = [];
  for (const [id, rarityCode, _maxStars, b64] of COLLECTIBLE_ICON_TEMPLATES) {
    if (!CUSTOM_SET_ELIGIBLE_SET.has(id)) continue;
    const raw = decodeBase64Pure(b64);
    const idxList: number[] = [];
    for (let i = 0; i < totalPixels; i++) {
      if ((raw[i >> 3] & (1 << (i & 7))) !== 0) {
        idxList.push(i);
      }
    }
    const n = idxList.length;
    if (n < 10) continue;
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
    const invN = 1 / n;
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
    out.push({
      id,
      rarityCode,
      maskIndices,
      rgb,
      centered,
      norm: Math.sqrt(normSq) + 1e-6,
    });
  }

  cachedCustomTemplates = out;
  return out;
}

/** 8×12 归一化游戏字体数字模板（1 / 2 / 3 / 4 / 5） */
const DIGIT_TEMPLATES: Record<CustomSetIndex, readonly string[]> = {
  // '1'
  0: [
    '....###.',
    '..#####.',
    '#######.',
    '#######.',
    '....###.',
    '....###.',
    '....###.',
    '....###.',
    '....###.',
    '....###.',
    '....###.',
    '....###.',
  ],
  // '2'
  1: [
    '.######.',
    '########',
    '.....###',
    '.....###',
    '....###.',
    '...###..',
    '..###...',
    '.###....',
    '###.....',
    '###.....',
    '########',
    '########',
  ],
  // '3'
  2: [
    '.#####..',
    '#######.',
    '.....###',
    '.....###',
    '..#####.',
    '..#####.',
    '.....###',
    '.....###',
    '.....###',
    '.....###',
    '#######.',
    '.#####..',
  ],
  // '4'
  3: [
    '....###.',
    '...####.',
    '..#####.',
    '.###.##.',
    '###..##.',
    '##...##.',
    '##..###.',
    '########',
    '########',
    '.....##.',
    '.....##.',
    '.....##.',
  ],
  // '5'
  4: [
    '########',
    '########',
    '###.....',
    '###.....',
    '#######.',
    '#######.',
    '.....###',
    '.....###',
    '.....###',
    '.....###',
    '#######.',
    '.#####..',
  ],
};

function isGoldStarPixel(r: number, g: number, b: number): boolean {
  return r > 195 && g > 145 && b < 95 && r - b > 105;
}

function isRedStarPixel(r: number, g: number, b: number): boolean {
  return r > 185 && g < 125 && b > 55 && b < 175 && r - g > 75;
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

interface HeaderBar {
  y0: number;
  y1: number;
  setIndex: CustomSetIndex | null;
}

/**
 * 检测蓝紫色「自定义典藏套装N」组标题横条（RGB 约 [72, 62, 200]）
 */
function detectGroupHeaderBars(pixels: Pixels): HeaderBar[] {
  const { width: W, height: H, data } = pixels;
  const yStart = Math.floor(H * 0.115);
  const yEnd = Math.floor(H * 0.885);
  const xL = Math.floor(W * 0.09);
  const xR = Math.floor(W * 0.30);

  const isHdrRow = new Uint8Array(H);
  for (let y = yStart; y < yEnd; y++) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let cnt = 0;
    const rowOff = y * W * 4;
    for (let x = xL; x < xR; x += 2) {
      const o = rowOff + x * 4;
      sumR += data[o];
      sumG += data[o + 1];
      sumB += data[o + 2];
      cnt++;
    }
    if (cnt === 0) continue;
    const mr = sumR / cnt;
    const mg = sumG / cnt;
    const mb = sumB / cnt;
    if (mb > 155 && mb - mr > 50 && mr > 45 && mr < 125 && mg > 40 && mg < 115) {
      isHdrRow[y] = 1;
    }
  }

  const bars: HeaderBar[] = [];
  const minBarH = Math.max(8, Math.round(W * 0.032));
  let y = yStart;
  while (y < yEnd) {
    if (!isHdrRow[y]) {
      y++;
      continue;
    }
    const y0 = y;
    while (y < yEnd && isHdrRow[y]) y++;
    const y1 = y - 1;
    if (y1 - y0 + 1 >= minBarH) {
      bars.push({
        y0,
        y1,
        setIndex: classifyHeaderDigit(pixels, y0, y1),
      });
    }
  }

  return bars;
}

/**
 * 识别标题横条最右侧的阿拉伯数字 1 / 2 / 3 / 4 / 5（返回 0-based setIndex）
 */
function classifyHeaderDigit(pixels: Pixels, y0: number, y1: number): CustomSetIndex | null {
  const { width: W, data } = pixels;
  const padY = Math.max(2, Math.round((y1 - y0) * 0.12));
  const sy0 = y0 + padY;
  const sy1 = y1 - padY;
  const sx0 = Math.floor(W * 0.605);
  const sx1 = Math.ceil(W * 0.665);
  if (sy1 <= sy0 || sx1 <= sx0) return null;

  const gw = sx1 - sx0 + 1;
  const gh = sy1 - sy0 + 1;
  const grid = new Uint8Array(gw * gh);

  // 逐列统计白色文字像素，找到最右侧连通字符（即数字 1/2/3/4）的 X 边界
  const colHasWhite = new Uint8Array(gw);
  for (let dy = 0; dy < gh; dy++) {
    const rowOff = (sy0 + dy) * W * 4;
    for (let dx = 0; dx < gw; dx++) {
      const o = rowOff + (sx0 + dx) * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      if (r > 185 && g > 185 && b > 185) {
        grid[dy * gw + dx] = 1;
        colHasWhite[dx] = 1;
      }
    }
  }

  let rx = gw - 1;
  while (rx >= 0 && !colHasWhite[rx]) rx--;
  if (rx < 2) return null;
  let lx = rx;
  while (lx > 0 && colHasWhite[lx - 1]) lx--;
  // 若数字宽度极窄（如 '1'），直接校验最小高宽比
  let ty = 0;
  let by = gh - 1;
  while (ty < gh) {
    let any = false;
    for (let x = lx; x <= rx; x++) if (grid[ty * gw + x]) any = true;
    if (any) break;
    ty++;
  }
  while (by > ty) {
    let any = false;
    for (let x = lx; x <= rx; x++) if (grid[by * gw + x]) any = true;
    if (any) break;
    by--;
  }

  const bw = rx - lx + 1;
  const bh = by - ty + 1;
  if (bh < 6 || bw < 2) return null;

  // 归一化到 8×12 网格与 4 个数字模板做 IoU 匹配
  const TW = 8;
  const TH = 12;
  const norm = new Uint8Array(TW * TH);
  for (let ny = 0; ny < TH; ny++) {
    const oy = ty + Math.min(bh - 1, Math.floor(((ny + 0.5) * bh) / TH));
    for (let nx = 0; nx < TW; nx++) {
      const ox = lx + Math.min(bw - 1, Math.floor(((nx + 0.5) * bw) / TW));
      norm[ny * TW + nx] = grid[oy * gw + ox];
    }
  }

  // 极窄字形（bw / bh < 0.42）强烈倾向数字 '1'
  const aspect = bw / bh;
  let bestIdx: CustomSetIndex = 0;
  let bestScore = -1;

  for (const idx of [0, 1, 2, 3, 4] as const) {
    const tpl = DIGIT_TEMPLATES[idx];
    let inter = 0;
    let union = 0;
    for (let ny = 0; ny < TH; ny++) {
      const rowStr = tpl[ny];
      for (let nx = 0; nx < TW; nx++) {
        const a = norm[ny * TW + nx] === 1;
        const b = rowStr[nx] === '#';
        if (a && b) inter++;
        if (a || b) union++;
      }
    }
    let iou = union > 0 ? inter / union : 0;
    if (idx === 0 && aspect < 0.48) iou += 0.18;
    if (idx !== 0 && aspect < 0.38) iou -= 0.15;
    if (iou > bestScore) {
      bestScore = iou;
      bestIdx = idx;
    }
  }

  return bestScore >= 0.35 ? bestIdx : null;
}

/**
 * 检测某槽位是否包含红色/金色收藏品底格（返回 'L' 红品 / 'E' 金品 / null 空槽）
 */
function detectCustomTileBg(pixels: Pixels, cx: number, cy: number, W: number): 'L' | 'E' | null {
  const { width, height, data } = pixels;
  const dx = W * 0.068;
  const dy = W * 0.036;
  const pts: Array<[number, number]> = [
    [cx - dx, cy - dy],
    [cx + dx, cy - dy],
    [cx - dx, cy + dy],
    [cx + dx, cy + dy],
    [cx - dx, cy],
    [cx + dx, cy],
  ];
  let redCount = 0;
  let goldCount = 0;
  for (const [px, py] of pts) {
    const x = Math.max(0, Math.min(width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(height - 1, Math.round(py)));
    const o = (y * width + x) * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    if (r > 105 && r - g > 48 && r - b > 38) redCount++;
    else if (r > 145 && g > 110 && b < 85 && r - b > 65) goldCount++;
  }
  if (redCount >= 2 && redCount >= goldCount) return 'L';
  if (goldCount >= 2) return 'E';
  return null;
}

/**
 * 检测某槽位下方是否带有强化槽亮星条（金星/红星 + 亮黄框）
 */
function detectSlotBoosted(pixels: Pixels, cx: number, cy: number, W: number): boolean {
  const { width, height, data } = pixels;
  // 实测星级条中心位于图标中心下方 ~0.067 * W（dy=128..146 相对组标题顶）
  const yStar = cy + W * 0.067;
  const halfW = Math.round(W * 0.075);
  const halfH = Math.max(5, Math.round(W * 0.018));
  const x0 = Math.max(0, Math.floor(cx - halfW));
  const x1 = Math.min(width - 1, Math.ceil(cx + halfW));
  const y0 = Math.max(0, Math.floor(yStar - halfH));
  const y1 = Math.min(height - 1, Math.ceil(yStar + halfH));
  if (y1 <= y0 || x1 <= x0) return false;

  let starPixels = 0;
  let total = 0;
  for (let y = y0; y <= y1; y++) {
    const rowOff = y * width * 4;
    for (let x = x0; x <= x1; x += 2) {
      const o = rowOff + x * 4;
      total++;
      if (isGoldStarPixel(data[o], data[o + 1], data[o + 2]) || isRedStarPixel(data[o], data[o + 1], data[o + 2])) {
        starPixels++;
      }
    }
  }
  return total > 0 && starPixels / total >= 0.07;
}

function matchCustomSlotIcon(
  pixels: Pixels,
  cx: number,
  cy: number,
  W: number,
  bgRarity: 'L' | 'E',
  templates: readonly DecodedCustomTemplate[],
  crops: Float32Array[],
): {
  id: CollectibleId;
  distance: number;
  confidence: number;
  alternates: Array<{ id: CollectibleId; distance: number; confidence: number }>;
} | null {
  const T = COLLECTIBLE_TEMPLATE_SIZE;
  const scales = [0.098, 0.112, 0.126, 0.138];
  const stepUnit = Math.max(1, Math.round((3 * W) / 473));
  const shifts: Array<[number, number]> = [
    [0, 0],
    [-stepUnit, 0],
    [stepUnit, 0],
    [0, -stepUnit],
    [0, stepUnit],
  ];

  let k = 0;
  for (let si = 0; si < scales.length; si++) {
    const boxSize = W * scales[si];
    const half = boxSize / 2;
    for (let di = 0; di < shifts.length; di++) {
      sampleBilinearCrop(
        pixels,
        cx + shifts[di][0] - half,
        cy + shifts[di][1] - half,
        boxSize,
        T,
        crops[k++],
      );
    }
  }

  const topMatches: Array<{ id: CollectibleId; score: number }> = [];

  for (let ti = 0; ti < templates.length; ti++) {
    const tpl = templates[ti];
    const mask = tpl.maskIndices;
    const n = mask.length;
    const tRgb = tpl.rgb;

    let tplBest = Infinity;
    for (let ci = 0; ci < crops.length; ci++) {
      const crop = crops[ci];
      // 动态排除右上角可能被红色感叹号角标（!）覆盖的像素
      let validN = 0;
      let sumCR = 0;
      let sumCG = 0;
      let sumCB = 0;
      let sumTR = 0;
      let sumTG = 0;
      let sumTB = 0;
      let l1Sum = 0;

      for (let i = 0; i < n; i++) {
        const pxIdx = mask[i];
        const tx = pxIdx % T;
        const ty = (pxIdx / T) | 0;
        const p = pxIdx * 3;
        const cr = crop[p];
        const cg = crop[p + 1];
        const cb = crop[p + 2];
        // 右上角高饱和品红/纯红或纯白感叹号像素跳过
        if (tx >= T - 4 && ty <= 3) {
          const isBadgeRed = cr > 190 && cg < 75 && cb < 110;
          const isBadgeWhite = cr > 230 && cg > 230 && cb > 230;
          if (isBadgeRed || isBadgeWhite) continue;
        }
        const ti3 = i * 3;
        const tr = tRgb[ti3];
        const tg = tRgb[ti3 + 1];
        const tb = tRgb[ti3 + 2];
        validN++;
        sumCR += cr;
        sumCG += cg;
        sumCB += cb;
        sumTR += tr;
        sumTG += tg;
        sumTB += tb;
        l1Sum += Math.abs(cr - tr) + Math.abs(cg - tg) + Math.abs(cb - tb);
      }
      if (validN < 12) continue;

      const invN = 1 / validN;
      const meanCR = sumCR * invN;
      const meanCG = sumCG * invN;
      const meanCB = sumCB * invN;
      const meanTR = sumTR * invN;
      const meanTG = sumTG * invN;
      const meanTB = sumTB * invN;

      let dot = 0;
      let cNormSq = 0;
      let tNormSq = 0;
      for (let i = 0; i < n; i++) {
        const pxIdx = mask[i];
        const tx = pxIdx % T;
        const ty = (pxIdx / T) | 0;
        const p = pxIdx * 3;
        const cr = crop[p];
        const cg = crop[p + 1];
        const cb = crop[p + 2];
        if (tx >= T - 4 && ty <= 3) {
          if ((cr > 190 && cg < 75 && cb < 110) || (cr > 230 && cg > 230 && cb > 230)) continue;
        }
        const ti3 = i * 3;
        const dcr = cr - meanCR;
        const dcg = cg - meanCG;
        const dcb = cb - meanCB;
        const dtr = tRgb[ti3] - meanTR;
        const dtg = tRgb[ti3 + 1] - meanTG;
        const dtb = tRgb[ti3 + 2] - meanTB;
        dot += dcr * dtr + dcg * dtg + dcb * dtb;
        cNormSq += dcr * dcr + dcg * dcg + dcb * dcb;
        tNormSq += dtr * dtr + dtg * dtg + dtb * dtb;
      }

      const ncc = dot / (Math.sqrt(cNormSq) * Math.sqrt(tNormSq) + 1e-6);
      const l1 = l1Sum / (validN * 3 * 255);
      const dist = (1 - ncc) * 0.65 + l1 * 0.35;
      if (dist < tplBest) tplBest = dist;
    }

    // 红底/金底温和品质先验（避免红底格误匹配金品图标）
    let adjusted = tplBest;
    if (bgRarity === 'L' && tpl.rarityCode !== 'L') adjusted += 0.08;
    else if (bgRarity === 'E' && tpl.rarityCode !== 'E') adjusted += 0.08;

    if (topMatches.length < 4 || adjusted < topMatches[topMatches.length - 1].score) {
      topMatches.push({ id: tpl.id, score: adjusted });
      topMatches.sort((a, b) => a.score - b.score);
      if (topMatches.length > 4) topMatches.length = 4;
    }
  }

  const best = topMatches[0];
  if (!best || best.score > 0.56) return null;
  const secondScore = topMatches[1]?.score ?? best.score + 0.1;
  const gap = Math.max(0, secondScore - best.score);
  const confidence = Math.max(0.5, Math.min(0.99, 1 - best.score * 1.35 + Math.min(0.15, gap * 0.5)));
  return {
    id: best.id,
    distance: Number(best.score.toFixed(4)),
    confidence: Number(confidence.toFixed(3)),
    alternates: topMatches.slice(1).map((m) => ({
      id: m.id,
      distance: Number(m.score.toFixed(4)),
      confidence: Number(Math.max(0.45, Math.min(0.95, 1 - m.score * 1.35)).toFixed(3)),
    })),
  };
}

/**
 * 识别单张「自定典藏馆」游戏截图
 */
export function recognizeCustomSetsScreenshot(pixels: Pixels): CustomSetsScreenshotResult {
  const { width: W, height: H } = pixels;
  if (W < 200 || H < 300) {
    return { groups: [], imageWidth: W, imageHeight: H };
  }

  const headers = detectGroupHeaderBars(pixels);
  if (headers.length === 0) {
    return { groups: [], imageWidth: W, imageHeight: H };
  }

  // 根据相邻标题栏实测间距校准组高（默认 0.560 * W）
  let groupPitch = W * 0.5602;
  if (headers.length >= 2) {
    const diffs: number[] = [];
    for (let i = 1; i < headers.length; i++) {
      const d = headers[i].y0 - headers[i - 1].y0;
      if (d > W * 0.45 && d < W * 0.70) diffs.push(d);
    }
    if (diffs.length > 0) {
      groupPitch = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    }
  }

  // 利用连续组号纠偏（如识别到 [0, null, 2] -> 自动补全中间为 1）
  const maxSetIdx = CUSTOM_SET_DEFINITIONS.length - 1;
  for (let i = 0; i < headers.length; i++) {
    if (headers[i].setIndex === null) {
      if (i > 0 && headers[i - 1].setIndex !== null && headers[i - 1].setIndex! < maxSetIdx) {
        headers[i].setIndex = (headers[i - 1].setIndex! + 1) as CustomSetIndex;
      } else if (i + 1 < headers.length && headers[i + 1].setIndex !== null && headers[i + 1].setIndex! > 0) {
        headers[i].setIndex = (headers[i + 1].setIndex! - 1) as CustomSetIndex;
      }
    }
  }

  // 构建待扫描组列表：若第一个标题栏距顶部很远（>= 0.30 * W），说明上方存在标题栏被滚出但槽位可见的组块
  const scanTargets: Array<{
    virtualY0: number;
    setIndex: CustomSetIndex | null;
    hintSetIndex: CustomSetIndex | null;
  }> = [];

  const firstHdr = headers[0];
  if (firstHdr.y0 > H * 0.24) {
    const hint =
      firstHdr.setIndex !== null && firstHdr.setIndex > 0
        ? ((firstHdr.setIndex - 1) as CustomSetIndex)
        : null;
    scanTargets.push({
      virtualY0: firstHdr.y0 - groupPitch,
      setIndex: null,
      hintSetIndex: hint,
    });
  }
  for (const h of headers) {
    scanTargets.push({
      virtualY0: h.y0,
      setIndex: h.setIndex,
      hintSetIndex: h.setIndex,
    });
  }

  const templates = getCustomEligibleTemplates();
  const T = COLLECTIBLE_TEMPLATE_SIZE;
  const crops: Float32Array[] = Array.from({ length: 20 }, () => new Float32Array(T * T * 3));
  const colCxs = [0.1903, 0.3936, 0.5973, 0.8013].map((r) => r * W);
  const rowOffsets = [W * 0.223, W * 0.410];
  const minSafeCy = H * 0.115 + W * 0.055;
  const maxSafeCy = H * 0.885 - W * 0.065;

  const groups: RecognizedCustomGroupBlock[] = [];

  for (const target of scanTargets) {
    const maxRows = target.setIndex === 0 ? 1 : 2;
    const slots: RecognizedCustomSlot[] = [];
    let visibleRows = 0;

    for (let r = 0; r < maxRows; r++) {
      const cy = target.virtualY0 + rowOffsets[r];
      if (cy < minSafeCy || cy > maxSafeCy) continue;
      visibleRows++;

      for (let c = 0; c < 4; c++) {
        const cx = colCxs[c];
        const bgRarity = detectCustomTileBg(pixels, cx, cy, W);
        if (!bgRarity) continue;
        const matched = matchCustomSlotIcon(pixels, cx, cy, W, bgRarity, templates, crops);
        if (!matched) continue;
        const boosted = detectSlotBoosted(pixels, cx, cy, W);
        slots.push({
          slotIndex: r * 4 + c,
          collectibleId: matched.id,
          nameZh: COLLECTIBLE_DATABASE[matched.id].nameZh,
          boosted,
          distance: matched.distance,
          confidence: matched.confidence,
          alternates: matched.alternates,
        });
      }
    }

    if (slots.length === 0) continue;

    // 计算从槽 0 起连续亮星的强化槽数
    const boostedSet = new Set(slots.filter((s) => s.boosted).map((s) => s.slotIndex));
    let detectedLevel = 0;
    const maxLvCap = target.setIndex !== null ? CUSTOM_SET_DEFINITIONS[target.setIndex].maxLevel : 8;
    while (detectedLevel < maxLvCap && boostedSet.has(detectedLevel)) {
      detectedLevel++;
    }

    groups.push({
      setIndex: target.setIndex,
      hintSetIndex: target.hintSetIndex,
      slots,
      detectedLevel,
      visibleRows,
    });
  }

  return { groups, imageWidth: W, imageHeight: H };
}

/**
 * 合并多张「自定典藏馆」截图识别结果：
 * - 自动对齐无标题顶组（通过图标重合度 + 顺序提示）
 * - 重叠截图的同组同槽按最高置信度去重
 * - 全局跨组唯一性求解（同一收藏品仅归属置信度最高的槽位）
 */
export function mergeCustomSetsRecognitions(
  results: readonly CustomSetsScreenshotResult[],
): MergedCustomSetsRecognitionResult {
  const setCount = CUSTOM_SET_DEFINITIONS.length;
  const bestSlotsByGroup: Array<Map<number, RecognizedCustomSlot>> = CUSTOM_SET_DEFINITIONS.map(
    () => new Map(),
  );
  const detectedLevelsByGroup: number[][] = CUSTOM_SET_DEFINITIONS.map(() => []);

  // 第一遍：先汇入所有明确识别出组号（setIndex !== null）的组块
  const pendingHeaderless: Array<{ block: RecognizedCustomGroupBlock; imgIdx: number }> = [];
  let matchedImages = 0;

  results.forEach((res, imgIdx) => {
    if (res.groups.length > 0) matchedImages++;
    for (const block of res.groups) {
      if (block.setIndex === null) {
        pendingHeaderless.push({ block, imgIdx });
        continue;
      }
      const gIdx = block.setIndex;
      if (gIdx < 0 || gIdx >= setCount) continue;
      const gMap = bestSlotsByGroup[gIdx];
      for (const s of block.slots) {
        if (s.slotIndex >= CUSTOM_SET_DEFINITIONS[gIdx].size) continue;
        const prev = gMap.get(s.slotIndex);
        if (!prev || s.confidence > prev.confidence) {
          gMap.set(s.slotIndex, { ...s, sourceImageIndex: imgIdx });
        }
      }
      detectedLevelsByGroup[gIdx].push(block.detectedLevel);
    }
  });

  // 第二遍：将无标题顶组通过图标重叠度或顺序提示精准吸附至目标组
  for (const { block, imgIdx } of pendingHeaderless) {
    let targetGroup: CustomSetIndex | null = null;
    let bestOverlap = 0;

    for (let i = 0; i < setCount; i++) {
      const gIdx = i as CustomSetIndex;
      const gMap = bestSlotsByGroup[gIdx];
      let overlap = 0;
      for (const s of block.slots) {
        const existing = gMap.get(s.slotIndex);
        if (existing && existing.collectibleId === s.collectibleId) {
          overlap += 2;
        } else {
          for (const ex of gMap.values()) {
            if (ex.collectibleId === s.collectibleId) {
              overlap += 1;
              break;
            }
          }
        }
      }
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        targetGroup = gIdx;
      }
    }

    if (targetGroup === null || bestOverlap < 2) {
      targetGroup = block.hintSetIndex;
    }
    if (targetGroup === null || targetGroup < 0 || targetGroup >= setCount) continue;

    const gMap = bestSlotsByGroup[targetGroup];
    for (const s of block.slots) {
      if (s.slotIndex >= CUSTOM_SET_DEFINITIONS[targetGroup].size) continue;
      const prev = gMap.get(s.slotIndex);
      if (!prev || s.confidence > prev.confidence) {
        gMap.set(s.slotIndex, { ...s, sourceImageIndex: imgIdx });
      }
    }
    detectedLevelsByGroup[targetGroup].push(block.detectedLevel);
  }

  // 第三遍：全局唯一性校验（按置信度降序分配；若撞车则自动回退到未占用的次优备选匹配）
  const allEntries: Array<{ gIdx: number; slotIdx: number; slot: RecognizedCustomSlot }> = [];
  for (let gIdx = 0; gIdx < setCount; gIdx++) {
    for (const [slotIdx, slot] of bestSlotsByGroup[gIdx].entries()) {
      allEntries.push({ gIdx, slotIdx, slot });
    }
  }
  allEntries.sort((a, b) => b.slot.confidence - a.slot.confidence);

  const claimed = new Set<CollectibleId>();
  let duplicateResolvedCount = 0;

  for (const entry of allEntries) {
    const { gIdx, slotIdx, slot } = entry;
    if (!claimed.has(slot.collectibleId)) {
      claimed.add(slot.collectibleId);
      continue;
    }
    duplicateResolvedCount++;
    const fallback = (slot.alternates ?? []).find(
      (alt) => !claimed.has(alt.id) && alt.distance <= 0.56,
    );
    if (fallback) {
      claimed.add(fallback.id);
      bestSlotsByGroup[gIdx].set(slotIdx, {
        ...slot,
        collectibleId: fallback.id,
        nameZh: COLLECTIBLE_DATABASE[fallback.id].nameZh,
        distance: fallback.distance,
        confidence: fallback.confidence,
      });
    } else {
      bestSlotsByGroup[gIdx].delete(slotIdx);
    }
  }

  // 组装最终 5 组结果与 CustomSetSlotState[]
  let totalRecognizedSlots = 0;
  const groups: MergedCustomSetGroup[] = CUSTOM_SET_DEFINITIONS.map((def, idx) => {
    const gMap = bestSlotsByGroup[idx] ?? new Map<number, RecognizedCustomSlot>();
    const slots: Array<RecognizedCustomSlot | null> = Array.from({ length: def.size }, (_, slotIdx) => {
      const s = gMap.get(slotIdx) ?? null;
      if (s) totalRecognizedSlots++;
      return s;
    });
    const recognizedCount = slots.filter(Boolean).length;
    // 强化等级取所有观测中的最高连续亮星数（且不超过 maxLevel）
    let level = 0;
    for (let i = 0; i < def.maxLevel; i++) {
      if (slots[i]?.boosted) level++;
      else break;
    }
    if (level === 0 && detectedLevelsByGroup[idx].length > 0) {
      level = Math.min(def.maxLevel, Math.max(...detectedLevelsByGroup[idx]));
    }
    return {
      setIndex: def.index,
      nameZh: def.nameZh,
      size: def.size,
      maxLevel: def.maxLevel,
      level: recognizedCount === def.size ? level : 0,
      slots,
      recognizedCount,
    };
  });

  const customSets: CustomSetSlotState[] = groups.map((g) => ({
    level: g.level,
    collectibles: g.slots.map((s) => (s ? s.collectibleId : COLLECTIBLE_NONE)),
  }));

  return {
    groups,
    customSets,
    totalImages: results.length,
    matchedImages,
    totalRecognizedSlots,
    duplicateResolvedCount,
  };
}

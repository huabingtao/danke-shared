import { CORE_DIGIT_TEMPLATES } from '../../cores/coreDigitTemplates';
import { matchGameDigit, normalizeMask } from '../../tidemyst/recognition/glyph';
import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  DETAILED_STATS_LABEL_H,
  DETAILED_STATS_LABEL_TEMPLATES,
  DETAILED_STATS_LABEL_W,
  type DetailedStatsLabelTemplate,
  type DetailedStatsStatField,
} from './detailed-stats-label-templates';

export type DetailedStatsPageKind = 'page1' | 'page2';

export interface DetailedStatsRecognitionResult {
  page: DetailedStatsPageKind;
  minConfidence: number;
  baseAtk?: number;
  baseHp?: number;
  atkPercent?: number;
  hpPercent?: number;
  finalAtk?: number;
  finalHp?: number;
  critRate?: number;
  critDamage?: number;
  skillDamage?: number;
  shieldDamage?: number;
  poisoned?: number;
  weakened?: number;
  chilled?: number;
  laceration?: number;
  divineFire?: number;
  moveSpeed?: number;
  moveSpeedCap?: number;
  petAtk?: number;
  xenoSyncRate?: number;
}

export interface MergedDetailedStatsResult {
  hasPage1: boolean;
  hasPage2: boolean;
  minConfidence: number;
  baseAtk?: number;
  baseHp?: number;
  atkPercent?: number;
  hpPercent?: number;
  finalAtk?: number;
  finalHp?: number;
  computedTotalAtk?: number;
  critRate?: number;
  critDamage?: number;
  skillDamage?: number;
  shieldDamage?: number;
  poisoned?: number;
  weakened?: number;
  chilled?: number;
  laceration?: number;
  divineFire?: number;
  moveSpeed?: number;
  moveSpeedCap?: number;
  petAtk?: number;
  xenoSyncRate?: number;
}

interface BinaryPatch {
  width: number;
  height: number;
  data: number[];
}

interface Span {
  startX: number;
  endX: number;
  minY: number;
  maxY: number;
  pixelCount: number;
}

interface ParsedRowValue {
  value: number;
  isPercent: boolean;
  minConfidence: number;
}

function getRgb(pixels: Pixels, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(pixels.width - 1, x));
  const cy = Math.max(0, Math.min(pixels.height - 1, y));
  const idx = (cy * pixels.width + cx) * 4;
  return [pixels.data[idx], pixels.data[idx + 1], pixels.data[idx + 2]];
}

function isYellowHeaderPixel(r: number, g: number, b: number): boolean {
  return r > 195 && g > 145 && b < 90;
}

function isGreenDigitPixel(r: number, g: number, b: number): boolean {
  return g > 130 && g - r > 35 && g - b > 35;
}

function isWhiteDigitPixel(r: number, g: number, b: number): boolean {
  return (
    !isGreenDigitPixel(r, g, b) &&
    r > 175 &&
    g > 175 &&
    b > 175 &&
    Math.abs(r - b) < 40
  );
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function detectModalHeader(pixels: Pixels): {
  modalLeft: number;
  modalRight: number;
  headerBottom: number;
} {
  const { width, height } = pixels;
  const maxHeaderY = Math.floor(height * 0.55);
  let bestStart = -1;
  let bestEnd = -1;
  let curStart = -1;

  for (let y = 0; y < maxHeaderY; y++) {
    let yellowCount = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isYellowHeaderPixel(r, g, b)) yellowCount++;
    }
    if (yellowCount / width > 0.35) {
      if (curStart < 0) curStart = y;
    } else if (curStart >= 0) {
      if (y - 1 - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = y - 1;
      }
      curStart = -1;
    }
  }
  if (curStart >= 0 && maxHeaderY - 1 - curStart > bestEnd - bestStart) {
    bestStart = curStart;
    bestEnd = maxHeaderY - 1;
  }

  if (bestStart < 0 || bestEnd - bestStart < 8) {
    throw new Error('未识别到「详细属性」弹窗，请上传完整游戏截图');
  }

  let modalLeft = width;
  let modalRight = -1;
  for (let y = bestStart; y <= bestEnd; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isYellowHeaderPixel(r, g, b)) {
        if (x < modalLeft) modalLeft = x;
        if (x > modalRight) modalRight = x;
      }
    }
  }

  if (modalRight - modalLeft < width * 0.4) {
    throw new Error('未识别到「详细属性」弹窗，请上传完整游戏截图');
  }

  return { modalLeft, modalRight, headerBottom: bestEnd };
}

function detectStatRows(
  pixels: Pixels,
  modalLeft: number,
  modalRight: number,
  headerBottom: number,
): Array<[number, number]> {
  const modalWidth = modalRight - modalLeft + 1;
  const stripStart = Math.floor(modalLeft + modalWidth * 0.42);
  const stripEnd = Math.floor(modalLeft + modalWidth * 0.58);
  const stripLen = Math.max(1, stripEnd - stripStart + 1);
  const scanTop = headerBottom + 4;
  const scanBottom = Math.min(
    pixels.height - 1,
    headerBottom + Math.floor(modalWidth * 1.55),
  );
  const minRowHeight = Math.max(10, Math.floor(modalWidth * 0.045));

  const rawSegs: Array<[number, number]> = [];
  let segStart = -1;

  for (let y = scanTop; y <= scanBottom; y++) {
    let lumSum = 0;
    for (let x = stripStart; x <= stripEnd; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      lumSum += (r + g + b) / 3;
    }
    const avgLum = lumSum / stripLen;
    if (avgLum < 125) {
      if (segStart < 0) segStart = y;
    } else if (segStart >= 0) {
      if (y - segStart >= minRowHeight) {
        rawSegs.push([segStart, y - 1]);
      }
      segStart = -1;
    }
  }
  if (segStart >= 0 && scanBottom + 1 - segStart >= minRowHeight) {
    rawSegs.push([segStart, scanBottom]);
  }

  if (rawSegs.length < 3) {
    throw new Error('未识别到「详细属性 → 特工属性」行列表，请确认截图完整');
  }

  const medianH = median(rawSegs.map(([s, e]) => e - s + 1));
  const valueX0 = Math.floor(modalLeft + modalWidth * 0.52);
  const valueX1 = Math.min(
    pixels.width - 1,
    Math.floor(modalRight - modalWidth * 0.035),
  );
  const filtered = rawSegs.filter(([s, e]) => {
    const h = e - s + 1;
    if (h < medianH * 0.65 || h > medianH * 1.35) return false;
    // 剔除底部深色页签栏/弹窗外黑边（右侧数值区无绿字且无白字）
    let greenPx = 0;
    let whitePx = 0;
    for (let y = s; y <= e; y++) {
      for (let x = valueX0; x <= valueX1; x++) {
        const [r, g, b] = getRgb(pixels, x, y);
        if (isGreenDigitPixel(r, g, b)) {
          greenPx++;
        } else if (isWhiteDigitPixel(r, g, b)) {
          whitePx++;
        }
      }
    }
    return greenPx >= 12 || whitePx >= 40;
  });

  if (filtered.length < 3) {
    throw new Error('未识别到「详细属性 → 特工属性」行列表，请确认截图完整');
  }

  return filtered;
}

const DECODED_LABEL_TEMPLATES: Array<{
  meta: DetailedStatsLabelTemplate;
  vec: Float32Array;
  norm: number;
  prefixNorm: number;
}> = DETAILED_STATS_LABEL_TEMPLATES.map((meta) => {
  const len = DETAILED_STATS_LABEL_W * DETAILED_STATS_LABEL_H;
  const vec = new Float32Array(len);
  let normSq = 0;
  let prefixNormSq = 0;
  const prefixCols = Math.floor(DETAILED_STATS_LABEL_W * 0.28);
  for (let i = 0; i < len; i++) {
    const val = parseInt(meta.hex[i] || '0', 16) / 15;
    vec[i] = val;
    normSq += val * val;
    if (i % DETAILED_STATS_LABEL_W < prefixCols) {
      prefixNormSq += val * val;
    }
  }
  return {
    meta,
    vec,
    norm: Math.sqrt(normSq) || 1,
    prefixNorm: Math.sqrt(prefixNormSq) || 1,
  };
});

function recognizeLeftRowLabel(
  pixels: Pixels,
  modalLeft: number,
  modalWidth: number,
  rowTop: number,
  rowBottom: number,
  isPercent: boolean,
): { meta: DetailedStatsLabelTemplate; score: number } | null {
  const lx0 = Math.floor(modalLeft + modalWidth * 0.05);
  const lx1 = Math.min(pixels.width - 1, Math.floor(modalLeft + modalWidth * 0.58));

  let minX = lx1;
  let maxX = lx0;
  let minY = rowBottom;
  let maxY = rowTop;
  let whiteCount = 0;

  for (let y = rowTop; y <= rowBottom; y++) {
    for (let x = lx0; x <= lx1; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isWhiteDigitPixel(r, g, b)) {
        whiteCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (whiteCount < 10 || maxX <= minX || maxY <= minY) {
    return null;
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const aspect = bw / bh;
  const TW = DETAILED_STATS_LABEL_W;
  const TH = DETAILED_STATS_LABEL_H;
  const vec = new Float32Array(TW * TH);
  let normSq = 0;
  let prefixNormSq = 0;
  const prefixCols = Math.floor(TW * 0.28);

  for (let ty = 0; ty < TH; ty++) {
    const sy = minY + ((ty + 0.5) * bh) / TH - 0.5;
    const y0 = Math.max(minY, Math.min(maxY, Math.floor(sy)));
    const y1 = Math.max(minY, Math.min(maxY, y0 + 1));
    const fy = sy - Math.floor(sy);
    for (let tx = 0; tx < TW; tx++) {
      const sx = minX + ((tx + 0.5) * bw) / TW - 0.5;
      const x0 = Math.max(minX, Math.min(maxX, Math.floor(sx)));
      const x1 = Math.max(minX, Math.min(maxX, x0 + 1));
      const fx = sx - Math.floor(sx);
      const w00 = isWhiteDigitPixel(...getRgb(pixels, x0, y0)) ? 1 : 0;
      const w10 = isWhiteDigitPixel(...getRgb(pixels, x1, y0)) ? 1 : 0;
      const w01 = isWhiteDigitPixel(...getRgb(pixels, x0, y1)) ? 1 : 0;
      const w11 = isWhiteDigitPixel(...getRgb(pixels, x1, y1)) ? 1 : 0;
      const val =
        w00 * (1 - fx) * (1 - fy) +
        w10 * fx * (1 - fy) +
        w01 * (1 - fx) * fy +
        w11 * fx * fy;
      const idx = ty * TW + tx;
      vec[idx] = val;
      normSq += val * val;
      if (tx < prefixCols) {
        prefixNormSq += val * val;
      }
    }
  }

  const norm = Math.sqrt(normSq);
  const prefixNorm = Math.sqrt(prefixNormSq);
  if (norm < 1e-6) return null;

  let best: { meta: DetailedStatsLabelTemplate; score: number } | null = null;
  for (const tpl of DECODED_LABEL_TEMPLATES) {
    if (tpl.meta.expectPercent !== isPercent) continue;
    const ratio = Math.max(aspect / tpl.meta.aspect, tpl.meta.aspect / aspect);
    if (ratio > 1.28) continue;

    let dot = 0;
    let prefixDot = 0;
    for (let i = 0; i < vec.length; i++) {
      const prod = vec[i] * tpl.vec[i];
      dot += prod;
      if (i % TW < prefixCols) {
        prefixDot += prod;
      }
    }
    const fullSim = dot / (norm * tpl.norm);
    const prefixSim = prefixNorm > 1e-6 ? prefixDot / (prefixNorm * tpl.prefixNorm) : fullSim;
    // 长词条（如「xx目标伤害增加」）前两个字决定具体属性，提高前段权重
    const score = tpl.meta.aspect >= 6.8 ? fullSim * 0.6 + prefixSim * 0.4 : fullSim;
    if (!best || score > best.score) {
      best = { meta: tpl.meta, score };
    }
  }

  return best && best.score >= 0.65 ? best : null;
}

function measureSpan(patch: BinaryPatch, startX: number, endX: number): Span {
  let minY = patch.height;
  let maxY = -1;
  let pixelCount = 0;
  for (let y = 0; y < patch.height; y++) {
    for (let x = startX; x <= endX; x++) {
      if (patch.data[y * patch.width + x]) {
        pixelCount++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { startX, endX, minY, maxY, pixelCount };
}

function extractAllSpans(patch: BinaryPatch): Span[] {
  const spans: Span[] = [];
  let startX = -1;
  for (let x = 0; x < patch.width; x++) {
    let hasOn = false;
    for (let y = 0; y < patch.height; y++) {
      if (patch.data[y * patch.width + x]) {
        hasOn = true;
        break;
      }
    }
    if (hasOn) {
      if (startX < 0) startX = x;
    } else if (startX >= 0) {
      const span = measureSpan(patch, startX, x - 1);
      if (span.pixelCount >= 2) spans.push(span);
      startX = -1;
    }
  }
  if (startX >= 0) {
    const span = measureSpan(patch, startX, patch.width - 1);
    if (span.pixelCount >= 2) spans.push(span);
  }
  return spans;
}

function isPercentSpan(
  span: Span,
  _medianDigitW: number,
  medianDigitH: number,
): boolean {
  const sw = span.endX - span.startX + 1;
  const sh = span.maxY - span.minY + 1;
  if (sh < medianDigitH * 0.65) return false;
  const aspect = sw / sh;
  return aspect >= 0.9 && sw >= medianDigitH * 0.88;
}

function isDecimalDotSpan(
  span: Span,
  digitMinY: number,
  digitMaxY: number,
  medianDigitH: number,
): boolean {
  const sw = span.endX - span.startX + 1;
  const sh = span.maxY - span.minY + 1;
  if (sh > medianDigitH * 0.48 || sw > medianDigitH * 0.48) return false;
  const midY = (span.minY + span.maxY) / 2;
  const relY = (midY - digitMinY) / Math.max(1, digitMaxY - digitMinY);
  return relY >= 0.55;
}

function recognizeGreenRowValue(
  pixels: Pixels,
  modalLeft: number,
  modalRight: number,
  rowTop: number,
  rowBottom: number,
): ParsedRowValue {
  const modalWidth = modalRight - modalLeft + 1;
  const x0 = Math.floor(modalLeft + modalWidth * 0.52);
  const x1 = Math.min(
    pixels.width - 1,
    Math.floor(modalRight - modalWidth * 0.035),
  );
  const patchW = Math.max(1, x1 - x0 + 1);
  const patchH = Math.max(1, rowBottom - rowTop + 1);

  const greenData = new Array<number>(patchW * patchH).fill(0);
  let whiteRightPixels = 0;

  for (let y = 0; y < patchH; y++) {
    for (let x = 0; x < patchW; x++) {
      const [r, g, b] = getRgb(pixels, x0 + x, rowTop + y);
      if (isGreenDigitPixel(r, g, b)) {
        greenData[y * patchW + x] = 1;
      } else if (x > patchW * 0.25 && isWhiteDigitPixel(r, g, b)) {
        whiteRightPixels++;
      }
    }
  }

  const patch: BinaryPatch = { width: patchW, height: patchH, data: greenData };
  const allSpans = extractAllSpans(patch);
  if (allSpans.length === 0) {
    throw new Error('未能识别属性数值，请确认截图清晰且未被遮挡');
  }

  const tallSpans = allSpans.filter((s) => s.maxY - s.minY + 1 >= Math.max(6, Math.floor(patchH * 0.25)));
  if (tallSpans.length === 0) {
    throw new Error('未能识别属性数值，请确认截图清晰且未被遮挡');
  }

  // 核心存量页右侧会有大量白色「总数 /」数字
  const greenPixelsTotal = allSpans.reduce((sum, s) => sum + s.pixelCount, 0);
  if (whiteRightPixels > greenPixelsTotal * 0.65 && whiteRightPixels > 40) {
    throw new Error('检测到可能是「核心存量」截图，请切换到「特工属性」页重新截图');
  }

  const medianDigitH = median(tallSpans.map((s) => s.maxY - s.minY + 1));
  const digitMinY = median(tallSpans.map((s) => s.minY));
  const digitMaxY = median(tallSpans.map((s) => s.maxY));

  let isPercent = false;
  let workingSpans = allSpans;
  const lastSpan = allSpans[allSpans.length - 1];
  const prefixTallWidths = tallSpans
    .slice(0, Math.max(1, tallSpans.length - 1))
    .map((s) => s.endX - s.startX + 1);
  const medianDigitW = median(prefixTallWidths);

  if (allSpans.length >= 2 && isPercentSpan(lastSpan, medianDigitW, medianDigitH)) {
    isPercent = true;
    workingSpans = allSpans.slice(0, -1);
  }

  let text = '';
  let minConfidence = 1;
  let hasDot = false;

  for (const span of workingSpans) {
    const sw = span.endX - span.startX + 1;
    const sh = span.maxY - span.minY + 1;

    if (isDecimalDotSpan(span, digitMinY, digitMaxY, medianDigitH)) {
      if (!hasDot && text.length > 0) {
        text += '.';
        hasDot = true;
      }
      continue;
    }

    if (sh < medianDigitH * 0.55) {
      continue;
    }

    const sub: number[] = [];
    for (let y = span.minY; y <= span.maxY; y++) {
      for (let x = span.startX; x <= span.endX; x++) {
        sub.push(patch.data[y * patch.width + x]);
      }
    }
    const normalized = normalizeMask(sub, sw, sh);
    const match = matchGameDigit(normalized, CORE_DIGIT_TEMPLATES);
    if (match.score < 0.35) {
      throw new Error('属性数字识别置信度过低，请上传清晰的游戏截图');
    }
    let digit = match.digit;
    if (digit === 0) {
      // 0 中间为空洞，8 中间有实心横杠；低分辨率 JPEG 偶发 0/8 混淆时按中心密度纠偏
      let centerOn = 0;
      for (let ny = 11; ny <= 16; ny++) {
        for (let nx = 7; nx <= 12; nx++) {
          if (normalized[ny * 20 + nx]) centerOn++;
        }
      }
      if (centerOn / 36 >= 0.55) {
        digit = 8;
      }
    }
    minConfidence = Math.min(minConfidence, match.score);
    text += String(digit);
  }

  const parsed = Number(text);
  if (!text || !Number.isFinite(parsed) || parsed < 0) {
    throw new Error('属性数值解析异常，请确认截图完整');
  }

  return {
    value: parsed,
    isPercent,
    minConfidence,
  };
}

export function computeTotalAtkFromParts(
  baseAtk: number,
  atkPercent: number,
  finalAtk: number,
): number {
  const b = Number.isFinite(baseAtk) ? Math.max(0, baseAtk) : 0;
  const p = Number.isFinite(atkPercent) ? Math.max(0, atkPercent) : 0;
  const f = Number.isFinite(finalAtk) ? Math.max(0, finalAtk) : 0;
  return Math.ceil(b * (1 + p / 100) + f);
}

const PAGE1_STAT_FIELDS: ReadonlySet<DetailedStatsStatField> = new Set([
  'baseAtk',
  'baseHp',
  'atkPercent',
  'hpPercent',
  'finalAtk',
  'finalHp',
  'critRate',
  'critDamage',
  'skillDamage',
  'shieldDamage',
]);

const INT_STAT_FIELDS: ReadonlySet<DetailedStatsStatField> = new Set([
  'baseAtk',
  'baseHp',
  'finalAtk',
  'finalHp',
  'moveSpeed',
  'moveSpeedCap',
  'petAtk',
]);

/**
 * 纯本地像素识别游戏内「详细属性 → 特工属性」截图：
 * 逐行同步识别左侧中文属性标签与右侧绿色数值，支持任意滚动位置或部分截图。
 */
export function recognizeDetailedStatsFromPixels(
  pixels: Pixels,
): DetailedStatsRecognitionResult {
  const { modalLeft, modalRight, headerBottom } = detectModalHeader(pixels);
  const modalWidth = modalRight - modalLeft + 1;
  const rows = detectStatRows(pixels, modalLeft, modalRight, headerBottom);

  const result: DetailedStatsRecognitionResult = {
    page: 'page1',
    minConfidence: 1,
  };
  let recognizedRows = 0;
  let hasAnyPage1Field = false;
  let hasAnyPage2Field = false;

  for (const [top, bottom] of rows) {
    const parsedVal = recognizeGreenRowValue(pixels, modalLeft, modalRight, top, bottom);
    const labelMatch = recognizeLeftRowLabel(
      pixels,
      modalLeft,
      modalWidth,
      top,
      bottom,
      parsedVal.isPercent,
    );
    if (!labelMatch) continue;

    recognizedRows++;
    result.minConfidence = Math.min(
      result.minConfidence,
      parsedVal.minConfidence,
      labelMatch.score,
    );
    const field = labelMatch.meta.field;
    if (!field) continue;

    result[field] = INT_STAT_FIELDS.has(field)
      ? Math.round(parsedVal.value)
      : parsedVal.value;
    if (PAGE1_STAT_FIELDS.has(field)) {
      hasAnyPage1Field = true;
    } else {
      hasAnyPage2Field = true;
    }
  }

  if (recognizedRows < 2 || (!hasAnyPage1Field && !hasAnyPage2Field)) {
    throw new Error('未识别到「详细属性 → 特工属性」文字与数值，请确认截图清晰且未被遮挡');
  }

  result.page = hasAnyPage1Field ? 'page1' : hasAnyPage2Field ? 'page2' : 'page1';
  return result;
}

/**
 * 合并 1 张或多张「详细属性」识图结果（无视上传顺序与滚动位置），并计算总攻击力。
 */
export function mergeDetailedStatsResults(
  results: readonly DetailedStatsRecognitionResult[],
): MergedDetailedStatsResult {
  let minConfidence = 1;
  const merged: MergedDetailedStatsResult = {
    hasPage1: false,
    hasPage2: false,
    minConfidence: 1,
  };

  for (const r of results) {
    minConfidence = Math.min(minConfidence, r.minConfidence);
    if (r.baseAtk !== undefined) merged.baseAtk = r.baseAtk;
    if (r.baseHp !== undefined) merged.baseHp = r.baseHp;
    if (r.atkPercent !== undefined) merged.atkPercent = r.atkPercent;
    if (r.hpPercent !== undefined) merged.hpPercent = r.hpPercent;
    if (r.finalAtk !== undefined) merged.finalAtk = r.finalAtk;
    if (r.finalHp !== undefined) merged.finalHp = r.finalHp;
    if (r.critRate !== undefined) merged.critRate = r.critRate;
    if (r.critDamage !== undefined) merged.critDamage = r.critDamage;
    if (r.skillDamage !== undefined) merged.skillDamage = r.skillDamage;
    if (r.shieldDamage !== undefined) merged.shieldDamage = r.shieldDamage;
    if (r.poisoned !== undefined) merged.poisoned = r.poisoned;
    if (r.weakened !== undefined) merged.weakened = r.weakened;
    if (r.chilled !== undefined) merged.chilled = r.chilled;
    if (r.laceration !== undefined) merged.laceration = r.laceration;
    if (r.divineFire !== undefined) merged.divineFire = r.divineFire;
    if (r.moveSpeed !== undefined) merged.moveSpeed = r.moveSpeed;
    if (r.moveSpeedCap !== undefined) merged.moveSpeedCap = r.moveSpeedCap;
    if (r.petAtk !== undefined) merged.petAtk = r.petAtk;
    if (r.xenoSyncRate !== undefined) merged.xenoSyncRate = r.xenoSyncRate;
  }

  merged.hasPage1 =
    merged.baseAtk !== undefined ||
    merged.baseHp !== undefined ||
    merged.atkPercent !== undefined ||
    merged.hpPercent !== undefined ||
    merged.finalAtk !== undefined ||
    merged.finalHp !== undefined ||
    merged.critRate !== undefined ||
    merged.critDamage !== undefined ||
    merged.skillDamage !== undefined ||
    merged.shieldDamage !== undefined;
  merged.hasPage2 =
    merged.poisoned !== undefined ||
    merged.weakened !== undefined ||
    merged.chilled !== undefined ||
    merged.laceration !== undefined ||
    merged.divineFire !== undefined ||
    merged.moveSpeed !== undefined ||
    merged.moveSpeedCap !== undefined ||
    merged.petAtk !== undefined ||
    merged.xenoSyncRate !== undefined;
  merged.minConfidence = minConfidence;
  if (
    merged.baseAtk !== undefined &&
    merged.atkPercent !== undefined &&
    merged.finalAtk !== undefined
  ) {
    merged.computedTotalAtk = computeTotalAtkFromParts(
      merged.baseAtk,
      merged.atkPercent,
      merged.finalAtk,
    );
  }
  return merged;
}

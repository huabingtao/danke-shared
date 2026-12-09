import { CORE_DIGIT_TEMPLATES } from '../../cores/coreDigitTemplates';
import { matchGameDigit, normalizeMask } from '../../tidemyst/recognition/glyph';
import type { Pixels } from '../../tidemyst/recognition/pixels';

export type DetailedStatsPageKind = 'page1' | 'page2';

export interface DetailedStatsRecognitionResult {
  page: DetailedStatsPageKind;
  minConfidence: number;
  baseAtk?: number;
  atkPercent?: number;
  finalAtk?: number;
  critRate?: number;
  critDamage?: number;
  skillDamage?: number;
  poisoned?: number;
  weakened?: number;
  chilled?: number;
  laceration?: number;
  divineFire?: number;
  petAtk?: number;
  xenoSyncRate?: number;
}

export interface MergedDetailedStatsResult {
  hasPage1: boolean;
  hasPage2: boolean;
  minConfidence: number;
  baseAtk?: number;
  atkPercent?: number;
  finalAtk?: number;
  computedTotalAtk?: number;
  critRate?: number;
  critDamage?: number;
  skillDamage?: number;
  poisoned?: number;
  weakened?: number;
  chilled?: number;
  laceration?: number;
  divineFire?: number;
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

  if (rawSegs.length < 5) {
    throw new Error('未识别到「详细属性 → 特工属性」行列表，请确认截图完整');
  }

  const medianH = median(rawSegs.map(([s, e]) => e - s + 1));
  const filtered = rawSegs.filter(([s, e]) => {
    const h = e - s + 1;
    return h >= medianH * 0.65 && h <= medianH * 1.35;
  });

  if (filtered.length < 5) {
    throw new Error('未识别到「详细属性 → 特工属性」行列表，请确认截图完整');
  }

  return filtered;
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

/**
 * 纯本地像素识别游戏内「详细属性 → 特工属性」上下两页截图。
 * 自动区分上半页（基础攻击/攻击加成/最终攻击/双暴/技伤）与下半页（异常增伤/宠物攻击/异宠同步率）。
 */
export function recognizeDetailedStatsFromPixels(
  pixels: Pixels,
): DetailedStatsRecognitionResult {
  const { modalLeft, modalRight, headerBottom } = detectModalHeader(pixels);
  const modalWidth = modalRight - modalLeft + 1;
  const rows = detectStatRows(pixels, modalLeft, modalRight, headerBottom);
  const medianRowH = median(rows.map(([s, e]) => e - s + 1));

  // 查找是否存在「宠物属性」小标题造成的组间大间隙（图 2 特征）
  let splitIdx = -1;
  let maxGap = 0;
  for (let i = 0; i < rows.length - 1; i++) {
    const gap = rows[i + 1][0] - rows[i][1];
    if (gap > maxGap) {
      maxGap = gap;
      splitIdx = i;
    }
  }

  const hasPetSectionSplit =
    splitIdx >= 3 &&
    rows.length - 1 - splitIdx >= 2 &&
    maxGap >= medianRowH * 1.15;

  if (hasPetSectionSplit) {
    const parsed = rows.map(([top, bottom]) =>
      recognizeGreenRowValue(pixels, modalLeft, modalRight, top, bottom),
    );
    const petAtkRow = parsed[splitIdx + 1];
    const xenoSyncRow = parsed[splitIdx + 2];
    const moveCapRow = parsed[splitIdx];
    const moveRow = parsed[splitIdx - 1];

    if (petAtkRow.isPercent || !xenoSyncRow.isPercent || moveCapRow.isPercent || moveRow.isPercent) {
      throw new Error('下半页属性结构校验失败，请上传完整的「详细属性 → 特工属性」下拉截图');
    }

    const result: DetailedStatsRecognitionResult = {
      page: 'page2',
      minConfidence: Math.min(...parsed.map((r) => r.minConfidence)),
      petAtk: Math.round(petAtkRow.value),
      xenoSyncRate: xenoSyncRow.value,
    };

    const debuffOrder: Array<'divineFire' | 'laceration' | 'chilled' | 'weakened' | 'poisoned'> = [
      'divineFire',
      'laceration',
      'chilled',
      'weakened',
      'poisoned',
    ];
    for (let k = 0; k < debuffOrder.length; k++) {
      const rowIdx = splitIdx - 2 - k;
      if (rowIdx < 0) break;
      const rowVal = parsed[rowIdx];
      if (!rowVal.isPercent) continue;
      result[debuffOrder[k]] = rowVal.value;
    }

    return result;
  }

  // 图 1（上半页）：顶部有「特工属性」大标题间隙，且至少包含前 9 行
  const topGap = rows[0][0] - headerBottom;
  if (topGap < modalWidth * 0.14 || rows.length < 7) {
    throw new Error('未识别到「特工属性」上半页或下半页特征，请上传完整的详细属性截图');
  }

  const page1Rows = rows.slice(0, Math.min(9, rows.length));
  const parsed = page1Rows.map(([top, bottom]) =>
    recognizeGreenRowValue(pixels, modalLeft, modalRight, top, bottom),
  );

  // 交叉校验前 7 行百分号签名：[基础攻击F, 基础生命F, 攻击加成T, 生命加成T, 最终攻击F, 最终生命F, 暴击率T]
  const expectedPctPrefix = [false, false, true, true, false, false, true];
  for (let i = 0; i < expectedPctPrefix.length; i++) {
    if (parsed[i].isPercent !== expectedPctPrefix[i]) {
      throw new Error('请上传「详细属性 → 特工属性」页面截图，勿上传其他页签');
    }
  }

  const result: DetailedStatsRecognitionResult = {
    page: 'page1',
    minConfidence: Math.min(...parsed.map((r) => r.minConfidence)),
    baseAtk: Math.round(parsed[0].value),
    atkPercent: parsed[2].value,
    finalAtk: Math.round(parsed[4].value),
    critRate: parsed[6].value,
  };

  if (parsed[7]?.isPercent) {
    result.critDamage = parsed[7].value;
  }
  if (parsed[8]?.isPercent) {
    result.skillDamage = parsed[8].value;
  }

  return result;
}

/**
 * 合并 1 张或 2 张「详细属性」识图结果（无视上传顺序），并计算总攻击力。
 */
export function mergeDetailedStatsResults(
  results: readonly DetailedStatsRecognitionResult[],
): MergedDetailedStatsResult {
  let hasPage1 = false;
  let hasPage2 = false;
  let minConfidence = 1;
  const merged: MergedDetailedStatsResult = {
    hasPage1: false,
    hasPage2: false,
    minConfidence: 1,
  };

  for (const r of results) {
    minConfidence = Math.min(minConfidence, r.minConfidence);
    if (r.page === 'page1') {
      hasPage1 = true;
      if (r.baseAtk !== undefined) merged.baseAtk = r.baseAtk;
      if (r.atkPercent !== undefined) merged.atkPercent = r.atkPercent;
      if (r.finalAtk !== undefined) merged.finalAtk = r.finalAtk;
      if (r.critRate !== undefined) merged.critRate = r.critRate;
      if (r.critDamage !== undefined) merged.critDamage = r.critDamage;
      if (r.skillDamage !== undefined) merged.skillDamage = r.skillDamage;
    } else if (r.page === 'page2') {
      hasPage2 = true;
      if (r.poisoned !== undefined) merged.poisoned = r.poisoned;
      if (r.weakened !== undefined) merged.weakened = r.weakened;
      if (r.chilled !== undefined) merged.chilled = r.chilled;
      if (r.laceration !== undefined) merged.laceration = r.laceration;
      if (r.divineFire !== undefined) merged.divineFire = r.divineFire;
      if (r.petAtk !== undefined) merged.petAtk = r.petAtk;
      if (r.xenoSyncRate !== undefined) merged.xenoSyncRate = r.xenoSyncRate;
    }
  }

  merged.hasPage1 = hasPage1;
  merged.hasPage2 = hasPage2;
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

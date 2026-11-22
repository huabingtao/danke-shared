import { matchGameDigit, normalizeMask } from "../tidemyst/recognition/glyph";
import type { Pixels } from "../tidemyst/recognition/pixels";
import { CORE_DIGIT_TEMPLATES } from "./coreDigitTemplates";

export const CORE_IDS = [
  "refine_core",
  "pet_core",
  "mount_core",
  "relic_core",
  "resonance_chip",
  "agent_core",
] as const;

export type CoreId = (typeof CORE_IDS)[number];

export interface CoreRowCounts {
  total: number;
  available: number;
}

export interface CoreInventoryRecognitionResult {
  inventory: Record<CoreId, CoreRowCounts>;
  minConfidence: number;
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
    r > 165 &&
    g > 165 &&
    b > 165 &&
    Math.abs(r - b) < 45
  );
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
    throw new Error("未识别到「详细属性 → 核心存量」弹窗，请上传完整游戏截图");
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
    throw new Error("未识别到「详细属性 → 核心存量」弹窗，请上传完整游戏截图");
  }

  return { modalLeft, modalRight, headerBottom: bestEnd };
}

function detectCoreRows(
  pixels: Pixels,
  modalLeft: number,
  modalRight: number,
  headerBottom: number,
): Array<[number, number]> {
  const modalWidth = modalRight - modalLeft + 1;
  const stripStart = Math.floor(modalLeft + modalWidth * 0.45);
  const stripEnd = Math.floor(modalLeft + modalWidth * 0.65);
  const stripLen = Math.max(1, stripEnd - stripStart + 1);
  const scanTop = headerBottom + 4;
  const scanBottom = Math.min(
    pixels.height - 1,
    headerBottom + Math.floor(modalWidth * 1.45),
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
    if (avgLum < 108) {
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

  if (rawSegs.length < 6) {
    throw new Error("未识别到 6 项核心存量列表，请上传「核心存量」页面截图");
  }

  if (rawSegs.length > 6) {
    const heights = rawSegs.map(([s, e]) => e - s + 1).sort((a, b) => a - b);
    const medianH = heights[Math.floor(heights.length / 2)];
    const filtered = rawSegs.filter(([s, e]) => {
      const h = e - s + 1;
      return h >= medianH * 0.65 && h <= medianH * 1.35;
    });
    if (filtered.length >= 6) {
      return filtered.slice(0, 6);
    }
  }

  return rawSegs.slice(0, 6);
}

function extractSpans(patch: BinaryPatch): Span[] {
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
      spans.push(measureSpan(patch, startX, x - 1));
      startX = -1;
    }
  }
  if (startX >= 0) {
    spans.push(measureSpan(patch, startX, patch.width - 1));
  }

  return spans.filter((s) => s.maxY - s.minY + 1 >= 5 && s.pixelCount >= 4);
}

function measureSpan(
  patch: BinaryPatch,
  startX: number,
  endX: number,
): Span {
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

function isSlashSpan(patch: BinaryPatch, span: Span): boolean {
  const spanW = span.endX - span.startX + 1;
  const spanH = span.maxY - span.minY + 1;
  if (spanH <= 0 || spanW > spanH * 0.72) return false;

  const topEnd = span.minY + Math.max(1, Math.floor(spanH * 0.35));
  const botStart = span.maxY - Math.max(1, Math.floor(spanH * 0.35)) + 1;

  let topSum = 0;
  let topCnt = 0;
  let botSum = 0;
  let botCnt = 0;

  for (let y = span.minY; y <= span.maxY; y++) {
    for (let x = span.startX; x <= span.endX; x++) {
      if (!patch.data[y * patch.width + x]) continue;
      const relX = spanW > 1 ? (x - span.startX) / (spanW - 1) : 0.5;
      if (y < topEnd) {
        topSum += relX;
        topCnt++;
      } else if (y >= botStart) {
        botSum += relX;
        botCnt++;
      }
    }
  }

  if (topCnt === 0 || botCnt === 0) return false;
  return topSum / topCnt > 0.58 && botSum / botCnt < 0.42;
}

function recognizeDigits(
  patch: BinaryPatch,
  spans: Span[],
): { value: number; minConfidence: number } {
  if (spans.length === 0) {
    throw new Error("未能识别核心数量数字，请确认截图清晰且未被遮挡");
  }

  let text = "";
  let minConfidence = 1;

  for (const span of spans) {
    const sw = span.endX - span.startX + 1;
    const sh = span.maxY - span.minY + 1;
    const sub: number[] = [];
    for (let y = span.minY; y <= span.maxY; y++) {
      for (let x = span.startX; x <= span.endX; x++) {
        sub.push(patch.data[y * patch.width + x]);
      }
    }
    const normalized = normalizeMask(sub, sw, sh);
    const match = matchGameDigit(normalized, CORE_DIGIT_TEMPLATES);
    if (match.score < 0.35) {
      throw new Error("核心数量数字识别置信度过低，请传入清晰的核心存量截图");
    }
    minConfidence = Math.min(minConfidence, match.score);
    text += String(match.digit);
  }

  const parsed = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error("核心数量解析异常，请重试");
  }
  return { value: parsed, minConfidence };
}

function recognizeRow(
  pixels: Pixels,
  modalLeft: number,
  modalRight: number,
  rowTop: number,
  rowBottom: number,
): { counts: CoreRowCounts; minConfidence: number } {
  const modalWidth = modalRight - modalLeft + 1;
  const x0 = Math.floor(modalLeft + modalWidth * 0.6);
  const x1 = Math.min(
    pixels.width - 1,
    Math.floor(modalRight - modalWidth * 0.03),
  );
  const patchW = Math.max(1, x1 - x0 + 1);
  const patchH = Math.max(1, rowBottom - rowTop + 1);

  const whiteData = new Array<number>(patchW * patchH).fill(0);
  const greenData = new Array<number>(patchW * patchH).fill(0);

  for (let y = 0; y < patchH; y++) {
    for (let x = 0; x < patchW; x++) {
      const [r, g, b] = getRgb(pixels, x0 + x, rowTop + y);
      const offset = y * patchW + x;
      if (isGreenDigitPixel(r, g, b)) {
        greenData[offset] = 1;
      } else if (isWhiteDigitPixel(r, g, b)) {
        whiteData[offset] = 1;
      }
    }
  }

  const whitePatch: BinaryPatch = { width: patchW, height: patchH, data: whiteData };
  const greenPatch: BinaryPatch = { width: patchW, height: patchH, data: greenData };

  const greenSpans = extractSpans(greenPatch);
  const greenMinX = greenSpans.length > 0 ? greenSpans[0].startX : patchW;

  let whiteSpans = extractSpans(whitePatch).filter((s) => s.endX < greenMinX);
  if (
    whiteSpans.length >= 2 &&
    isSlashSpan(whitePatch, whiteSpans[whiteSpans.length - 1])
  ) {
    whiteSpans = whiteSpans.slice(0, -1);
  }

  const totalRes = recognizeDigits(whitePatch, whiteSpans);
  const availRes = recognizeDigits(greenPatch, greenSpans);

  return {
    counts: { total: totalRes.value, available: availRes.value },
    minConfidence: Math.min(totalRes.minConfidence, availRes.minConfidence),
  };
}

/**
 * Pure pixel-based recognition for the in-game "详细属性 → 核心存量" modal.
 */
export function recognizeCoreInventoryFromPixels(
  pixels: Pixels,
): CoreInventoryRecognitionResult {
  const { modalLeft, modalRight, headerBottom } = detectModalHeader(pixels);
  const rows = detectCoreRows(pixels, modalLeft, modalRight, headerBottom);

  const inventory = {} as Record<CoreId, CoreRowCounts>;
  let minConfidence = 1;

  for (let i = 0; i < CORE_IDS.length; i++) {
    const [rowTop, rowBottom] = rows[i];
    const res = recognizeRow(pixels, modalLeft, modalRight, rowTop, rowBottom);
    inventory[CORE_IDS[i]] = res.counts;
    minConfidence = Math.min(minConfidence, res.minConfidence);
  }

  return { inventory, minConfidence };
}

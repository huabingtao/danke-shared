import { CORE_DIGIT_TEMPLATES } from "../cores/coreDigitTemplates";
import { matchGameDigit, normalizeMask } from "../tidemyst/recognition/glyph";
import type { Pixels } from "../tidemyst/recognition/pixels";
import {
  ICHIBAN_BOXES,
  ICHIBAN_TEMPLATES,
  getIchibanBoxById,
} from "./catalog";
import { clampTierCount } from "./calculator";
import {
  ICHIBAN_TIER_KEYS,
  type IchibanRecognitionResult,
  type IchibanTemplateKey,
  type IchibanTierKey,
  type IchibanTierRecognition,
} from "./types";

interface Rect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

interface Span {
  startX: number;
  endX: number;
  minY: number;
  maxY: number;
  pixelCount: number;
}

const TIER_ROIS: Record<IchibanTierKey, [number, number, number, number]> = {
  A: [0.06, 0.34, 0.425, 0.505],
  B: [0.41, 0.67, 0.322, 0.372],
  C: [0.71, 0.97, 0.322, 0.372],
  D: [0.41, 0.67, 0.626, 0.672],
  E: [0.71, 0.97, 0.626, 0.672],
  F: [0.41, 0.67, 0.928, 0.98],
  G: [0.71, 0.97, 0.928, 0.98],
};

function getRgb(pixels: Pixels, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(pixels.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(pixels.height - 1, Math.round(y)));
  const idx = (cy * pixels.width + cx) * 4;
  return [pixels.data[idx], pixels.data[idx + 1], pixels.data[idx + 2]];
}

function isBlueFramePixel(r: number, g: number, b: number): boolean {
  return b > 170 && b - r > 70 && g > 80;
}

function isDarkInnerPixel(r: number, g: number, b: number): boolean {
  return (
    r >= 18 &&
    r <= 68 &&
    g >= 20 &&
    g <= 72 &&
    b >= 26 &&
    b <= 88 &&
    b - r >= -6 &&
    b - r <= 32
  );
}

function isNeutral(r: number, g: number, b: number): boolean {
  return Math.abs(r - g) < 24 && Math.abs(g - b) < 24 && Math.abs(r - b) < 28;
}

function isOrangeDigit(r: number, g: number, b: number): boolean {
  return r > 195 && g > 75 && g < 165 && b < 75;
}

function detectDarkInnerRect(pixels: Pixels): Rect {
  const { width: w, height: h } = pixels;
  const bandY0 = Math.floor(h * 0.4);
  const bandY1 = Math.floor(h * 0.75);

  // 1. Find blue frame horizontal span
  let bx0 = w;
  let bx1 = -1;
  const colBlue = new Int32Array(w);
  for (let y = bandY0; y < bandY1; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isBlueFramePixel(r, g, b)) colBlue[x]++;
    }
  }
  const minBlueCol = Math.max(8, Math.floor((bandY1 - bandY0) * 0.12));
  for (let x = 0; x < w; x++) {
    if (colBlue[x] >= minBlueCol) {
      if (x < bx0) bx0 = x;
      if (x > bx1) bx1 = x;
    }
  }

  if (bx1 - bx0 < w * 0.55) {
    throw new Error("未识别到一番赏奖池界面，请上传游戏内一番赏完整截图");
  }

  // 2. Scan dark inner container inside [bx0, bx1]
  const scanY0 = Math.floor(h * 0.18);
  const scanY1 = Math.floor(h * 0.92);
  const colDark = new Int32Array(w);
  for (let y = scanY0; y < scanY1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isDarkInnerPixel(r, g, b)) colDark[x]++;
    }
  }
  const minDarkCol = Math.max(20, Math.floor((scanY1 - scanY0) * 0.08));
  let ix0 = -1;
  let ix1 = -1;
  for (let x = bx0; x <= bx1; x++) {
    if (colDark[x] >= minDarkCol) {
      if (ix0 < 0) ix0 = x;
      ix1 = x;
    }
  }

  if (ix0 < 0 || ix1 - ix0 < w * 0.5) {
    throw new Error("未识别到一番赏奖池界面，请上传游戏内一番赏完整截图");
  }

  // Find longest vertical band of rows with dark pixels near the left/right edges
  const iw = ix1 - ix0 + 1;
  const edgeW = Math.max(4, Math.floor(iw * 0.035));
  const rowHasEdge = new Uint8Array(h);
  for (let y = scanY0; y < scanY1; y++) {
    let leftHits = 0;
    let rightHits = 0;
    for (let dx = 0; dx < edgeW; dx++) {
      const [lr, lg, lb] = getRgb(pixels, ix0 + dx, y);
      if (isDarkInnerPixel(lr, lg, lb)) leftHits++;
      const [rr, rg, rb] = getRgb(pixels, ix1 - dx, y);
      if (isDarkInnerPixel(rr, rg, rb)) rightHits++;
    }
    if (leftHits >= 2 && rightHits >= 2) {
      rowHasEdge[y] = 1;
    }
  }

  // Allow tiny gaps (e.g., decorative borders) up to 4% of width
  const maxGap = Math.max(8, Math.floor(iw * 0.04));
  let bestY0 = -1;
  let bestY1 = -1;
  let curY0 = -1;
  let gap = 0;
  let lastHit = -1;
  for (let y = scanY0; y < scanY1; y++) {
    if (rowHasEdge[y]) {
      if (curY0 < 0) curY0 = y;
      lastHit = y;
      gap = 0;
    } else if (curY0 >= 0) {
      gap++;
      if (gap > maxGap) {
        if (lastHit - curY0 > bestY1 - bestY0) {
          bestY0 = curY0;
          bestY1 = lastHit;
        }
        curY0 = -1;
        gap = 0;
      }
    }
  }
  if (curY0 >= 0 && lastHit - curY0 > bestY1 - bestY0) {
    bestY0 = curY0;
    bestY1 = lastHit;
  }

  const ih = bestY1 - bestY0 + 1;
  const ratio = ih / iw;
  if (bestY0 < 0 || iw < w * 0.5 || ratio < 1.02 || ratio > 1.28) {
    throw new Error("未识别到一番赏奖池界面，请上传游戏内一番赏完整截图");
  }

  return { x0: ix0, x1: ix1, y0: bestY0, y1: bestY1 };
}

function relToRect(inner: Rect, r: [number, number, number, number]): Rect {
  const iw = inner.x1 - inner.x0;
  const ih = inner.y1 - inner.y0;
  return {
    x0: Math.round(inner.x0 + iw * r[0]),
    x1: Math.round(inner.x0 + iw * r[1]),
    y0: Math.round(inner.y0 + ih * r[2]),
    y1: Math.round(inner.y0 + ih * r[3]),
  };
}

function extractSpans(
  bin: Uint8Array,
  bw: number,
  bh: number,
  minPixels: number,
): Span[] {
  const spans: Span[] = [];
  let inSpan = false;
  let startX = 0;
  for (let x = 0; x < bw; x++) {
    let any = false;
    for (let y = 0; y < bh; y++) {
      if (bin[y * bw + x]) {
        any = true;
        break;
      }
    }
    if (any && !inSpan) {
      inSpan = true;
      startX = x;
    } else if (!any && inSpan) {
      inSpan = false;
      spans.push(buildSpan(bin, bw, bh, startX, x - 1));
    }
  }
  if (inSpan) {
    spans.push(buildSpan(bin, bw, bh, startX, bw - 1));
  }
  return spans.filter((s) => s.pixelCount >= minPixels && s.maxY - s.minY + 1 >= Math.max(4, Math.floor(bh * 0.28)));
}

function buildSpan(
  bin: Uint8Array,
  bw: number,
  bh: number,
  startX: number,
  endX: number,
): Span {
  let minY = bh;
  let maxY = -1;
  let pixelCount = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = startX; x <= endX; x++) {
      if (bin[y * bw + x]) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        pixelCount++;
      }
    }
  }
  return { startX, endX, minY, maxY, pixelCount };
}

function cropSpanToBinary(
  bin: Uint8Array,
  bw: number,
  span: Span,
): { width: number; height: number; data: number[] } {
  const w = span.endX - span.startX + 1;
  const h = span.maxY - span.minY + 1;
  const data = new Array<number>(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      data[y * w + x] = bin[(span.minY + y) * bw + (span.startX + x)];
    }
  }
  return { width: w, height: h, data };
}

function isSlashSpan(bin: Uint8Array, bw: number, span: Span): boolean {
  const w = span.endX - span.startX + 1;
  const h = span.maxY - span.minY + 1;
  if (h < 5 || w < 2) return false;
  const density = span.pixelCount / (w * h);
  // Diagonal slash has sparse bounding box and top-right / bottom-left mass
  let tr = 0;
  let bl = 0;
  let tl = 0;
  let br = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!bin[(span.minY + y) * bw + (span.startX + x)]) continue;
      if (y < h / 2) {
        if (x >= w / 2) tr++;
        else tl++;
      } else {
        if (x < w / 2) bl++;
        else br++;
      }
    }
  }
  const diagPos = tr + bl;
  const diagNeg = tl + br;
  return density < 0.56 && diagPos > diagNeg * 1.4 && w / h >= 0.25 && w / h <= 0.9;
}

function matchSpanDigits(
  bin: Uint8Array,
  bw: number,
  spans: Span[],
): { value: number | null; minConf: number } {
  if (spans.length === 0) return { value: null, minConf: 0 };
  let str = "";
  let minConf = 1;
  for (const span of spans) {
    const patch = cropSpanToBinary(bin, bw, span);
    const mask = normalizeMask(patch.data, patch.width, patch.height);
    const res = matchGameDigit(mask, CORE_DIGIT_TEMPLATES);
    if (res.score < 0.4) return { value: null, minConf: res.score };
    str += String(res.digit);
    minConf = Math.min(minConf, res.score);
  }
  const num = Number.parseInt(str, 10);
  return { value: Number.isFinite(num) ? num : null, minConf };
}

function readFractionRoi(
  pixels: Pixels,
  roi: Rect,
  tier: IchibanTierKey,
): IchibanTierRecognition {
  const x0 = Math.max(0, roi.x0);
  const y0 = Math.max(0, roi.y0);
  const x1 = Math.min(pixels.width - 1, roi.x1);
  const y1 = Math.min(pixels.height - 1, roi.y1);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;

  if (bw < 10 || bh < 6) {
    return { tier, remain: null, total: null, dimmed: false, confidence: 0 };
  }

  let maxNeutral = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isNeutral(r, g, b)) {
        const lum = Math.max(r, g, b);
        if (lum > maxNeutral) maxNeutral = lum;
      }
    }
  }

  const dimmed = maxNeutral < 190;
  const threshold = dimmed ? Math.max(70, Math.round(maxNeutral * 0.72)) : 195;

  const bin = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const [r, g, b] = getRgb(pixels, x0 + x, y0 + y);
      if (isNeutral(r, g, b) && r >= threshold && g >= threshold && b >= threshold) {
        bin[y * bw + x] = 1;
      }
    }
  }

  // Remove isolated single-row noise outside the main text horizontal band
  const rowCounts = new Int32Array(bh);
  let peakRowCount = 0;
  for (let y = 0; y < bh; y++) {
    let c = 0;
    for (let x = 0; x < bw; x++) c += bin[y * bw + x];
    rowCounts[y] = c;
    if (c > peakRowCount) peakRowCount = c;
  }
  if (peakRowCount === 0) {
    return { tier, remain: dimmed ? 0 : null, total: null, dimmed, confidence: dimmed ? 0.85 : 0 };
  }

  // Keep only the vertical cluster around the text row; drop bright horizontal card borders
  const maxBorderRow = Math.floor(bw * 0.42);
  for (let y = 0; y < bh; y++) {
    if (rowCounts[y] > maxBorderRow && (y < bh * 0.25 || y > bh * 0.75)) {
      rowCounts[y] = 0;
      for (let x = 0; x < bw; x++) bin[y * bw + x] = 0;
    }
  }
  peakRowCount = 0;
  for (let y = 0; y < bh; y++) {
    if (rowCounts[y] > peakRowCount) peakRowCount = rowCounts[y];
  }
  if (peakRowCount === 0) {
    return { tier, remain: dimmed ? 0 : null, total: null, dimmed, confidence: dimmed ? 0.85 : 0 };
  }
  const minRow = Math.max(1, Math.floor(bh * 0.08));
  let textCenterY = 0;
  for (let y = 0; y < bh; y++) {
    if (rowCounts[y] === peakRowCount) {
      textCenterY = y;
      break;
    }
  }
  let ty0 = textCenterY;
  let ty1 = textCenterY;
  while (ty0 > 0 && rowCounts[ty0 - 1] >= minRow) ty0--;
  while (ty1 < bh - 1 && rowCounts[ty1 + 1] >= minRow) ty1++;
  for (let y = 0; y < bh; y++) {
    if (y < ty0 - 2 || y > ty1 + 2) {
      for (let x = 0; x < bw; x++) bin[y * bw + x] = 0;
    }
  }

  const minPixels = Math.max(4, Math.floor(bw * bh * 0.002));
  const spans = extractSpans(bin, bw, bh, minPixels);

  if (spans.length < 3) {
    return {
      tier,
      remain: dimmed ? 0 : null,
      total: null,
      dimmed,
      confidence: dimmed ? 0.8 : 0,
    };
  }

  // Locate slash span among interior spans
  let slashIdx = -1;
  let bestSlashScore = -1;
  for (let i = 1; i < spans.length - 1; i++) {
    if (!isSlashSpan(bin, bw, spans[i])) continue;
    const sw = spans[i].endX - spans[i].startX + 1;
    const sh = spans[i].maxY - spans[i].minY + 1;
    const score = 1 - spans[i].pixelCount / (sw * sh);
    if (score > bestSlashScore) {
      bestSlashScore = score;
      slashIdx = i;
    }
  }

  // Fallback: pick narrowest sparse middle span if still unfound
  if (slashIdx < 0 && spans.length >= 3) {
    const mid = Math.floor(spans.length / 2);
    const candidates = [mid];
    if (mid - 1 >= 1) candidates.push(mid - 1);
    if (mid + 1 <= spans.length - 2) candidates.push(mid + 1);
    let bestDens = 1;
    for (const idx of candidates) {
      const s = spans[idx];
      const sw = s.endX - s.startX + 1;
      const sh = s.maxY - s.minY + 1;
      const d = s.pixelCount / (sw * sh);
      if (d < bestDens && d < 0.65) {
        bestDens = d;
        slashIdx = idx;
      }
    }
  }

  if (slashIdx < 0) {
    return {
      tier,
      remain: dimmed ? 0 : null,
      total: null,
      dimmed,
      confidence: dimmed ? 0.78 : 0,
    };
  }

  const left = matchSpanDigits(bin, bw, spans.slice(0, slashIdx));
  const right = matchSpanDigits(bin, bw, spans.slice(slashIdx + 1));

  if (dimmed) {
    return {
      tier,
      remain: 0,
      total: right.value,
      dimmed: true,
      confidence: right.value !== null ? Math.max(0.78, right.minConf) : 0.8,
    };
  }

  const minConf =
    left.value !== null && right.value !== null
      ? Math.min(left.minConf, right.minConf)
      : 0;
  return {
    tier,
    remain: left.value,
    total: right.value,
    dimmed: false,
    confidence: minConf,
  };
}

function readTicketCost(pixels: Pixels, inner: Rect): 2 | 3 | null {
  const roi = relToRect(inner, [0.85, 1.02, -0.095, -0.025]);
  const x0 = Math.max(0, roi.x0);
  const y0 = Math.max(0, roi.y0);
  const x1 = Math.min(pixels.width - 1, roi.x1);
  const y1 = Math.min(pixels.height - 1, roi.y1);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (bw < 8 || bh < 6) return null;

  const bin = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const [r, g, b] = getRgb(pixels, x0 + x, y0 + y);
      if (isNeutral(r, g, b) && r >= 200 && g >= 200 && b >= 200) {
        bin[y * bw + x] = 1;
      }
    }
  }

  const spans = extractSpans(bin, bw, bh, 5);
  if (spans.length === 0) return null;
  const last = spans[spans.length - 1];
  const patch = cropSpanToBinary(bin, bw, last);
  const mask = normalizeMask(patch.data, patch.width, patch.height);
  const res = matchGameDigit(mask, CORE_DIGIT_TEMPLATES);
  if (res.score >= 0.48 && (res.digit === 2 || res.digit === 3)) {
    return res.digit;
  }
  return null;
}

function readTopTotalRemaining(
  pixels: Pixels,
  inner: Rect,
): { topRemaining: number | null; topTotal: number | null } {
  const roi = relToRect(inner, [0.54, 0.74, 0.004, 0.045]);
  const x0 = Math.max(0, roi.x0);
  const y0 = Math.max(0, roi.y0);
  const x1 = Math.min(pixels.width - 1, roi.x1);
  const y1 = Math.min(pixels.height - 1, roi.y1);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (bw < 12 || bh < 6) return { topRemaining: null, topTotal: null };

  const orangeBin = new Uint8Array(bw * bh);
  const whiteBin = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const [r, g, b] = getRgb(pixels, x0 + x, y0 + y);
      if (isOrangeDigit(r, g, b)) orangeBin[y * bw + x] = 1;
      else if (isNeutral(r, g, b) && r >= 200 && g >= 200 && b >= 200) whiteBin[y * bw + x] = 1;
    }
  }

  const orangeSpans = extractSpans(orangeBin, bw, bh, 4);
  const whiteSpans = extractSpans(whiteBin, bw, bh, 4);

  const left = matchSpanDigits(orangeBin, bw, orangeSpans);
  let totalSpans = whiteSpans;
  if (totalSpans.length >= 2 && isSlashSpan(whiteBin, bw, totalSpans[0])) {
    totalSpans = totalSpans.slice(1);
  }
  const right = matchSpanDigits(whiteBin, bw, totalSpans);

  return {
    topRemaining: left.value,
    topTotal: right.value,
  };
}

function detectTemplateKey(
  ticketCost: 2 | 3 | null,
  topTotal: number | null,
  tiers: Record<IchibanTierKey, IchibanTierRecognition>,
): IchibanTemplateKey {
  let bestKey: IchibanTemplateKey = "3p_160_core";
  let bestScore = -1;

  for (const tpl of ICHIBAN_TEMPLATES) {
    let score = 0;
    if (ticketCost !== null) {
      score += tpl.ticketCost === ticketCost ? 5 : -4;
    }
    if (topTotal !== null) {
      score += tpl.totalDraws === topTotal ? 4 : -2;
    }
    for (const key of ICHIBAN_TIER_KEYS) {
      const denom = tiers[key].total;
      if (denom !== null && denom === tpl.maxStocks[key]) {
        score += 3;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestKey = tpl.key;
    }
  }
  return bestKey;
}

function pickBoxIdForTemplate(
  pixels: Pixels,
  inner: Rect,
  templateKey: IchibanTemplateKey,
): string {
  if (templateKey === "3p_160_core") {
    // Sample final prize frame color: red/crimson = 206 (幽焰逐影), gold/yellow = 205 (神炼核心)
    const roi = relToRect(inner, [0.08, 0.32, 0.60, 0.85]);
    let redCount = 0;
    let goldCount = 0;
    for (let y = roi.y0; y <= roi.y1; y += 2) {
      for (let x = roi.x0; x <= roi.x1; x += 2) {
        const [r, g, b] = getRgb(pixels, x, y);
        if (r > 200 && g < 95 && b < 95) redCount++;
        else if (r > 210 && g > 175 && b < 90) goldCount++;
      }
    }
    return goldCount > redCount * 1.4 ? "205" : "206";
  }

  const featuredByTemplate: Record<IchibanTemplateKey, string> = {
    "3p_160_core": "206",
    "3p_160_dual": "207",
    "2p_240_core": "208",
    "2p_120_epic": "216",
    "3p_80_epic": "217",
    "2p_80_suit": "212",
  };
  const candidateId = featuredByTemplate[templateKey];
  return ICHIBAN_BOXES.some((b) => b.id === candidateId)
    ? candidateId
    : ICHIBAN_BOXES.find((b) => b.templateKey === templateKey)?.id ?? "206";
}

export function recognizeIchibanFromPixels(
  pixels: Pixels,
): IchibanRecognitionResult {
  const inner = detectDarkInnerRect(pixels);

  const tiers = {} as Record<IchibanTierKey, IchibanTierRecognition>;
  for (const key of ICHIBAN_TIER_KEYS) {
    tiers[key] = readFractionRoi(pixels, relToRect(inner, TIER_ROIS[key]), key);
  }

  const detectedTicket = readTicketCost(pixels, inner);
  const { topRemaining, topTotal } = readTopTotalRemaining(pixels, inner);
  const templateKey = detectTemplateKey(detectedTicket, topTotal, tiers);
  const boxId = pickBoxIdForTemplate(pixels, inner, templateKey);
  const box = getIchibanBoxById(boxId);

  const counts = {} as Record<IchibanTierKey, number>;
  const changedTiers: IchibanTierKey[] = [];
  const lowConfidenceTiers: IchibanTierKey[] = [];
  let minConfidence = 1;

  for (const key of ICHIBAN_TIER_KEYS) {
    const rec = tiers[key];
    const max = box.tiers[key].maxStock;
    const rawVal = rec.dimmed ? 0 : rec.remain;
    if (rawVal === null) {
      counts[key] = max;
      lowConfidenceTiers.push(key);
      minConfidence = 0;
    } else {
      counts[key] = clampTierCount(box, key, rawVal);
      if (rec.confidence < 0.65) lowConfidenceTiers.push(key);
      minConfidence = Math.min(minConfidence, rec.confidence);
    }
    if (counts[key] < max || lowConfidenceTiers.includes(key)) {
      changedTiers.push(key);
    }
  }

  const sumRemain = ICHIBAN_TIER_KEYS.reduce((acc, k) => acc + counts[k], 0);
  const warnings: string[] = [];
  if (topRemaining !== null && Math.abs(sumRemain - topRemaining) > 0) {
    warnings.push(`识别总余量(${sumRemain})与顶部显示(${topRemaining})存在偏差，请核对高亮档位`);
  }
  if (lowConfidenceTiers.length > 0) {
    warnings.push(`以下档位识别置信度较低：${lowConfidenceTiers.join("、")}，请核对`);
  }

  return {
    boxId: box.id,
    templateKey: box.templateKey,
    ticketCost: box.ticketCost,
    counts,
    topRemaining,
    topTotal,
    changedTiers,
    lowConfidenceTiers,
    tiers,
    minConfidence,
    warnings,
  };
}

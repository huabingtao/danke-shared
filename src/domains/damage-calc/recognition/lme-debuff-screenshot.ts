import type { StatKey } from '../constants/stat-keys';
import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  LME_DEBUFF_GLYPH_H,
  LME_DEBUFF_GLYPH_TEMPLATES,
  LME_DEBUFF_GLYPH_W,
  LME_DEBUFF_LABEL_H,
  LME_DEBUFF_LABEL_TEMPLATES,
  LME_DEBUFF_LABEL_W,
} from './lme-debuff-templates';

export interface LmeDebuffRowResult {
  key: string;
  field: StatKey | null;
  labelZh: string;
  rawText: string;
  value: number;
  labelConfidence: number;
  valueConfidence: number;
  confidence: number;
}

export interface LmeDebuffRecognitionResult {
  values: Partial<Record<StatKey, number>>;
  rows: LmeDebuffRowResult[];
  matchedCount: number;
  skippedHeaderRow: boolean;
  minConfidence: number;
}

export interface MergedLmeDebuffResult {
  values: Partial<Record<StatKey, number>>;
  matchedCount: number;
  minConfidence: number;
  pageCount: number;
}

interface DecodedTemplate {
  aspect: number;
  vec: Float32Array;
  norm: number;
}

function decodeHexTemplate(hex: string, aspect: number): DecodedTemplate {
  const vec = new Float32Array(hex.length);
  let sumSq = 0;
  for (let i = 0; i < hex.length; i++) {
    const v = parseInt(hex[i], 16) / 15;
    vec[i] = v;
    sumSq += v * v;
  }
  return { aspect, vec, norm: Math.sqrt(sumSq) || 1 };
}

const DECODED_LABELS = LME_DEBUFF_LABEL_TEMPLATES.map((tpl) => ({
  ...tpl,
  decoded: decodeHexTemplate(tpl.hex, tpl.aspect),
}));

const DECODED_GLYPHS = LME_DEBUFF_GLYPH_TEMPLATES.map((tpl) => ({
  ...tpl,
  decoded: decodeHexTemplate(tpl.hex, tpl.aspect),
}));

function getRgb(pixels: Pixels, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(pixels.width - 1, x));
  const cy = Math.max(0, Math.min(pixels.height - 1, y));
  const idx = (cy * pixels.width + cx) * 4;
  return [pixels.data[idx], pixels.data[idx + 1], pixels.data[idx + 2]];
}

function isYellowBannerPixel(r: number, g: number, b: number): boolean {
  return r > 200 && g > 155 && b < 80;
}

function isGrayPillPixel(r: number, g: number, b: number): boolean {
  return (
    r > 120 &&
    r < 190 &&
    g > 135 &&
    g < 200 &&
    b > 150 &&
    b < 215 &&
    b - r >= 6 &&
    b - r <= 48
  );
}

function isWhiteTextPixel(r: number, g: number, b: number): boolean {
  return r > 210 && g > 210 && b > 210 && Math.abs(r - b) < 28;
}

function isRedValuePixel(r: number, g: number, b: number): boolean {
  return r > 175 && g < 95 && b < 95 && r - g > 105;
}

function isGreenValuePixel(r: number, g: number, b: number): boolean {
  return g > 135 && g - r > 35 && g - b > 35;
}

function resampleMask(
  srcW: number,
  srcH: number,
  srcFn: (x: number, y: number) => number,
  dstW: number,
  dstH: number,
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = (dy * srcH) / dstH;
    const sy1 = ((dy + 1) * srcH) / dstH;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(srcH - 1, Math.ceil(sy1) - 1);
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = (dx * srcW) / dstW;
      const sx1 = ((dx + 1) * srcW) / dstW;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(srcW - 1, Math.ceil(sx1) - 1);
      let sum = 0;
      let wt = 0;
      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = Math.min(sy1, iy + 1) - Math.max(sy0, iy);
        for (let ix = ix0; ix <= ix1; ix++) {
          const wx = Math.min(sx1, ix + 1) - Math.max(sx0, ix);
          const w = wx * wy;
          if (w > 0) {
            sum += srcFn(ix, iy) * w;
            wt += w;
          }
        }
      }
      out[dy * dstW + dx] = wt > 0 ? Math.max(0, Math.min(1, sum / wt)) : 0;
    }
  }
  return out;
}

function cosineSim(vec: Float32Array, tpl: DecodedTemplate, aspect: number, aspectWeight: number): number {
  let dot = 0;
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    dot += vec[i] * tpl.vec[i];
    normSq += vec[i] * vec[i];
  }
  const cos = dot / ((Math.sqrt(normSq) || 1) * tpl.norm);
  const ratio = aspect / (tpl.aspect || 1);
  const aspectPenalty = Math.abs(Math.log(Math.max(0.25, Math.min(4, ratio)))) * aspectWeight;
  return cos - aspectPenalty;
}

function locateModalBounds(pixels: Pixels): {
  modalL: number;
  modalR: number;
  headerBot: number;
  btnTop: number;
} | null {
  const { width: w, height: h } = pixels;
  let headerBot = -1;
  let modalL = w;
  let modalR = 0;
  let headerRows = 0;

  const yStart = Math.floor(h * 0.08);
  const yEnd = Math.floor(h * 0.45);
  for (let y = yStart; y < yEnd; y++) {
    let cnt = 0;
    let lx = w;
    let rx = 0;
    for (let x = 0; x < w; x += 2) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isYellowBannerPixel(r, g, b)) {
        cnt += 2;
        if (x < lx) lx = x;
        if (x > rx) rx = x;
      }
    }
    if (cnt > w * 0.45) {
      headerRows++;
      headerBot = y;
      if (lx < modalL) modalL = lx;
      if (rx > modalR) modalR = rx;
    } else if (headerRows > 10) {
      break;
    }
  }

  if (headerBot < 0 || modalR <= modalL + w * 0.4) return null;

  const mw = modalR - modalL;
  let btnTop = -1;
  const searchTop = headerBot + Math.floor(mw * 0.12);
  const searchBot = Math.floor(h * 0.94);
  for (let y = searchTop; y < searchBot; y++) {
    let cnt = 0;
    const x0 = modalL + Math.floor(mw * 0.25);
    const x1 = modalR - Math.floor(mw * 0.25);
    for (let x = x0; x < x1; x += 2) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isYellowBannerPixel(r, g, b)) cnt += 2;
    }
    if (cnt > mw * 0.18) {
      btnTop = y;
      break;
    }
  }

  if (btnTop < 0) {
    btnTop = Math.floor(h * 0.85);
  }
  return { modalL, modalR, headerBot, btnTop };
}

function segmentPillRows(
  pixels: Pixels,
  modalL: number,
  modalR: number,
  headerBot: number,
  btnTop: number,
): Array<[number, number]> {
  const mw = modalR - modalL;
  const sL = modalL + Math.floor(mw * 0.78);
  const sR = modalL + Math.floor(mw * 0.92);
  const sampleCount = Math.max(1, Math.ceil((sR - sL) / 2));

  const rawRows: Array<[number, number]> = [];
  let inRow = false;
  let rTop = 0;
  for (let y = headerBot + 4; y < btnTop - 4; y++) {
    let grayCnt = 0;
    for (let x = sL; x < sR; x += 2) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isGrayPillPixel(r, g, b)) grayCnt++;
    }
    if (grayCnt / sampleCount > 0.7) {
      if (!inRow) {
        inRow = true;
        rTop = y;
      }
    } else if (inRow) {
      inRow = false;
      if (y - rTop >= 12) rawRows.push([rTop, y - 1]);
    }
  }
  if (inRow && btnTop - 4 - rTop >= 12) {
    rawRows.push([rTop, btnTop - 5]);
  }
  if (rawRows.length === 0) return [];

  const heights = rawRows.map(([y0, y1]) => y1 - y0 + 1).sort((a, b) => a - b);
  const maxH = heights[heights.length - 1];
  const fullH = Math.max(maxH, Math.floor(mw * 0.085));
  const minKeepH = Math.floor(fullH * 0.85);
  return rawRows.filter(([y0, y1]) => y1 - y0 + 1 >= minKeepH);
}

function parseRowValue(
  pixels: Pixels,
  vx0: number,
  vx1: number,
  vy0: number,
  vy1: number,
  isValPixel: (r: number, g: number, b: number) => boolean,
): { rawText: string; value: number | null; confidence: number } {
  const spans: Array<[number, number]> = [];
  let inSpan = false;
  let sx = 0;
  for (let x = vx0; x <= vx1; x++) {
    let col = 0;
    for (let y = vy0; y <= vy1; y++) {
      const [r, g, b] = getRgb(pixels, x, y);
      if (isValPixel(r, g, b)) col++;
    }
    if (col > 0) {
      if (!inSpan) {
        inSpan = true;
        sx = x;
      }
    } else if (inSpan) {
      inSpan = false;
      if (x - sx >= 2) spans.push([sx, x - 1]);
    }
  }
  if (inSpan && vx1 - sx + 1 >= 2) spans.push([sx, vx1]);
  if (spans.length === 0) return { rawText: '', value: null, confidence: 0 };

  let rawText = '';
  let minScore = 1;
  for (const [gx0, gx1] of spans) {
    let gy0 = vy1;
    let gy1 = vy0;
    for (let y = vy0; y <= vy1; y++) {
      for (let x = gx0; x <= gx1; x++) {
        const [r, g, b] = getRgb(pixels, x, y);
        if (isValPixel(r, g, b)) {
          if (y < gy0) gy0 = y;
          if (y > gy1) gy1 = y;
        }
      }
    }
    const gw = gx1 - gx0 + 1;
    const gh = gy1 - gy0 + 1;
    if (gw <= 0 || gh <= 0) continue;
    const aspect = gw / gh;
    const vec = resampleMask(
      gw,
      gh,
      (dx, dy) => (isValPixel(...getRgb(pixels, gx0 + dx, gy0 + dy)) ? 1 : 0),
      LME_DEBUFF_GLYPH_W,
      LME_DEBUFF_GLYPH_H,
    );
    let bestChar = '';
    let bestScore = -1;
    for (const tpl of DECODED_GLYPHS) {
      const score = cosineSim(vec, tpl.decoded, aspect, 0.25);
      if (score > bestScore) {
        bestScore = score;
        bestChar = tpl.char;
      }
    }
    rawText += bestChar;
    if (bestScore < minScore) minScore = bestScore;
  }

  const cleaned = rawText.replace(/%/g, '');
  const match = cleaned.match(/^([+-]?)(\d+(?:\.\d+)?)$/);
  if (!match) {
    return { rawText, value: null, confidence: Math.max(0, minScore) };
  }
  const sign = match[1] === '-' ? -1 : 1;
  const num = Number(match[2]);
  if (!Number.isFinite(num)) {
    return { rawText, value: null, confidence: Math.max(0, minScore) };
  }
  return { rawText, value: sign * num, confidence: Math.max(0, minScore) };
}

/**
 * 识别公会对战阶段（lme2）「属性汇总」弹窗单张截图。
 * 纯离线像素模板匹配，零网络与 WASM 依赖，可直接运行于微信小程序。
 */
export function recognizeLmeDebuffScreenshot(pixels: Pixels): LmeDebuffRecognitionResult {
  const empty: LmeDebuffRecognitionResult = {
    values: {},
    rows: [],
    matchedCount: 0,
    skippedHeaderRow: false,
    minConfidence: 0,
  };
  if (!pixels || pixels.width < 120 || pixels.height < 200) return empty;

  const bounds = locateModalBounds(pixels);
  if (!bounds) return empty;
  const { modalL, modalR, headerBot, btnTop } = bounds;
  const mw = modalR - modalL;
  const pillRows = segmentPillRows(pixels, modalL, modalR, headerBot, btnTop);
  if (pillRows.length === 0) return empty;

  const listL = modalL + Math.floor(mw * 0.03);
  const listR = modalR - Math.floor(mw * 0.03);
  const values: Partial<Record<StatKey, number>> = {};
  const rows: LmeDebuffRowResult[] = [];
  let skippedHeaderRow = false;
  let minConfidence = 1;

  for (const [y0, y1] of pillRows) {
    let vx0 = pixels.width;
    let vx1 = 0;
    let vy0 = pixels.height;
    let vy1 = 0;
    let redCnt = 0;
    let greenCnt = 0;

    for (let y = y0 + 2; y <= y1 - 2; y++) {
      for (let x = listL; x < listR; x++) {
        const [r, g, b] = getRgb(pixels, x, y);
        if (isRedValuePixel(r, g, b)) {
          redCnt++;
          if (x < vx0) vx0 = x;
          if (x > vx1) vx1 = x;
          if (y < vy0) vy0 = y;
          if (y > vy1) vy1 = y;
        } else if (isGreenValuePixel(r, g, b)) {
          greenCnt++;
        }
      }
    }

    let isValPixel = isRedValuePixel;
    if (redCnt < 15 && greenCnt >= 15) {
      isValPixel = isGreenValuePixel;
      vx0 = pixels.width;
      vx1 = 0;
      vy0 = pixels.height;
      vy1 = 0;
      for (let y = y0 + 2; y <= y1 - 2; y++) {
        for (let x = listL; x < listR; x++) {
          if (isGreenValuePixel(...getRgb(pixels, x, y))) {
            if (x < vx0) vx0 = x;
            if (x > vx1) vx1 = x;
            if (y < vy0) vy0 = y;
            if (y > vy1) vy1 = y;
          }
        }
      }
    }
    if (vx1 <= vx0 || vy1 <= vy0) continue;

    // 左侧白色词条 bbox（严格在数值左边界以左）
    let lx0 = pixels.width;
    let lx1 = 0;
    let ly0 = pixels.height;
    let ly1 = 0;
    for (let y = y0 + 2; y <= y1 - 2; y++) {
      for (let x = listL; x < vx0 - 2; x++) {
        if (isWhiteTextPixel(...getRgb(pixels, x, y))) {
          if (x < lx0) lx0 = x;
          if (x > lx1) lx1 = x;
          if (y < ly0) ly0 = y;
          if (y > ly1) ly1 = y;
        }
      }
    }
    if (lx1 <= lx0 || ly1 <= ly0) continue;

    const labelW = lx1 - lx0 + 1;
    const labelH = ly1 - ly0 + 1;
    const labelAspect = labelW / labelH;
    const labelVec = resampleMask(
      labelW,
      labelH,
      (dx, dy) => (isWhiteTextPixel(...getRgb(pixels, lx0 + dx, ly0 + dy)) ? 1 : 0),
      LME_DEBUFF_LABEL_W,
      LME_DEBUFF_LABEL_H,
    );

    let bestTpl = DECODED_LABELS[0];
    let bestLabelScore = -1;
    for (const tpl of DECODED_LABELS) {
      const score = cosineSim(labelVec, tpl.decoded, labelAspect, 0.35);
      if (score > bestLabelScore) {
        bestLabelScore = score;
        bestTpl = tpl;
      }
    }
    if (bestLabelScore < 0.55) continue;

    if (bestTpl.field === null) {
      skippedHeaderRow = true;
      continue;
    }

    const parsed = parseRowValue(pixels, vx0, vx1, vy0, vy1, isValPixel);
    if (parsed.value === null || parsed.confidence < 0.55) continue;

    const rowConf = Math.min(bestLabelScore, parsed.confidence);
    rows.push({
      key: bestTpl.key,
      field: bestTpl.field,
      labelZh: bestTpl.labelZh,
      rawText: parsed.rawText,
      value: parsed.value,
      labelConfidence: bestLabelScore,
      valueConfidence: parsed.confidence,
      confidence: rowConf,
    });
    values[bestTpl.field] = parsed.value;
    if (rowConf < minConfidence) minConfidence = rowConf;
  }

  return {
    values,
    rows,
    matchedCount: Object.keys(values).length,
    skippedHeaderRow,
    minConfidence: rows.length > 0 ? minConfidence : 0,
  };
}

/**
 * 合并多张上下滑动的「属性汇总」截图识别结果，按 StatKey 去重并保留置信度最高的数值。
 */
export function mergeLmeDebuffResults(
  results: readonly LmeDebuffRecognitionResult[],
): MergedLmeDebuffResult {
  const bestByField = new Map<StatKey, { value: number; confidence: number }>();
  for (const res of results) {
    for (const row of res.rows) {
      if (!row.field) continue;
      const prev = bestByField.get(row.field);
      if (!prev || row.confidence > prev.confidence) {
        bestByField.set(row.field, { value: row.value, confidence: row.confidence });
      }
    }
  }
  const values: Partial<Record<StatKey, number>> = {};
  let minConfidence = 1;
  for (const [field, entry] of bestByField.entries()) {
    values[field] = entry.value;
    if (entry.confidence < minConfidence) minConfidence = entry.confidence;
  }
  return {
    values,
    matchedCount: bestByField.size,
    minConfidence: bestByField.size > 0 ? minConfidence : 0,
    pageCount: results.length,
  };
}

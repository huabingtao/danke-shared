/**
 * 《弹壳特攻队》双生科技配件截图纯视觉离线识别器（纯 TypeScript，零外部依赖，兼容微信小程序离屏画布）
 *
 * 支持识别两种关键页面（以及自动拒识未适配页面）：
 * 1. 「配件谐振」页面：
 *    - 12 种双生形态（6 大双生配件 × 2 形态，通过顶部黄色标题栏文字模板精准识别）
 *    - 主配件品质（Eternal 永恒 vs Legend 传奇）
 *    - 3 个辅助配件槽位（空槽 / 史诗 0~+3 / 传奇 0~+4 / 永恒）
 *    - 底部总谐振能量、辅助配件谐振能量、谐振倍率（1.0~5.0）
 *    - 双闭环数学交叉校验：total ≈ round(assist × mult) & sum(3槽) == assist 自动纠错，并精确反推 multChips
 * 2. 「双生谐振过载」页面：
 *    - 同样识别配件/形态/主品质/3 辅助槽
 *    - 分割过载卡片列表、OCR 卡片左上角 Lv.1~18（序列递增联合纠错）、检测「过载」按钮行或 Lv.18 满级状态
 *    - 精准得出当前谐振过载等级（0~18）
 */

import { CORE_DIGIT_TEMPLATES } from '../../cores/coreDigitTemplates';
import { matchGameDigit, normalizeMask } from '../../tidemyst/recognition/glyph';
import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  MODE_TO_TECH,
  RESONANCE_CHIP_STEPS_TWIN,
  RESONANCE_COST,
  TECH_PART_META,
  type TechEntryConfig,
  type TechMainRarity,
  type TechPartId,
  type TechSlotRarity,
  type TwinbornModeId,
} from '../constants/tech-database';
import {
  TECH_LV_DIGIT_TEMPLATES,
  TECH_TITLE_TEMPLATES,
  TECH_TITLE_TEMPLATE_H,
  TECH_TITLE_TEMPLATE_W,
} from './tech-icon-templates';

export type TechScreenshotPageType = 'resonance' | 'overload' | 'quality' | 'unknown';

export interface TechScreenshotRecognitionResult {
  ok: boolean;
  pageType: TechScreenshotPageType;
  techId: TechPartId | null;
  mode: TwinbornModeId | null;
  rarity: TechMainRarity | null;
  slots: [TechSlotRarity, TechSlotRarity, TechSlotRarity];
  totalResonance: number | null;
  assistEnergy: number | null;
  multiplier: number | null;
  multChips: number | null;
  overload: number | null;
  confidence: number;
  warnings: string[];
  error?: string;
}

export interface MergedTechPartPatch {
  techId: TechPartId;
  patch: Partial<TechEntryConfig>;
  hasResonancePage: boolean;
  hasOverloadPage: boolean;
  warnings: string[];
}

export interface MergedTechRecognitionBatch {
  parts: MergedTechPartPatch[];
  failedCount: number;
  errors: string[];
}

const TITLE_SUFFIX_START_X = 54;

interface DecodedTitleTemplate {
  mode: TwinbornModeId;
  fullNormVec: Float32Array;
  fullStd: number;
  suffixNormVec: Float32Array;
  suffixStd: number;
}

let cachedTitleTemplates: DecodedTitleTemplate[] | null = null;

function getTitleTemplates(): DecodedTitleTemplate[] {
  if (cachedTitleTemplates) return cachedTitleTemplates;
  const w = TECH_TITLE_TEMPLATE_W;
  const h = TECH_TITLE_TEMPLATE_H;
  const total = w * h;
  const sufW = w - TITLE_SUFFIX_START_X;
  const sufTotal = sufW * h;

  cachedTitleTemplates = TECH_TITLE_TEMPLATES.map(([mode, hex]) => {
    const raw = new Float32Array(total);
    let sum = 0;
    for (let i = 0; i < total; i++) {
      const v = parseInt(hex[i] || '0', 16) / 15;
      raw[i] = v;
      sum += v;
    }
    const mean = sum / total;
    const fullNormVec = new Float32Array(total);
    let fullSq = 1e-6;
    for (let i = 0; i < total; i++) {
      const d = raw[i] - mean;
      fullNormVec[i] = d;
      fullSq += d * d;
    }

    let sufSum = 0;
    const sufRaw = new Float32Array(sufTotal);
    let si = 0;
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      for (let x = TITLE_SUFFIX_START_X; x < w; x++) {
        const v = raw[rowOff + x];
        sufRaw[si++] = v;
        sufSum += v;
      }
    }
    const sufMean = sufSum / sufTotal;
    const suffixNormVec = new Float32Array(sufTotal);
    let sufSq = 1e-6;
    for (let i = 0; i < sufTotal; i++) {
      const d = sufRaw[i] - sufMean;
      suffixNormVec[i] = d;
      sufSq += d * d;
    }

    return {
      mode,
      fullNormVec,
      fullStd: Math.sqrt(fullSq),
      suffixNormVec,
      suffixStd: Math.sqrt(sufSq),
    };
  });
  return cachedTitleTemplates;
}

interface LayoutAnchors {
  bannerTop: number;
  bannerBottom: number;
  panelTop: number;
  contentLeft: number;
  contentRight: number;
  contentWidth: number;
  unitScale: number;
  bottomBarY: number | null;
  panelHeaderLuma: number;
}

const REF_WIDTH = 473;
const REF_BANNER_TOP = 57;
const REF_PANEL_TOP = 416;
const REF_PANEL_LEFT = 5;
const REF_PANEL_WIDTH = 460;
const REF_BANNER_TO_PANEL = REF_PANEL_TOP - REF_BANNER_TOP; // 359
const REF_NOMINAL_PANEL_LUMA = 82;

const TITLE_MIN_SCORE = 0.62;
const TITLE_MIN_MARGIN = 0.05;

function getPixel(pixels: Pixels, x: number, y: number): [number, number, number] {
  const cx = Math.max(0, Math.min(pixels.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(pixels.height - 1, Math.round(y)));
  const idx = (cy * pixels.width + cx) * 4;
  return [pixels.data[idx], pixels.data[idx + 1], pixels.data[idx + 2]];
}

function rgbLuma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function isBannerYellow(r: number, g: number, b: number): boolean {
  return r > 175 && g > 125 && b < 110 && r - b > 95;
}

function isPanelGray(r: number, g: number, b: number): boolean {
  return (
    r >= 25 &&
    r <= 108 &&
    g >= 42 &&
    g <= 128 &&
    b >= 48 &&
    b <= 138 &&
    b >= g - 10 &&
    b - g <= 32 &&
    b - r >= 16 &&
    b - r <= 68
  );
}

function refX(anchors: LayoutAnchors, rx: number): number {
  return anchors.contentLeft + rx * anchors.unitScale;
}

function refYFromBanner(anchors: LayoutAnchors, ry: number): number {
  return anchors.bannerTop + (ry - REF_BANNER_TOP) * anchors.unitScale;
}

function refYFromPanel(anchors: LayoutAnchors, ry: number): number {
  return anchors.panelTop + (ry - REF_PANEL_TOP) * anchors.unitScale;
}

function findLongestPanelGrayRun(
  data: Uint8ClampedArray,
  width: number,
  y: number,
): { left: number; right: number; length: number } {
  const rowOff = y * width * 4;
  let bestLeft = -1;
  let bestRight = -1;
  let bestLen = 0;

  let curLeft = -1;
  let curRight = -1;
  let gap = 0;
  const maxGap = Math.max(3, Math.round(width * 0.01));

  for (let x = 0; x < width; x++) {
    const i = rowOff + x * 4;
    const match = isPanelGray(data[i], data[i + 1], data[i + 2]);
    if (match) {
      if (curLeft < 0) curLeft = x;
      curRight = x;
      gap = 0;
    } else if (curLeft >= 0) {
      gap++;
      if (gap > maxGap) {
        const len = curRight - curLeft + 1;
        if (len > bestLen) {
          bestLen = len;
          bestLeft = curLeft;
          bestRight = curRight;
        }
        curLeft = -1;
        curRight = -1;
        gap = 0;
      }
    }
  }
  if (curLeft >= 0) {
    const len = curRight - curLeft + 1;
    if (len > bestLen) {
      bestLen = len;
      bestLeft = curLeft;
      bestRight = curRight;
    }
  }
  return { left: bestLeft, right: bestRight, length: bestLen };
}

function detectLayoutAnchors(pixels: Pixels): LayoutAnchors | null {
  const { width, height, data } = pixels;
  if (width < 180 || height < 320) return null;

  // 1. 定位顶部黄色标题横幅（仅取首个连续横幅段，防主图标黄色干扰；抗 RGB σ=15 与 ±20 亮度偏移）
  let bannerTop = -1;
  let bannerBottom = -1;
  const yBEnd = Math.floor(height * 0.34);
  const maxBannerH = Math.max(24, Math.floor(height * 0.085));
  let nonYellowGap = 0;
  const maxGapRows = Math.max(5, Math.round(height * 0.008));

  for (let y = 0; y <= yBEnd; y++) {
    let yellowCount = 0;
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x += 2) {
      const i = rowOff + x * 4;
      if (isBannerYellow(data[i], data[i + 1], data[i + 2])) {
        yellowCount++;
      }
    }
    const frac = yellowCount / Math.max(1, width / 2);
    if (bannerTop < 0) {
      if (frac >= 0.12) {
        bannerTop = y;
        bannerBottom = y;
        nonYellowGap = 0;
      }
    } else {
      if (y - bannerTop > maxBannerH) break;
      if (frac >= 0.08) {
        bannerBottom = y;
        nonYellowGap = 0;
      } else if (frac >= 0.035) {
        // 横幅中段被白色标题文字遮挡，仍属于横幅连续区间
        nonYellowGap = 0;
      } else {
        nonYellowGap++;
        if (nonYellowGap >= maxGapRows) break;
      }
    }
  }
  if (bannerTop < 0 || bannerBottom - bannerTop < Math.max(8, Math.floor(height * 0.012))) {
    return null;
  }

  // 2. 定位中部灰面板顶边 panelTop 及左右边界（自动适配 16:9 / iPad 4:3 左右黑边与宽屏边栏）
  const yPStart = Math.max(
    bannerBottom + Math.floor(height * 0.12),
    Math.floor(height * 0.22),
  );
  const yPEnd = Math.min(height - 5, Math.floor(height * 0.68));
  const minRunWidth = width * 0.35;

  let panelTop = -1;
  for (let y = yPStart; y <= yPEnd; y++) {
    const r0 = findLongestPanelGrayRun(data, width, y);
    if (r0.length < minRunWidth) continue;
    let hits = 1;
    for (let dy = 1; dy <= 3; dy++) {
      if (findLongestPanelGrayRun(data, width, y + dy).length >= minRunWidth) hits++;
    }
    if (hits >= 3) {
      panelTop = y;
      break;
    }
  }
  if (panelTop < 0) return null;

  // 在 panelTop .. panelTop + 4 顶部纯灰横条区取最宽连续灰段作为左右边界（抗单行噪声断裂与边缘抗锯齿内缩）
  let bestRun = { left: -1, right: -1, length: 0 };
  for (let dy = 0; dy <= 4; dy++) {
    const y = panelTop + dy;
    if (y >= height) break;
    const run = findLongestPanelGrayRun(data, width, y);
    if (run.length > bestRun.length) {
      bestRun = run;
    }
  }
  if (bestRun.length < minRunWidth || bestRun.left < 0) return null;
  const panelLeft = bestRun.left;
  const panelRight = bestRun.right;
  const panelWidth = panelRight - panelLeft + 1;
  if (panelWidth < 150) return null;

  // 3. 计算等比缩放尺度 unitScale 与内容框坐标
  const scaleFromWidth = panelWidth / REF_PANEL_WIDTH;
  const scaleFromSpan = (panelTop - bannerTop) / REF_BANNER_TO_PANEL;
  const useSpanScale =
    scaleFromSpan > 0.3 &&
    scaleFromWidth < scaleFromSpan * 0.985 &&
    scaleFromWidth > scaleFromSpan * 0.55;
  const unitScale = useSpanScale ? scaleFromSpan : scaleFromWidth;
  const contentWidth = REF_WIDTH * unitScale;
  const contentLeft = useSpanScale
    ? (width - contentWidth) / 2
    : panelLeft - REF_PANEL_LEFT * unitScale;
  const contentRight = contentLeft + contentWidth;

  // 采样面板顶部灰条中位亮度，用于亮度自适应阈值
  const headerLumas: number[] = [];
  const hy0 = Math.min(height - 1, panelTop + Math.max(1, Math.round(1 * unitScale)));
  const hy1 = Math.min(height - 1, panelTop + Math.max(3, Math.round(4 * unitScale)));
  const hx0 = Math.max(0, Math.round(panelLeft + 20 * unitScale));
  const hx1 = Math.min(width - 1, Math.round(panelRight - 20 * unitScale));
  const hStep = Math.max(2, Math.round(6 * unitScale));
  for (let y = hy0; y <= hy1; y += Math.max(1, Math.round(1 * unitScale))) {
    for (let x = hx0; x <= hx1; x += hStep) {
      const [r, g, b] = getPixel(pixels, x, y);
      headerLumas.push(rgbLuma(r, g, b));
    }
  }
  headerLumas.sort((a, b) => a - b);
  const panelHeaderLuma =
    headerLumas.length > 0
      ? headerLumas[Math.floor(headerLumas.length / 2)]
      : REF_NOMINAL_PANEL_LUMA;

  // 4. 在 panelTop 下方相对区间动态搜索底部黄色「自定义」按钮纵坐标 bottomBarY
  //    按钮中段有白色「自定义」文字，单行黄像素占比可降至 ~0.22，故起始行要求 >=0.45、延续行 >=0.18
  const btnScanY0 = Math.max(0, Math.floor(panelTop + 360 * unitScale));
  const btnScanY1 = Math.min(height - 1, Math.ceil(panelTop + 530 * unitScale));
  const btnX0 = Math.max(0, Math.floor(contentLeft + 355 * unitScale));
  const btnX1 = Math.min(width - 1, Math.ceil(contentLeft + 445 * unitScale));
  const btnSpan = Math.max(1, btnX1 - btnX0 + 1);
  const minBtnRows = Math.max(4, Math.round(10 * unitScale));
  const xStep = Math.max(1, Math.round(2 * unitScale));

  let bottomBarY: number | null = null;
  let runStart = -1;
  let runLen = 0;
  for (let y = btnScanY0; y <= btnScanY1; y++) {
    let yc = 0;
    let total = 0;
    for (let x = btnX0; x <= btnX1; x += xStep) {
      const [r, g, b] = getPixel(pixels, x, y);
      if (r > 180 && g > 130 && b < 100 && r - b > 100) {
        yc++;
      }
      total++;
    }
    const frac = total > 0 && btnSpan >= 10 ? yc / total : 0;
    if (runStart < 0) {
      if (frac >= 0.42) {
        runStart = y;
        runLen = 1;
      }
    } else if (frac >= 0.18) {
      runLen++;
      if (runLen >= minBtnRows) {
        bottomBarY = runStart;
        break;
      }
    } else {
      runStart = -1;
      runLen = 0;
    }
  }

  return {
    bannerTop,
    bannerBottom,
    panelTop,
    contentLeft,
    contentRight,
    contentWidth,
    unitScale,
    bottomBarY,
    panelHeaderLuma,
  };
}

function detectMainRarity(pixels: Pixels, anchors: LayoutAnchors): TechMainRarity {
  const { height } = pixels;
  const u = anchors.unitScale;
  const step = Math.max(1, Math.round(2 * u));
  // 标题横幅下方品质缎带区（基于 anchors 相对坐标）
  const y0 = Math.max(0, Math.min(height - 1, Math.round(anchors.bannerBottom - 4 * u)));
  const y1 = Math.max(0, Math.min(height - 1, Math.round(anchors.bannerBottom + 14 * u)));
  const x0 = Math.round(refX(anchors, 199));
  const x1 = Math.round(refX(anchors, 274));
  let eternalVotes = 0;
  let legendVotes = 0;

  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const [r, g, b] = getPixel(pixels, x, y);
      if (r > 170 && g < 115 && b >= 20 && b <= 150 && r - g > 85) {
        legendVotes++;
      } else if (g > 120 && b > 150 && b - r > 10) {
        eternalVotes++;
      }
    }
  }
  if (eternalVotes > legendVotes) return 'Eternal';
  if (legendVotes > eternalVotes) return 'Legend';

  // 兜底：采样主配件六边形内圈顶部纯色
  const hy = Math.round(refYFromBanner(anchors, 148));
  let hRed = 0;
  let hCyan = 0;
  for (let x = Math.round(refX(anchors, 222)); x <= Math.round(refX(anchors, 251)); x += step) {
    const [r, g, b] = getPixel(pixels, x, hy);
    if (r > 170 && g < 115) hRed++;
    if (b > 160 && g > 140) hCyan++;
  }
  return hCyan >= hRed ? 'Eternal' : 'Legend';
}

interface TwinbornTitleMatch {
  mode: TwinbornModeId;
  score: number;
  secondScore: number;
  margin: number;
}

function detectTwinbornMode(pixels: Pixels, anchors: LayoutAnchors): TwinbornTitleMatch {
  const u = anchors.unitScale;
  const x0 = Math.max(0, Math.round(refX(anchors, 60)));
  const x1 = Math.min(pixels.width - 1, Math.round(refX(anchors, 413)));
  const y0 = Math.max(0, Math.round(anchors.bannerTop + 2 * u));
  const y1 = Math.min(pixels.height - 1, Math.round(anchors.bannerTop + 29 * u));
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;

  if (rw < 30 || rh < 6) {
    return { mode: 'Drone Mode', score: 0, secondScore: 0, margin: 0 };
  }

  const brightOffset = Math.max(
    -25,
    Math.min(25, anchors.panelHeaderLuma - REF_NOMINAL_PANEL_LUMA),
  );
  const whiteThresh = Math.max(145, Math.min(225, Math.round(190 + brightOffset)));

  const mask = new Uint8Array(rw * rh);
  const rowCnt = new Int32Array(rh);
  const colCnt = new Int32Array(rw);
  const { width, data } = pixels;

  for (let y = 0; y < rh; y++) {
    const rowOff = (y0 + y) * width * 4;
    const mRow = y * rw;
    for (let x = 0; x < rw; x++) {
      const i = rowOff + (x0 + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > whiteThresh && g > whiteThresh && b > whiteThresh) {
        const mx = r >= g ? (r >= b ? r : b) : g >= b ? g : b;
        const mn = r <= g ? (r <= b ? r : b) : g <= b ? g : b;
        if (mx - mn < 48) {
          mask[mRow + x] = 1;
          rowCnt[y]++;
          colCnt[x]++;
        }
      }
    }
  }

  const minRowPx = Math.max(2, Math.round(4 * u));
  const minColPx = Math.max(1, Math.round(1 * u));
  let ry0 = -1;
  let ry1 = -1;
  for (let y = 0; y < rh; y++) {
    if (rowCnt[y] >= minRowPx) {
      if (ry0 < 0) ry0 = y;
      ry1 = y;
    }
  }
  let rx0 = -1;
  let rx1 = -1;
  for (let x = 0; x < rw; x++) {
    if (colCnt[x] >= minColPx) {
      if (rx0 < 0) rx0 = x;
      rx1 = x;
    }
  }

  const cw = rx1 - rx0 + 1;
  const ch = ry1 - ry0 + 1;
  if (ry0 < 0 || rx0 < 0 || ch < Math.max(4, Math.round(6 * u)) || cw < Math.max(30, Math.round(80 * u))) {
    return { mode: 'Drone Mode', score: 0, secondScore: 0, margin: 0 };
  }

  const tw = TECH_TITLE_TEMPLATE_W;
  const th = TECH_TITLE_TEMPLATE_H;
  const total = tw * th;
  const sample = new Float32Array(total);
  let sum = 0;

  for (let ty = 0; ty < th; ty++) {
    const iy0 = Math.floor((ty * ch) / th);
    const iy1 = Math.max(iy0, Math.min(ch - 1, Math.ceil(((ty + 1) * ch) / th) - 1));
    for (let tx = 0; tx < tw; tx++) {
      const ix0 = Math.floor((tx * cw) / tw);
      const ix1 = Math.max(ix0, Math.min(cw - 1, Math.ceil(((tx + 1) * cw) / tw) - 1));
      let acc = 0;
      let cnt = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const mRow = (ry0 + sy) * rw + rx0;
        for (let sx = ix0; sx <= ix1; sx++) {
          acc += mask[mRow + sx];
          cnt++;
        }
      }
      const v = cnt > 0 ? acc / cnt : 0;
      sample[ty * tw + tx] = v;
      sum += v;
    }
  }

  const mean = sum / total;
  const fullCentered = new Float32Array(total);
  let fullSq = 0;
  for (let i = 0; i < total; i++) {
    const d = sample[i] - mean;
    fullCentered[i] = d;
    fullSq += d * d;
  }
  if (fullSq < 1e-4) {
    return { mode: 'Drone Mode', score: 0, secondScore: 0, margin: 0 };
  }
  const fullStd = Math.sqrt(fullSq);

  const sufW = tw - TITLE_SUFFIX_START_X;
  const sufTotal = sufW * th;
  const sufRaw = new Float32Array(sufTotal);
  let sufSum = 0;
  let si = 0;
  for (let y = 0; y < th; y++) {
    const rowOff = y * tw;
    for (let x = TITLE_SUFFIX_START_X; x < tw; x++) {
      const v = sample[rowOff + x];
      sufRaw[si++] = v;
      sufSum += v;
    }
  }
  const sufMean = sufSum / sufTotal;
  const sufCentered = new Float32Array(sufTotal);
  let sufSq = 0;
  for (let i = 0; i < sufTotal; i++) {
    const d = sufRaw[i] - sufMean;
    sufCentered[i] = d;
    sufSq += d * d;
  }
  const sufStd = Math.sqrt(Math.max(1e-6, sufSq));

  const templates = getTitleTemplates();
  const perMode: Array<{ mode: TwinbornModeId; score: number }> = [];

  for (const tmpl of templates) {
    let fullDot = 0;
    for (let i = 0; i < total; i++) {
      fullDot += fullCentered[i] * tmpl.fullNormVec[i];
    }
    const fullNcc = fullDot / (fullStd * tmpl.fullStd);

    let sufDot = 0;
    for (let i = 0; i < sufTotal; i++) {
      sufDot += sufCentered[i] * tmpl.suffixNormVec[i];
    }
    const sufNcc = sufSq < 1e-4 ? 0 : sufDot / (sufStd * tmpl.suffixStd);

    perMode.push({
      mode: tmpl.mode,
      score: 0.55 * fullNcc + 0.45 * sufNcc,
    });
  }

  perMode.sort((a, b) => b.score - a.score);
  const top1 = perMode[0] ?? { mode: 'Drone Mode' as TwinbornModeId, score: 0 };
  const top2 = perMode[1] ?? { mode: 'Forcefield Mode' as TwinbornModeId, score: 0 };

  return {
    mode: top1.mode,
    score: top1.score,
    secondScore: top2.score,
    margin: top1.score - top2.score,
  };
}

function detectPageType(
  pixels: Pixels,
  anchors: LayoutAnchors,
  badgeValid: boolean,
): TechScreenshotPageType {
  // 1. 无底部黄色「自定义」按钮：仅当双生徽章置信度通过门限时才判为「品质技能」页，否则返回 unknown
  if (anchors.bottomBarY === null) {
    return badgeValid ? 'quality' : 'unknown';
  }

  const u = anchors.unitScale;
  const u2 = u * u;
  const y0 = Math.round(anchors.bottomBarY + 7 * u);
  const y1 = Math.round(anchors.bottomBarY + 30 * u);
  const brightOffset = Math.max(-25, Math.min(25, anchors.panelHeaderLuma - REF_NOMINAL_PANEL_LUMA));
  const whiteThresh = Math.max(155, Math.round(195 + brightOffset));

  // 2. 区分「配件谐振」页 vs 「双生谐振过载」页（全部基于 anchors 与 bottomBarY 相对坐标，阈值按 u^2 归一化）
  let gapWhite = 0;
  const gapRadius = Math.max(1, Math.round(2 * u));
  for (let y = y0; y <= y1; y++) {
    for (const gxRef of [110, 135, 233]) {
      const gx = Math.round(refX(anchors, gxRef));
      for (let dx = -gapRadius; dx <= gapRadius; dx++) {
        const [r, g, b] = getPixel(pixels, gx + dx, y);
        if (r > whiteThresh && g > whiteThresh && b > whiteThresh) gapWhite++;
      }
    }
  }
  if (gapWhite >= 12 * u2) {
    return 'overload';
  }

  let eqWhite = 0;
  const eqX0 = Math.round(refX(anchors, 114));
  const eqX1 = Math.round(refX(anchors, 132));
  for (let y = y0; y <= y1; y++) {
    for (let x = eqX0; x <= eqX1; x++) {
      const [r, g, b] = getPixel(pixels, x, y);
      if (r > whiteThresh && g > whiteThresh && b > whiteThresh) eqWhite++;
    }
  }

  let midBoxWhite = 0;
  const midX0 = Math.round(refX(anchors, 142));
  const midX1 = Math.round(refX(anchors, 222));
  for (let y = y0; y <= y1; y++) {
    for (let x = midX0; x <= midX1; x++) {
      const [r, g, b] = getPixel(pixels, x, y);
      if (r > whiteThresh && g > whiteThresh && b > whiteThresh) midBoxWhite++;
    }
  }

  if (eqWhite > 10 * u2 && midBoxWhite > 12 * u2) {
    return 'resonance';
  }
  return 'overload';
}

interface BinaryComponent {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
  area: number;
  binary: number[];
}

function extractBinaryComponents(
  pixels: Pixels,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
  isForeground: (r: number, g: number, b: number) => boolean,
): BinaryComponent[] {
  const x0 = Math.max(0, Math.floor(rx0));
  const y0 = Math.max(0, Math.floor(ry0));
  const x1 = Math.min(pixels.width - 1, Math.ceil(rx1));
  const y1 = Math.min(pixels.height - 1, Math.ceil(ry1));
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  if (rw <= 0 || rh <= 0) return [];

  const grid = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const [r, g, b] = getPixel(pixels, x0 + x, y0 + y);
      if (isForeground(r, g, b)) grid[y * rw + x] = 1;
    }
  }

  const visited = new Uint8Array(rw * rh);
  const comps: BinaryComponent[] = [];
  const queue = new Int32Array(rw * rh);

  for (let sy = 0; sy < rh; sy++) {
    for (let sx = 0; sx < rw; sx++) {
      const start = sy * rw + sx;
      if (!grid[start] || visited[start]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      const pts: number[] = [];
      let minX = sx;
      let maxX = sx;
      let minY = sy;
      let maxY = sy;

      while (head < tail) {
        const cur = queue[head++];
        pts.push(cur);
        const cx = cur % rw;
        const cy = (cur / rw) | 0;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= rw || ny < 0 || ny >= rh) continue;
            const ni = ny * rw + nx;
            if (grid[ni] && !visited[ni]) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
        }
      }

      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      const binary = new Array<number>(cw * ch).fill(0);
      for (const idx of pts) {
        const px = idx % rw - minX;
        const py = ((idx / rw) | 0) - minY;
        binary[py * cw + px] = 1;
      }
      comps.push({
        minX: x0 + minX,
        minY: y0 + minY,
        maxX: x0 + maxX,
        maxY: y0 + maxY,
        w: cw,
        h: ch,
        area: pts.length,
        binary,
      });
    }
  }

  comps.sort((a, b) => a.minX - b.minX);
  return comps;
}

type SlotBaseQuality = 'None' | 'Epic' | 'Legend' | 'Eternal';

interface SlotVisualInfo {
  base: SlotBaseQuality;
  predicted: TechSlotRarity;
  digitConfidence: number;
}

function detectSlotVisual(
  pixels: Pixels,
  anchors: LayoutAnchors,
  slotIndex: number,
): SlotVisualInfo {
  const u = anchors.unitScale;
  const u2 = u * u;
  const cxRef = slotIndex === 0 ? 90.3 : slotIndex === 1 ? 236.5 : 382.7;
  const cx = refX(anchors, cxRef);
  const cy = refYFromPanel(anchors, 343);

  // 采样六边形内环 5 个方向色点（避开中心图标与外圈灰色描边）
  const sampleOffsets: Array<[number, number]> = [
    [-19.9 * u, -12.3 * u],
    [19.9 * u, -12.3 * u],
    [-17.0 * u, 12.3 * u],
    [17.0 * u, 12.3 * u],
    [0, -28.7 * u],
  ];

  let emptyVotes = 0;
  let epicVotes = 0;
  let legendVotes = 0;
  let eternalVotes = 0;

  for (const [dx, dy] of sampleOffsets) {
    const [r, g, b] = getPixel(pixels, cx + dx, cy + dy);
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (r > 165 && g > 115 && b < 115 && r - b > 85) {
      epicVotes++;
    } else if (r > 160 && g < 115 && r - g > 75) {
      legendVotes++;
    } else if (b > 155 && g > 120 && (b - r > 12 || b > 175)) {
      eternalVotes++;
    } else if (r < 120 && g < 130 && b < 135 && spread < 45) {
      emptyVotes++;
    }
  }

  let base: SlotBaseQuality = 'None';
  const maxVotes = Math.max(emptyVotes, epicVotes, legendVotes, eternalVotes);
  if (maxVotes === 0 || emptyVotes >= 3) {
    return { base: 'None', predicted: 'None', digitConfidence: 1 };
  }
  if (eternalVotes === maxVotes) {
    return { base: 'Eternal', predicted: 'Eternal', digitConfidence: 1 };
  }
  base = legendVotes >= epicVotes ? 'Legend' : 'Epic';

  // 提取底部菱形角标数字（+1 ~ +4），全部使用基于 anchors 的相对坐标与亮度自适应阈值
  const brightOffset = Math.max(-25, Math.min(25, anchors.panelHeaderLuma - REF_NOMINAL_PANEL_LUMA));
  const whiteThresh = Math.max(145, Math.round(175 + brightOffset));
  const comps = extractBinaryComponents(
    pixels,
    cx - 10.4 * u,
    refYFromPanel(anchors, 361.5),
    cx + 10.4 * u,
    refYFromPanel(anchors, 376.8),
    (r, g, b) => r > whiteThresh && g > whiteThresh && b > whiteThresh,
  );

  // 过滤掉六边形边缘白线（按 unitScale / unitScale^2 归一化）
  const digitComps = comps.filter(
    (c) =>
      c.h >= Math.max(4, 4.1 * u) &&
      c.h <= 15.5 * u &&
      c.w <= 12.0 * u &&
      c.w >= Math.max(2, 1.5 * u) &&
      c.area >= Math.max(5, 5 * u2),
  );

  if (digitComps.length === 0) {
    return {
      base,
      predicted: base === 'Legend' ? 'Legend' : 'Epic',
      digitConfidence: 0.9,
    };
  }

  // 取最靠近中心 cx 的数字连通块
  digitComps.sort(
    (a, b) =>
      Math.abs((a.minX + a.maxX) / 2 - cx) - Math.abs((b.minX + b.maxX) / 2 - cx),
  );
  const target = digitComps[0];
  const norm = normalizeMask(target.binary, target.w, target.h);
  const allowedDigits = base === 'Legend' ? [1, 2, 3, 4] : [1, 2, 3];
  const filteredTemplates = CORE_DIGIT_TEMPLATES.filter((t) =>
    allowedDigits.includes(t.digit),
  );
  const match = matchGameDigit(norm, filteredTemplates);

  // 仅当极其细长（如 "1"）时才兜底判为 1
  const aspect = target.w / Math.max(1, target.h);
  let digit = match.digit;
  let digitConfidence = match.score;
  if (aspect < 0.30 && allowedDigits.includes(1)) {
    digit = 1;
    digitConfidence = Math.max(digitConfidence, 0.92);
  }

  const tier =
    base === 'Legend'
      ? (`Legend${digit}` as TechSlotRarity)
      : (`Epic${digit}` as TechSlotRarity);

  return {
    base,
    predicted: tier,
    digitConfidence,
  };
}

interface BoxNumberRead {
  value: number | null;
  confidence: number;
  hasDecimal: boolean;
}

function readBoxNumber(
  pixels: Pixels,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
  allowDecimal: boolean,
  unitScale: number,
  brightOffset = 0,
): BoxNumberRead {
  const u = unitScale;
  const u2 = u * u;
  const whiteThresh = Math.max(145, Math.round(185 + brightOffset));
  const comps = extractBinaryComponents(
    pixels,
    rx0,
    ry0,
    rx1,
    ry1,
    (r, g, b) => r > whiteThresh && g > whiteThresh && b > whiteThresh,
  );

  // 找到主数字行高度（按 unitScale 归一化）
  const digitLike = comps.filter((c) => c.h >= 6.0 * u && c.h <= 26.0 * u);
  if (digitLike.length === 0) {
    return { value: null, confidence: 0, hasDecimal: false };
  }

  const maxH = Math.max(...digitLike.map((c) => c.h));
  const baselineY = Math.max(...digitLike.map((c) => c.maxY));

  let str = '';
  let scoreSum = 0;
  let scoreCnt = 0;
  let hasDecimal = false;

  for (const c of comps) {
    // 跳过噪点（按 u^2 归一化）
    if (c.area < Math.max(3, 3 * u2)) continue;
    // 检测小数点：小块且贴近数字基线
    if (
      allowDecimal &&
      c.h <= maxH * 0.42 &&
      c.w <= maxH * 0.48 &&
      Math.abs(c.maxY - baselineY) <= Math.max(3 * u, maxH * 0.25)
    ) {
      if (!str.includes('.') && str.length > 0) {
        str += '.';
        hasDecimal = true;
      }
      continue;
    }
    if (c.h < maxH * 0.55) continue;

    // 宽高比极小通常是 "1"
    if (c.w / Math.max(1, c.h) < 0.34) {
      str += '1';
      scoreSum += 0.92;
      scoreCnt++;
      continue;
    }
    const norm = normalizeMask(c.binary, c.w, c.h);
    const match = matchGameDigit(norm, CORE_DIGIT_TEMPLATES);
    str += String(match.digit);
    scoreSum += match.score;
    scoreCnt++;
  }

  if (!str) return { value: null, confidence: 0, hasDecimal };
  const num = Number(str);
  if (!Number.isFinite(num)) return { value: null, confidence: 0, hasDecimal };
  return {
    value: num,
    confidence: scoreCnt > 0 ? scoreSum / scoreCnt : 0,
    hasDecimal,
  };
}

function getSlotCandidatesForBase(base: SlotBaseQuality): TechSlotRarity[] {
  switch (base) {
    case 'None':
      return ['None'];
    case 'Eternal':
      return ['Eternal'];
    case 'Epic':
      return ['Epic', 'Epic1', 'Epic2', 'Epic3'];
    case 'Legend':
      return ['Legend', 'Legend1', 'Legend2', 'Legend3', 'Legend4'];
  }
}

function reconcileSlotsAndResonance(
  slotInfos: [SlotVisualInfo, SlotVisualInfo, SlotVisualInfo],
  totalBox: BoxNumberRead,
  assistBox: BoxNumberRead,
  multBox: BoxNumberRead,
): {
  slots: [TechSlotRarity, TechSlotRarity, TechSlotRarity];
  totalResonance: number | null;
  assistEnergy: number | null;
  multiplier: number | null;
  multChips: number | null;
  warnings: string[];
  ok: boolean;
} {
  const warnings: string[] = [];
  const visualSlots: [TechSlotRarity, TechSlotRarity, TechSlotRarity] = [
    slotInfos[0].predicted,
    slotInfos[1].predicted,
    slotInfos[2].predicted,
  ];
  const visualSum =
    RESONANCE_COST[visualSlots[0]] +
    RESONANCE_COST[visualSlots[1]] +
    RESONANCE_COST[visualSlots[2]];

  const rawTotal = totalBox.value;
  const rawAssist = assistBox.value;
  let rawMult = multBox.value;
  let multConf = multBox.confidence;

  // 0. 漏检小数点兜底（如 1.2 读成 12）：尝试除以 10 校验是否落入 [1.0, 5.0] 合法倍率档位
  if (rawMult !== null && rawMult > 5.2) {
    const scaled = rawMult / 10;
    const matchedScaled = RESONANCE_CHIP_STEPS_TWIN.find(
      (st) => Math.abs(st.mult - scaled) <= 0.05,
    );
    if (scaled >= 1.0 && scaled <= 5.0 && matchedScaled) {
      rawMult = matchedScaled.mult;
      multConf = Math.min(multConf, 0.72);
      warnings.push('倍率小数点疑似漏检，已自动修正');
    } else {
      rawMult = null;
      multConf = 0;
      warnings.push('倍率读数异常，已忽略并由能量反推');
    }
  }

  // 1. 三元置信度联合校验确定最可信的 (assistEnergy, multiplier, totalResonance)
  let bestStep: (typeof RESONANCE_CHIP_STEPS_TWIN)[number] = RESONANCE_CHIP_STEPS_TWIN[0];
  let bestMultDiff = Infinity;
  if (rawMult !== null) {
    for (const st of RESONANCE_CHIP_STEPS_TWIN) {
      const diff = Math.abs(st.mult - rawMult);
      if (diff < bestMultDiff) {
        bestMultDiff = diff;
        bestStep = st;
      }
    }
  }

  const multExact = rawMult !== null && bestMultDiff <= 0.05;
  const assistHighConf = rawAssist !== null && assistBox.confidence >= 0.72;
  const multHighConf = rawMult !== null && multExact && multConf >= 0.72;

  let assist = rawAssist ?? visualSum;
  let total = rawTotal;

  if (rawTotal !== null && rawAssist !== null) {
    const expectedTotal = Math.round(rawAssist * bestStep.mult);
    if (Math.abs(expectedTotal - rawTotal) > 2) {
      const matchingStep = RESONANCE_CHIP_STEPS_TWIN.find(
        (st) => Math.abs(Math.round(rawAssist * st.mult) - rawTotal) <= 1,
      );
      if (assistHighConf && multHighConf && visualSum === rawAssist) {
        // assist 与 mult 均高置信且 3 槽之和吻合 assist，优先信任 assist × mult 修正 total，绝不盲信错 total 篡改倍率
        assist = rawAssist;
        total = expectedTotal;
        warnings.push('总能量读数与辅助能量×倍率冲突，已按辅助能量与倍率自动修正');
      } else if (matchingStep && (!multHighConf || rawMult === null)) {
        // 倍率缺失或低置信时，由 rawTotal / rawAssist 闭合反推倍率
        bestStep = matchingStep;
        assist = rawAssist;
        total = rawTotal;
      } else if (multHighConf && Math.abs(Math.round(visualSum * bestStep.mult) - rawTotal) <= 1) {
        // 用视觉 3 槽之和修正辅助能量 OCR
        assist = visualSum;
        total = rawTotal;
      } else if (matchingStep) {
        bestStep = matchingStep;
        assist = rawAssist;
        total = rawTotal;
        warnings.push('倍率读数与总能量存在偏差，已按总能量闭合校正');
      } else {
        total = rawTotal;
        warnings.push('总能量与辅助能量倍率存在偏差，请核对');
      }
    } else {
      assist = rawAssist;
      total = rawTotal;
    }
  } else if (rawTotal !== null) {
    assist = Math.round(rawTotal / bestStep.mult);
    total = rawTotal;
  } else if (rawAssist !== null) {
    assist = rawAssist;
    total = Math.round(assist * bestStep.mult);
  } else {
    assist = visualSum;
    total = Math.round(assist * bestStep.mult);
  }

  // 2. 用 assistEnergy 置信度加权反向校验/纠偏 3 个辅助槽位
  let finalSlots = visualSlots;
  if (visualSum !== assist) {
    const c0 = getSlotCandidatesForBase(slotInfos[0].base);
    const c1 = getSlotCandidatesForBase(slotInfos[1].base);
    const c2 = getSlotCandidatesForBase(slotInfos[2].base);

    let bestMatch: [TechSlotRarity, TechSlotRarity, TechSlotRarity] | null = null;
    let bestCost = Infinity;

    for (const s0 of c0) {
      for (const s1 of c1) {
        for (const s2 of c2) {
          const sum = RESONANCE_COST[s0] + RESONANCE_COST[s1] + RESONANCE_COST[s2];
          if (sum !== assist) continue;
          const cost =
            (s0 !== visualSlots[0] ? 0.5 + slotInfos[0].digitConfidence : 0) +
            (s1 !== visualSlots[1] ? 0.5 + slotInfos[1].digitConfidence : 0) +
            (s2 !== visualSlots[2] ? 0.5 + slotInfos[2].digitConfidence : 0);
          if (cost < bestCost) {
            bestCost = cost;
            bestMatch = [s0, s1, s2];
          }
        }
      }
    }

    if (bestMatch) {
      finalSlots = bestMatch;
    } else {
      warnings.push('辅助槽位能量与辅助总能量不完全一致');
    }
  }

  return {
    slots: finalSlots,
    totalResonance: total,
    assistEnergy: assist,
    multiplier: bestStep.mult,
    multChips: bestStep.chips,
    warnings,
    ok: total !== null && Number.isFinite(total),
  };
}

interface OverloadCardBox {
  yTop: number;
  yBottom: number;
  lv: number | null;
  lvConfidence: number;
  hasOverloadBtn: boolean;
  isBright: boolean;
}

function detectOverloadLevel(
  pixels: Pixels,
  anchors: LayoutAnchors,
): { overload: number | null; warnings: string[] } {
  const { height } = pixels;
  const u = anchors.unitScale;
  const u2 = u * u;
  const warnings: string[] = [];
  const brightOffset = Math.max(-25, Math.min(25, anchors.panelHeaderLuma - REF_NOMINAL_PANEL_LUMA));

  // 1. 扫描过载卡片区域的横向黑边框，切分出每张独立卡片（全部基于 anchors 相对坐标）
  const scanTop = Math.max(0, Math.floor(anchors.panelTop + 84 * u));
  const scanBottom = Math.min(
    height - 1,
    anchors.bottomBarY !== null
      ? Math.floor(anchors.bottomBarY - 6 * u)
      : Math.floor(anchors.panelTop + 432 * u),
  );
  const x0 = Math.max(0, Math.floor(refX(anchors, 28)));
  const x1 = Math.min(pixels.width - 1, Math.ceil(refX(anchors, 445)));
  const xStep = Math.max(2, Math.round(3 * u));
  const spanCount = Math.max(1, Math.floor((x1 - x0) / xStep));

  const darkR = Math.max(18, Math.round(28 + brightOffset));
  const darkG = Math.max(20, Math.round(33 + brightOffset));
  const darkB = Math.max(24, Math.round(41 + brightOffset));

  const dividerYs: number[] = [];
  let inDarkBand = false;
  let bandStart = 0;

  for (let y = scanTop; y <= scanBottom; y++) {
    let dark = 0;
    for (let x = x0; x < x1; x += xStep) {
      const [r, g, b] = getPixel(pixels, x, y);
      if (r < darkR && g < darkG && b < darkB) dark++;
    }
    const isDark = dark / spanCount > 0.70;
    if (isDark && !inDarkBand) {
      inDarkBand = true;
      bandStart = y;
    } else if (!isDark && inDarkBand) {
      inDarkBand = false;
      dividerYs.push(Math.round((bandStart + y - 1) / 2));
    }
  }
  if (inDarkBand) {
    dividerYs.push(Math.round((bandStart + scanBottom) / 2));
  }

  // 合并间距小于 15 * u 的相邻边框线
  const minDividerGap = 15 * u;
  const mergedDividers: number[] = [];
  for (const dy of dividerYs) {
    if (
      mergedDividers.length === 0 ||
      dy - mergedDividers[mergedDividers.length - 1] > minDividerGap
    ) {
      mergedDividers.push(dy);
    } else {
      mergedDividers[mergedDividers.length - 1] = dy;
    }
  }

  // 构建候选卡片区间 [yTop, yBottom] 并计算标准卡高
  const rawBounds = [scanTop, ...mergedDividers, scanBottom];
  const minCardH = 72 * u;
  const candidateIntervals: Array<{ yt: number; yb: number; ch: number }> = [];
  for (let i = 0; i < rawBounds.length - 1; i++) {
    const yt = rawBounds[i];
    const yb = rawBounds[i + 1];
    const ch = yb - yt;
    if (ch >= minCardH * 0.5) {
      candidateIntervals.push({ yt, yb, ch });
    }
  }

  const fullHeights = candidateIntervals
    .map((c) => c.ch)
    .filter((ch) => ch >= 90 * u)
    .sort((a, b) => a - b);
  const standardCardH =
    fullHeights.length > 0
      ? fullHeights[Math.floor(fullHeights.length / 2)]
      : 114 * u;

  const cards: OverloadCardBox[] = [];
  const sampleStep = Math.max(1, Math.round(2 * u));

  for (const { yt, yb, ch } of candidateIntervals) {
    // 跳过紧贴 scanTop 且高度 < 标准卡高 * 0.72 的顶部截断残卡
    if (yt <= scanTop + Math.ceil(4 * u) && ch < standardCardH * 0.72) {
      continue;
    }
    if (ch < minCardH) continue;

    // 2. 估计当前卡片自身背景色（30% 分位亮度，天然抗整体亮度 ±20 偏移）
    const bgLumas: number[] = [];
    const bgY0 = Math.floor(yt + ch * 0.22);
    const bgY1 = Math.floor(yb - ch * 0.14);
    const bgX0 = Math.round(refX(anchors, 24));
    const bgX1 = Math.round(refX(anchors, 330));
    const bgStep = Math.max(2, Math.round(4 * u));
    for (let y = bgY0; y <= bgY1; y += bgStep) {
      for (let x = bgX0; x <= bgX1; x += bgStep) {
        const [r, g, b] = getPixel(pixels, x, y);
        bgLumas.push(rgbLuma(r, g, b));
      }
    }
    bgLumas.sort((a, b) => a - b);
    const bgLuma =
      bgLumas.length > 0 ? bgLumas[Math.floor(bgLumas.length * 0.30)] : 50;

    // 3. 检测卡片中下部右侧是否有「过载」按钮矩形（相对背景亮度差，抗 ±20 亮度偏移）
    let btnBrightRows = 0;
    const btnX0 = Math.round(refX(anchors, 350));
    const btnX1 = Math.round(refX(anchors, 435));
    const btnCols = Math.max(1, Math.floor((btnX1 - btnX0) / sampleStep) + 1);
    for (let y = Math.floor(yt + ch * 0.35); y <= Math.floor(yb - ch * 0.12); y += sampleStep) {
      let bright = 0;
      for (let x = btnX0; x <= btnX1; x += sampleStep) {
        const [r, g, b] = getPixel(pixels, x, y);
        const luma = rgbLuma(r, g, b);
        if (
          (luma - bgLuma > 72 && Math.min(r, g, b) > bgLuma + 55) ||
          (g - bgLuma > 68 && r - bgLuma > 35 && g - b > 30)
        ) {
          bright++;
        }
      }
      if (bright >= btnCols * 0.45) {
        btnBrightRows++;
      }
    }
    const minBtnRows = Math.max(3, Math.floor((ch * 0.04) / sampleStep));
    const hasOverloadBtn = btnBrightRows >= minBtnRows;

    // 4. 检测卡片主体亮度（基于相对背景亮度差，区分已解锁亮字 vs 未解锁暗灰字）
    let brightTextPixels = 0;
    const txtX0 = Math.round(refX(anchors, 24));
    const txtX1 = Math.round(refX(anchors, 331));
    for (let y = Math.floor(yt + ch * 0.28); y <= Math.floor(yb - ch * 0.12); y += sampleStep) {
      for (let x = txtX0; x <= txtX1; x += sampleStep) {
        const [r, g, b] = getPixel(pixels, x, y);
        const luma = rgbLuma(r, g, b);
        if (luma - bgLuma > 110 && Math.min(r, g, b) > bgLuma + 90) {
          brightTextPixels++;
        }
      }
    }
    // 归一化采样步长（基准 step=2 时阈值 25）
    const normBrightThresh = Math.max(12, Math.round((25 * 4 * u2) / (sampleStep * sampleStep)));
    const isBright = brightTextPixels > normBrightThresh;

    // 5. OCR 卡片左上角 "Lv.X" 中的数字 X（相对背景亮度差阈值）
    const lvComps = extractBinaryComponents(
      pixels,
      refX(anchors, 16.5),
      yt + ch * 0.03,
      refX(anchors, 70),
      yt + ch * 0.28,
      (r, g, b) => Math.max(r, g, b) - bgLuma > 55,
    ).filter((c) => c.area >= Math.max(3, 3 * u2) && c.h <= 22.5 * u);

    // 估计文字基线（取较高字母/数字连通块的底边中位数）
    const tallComps = lvComps.filter((c) => c.h >= 4.5 * u);
    const maxLetterH =
      tallComps.length > 0 ? Math.max(...tallComps.map((c) => c.h)) : 10 * u;
    const textBaselineY =
      tallComps.length > 0
        ? Math.max(...tallComps.map((c) => c.maxY))
        : yt + ch * 0.22;

    // 找小圆点 "."：要求位于至少 2 个字母连通块之后，且底边紧贴文字基线（防 L 左侧噪点误触发）
    let dotIdx = -1;
    let precedingLetters = 0;
    for (let k = 0; k < lvComps.length - 1; k++) {
      const c = lvComps[k];
      if (
        precedingLetters >= 2 &&
        c.h <= 6.0 * u &&
        c.w <= 7.5 * u &&
        Math.abs(c.maxY - textBaselineY) <= Math.max(3 * u, maxLetterH * 0.35)
      ) {
        dotIdx = k;
        break;
      }
      if (c.h >= 4.5 * u) {
        precedingLetters++;
      }
    }
    const numComps =
      dotIdx >= 0
        ? lvComps.slice(dotIdx + 1)
        : lvComps.filter((c) => c.h >= 4.8 * u).slice(2);

    const lvTemplates = [
      ...CORE_DIGIT_TEMPLATES,
      ...TECH_LV_DIGIT_TEMPLATES,
    ] as typeof CORE_DIGIT_TEMPLATES;
    let lvStr = '';
    let lvScoreSum = 0;
    let lvScoreCnt = 0;
    for (const c of numComps) {
      if (c.h < 4.5 * u) continue;
      if (c.w / Math.max(1, c.h) < 0.35) {
        lvStr += '1';
        lvScoreSum += 0.92;
        lvScoreCnt++;
      } else {
        const norm = normalizeMask(c.binary, c.w, c.h);
        const match = matchGameDigit(norm, lvTemplates);
        lvStr += String(match.digit);
        lvScoreSum += match.score;
        lvScoreCnt++;
      }
    }
    const parsedLv = lvStr ? Number(lvStr) : null;
    const validLv =
      parsedLv !== null && parsedLv >= 1 && parsedLv <= 18 ? parsedLv : null;
    const lvConfidence =
      validLv !== null && lvScoreCnt > 0 ? lvScoreSum / lvScoreCnt : 0;

    cards.push({
      yTop: yt,
      yBottom: yb,
      lv: validLv,
      lvConfidence,
      hasOverloadBtn,
      isBright,
    });
  }

  if (cards.length === 0) {
    return { overload: null, warnings: ['未检测到过载等级卡片'] };
  }

  // 6. 全局最大一致递增序列投票：寻找 base ∈ [1..18] 使 cards[i].lv === base + i 命中数最多（平局优先高置信）
  const maxBase = Math.max(1, 18 - cards.length + 1);
  let bestBase = -1;
  let bestHits = 0;
  let bestConfSum = -1;

  for (let base = 1; base <= maxBase; base++) {
    let hits = 0;
    let confSum = 0;
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].lv === base + i) {
        hits++;
        confSum += cards[i].lvConfidence;
      }
    }
    if (hits > bestHits || (hits === bestHits && hits > 0 && confSum > bestConfSum)) {
      bestHits = hits;
      bestConfSum = confSum;
      bestBase = base;
    }
  }

  if (bestBase > 0 && bestHits > 0) {
    for (let i = 0; i < cards.length; i++) {
      cards[i].lv = Math.min(18, bestBase + i);
    }
  }

  // 7. 优先依据「过载」按钮所在卡片判定：按钮位于 Lv.(current+1)
  const btnCard = cards.find((c) => c.hasOverloadBtn);
  if (btnCard && btnCard.lv !== null) {
    return { overload: Math.max(0, Math.min(18, btnCard.lv - 1)), warnings };
  }

  // 8. 无「过载」按钮时，若包含 Lv.18 且为亮色，则为满级 18
  const lv18Card = cards.find((c) => c.lv === 18 && c.isBright);
  if (lv18Card) {
    return { overload: 18, warnings };
  }

  // 9. 兜底：检测明暗交界（最后一张亮卡 Lv.k -> 下一张暗卡 Lv.k+1）
  for (let i = 0; i < cards.length - 1; i++) {
    if (cards[i].isBright && !cards[i + 1].isBright && cards[i].lv !== null) {
      return { overload: cards[i].lv!, warnings };
    }
  }

  // 若全部卡片都是暗色且第一张为 Lv.1，则为 0
  if (cards[0].lv === 1 && !cards[0].isBright) {
    return { overload: 0, warnings };
  }

  warnings.push('未能定位到「过载」按钮或等级分界，请保持在默认过载视图截图');
  return { overload: null, warnings };
}

/**
 * 识别单张双生科技配件截图（支持「配件谐振」页与「双生谐振过载」页）
 */
export function recognizeTechPartScreenshot(
  pixels: Pixels,
): TechScreenshotRecognitionResult {
  const emptySlots: [TechSlotRarity, TechSlotRarity, TechSlotRarity] = [
    'None',
    'None',
    'None',
  ];

  const anchors = detectLayoutAnchors(pixels);
  if (!anchors) {
    return {
      ok: false,
      pageType: 'unknown',
      techId: null,
      mode: null,
      rarity: null,
      slots: emptySlots,
      totalResonance: null,
      assistEnergy: null,
      multiplier: null,
      multChips: null,
      overload: null,
      confidence: 0,
      warnings: [],
      error: '未识别到科技配件详情界面，请上传双生科技配件截图',
    };
  }

  const titleMatch = detectTwinbornMode(pixels, anchors);
  const titleValid =
    titleMatch.score >= TITLE_MIN_SCORE && titleMatch.margin >= TITLE_MIN_MARGIN;

  if (!titleValid) {
    return {
      ok: false,
      pageType: 'unknown',
      techId: null,
      mode: null,
      rarity: null,
      slots: emptySlots,
      totalResonance: null,
      assistEnergy: null,
      multiplier: null,
      multChips: null,
      overload: null,
      confidence: Math.min(1, Math.max(0, titleMatch.score)),
      warnings: [],
      error: '未识别到双生科技配件标题，请上传双生科技配件详情截图',
    };
  }

  const pageType = detectPageType(pixels, anchors, titleValid);
  const { mode, score: modeScore } = titleMatch;
  const techId = MODE_TO_TECH[mode] ?? null;
  const rarity = detectMainRarity(pixels, anchors);

  if (pageType === 'quality') {
    return {
      ok: false,
      pageType,
      techId,
      mode,
      rarity,
      slots: emptySlots,
      totalResonance: null,
      assistEnergy: null,
      multiplier: null,
      multChips: null,
      overload: null,
      confidence: modeScore,
      warnings: [],
      error: '当前为「品质技能」页，请切换到中间「配件谐振」或右侧「过载」页截图',
    };
  }

  if (pageType === 'unknown') {
    return {
      ok: false,
      pageType,
      techId,
      mode,
      rarity,
      slots: emptySlots,
      totalResonance: null,
      assistEnergy: null,
      multiplier: null,
      multChips: null,
      overload: null,
      confidence: modeScore,
      warnings: [],
      error: '未能识别页面页签，请确保截图完整包含底部数值栏',
    };
  }

  const slotInfos: [SlotVisualInfo, SlotVisualInfo, SlotVisualInfo] = [
    detectSlotVisual(pixels, anchors, 0),
    detectSlotVisual(pixels, anchors, 1),
    detectSlotVisual(pixels, anchors, 2),
  ];

  if (pageType === 'resonance') {
    const u = anchors.unitScale;
    const brightOffset = Math.max(-25, Math.min(25, anchors.panelHeaderLuma - REF_NOMINAL_PANEL_LUMA));
    const boxY0 = (anchors.bottomBarY ?? anchors.panelTop + 438 * u) + 5 * u;
    const boxY1 = (anchors.bottomBarY ?? anchors.panelTop + 438 * u) + 34 * u;

    const totalBox = readBoxNumber(
      pixels,
      refX(anchors, 19),
      boxY0,
      refX(anchors, 109),
      boxY1,
      false,
      u,
      brightOffset,
    );
    const assistBox = readBoxNumber(
      pixels,
      refX(anchors, 132),
      boxY0,
      refX(anchors, 232),
      boxY1,
      false,
      u,
      brightOffset,
    );
    const multBox = readBoxNumber(
      pixels,
      refX(anchors, 251),
      boxY0,
      refX(anchors, 350),
      boxY1,
      true,
      u,
      brightOffset,
    );

    const reconciled = reconcileSlotsAndResonance(
      slotInfos,
      totalBox,
      assistBox,
      multBox,
    );

    return {
      ok: reconciled.ok && techId !== null,
      pageType,
      techId,
      mode,
      rarity,
      slots: reconciled.slots,
      totalResonance: reconciled.totalResonance,
      assistEnergy: reconciled.assistEnergy,
      multiplier: reconciled.multiplier,
      multChips: reconciled.multChips,
      overload: null,
      confidence: Math.min(1, Math.max(0, modeScore)),
      warnings: reconciled.warnings,
      error: reconciled.ok ? undefined : '未能清晰读取底部谐振能量数字，请重拍清晰截图',
    };
  }

  // pageType === 'overload'
  const ovRes = detectOverloadLevel(pixels, anchors);
  const ok = techId !== null && ovRes.overload !== null;
  return {
    ok,
    pageType,
    techId,
    mode,
    rarity,
    slots: [
      slotInfos[0].predicted,
      slotInfos[1].predicted,
      slotInfos[2].predicted,
    ],
    totalResonance: null,
    assistEnergy: null,
    multiplier: null,
    multChips: null,
    overload: ovRes.overload,
    confidence: Math.min(1, Math.max(0, modeScore)),
    warnings: ovRes.warnings,
    error: ok ? undefined : ovRes.warnings[0] ?? '未能识别到过载等级',
  };
}

/**
 * 合并多张识别结果（支持同一配件同时上传「配件谐振」图 + 「双生谐振过载」图，也支持批量多配件混合上传）
 * 规则：仅上传谐振页时省略 overload（保持 undefined），由调用方对新配件默认 0、已有配件保留原过载并按新能量夹紧
 */
export function mergeTechScreenshotResults(
  results: ReadonlyArray<TechScreenshotRecognitionResult>,
): MergedTechRecognitionBatch {
  const byTech = new Map<
    TechPartId,
    {
      res?: TechScreenshotRecognitionResult;
      ov?: TechScreenshotRecognitionResult;
      latest?: TechScreenshotRecognitionResult;
      modes: Set<TwinbornModeId>;
      resCount: number;
      ovCount: number;
      conflictWarnings: string[];
    }
  >();
  const errors: string[] = [];
  let failedCount = 0;

  for (const r of results) {
    if (!r.ok || !r.techId) {
      failedCount++;
      if (r.error) errors.push(r.error);
      continue;
    }
    const meta = TECH_PART_META[r.techId];
    const bucket = byTech.get(r.techId) ?? {
      modes: new Set<TwinbornModeId>(),
      resCount: 0,
      ovCount: 0,
      conflictWarnings: [],
    };
    if (r.mode) {
      if (bucket.modes.size > 0 && !bucket.modes.has(r.mode)) {
        const prevModes = Array.from(bucket.modes).join(' / ');
        bucket.conflictWarnings.push(
          `同一配件（${meta.cn}）混传了不同形态截图（${prevModes} vs ${r.mode}），已以最新截图为准`,
        );
      }
      bucket.modes.add(r.mode);
    }
    if (r.pageType === 'resonance') {
      if (bucket.resCount >= 1) {
        bucket.conflictWarnings.push(
          `同一配件（${meta.cn}）上传了多张谐振能量截图，已以最新截图为准`,
        );
      }
      bucket.resCount++;
      bucket.res = r;
    } else if (r.pageType === 'overload') {
      if (bucket.ovCount >= 1) {
        bucket.conflictWarnings.push(
          `同一配件（${meta.cn}）上传了多张过载等级截图，已以最新截图为准`,
        );
      }
      bucket.ovCount++;
      bucket.ov = r;
    }
    bucket.latest = r;
    byTech.set(r.techId, bucket);
  }

  const parts: MergedTechPartPatch[] = [];
  for (const [techId, { res, ov, latest, conflictWarnings }] of byTech.entries()) {
    const primary = latest ?? res ?? ov;
    if (!primary) continue;

    const meta = TECH_PART_META[techId];
    const mode = primary.mode ?? res?.mode ?? ov?.mode ?? meta.defaultMode;
    const rarity = primary.rarity ?? res?.rarity ?? ov?.rarity ?? 'Legend';
    const warnings = [
      ...(res?.warnings ?? []),
      ...(ov?.warnings ?? []),
      ...conflictWarnings,
    ];

    const patch: Partial<TechEntryConfig> = res
      ? {
          deployed: true,
          manualAssist: true,
          mode,
          rarity,
          slots: res.slots,
        }
      : {
          // 仅上传过载截图时，保留已有辅助槽位、芯片倍率与谐振能量，避免未校验的视觉槽位覆盖能量导致过载被上限夹紧
          deployed: true,
          mode,
          rarity,
        };

    if (ov && ov.overload !== null) {
      patch.overload = ov.overload;
    }

    if (res) {
      if (res.multChips !== null) patch.multChips = res.multChips;
      if (res.totalResonance !== null) patch.resonance = res.totalResonance;
    }

    parts.push({
      techId,
      patch,
      hasResonancePage: Boolean(res),
      hasOverloadPage: Boolean(ov),
      warnings,
    });
  }

  return { parts, failedCount, errors };
}

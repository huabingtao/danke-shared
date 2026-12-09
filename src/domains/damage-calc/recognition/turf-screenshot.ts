/**
 * 《弹壳特攻队》「公会月矿领地」截图纯视觉离线识别器（纯 TypeScript，零外部依赖，兼容微信小程序离屏画布）
 *
 * 识别游戏内「公会月矿领地」六边形棋盘截图中的 8 个战斗属性基地等级（Lv0 ~ Lv6）：
 * - 装备攻击 I / II (atkEquipPercent[0..1])
 * - 特工攻击 I / II (atkHeroPercent[0..1])
 * - 远征首领增伤 I ~ IV (lme1Damage[0..3])
 */

import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  TURF_TIERS,
  type TurfStatKey,
} from '../constants/guild-database';

export interface GuildTurfSlotRecognition {
  stat: TurfStatKey;
  slotIndex: number;
  tier: number;
  value: number;
  confidence: number;
}

export interface GuildTurfScreenshotResult {
  ok: boolean;
  turf?: Record<TurfStatKey, number[]>;
  slots?: GuildTurfSlotRecognition[];
  recognizedCount: number;
  error?: string;
}

interface TurfSlotCoord {
  stat: TurfStatKey;
  slotIndex: number;
  /** SIO 200x200 棋盘坐标系 X */
  sx: number;
  /** SIO 200x200 棋盘坐标系 Y */
  sy: number;
}

/**
 * 与 SIO `turf_help_bg` 1:1 对应的 8 个月矿基地坐标（200×200 坐标系，中心 100,100）
 */
const SIO_TURF_SLOT_COORDS: readonly TurfSlotCoord[] = [
  { stat: 'atkEquipPercent', slotIndex: 0, sx: 147.4, sy: 72.2 },
  { stat: 'atkEquipPercent', slotIndex: 1, sx: 52.6, sy: 152.7 },
  { stat: 'atkHeroPercent', slotIndex: 0, sx: 76.3, sy: 112.2 },
  { stat: 'atkHeroPercent', slotIndex: 1, sx: 99.8, sy: 18.4 },
  { stat: 'lme1Damage', slotIndex: 0, sx: 123.7, sy: 85.7 },
  { stat: 'lme1Damage', slotIndex: 1, sx: 52.6, sy: 125.7 },
  { stat: 'lme1Damage', slotIndex: 2, sx: 171.1, sy: 58.6 },
  { stat: 'lme1Damage', slotIndex: 3, sx: 171.2, sy: 139.2 },
  { stat: 'lme2Damage', slotIndex: 0, sx: 76.3, sy: 85.7 },
  { stat: 'lme2Damage', slotIndex: 1, sx: 147.4, sy: 125.7 },
  { stat: 'lme2Damage', slotIndex: 2, sx: 28.9, sy: 58.6 },
  { stat: 'lme2Damage', slotIndex: 3, sx: 28.8, sy: 139.2 },
];

/**
 * SIO 7 阶领地品质底色 RGB（Lv0 ~ Lv6）
 */
const TURF_TIER_RGB: readonly [number, number, number][] = [
  [0x56, 0x69, 0x75], // Lv0 未激活灰蓝
  [0x77, 0x80, 0x87], // Lv1 银灰
  [0x13, 0x80, 0x0a], // Lv2 翠绿
  [0x10, 0x44, 0xac], // Lv3 蔚蓝
  [0x84, 0x05, 0xc5], // Lv4 魅紫
  [0xe5, 0x71, 0x00], // Lv5 耀橙
  [0xa8, 0x0f, 0x28], // Lv6 传奇红
];

function classifyTurfPixel(r: number, g: number, b: number): number {
  let bestLv = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let lv = 0; lv < TURF_TIER_RGB.length; lv++) {
    const [tr, tg, tb] = TURF_TIER_RGB[lv];
    const d = (r - tr) * (r - tr) + (g - tg) * (g - tg) + (b - tb) * (b - tb);
    if (d < bestDist) {
      bestDist = d;
      bestLv = lv;
    }
  }
  return bestLv;
}

interface HexBoardBox {
  cx: number;
  cy: number;
  boardW: number;
}

/**
 * 在截图中定位「公会月矿领地」外围金色六边形边框的中心与宽度
 */
function detectHexBoardBox(pixels: Pixels): HexBoardBox | null {
  const { width: w, height: h, data } = pixels;
  const yStart = Math.floor(h * 0.24);
  const yEnd = Math.floor(h * 0.88);
  const minRowSpan = w * 0.55;

  const rowSpans: { y: number; x0: number; x1: number; span: number }[] = [];
  let maxSpan = 0;

  for (let y = yStart; y < yEnd; y++) {
    let firstX = -1;
    let lastX = -1;
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = rowOff + x * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > 175 && g > 115 && g < 168 && b < 68) {
        if (firstX < 0) firstX = x;
        lastX = x;
      }
    }
    if (firstX >= 0) {
      const span = lastX - firstX;
      if (span >= minRowSpan) {
        rowSpans.push({ y, x0: firstX, x1: lastX, span });
        if (span > maxSpan) maxSpan = span;
      }
    }
  }

  if (rowSpans.length < 10 || maxSpan < minRowSpan) {
    return null;
  }

  const threshold = maxSpan * 0.96;
  let sumCx = 0;
  let sumCy = 0;
  let sumW = 0;
  let count = 0;

  for (const row of rowSpans) {
    if (row.span >= threshold) {
      sumCx += (row.x0 + row.x1) * 0.5;
      sumCy += row.y;
      sumW += row.span;
      count++;
    }
  }

  if (count < 4) return null;

  return {
    cx: sumCx / count,
    cy: sumCy / count,
    boardW: sumW / count,
  };
}

/**
 * 识别「公会月矿领地」截图中的 8 个属性基地等级
 */
export function recognizeGuildTurfScreenshot(pixels: Pixels): GuildTurfScreenshotResult {
  if (!pixels || pixels.width < 120 || pixels.height < 160 || !pixels.data?.length) {
    return { ok: false, recognizedCount: 0, error: '图片尺寸过小或无效' };
  }

  const box = detectHexBoardBox(pixels);
  if (!box) {
    return {
      ok: false,
      recognizedCount: 0,
      error: '未检测到公会月矿领地棋盘，请上传完整的领地界面截图',
    };
  }

  const { width: w, height: h, data } = pixels;
  const scale = box.boardW / 190.0;
  const rad = Math.max(8, Math.round(8.0 * scale));
  const minR2 = (rad * 0.45) * (rad * 0.45);
  const maxR2 = rad * rad;
  const step = Math.max(1, Math.round(rad / 9));

  const turf: Record<TurfStatKey, number[]> = {
    atkEquipPercent: [0, 0],
    atkHeroPercent: [0, 0],
    lme1Damage: [0, 0, 0, 0],
    lme2Damage: [0, 0, 0, 0],
  };
  const slots: GuildTurfSlotRecognition[] = [];

  for (const slot of SIO_TURF_SLOT_COORDS) {
    const px = Math.round(box.cx + (slot.sx - 100.0) * scale);
    const py = Math.round(box.cy + (slot.sy - 100.0) * scale);

    const tiers = TURF_TIERS[slot.stat][slot.slotIndex];
    const maxTierIdx = tiers.length - 1;
    const votes = new Int32Array(7);
    let totalVotes = 0;

    for (let oy = -rad; oy <= rad; oy += step) {
      const sy = py + oy;
      if (sy < 0 || sy >= h) continue;
      for (let ox = -rad; ox <= rad; ox += step) {
        const d2 = ox * ox + oy * oy;
        if (d2 < minR2 || d2 > maxR2) continue;
        const sx = px + ox;
        if (sx < 0 || sx >= w) continue;

        const idx = (sy * w + sx) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        // 跳过白色图标与描边黑线
        if ((r > 195 && g > 195 && b > 195) || (r < 45 && g < 45 && b < 45)) {
          continue;
        }
        // 跳过图标上的亮绿色角标
        if (g > 165 && r < 90 && b < 90) {
          continue;
        }

        const lv = classifyTurfPixel(r, g, b);
        votes[lv]++;
        totalVotes++;
      }
    }

    let bestLv = 0;
    let bestVotes = -1;
    for (let lv = 0; lv <= maxTierIdx; lv++) {
      if (votes[lv] > bestVotes) {
        bestVotes = votes[lv];
        bestLv = lv;
      }
    }

    const value = tiers[bestLv] ?? 0;
    turf[slot.stat][slot.slotIndex] = value;
    slots.push({
      stat: slot.stat,
      slotIndex: slot.slotIndex,
      tier: bestLv,
      value,
      confidence: totalVotes > 0 ? bestVotes / totalVotes : 0,
    });
  }

  return {
    ok: true,
    turf,
    slots,
    recognizedCount: slots.length,
  };
}

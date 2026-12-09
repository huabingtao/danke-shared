/**
 * 《弹壳特攻队》异世宠物截图纯视觉离线识别器（纯 TypeScript，零外部依赖，兼容微信小程序离屏画布）
 *
 * 支持两种游戏原生弹窗截图：
 * 1. 图1「异世宠物觉醒」总览弹窗：识别全部 7 只异世宠物的金/红觉醒星级（0..10★）
 * 2. 图2 单个异世宠物详情弹窗：识别宠物种类（7选1）+ 4 个助战技能槽（7种增伤被动或空槽）
 */

import type { Pixels } from '../../tidemyst/recognition/pixels';
import {
  type XenoPetId,
  type XenoSkillId,
} from '../constants/pet-database';
import type { XenoSkillTuple } from '../engine/pet-eval';
import {
  PET_AVATAR_TEMPLATES,
  PET_AVATAR_TEMPLATE_SIZE,
  PET_SKILL_TEMPLATES,
  PET_SKILL_TEMPLATE_SIZE,
} from './pet-icon-templates';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64(b64: string): Uint8Array {
  const clean = b64.replace(/=+$/, '');
  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_CHARS.indexOf(clean[i]);
    const b = BASE64_CHARS.indexOf(clean[i + 1]);
    const c = i + 2 < clean.length ? BASE64_CHARS.indexOf(clean[i + 2]) : 0;
    const d = i + 3 < clean.length ? BASE64_CHARS.indexOf(clean[i + 3]) : 0;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (p < outLen) out[p++] = (triple >> 16) & 255;
    if (p < outLen) out[p++] = (triple >> 8) & 255;
    if (p < outLen) out[p++] = triple & 255;
  }
  return out;
}

interface DecodedPetTemplate {
  id: XenoPetId;
  mask: Uint8Array;
  rgb: Uint8Array;
}

interface DecodedSkillTemplate {
  skillId: XenoSkillId | null;
  name: string;
  rgb: Uint8Array;
}

let cachedPetTemplates: DecodedPetTemplate[] | null = null;
let cachedSkillTemplates: DecodedSkillTemplate[] | null = null;

function getPetTemplates(): DecodedPetTemplate[] {
  if (cachedPetTemplates) return cachedPetTemplates;
  const totalPixels = PET_AVATAR_TEMPLATE_SIZE * PET_AVATAR_TEMPLATE_SIZE;
  const maskByteLen = Math.ceil(totalPixels / 8);
  cachedPetTemplates = PET_AVATAR_TEMPLATES.map(([id, b64]) => {
    const raw = decodeBase64(b64);
    const mask = new Uint8Array(totalPixels);
    for (let i = 0; i < totalPixels; i++) {
      const byte = raw[i >> 3];
      const bit = 7 - (i & 7);
      mask[i] = (byte >> bit) & 1;
    }
    const rgb = raw.subarray(maskByteLen);
    return { id, mask, rgb };
  });
  return cachedPetTemplates;
}

function getSkillTemplates(): DecodedSkillTemplate[] {
  if (cachedSkillTemplates) return cachedSkillTemplates;
  cachedSkillTemplates = PET_SKILL_TEMPLATES.map(([skillId, name, b64]) => ({
    skillId,
    name,
    rgb: decodeBase64(b64),
  }));
  return cachedSkillTemplates;
}

interface BannerBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pw: number;
}

function isYellowBannerPixel(r: number, g: number, b: number): boolean {
  return r > 205 && g > 155 && b < 85 && r - b > 130;
}

function findYellowHeaderBanner(pixels: Pixels): BannerBox | null {
  const { width, height, data } = pixels;
  if (width < 120 || height < 200) return null;

  const yStart = Math.floor(height * 0.2);
  const yEnd = Math.floor(height * 0.72);
  let bestStart = -1;
  let bestEnd = -1;
  let curStart = -1;

  for (let y = yStart; y <= yEnd; y++) {
    let yellowCount = 0;
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      if (isYellowBannerPixel(data[idx], data[idx + 1], data[idx + 2])) {
        yellowCount++;
      }
    }
    const frac = yellowCount / width;
    if (frac > 0.45) {
      if (curStart < 0) curStart = y;
    } else if (curStart >= 0) {
      if (y - 1 - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = y - 1;
      }
      curStart = -1;
    }
  }
  if (curStart >= 0 && yEnd - curStart > bestEnd - bestStart) {
    bestStart = curStart;
    bestEnd = yEnd;
  }

  if (bestStart < 0 || bestEnd - bestStart < Math.max(8, Math.floor(width * 0.04))) {
    return null;
  }

  // 采样横幅上下 20% 边缘行（避开中间白色中文标题文字）以精确锁定左右边界
  const edgeThickness = Math.max(3, Math.floor((bestEnd - bestStart) * 0.2));
  let x0 = width;
  let x1 = -1;
  for (let x = 0; x < width; x++) {
    let hit = false;
    for (let dy = 0; dy < edgeThickness; dy++) {
      const yTop = bestStart + dy;
      const yBot = bestEnd - dy;
      const i1 = (yTop * width + x) * 4;
      const i2 = (yBot * width + x) * 4;
      if (
        isYellowBannerPixel(data[i1], data[i1 + 1], data[i1 + 2]) ||
        isYellowBannerPixel(data[i2], data[i2 + 1], data[i2 + 2])
      ) {
        hit = true;
        break;
      }
    }
    if (hit) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
    }
  }

  const pw = x1 - x0;
  if (pw < width * 0.55) return null;
  return { x0, y0: bestStart, x1, y1: bestEnd, pw };
}

function sampleBilinearRgb(
  pixels: Pixels,
  fx: number,
  fy: number,
): [number, number, number] {
  const { width, height, data } = pixels;
  const cx = Math.max(0, Math.min(width - 1, fx));
  const cy = Math.max(0, Math.min(height - 1, fy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  return [
    data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11,
    data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11,
    data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11,
  ];
}

function classifyStarAt(
  pixels: Pixels,
  cx: number,
  cy: number,
  radius: number,
): 'gold' | 'red' | 'empty' {
  const { width, height, data } = pixels;
  const ix0 = Math.max(0, Math.floor(cx - radius));
  const iy0 = Math.max(0, Math.floor(cy - radius));
  const ix1 = Math.min(width - 1, Math.ceil(cx + radius));
  const iy1 = Math.min(height - 1, Math.ceil(cy + radius));

  let goldVotes = 0;
  let redVotes = 0;
  let total = 0;

  for (let y = iy0; y <= iy1; y++) {
    const rowOff = y * width * 4;
    for (let x = ix0; x <= ix1; x++) {
      const idx = rowOff + x * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      total++;
      if (r > 195 && g > 145 && b < 85 && r - b > 115) {
        goldVotes++;
      } else if (r > 185 && g < 125 && b > 55 && b < 165 && r - g > 75) {
        redVotes++;
      }
    }
  }

  if (total === 0) return 'empty';
  const minVotes = Math.max(2, Math.floor(total * 0.15));
  if (redVotes >= minVotes && redVotes >= goldVotes) return 'red';
  if (goldVotes >= minVotes) return 'gold';
  return 'empty';
}

const AWAKENING_GRID_PET_ORDER: readonly XenoPetId[] = [
  'Crucker',
  'Capy',
  'Puffo',
  'King Blizzblast',
  'Nutjob',
  'Gourmeow',
  'Umbral Soul',
];

export interface PetAwakeningRecognitionResult {
  ok: boolean;
  stars: Partial<Record<XenoPetId, number>>;
  recognizedCount: number;
  error?: string;
}

/**
 * 识别图1「异世宠物觉醒」总览弹窗截图，提取全部 7 只异世宠物的金/红觉醒星级（0..10★）
 */
export function recognizePetAwakeningScreenshot(
  pixels: Pixels,
): PetAwakeningRecognitionResult {
  const banner = findYellowHeaderBanner(pixels);
  if (!banner) {
    return {
      ok: false,
      stars: {},
      recognizedCount: 0,
      error: '未检测到「异世宠物觉醒」弹窗，请上传完整的游戏觉醒截图',
    };
  }

  const { x0, y1, pw } = banner;
  const rowOffsets = [0.3028, 0.6282];
  const colStride = 0.2453;
  const firstStarDx = 0.0506;
  const starPitch = 0.04095;
  const sampleRadius = Math.max(2, pw * 0.011);

  const stars: Partial<Record<XenoPetId, number>> = {};
  let recognizedCount = 0;

  for (let i = 0; i < AWAKENING_GRID_PET_ORDER.length; i++) {
    const petId = AWAKENING_GRID_PET_ORDER[i];
    const row = Math.floor(i / 4);
    const col = i % 4;
    const baseY = y1 + rowOffsets[row] * pw;
    const baseX = x0 + (firstStarDx + col * colStride) * pw;

    let goldCount = 0;
    let redCount = 0;
    for (let s = 0; s < 5; s++) {
      const sx = baseX + s * starPitch * pw;
      const cls = classifyStarAt(pixels, sx, baseY, sampleRadius);
      if (cls === 'red') redCount++;
      else if (cls === 'gold') goldCount++;
    }

    const level = redCount > 0 ? Math.min(10, 5 + redCount) : Math.min(5, goldCount);
    stars[petId] = level;
    recognizedCount++;
  }

  return {
    ok: true,
    stars,
    recognizedCount,
  };
}

function matchPetAvatarInBox(
  pixels: Pixels,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
): { petId: XenoPetId; diff: number } {
  const templates = getPetTemplates();
  const sz = PET_AVATAR_TEMPLATE_SIZE;
  const w = rx1 - rx0;
  const h = ry1 - ry0;
  const shiftStep = Math.max(1, w * 0.03);

  let bestPet: XenoPetId = templates[0].id;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (let sy = -1; sy <= 1; sy++) {
    for (let sx = -1; sx <= 1; sx++) {
      const ox = rx0 + sx * shiftStep;
      const oy = ry0 + sy * shiftStep;
      const sampled = new Float32Array(sz * sz * 3);
      for (let y = 0; y < sz; y++) {
        const py = oy + ((y + 0.5) / sz) * h;
        for (let x = 0; x < sz; x++) {
          const px = ox + ((x + 0.5) / sz) * w;
          const [r, g, b] = sampleBilinearRgb(pixels, px, py);
          const off = (y * sz + x) * 3;
          sampled[off] = r;
          sampled[off + 1] = g;
          sampled[off + 2] = b;
        }
      }

      for (const tpl of templates) {
        let sumDiff = 0;
        let count = 0;
        let rgbPtr = 0;
        for (let i = 0; i < sz * sz; i++) {
          if (!tpl.mask[i]) continue;
          const off = i * 3;
          sumDiff +=
            (Math.abs(sampled[off] - tpl.rgb[rgbPtr]) +
              Math.abs(sampled[off + 1] - tpl.rgb[rgbPtr + 1]) +
              Math.abs(sampled[off + 2] - tpl.rgb[rgbPtr + 2])) /
            3;
          rgbPtr += 3;
          count++;
        }
        const avg = count > 0 ? sumDiff / count : 255;
        if (avg < bestDiff) {
          bestDiff = avg;
          bestPet = tpl.id;
        }
      }
    }
  }

  return { petId: bestPet, diff: bestDiff };
}

function matchSkillHexInBox(
  pixels: Pixels,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
): { skillId: XenoSkillId | null; diff: number; hasYellowHex: boolean } {
  const templates = getSkillTemplates();
  const sz = PET_SKILL_TEMPLATE_SIZE;
  const w = rx1 - rx0;
  const h = ry1 - ry0;

  // 先检测格子内是否存在明亮黄色六边形技能底（空槽/未解锁槽为深灰）
  let yellowCount = 0;
  const totalGrid = sz * sz;
  for (let y = 0; y < sz; y++) {
    const py = ry0 + ((y + 0.5) / sz) * h;
    for (let x = 0; x < sz; x++) {
      const px = rx0 + ((x + 0.5) / sz) * w;
      const [r, g, b] = sampleBilinearRgb(pixels, px, py);
      if (r > 210 && g > 170 && b < 75 && r - b > 130) {
        yellowCount++;
      }
    }
  }
  if (yellowCount / totalGrid < 0.14) {
    return { skillId: null, diff: 255, hasYellowHex: false };
  }

  const shiftStep = Math.max(1, w * 0.03);
  let bestSkill: XenoSkillId | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (let sy = -1; sy <= 1; sy++) {
    for (let sx = -1; sx <= 1; sx++) {
      const ox = rx0 + sx * shiftStep;
      const oy = ry0 + sy * shiftStep;
      const sampled = new Float32Array(sz * sz * 3);
      for (let y = 0; y < sz; y++) {
        const py = oy + ((y + 0.5) / sz) * h;
        for (let x = 0; x < sz; x++) {
          const px = ox + ((x + 0.5) / sz) * w;
          const [r, g, b] = sampleBilinearRgb(pixels, px, py);
          const off = (y * sz + x) * 3;
          sampled[off] = r;
          sampled[off + 1] = g;
          sampled[off + 2] = b;
        }
      }

      for (const tpl of templates) {
        let weightedDiff = 0;
        let totalWeight = 0;
        for (let y = 0; y < sz; y++) {
          for (let x = 0; x < sz; x++) {
            // 避开右上角刷新角标遮挡
            if (y < 6 && x >= 14) continue;
            // 右下角子徽章区域（雪花/护盾/共鸣猫/绿色%/毒/虚弱）权重 2.8x
            const weight = y >= 9 && x >= 9 ? 2.8 : 1.0;
            const off = (y * sz + x) * 3;
            const d =
              (Math.abs(sampled[off] - tpl.rgb[off]) +
                Math.abs(sampled[off + 1] - tpl.rgb[off + 1]) +
                Math.abs(sampled[off + 2] - tpl.rgb[off + 2])) /
              3;
            weightedDiff += d * weight;
            totalWeight += weight;
          }
        }
        const score = totalWeight > 0 ? weightedDiff / totalWeight : 255;
        if (score < bestDiff) {
          bestDiff = score;
          bestSkill = tpl.skillId;
        }
      }
    }
  }

  return {
    skillId: bestDiff <= 68 ? bestSkill : null,
    diff: bestDiff,
    hasYellowHex: true,
  };
}

export interface PetDetailRecognitionResult {
  ok: boolean;
  petId: XenoPetId | null;
  skills: XenoSkillTuple;
  avatarDiff: number;
  skillDiffs: [number, number, number, number];
  error?: string;
}

/**
 * 识别图2 单个异世宠物详情截图，提取宠物种类与 4 个助战技能
 */
export function recognizePetDetailScreenshot(
  pixels: Pixels,
): PetDetailRecognitionResult {
  const banner = findYellowHeaderBanner(pixels);
  if (!banner) {
    return {
      ok: false,
      petId: null,
      skills: [null, null, null, null],
      avatarDiff: 255,
      skillDiffs: [255, 255, 255, 255],
      error: '未检测到宠物详情弹窗，请上传完整的游戏宠物详情截图',
    };
  }

  const { x0, y1, pw } = banner;

  // 1. 左上角宠物头像框匹配
  const avatarMatch = matchPetAvatarInBox(
    pixels,
    x0 + 0.045 * pw,
    y1 + 0.055 * pw,
    x0 + 0.235 * pw,
    y1 + 0.245 * pw,
  );

  // 2. 中部 4 个助战技能六边形槽匹配
  const skillCenters = [0.1444, 0.3804, 0.6164, 0.8524] as const;
  const rawMatches = skillCenters.map((cx) =>
    matchSkillHexInBox(
      pixels,
      x0 + (cx - 0.062) * pw,
      y1 + 0.402 * pw,
      x0 + (cx + 0.062) * pw,
      y1 + 0.526 * pw,
    ),
  );

  // 同槽不重复技能（若极少数误判碰撞，保留分差更低/置信度更高的那槽）
  const used = new Map<XenoSkillId, { idx: number; diff: number }>();
  const skills: XenoSkillTuple = [null, null, null, null];
  const skillDiffs: [number, number, number, number] = [255, 255, 255, 255];

  rawMatches.forEach((m, idx) => {
    skillDiffs[idx] = Math.round(m.diff * 10) / 10;
    if (!m.skillId) return;
    const prev = used.get(m.skillId);
    if (!prev) {
      used.set(m.skillId, { idx, diff: m.diff });
      skills[idx] = m.skillId;
    } else if (m.diff < prev.diff) {
      skills[prev.idx] = null;
      used.set(m.skillId, { idx, diff: m.diff });
      skills[idx] = m.skillId;
    }
  });

  if (avatarMatch.diff > 95) {
    return {
      ok: false,
      petId: null,
      skills,
      avatarDiff: Math.round(avatarMatch.diff * 10) / 10,
      skillDiffs,
      error: '未能识别宠物头像，请确认上传的是异世宠物详情界面截图',
    };
  }

  return {
    ok: true,
    petId: avatarMatch.petId,
    skills,
    avatarDiff: Math.round(avatarMatch.diff * 10) / 10,
    skillDiffs,
  };
}

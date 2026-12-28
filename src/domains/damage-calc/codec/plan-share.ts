/**
 * 伤害计算器优化方案分享协议（方案一：纯前端紧凑 URL 安全编码）
 *
 * 统一线缆格式：v1.<moduleCode>.<modulePayload>
 * - 全 ASCII URL 安全字符 [A-Za-z0-9._~-]，避免微信 path % 编码膨胀
 * - 当前已接入模块：gear ('g')；其余模块仅预留协议编码位，后续按相同模式注册即可
 */

import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  type GearSlotType,
  type WhitelistedGearId,
} from '../constants/gear-whitelist';
import type { SurvivorHeroId } from '../constants/hero-database';
import {
  TECH_MAIN_RARITIES,
  TECH_PART_META,
  TECH_SLOT_RARITIES,
  TWINBORN_TECHS,
  type TechMainRarity,
  type TechModeId,
  type TechSlotRarity,
  type TwinbornModeId,
  type TwinbornTechId,
} from '../constants/tech-database';
import type { GearSlotState, LoadoutMap } from '../engine/multiplier';
import type { SioGameMode } from '../types/account-profile';

export type SharedPlanModule = 'gear' | 'tech' | 'survivor' | 'collectible' | 'pet' | 'mount';

export const SHARED_PLAN_VERSION = 'v1';

const MODULE_CODE_MAP: Record<SharedPlanModule, string> = {
  gear: 'g',
  tech: 't',
  survivor: 's',
  collectible: 'c',
  pet: 'p',
  mount: 'm',
};

const GEAR_ID_LIST: readonly WhitelistedGearId[] = [
  'Twin Lance',
  'Armor of Quietus',
  'Evervoid Armor',
  'Judgment Necklace',
  'Voidwaker Emblem',
  'Stardust Sash',
  'Twisting Belt',
  'Moonscar Bracer',
  'Voidwaker Handguards',
  'Glacial Warboots',
];

const GAME_MODE_LIST: readonly SioGameMode[] = ['lme1', 'lme2', 'ee'];

// 仅追加、不重排，确保已分享的旧链接索引永久稳定
const SHARED_TECH_MODE_LIST: readonly TwinbornModeId[] = [
  'Drone Mode',
  'Forcefield Mode',
  'Drill Shot Mode',
  'Rocket Mode',
  'Soccer Mode',
  'Durian Mode',
  'Lightning Mode',
  'Boomerang Mode',
  'Guardian Mode',
  'Laser Mode',
  'Brick Mode',
  'Molotov Mode',
];

const SHARED_HERO_ID_LIST: readonly SurvivorHeroId[] = [
  'Venato',
  'Taloxa',
  'Elaine',
  'Master Yang',
  'Metalia',
  'Joey',
  'Raphael',
  'Leonardo',
  'Loki',
  'Nezha',
  'Vulcan',
  'Donatello',
  'Michelangelo',
  'Splinter',
  'April',
  'Common',
  'King',
  'Tsukuyomi',
  'Catnips',
  'Worm',
  'Wesson',
  'Yelena',
  'Spongebob',
  'Patrick',
  'Sandy',
  'Squidward',
];

export interface SharedGearPlanPayload {
  version: typeof SHARED_PLAN_VERSION;
  module: 'gear';
  gameMode: SioGameMode;
  loadout: LoadoutMap;
}

export interface SharedTechPartItem {
  techId: TwinbornTechId;
  mode: TechModeId;
  rarity: TechMainRarity;
  slots: [TechSlotRarity, TechSlotRarity, TechSlotRarity];
  multChips: number;
  mult: number;
  resonance: number;
  overload: number;
}

export interface SharedTechPlanPayload {
  version: typeof SHARED_PLAN_VERSION;
  module: 'tech';
  gameMode: SioGameMode;
  chipsUsed: number;
  extraLegendsUsed: number;
  passives: {
    exoBracer: boolean;
    ammoThruster: boolean;
  };
  parts: SharedTechPartItem[];
}

export interface SharedSurvivorPlanPayload {
  version: typeof SHARED_PLAN_VERSION;
  module: 'survivor';
  gameMode: SioGameMode;
  mainId: SurvivorHeroId;
  leftSynergyId: SurvivorHeroId;
  rightSynergyId: SurvivorHeroId;
  teamworkIds: SurvivorHeroId[];
  synergyEnabled: boolean;
  synergyLevel: number;
  matrixCores: number;
  matrixLevel: number;
  awakeningCoresUsed: number;
  stars: Record<SurvivorHeroId, number>;
}

export type SharedPlanPayload =
  | SharedGearPlanPayload
  | SharedTechPlanPayload
  | SharedSurvivorPlanPayload;

export interface PlanShareTitleContext {
  module: SharedPlanModule;
  gameMode: SioGameMode;
  cores?: number;
  chaosStars?: number;
  transmuteCores?: number;
  chipsUsed?: number;
  eternalCount?: number;
  legendCount?: number;
  extraLegendsUsed?: number;
  awakeningCores?: number;
  lineupCode?: string;
  mainHeroName?: string;
  deltaMedals?: number | null;
  gainPercent?: number | null;
}

/**
 * 将「主战 + 左协同 + 右协同」星级转为 3 位觉醒星缩写（如 741 / 800 / 543）：
 * - 第 1 位固定主战；
 * - 后 2 位左右协同按觉醒星从高到低排列（位置对称等价，保证同配置唯一）；
 * - 未觉醒（≤ 6 星）记作 0。
 */
export function formatSurvivorLineupCode(
  mainStars: number,
  leftStars: number,
  rightStars: number,
): string {
  const toAw = (stars: number) => {
    if (!Number.isFinite(stars) || stars <= 6) return 0;
    return Math.max(0, Math.floor(stars - 6));
  };
  const m = toAw(mainStars);
  const syn = [toAw(leftStars), toAw(rightStars)].sort((a, b) => b - a);
  return `${m}${syn[0]}${syn[1]}`;
}

function clampInt(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min;
  return Math.max(min, Math.min(max, Math.round(raw)));
}

function parseNonNegInt(token: string | undefined): number | null {
  if (token === undefined || token === '') return 0;
  if (!/^\d+$/.test(token)) return null;
  const n = Number(token);
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

function encodeGearSlot(slotState: GearSlotState): string {
  const gearIdx = GEAR_ID_LIST.indexOf(slotState.gearId);
  if (gearIdx < 0) return '0';
  const nums = [
    gearIdx,
    clampInt(slotState.e, 0, 5),
    clampInt(slotState.v, 0, 5),
    clampInt(slotState.c, 0, 10),
    clampInt(slotState.x, 0, 13),
    clampInt(slotState.baseAf, 0, 3),
    slotState.stashChaos ? 1 : 0,
    typeof slotState.transmuteEffect === 'number' && slotState.transmuteEffect >= 0
      ? clampInt(slotState.transmuteEffect + 1, 1, 3)
      : 0,
    typeof slotState.transmuteCondition === 'number' && slotState.transmuteCondition >= 0
      ? clampInt(slotState.transmuteCondition + 1, 1, 20)
      : 0,
  ];
  while (nums.length > 1 && nums[nums.length - 1] === 0) {
    nums.pop();
  }
  return nums.join('-');
}

function decodeGearSlot(slot: GearSlotType, token: string): GearSlotState | null {
  if (!token) return null;
  const parts = token.split('-');
  if (parts.length > 9) return null;

  const gearIdx = parseNonNegInt(parts[0]);
  if (gearIdx === null || gearIdx < 0 || gearIdx >= GEAR_ID_LIST.length) return null;
  const gearId = GEAR_ID_LIST[gearIdx];
  const gearDef = WHITELISTED_GEARS[gearId];
  if (!gearDef || gearDef.slot !== slot) return null;

  const e = parseNonNegInt(parts[1]);
  const v = parseNonNegInt(parts[2]);
  const c = parseNonNegInt(parts[3]);
  const x = parseNonNegInt(parts[4]);
  const baseAf = parseNonNegInt(parts[5]);
  const stashFlag = parseNonNegInt(parts[6]);
  const tEffPlus1 = parseNonNegInt(parts[7]);
  const tCondPlus1 = parseNonNegInt(parts[8]);

  if (
    e === null ||
    v === null ||
    c === null ||
    x === null ||
    baseAf === null ||
    stashFlag === null ||
    tEffPlus1 === null ||
    tCondPlus1 === null
  ) {
    return null;
  }

  const state: GearSlotState = {
    slot,
    gearId,
    e: clampInt(e, 0, 5),
    v: clampInt(v, 0, 5),
    c: clampInt(c, 0, 10),
    x: clampInt(x, 0, 13),
    baseAf: clampInt(baseAf, 0, 3),
  };
  if (stashFlag > 0 && gearDef.rarity === 'S') {
    state.stashChaos = true;
  }
  if (tEffPlus1 > 0 && gearDef.rarity === 'SS') {
    state.transmuteEffect = clampInt(tEffPlus1 - 1, 0, 2);
  }
  if (tCondPlus1 > 0 && gearDef.rarity === 'SS') {
    state.transmuteCondition = clampInt(tCondPlus1 - 1, 0, 19);
  }
  return state;
}

function encodeTechPart(part: SharedTechPartItem): string {
  const techIdx = TWINBORN_TECHS.indexOf(part.techId);
  const modeIdx = SHARED_TECH_MODE_LIST.indexOf(part.mode as TwinbornModeId);
  const rarityIdx = TECH_MAIN_RARITIES.indexOf(part.rarity);
  if (techIdx < 0 || modeIdx < 0 || rarityIdx < 0) return '';
  const s0 = Math.max(0, TECH_SLOT_RARITIES.indexOf(part.slots[0]));
  const s1 = Math.max(0, TECH_SLOT_RARITIES.indexOf(part.slots[1]));
  const s2 = Math.max(0, TECH_SLOT_RARITIES.indexOf(part.slots[2]));
  const multX10 = clampInt(Math.round((part.mult || 0) * 10), 0, 1000);
  const nums = [
    techIdx,
    modeIdx,
    rarityIdx,
    s0,
    s1,
    s2,
    clampInt(part.multChips, 0, 9999),
    multX10,
    clampInt(part.resonance, 0, 99999),
    clampInt(part.overload, 0, 99),
  ];
  while (nums.length > 3 && nums[nums.length - 1] === 0) {
    nums.pop();
  }
  return nums.join('-');
}

function decodeTechPart(token: string): SharedTechPartItem | null {
  if (!token) return null;
  const parts = token.split('-');
  if (parts.length < 3 || parts.length > 10) return null;
  const nums = parts.map((p) => parseNonNegInt(p));
  if (nums.some((n) => n === null)) return null;
  const [
    techIdx,
    modeIdx,
    rarityIdx,
    s0 = 0,
    s1 = 0,
    s2 = 0,
    multChips = 0,
    multX10 = 10,
    resonance = 0,
    overload = 0,
  ] = nums as number[];
  if (techIdx < 0 || techIdx >= TWINBORN_TECHS.length) return null;
  if (modeIdx < 0 || modeIdx >= SHARED_TECH_MODE_LIST.length) return null;
  if (rarityIdx < 0 || rarityIdx >= TECH_MAIN_RARITIES.length) return null;
  const techId = TWINBORN_TECHS[techIdx];
  const mode = SHARED_TECH_MODE_LIST[modeIdx];
  if (!TECH_PART_META[techId].modes.includes(mode)) return null;
  const slotAt = (idx: number): TechSlotRarity =>
    idx >= 0 && idx < TECH_SLOT_RARITIES.length ? TECH_SLOT_RARITIES[idx] : 'None';
  return {
    techId,
    mode,
    rarity: TECH_MAIN_RARITIES[rarityIdx],
    slots: [slotAt(s0), slotAt(s1), slotAt(s2)],
    multChips: clampInt(multChips, 0, 9999),
    mult: Math.max(0, multX10 / 10),
    resonance: clampInt(resonance, 0, 99999),
    overload: clampInt(overload, 0, 99),
  };
}

export function encodeSharedPlan(payload: SharedPlanPayload): string {
  const code = MODULE_CODE_MAP[payload.module];
  const gmIdx = Math.max(0, GAME_MODE_LIST.indexOf(payload.gameMode));

  if (payload.module === 'gear') {
    const slotsEncoded = GEAR_SLOT_ORDER.map((slot) => encodeGearSlot(payload.loadout[slot])).join('~');
    return `${SHARED_PLAN_VERSION}.${code}.${gmIdx}.${slotsEncoded}`;
  }

  if (payload.module === 'tech') {
    const partsEncoded = payload.parts
      .map((p) => encodeTechPart(p))
      .filter((s) => s.length > 0)
      .join('~');
    const passiveBits =
      (payload.passives.exoBracer ? 1 : 0) | (payload.passives.ammoThruster ? 2 : 0);
    const meta = `${clampInt(payload.chipsUsed, 0, 9999)}-${clampInt(payload.extraLegendsUsed, 0, 999)}`;
    return `${SHARED_PLAN_VERSION}.${code}.${gmIdx}.${partsEncoded}.${passiveBits}.${meta}`;
  }

  if (payload.module === 'survivor') {
    const mainIdx = SHARED_HERO_ID_LIST.indexOf(payload.mainId);
    const leftIdx = SHARED_HERO_ID_LIST.indexOf(payload.leftSynergyId);
    const rightIdx = SHARED_HERO_ID_LIST.indexOf(payload.rightSynergyId);
    if (mainIdx < 0 || leftIdx < 0 || rightIdx < 0) {
      throw new Error('Invalid survivor hero id for share encoding');
    }
    const harmony = `${payload.synergyEnabled ? 1 : 0}-${clampInt(payload.synergyLevel, 0, 999)}`;
    const lineup = `${mainIdx}-${leftIdx}-${rightIdx}`;
    const teamwork = payload.teamworkIds
      .map((id) => SHARED_HERO_ID_LIST.indexOf(id))
      .filter((idx) => idx >= 0)
      .slice(0, 4)
      .join('-');
    const matrix = `${clampInt(payload.matrixCores, 0, 99999)}-${clampInt(payload.matrixLevel, 0, 999)}-${clampInt(payload.awakeningCoresUsed, 0, 9999)}`;
    const starPairs: string[] = [];
    for (let i = 0; i < SHARED_HERO_ID_LIST.length; i += 1) {
      const heroId = SHARED_HERO_ID_LIST[i];
      const st = clampInt(payload.stars[heroId] ?? 0, 0, 20);
      if (st > 0) {
        starPairs.push(`${i}-${st}`);
      }
    }
    return `${SHARED_PLAN_VERSION}.${code}.${gmIdx}.${harmony}.${lineup}.${teamwork}.${matrix}.${starPairs.join('~')}`;
  }

  throw new Error(`Unsupported shared plan module: ${String((payload as { module?: string }).module)}`);
}

export function decodeSharedPlan(raw: string | undefined | null): SharedPlanPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return null;

  const segments = trimmed.split('.');
  if (segments.length < 4) return null;
  const [version, moduleCode] = segments;
  if (version !== SHARED_PLAN_VERSION) return null;

  if (moduleCode === MODULE_CODE_MAP.gear) {
    if (segments.length !== 4) return null;
    const gmIdx = parseNonNegInt(segments[2]);
    if (gmIdx === null || gmIdx < 0 || gmIdx >= GAME_MODE_LIST.length) return null;
    const slotTokens = segments[3].split('~');
    if (slotTokens.length !== GEAR_SLOT_ORDER.length) return null;

    const loadout = {} as LoadoutMap;
    for (let i = 0; i < GEAR_SLOT_ORDER.length; i++) {
      const slot = GEAR_SLOT_ORDER[i];
      const decoded = decodeGearSlot(slot, slotTokens[i]);
      if (!decoded) return null;
      loadout[slot] = decoded;
    }

    return {
      version: SHARED_PLAN_VERSION,
      module: 'gear',
      gameMode: GAME_MODE_LIST[gmIdx],
      loadout,
    };
  }

  if (moduleCode === MODULE_CODE_MAP.tech) {
    if (segments.length !== 6) return null;
    const gmIdx = parseNonNegInt(segments[2]);
    if (gmIdx === null || gmIdx < 0 || gmIdx >= GAME_MODE_LIST.length) return null;
    const partTokens = segments[3] ? segments[3].split('~') : [];
    const parts: SharedTechPartItem[] = [];
    for (const token of partTokens) {
      const decoded = decodeTechPart(token);
      if (!decoded) return null;
      parts.push(decoded);
    }
    if (parts.length === 0 || parts.length > TWINBORN_TECHS.length) return null;
    const passiveBits = parseNonNegInt(segments[4]);
    if (passiveBits === null || passiveBits > 3) return null;
    const metaParts = segments[5].split('-');
    if (metaParts.length !== 2) return null;
    const chipsUsed = parseNonNegInt(metaParts[0]);
    const extraLegendsUsed = parseNonNegInt(metaParts[1]);
    if (chipsUsed === null || extraLegendsUsed === null) return null;

    return {
      version: SHARED_PLAN_VERSION,
      module: 'tech',
      gameMode: GAME_MODE_LIST[gmIdx],
      chipsUsed: clampInt(chipsUsed, 0, 9999),
      extraLegendsUsed: clampInt(extraLegendsUsed, 0, 999),
      passives: {
        exoBracer: (passiveBits & 1) !== 0,
        ammoThruster: (passiveBits & 2) !== 0,
      },
      parts,
    };
  }

  if (moduleCode === MODULE_CODE_MAP.survivor) {
    if (segments.length !== 8) return null;
    const gmIdx = parseNonNegInt(segments[2]);
    if (gmIdx === null || gmIdx < 0 || gmIdx >= GAME_MODE_LIST.length) return null;

    const harmonyParts = segments[3].split('-');
    if (harmonyParts.length !== 2) return null;
    const synFlag = parseNonNegInt(harmonyParts[0]);
    const synLv = parseNonNegInt(harmonyParts[1]);
    if (synFlag === null || synLv === null) return null;

    const lineupParts = segments[4].split('-');
    if (lineupParts.length !== 3) return null;
    const mainIdx = parseNonNegInt(lineupParts[0]);
    const leftIdx = parseNonNegInt(lineupParts[1]);
    const rightIdx = parseNonNegInt(lineupParts[2]);
    if (
      mainIdx === null ||
      leftIdx === null ||
      rightIdx === null ||
      mainIdx >= SHARED_HERO_ID_LIST.length ||
      leftIdx >= SHARED_HERO_ID_LIST.length ||
      rightIdx >= SHARED_HERO_ID_LIST.length
    ) {
      return null;
    }

    const teamworkIds: SurvivorHeroId[] = [];
    if (segments[5]) {
      for (const tok of segments[5].split('-')) {
        const idx = parseNonNegInt(tok);
        if (idx === null || idx >= SHARED_HERO_ID_LIST.length) return null;
        teamworkIds.push(SHARED_HERO_ID_LIST[idx]);
      }
    }

    const matrixParts = segments[6].split('-');
    if (matrixParts.length !== 3) return null;
    const matrixCores = parseNonNegInt(matrixParts[0]);
    const matrixLevel = parseNonNegInt(matrixParts[1]);
    const awakeningCoresUsed = parseNonNegInt(matrixParts[2]);
    if (matrixCores === null || matrixLevel === null || awakeningCoresUsed === null) return null;

    const stars = {} as Record<SurvivorHeroId, number>;
    for (const heroId of SHARED_HERO_ID_LIST) {
      stars[heroId] = 0;
    }
    if (segments[7]) {
      for (const pair of segments[7].split('~')) {
        const kv = pair.split('-');
        if (kv.length !== 2) return null;
        const hIdx = parseNonNegInt(kv[0]);
        const st = parseNonNegInt(kv[1]);
        if (hIdx === null || st === null || hIdx >= SHARED_HERO_ID_LIST.length) return null;
        stars[SHARED_HERO_ID_LIST[hIdx]] = clampInt(st, 0, 20);
      }
    }

    return {
      version: SHARED_PLAN_VERSION,
      module: 'survivor',
      gameMode: GAME_MODE_LIST[gmIdx],
      mainId: SHARED_HERO_ID_LIST[mainIdx],
      leftSynergyId: SHARED_HERO_ID_LIST[leftIdx],
      rightSynergyId: SHARED_HERO_ID_LIST[rightIdx],
      teamworkIds,
      synergyEnabled: synFlag > 0,
      synergyLevel: clampInt(synLv, 0, 999),
      matrixCores: clampInt(matrixCores, 0, 99999),
      matrixLevel: clampInt(matrixLevel, 0, 999),
      awakeningCoresUsed: clampInt(awakeningCoresUsed, 0, 9999),
      stars,
    };
  }

  return null;
}

const SHARE_TITLE_MAX_LEN = 24;

function pickShareTemplate(templates: readonly string[], randomFn: () => number): string {
  if (templates.length === 0) return '';
  const r = randomFn();
  const safeR = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0;
  return templates[Math.floor(safeR * templates.length)];
}

function clampShareTitle(text: string, maxLen = SHARE_TITLE_MAX_LEN): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

/**
 * 统一分享卡片标题文案生成器（随机切换硬核工具/抄作业社群/对比互动风格，控制长度防截断）
 */
export function buildPlanShareTitle(
  ctx: PlanShareTitleContext,
  randomFn: () => number = Math.random,
): string {
  const coreText =
    typeof ctx.cores === 'number' && Number.isFinite(ctx.cores) && ctx.cores > 0
      ? `${Math.round(ctx.cores)}核`
      : '';
  const deltaMedals =
    typeof ctx.deltaMedals === 'number' && Number.isFinite(ctx.deltaMedals)
      ? Math.round(ctx.deltaMedals)
      : 0;
  const gainPct =
    typeof ctx.gainPercent === 'number' && Number.isFinite(ctx.gainPercent)
      ? ctx.gainPercent
      : 0;
  const modeName = ctx.gameMode === 'ee' ? '回响' : '远征';

  if (ctx.module === 'gear') {
    const gearTags: string[] = [];
    if (typeof ctx.chaosStars === 'number' && Number.isFinite(ctx.chaosStars) && ctx.chaosStars > 0) {
      gearTags.push(`混${Math.round(ctx.chaosStars)}`);
    }
    if (coreText) {
      gearTags.push(coreText);
    }
    if (
      typeof ctx.transmuteCores === 'number' &&
      Number.isFinite(ctx.transmuteCores) &&
      ctx.transmuteCores > 0
    ) {
      gearTags.push(`${Math.round(ctx.transmuteCores)}神炼`);
    }
    const fullTag = gearTags.join(' ');
    const shortTag = gearTags.slice(0, 2).join(' ') || fullTag;
    const chaosPart =
      typeof ctx.chaosStars === 'number' && Number.isFinite(ctx.chaosStars) && ctx.chaosStars > 0
        ? `混${Math.round(ctx.chaosStars)}`
        : '';
    const askTag = [coreText, chaosPart].filter(Boolean).join('') || shortTag;

    if (ctx.gameMode === 'lme1' && deltaMedals >= 1) {
      return clampShareTitle(
        fullTag ? `${fullTag}，远征多${deltaMedals}个牌子` : `远征配装，多${deltaMedals}个牌子`,
      );
    }
    if (gainPct >= 0.1) {
      const pctText = gainPct.toFixed(1);
      return clampShareTitle(
        shortTag ? `${shortTag}，换这套高了${pctText}%` : `${modeName}配装，换这套高了${pctText}%`,
      );
    }
    return clampShareTitle(
      pickShareTemplate(
        [
          fullTag ? `${fullTag}，试试这样搭` : `${modeName}配装，试试这样搭`,
          askTag ? `${askTag}怎么配？看这套` : `${modeName}配装怎么配？看这套`,
        ],
        randomFn,
      ),
    );
  }

  if (ctx.module === 'tech') {
    const chipsText =
      typeof ctx.chipsUsed === 'number' && Number.isFinite(ctx.chipsUsed) && ctx.chipsUsed >= 0
        ? `${Math.round(ctx.chipsUsed)}芯`
        : '';
    const eternalVal =
      typeof ctx.eternalCount === 'number' && Number.isFinite(ctx.eternalCount) && ctx.eternalCount > 0
        ? Math.round(ctx.eternalCount)
        : 0;
    const legendVal =
      typeof ctx.legendCount === 'number' && Number.isFinite(ctx.legendCount) && ctx.legendCount > 0
        ? Math.round(ctx.legendCount)
        : typeof ctx.extraLegendsUsed === 'number' &&
            Number.isFinite(ctx.extraLegendsUsed) &&
            ctx.extraLegendsUsed > 0
          ? Math.round(ctx.extraLegendsUsed)
          : 0;
    const resTag = `${chipsText}${eternalVal > 0 ? `${eternalVal}彩` : ''}${legendVal > 0 ? `${legendVal}红` : ''}`;
    const shortResTag = chipsText || resTag;

    if (ctx.gameMode === 'lme1' && deltaMedals >= 1) {
      return clampShareTitle(
        resTag
          ? `${resTag}，这样拉谐振多了${deltaMedals}牌子`
          : `这样拉谐振多了${deltaMedals}牌子`,
      );
    }
    if (gainPct >= 0.1) {
      const pctText = gainPct.toFixed(1);
      return clampShareTitle(
        resTag
          ? `${resTag}，${modeName}高了${pctText}%`
          : `${modeName}配件，高了${pctText}%`,
      );
    }
    return clampShareTitle(
      pickShareTemplate(
        [
          resTag ? `${resTag}，试试这样搭` : `${modeName}配件，试试这样搭`,
          shortResTag ? `同样${shortResTag}，试试这套谐振` : `试试这套谐振搭配`,
        ],
        randomFn,
      ),
    );
  }

  if (ctx.module === 'survivor') {
    const codeText = (ctx.lineupCode || '').trim();
    const heroText = (ctx.mainHeroName || '').trim();
    const fallbackAw =
      typeof ctx.awakeningCores === 'number' &&
      Number.isFinite(ctx.awakeningCores) &&
      ctx.awakeningCores > 0
        ? `${Math.round(ctx.awakeningCores)}觉`
        : '';
    const svTag = [codeText, heroText].filter(Boolean).join(' ') || `${fallbackAw}特工`;
    const svCompactTag = [codeText, heroText].filter(Boolean).join('') || `${fallbackAw}特工`;

    if (ctx.gameMode === 'lme1' && deltaMedals >= 1) {
      return clampShareTitle(`${svTag}，多打了${deltaMedals}个牌子`);
    }
    if (gainPct >= 0.1) {
      const pctText = gainPct.toFixed(1);
      return clampShareTitle(`${svTag}，伤害高了${pctText}%`);
    }
    return clampShareTitle(
      pickShareTemplate(
        [
          `${svTag}，试试这样搭`,
          `${svCompactTag}怎么配？看这套`,
        ],
        randomFn,
      ),
    );
  }

  if (ctx.module === 'collectible') {
    if (ctx.gameMode === 'lme1' && deltaMedals >= 1) {
      return clampShareTitle(`收藏品这样用，远征多${deltaMedals}个牌子`);
    }
    if (gainPct >= 0.1) {
      const pctText = gainPct.toFixed(1);
      return clampShareTitle(`收藏品这样搭配，伤害高了${pctText}%`);
    }
    return clampShareTitle('自定义典藏怎么升，试试这套搭配');
  }

  return '弹壳百宝箱 · 伤害计算器与配装优化';
}

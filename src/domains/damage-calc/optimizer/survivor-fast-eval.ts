/**
 * 《弹壳特攻队》特工优化器热路径扁平向量评估器
 * 1:1 对齐 SIO worker (3m16wrhat4pcy.js) 的定长 Float64Array + 分段缓存 G + 位掩码后处理设计，
 * 热路径零对象分配，并复用现有 evaluateBufferExact 与 evaluateLoadout。
 */

import { GEAR_SLOT_ORDER, WHITELISTED_GEARS } from '../constants/gear-whitelist';
import { clanLevelAtkHeroPercent } from '../constants/guild-database';
import {
  ALL_HERO_IDS,
  BASE_FLASHRIFT_RIP,
  EMBER_INTERVAL,
  EXPOSED_STACKS,
  FLASHRIFT_INTERVAL,
  HARMONY_LEVEL_STATS,
  HARMONY_STAR_MILESTONES,
  HERO_DATABASE,
  MATRIX_DATABASE,
  MATRIX_MAX_LEVEL,
  SYNERGY_LEVEL_STATS,
  type PartialHeroStats,
  type SurvivorHeroId,
} from '../constants/hero-database';
import { WEAKSPOT_EFFICIENCY } from '../constants/sio-database';
import { STAT_COUNT, STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import { calcHarmonyLevels, calcTeamworkSlotCount } from '../engine/hero-eval';
import {
  computeSlotStaticStats,
  createFastEvalWorkspace,
  evaluateBufferExact,
  evaluateLoadout,
  type CombatContext,
  type LoadoutMap,
} from '../engine/multiplier';
import { sumThresholdStats } from '../engine/stat-vector';
import { resolveCombatRuntime } from '../engine/subsystems';
import { createEmptyAccountProfile, type HeroEntryConfig } from '../types/account-profile';

export interface PackedStats {
  idx: Int32Array;
  val: Float64Array;
}

const EMPTY_PACKED: PackedStats = {
  idx: new Int32Array(0),
  val: new Float64Array(0),
};

function packStatsMap(stats: PartialHeroStats | undefined): PackedStats {
  if (!stats) return EMPTY_PACKED;
  const idxArr: number[] = [];
  const valArr: number[] = [];
  for (const [k, v] of Object.entries(stats)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
    const i = STAT_INDEX[k as StatKey];
    if (i === undefined) continue;
    idxArr.push(i);
    valArr.push(v);
  }
  if (idxArr.length === 0) return EMPTY_PACKED;
  return {
    idx: Int32Array.from(idxArr),
    val: Float64Array.from(valArr),
  };
}

function subPacked(buf: Float64Array, p: PackedStats): void {
  const { idx, val } = p;
  for (let i = 0; i < idx.length; i++) {
    buf[idx[i]] -= val[i];
  }
}

function addPacked(buf: Float64Array, p: PackedStats): void {
  const { idx, val } = p;
  for (let i = 0; i < idx.length; i++) {
    buf[idx[i]] += val[i];
  }
}

function sumThresholdMap(
  table: Partial<Record<number, PartialHeroStats>> | undefined,
  threshold: number,
): PartialHeroStats {
  const out: PartialHeroStats = {};
  if (!table || threshold < 0) return out;
  for (const [lvStr, st] of Object.entries(table)) {
    const lv = Number(lvStr);
    if (!Number.isFinite(lv) || lv > threshold || !st) continue;
    for (const [k, v] of Object.entries(st)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
      const key = k as StatKey;
      out[key] = (out[key] ?? 0) + v;
    }
  }
  return out;
}

function mergeStatsInto(target: PartialHeroStats, src: PartialHeroStats | undefined): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
    const key = k as StatKey;
    target[key] = (target[key] ?? 0) + v;
  }
}

// SIO post-processing presence bitmask (aligned with 3m16wrhat4pcy.js)
const I_EXPOSED = STAT_INDEX.exposedDamage;
const I_TALOXA_EFF = STAT_INDEX.taloxaOverloadEff;
const I_TALOXA_OVER = STAT_INDEX.taloxaOverload;
const I_TALOXA_BEAM = STAT_INDEX.taloxaBeam;
const I_CRIMSON_BAT = STAT_INDEX.crimsonBat;
const I_WOLFCLAW = STAT_INDEX.wolfclaw;
const I_EMBER_UPTIME = STAT_INDEX.emberUptime;
const I_EMBER_RAMP = STAT_INDEX.emberRamp;
const I_DIVINE_FIRE = STAT_INDEX.divineFire;
const I_DIVINE_FIRE_UPTIME = STAT_INDEX.divineFireUptime;
const I_JOEY_WEAK = STAT_INDEX.joeyWeakSpot;
const I_FLASH_RIP = STAT_INDEX.flashriftRip;
const I_FLASH_EFF = STAT_INDEX.flashriftRipEfficiency;
const I_FLASH_FINAL = STAT_INDEX.flashriftRipFinal;
const I_LAC_UPTIME = STAT_INDEX.lacerationUptime;
const I_ATK_HERO_PCT = STAT_INDEX.atkHeroPercent;
const I_CRIT_RATE = STAT_INDEX.critRate;
const I_CRIT_DMG = STAT_INDEX.critDamage;
const I_SKILL_DMG = STAT_INDEX.skillDamage;
const I_SHIELD_DMG = STAT_INDEX.shieldDamage;
const I_LACERATION = STAT_INDEX.laceration;
const I_POISONED = STAT_INDEX.poisoned;
const I_WEAKENED = STAT_INDEX.weakened;
const I_CHILLED = STAT_INDEX.chilled;

const POST_KEYS: readonly number[] = [
  I_EXPOSED,
  I_TALOXA_EFF,
  I_TALOXA_OVER,
  I_CRIMSON_BAT,
  I_WOLFCLAW,
  I_EMBER_UPTIME,
  I_JOEY_WEAK,
  I_FLASH_FINAL,
  I_FLASH_EFF,
];

const POST_BIT_BY_STAT = new Int32Array(STAT_COUNT).fill(-1);
POST_KEYS.forEach((statIdx, bit) => {
  POST_BIT_BY_STAT[statIdx] = bit;
});

function computePostMask(p: PackedStats): number {
  let mask = 0;
  for (let i = 0; i < p.idx.length; i++) {
    const bit = POST_BIT_BY_STAT[p.idx[i]];
    if (bit >= 0) mask |= 1 << bit;
  }
  return mask;
}

const XENO_SYNC_RATE_HERO_BONUSES: Partial<Record<number, PartialHeroStats>> = {
  7: { xenoSyncRate: 10 },
  8: { xenoSyncRate: 10 },
  10: { xenoSyncRate: 10 },
  12: { xenoSyncRate: 20 },
};

const HERO_INDEX = Object.fromEntries(
  ALL_HERO_IDS.map((id, i) => [id, i]),
) as Record<SurvivorHeroId, number>;

interface HeroSegmentEntry {
  packed: PackedStats;
  post: number;
}

export interface FastHeroEvaluator {
  readonly baseHeroCount: number;
  readonly heroIndex: Record<SurvivorHeroId, number>;
  readonly synergyEnabled: boolean;
  readonly withXeno: boolean;
  readonly clanAtkHeroPct: number;
  readonly taloxa7Trigger: boolean;
  readonly taloxa8Trigger: boolean;
  readonly taloxa10Trigger: boolean;
  /**
   * 评估一组完整特工星级与阵型（热路径零对象分配）
   */
  scoreFast(
    stars: Int32Array,
    mainIdx: number,
    leftIdx: number,
    rightIdx: number,
    twIdxList: readonly number[],
    twLen: number,
    synergyLevel: number,
    matrixLevel: number,
  ): number;
  /**
   * 使用已知基座 + Donatello/Vulcan + spBench 快速覆写评估
   */
  scoreWithDonVulBench(
    baseBuf: Float64Array,
    basePost: number,
    donStars: number,
    vulStars: number,
    spCount: number,
    nezhaStars: number,
    benchIdxList: ArrayLike<number>,
    benchLen: number,
    mainIsVenato: boolean,
    synergyLevel: number,
    matrixLevel: number,
    harmonyPackedL: PackedStats,
    harmonyPackedR: PackedStats,
    harmonyMilestones: PackedStats,
    benchPrevStars?: ArrayLike<number>,
  ): number;
  /**
   * 仅填充除 Donatello/Vulcan/spBench/harmony/synergy/matrix 外的英雄基座属性到 outBuf
   */
  fillBaseHeroesBuf(
    outBuf: Float64Array,
    stars: Int32Array,
    mainIdx: number,
    twIdxList: readonly number[],
    twLen: number,
    skipDon: boolean,
    skipVul: boolean,
  ): number;
  getHarmonyLevelPacked(heroId: SurvivorHeroId, level: number): PackedStats;
  getHarmonyMilestonePacked(goldStars: number): PackedStats;
  getSynergyPacked(synergyLevel: number): PackedStats;
  getMatrixPacked(matrixLevel: number): PackedStats;
  /**
   * 使用完整 evaluateLoadout 终审复核
   */
  scoreExact(
    stars: Record<SurvivorHeroId, number>,
    mainId: SurvivorHeroId,
    leftId: SurvivorHeroId,
    rightId: SurvivorHeroId,
    teamworkIds: readonly SurvivorHeroId[],
    synergyEnabled: boolean,
    synergyLevel: number,
    matrixLevel: number,
  ): number;
}

function buildHeroesMap(
  stars: Record<SurvivorHeroId, number>,
  synergyEnabled: boolean,
  currentLevels?: Partial<Record<SurvivorHeroId, number>>,
): Record<string, HeroEntryConfig> {
  const out: Record<string, HeroEntryConfig> = {};
  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    const st = stars[id] ?? 0;
    if (st > 0) {
      out[id] = {
        stars: st,
        level: synergyEnabled ? 120 : (currentLevels?.[id] ?? 120),
      };
    }
  }
  return out;
}

export function createFastHeroEvaluator(params: {
  loadout: LoadoutMap;
  baseContext: CombatContext;
  synergyEnabled: boolean;
  currentLevels?: Partial<Record<SurvivorHeroId, number>>;
}): FastHeroEvaluator {
  const { loadout, baseContext, synergyEnabled, currentLevels } = params;
  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  let totalChaosStars = 0;
  for (const s of slots) {
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS' || s.stashChaos) {
      totalChaosStars += Math.min(10, Math.max(0, s.c));
    }
  }

  const baseProfile = baseContext.accountProfile ?? createEmptyAccountProfile();
  const skillsRecord: Record<string, boolean> = { ...(baseProfile.skills ?? {}) };
  const withXeno = Boolean(baseProfile.xenoPets?.active?.petId);
  const clanAtkHeroPct = baseProfile.meta?.clanLevel
    ? clanLevelAtkHeroPercent(baseProfile.meta.clanLevel)
    : 0;

  const taloxa7Trigger = Boolean(skillsRecord['Rocket Mode'] || skillsRecord.Rocket);
  const taloxa8Trigger = Boolean(skillsRecord['Laser Mode'] || skillsRecord.Laser);
  const taloxa10Trigger = Boolean(skillsRecord['Drone Mode'] || skillsRecord.Drone);

  const makeBlankHeroCtx = (mainHero?: string): CombatContext => ({
    ...baseContext,
    accountProfile: {
      ...baseProfile,
      meta: {
        ...baseProfile.meta,
        mainHero,
        synergy: false,
        synergyLevel: 0,
        harmonyL: undefined,
        harmonyR: undefined,
        teamwork: undefined,
        matrixLevel: 0,
      },
      heroes: {},
    },
  });

  const ctxNormal = makeBlankHeroCtx(undefined);
  const rtNormal = resolveCombatRuntime(ctxNormal);
  const rtVenato = resolveCombatRuntime(makeBlankHeroCtx('Venato'));

  const baseBuf = createStatBuffer();
  for (const [k, v] of Object.entries(rtNormal.baseStaticStats)) {
    if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
  }
  for (const s of slots) {
    const staticMap = computeSlotStaticStats(s, ctxNormal, rtNormal);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }
  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) baseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  // Hero segment cache G: (heroIdx * 16 + stars) * 4 + flags
  // flags: bit0 = active/teamwork/Vulcan, bit1 = mainHero
  const segCache: (HeroSegmentEntry | undefined)[] = new Array(ALL_HERO_IDS.length * 16 * 4);
  const heroLevels = ALL_HERO_IDS.map((id) => (synergyEnabled ? 120 : (currentLevels?.[id] ?? 120)));

  const getHeroSegment = (heroIdx: number, stars: number, flags: number): HeroSegmentEntry => {
    const key = (heroIdx * 16 + stars) * 4 + flags;
    const hit = segCache[key];
    if (hit) return hit;

    const id = ALL_HERO_IDS[heroIdx];
    const def = HERO_DATABASE[id];
    const acc: PartialHeroStats = {};

    mergeStatsInto(acc, sumThresholdMap(def.level, heroLevels[heroIdx]));
    const starCap = (flags & 1) !== 0 ? stars : Math.min(stars, 5);
    mergeStatsInto(acc, sumThresholdMap(def.stars, starCap));
    if (withXeno && (flags & 1) !== 0 && (id === 'April' || id === 'Splinter')) {
      mergeStatsInto(acc, sumThresholdMap(XENO_SYNC_RATE_HERO_BONUSES, stars));
    }
    if ((flags & 2) !== 0 && def.passives) {
      mergeStatsInto(acc, sumThresholdMap(def.passives, stars));
    }

    const packed = packStatsMap(acc);
    const entry: HeroSegmentEntry = { packed, post: computePostMask(packed) };
    segCache[key] = entry;
    return entry;
  };

  // Precompile harmony milestones (0..18)
  const harmonyMilestonesCache: PackedStats[] = Array.from({ length: 19 }, (_, g) =>
    packStatsMap(sumThresholdMap(HARMONY_STAR_MILESTONES, g)),
  );

  // Precompile harmony level stats per hero (0..6)
  const harmonyLevelCache: Partial<Record<SurvivorHeroId, PackedStats[]>> = {};
  for (const [idStr, tbl] of Object.entries(HARMONY_LEVEL_STATS)) {
    harmonyLevelCache[idStr as SurvivorHeroId] = Array.from({ length: 7 }, (_, lv) =>
      packStatsMap(sumThresholdMap(tbl, lv)),
    );
  }

  // Precompile synergy level stats (0..100)
  const synergyCache: PackedStats[] = Array.from({ length: 101 }, (_, lv) => {
    const acc = sumThresholdMap(SYNERGY_LEVEL_STATS, lv);
    acc.atkHero = (acc.atkHero ?? 0) + lv * 400;
    return packStatsMap(acc);
  });

  // Precompile matrix level stats (0..11) for current gameMode
  const matrixCache: PackedStats[] = Array.from({ length: MATRIX_MAX_LEVEL + 1 }, (_, lv) => {
    if (lv <= 0) return EMPTY_PACKED;
    const acc: PartialHeroStats = {};
    for (let i = 0; i < MATRIX_DATABASE.length; i++) {
      const entry = MATRIX_DATABASE[i];
      if (entry.level > lv) break;
      mergeStatsInto(acc, entry.stats);
      if (entry.modes && (rtNormal.gameMode === 'lme1' || rtNormal.gameMode === 'lme2' || rtNormal.gameMode === 'ee')) {
        mergeStatsInto(acc, entry.modes[rtNormal.gameMode]);
      }
    }
    return packStatsMap(acc);
  });

  const donIdx = HERO_INDEX.Donatello;
  const vulIdx = HERO_INDEX.Vulcan;
  const taloxaIdx = HERO_INDEX.Taloxa;
  const raphIdx = HERO_INDEX.Raphael;
  const michIdx = HERO_INDEX.Michelangelo;
  const nezhaIdx = HERO_INDEX.Nezha;
  const venatoIdx = HERO_INDEX.Venato;

  const isSpByIdx = ALL_HERO_IDS.map((id) => HERO_DATABASE[id].rarity === 'SP');

  // Cache Donatello/Vulcan synergy delta packed stats keyed by (donStars << 8) | (vulStars << 4) | spCount
  const donVulCache = new Map<number, { packed: PackedStats; post: number }>();
  const getDonVulPacked = (donStars: number, vulStars: number, spCount: number) => {
    const key = (donStars << 8) | (vulStars << 4) | spCount;
    const hit = donVulCache.get(key);
    if (hit) return hit;

    const acc: PartialHeroStats = {};
    if (vulStars > 0) {
      const defV = HERO_DATABASE.Vulcan;
      mergeStatsInto(acc, sumThresholdMap(defV.level, heroLevels[vulIdx]));
      mergeStatsInto(acc, sumThresholdMap(defV.stars, vulStars));
    }
    if (donStars > 0) {
      const defD = HERO_DATABASE.Donatello;
      mergeStatsInto(acc, sumThresholdMap(defD.level, heroLevels[donIdx]));
      mergeStatsInto(acc, sumThresholdMap(defD.stars, Math.min(donStars, 5)));
      if (spCount > 0) {
        if (donStars >= 7) acc.critRate = (acc.critRate ?? 0) + 3 * spCount;
        if (donStars >= 8) {
          acc.critDamage = (acc.critDamage ?? 0) + 3 * spCount;
          acc.skillDamage = (acc.skillDamage ?? 0) + 3 * spCount;
        }
        if (donStars >= 10) {
          acc.shieldDamage = (acc.shieldDamage ?? 0) + 3 * spCount;
          acc.laceration = (acc.laceration ?? 0) + 3 * spCount;
        }
        if (donStars >= 12) {
          acc.poisoned = (acc.poisoned ?? 0) + 3 * spCount;
          acc.weakened = (acc.weakened ?? 0) + 3 * spCount;
          acc.chilled = (acc.chilled ?? 0) + 3 * spCount;
        }
      }
    }
    const packed = packStatsMap(acc);
    const val = { packed, post: computePostMask(packed) };
    donVulCache.set(key, val);
    return val;
  };

  const heroBuf = createStatBuffer();
  const workBuf = createStatBuffer();
  const ws = createFastEvalWorkspace();

  const applyPostProcess = (buf: Float64Array, post: number, nezhaStars: number): void => {
    if ((post & (1 << 0)) !== 0) buf[I_EXPOSED] *= EXPOSED_STACKS;
    if ((post & (1 << 1)) !== 0) buf[I_TALOXA_EFF] *= 5;
    if ((post & (1 << 2)) !== 0) {
      const factor = buf[I_TALOXA_EFF] / 100;
      buf[I_TALOXA_OVER] *= factor;
      buf[I_TALOXA_BEAM] = ((buf[I_TALOXA_BEAM] / 100 + 1) * buf[I_TALOXA_OVER]) / 10;
    }
    if ((post & (1 << 3)) !== 0) buf[I_CRIMSON_BAT] += 1;
    if ((post & (1 << 4)) !== 0) buf[I_WOLFCLAW] += 1;
    if (nezhaStars >= 12 && (post & (1 << 5)) !== 0) {
      buf[I_EMBER_UPTIME] += buf[I_EMBER_UPTIME];
    }
    if (buf[I_EMBER_RAMP] !== 0) {
      buf[I_DIVINE_FIRE] -= buf[I_EMBER_RAMP] * (nezhaStars >= 12 ? 0.5 * EMBER_INTERVAL : EMBER_INTERVAL);
    }
    if ((post & (1 << 5)) !== 0) {
      buf[I_DIVINE_FIRE_UPTIME] += buf[I_EMBER_UPTIME];
    }
    if ((post & (1 << 6)) !== 0) buf[I_JOEY_WEAK] *= WEAKSPOT_EFFICIENCY;
    if ((post & (1 << 7)) !== 0) {
      const baseFinal = buf[I_FLASH_FINAL];
      buf[I_FLASH_RIP] = (baseFinal + 100 * BASE_FLASHRIFT_RIP) / 650;
      buf[I_FLASH_FINAL] = (baseFinal + 100) * BASE_FLASHRIFT_RIP * (buf[I_JOEY_WEAK] / 100 + 1);
    }
    if ((post & (1 << 8)) !== 0) buf[I_FLASH_EFF] /= FLASHRIFT_INTERVAL;
  };

  // Precomputed active flags scratch array (length = ALL_HERO_IDS.length)
  const isTwScratch = new Uint8Array(ALL_HERO_IDS.length);

  const fillBaseHeroesBuf = (
    outBuf: Float64Array,
    stars: Int32Array,
    mainIdx: number,
    twIdxList: readonly number[],
    twLen: number,
    skipDon: boolean,
    skipVul: boolean,
  ): number => {
    outBuf.fill(0);
    if (clanAtkHeroPct > 0) outBuf[I_ATK_HERO_PCT] += clanAtkHeroPct;

    const slotCap = mainIdx >= 0 ? calcTeamworkSlotCount(stars[mainIdx]) : twLen;
    isTwScratch.fill(0);
    let actualTwLen = 0;
    for (let i = 0; i < twLen && actualTwLen < slotCap; i++) {
      const idx = twIdxList[i];
      if (idx === mainIdx || idx < 0) continue;
      if (isTwScratch[idx]) continue;
      isTwScratch[idx] = 1;
      actualTwLen++;
    }

    if (isTwScratch[taloxaIdx]) {
      const ts = stars[taloxaIdx];
      if ((ts >= 7 && taloxa7Trigger) || (ts >= 8 && taloxa8Trigger) || (ts >= 10 && taloxa10Trigger)) {
        outBuf[I_LAC_UPTIME] = 1;
      }
    }

    let post = 0;
    for (let i = 0; i < ALL_HERO_IDS.length; i++) {
      if ((skipDon && i === donIdx) || (skipVul && i === vulIdx)) continue;
      const st = stars[i];
      if (st <= 0) continue;
      const isMain = i === mainIdx;
      const isActive = isMain || isTwScratch[i] === 1 || i === vulIdx;
      const seg = getHeroSegment(i, st, (isActive ? 1 : 0) | (isMain ? 2 : 0));
      addPacked(outBuf, seg.packed);
      post |= seg.post;
    }

    if (isTwScratch[raphIdx] || isTwScratch[michIdx]) {
      outBuf[I_LAC_UPTIME] += 0.25;
    }

    return post;
  };

  const getHarmonyLevelPacked = (heroId: SurvivorHeroId, level: number): PackedStats => {
    const arr = harmonyLevelCache[heroId];
    if (!arr || level <= 0) return EMPTY_PACKED;
    return arr[Math.min(6, level)] ?? EMPTY_PACKED;
  };

  const getHarmonyMilestonePacked = (goldStars: number): PackedStats => {
    const g = Math.max(0, Math.min(18, goldStars));
    return harmonyMilestonesCache[g] ?? EMPTY_PACKED;
  };

  const getSynergyPacked = (synergyLevel: number): PackedStats => {
    if (!synergyEnabled || synergyLevel <= 0) return EMPTY_PACKED;
    const lv = Math.max(0, Math.min(100, synergyLevel));
    return synergyCache[lv] ?? EMPTY_PACKED;
  };

  const getMatrixPacked = (matrixLevel: number): PackedStats => {
    if (!synergyEnabled || matrixLevel <= 0) return EMPTY_PACKED;
    const lv = Math.max(0, Math.min(MATRIX_MAX_LEVEL, matrixLevel));
    return matrixCache[lv] ?? EMPTY_PACKED;
  };

  const scoreWithDonVulBench = (
    hBaseBuf: Float64Array,
    basePost: number,
    donStars: number,
    vulStars: number,
    spCount: number,
    nezhaStars: number,
    benchIdxList: ArrayLike<number>,
    benchLen: number,
    mainIsVenato: boolean,
    synergyLevel: number,
    matrixLevel: number,
    harmonyPackedL: PackedStats,
    harmonyPackedR: PackedStats,
    harmonyMilestones: PackedStats,
    benchPrevStars?: ArrayLike<number>,
  ): number => {
    heroBuf.set(hBaseBuf);
    let post = basePost;
    if (donStars > 0 || vulStars > 0) {
      const dv = getDonVulPacked(donStars, vulStars, spCount);
      addPacked(heroBuf, dv.packed);
      post |= dv.post;
    }
    for (let i = 0; i < benchLen; i++) {
      const bIdx = benchIdxList[i];
      const prevSt = benchPrevStars ? benchPrevStars[i] : 0;
      if (prevSt > 0) {
        const oldSeg = getHeroSegment(bIdx, prevSt, 0);
        subPacked(heroBuf, oldSeg.packed);
      }
      const seg = getHeroSegment(bIdx, 5, 0);
      addPacked(heroBuf, seg.packed);
    }
    applyPostProcess(heroBuf, post, nezhaStars);

    workBuf.set(baseBuf);
    for (let i = 0; i < STAT_COUNT; i++) {
      const v = heroBuf[i];
      if (v !== 0) workBuf[i] += v;
    }
    if (synergyEnabled) {
      addPacked(workBuf, harmonyPackedL);
      addPacked(workBuf, harmonyPackedR);
      addPacked(workBuf, harmonyMilestones);
      if (synergyLevel > 0) addPacked(workBuf, getSynergyPacked(synergyLevel));
      if (matrixLevel > 0) addPacked(workBuf, getMatrixPacked(matrixLevel));
    }

    const rt = mainIsVenato ? rtVenato : rtNormal;
    return evaluateBufferExact(workBuf, slots, totalChaosStars, rt, ws);
  };

  const scoreFast = (
    stars: Int32Array,
    mainIdx: number,
    leftIdx: number,
    rightIdx: number,
    twIdxList: readonly number[],
    twLen: number,
    synergyLevel: number,
    matrixLevel: number,
  ): number => {
    const post = fillBaseHeroesBuf(heroBuf, stars, mainIdx, twIdxList, twLen, false, false);
    const donStars = stars[donIdx];
    if (donStars > 0 && twLen > 0) {
      let spCount = 0;
      const slotCap = mainIdx >= 0 ? calcTeamworkSlotCount(stars[mainIdx]) : twLen;
      let counted = 0;
      for (let i = 0; i < twLen && counted < slotCap; i++) {
        const idx = twIdxList[i];
        if (idx === mainIdx || idx < 0) continue;
        counted++;
        if (isSpByIdx[idx]) spCount++;
      }
      if (spCount > 0) {
        if (donStars >= 7) heroBuf[I_CRIT_RATE] += 3 * spCount;
        if (donStars >= 8) {
          heroBuf[I_CRIT_DMG] += 3 * spCount;
          heroBuf[I_SKILL_DMG] += 3 * spCount;
        }
        if (donStars >= 10) {
          heroBuf[I_SHIELD_DMG] += 3 * spCount;
          heroBuf[I_LACERATION] += 3 * spCount;
        }
        if (donStars >= 12) {
          heroBuf[I_POISONED] += 3 * spCount;
          heroBuf[I_WEAKENED] += 3 * spCount;
          heroBuf[I_CHILLED] += 3 * spCount;
        }
      }
    }
    applyPostProcess(heroBuf, post, stars[nezhaIdx]);

    workBuf.set(baseBuf);
    for (let i = 0; i < STAT_COUNT; i++) {
      const v = heroBuf[i];
      if (v !== 0) workBuf[i] += v;
    }

    if (synergyEnabled) {
      const trioGold =
        Math.min(6, Math.max(0, mainIdx >= 0 ? stars[mainIdx] : 0)) +
        Math.min(6, Math.max(0, leftIdx >= 0 ? stars[leftIdx] : 0)) +
        Math.min(6, Math.max(0, rightIdx >= 0 ? stars[rightIdx] : 0));
      const trioRed =
        trioGold === 18
          ? Math.max(0, stars[mainIdx] - 6) +
            Math.max(0, stars[leftIdx] - 6) +
            Math.max(0, stars[rightIdx] - 6)
          : 0;
      const lvL = trioRed > 0 ? Math.min(6, Math.floor(trioRed / 4) + 1) : 0;
      const lvR = trioRed > 0 ? Math.min(6, Math.floor((trioRed + 2) / 4)) : 0;

      if (leftIdx >= 0) addPacked(workBuf, getHarmonyLevelPacked(ALL_HERO_IDS[leftIdx], lvL));
      if (rightIdx >= 0) addPacked(workBuf, getHarmonyLevelPacked(ALL_HERO_IDS[rightIdx], lvR));
      addPacked(workBuf, getHarmonyMilestonePacked(trioGold));
      if (synergyLevel > 0) addPacked(workBuf, getSynergyPacked(synergyLevel));
      if (matrixLevel > 0) addPacked(workBuf, getMatrixPacked(matrixLevel));
    }

    const rt = mainIdx === venatoIdx ? rtVenato : rtNormal;
    return evaluateBufferExact(workBuf, slots, totalChaosStars, rt, ws);
  };

  const scoreExact = (
    stars: Record<SurvivorHeroId, number>,
    mainId: SurvivorHeroId,
    leftId: SurvivorHeroId,
    rightId: SurvivorHeroId,
    teamworkIds: readonly SurvivorHeroId[],
    synEnabled: boolean,
    synergyLevel: number,
    matrixLevel: number,
  ): number => {
    const heroes = buildHeroesMap(stars, synEnabled, currentLevels);
    const teamworkRecord: Record<string, string> = {};
    for (let i = 0; i < teamworkIds.length; i++) {
      teamworkRecord[String(i)] = teamworkIds[i];
    }
    const ctx: CombatContext = {
      ...baseContext,
      accountProfile: {
        ...baseProfile,
        meta: {
          ...baseProfile.meta,
          mainHero: mainId,
          synergy: synEnabled,
          synergyLevel: synEnabled ? synergyLevel : 0,
          harmonyL: synEnabled ? leftId : undefined,
          harmonyR: synEnabled ? rightId : undefined,
          teamwork: teamworkRecord,
          matrixLevel: synEnabled ? matrixLevel : 0,
        },
        heroes,
      },
    };
    return evaluateLoadout(loadout, ctx).multiplier;
  };

  return {
    baseHeroCount: ALL_HERO_IDS.length,
    heroIndex: HERO_INDEX,
    synergyEnabled,
    withXeno,
    clanAtkHeroPct,
    taloxa7Trigger,
    taloxa8Trigger,
    taloxa10Trigger,
    scoreFast,
    scoreWithDonVulBench,
    fillBaseHeroesBuf,
    getHarmonyLevelPacked,
    getHarmonyMilestonePacked,
    getSynergyPacked,
    getMatrixPacked,
    scoreExact,
  };
}

export { calcHarmonyLevels };

/**
 * 《弹壳特攻队》特工 / 同调协同 / 连携技能 / 矩阵小队 1:1 数值聚合引擎
 * 完整复刻 sio-tools.exp0.dev:
 * - mod 569402 (Harmony 同调左右协同与金星暴击里程碑)
 * - mod 788015 (Heroes 全员光环 / 主战被动 / 连携技能 / 特工衍生公式)
 * - mod 784167 (Matrix 矩阵小队 5 人选拔 / 矩阵核心阶梯 / 矩阵增伤)
 * - mod 277588 (Synergy 同调等级 1~100 节点)
 */

import { clanLevelAtkHeroPercent } from '../constants/guild-database';
import {
  ALL_HERO_IDS,
  AWAKENING_CORES_COUNT_CUMULATED,
  BASE_FLASHRIFT_RIP,
  EMBER_INTERVAL,
  EXPOSED_STACKS,
  FLASHRIFT_INTERVAL,
  HARMONY_LEVEL_STATS,
  HARMONY_STAR_MILESTONES,
  HERO_DATABASE,
  MATRIX_CORES_COUNT_CUMULATED,
  MATRIX_DATABASE,
  MATRIX_MAX_LEVEL,
  SHARDS_COUNT_CUMULATED,
  SYNERGY_LEVEL_STATS,
  S_HERO_IDS,
  type PartialHeroStats,
  type SurvivorHeroId,
} from '../constants/hero-database';
import { WEAKSPOT_EFFICIENCY } from '../constants/sio-database';
import type { StatKey } from '../constants/stat-keys';
import type { StatTracer } from './stat-tracer';
import type {
  AccountMetaConfig,
  AccountProfile,
  HeroEntryConfig,
  SioGameMode,
} from '../types/account-profile';

function addThresholdStats(
  out: PartialHeroStats,
  table: Partial<Record<number, PartialHeroStats>> | undefined,
  threshold: number,
  tracer?: StatTracer,
  leaf?: string,
): void {
  if (!table || threshold < 0) return;
  for (const [lvStr, stats] of Object.entries(table)) {
    const lv = Number(lvStr);
    if (!Number.isFinite(lv) || lv > threshold || !stats) continue;
    for (const [k, v] of Object.entries(stats)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
      const key = k as StatKey;
      out[key] = (out[key] ?? 0) + v;
      if (tracer) {
        tracer.add(key, v, leaf, { threshold });
      }
    }
  }
}

function addFlatStats(
  out: PartialHeroStats,
  stats: PartialHeroStats | undefined,
  tracer?: StatTracer,
  leaf?: string,
): void {
  if (!stats) return;
  for (const [k, v] of Object.entries(stats)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
    const key = k as StatKey;
    out[key] = (out[key] ?? 0) + v;
    if (tracer) {
      tracer.add(key, v, leaf);
    }
  }
}

/**
 * 1:1 复刻 SIO mod 788015 L() 与官方 HeroWake.csv：
 * 根据主战特工总星级计算已解锁的连携技能格子数（0~4 格）：
 * 0~7★(0~1红)=0格, 8~9★(2~3红)=1格, 10~11★(4~5红)=2格, 12~13★(6~7红)=3格, 14★(8红/觉8)=4格
 */
export function calcTeamworkSlotCount(mainHeroStars: number): number {
  const red = Math.max(0, Math.min(8, Math.floor(mainHeroStars || 0) - 6));
  return Math.floor(red / 2);
}

export function normalizeTeamworkList(
  teamwork: AccountMetaConfig['teamwork'] | readonly string[] | undefined,
): SurvivorHeroId[] {
  if (!teamwork) return [];
  const raw = Array.isArray(teamwork) ? teamwork : Object.values(teamwork);
  const out: SurvivorHeroId[] = [];
  for (const id of raw) {
    if (typeof id === 'string' && id in HERO_DATABASE && !out.includes(id as SurvivorHeroId)) {
      out.push(id as SurvivorHeroId);
    }
  }
  return out;
}

export interface HarmonyStarSummary {
  goldStars: number;
  redStars: number;
  leftLevel: number;
  rightLevel: number;
}

/**
 * 1:1 复刻 SIO mod 569402: 根据 [mainHero, harmonyL, harmonyR] 的星级计算左右协同等级（0~6）与金星总数
 */
export function calcHarmonyLevels(
  heroes: Record<string, HeroEntryConfig>,
  mainHero?: string,
  harmonyL?: string,
  harmonyR?: string,
): HarmonyStarSummary {
  const trio = [mainHero, harmonyL, harmonyR];
  let goldStars = 0;
  let redStars = 0;
  for (let i = 0; i < trio.length; i++) {
    const id = trio[i];
    const stars = id ? (heroes[id]?.stars ?? 0) : 0;
    goldStars += Math.min(6, Math.max(0, stars));
    redStars += Math.max(0, stars - 6);
  }
  const activeRed = goldStars === 18 ? redStars : 0;
  const leftLevel = activeRed > 0 ? Math.min(6, Math.floor(activeRed / 4) + 1) : 0;
  const rightLevel = activeRed > 0 ? Math.min(6, Math.floor((activeRed + 2) / 4)) : 0;
  return { goldStars, redStars: activeRed, leftLevel, rightLevel };
}

/**
 * 1:1 复刻 SIO mod 569402 T(): 同调左右协同 + 18金星暴击里程碑词条
 */
export function calcHarmonyStats(
  synergyEnabled: boolean,
  mainHero: string | undefined,
  harmonyL: string | undefined,
  harmonyR: string | undefined,
  heroes: Record<string, HeroEntryConfig>,
  tracer?: StatTracer,
): PartialHeroStats {
  const out: PartialHeroStats = {};
  if (!synergyEnabled) return out;
  const { goldStars, leftLevel, rightLevel } = calcHarmonyLevels(
    heroes,
    mainHero,
    harmonyL,
    harmonyR,
  );
  if (harmonyL && harmonyL in HARMONY_LEVEL_STATS) {
    if (tracer) tracer.enter('harmonyL', { heroId: harmonyL, level: leftLevel });
    addThresholdStats(out, HARMONY_LEVEL_STATS[harmonyL as SurvivorHeroId], leftLevel, tracer);
    if (tracer) tracer.leave();
  }
  if (harmonyR && harmonyR in HARMONY_LEVEL_STATS) {
    if (tracer) tracer.enter('harmonyR', { heroId: harmonyR, level: rightLevel });
    addThresholdStats(out, HARMONY_LEVEL_STATS[harmonyR as SurvivorHeroId], rightLevel, tracer);
    if (tracer) tracer.leave();
  }
  if (tracer) tracer.enter('harmonyMilestones', { goldStars });
  addThresholdStats(out, HARMONY_STAR_MILESTONES, goldStars, tracer);
  if (tracer) tracer.leave();
  return out;
}

/**
 * 1:1 复刻 SIO mod 277588: 同调等级 1~100 节点词条 + atkHero = synergyLevel * 400
 */
export function calcSynergyLevelStats(
  synergyEnabled: boolean,
  synergyLevel: number,
  tracer?: StatTracer,
): PartialHeroStats {
  const out: PartialHeroStats = {};
  if (!synergyEnabled) return out;
  const lv = Math.max(0, Math.min(100, Math.floor(synergyLevel || 0)));
  if (tracer) tracer.enter('synergyLevel', { level: lv });
  addThresholdStats(out, SYNERGY_LEVEL_STATS, lv, tracer);
  out.atkHero = lv * 400;
  if (tracer) {
    tracer.add('atkHero', out.atkHero);
    tracer.leave();
  }
  return out;
}

export interface MatrixSquadResolution {
  available: boolean;
  members: SurvivorHeroId[];
  redStars: number;
  reachableLevel: number;
  fundedLevel: number;
  effectiveLevel: number;
  matrixCoresUsed: number;
  awakeningCoresUsed: number;
}

/**
 * 根据矩阵核心预算反推最多可资助的矩阵等级（0~11）
 */
export function resolveFundedMatrixLevel(matrixCores: number): number {
  const budget = Math.max(0, Math.floor(matrixCores || 0));
  let lv = 0;
  while (lv < MATRIX_MAX_LEVEL && MATRIX_CORES_COUNT_CUMULATED[lv + 1] <= budget) {
    lv++;
  }
  return lv;
}

/**
 * 1:1 复刻 SIO mod 784167: 矩阵小队 5 人选拔（主战 + 红星最高的其余 4 名 S 特工）与生效等级
 */
export function resolveMatrixSquadState(
  heroes: Record<string, HeroEntryConfig>,
  mainHero: string | undefined,
  synergyEnabled: boolean,
  matrixCoresOrLevel: { matrixCores?: number; matrixLevel?: number },
): MatrixSquadResolution {
  const getStars = (id: SurvivorHeroId): number => {
    const def = HERO_DATABASE[id];
    return Math.max(0, Math.min(heroes[id]?.stars ?? 0, def.starsLimit));
  };

  const isMainS = Boolean(mainHero && (S_HERO_IDS as readonly string[]).includes(mainHero));
  const sAtLeast6 = S_HERO_IDS.filter((id) => getStars(id) >= 6).length;
  const available = Boolean(synergyEnabled && isMainS && sAtLeast6 >= 3);

  const members: SurvivorHeroId[] = isMainS
    ? [
        mainHero as SurvivorHeroId,
        ...S_HERO_IDS.filter((id) => id !== mainHero)
          .sort((a, b) => getStars(b) - getStars(a))
          .slice(0, 4),
      ]
    : [...S_HERO_IDS].sort((a, b) => getStars(b) - getStars(a)).slice(0, 5);

  const redStars = members.reduce((sum, id) => sum + Math.max(0, getStars(id) - 6), 0);
  const reachableLevel = available
    ? MATRIX_DATABASE.reduce((best, entry) => (entry.needStars <= redStars ? entry.level : best), 0)
    : 0;

  const fundedLevel =
    matrixCoresOrLevel.matrixLevel !== undefined
      ? Math.max(0, Math.min(MATRIX_MAX_LEVEL, Math.floor(matrixCoresOrLevel.matrixLevel)))
      : resolveFundedMatrixLevel(matrixCoresOrLevel.matrixCores ?? 0);

  const effectiveLevel = Math.min(fundedLevel, reachableLevel);

  return {
    available,
    members,
    redStars,
    reachableLevel,
    fundedLevel,
    effectiveLevel,
    matrixCoresUsed: MATRIX_CORES_COUNT_CUMULATED[effectiveLevel] ?? 0,
    awakeningCoresUsed: AWAKENING_CORES_COUNT_CUMULATED.matrix[effectiveLevel] ?? 0,
  };
}

/**
 * 1:1 复刻 SIO mod 784167 e(): 计算矩阵小队生效词条
 */
export function calcMatrixStats(
  heroes: Record<string, HeroEntryConfig>,
  mainHero: string | undefined,
  synergyEnabled: boolean,
  matrixCoresOrLevel: { matrixCores?: number; matrixLevel?: number },
  gameMode: SioGameMode,
  tracer?: StatTracer,
): { stats: PartialHeroStats; state: MatrixSquadResolution } {
  const state = resolveMatrixSquadState(heroes, mainHero, synergyEnabled, matrixCoresOrLevel);
  const stats: PartialHeroStats = {};
  if (!synergyEnabled || state.effectiveLevel <= 0) {
    return { stats, state };
  }
  if (tracer) tracer.enter('matrixSquad', { effectiveLevel: state.effectiveLevel });
  for (let i = 0; i < MATRIX_DATABASE.length; i++) {
    const entry = MATRIX_DATABASE[i];
    if (entry.level > state.effectiveLevel) break;
    addFlatStats(stats, entry.stats, tracer);
    if (entry.modes && (gameMode === 'lme1' || gameMode === 'lme2' || gameMode === 'ee')) {
      addFlatStats(stats, entry.modes[gameMode], tracer);
    }
  }
  if (tracer) tracer.leave();
  return { stats, state };
}

const XENO_SYNC_RATE_HERO_BONUSES: Record<number, PartialHeroStats> = {
  7: { xenoSyncRate: 10 },
  8: { xenoSyncRate: 10 },
  10: { xenoSyncRate: 10 },
  12: { xenoSyncRate: 20 },
};

/**
 * 1:1 复刻 SIO mod 788015 h(): 全员特工光环 + 主战被动 + 连携技能 + 衍生机制公式
 */
export function calcHeroesStats(
  params: {
    heroes: Record<string, HeroEntryConfig>;
    mainHero?: string;
    synergy?: boolean;
    teamwork?: AccountMetaConfig['teamwork'] | readonly string[];
    skills?: Record<string, boolean>;
    clanLevel?: number;
    withXeno?: boolean;
  },
  tracer?: StatTracer,
): PartialHeroStats {
  const { heroes, mainHero, synergy, skills = {}, clanLevel, withXeno = false } = params;
  const rawTeamwork = normalizeTeamworkList(params.teamwork).filter((id) => id !== mainHero);
  const slotCap = mainHero ? calcTeamworkSlotCount(heroes[mainHero]?.stars ?? 0) : rawTeamwork.length;
  const teamwork = rawTeamwork.slice(0, slotCap);
  const teamworkSet = new Set<string>(teamwork);
  const m: PartialHeroStats = {};

  if (clanLevel) {
    const clanAtkHeroPct = clanLevelAtkHeroPercent(clanLevel);
    if (clanAtkHeroPct > 0) {
      m.atkHeroPercent = (m.atkHeroPercent ?? 0) + clanAtkHeroPct;
      if (tracer) {
        tracer.enter('clanLevel', { clanLevel });
        tracer.add('atkHeroPercent', clanAtkHeroPct);
        tracer.leave();
      }
    }
  }

  // Taloxa 团队协作触发裂伤覆盖率 (mod 788015 L1179-1186)
  if (teamworkSet.has('Taloxa')) {
    const taloxaStars = heroes.Taloxa?.stars ?? 0;
    if (
      (taloxaStars >= 7 && (skills['Rocket Mode'] || skills.Rocket)) ||
      (taloxaStars >= 8 && (skills['Laser Mode'] || skills.Laser)) ||
      (taloxaStars >= 10 && (skills['Drone Mode'] || skills.Drone))
    ) {
      m.lacerationUptime = 1;
      if (tracer) {
        tracer.enter('Taloxa');
        tracer.set('lacerationUptime', 1, 'teamwork');
        tracer.leave();
      }
    }
  }

  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    const entry = heroes[id];
    const stars = entry?.stars ?? 0;
    if (!stars || stars <= 0) continue;

    const def = HERO_DATABASE[id];
    const effLevel = synergy ? 120 : (entry?.level ?? 0);
    const starCap = mainHero === id || teamworkSet.has(id) || id === 'Vulcan' ? stars : Math.min(stars, 5);
    if (tracer) tracer.enter(id, { stars: starCap, effLevel });

    addThresholdStats(m, def.level, effLevel, tracer, 'level');
    addThresholdStats(m, def.stars, starCap, tracer, 'stars');
    if (withXeno && (mainHero === id || teamworkSet.has(id) || id === 'Vulcan') && (id === 'April' || id === 'Splinter')) {
      addThresholdStats(m, XENO_SYNC_RATE_HERO_BONUSES, stars, tracer, 'xenoSync');
    }

    if (mainHero === id && def.passives) {
      addThresholdStats(m, def.passives, stars, tracer, 'passive');
    }
    if (tracer) tracer.leave();
  }

  if (teamworkSet.has('Raphael') || teamworkSet.has('Michelangelo')) {
    m.lacerationUptime = (m.lacerationUptime ?? 0) + 0.25;
    if (tracer) {
      const heroId = teamworkSet.has('Raphael') ? 'Raphael' : 'Michelangelo';
      tracer.enter(heroId);
      tracer.add('lacerationUptime', 0.25, 'teamwork');
      tracer.leave();
    }
  }

  // Donatello 连携 SP 特工计数联动 (mod 788015 L1219-1239)
  const donStars = heroes.Donatello?.stars ?? 0;
  if (donStars > 0 && teamwork.length > 0) {
    let spCount = 0;
    for (let i = 0; i < teamwork.length; i++) {
      const def = HERO_DATABASE[teamwork[i]];
      if (def?.rarity === 'SP') spCount++;
    }
    if (spCount > 0) {
      if (tracer) tracer.enter('Donatello', { spCount });
      if (donStars >= 7) {
        const v = 3 * spCount;
        m.critRate = (m.critRate ?? 0) + v;
        if (tracer) tracer.add('critRate', v, 'sp_synergy');
      }
      if (donStars >= 8) {
        const v = 3 * spCount;
        m.critDamage = (m.critDamage ?? 0) + v;
        m.skillDamage = (m.skillDamage ?? 0) + v;
        if (tracer) {
          tracer.add('critDamage', v, 'sp_synergy');
          tracer.add('skillDamage', v, 'sp_synergy');
        }
      }
      if (donStars >= 10) {
        const v = 3 * spCount;
        m.shieldDamage = (m.shieldDamage ?? 0) + v;
        m.laceration = (m.laceration ?? 0) + v;
        if (tracer) {
          tracer.add('shieldDamage', v, 'sp_synergy');
          tracer.add('laceration', v, 'sp_synergy');
        }
      }
      if (donStars >= 12) {
        const v = 3 * spCount;
        m.poisoned = (m.poisoned ?? 0) + v;
        m.weakened = (m.weakened ?? 0) + v;
        m.chilled = (m.chilled ?? 0) + v;
        if (tracer) {
          tracer.add('poisoned', v, 'sp_synergy');
          tracer.add('weakened', v, 'sp_synergy');
          tracer.add('chilled', v, 'sp_synergy');
        }
      }
      if (tracer) tracer.leave();
    }
  }

  // 衍生特工机制换算 (mod 788015 L1241-1273)
  if (m.exposedDamage != null) {
    m.exposedDamage *= EXPOSED_STACKS;
    tracer?.scale('exposedDamage', EXPOSED_STACKS, 'current');
  }
  if (m.taloxaOverloadEff != null) {
    m.taloxaOverloadEff *= 5;
    tracer?.scale('taloxaOverloadEff', 5, 'current');
  }
  if (m.taloxaOverload != null) {
    const factor = (m.taloxaOverloadEff ?? 0) / 100;
    m.taloxaOverload *= factor;
    m.taloxaBeam = (((m.taloxaBeam ?? 0) / 100 + 1) * m.taloxaOverload) / 10;
    if (tracer) {
      tracer.scale('taloxaOverload', factor, 'current');
      tracer.enter(mainHero ?? 'Taloxa');
      tracer.set('taloxaBeam', m.taloxaBeam, 'derived');
      tracer.leave();
    }
  }
  if (m.crimsonBat != null) {
    m.crimsonBat += 1;
    if (tracer) {
      tracer.enter(mainHero ?? 'Elaine');
      tracer.add('crimsonBat', 1, 'derived');
      tracer.leave();
    }
  }
  if (m.wolfclaw != null) {
    m.wolfclaw += 1;
    if (tracer) {
      tracer.enter(mainHero ?? 'Elaine');
      tracer.add('wolfclaw', 1, 'derived');
      tracer.leave();
    }
  }
  if (m.joeyWeakSpot != null) {
    m.joeyWeakSpot *= WEAKSPOT_EFFICIENCY;
    tracer?.scale('joeyWeakSpot', WEAKSPOT_EFFICIENCY, 'current');
  }
  if (m.flashriftRipFinal != null) {
    m.flashriftRip = (m.flashriftRipFinal + 100 * BASE_FLASHRIFT_RIP) / 650;
    m.flashriftRipFinal =
      (m.flashriftRipFinal + 100) * BASE_FLASHRIFT_RIP * ((m.joeyWeakSpot ?? 0) / 100 + 1);
    if (tracer) {
      tracer.enter(mainHero ?? 'Joey');
      tracer.set('flashriftRip', m.flashriftRip, 'derived');
      tracer.set('flashriftRipFinal', m.flashriftRipFinal, 'derived');
      tracer.leave();
    }
  }
  if (m.flashriftRipEfficiency != null) {
    m.flashriftRipEfficiency /= FLASHRIFT_INTERVAL;
    tracer?.scale('flashriftRipEfficiency', 1 / FLASHRIFT_INTERVAL, 'current');
  }
  const nezhaStars = heroes.Nezha?.stars ?? 0;
  if (nezhaStars >= 12 && m.emberUptime) {
    m.emberUptime += m.emberUptime;
    tracer?.scale('emberUptime', 2, 'current');
  }
  if (m.emberRamp) {
    const offset = m.emberRamp * (nezhaStars >= 12 ? 0.5 * EMBER_INTERVAL : EMBER_INTERVAL);
    m.divineFire = (m.divineFire ?? 0) - offset;
    if (tracer) {
      tracer.enter('Nezha');
      tracer.add('divineFire', -offset, 'passive');
      tracer.leave();
    }
  }
  if (m.divineFireUptime != null) {
    const emberUp = m.emberUptime ?? 0;
    m.divineFireUptime += emberUp;
    if (tracer && emberUp !== 0) {
      tracer.enter('Nezha');
      tracer.add('divineFireUptime', emberUp, 'emberUptime');
      tracer.leave();
    }
  }

  return m;
}

export interface SurvivorAggregationResult {
  stats: PartialHeroStats;
  harmony: HarmonyStarSummary;
  matrix: MatrixSquadResolution;
}

/**
 * 统一汇聚特工 4 大子项（全员+主战+连携、同调协同、同调等级、矩阵小队）
 * 当 AccountProfile.heroes 为空对象且未配置 mainHero 时直接返回空统计，确保 0 回归
 */
export function aggregateSurvivors(
  profile: AccountProfile | undefined,
  skillsRecord: Record<string, boolean>,
  gameMode: SioGameMode,
  tracer?: StatTracer,
): SurvivorAggregationResult {
  const heroes = profile?.heroes ?? {};
  const meta = profile?.meta;
  const hasHeroes = Boolean(meta?.mainHero) || Object.keys(heroes).length > 0;

  if (!hasHeroes) {
    return {
      stats: {},
      harmony: { goldStars: 0, redStars: 0, leftLevel: 0, rightLevel: 0 },
      matrix: {
        available: false,
        members: [],
        redStars: 0,
        reachableLevel: 0,
        fundedLevel: 0,
        effectiveLevel: 0,
        matrixCoresUsed: 0,
        awakeningCoresUsed: 0,
      },
    };
  }

  const synergyEnabled = Boolean(meta?.synergy);
  const synergyLevel = meta?.synergyLevel ?? 0;
  const stats: PartialHeroStats = {};

  if (tracer) tracer.enter('hero');

  addFlatStats(
    stats,
    calcHeroesStats(
      {
        heroes,
        mainHero: meta?.mainHero,
        synergy: synergyEnabled,
        teamwork: meta?.teamwork,
        skills: skillsRecord,
        clanLevel: meta?.clanLevel,
        withXeno: Boolean(profile?.xenoPets?.active?.petId),
      },
      tracer,
    ),
  );

  const harmony = calcHarmonyLevels(heroes, meta?.mainHero, meta?.harmonyL, meta?.harmonyR);
  addFlatStats(
    stats,
    calcHarmonyStats(synergyEnabled, meta?.mainHero, meta?.harmonyL, meta?.harmonyR, heroes, tracer),
  );
  addFlatStats(stats, calcSynergyLevelStats(synergyEnabled, synergyLevel, tracer));

  const matrixRes = calcMatrixStats(
    heroes,
    meta?.mainHero,
    synergyEnabled,
    { matrixLevel: meta?.matrixLevel },
    gameMode,
    tracer,
  );
  addFlatStats(stats, matrixRes.stats);

  if (tracer) tracer.leave();

  return {
    stats,
    harmony,
    matrix: matrixRes.state,
  };
}

export interface SurvivorResourceSummary {
  awakeningCores: number;
  sShards: number;
  spShards: number;
  matrixCores: number;
  synergyCores: number;
  heroCores: number;
  matrixAwakeningCores: number;
}

/**
 * 计算单特工指定星级的累计核心与碎片消耗
 */
export function calcSingleHeroCost(heroId: SurvivorHeroId, stars: number): {
  cores: number;
  shards: number;
} {
  const def = HERO_DATABASE[heroId];
  const lv = Math.max(0, Math.min(def.starsLimit, Math.floor(stars || 0)));
  return {
    cores: AWAKENING_CORES_COUNT_CUMULATED[def.rarity][lv] ?? 0,
    shards: SHARDS_COUNT_CUMULATED[def.rarity][lv] ?? 0,
  };
}

/**
 * 统计当前特工配置总消耗（觉醒核心、S 碎片、SP 碎片、矩阵核心）
 */
export function calcSurvivorResourceSummary(params: {
  heroes: Record<string, HeroEntryConfig>;
  synergyEnabled: boolean;
  synergyLevel: number;
  mainHero?: string;
  matrixCores: number;
}): SurvivorResourceSummary {
  let heroCores = 0;
  let sShards = 0;
  let spShards = 0;

  for (let i = 0; i < ALL_HERO_IDS.length; i++) {
    const id = ALL_HERO_IDS[i];
    const stars = params.heroes[id]?.stars ?? 0;
    if (stars <= 0) continue;
    const def = HERO_DATABASE[id];
    const c = calcSingleHeroCost(id, stars);
    heroCores += c.cores;
    if (def.rarity === 'S') sShards += c.shards;
    else if (def.rarity === 'SP') spShards += c.shards;
  }

  const synLv = params.synergyEnabled
    ? Math.max(0, Math.min(100, Math.floor(params.synergyLevel || 0)))
    : 0;
  const synergyCores = AWAKENING_CORES_COUNT_CUMULATED.synergy[synLv] ?? 0;
  const synergyShards = SHARDS_COUNT_CUMULATED.synergy[synLv] ?? 0;
  sShards += synergyShards;

  const matrixState = resolveMatrixSquadState(
    params.heroes,
    params.mainHero,
    params.synergyEnabled,
    { matrixCores: params.matrixCores },
  );

  return {
    awakeningCores: heroCores + synergyCores + matrixState.awakeningCoresUsed,
    sShards,
    spShards,
    matrixCores: matrixState.matrixCoresUsed,
    synergyCores,
    heroCores,
    matrixAwakeningCores: matrixState.awakeningCoresUsed,
  };
}

const TEAMWORK_STAT_ZH: Partial<Record<StatKey, string>> = {
  critDamage: '暴伤',
  critRate: '暴击',
  skillDamage: '技伤',
  vulnerability: '易伤',
  laceration: '裂伤',
  shieldDamage: '护盾伤',
  poisoned: '毒伤',
  chilled: '冰伤',
  weakened: '虚弱伤',
  divineFire: '神火伤',
  exposedDamage: '破防伤',
  damageBoss: '首领伤',
};

/**
 * 格式化连携技能的“连携伤害/增幅”文案（绝不展示红几觉几文字）
 */
export function formatTeamworkDamageLabel(
  heroId: SurvivorHeroId,
  stars: number,
  spTeamworkCount = 1,
): string {
  const def = HERO_DATABASE[heroId];
  const lv = Math.max(0, Math.min(def.starsLimit, Math.floor(stars || 0)));

  if (heroId === 'Elaine') {
    const syncBonus = lv >= 14 ? 10 : lv >= 12 ? 8 : lv >= 10 ? 6 : lv >= 8 ? 4 : lv >= 7 ? 2 : 0;
    return syncBonus > 0 ? `兽灵同步 +${syncBonus}%` : '未解锁连携';
  }

  if (heroId === 'Donatello') {
    if (lv < 7) return '未解锁连携';
    const pct = 3 * Math.max(1, spTeamworkCount);
    const tiers = (lv >= 7 ? 1 : 0) + (lv >= 8 ? 1 : 0) + (lv >= 10 ? 1 : 0) + (lv >= 12 ? 1 : 0);
    return `SP连携 +${pct}%×${tiers}`;
  }

  if (heroId === 'April' || heroId === 'Splinter') {
    const sync = (lv >= 7 ? 10 : 0) + (lv >= 8 ? 10 : 0) + (lv >= 10 ? 10 : 0) + (lv >= 12 ? 20 : 0);
    return sync > 0 ? `异宠同步 +${sync}%` : '未解锁连携';
  }

  if (lv < 7) {
    return '未解锁连携';
  }

  const acc: PartialHeroStats = {};
  for (const [kStr, statObj] of Object.entries(def.stars)) {
    const req = Number(kStr);
    if (req >= 7 && req <= lv && statObj) {
      addFlatStats(acc, statObj);
    }
  }

  if (acc.exposedDamage) {
    acc.exposedDamage *= EXPOSED_STACKS;
  }

  const parts: string[] = [];
  const priorityKeys: StatKey[] = [
    'laceration',
    'divineFire',
    'critDamage',
    'skillDamage',
    'vulnerability',
    'exposedDamage',
    'shieldDamage',
    'chilled',
    'poisoned',
    'critRate',
  ];

  for (const key of priorityKeys) {
    const val = acc[key];
    if (val && val > 0) {
      const label = TEAMWORK_STAT_ZH[key] ?? key;
      parts.push(`${label}+${Math.round(val)}%`);
      if (parts.length >= 2) break;
    }
  }

  if (parts.length === 0) {
    return '无额外增伤';
  }
  return parts.join(' ');
}

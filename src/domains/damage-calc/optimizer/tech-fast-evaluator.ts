/**
 * Stage 2 谐振优化器零分配预编译求值器
 * 1:1 精确对齐 evaluateLoadout()，将每轮内层评估从 ~250µs 降至 ~2µs（~100x 提速）：
 * 1. 装备 6 部位静态面板 + 外围系统基线 + CFP 静态项在 Stage 2 启动时一次性预编译进 equipBaseBuf；
 * 2. 异星神炼 6 部位条件查表按 7-bit 技能触发掩码懒缓存（最多 128 组）；
 * 3. 单科技配件按 (techId, mode, rarity, resonance, overload) 记忆化编译为平铺 Int32/Float64 增量数组
 *    与 16 态 (eb, at, hf, ec) 预计算科技直伤/被动池输出；
 * 4. 内层评估直接复用 Float64Array / FastEvalWorkspace 调用 evaluateBufferExact，零对象分配。
 */

import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  type StatMap,
} from '../constants/gear-whitelist';
import {
  calcDoomsteedLine8BossBonus,
  getMountStarMaxLines,
} from '../constants/mount-database';
import {
  EE_BOSS_DAMAGE_SCALE,
  LASER_MULTIPLIER,
  MATCH_DURATION,
  PASSIVE_AFFECTED_SKILLS,
  PASSIVE_POOL_SIZE,
  PASSIVE_SKILL_POOL_AT,
  PASSIVE_SKILL_POOL_EB,
  PASSIVE_SKILL_POOL_EC,
  PASSIVE_SKILL_POOL_HF,
  PASSIVE_SS_WEAPON_SKILL_IDX,
  SIO_BASE_DAMAGE,
  SIO_PASSIVE_POOLING,
  SIO_TRANSMUTE_CONDITIONS,
  SKILL_TO_POOL_INDEX,
  SS_MISC_PATH_SCALE,
  WEAKSPOT_EFFICIENCY,
  bestTransmuteCondition,
  calcReviveMultiplier,
  getTransmuteCdValue,
  getTransmuteEffectValue,
} from '../constants/sio-database';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  DEFAULT_MODES,
  SKILL_SENSITIVE_STATS,
  TECH_PART_META,
  getTechModeDatabaseEntry,
  lookupCumulativeStats,
  type ActiveSkillId,
  type TechMainRarity,
  type TechModeId,
  type TechPartId,
} from '../constants/tech-database';
import {
  RESONANCE_STATS,
  getCumulativeResonanceOverload,
  lookupResonanceDpsStep,
  type ResonanceStatOffset,
} from '../constants/tech-resonance-stats';
import {
  calcTeamworkSlotCount,
  normalizeTeamworkList,
} from '../engine/hero-eval';
import { validateMountBoard } from '../engine/mount-eval';
import {
  calcGlovesCritCoverage,
  computeSlotStaticStats,
  createFastEvalWorkspace,
  evaluateBufferExact,
  type CombatContext,
  type LoadoutMap,
} from '../engine/multiplier';
import { sumThresholdStats } from '../engine/stat-vector';
import {
  resolveCombatRuntime,
  type ResolvedCombatRuntime,
  type TechRuntimeSlice,
} from '../engine/subsystems';
import {
  calcCooldownReduction,
  type CooldownExtraParams,
} from '../engine/tech-eval';
import {
  createEmptyAccountProfile,
  type CollectibleEntryConfig,
  type TechEntryConfig,
} from '../types/account-profile';

/** 所有可能出现在 Stage 2 技能组合中的主动技能位索引表（0..15 < 31，安全适配 32-bit 位掩码） */
export const FAST_ACTIVE_SKILL_ORDER: readonly ActiveSkillId[] = [
  'Drone Mode',
  'Forcefield Mode',
  'Drill Shot Mode',
  'Rocket Mode',
  'Soccer Mode',
  'Durian Mode',
  'Lightning Mode',
  'Boomerang Mode',
  'Laser Mode',
  'Guardian Mode',
  'Molotov Mode',
  'Brick Mode',
  'Drone',
  'Drill',
  'Rocket',
  'Molotov',
] as const;

export const FAST_SKILL_BIT_MAP: Readonly<Record<string, number>> = Object.fromEntries(
  FAST_ACTIVE_SKILL_ORDER.map((sk, idx) => [sk, 1 << idx]),
);

const PASSIVE_SKILL_INDEX_MAP: Readonly<Record<string, number>> = Object.fromEntries(
  PASSIVE_AFFECTED_SKILLS.map((sk, idx) => [sk, idx]),
);

const SYNTHETIC_LINKED_RULES: readonly {
  twinTech: TechPartId;
  twinMode: TechModeId;
  baseTech: TechPartId;
  requiredSkill: ActiveSkillId;
}[] = [
  {
    twinTech: 'Energy Guidance System',
    twinMode: 'Forcefield Mode',
    baseTech: 'Precision Device',
    requiredSkill: 'Drone',
  },
  {
    twinTech: 'Antimatter Maintainer',
    twinMode: 'Rocket Mode',
    baseTech: 'Antimatter Generator',
    requiredSkill: 'Drill',
  },
  {
    twinTech: 'Antimatter Maintainer',
    twinMode: 'Drill Shot Mode',
    baseTech: 'Hi-Maintainer',
    requiredSkill: 'Rocket',
  },
  {
    twinTech: 'Hi-Gravity Pulser',
    twinMode: 'Brick Mode',
    baseTech: 'Energy Diffuser',
    requiredSkill: 'Molotov',
  },
];

export interface CompiledTechEntry {
  modeBit: number;
  alwaysIdx: Int32Array;
  alwaysVal: Float64Array;
  condIdx: Int32Array;
  condVal: Float64Array;
  hasExtraStats: boolean;
  aMask: number;
  aUptimeMask: number;
  aCritRate: number;
  aCritDamage: number;
  aSkillDamage: number;
  aVulnerability: number;
  aShieldDamage: number;
  aDamageBoss: number;
  aPoisoned: number;
  aWeakened: number;
  aChilled: number;
  aLaceration: number;
  aPoisonedUptime: number;
  aWeakenedUptime: number;
  aChilledUptime: number;
  aLacerationUptime: number;
  cMask: number;
  cUptimeMask: number;
  cCritRate: number;
  cCritDamage: number;
  cSkillDamage: number;
  cVulnerability: number;
  cShieldDamage: number;
  cDamageBoss: number;
  cPoisoned: number;
  cWeakened: number;
  cChilled: number;
  cLaceration: number;
  cPoisonedUptime: number;
  cWeakenedUptime: number;
  cChilledUptime: number;
  cLacerationUptime: number;
  hasCe: boolean;
  poolSkillIdx: number;
  ceByMask: Float64Array;
  poolEbOut: Float64Array;
  poolAtOut: Float64Array;
  poolHfOut: Float64Array;
  poolEcOut: Float64Array;
  ebC: Float64Array;
  atC: Float64Array;
  hfC: Float64Array;
  ecC: Float64Array;
  normC: Float64Array;
  syntheticChild?: {
    requiredSkillBit: number;
    entry: CompiledTechEntry;
  };
}

interface TransmuteTables {
  cond: Int8Array[];
  eff: Float64Array[];
  cd: Float64Array[];
}

interface ResolvedTransmuteFast {
  dmgAdd: number;
  activeCount: number;
  activeEffects: Float64Array;
  activeEffectCounts: Int32Array;
  activeExplicitEffects: Int8Array;
  maxChilledAdd: number;
  maxPoisonAdd: number;
  maxWeakAdd: number;
}

const EPS_50 = 50 - 1e-9;
const EPS_100 = 100 - 1e-9;
const EPS_250 = 250 - 1e-9;

function clamp01Fast(val: number): number {
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

function clampStarFast(val: number, max: number): number {
  return val <= 0 ? 0 : val >= max ? max : val | 0;
}

const FAST_TWIN_STAT_KEYS = new Set<string>([
  'critRate',
  'critDamage',
  'skillDamage',
  'vulnerability',
  'shieldDamage',
  'damageBoss',
  'poisoned',
  'weakened',
  'chilled',
  'laceration',
  'poisonedUptime',
  'weakenedUptime',
  'chilledUptime',
  'lacerationUptime',
]);

export interface FastTechEvaluator {
  compileTech: (
    techId: TechPartId,
    mode: TechModeId,
    rarity: TechMainRarity,
    resonance: number,
    overload: number,
  ) => CompiledTechEntry;
  canUseScalarEnvelope: (
    compiledTwins: readonly CompiledTechEntry[],
    twinCount: number,
    activeSkillBitsUnion: number,
  ) => boolean;
  evalFast: (
    compiledTwins: readonly CompiledTechEntry[],
    twinCount: number,
    activeSkillBits: number,
    transmuteMask: number,
    ebOn: boolean,
    atOn: boolean,
    hfOn: boolean,
    ecOn: boolean,
    hpOn: boolean,
  ) => number;
  evalEnvelopeFast: (
    minTwins: readonly CompiledTechEntry[],
    maxTwins: readonly CompiledTechEntry[],
    twinCount: number,
    activeSkillBits: number,
    transmuteMask: number,
    ebOn: boolean,
    atOn: boolean,
    hfOn: boolean,
    ecOn: boolean,
    hpOn: boolean,
  ) => number;
}

/** 计算给定主动技能列表的 7-bit 异星神炼触发掩码 */
export function computeTransmuteSkillMask(activeSkills: readonly string[]): number {
  let mask = 0;
  for (let i = 0; i < activeSkills.length; i++) {
    const sk = activeSkills[i];
    if (sk === 'Drone Mode' || sk === 'Drone') mask |= 1;
    else if (sk === 'Lightning Mode' || sk === 'Lightning') mask |= 2;
    else if (sk === 'Durian Mode' || sk === 'Durian') mask |= 4;
    else if (sk === 'Drill Shot Mode' || sk === 'Drill Shot') mask |= 8;
    else if (sk === 'Guardian Mode' || sk === 'Guardian') mask |= 16;
    else if (sk === 'Laser Mode' || sk === 'Laser') mask |= 32;
    else if (sk === 'Molotov Mode' || sk === 'Molotov') mask |= 64;
    else if (sk === 'Forcefield Mode' || sk === 'Forcefield') mask |= 128;
    else if (sk === 'Boomerang Mode' || sk === 'Boomerang') mask |= 256;
    else if (sk === 'Soccer Mode' || sk === 'Soccer Ball') mask |= 512;
    else if (sk === 'Rocket Mode' || sk === 'Rocket' || sk === 'RPG') mask |= 1024;
    else if (sk === 'Brick Mode' || sk === 'Brick') mask |= 2048;
  }
  return mask;
}

/** 计算给定主动技能列表的位掩码 */
export function computeActiveSkillBits(activeSkills: readonly string[]): number {
  let bits = 0;
  for (let i = 0; i < activeSkills.length; i++) {
    const b = FAST_SKILL_BIT_MAP[activeSkills[i]];
    if (b) bits |= b;
  }
  return bits;
}

function accumulateMap<K extends string>(
  target: Partial<Record<K, number>>,
  source: Partial<Record<K, number>> | undefined,
  scale = 1,
): void {
  if (!source) return;
  for (const [k, raw] of Object.entries(source)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) continue;
    const val = scale === 1 ? raw : raw * scale;
    if (val === 0) continue;
    const key = k as K;
    target[key] = (target[key] ?? 0) + val;
  }
}

function accumulateSkillPartitioned(
  alwaysOut: StatMap,
  condOut: StatMap,
  source: StatMap | undefined,
): void {
  if (!source) return;
  for (const [k, raw] of Object.entries(source)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) continue;
    const key = k as StatKey;
    const dest = SKILL_SENSITIVE_STATS.has(key) ? condOut : alwaysOut;
    dest[key] = (dest[key] ?? 0) + raw;
  }
}

function summarizeSetStars(
  memberNames: readonly string[],
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
) {
  let gold = 0;
  let red = 0;
  let goldEach = Infinity;
  let redEach = Infinity;
  for (let i = 0; i < memberNames.length; i++) {
    const stars = collectibles?.[memberNames[i]]?.stars ?? 0;
    gold += stars < 5 ? stars : 5;
    red += stars > 5 ? stars - 5 : 0;
    if (stars < goldEach) goldEach = stars;
    const redPart = stars - 5;
    if (redPart < redEach) redEach = redPart;
  }
  if (goldEach === Infinity) goldEach = 0;
  if (redEach === Infinity) redEach = 0;
  return { gold, red, total: gold + red, goldEach, redEach };
}

function evaluateGenericTechSets<K extends string>(
  sets:
    | Record<
        string,
        {
          collectibles: readonly string[];
          stars: {
            gold?: Record<number, Partial<Record<K, number>>>;
            red?: Record<number, Partial<Record<K, number>>>;
            goldEach?: Record<number, Partial<Record<K, number>>>;
            redEach?: Record<number, Partial<Record<K, number>>>;
            total?: Record<number, Partial<Record<K, number>>>;
          };
        }
      >
    | undefined,
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
  out: Partial<Record<K, number>>,
): void {
  if (!sets) return;
  for (const setDef of Object.values(sets)) {
    if (!setDef) continue;
    const s = summarizeSetStars(setDef.collectibles ?? [], collectibles);
    const { gold, red, total, goldEach, redEach } = setDef.stars;
    if (s.gold >= 10) accumulateMap(out, gold?.[10]);
    if (s.gold >= 15) accumulateMap(out, gold?.[15]);
    if (s.red >= 10) accumulateMap(out, red?.[10]);
    if (s.red >= 15) accumulateMap(out, red?.[15]);
    if (s.gold >= 20) accumulateMap(out, gold?.[20]);
    if (s.red >= 20) accumulateMap(out, red?.[20]);
    if (s.total >= 25) accumulateMap(out, total?.[25]);
    if (s.goldEach >= 3) accumulateMap(out, goldEach?.[3]);
    if (s.redEach >= 3) accumulateMap(out, redEach?.[3]);
  }
}

function packStatMap(map: StatMap): { idx: Int32Array; val: Float64Array } {
  const keys: number[] = [];
  const vals: number[] = [];
  for (const [k, v] of Object.entries(map)) {
    if (k === 'resonanceMultiplier') continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
    const si = STAT_INDEX[k as StatKey];
    if (si === undefined) continue;
    keys.push(si);
    vals.push(v);
  }
  return { idx: Int32Array.from(keys), val: Float64Array.from(vals) };
}

/**
 * 构建绑定到当前配装与外部面板的零分配快速求值器（Stage 2 每次调用初始化一次）
 */
export function createFastTechEvaluator(
  loadout: LoadoutMap,
  context: CombatContext,
  fixedBaseTechs: Record<string, TechEntryConfig>,
): FastTechEvaluator {
  const calcMode = context.calcMode ?? 'damage';
  const baseProfileMeta = {
    ...(context.accountProfile?.meta ?? {}),
    gameMode: context.gameMode,
    atkBase: context.atkBase ?? 120000,
    atkFinal: context.atkFinal ?? 10000,
    maxGear: context.equipLevel,
  };

  const emptyProfile = createEmptyAccountProfile({
    ...(context.accountProfile ?? {}),
    meta: baseProfileMeta,
    settings: {
      calcMode,
      revives: [...(context.revives ?? [0, 0, 0])],
    },
    techs: {},
    skills: {},
  });

  const baseCtx: CombatContext = {
    ...context,
    calcMode,
    activeSkills: undefined,
    accountProfile: emptyProfile,
  };
  const baseRt = resolveCombatRuntime(baseCtx);

  // 实盘末世战马 8 线动态中毒 160 倍数首领增伤补差基线（1:1 对齐 subsystems.ts:425-438 与 mount-eval.ts:688-696）
  let hasBoardDoomsteedLine8 = false;
  let baseDoomsteedTotalPoisoned = 0;
  let baseDoomsteedLine8Bonus = 0;
  const mountsCfg = emptyProfile.mountsConfig;
  if (mountsCfg?.activeMountId === 'Doomsteed') {
    const dm = mountsCfg.mounts.Doomsteed;
    if (dm?.enabled && dm.source === 'board') {
      const starCap = getMountStarMaxLines(dm.stars);
      if (starCap >= 8) {
        const valRes = validateMountBoard('Doomsteed', dm.placements);
        if (valRes.valid && Math.min(valRes.fullLines, starCap) >= 8) {
          hasBoardDoomsteedLine8 = true;
          const preMountProfile = createEmptyAccountProfile({
            ...emptyProfile,
            turf: undefined,
            evoTree: undefined,
            externalBaseStats: undefined,
            lmeStatsOverrides: undefined,
          });
          const preMountRt = resolveCombatRuntime({
            ...baseCtx,
            accountProfile: preMountProfile,
            extraContributors: undefined,
          });
          baseDoomsteedTotalPoisoned = preMountRt.baseStaticStats.poisoned ?? 0;
          baseDoomsteedLine8Bonus = calcDoomsteedLine8BossBonus(baseDoomsteedTotalPoisoned);
        }
      }
    }
  }

  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  const equipBaseBuf = createStatBuffer();
  for (const [k, v] of Object.entries(baseRt.baseStaticStats)) {
    if (v) equipBaseBuf[STAT_INDEX[k as StatKey]] += v;
  }

  let totalChaosStars = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS' || s.stashChaos) {
      totalChaosStars += Math.min(10, Math.max(0, s.c));
    }
    const staticMap = computeSlotStaticStats(s, baseCtx, baseRt);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) equipBaseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) equipBaseBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  const evolvePassives = loadout.Necklace.gearId === 'Judgment Necklace';
  const passiveFactorInput = evolvePassives ? 0.6 : 0.5;
  const cooldownExtra: CooldownExtraParams = {
    mainHero: emptyProfile.meta.mainHero,
    synergy: emptyProfile.meta.synergy,
    teamwork: emptyProfile.meta.teamwork,
    heroes: emptyProfile.heroes,
    evoTree: emptyProfile.evoTree,
    pets: emptyProfile.pets,
    petSkills: emptyProfile.petSkills,
  };
  const cdByEc: [number, number] = [
    calcCooldownReduction({ 'Energy Cube': false }, evolvePassives, cooldownExtra),
    calcCooldownReduction({ 'Energy Cube': true }, evolvePassives, cooldownExtra),
  ];
  const baseCooldownReduction = equipBaseBuf[STAT_INDEX.cooldownReduction];

  // 预计算 ssWeapon 在 ec=0/1 下的 4 项被动池值
  const ssPool = SKILL_TO_POOL_INDEX.ssWeapon;
  const ssPoolEbIdx = ssPool['Exo Bracer'];
  const ssPoolAtIdx = ssPool['Ammo Thruster'];
  const ssPoolHfIdx = ssPool['HE Fuel'];
  const ssPoolEcIdx = ssPool['Energy Cube'];
  const ssPoolEbVal = SIO_PASSIVE_POOLING['Exo Bracer']?.ssWeapon?.(passiveFactorInput) ?? 1;
  const ssPoolAtVal = SIO_PASSIVE_POOLING['Ammo Thruster']?.ssWeapon?.(passiveFactorInput) ?? 1;
  const ssPoolHfVal = SIO_PASSIVE_POOLING['HE Fuel']?.ssWeapon?.(passiveFactorInput) ?? 1;
  const ssPoolEcVals: [number, number] = [
    SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon?.(cdByEc[0]) ?? 1,
    SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon?.(cdByEc[1]) ?? 1,
  ];

  // Taloxa 团队协作裂伤覆盖率判定（1:1 对齐 hero-eval.ts:316-349）
  const mainHero = emptyProfile.meta.mainHero;
  const rawTeamwork = normalizeTeamworkList(emptyProfile.meta.teamwork).filter(
    (id) => id !== mainHero,
  );
  const teamworkSlotCap = mainHero
    ? calcTeamworkSlotCount(emptyProfile.heroes?.[mainHero]?.stars ?? 0)
    : rawTeamwork.length;
  const teamworkList = rawTeamwork.slice(0, teamworkSlotCap);
  const taloxaTeamStars = teamworkList.includes('Taloxa')
    ? (emptyProfile.heroes?.Taloxa?.stars ?? 0)
    : 0;
  const BIT_ROCKET_ANY = (FAST_SKILL_BIT_MAP['Rocket Mode'] ?? 0) | (FAST_SKILL_BIT_MAP.Rocket ?? 0);
  const BIT_LASER = FAST_SKILL_BIT_MAP['Laser Mode'] ?? 0;
  const BIT_DRONE_ANY = (FAST_SKILL_BIT_MAP['Drone Mode'] ?? 0) | (FAST_SKILL_BIT_MAP.Drone ?? 0);

  const collectibles = emptyProfile.collectibles;
  const upgradedCollectibles = baseRt.upgradedCollectibles;
  const eeBossScaleMap =
    baseRt.gameMode === 'ee'
      ? EE_BOSS_DAMAGE_SCALE[emptyProfile.meta.eeBoss ?? 'normal']
      : undefined;
  const eeOmnipower = emptyProfile.meta.eeOmnipower;
  const eeOmnipowerActive =
    baseRt.gameMode === 'ee' && emptyProfile.meta.eeSkills?.[1] !== -1 && Boolean(eeOmnipower);

  // 12-bit 异星神炼查表懒缓存
  const transmuteCache = new Map<number, TransmuteTables>();
  const getTransmuteTables = (mask: number): TransmuteTables => {
    let cached = transmuteCache.get(mask);
    if (cached) return cached;
    const hasSkillFn = (s: string): boolean => {
      if (s === 'Drone Mode' || s === 'Drone') return (mask & 1) !== 0;
      if (s === 'Lightning Mode' || s === 'Lightning') return (mask & 2) !== 0;
      if (s === 'Durian Mode' || s === 'Durian') return (mask & 4) !== 0;
      if (s === 'Drill Shot Mode' || s === 'Drill Shot') return (mask & 8) !== 0;
      if (s === 'Guardian Mode' || s === 'Guardian') return (mask & 16) !== 0;
      if (s === 'Laser Mode' || s === 'Laser') return (mask & 32) !== 0;
      if (s === 'Molotov Mode' || s === 'Molotov') return (mask & 64) !== 0;
      if (s === 'Forcefield Mode' || s === 'Forcefield') return (mask & 128) !== 0;
      if (s === 'Boomerang Mode' || s === 'Boomerang') return (mask & 256) !== 0;
      if (s === 'Soccer Mode' || s === 'Soccer Ball') return (mask & 512) !== 0;
      if (s === 'Rocket Mode' || s === 'Rocket' || s === 'RPG') return (mask & 1024) !== 0;
      if (s === 'Brick Mode' || s === 'Brick') return (mask & 2048) !== 0;
      return false;
    };
    const slotCount = GEAR_SLOT_ORDER.length;
    const cond: Int8Array[] = new Array(slotCount * 2);
    const eff: Float64Array[] = new Array(slotCount * 2);
    const cd: Float64Array[] = new Array(slotCount * 2);
    for (let idx = 0; idx < slotCount * 2; idx++) {
      const slotName = GEAR_SLOT_ORDER[idx % slotCount];
      const noCrit = idx >= slotCount;
      const conds = SIO_TRANSMUTE_CONDITIONS[slotName];
      const cArr = new Int8Array(14);
      const eArr = new Float64Array(14);
      const cdArr = new Float64Array(14);
      for (let xLv = 0; xLv <= 13; xLv++) {
        const ci = bestTransmuteCondition(slotName, xLv, hasSkillFn, noCrit, baseRt.gameMode);
        const cdVal = ci >= 0 ? conds[ci]?.cd : undefined;
        cArr[xLv] = ci;
        eArr[xLv] = getTransmuteEffectValue(cdVal);
        cdArr[xLv] = getTransmuteCdValue(cdVal);
      }
      cond[idx] = cArr;
      eff[idx] = eArr;
      cd[idx] = cdArr;
    }
    cached = { cond, eff, cd };
    transmuteCache.set(mask, cached);
    return cached;
  };

  // 单配件预编译缓存（每次 Stage 2 仅产生约 50~250 个唯一键）
  const techCompileCache = new Map<string, CompiledTechEntry>();
  const tmpPools = new Float64Array(PASSIVE_POOL_SIZE);

  function compileSingleEntry(
    techId: TechPartId,
    mode: TechModeId,
    rarity: TechMainRarity,
    resonance: number,
    overload: number,
    includeSynthetic: boolean,
  ): CompiledTechEntry {
    const cacheKey = `${techId}|${mode}|${rarity}|${resonance}|${overload}|${includeSynthetic ? 1 : 0}`;
    const hit = techCompileCache.get(cacheKey);
    if (hit) return hit;

    const alwaysMap: StatMap = {};
    const condMap: StatMap = {};
    const dbEntry = getTechModeDatabaseEntry(techId, mode);
    if (dbEntry) {
      const colSetRaw: StatMap = {};
      if (dbEntry.collectibles) {
        for (const [colName, colDef] of Object.entries(dbEntry.collectibles)) {
          const stars = collectibles?.[colName]?.stars ?? 0;
          accumulateMap(
            colSetRaw,
            lookupCumulativeStats(colDef.stars, stars),
            upgradedCollectibles.has(colName) ? 1.33 : 1,
          );
        }
      }
      evaluateGenericTechSets(dbEntry.sets, collectibles, colSetRaw);

      const colAlways: StatMap = {};
      const colCond: StatMap = {};
      accumulateSkillPartitioned(colAlways, colCond, colSetRaw);

      const ovlStats = lookupCumulativeStats(dbEntry.overload, overload);
      const ovlAlways: StatMap = {};
      const ovlCond: StatMap = {};
      accumulateSkillPartitioned(ovlAlways, ovlCond, ovlStats);

      accumulateMap(alwaysMap, dbEntry.rarity[rarity]);
      accumulateMap(alwaysMap, colAlways);
      accumulateMap(alwaysMap, ovlAlways);
      accumulateMap(alwaysMap, lookupCumulativeStats(dbEntry.resonance, resonance));

      accumulateMap(condMap, dbEntry.deployedRarity[rarity]);
      accumulateMap(condMap, colCond);
      accumulateMap(condMap, ovlCond);
      accumulateMap(condMap, lookupCumulativeStats(dbEntry.deployedResonance, resonance));
    }

    const alwaysPacked = packStatMap(alwaysMap);
    const condPacked = packStatMap(condMap);

    const resStats = RESONANCE_STATS[mode];
    const poolSkillIdx = PASSIVE_SKILL_INDEX_MAP[mode] ?? -1;
    const ceByMask = new Float64Array(16);
    const poolEbOut = new Float64Array(16).fill(1);
    const poolAtOut = new Float64Array(16).fill(1);
    const poolHfOut = new Float64Array(16).fill(1);
    const poolEcOut = new Float64Array(16).fill(1);
    const ebC = new Float64Array(16);
    const atC = new Float64Array(16);
    const hfC = new Float64Array(16);
    const ecC = new Float64Array(16);
    const normC = new Float64Array(16);
    let hasCe = false;

    if (resStats) {
      hasCe = true;
      const resAddon: ResonanceStatOffset = {};
      if (resStats.collectibles) {
        for (const [colName, colDef] of Object.entries(resStats.collectibles)) {
          const stars = collectibles?.[colName]?.stars ?? 0;
          accumulateMap(
            resAddon,
            lookupResonanceDpsStep(colDef.stars, stars),
            upgradedCollectibles.has(colName) ? 1.33 : 1,
          );
        }
      }
      evaluateGenericTechSets(resStats.sets, collectibles, resAddon);

      const ovlOffset = getCumulativeResonanceOverload(mode, overload);
      const h1 = (resAddon.h1 ?? 0) + ovlOffset.h1 + 1;
      const h2 = (resAddon.h2 ?? 0) + ovlOffset.h2 + 1;
      const h3 = (resAddon.h3 ?? 0) + ovlOffset.h3 + 1;
      const h4 = (resAddon.h4 ?? 0) + ovlOffset.h4 + 1;
      const h5 = (resAddon.h5 ?? 0) + ovlOffset.h5 + 1;

      let prefix = 1 + (resAddon.mult ?? 0) + ovlOffset.mult;
      if (resStats.modeKind === 1) prefix *= h1 * h2;
      else if (resStats.modeKind === 2) prefix *= h1;
      prefix *= resStats.rarity[rarity] ?? 1;

      const getter = lookupResonanceDpsStep(resStats.resonance, resonance) ?? 1;
      const poolIdx = SKILL_TO_POOL_INDEX[mode];
      const isEternal = rarity === 'Eternal' ? 1 : 0;

      const baseScale = SIO_BASE_DAMAGE[mode] ?? 1;
      const bossScale = eeBossScaleMap?.[mode];
      let finalScale = bossScale === undefined ? baseScale : baseScale * bossScale;
      if (eeOmnipowerActive && eeOmnipower && mode.includes(eeOmnipower)) {
        finalScale *= 1.5;
      }

      for (let mask = 0; mask < 16; mask++) {
        const ebOn = (mask & 1) !== 0;
        const atOn = (mask & 2) !== 0;
        const hfOn = (mask & 4) !== 0;
        const ecBit = (mask >> 3) & 1;
        const cdVal = cdByEc[ecBit];
        const hasCd = Boolean(cdVal);

        let pEb = 1;
        let pAt = 1;
        let pHf = 1;
        let pEc = 1;

        if (poolIdx) {
          tmpPools[poolIdx['Exo Bracer']] = 1;
          tmpPools[poolIdx['Ammo Thruster']] = 1;
          tmpPools[poolIdx['HE Fuel']] = 1;
          tmpPools[poolIdx['Energy Cube']] = 1;

          if (ebOn) {
            pEb = SIO_PASSIVE_POOLING['Exo Bracer']?.[mode]?.(passiveFactorInput) ?? 1;
            tmpPools[poolIdx['Exo Bracer']] = pEb;
          }
          if (atOn) {
            pAt = SIO_PASSIVE_POOLING['Ammo Thruster']?.[mode]?.(passiveFactorInput) ?? 1;
            tmpPools[poolIdx['Ammo Thruster']] = pAt;
          }
          if (hfOn) {
            pHf = SIO_PASSIVE_POOLING['HE Fuel']?.[mode]?.(passiveFactorInput) ?? 1;
            tmpPools[poolIdx['HE Fuel']] = pHf;
          }
          if (hasCd) {
            pEc = SIO_PASSIVE_POOLING['Energy Cube']?.[mode]?.(cdVal) ?? 1;
            tmpPools[poolIdx['Energy Cube']] = pEc;
          }
        }

        let dmg =
          prefix *
          (typeof getter === 'function'
            ? getter(tmpPools, isEternal, h1, h2, h3, h4, h5)
            : getter);

        if (poolIdx) {
          const outEb = tmpPools[poolIdx['Exo Bracer']];
          const outAt = tmpPools[poolIdx['Ammo Thruster']];
          const outHf = tmpPools[poolIdx['HE Fuel']];
          const outEc = tmpPools[poolIdx['Energy Cube']];

          if (ebOn && pEb !== 1 && outEb === pEb) dmg *= pEb;
          if (atOn && pAt !== 1 && outAt === pAt) dmg *= pAt;
          if (hfOn && pHf !== 1 && outHf === pHf) dmg *= pHf;
          if (hasCd && pEc !== 1 && outEc === pEc) dmg *= pEc;

          poolEbOut[mask] = outEb;
          poolAtOut[mask] = outAt;
          poolHfOut[mask] = outHf;
          poolEcOut[mask] = outEc;
        }

        const scaledDmg = dmg * finalScale;
        ceByMask[mask] = scaledDmg;

        if (poolSkillIdx >= 0 && scaledDmg !== 0) {
          let prod = 1;
          if (ebOn) {
            const t = poolEbOut[mask];
            ebC[mask] = scaledDmg * (t - 1);
            prod *= t;
          }
          if (atOn) {
            const t = poolAtOut[mask];
            atC[mask] = scaledDmg * (t - 1);
            prod *= t;
          }
          if (hfOn) {
            const t = poolHfOut[mask];
            hfC[mask] = scaledDmg * (t - 1);
            prod *= t;
          }
          const effHasCd = Boolean(baseCooldownReduction || cdVal || 1);
          if (effHasCd) {
            const t = poolEcOut[mask];
            ecC[mask] = scaledDmg * (t - 1);
            prod *= t;
          }
          normC[mask] = scaledDmg / prod - scaledDmg;
        }
      }
    }

    // 检查是否存在 14 项常见双生属性之外的写入；若无则走零拷贝标量精确快路径
    let hasExtraStats = false;
    for (const [k, v] of Object.entries(alwaysMap)) {
      if (k === 'resonanceMultiplier' || !v) continue;
      if (!FAST_TWIN_STAT_KEYS.has(k)) {
        hasExtraStats = true;
        break;
      }
    }
    if (!hasExtraStats) {
      for (const [k, v] of Object.entries(condMap)) {
        if (k === 'resonanceMultiplier' || !v) continue;
        if (!FAST_TWIN_STAT_KEYS.has(k)) {
          hasExtraStats = true;
          break;
        }
      }
    }

    const aCritRate = alwaysMap.critRate ?? 0;
    const aCritDamage = alwaysMap.critDamage ?? 0;
    const aSkillDamage = alwaysMap.skillDamage ?? 0;
    const aVulnerability = alwaysMap.vulnerability ?? 0;
    const aShieldDamage = alwaysMap.shieldDamage ?? 0;
    const aDamageBoss = alwaysMap.damageBoss ?? 0;
    const aPoisoned = alwaysMap.poisoned ?? 0;
    const aWeakened = alwaysMap.weakened ?? 0;
    const aChilled = alwaysMap.chilled ?? 0;
    const aLaceration = alwaysMap.laceration ?? 0;
    const aPoisonedUptime = alwaysMap.poisonedUptime ?? 0;
    const aWeakenedUptime = alwaysMap.weakenedUptime ?? 0;
    const aChilledUptime = alwaysMap.chilledUptime ?? 0;
    const aLacerationUptime = alwaysMap.lacerationUptime ?? 0;
    const aUptimeMask =
      (aPoisonedUptime !== 0 ? 1 : 0) |
      (aWeakenedUptime !== 0 ? 2 : 0) |
      (aChilledUptime !== 0 ? 4 : 0) |
      (aLacerationUptime !== 0 ? 8 : 0);
    const aMask =
      aUptimeMask |
      (aCritRate !== 0 ||
      aCritDamage !== 0 ||
      aSkillDamage !== 0 ||
      aVulnerability !== 0 ||
      aShieldDamage !== 0 ||
      aDamageBoss !== 0 ||
      aPoisoned !== 0 ||
      aWeakened !== 0 ||
      aChilled !== 0 ||
      aLaceration !== 0
        ? 16
        : 0);

    const cCritRate = condMap.critRate ?? 0;
    const cCritDamage = condMap.critDamage ?? 0;
    const cSkillDamage = condMap.skillDamage ?? 0;
    const cVulnerability = condMap.vulnerability ?? 0;
    const cShieldDamage = condMap.shieldDamage ?? 0;
    const cDamageBoss = condMap.damageBoss ?? 0;
    const cPoisoned = condMap.poisoned ?? 0;
    const cWeakened = condMap.weakened ?? 0;
    const cChilled = condMap.chilled ?? 0;
    const cLaceration = condMap.laceration ?? 0;
    const cPoisonedUptime = condMap.poisonedUptime ?? 0;
    const cWeakenedUptime = condMap.weakenedUptime ?? 0;
    const cChilledUptime = condMap.chilledUptime ?? 0;
    const cLacerationUptime = condMap.lacerationUptime ?? 0;
    const cUptimeMask =
      (cPoisonedUptime !== 0 ? 1 : 0) |
      (cWeakenedUptime !== 0 ? 2 : 0) |
      (cChilledUptime !== 0 ? 4 : 0) |
      (cLacerationUptime !== 0 ? 8 : 0);
    const cMask =
      cUptimeMask |
      (cCritRate !== 0 ||
      cCritDamage !== 0 ||
      cSkillDamage !== 0 ||
      cVulnerability !== 0 ||
      cShieldDamage !== 0 ||
      cDamageBoss !== 0 ||
      cPoisoned !== 0 ||
      cWeakened !== 0 ||
      cChilled !== 0 ||
      cLaceration !== 0
        ? 16
        : 0);

    let syntheticChild: CompiledTechEntry['syntheticChild'];
    if (includeSynthetic) {
      for (let i = 0; i < SYNTHETIC_LINKED_RULES.length; i++) {
        const rule = SYNTHETIC_LINKED_RULES[i];
        if (rule.twinTech === techId && rule.twinMode === mode) {
          syntheticChild = {
            requiredSkillBit: FAST_SKILL_BIT_MAP[rule.requiredSkill] ?? 0,
            entry: compileSingleEntry(
              rule.baseTech,
              DEFAULT_MODES[rule.baseTech],
              rarity,
              0,
              0,
              false,
            ),
          };
          break;
        }
      }
    }

    const compiled: CompiledTechEntry = {
      modeBit: FAST_SKILL_BIT_MAP[mode] ?? 0,
      alwaysIdx: alwaysPacked.idx,
      alwaysVal: alwaysPacked.val,
      condIdx: condPacked.idx,
      condVal: condPacked.val,
      hasExtraStats,
      aMask,
      aUptimeMask,
      aCritRate,
      aCritDamage,
      aSkillDamage,
      aVulnerability,
      aShieldDamage,
      aDamageBoss,
      aPoisoned,
      aWeakened,
      aChilled,
      aLaceration,
      aPoisonedUptime,
      aWeakenedUptime,
      aChilledUptime,
      aLacerationUptime,
      cMask,
      cUptimeMask,
      cCritRate,
      cCritDamage,
      cSkillDamage,
      cVulnerability,
      cShieldDamage,
      cDamageBoss,
      cPoisoned,
      cWeakened,
      cChilled,
      cLaceration,
      cPoisonedUptime,
      cWeakenedUptime,
      cChilledUptime,
      cLacerationUptime,
      hasCe,
      poolSkillIdx,
      ceByMask,
      poolEbOut,
      poolAtOut,
      poolHfOut,
      poolEcOut,
      ebC,
      atC,
      hfC,
      ecC,
      normC,
      syntheticChild,
    };
    techCompileCache.set(cacheKey, compiled);
    return compiled;
  }

  // 预编译固定传统非冲突配件
  const fixedCompiled: CompiledTechEntry[] = [];
  for (const [rawId, entry] of Object.entries(fixedBaseTechs)) {
    if (!entry?.deployed) continue;
    const techId = rawId as TechPartId;
    const meta = TECH_PART_META[techId];
    if (!meta) continue;
    const mode = entry.mode && meta.modes.includes(entry.mode) ? entry.mode : DEFAULT_MODES[techId];
    const rarity: TechMainRarity = entry.rarity === 'Eternal' ? 'Eternal' : 'Legend';
    const resonance = Number.isFinite(entry.resonance) ? Math.max(0, entry.resonance!) : 0;
    fixedCompiled.push(compileSingleEntry(techId, mode, rarity, resonance, 0, false));
  }

  // ===== 标量精确快路径：一次性预编译装备 6 部位常数动态项与固定乘区（1:1 对齐 evaluateBufferExact） =====
  const weaponSlot = slots[0];
  const neckSlot = slots[1];
  const glovesSlot = slots[2];
  const armorSlot = slots[3];
  const beltSlot = slots[4];
  const bootsSlot = slots[5];

  const isSSWeapon = weaponSlot.gearId === 'Twin Lance';
  const isSSNeck = neckSlot.gearId === 'Judgment Necklace';
  const isSSGloves = glovesSlot.gearId === 'Moonscar Bracer';
  const isSSArmor = armorSlot.gearId === 'Evervoid Armor';
  const isSSBelt = beltSlot.gearId === 'Stardust Sash';
  const isSSBoots = bootsSlot.gearId === 'Glacial Warboots';
  const isDamageMode = baseRt.calcMode === 'damage';

  const we = isSSWeapon ? clampStarFast(weaponSlot.e, 5) : 0;
  const wv = isSSWeapon ? clampStarFast(weaponSlot.v, 5) : 0;
  const wc = isSSWeapon ? clampStarFast(weaponSlot.c, 10) : 0;
  const wx = isSSWeapon && we + wv >= 8 ? clampStarFast(weaponSlot.x, 13) : 0;

  const ne = isSSNeck ? clampStarFast(neckSlot.e, 5) : 0;
  const nv = isSSNeck ? clampStarFast(neckSlot.v, 5) : 0;
  const nc = isSSNeck ? clampStarFast(neckSlot.c, 10) : 0;
  const nx = isSSNeck && ne + nv >= 8 ? clampStarFast(neckSlot.x, 13) : 0;

  const ge = isSSGloves ? clampStarFast(glovesSlot.e, 5) : 0;
  const gv = isSSGloves ? clampStarFast(glovesSlot.v, 5) : 0;
  const gc = isSSGloves ? clampStarFast(glovesSlot.c, 10) : 0;
  const gx = isSSGloves && ge + gv >= 8 ? clampStarFast(glovesSlot.x, 13) : 0;

  const ae = isSSArmor ? clampStarFast(armorSlot.e, 5) : 0;
  const av = isSSArmor ? clampStarFast(armorSlot.v, 5) : 0;
  const ac = isSSArmor ? clampStarFast(armorSlot.c, 10) : 0;
  const ax = isSSArmor && ae + av >= 8 ? clampStarFast(armorSlot.x, 13) : 0;

  const beltE = isSSBelt ? clampStarFast(beltSlot.e, 5) : 0;
  const beltV = isSSBelt ? clampStarFast(beltSlot.v, 5) : 0;
  const beltC = isSSBelt ? clampStarFast(beltSlot.c, 10) : 0;
  const beltX = isSSBelt && beltE + beltV >= 8 ? clampStarFast(beltSlot.x, 13) : 0;

  const be = isSSBoots ? clampStarFast(bootsSlot.e, 5) : 0;
  const bv = isSSBoots ? clampStarFast(bootsSlot.v, 5) : 0;
  const bc = isSSBoots ? clampStarFast(bootsSlot.c, 10) : 0;
  const bx = isSSBoots && be + bv >= 8 ? clampStarFast(bootsSlot.x, 13) : 0;

  const slotXLv: [number, number, number, number, number, number] = [wx, nx, gx, ax, beltX, bx];
  const hasAnyX = wx > 0 || nx > 0 || gx > 0 || ax > 0 || beltX > 0 || bx > 0;
  let hasExplicitTransmute = false;
  for (let i = 0; i < slots.length; i++) {
    if (slotXLv[i] <= 0) continue;
    const s = slots[i];
    if (
      (s.transmuteCondition !== undefined && s.transmuteCondition >= 0) ||
      (s.transmuteEffect !== undefined && s.transmuteEffect >= 0)
    ) {
      hasExplicitTransmute = true;
      break;
    }
  }

  const canFastScalarGlobal = fixedCompiled.length === 0;

  let baseCritRate = equipBaseBuf[STAT_INDEX.critRate];
  let baseCritDamage = equipBaseBuf[STAT_INDEX.critDamage];
  let baseSkillDamage = equipBaseBuf[STAT_INDEX.skillDamage];
  let baseVulnerability = equipBaseBuf[STAT_INDEX.vulnerability];
  let baseShieldDamage = equipBaseBuf[STAT_INDEX.shieldDamage];
  let baseShieldDamageUptime = equipBaseBuf[STAT_INDEX.shieldDamageUptime];
  let basePoisoned = equipBaseBuf[STAT_INDEX.poisoned];
  const basePoisonedUptime = equipBaseBuf[STAT_INDEX.poisonedUptime];
  let baseWeakened = equipBaseBuf[STAT_INDEX.weakened];
  const baseWeakenedUptime = equipBaseBuf[STAT_INDEX.weakenedUptime];
  let baseChilled = equipBaseBuf[STAT_INDEX.chilled];
  const baseChilledUptime = equipBaseBuf[STAT_INDEX.chilledUptime];
  const baseExposedDamage = equipBaseBuf[STAT_INDEX.exposedDamage];
  const baseLaceration = equipBaseBuf[STAT_INDEX.laceration];
  const baseLacerationUptime = equipBaseBuf[STAT_INDEX.lacerationUptime];
  const baseEffDivineFire = Math.max(
    0,
    equipBaseBuf[STAT_INDEX.divineFire] * clamp01Fast(equipBaseBuf[STAT_INDEX.divineFireUptime]),
  );
  let baseDamageBoss = equipBaseBuf[STAT_INDEX.damageBoss];
  const baseDamageTransmute = equipBaseBuf[STAT_INDEX.damageTransmute];
  let baseGlacialBloodline = equipBaseBuf[STAT_INDEX.glacialBloodline];
  let baseVoidNeckBoost = equipBaseBuf[STAT_INDEX.voidNeckBoost];
  let baseVoidNeckBoostUptime = equipBaseBuf[STAT_INDEX.voidNeckBoostUptime];
  let baseSsMiscPath = equipBaseBuf[STAT_INDEX.ssMiscPath];

  // Step 1: Voidwaker Emblem + Metalia
  if (neckSlot.gearId === 'Voidwaker Emblem') {
    const revOffsets = isSSBelt ? baseRt.reviveOffsetsWithSSBelt : baseRt.reviveOffsetsNoSSBelt;
    if (!isSSArmor || ae < 3) {
      baseShieldDamageUptime += revOffsets.voidNeckShieldUptime;
      baseVoidNeckBoostUptime += revOffsets.voidNeckBoostUptime;
    } else {
      baseVoidNeckBoostUptime += 0.5 * revOffsets.voidNeckBoostUptime;
    }
  }
  const metaliaPoisoned = equipBaseBuf[STAT_INDEX.metaliaPoisoned];
  const metaliaChilled = equipBaseBuf[STAT_INDEX.metaliaChilled];
  if (metaliaPoisoned) basePoisoned += metaliaPoisoned + (isSSNeck ? 15 : 0);
  if (metaliaChilled) baseChilled += metaliaChilled + (isSSNeck ? 15 : 0);

  // Step 2: Gloves dynamic params
  const glovesHasV4 = gv >= 4;
  const glovesHasC6To9 = gc >= 6 && gc < 10;
  const glovesE1Bonus = baseRt.setFlags.dragonRed3 ? 60 : 30;
  const glovesE3Bonus = baseRt.setFlags.dragonTotal25 ? 60 : 30;
  const glovesPostCritAdd = isSSGloves ? (glovesHasV4 ? 10 : 0) + (glovesHasC6To9 ? 20 : 0) : 0;

  // Step 3: Boots static-to-tech dynamic additions
  if (isSSBoots) {
    if (be >= 1 && baseRt.setFlags.experimentsGold3) {
      baseShieldDamage += be >= 5 ? 60 : 50;
    }
    const bootN = 5 + (be >= 5 ? 1 : 0) + (baseRt.setFlags.experimentsRed3 ? 1 : 0);
    if (bc >= 6) baseGlacialBloodline += bootN;
    if (bc >= 10) baseGlacialBloodline += 1.1 * bootN;
    if (bx >= 8) baseGlacialBloodline += 2 * bootN;
    if (bx >= 9) baseShieldDamage += 10 * bootN;
  }

  // Step 4: SS Neck + SS Armor synergy
  if (isSSNeck && isSSArmor && ne >= 5 && ae >= 5) {
    baseShieldDamage += 10;
  }

  // Step 6: Twin Lance + CFP (严格保留 CFP39 顺序：CFP48 与 heirloomRed3 在 CFP39 之后加)
  const hasCfp39 = isSSWeapon && totalChaosStars >= 39;
  const hasCfp42 = isSSWeapon && totalChaosStars >= 42;
  let postCfp39ShieldAdd = 0;
  let postCfp39SkillAdd = 0;

  if (isSSWeapon) {
    if (wc >= 2) {
      if (baseRt.setFlags.standInGold3) baseVulnerability += 30;
      if (isDamageMode && baseRt.setFlags.standInTotal25) {
        baseSsMiscPath += wc >= 6 ? 55 : 40;
      }
    }
    if (wx >= 8) baseSkillDamage += we >= 5 ? 45 : 30;
    if (totalChaosStars >= 9) {
      baseSkillDamage += we >= 5 ? 75 : 50;
      if (totalChaosStars >= 24 && isSSNeck) baseSkillDamage += 30;
      if (totalChaosStars >= 48) {
        const w10 = wc >= 10;
        const a10 = ac >= 10;
        const n10 = nc >= 10;
        const b10 = beltC >= 10;
        const g10 = gc >= 10;
        const bo10 = bc >= 10;
        if (w10 || a10 || n10 || b10 || g10 || bo10) {
          postCfp39ShieldAdd += 30;
          postCfp39SkillAdd += 30;
          basePoisoned += 30;
        }
        if (totalChaosStars >= 51 && w10) {
          baseDamageBoss += 12;
          if (isDamageMode) baseSsMiscPath += 5;
        }
        if (totalChaosStars >= 54) {
          const count10 =
            (w10 ? 1 : 0) +
            (a10 ? 1 : 0) +
            (n10 ? 1 : 0) +
            (b10 ? 1 : 0) +
            (g10 ? 1 : 0) +
            (bo10 ? 1 : 0);
          baseDamageBoss += 4 * count10;
          if (isDamageMode) baseSsMiscPath += 2 * count10;
        }
      }
      const overloadStep = 60 + 2 * (wv >= 4 ? 80 : 55);
      let ssMiscAdd = 0;
      if (we >= 1) ssMiscAdd += wx >= 8 ? (we >= 5 ? 120 : 80) : we >= 5 ? 75 : 50;
      if (totalChaosStars >= 18) {
        ssMiscAdd += overloadStep;
        if (totalChaosStars >= 24) {
          if (isSSNeck) ssMiscAdd += 36;
          if (totalChaosStars >= 27) {
            ssMiscAdd += overloadStep;
            if (totalChaosStars >= 36) {
              ssMiscAdd += overloadStep;
              if (totalChaosStars >= 45) ssMiscAdd += overloadStep;
            }
          }
        }
      }
      baseSsMiscPath += ssMiscAdd;
    }
    if (baseRt.setFlags.heirloomRed3) {
      postCfp39SkillAdd += we >= 5 ? 30 : 20;
    }
  }
  if (!hasCfp39) {
    baseShieldDamage += postCfp39ShieldAdd;
    baseSkillDamage += postCfp39SkillAdd;
    postCfp39ShieldAdd = 0;
    postCfp39SkillAdd = 0;
  }

  // Step 8: 预计算全部恒定乘区
  const clampedShieldUptime = clamp01Fast(baseShieldDamageUptime);
  let ssGlovesLaserConst = equipBaseBuf[STAT_INDEX.ssGlovesLaser];
  if (ssGlovesLaserConst) ssGlovesLaserConst *= LASER_MULTIPLIER;
  let eternalSuitConst = equipBaseBuf[STAT_INDEX.eternalSuitBoost];
  if (eternalSuitConst) {
    eternalSuitConst = calcReviveMultiplier(MATCH_DURATION, baseRt.revives, eternalSuitConst);
  }
  if (baseVoidNeckBoost) {
    baseVoidNeckBoost = ((baseVoidNeckBoost + 100) / 100) * (baseRt.gameMode === 'ee' ? 1.4 : 1);
  }
  const effVoidNeckConst = baseVoidNeckBoost ? baseVoidNeckBoost * clamp01Fast(baseVoidNeckBoostUptime) : 1;
  let voidBootsConst = equipBaseBuf[STAT_INDEX.voidBootsBoost];
  if (voidBootsConst) voidBootsConst = (voidBootsConst + 100) / 100;
  let chaosBeltConst = equipBaseBuf[STAT_INDEX.chaosBeltBoost];
  const minEnergyFlux = equipBaseBuf[STAT_INDEX.minEnergyFlux];
  const maxEnergyFlux = equipBaseBuf[STAT_INDEX.maxEnergyFlux];
  if (minEnergyFlux && maxEnergyFlux) {
    chaosBeltConst = ((maxEnergyFlux - minEnergyFlux) / 2 + minEnergyFlux) / 100;
  }
  let adrenalineConst = equipBaseBuf[STAT_INDEX.adrenaline];
  if (adrenalineConst && isSSNeck) adrenalineConst *= 1.2;
  let joeyWeakSpotConst = equipBaseBuf[STAT_INDEX.joeyWeakSpot];
  if (joeyWeakSpotConst && isSSNeck) joeyWeakSpotConst += 5 * WEAKSPOT_EFFICIENCY;

  const atkEquipTotal =
    equipBaseBuf[STAT_INDEX.atkEquip] * (equipBaseBuf[STAT_INDEX.atkEquipPercent] / 100 + 1);
  const atkHeroTotal =
    equipBaseBuf[STAT_INDEX.atkHero] * (equipBaseBuf[STAT_INDEX.atkHeroPercent] / 100 + 1);
  const totalAtkVal =
    (baseRt.atkBase + atkEquipTotal + atkHeroTotal) *
      (equipBaseBuf[STAT_INDEX.atkPercent] / 100 + 1) +
    baseRt.atkFinal +
    equipBaseBuf[STAT_INDEX.atkFinal];
  const baselineAtkRef = baseRt.atkBase + baseRt.atkFinal;
  const atkFactor = isDamageMode
    ? totalAtkVal
    : baselineAtkRef > 0
      ? totalAtkVal / baselineAtkRef
      : 1;

  const damageDealtFloor = baseRt.gameMode === 'lme2' ? -100 : -Infinity;
  const damageBossFloor = baseRt.gameMode === 'lme2' ? 0 : -Infinity;
  const lmeMultConst =
    baseRt.gameMode === 'lme1' || baseRt.gameMode === 'lme'
      ? equipBaseBuf[STAT_INDEX.lme1Damage] / 100 + 1
      : baseRt.gameMode === 'lme2'
        ? equipBaseBuf[STAT_INDEX.lme2Damage] / 100 + 1
        : 1;

  const constBaseMult =
    atkFactor *
    (equipBaseBuf[STAT_INDEX.clarity] / 100 + 1) *
    (equipBaseBuf[STAT_INDEX.eternalMultiplier] / 100 + 1) *
    (baseGlacialBloodline / 100 + 1) *
    (joeyWeakSpotConst / 100 + 1) *
    (ssGlovesLaserConst / 100 + 1) *
    (equipBaseBuf[STAT_INDEX.flashriftRip] / 100 + 1) *
    (equipBaseBuf[STAT_INDEX.taloxaOverload] / 100 + 1) *
    (eternalSuitConst || 1) *
    (effVoidNeckConst || 1) *
    (baseRt.gameMode === 'ee' ? 1 : equipBaseBuf[STAT_INDEX.voidGlovesInstakill] || 1) *
    (voidBootsConst || 1) *
    (chaosBeltConst || 1) *
    (adrenalineConst / 100 + 1) *
    (Math.max(damageDealtFloor, equipBaseBuf[STAT_INDEX.damageDealt]) / 100 + 1) *
    (equipBaseBuf[STAT_INDEX.bestialForm] / 100 + 1) *
    ((equipBaseBuf[STAT_INDEX.xenoResMultiplier] + (isSSNeck ? baseRt.xenoResMultDeltaEvolved : 0)) /
      100 +
      1) *
    (equipBaseBuf[STAT_INDEX.matrixDamage] / 100 + 1) *
    lmeMultConst;

  const rawBaseHpBullet = equipBaseBuf[STAT_INDEX.hpBulletBoost];
  const calcHpMult = (val: number): number =>
    val ? (val + (isSSNeck ? 10 : 0) + 100) / 100 : 1;
  const hpBulletMult0 = calcHpMult(rawBaseHpBullet);
  const hpBulletMult1 = calcHpMult(rawBaseHpBullet + 50);

  // Damage 模式：预计算固定 CE 伤害 + 双绝枪 ssWeaponDmg 与 16 态被动池贡献（按 critBucket 0..2 x mask 0..15）
  const laserDivConst = 0.01 * ssGlovesLaserConst + 1;
  const totalHarmonyConst =
    (equipBaseBuf[STAT_INDEX.harmonyTaloxa] * SIO_BASE_DAMAGE.Taloxa +
      equipBaseBuf[STAT_INDEX.harmonyJoey] * SIO_BASE_DAMAGE.Joey +
      equipBaseBuf[STAT_INDEX.harmonyMetalia] * SIO_BASE_DAMAGE.Metalia +
      equipBaseBuf[STAT_INDEX.harmonyYang] * SIO_BASE_DAMAGE['Master Yang'] +
      equipBaseBuf[STAT_INDEX.harmonyKing] * SIO_BASE_DAMAGE.King +
      equipBaseBuf[STAT_INDEX.harmonyCommon] * SIO_BASE_DAMAGE.Common) /
    laserDivConst;
  const baseCeFixed =
    equipBaseBuf[STAT_INDEX.resonanceMultiplier] +
    equipBaseBuf[STAT_INDEX.taloxaBeam] * SIO_BASE_DAMAGE.taloxaOverload +
    equipBaseBuf[STAT_INDEX.crimsonBat] * SIO_BASE_DAMAGE.crimsonBat +
    equipBaseBuf[STAT_INDEX.wolfclaw] * SIO_BASE_DAMAGE.wolfclaw +
    totalHarmonyConst +
    (equipBaseBuf[STAT_INDEX.xenoDamage] +
      equipBaseBuf[STAT_INDEX.elainePetDamage] +
      equipBaseBuf[STAT_INDEX.mountDamage]) /
      laserDivConst;

  const ssDmgTable = new Float64Array(6); // critBucket(0..2) * 2 + ecBit
  const ssEbTable = new Float64Array(48); // critBucket(0..2) * 16 + mask
  const ssAtTable = new Float64Array(48);
  const ssHfTable = new Float64Array(48);
  const ssEcTable = new Float64Array(48);
  const ssNormTable = new Float64Array(48);
  const cfp42Adds = [0, 10, 30];

  if (isDamageMode && isSSWeapon) {
    const ssEcFn = SIO_PASSIVE_POOLING['Energy Cube']?.ssWeapon;
    for (let cb = 0; cb < 3; cb++) {
      const misc = baseSsMiscPath + (hasCfp42 ? cfp42Adds[cb] : 0);
      let scaled = ((misc + 100) / 100) * SS_MISC_PATH_SCALE;
      if (baseRt.eeOmnipowerTwinLance) scaled *= 1.5;
      const baseSsDmg = Math.pow(Math.max(0, scaled), 0.72) * SIO_BASE_DAMAGE.ssWeapon;
      for (let ecBit = 0; ecBit < 2; ecBit++) {
        const effCd = baseCooldownReduction || cdByEc[ecBit] || 1;
        const dmg = effCd && ssEcFn ? baseSsDmg * (ssEcFn(effCd) || 1) : baseSsDmg;
        ssDmgTable[cb * 2 + ecBit] = dmg;
      }
      for (let mask = 0; mask < 16; mask++) {
        const ebOn = (mask & 1) !== 0;
        const atOn = (mask & 2) !== 0;
        const hfOn = (mask & 4) !== 0;
        const ecBit = (mask >> 3) & 1;
        const e = ssDmgTable[cb * 2 + ecBit];
        const idx = cb * 16 + mask;
        if (e) {
          let prod = 1;
          if (ebOn) {
            ssEbTable[idx] = e * (ssPoolEbVal - 1);
            prod *= ssPoolEbVal;
          }
          if (atOn) {
            ssAtTable[idx] = e * (ssPoolAtVal - 1);
            prod *= ssPoolAtVal;
          }
          if (hfOn) {
            ssHfTable[idx] = e * (ssPoolHfVal - 1);
            prod *= ssPoolHfVal;
          }
          const effHasCd = Boolean(baseCooldownReduction || cdByEc[ecBit] || 1);
          if (effHasCd) {
            const t = ssPoolEcVals[ecBit];
            ssEcTable[idx] = e * (t - 1);
            prod *= t;
          }
          ssNormTable[idx] = e / prod - e;
        }
      }
    }
  }

  // 异星神炼压缩查表缓存（无显式条件时按 transmuteMask | (glovesNoCrit << 12)，有显式条件时按 activeSkillBits * 2 + glovesNoCrit）
  const TRANSMUTE_SLOT_ORDER = [2, 5, 3, 1, 4, 0] as const;
  const resolvedTransmuteCache = new Map<number, ResolvedTransmuteFast>();
  const getResolvedTransmuteFast = (
    transmuteMask: number,
    activeSkillBits: number,
    glovesNoCrit: boolean,
  ): ResolvedTransmuteFast => {
    const key = hasExplicitTransmute
      ? activeSkillBits * 2 + (glovesNoCrit ? 1 : 0)
      : transmuteMask | (glovesNoCrit ? 4096 : 0);
    let hit = resolvedTransmuteCache.get(key);
    if (hit) return hit;
    const tTables = getTransmuteTables(transmuteMask);
    const activeEffects = new Float64Array(6);
    const activeEffectCounts = new Int32Array(6);
    const activeExplicitEffects = new Int8Array(6).fill(-1);
    let activeCount = 0;
    let dmgAdd = 0;
    let maxChilledAdd = 0;
    let maxPoisonAdd = 0;
    let maxWeakAdd = 0;
    for (let oi = 0; oi < 6; oi++) {
      const slotIdx = TRANSMUTE_SLOT_ORDER[oi];
      const xLv = slotXLv[slotIdx];
      if (xLv <= 0) continue;
      const tabIdx = slotIdx === 2 && glovesNoCrit ? 8 : slotIdx;
      let eff = tTables.eff[tabIdx][xLv];
      let cdVal = tTables.cd[tabIdx][xLv];
      const s = slots[slotIdx];
      const explicitCond = s.transmuteCondition;
      if (explicitCond !== undefined && explicitCond >= 0) {
        const slotName = GEAR_SLOT_ORDER[slotIdx];
        const condDef = SIO_TRANSMUTE_CONDITIONS[slotName]?.[explicitCond];
        if (
          condDef &&
          condDef.level <= xLv &&
          !condDef.bossUnavailable &&
          !(condDef.lmeUnavailable && baseRt.gameMode !== 'ee') &&
          !(glovesNoCrit && condDef.crit) &&
          (!condDef.skills ||
            condDef.skills.some(
              (sk) =>
                ((FAST_SKILL_BIT_MAP[sk] ?? 0) & activeSkillBits) !== 0 ||
                getActiveSkillsSet(activeSkillBits).has(sk),
            ))
        ) {
          eff = getTransmuteEffectValue(condDef.cd);
          cdVal = getTransmuteCdValue(condDef.cd);
        } else {
          eff = 0;
          cdVal = 0;
        }
      }
      if (!eff) continue;
      if (cdVal > 0) {
        if (xLv >= 5) dmgAdd += 3 * cdVal;
        if (xLv >= 13) dmgAdd += cdVal;
        if (slotIdx === 0 && baseRt.ultimateInfiniteSourceStars >= 8) {
          dmgAdd += 2 * cdVal * (upgradedCollectibles.has('Ultimate Infinite Source') ? 1.33 : 1);
        }
        if (slotIdx === 4 && baseRt.gravitySingularityStars >= 8) {
          dmgAdd += 2 * cdVal * (upgradedCollectibles.has('Gravity Singularity') ? 1.33 : 1);
        }
      }
      const cnt = xLv >= 7 ? 3 : xLv >= 3 ? 2 : 1;
      const explicitEff = s.transmuteEffect;
      const chosenExplicitEff =
        explicitEff !== undefined && explicitEff >= 0 && explicitEff < cnt ? explicitEff : -1;
      activeEffects[activeCount] = eff;
      activeEffectCounts[activeCount] = cnt;
      activeExplicitEffects[activeCount] = chosenExplicitEff;
      activeCount++;
      if (chosenExplicitEff >= 0) {
        if (chosenExplicitEff === 0) maxChilledAdd += eff;
        else if (chosenExplicitEff === 1) maxPoisonAdd += eff;
        else maxWeakAdd += eff;
      } else {
        maxChilledAdd += eff;
        if (cnt >= 2) maxPoisonAdd += eff;
        if (cnt >= 3) maxWeakAdd += eff;
      }
    }
    hit = {
      dmgAdd,
      activeCount,
      activeEffects,
      activeEffectCounts,
      activeExplicitEffects,
      maxChilledAdd,
      maxPoisonAdd,
      maxWeakAdd,
    };
    resolvedTransmuteCache.set(key, hit);
    return hit;
  };

  // 复用工作区（用于回退路径与神炼异常排序）
  const workBuf = createStatBuffer();
  const workWs = createFastEvalWorkspace();
  const workPools = new Float64Array(PASSIVE_POOL_SIZE);
  const workCeVals = new Float64Array(PASSIVE_AFFECTED_SKILLS.length);
  const workSlice: TechRuntimeSlice = {
    cooldownReduction: 1,
    resonanceMultiplier: 0,
    techCeDamage: {},
    passivePools: workPools,
    passiveSkillCeValues: workCeVals,
  };
  const workRt: ResolvedCombatRuntime = {
    ...baseRt,
    techEvalBase: workSlice,
    techEvalEvolved: workSlice,
  };
  const HP_BULLET_IDX = STAT_INDEX.hpBulletBoost;
  const LACERATION_UPTIME_IDX = STAT_INDEX.lacerationUptime;
  const POISONED_IDX = STAT_INDEX.poisoned;
  const DAMAGE_BOSS_IDX = STAT_INDEX.damageBoss;
  const activeSkillsCache = new Map<number, ReadonlySet<string>>();
  const getActiveSkillsSet = (bits: number): ReadonlySet<string> => {
    let cached = activeSkillsCache.get(bits);
    if (cached) return cached;
    const set = new Set<string>();
    for (let i = 0; i < FAST_ACTIVE_SKILL_ORDER.length; i++) {
      if ((bits & (1 << i)) !== 0) {
        set.add(FAST_ACTIVE_SKILL_ORDER[i]);
      }
    }
    activeSkillsCache.set(bits, set);
    return set;
  };

  function applyCompiledEntry(
    entry: CompiledTechEntry,
    activeSkillBits: number,
    mask: number,
  ): number {
    const aIdx = entry.alwaysIdx;
    const aVal = entry.alwaysVal;
    for (let j = 0; j < aIdx.length; j++) {
      workBuf[aIdx[j]] += aVal[j];
    }

    let resAdded = 0;
    if ((activeSkillBits & entry.modeBit) !== 0) {
      const cIdx = entry.condIdx;
      const cVal = entry.condVal;
      for (let j = 0; j < cIdx.length; j++) {
        workBuf[cIdx[j]] += cVal[j];
      }
      if (entry.hasCe) {
        const dmg = entry.ceByMask[mask];
        resAdded += dmg;
        const pIdx = entry.poolSkillIdx;
        if (pIdx >= 0) {
          workCeVals[pIdx] = dmg;
          workPools[PASSIVE_SKILL_POOL_EB[pIdx]] = entry.poolEbOut[mask];
          workPools[PASSIVE_SKILL_POOL_AT[pIdx]] = entry.poolAtOut[mask];
          workPools[PASSIVE_SKILL_POOL_HF[pIdx]] = entry.poolHfOut[mask];
          workPools[PASSIVE_SKILL_POOL_EC[pIdx]] = entry.poolEcOut[mask];
        }
      }
    }

    const syn = entry.syntheticChild;
    if (syn && (activeSkillBits & syn.requiredSkillBit) !== 0) {
      resAdded += applyCompiledEntry(syn.entry, activeSkillBits, mask);
    }

    return resAdded;
  }

  function evalSlowFallback(
    compiledTwins: readonly CompiledTechEntry[],
    twinCount: number,
    activeSkillBits: number,
    transmuteMask: number,
    ebOn: boolean,
    atOn: boolean,
    hfOn: boolean,
    ecOn: boolean,
    hpOn: boolean,
  ): number {
    workBuf.set(equipBaseBuf);
    if (hpOn) workBuf[HP_BULLET_IDX] += 50;
    if (taloxaTeamStars >= 7) {
      if (
        (activeSkillBits & BIT_ROCKET_ANY) !== 0 ||
        (taloxaTeamStars >= 8 && (activeSkillBits & BIT_LASER) !== 0) ||
        (taloxaTeamStars >= 10 && (activeSkillBits & BIT_DRONE_ANY) !== 0)
      ) {
        workBuf[LACERATION_UPTIME_IDX] += 1;
      }
    }

    workPools.fill(1);
    workCeVals.fill(0);
    const ecBit = ecOn ? 1 : 0;
    workPools[ssPoolEbIdx] = ssPoolEbVal;
    workPools[ssPoolAtIdx] = ssPoolAtVal;
    workPools[ssPoolHfIdx] = ssPoolHfVal;
    workPools[ssPoolEcIdx] = ssPoolEcVals[ecBit];

    const mask = (ebOn ? 1 : 0) | (atOn ? 2 : 0) | (hfOn ? 4 : 0) | (ecBit << 3);
    let totalResMult = 0;

    for (let i = 0; i < fixedCompiled.length; i++) {
      totalResMult += applyCompiledEntry(fixedCompiled[i], activeSkillBits, mask);
    }
    for (let i = 0; i < twinCount; i++) {
      totalResMult += applyCompiledEntry(compiledTwins[i], activeSkillBits, mask);
    }

    if (hasBoardDoomsteedLine8) {
      const techPoisoned = workBuf[POISONED_IDX] - equipBaseBuf[POISONED_IDX];
      const line8Delta =
        calcDoomsteedLine8BossBonus(baseDoomsteedTotalPoisoned + techPoisoned) -
        baseDoomsteedLine8Bonus;
      if (line8Delta !== 0) workBuf[DAMAGE_BOSS_IDX] += line8Delta;
    }

    workSlice.cooldownReduction = cdByEc[ecBit];
    workSlice.resonanceMultiplier = totalResMult;
    workRt.activeSkills = getActiveSkillsSet(activeSkillBits);
    workRt.ebOn = ebOn;
    workRt.atOn = atOn;
    workRt.hfOn = hfOn;

    const tTables = getTransmuteTables(transmuteMask);
    workRt.transmuteCondTable = tTables.cond;
    workRt.transmuteEffectTable = tTables.eff;
    workRt.transmuteCdTable = tTables.cd;

    void PASSIVE_SS_WEAPON_SKILL_IDX;
    return evaluateBufferExact(workBuf, slots, totalChaosStars, workRt, workWs);
  }

  return {
    compileTech(techId, mode, rarity, resonance, overload) {
      return compileSingleEntry(techId, mode, rarity, resonance, overload, true);
    },
    canUseScalarEnvelope(compiledTwins, twinCount, activeSkillBitsUnion) {
      if (!canFastScalarGlobal) return false;
      for (let i = 0; i < twinCount; i++) {
        const e = compiledTwins[i];
        const syn = e.syntheticChild;
        if (e.hasExtraStats || (syn && (activeSkillBitsUnion & syn.requiredSkillBit) !== 0)) {
          return false;
        }
      }
      return true;
    },
    evalFast(
      compiledTwins,
      twinCount,
      activeSkillBits,
      transmuteMask,
      ebOn,
      atOn,
      hfOn,
      ecOn,
      hpOn,
    ) {
      if (!canFastScalarGlobal) {
        return evalSlowFallback(
          compiledTwins,
          twinCount,
          activeSkillBits,
          transmuteMask,
          ebOn,
          atOn,
          hfOn,
          ecOn,
          hpOn,
        );
      }

      const ecBit = ecOn ? 1 : 0;
      const mask = (ebOn ? 1 : 0) | (atOn ? 2 : 0) | (hfOn ? 4 : 0) | (ecBit << 3);

      let critRate = baseCritRate;
      let critDamage = baseCritDamage;
      let skillDamage = baseSkillDamage;
      let vulnerability = baseVulnerability;
      let shieldDamage = baseShieldDamage;
      let damageBoss = baseDamageBoss;
      let poisoned = basePoisoned;
      let weakened = baseWeakened;
      let chilled = baseChilled;
      let laceration = baseLaceration;
      let poisonedUptime = basePoisonedUptime;
      let weakenedUptime = baseWeakenedUptime;
      let chilledUptime = baseChilledUptime;
      let lacerationUptime = baseLacerationUptime;

      if (taloxaTeamStars >= 7) {
        if (
          (activeSkillBits & BIT_ROCKET_ANY) !== 0 ||
          (taloxaTeamStars >= 8 && (activeSkillBits & BIT_LASER) !== 0) ||
          (taloxaTeamStars >= 10 && (activeSkillBits & BIT_DRONE_ANY) !== 0)
        ) {
          lacerationUptime += 1;
        }
      }

      let totalResMult = 0;
      let techEb = 0;
      let techAt = 0;
      let techHf = 0;
      let techEc = 0;
      let techNorm = 0;

      for (let i = 0; i < twinCount; i++) {
        const e = compiledTwins[i];
        const syn = e.syntheticChild;
        if (e.hasExtraStats || (syn && (activeSkillBits & syn.requiredSkillBit) !== 0)) {
          return evalSlowFallback(
            compiledTwins,
            twinCount,
            activeSkillBits,
            transmuteMask,
            ebOn,
            atOn,
            hfOn,
            ecOn,
            hpOn,
          );
        }
        if (e.aMask !== 0) {
          critRate += e.aCritRate;
          critDamage += e.aCritDamage;
          skillDamage += e.aSkillDamage;
          vulnerability += e.aVulnerability;
          shieldDamage += e.aShieldDamage;
          damageBoss += e.aDamageBoss;
          poisoned += e.aPoisoned;
          weakened += e.aWeakened;
          chilled += e.aChilled;
          laceration += e.aLaceration;
          if (e.aUptimeMask !== 0) {
            poisonedUptime += e.aPoisonedUptime;
            weakenedUptime += e.aWeakenedUptime;
            chilledUptime += e.aChilledUptime;
            lacerationUptime += e.aLacerationUptime;
          }
        }
        if ((activeSkillBits & e.modeBit) !== 0) {
          if (e.cMask !== 0) {
            critRate += e.cCritRate;
            critDamage += e.cCritDamage;
            skillDamage += e.cSkillDamage;
            vulnerability += e.cVulnerability;
            shieldDamage += e.cShieldDamage;
            damageBoss += e.cDamageBoss;
            poisoned += e.cPoisoned;
            weakened += e.cWeakened;
            chilled += e.cChilled;
            laceration += e.cLaceration;
            if (e.cUptimeMask !== 0) {
              poisonedUptime += e.cPoisonedUptime;
              weakenedUptime += e.cWeakenedUptime;
              chilledUptime += e.cChilledUptime;
              lacerationUptime += e.cLacerationUptime;
            }
          }
          if (e.hasCe && isDamageMode) {
            totalResMult += e.ceByMask[mask];
            if (e.poolSkillIdx >= 0) {
              techEb += e.ebC[mask];
              techAt += e.atC[mask];
              techHf += e.hfC[mask];
              techEc += e.ecC[mask];
              techNorm += e.normC[mask];
            }
          }
        }
      }

      if (hasBoardDoomsteedLine8) {
        const techPoisoned = poisoned - basePoisoned;
        const line8Delta =
          calcDoomsteedLine8BossBonus(baseDoomsteedTotalPoisoned + techPoisoned) -
          baseDoomsteedLine8Bonus;
        if (line8Delta !== 0) damageBoss += line8Delta;
      }

      const pUp = clamp01Fast(poisonedUptime);
      const wUp = clamp01Fast(weakenedUptime);
      const cUp = clamp01Fast(chilledUptime);
      const lUp = clamp01Fast(lacerationUptime);

      // Step 2: 月殇护手动态暴击率阶梯（精确保持顺序）
      let glovesNoCrit = false;
      if (isSSGloves) {
        if (ge >= 1) {
          if (critRate >= 100) {
            critDamage += glovesE1Bonus;
          } else {
            const cov = calcGlovesCritCoverage(100 - critRate, glovesHasV4, glovesHasC6To9);
            if (cov > 0) critDamage += glovesE1Bonus * cov;
          }
          if (ge >= 3) {
            if (critRate >= 130) {
              skillDamage += glovesE3Bonus;
            } else {
              const cov = calcGlovesCritCoverage(130 - critRate, glovesHasV4, glovesHasC6To9);
              if (cov > 0) skillDamage += glovesE3Bonus * cov;
            }
            if (ge >= 5) {
              if (critRate >= 150) {
                critDamage += 100;
              } else {
                const cov = calcGlovesCritCoverage(150 - critRate, glovesHasV4, glovesHasC6To9);
                if (cov > 0) critDamage += 100 * cov;
              }
            }
          }
        }
        if (gx >= 8 && critRate >= 170) critDamage += 120;
        if (gx > 0) glovesNoCrit = critRate <= 0;
        critRate += glovesPostCritAdd;
      }

      // Step 6: CFP >= 39 互锁循环（严格在 CFP48 / heirloomRed3 之前）
      if (hasCfp39) {
        let rFlag = false;
        let lFlag = false;
        let oFlag = false;
        for (let iter = 0; iter < 3; iter++) {
          let progressed = false;
          if (!rFlag && critDamage >= EPS_250) {
            rFlag = true;
            progressed = true;
            skillDamage += 30;
          }
          if (!lFlag && skillDamage >= EPS_50) {
            lFlag = true;
            progressed = true;
            shieldDamage += 30;
          }
          if (!oFlag && shieldDamage >= EPS_50) {
            oFlag = true;
            progressed = true;
            critDamage += 30;
          }
          if (!progressed) break;
        }
        shieldDamage += postCfp39ShieldAdd;
        skillDamage += postCfp39SkillAdd;
      }

      // Step 7: 异星神炼异常最优分配
      let damageTransmute = baseDamageTransmute;
      if (hasAnyX) {
        const tr = getResolvedTransmuteFast(transmuteMask, activeSkillBits, glovesNoCrit);
        damageTransmute += tr.dmgAdd;
        const activeCount = tr.activeCount;
        if (activeCount > 0) {
          const crossZero =
            (chilled < 0 && chilled + tr.maxChilledAdd >= 0) ||
            (poisoned < 0 && poisoned + tr.maxPoisonAdd >= 0) ||
            (weakened < 0 && weakened + tr.maxWeakAdd >= 0);

          if ((chilled >= 0 || poisoned >= 0 || weakened >= 0) && !crossZero) {
            let nPos = 0;
            if (chilled >= 0) {
              workWs.debuffOrder[nPos] = 0;
              workWs.debuffUptimes[nPos] = cUp;
              nPos++;
            }
            if (poisoned >= 0) {
              workWs.debuffOrder[nPos] = 1;
              workWs.debuffUptimes[nPos] = pUp;
              nPos++;
            }
            if (weakened >= 0) {
              workWs.debuffOrder[nPos] = 2;
              workWs.debuffUptimes[nPos] = wUp;
              nPos++;
            }
            for (let i = 0; i < nPos - 1; i++) {
              let bestIdx = i;
              for (let j = i + 1; j < nPos; j++) {
                if (workWs.debuffUptimes[j] > workWs.debuffUptimes[bestIdx]) bestIdx = j;
              }
              if (bestIdx !== i) {
                const tmpO = workWs.debuffOrder[i];
                workWs.debuffOrder[i] = workWs.debuffOrder[bestIdx];
                workWs.debuffOrder[bestIdx] = tmpO;
                const tmpU = workWs.debuffUptimes[i];
                workWs.debuffUptimes[i] = workWs.debuffUptimes[bestIdx];
                workWs.debuffUptimes[bestIdx] = tmpU;
              }
            }
            for (let i = 0; i < activeCount; i++) {
              const cnt = tr.activeEffectCounts[i];
              const expEff = tr.activeExplicitEffects[i];
              let pick = expEff;
              if (pick < 0) {
                pick = 0;
                for (let j = 0; j < nPos; j++) {
                  if (workWs.debuffOrder[j] < cnt) {
                    pick = workWs.debuffOrder[j];
                    break;
                  }
                }
              }
              const eff = tr.activeEffects[i];
              if (pick === 0) chilled += eff;
              else if (pick === 1) poisoned += eff;
              else weakened += eff;
            }
          } else {
            let totalCombos = 1;
            for (let i = 0; i < activeCount; i++) {
              if (tr.activeExplicitEffects[i] < 0) {
                totalCombos *= tr.activeEffectCounts[i];
              }
            }
            let bestDebuffScore = -Infinity;
            let bestC = 0;
            let bestP = 0;
            let bestW = 0;
            for (let m = 0; m < totalCombos; m++) {
              let tmp = m;
              let addC = 0;
              let addP = 0;
              let addW = 0;
              for (let i = 0; i < activeCount; i++) {
                const expEff = tr.activeExplicitEffects[i];
                let r: number;
                if (expEff >= 0) {
                  r = expEff;
                } else {
                  const cnt = tr.activeEffectCounts[i];
                  r = tmp % cnt;
                  tmp = (tmp / cnt) | 0;
                }
                const eff = tr.activeEffects[i];
                if (r === 0) addC += eff;
                else if (r === 1) addP += eff;
                else addW += eff;
              }
              const sc =
                Math.max(0, chilled + addC) * cUp +
                Math.max(0, poisoned + addP) * pUp +
                Math.max(0, weakened + addW) * wUp;
              if (sc > bestDebuffScore) {
                bestDebuffScore = sc;
                bestC = addC;
                bestP = addP;
                bestW = addW;
              }
            }
            chilled += bestC;
            poisoned += bestP;
            weakened += bestW;
          }
        }
      }

      // Step 8: 合并动态乘区与恒定乘区
      const rawCritDamage = critDamage > 200 ? critDamage : 200;
      const rawSkillDamage = skillDamage > 0 ? skillDamage : 0;
      const rawVulnerability = vulnerability > 0 ? vulnerability : 0;
      const rawLaceration = laceration > 0 ? laceration : 0;
      const rawShieldDamage = shieldDamage > 0 ? shieldDamage : 0;
      const rawPoisoned = poisoned > 0 ? poisoned : 0;
      const rawWeakened = weakened > 0 ? weakened : 0;
      const rawChilled = chilled > 0 ? chilled : 0;

      const effCritRate = clamp01Fast(critRate / 100);
      const critMult = (rawCritDamage / 100) * effCritRate + (1 - effCritRate);
      const effShieldDamage = rawShieldDamage * clampedShieldUptime;

      let result =
        constBaseMult *
        (hpOn ? hpBulletMult1 : hpBulletMult0) *
        critMult *
        (rawSkillDamage / 100 + 1) *
        (rawVulnerability / 100 + 1) *
        (effShieldDamage / 100 + 1) *
        ((rawPoisoned * pUp + rawWeakened * wUp + rawChilled * cUp + baseExposedDamage) / 100 + 1) *
        ((rawLaceration * lUp + baseEffDivineFire) / 100 + 1) *
        (damageTransmute / 100 + 1) *
        ((damageBoss > damageBossFloor ? damageBoss : damageBossFloor) / 100 + 1);

      if (isDamageMode) {
        let cb = 0;
        if (hasCfp42) {
          if (critRate >= EPS_100) cb = 2;
          else if (critRate >= EPS_50) cb = 1;
        }
        const ssDmg = ssDmgTable[cb * 2 + ecBit];
        const totalCeDamage = baseCeFixed + ssDmg + totalResMult;
        const invS = 1 / (totalCeDamage || 1);
        const ssIdx = cb * 16 + mask;
        const eb = ebOn ? (ssEbTable[ssIdx] + techEb) * invS + 1 : 0;
        const at = atOn ? (ssAtTable[ssIdx] + techAt) * invS + 1 : 0;
        const hf = hfOn ? (ssHfTable[ssIdx] + techHf) * invS + 1 : 0;
        const ec = (ssEcTable[ssIdx] + techEc) * invS + 1;
        const normale = (ssNormTable[ssIdx] + techNorm) * invS + 1;

        result *=
          (totalCeDamage || 1) *
          (normale || 1) *
          (eb || 1) *
          (at || 1) *
          (hf || 1) *
          (ec || 1);
      }

      return result;
    },
    evalEnvelopeFast(
      minTwins,
      maxTwins,
      twinCount,
      activeSkillBits,
      transmuteMask,
      ebOn,
      atOn,
      hfOn,
      ecOn,
      hpOn,
    ) {
      if (!canFastScalarGlobal) {
        return Infinity;
      }

      const ecBit = ecOn ? 1 : 0;
      const mask = (ebOn ? 1 : 0) | (atOn ? 2 : 0) | (hfOn ? 4 : 0) | (ecBit << 3);

      let critRate = baseCritRate;
      let critRateMin = baseCritRate;
      let critDamage = baseCritDamage;
      let skillDamage = baseSkillDamage;
      let vulnerability = baseVulnerability;
      let shieldDamage = baseShieldDamage;
      let damageBoss = baseDamageBoss;
      let poisoned = basePoisoned;
      let weakened = baseWeakened;
      let chilled = baseChilled;
      let laceration = baseLaceration;
      let poisonedUptime = basePoisonedUptime;
      let weakenedUptime = baseWeakenedUptime;
      let chilledUptime = baseChilledUptime;
      let lacerationUptime = baseLacerationUptime;

      if (taloxaTeamStars >= 7) {
        if (
          (activeSkillBits & BIT_ROCKET_ANY) !== 0 ||
          (taloxaTeamStars >= 8 && (activeSkillBits & BIT_LASER) !== 0) ||
          (taloxaTeamStars >= 10 && (activeSkillBits & BIT_DRONE_ANY) !== 0)
        ) {
          lacerationUptime += 1;
        }
      }

      let totalResMultMin = 0;
      let totalResMultMax = 0;
      let techEb = 0;
      let techAt = 0;
      let techHf = 0;
      let techEc = 0;
      let techNorm = 0;

      for (let i = 0; i < twinCount; i++) {
        const eMax = maxTwins[i];
        const eMin = minTwins[i];
        const synMax = eMax.syntheticChild;
        if (
          eMax.hasExtraStats ||
          eMin.hasExtraStats ||
          (synMax && (activeSkillBits & synMax.requiredSkillBit) !== 0)
        ) {
          return Infinity;
        }
        if (eMax.aMask !== 0) {
          critRate += eMax.aCritRate;
          critDamage += eMax.aCritDamage;
          skillDamage += eMax.aSkillDamage;
          vulnerability += eMax.aVulnerability;
          shieldDamage += eMax.aShieldDamage;
          damageBoss += eMax.aDamageBoss;
          poisoned += eMax.aPoisoned;
          weakened += eMax.aWeakened;
          chilled += eMax.aChilled;
          laceration += eMax.aLaceration;
          if (eMax.aUptimeMask !== 0) {
            poisonedUptime += eMax.aPoisonedUptime;
            weakenedUptime += eMax.aWeakenedUptime;
            chilledUptime += eMax.aChilledUptime;
            lacerationUptime += eMax.aLacerationUptime;
          }
        }
        if (hasCfp42) {
          critRateMin += eMin.aCritRate;
        }
        if ((activeSkillBits & eMax.modeBit) !== 0) {
          if (eMax.cMask !== 0) {
            critRate += eMax.cCritRate;
            critDamage += eMax.cCritDamage;
            skillDamage += eMax.cSkillDamage;
            vulnerability += eMax.cVulnerability;
            shieldDamage += eMax.cShieldDamage;
            damageBoss += eMax.cDamageBoss;
            poisoned += eMax.cPoisoned;
            weakened += eMax.cWeakened;
            chilled += eMax.cChilled;
            laceration += eMax.cLaceration;
            if (eMax.cUptimeMask !== 0) {
              poisonedUptime += eMax.cPoisonedUptime;
              weakenedUptime += eMax.cWeakenedUptime;
              chilledUptime += eMax.cChilledUptime;
              lacerationUptime += eMax.cLacerationUptime;
            }
          }
          if (hasCfp42) {
            critRateMin += eMin.cCritRate;
          }
          if (eMax.hasCe && isDamageMode) {
            totalResMultMin += eMin.ceByMask[mask];
            totalResMultMax += eMax.ceByMask[mask];
            if (eMax.poolSkillIdx >= 0) {
              const ebMax = eMax.ebC[mask];
              const ebMin = eMin.ebC[mask];
              techEb += ebMax >= ebMin ? ebMax : ebMin;
              const atMax = eMax.atC[mask];
              const atMin = eMin.atC[mask];
              techAt += atMax >= atMin ? atMax : atMin;
              const hfMax = eMax.hfC[mask];
              const hfMin = eMin.hfC[mask];
              techHf += hfMax >= hfMin ? hfMax : hfMin;
              const ecMax = eMax.ecC[mask];
              const ecMin = eMin.ecC[mask];
              techEc += ecMax >= ecMin ? ecMax : ecMin;
              techNorm += eMax.normC[mask];
            }
          }
        }
      }

      if (hasBoardDoomsteedLine8) {
        const techPoisoned = poisoned - basePoisoned;
        const line8Delta =
          calcDoomsteedLine8BossBonus(baseDoomsteedTotalPoisoned + techPoisoned) -
          baseDoomsteedLine8Bonus;
        if (line8Delta !== 0) damageBoss += line8Delta;
      }

      const pUp = clamp01Fast(poisonedUptime);
      const wUp = clamp01Fast(weakenedUptime);
      const cUp = clamp01Fast(chilledUptime);
      const lUp = clamp01Fast(lacerationUptime);

      let glovesNoCrit = false;
      if (isSSGloves) {
        if (ge >= 1) {
          if (critRate >= 100) {
            critDamage += glovesE1Bonus;
          } else {
            const cov = calcGlovesCritCoverage(100 - critRate, glovesHasV4, glovesHasC6To9);
            if (cov > 0) critDamage += glovesE1Bonus * cov;
          }
          if (ge >= 3) {
            if (critRate >= 130) {
              skillDamage += glovesE3Bonus;
            } else {
              const cov = calcGlovesCritCoverage(130 - critRate, glovesHasV4, glovesHasC6To9);
              if (cov > 0) skillDamage += glovesE3Bonus * cov;
            }
            if (ge >= 5) {
              if (critRate >= 150) {
                critDamage += 100;
              } else {
                const cov = calcGlovesCritCoverage(150 - critRate, glovesHasV4, glovesHasC6To9);
                if (cov > 0) critDamage += 100 * cov;
              }
            }
          }
        }
        if (gx >= 8 && critRate >= 170) critDamage += 120;
        if (gx > 0) glovesNoCrit = critRate <= 0;
        critRate += glovesPostCritAdd;
      }

      if (hasCfp39) {
        let rFlag = false;
        let lFlag = false;
        let oFlag = false;
        for (let iter = 0; iter < 3; iter++) {
          let progressed = false;
          if (!rFlag && critDamage >= EPS_250) {
            rFlag = true;
            progressed = true;
            skillDamage += 30;
          }
          if (!lFlag && skillDamage >= EPS_50) {
            lFlag = true;
            progressed = true;
            shieldDamage += 30;
          }
          if (!oFlag && shieldDamage >= EPS_50) {
            oFlag = true;
            progressed = true;
            critDamage += 30;
          }
          if (!progressed) break;
        }
        shieldDamage += postCfp39ShieldAdd;
        skillDamage += postCfp39SkillAdd;
      }

      let damageTransmute = baseDamageTransmute;
      if (hasAnyX) {
        const tr = getResolvedTransmuteFast(transmuteMask, activeSkillBits, glovesNoCrit);
        damageTransmute += tr.dmgAdd;
        const activeCount = tr.activeCount;
        if (activeCount > 0) {
          const crossZero =
            (chilled < 0 && chilled + tr.maxChilledAdd >= 0) ||
            (poisoned < 0 && poisoned + tr.maxPoisonAdd >= 0) ||
            (weakened < 0 && weakened + tr.maxWeakAdd >= 0);

          if ((chilled >= 0 || poisoned >= 0 || weakened >= 0) && !crossZero) {
            let nPos = 0;
            if (chilled >= 0) {
              workWs.debuffOrder[nPos] = 0;
              workWs.debuffUptimes[nPos] = cUp;
              nPos++;
            }
            if (poisoned >= 0) {
              workWs.debuffOrder[nPos] = 1;
              workWs.debuffUptimes[nPos] = pUp;
              nPos++;
            }
            if (weakened >= 0) {
              workWs.debuffOrder[nPos] = 2;
              workWs.debuffUptimes[nPos] = wUp;
              nPos++;
            }
            for (let i = 0; i < nPos - 1; i++) {
              let bestIdx = i;
              for (let j = i + 1; j < nPos; j++) {
                if (workWs.debuffUptimes[j] > workWs.debuffUptimes[bestIdx]) bestIdx = j;
              }
              if (bestIdx !== i) {
                const tmpO = workWs.debuffOrder[i];
                workWs.debuffOrder[i] = workWs.debuffOrder[bestIdx];
                workWs.debuffOrder[bestIdx] = tmpO;
                const tmpU = workWs.debuffUptimes[i];
                workWs.debuffUptimes[i] = workWs.debuffUptimes[bestIdx];
                workWs.debuffUptimes[bestIdx] = tmpU;
              }
            }
            for (let i = 0; i < activeCount; i++) {
              const cnt = tr.activeEffectCounts[i];
              const expEff = tr.activeExplicitEffects[i];
              let pick = expEff;
              if (pick < 0) {
                pick = 0;
                for (let j = 0; j < nPos; j++) {
                  if (workWs.debuffOrder[j] < cnt) {
                    pick = workWs.debuffOrder[j];
                    break;
                  }
                }
              }
              const eff = tr.activeEffects[i];
              if (pick === 0) chilled += eff;
              else if (pick === 1) poisoned += eff;
              else weakened += eff;
            }
          } else {
            let totalCombos = 1;
            for (let i = 0; i < activeCount; i++) {
              if (tr.activeExplicitEffects[i] < 0) {
                totalCombos *= tr.activeEffectCounts[i];
              }
            }
            let bestDebuffScore = -Infinity;
            let bestC = 0;
            let bestP = 0;
            let bestW = 0;
            for (let m = 0; m < totalCombos; m++) {
              let tmp = m;
              let addC = 0;
              let addP = 0;
              let addW = 0;
              for (let i = 0; i < activeCount; i++) {
                const expEff = tr.activeExplicitEffects[i];
                let r: number;
                if (expEff >= 0) {
                  r = expEff;
                } else {
                  const cnt = tr.activeEffectCounts[i];
                  r = tmp % cnt;
                  tmp = (tmp / cnt) | 0;
                }
                const eff = tr.activeEffects[i];
                if (r === 0) addC += eff;
                else if (r === 1) addP += eff;
                else addW += eff;
              }
              const sc =
                Math.max(0, chilled + addC) * cUp +
                Math.max(0, poisoned + addP) * pUp +
                Math.max(0, weakened + addW) * wUp;
              if (sc > bestDebuffScore) {
                bestDebuffScore = sc;
                bestC = addC;
                bestP = addP;
                bestW = addW;
              }
            }
            chilled += bestC;
            poisoned += bestP;
            weakened += bestW;
          }
        }
      }

      const rawCritDamage = critDamage > 200 ? critDamage : 200;
      const rawSkillDamage = skillDamage > 0 ? skillDamage : 0;
      const rawVulnerability = vulnerability > 0 ? vulnerability : 0;
      const rawLaceration = laceration > 0 ? laceration : 0;
      const rawShieldDamage = shieldDamage > 0 ? shieldDamage : 0;
      const rawPoisoned = poisoned > 0 ? poisoned : 0;
      const rawWeakened = weakened > 0 ? weakened : 0;
      const rawChilled = chilled > 0 ? chilled : 0;

      const effCritRate = clamp01Fast(critRate / 100);
      const critMult = (rawCritDamage / 100) * effCritRate + (1 - effCritRate);
      const effShieldDamage = rawShieldDamage * clampedShieldUptime;

      let result =
        constBaseMult *
        (hpOn ? hpBulletMult1 : hpBulletMult0) *
        critMult *
        (rawSkillDamage / 100 + 1) *
        (rawVulnerability / 100 + 1) *
        (effShieldDamage / 100 + 1) *
        ((rawPoisoned * pUp + rawWeakened * wUp + rawChilled * cUp + baseExposedDamage) / 100 + 1) *
        ((rawLaceration * lUp + baseEffDivineFire) / 100 + 1) *
        (damageTransmute / 100 + 1) *
        ((damageBoss > damageBossFloor ? damageBoss : damageBossFloor) / 100 + 1);

      if (isDamageMode) {
        let cbMax = 0;
        let cbMin = 0;
        if (hasCfp42) {
          if (critRate >= EPS_100) cbMax = 2;
          else if (critRate >= EPS_50) cbMax = 1;
          if (critRateMin >= EPS_100) cbMin = 2;
          else if (critRateMin >= EPS_50) cbMin = 1;
        }
        const ssDmgMax = ssDmgTable[cbMax * 2 + ecBit];
        const ssDmgMin = ssDmgTable[cbMin * 2 + ecBit];
        const totalCeDamageMax = baseCeFixed + ssDmgMax + totalResMultMax;
        const totalCeDamageMin = baseCeFixed + ssDmgMin + totalResMultMin;
        const invSMin = 1 / (totalCeDamageMin || 1);
        const invSMax = 1 / (totalCeDamageMax || 1);
        const ssIdxMax = cbMax * 16 + mask;
        const rawMax = totalCeDamageMax + ssNormTable[ssIdxMax] + techNorm;
        const numEb = ssEbTable[ssIdxMax] + techEb;
        const numAt = ssAtTable[ssIdxMax] + techAt;
        const numHf = ssHfTable[ssIdxMax] + techHf;
        const numEc = ssEcTable[ssIdxMax] + techEc;
        const eb = ebOn ? numEb * (numEb >= 0 ? invSMin : invSMax) + 1 : 1;
        const at = atOn ? numAt * (numAt >= 0 ? invSMin : invSMax) + 1 : 1;
        const hf = hfOn ? numHf * (numHf >= 0 ? invSMin : invSMax) + 1 : 1;
        const ec = numEc * (numEc >= 0 ? invSMin : invSMax) + 1;

        result *= (rawMax || 1) * (eb || 1) * (at || 1) * (hf || 1) * (ec || 1);
      }

      return result;
    },
  };
}

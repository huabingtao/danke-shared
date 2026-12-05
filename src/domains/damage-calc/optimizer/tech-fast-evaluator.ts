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
  EE_BOSS_DAMAGE_SCALE,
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
  bestTransmuteCondition,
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
  hasCe: boolean;
  poolSkillIdx: number;
  ceByMask: Float64Array;
  poolEbOut: Float64Array;
  poolAtOut: Float64Array;
  poolHfOut: Float64Array;
  poolEcOut: Float64Array;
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

export interface FastTechEvaluator {
  compileTech: (
    techId: TechPartId,
    mode: TechModeId,
    rarity: TechMainRarity,
    resonance: number,
    overload: number,
  ) => CompiledTechEntry;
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
}

/** 计算给定主动技能列表的 7-bit 异星神炼触发掩码 */
export function computeTransmuteSkillMask(activeSkills: readonly string[]): number {
  let mask = 0;
  for (let i = 0; i < activeSkills.length; i++) {
    const sk = activeSkills[i];
    if (sk === 'Drone Mode' || sk === 'Drone') mask |= 1;
    else if (sk === 'Lightning Mode') mask |= 2;
    else if (sk === 'Durian Mode') mask |= 4;
    else if (sk === 'Drill Shot Mode') mask |= 8;
    else if (sk === 'Guardian Mode') mask |= 16;
    else if (sk === 'Laser Mode') mask |= 32;
    else if (sk === 'Molotov Mode' || sk === 'Molotov') mask |= 64;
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

  // Taloxa 团队协作裂伤覆盖率判定
  const teamworkList = emptyProfile.meta.teamwork
    ? Array.isArray(emptyProfile.meta.teamwork)
      ? emptyProfile.meta.teamwork
      : Object.values(emptyProfile.meta.teamwork)
    : [];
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

  // 7-bit 异星神炼查表懒缓存
  const transmuteCache: Array<TransmuteTables | undefined> = new Array(128);
  const getTransmuteTables = (mask: number): TransmuteTables => {
    let cached = transmuteCache[mask];
    if (cached) return cached;
    const hasSkillFn = (s: string): boolean => {
      if (s === 'Drone Mode' || s === 'Drone') return (mask & 1) !== 0;
      if (s === 'Lightning Mode') return (mask & 2) !== 0;
      if (s === 'Durian Mode') return (mask & 4) !== 0;
      if (s === 'Drill Shot Mode') return (mask & 8) !== 0;
      if (s === 'Guardian Mode') return (mask & 16) !== 0;
      if (s === 'Laser Mode') return (mask & 32) !== 0;
      if (s === 'Molotov Mode' || s === 'Molotov') return (mask & 64) !== 0;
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
        const ci = bestTransmuteCondition(slotName, xLv, hasSkillFn, noCrit);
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
    transmuteCache[mask] = cached;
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

        ceByMask[mask] = dmg * finalScale;
      }
    }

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
      hasCe,
      poolSkillIdx,
      ceByMask,
      poolEbOut,
      poolAtOut,
      poolHfOut,
      poolEcOut,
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

  // 复用工作区（热路径零分配）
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

  return {
    compileTech(techId, mode, rarity, resonance, overload) {
      return compileSingleEntry(techId, mode, rarity, resonance, overload, true);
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

      workSlice.cooldownReduction = cdByEc[ecBit];
      workSlice.resonanceMultiplier = totalResMult;
      workRt.ebOn = ebOn;
      workRt.atOn = atOn;
      workRt.hfOn = hfOn;

      const tTables = getTransmuteTables(transmuteMask);
      workRt.transmuteCondTable = tTables.cond;
      workRt.transmuteEffectTable = tTables.eff;
      workRt.transmuteCdTable = tTables.cd;

      // PASSIVE_SS_WEAPON_SKILL_IDX 位由 evaluateBufferExact 内部实时计算 ssWeaponDmg，无需写入
      void PASSIVE_SS_WEAPON_SKILL_IDX;
      return evaluateBufferExact(workBuf, slots, totalChaosStars, workRt, workWs);
    },
  };
}

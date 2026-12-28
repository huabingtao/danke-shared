/**
 * 收藏品与自定义收藏组优化器专用零分配预编译求值器
 *
 * 1:1 精确对齐 evaluateLoadout()，将单次评估开销降低 ~20x–40x：
 * 1. 构造期一次性预编译固定非收藏品静态面板（特工 / 局内技能 / 装备基础与神铸 / CFP / 异星神炼查表 / 复活偏移双态）；
 * 2. 将所有单品收藏品、38 套官方套装、4 组自定义收藏组与 6 件已穿戴装备的收藏品联动全部预编译为紧凑索引数组，
 *    热路径直接累加进复用 Float64Array，零临时 StatMap 对象分配；
 * 3. 科技配件仅按“当前装配科技真正关联到的收藏品星级/强化签名”懒缓存，95%+ 评估 O(1) 命中。
 */

import {
  ALL_COLLECTIBLE_IDS,
  COLLECTIBLE_DATABASE,
  LEGEND_COLLECTIBLE_SET,
  type CollectibleId,
} from '../constants/collectible-database';
import {
  COLLECTIBLE_SETS,
  COLLECTIBLE_SET_IDS,
  CORE_GEAR_SET_MEMBERS,
  CUSTOM_SET_ADVANCED_THRESHOLDS,
  CUSTOM_SET_DEFINITIONS,
  ITEM_COLLECTIBLE_LINKS,
  type CollectibleSetStarsMap,
} from '../constants/collectible-sets';
import {
  GEAR_SLOT_ORDER,
  WHITELISTED_GEARS,
  calcGearBaseAtk,
  type StatMap,
} from '../constants/gear-whitelist';
import {
  MATCH_DURATION,
  PASSIVE_AFFECTED_SKILLS,
  REVIVAL_INV_DURATION,
  TOUGHENED_DURATION,
  ZEALOT_DURATION,
} from '../constants/sio-database';
import { STAT_INDEX, createStatBuffer, type StatKey } from '../constants/stat-keys';
import {
  TECH_PART_META,
  getTechModeDatabaseEntry,
  type TechModeId,
  type TechPartId,
} from '../constants/tech-database';
import { RESONANCE_STATS } from '../constants/tech-resonance-stats';
import type { CollectibleEntryConfig } from '../types/account-profile';
import {
  COLLECTIBLE_NONE,
  CUSTOM_SET_UPGRADE_SCALE,
  type CollectibleSetFlagsResult,
  type CustomSetEntryLike,
} from './collectible-eval';
import {
  computeSlotStaticStats,
  createFastEvalWorkspace,
  evaluateBufferExact,
  type CombatContext,
  type LoadoutMap,
} from './multiplier';
import { sumThresholdStats } from './stat-vector';
import {
  resolveCombatRuntime,
  type PrecomputedReviveOffsets,
  type ResolvedCombatRuntime,
  type TechRuntimeSlice,
} from './subsystems';
import {
  aggregateTechsAndSkills,
  calcCooldownReduction,
  collectDeployedTechItems,
  type CooldownExtraParams,
  type TechAggregationResult,
} from './tech-eval';
import { aggregateSurvivors } from './hero-eval';
import { aggregateXenoPetStats } from './pet-eval';

interface CompiledStatVec {
  idx: Int32Array;
  val: Float64Array;
}

const EMPTY_VEC: CompiledStatVec = { idx: new Int32Array(0), val: new Float64Array(0) };

function compileStatMap(map: StatMap | Partial<Record<StatKey, number>> | undefined): CompiledStatVec {
  if (!map) return EMPTY_VEC;
  const idxList: number[] = [];
  const valList: number[] = [];
  for (const [k, raw] of Object.entries(map)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) continue;
    const si = STAT_INDEX[k as StatKey];
    if (si === undefined) continue;
    idxList.push(si);
    valList.push(raw);
  }
  if (idxList.length === 0) return EMPTY_VEC;
  return { idx: Int32Array.from(idxList), val: Float64Array.from(valList) };
}

function addVec(buf: Float64Array, vec: CompiledStatVec, scale = 1): void {
  const idx = vec.idx;
  const val = vec.val;
  if (scale === 1) {
    for (let i = 0; i < idx.length; i++) buf[idx[i]] += val[i];
  } else {
    for (let i = 0; i < idx.length; i++) buf[idx[i]] += val[i] * scale;
  }
}

interface CompiledSetRule {
  memberIds: readonly string[];
  gold10: CompiledStatVec;
  gold15: CompiledStatVec;
  gold20: CompiledStatVec;
  red10: CompiledStatVec;
  red15: CompiledStatVec;
  red20: CompiledStatVec;
  total25: CompiledStatVec;
  goldEach3: CompiledStatVec;
  redEach3: CompiledStatVec;
}

function compileSetRule(
  memberIds: readonly string[],
  stars: CollectibleSetStarsMap | undefined,
): CompiledSetRule | null {
  if (!stars) return null;
  const rule: CompiledSetRule = {
    memberIds,
    gold10: compileStatMap(stars.gold?.[10]),
    gold15: compileStatMap(stars.gold?.[15]),
    gold20: compileStatMap(stars.gold?.[20]),
    red10: compileStatMap(stars.red?.[10]),
    red15: compileStatMap(stars.red?.[15]),
    red20: compileStatMap(stars.red?.[20]),
    total25: compileStatMap(stars.total?.[25]),
    goldEach3: compileStatMap(stars.goldEach?.[3]),
    redEach3: compileStatMap(stars.redEach?.[3]),
  };
  if (
    rule.gold10.idx.length === 0 &&
    rule.gold15.idx.length === 0 &&
    rule.gold20.idx.length === 0 &&
    rule.red10.idx.length === 0 &&
    rule.red15.idx.length === 0 &&
    rule.red20.idx.length === 0 &&
    rule.total25.idx.length === 0 &&
    rule.goldEach3.idx.length === 0 &&
    rule.redEach3.idx.length === 0
  ) {
    return null;
  }
  return rule;
}

function applySetRule(
  buf: Float64Array,
  rule: CompiledSetRule,
  collectibles: Record<string, CollectibleEntryConfig>,
): void {
  const members = rule.memberIds;
  let gold = 0;
  let red = 0;
  let goldEach = 99;
  let redEach = 99;
  for (let i = 0; i < members.length; i++) {
    const s = collectibles[members[i]]?.stars ?? 0;
    gold += s < 5 ? s : 5;
    red += s > 5 ? s - 5 : 0;
    if (s < goldEach) goldEach = s;
    const rp = s - 5;
    if (rp < redEach) redEach = rp;
  }
  const total = gold + red;
  if (gold >= 10 && rule.gold10.idx.length) addVec(buf, rule.gold10);
  if (gold >= 15 && rule.gold15.idx.length) addVec(buf, rule.gold15);
  if (gold >= 20 && rule.gold20.idx.length) addVec(buf, rule.gold20);
  if (red >= 10 && rule.red10.idx.length) addVec(buf, rule.red10);
  if (red >= 15 && rule.red15.idx.length) addVec(buf, rule.red15);
  if (red >= 20 && rule.red20.idx.length) addVec(buf, rule.red20);
  if (total >= 25 && rule.total25.idx.length) addVec(buf, rule.total25);
  if (goldEach >= 3 && rule.goldEach3.idx.length) addVec(buf, rule.goldEach3);
  if (redEach >= 3 && rule.redEach3.idx.length) addVec(buf, rule.redEach3);
}

// 预编译全量静态查表（模块加载时只做一次）
const SELF_STAT_TABLE: Record<string, readonly CompiledStatVec[]> = {};
interface CompiledSelfStatItem {
  id: CollectibleId;
  isSupreme: boolean;
  minStar: number;
  maxIdx: number;
  table: readonly CompiledStatVec[];
}
const SELF_STAT_ITEMS: CompiledSelfStatItem[] = [];
for (const id of ALL_COLLECTIBLE_IDS) {
  const def = COLLECTIBLE_DATABASE[id];
  const arr: CompiledStatVec[] = new Array(def.maxStars + 1);
  arr[0] = EMPTY_VEC;
  let minStar = def.maxStars + 1;
  for (let s = 1; s <= def.maxStars; s++) {
    const vec = compileStatMap(sumThresholdStats(def.stars, s));
    arr[s] = vec;
    if (vec.idx.length > 0 && s < minStar) minStar = s;
  }
  if (minStar <= def.maxStars) {
    SELF_STAT_TABLE[id] = arr;
    SELF_STAT_ITEMS.push({
      id,
      isSupreme: def.rarity === 'Supreme',
      minStar,
      maxIdx: arr.length - 1,
      table: arr,
    });
  }
}

const GLOBAL_SET_RULES: readonly CompiledSetRule[] = COLLECTIBLE_SET_IDS.map((sid) => {
  const def = COLLECTIBLE_SETS[sid];
  return compileSetRule(def.collectibles, def.stars);
}).filter((r): r is CompiledSetRule => r !== null);

const CUSTOM_SET_LEGEND_STEP_TABLES: readonly (readonly CompiledStatVec[])[] =
  CUSTOM_SET_DEFINITIONS.map((def) => {
    const arr: CompiledStatVec[] = new Array(def.size + 1);
    arr[0] = EMPTY_VEC;
    for (let k = 1; k <= def.size; k++) {
      arr[k] = compileStatMap(def.legend[k]);
    }
    return arr;
  });

const CUSTOM_SET_EPIC_STEP_TABLES: readonly (readonly CompiledStatVec[])[] =
  CUSTOM_SET_DEFINITIONS.map((def) => {
    const arr: CompiledStatVec[] = new Array(def.size + 1);
    arr[0] = EMPTY_VEC;
    for (let k = 1; k <= def.size; k++) {
      arr[k] = compileStatMap(def.epic[k]);
    }
    return arr;
  });

interface CompiledAdvancedMilestone {
  req: number;
  legendVec: CompiledStatVec;
  epicVec: CompiledStatVec;
  slotVec: CompiledStatVec;
}

const CUSTOM_SET_ADV_MILESTONE_TABLES: readonly (readonly CompiledAdvancedMilestone[])[] =
  CUSTOM_SET_DEFINITIONS.map((def) => {
    const arr: CompiledAdvancedMilestone[] = [];
    for (let m = 1; m <= def.maxLevel; m++) {
      const req = CUSTOM_SET_ADVANCED_THRESHOLDS[m - 1];
      arr.push({
        req,
        legendVec: compileStatMap(def.advanced[req]),
        epicVec: compileStatMap(def.advancedEpic[req]),
        slotVec: compileStatMap(def.advancedSlot[m]),
      });
    }
    return arr;
  });

interface CompiledGearColRule {
  colId: string;
  byStar: readonly CompiledStatVec[];
}

interface CompiledTechSliceCacheEntry {
  globalVec: CompiledStatVec;
  techEvalBase: TechRuntimeSlice;
  techEvalEvolved: TechRuntimeSlice;
}

function buildTechRuntimeSlice(agg: TechAggregationResult): TechRuntimeSlice {
  const passiveSkillCeValues = new Float64Array(PASSIVE_AFFECTED_SKILLS.length);
  for (let i = 0; i < PASSIVE_AFFECTED_SKILLS.length; i++) {
    const skill = PASSIVE_AFFECTED_SKILLS[i];
    if (skill === 'ssWeapon') continue;
    const dmg = agg.techCeDamage[skill as TechModeId];
    if (dmg) passiveSkillCeValues[i] = dmg;
  }
  return {
    cooldownReduction: agg.cooldownReduction,
    resonanceMultiplier: agg.resonanceMultiplier,
    techCeDamage: agg.techCeDamage,
    passivePools: agg.passivePools,
    passiveSkillCeValues,
  };
}

export interface CollectibleFastEvaluator {
  evaluate: (
    collectibles: Record<string, CollectibleEntryConfig>,
    customSets: readonly CustomSetEntryLike[],
  ) => number;
  /**
   * 针对固定收藏品星级表预烘焙所有与自定义组摆放无关的面板项（全局 39 套装、异宠差分、装备套装、至宝），
   * 返回仅按自定义组重算强化槽与档位词条的零分配闭包，单次评估提速 ~4x–6x。
   */
  bindFixedCollectibles: (
    collectibles: Record<string, CollectibleEntryConfig>,
  ) => (customSets: readonly CustomSetEntryLike[]) => number;
}

/**
 * 针对固定配装（loadout）与基础上下文（baseContext）创建零分配收藏品快速求值器
 */
export function createCollectibleFastEvaluator(
  loadout: LoadoutMap,
  baseContext: CombatContext,
): CollectibleFastEvaluator {
  const profile = baseContext.accountProfile;

  // 1. 以空收藏品 / 空自定义组解析一次非收藏品基线运行时（特工 / 技能 / 神炼表 / 复活偏移）
  const emptyColContext: CombatContext = {
    ...baseContext,
    ultimateInfiniteSourceStars: 0,
    gravitySingularityStars: 0,
    redCollectibleSetsActive: false,
    accountProfile: profile
      ? {
          ...profile,
          collectibles: {},
          customSets: {},
        }
      : undefined,
  };
  const emptyRt = resolveCombatRuntime(emptyColContext);

  // 2. 预编译非收藏品固定静态面板（不含收藏品与科技全局，科技全局单独按缓存注入）
  const skillsRecord: Record<string, boolean> = { ...(profile?.skills ?? {}) };
  if (baseContext.activeSkills) {
    for (const s of baseContext.activeSkills) {
      if (!(s in skillsRecord)) skillsRecord[s] = true;
    }
  }
  const cooldownExtra: CooldownExtraParams | undefined = profile
    ? {
        mainHero: profile.meta.mainHero,
        synergy: profile.meta.synergy,
        teamwork: profile.meta.teamwork,
        heroes: profile.heroes,
        evoTree: profile.evoTree,
        pets: profile.pets,
        petSkills: profile.petSkills,
      }
    : undefined;
  const cdBase = calcCooldownReduction(skillsRecord, false, cooldownExtra);
  const cdEvolved = calcCooldownReduction(skillsRecord, true, cooldownExtra);
  const techsMap = profile?.techs ?? {};

  // 先算出空收藏品下的科技全局项，从 emptyRt.baseStaticStats 中剥离出纯非科技/非收藏品底板
  const emptyTechAggEvolved = aggregateTechsAndSkills({
    techs: techsMap,
    skills: skillsRecord,
    evolvePassives: true,
    cooldownReduction: cdEvolved,
    calcMode: emptyRt.calcMode,
    gameMode: emptyRt.gameMode,
    collectibles: {},
    upgradedCollectibles: new Set(),
    eeOmnipower: profile?.meta.eeOmnipower,
    eeSkills: profile?.meta.eeSkills,
    eeBoss: profile?.meta.eeBoss,
  });

  const baseNonColBuf = createStatBuffer();
  for (const [k, v] of Object.entries(emptyRt.baseStaticStats)) {
    if (v) baseNonColBuf[STAT_INDEX[k as StatKey]] += v;
  }
  for (const [k, v] of Object.entries(emptyTechAggEvolved.globalStats)) {
    if (k === 'resonanceMultiplier') continue;
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
      baseNonColBuf[STAT_INDEX[k as StatKey]] -= v;
    }
  }

  // 3. 预编译 6 部位装备静态面板（不含装备收藏品联动）与 CFP 静态项
  const slots = GEAR_SLOT_ORDER.map((slot) => loadout[slot]);
  let totalChaosStars = 0;
  for (const s of slots) {
    const gear = WHITELISTED_GEARS[s.gearId];
    if (gear?.rarity === 'SS' || s.stashChaos) {
      totalChaosStars += Math.min(10, Math.max(0, s.c));
    }
    const staticMap = computeSlotStaticStats(s, emptyColContext, emptyRt);
    for (const [k, v] of Object.entries(staticMap)) {
      if (v) baseNonColBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }
  const weaponGear = WHITELISTED_GEARS[loadout.Weapon.gearId];
  if (weaponGear?.af.cfp && totalChaosStars > 0) {
    const cfpStats = sumThresholdStats(weaponGear.af.cfp, totalChaosStars);
    for (const [k, v] of Object.entries(cfpStats)) {
      if (v) baseNonColBuf[STAT_INDEX[k as StatKey]] += v;
    }
  }

  // 4. 预编译当前 6 件已穿戴装备的专属收藏品与专属套装规则
  const activeGearSetRules: CompiledSetRule[] = [];
  const activeGearColRules: CompiledGearColRule[] = [];
  for (const s of slots) {
    const links = ITEM_COLLECTIBLE_LINKS[s.gearId as keyof typeof ITEM_COLLECTIBLE_LINKS];
    if (!links) continue;
    const gear = WHITELISTED_GEARS[s.gearId];
    const cLv = gear?.rarity === 'SS' ? Math.min(10, Math.max(0, s.c)) : 0;
    const ownAtk = gear ? calcGearBaseAtk(gear, cLv, emptyRt.equipLevel) : 0;

    if (links.sets) {
      for (const rule of links.sets) {
        const compiled = compileSetRule(rule.collectibles, rule.stars);
        if (compiled) activeGearSetRules.push(compiled);
      }
    }
    if (links.collectibles) {
      for (const [colId, rule] of Object.entries(links.collectibles)) {
        if (!rule) continue;
        const maxS = COLLECTIBLE_DATABASE[colId as CollectibleId]?.maxStars ?? 10;
        const byStar: CompiledStatVec[] = new Array(maxS + 1);
        byStar[0] = EMPTY_VEC;
        let any = false;
        for (let st = 1; st <= maxS; st++) {
          const merged: Partial<Record<StatKey, number>> = { ...sumThresholdStats(rule.stars, st) };
          if (rule.ownAtkPercent && ownAtk > 0) {
            let pct = 0;
            for (const [lvStr, val] of Object.entries(rule.ownAtkPercent)) {
              if (typeof val === 'number' && Number(lvStr) <= st) pct += val;
            }
            if (pct > 0) {
              merged.atkEquip = (merged.atkEquip ?? 0) + (ownAtk * pct) / 100;
            }
          }
          const vec = compileStatMap(merged);
          byStar[st] = vec;
          if (vec.idx.length > 0) any = true;
        }
        if (any) activeGearColRules.push({ colId, byStar });
      }
    }
  }

  // 5. 扫描当前装配科技（含双生隐式反面传统配件）关联到的单品与全部 12 套科技收藏品套装白名单
  const techLinkedColSet = new Set<string>();
  const deployedTechItems = collectDeployedTechItems(techsMap);
  const scanTechModeCollectibles = (techId: TechPartId, mode: TechModeId) => {
    const dbEntry = getTechModeDatabaseEntry(techId, mode);
    if (dbEntry?.collectibles) {
      for (const cid of Object.keys(dbEntry.collectibles)) techLinkedColSet.add(cid);
    }
    if (dbEntry?.sets) {
      for (const setDef of Object.values(dbEntry.sets)) {
        for (const cid of setDef?.collectibles ?? []) techLinkedColSet.add(cid);
      }
    }
    const resEntry = RESONANCE_STATS[mode];
    if (resEntry?.collectibles) {
      for (const cid of Object.keys(resEntry.collectibles)) techLinkedColSet.add(cid);
    }
    if (resEntry?.sets) {
      for (const setDef of Object.values(resEntry.sets)) {
        for (const cid of setDef?.collectibles ?? []) techLinkedColSet.add(cid);
      }
    }
  };
  for (const item of deployedTechItems) {
    scanTechModeCollectibles(item.techId, item.mode);
  }
  for (const [techId, entry] of Object.entries(techsMap)) {
    if (!entry || !entry.deployed) continue;
    const meta = TECH_PART_META[techId as TechPartId];
    if (!meta) continue;
    for (const mode of meta.modes) {
      scanTechModeCollectibles(techId as TechPartId, mode);
    }
  }
  const techLinkedColIds = Array.from(techLinkedColSet);

  // 5B. 若已配置出战异世宠物，预编译「实现童年的梦想」4 态（goldEach>=3 / total>=25）对异宠乘区的精确差分向量
  const realizingDreamsMembers = COLLECTIBLE_SETS['Realizing Childhood Dreams'].collectibles;
  const hasActiveXenoPet = Boolean(profile?.xenoPets?.active?.petId);
  const petDeltaVecs: CompiledStatVec[] = [EMPTY_VEC, EMPTY_VEC, EMPTY_VEC, EMPTY_VEC];
  const petSyncRateByMask = [0, 0, 0, 0];
  if (hasActiveXenoPet && profile?.xenoPets) {
    const survivorAgg = aggregateSurvivors(profile, skillsRecord, emptyRt.gameMode);
    const lmeXenoResDmg =
      emptyRt.gameMode === 'lme2' ? (profile.lmeStatsOverrides?.xenoResDamage ?? 0) : 0;
    const heroResDmg =
      (survivorAgg.stats.xenoResDamage ?? 0) +
      (survivorAgg.stats.elaineXenoResDamage ?? 0) +
      lmeXenoResDmg;
    const heroSyncRate = survivorAgg.stats.xenoSyncRate ?? 0;
    const twValues = profile.meta.teamwork ? Object.values(profile.meta.teamwork) : undefined;
    const petBase0 = aggregateXenoPetStats(profile.xenoPets, {
      heroXenoResDamage: heroResDmg,
      externalSyncRate: heroSyncRate,
      collectibleXenoResDuration: 0,
      mainHero: profile.meta.mainHero,
      heroes: profile.heroes,
      teamwork: twValues,
    });
    petSyncRateByMask[0] = petBase0.xenoSyncRate ?? 0;
    for (let mask = 1; mask < 4; mask++) {
      const colSync = (mask & 1) !== 0 ? 10 : 0;
      const colResDur = (mask & 2) !== 0 ? 1 : 0;
      const petStatsM = aggregateXenoPetStats(profile.xenoPets, {
        heroXenoResDamage: heroResDmg,
        externalSyncRate: heroSyncRate + colSync,
        collectibleXenoResDuration: colResDur,
        mainHero: profile.meta.mainHero,
        heroes: profile.heroes,
        teamwork: twValues,
      });
      petSyncRateByMask[mask] = petStatsM.xenoSyncRate ?? 0;
      const diff: Partial<Record<StatKey, number>> = {};
      for (const [k, v] of Object.entries(petStatsM)) {
        if (k === 'xenoSyncRate' || typeof v !== 'number' || !Number.isFinite(v)) continue;
        const baseV = petBase0[k as StatKey] ?? 0;
        const delta = v - baseV;
        if (delta !== 0) diff[k as StatKey] = delta;
      }
      petDeltaVecs[mask] = compileStatMap(diff);
    }
  }

  const emptyTechEntry: CompiledTechSliceCacheEntry = {
    globalVec: compileStatMap(
      Object.fromEntries(
        Object.entries(emptyTechAggEvolved.globalStats).filter(([k]) => k !== 'resonanceMultiplier'),
      ) as Partial<Record<StatKey, number>>,
    ),
    techEvalBase: emptyRt.techEvalBase,
    techEvalEvolved: emptyRt.techEvalEvolved,
  };
  const techSliceCache = new Map<string, CompiledTechSliceCacheEntry>();

  const getTechEntry = (
    collectibles: Record<string, CollectibleEntryConfig>,
    upgradedSet: ReadonlySet<string>,
  ): CompiledTechSliceCacheEntry => {
    if (techLinkedColIds.length === 0) return emptyTechEntry;
    let key = '';
    for (let i = 0; i < techLinkedColIds.length; i++) {
      const cid = techLinkedColIds[i];
      const st = collectibles[cid]?.stars ?? 0;
      key += `${st}${upgradedSet.has(cid) ? 'u' : ''},`;
    }
    const hit = techSliceCache.get(key);
    if (hit) return hit;

    const aggBase = aggregateTechsAndSkills({
      techs: techsMap,
      skills: skillsRecord,
      evolvePassives: false,
      cooldownReduction: cdBase,
      calcMode: emptyRt.calcMode,
      gameMode: emptyRt.gameMode,
      collectibles,
      upgradedCollectibles: upgradedSet,
      eeOmnipower: profile?.meta.eeOmnipower,
      eeSkills: profile?.meta.eeSkills,
      eeBoss: profile?.meta.eeBoss,
    });
    const aggEvolved = aggregateTechsAndSkills({
      techs: techsMap,
      skills: skillsRecord,
      evolvePassives: true,
      cooldownReduction: cdEvolved,
      calcMode: emptyRt.calcMode,
      gameMode: emptyRt.gameMode,
      collectibles,
      upgradedCollectibles: upgradedSet,
      eeOmnipower: profile?.meta.eeOmnipower,
      eeSkills: profile?.meta.eeSkills,
      eeBoss: profile?.meta.eeBoss,
    });
    const globalFiltered: Partial<Record<StatKey, number>> = {};
    for (const [k, v] of Object.entries(aggEvolved.globalStats)) {
      if (k !== 'resonanceMultiplier' && typeof v === 'number' && Number.isFinite(v)) {
        globalFiltered[k as StatKey] = v;
      }
    }
    const created: CompiledTechSliceCacheEntry = {
      globalVec: compileStatMap(globalFiltered),
      techEvalBase: buildTechRuntimeSlice(aggBase),
      techEvalEvolved: buildTechRuntimeSlice(aggEvolved),
    };
    techSliceCache.set(key, created);
    return created;
  };

  // 6. 预编译两种 luckyCharm3 (false/true) 对应的复活偏移
  const computeReviveOffsets = (hasSSBelt: boolean, luckyCharm3: boolean): PrecomputedReviveOffsets => {
    const revives = emptyRt.revives;
    const lastRevive = revives.length > 0 ? revives[revives.length - 1] : 0;
    const revivesShieldUptime =
      -(
        lastRevive -
        3 * REVIVAL_INV_DURATION -
        (ZEALOT_DURATION + (hasSSBelt ? TOUGHENED_DURATION * (1 + lastRevive / 60) : 0)) / 2
      ) / MATCH_DURATION;
    if (emptyRt.isVenato) {
      return { revivesShieldUptime, voidNeckShieldUptime: 0, voidNeckBoostUptime: 0 };
    }
    const idx180 = revives.indexOf(180);
    const divisor = idx180 + 1 || 3;
    const ratio = lastRevive / divisor / MATCH_DURATION;
    const factor = 0.5 + (luckyCharm3 ? 0.25 : 0);
    const voidNeckBoostUptime = -ratio * (1 - factor) - (0.4 * ratio) / 2;
    const voidNeckShieldUptime = (revivesShieldUptime / 3) * (1 - (factor - 0.4));
    return { revivesShieldUptime, voidNeckShieldUptime, voidNeckBoostUptime };
  };
  const revSSFalse = computeReviveOffsets(true, false);
  const revSSTrue = computeReviveOffsets(true, true);
  const revNoSSFalse = computeReviveOffsets(false, false);
  const revNoSSTrue = computeReviveOffsets(false, true);

  // 7. 复用热路径工作区、可变运行时视图与缓冲（零对象展开分配）
  const scratchBuf = createStatBuffer();
  const ws = createFastEvalWorkspace();
  const upgradedSet = new Set<string>();
  const workRt: ResolvedCombatRuntime = { ...emptyRt };
  const fallbackRedSets = baseContext.redCollectibleSetsActive;

  const techBitById = new Map<string, number>();
  const canUseTechBitMask = techLinkedColIds.length > 0 && techLinkedColIds.length <= 30;
  if (canUseTechBitMask) {
    for (let i = 0; i < techLinkedColIds.length; i++) {
      techBitById.set(techLinkedColIds[i], 1 << i);
    }
  }

  const evalSetSummaryFlags = (
    collectibles: Record<string, CollectibleEntryConfig>,
    hasExplicit: boolean,
  ): CollectibleSetFlagsResult => {
    if (!hasExplicit) {
      return {
        dragonRed3: fallbackRedSets,
        dragonTotal25: fallbackRedSets,
        experimentsGold3: fallbackRedSets,
        experimentsRed3: fallbackRedSets,
        standInGold3: fallbackRedSets,
        standInTotal25: fallbackRedSets,
        heirloomRed3: fallbackRedSets,
        luckyCharm3: fallbackRedSets,
      };
    }
    const checkSet = (members: readonly string[]) => {
      let total = 0;
      let goldEach = 99;
      let redEach = 99;
      for (let i = 0; i < members.length; i++) {
        const s = collectibles[members[i]]?.stars ?? 0;
        total += s;
        if (s < goldEach) goldEach = s;
        const rp = s - 5;
        if (rp < redEach) redEach = rp;
      }
      return { total, goldEach, redEach };
    };
    const dragon = checkSet(CORE_GEAR_SET_MEMBERS.dragon);
    const experiments = checkSet(CORE_GEAR_SET_MEMBERS.experiments);
    const standIn = checkSet(CORE_GEAR_SET_MEMBERS.standIn);
    const heirloom = checkSet(CORE_GEAR_SET_MEMBERS.heirloom);
    return {
      dragonRed3: dragon.redEach >= 3,
      dragonTotal25: dragon.total >= 25,
      experimentsGold3: experiments.goldEach >= 3,
      experimentsRed3: experiments.redEach >= 3,
      standInGold3: standIn.goldEach >= 3,
      standInTotal25: standIn.total >= 25,
      heirloomRed3: heirloom.redEach >= 3,
      luckyCharm3: (collectibles['Lucky Charm']?.stars ?? 0) >= 3,
    };
  };

  const evaluate = (
    collectibles: Record<string, CollectibleEntryConfig>,
    customSets: readonly CustomSetEntryLike[],
  ): number => {
    scratchBuf.set(baseNonColBuf);
    upgradedSet.clear();

    // A. 自定义收藏组 1.33× 强化集合 + 5 组自定义词条（精确对齐 5.5.0 CollectionCustomSetValue.csv）
    for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
      const def = CUSTOM_SET_DEFINITIONS[i];
      const entry = customSets[i];
      if (!entry) continue;
      const cols = entry.collectibles ?? [];
      let filled = 0;
      let legendCount = 0;
      for (let j = 0; j < def.size && j < cols.length; j++) {
        const name = cols[j];
        if (name && name !== COLLECTIBLE_NONE) {
          filled++;
          if (LEGEND_COLLECTIBLE_SET.has(name)) legendCount++;
        }
      }
      const legSteps = CUSTOM_SET_LEGEND_STEP_TABLES[i];
      const epicSteps = CUSTOM_SET_EPIC_STEP_TABLES[i];
      for (let k = 1; k <= filled; k++) {
        const vec = k <= legendCount ? legSteps[k] : epicSteps[k];
        if (vec.idx.length > 0) addVec(scratchBuf, vec);
      }
      if (filled === def.size) {
        const lv = Math.max(0, Math.min(def.maxLevel, Math.floor(entry.level ?? 0)));
        if (lv > 0) {
          let upgradedLegendStars = 0;
          let upgradedEpicPlusStars = 0;
          for (let j = 0; j < lv && j < cols.length; j++) {
            const name = cols[j];
            if (name && name !== COLLECTIBLE_NONE) {
              upgradedSet.add(name);
              const st = collectibles[name]?.stars ?? 0;
              upgradedEpicPlusStars += st;
              if (LEGEND_COLLECTIBLE_SET.has(name)) {
                upgradedLegendStars += st;
              }
            }
          }
          const advList = CUSTOM_SET_ADV_MILESTONE_TABLES[i];
          for (let m = 0; m < lv && m < advList.length; m++) {
            const ms = advList[m];
            const vec =
              upgradedLegendStars >= ms.req
                ? ms.legendVec
                : upgradedEpicPlusStars >= ms.req
                  ? ms.epicVec
                  : ms.slotVec;
            if (vec.idx.length > 0) addVec(scratchBuf, vec);
          }
        }
      }
    }

    // B. 单品自身属性（含 1.33× 强化，仅扫描含非空自身词条的条目 + 早停判定 hasExplicit）
    let hasExplicit = false;
    for (let i = 0; i < ALL_COLLECTIBLE_IDS.length; i++) {
      if ((collectibles[ALL_COLLECTIBLE_IDS[i]]?.stars ?? 0) > 0) {
        hasExplicit = true;
        break;
      }
    }
    if (hasExplicit) {
      for (let i = 0; i < SELF_STAT_ITEMS.length; i++) {
        const item = SELF_STAT_ITEMS[i];
        const stars = collectibles[item.id]?.stars ?? 0;
        if (stars < item.minStar) continue;
        const vec = item.table[stars < item.maxIdx ? stars : item.maxIdx];
        if (vec.idx.length > 0) {
          addVec(
            scratchBuf,
            vec,
            !item.isSupreme && upgradedSet.has(item.id) ? CUSTOM_SET_UPGRADE_SCALE : 1,
          );
        }
      }
    }

    // C. 全局 39 套装静态属性
    if (hasExplicit) {
      for (let i = 0; i < GLOBAL_SET_RULES.length; i++) {
        applySetRule(scratchBuf, GLOBAL_SET_RULES[i], collectibles);
      }
      // C2. 异世宠物 × 「实现童年的梦想」套装动态同步率与共鸣时长差分
      if (hasActiveXenoPet) {
        let totalStars = 0;
        let minStars = 99;
        for (let i = 0; i < realizingDreamsMembers.length; i++) {
          const st = collectibles[realizingDreamsMembers[i]]?.stars ?? 0;
          totalStars += st;
          if (st < minStars) minStars = st;
        }
        const mask = (minStars >= 3 ? 1 : 0) | (totalStars >= 25 ? 2 : 0);
        scratchBuf[STAT_INDEX.xenoSyncRate] = petSyncRateByMask[mask];
        if (mask !== 0 && petDeltaVecs[mask].idx.length > 0) {
          addVec(scratchBuf, petDeltaVecs[mask]);
        }
      }
    }

    // D. 当前 6 件已穿戴装备的专属收藏品与专属套装静态属性
    for (let i = 0; i < activeGearSetRules.length; i++) {
      applySetRule(scratchBuf, activeGearSetRules[i], collectibles);
    }
    for (let i = 0; i < activeGearColRules.length; i++) {
      const rule = activeGearColRules[i];
      const stars = collectibles[rule.colId]?.stars ?? 0;
      if (stars <= 0) continue;
      const capped = stars < rule.byStar.length ? stars : rule.byStar.length - 1;
      const vec = rule.byStar[capped];
      if (vec.idx.length > 0) {
        addVec(scratchBuf, vec, upgradedSet.has(rule.colId) ? CUSTOM_SET_UPGRADE_SCALE : 1);
      }
    }

    // E. 科技配件缓存项
    const techEntry = getTechEntry(collectibles, upgradedSet);
    if (techEntry.globalVec.idx.length > 0) {
      addVec(scratchBuf, techEntry.globalVec);
    }

    // F. 复用 workRt 视图并直接执行零分配 evaluateBufferExact
    const setFlags = evalSetSummaryFlags(collectibles, hasExplicit);
    workRt.techEvalBase = techEntry.techEvalBase;
    workRt.techEvalEvolved = techEntry.techEvalEvolved;
    workRt.setFlags = setFlags;
    workRt.collectibles = collectibles;
    workRt.upgradedCollectibles = upgradedSet;
    workRt.hasExplicitCollectibles = hasExplicit;
    workRt.ultimateInfiniteSourceStars =
      collectibles['Ultimate Infinite Source']?.stars ??
      baseContext.ultimateInfiniteSourceStars ??
      0;
    workRt.gravitySingularityStars =
      collectibles['Gravity Singularity']?.stars ?? baseContext.gravitySingularityStars ?? 0;
    workRt.reviveOffsetsWithSSBelt = setFlags.luckyCharm3 ? revSSTrue : revSSFalse;
    workRt.reviveOffsetsNoSSBelt = setFlags.luckyCharm3 ? revNoSSTrue : revNoSSFalse;

    return evaluateBufferExact(scratchBuf, slots, totalChaosStars, workRt, ws);
  };

  const bindFixedCollectibles = (
    collectibles: Record<string, CollectibleEntryConfig>,
  ): ((customSets: readonly CustomSetEntryLike[]) => number) => {
    const fixedBuf = createStatBuffer();
    fixedBuf.set(baseNonColBuf);

    let hasExplicit = false;
    for (let i = 0; i < ALL_COLLECTIBLE_IDS.length; i++) {
      if ((collectibles[ALL_COLLECTIBLE_IDS[i]]?.stars ?? 0) > 0) {
        hasExplicit = true;
        break;
      }
    }

    const dynamicVecs: Array<{ id: string; vec: CompiledStatVec }> = [];
    if (hasExplicit) {
      for (let i = 0; i < SELF_STAT_ITEMS.length; i++) {
        const item = SELF_STAT_ITEMS[i];
        const stars = collectibles[item.id]?.stars ?? 0;
        if (stars < item.minStar) continue;
        const vec = item.table[stars < item.maxIdx ? stars : item.maxIdx];
        if (vec.idx.length === 0) continue;
        if (item.isSupreme) {
          addVec(fixedBuf, vec, 1);
        } else {
          dynamicVecs.push({ id: item.id, vec });
        }
      }

      for (let i = 0; i < GLOBAL_SET_RULES.length; i++) {
        applySetRule(fixedBuf, GLOBAL_SET_RULES[i], collectibles);
      }
      if (hasActiveXenoPet) {
        let totalStars = 0;
        let minStars = 99;
        for (let i = 0; i < realizingDreamsMembers.length; i++) {
          const st = collectibles[realizingDreamsMembers[i]]?.stars ?? 0;
          totalStars += st;
          if (st < minStars) minStars = st;
        }
        const mask = (minStars >= 3 ? 1 : 0) | (totalStars >= 25 ? 2 : 0);
        fixedBuf[STAT_INDEX.xenoSyncRate] = petSyncRateByMask[mask];
        if (mask !== 0 && petDeltaVecs[mask].idx.length > 0) {
          addVec(fixedBuf, petDeltaVecs[mask]);
        }
      }
    }

    for (let i = 0; i < activeGearSetRules.length; i++) {
      applySetRule(fixedBuf, activeGearSetRules[i], collectibles);
    }
    for (let i = 0; i < activeGearColRules.length; i++) {
      const rule = activeGearColRules[i];
      const stars = collectibles[rule.colId]?.stars ?? 0;
      if (stars <= 0) continue;
      const capped = stars < rule.byStar.length ? stars : rule.byStar.length - 1;
      const vec = rule.byStar[capped];
      if (vec.idx.length === 0) continue;
      const def = COLLECTIBLE_DATABASE[rule.colId as CollectibleId];
      if (def && !def.canEnterCustomSet) {
        addVec(fixedBuf, vec, 1);
      } else {
        dynamicVecs.push({ id: rule.colId, vec });
      }
    }

    const setFlags = evalSetSummaryFlags(collectibles, hasExplicit);
    const ultStars =
      collectibles['Ultimate Infinite Source']?.stars ??
      baseContext.ultimateInfiniteSourceStars ??
      0;
    const gravStars =
      collectibles['Gravity Singularity']?.stars ?? baseContext.gravitySingularityStars ?? 0;
    const revSS = setFlags.luckyCharm3 ? revSSTrue : revSSFalse;
    const revNoSS = setFlags.luckyCharm3 ? revNoSSTrue : revNoSSFalse;
    const maskTechCache = new Map<number, CompiledTechSliceCacheEntry>();

    return (customSets: readonly CustomSetEntryLike[]): number => {
      scratchBuf.set(fixedBuf);
      upgradedSet.clear();
      let techMask = 0;

      for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
        const def = CUSTOM_SET_DEFINITIONS[i];
        const entry = customSets[i];
        if (!entry) continue;
        const cols = entry.collectibles ?? [];
        let filled = 0;
        let legendCount = 0;
        for (let j = 0; j < def.size && j < cols.length; j++) {
          const name = cols[j];
          if (name && name !== COLLECTIBLE_NONE) {
            filled++;
            if (LEGEND_COLLECTIBLE_SET.has(name)) legendCount++;
          }
        }
        const legSteps = CUSTOM_SET_LEGEND_STEP_TABLES[i];
        const epicSteps = CUSTOM_SET_EPIC_STEP_TABLES[i];
        for (let k = 1; k <= filled; k++) {
          const vec = k <= legendCount ? legSteps[k] : epicSteps[k];
          if (vec.idx.length > 0) addVec(scratchBuf, vec);
        }
        if (filled === def.size) {
          const lv = Math.max(0, Math.min(def.maxLevel, Math.floor(entry.level ?? 0)));
          if (lv > 0) {
            let upgradedLegendStars = 0;
            let upgradedEpicPlusStars = 0;
            for (let j = 0; j < lv && j < cols.length; j++) {
              const name = cols[j];
              if (name && name !== COLLECTIBLE_NONE) {
                upgradedSet.add(name);
                if (canUseTechBitMask) {
                  const bit = techBitById.get(name);
                  if (bit !== undefined) techMask |= bit;
                }
                const st = collectibles[name]?.stars ?? 0;
                upgradedEpicPlusStars += st;
                if (LEGEND_COLLECTIBLE_SET.has(name)) {
                  upgradedLegendStars += st;
                }
              }
            }
            const advList = CUSTOM_SET_ADV_MILESTONE_TABLES[i];
            for (let m = 0; m < lv && m < advList.length; m++) {
              const ms = advList[m];
              const vec =
                upgradedLegendStars >= ms.req
                  ? ms.legendVec
                  : upgradedEpicPlusStars >= ms.req
                    ? ms.epicVec
                    : ms.slotVec;
              if (vec.idx.length > 0) addVec(scratchBuf, vec);
            }
          }
        }
      }

      for (let i = 0; i < dynamicVecs.length; i++) {
        const item = dynamicVecs[i];
        addVec(
          scratchBuf,
          item.vec,
          upgradedSet.has(item.id) ? CUSTOM_SET_UPGRADE_SCALE : 1,
        );
      }

      let techEntry: CompiledTechSliceCacheEntry;
      if (techLinkedColIds.length === 0) {
        techEntry = emptyTechEntry;
      } else if (canUseTechBitMask) {
        const hit = maskTechCache.get(techMask);
        if (hit) {
          techEntry = hit;
        } else {
          techEntry = getTechEntry(collectibles, upgradedSet);
          maskTechCache.set(techMask, techEntry);
        }
      } else {
        techEntry = getTechEntry(collectibles, upgradedSet);
      }
      if (techEntry.globalVec.idx.length > 0) {
        addVec(scratchBuf, techEntry.globalVec);
      }

      workRt.techEvalBase = techEntry.techEvalBase;
      workRt.techEvalEvolved = techEntry.techEvalEvolved;
      workRt.setFlags = setFlags;
      workRt.collectibles = collectibles;
      workRt.upgradedCollectibles = upgradedSet;
      workRt.hasExplicitCollectibles = hasExplicit;
      workRt.ultimateInfiniteSourceStars = ultStars;
      workRt.gravitySingularityStars = gravStars;
      workRt.reviveOffsetsWithSSBelt = revSS;
      workRt.reviveOffsetsNoSSBelt = revNoSS;

      return evaluateBufferExact(scratchBuf, slots, totalChaosStars, workRt, ws);
    };
  };

  return { evaluate, bindFixedCollectibles };
}

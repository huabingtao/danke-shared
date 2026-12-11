/**
 * 《弹壳特攻队》异世宠物（Xeno Pets）1:1 数值聚合引擎
 * 完整复刻 sio-tools.exp0.dev 0kp18wh5w3yhp.js (pets & petSkills & xenoPetAwakening)
 */

import {
  MAX_XENO_PET_STARS,
  XENO_ASSIST_SLOT_COUNT,
  XENO_PET_AWAKENING_ROWS,
  XENO_PET_CORE_COST_CUMULATED,
  XENO_PET_CRYSTAL_COST_CUMULATED,
  XENO_PET_DATABASE,
  XENO_PET_IDS,
  XENO_SKILLS_PER_SLOT,
  XENO_SKILL_META,
  XENO_STAR_SYNC_RATE,
  XENO_SUPPORT_SLOTS_CORES,
  getXenoSkillValue,
  isXenoPetId,
  isXenoSkillId,
  type PartialPetStats,
  type XenoPetId,
  type XenoSkillId,
} from '../constants/pet-database';
import type { StatKey } from '../constants/stat-keys';
import type { StatTracer } from './stat-tracer';
import type { HeroEntryConfig } from '../types/account-profile';

export type XenoSkillTuple = [
  XenoSkillId | null,
  XenoSkillId | null,
  XenoSkillId | null,
  XenoSkillId | null,
];

export interface XenoPetSlotConfig {
  petId: XenoPetId | null;
  skills: XenoSkillTuple;
}

export interface XenoPetsConfigState {
  /** 出战异宠槽（左侧主槽） */
  active: XenoPetSlotConfig;
  /** 6 个助战异宠槽（右侧 3x2 槽） */
  assists: [
    XenoPetSlotConfig,
    XenoPetSlotConfig,
    XenoPetSlotConfig,
    XenoPetSlotConfig,
    XenoPetSlotConfig,
    XenoPetSlotConfig,
  ];
  /** 每种异宠的星级（0..10：0星 / 金1~5 / 红1~5） */
  stars: Record<XenoPetId, number>;
  /** 手动覆盖的异宠同步率（%），null 时自动使用最低值；若低于自动最低值则强制取最低值 */
  syncRateOverride: number | null;
}

export interface XenoPetResourceSummary {
  cores: number;
  crystals: number;
  unlockedAssistSlots: number;
  nextUnlockAt: number | null;
}

export interface XenoPetSkillPanelSummary {
  autoMinSyncRate: number;
  effectiveSyncRate: number;
  xenoResChance: number;
  xenoResDamage: number;
  shieldDamage: number;
  poisoned: number;
  weakened: number;
  chilled: number;
  atkPercent: number;
}

export function createEmptySkillTuple(): XenoSkillTuple {
  return [null, null, null, null];
}

export function createDefaultXenoPetsState(): XenoPetsConfigState {
  const stars = {} as Record<XenoPetId, number>;
  for (const id of XENO_PET_IDS) stars[id] = 0;
  return {
    active: { petId: null, skills: createEmptySkillTuple() },
    assists: [
      { petId: null, skills: createEmptySkillTuple() },
      { petId: null, skills: createEmptySkillTuple() },
      { petId: null, skills: createEmptySkillTuple() },
      { petId: null, skills: createEmptySkillTuple() },
      { petId: null, skills: createEmptySkillTuple() },
      { petId: null, skills: createEmptySkillTuple() },
    ],
    stars,
    syncRateOverride: null,
  };
}

function sanitizeSlot(raw: unknown): XenoPetSlotConfig {
  if (!raw || typeof raw !== 'object') {
    return { petId: null, skills: createEmptySkillTuple() };
  }
  const obj = raw as { petId?: unknown; skills?: unknown };
  const petId = isXenoPetId(obj.petId) ? obj.petId : null;
  const rawSkills = Array.isArray(obj.skills) ? obj.skills : [];
  const skills: XenoSkillTuple = [
    isXenoSkillId(rawSkills[0]) ? rawSkills[0] : null,
    isXenoSkillId(rawSkills[1]) ? rawSkills[1] : null,
    isXenoSkillId(rawSkills[2]) ? rawSkills[2] : null,
    isXenoSkillId(rawSkills[3]) ? rawSkills[3] : null,
  ];
  return { petId, skills };
}

export function sanitizeXenoPetsState(raw: unknown): XenoPetsConfigState {
  const fallback = createDefaultXenoPetsState();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<XenoPetsConfigState>;

  const stars = { ...fallback.stars };
  if (obj.stars && typeof obj.stars === 'object') {
    for (const id of XENO_PET_IDS) {
      const v = (obj.stars as Record<string, unknown>)[id];
      if (typeof v === 'number' && Number.isFinite(v)) {
        stars[id] = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(v)));
      }
    }
  }

  const active = sanitizeSlot(obj.active);
  const rawAssists = Array.isArray(obj.assists) ? obj.assists : [];
  const assists = Array.from({ length: XENO_ASSIST_SLOT_COUNT }, (_, idx) =>
    sanitizeSlot(rawAssists[idx]),
  ) as XenoPetsConfigState['assists'];

  const syncRateOverride =
    typeof obj.syncRateOverride === 'number' && Number.isFinite(obj.syncRateOverride)
      ? Math.max(0, Math.min(999, Math.round(obj.syncRateOverride)))
      : null;

  return { active, assists, stars, syncRateOverride };
}

export function calcXenoPetResourceSummary(
  stars: Record<XenoPetId, number>,
): XenoPetResourceSummary {
  let cores = 0;
  let crystals = 0;
  for (const id of XENO_PET_IDS) {
    const s = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(stars[id] ?? 0)));
    cores += XENO_PET_CORE_COST_CUMULATED[s] ?? 0;
    crystals += XENO_PET_CRYSTAL_COST_CUMULATED[s] ?? 0;
  }
  const unlockedAssistSlots = XENO_SUPPORT_SLOTS_CORES.filter((req) => req <= cores).length;
  const nextUnlockAt = XENO_SUPPORT_SLOTS_CORES[unlockedAssistSlots] ?? null;
  return { cores, crystals, unlockedAssistSlots, nextUnlockAt };
}

function addStats(
  out: PartialPetStats,
  patch: PartialPetStats | undefined,
  tracer?: StatTracer,
  leaf?: string,
): void {
  if (!patch) return;
  for (const [k, v] of Object.entries(patch)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v === 0) continue;
    const key = k as StatKey;
    out[key] = (out[key] ?? 0) + v;
    if (tracer) tracer.add(key, v, leaf);
  }
}

function addThresholdStats(
  out: PartialPetStats,
  table: Partial<Record<number, PartialPetStats>> | undefined,
  starVal: number,
  tracer?: StatTracer,
  useReqAsLeaf = false,
): void {
  if (!table) return;
  for (const [k, patch] of Object.entries(table)) {
    const req = Number(k);
    if (Number.isFinite(req) && req <= starVal) {
      addStats(out, patch, tracer, useReqAsLeaf ? String(req) : undefined);
    }
  }
}

export function calcElainePetAwakeningCap(
  mainHero: string | undefined,
  heroes: Record<string, HeroEntryConfig> | undefined,
  teamwork: readonly string[] | undefined,
): number {
  if (mainHero !== 'Elaine' && !teamwork?.includes('Elaine')) return 0;
  const s = heroes?.Elaine?.stars ?? 0;
  if (s >= 14) return 10;
  if (s >= 12) return 8;
  if (s >= 10) return 6;
  if (s >= 8) return 4;
  return s >= 7 ? 2 : 0;
}

export function calcXenoPetAwakeningBonuses(
  stars: Record<XenoPetId, number>,
  tracer?: StatTracer,
): PartialPetStats {
  const out: PartialPetStats = {};
  for (const row of XENO_PET_AWAKENING_ROWS) {
    let count = 0;
    for (const id of XENO_PET_IDS) {
      if ((stars[id] ?? 0) >= row.starThreshold) count++;
    }
    // 1:1 对齐 SIO buildIndexes: xenoPetAwakening.values 为单只增量，生效值为 1..count 的前缀累加
    const capped = Math.min(count, row.values.length - 1);
    let val = 0;
    for (let k = 1; k <= capped; k++) {
      val += row.values[k] ?? 0;
    }
    if (val !== 0) {
      out[row.stat] = (out[row.stat] ?? 0) + val;
      if (tracer) tracer.add(row.stat, val);
    }
  }
  return out;
}

/**
 * 1:1 复刻 SIO `087cdw6aetjit.js` / `363916`:
 * 同步率仅与当前出战异宠的星级好感度上限联动（非出战异宠升星不改变同步率）。
 */
export function calcActiveStarSync(
  stars: Record<XenoPetId, number>,
  activePetId: XenoPetId | null | undefined,
): number {
  if (!activePetId) return 0;
  const s = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(stars[activePetId] ?? 0)));
  return XENO_STAR_SYNC_RATE[s] ?? 0;
}

/**
 * @deprecated 仅保留兼容导出；SIO 实际仅按出战宠自身星级差分同步率，请改用 `calcActiveStarSync`。
 */
export function calcXenoStarSyncTotal(stars: Record<XenoPetId, number>): number {
  let total = 0;
  for (const id of XENO_PET_IDS) {
    const s = Math.max(0, Math.min(MAX_XENO_PET_STARS, Math.floor(stars[id] ?? 0)));
    if (s > 0) {
      total += XENO_STAR_SYNC_RATE[s] ?? 0;
    }
  }
  return total;
}

function calcXenoPetSlotSkillsRaw(pets: XenoPetsConfigState): {
  xenoResChance: number;
  xenoResDamage: number;
  shieldDamage: number;
  poisoned: number;
  weakened: number;
  chilled: number;
  atkPercent: number;
} {
  const resSummary = calcXenoPetResourceSummary(pets.stars);

  let xenoResChance = 10;
  let xenoResDamage = 10;
  let shieldDamage = 0;
  let poisoned = 0;
  let weakened = 0;
  let chilled = 0;
  let atkPercent = 0;

  const activeSlots: XenoPetSlotConfig[] = [
    pets.active,
    ...pets.assists.slice(0, resSummary.unlockedAssistSlots),
  ];

  for (const slot of activeSlots) {
    if (!slot.petId) continue;
    const petStars = pets.stars[slot.petId] ?? 0;
    for (let i = 0; i < XENO_SKILLS_PER_SLOT; i++) {
      const sk = slot.skills[i];
      if (!sk) continue;
      const val = getXenoSkillValue(sk, petStars);
      if (sk === 'xenoResChance') xenoResChance += val;
      else if (sk === 'xenoResDamage') xenoResDamage += val;
      else if (sk === 'shieldDamage') shieldDamage += val;
      else if (sk === 'poisoned') poisoned += val;
      else if (sk === 'weakened') weakened += val;
      else if (sk === 'chilled') chilled += val;
      else if (sk === 'atkPercent') atkPercent += val;
    }
  }

  return {
    xenoResChance: Math.min(100, xenoResChance),
    xenoResDamage,
    shieldDamage,
    poisoned,
    weakened,
    chilled,
    atkPercent,
  };
}

/**
 * 汇总界面展示用的 8 项技能/面板数值（1:1 对齐 SIO 宠物技能面板）：
 * 异宠同步率（含最低值限制）、共鸣增幅、共鸣伤害（含觉醒之力 + 特工共鸣伤害）、护盾/中毒/虚弱/冰缓增伤（含觉醒之力）、攻击加成
 */
export function calcXenoPetSkillPanelSummary(
  pets: XenoPetsConfigState,
  externalSyncRate = 0,
  heroXenoResDamage = 0,
): XenoPetSkillPanelSummary {
  const slotSkills = calcXenoPetSlotSkillsRaw(pets);
  const awakening = calcXenoPetAwakeningBonuses(pets.stars);

  // 自动计算最低异宠同步率 = 基础 100% + 全员9星觉醒同步率 + 外部(特工/收藏品)同步率
  const autoMinSyncRate = Math.round(
    100 + (awakening.xenoSyncRate ?? 0) + Math.max(0, externalSyncRate),
  );
  const effectiveSyncRate = Math.max(
    autoMinSyncRate,
    pets.syncRateOverride !== null ? pets.syncRateOverride : autoMinSyncRate,
  );

  return {
    autoMinSyncRate,
    effectiveSyncRate,
    xenoResChance: slotSkills.xenoResChance,
    xenoResDamage:
      slotSkills.xenoResDamage +
      (awakening.xenoResDamage ?? 0) +
      Math.max(0, heroXenoResDamage),
    shieldDamage: slotSkills.shieldDamage + (awakening.shieldDamage ?? 0),
    poisoned: slotSkills.poisoned + (awakening.poisoned ?? 0),
    weakened: slotSkills.weakened + (awakening.weakened ?? 0),
    chilled: slotSkills.chilled + (awakening.chilled ?? 0),
    atkPercent: slotSkills.atkPercent + (awakening.atkPercent ?? 0),
  };
}

export interface AggregateXenoPetsOptions {
  heroXenoResDamage?: number;
  externalSyncRate?: number;
  collectibleXenoResDuration?: number;
  mainHero?: string;
  heroes?: Record<string, HeroEntryConfig>;
  teamwork?: readonly string[];
}

/**
 * 1:1 聚合异世宠物系统对伤害计算器的全部 StatKey 贡献
 */
export function aggregateXenoPetStats(
  pets: XenoPetsConfigState | undefined,
  options: AggregateXenoPetsOptions = {},
  tracer?: StatTracer,
): PartialPetStats {
  if (!pets) return {};

  const out: PartialPetStats = {};
  if (tracer) tracer.enter('xenoPets');

  // 2. 全员 7 只异宠 10 星全局光环（即使未选出战宠，已升星异宠的全局光环与觉醒矩阵仍生效）
  for (const id of XENO_PET_IDS) {
    if (tracer) tracer.enter('global10', { petId: id });
    addThresholdStats(out, XENO_PET_DATABASE[id].globalStars, pets.stars[id] ?? 0, tracer);
    if (tracer) tracer.leave();
  }

  // 3. 全员 10 行觉醒星级联动矩阵
  if (tracer) tracer.enter('awakening');
  const awakening = calcXenoPetAwakeningBonuses(pets.stars, tracer);
  addStats(out, awakening);
  if (tracer) tracer.leave();

  const activeId = pets.active.petId;
  const activeDef = activeId ? XENO_PET_DATABASE[activeId] : undefined;
  if (!activeId || !activeDef) {
    if (tracer) tracer.leave();
    return out;
  }

  const activeStars = pets.stars[activeId] ?? 0;

  // 1. 出战异宠自身星级词条
  if (tracer) tracer.enter('activeStar', { petId: activeId, stars: activeStars });
  addThresholdStats(out, activeDef.stars, activeStars, tracer, true);
  if (tracer) tracer.leave();

  // 4. 伊莲娜专属助战位 1 星级词条联动
  const elaineCap = calcElainePetAwakeningCap(options.mainHero, options.heroes, options.teamwork);
  const assist0Pet = elaineCap > 0 ? pets.assists[0]?.petId : null;
  if (assist0Pet && assist0Pet !== activeId) {
    const assistStars = Math.min(pets.stars[assist0Pet] ?? 0, elaineCap);
    if (tracer) tracer.enter('elaineAssistStar', { petId: assist0Pet, stars: assistStars });
    addThresholdStats(out, XENO_PET_DATABASE[assist0Pet].stars, assistStars, tracer, true);
    if (tracer) tracer.leave();
  }

  // 5. 出战 + 已解锁助战槽位的 4 技能动态汇总（仅累加纯技能格数值，避免与第 3 步觉醒之力重复计算）
  const slotSkills = calcXenoPetSlotSkillsRaw(pets);
  const panel = calcXenoPetSkillPanelSummary(pets, options.externalSyncRate ?? 0);
  out.xenoSyncRate = panel.effectiveSyncRate;
  out.xenoResChance = (out.xenoResChance ?? 0) + slotSkills.xenoResChance;
  out.xenoResDamage = (out.xenoResDamage ?? 0) + slotSkills.xenoResDamage;
  out.shieldDamage = (out.shieldDamage ?? 0) + slotSkills.shieldDamage;
  out.poisoned = (out.poisoned ?? 0) + slotSkills.poisoned;
  out.weakened = (out.weakened ?? 0) + slotSkills.weakened;
  out.chilled = (out.chilled ?? 0) + slotSkills.chilled;
  out.atkPercent = (out.atkPercent ?? 0) + slotSkills.atkPercent;

  if (tracer) {
    tracer.set('xenoSyncRate', panel.effectiveSyncRate, 'syncRate', undefined, 'current');
    tracer.enter('panelBase', { petId: activeId });
    tracer.add('xenoResChance', 10);
    tracer.add('xenoResDamage', 10);
    tracer.leave();

    let rawPanelChance = 10;
    const activeSkills = pets.active?.skills ?? [];
    for (let i = 0; i < activeSkills.length; i++) {
      const sk = activeSkills[i];
      if (!sk) continue;
      const val = getXenoSkillValue(sk, activeStars);
      if (val > 0) {
        if (sk === 'xenoResChance') rawPanelChance += val;
        tracer.enter('activeSkill', { petId: activeId, skill: sk });
        tracer.add(sk, val);
        tracer.leave();
      }
    }
    const resSummary = calcXenoPetResourceSummary(pets.stars);
    const assistSlots = pets.assists.slice(0, resSummary.unlockedAssistSlots);
    for (let sIdx = 0; sIdx < assistSlots.length; sIdx++) {
      const slot = assistSlots[sIdx];
      if (!slot?.petId || !isXenoPetId(slot.petId)) continue;
      const aStars = Math.min(MAX_XENO_PET_STARS, Math.max(0, Math.floor(pets.stars[slot.petId] ?? 0)));
      for (const sk of slot.skills ?? []) {
        if (!sk) continue;
        const val = getXenoSkillValue(sk, aStars);
        if (val > 0) {
          if (sk === 'xenoResChance') rawPanelChance += val;
          tracer.enter('assistSkill', { petId: slot.petId, slotIdx: sIdx, skill: sk });
          tracer.add(sk, val);
          tracer.leave();
        }
      }
    }
    if (rawPanelChance > 100) {
      tracer.enter('panelClamp', { petId: activeId });
      tracer.clamp('xenoResChance', rawPanelChance, 100, 'panelChanceCap');
      tracer.leave();
    }
  }

  // 6. 衍生核心乘区：xenoResMultiplier & xenoDamage & elainePetDamage
  const clampedChance = Math.max(0, Math.min(100, out.xenoResChance ?? 0));
  const totalResDmg = Math.max(0, (out.xenoResDamage ?? 0) + (options.heroXenoResDamage ?? 0));
  const resDur = 4 + Math.max(0, (out.xenoResDuration ?? 0) + (options.collectibleXenoResDuration ?? 0));
  out.xenoResMultiplier = (clampedChance * totalResDmg * resDur) / 500;

  const dmgCoeff = activeDef.damage[activeStars] ?? 0;
  const xenoSkillDmg = out.xenoSkillDamage ?? 0;
  out.xenoDamage =
    dmgCoeff *
    activeDef.baseDamage *
    (panel.effectiveSyncRate / 100) *
    (1 + xenoSkillDmg / 100);

  if (assist0Pet && assist0Pet !== activeId) {
    const aDef = XENO_PET_DATABASE[assist0Pet];
    const aStars = Math.min(pets.stars[assist0Pet] ?? 0, elaineCap);
    out.elainePetDamage = (aDef.damage[aStars] ?? 0) * aDef.baseDamage;
  }

  if (tracer) {
    tracer.enter('derived', { petId: activeId });
    tracer.add('xenoResMultiplier', out.xenoResMultiplier);
    tracer.add('xenoDamage', out.xenoDamage);
    if (out.elainePetDamage) tracer.add('elainePetDamage', out.elainePetDamage);
    tracer.leave();
    tracer.leave();
  }

  return out;
}

export { XENO_SKILL_META };

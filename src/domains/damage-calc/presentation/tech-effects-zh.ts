/**
 * 《弹壳特攻队》科技配件谐振与过载中文效果列表生成器
 * 严格直接由 DATABASE_TECHS_RAW 与 RESONANCE_STATS 动态派生，保证 UI 展示与计算内核 100% 一致。
 */

import type { StatMap } from '../constants/gear-whitelist';
import { PASSIVE_POOL_SIZE } from '../constants/sio-database';
import type { StatKey } from '../constants/stat-keys';
import {
  RESONANCE_OVERLOAD_CHIPS_CUMULATED,
  RESONANCE_OVERLOAD_ENERGY,
  RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED,
  SKILL_SENSITIVE_STATS,
  TECH_PART_META,
  getTechModeRawEntry,
  type TechMainRarity,
  type TechModeId,
  type TechPartId,
} from '../constants/tech-database';
import {
  RESONANCE_STATS,
  type ResonanceDpsGetter,
} from '../constants/tech-resonance-stats';

export interface TechEffectRow {
  /** 谐振能量门槛（仅谐振列表行有值） */
  req?: number;
  /** 过载等级 1..18（仅过载列表行有值） */
  lv?: number;
  /** 达到该过载等级所需的累计芯片数 */
  chips?: number;
  /** 达到该过载等级所需的累计额外红0配件数 */
  extraLegends?: number;
  /** 达到该过载等级所需的谐振能量门槛 */
  reqEnergy?: number;
  /** 展示用中文效果描述 */
  text: string;
  /** 该档位是否带来技能直伤倍率提升 */
  hasDpsUp?: boolean;
  /** 该档位是否包含仅在对应主动技能启用时生效的词条 */
  skillOnly?: boolean;
}

export interface TechRarityEffectRow {
  rarity: TechMainRarity;
  labelZh: string;
  text: string;
  skillOnly?: boolean;
}

const STAT_LABEL_ZH_MAP: Partial<Record<StatKey, string>> = {
  critRate: '暴击率',
  critDamage: '暴击伤害',
  skillDamage: '技能伤害',
  shieldDamage: '护盾增伤',
  vulnerability: '易伤',
  weakened: '虚弱增伤',
  weakenedUptime: '虚弱施加时间',
  chilled: '冰缓增伤',
  chilledUptime: '冰缓施加时间',
  poisoned: '中毒增伤',
  poisonedUptime: '中毒施加时间',
  laceration: '裂伤',
  lacerationUptime: '裂伤施加时间',
  damageBoss: '首领伤害',
};

const UPTIME_KEYS = new Set<StatKey>([
  'chilledUptime',
  'weakenedUptime',
  'poisonedUptime',
  'lacerationUptime',
  'divineFireUptime',
]);

function formatStatEntries(
  stats: StatMap | undefined,
  options: { forceSkillOnly?: boolean; markSensitive?: boolean } = {}
): { parts: string[]; hasSkillOnly: boolean } {
  const parts: string[] = [];
  let hasSkillOnly = false;
  if (!stats) return { parts, hasSkillOnly };

  for (const [rawKey, rawVal] of Object.entries(stats)) {
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal === 0) continue;
    const key = rawKey as StatKey;
    const label = STAT_LABEL_ZH_MAP[key] ?? key;
    const pctVal = UPTIME_KEYS.has(key)
      ? Number((rawVal * 100).toFixed(2))
      : Number(rawVal.toFixed(2));
    const isSensitive = options.forceSkillOnly || (options.markSensitive && SKILL_SENSITIVE_STATS.has(key));
    if (isSensitive) hasSkillOnly = true;
    const suffix = isSensitive ? '(技能)' : '';
    parts.push(`${label} +${pctVal}%${suffix}`);
  }

  return { parts, hasSkillOnly };
}

function evalResonanceStepValue(
  step: number | ResonanceDpsGetter | undefined,
  probePools: Float64Array
): number | undefined {
  if (step === undefined) return undefined;
  if (typeof step === 'number') return step;
  probePools.fill(1);
  return step(probePools, 0, 1, 1, 1, 1, 1);
}

/**
 * 获取指定配件与形态的红/彩品质词条中文描述（不含累计，分档展示）
 */
export function getTechRarityEffectRows(
  techId: TechPartId,
  mode: TechModeId
): TechRarityEffectRow[] {
  const raw = getTechModeRawEntry(techId, mode);
  if (!raw) return [];

  const rows: TechRarityEffectRow[] = [];
  const defs: Array<{ rarity: TechMainRarity; labelZh: string }> = [
    { rarity: 'Legend', labelZh: '传奇(红)' },
    { rarity: 'Eternal', labelZh: '永恒(彩)' },
  ];

  for (const { rarity, labelZh } of defs) {
    const globalRes = formatStatEntries(raw.rarity[rarity]);
    const deployedRes = formatStatEntries(raw.deployedRarity[rarity], { forceSkillOnly: true });
    const combined = [...globalRes.parts, ...deployedRes.parts];
    if (combined.length === 0) continue;
    rows.push({
      rarity,
      labelZh,
      text: combined.join('，'),
      skillOnly: globalRes.hasSkillOnly || deployedRes.hasSkillOnly,
    });
  }

  return rows;
}

/**
 * 根据 DATABASE_TECHS_RAW 与 RESONANCE_STATS 动态生成指定形态的谐振能量档位中文效果列表
 */
export function getTechResonanceEffectRows(
  techId: TechPartId,
  mode: TechModeId
): TechEffectRow[] {
  const raw = getTechModeRawEntry(techId, mode);
  const resStats = RESONANCE_STATS[mode];
  const dpsMap = resStats?.resonance ?? {};

  const probePools = new Float64Array(PASSIVE_POOL_SIZE).fill(1);
  const dpsKeys = Object.keys(dpsMap)
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  const dpsDeltaByReq = new Map<number, 'up' | 'changed'>();
  let prevDpsVal = dpsKeys.length > 0 && dpsKeys[0] === 0
    ? evalResonanceStepValue(dpsMap[0], probePools)
    : undefined;

  for (const req of dpsKeys) {
    if (req <= 0) continue;
    const curr = evalResonanceStepValue(dpsMap[req], probePools);
    if (curr !== undefined) {
      if (prevDpsVal === undefined || curr > prevDpsVal + 1e-9) {
        dpsDeltaByReq.set(req, 'up');
      } else if (curr < prevDpsVal - 1e-9) {
        dpsDeltaByReq.set(req, 'changed');
      }
      prevDpsVal = curr;
    }
  }

  const allReqs = new Set<number>();
  if (raw?.resonance) {
    for (const k of Object.keys(raw.resonance)) {
      const n = Number(k);
      if (n > 0) allReqs.add(n);
    }
  }
  if (raw?.deployedResonance) {
    for (const k of Object.keys(raw.deployedResonance)) {
      const n = Number(k);
      if (n > 0) allReqs.add(n);
    }
  }
  for (const req of dpsDeltaByReq.keys()) {
    allReqs.add(req);
  }

  const sortedReqs = Array.from(allReqs).sort((a, b) => a - b);
  const rows: TechEffectRow[] = [];

  for (const req of sortedReqs) {
    const globalRes = formatStatEntries(raw?.resonance?.[req]);
    const deployedRes = formatStatEntries(raw?.deployedResonance?.[req], { forceSkillOnly: true });
    const dpsDelta = dpsDeltaByReq.get(req);
    const parts = [...globalRes.parts, ...deployedRes.parts];
    if (dpsDelta === 'up') {
      parts.push('伤害 ↑');
    } else if (dpsDelta === 'changed') {
      parts.push('伤害系数调整');
    }
    if (parts.length === 0) continue;

    rows.push({
      req,
      text: parts.join('，'),
      hasDpsUp: dpsDelta === 'up',
      skillOnly: globalRes.hasSkillOnly || deployedRes.hasSkillOnly,
    });
  }

  return rows;
}

/**
 * 根据 DATABASE_TECHS_RAW 与 RESONANCE_STATS 动态生成指定双生形态的 Lv 1..18 过载中文效果列表
 */
export function getTechOverloadEffectRows(
  techId: TechPartId,
  mode: TechModeId
): TechEffectRow[] {
  const meta = TECH_PART_META[techId];
  if (!meta?.isTwinborn) return [];

  const raw = getTechModeRawEntry(techId, mode);
  const resOverload = RESONANCE_STATS[mode]?.overload;
  const rows: TechEffectRow[] = [];

  for (let lv = 1; lv <= 18; lv++) {
    const statRes = formatStatEntries(raw?.overload?.[lv], { markSensitive: true });
    const dpsOffset = resOverload?.[lv];
    const hasDpsUp = Boolean(
      dpsOffset &&
        Object.values(dpsOffset).some((v) => typeof v === 'number' && Number.isFinite(v) && v !== 0)
    );
    const parts = [...statRes.parts];
    if (hasDpsUp) {
      parts.push('伤害 ↑');
    }

    rows.push({
      lv,
      chips: RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv] ?? 0,
      extraLegends: RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv] ?? 0,
      reqEnergy: RESONANCE_OVERLOAD_ENERGY[lv],
      text: parts.length > 0 ? parts.join('，') : '无额外词条',
      hasDpsUp,
      skillOnly: statRes.hasSkillOnly,
    });
  }

  return rows;
}

export type TurfStatKey = 'atkEquipPercent' | 'atkHeroPercent' | 'lme1Damage' | 'lme2Damage';

export const TURF_STAT_KEYS: readonly TurfStatKey[] = [
  'atkEquipPercent',
  'atkHeroPercent',
  'lme1Damage',
  'lme2Damage',
] as const;

export const TURF_TIERS: Record<TurfStatKey, readonly (readonly number[])[]> = {
  atkEquipPercent: [
    [0, 3, 6, 9, 12, 15],
    [0, 4, 8, 12, 16, 20, 24],
  ],
  atkHeroPercent: [
    [0, 2, 4, 6, 8],
    [0, 4, 8, 12, 16, 20, 24],
  ],
  lme1Damage: [
    [0, 5, 10, 15, 20],
    [0, 10, 20, 30, 40, 50],
    [0, 15, 30, 45, 60, 75, 90],
    [0, 15, 30, 45, 60, 75, 90],
  ],
  lme2Damage: [
    [0, 5, 10, 15, 20],
    [0, 10, 20, 30, 40, 50],
    [0, 15, 30, 45, 60, 75, 90],
    [0, 15, 30, 45, 60, 75, 90],
  ],
} as const;

export const TURF_SLOT_LABELS: Record<TurfStatKey, string> = {
  atkEquipPercent: '装备攻击',
  atkHeroPercent: '特工攻击',
  lme1Damage: '一阶段首领增伤',
  lme2Damage: '远征对战增伤',
};

export const TURF_ROMAN_NUMERALS = ['I', 'II', 'III', 'IV'] as const;

export const CLAN_LEVEL_MIN = 0;
export const CLAN_LEVEL_MAX = 18;

export function clanLevelAtkHeroPercent(level: number): number {
  const lv = Math.max(CLAN_LEVEL_MIN, Math.min(CLAN_LEVEL_MAX, Math.floor(level)));
  return lv >= 2 ? ((lv >> 1) << 1) + 2 : 0;
}

export interface EvoTreeNodeDef {
  id: 'Expose Weakness' | 'Viva la Materia' | 'Watchmaker' | 'Overreaction';
  name: string;
  stats: Partial<Record<'critRate' | 'skillDamage' | 'atkEquipPercent', number>>;
  cooldownNote?: string;
}

export const EVO_TREE_NODES: Record<string, EvoTreeNodeDef> = {
  'Expose Weakness': {
    id: 'Expose Weakness',
    name: '弱点识破',
    stats: { critRate: 8 },
  },
  'Viva la Materia': {
    id: 'Viva la Materia',
    name: '材料革命',
    stats: { skillDamage: 5 },
  },
  Watchmaker: {
    id: 'Watchmaker',
    name: '钟表匠',
    stats: { atkEquipPercent: 5 },
  },
  Overreaction: {
    id: 'Overreaction',
    name: '超常反应',
    stats: {},
    cooldownNote: '冷却×0.95',
  },
};

export const EVO_TREE_FULL: Record<string, number> = {
  'Expose Weakness': 1,
  'Viva la Materia': 1,
  Watchmaker: 1,
  Overreaction: 1,
};

export interface GuildConfigState {
  /** 公会等级 (0 ~ 18) */
  clanLevel: number;
  /** 公会领地（月矿领地）各格子百分比数值 */
  turf: Record<TurfStatKey, number[]>;
}

export function createFullGuildConfig(): GuildConfigState {
  return {
    clanLevel: CLAN_LEVEL_MAX,
    turf: {
      atkEquipPercent: TURF_TIERS.atkEquipPercent.map((tiers) => tiers[tiers.length - 1] ?? 0),
      atkHeroPercent: TURF_TIERS.atkHeroPercent.map((tiers) => tiers[tiers.length - 1] ?? 0),
      lme1Damage: TURF_TIERS.lme1Damage.map((tiers) => tiers[tiers.length - 1] ?? 0),
      lme2Damage: TURF_TIERS.lme2Damage.map((tiers) => tiers[tiers.length - 1] ?? 0),
    },
  };
}

export function createEmptyGuildConfig(): GuildConfigState {
  return {
    clanLevel: 0,
    turf: {
      atkEquipPercent: TURF_TIERS.atkEquipPercent.map(() => 0),
      atkHeroPercent: TURF_TIERS.atkHeroPercent.map(() => 0),
      lme1Damage: TURF_TIERS.lme1Damage.map(() => 0),
      lme2Damage: TURF_TIERS.lme2Damage.map(() => 0),
    },
  };
}

function snapToNearestTier(val: unknown, tiers: readonly number[], fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  let best = tiers[0] ?? 0;
  let bestDist = Math.abs(val - best);
  for (let i = 1; i < tiers.length; i++) {
    const t = tiers[i]!;
    const dist = Math.abs(val - t);
    if (dist < bestDist) {
      bestDist = dist;
      best = t;
    }
  }
  return best;
}

export function sanitizeGuildConfig(raw: unknown): GuildConfigState {
  const full = createFullGuildConfig();
  if (!raw || typeof raw !== 'object') return full;
  const obj = raw as Partial<GuildConfigState>;

  const clanLevel =
    typeof obj.clanLevel === 'number' && Number.isFinite(obj.clanLevel)
      ? Math.max(CLAN_LEVEL_MIN, Math.min(CLAN_LEVEL_MAX, Math.floor(obj.clanLevel)))
      : full.clanLevel;

  const rawTurf =
    obj.turf && typeof obj.turf === 'object' ? (obj.turf as Record<string, unknown>) : undefined;

  const sanitizeSlots = (key: TurfStatKey): number[] => {
    const tiersList = TURF_TIERS[key];
    const arr = Array.isArray(rawTurf?.[key]) ? (rawTurf![key] as unknown[]) : null;
    return tiersList.map((tiers, idx) => {
      const def = tiers[tiers.length - 1] ?? 0;
      if (!arr || idx >= arr.length) return def;
      return snapToNearestTier(arr[idx], tiers, def);
    });
  };

  return {
    clanLevel,
    turf: {
      atkEquipPercent: sanitizeSlots('atkEquipPercent'),
      atkHeroPercent: sanitizeSlots('atkHeroPercent'),
      lme1Damage: sanitizeSlots('lme1Damage'),
      lme2Damage: sanitizeSlots('lme2Damage'),
    },
  };
}

export function sumTurfStats(
  turf: Partial<Record<TurfStatKey, readonly number[]>> | undefined,
): Record<TurfStatKey, number> {
  const sumArr = (arr: readonly number[] | undefined) =>
    Array.isArray(arr) ? arr.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0) : 0;
  return {
    atkEquipPercent: sumArr(turf?.atkEquipPercent),
    atkHeroPercent: sumArr(turf?.atkHeroPercent),
    lme1Damage: sumArr(turf?.lme1Damage),
    lme2Damage: sumArr(turf?.lme2Damage),
  };
}

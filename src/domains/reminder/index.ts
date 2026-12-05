export type LastDayMode = 'NONE' | 'REDEEM_ONLY' | 'VIEW_ONLY';

export interface CycleRuleInput {
  id?: string;
  name?: string;
  category?: string | null;
  ruleType?: string;
  routineType?: string | null;
  weeklyDay?: number | null;
  startDate?: Date | string | null;
  durationDays?: number | null;
  cycleDays?: number | null;
  hasRedeemDay?: boolean | null;
  lastDayMode?: string | null;
  digestTemplate?: string | null;
  redeemTemplate?: string | null;
  routineTemplate?: string | null;
}

export function resolveEffectiveLastDayMode(rule: {
  lastDayMode?: string | null;
  hasRedeemDay?: boolean | null;
}): LastDayMode {
  if (rule.lastDayMode === 'REDEEM_ONLY' || rule.lastDayMode === 'VIEW_ONLY') {
    return rule.lastDayMode;
  }
  if (rule.lastDayMode === 'NONE' && rule.hasRedeemDay === undefined) {
    return 'NONE';
  }
  return rule.hasRedeemDay ? 'REDEEM_ONLY' : 'NONE';
}

export function hasSpecialLastDay(rule: {
  hasRedeemDay?: boolean | null;
  lastDayMode?: string | null;
}): boolean {
  return resolveEffectiveLastDayMode(rule) !== 'NONE';
}

const MS_PER_DAY = 86_400_000;
const BEIJING_OFFSET_MS = 8 * 3600_000;

/** Returns a Date shifted so its UTC fields represent Beijing time (UTC+8). */
export function getBeijingNow(now: Date = new Date()): Date {
  return new Date(now.getTime() + BEIJING_OFFSET_MS);
}

export function getBeijingDateStr(now: Date = new Date()): string {
  const bj = getBeijingNow(now);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toCalendarDay(input: Date | string): number {
  if (typeof input === 'string') {
    const parts = input.substring(0, 10).split('-');
    if (parts.length === 3) {
      return (
        Date.UTC(
          parseInt(parts[0], 10),
          parseInt(parts[1], 10) - 1,
          parseInt(parts[2], 10),
        ) / MS_PER_DAY
      );
    }
  }
  const d = new Date(input);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / MS_PER_DAY;
}

export function computeCycleState(
  rule: {
    startDate: Date | string;
    durationDays?: number | null;
    cycleDays?: number | null;
    hasRedeemDay?: boolean | null;
    lastDayMode?: string | null;
  },
  target: Date = new Date(),
) {
  const targetDay =
    Date.UTC(target.getFullYear(), target.getMonth(), target.getDate()) / MS_PER_DAY;
  const startDay = toCalendarDay(rule.startDate);
  const diffDays = targetDay - startDay;
  const durationDays = rule.durationDays || 7;
  const effectiveLastDayMode = resolveEffectiveLastDayMode(rule);
  const specialLastDay = effectiveLastDayMode !== 'NONE';
  const eventDays = durationDays + (specialLastDay ? 1 : 0);
  const cycleDays = Math.max(rule.cycleDays || eventDays, eventDays);
  const base = { durationDays, cycleDays, lastDayMode: effectiveLastDayMode };

  if (diffDays < 0) {
    return {
      ...base,
      computedStatus: 'UPCOMING' as const,
      daysRemaining: -diffDays,
      playableDaysRemaining: 0,
      dayInCycle: -1,
      isFirstDay: false,
      cycleIndex: -1,
    };
  }

  const cycleIndex = Math.floor(diffDays / cycleDays);
  const dayInCycle = diffDays % cycleDays;
  if (dayInCycle < durationDays) {
    return {
      ...base,
      computedStatus: 'ACTIVE' as const,
      daysRemaining: eventDays - dayInCycle,
      playableDaysRemaining: durationDays - dayInCycle,
      dayInCycle,
      isFirstDay: dayInCycle === 0,
      cycleIndex,
    };
  }
  if (specialLastDay && dayInCycle === durationDays) {
    return {
      ...base,
      computedStatus: 'REDEEM' as const,
      daysRemaining: 1,
      playableDaysRemaining: 0,
      dayInCycle,
      isFirstDay: false,
      cycleIndex,
    };
  }
  return {
    ...base,
    computedStatus: 'COOLDOWN' as const,
    daysRemaining: cycleDays - dayInCycle,
    playableDaysRemaining: 0,
    dayInCycle,
    isFirstDay: false,
    cycleIndex,
  };
}

/**
 * Generates a stable cycle key for local check-in persistence.
 * When a new cycle begins, the key changes automatically so completed state resets.
 */
export function getReminderCycleKey(rule: CycleRuleInput, now: Date = new Date()): string {
  if (String(rule.category || '').trim().toUpperCase() === 'DAILY') {
    return `daily:${getBeijingDateStr(now)}`;
  }

  const bj = getBeijingNow(now);
  const y = bj.getUTCFullYear();
  const m = bj.getUTCMonth();
  const d = bj.getUTCDate();

  if (rule.ruleType === 'CYCLE' && rule.startDate) {
    const bjLocal = new Date(y, m, d, 0, 0, 0, 0);
    const state = computeCycleState(
      {
        startDate: rule.startDate,
        durationDays: rule.durationDays,
        cycleDays: rule.cycleDays,
        hasRedeemDay: rule.hasRedeemDay,
        lastDayMode: rule.lastDayMode,
      },
      bjLocal,
    );
    return `cycle:${state.cycleIndex}`;
  }

  if (rule.routineType === 'WEEKLY') {
    const weekday = bj.getUTCDay();
    const diffToMonday = (weekday + 6) % 7;
    const monday = new Date(Date.UTC(y, m, d - diffToMonday));
    const my = monday.getUTCFullYear();
    const mm = String(monday.getUTCMonth() + 1).padStart(2, '0');
    const md = String(monday.getUTCDate()).padStart(2, '0');
    return `weekly:${my}-${mm}-${md}`;
  }

  return `daily:${getBeijingDateStr(now)}`;
}

export const URGENT_DAYS_THRESHOLD = 3;

export type ReminderGroupKey = 'daily' | 'exchange' | 'dungeon';

import { getGameplayCountdown } from './countdown';

export interface CoreGameplayRule {
  id: string;
  name: string;
  category?: string | null;
  icon?: string | null;
  ruleType?: string;
  routineType?: string | null;
  weeklyDay?: number | null;
  startDate?: string | null;
  durationDays?: number | null;
  cycleDays?: number | null;
  hasRedeemDay?: boolean | null;
  lastDayMode?: string | null;
  sortOrder?: number | null;
  enabled?: boolean;
}

export interface ReminderItem {
  id: string;
  name: string;
  group: ReminderGroupKey;
  timeText?: string;
  cycleText?: string;
  urgent?: boolean;
  keyMode?: boolean;
  charIcon?: string;
  charTone?: 'daily' | 'weekly';
  icon?: string;
  done?: boolean;
}

export type CycleReminderItem = ReminderItem & {
  cycleKey: string;
  sortDays: number;
  sortOrder: number;
  done: boolean;
};

export interface ReminderViewModel {
  dailyItems: CycleReminderItem[];
  exchangeItems: CycleReminderItem[];
  dungeonItems: CycleReminderItem[];
  homeBadgeCount: number;
  meDailyRemainingCount: number;
}

const KEY_MODE_PATTERN = /联机挑战|逃离行动|区域行动/;

export function mapCategoryToGroup(rule: CoreGameplayRule): ReminderGroupKey {
  const cat = String(rule.category || '').trim().toUpperCase();
  if (cat === 'DAILY') return 'daily';
  if (cat === 'EXCHANGE') return 'exchange';
  if (cat === 'DUNGEON' || cat === 'GUILD') return 'dungeon';
  if (rule.ruleType === 'ROUTINE' && rule.routineType === 'DAILY') return 'daily';
  return 'dungeon';
}

function defaultResolveRuleIcon(
  rule: CoreGameplayRule,
  group: ReminderGroupKey,
  resolveIconUrl?: (value: unknown) => string | null,
): Pick<ReminderItem, 'icon' | 'charIcon' | 'charTone'> {
  const resolved = resolveIconUrl ? resolveIconUrl(rule.icon) : null;
  if (resolved) {
    return { icon: resolved };
  }
  if (group === 'daily') return { charIcon: '日', charTone: 'daily' };
  if (group === 'exchange') return { charIcon: '兑', charTone: 'weekly' };
  return { charIcon: '副', charTone: 'weekly' };
}

export function mapGameplayRuleToReminderItem(
  rule: CoreGameplayRule,
  doneMap: Record<string, boolean>,
  now: Date = new Date(),
  resolveIconUrl?: (value: unknown) => string | null,
): CycleReminderItem {
  const group = mapCategoryToGroup(rule);
  const cycleKey = getReminderCycleKey(rule, now);
  const sortOrder = typeof rule.sortOrder === 'number' ? rule.sortOrder : 999;
  const bj = getBeijingNow(now);
  let timeText: string | undefined;
  let cycleText: string | undefined;
  let urgent = false;
  let sortDays = sortOrder;

  if (rule.ruleType === 'CYCLE' && rule.startDate) {
    const target = new Date(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate(), 0, 0, 0, 0);
    const state = computeCycleState(
      {
        startDate: rule.startDate,
        durationDays: rule.durationDays,
        cycleDays: rule.cycleDays,
        hasRedeemDay: rule.hasRedeemDay,
        lastDayMode: rule.lastDayMode,
      },
      target,
    );
    cycleText = `${state.cycleDays}天周期`;
    if (state.computedStatus === 'REDEEM') {
      timeText = state.lastDayMode === 'VIEW_ONLY' ? '结算查看' : '仅限兑换';
      urgent = true;
      sortDays = 0;
    } else if (state.computedStatus === 'ACTIVE') {
      timeText = state.daysRemaining <= 1 ? '今日截止' : `剩 ${state.daysRemaining} 天`;
      urgent = state.daysRemaining <= URGENT_DAYS_THRESHOLD;
      sortDays = state.daysRemaining;
    } else if (state.computedStatus === 'UPCOMING') {
      timeText = `${state.daysRemaining} 天后开启`;
      sortDays = 1000 + state.daysRemaining;
    } else {
      timeText = `冷却中 · ${state.daysRemaining} 天后`;
      sortDays = 2000 + state.daysRemaining;
    }
  } else if (group !== 'daily' && rule.routineType === 'WEEKLY') {
    const targetDay = typeof rule.weeklyDay === 'number' ? rule.weeklyDay : 0;
    const weekday = bj.getUTCDay();
    const daysLeft = weekday === targetDay ? 1 : (targetDay - weekday + 7) % 7;
    cycleText = '7天周期';
    timeText = weekday === targetDay ? '今日截止' : `剩 ${daysLeft} 天`;
    urgent = daysLeft <= URGENT_DAYS_THRESHOLD;
    sortDays = daysLeft;
  } else if (group !== 'daily') {
    sortDays = 999;
  }

  if (group !== 'daily' || rule.ruleType === 'CYCLE') {
    const countdown = getGameplayCountdown(
      { ...rule, ruleType: rule.ruleType ?? 'ROUTINE' },
      now.getTime(),
    );
    if (countdown) {
      if (countdown.phase === 'REDEEM_ONLY') {
        timeText = `仅兑换 · ${countdown.formatted}`;
      } else if (countdown.phase === 'VIEW_ONLY') {
        timeText = `结算 · ${countdown.formatted}`;
      } else if (countdown.phase === 'COOLDOWN') {
        timeText = `未开启 · ${countdown.formatted}`;
      } else {
        timeText = countdown.formatted;
      }
    }
  }

  const done = Boolean(doneMap[`${rule.id}:${cycleKey}`]);

  return {
    id: rule.id,
    name: rule.name,
    group,
    timeText,
    cycleText,
    urgent: group !== 'daily' && urgent,
    keyMode: KEY_MODE_PATTERN.test(rule.name),
    cycleKey,
    sortDays,
    sortOrder,
    done,
    ...defaultResolveRuleIcon(rule, group, resolveIconUrl),
  };
}

function compareDailyItems(a: CycleReminderItem, b: CycleReminderItem): number {
  if (a.done !== b.done) return a.done ? 1 : -1;
  return a.sortOrder - b.sortOrder;
}

function compareByUrgencyAndSortOrder(a: CycleReminderItem, b: CycleReminderItem): number {
  if (a.done !== b.done) return a.done ? 1 : -1;
  if (a.sortDays !== b.sortDays) return a.sortDays - b.sortDays;
  return a.sortOrder - b.sortOrder;
}

export function buildReminderViewModel(
  coreRules: CoreGameplayRule[],
  doneMap: Record<string, boolean>,
  now: Date = new Date(),
  resolveIconUrl?: (value: unknown) => string | null,
): ReminderViewModel {
  const seenIds = new Set<string>();
  const validRules: CoreGameplayRule[] = [];

  for (const rule of coreRules) {
    if (!rule || rule.enabled === false || !rule.id || !rule.name || seenIds.has(rule.id)) {
      continue;
    }
    seenIds.add(rule.id);
    validRules.push(rule);
  }

  const mapped = validRules.map((rule) =>
    mapGameplayRuleToReminderItem(rule, doneMap, now, resolveIconUrl),
  );
  const dailyItems = mapped.filter((item) => item.group === 'daily').sort(compareDailyItems);
  const exchangeItems = mapped
    .filter((item) => item.group === 'exchange')
    .sort(compareByUrgencyAndSortOrder);
  const dungeonItems = mapped
    .filter((item) => item.group === 'dungeon')
    .sort(compareByUrgencyAndSortOrder);

  const meDailyRemainingCount = dailyItems.filter((item) => !item.done).length;
  const homeBadgeCount =
    meDailyRemainingCount +
    exchangeItems.filter((item) => !item.done && item.urgent).length +
    dungeonItems.filter((item) => !item.done && item.urgent).length;

  return {
    dailyItems,
    exchangeItems,
    dungeonItems,
    homeBadgeCount,
    meDailyRemainingCount,
  };
}

export * from './countdown';

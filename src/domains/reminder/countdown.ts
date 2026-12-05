const UTC8_OFFSET_MS = 8 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export type GameplayCountdownPhase = 'ACTIVE' | 'REDEEM_ONLY' | 'VIEW_ONLY' | 'COOLDOWN';

export interface GameplayScheduleLike {
  ruleType: 'CYCLE' | 'ROUTINE' | string;
  routineType?: 'DAILY' | 'WEEKLY' | string | null;
  weeklyDay?: number | null;
  startDate?: string | Date | null;
  durationDays?: number | null;
  cycleDays?: number | null;
  lastDayMode?: 'NONE' | 'REDEEM_ONLY' | 'VIEW_ONLY' | string | null;
}

export interface GameplayCountdownResult {
  phase: GameplayCountdownPhase;
  targetMs: number;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  label: string;
  formatted: string;
}

/**
 * 将时间戳对齐到所在 UTC+8 自然日的 00:00:00.000（返回真实 UTC 毫秒时间戳）。
 */
function startOfUtc8DayMs(utcMs: number): number {
  const shifted = utcMs + UTC8_OFFSET_MS;
  const dayStartShifted = Math.floor(shifted / DAY_MS) * DAY_MS;
  return dayStartShifted - UTC8_OFFSET_MS;
}

function parseAnchorUtc8DayMs(startDate: string | Date): number | null {
  if (startDate instanceof Date) {
    const ts = startDate.getTime();
    return Number.isFinite(ts) ? startOfUtc8DayMs(ts) : null;
  }
  const trimmed = startDate.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return Date.UTC(year, month - 1, day) - UTC8_OFFSET_MS;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? startOfUtc8DayMs(parsed) : null;
}

export function formatCountdownDuration(remainingMs: number): {
  days: number;
  hours: number;
  minutes: number;
  formatted: string;
} {
  const safeMs = Math.max(0, remainingMs);
  const totalMinutes = Math.floor(safeMs / MINUTE_MS);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  if (totalMinutes <= 0) {
    return { days: 0, hours: 0, minutes: 0, formatted: '即将刷新' };
  }

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const formatted = days > 0 ? `${days}天 ${hh}时 ${mm}分` : `${hh}时 ${mm}分`;
  return { days, hours, minutes, formatted };
}

/**
 * 计算玩法距离下次重置/结束/开启的倒计时（固定按北京时间 00:00 刷新）。
 */
export function getGameplayCountdown(
  gameplay: GameplayScheduleLike,
  nowMs: number = Date.now(),
): GameplayCountdownResult | null {
  const todayStartMs = startOfUtc8DayMs(nowMs);

  if (gameplay.ruleType === 'ROUTINE') {
    if (gameplay.routineType === 'WEEKLY') {
      const targetDay =
        typeof gameplay.weeklyDay === 'number' && gameplay.weeklyDay >= 0 && gameplay.weeklyDay <= 6
          ? gameplay.weeklyDay
          : 1;
      const currentDay = new Date(nowMs + UTC8_OFFSET_MS).getUTCDay();
      let diffDays = (targetDay - currentDay + 7) % 7;
      if (diffDays === 0) {
        diffDays = 7;
      }
      const targetMs = todayStartMs + diffDays * DAY_MS;
      const remainingMs = Math.max(0, targetMs - nowMs);
      return {
        phase: 'ACTIVE',
        targetMs,
        remainingMs,
        ...formatCountdownDuration(remainingMs),
        label: '距离刷新',
      };
    }

    // 默认按 DAILY 每日 00:00 刷新
    const targetMs = todayStartMs + DAY_MS;
    const remainingMs = Math.max(0, targetMs - nowMs);
    return {
      phase: 'ACTIVE',
      targetMs,
      remainingMs,
      ...formatCountdownDuration(remainingMs),
      label: '距离刷新',
    };
  }

  if (gameplay.ruleType === 'CYCLE') {
    if (!gameplay.startDate || !gameplay.cycleDays || gameplay.cycleDays <= 0) {
      return null;
    }
    const anchorMs = parseAnchorUtc8DayMs(gameplay.startDate);
    if (anchorMs === null) {
      return null;
    }

    const cycleDays = gameplay.cycleDays;
    const durationDays =
      gameplay.durationDays && gameplay.durationDays > 0
        ? Math.min(gameplay.durationDays, cycleDays)
        : cycleDays;

    if (nowMs < anchorMs) {
      const remainingMs = anchorMs - nowMs;
      return {
        phase: 'COOLDOWN',
        targetMs: anchorMs,
        remainingMs,
        ...formatCountdownDuration(remainingMs),
        label: '距离开启',
      };
    }

    const elapsedDays = Math.floor((nowMs - anchorMs) / DAY_MS);
    const cycleIndex = Math.floor(elapsedDays / cycleDays);
    const dayInCycle = elapsedDays % cycleDays;
    const cycleStartMs = anchorMs + cycleIndex * cycleDays * DAY_MS;

    if (dayInCycle < durationDays) {
      const targetMs = cycleStartMs + durationDays * DAY_MS;
      const remainingMs = Math.max(0, targetMs - nowMs);
      return {
        phase: 'ACTIVE',
        targetMs,
        remainingMs,
        ...formatCountdownDuration(remainingMs),
        label: '距离结束',
      };
    }

    const targetMs = cycleStartMs + cycleDays * DAY_MS;
    const remainingMs = Math.max(0, targetMs - nowMs);
    if (gameplay.lastDayMode === 'REDEEM_ONLY') {
      return {
        phase: 'REDEEM_ONLY',
        targetMs,
        remainingMs,
        ...formatCountdownDuration(remainingMs),
        label: '兑换剩余',
      };
    }
    if (gameplay.lastDayMode === 'VIEW_ONLY') {
      return {
        phase: 'VIEW_ONLY',
        targetMs,
        remainingMs,
        ...formatCountdownDuration(remainingMs),
        label: '距离下期',
      };
    }
    return {
      phase: 'COOLDOWN',
      targetMs,
      remainingMs,
      ...formatCountdownDuration(remainingMs),
      label: '距离开启',
    };
  }

  return null;
}

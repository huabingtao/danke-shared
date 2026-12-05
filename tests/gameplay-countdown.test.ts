import { describe, expect, it } from 'vitest';
import {
  formatCountdownDuration,
  getGameplayCountdown,
} from '../src/domains/reminder/countdown';

const bj = (isoNoTz: string) => Date.parse(`${isoNoTz}+08:00`);

describe('getGameplayCountdown', () => {
  it('computes daily routine countdown to next 00:00 UTC+8', () => {
    const res = getGameplayCountdown(
      { ruleType: 'ROUTINE', routineType: 'DAILY' },
      bj('2026-12-04T18:42:00'),
    );
    expect(res).not.toBeNull();
    expect(res?.phase).toBe('ACTIVE');
    expect(res?.label).toBe('距离刷新');
    expect(res?.hours).toBe(5);
    expect(res?.minutes).toBe(18);
    expect(res?.formatted).toBe('05时 18分');
  });

  it('computes weekly routine countdown to next target weekday 00:00 UTC+8', () => {
    // 2026-12-04 is Friday (5). Target Monday (1) => 3 days later (2026-12-07 00:00)
    const res = getGameplayCountdown(
      { ruleType: 'ROUTINE', routineType: 'WEEKLY', weeklyDay: 1 },
      bj('2026-12-04T12:00:00'),
    );
    expect(res?.days).toBe(2);
    expect(res?.hours).toBe(12);
    expect(res?.minutes).toBe(0);
    expect(res?.formatted).toBe('2天 12时 00分');
  });

  it('computes active and redeem-only phases for cycle gameplays', () => {
    const escapeOp = {
      ruleType: 'CYCLE',
      startDate: '2026-11-06',
      durationDays: 27,
      cycleDays: 28,
      lastDayMode: 'REDEEM_ONLY',
    };

    // Day 26 (2026-12-02 20:00) -> active, ends 2026-12-03 00:00 (4h left)
    const active = getGameplayCountdown(escapeOp, bj('2026-12-02T20:00:00'));
    expect(active?.phase).toBe('ACTIVE');
    expect(active?.label).toBe('距离结束');
    expect(active?.formatted).toBe('04时 00分');

    // Day 27 (2026-12-03 10:15) -> redeem-only, ends 2026-12-04 00:00 (13h 45m left)
    const redeem = getGameplayCountdown(escapeOp, bj('2026-12-03T10:15:00'));
    expect(redeem?.phase).toBe('REDEEM_ONLY');
    expect(redeem?.label).toBe('兑换剩余');
    expect(redeem?.formatted).toBe('13时 45分');
  });

  it('formats sub-minute durations as 即将刷新', () => {
    expect(formatCountdownDuration(30_000).formatted).toBe('即将刷新');
  });
});

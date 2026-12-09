import { describe, expect, it } from 'vitest';
import {
  EE_AFFIX_DB,
  EE_BOSS_SCHEDULE,
  EE_SCHEDULE_NONE,
  LME1_MEDALS_MIN_MULTIPLIER,
  LME1_MEDALS_MIN_SCORE,
  buildCombatContextWithTechs,
  createInitialDamageCalcState,
  estimateLme1Medals,
  estimateLme1MultiplierRatio,
  evaluateDamageSnapshot,
  resolveEeScheduleMeta,
  resolveExactTodayEeBoss,
  resolveTodayEeBoss,
} from '../src/domains/damage-calc';

describe('Enders Echo (EE) Boss Schedule & Affixes', () => {
  it('resolves exact boss and 4 official affixes for 2026-12-06 (S52-R6 夕阳暴君)', () => {
    const dec6Ms = Date.parse('2026-12-06T12:00:00+08:00');
    const entry = resolveTodayEeBoss(dec6Ms);
    expect(entry.id).toBe('S52-R6');
    expect(entry.bossNameZh).toBe('夕阳暴君');
    expect(entry.affixIds).toEqual([220502, 220042, 220024, 220058]);

    const meta = resolveEeScheduleMeta(entry);
    expect(meta.eeBoss).toBe('normal');
    expect(meta.eeSkills).toEqual([21, 0, 4, 0]);
    expect(meta.eeOmnipower).toBe('Drill');
    expect(meta.affixes.map((a) => a.nameZh)).toEqual([
      '神炼·钝锋',
      '超能配件·钻头',
      '知识就是力量',
      '向死而生',
    ]);
  });

  it('every schedule entry maps all 4 affix IDs cleanly into EE_AFFIX_DB', () => {
    expect(EE_BOSS_SCHEDULE.length).toBeGreaterThanOrEqual(27);
    for (const entry of EE_BOSS_SCHEDULE) {
      expect(entry.affixIds).toHaveLength(4);
      const meta = resolveEeScheduleMeta(entry);
      expect(meta.affixes).toHaveLength(4);
      expect(meta.eeSkills.every((idx) => idx >= 0)).toBe(true);
      expect(meta.eeOmnipower.length).toBeGreaterThan(0);
      for (const bid of entry.affixIds) {
        expect(EE_AFFIX_DB[bid]).toBeDefined();
      }
    }
  });

  it('applies EE boss affixes into damage calculation when switching from lme1 to ee', () => {
    const baseState = createInitialDamageCalcState();
    const lme1Ctx = buildCombatContextWithTechs({
      ...baseState,
      context: { ...baseState.context, gameMode: 'lme1' },
    });
    const eeCtx = buildCombatContextWithTechs({
      ...baseState,
      context: { ...baseState.context, gameMode: 'ee', eeScheduleId: 'S52-R6' },
    });

    const lme1Snap = evaluateDamageSnapshot(baseState.loadout, lme1Ctx);
    const eeSnap = evaluateDamageSnapshot(baseState.loadout, eeCtx);

    // S52-R6: 神炼·钝锋 (damageTransmute +30, critDamage -30), 知识就是力量 (skillDamage +50), 向死而生 (damageDealt +20)
    expect((eeSnap.finalStats.damageTransmute ?? 0) - (lme1Snap.finalStats.damageTransmute ?? 0)).toBe(30);
    expect((eeSnap.finalStats.critDamage ?? 0) - (lme1Snap.finalStats.critDamage ?? 0)).toBe(-30);
    expect((eeSnap.finalStats.skillDamage ?? 0) - (lme1Snap.finalStats.skillDamage ?? 0)).toBe(50);
    expect((eeSnap.finalStats.damageDealt ?? 0) - (lme1Snap.finalStats.damageDealt ?? 0)).toBe(20);
    expect(eeSnap.multiplier).not.toBe(lme1Snap.multiplier);
    expect(eeSnap.lme1Medals).toBeNull();
  });

  it('returns null on settlement day (Round 9 last day) and skips affixes when EE_SCHEDULE_NONE is set', () => {
    // S52-R9 is 2026-12-13 ~ 2026-12-16; 2026-12-16 is settlement day
    const dec15Ms = Date.parse('2026-12-15T12:00:00+08:00');
    const dec16Ms = Date.parse('2026-12-16T12:00:00+08:00');
    expect(resolveExactTodayEeBoss(dec15Ms)?.id).toBe('S52-R9');
    expect(resolveExactTodayEeBoss(dec16Ms)).toBeNull();

    const baseState = createInitialDamageCalcState();
    const lme1Ctx = buildCombatContextWithTechs({
      ...baseState,
      context: { ...baseState.context, gameMode: 'lme1' },
    });
    const eeNoneCtx = buildCombatContextWithTechs({
      ...baseState,
      context: { ...baseState.context, gameMode: 'ee', eeScheduleId: EE_SCHEDULE_NONE },
    });
    const lme1Snap = evaluateDamageSnapshot(baseState.loadout, lme1Ctx);
    const eeNoneSnap = evaluateDamageSnapshot(baseState.loadout, eeNoneCtx);
    expect(eeNoneSnap.finalStats.damageTransmute ?? 0).toBe(lme1Snap.finalStats.damageTransmute ?? 0);
    expect(eeNoneSnap.finalStats.skillDamage ?? 0).toBe(lme1Snap.finalStats.skillDamage ?? 0);
    expect(eeNoneSnap.lme1Medals).toBeNull();
  });

  it('matches SIO module 56507 piecewise log formula for LME Phase 1 medals estimate', () => {
    expect(estimateLme1Medals(LME1_MEDALS_MIN_MULTIPLIER * 0.99)).toBeNull();
    expect(estimateLme1Medals(LME1_MEDALS_MIN_MULTIPLIER)).toEqual(
      expect.objectContaining({ medals: LME1_MEDALS_MIN_SCORE, within10Pct: 60 }),
    );
    expect(estimateLme1Medals(1e18)).toEqual(
      expect.objectContaining({ medals: 1081, within10Pct: 60 }),
    );
    expect(estimateLme1Medals(2.88e18)).toEqual(
      expect.objectContaining({ medals: 1487, within10Pct: 71 }),
    );
    expect(estimateLme1Medals(4.9e18)).toEqual(
      expect.objectContaining({ medals: 1603, within10Pct: 81 }),
    );
    expect(estimateLme1Medals(1e19)).toEqual(
      expect.objectContaining({ medals: 1772, within10Pct: 91 }),
    );
    expect(estimateLme1Medals(1e21)).toEqual(
      expect.objectContaining({ medals: 2730, within10Pct: 91 }),
    );
    const ratio = estimateLme1MultiplierRatio(1772, 2251);
    expect(ratio).not.toBeNull();
    expect(ratio!).toBeCloseTo(10, 0);
  });
});

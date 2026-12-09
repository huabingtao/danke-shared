import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  GEAR_SLOT_ORDER,
  STAT_INDEX,
  calcTotalChaosStars,
  computeSlotStaticStats,
  createDefaultLoadout,
  createFastEvalWorkspace,
  createStatBuffer,
  evaluateBufferExact,
  resolveCombatRuntime,
  type StatKey,
} from '../src/domains/damage-calc';

describe('evaluateBufferExact hot-path benchmark', () => {
  it('runs 1,000,000 untraced evaluateBufferExact calls cleanly', () => {
    const loadout = createDefaultLoadout();
    const rt = resolveCombatRuntime(DEFAULT_COMBAT_CONTEXT);
    const slots = GEAR_SLOT_ORDER.map((s) => loadout[s]);
    const totalChaosStars = calcTotalChaosStars(loadout);
    const buf = createStatBuffer();
    for (const [k, v] of Object.entries(rt.baseStaticStats)) {
      if (v) buf[STAT_INDEX[k as StatKey]] += v;
    }
    for (const s of slots) {
      const m = computeSlotStaticStats(s, DEFAULT_COMBAT_CONTEXT, rt);
      for (const [k, v] of Object.entries(m)) {
        if (v) buf[STAT_INDEX[k as StatKey]] += v;
      }
    }
    const ws = createFastEvalWorkspace();

    // Warmup
    let sink = 0;
    for (let i = 0; i < 10_000; i++) {
      sink += evaluateBufferExact(buf, slots, totalChaosStars, rt, ws);
    }

    const t0 = performance.now();
    for (let i = 0; i < 1_000_000; i++) {
      sink += evaluateBufferExact(buf, slots, totalChaosStars, rt, ws);
    }
    const elapsedMs = performance.now() - t0;
    console.log(`[bench] 1M evaluateBufferExact elapsedMs=${elapsedMs.toFixed(2)}`);
    expect(sink).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(10_000);
  });
});

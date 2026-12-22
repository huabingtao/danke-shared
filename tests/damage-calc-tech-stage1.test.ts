import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGeneratorTimeSliced } from '../src/domains/damage-calc/optimizer/time-sliced-runner';
import {
  getMaxLegend,
  pickSmartReserveCandidates,
  reserveLegends,
  sliceFodderPool,
} from '../src/domains/damage-calc/optimizer/tech-fodder';
import {
  RESONANCE_TARGETS,
  RESONANCE_TARGETS_RICH,
} from '../src/domains/damage-calc/constants/tech-database';
import {
  clearStage1Cache,
  runStage1ResonanceGenerator,
  type Stage1FrontierPlan,
} from '../src/domains/damage-calc/optimizer/tech-stage1-resonance';

describe('damage-calc tech optimizer Stage 1 & fodder', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Review Focus #3: reserveLegends never salvages Eternal and downgrades Legend1..4 cleanly', () => {
    const res = reserveLegends(
      { Eternal: 4, Legend2: 1, Legend: 1, Epic3: 2 },
      3,
    );
    // 1 Legend (1) + 1 Legend2 (3) = 4 salvaged -> 3 reserved, 1 Legend returned to leftover
    expect(res.reserved).toBe(3);
    expect(res.remaining.Eternal).toBe(4);
    expect(res.remaining.Legend2 ?? 0).toBe(0);
    expect(res.remaining.Legend).toBe(1);
    expect(res.remaining.Epic3).toBe(2);

    // Only Eternal available -> 0 salvaged
    const eternalOnly = reserveLegends({ Eternal: 6, Epic3: 3 }, 5);
    expect(eternalOnly.reserved).toBe(0);
    expect(eternalOnly.remaining.Eternal).toBe(6);
  });

  it('sliceFodderPool pads to 3*O with None and counts overflow Legends', () => {
    const small = sliceFodderPool({ Eternal: 2, Legend: 1 }, 2, 0);
    expect(small.parts).toEqual(['Eternal', 'Eternal', 'Legend', 'None', 'None', 'None']);
    expect(small.extraLegends).toBe(0);

    const overflow = sliceFodderPool({ Eternal: 3, Legend2: 2, Legend: 3 }, 1, 2);
    expect(overflow.parts).toEqual(['Eternal', 'Eternal', 'Eternal']);
    // Overflow: 2*Legend2 (6) + 3*Legend (3) + 2 reserved = 11
    expect(overflow.extraLegends).toBe(11);
  });

  it('getMaxLegend and pickSmartReserveCandidates return bounded valid ranges', () => {
    expect(getMaxLegend(0, 3)).toBe(0);
    expect(getMaxLegend(30, 3)).toBe(0);
    expect(getMaxLegend(90, 1)).toBe(10);
    expect(pickSmartReserveCandidates(0, 20).length).toBeLessThanOrEqual(4);
    expect(pickSmartReserveCandidates(2, 2)).toEqual([2]);
  });

  it('runStage1ResonanceGenerator produces Pareto-undominated frontier with exact chip budgets', () => {
    expect(RESONANCE_TARGETS_RICH.length).toBe(30);
    expect(RESONANCE_TARGETS.length).toBe(17);

    const gen = runStage1ResonanceGenerator({
      robotCount: 3,
      parts: ['Eternal', 'Eternal', 'Eternal', 'Legend4', 'Legend2', 'Legend', 'Legend', 'Legend', 'Epic3'],
      chips: 30,
      extraLegends: 2,
      minOverloadReserve: 0,
      maxOverloadReserve: 15,
      globalMinResonance: 0,
      globalMaxResonance: 15000,
      speedMode: 'fast',
      runtimeProfile: 'miniapp',
    });

    let step = gen.next();
    while (!step.done) step = gen.next();
    const frontier: Stage1FrontierPlan[] = step.value;

    expect(frontier.length).toBeGreaterThan(0);
    for (const plan of frontier) {
      const usedChips = plan.chips.reduce((a, b) => a + b, 0);
      expect(usedChips + plan.chipRemainder).toBe(30);
      expect(plan.chipRemainder).toBeGreaterThanOrEqual(0);
      expect(plan.chipRemainder).toBeLessThanOrEqual(15);
    }

    // No plan in frontier may strictly dominate another
    for (let i = 0; i < frontier.length; i++) {
      for (let j = 0; j < frontier.length; j++) {
        if (i === j) continue;
        const a = frontier[i];
        const b = frontier[j];
        if (a.chipRemainder >= b.chipRemainder && a.legendRemainder >= b.legendRemainder) {
          let allGe = true;
          let anyGt = a.chipRemainder > b.chipRemainder;
          for (let k = 0; k < a.targetsRich.length; k++) {
            if (a.targetsRich[k] < b.targetsRich[k]) {
              allGe = false;
              break;
            }
            if (a.targetsRich[k] > b.targetsRich[k]) anyGt = true;
          }
          expect(allGe && anyGt).toBe(false);
        }
      }
    }
  });

  it('runGeneratorTimeSliced works without global performance and respects cancellation', async () => {
    vi.stubGlobal('performance', undefined);
    let ticks = 0;
    const cancelled = await runGeneratorTimeSliced(
      function* () {
        for (let i = 0; i < 1000; i++) {
          ticks++;
          yield;
        }
        return 'done';
      },
      { chunkMs: 0, isCancelled: () => ticks >= 5 },
    );
    expect(cancelled).toBeNull();
    expect(ticks).toBe(5);

    const ok = await runGeneratorTimeSliced(
      function* () {
        yield;
        return 42;
      },
      { chunkMs: 12 },
    );
    expect(ok).toBe(42);
  });

  it('Task 2 #1: isProbe=true does not pollute stage1LruCache for isProbe=false', () => {
    clearStage1Cache();
    const baseInput = {
      robotCount: 4,
      parts: [
        'Eternal', 'Eternal', 'Eternal',
        'Eternal', 'Eternal', 'Eternal',
        'Legend4', 'Legend4', 'Legend4',
        'Legend2', 'Legend2', 'Legend2',
      ] as const,
      chips: 60,
      extraLegends: 6,
      minOverloadReserve: 0,
      maxOverloadReserve: 60,
      globalMinResonance: 0,
      globalMaxResonance: 15000,
      speedMode: 'fast' as const,
      runtimeProfile: 'miniapp' as const,
    };

    const runSync = (isProbe: boolean): Stage1FrontierPlan[] => {
      const gen = runStage1ResonanceGenerator({
        ...baseInput,
        parts: [...baseInput.parts],
        isProbe,
      });
      let step = gen.next();
      while (!step.done) step = gen.next();
      return step.value;
    };

    const probeFrontier = runSync(true);
    const fullFrontier = runSync(false);

    expect(probeFrontier.length).toBeGreaterThan(0);
    expect(probeFrontier.length).toBeLessThanOrEqual(64);
    expect(fullFrontier.length).toBeGreaterThan(64);
  });
});

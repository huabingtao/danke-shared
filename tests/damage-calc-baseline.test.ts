import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  buildResultStatRows,
  createDefaultItemOptimizeMap,
  createDefaultLoadout,
  evaluateLoadout,
  runGearCoreOptimizer,
  type OptimizeResponse,
} from '../src/domains/damage-calc';

function normalizeOptimizeResponse(res: OptimizeResponse) {
  const clone = JSON.parse(JSON.stringify(res));
  delete clone.stats.elapsedMs;
  return clone;
}

const fixturePath = resolve(__dirname, 'fixtures/damage-calc-baseline.json');
const baseline = JSON.parse(readFileSync(fixturePath, 'utf8'));

describe('damage-calc baseline parity', () => {
  it('matches pre-migration default evaluateLoadout output exactly', () => {
    const actual = JSON.parse(
      JSON.stringify(evaluateLoadout(createDefaultLoadout(), DEFAULT_COMBAT_CONTEXT))
    );
    expect(actual).toEqual(baseline.evaluateDefault);
  });

  it('matches pre-migration buildResultStatRows output exactly', () => {
    const loadout = createDefaultLoadout();
    const breakdown = evaluateLoadout(loadout, DEFAULT_COMBAT_CONTEXT);
    const actual = JSON.parse(
      JSON.stringify(buildResultStatRows(breakdown.finalStats, loadout))
    );
    expect(actual).toEqual(baseline.statRowsDefault);
  });

  it('matches pre-migration optimizer outputs across all three benchmark cases', () => {
    const actualCases = [
      {
        name: 'relic35-curve40',
        response: normalizeOptimizeResponse(
          runGearCoreOptimizer({
            currentLoadout: createDefaultLoadout(),
            budget: {
              relicCores: 35,
              transmuteCores: 0,
              eCores: 99999,
              vCores: 99999,
              cCores: 99999,
            },
            topN: 5,
            generateCurve: true,
            curveMaxCores: 40,
          })
        ),
      },
      {
        name: 'relic15-autoS',
        response: normalizeOptimizeResponse(
          runGearCoreOptimizer({
            currentLoadout: createDefaultLoadout(),
            budget: {
              relicCores: 15,
              transmuteCores: 0,
              eCores: 99999,
              vCores: 99999,
              cCores: 99999,
            },
            slotRules: {
              Necklace: { allowAutoCompareS: true },
              Gloves: { allowAutoCompareS: true },
              Belt: { allowAutoCompareS: true },
            },
            topN: 3,
            generateCurve: false,
          })
        ),
      },
      {
        name: 'relic60-transmute30-items',
        response: normalizeOptimizeResponse(
          runGearCoreOptimizer({
            currentLoadout: createDefaultLoadout(),
            budget: {
              relicCores: 60,
              transmuteCores: 30,
              eCores: 0,
              vCores: 0,
              cCores: 0,
            },
            itemEntries: createDefaultItemOptimizeMap(),
            topN: 5,
            generateCurve: false,
          })
        ),
      },
    ];

    expect(actualCases).toEqual(baseline.optimizeCases);
  });
});

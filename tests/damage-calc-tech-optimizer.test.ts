import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  applyTechOptimizeResultToState,
  createDefaultLoadout,
  createDefaultSkillsState,
  createDefaultTechOptConfig,
  createDefaultTechPreset,
  createEmptyAccountProfile,
  evaluateLoadout,
  optimizeTechResonanceSync,
  runTechResonanceOptimizerAsync,
  type TechEntryConfig,
  type TechModeId,
  type TechOptimizeProgress,
  type TechOptimizeRequest,
} from '../src/domains/damage-calc';
import { resolveEffectiveTechOptInputs } from '../src/domains/damage-calc/hooks/useTechOptimizeController';

function makeBaseReq(overrides?: Partial<TechOptimizeRequest>): TechOptimizeRequest {
  const loadout = createDefaultLoadout();
  const context = {
    ...DEFAULT_COMBAT_CONTEXT,
    calcMode: 'damage' as const,
  };
  const currentTechs: Record<string, TechEntryConfig> = {
    'Energy Guidance System': { deployed: true, mode: 'Drone Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
    'Phase Driver': { deployed: true, mode: 'Lightning Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
    'Exo-radicator': { deployed: true, mode: 'Laser Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
  };
  const currentSkills: Record<string, boolean> = {
    'Drone Mode': true,
    'Lightning Mode': true,
    'Laser Mode': true,
    'Energy Cube': true,
    'HP Bullet': true,
    'Exo Bracer': true,
    'Ammo Thruster': true,
    'HE Fuel': true,
  };

  return {
    loadout,
    context,
    currentTechs,
    currentSkills,
    enabledModes: ['Drone Mode', 'Lightning Mode', 'Laser Mode'],
    limitMode: 'basic',
    fodderInventory: {
      Eternal: 3,
      Legend4: 1,
      Legend2: 1,
      Legend: 4,
      Epic3: 2,
    },
    chips: 45,
    activeSkillLimit: 3,
    skillsMap: {},
    speedMode: 'fast',
    strategy: 'optimize',
    fodderStrategy: 'excess',
    topN: 3,
    runtimeProfile: 'miniapp',
    ...overrides,
  };
}

describe('damage-calc two-stage tech resonance optimizer', () => {
  it('optimizes 3 Twinborn parts within chip budget and matches evaluateLoadout score 1:1', () => {
    const req = makeBaseReq();
    const baseline = evaluateLoadout(req.loadout, {
      ...req.context,
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: req.context.gameMode,
          atkBase: req.context.atkBase ?? 120000,
          atkFinal: req.context.atkFinal ?? 10000,
          maxGear: req.context.equipLevel,
        },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs: req.currentTechs,
        skills: req.currentSkills,
      }),
    }).multiplier;

    const results = optimizeTechResonanceSync(req);
    expect(results.length).toBeGreaterThanOrEqual(1);
    const best = results[0];
    expect(best.chipsUsed).toBeLessThanOrEqual(45);
    expect(best.score).toBeGreaterThan(baseline);

    // Re-evaluate via evaluateLoadout and assert exact score parity
    const appliedTechs: Record<string, TechEntryConfig> = {};
    for (const p of best.parts) {
      appliedTechs[p.techId] = {
        deployed: true,
        mode: p.mode,
        rarity: p.rarity,
        slots: p.slots,
        multChips: p.multChips,
        resonance: p.resonance,
        overload: p.overload,
      };
    }
    const appliedSkills: Record<string, boolean> = { ...best.passives };
    for (const sk of best.activeSkills) appliedSkills[sk] = true;

    const verify = evaluateLoadout(req.loadout, {
      ...req.context,
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: req.context.gameMode,
          atkBase: req.context.atkBase ?? 120000,
          atkFinal: req.context.atkFinal ?? 10000,
          maxGear: req.context.equipLevel,
        },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs: appliedTechs,
        skills: appliedSkills,
      }),
    }).multiplier;

    expect(Math.abs(verify - best.score) / best.score).toBeLessThan(1e-6);
    // Laser Mode active: Stage 2 auto-search turns OFF Exo Bracer & Ammo Thruster when profitable
    expect(best.passives['Exo Bracer']).toBe(false);
    expect(best.passives['Ammo Thruster']).toBe(false);
  });

  it('excludes traditional tech and base normal skills during optimization', () => {
    const req = makeBaseReq({
      currentTechs: {
        'Energy Guidance System': { deployed: true, mode: 'Drone Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
        'Energy Diffuser': { deployed: true, mode: 'Molotov', rarity: 'Legend', resonance: 900, overload: 0 },
      },
      enabledModes: ['Drone Mode'],
      activeSkillLimit: 2,
      chips: 12,
    });
    const results = optimizeTechResonanceSync(req);
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].activeSkills).toEqual(['Drone Mode']);
  });

  it('supports manual and smart (6-point probe) fodder strategies without salvaging Eternal', () => {
    const manualRes = optimizeTechResonanceSync(
      makeBaseReq({
        fodderStrategy: 'manual',
        reservedLegends: 2,
        chips: 48,
      }),
    );
    expect(manualRes.length).toBeGreaterThanOrEqual(1);
    expect(manualRes[0].chipsUsed).toBeLessThanOrEqual(48);

    const smartRes = optimizeTechResonanceSync(
      makeBaseReq({
        fodderStrategy: 'smart',
        chips: 48,
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
      }),
    );
    expect(smartRes.length).toBeGreaterThanOrEqual(1);
    expect(smartRes[0].chipsUsed).toBeLessThanOrEqual(48);
  });

  it('Review Focus #3: degenerate inputs return [] gracefully without throwing', () => {
    expect(optimizeTechResonanceSync(makeBaseReq({ chips: 0 }))).toEqual([]);
    expect(optimizeTechResonanceSync(makeBaseReq({ enabledModes: [] }))).toEqual([]);
    expect(
      optimizeTechResonanceSync(
        makeBaseReq({
          activeSkillLimit: 1,
          skillsMap: { 'Drone Mode': 'forced', 'Lightning Mode': 'forced' },
        }),
      ),
    ).toEqual([]);
    expect(
      optimizeTechResonanceSync(
        makeBaseReq({
          limitMode: 'advanced',
          modeBounds: {
            'Drone Mode': { minResonance: 5000, maxResonance: 1000, minOverload: 0, maxOverload: 18 },
          },
        }),
      ),
    ).toEqual([]);
  });

  it('runTechResonanceOptimizerAsync emits monotonic progress and honors cancellation', async () => {
    const progresses: TechOptimizeProgress[] = [];
    const results = await runTechResonanceOptimizerAsync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        chips: 20,
        onProgress: (p) => progresses.push(p),
      }),
      { chunkMs: 8 },
    );
    expect(results && results.length).toBeGreaterThanOrEqual(1);
    expect(progresses.length).toBeGreaterThan(0);
    for (let i = 1; i < progresses.length; i++) {
      expect(progresses[i].percent).toBeGreaterThanOrEqual(progresses[i - 1].percent);
    }

    const cancelled = await runTechResonanceOptimizerAsync(makeBaseReq(), {
      chunkMs: 0,
      isCancelled: () => true,
    });
    expect(cancelled).toBeNull();
  });

  it('Final Review #4/#5/#7: advanced maxResonance bucketing, <900 perm distinction, and else-branch auto-passives', () => {
    // #5: top-6 fodder has min 3-slot sum 850+550+300=1700; setting Drone Mode maxResonance=2100
    // requires Stage 1 bucketing to keep [>=3000, 1700] instead of discarding it as dominated by [>=3000, 2380]
    const advRes = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        limitMode: 'advanced',
        modeBounds: {
          'Drone Mode': { minResonance: 0, maxResonance: 2100, minOverload: 0, maxOverload: 0 },
          'Lightning Mode': { minResonance: 3000, maxResonance: 15000, minOverload: 0, maxOverload: 18 },
        },
        chips: 30,
      }),
    );
    expect(advRes.length).toBeGreaterThanOrEqual(1);
    const dronePart = advRes[0].parts.find((p) => p.mode === 'Drone Mode');
    expect(dronePart?.resonance).toBeLessThanOrEqual(2100);

    // #7: without Laser Mode or Drill Shot Mode, Stage 2 enables Exo Bracer & Ammo Thruster even if currentSkills had them false
    const noLaserRes = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        chips: 12,
        currentSkills: {
          'Drone Mode': true,
          'Lightning Mode': true,
          'Energy Cube': true,
          'HP Bullet': true,
          'Exo Bracer': false,
          'Ammo Thruster': false,
          'HE Fuel': true,
        },
      }),
    );
    expect(noLaserRes.length).toBeGreaterThanOrEqual(1);
    expect(noLaserRes[0].passives['Exo Bracer']).toBe(true);
    expect(noLaserRes[0].passives['Ammo Thruster']).toBe(true);
  });

  it('6-Twinborn 45-chip default preset finishes fast (< 1500ms) with 1:1 evaluateLoadout parity', () => {
    const loadout = createDefaultLoadout();
    const currentTechs = createDefaultTechPreset('A');
    const currentSkills = createDefaultSkillsState(currentTechs);
    const optCfg = createDefaultTechOptConfig();
    const enabledModes = Object.entries(optCfg.enabledForms)
      .filter(([, on]) => on)
      .map(([m]) => m as TechModeId);

    const context = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage' as const,
    };

    const t0 = Date.now();
    const results = optimizeTechResonanceSync({
      loadout,
      context,
      currentTechs,
      currentSkills,
      enabledModes,
      limitMode: optCfg.limitMode,
      modeBounds: optCfg.bounds,
      fodderInventory: optCfg.fodder,
      chips: optCfg.chips,
      activeSkillLimit: 4,
      skillsMap: { 'Drill Shot Mode': 'disabled' },
      speedMode: 'fast',
      strategy: 'optimize',
      fodderStrategy: 'excess',
      reservedLegends: optCfg.reservedLegends,
      topN: 5,
      runtimeProfile: 'miniapp',
    });
    const elapsedMs = Date.now() - t0;

    expect(results.length).toBeGreaterThanOrEqual(1);
    const best = results[0];
    expect(best.chipsUsed).toBeLessThanOrEqual(45);
    expect(elapsedMs).toBeLessThan(1500);

    const applied = applyTechOptimizeResultToState(currentTechs, currentSkills, best);
    const verified = evaluateLoadout(loadout, {
      ...context,
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: context.gameMode,
          atkBase: context.atkBase ?? 120000,
          atkFinal: context.atkFinal ?? 10000,
          maxGear: context.equipLevel,
        },
        settings: { calcMode: 'damage', revives: [...(context.revives ?? [0, 0, 0])] },
        techs: applied.techs,
        skills: applied.skills,
      }),
    }).multiplier;

    expect(Math.abs(verified - best.score) / best.score).toBeLessThan(1e-6);
  });

  it('returns reservedLegends in smart mode and never regresses high-investment loadout via baseline fallback', () => {
    const loadout = createDefaultLoadout();
    const highPreset = createDefaultTechPreset('A');
    highPreset['Phase Driver'] = {
      ...highPreset['Phase Driver'],
      deployed: true,
      mode: 'Lightning Mode',
      rarity: 'Eternal',
      slots: ['Eternal', 'Eternal', 'Eternal'],
      multChips: 90,
      resonance: 15000,
      overload: 18,
    };
    highPreset['Exo-radicator'] = {
      ...highPreset['Exo-radicator'],
      deployed: true,
      mode: 'Laser Mode',
      rarity: 'Eternal',
      slots: ['Eternal', 'Eternal', 'Eternal'],
      multChips: 0,
      resonance: 3000,
      overload: 0,
    };
    const currentSkills = createDefaultSkillsState(highPreset);
    const smallOpt = createDefaultTechOptConfig();

    const effective = resolveEffectiveTechOptInputs(smallOpt, highPreset, 5);
    expect(effective.enabledModes).toContain('Laser Mode');
    expect(effective.fodder.Eternal).toBeGreaterThanOrEqual(6);
    expect(effective.fodder.Legend).toBeGreaterThanOrEqual(16);
    expect(effective.chips).toBeGreaterThanOrEqual(90 + 63);

    // 用 3 个高配双生验证 normal + smart 能在百毫秒级返回 reservedLegends 且不低于基线
    const threeTwinPreset: Record<string, TechEntryConfig> = {
      'Energy Guidance System': highPreset['Energy Guidance System'],
      'Phase Driver': highPreset['Phase Driver'],
      'Exo-radicator': highPreset['Exo-radicator'],
    };
    const threeEffective = resolveEffectiveTechOptInputs(smallOpt, threeTwinPreset, 5);
    const threeSkills = createDefaultSkillsState(threeTwinPreset as ReturnType<typeof createDefaultTechPreset>);
    const context = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage' as const,
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs: threeTwinPreset,
        skills: threeSkills,
      }),
    };
    const baselineScore = evaluateLoadout(loadout, context).multiplier;

    const results = optimizeTechResonanceSync({
      loadout,
      context,
      currentTechs: threeTwinPreset,
      currentSkills: threeSkills,
      enabledModes: ['Drone Mode', 'Lightning Mode', 'Laser Mode'],
      limitMode: 'basic',
      fodderInventory: threeEffective.fodder,
      chips: threeEffective.chips,
      activeSkillLimit: 4,
      skillsMap: {},
      speedMode: 'normal',
      strategy: 'optimize',
      fodderStrategy: 'smart',
      topN: 3,
      runtimeProfile: 'miniapp',
    });

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(typeof results[0].reservedLegends).toBe('number');
    expect(results[0].reservedLegends).toBeLessThanOrEqual(results[0].extraLegendsUsed);
    expect(results[0].score).toBeGreaterThanOrEqual(baselineScore * 0.999999);
  });
});

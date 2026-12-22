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
  type CombatContext,
  type LoadoutMap,
  type TechEntryConfig,
  type TechModeId,
  type TechOptimizeProgress,
  type TechOptimizeRequest,
} from '../src/domains/damage-calc';
import {
  computeActiveSkillBits,
  computeTransmuteSkillMask,
  createFastTechEvaluator,
} from '../src/domains/damage-calc/optimizer/tech-fast-evaluator';
import {
  deriveTechOptFromCurrentTechs,
  resolveEffectiveTechOptInputs,
} from '../src/domains/damage-calc/hooks/useTechOptimizeController';
import {
  buildUniqueSmartReservePoints,
  countAvailableLegends,
  getMaxLegend,
} from '../src/domains/damage-calc/optimizer/tech-fodder';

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

    // #7: without Laser Mode or Drill Shot Mode, Stage 2 auto-enables Ammo Thruster and evaluates Exo Bracer = false for Twin Lance + Drone + Lightning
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
    expect(noLaserRes[0].passives['Exo Bracer']).toBe(false);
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

    const synced = deriveTechOptFromCurrentTechs(highPreset);
    const syncedOpt = { ...smallOpt, ...synced };
    const effective = resolveEffectiveTechOptInputs(syncedOpt, highPreset, 5);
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
    const threeSyncedOpt = { ...smallOpt, ...deriveTechOptFromCurrentTechs(threeTwinPreset) };
    const threeEffective = resolveEffectiveTechOptInputs(threeSyncedOpt, threeTwinPreset, 5);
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

  it('fast scalar evaluator matches evaluateLoadout 1:1 across CFP58/x13 transmutes, lme2 negative debuffs, ee and revives', () => {
    const highSSLoadout: LoadoutMap = {
      Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 5, v: 5, c: 10, x: 13, baseAf: 0 },
      Necklace: { slot: 'Necklace', gearId: 'Judgment Necklace', e: 5, v: 5, c: 10, x: 13, baseAf: 0 },
      Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 5, v: 5, c: 8, x: 13, baseAf: 0 },
      Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 5, v: 5, c: 10, x: 13, baseAf: 0 },
      Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 5, v: 5, c: 10, x: 13, baseAf: 0 },
      Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 5, v: 5, c: 10, x: 13, baseAf: 0 },
    };
    const voidNeckLoadout: LoadoutMap = {
      ...createDefaultLoadout(),
      Necklace: { slot: 'Necklace', gearId: 'Voidwaker Emblem', e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
      Armor: { slot: 'Armor', gearId: 'Armor of Quietus', e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
    };

    const scenarios: Array<{ name: string; loadout: LoadoutMap; ctx: CombatContext }> = [
      {
        name: 'default lme damage',
        loadout: createDefaultLoadout(),
        ctx: { ...DEFAULT_COMBAT_CONTEXT, gameMode: 'lme', calcMode: 'damage' },
      },
      {
        name: 'default lme multiplier',
        loadout: createDefaultLoadout(),
        ctx: { ...DEFAULT_COMBAT_CONTEXT, gameMode: 'lme', calcMode: 'multiplier' },
      },
      {
        name: 'highSS CFP58 x13 lme1 damage with Taloxa teamwork',
        loadout: highSSLoadout,
        ctx: {
          ...DEFAULT_COMBAT_CONTEXT,
          gameMode: 'lme1',
          calcMode: 'damage',
          baseCritRate: 45,
          redCollectibleSetsActive: true,
          ultimateInfiniteSourceStars: 10,
          gravitySingularityStars: 10,
          accountProfile: createEmptyAccountProfile({
            meta: {
              gameMode: 'lme1',
              atkBase: 260000,
              atkFinal: 1600000,
              maxGear: 240,
              teamwork: { '0': 'Taloxa', '1': 'King' },
            },
            heroes: { Taloxa: { level: 120, stars: 10 } },
            settings: { calcMode: 'damage', revives: [0, 0, 0] },
          }),
        },
      },
      {
        name: 'highSS CFP58 x13 lme2 crossZero negative debuffs',
        loadout: highSSLoadout,
        ctx: {
          ...DEFAULT_COMBAT_CONTEXT,
          gameMode: 'lme2',
          calcMode: 'damage',
          baseCritRate: 120,
          redCollectibleSetsActive: true,
          lmeStatsOverrides: { chilled: -40, poisoned: -10, weakened: -80, damageBoss: -50, critRate: -30 },
        },
      },
      {
        name: 'highSS CFP58 x13 lme2 zero crit',
        loadout: highSSLoadout,
        ctx: {
          ...DEFAULT_COMBAT_CONTEXT,
          gameMode: 'lme2',
          calcMode: 'damage',
          baseCritRate: 0,
          lmeStatsOverrides: { critRate: -200, chilled: -150, poisoned: -150, weakened: -150 },
        },
      },
      {
        name: 'highSS ee damage',
        loadout: highSSLoadout,
        ctx: {
          ...DEFAULT_COMBAT_CONTEXT,
          gameMode: 'ee',
          calcMode: 'damage',
          baseCritRate: 165,
          redCollectibleSetsActive: true,
        },
      },
      {
        name: 'voidNeck + eternalSuit revives',
        loadout: voidNeckLoadout,
        ctx: {
          ...DEFAULT_COMBAT_CONTEXT,
          gameMode: 'lme',
          calcMode: 'damage',
          revives: [30, 90, 150],
        },
      },
    ];

    const twinConfigs: Array<
      [
        'Energy Guidance System' | 'Antimatter Maintainer' | 'Quantum Nanobot' | 'Phase Driver' | 'Exo-radicator' | 'Hi-Gravity Pulser',
        TechModeId,
        'Eternal' | 'Legend',
        number,
        number,
      ]
    > = [
      ['Energy Guidance System', 'Drone Mode', 'Eternal', 6000, 7],
      ['Antimatter Maintainer', 'Drill Shot Mode', 'Eternal', 3600, 2],
      ['Quantum Nanobot', 'Soccer Mode', 'Eternal', 2100, 0],
      ['Phase Driver', 'Lightning Mode', 'Legend', 1650, 0],
      ['Exo-radicator', 'Laser Mode', 'Legend', 1200, 0],
      ['Hi-Gravity Pulser', 'Molotov Mode', 'Legend', 900, 0],
    ];
    const activeSkills: TechModeId[] = [
      'Drone Mode',
      'Drill Shot Mode',
      'Soccer Mode',
      'Lightning Mode',
      'Laser Mode',
    ];
    const bits = computeActiveSkillBits(activeSkills);
    const tMask = computeTransmuteSkillMask(activeSkills);
    const techs: Record<string, TechEntryConfig> = {};
    for (const [id, m, r, res, ov] of twinConfigs) {
      techs[id] = { deployed: true, mode: m, rarity: r, resonance: res, overload: ov };
    }

    for (const sc of scenarios) {
      const fastEval = createFastTechEvaluator(sc.loadout, sc.ctx, {});
      const compiled = twinConfigs.map(([id, m, r, res, ov]) =>
        fastEval.compileTech(id, m, r, res, ov),
      );
      for (let pMask = 0; pMask < 32; pMask++) {
        const eb = (pMask & 1) !== 0;
        const at = (pMask & 2) !== 0;
        const hf = (pMask & 4) !== 0;
        const ec = (pMask & 8) !== 0;
        const hp = (pMask & 16) !== 0;
        const fastScore = fastEval.evalFast(compiled, 6, bits, tMask, eb, at, hf, ec, hp);

        const skills: Record<string, boolean> = {
          'Energy Cube': ec,
          'HP Bullet': hp,
          'Exo Bracer': eb,
          'Ammo Thruster': at,
          'HE Fuel': hf,
        };
        for (const sk of activeSkills) skills[sk] = true;

        const exactScore = evaluateLoadout(sc.loadout, {
          ...sc.ctx,
          activeSkills,
          accountProfile: createEmptyAccountProfile({
            ...(sc.ctx.accountProfile ?? {}),
            meta: {
              ...(sc.ctx.accountProfile?.meta ?? {}),
              gameMode: sc.ctx.gameMode,
              atkBase: sc.ctx.atkBase ?? 120000,
              atkFinal: sc.ctx.atkFinal ?? 10000,
              maxGear: sc.ctx.equipLevel,
            },
            settings: {
              calcMode: sc.ctx.calcMode ?? 'damage',
              revives: [...(sc.ctx.revives ?? [0, 0, 0])],
            },
            techs,
            skills,
          }),
        }).multiplier;

        expect(Number.isFinite(fastScore)).toBe(true);
        expect(Number.isFinite(exactScore)).toBe(true);
        expect(exactScore).toBeGreaterThan(0);
        const relErr = Math.abs(fastScore - exactScore) / exactScore;
        expect(relErr).toBeLessThan(1e-11);
      }
    }
  });

  it('Task 2 #2: 2-Twinborn 130-chip 6-Eternal 0-Legend basic mode returns valid maxed build (not [])', () => {
    const res = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        limitMode: 'basic',
        fodderInventory: { Eternal: 6 },
        fodderStrategy: 'excess',
        chips: 130,
        speedMode: 'fast',
        runtimeProfile: 'miniapp',
      }),
    );
    expect(res.length).toBeGreaterThanOrEqual(1);
    const best = res[0];
    expect(best.chipsUsed).toBeLessThanOrEqual(130);
    expect(best.extraLegendsUsed).toBe(0);
    for (const p of best.parts) {
      expect(p.resonance).toBe(9000);
      expect(p.overload).toBe(10);
    }
  });

  it('Task 2 #3: advanced mode 2-Twinborn 30-chip with bounds hits ov=[2,4] without maxOverloadReserve pruning', () => {
    const res = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        limitMode: 'advanced',
        modeBounds: {
          'Drone Mode': { minResonance: 3000, maxResonance: 4500, minOverload: 1, maxOverload: 2 },
          'Lightning Mode': { minResonance: 0, maxResonance: 15000, minOverload: 2, maxOverload: 4 },
        },
        fodderInventory: { Eternal: 6 },
        fodderStrategy: 'excess',
        chips: 30,
        speedMode: 'fast',
        runtimeProfile: 'miniapp',
      }),
    );
    expect(res.length).toBeGreaterThanOrEqual(1);
    const drone = res[0].parts.find((p) => p.mode === 'Drone Mode');
    const lightning = res[0].parts.find((p) => p.mode === 'Lightning Mode');
    expect(drone?.resonance).toBeGreaterThanOrEqual(3000);
    expect(drone?.resonance).toBeLessThanOrEqual(4500);
    expect(drone?.overload).toBe(2);
    expect(lightning?.overload).toBe(4);
  });

  it('Task 2 #4: 2-Twinborn 37-chip and 33-chip 6-Eternal hit intermediate multi-core overloads [5,7] and [3,7]', () => {
    const res37 = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        limitMode: 'basic',
        fodderInventory: { Eternal: 6 },
        fodderStrategy: 'excess',
        chips: 37,
        speedMode: 'fast',
        runtimeProfile: 'miniapp',
      }),
    );
    expect(res37.length).toBeGreaterThanOrEqual(1);
    const ovs37 = res37[0].parts.map((p) => p.overload).sort((a, b) => a - b);
    expect(ovs37).toEqual([5, 7]);

    const res33 = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        limitMode: 'basic',
        fodderInventory: { Eternal: 6 },
        fodderStrategy: 'excess',
        chips: 33,
        speedMode: 'fast',
        runtimeProfile: 'miniapp',
      }),
    );
    expect(res33.length).toBeGreaterThanOrEqual(1);
    const ovs33 = res33[0].parts.map((p) => p.overload).sort((a, b) => a - b);
    expect(ovs33).toEqual([3, 7]);
  });

  it('Task 2 #5: 6-Twinborn 120-chip miniapp/fast converges closely to web/fast without dropping high-overload buckets', () => {
    const loadout = createDefaultLoadout();
    const currentTechs = createDefaultTechPreset('A');
    const currentSkills = createDefaultSkillsState(currentTechs);
    const enabledModes: TechModeId[] = [
      'Drone Mode',
      'Drill Shot Mode',
      'Soccer Mode',
      'Lightning Mode',
      'Laser Mode',
      'Molotov Mode',
    ];
    const sharedReq: TechOptimizeRequest = {
      loadout,
      context: { ...DEFAULT_COMBAT_CONTEXT, calcMode: 'damage' },
      currentTechs,
      currentSkills,
      enabledModes,
      limitMode: 'basic',
      fodderInventory: { Eternal: 18, Legend: 12 },
      chips: 120,
      activeSkillLimit: 4,
      skillsMap: { 'Drill Shot Mode': 'disabled' },
      speedMode: 'fast',
      strategy: 'optimize',
      fodderStrategy: 'excess',
      topN: 3,
      runtimeProfile: 'miniapp',
    };

    const miniappRes = optimizeTechResonanceSync({ ...sharedReq, runtimeProfile: 'miniapp' });
    const webRes = optimizeTechResonanceSync({ ...sharedReq, runtimeProfile: 'web' });

    expect(miniappRes.length).toBeGreaterThanOrEqual(1);
    expect(webRes.length).toBeGreaterThanOrEqual(1);
    // 收敛至 5% 以内（修复前因高过载桶全丢退化 -46%）
    expect(miniappRes[0].score / webRes[0].score).toBeGreaterThanOrEqual(0.95);
  }, 20000);

  it('Task 2 #6: Twin Lance + Drone + Lightning (no Drill/Laser) selects Exo Bracer = false', () => {
    const res = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        chips: 12,
        currentSkills: {
          'Drone Mode': true,
          'Lightning Mode': true,
          'Energy Cube': true,
          'HP Bullet': true,
          'Exo Bracer': true,
          'Ammo Thruster': true,
          'HE Fuel': true,
        },
      }),
    );
    expect(res.length).toBeGreaterThanOrEqual(1);
    expect(res[0].passives['Exo Bracer']).toBe(false);
    expect(res[0].passives['Ammo Thruster']).toBe(true);
  });

  it('Task 3 #1: smart beats or ties excess and stays within 0.5% of optimal manual(k) on 150-chip 4-Twin and 96-chip 3-Twin', () => {
    const scenarios: Array<{
      name: string;
      req: TechOptimizeRequest;
    }> = [
      {
        name: '150-chip 4-Twin',
        req: makeBaseReq({
          enabledModes: ['Drone Mode', 'Soccer Mode', 'Lightning Mode', 'Laser Mode'],
          activeSkillLimit: 4,
          fodderInventory: { Eternal: 3, Legend4: 1, Legend2: 1, Legend: 8, Epic3: 2 },
          chips: 150,
          speedMode: 'normal',
          runtimeProfile: 'miniapp',
          topN: 3,
        }),
      },
      {
        name: '96-chip 3-Twin',
        req: makeBaseReq({
          enabledModes: ['Drone Mode', 'Lightning Mode', 'Laser Mode'],
          activeSkillLimit: 3,
          fodderInventory: { Legend: 9 },
          chips: 96,
          speedMode: 'normal',
          runtimeProfile: 'miniapp',
          topN: 3,
        }),
      },
    ];

    for (const sc of scenarios) {
      const excessRes = optimizeTechResonanceSync({ ...sc.req, fodderStrategy: 'excess' });
      const smartRes = optimizeTechResonanceSync({ ...sc.req, fodderStrategy: 'smart' });
      expect(excessRes.length).toBeGreaterThanOrEqual(1);
      expect(smartRes.length).toBeGreaterThanOrEqual(1);

      const twinCount = sc.req.enabledModes.length;
      const maxUseful = Math.min(
        getMaxLegend(sc.req.chips, twinCount),
        countAvailableLegends(sc.req.fodderInventory),
      );
      const uniquePoints = buildUniqueSmartReservePoints(sc.req.fodderInventory, twinCount, maxUseful);
      let bestManualScore = 0;
      for (const k of uniquePoints) {
        const manualRes = optimizeTechResonanceSync({
          ...sc.req,
          fodderStrategy: 'manual',
          reservedLegends: k,
        });
        if (manualRes.length > 0 && manualRes[0].score > bestManualScore) {
          bestManualScore = manualRes[0].score;
        }
      }

      expect(bestManualScore).toBeGreaterThan(0);
      expect(smartRes[0].score).toBeGreaterThanOrEqual(excessRes[0].score * (1 - 1e-9));
      const relGap = (bestManualScore - smartRes[0].score) / bestManualScore;
      expect(relGap).toBeLessThan(0.005);
    }
  }, 30000);

  it('Task 3 #2: buildUniqueSmartReservePoints deduplicates naturally overflowing Legend fodder', () => {
    // 2 Twinborn (6 slots), 6 Eternal + 10 Legend: all 10 Legends already overflow at r=0
    expect(buildUniqueSmartReservePoints({ Eternal: 6, Legend: 10 }, 2, 10)).toEqual([0]);
    // 2 Twinborn (6 slots), 5 Eternal + 10 Legend: r=0..9 keep 1 Legend in slot & 9 extra; r=10 leaves None & 10 extra
    expect(buildUniqueSmartReservePoints({ Eternal: 5, Legend: 10 }, 2, 10)).toEqual([0, 10]);
    // 2 Twinborn (6 slots), 3 Eternal + 6 Legend: 3 Legends overflow at r=0..3, then r=4,5,6 shrink slots
    expect(buildUniqueSmartReservePoints({ Eternal: 3, Legend: 6 }, 2, 6)).toEqual([0, 4, 5, 6]);
  });

  it('Task 3 #3: NaN / non-finite chips and activeSkillLimit safely return [] and getMaxLegend returns 0', () => {
    expect(getMaxLegend(Number.NaN, 3)).toBe(0);
    expect(getMaxLegend(45, Number.NaN)).toBe(0);
    expect(getMaxLegend(Number.POSITIVE_INFINITY, 3)).toBe(0);
    expect(optimizeTechResonanceSync(makeBaseReq({ chips: Number.NaN }))).toEqual([]);
    expect(optimizeTechResonanceSync(makeBaseReq({ activeSkillLimit: Number.NaN }))).toEqual([]);
    expect(optimizeTechResonanceSync(makeBaseReq({ chips: Number.POSITIVE_INFINITY }))).toEqual([]);
    expect(optimizeTechResonanceSync(makeBaseReq({ activeSkillLimit: Number.POSITIVE_INFINITY }))).toEqual([]);
  });

  it('Task 3 #4: smart mode always ends on percent === 100 (including no-trim path) and uses default normal+smart config', () => {
    const defaultCfg = createDefaultTechOptConfig();
    expect(defaultCfg.speedMode).toBe('normal');
    expect(defaultCfg.fodderStrategy).toBe('smart');

    // Case A: multi-probe smart mode (45 chips, 2 Twinborn, 3 Eternal + 5 Legend -> maxUseful > 0)
    const progNoTrim: TechOptimizeProgress[] = [];
    const resNoTrim = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        fodderInventory: { Eternal: 3, Legend: 5 },
        chips: 45,
        fodderStrategy: 'smart',
        speedMode: 'fast',
        onProgress: (p) => progNoTrim.push(p),
      }),
    );
    expect(resNoTrim.length).toBeGreaterThanOrEqual(1);
    expect(progNoTrim.length).toBeGreaterThan(0);
    expect(progNoTrim[progNoTrim.length - 1].percent).toBe(100);
    expect(progNoTrim[progNoTrim.length - 1].phase).toBe('compare');
    for (let i = 1; i < progNoTrim.length; i++) {
      expect(progNoTrim[i].percent).toBeGreaterThanOrEqual(progNoTrim[i - 1].percent);
    }

    // Verify stepText denominator matches actual probe count (last probe stepText has cur === total)
    const stepTexts = progNoTrim.map((p) => p.stepText).filter((s): s is string => Boolean(s));
    expect(stepTexts.length).toBeGreaterThan(0);
    const lastStepMatch = /^(\d+)\/(\d+)$/.exec(stepTexts[stepTexts.length - 1]);
    expect(lastStepMatch).not.toBeNull();
    expect(Number(lastStepMatch![1])).toBe(Number(lastStepMatch![2]));

    // Case B: single unique reserve point (natural overflow) degenerates cleanly and still ends at 100%
    const progSingle: TechOptimizeProgress[] = [];
    const resSingle = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        fodderInventory: { Eternal: 6, Legend: 10 },
        chips: 40,
        fodderStrategy: 'smart',
        speedMode: 'fast',
        onProgress: (p) => progSingle.push(p),
      }),
    );
    expect(resSingle.length).toBeGreaterThanOrEqual(1);
    expect(progSingle[progSingle.length - 1].percent).toBe(100);
    expect(progSingle.some((p) => Boolean(p.stepText))).toBe(false);
  });

  it('Perf #1: explicit transmuteCondition/transmuteEffect uses scalar fast path with <1e-12 parity vs evaluateLoadout', () => {
    const req = makeBaseReq();
    const loadout = createDefaultLoadout();
    loadout.Weapon = {
      ...loadout.Weapon,
      gearId: 'Twin Lance',
      e: 4,
      v: 4,
      c: 4,
      x: 5,
      transmuteCondition: 0,
      transmuteEffect: 1,
    };
    loadout.Boots = {
      ...loadout.Boots,
      gearId: 'Glacial Warboots',
      e: 4,
      v: 4,
      c: 2,
      x: 7,
      transmuteCondition: 1,
      transmuteEffect: 2,
    };
    const fastEval = createFastTechEvaluator(loadout, req.context, {});
    const twins = [
      fastEval.compileTech('Energy Guidance System', 'Drone Mode', 'Eternal', 1500, 0),
      fastEval.compileTech('Phase Driver', 'Lightning Mode', 'Eternal', 3000, 1),
      fastEval.compileTech('Exo-radicator', 'Laser Mode', 'Eternal', 300, 0),
    ];
    expect(fastEval.canUseScalarEnvelope(twins, 3, computeActiveSkillBits(['Drone Mode', 'Lightning Mode', 'Laser Mode']))).toBe(true);

    const activeSkills = ['Drone Mode', 'Lightning Mode', 'Laser Mode'] as const;
    const bits = computeActiveSkillBits(activeSkills);
    const tMask = computeTransmuteSkillMask(activeSkills);
    for (const [eb, at, hf, ec, hp] of [
      [true, true, true, true, true],
      [false, true, true, true, false],
    ] as const) {
      const fastScore = fastEval.evalFast(twins, 3, bits, tMask, eb, at, hf, ec, hp);
      const exactRes = evaluateLoadout(loadout, {
        ...req.context,
        activeSkills: [...activeSkills],
        accountProfile: {
          ...createEmptyAccountProfile(),
          settings: {
            calcMode: 'damage',
            revives: [...(req.context.revives ?? [0, 0, 0])],
          },
          techs: {
            'Energy Guidance System': { deployed: true, mode: 'Drone Mode', rarity: 'Eternal', resonance: 1500, overload: 0 },
            'Phase Driver': { deployed: true, mode: 'Lightning Mode', rarity: 'Eternal', resonance: 3000, overload: 1 },
            'Exo-radicator': { deployed: true, mode: 'Laser Mode', rarity: 'Eternal', resonance: 300, overload: 0 },
          },
          skills: {
            'Drone Mode': true,
            'Lightning Mode': true,
            'Laser Mode': true,
            'Exo Bracer': eb,
            'Ammo Thruster': at,
            'HE Fuel': hf,
            'Energy Cube': ec,
            'HP Bullet': hp,
          },
        },
      });
      const relErr = Math.abs(fastScore - exactRes.multiplier) / Math.max(1e-12, exactRes.multiplier);
      expect(relErr).toBeLessThan(1e-12);
    }
  });

  it('Perf #2: evalEnvelopeFast is a 100% sound upper bound across CFP42 crit buckets and overload intervals', () => {
    const req = makeBaseReq();
    const loadout = createDefaultLoadout();
    loadout.Weapon = { ...loadout.Weapon, gearId: 'Twin Lance', e: 5, v: 5, c: 10, x: 8 };
    loadout.Necklace = { ...loadout.Necklace, gearId: 'Judgment Necklace', e: 5, v: 5, c: 10, x: 8 };
    loadout.Gloves = { ...loadout.Gloves, gearId: 'Moonscar Bracer', e: 5, v: 5, c: 10, x: 8 };
    loadout.Armor = { ...loadout.Armor, gearId: 'Evervoid Armor', e: 5, v: 5, c: 10, x: 8 };
    loadout.Belt = { ...loadout.Belt, gearId: 'Stardust Sash', e: 5, v: 5, c: 10, x: 8 };
    loadout.Boots = { ...loadout.Boots, gearId: 'Glacial Warboots', e: 5, v: 5, c: 10, x: 8 };

    const fastEval = createFastTechEvaluator(loadout, req.context, {});
    const modes: TechModeId[] = ['Drone Mode', 'Drill Shot Mode', 'Soccer Mode', 'Lightning Mode', 'Laser Mode', 'Molotov Mode'];
    const twinsIds = [
      'Energy Guidance System',
      'Antimatter Maintainer',
      'Quantum Nanobot',
      'Phase Driver',
      'Exo-radicator',
      'Hi-Gravity Pulser',
    ] as const;
    const minTwins = twinsIds.map((id, i) => fastEval.compileTech(id, modes[i], 'Eternal', 15000, 0));
    const maxTwins = twinsIds.map((id, i) => fastEval.compileTech(id, modes[i], 'Eternal', 15000, 18));
    const activeSkills = ['Drone Mode', 'Soccer Mode', 'Lightning Mode', 'Laser Mode', 'Molotov Mode'] as const;
    const bits = computeActiveSkillBits(activeSkills);
    const tMask = computeTransmuteSkillMask(activeSkills);

    const ub = fastEval.evalEnvelopeFast(minTwins, maxTwins, 6, bits, tMask, true, true, true, true, true);
    for (const ovSample of [
      [0, 0, 0, 0, 0, 0],
      [18, 0, 0, 0, 0, 0],
      [3, 5, 2, 18, 4, 7],
      [18, 18, 18, 18, 18, 18],
    ]) {
      const concrete = twinsIds.map((id, i) =>
        fastEval.compileTech(id, modes[i], 'Eternal', 15000, ovSample[i]),
      );
      const val = fastEval.evalFast(concrete, 6, bits, tMask, true, true, true, true, true);
      expect(ub).toBeGreaterThanOrEqual(val * (1 - 1e-12));
    }
  });

  it('Perf #3: smart mode deduplicates equivalent canonical reserve states without extra probe steps', () => {
    const stepTexts: string[] = [];
    const res = optimizeTechResonanceSync(
      makeBaseReq({
        enabledModes: ['Drone Mode', 'Lightning Mode'],
        activeSkillLimit: 2,
        fodderInventory: { Eternal: 4, Legend: 6 },
        chips: 45,
        fodderStrategy: 'smart',
        speedMode: 'fast',
        onProgress: (p) => {
          if (p.stepText && !stepTexts.includes(p.stepText)) stepTexts.push(p.stepText);
        },
      }),
    );
    expect(res.length).toBeGreaterThanOrEqual(1);
    expect(stepTexts.length).toBeLessThanOrEqual(4);
  });
});

import { describe, expect, it } from 'vitest';
import {
  CUSTOM_SET_DEFINITIONS,
  DEFAULT_COMBAT_CONTEXT,
  aggregateTechsAndSkills,
  calcCooldownReduction,
  calcResonance,
  calcTechChipAndLegendCost,
  createEmptyAccountProfile,
  createEmptyMountsState,
  evaluateLoadout,
  evaluateSkillMarginalDeltas,
  getActiveSkillLimit,
  getCumulativeResonanceOverload,
  getLockedPassives,
  getOverloadLimitInfo,
  resolveAvailableActiveSkills,
  runGearCoreOptimizer,
  type CombatContext,
  type LoadoutMap,
  type MountBoardPlacement,
  type TechEntryConfig,
} from '../src/domains/damage-calc';
import {
  computeActiveSkillBits,
  computeTransmuteSkillMask,
  createFastTechEvaluator,
} from '../src/domains/damage-calc/optimizer/tech-fast-evaluator';

function allZeroSS(necklace: 'Judgment Necklace' | 'Voidwaker Emblem'): LoadoutMap {
  return {
    Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Necklace:
      necklace === 'Judgment Necklace'
        ? { slot: 'Necklace', gearId: 'Judgment Necklace', e: 0, v: 0, c: 0, x: 0, baseAf: 0 }
        : { slot: 'Necklace', gearId: 'Voidwaker Emblem', e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
    Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
  };
}

function expectRelClose(actual: number, expected: number, relTol = 1e-6): void {
  expect(Number.isFinite(actual)).toBe(true);
  const diff = Math.abs(actual - expected);
  const scale = Math.max(1, Math.abs(expected));
  expect(diff / scale).toBeLessThan(relTol);
}

describe('damage-calc tech & skills 1:1 sio-tools parity', () => {
  it('GV1: single Twinborn Drone Mode multiplier vs damage, chainOn/Off, inert passives in multiplier mode', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 5,
      },
    };
    const skills = {
      'Drone Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };

    const cd = calcCooldownReduction(skills, true);
    expect(cd).toBeCloseTo(1 / 0.52, 12);

    // 1a: multiplier mode, Drone ON
    const agg1a = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'multiplier',
      gameMode: 'lme',
    });
    expect(agg1a.globalStats).toEqual({
      skillDamage: 205,
      vulnerability: 60,
      weakened: 155,
      weakenedUptime: 1,
    });

    const ctx1a: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'multiplier',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'multiplier', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const res1a = evaluateLoadout(loadout, ctx1a);
    expectRelClose(res1a.multiplier, 57105014.736781456 / 130000);
    expect(res1a.calcMode).toBe('multiplier');
    expect(res1a.totalAtk).toBeCloseTo(349983.6, 6);

    // 1b: multiplier mode, toggle Drone Mode OFF -> drops vulnerability & weakenedUptime
    const skills1b = { ...skills, 'Drone Mode': false };
    const agg1b = aggregateTechsAndSkills({
      techs,
      skills: skills1b,
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'multiplier',
      gameMode: 'lme',
    });
    expect(agg1b.globalStats).toEqual({
      skillDamage: 205,
      weakened: 155,
    });
    const res1b = evaluateLoadout(loadout, {
      ...ctx1a,
      accountProfile: createEmptyAccountProfile({
        ...ctx1a.accountProfile,
        skills: skills1b,
      }),
    });
    expectRelClose(res1b.multiplier, 36950303.653211534 / 130000);

    const deltasMult = evaluateSkillMarginalDeltas(loadout, ctx1a, [
      'Drone Mode',
      'Energy Cube',
      'HP Bullet',
    ]);
    expect(deltasMult['Drone Mode']).toBe(-35.29);
    // 1c: Energy Cube is completely inert in multiplier mode
    expect(deltasMult['Energy Cube']).toBe(0);
    expect(deltasMult['HP Bullet']).toBe(-37.5);

    const res1c = evaluateLoadout(loadout, {
      ...ctx1a,
      accountProfile: createEmptyAccountProfile({
        ...ctx1a.accountProfile,
        skills: { ...skills, 'Energy Cube': false },
      }),
    });
    expectRelClose(res1c.multiplier, res1a.multiplier, 1e-12);

    // 1d: damage mode
    const agg1d = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'damage',
      gameMode: 'lme',
    });
    expectRelClose(agg1d.techCeDamage['Drone Mode'] ?? 0, 40306.7582052328);
    expectRelClose(agg1d.resonanceMultiplier, 40306.7582052328);

    const ctx1d: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const res1d = evaluateLoadout(loadout, ctx1d);
    expectRelClose(res1d.multiplier, 3051152000101.0596);
    expect(res1d.calcMode).toBe('damage');
    expect(res1d.totalAtk).toBeCloseTo(349983.6, 6);

    const deltasDmg = evaluateSkillMarginalDeltas(loadout, ctx1d, [
      'Drone Mode',
      'Energy Cube',
      'HP Bullet',
    ]);
    expect(deltasDmg['Drone Mode']).toBe(-88.29);
    expect(deltasDmg['Energy Cube']).toBe(-15.15);
    expect(deltasDmg['HP Bullet']).toBe(-37.5);
  });

  it('GV2: Lightning + Laser + Molotov nonlinear passive pooling & Voidwaker vs Judgment Necklace', () => {
    const techs: Record<string, TechEntryConfig> = {
      'Phase Driver': {
        deployed: true,
        mode: 'Lightning Mode',
        rarity: 'Eternal',
        resonance: 6000,
        overload: 6,
      },
      'Exo-radicator': {
        deployed: true,
        mode: 'Laser Mode',
        rarity: 'Eternal',
        resonance: 4500,
        overload: 4,
      },
      'Hi-Gravity Pulser': {
        deployed: true,
        mode: 'Molotov Mode',
        rarity: 'Legend',
        resonance: 2550,
        overload: 0,
      },
    };
    const skills = {
      'Lightning Mode': true,
      'Laser Mode': true,
      'Molotov Mode': true,
      'Energy Cube': true,
      'HP Bullet': true,
      'Exo Bracer': true,
      'Ammo Thruster': true,
      'HE Fuel': true,
    };

    // 2a: Voidwaker Emblem (evolvePassives = false)
    const cdVoid = calcCooldownReduction(skills, false);
    expect(cdVoid).toBeCloseTo(1 / 0.6, 12);

    const agg2a = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: false,
      cooldownReduction: cdVoid,
      calcMode: 'damage',
      gameMode: 'lme',
    });
    expect(agg2a.globalStats).toMatchObject({
      critRate: 30,
      critDamage: 350,
      skillDamage: 465,
      vulnerability: 225,
      shieldDamage: 40,
      poisoned: 95,
      poisonedUptime: 1,
      laceration: 85,
      lacerationUptime: 2,
    });
    expectRelClose(agg2a.resonanceMultiplier, 59772.55942728398);
    expectRelClose(agg2a.techCeDamage['Lightning Mode'] ?? 0, 34436.24778683657);
    expectRelClose(agg2a.techCeDamage['Laser Mode'] ?? 0, 13661.123977503818);
    expectRelClose(agg2a.techCeDamage['Molotov Mode'] ?? 0, 11675.187662943594);

    const ctx2a: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const res2a = evaluateLoadout(allZeroSS('Voidwaker Emblem'), ctx2a);
    expectRelClose(res2a.multiplier, 226512977365656.44);

    const deltas2a = evaluateSkillMarginalDeltas(allZeroSS('Voidwaker Emblem'), ctx2a, [
      'Lightning Mode',
      'Laser Mode',
      'Molotov Mode',
      'Energy Cube',
      'HP Bullet',
      'Exo Bracer',
      'Ammo Thruster',
      'HE Fuel',
    ]);
    expect(deltas2a['Lightning Mode']).toBe(-78.16);
    expect(deltas2a['Laser Mode']).toBe(-40.82);
    expect(deltas2a['Molotov Mode']).toBe(-59.46);
    expect(deltas2a['Energy Cube']).toBe(-31.71);
    expect(deltas2a['HP Bullet']).toBe(-33.33);
    // Turning OFF Exo Bracer / Ammo Thruster INCREASES Laser Mode damage
    expect(deltas2a['Exo Bracer']).toBe(10.27);
    expect(deltas2a['Ammo Thruster']).toBe(10.95);
    expect(deltas2a['HE Fuel']).toBe(-2.78);

    // 2b: Judgment Necklace (evolvePassives = true)
    const cdJudg = calcCooldownReduction(skills, true);
    expect(cdJudg).toBeCloseTo(1 / 0.52, 12);
    const agg2b = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: true,
      cooldownReduction: cdJudg,
      calcMode: 'damage',
      gameMode: 'lme',
    });
    expectRelClose(agg2b.techCeDamage['Lightning Mode'] ?? 0, 37065.47121334468);
    expectRelClose(agg2b.techCeDamage['Laser Mode'] ?? 0, 12563.448597754672);
    expectRelClose(agg2b.techCeDamage['Molotov Mode'] ?? 0, 11675.187662943594);

    const res2b = evaluateLoadout(allZeroSS('Judgment Necklace'), ctx2a);
    expectRelClose(res2b.multiplier, 127840137251945.08);
  });

  it('GV3: Twinborn implicit opposite-mode base tech injection (Forcefield->Drone, Brick->Molotov, Drill Shot->Rocket)', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Forcefield Mode',
        rarity: 'Eternal',
        resonance: 1650,
        overload: 0,
      },
      'Hi-Gravity Pulser': {
        deployed: true,
        mode: 'Brick Mode',
        rarity: 'Eternal',
        resonance: 1650,
        overload: 0,
      },
      'Antimatter Maintainer': {
        deployed: true,
        mode: 'Drill Shot Mode',
        rarity: 'Legend',
        resonance: 900,
        overload: 0,
      },
    };
    const skills = {
      'Forcefield Mode': true,
      'Brick Mode': true,
      'Drill Shot Mode': true,
      Drone: true,
      Molotov: true,
      Rocket: false,
      'Energy Cube': true,
      'HP Bullet': true,
      'HE Fuel': true,
    };

    expect(resolveAvailableActiveSkills(techs)).toEqual([
      'Forcefield Mode',
      'Brick Mode',
      'Drill Shot Mode',
      'Drone',
      'Rocket',
      'Molotov',
    ]);

    const cd = calcCooldownReduction(skills, true);
    const agg3a = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'damage',
      gameMode: 'lme',
    });
    expect(agg3a.globalStats).toMatchObject({
      critRate: 45,
      critDamage: 395,
      skillDamage: 170,
      vulnerability: 50,
      shieldDamage: 65,
      weakened: 100,
      weakenedUptime: 1,
      chilledUptime: 1,
      laceration: 30,
      damageBoss: 15,
    });
    expectRelClose(agg3a.globalStats.chilled ?? 0, 97.15);
    expectRelClose(agg3a.resonanceMultiplier, 36042.644559562024);
    expectRelClose(agg3a.techCeDamage['Forcefield Mode'] ?? 0, 4804.36775);
    expectRelClose(agg3a.techCeDamage['Brick Mode'] ?? 0, 8962.80546687741);
    expectRelClose(agg3a.techCeDamage['Drill Shot Mode'] ?? 0, 7646.8308);
    expectRelClose(agg3a.techCeDamage.Drone ?? 0, 10112.1359273);
    expectRelClose(agg3a.techCeDamage.Molotov ?? 0, 4516.504615384614);

    const ctx3a: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const res3a = evaluateLoadout(loadout, ctx3a);
    expectRelClose(res3a.multiplier, 19075100980443.625);

    const deltas3 = evaluateSkillMarginalDeltas(loadout, ctx3a, ['Molotov', 'Drone', 'Rocket']);
    expect(deltas3.Molotov).toBe(-17.72);
    expect(deltas3.Drone).toBe(-22.18);
    expect(deltas3.Rocket).toBe(3.93);

    // 3b: Molotov OFF drops vulnerability by -10
    const agg3b = aggregateTechsAndSkills({
      techs,
      skills: { ...skills, Molotov: false },
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'damage',
      gameMode: 'lme',
    });
    expect(agg3b.globalStats.vulnerability).toBe(40);
    const res3b = evaluateLoadout(loadout, {
      ...ctx3a,
      accountProfile: createEmptyAccountProfile({
        ...ctx3a.accountProfile,
        skills: { ...skills, Molotov: false },
      }),
    });
    expectRelClose(res3b.multiplier, 15695721707989.293);

    // 3c: Drone OFF
    const res3c = evaluateLoadout(loadout, {
      ...ctx3a,
      accountProfile: createEmptyAccountProfile({
        ...ctx3a.accountProfile,
        skills: { ...skills, Drone: false },
      }),
    });
    expectRelClose(res3c.multiplier, 14844900109955.76);

    // 3d: Rocket ON -> synthetic Hi-Maintainer activates
    const agg3d = aggregateTechsAndSkills({
      techs,
      skills: { ...skills, Rocket: true },
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'damage',
      gameMode: 'lme',
    });
    expectRelClose(agg3d.techCeDamage.Rocket ?? 0, 1826.5384615384614);
    const res3d = evaluateLoadout(loadout, {
      ...ctx3a,
      accountProfile: createEmptyAccountProfile({
        ...ctx3a.accountProfile,
        skills: { ...skills, Rocket: true },
      }),
    });
    expectRelClose(res3d.multiplier, 19824713102667.12);
  });

  it('GV4: Equipment Transmute Lv6 10s-CD automatic linkage via activeSkills', () => {
    const loadout4a: LoadoutMap = {
      Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 4, v: 4, c: 4, x: 6, baseAf: 0, transmuteEffect: 0 },
      Necklace: { slot: 'Necklace', gearId: 'Judgment Necklace', e: 4, v: 4, c: 4, x: 0, baseAf: 0 },
      Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 4, v: 4, c: 4, x: 6, baseAf: 0, transmuteEffect: 0 },
      Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 4, v: 4, c: 4, x: 0, baseAf: 0 },
      Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 4, v: 4, c: 4, x: 0, baseAf: 0 },
      Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 4, v: 4, c: 4, x: 6, baseAf: 0, transmuteEffect: 0 },
    };

    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': { deployed: true, mode: 'Drone Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
      'Exo-radicator': { deployed: true, mode: 'Laser Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
      'Hi-Gravity Pulser': { deployed: true, mode: 'Molotov Mode', rarity: 'Eternal', resonance: 900, overload: 0 },
    };
    const skills = {
      'Drone Mode': true,
      'Laser Mode': true,
      'Molotov Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };

    const ctx4: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'multiplier',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'multiplier', revives: [0, 0, 0] },
        externalBaseStats: { critRate: 100 },
        techs,
        skills,
      }),
    };

    // 4a: Lv6 10s-CD conditions automatically selected (Weapon cond=3, Gloves cond=3, Boots cond=3)
    const res4a = evaluateLoadout(loadout4a, ctx4);
    expect(res4a.transmuteAssignments.Weapon).toEqual({ effectIndex: 0, conditionIndex: 3 });
    expect(res4a.transmuteAssignments.Gloves).toEqual({ effectIndex: 0, conditionIndex: 3 });
    expect(res4a.transmuteAssignments.Boots).toEqual({ effectIndex: 0, conditionIndex: 3 });
    expect(res4a.finalStats.damageTransmute).toBeCloseTo(42.9, 6);
    expect(res4a.finalStats.chilled).toBeCloseTo(595.5, 6);
    expectRelClose(res4a.multiplier, 64021377966.083885 / 130000);

    // 4b: 15s-CD fallback (Weapon cond=0, Gloves cond=2, Boots cond=0)
    const loadout4b: LoadoutMap = {
      ...loadout4a,
      Weapon: { ...loadout4a.Weapon, transmuteCondition: 0 },
      Gloves: { ...loadout4a.Gloves, transmuteCondition: 2 },
      Boots: { ...loadout4a.Boots, transmuteCondition: 0 },
    };
    const res4b = evaluateLoadout(loadout4b, ctx4);
    expect(res4b.transmuteAssignments.Weapon).toEqual({ effectIndex: 0, conditionIndex: 0 });
    expect(res4b.transmuteAssignments.Gloves).toEqual({ effectIndex: 0, conditionIndex: 2 });
    expect(res4b.transmuteAssignments.Boots).toEqual({ effectIndex: 0, conditionIndex: 0 });
    expect(res4b.finalStats.damageTransmute).toBeCloseTo(37.65, 6);
    expect(res4b.finalStats.chilled).toBeCloseTo(534.25, 6);
    expectRelClose(res4b.multiplier, 57609927182.04648 / 130000);
    const lossPct = ((res4b.multiplier - res4a.multiplier) / res4a.multiplier) * 100;
    expect(lossPct).toBeCloseTo(-10.0145, 3);

    // Also verify automatic fallback to 15s-CD when Lv6 skills are disabled
    const resNoLv6Skills = evaluateLoadout(loadout4a, {
      ...ctx4,
      accountProfile: createEmptyAccountProfile({
        ...ctx4.accountProfile,
        skills: { 'HP Bullet': true, 'Energy Cube': true },
      }),
    });
    expect(resNoLv6Skills.transmuteAssignments.Weapon?.conditionIndex).toBe(0);
    expect(resNoLv6Skills.transmuteAssignments.Gloves?.conditionIndex).toBe(2);
    expect(resNoLv6Skills.transmuteAssignments.Boots?.conditionIndex).toBe(0);
    expect(resNoLv6Skills.finalStats.damageTransmute).toBeCloseTo(37.65, 6);
  });

  it('GV5: Drill Shot Mode 180s ramp chilled + Soccer Mode + EE shark boss scale & Omnipower', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Antimatter Maintainer': {
        deployed: true,
        mode: 'Drill Shot Mode',
        rarity: 'Eternal',
        resonance: 13500,
        overload: 12,
      },
      'Quantum Nanobot': {
        deployed: true,
        mode: 'Soccer Mode',
        rarity: 'Eternal',
        resonance: 7500,
        overload: 0,
      },
      'Phase Driver': {
        deployed: true,
        mode: 'Lightning Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 0,
      },
    };
    const skills = {
      'Drill Shot Mode': true,
      'Soccer Mode': true,
      'Lightning Mode': true,
      'Energy Cube': true,
      'Ammo Thruster': true,
      'HP Bullet': true,
    };

    const cd = calcCooldownReduction(skills, true);

    // 5a: EE mode with shark boss (0.4x Lightning) & Omnipower Drill Shot Mode (1.5x)
    const agg5a = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'damage',
      gameMode: 'ee',
      eeBoss: 'shark',
      eeSkills: [0, 0],
      eeOmnipower: 'Drill Shot Mode',
    });
    expect(agg5a.globalStats).toMatchObject({
      critDamage: 570,
      skillDamage: 150,
      vulnerability: 55,
      shieldDamage: 290,
      chilledUptime: 2,
      laceration: 95,
    });
    expectRelClose(agg5a.globalStats.chilled ?? 0, 367.15);
    expectRelClose(agg5a.resonanceMultiplier, 119876.20667824365);
    expectRelClose(agg5a.techCeDamage['Drill Shot Mode'] ?? 0, 100654.20154676249);
    expectRelClose(agg5a.techCeDamage['Soccer Mode'] ?? 0, 11403.002997897433);
    expectRelClose(agg5a.techCeDamage['Lightning Mode'] ?? 0, 7819.002133583728);

    const ctx5a: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      gameMode: 'ee',
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: 'ee',
          eeBoss: 'shark',
          eeSkills: [0, 0],
          eeOmnipower: 'Drill Shot Mode',
          atkBase: 120000,
          atkFinal: 10000,
          maxGear: 230,
        },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const res5a = evaluateLoadout(loadout, ctx5a);
    expectRelClose(res5a.multiplier, 104232878608749.47);

    // 5b: LME mode (no Omnipower, no shark scale)
    const agg5b = aggregateTechsAndSkills({
      techs,
      skills,
      evolvePassives: true,
      cooldownReduction: cd,
      calcMode: 'damage',
      gameMode: 'lme',
      eeBoss: 'normal',
      eeOmnipower: '',
    });
    expectRelClose(agg5b.techCeDamage['Drill Shot Mode'] ?? 0, 67102.801031175);
    expectRelClose(agg5b.techCeDamage['Soccer Mode'] ?? 0, 11403.002997897433);
    expectRelClose(agg5b.techCeDamage['Lightning Mode'] ?? 0, 19547.505333959318);

    const ctx5b: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      gameMode: 'lme',
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: 'lme',
          eeBoss: 'normal',
          eeOmnipower: '',
          atkBase: 120000,
          atkFinal: 10000,
          maxGear: 230,
        },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const res5b = evaluateLoadout(loadout, ctx5b);
    expectRelClose(res5b.multiplier, 101337258818199.33);
  });

  it('Review Focus #1: Energy Cube OFF / empty techs keep cooldownReduction=1.0 and finite positive output', () => {
    expect(calcCooldownReduction({}, false)).toBe(1);
    expect(calcCooldownReduction({}, true)).toBe(1);
    const res = evaluateLoadout(allZeroSS('Judgment Necklace'), {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
      }),
    });
    expect(Number.isFinite(res.multiplier) && res.multiplier > 0).toBe(true);
  });

  it('Review Focus #2: 450-resonance passive-unlock boundary (449 locked vs 450 unlocked) & HP Bullet dual-mode', () => {
    const locked449 = getLockedPassives(
      { 'Exo-radicator': { deployed: true, mode: 'Laser Mode', rarity: 'Eternal', resonance: 449 } },
      { 'Laser Mode': true }
    );
    const locked450 = getLockedPassives(
      { 'Exo-radicator': { deployed: true, mode: 'Laser Mode', rarity: 'Eternal', resonance: 450 } },
      { 'Laser Mode': true }
    );
    expect(locked449.has('Energy Cube')).toBe(true);
    expect(locked450.has('Energy Cube')).toBe(false);

    // Guardian Mode & Durian Mode also unlock at 450; Lightning Mode does NOT unlock at 450+
    expect(
      getLockedPassives(
        { 'Exo-radicator': { deployed: true, mode: 'Guardian Mode', rarity: 'Eternal', resonance: 449 } },
        { 'Guardian Mode': true }
      ).has('Exo Bracer')
    ).toBe(true);
    expect(
      getLockedPassives(
        { 'Exo-radicator': { deployed: true, mode: 'Guardian Mode', rarity: 'Eternal', resonance: 450 } },
        { 'Guardian Mode': true }
      ).has('Exo Bracer')
    ).toBe(false);
    expect(
      getLockedPassives(
        { 'Quantum Nanobot': { deployed: true, mode: 'Durian Mode', rarity: 'Eternal', resonance: 450 } },
        { 'Durian Mode': true }
      ).has('HE Fuel')
    ).toBe(false);
    expect(
      getLockedPassives(
        { 'Phase Driver': { deployed: true, mode: 'Lightning Mode', rarity: 'Eternal', resonance: 15000 } },
        { 'Lightning Mode': true }
      ).has('Energy Cube')
    ).toBe(true);

    // HP Bullet applies 1.5x (Voidwaker) and 1.6x (Judgment) in BOTH multiplier and damage modes
    for (const calcMode of ['multiplier', 'damage'] as const) {
      for (const [neck, factor] of [
        ['Voidwaker Emblem', 1.5],
        ['Judgment Necklace', 1.6],
      ] as const) {
        const baseRes = evaluateLoadout(allZeroSS(neck), {
          ...DEFAULT_COMBAT_CONTEXT,
          calcMode,
          accountProfile: createEmptyAccountProfile({
            settings: { calcMode, revives: [0, 0, 0] },
            skills: {},
          }),
        });
        const hpbRes = evaluateLoadout(allZeroSS(neck), {
          ...DEFAULT_COMBAT_CONTEXT,
          calcMode,
          accountProfile: createEmptyAccountProfile({
            settings: { calcMode, revives: [0, 0, 0] },
            skills: { 'HP Bullet': true },
          }),
        });
        expect(hpbRes.multiplier / baseRes.multiplier).toBeCloseTo(factor, 10);
      }
    }
  });

  it('helper utilities: calcResonance, overload limits, chip/legend cost, active skill limits & NaN guard', () => {
    expect(calcResonance(['Eternal', 'Eternal', 'Eternal'], 5)).toBe(15000);
    expect(calcResonance(['Legend4', 'Legend', 'Epic3'], 2.4)).toBe(Math.round((850 + 300 + 200) * 2.4));

    expect(getOverloadLimitInfo(2999)).toEqual({ max: 0, nextRes: 3000, nextMax: 1 });
    expect(getOverloadLimitInfo(3000)).toEqual({ max: 1, nextRes: 3500, nextMax: 2 });
    expect(getOverloadLimitInfo(6000)).toEqual({ max: 7, nextRes: 7000, nextMax: 8 });
    expect(getOverloadLimitInfo(14000)).toEqual({ max: 15, nextRes: 15000, nextMax: 18 });
    expect(getOverloadLimitInfo(15000)).toEqual({ max: 18, nextRes: null, nextMax: null });

    expect(
      calcTechChipAndLegendCost({
        'Energy Guidance System': {
          deployed: true,
          mode: 'Drone Mode',
          multChips: 36,
          overload: 13,
          manualAssist: true,
        },
        'Energy Diffuser': {
          deployed: true,
          mode: 'Molotov',
          multChips: 60,
          manualAssist: true,
        },
        'Phase Driver': {
          deployed: false,
          multChips: 90,
          overload: 18,
        },
      })
    ).toEqual({
      chips: 36 + 35 + 60,
      extraLegends: 1 + 1,
    });

    expect(getActiveSkillLimit()).toBe(5);
    expect(getActiveSkillLimit({ mainHero: 'Master Yang' })).toBe(4);
    expect(getActiveSkillLimit({ mainHero: 'Taloxa' }, { Taloxa: { stars: 11 } })).toBe(4);
    expect(getActiveSkillLimit({ mainHero: 'Taloxa' }, { Taloxa: { stars: 12 } })).toBe(5);
    expect(
      getActiveSkillLimit({ mainHero: 'Common', teamwork: { slot1: 'Taloxa' } }, { Taloxa: { stars: 12 } })
    ).toBe(6);

    // Task 1 polish: NaN overloadLevel must not sum all 18 levels
    expect(getCumulativeResonanceOverload('Lightning Mode', Number.NaN)).toEqual({
      mult: 0,
      h1: 0,
      h2: 0,
      h3: 0,
      h4: 0,
      h5: 0,
    });
  });

  it('gear-core-optimizer preserves Judgment Necklace vs Voidwaker Emblem evolvePassives parity in damage mode', () => {
    const techs: Record<string, TechEntryConfig> = {
      'Phase Driver': {
        deployed: true,
        mode: 'Lightning Mode',
        rarity: 'Eternal',
        resonance: 6000,
        overload: 6,
      },
      'Exo-radicator': {
        deployed: true,
        mode: 'Laser Mode',
        rarity: 'Eternal',
        resonance: 4500,
        overload: 4,
      },
      'Hi-Gravity Pulser': {
        deployed: true,
        mode: 'Molotov Mode',
        rarity: 'Legend',
        resonance: 2550,
        overload: 0,
      },
    };
    const skills = {
      'Lightning Mode': true,
      'Laser Mode': true,
      'Molotov Mode': true,
      'Energy Cube': true,
      'HP Bullet': true,
      'Exo Bracer': true,
      'Ammo Thruster': true,
      'HE Fuel': true,
    };

    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };

    const optRes = runGearCoreOptimizer({
      currentLoadout: allZeroSS('Judgment Necklace'),
      context: ctx,
      budget: {
        relicCores: 4,
        transmuteCores: 0,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      slotRules: {
        Necklace: { allowAutoCompareS: true },
      },
      topN: 3,
      generateCurve: false,
    });

    expect(optRes.topBuilds.length).toBeGreaterThan(0);
    for (const build of optRes.topBuilds) {
      const reEvaluated = evaluateLoadout(build.loadout, ctx);
      expect(build.multiplier).toBeCloseTo(reEvaluated.multiplier, 6);
    }
  });
});

describe('tech-fast-evaluator 1:1 parity with evaluateLoadout', () => {
  function evalFastSingle(
    loadout: LoadoutMap,
    ctx: CombatContext,
    twinTechs: Record<string, TechEntryConfig>,
    fixedBaseTechs: Record<string, TechEntryConfig>,
    activeSkills: readonly string[],
    passives: { eb?: boolean; at?: boolean; hf?: boolean; ec?: boolean; hp?: boolean },
  ): number {
    const evaluator = createFastTechEvaluator(loadout, ctx, fixedBaseTechs);
    const compiledTwins = Object.entries(twinTechs)
      .filter(([, cfg]) => cfg.deployed)
      .map(([techId, cfg]) =>
        evaluator.compileTech(
          techId as Parameters<typeof evaluator.compileTech>[0],
          cfg.mode as Parameters<typeof evaluator.compileTech>[1],
          cfg.rarity === 'Eternal' ? 'Eternal' : 'Legend',
          cfg.resonance ?? 0,
          cfg.overload ?? 0,
        ),
      );
    const activeBits = computeActiveSkillBits(activeSkills);
    const transmuteMask = computeTransmuteSkillMask(activeSkills);
    return evaluator.evalFast(
      compiledTwins,
      compiledTwins.length,
      activeBits,
      transmuteMask,
      Boolean(passives.eb),
      Boolean(passives.at),
      Boolean(passives.hf),
      Boolean(passives.ec),
      Boolean(passives.hp),
    );
  }

  it('T1: Taloxa teamwork slot truncation & mainHero filtering match hero-eval', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 0,
      },
    };
    const skills = {
      'Drone Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };

    // Case 1a: mainHero 8★ unlocks only 1 teamwork slot -> Taloxa at slot2 is truncated out
    const ctxTruncated: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: 'lme',
          atkBase: 120000,
          atkFinal: 10000,
          maxGear: 230,
          mainHero: 'Master Yang',
          teamwork: { slot1: 'King', slot2: 'Taloxa' },
        },
        heroes: {
          'Master Yang': { stars: 8, level: 120 },
          King: { stars: 10, level: 120 },
          Taloxa: { stars: 12, level: 120 },
        },
        externalBaseStats: { laceration: 120 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const fastTrunc = evalFastSingle(loadout, ctxTruncated, techs, {}, ['Drone Mode'], {
      ec: true,
      hp: true,
    });
    const fullTrunc = evaluateLoadout(loadout, ctxTruncated).multiplier;
    expectRelClose(fastTrunc, fullTrunc, 1e-11);

    // Case 1b: mainHero duplicated in slot1 is filtered first -> Taloxa moves into slot 0 and activates
    const ctxFiltered: CombatContext = {
      ...ctxTruncated,
      accountProfile: createEmptyAccountProfile({
        ...ctxTruncated.accountProfile,
        meta: {
          ...ctxTruncated.accountProfile!.meta,
          teamwork: { slot1: 'Master Yang', slot2: 'Taloxa' },
        },
      }),
    };
    const fastFilt = evalFastSingle(loadout, ctxFiltered, techs, {}, ['Drone Mode'], {
      ec: true,
      hp: true,
    });
    const fullFilt = evaluateLoadout(loadout, ctxFiltered).multiplier;
    expectRelClose(fastFilt, fullFilt, 1e-11);
    expect(fastFilt).toBeGreaterThan(fastTrunc);
  });

  it('T2: evalSlowFallback populates workRt.activeSkills for explicit transmuteCondition skill check', () => {
    const loadout: LoadoutMap = {
      ...allZeroSS('Judgment Necklace'),
      Weapon: {
        slot: 'Weapon',
        gearId: 'Twin Lance',
        e: 4,
        v: 4,
        c: 4,
        x: 6,
        baseAf: 0,
        transmuteCondition: 3, // Lv6 10s-CD condition requiring Drone Mode / Drone
      },
    };
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 0,
      },
    };
    const skills = {
      'Drone Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        externalBaseStats: { critRate: 100 },
        techs,
        skills,
      }),
    };
    const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode'], {
      ec: true,
      hp: true,
    });
    const fullVal = evaluateLoadout(loadout, ctx).multiplier;
    expectRelClose(fastVal, fullVal, 1e-11);
  });

  it('T3: fast scalar path applies 1.33x custom-set upgrade to supreme collectibles at 8+ stars', () => {
    const loadout: LoadoutMap = {
      ...allZeroSS('Judgment Necklace'),
      Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 4, v: 4, c: 4, x: 5, baseAf: 0 },
      Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 4, v: 4, c: 4, x: 5, baseAf: 0 },
    };
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 0,
      },
    };
    const skills = {
      'Drone Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };
    const set0Size = CUSTOM_SET_DEFINITIONS[0].size;
    const customCols = [
      'Ultimate Infinite Source',
      'Gravity Singularity',
      ...Array.from({ length: Math.max(0, set0Size - 2) }, (_, i) => `DummyCol_${i}`),
    ];
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        collectibles: {
          'Ultimate Infinite Source': { stars: 8 },
          'Gravity Singularity': { stars: 8 },
        },
        customSets: {
          '0': { level: 2, collectibles: customCols },
        },
        techs,
        skills,
      }),
    };
    const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode'], {
      ec: true,
      hp: true,
    });
    const fullVal = evaluateLoadout(loadout, ctx).multiplier;
    expectRelClose(fastVal, fullVal, 1e-11);
  });

  it('T4: board Doomsteed 8-line poisoned 160-multiple boss bonus delta in fast & fallback paths (incl. lme2 debuffs)', () => {
    const placements: MountBoardPlacement[] = [];
    let partIdx = 0;
    for (let row = 0; row < 8; row++) {
      for (const col of [0, 4, 8]) {
        placements.push({
          id: `ds_p_${partIdx++}`,
          mountId: 'Doomsteed',
          shape: 'I',
          quality: 'green',
          // Put 8 parts with poisoned (8 * 10 = 80) + Doomsteed lines 1/3/6/7 (200) = 280 base poisoned
          // Without tech: floor(280 / 160) * 5 = 5% damageBoss
          // With Lightning Mode (+95 poisoned) -> 375 -> floor(375 / 160) * 5 = 10% (+5% delta)
          stat: partIdx <= 8 ? 'poisoned' : 'critDamage',
          row,
          col,
          rotation: 0,
        });
      }
    }
    const mountsConfig = createEmptyMountsState();
    mountsConfig.activeMountId = 'Doomsteed';
    mountsConfig.mounts.Doomsteed = {
      enabled: true,
      stars: 8,
      source: 'board',
      placements,
    };

    const twinTechs: Record<string, TechEntryConfig> = {
      'Phase Driver': {
        deployed: true,
        mode: 'Lightning Mode',
        rarity: 'Eternal',
        resonance: 6000,
        overload: 6,
      },
      'Hi-Gravity Pulser': {
        deployed: true,
        mode: 'Molotov Mode',
        rarity: 'Legend',
        resonance: 2550,
        overload: 0,
      },
    };
    const skills = {
      'Lightning Mode': true,
      'Molotov Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };

    // Fast scalar path in lme2 with negative lmeStatsOverrides.poisoned & positive externalBaseStats.poisoned
    const loadoutFast = allZeroSS('Judgment Necklace');
    const ctxLme2: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      gameMode: 'lme2',
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme2', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        mountsConfig,
        externalBaseStats: { poisoned: 100 },
        lmeStatsOverrides: { poisoned: -200 },
        techs: twinTechs,
        skills,
      }),
    };
    const fastScalar = evalFastSingle(
      loadoutFast,
      ctxLme2,
      twinTechs,
      {},
      ['Lightning Mode', 'Molotov Mode'],
      { ec: true, hp: true },
    );
    const fullLme2 = evaluateLoadout(loadoutFast, ctxLme2).multiplier;
    expectRelClose(fastScalar, fullLme2, 1e-11);

    // Slow fallback path (forced via explicit transmuteCondition)
    const loadoutFallback: LoadoutMap = {
      ...loadoutFast,
      Weapon: {
        slot: 'Weapon',
        gearId: 'Twin Lance',
        e: 4,
        v: 4,
        c: 4,
        x: 5,
        baseAf: 0,
        transmuteCondition: 0,
      },
    };
    const fastFallback = evalFastSingle(
      loadoutFallback,
      ctxLme2,
      twinTechs,
      {},
      ['Lightning Mode', 'Molotov Mode'],
      { ec: true, hp: true },
    );
    const fullFallback = evaluateLoadout(loadoutFallback, ctxLme2).multiplier;
    expectRelClose(fastFallback, fullFallback, 1e-11);
  });

  it('T5: hasExplicitTransmute detects transmuteEffect and routes to fallback honoring pinned debuff', () => {
    const loadout: LoadoutMap = {
      ...allZeroSS('Judgment Necklace'),
      Weapon: {
        slot: 'Weapon',
        gearId: 'Twin Lance',
        e: 4,
        v: 4,
        c: 4,
        x: 7,
        baseAf: 0,
        transmuteEffect: 1, // force poisoned (uptime=0) even when chilled has uptime=1
      },
    };
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 0,
      },
    };
    const skills = {
      'Drone Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        externalBaseStats: {
          chilledUptime: 1,
          poisonedUptime: -5,
          weakenedUptime: -5,
        },
        techs,
        skills,
      }),
    };
    const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode'], {
      ec: true,
      hp: true,
    });
    const fullVal = evaluateLoadout(loadout, ctx).multiplier;
    expectRelClose(fastVal, fullVal, 1e-11);
  });

  it('T6: external cooldownReduction parity with evaluateLoadout for ssWeapon passive pooling', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 3000,
        overload: 5,
      },
    };

    for (const ecOn of [false, true]) {
      const skills = {
        'Drone Mode': true,
        'HP Bullet': true,
        'Energy Cube': ecOn,
      };
      const ctx: CombatContext = {
        ...DEFAULT_COMBAT_CONTEXT,
        calcMode: 'damage',
        accountProfile: createEmptyAccountProfile({
          meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
          settings: { calcMode: 'damage', revives: [0, 0, 0] },
          externalBaseStats: { cooldownReduction: 2 },
          techs,
          skills,
        }),
      };
      const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode'], {
        ec: ecOn,
        hp: true,
      });
      const fullVal = evaluateLoadout(loadout, ctx).multiplier;
      expectRelClose(fastVal, fullVal, 1e-11);
    }
  });

  it('T7: 4 alt twinborn modes (Rocket/Durian/Boomerang/Guardian) + high overload Lv13..18 parity', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Antimatter Maintainer': {
        deployed: true,
        mode: 'Rocket Mode',
        rarity: 'Eternal',
        resonance: 12000,
        overload: 13,
      },
      'Quantum Nanobot': {
        deployed: true,
        mode: 'Durian Mode',
        rarity: 'Eternal',
        resonance: 13000,
        overload: 14,
      },
      'Phase Driver': {
        deployed: true,
        mode: 'Boomerang Mode',
        rarity: 'Eternal',
        resonance: 14000,
        overload: 15,
      },
      'Exo-radicator': {
        deployed: true,
        mode: 'Guardian Mode',
        rarity: 'Eternal',
        resonance: 15000,
        overload: 18,
      },
    };
    const activeSkills: ActiveSkillId[] = [
      'Rocket Mode',
      'Durian Mode',
      'Boomerang Mode',
      'Guardian Mode',
    ];
    const skills: Record<string, boolean> = {
      'Rocket Mode': true,
      'Durian Mode': true,
      'Boomerang Mode': true,
      'Guardian Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
      'Exo Bracer': true,
      'Ammo Thruster': true,
      'HE Fuel': true,
    };
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const fastVal = evalFastSingle(loadout, ctx, techs, {}, activeSkills, {
      eb: true,
      at: true,
      hf: true,
      ec: true,
      hp: true,
    });
    const fullVal = evaluateLoadout(loadout, ctx).multiplier;
    expectRelClose(fastVal, fullVal, 1e-11);
  });

  it('T8: lme2 negative debuff overrides across transmute allocation parity', () => {
    const loadout = allZeroSS('Judgment Necklace');
    loadout.Weapon = { ...loadout.Weapon, x: 9 };
    loadout.Boots = { ...loadout.Boots, x: 9 };
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 9000,
        overload: 10,
      },
      'Antimatter Maintainer': {
        deployed: true,
        mode: 'Rocket Mode',
        rarity: 'Eternal',
        resonance: 6000,
        overload: 7,
      },
    };
    const skills = {
      'Drone Mode': true,
      'Rocket Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      gameMode: 'lme2',
      calcMode: 'damage',
      lmeStatsOverrides: {
        critRate: -60,
        critDamage: -150,
        skillDamage: -80,
        poisoned: -120,
        chilled: -90,
        weakened: -100,
      },
      accountProfile: createEmptyAccountProfile({
        meta: { gameMode: 'lme', atkBase: 120000, atkFinal: 10000, maxGear: 230 },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs,
        skills,
      }),
    };
    const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode', 'Rocket Mode'], {
      ec: true,
      hp: true,
    });
    const fullVal = evaluateLoadout(loadout, ctx).multiplier;
    expectRelClose(fastVal, fullVal, 1e-11);
  });

  it('T9: EE other bosses (boar/mechascout/soldier) damage scaling parity', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 6000,
        overload: 7,
      },
      'Phase Driver': {
        deployed: true,
        mode: 'Lightning Mode',
        rarity: 'Eternal',
        resonance: 6000,
        overload: 7,
      },
    };
    const skills = {
      'Drone Mode': true,
      'Lightning Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };
    for (const eeBoss of ['boar', 'mechascout', 'soldier'] as const) {
      const ctx: CombatContext = {
        ...DEFAULT_COMBAT_CONTEXT,
        gameMode: 'ee',
        calcMode: 'damage',
        accountProfile: createEmptyAccountProfile({
          meta: { gameMode: 'ee', eeBoss, atkBase: 120000, atkFinal: 10000, maxGear: 230 },
          settings: { calcMode: 'damage', revives: [0, 0, 0] },
          techs,
          skills,
        }),
      };
      const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode', 'Lightning Mode'], {
        ec: true,
        hp: true,
      });
      const fullVal = evaluateLoadout(loadout, ctx).multiplier;
      expectRelClose(fastVal, fullVal, 1e-11);
    }
  });

  it('T10: Worm 12★ and Rex Battle Lust cooldown reduction parity', () => {
    const loadout = allZeroSS('Judgment Necklace');
    const techs: Record<string, TechEntryConfig> = {
      'Energy Guidance System': {
        deployed: true,
        mode: 'Drone Mode',
        rarity: 'Eternal',
        resonance: 4500,
        overload: 4,
      },
      'Exo-radicator': {
        deployed: true,
        mode: 'Laser Mode',
        rarity: 'Eternal',
        resonance: 4500,
        overload: 4,
      },
    };
    const skills = {
      'Drone Mode': true,
      'Laser Mode': true,
      'HP Bullet': true,
      'Energy Cube': true,
    };
    const ctx: CombatContext = {
      ...DEFAULT_COMBAT_CONTEXT,
      calcMode: 'damage',
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: 'lme',
          atkBase: 120000,
          atkFinal: 10000,
          maxGear: 230,
          mainHero: 'Worm',
          synergy: true,
        },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        heroes: {
          Worm: { stars: 12 },
        },
        pets: {
          Rex: { stars: 5 },
        },
        petSkills: ['Battle Lust', 'Gary'],
        techs,
        skills,
      }),
    };
    const fastVal = evalFastSingle(loadout, ctx, techs, {}, ['Drone Mode', 'Laser Mode'], {
      ec: true,
      hp: true,
    });
    const fullVal = evaluateLoadout(loadout, ctx).multiplier;
    expectRelClose(fastVal, fullVal, 1e-11);
  });
});

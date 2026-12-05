import { describe, expect, it } from 'vitest';
import {
  ACTIVE_SKILLS,
  ALL_TECH_PARTS,
  BASE_TECHS,
  DATABASE_TECHS,
  DATABASE_TECHS_RAW,
  DEFAULT_MODES,
  LINKED_TECHS,
  MODE_TO_TECH,
  OPPOSITE_MODES,
  PARENT_MODES,
  PASSIVE_LOCK_MAP,
  PASSIVE_LOCK_UNLOCK_AT_450,
  PASSIVE_SKILLS,
  RESONANCE_CHIP_STEPS_NORMAL,
  RESONANCE_CHIP_STEPS_TWIN,
  RESONANCE_COST,
  RESONANCE_OVERLOAD_CHIPS_CUMULATED,
  RESONANCE_OVERLOAD_ENERGY,
  RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED,
  SKILL_SENSITIVE_STATS,
  TECH_LEGEND_COUNTS,
  TECH_PART_COST,
  TECH_PART_META,
  TECH_TO_MODE,
  TWINBORN_TECHS,
  drillShotChilledFormula,
  lookupCumulativeStats,
} from '../src/domains/damage-calc/constants/tech-database';
import {
  RESONANCE_STATS,
  lookupResonanceDpsStep,
} from '../src/domains/damage-calc/constants/tech-resonance-stats';
import {
  EE_BOSS_DAMAGE_SCALE,
  PASSIVE_POOL_SIZE,
  SIO_BASE_DAMAGE,
  SKILL_TO_POOL_INDEX,
} from '../src/domains/damage-calc/constants/sio-database';
import {
  getTechOverloadEffectRows,
  getTechRarityEffectRows,
  getTechResonanceEffectRows,
} from '../src/domains/damage-calc/presentation/tech-effects-zh';
import type { TechEntryConfig } from '../src/domains/damage-calc/types/account-profile';

describe('damage-calc tech database (REA 1:1)', () => {
  it('registers 6 Twinborn + 4 Base techs = 10 parts and 16 modes', () => {
    expect(TWINBORN_TECHS).toHaveLength(6);
    expect(BASE_TECHS).toHaveLength(4);
    expect(ALL_TECH_PARTS).toHaveLength(10);
    expect(ACTIVE_SKILLS).toHaveLength(16);
    expect(PASSIVE_SKILLS).toHaveLength(5);
    expect(Object.keys(MODE_TO_TECH)).toHaveLength(16);
    expect(Object.keys(RESONANCE_STATS)).toHaveLength(16);
    expect(SIO_BASE_DAMAGE['Laser Mode']).toBeCloseTo(38.16 * 0.63, 6);
    expect(SIO_BASE_DAMAGE['Brick Mode']).toBe(70);
    expect(EE_BOSS_DAMAGE_SCALE.shark?.['Lightning Mode']).toBe(0.4);
    expect(EE_BOSS_DAMAGE_SCALE.boar?.['Lightning Mode']).toBe(0.65);
    expect(EE_BOSS_DAMAGE_SCALE.mechascout?.['Lightning Mode']).toBe(0.45);
    expect(EE_BOSS_DAMAGE_SCALE.soldier?.['Lightning Mode']).toBe(0.4);
    expect(EE_BOSS_DAMAGE_SCALE.normal).toEqual({});
  });

  it('matches exact sio-tools assist slot points, salvage counts, multiplier steps, and Lv1..18 overload tables', () => {
    expect(RESONANCE_COST).toEqual({
      None: 0,
      Epic: 50,
      Epic1: 100,
      Epic2: 150,
      Epic3: 200,
      Legend: 300,
      Legend1: 400,
      Legend2: 550,
      Legend3: 700,
      Legend4: 850,
      Eternal: 1000,
    });
    expect(TECH_PART_COST).toEqual({
      None: 0,
      Epic: 1,
      Epic1: 2,
      Epic2: 4,
      Epic3: 8,
      Legend: 16,
      Legend1: 32,
      Legend2: 48,
      Legend3: 64,
      Legend4: 80,
      Eternal: 112,
    });
    expect(TECH_LEGEND_COUNTS.Eternal).toBe(0);
    expect(TECH_LEGEND_COUNTS.Legend).toBe(1);
    expect(TECH_LEGEND_COUNTS.Legend4).toBe(5);
    expect(RESONANCE_CHIP_STEPS_NORMAL).toHaveLength(11);
    expect(RESONANCE_CHIP_STEPS_TWIN).toHaveLength(21);
    expect(RESONANCE_CHIP_STEPS_NORMAL.at(-1)).toEqual({ chips: 60, mult: 3.0, extraLegends: 0 });
    expect(RESONANCE_CHIP_STEPS_TWIN.at(-1)).toEqual({ chips: 90, mult: 5.0, extraLegends: 10 });
    expect(RESONANCE_CHIP_STEPS_TWIN[10]).toEqual({ chips: 30, mult: 3.0, extraLegends: 0 });
    expect(RESONANCE_CHIP_STEPS_TWIN[11]).toEqual({ chips: 36, mult: 3.2, extraLegends: 1 });
    expect(RESONANCE_OVERLOAD_ENERGY[1]).toBe(3000);
    expect(RESONANCE_OVERLOAD_ENERGY[7]).toBe(6000);
    expect(RESONANCE_OVERLOAD_ENERGY[8]).toBe(7000);
    expect(RESONANCE_OVERLOAD_ENERGY[16]).toBe(15000);
    expect(RESONANCE_OVERLOAD_ENERGY[18]).toBe(15000);
    expect(RESONANCE_OVERLOAD_CHIPS_CUMULATED[0]).toBe(0);
    expect(RESONANCE_OVERLOAD_CHIPS_CUMULATED[5]).toBe(7);
    expect(RESONANCE_OVERLOAD_CHIPS_CUMULATED[12]).toBe(30);
    expect(RESONANCE_OVERLOAD_CHIPS_CUMULATED[18]).toBe(60);
    expect(RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[12]).toBe(0);
    expect(RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[13]).toBe(1);
    expect(RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[18]).toBe(6);
  });

  it('preserves special sio-tools quirks and generates mode-specific Chinese effect rows', () => {
    expect(drillShotChilledFormula(10, 1)).toBeCloseTo(29.05, 2);
    expect(drillShotChilledFormula(5, 2)).toBeCloseTo(58.57, 2);
    expect(drillShotChilledFormula(2, 5)).toBeCloseTo(147.15, 2);
    expect(RESONANCE_STATS['Drone Mode'].overload?.[0]).toEqual({ h3: -1, h4: -1 });
    expect(RESONANCE_STATS['Drone'].modeKind).toBe(1);
    expect(RESONANCE_STATS['Soccer Mode'].modeKind).toBe(2);
    expect(RESONANCE_STATS['Durian Mode'].resonance[450]).toBeCloseTo(2.2186, 4);
    expect(RESONANCE_STATS['Durian Mode'].resonance[600]).toBeCloseTo(1.8747, 4);
    expect(LINKED_TECHS['Antimatter Maintainer']).toEqual(['Antimatter Generator', 'Hi-Maintainer']);
    expect(OPPOSITE_MODES).toEqual({
      'Forcefield Mode': 'Drone',
      'Drill Shot Mode': 'Rocket',
      'Rocket Mode': 'Drill',
      'Brick Mode': 'Molotov',
    });
    expect(PARENT_MODES).toEqual({
      Drone: 'Forcefield Mode',
      Rocket: 'Drill Shot Mode',
      Drill: 'Rocket Mode',
      Molotov: 'Brick Mode',
    });
    expect(DEFAULT_MODES['Antimatter Maintainer']).toBe('Drill Shot Mode');
    expect(DEFAULT_MODES['Exo-radicator']).toBe('Guardian Mode');
    expect(DEFAULT_MODES['Hi-Gravity Pulser']).toBe('Brick Mode');
    expect(PASSIVE_LOCK_MAP['Laser Mode']).toBe('Energy Cube');
    expect(PASSIVE_LOCK_UNLOCK_AT_450.has('Laser Mode')).toBe(true);
    expect(PASSIVE_LOCK_UNLOCK_AT_450.has('Guardian Mode')).toBe(true);
    expect(PASSIVE_LOCK_UNLOCK_AT_450.has('Durian Mode')).toBe(true);
    expect(SKILL_SENSITIVE_STATS.has('vulnerability')).toBe(true);
    expect(SKILL_SENSITIVE_STATS.has('divineFireUptime')).toBe(true);

    // Cumulative rarity stacking (Eternal = Legend + Eternal)
    expect(DATABASE_TECHS['Energy Guidance System']['Drone Mode'].rarity.Eternal.skillDamage).toBe(75);
    expect(DATABASE_TECHS['Energy Guidance System']['Drone Mode'].rarity.Eternal.weakened).toBe(50);
    expect(DATABASE_TECHS['Energy Guidance System']['Forcefield Mode'].rarity.Eternal).toEqual({
      skillDamage: 120,
      critRate: 20,
      critDamage: 160,
    });
    expect(DATABASE_TECHS['Antimatter Maintainer']['Drill Shot Mode'].deployedRarity.Eternal).toEqual({
      chilledUptime: 1,
      vulnerability: 5,
    });

    // Cumulative resonance & overload lookup matching GV1 (Drone Mode Res 3000, Ovl 5)
    const droneEntry = DATABASE_TECHS['Energy Guidance System']['Drone Mode'];
    expect(lookupCumulativeStats(droneEntry.resonance, 3000)).toEqual({
      skillDamage: 75,
      weakened: 80,
    });
    expect(lookupCumulativeStats(droneEntry.deployedResonance, 3000)).toEqual({
      vulnerability: 45,
      weakenedUptime: 1,
    });
    expect(lookupCumulativeStats(droneEntry.overload, 5)).toEqual({
      weakened: 25,
      vulnerability: 15,
      skillDamage: 55,
    });

    // Chinese UI effect rows
    expect(getTechRarityEffectRows('Energy Guidance System', 'Drone Mode')).toHaveLength(2);
    expect(getTechResonanceEffectRows('Phase Driver', 'Lightning Mode').length).toBeGreaterThan(5);
    expect(getTechOverloadEffectRows('Phase Driver', 'Lightning Mode')).toHaveLength(18);
    expect(getTechResonanceEffectRows('Antimatter Generator', 'Drill')).toHaveLength(0);
    expect(getTechOverloadEffectRows('Antimatter Generator', 'Drill')).toHaveLength(0);
  });

  it('executes all 4 nonlinear passivePools-mutating getters bit-exactly', () => {
    const pools = new Float64Array(PASSIVE_POOL_SIZE).fill(1);
    const ec = 1 / 0.52;

    // 1. Lightning Mode mutates Energy Cube slot
    const lEcIdx = SKILL_TO_POOL_INDEX['Lightning Mode']['Energy Cube'];
    pools[lEcIdx] = ec;
    const lightningGetter = lookupResonanceDpsStep(RESONANCE_STATS['Lightning Mode'].resonance, 6000);
    expect(typeof lightningGetter).toBe('function');
    if (typeof lightningGetter === 'function') {
      const dmg = lightningGetter(pools, 1, 1, 1, 1, 1, 1);
      expect(pools[lEcIdx]).toBeCloseTo(ec / (1.578 * ec + 2.92), 12);
      expect(dmg).toBeGreaterThan(0);
    }

    // 2. Laser Mode mutates Exo Bracer, Ammo Thruster, HE Fuel, Energy Cube slots
    pools.fill(1);
    pools[SKILL_TO_POOL_INDEX['Laser Mode']['Exo Bracer']] = 1.5;
    pools[SKILL_TO_POOL_INDEX['Laser Mode']['Ammo Thruster']] = 1.5;
    pools[SKILL_TO_POOL_INDEX['Laser Mode']['HE Fuel']] = 1.5;
    pools[SKILL_TO_POOL_INDEX['Laser Mode']['Energy Cube']] = ec;
    const laserGetter = lookupResonanceDpsStep(RESONANCE_STATS['Laser Mode'].resonance, 4500);
    expect(typeof laserGetter).toBe('function');
    if (typeof laserGetter === 'function') {
      const dmg = laserGetter(pools, 1, 1, 1, 1, 1, 1);
      expect(pools[SKILL_TO_POOL_INDEX['Laser Mode']['Energy Cube']]).toBeCloseTo(7.03 / 4.53, 12);
      expect(pools[SKILL_TO_POOL_INDEX['Laser Mode']['Exo Bracer']]).toBeLessThan(1);
      expect(pools[SKILL_TO_POOL_INDEX['Laser Mode']['Ammo Thruster']]).toBeLessThan(1);
      expect(dmg).toBeGreaterThan(0);
    }

    // 3. Brick Mode mutates Energy Cube slot
    pools.fill(1);
    pools[SKILL_TO_POOL_INDEX['Brick Mode']['Energy Cube']] = ec;
    const brickGetter = lookupResonanceDpsStep(RESONANCE_STATS['Brick Mode'].resonance, 1650);
    if (typeof brickGetter === 'function') {
      const dmg = brickGetter(pools, 1, 1, 1, 1, 1, 1);
      expect(pools[SKILL_TO_POOL_INDEX['Brick Mode']['Energy Cube']]).toBeGreaterThan(1);
      expect(dmg).toBeGreaterThan(0);
    }

    // 4. Molotov Mode mutates Energy Cube slot
    pools.fill(1);
    pools[SKILL_TO_POOL_INDEX['Molotov Mode']['Energy Cube']] = ec;
    const molotovGetter = lookupResonanceDpsStep(RESONANCE_STATS['Molotov Mode'].resonance, 2550);
    if (typeof molotovGetter === 'function') {
      const dmg = molotovGetter(pools, 0, 1, 1, 1, 1, 1);
      expect(pools[SKILL_TO_POOL_INDEX['Molotov Mode']['Energy Cube']]).toBeGreaterThan(1);
      expect(dmg).toBeGreaterThan(0);
    }
  });

  it('covers all 10 tech parts, 16 modes, and extended TechEntryConfig typing', () => {
    for (const techId of ALL_TECH_PARTS) {
      const meta = TECH_PART_META[techId];
      expect(meta).toBeDefined();
      expect(TECH_TO_MODE[techId]).toEqual(meta.modes);
      for (const mode of meta.modes) {
        expect(MODE_TO_TECH[mode]).toBe(techId);
        expect(RESONANCE_STATS[mode]).toBeDefined();
        expect(SIO_BASE_DAMAGE[mode]).toBeGreaterThan(0);
        expect((DATABASE_TECHS_RAW[techId] as Record<string, unknown>)[mode]).toBeDefined();
        if (meta.isTwinborn) {
          expect(getTechOverloadEffectRows(techId, mode)).toHaveLength(18);
        }
      }
    }

    const entry: TechEntryConfig = {
      deployed: true,
      mode: 'Drone Mode',
      rarity: 'Eternal',
      resonance: 3000,
      overload: 5,
      slots: ['Eternal', 'Legend4', 'None'],
      multChips: 9,
      manualAssist: true,
    };
    expect(entry.overload).toBe(5);
  });
});

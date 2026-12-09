import { describe, expect, it } from 'vitest';
import {
  buildCombatContextWithTechs,
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  loadDamageCalcState,
  saveDamageCalcState,
  syncSimplePanelToNormalContext,
  type PersistedDamageCalcState,
  type SimpleModePanelSnapshot,
} from '../src/domains/damage-calc/state/schema';
import type { DankeStorageAdapter } from '../src/platform';

function createMemoryStorage(): DankeStorageAdapter {
  const map = new Map<string, string>();
  return {
    getJson: <T>(key: string) => {
      const raw = map.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    setJson: <T>(key: string, value: T) => {
      map.set(key, JSON.stringify(value));
      return true;
    },
    remove: (key: string) => {
      map.delete(key);
    },
  };
}

function createSampleSimplePanel(
  anchorLoadout: PersistedDamageCalcState['loadout'],
): SimpleModePanelSnapshot {
  return {
    baseAtk: 261171,
    atkPercent: 575,
    finalAtk: 1674150,
    critRate: 309,
    critDamage: 2033.44,
    skillDamage: 2122.31,
    poisoned: 665.19,
    weakened: 706.98,
    chilled: 778.18,
    laceration: 371.06,
    divineFire: 100,
    petAtk: 8248932,
    xenoSyncRate: 240,
    anchorLoadout,
    hasPage1: true,
    hasPage2: true,
  };
}

describe('damage-calc simple mode vs normal mode isolation', () => {
  it('aligns total attack and combat stats exactly to screenshot panel at anchorLoadout', () => {
    const baseState = createInitialDamageCalcState();
    const state: PersistedDamageCalcState = {
      ...baseState,
      inputMode: 'simple',
      simplePanel: createSampleSimplePanel(baseState.loadout),
    };

    const ctx = buildCombatContextWithTechs(state);
    const snap = evaluateDamageSnapshot(state.loadout, ctx);

    expect(Math.round(snap.baseAtk)).toBe(261171);
    expect(Math.round(snap.finalAtk)).toBe(1674150);
    expect(snap.attack).toBe(3437055);
    expect(snap.finalStats.atkPercent).toBeCloseTo(575, 2);
    expect(snap.finalStats.critRate).toBeGreaterThanOrEqual(309);
    expect(snap.finalStats.skillDamage).toBeGreaterThanOrEqual(2122.31);
    expect(snap.finalStats.poisoned).toBeCloseTo(665.19, 2);
    expect(snap.finalStats.chilled).toBeCloseTo(778.18, 2);
    expect(snap.finalStats.poisonedUptime).toBeGreaterThan(0);
    expect(snap.finalStats.chilledUptime).toBeGreaterThan(0);
  });

  it('ignores normal-mode peripheral configs in simple mode (no double counting)', () => {
    const baseState = createInitialDamageCalcState();
    const simpleA: PersistedDamageCalcState = {
      ...baseState,
      inputMode: 'simple',
      simplePanel: createSampleSimplePanel(baseState.loadout),
    };

    // Mutate normal-mode collectibles & survivors heavily
    const mutatedCollectibles = {
      ...baseState.collectibles,
      stars: { ...baseState.collectibles.stars },
    };
    for (const k of Object.keys(mutatedCollectibles.stars) as Array<keyof typeof mutatedCollectibles.stars>) {
      mutatedCollectibles.stars[k] = 5;
    }

    const simpleB: PersistedDamageCalcState = {
      ...simpleA,
      collectibles: mutatedCollectibles,
      survivors: { ...baseState.survivors, harmonyLevel: 100 },
    };

    const snapA = evaluateDamageSnapshot(simpleA.loadout, buildCombatContextWithTechs(simpleA));
    const snapB = evaluateDamageSnapshot(simpleB.loadout, buildCombatContextWithTechs(simpleB));

    expect(snapB.attack).toBe(snapA.attack);
    expect(snapB.damage).toBe(snapA.damage);
  });

  it('reflects gear upgrades accurately relative to anchorLoadout in simple mode', () => {
    const baseState = createInitialDamageCalcState();
    const state: PersistedDamageCalcState = {
      ...baseState,
      inputMode: 'simple',
      simplePanel: createSampleSimplePanel(baseState.loadout),
    };
    const ctx = buildCombatContextWithTechs(state);
    const snapBase = evaluateDamageSnapshot(state.loadout, ctx);

    const upgradedLoadout = {
      ...state.loadout,
      Weapon: { ...state.loadout.Weapon, e: 5, v: 5, c: 6 },
    };
    const snapUpgraded = evaluateDamageSnapshot(upgradedLoadout, ctx);

    expect(snapUpgraded.attack).toBeGreaterThan(snapBase.attack);
    expect(snapUpgraded.damage).toBeGreaterThan(snapBase.damage);
  });

  it('switches simple -> normal keeping only baseAtk & finalAtk and dropping atkPercent/stat residuals', () => {
    const baseState = createInitialDamageCalcState();
    const simplePanel = createSampleSimplePanel(baseState.loadout);
    const nextContext = syncSimplePanelToNormalContext(baseState, simplePanel);

    const normalState: PersistedDamageCalcState = {
      ...baseState,
      inputMode: 'normal',
      context: nextContext,
      simplePanel,
    };

    const ctx = buildCombatContextWithTechs(normalState);
    const snap = evaluateDamageSnapshot(normalState.loadout, ctx);

    // Normal mode preserves baseAtk and finalAtk from simplePanel
    expect(Math.round(snap.baseAtk)).toBe(261171);
    expect(Math.round(snap.finalAtk)).toBe(1674150);
    // Normal mode does NOT carry over simplePanel's 575% atkPercent residual
    expect(snap.finalStats.atkPercent ?? 0).toBeLessThan(575);
    expect(snap.attack).toBeLessThan(3437055);
  });

  it('persists and loads inputMode and simplePanel cleanly while staying v4 compatible', () => {
    const storage = createMemoryStorage();
    const baseState = createInitialDamageCalcState();
    const saved: PersistedDamageCalcState = {
      ...baseState,
      inputMode: 'simple',
      simplePanel: createSampleSimplePanel(baseState.loadout),
    };

    saveDamageCalcState(storage, 'dc_test', saved);
    const loaded = loadDamageCalcState(storage, 'dc_test');

    expect(loaded.inputMode).toBe('simple');
    expect(loaded.simplePanel?.baseAtk).toBe(261171);
    expect(loaded.simplePanel?.atkPercent).toBe(575);
    expect(loaded.simplePanel?.finalAtk).toBe(1674150);
    expect(loaded.simplePanel?.hasPage1).toBe(true);
    expect(loaded.simplePanel?.hasPage2).toBe(true);
  });
});

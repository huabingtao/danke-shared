import { describe, expect, it } from 'vitest';
import { createMemoryStorageAdapter, writeVersionedStorage } from '../src/platform';
import {
  DAMAGE_CALC_STORAGE_VERSION,
  buildCombatContextWithTechs,
  createDefaultLoadout,
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  loadDamageCalcState,
  migrateWebV3LegacyState,
  saveDamageCalcState,
} from '../src/domains/damage-calc';

describe('damage-calc shared state schema & migration', () => {
  it('migrates persisted v1 state losslessly to v2 and writes back', () => {
    const storage = createMemoryStorageAdapter();
    const v1 = {
      loadout: createDefaultLoadout(),
      context: { atkBase: 550000, atkFinal: 42000, equipLevel: 230 },
    };
    writeVersionedStorage(storage, 'calc-key', 1, v1);

    const loaded = loadDamageCalcState(storage, 'calc-key');
    expect(loaded.context.atkBase).toBe(550000);
    expect(loaded.context.atkFinal).toBe(42000);
    expect(loaded.techPreset).toBe('A');
    expect(loaded.context.calcMode).toBe('damage');

    const raw = storage.getJson<{ version: number }>('calc-key');
    expect(raw?.version).toBe(DAMAGE_CALC_STORAGE_VERSION);
  });

  it('migrates legacy danke-web v3 plans[activePlan] into unified v2 state', () => {
    const loadout = createDefaultLoadout();
    loadout.Weapon.e = 5;
    const migrated = migrateWebV3LegacyState({
      plans: { A: loadout },
      activePlan: 'A',
      context: { atkBase: 880000, atkFinal: 12000 },
    });
    expect(migrated).not.toBeNull();
    expect(migrated!.loadout.Weapon.e).toBe(5);
    expect(migrated!.context.atkBase).toBe(880000);
  });

  it('persists and reloads v2 state and computes finite damage snapshot', () => {
    const storage = createMemoryStorageAdapter();
    const initial = createInitialDamageCalcState();
    initial.techPreset = 'C';
    saveDamageCalcState(storage, 'calc-key', initial);

    const reloaded = loadDamageCalcState(storage, 'calc-key');
    expect(reloaded.techPreset).toBe('C');

    const ctx = buildCombatContextWithTechs(reloaded);
    const snap = evaluateDamageSnapshot(reloaded.loadout, ctx);
    expect(snap.damage).toBeGreaterThan(0);
    expect(Number.isFinite(snap.displayMultiplier)).toBe(true);
  });
});

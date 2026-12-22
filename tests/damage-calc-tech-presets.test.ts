import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  applyTechOptimizeResultToState,
  applyTechPartUpdate,
  createDefaultLoadout,
  createDefaultSkillsState,
  createDefaultTechPresets,
  createEmptyAccountProfile,
  evaluateLoadout,
  optimizeTechResonanceSync,
  type TechEntryConfig,
} from '../src/domains/damage-calc';

describe('damage-calc tech presets, mutex & optimizer apply transitions', () => {
  it('Review Focus #5: isolates A..E presets and enforces LINKED_TECHS mutex & overload cap', () => {
    const presets = createDefaultTechPresets();
    const updatedB = applyTechPartUpdate(presets.B, 'Precision Device', { deployed: true });
    // Preset B undeploys Energy Guidance System; Preset A remains untouched
    expect(updatedB['Precision Device'].deployed).toBe(true);
    expect(updatedB['Energy Guidance System'].deployed).toBe(false);
    expect(presets.A['Energy Guidance System'].deployed).toBe(true);
    expect(presets.A['Precision Device'].deployed).toBe(false);

    // Deploying Antimatter Maintainer auto-undeploys BOTH Antimatter Generator and Hi-Maintainer
    const withBoth = applyTechPartUpdate(
      applyTechPartUpdate(presets.A, 'Antimatter Generator', { deployed: true }),
      'Hi-Maintainer',
      { deployed: true },
    );
    expect(withBoth['Antimatter Generator'].deployed).toBe(true);
    expect(withBoth['Hi-Maintainer'].deployed).toBe(true);
    const backToTwin = applyTechPartUpdate(withBoth, 'Antimatter Maintainer', { deployed: true });
    expect(backToTwin['Antimatter Maintainer'].deployed).toBe(true);
    expect(backToTwin['Antimatter Generator'].deployed).toBe(false);
    expect(backToTwin['Hi-Maintainer'].deployed).toBe(false);

    // Overload clamps cleanly to resonance cap (res < 3000 => max 0)
    const clamped = applyTechPartUpdate(presets.A, 'Energy Guidance System', {
      manualAssist: false,
      resonance: 1200,
      overload: 10,
    });
    expect(clamped['Energy Guidance System'].overload).toBe(0);
  });

  it('Review Focus #5: applyTechOptimizeResultToState undeploys all BASE_TECHS & matches optimizer score 1:1', () => {
    const loadout = createDefaultLoadout();
    const context = { ...DEFAULT_COMBAT_CONTEXT, calcMode: 'damage' as const };
    const currentTechs = createDefaultTechPresets().A;
    // Undeploy Hi-Gravity Pulser and deploy Energy Diffuser + Antimatter Generator to verify all base techs are cleared
    const techsWithBase = applyTechPartUpdate(
      applyTechPartUpdate(
        applyTechPartUpdate(currentTechs, 'Hi-Gravity Pulser', { deployed: false }),
        'Energy Diffuser',
        { deployed: true, rarity: 'Legend', manualAssist: false, resonance: 900 },
      ),
      'Antimatter Generator',
      { deployed: true, rarity: 'Legend', manualAssist: false, resonance: 900 },
    );
    const currentSkills = createDefaultSkillsState(techsWithBase);

    const results = optimizeTechResonanceSync({
      loadout,
      context,
      currentTechs: techsWithBase,
      currentSkills,
      enabledModes: ['Drone Mode', 'Lightning Mode', 'Laser Mode'],
      limitMode: 'basic',
      fodderInventory: { Eternal: 3, Legend4: 1, Legend: 5 },
      chips: 40,
      activeSkillLimit: 4,
      skillsMap: {},
      speedMode: 'fast',
      strategy: 'optimize',
      fodderStrategy: 'excess',
      topN: 1,
      runtimeProfile: 'miniapp',
    });
    expect(results.length).toBe(1);
    const best = results[0];

    const applied = applyTechOptimizeResultToState(techsWithBase, currentSkills, best);
    // All BASE_TECHS are undeployed under pure twin-born mode
    expect(applied.techs['Energy Diffuser'].deployed).toBe(false);
    expect(applied.techs['Hi-Maintainer'].deployed).toBe(false);
    expect(applied.techs['Precision Device'].deployed).toBe(false);
    expect(applied.techs['Antimatter Generator'].deployed).toBe(false);
    // Passives synced
    expect(applied.skills['Exo Bracer']).toBe(best.passives['Exo Bracer']);
    expect(applied.skills['Ammo Thruster']).toBe(best.passives['Ammo Thruster']);

    // Re-evaluating applied state matches optimizer score 1:1
    const verify = evaluateLoadout(loadout, {
      ...context,
      accountProfile: createEmptyAccountProfile({
        meta: {
          gameMode: context.gameMode,
          atkBase: context.atkBase ?? 120000,
          atkFinal: context.atkFinal ?? 10000,
          maxGear: context.equipLevel,
        },
        settings: { calcMode: 'damage', revives: [0, 0, 0] },
        techs: applied.techs as Record<string, TechEntryConfig>,
        skills: applied.skills,
      }),
    }).multiplier;

    expect(Math.abs(verify - best.score) / best.score).toBeLessThan(1e-6);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createMemoryStorageAdapter, type DankePlatformAdapter } from '../src/platform';
import { useDamageCalcController } from '../src/domains/damage-calc/hooks';
import {
  deriveTechOptFromCurrentTechs,
  resolveEffectiveTechOptInputs,
  useTechOptimizeController,
} from '../src/domains/damage-calc/hooks/useTechOptimizeController';
import {
  createDefaultTechOptConfig,
  createDefaultTechPreset,
} from '../src/domains/damage-calc/presentation/tech-presets';
import {
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  type PersistedDamageCalcState,
} from '../src/domains/damage-calc/state/schema';

function createTestPlatform() {
  const toasts: string[] = [];
  const platform: DankePlatformAdapter = {
    runtimeProfile: 'web',
    storage: createMemoryStorageAdapter(),
    feedback: {
      toast: vi.fn((msg: string) => {
        toasts.push(msg);
      }),
    },
  };
  return { platform, toasts };
}

describe('useDamageCalcController', () => {
  it('switches A-E presets silently without toast and persists selection', () => {
    const { platform, toasts } = createTestPlatform();
    const { result } = renderHook(() =>
      useDamageCalcController({ platform, storageKey: 'dc-test' }),
    );

    expect(result.current.techPreset).toBe('A');
    act(() => {
      result.current.setTechPreset('D');
    });
    expect(result.current.techPreset).toBe('D');
    expect(toasts).toEqual([]);
  });

  it('prevents toggling locked passive skills and notifies via feedback toast', () => {
    const { platform, toasts } = createTestPlatform();
    const { result } = renderHook(() =>
      useDamageCalcController({ platform, storageKey: 'dc-lock-test' }),
    );

    const lockedPassive = Array.from(result.current.lockedPassives)[0];
    if (lockedPassive) {
      act(() => {
        result.current.toggleSkill(lockedPassive);
      });
      expect(result.current.effectiveSkills[lockedPassive]).toBe(true);
      expect(toasts.at(-1)).toContain('锁定');
    }
  });

  it('updates attack settings and rejects invalid input via feedback toast', () => {
    const { platform, toasts } = createTestPlatform();
    const { result } = renderHook(() =>
      useDamageCalcController({ platform, storageKey: 'dc-atk-test' }),
    );

    act(() => {
      result.current.openSettingsSheet();
      result.current.setBaseAtkInput('650000');
      result.current.setFinalAtkInput('50000');
    });
    act(() => {
      result.current.applyAttackSettings();
    });
    expect(Math.round(result.current.snapshot.baseAtk)).toBe(650000);
    expect(Math.round(result.current.snapshot.finalAtk)).toBe(50000);
    expect(result.current.activeSheet).toBe('closed');

    act(() => {
      result.current.openSettingsSheet();
      result.current.setBaseAtkInput('-1');
    });
    act(() => {
      result.current.applyAttackSettings();
    });
    expect(result.current.activeSheet).toBe('settings');
    expect(toasts.at(-1)).toContain('基础攻击需在');
  });

  it('propagates runtimeProfile to custom tech optimizer runner', async () => {
    const { platform } = createTestPlatform();
    const mockRunTechOpt = vi.fn(async () => []);
    const { result } = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey: 'dc-opt-test',
        runTechOptimizer: mockRunTechOpt as never,
      }),
    );

    await act(async () => {
      await result.current.techOptFlow.startOptimize();
    });

    expect(mockRunTechOpt).toHaveBeenCalledTimes(1);
    const firstArg = (
      mockRunTechOpt.mock.calls[0] as unknown as [
        {
          runtimeProfile: string;
          speedMode: string;
          strategy: string;
          fodderStrategy: string;
          activeSkillLimit: number;
        },
      ]
    )[0];
    expect(firstArg.runtimeProfile).toBe('web');
    expect(firstArg.speedMode).toBe('normal');
    expect(firstArg.strategy).toBe('optimize');
    expect(firstArg.fodderStrategy).toBe('smart');
    expect(firstArg.activeSkillLimit).toBeGreaterThanOrEqual(4);
    expect(firstArg.activeSkillLimit).toBeLessThanOrEqual(result.current.activeSkillLimit);
  });

  it('clamps activeSkillLimit to [4, cap] and blocks negative-gain tech optimization results', async () => {
    const { platform } = createTestPlatform();
    const mockRunTechOpt = vi.fn(async () => [
      {
        score: 1,
        chipsUsed: 10,
        extraLegendsUsed: 0,
        reservedLegends: 0,
        parts: [],
        activeSkills: [],
        passives: {
          'Energy Cube': true,
          'HP Bullet': true,
          'Exo Bracer': false,
          'Ammo Thruster': false,
          'HE Fuel': true,
        },
        elapsedMs: 5,
      },
    ]);
    const { result } = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey: 'dc-opt-guard-test',
        runTechOptimizer: mockRunTechOpt as never,
      }),
    );

    act(() => {
      result.current.techOptFlow.patchTechOpt({
        speedMode: 'fast',
        fodderStrategy: 'excess',
        activeSkillLimit: 2,
      });
    });

    await act(async () => {
      await result.current.techOptFlow.startOptimize();
    });

    const firstArg = (
      mockRunTechOpt.mock.calls[0] as unknown as [
        { speedMode: string; fodderStrategy: string; activeSkillLimit: number },
      ]
    )[0];
    expect(firstArg.speedMode).toBe('normal');
    expect(firstArg.fodderStrategy).toBe('smart');
    expect(firstArg.activeSkillLimit).toBe(4);
    expect(result.current.techOptFlow.results).toHaveLength(0);
    expect(result.current.techOptFlow.errorText).toContain('当前配置已是最优');
  });

  it('distinguishes empty (unlimited) vs explicit 0 (strict zero) for eCores/vCores/cCores and supports resetOptBudget', async () => {
    const { platform } = createTestPlatform();
    const capturedBudgets: Array<Record<string, unknown>> = [];
    const mockRunGearOpt = vi.fn(async (req: { budget: Record<string, unknown> }) => {
      capturedBudgets.push(req.budget);
      return null;
    });
    const { result } = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey: 'dc-mat-limit-test',
        runGearOptimizer: mockRunGearOpt as never,
      }),
    );

    // 1) 默认打开：三材料为空字符串（不限）
    act(() => {
      result.current.openOptimizeSheet();
    });
    expect(result.current.optEternalInput).toBe('');
    expect(result.current.optVoidInput).toBe('');
    expect(result.current.optChaosInput).toBe('');

    // 2) 永恒填 0（无该材料），破坏留空（不限），混乱填 80
    act(() => {
      result.current.setOptRelicInput('50');
      result.current.setOptTransmuteInput('5');
      result.current.setOptEternalInput('0');
      result.current.setOptVoidInput('');
      result.current.setOptChaosInput('80');
    });

    await act(async () => {
      await result.current.startOptimize();
    });

    expect(mockRunGearOpt).toHaveBeenCalledTimes(1);
    expect(capturedBudgets[0]).toMatchObject({
      relicCores: 50,
      transmuteCores: 5,
      eCores: 0,
      vCores: 1e9,
      cCores: 80,
      strictZeroMaterialLimits: true,
    });
    expect(result.current.state.optimization?.budget).toEqual({
      relicCores: 50,
      transmuteCores: 5,
      eCores: 0,
      cCores: 80,
    });

    // 3) 重置按钮清空三材料限制回空字符串
    act(() => {
      result.current.resetOptBudget();
    });
    expect(result.current.optEternalInput).toBe('');
    expect(result.current.optVoidInput).toBe('');
    expect(result.current.optChaosInput).toBe('');
  });

  it('keeps tech optimizer baseline 0-error consistent with main evalContext even with residual ordinary skills', async () => {
    const { platform } = createTestPlatform();
    const initial = createInitialDamageCalcState();
    const dirtyState: PersistedDamageCalcState = {
      ...initial,
      skills: {
        ...initial.skills,
        Molotov: true,
        Drill: true,
        'Energy Cube': false,
      },
    };
    platform.storage.setJson('dc-dirty-skills', dirtyState);

    const captured: { context: unknown; skills: Record<string, boolean> | null } = {
      context: null,
      skills: null,
    };
    const mockRunTechOpt = vi.fn(async (req: { context: unknown; currentSkills: Record<string, boolean> }) => {
      captured.context = req.context;
      captured.skills = req.currentSkills;
      return [
        {
          score: 1e30,
          chipsUsed: 10,
          extraLegendsUsed: 0,
          parts: [],
          activeSkills: [],
          passives: {
            'Energy Cube': true,
            'HP Bullet': true,
            'Exo Bracer': false,
            'Ammo Thruster': false,
            'HE Fuel': true,
          },
          elapsedMs: 1,
        },
      ];
    });

    const { result } = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey: 'dc-dirty-skills',
        runTechOptimizer: mockRunTechOpt as never,
      }),
    );

    const mainBaseline = evaluateDamageSnapshot(
      result.current.state.loadout,
      result.current.evalContext,
    ).multiplier;

    await act(async () => {
      await result.current.techOptFlow.startOptimize();
    });

    expect(mockRunTechOpt).toHaveBeenCalledTimes(1);
    expect(captured.context).toBe(result.current.evalContext);
    expect(captured.skills?.Molotov).toBe(false);
    expect(captured.skills?.Drill).toBe(false);
    expect(result.current.techOptFlow.baselineScore).toBe(mainBaseline);

    // Standalone useTechOptimizeController without evalContext/effectiveSkills should also sanitize and match 0-error
    const standaloneMock = vi.fn(async () => [
      {
        score: 1e30,
        chipsUsed: 10,
        extraLegendsUsed: 0,
        parts: [],
        activeSkills: [],
        passives: {
          'Energy Cube': true,
          'HP Bullet': true,
          'Exo Bracer': false,
          'Ammo Thruster': false,
          'HE Fuel': true,
        },
        elapsedMs: 1,
      },
    ]);
    const standalone = renderHook(() =>
      useTechOptimizeController({
        platform,
        state: dirtyState,
        persistState: () => {},
        closeSheet: () => {},
        runOptimizer: standaloneMock as never,
      }),
    );

    await act(async () => {
      await standalone.result.current.startOptimize();
    });
    expect(standalone.result.current.baselineScore).toBe(mainBaseline);
  });

  it('resolveEffectiveTechOptInputs strictly respects user inputs without force-merging deployed forms, chips, or extraLegends', () => {
    const currentTechs = createDefaultTechPreset('A');
    // Force multChips=48 on Phase Driver (costs extraLegends=3)
    currentTechs['Phase Driver'] = {
      ...currentTechs['Phase Driver'],
      deployed: true,
      multChips: 48,
      overload: 0,
    };

    const opt = createDefaultTechOptConfig();
    // User turns off deployed Drone Mode, lowers chips to 5, sets Legend2=1 and Legend=0
    opt.enabledForms['Drone Mode'] = false;
    opt.chips = 5;
    opt.fodder = {
      Eternal: 0,
      Legend4: 0,
      Legend3: 0,
      Legend2: 1,
      Legend1: 0,
      Legend: 0,
      Epic3: 0,
      Epic2: 0,
      Epic1: 0,
      Epic: 0,
    };

    const effective = resolveEffectiveTechOptInputs(opt, currentTechs, 5);
    expect(effective.enabledModes).not.toContain('Drone Mode');
    expect(effective.chips).toBe(5);
    expect(effective.fodder.Legend2).toBe(1);
    expect(effective.fodder.Legend).toBe(0);
    expect(effective.fodder.Eternal).toBe(0);
  });

  it('deriveTechOptFromCurrentTechs summarizes deployed twin modes, chips, and deduplicated fodder including extraLegends', () => {
    const currentTechs = createDefaultTechPreset('A');
    // Set Phase Driver multChips=48 (extraLegends=3, chips=48), overload=0
    currentTechs['Phase Driver'] = {
      ...currentTechs['Phase Driver'],
      deployed: true,
      mode: 'Lightning Mode',
      slots: ['Eternal', 'Eternal', 'Eternal'],
      multChips: 48,
      overload: 0,
    };
    // Deploy a base tech to verify pure twin-born filtering ignores it
    currentTechs['Energy Diffuser'] = {
      ...currentTechs['Energy Diffuser'],
      deployed: true,
      slots: ['Eternal', 'Eternal', 'Eternal'],
      multChips: 9,
      overload: 0,
    };

    const derived = deriveTechOptFromCurrentTechs(currentTechs);
    expect(derived.enabledForms['Drone Mode']).toBe(true);
    expect(derived.enabledForms['Forcefield Mode']).toBe(false);
    expect(derived.enabledForms['Lightning Mode']).toBe(true);
    // Preset A twin slots: Eternal=6, Legend4=1, Legend2=1, Legend=9, Epic3=1; plus extraLegends=3 on Phase Driver -> Legend=12
    expect(derived.fodder.Eternal).toBe(6);
    expect(derived.fodder.Legend4).toBe(1);
    expect(derived.fodder.Legend2).toBe(1);
    expect(derived.fodder.Legend).toBe(12);
    expect(derived.fodder.Epic3).toBe(1);
    // Chips: Antimatter(1) + PhaseDriver(48) + Exo(2 + ov1=1) + HGP(2) = 54
    expect(derived.chips).toBe(54);
  });

  it('allows downgrade/subset tech optimization results even when score <= baselineScore and supports syncFromCurrentTechs', async () => {
    const { platform, toasts } = createTestPlatform();
    const mockRunTechOpt = vi.fn(async () => [
      {
        score: 1,
        chipsUsed: 5,
        extraLegendsUsed: 0,
        parts: [],
        activeSkills: [],
        passives: {
          'Energy Cube': true,
          'HP Bullet': true,
          'Exo Bracer': false,
          'Ammo Thruster': false,
          'HE Fuel': true,
        },
        elapsedMs: 2,
      },
    ]);

    const { result } = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey: 'dc-downgrade-test',
        runTechOptimizer: mockRunTechOpt as never,
      }),
    );

    // Lower chips below deployed cost -> downgrade/subset run should not be blocked
    act(() => {
      result.current.techOptFlow.patchTechOpt({ chips: 5 });
    });

    await act(async () => {
      await result.current.techOptFlow.startOptimize();
    });

    expect(result.current.techOptFlow.results).toHaveLength(1);
    expect(result.current.techOptFlow.errorText).toBe('');

    // syncFromCurrentTechs populates state.techOpt from currentTechs and shows toast
    act(() => {
      result.current.techOptFlow.syncFromCurrentTechs();
    });
    const expected = deriveTechOptFromCurrentTechs(result.current.currentTechs);
    expect(result.current.state.techOpt.chips).toBe(expected.chips);
    expect(result.current.state.techOpt.fodder).toEqual(expected.fodder);
    expect(toasts.at(-1)).toBe('已同步当前配置');

    // Same total fodder count, but higher tier reduced and lower tier (Epic) increased -> still treated as downgrade
    const higherTier = (
      ['Eternal', 'Legend4', 'Legend3', 'Legend2', 'Legend1', 'Legend', 'Epic3', 'Epic2', 'Epic1'] as const
    ).find((t) => expected.fodder[t] > 0)!;
    expect(higherTier).toBeDefined();
    act(() => {
      result.current.techOptFlow.patchTechOpt({
        fodder: {
          ...expected.fodder,
          [higherTier]: expected.fodder[higherTier] - 1,
          Epic: expected.fodder.Epic + 1,
        },
      });
    });

    await act(async () => {
      await result.current.techOptFlow.startOptimize();
    });
    expect(result.current.techOptFlow.results).toHaveLength(1);
    expect(result.current.techOptFlow.errorText).toBe('');
  });
});

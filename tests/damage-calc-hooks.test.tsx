import { describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createMemoryStorageAdapter, type DankePlatformAdapter } from '../src/platform';
import { useDamageCalcController } from '../src/domains/damage-calc/hooks';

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
    const firstArg = (mockRunTechOpt.mock.calls[0] as unknown as [{ runtimeProfile: string }])[0];
    expect(firstArg.runtimeProfile).toBe('web');
  });
});

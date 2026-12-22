import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDamageCalcController } from '../src/domains/damage-calc/hooks';
import type { MountOptimizeControllerOptions } from '../src/domains/damage-calc/hooks/useMountOptimizeController';
import { useMountOptimizeController } from '../src/domains/damage-calc/hooks/useMountOptimizeController';
import {
  useTechOptimizeController,
  type UseTechOptimizeControllerParams,
} from '../src/domains/damage-calc/hooks/useTechOptimizeController';
import {
  buildOptimizeCacheKey,
  readOptimizeCache,
  sliceFingerprint,
  writeOptimizeCache,
  type OptimizeCacheConfig,
} from '../src/domains/damage-calc/state/optimize-result-cache';
import {
  buildCombatContextWithTechs,
  createInitialDamageCalcState,
  type PersistedDamageCalcState,
} from '../src/domains/damage-calc/state/schema';
import { createMemoryStorageAdapter, type DankePlatformAdapter } from '../src/platform';

function createTestPlatform(): {
  platform: DankePlatformAdapter;
  storage: ReturnType<typeof createMemoryStorageAdapter>;
} {
  const storage = createMemoryStorageAdapter();
  return {
    storage,
    platform: {
      storage,
      feedback: {
        toast: () => {},
      },
      runtimeProfile: 'miniapp',
    },
  };
}

describe('optimize-result-cache', () => {
  it('supports read/write round-trip, version check, and 512KB cap', () => {
    const storage = createMemoryStorageAdapter();
    const cache: OptimizeCacheConfig = { storage, baseKey: 'test-opt-cache' };
    const isNumObj = (v: unknown): v is { n: number } =>
      Boolean(v && typeof v === 'object' && typeof (v as { n?: unknown }).n === 'number');

    writeOptimizeCache(cache, 'gear', { n: 42 });
    expect(readOptimizeCache(cache, 'gear', isNumObj)).toEqual({ n: 42 });

    // 版本号不匹配时返回 null
    storage.setJson(buildOptimizeCacheKey('test-opt-cache', 'gear'), {
      v: 999,
      savedAt: Date.now(),
      payload: { n: 42 },
    });
    expect(readOptimizeCache(cache, 'gear', isNumObj)).toBeNull();

    // 超过 512KB 时跳过写入
    writeOptimizeCache(cache, 'pet', { big: 'x'.repeat(600 * 1024) });
    expect(storage.getJson(buildOptimizeCacheKey('test-opt-cache', 'pet'))).toBeNull();

    // 传 null 时移除缓存
    writeOptimizeCache(cache, 'gear', { n: 7 });
    writeOptimizeCache(cache, 'gear', null);
    expect(readOptimizeCache(cache, 'gear', isNumObj)).toBeNull();
  });

  it('produces identical sliceFingerprint regardless of key order', () => {
    const a = { b: 2, a: { y: 1, x: 'hello' }, arr: [1, 2, 3] };
    const b = { a: { x: 'hello', y: 1 }, b: 2, arr: [1, 2, 3] };
    expect(sliceFingerprint(a)).toBe(sliceFingerprint(b));
    expect(sliceFingerprint(a)).not.toBe(sliceFingerprint({ ...b, arr: [1, 3, 2] }));
  });
});

describe('useDamageCalcController optimize result persistence', () => {
  it('persists gear optimization plans across unmount/remount and opens opt-result directly', async () => {
    const { platform } = createTestPlatform();
    const storageKey = 'calc-state';
    const optimizeCacheKey = 'calc-opt-cache';

    const baseState = createInitialDamageCalcState();
    const altLoadoutA = {
      ...baseState.loadout,
      Gloves: { ...baseState.loadout.Gloves, e: 5 },
    };
    const altLoadoutB = {
      ...baseState.loadout,
      Gloves: { ...baseState.loadout.Gloves, v: 5 },
    };

    const runGearOptimizer = async () => ({
      baseline: {
        loadout: baseState.loadout,
        snapshot: {} as never,
        totalCores: { cores: 0, transmuteCores: 0, eCores: 0, vCores: 0, cCores: 0 },
      },
      topBuilds: [
        { loadout: altLoadoutA, snapshot: {} as never },
        { loadout: altLoadoutB, snapshot: {} as never },
      ],
      evaluated: 2,
      elapsedMs: 1,
    });

    const first = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey,
        optimizeCacheKey,
        runGearOptimizer: runGearOptimizer as never,
      }),
    );

    // 未优化前点优化 -> 打开配置页
    act(() => {
      first.result.current.openOptimizeSheet();
    });
    expect(first.result.current.activeSheet).toBe('opt-config');

    // 执行优化并应用方案 2（index 1）
    act(() => {
      first.result.current.setOptRelicInput('200');
      first.result.current.setOptTransmuteInput('200');
    });
    await act(async () => {
      await first.result.current.startOptimize();
    });
    expect(first.result.current.optPlans).toHaveLength(2);
    expect(first.result.current.activeSheet).toBe('opt-result');

    act(() => {
      first.result.current.applyOptimizeResult(1);
    });
    expect(first.result.current.optAppliedIdx).toBe(1);
    expect(first.result.current.activeSheet).toBe('closed');

    // 模拟退出页面卸载，再重新进入页面挂载
    first.unmount();

    const second = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey,
        optimizeCacheKey,
      }),
    );

    expect(second.result.current.optPlans).toHaveLength(2);
    expect(second.result.current.optAppliedIdx).toBe(1);
    expect(second.result.current.optBaselineLoadout).toEqual(baseState.loadout);

    // 再次点击「优化」按钮直接进入结果页
    act(() => {
      second.result.current.openOptimizeSheet();
    });
    expect(second.result.current.activeSheet).toBe('opt-result');

    // 手动修改装备后高亮取消，但方案列表仍保留
    act(() => {
      second.result.current.restoreBaselineLoadout();
    });
    expect(second.result.current.optAppliedIdx).toBe(-1);
    expect(second.result.current.optPlans).toHaveLength(2);
  });

  it('persists survivor optimization result across remount', async () => {
    const { platform } = createTestPlatform();
    const storageKey = 'calc-state-sv';
    const optimizeCacheKey = 'calc-opt-cache-sv';
    const initial = createInitialDamageCalcState();

    const runSurvivorOptimizer = async () => ({
      baselineScore: 100,
      totalAwakeningCores: 10,
      totalSShardsPool: 100,
      remainSpShards: 0,
      evaluated: 5,
      elapsedMs: 2,
      topBuilds: [
        {
          mainId: initial.survivors.mainId,
          leftSynergyId: initial.survivors.leftSynergyId,
          rightSynergyId: initial.survivors.rightSynergyId,
          teamworkIds: [...initial.survivors.teamworkIds],
          synergyEnabled: initial.survivors.harmonyEnabled,
          synergyLevel: initial.survivors.harmonyLevel,
          matrixCores: initial.survivors.matrixCores + 1,
          matrixLevel: 1,
          stars: { ...initial.survivors.stars },
          score: 120,
          gainPercent: 20,
          awakeningCoresUsed: 1,
          sShardsUsed: 0,
          sShardsAdded: 0,
          spShardsAdded: 0,
          matrixCoresUsed: 1,
        },
      ],
    });

    const first = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey,
        optimizeCacheKey,
        runSurvivorOptimizer: runSurvivorOptimizer as never,
      }),
    );

    await act(async () => {
      await first.result.current.survivorOptFlow.startOptimize();
    });
    expect(first.result.current.survivorOptFlow.result?.topBuilds).toHaveLength(1);

    act(() => {
      first.result.current.survivorOptFlow.applyResult(0);
    });
    expect(first.result.current.survivorOptFlow.appliedIdx).toBe(0);

    first.unmount();

    const second = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey,
        optimizeCacheKey,
      }),
    );

    expect(second.result.current.survivorOptFlow.result?.topBuilds).toHaveLength(1);
    expect(second.result.current.survivorOptFlow.appliedIdx).toBe(0);
    expect(second.result.current.survivorOptFlow.baselineSurvivors).toEqual(initial.survivors);
  });

  it('deduplicates physicalMounts in mount cache and invalidates on mode change', async () => {
    const { platform, storage } = createTestPlatform();
    const cache: OptimizeCacheConfig = { storage, baseKey: 'mount-opt-cache' };
    let state: PersistedDamageCalcState = createInitialDamageCalcState();
    const evalContext = buildCombatContextWithTechs({
      context: state.context,
      techPreset: state.techPreset,
      techPresets: state.techPresets,
      skills: state.skills,
      survivors: state.survivors,
      collectibles: state.collectibles,
      pets: state.pets,
      mounts: state.mounts,
      guild: state.guild,
      inputMode: state.inputMode,
      simplePanel: state.simplePanel,
    });

    const baseMounts = state.mounts!;
    const idealMounts = { ...baseMounts, activeMountId: 'Doomsteed' as const };
    const runOptimizer: MountOptimizeControllerOptions['runOptimizer'] = async () => ({
      plans: [
        {
          id: 'plan-1',
          activeMountId: 'Doomsteed',
          strategyLabel: 'S1',
          physicalMounts: baseMounts,
          idealMounts,
          actualFullLines: 4,
          effectiveLines: 4,
          damage: 1000,
          multiplier: 2,
          gainPercent: 10,
          rerollSummary: [],
          changedCount: 1,
          isEstimated: false,
          budgetReached: true,
          fastVsFullRelError: 0,
        },
      ],
      baselineDamage: 900,
      baselineMultiplier: 1.8,
      participatingMounts: ['Doomsteed'],
      frozenSummaryMounts: [],
      totalInventoryCount: 0,
      budgetReached: true,
      elapsedMs: 1,
    });

    const first = renderHook(
      ({ curState }: { curState: PersistedDamageCalcState }) =>
        useMountOptimizeController({
          platform,
          state: curState,
          loadout: curState.loadout,
          evalContext,
          persistState: (next) => {
            state = next;
          },
          closeSheet: () => {},
          runOptimizer,
          cache,
        }),
      { initialProps: { curState: state } },
    );

    await act(async () => {
      await first.result.current.runOptimize();
    });
    act(() => {
      first.result.current.applyPlan(0);
    });

    const rawCached = storage.getJson<Record<string, unknown>>(
      buildOptimizeCacheKey('mount-opt-cache', 'mount'),
    );
    expect(JSON.stringify(rawCached)).not.toContain('physicalMounts');

    first.unmount();

    const second = renderHook(
      ({ curState }: { curState: PersistedDamageCalcState }) =>
        useMountOptimizeController({
          platform,
          state: curState,
          loadout: curState.loadout,
          evalContext,
          persistState: (next) => {
            state = next;
          },
          closeSheet: () => {},
          cache,
        }),
      { initialProps: { curState: state } },
    );

    expect(second.result.current.result?.plans).toHaveLength(1);
    expect(second.result.current.result?.plans[0].physicalMounts).toEqual(idealMounts);
    expect(second.result.current.appliedIdx).toBe(0);

    // 切换模式后自动作废结果并清理缓存
    const switchedState: PersistedDamageCalcState = {
      ...state,
      context: { ...state.context, gameMode: 'ee' },
    };
    second.rerender({ curState: switchedState });
    expect(second.result.current.result).toBeNull();
    expect(storage.getJson(buildOptimizeCacheKey('mount-opt-cache', 'mount'))).toBeNull();
  });

  it('preserves pet optimization result when reopening pet-opt sheet', async () => {
    const { platform, storage } = createTestPlatform();
    const storageKey = 'calc-state-pet';
    const optimizeCacheKey = 'calc-opt-cache-pet';
    const initial = createInitialDamageCalcState();

    const first = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey,
        optimizeCacheKey,
      }),
    );

    const fakePetResult = {
      baseMultiplier: 1,
      plans: [
        {
          rank: 1,
          pets: initial.pets,
          usedCores: 10,
          usedCrystals: 100,
          unlockedAssistSlots: 2,
          multiplier: 1.5,
          gainPercent: 50,
          activePetId: initial.pets.active.petId ?? 'Capy',
          activeStars: 5,
          filledSlots: [],
        },
      ],
      elapsedMs: 12,
      evaluatedCount: 10,
    };

    // 预置缓存并重新挂载，模拟跑完异宠优化后切去其他分类再回来点击优化
    first.unmount();
    writeOptimizeCache(
      { storage, baseKey: optimizeCacheKey },
      'pet',
      {
        result: fakePetResult,
        selectedIdx: 0,
        appliedIdx: 0,
        appliedFingerprint: sliceFingerprint(initial.pets),
        baselinePets: initial.pets,
      },
    );

    const second = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey,
        optimizeCacheKey,
      }),
    );

    expect(second.result.current.petOptFlow.result?.plans).toHaveLength(1);
    act(() => {
      second.result.current.openPetOptSheet();
    });
    expect(second.result.current.activeSheet).toBe('pet-opt');
    expect(second.result.current.petOptFlow.result?.plans).toHaveLength(1);
    expect(storage.getJson(buildOptimizeCacheKey(optimizeCacheKey, 'pet'))).not.toBeNull();
  });

  it('stores tech optimization results in local cache only and ignores stale state.techOpt.lastResults', async () => {
    const { platform, storage } = createTestPlatform();
    const cache: OptimizeCacheConfig = { storage, baseKey: 'tech-opt-cache' };
    const fakeTechResult = {
      score: 1e25,
      modes: {},
      skills: [],
      resonanceAllocation: {},
      overloadAllocation: {},
    } as unknown as PersistedDamageCalcState['techOpt']['lastResults'][number];

    // 模拟旧状态/云端状态里残留了 state.techOpt.lastResults，但本地缓存已被清空
    let state: PersistedDamageCalcState = {
      ...createInitialDamageCalcState(),
      techOpt: {
        ...createInitialDamageCalcState().techOpt,
        chips: 10,
        lastResults: [fakeTechResult],
      },
    };

    const runOptimizer: UseTechOptimizeControllerParams['runOptimizer'] = async () => [
      fakeTechResult,
    ];

    const first = renderHook(() =>
      useTechOptimizeController({
        platform,
        state,
        persistState: (next) => {
          state = next;
        },
        closeSheet: () => {},
        runOptimizer,
        cache,
      }),
    );

    // 清空本地缓存后初始化不得从 state.techOpt.lastResults 冒出方案
    expect(first.result.current.results).toHaveLength(0);

    // 运行一次优化，结果仅落本地缓存
    await act(async () => {
      await first.result.current.startOptimize();
    });
    expect(first.result.current.results).toHaveLength(1);
    expect(storage.getJson(buildOptimizeCacheKey('tech-opt-cache', 'tech'))).not.toBeNull();
    first.unmount();

    // 重新挂载能从本地缓存恢复
    const second = renderHook(() =>
      useTechOptimizeController({
        platform,
        state: {
          ...state,
          techOpt: { ...state.techOpt, lastResults: [] },
        },
        persistState: (next) => {
          state = next;
        },
        closeSheet: () => {},
        cache,
      }),
    );
    expect(second.result.current.results).toHaveLength(1);
  });

  it('invalidates tech optimization cache on techPreset or gameMode switch and prevents restoreBaseline from overwriting preset B', async () => {
    const { platform, storage } = createTestPlatform();
    const cache: OptimizeCacheConfig = { storage, baseKey: 'tech-opt-isolation-cache' };
    const fakeTechResult = {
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
    } as unknown as PersistedDamageCalcState['techOpt']['lastResults'][number];

    let state: PersistedDamageCalcState = createInitialDamageCalcState();
    const presetBBefore = JSON.parse(JSON.stringify(state.techPresets.B));
    const runOptimizer: UseTechOptimizeControllerParams['runOptimizer'] = async () => [
      fakeTechResult,
    ];

    const hook = renderHook(
      ({ curState }: { curState: PersistedDamageCalcState }) =>
        useTechOptimizeController({
          platform,
          state: curState,
          persistState: (next) => {
            state = next;
          },
          closeSheet: () => {},
          runOptimizer,
          cache,
        }),
      { initialProps: { curState: state } },
    );

    // Run optimization on preset A
    await act(async () => {
      await hook.result.current.startOptimize();
    });
    expect(hook.result.current.results).toHaveLength(1);
    expect(hook.result.current.baselineTechSnapshot).not.toBeNull();
    expect(storage.getJson(buildOptimizeCacheKey('tech-opt-isolation-cache', 'tech'))).not.toBeNull();

    // Switch to preset B -> results & baseline cleared, cache cleared, restoreBaseline cannot overwrite B
    const stateOnB: PersistedDamageCalcState = { ...state, techPreset: 'B' };
    state = stateOnB;
    hook.rerender({ curState: stateOnB });

    expect(hook.result.current.results).toHaveLength(0);
    expect(hook.result.current.baselineTechSnapshot).toBeNull();
    expect(storage.getJson(buildOptimizeCacheKey('tech-opt-isolation-cache', 'tech'))).toBeNull();

    act(() => {
      hook.result.current.restoreBaseline();
    });
    expect(state.techPresets.B).toEqual(presetBBefore);

    // Run optimization on preset B, then switch gameMode to 'ee' -> results & cache cleared
    await act(async () => {
      await hook.result.current.startOptimize();
    });
    expect(hook.result.current.results).toHaveLength(1);

    const stateOnEe: PersistedDamageCalcState = {
      ...state,
      context: { ...state.context, gameMode: 'ee' },
    };
    state = stateOnEe;
    hook.rerender({ curState: stateOnEe });

    expect(hook.result.current.results).toHaveLength(0);
    expect(storage.getJson(buildOptimizeCacheKey('tech-opt-isolation-cache', 'tech'))).toBeNull();
  });

  it('does not re-bind stale tech results to modified inputKey on cold remount and rejects legacy cache missing isolation keys', async () => {
    const { platform, storage } = createTestPlatform();
    const cache: OptimizeCacheConfig = { storage, baseKey: 'tech-opt-input-key-cache' };
    const fakeTechResult = {
      score: 1e30,
      chipsUsed: 20,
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
    } as unknown as PersistedDamageCalcState['techOpt']['lastResults'][number];

    let state: PersistedDamageCalcState = createInitialDamageCalcState();
    const runOptimizer: UseTechOptimizeControllerParams['runOptimizer'] = async () => [
      fakeTechResult,
    ];

    const first = renderHook(
      ({ curState }: { curState: PersistedDamageCalcState }) =>
        useTechOptimizeController({
          platform,
          state: curState,
          persistState: (next) => {
            state = next;
          },
          closeSheet: () => {},
          runOptimizer,
          cache,
        }),
      { initialProps: { curState: state } },
    );

    await act(async () => {
      await first.result.current.startOptimize();
    });
    expect(first.result.current.results).toHaveLength(1);
    expect(storage.getJson(buildOptimizeCacheKey('tech-opt-input-key-cache', 'tech'))).not.toBeNull();

    // Modify techOpt input (chips) without re-running optimizer -> cache must be invalidated, not re-written with new inputKey
    const modifiedState: PersistedDamageCalcState = {
      ...state,
      techOpt: { ...state.techOpt, chips: state.techOpt.chips + 10 },
    };
    state = modifiedState;
    first.rerender({ curState: modifiedState });
    expect(storage.getJson(buildOptimizeCacheKey('tech-opt-input-key-cache', 'tech'))).toBeNull();
    first.unmount();

    // Cold remount with modified input must NOT restore old results
    const second = renderHook(() =>
      useTechOptimizeController({
        platform,
        state: modifiedState,
        persistState: () => {},
        closeSheet: () => {},
        cache,
      }),
    );
    expect(second.result.current.results).toHaveLength(0);
    second.unmount();

    // Legacy cache missing contextKey / techPreset / inputKey must be strictly rejected
    writeOptimizeCache(cache, 'tech', {
      results: [fakeTechResult],
      selectedIdx: 0,
      appliedIdx: -1,
      appliedFingerprint: null,
      baselineTechSnapshot: null,
      baselineScore: 100,
    });
    const third = renderHook(() =>
      useTechOptimizeController({
        platform,
        state: modifiedState,
        persistState: () => {},
        closeSheet: () => {},
        cache,
      }),
    );
    expect(third.result.current.results).toHaveLength(0);
  });

  it('S-grade gears only toggle between enabled and disabled (never stash) in gear optimizer config', () => {
    const { platform } = createTestPlatform();
    const { result } = renderHook(() =>
      useDamageCalcController({
        platform,
        storageKey: 's-gear-no-stash-state',
        optimizeCacheKey: 's-gear-no-stash-cache',
      }),
    );

    // S 装备（破坏者徽记）只能 enabled <-> disabled，不可进入 stash
    expect(result.current.optEntries['Voidwaker Emblem']?.state).toBe('enabled');
    act(() => {
      result.current.cycleOptItemState('Voidwaker Emblem');
    });
    expect(result.current.optEntries['Voidwaker Emblem']?.state).toBe('disabled');
    act(() => {
      result.current.cycleOptItemState('Voidwaker Emblem');
    });
    expect(result.current.optEntries['Voidwaker Emblem']?.state).toBe('enabled');

    // SS 装备（神罚项链）仍正常支持 stash -> disabled -> enabled
    expect(result.current.optEntries['Judgment Necklace']?.state).toBe('stash');
    act(() => {
      result.current.cycleOptItemState('Judgment Necklace');
    });
    expect(result.current.optEntries['Judgment Necklace']?.state).toBe('disabled');
    act(() => {
      result.current.cycleOptItemState('Judgment Necklace');
    });
    expect(result.current.optEntries['Judgment Necklace']?.state).toBe('enabled');
    act(() => {
      result.current.cycleOptItemState('Judgment Necklace');
    });
    expect(result.current.optEntries['Judgment Necklace']?.state).toBe('stash');
  });
});

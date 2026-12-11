import { describe, expect, it } from 'vitest';
import {
  SioImportError,
  calcTechChipAndLegendCost,
  computeDamageCalcStateHash,
  createInitialDamageCalcState,
  decodeSioJsonUrlLzma,
  loadDamageCalcState,
  parseSioConfigString,
  replaceMountBoardSnapshot,
  restoreSioMinifiedObject,
  runGearCoreOptimizer,
  saveDamageCalcState,
  summarizeCalcConfigForDiff,
  createEmptyMountsState,
} from '../src/domains/damage-calc';

function makeDefaultState() {
  return createInitialDamageCalcState();
}

const REAL_LZMA_VECTOR =
  'XQAAAQD__________wBtAFZ5B3rFIAzjkE6rcfpm4ahrdGZq3HONlH8mcOG7MnTvq9ntL_Bj_U9fJGN88zkgsk_hb7TnC0XRORe6ZuOjCvdlESUHhgvLXB73wGqlI4D3mtHI4Vm0wTHP_ESL_TRMCLiVlgYqDi89AfNgK_WbGh2VysHu7TaFj-dPhEDBWYVvNdWh77CcCkBt9SjhsRz5zu4XIZfHfvpNyxa2S9-cIDn-ttsHx4hj7cL1bclttSHTpOetCCN4EppqfUKx6FKW3VmQHeN7yEKGYO4Fat-ArxuEnbtw5DV5sfKCBXQLVq7auxCoFNJae_zMtUJBxIlab06gVzxxvOAJi3FYe7FtZ1v4XKeOUGl3ZvAt_conm2jwAAD__7xbFtBdRpx_y06FOUxkOlDsYHlwypZZO8zm-6v_yYuFOg';

describe('SIO config importer & LZMA1 decoder', () => {
  it('decodes real safe64 + LZMA1 + msgpack SIO export string', () => {
    const raw = decodeSioJsonUrlLzma(REAL_LZMA_VECTOR);
    expect(raw).toContain('"Taloxa"');
    expect(raw).toContain('"Gravity Singularity"');

    const base = makeDefaultState();
    const res = parseSioConfigString(REAL_LZMA_VECTOR, base);
    expect(res.nextState.context.atkBase).toBe(123456);
    expect(res.nextState.context.atkFinal).toBe(234567);
    expect(res.nextState.loadout.Weapon.e).toBe(5);
    expect(res.nextState.loadout.Weapon.v).toBe(4);
    expect(res.nextState.loadout.Weapon.c).toBe(6);
    expect(res.nextState.loadout.Weapon.x).toBe(3);
    expect(res.nextState.survivors.harmonyEnabled).toBe(true);
    expect(res.nextState.survivors.harmonyLevel).toBe(45);
    expect(res.nextState.survivors.mainId).toBe('Taloxa');
    expect(res.nextState.survivors.stars.Taloxa).toBe(12);
    expect(res.nextState.collectibles.stars['Ultimate Infinite Source']).toBe(10);
    expect(res.nextState.collectibles.stars['Gravity Singularity']).toBe(6);
    expect(res.nextState.techPresets[res.nextState.techPreset]['Energy Guidance System'].resonance).toBe(9000);
    expect(res.summary.gearCount).toBe(1);
    expect(res.summary.deployedTechCount).toBe(1);
  });

  it('restores minified _V: 5 dictionary keys', () => {
    // SIO_KEY_DICT: a=0(meta), j=9(items), t=19(name), w=22(e), u=20(v), v=21(c), a8=81(x)
    const minified = {
      _V: 5,
      a: { atkBase: 50000, mainHero: 'Master Yang' },
      j: { Weapon: { t: 'Twin Lance', w: 3, u: 2, v: 2 } },
    };
    const restored = restoreSioMinifiedObject(minified) as Record<string, unknown>;
    expect(restored.meta).toBeDefined();
    expect(restored.items).toBeDefined();
    const parsed = parseSioConfigString(JSON.stringify(minified), makeDefaultState());
    expect(parsed.nextState.context.atkBase).toBe(50000);
    expect(parsed.nextState.loadout.Weapon.e).toBe(3);
  });

  it('throws friendly SioImportError for invalid input', () => {
    expect(() => parseSioConfigString('not-valid-data!!!', makeDefaultState())).toThrow(SioImportError);
  });

  it('decodes full real SIO v5 export with customSets, xeno pet skills, Sync Rate and non-null warnings', () => {
    const userVector =
      'XQAAAAK1FAAAAAAAAABtBRHGHy3Uia2uW1yO2jlbxwXjjFBsUfku8g0iDrWfu7H6hfiP12XlSWb3FFSzesoaGsf5XCMNG6675QXnEN8yHgH-8REFfREGMNDt2c9ViWZtCDIEO3aLLhgErOKHMqJR6Xv9mx0naD6RyFt4ZbtyF4rQ4Iwysu-dCj8dLXkkh2bzfbNUApcTny7bdsR0Wyzfti35N7BLL03kmRA58r1COZ9vXHGY2gK2HwqI5XW1NRwBRhsb7BoozQkYCSG61GAM39rdvjXlNfaVdy2YD8BwxBLeCicq3azKJYDvOc5YgPkby6-dpkr_rJ3ovLmOTNJVRZHz92StQkIC1FhHQfTOyozXsjZ7LqhFSDhuYiRz8LG5lxHAbJPAyYLg2KZHBloVnuj0kDJ-bKQ3N-jaEXPGHzD2Tq31s_4nZIH1YqlOBOIyoNVn-f1mb8DJWmB3T3TGUWMfPXClH77F5MQb4wtEM3761nafkFUtco-_8C1NzRwmDKM1SxnQ19Zw7xBIlOY2qqqvwmYyltZcM-rL4HuckHNMEDiqljRJJATGa1vG4kAyRd_hV5sBQ6DQVysJSvTFydtAKdwHjwvuDDwLjqxN8mOB07l69Spbat3TlFm_hi6jNXZrRKzShw_I0JEwSEHfSLUKZK5eEumFe96fla0Df1sYua2Rnlv-zmyrHaGhGe7t1xsd2Se0S7R70qMmokQYM6wgsaNSM3pNr8d1511VCXdaOS7SPV2NKQIC41UjWs_v7n_AfmtgqExEhNunKPtzAqlSI5ph6uTD8k_68C48EGRR_Ix39ksy8dfcyrnY7xYFlQPJ7tQi6cbffepkL51xXktJIxLHQPyAyWd9a-S6mqniVwGIOQq6cgGfjdCdrPLZfbsqLagCTXBGBBpVgegr1L614m2dV6ApoglXRVYkKNA3x9AvW6mUosTPp54pf6u-yZ5dagIxE7n4nULf0zvF4xJvvS__zqQUwHxdzj7ZbRZrlUwqqMKwFI8VOWOX4A0N8Ivb95BKuPN7oPY6l6KTNLjeTUPsBMpsi9EWgifqr_bZbTw51YD8lrUbZ5EjxwyyzIpcIRz8mjWj7f18waKJoUm7Qe4UmcOypReHSbd8D7XsFBTPrpMVCWZQa2ADq5oWaDH9a96jBrCMq2JGxjJ4C0LMNBCfk_uJVNZPeT1VPEfLFv6flvBTX-SiE35Z6gxevBGt-85BTbA1rOqivBDnNHOHCIxB-67rMUzA8Cf4ZpwDzMY_VBYMCHFosxqiHFgaVMtC4V5ZFNXxNvIzE1s7ZYOGuAFoqSzVQwwOV_F323lTjpb9TkfBNa9QQdMnwKGsp1RbdbopN8RKeSfyC1mevFIErnFGcuOj4C_lg4nnYqrMyYoK0vf_uszJnzh3Qs7zZZwDrcnRgSNDapkX6J5OqT5OeOvKmRqGu09aPMOECcay0Il-7gL_aoyOT1EVrCfqU8SIGD1-UzVVQ6yCybrLuD7-v10jG7eAM4P66tXGOcoaiqrcrFHU2Pup3VmyjBnYUMOaEbY0IXl_bMuMKx15PEaRsdi-9N7mnpMTmlYH7F262SMraeg2fW9AnotpPg8zhvn_9zj_Yw';
    const res = parseSioConfigString(userVector, makeDefaultState());
    expect(Array.isArray(res.warnings)).toBe(true);
    expect(res.nextState.loadout.Necklace.gearId).toBe('Voidwaker Emblem');
    expect(res.nextState.loadout.Necklace.stashChaos).toBe(true);
    expect(res.nextState.loadout.Necklace.c).toBe(3);
    expect(res.nextState.loadout.Belt.gearId).toBe('Twisting Belt');
    expect(res.nextState.loadout.Belt.stashChaos).toBe(true);
    expect(res.nextState.loadout.Belt.c).toBe(3);
    expect(res.nextState.survivors.mainId).toBe('Elaine');
    expect(res.nextState.survivors.teamworkIds).toEqual([
      'Taloxa',
      'Raphael',
      'Leonardo',
      'Michelangelo',
    ]);
    const preset = res.nextState.techPresets[res.nextState.techPreset];
    expect(preset['Phase Driver'].overload).toBe(18);
    expect(preset['Phase Driver'].multChips).toBe(90);
    expect(preset['Hi-Gravity Pulser'].multChips).toBe(6);
    expect(preset['Energy Guidance System'].multChips).toBe(1);
    expect(calcTechChipAndLegendCost(preset)).toEqual({ chips: 166, extraLegends: 16 });
    expect(res.nextState.techOpt.chips).toBe(166);
    expect(res.nextState.techOpt.fodder.Eternal).toBe(12);
    expect(res.nextState.techOpt.fodder.Legend).toBe(22);
    expect(res.nextState.techOpt.reservedLegends).toBe(16);
    expect(res.nextState.collectibles.customSets[0]).toEqual({
      level: 4,
      collectibles: ['Memory Editor', 'Holodream Fluid', 'Taurus Starlight', 'Aquarius Starlight'],
    });
    expect(res.nextState.collectibles.stars['Ultimate Infinite Source']).toBe(1);
    expect(res.nextState.pets.active).toEqual({
      petId: 'Umbral Soul',
      skills: ['chilled', 'shieldDamage', 'xenoResDamage', 'atkPercent'],
    });
    expect(res.nextState.pets.assists[0]).toEqual({
      petId: 'Nutjob',
      skills: ['poisoned', 'xenoResDamage', 'xenoResChance', 'weakened'],
    });
    // 200 (SIO net) + 30 (3 pets at 9★+: 5+10+15) + 10 (Realizing Childhood Dreams gold3) = 240
    expect(res.nextState.pets.syncRateOverride).toBe(240);
  });

  it('avoids duplicating mainId into teamworkIds when SIO teamwork has < 4 slots or None', () => {
    const base = makeDefaultState();
    const res = parseSioConfigString(
      JSON.stringify({
        meta: {
          mainHero: 'Elaine',
          teamwork: ['Taloxa', 'None', 'Elaine', 'Raphael'],
        },
      }),
      base,
    );
    expect(res.nextState.survivors.mainId).toBe('Elaine');
    expect(res.nextState.survivors.teamworkIds.slice(0, 2)).toEqual(['Taloxa', 'Raphael']);
    expect(res.nextState.survivors.teamworkIds).not.toContain('Elaine');
    expect(new Set(res.nextState.survivors.teamworkIds).size).toBe(4);
  });

  it('maps SIO mounts (5 mount indices, 0★ unlocked, disabled, no active, missing vs explicit empty, save & reload)', () => {
    const base = makeDefaultState();
    // 1. 完整 5 车索引还原（minified 数组 + active 索引 4 = Ruinous Warskitter）
    const minifiedMounts = {
      _V: 5,
      mounts: {
        active: 4,
        data: [
          { enabled: 1, stars: 0, lines: 4, stats: { poisoned: 100 } }, // 0: Doomsteed (0★ unlocked)
          { enabled: 0, stars: 0, stats: {} }, // 1: Tech Hoverboard (locked)
          { enabled: 1, stars: 8, lines: 8, stats: { critDamage: 50 } }, // 2: Electric Scooter
          { enabled: 1, stars: 4, lines: 6, stats: { chilled: 80 } }, // 3: Netherflame Stalker
          { enabled: 1, stars: 2, lines: 5, stats: { shieldDamage: 120 } }, // 4: Ruinous Warskitter
        ],
      },
    };
    const parsed = parseSioConfigString(JSON.stringify(minifiedMounts), base);
    expect(parsed.summary.skippedSections).not.toContain('载具');
    expect(parsed.summary.mountEnabledCount).toBe(4);
    expect(parsed.nextState.mounts?.activeMountId).toBe('Ruinous Warskitter');
    expect(parsed.nextState.mounts?.mounts.Doomsteed.enabled).toBe(true);
    expect(parsed.nextState.mounts?.mounts.Doomsteed.stars).toBe(0);
    expect(parsed.nextState.mounts?.mounts['Tech Hoverboard'].enabled).toBe(false);
    expect(parsed.nextState.mounts?.mounts['Electric Scooter'].stars).toBe(8);
    expect(parsed.nextState.mounts?.mounts['Netherflame Stalker'].stars).toBe(4);
    expect(parsed.nextState.mounts?.sioSnapshot?.activeMountId).toBe('Ruinous Warskitter');

    // 2. 无出战车（active: null）
    const noActive = parseSioConfigString(
      JSON.stringify({ mounts: { active: null, data: { Doomsteed: { enabled: true, stars: 0 } } } }),
      base,
    );
    expect(noActive.nextState.mounts?.activeMountId).toBeNull();
    expect(noActive.nextState.mounts?.mounts.Doomsteed.enabled).toBe(true);

    // 3. 缺失 mounts 段不误清现有实盘
    const withBoard = {
      ...base,
      mounts: replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
        enabled: true,
        stars: 4,
        setActive: true,
        placements: [
          {
            id: 'p1',
            mountId: 'Doomsteed',
            shape: 'O',
            quality: 'red',
            stat: 'damageBoss',
            row: 0,
            col: 0,
            rotation: 0,
          },
        ],
      }),
    };
    const unrelatedImport = parseSioConfigString(
      JSON.stringify({ meta: { atkBase: 99999 } }),
      withBoard,
    );
    expect(unrelatedImport.nextState.mounts?.mounts.Doomsteed.source).toBe('board');
    expect(unrelatedImport.nextState.mounts?.mounts.Doomsteed.placements).toHaveLength(1);

    // 4. 显式空 mounts: {} 重置载具段
    const explicitEmpty = parseSioConfigString(JSON.stringify({ mounts: {} }), withBoard);
    expect(explicitEmpty.nextState.mounts?.activeMountId).toBeNull();
    expect(explicitEmpty.nextState.mounts?.mounts.Doomsteed.source).toBe('empty');

    // 5. 保存并重开无损还原
    const store = new Map<string, string>();
    const memStorage = {
      get: (k: string) => store.get(k) ?? null,
      set: (k: string, v: string) => {
        store.set(k, v);
        return true;
      },
      remove: (k: string) => {
        store.delete(k);
        return true;
      },
      getJson: <T,>(k: string): T | null => {
        const raw = store.get(k);
        return raw ? (JSON.parse(raw) as T) : null;
      },
      setJson: (k: string, v: unknown) => {
        store.set(k, JSON.stringify(v));
        return true;
      },
    };
    saveDamageCalcState(memStorage, 'dc_mounts_test', parsed.nextState);
    const reloaded = loadDamageCalcState(memStorage, 'dc_mounts_test');
    expect(reloaded.mounts?.activeMountId).toBe('Ruinous Warskitter');
    expect(reloaded.mounts?.mounts['Ruinous Warskitter'].sioStats?.shieldDamage).toBe(120);
  });
});

describe('Cloud sync hash & diff summary', () => {
  it('produces deterministic hash regardless of object key order and ignores collapsed UI state', () => {
    const s1 = makeDefaultState();
    const s2 = JSON.parse(JSON.stringify(s1));
    s2.collapsed.gear = !s2.collapsed.gear;
    expect(computeDamageCalcStateHash(s1)).toBe(computeDamageCalcStateHash(s2));

    s2.context.atkBase += 1;
    expect(computeDamageCalcStateHash(s1)).not.toBe(computeDamageCalcStateHash(s2));

    const summary = summarizeCalcConfigForDiff(s1);
    expect(summary.atkBase).toBe(s1.context.atkBase);
    expect(summary.relicCores).toBeGreaterThanOrEqual(0);
  });
});

describe('Gear core optimizer high-budget decoupled solver (233 relic + 41 transmute)', () => {
  it('solves 233 relic + 41 transmute in under 1500ms within budget', () => {
    const state = makeDefaultState();
    const t0 = Date.now();
    const result = runGearCoreOptimizer({
      context: state.context,
      currentLoadout: state.loadout,
      budget: {
        relicCores: 233,
        transmuteCores: 41,
        eCores: 9999,
        vCores: 9999,
        cCores: 9999,
        minRelicCores: 0,
        minTransmuteCores: 0,
      },
      generateCurve: false,
    });
    const elapsed = Date.now() - t0;
    expect(result.topBuilds.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(1500);
    const best = result.topBuilds[0];
    expect(best.usedCores.relicCores).toBeLessThanOrEqual(233);
    expect(best.usedCores.transmuteCores).toBeLessThanOrEqual(41);
    expect(best.usedCores.relicCores).toBeGreaterThan(200);
    expect(best.usedCores.transmuteCores).toBe(41);
  });
});

import { describe, expect, it } from 'vitest';
import {
  aggregateXenoPetStats,
  buildCombatContextWithTechs,
  calcXenoPetResourceSummary,
  calcXenoPetSkillPanelSummary,
  createDefaultXenoPetsState,
  createInitialDamageCalcState,
  evaluateLoadout,
  getXenoSkillValue,
  parseSioConfigString,
  runPetOptimizer,
  runPetOptimizerAsync,
  applyLinkedStarChange,
  runGearCoreOptimizer,
} from '../src/domains/damage-calc';

function makeDefaultState() {
  return createInitialDamageCalcState();
}

describe('Xeno Pets evaluation engine', () => {
  it('scales skill values dynamically by pet stars and clamps syncRate >= autoMinSyncRate', () => {
    expect(getXenoSkillValue('xenoResChance', 0)).toBe(3);
    expect(getXenoSkillValue('xenoResChance', 6)).toBe(15);
    expect(getXenoSkillValue('xenoResChance', 10)).toBe(30);
    expect(getXenoSkillValue('poisoned', 10)).toBe(50);

    const pets = createDefaultXenoPetsState();
    pets.active = {
      petId: 'Umbral Soul',
      skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'poisoned'],
    };
    pets.assists[0] = {
      petId: 'Capy',
      skills: ['xenoResChance', 'xenoResDamage', 'weakened', 'atkPercent'],
    };
    pets.stars['Umbral Soul'] = 10; // 50 cores, 490 crystals
    pets.stars.Capy = 10; // 50 cores, 490 crystals
    pets.syncRateOverride = 50; // intentionally lower than autoMinSyncRate

    const res = calcXenoPetResourceSummary(pets.stars);
    expect(res.cores).toBe(100);
    expect(res.crystals).toBe(980);
    // 100 cores unlocks 5 assist slots (0, 0, 21, 50, 90)
    expect(res.unlockedAssistSlots).toBe(5);
    expect(res.nextUnlockAt).toBe(150);

    const panel = calcXenoPetSkillPanelSummary(pets, 10, 25);
    // base 100 + 2 pets at 9★+ (5+10=15) + external 10 = 125
    expect(panel.autoMinSyncRate).toBe(125);
    expect(panel.effectiveSyncRate).toBe(125); // clamped up from 50
    expect(panel.xenoResChance).toBe(10 + 30 + 30);
    // 10 base + 30 + 30 skills + 18 awakening ((1+2)+(2+4)+(3+6)) + 25 heroXenoResDamage = 113
    expect(panel.xenoResDamage).toBe(10 + 30 + 30 + 18 + 25);
    expect(panel.shieldDamage).toBe(40 + 6);
    expect(panel.poisoned).toBe(50 + 6);
    expect(panel.weakened).toBe(50 + 6);
    expect(panel.chilled).toBe(6);
    expect(panel.atkPercent).toBe(40);

    const agg = aggregateXenoPetStats(pets, { externalSyncRate: 10, heroXenoResDamage: 25 });
    expect(agg.xenoResMultiplier).toBeGreaterThan(0);
    expect(agg.xenoDamage).toBeGreaterThan(0);
    expect(agg.vulnerability).toBe(120); // Umbral Soul 4★ + 10★
    // 防双算验证：aggregateXenoPetStats 不重复叠加觉醒之力，且不把 heroXenoResDamage 混入 out.xenoResDamage
    expect(agg.xenoResDamage).toBe(10 + 30 + 30 + 18);
    expect(agg.shieldDamage).toBe(46);
    expect(agg.poisoned).toBe(56);
    expect(agg.weakened).toBe(56);
    expect(agg.chilled).toBe(6);
  });

  it('integrates Xeno Pets into main damage multiplier', () => {
    const state = makeDefaultState();
    const baseCtx = buildCombatContextWithTechs(state);
    const baseMult = evaluateLoadout(state.loadout, baseCtx).multiplier;

    const withPets = makeDefaultState();
    withPets.pets.active = {
      petId: 'Umbral Soul',
      skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'],
    };
    withPets.pets.stars['Umbral Soul'] = 10;
    const petCtx = buildCombatContextWithTechs(withPets);
    const petMult = evaluateLoadout(withPets.loadout, petCtx).multiplier;

    expect(petMult).toBeGreaterThan(baseMult);
  });
});

describe('Xeno Pets optimizer', () => {
  it('optimizes within coreBudget + crystalBudget and respects allowedPets subset', () => {
    const state = makeDefaultState();
    const ctx = buildCombatContextWithTechs(state);
    const res = runPetOptimizer({
      loadout: state.loadout,
      context: ctx,
      currentPets: state.pets,
      coreBudget: 60,
      crystalBudget: 800,
      allowedPets: ['Umbral Soul', 'Capy', 'Nutjob'],
      topN: 3,
    });

    expect(res.plans.length).toBeGreaterThan(0);
    expect(res.elapsedMs).toBeLessThan(1500);
    const best = res.plans[0];
    expect(best.usedCores).toBeLessThanOrEqual(60);
    expect(best.usedCrystals).toBeLessThanOrEqual(800);
    expect(['Umbral Soul', 'Capy', 'Nutjob']).toContain(best.activePetId);
    expect(best.pets.stars.Puffo).toBe(0);
    expect(best.pets.stars.Crucker).toBe(0);
    expect(best.multiplier).toBeGreaterThan(res.baseMultiplier);
  });

  it('imports SIO pets and Sync Rate accurately', () => {
    const sioJson = JSON.stringify({
      pets: {
        active: 'Umbral Soul',
        stars: { 'Umbral Soul': 10, Capy: 10, Nutjob: 6 },
        support: [
          { name: 'Umbral Soul', skill: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'] },
          { name: 'Capy', skill: ['xenoResChance', 'poisoned', 'weakened', 'chilled'] },
        ],
      },
      petSkills: { 'Sync Rate': { value: 240 } },
    });
    const parsed = parseSioConfigString(sioJson, makeDefaultState());
    expect(parsed.nextState.pets.active.petId).toBe('Umbral Soul');
    expect(parsed.nextState.pets.stars['Umbral Soul']).toBe(10);
    expect(parsed.nextState.pets.stars.Capy).toBe(10);
    expect(parsed.nextState.pets.assists[0].petId).toBe('Capy');
    expect(parsed.nextState.pets.active.skills[0]).toBe('xenoResChance');
    // 240 + 2 pets at 9★+ (5+10=15) = 255
    expect(parsed.nextState.pets.syncRateOverride).toBe(255);
  });

  it('supports placing duplicate species across all 6 assist slots and optimizes asynchronously with Top-5 plans', async () => {
    const state = makeDefaultState();
    state.pets.active = {
      petId: 'Umbral Soul',
      skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'],
    };
    // 6 个助战槽全部放同一物种 Nutjob（坚果探员），每只携带 4 技能
    for (let i = 0; i < 6; i++) {
      state.pets.assists[i] = {
        petId: 'Nutjob',
        skills: ['xenoResDamage', 'shieldDamage', 'poisoned', 'weakened'],
      };
    }
    state.pets.stars['Umbral Soul'] = 10;
    state.pets.stars.Nutjob = 10;
    state.pets.stars.Capy = 10; // 150 核解锁全部 6 助战槽

    const panel = calcXenoPetSkillPanelSummary(state.pets, 10);
    // 出战1只 + 6只同名坚果探员 = 7只技能 + 3只10★觉醒之力 (2+4+6=12)
    expect(panel.shieldDamage).toBe(40 * 7 + 12);
    expect(panel.poisoned).toBe(50 * 6 + 12);
    expect(panel.weakened).toBe(50 * 6 + 12);

    const ctx = buildCombatContextWithTechs(state);
    const seenPercents: number[] = [];
    const res = await runPetOptimizerAsync(
      {
        loadout: state.loadout,
        context: ctx,
        currentPets: state.pets,
        coreBudget: 158,
        crystalBudget: 1800,
        allowedPets: ['Umbral Soul', 'Capy', 'Nutjob', 'Gourmeow', 'Puffo', 'Crucker', 'King Blizzblast'],
        fillNewSlots: true,
        topN: 5,
      },
      {
        onProgress: (p) => seenPercents.push(p.percent),
      },
    );

    expect(res).not.toBeNull();
    expect(seenPercents[seenPercents.length - 1]).toBe(100);
    expect(res!.plans.length).toBeGreaterThan(0);
    expect(res!.plans.length).toBeLessThanOrEqual(5);
    // 出战与现有 6 助战物种严格保持不变，且 Top-1 绝不弱于当前倍率
    expect(res!.plans[0].activePetId).toBe('Umbral Soul');
    expect(res!.plans[0].pets.assists.every((a) => a.petId === 'Nutjob')).toBe(true);
    expect(res!.plans[0].multiplier).toBeGreaterThanOrEqual(res!.baseMultiplier - 1e-6);
  });

  it('matches SIO petsCoresOptimizer on real user build: fixed lineup, active-only sync delta, locked unchecked pets, and fillNewSlots', () => {
    const userVector =
      'XQAAAAK1FAAAAAAAAABtBRHGHy3Uia2uW1yO2jlbxwXjjFBsUfku8g0iDrWfu7H6hfiP12XlSWb3FFSzesoaGsf5XCMNG6675QXnEN8yHgH-8REFfREGMNDt2c9ViWZtCDIEO3aLLhgErOKHMqJR6Xv9mx0naD6RyFt4ZbtyF4rQ4Iwysu-dCj8dLXkkh2bzfbNUApcTny7bdsR0Wyzfti35N7BLL03kmRA58r1COZ9vXHGY2gK2HwqI5XW1NRwBRhsb7BoozQkYCSG61GAM39rdvjXlNfaVdy2YD8BwxBLeCicq3azKJYDvOc5YgPkby6-dpkr_rJ3ovLmOTNJVRZHz92StQkIC1FhHQfTOyozXsjZ7LqhFSDhuYiRz8LG5lxHAbJPAyYLg2KZHBloVnuj0kDJ-bKQ3N-jaEXPGHzD2Tq31s_4nZIH1YqlOBOIyoNVn-f1mb8DJWmB3T3TGUWMfPXClH77F5MQb4wtEM3761nafkFUtco-_8C1NzRwmDKM1SxnQ19Zw7xBIlOY2qqqvwmYyltZcM-rL4HuckHNMEDiqljRJJATGa1vG4kAyRd_hV5sBQ6DQVysJSvTFydtAKdwHjwvuDDwLjqxN8mOB07l69Spbat3TlFm_hi6jNXZrRKzShw_I0JEwSEHfSLUKZK5eEumFe96fla0Df1sYua2Rnlv-zmyrHaGhGe7t1xsd2Se0S7R70qMmokQYM6wgsaNSM3pNr8d1511VCXdaOS7SPV2NKQIC41UjWs_v7n_AfmtgqExEhNunKPtzAqlSI5ph6uTD8k_68C48EGRR_Ix39ksy8dfcyrnY7xYFlQPJ7tQi6cbffepkL51xXktJIxLHQPyAyWd9a-S6mqniVwGIOQq6cgGfjdCdrPLZfbsqLagCTXBGBBpVgegr1L614m2dV6ApoglXRVYkKNA3x9AvW6mUosTPp54pf6u-yZ5dagIxE7n4nULf0zvF4xJvvS__zqQUwHxdzj7ZbRZrlUwqqMKwFI8VOWOX4A0N8Ivb95BKuPN7oPY6l6KTNLjeTUPsBMpsi9EWgifqr_bZbTw51YD8lrUbZ5EjxwyyzIpcIRz8mjWj7f18waKJoUm7Qe4UmcOypReHSbd8D7XsFBTPrpMVCWZQa2ADq5oWaDH9a96jBrCMq2JGxjJ4C0LMNBCfk_uJVNZPeT1VPEfLFv6flvBTX-SiE35Z6gxevBGt-85BTbA1rOqivBDnNHOHCIxB-67rMUzA8Cf4ZpwDzMY_VBYMCHFosxqiHFgaVMtC4V5ZFNXxNvIzE1s7ZYOGuAFoqSzVQwwOV_F323lTjpb9TkfBNa9QQdMnwKGsp1RbdbopN8RKeSfyC1mevFIErnFGcuOj4C_lg4nnYqrMyYoK0vf_uszJnzh3Qs7zZZwDrcnRgSNDapkX6J5OqT5OeOvKmRqGu09aPMOECcay0Il-7gL_aoyOT1EVrCfqU8SIGD1-UzVVQ6yCybrLuD7-v10jG7eAM4P66tXGOcoaiqrcrFHU2Pup3VmyjBnYUMOaEbY0IXl_bMuMKx15PEaRsdi-9N7mnpMTmlYH7F262SMraeg2fW9AnotpPg8zhvn_9zj_Yw';
    const st = parseSioConfigString(userVector, makeDefaultState()).nextState;
    const ctx = buildCombatContextWithTechs(st);

    // 1) 预算 = 当前 (158核/1750水晶)：不换出战宠、不改助战物种、Top-1 收益 >= 0、同步率保持 200
    const rSame = runPetOptimizer({
      loadout: st.loadout,
      context: ctx,
      currentPets: st.pets,
      coreBudget: 158,
      crystalBudget: 1750,
      allowedPets: ['Umbral Soul', 'Capy', 'Crucker', 'Puffo', 'King Blizzblast', 'Nutjob', 'Gourmeow'],
      fillNewSlots: true,
      topN: 5,
    });
    expect(rSame.plans.length).toBeGreaterThan(0);
    expect(rSame.elapsedMs).toBeLessThan(3000);
    expect(rSame.plans[0].activePetId).toBe('Umbral Soul');
    expect(rSame.plans[0].pets.assists.every((a) => a.petId === 'Nutjob')).toBe(true);
    expect(rSame.plans[0].gainPercent).toBeGreaterThanOrEqual(-1e-6);
    expect(rSame.plans[0].pets.syncRateOverride).toBe(240);

    // 2) 预算增加至 170核/2000水晶：仅非出战宠升星时，同步率绝不虚增（仍为 240）
    const rMore = runPetOptimizer({
      loadout: st.loadout,
      context: ctx,
      currentPets: st.pets,
      coreBudget: 170,
      crystalBudget: 2000,
      allowedPets: ['Umbral Soul', 'Capy', 'Crucker', 'Puffo', 'King Blizzblast', 'Nutjob', 'Gourmeow'],
      fillNewSlots: true,
      topN: 5,
    });
    expect(rMore.plans[0].activePetId).toBe('Umbral Soul');
    expect(rMore.plans[0].activeStars).toBe(10);
    expect(rMore.plans[0].pets.syncRateOverride).toBe(240);
    expect(rMore.plans[0].gainPercent).toBeGreaterThanOrEqual(0);

    // 3) 取消勾选部分宠物（如未勾 Capy）：Capy 保持 10★ 锁定不被清零
    const rLocked = runPetOptimizer({
      loadout: st.loadout,
      context: ctx,
      currentPets: st.pets,
      coreBudget: 158,
      crystalBudget: 1750,
      allowedPets: ['Umbral Soul', 'Nutjob', 'Gourmeow', 'Puffo', 'Crucker', 'King Blizzblast'],
      fillNewSlots: true,
      topN: 3,
    });
    expect(rLocked.plans[0].pets.stars.Capy).toBe(10);

    // 4) fillNewSlots：存在空助战槽且预算解锁时，自动填入出战宠同物种并配齐 4 个互不相同技能
    const sparse = makeDefaultState();
    sparse.pets.active = {
      petId: 'Umbral Soul',
      skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'],
    };
    sparse.pets.assists[0] = {
      petId: 'Umbral Soul',
      skills: ['xenoResChance', 'xenoResDamage', 'poisoned', 'weakened'],
    };
    sparse.pets.stars['Umbral Soul'] = 10; // 50 cores -> unlocks 4 assist slots (indices 0..3)
    const sparseCtx = buildCombatContextWithTechs(sparse);
    const rFill = runPetOptimizer({
      loadout: sparse.loadout,
      context: sparseCtx,
      currentPets: sparse.pets,
      coreBudget: 90,
      crystalBudget: 1200,
      allowedPets: ['Umbral Soul', 'Capy', 'Nutjob'],
      fillNewSlots: true,
      topN: 3,
    });
    expect(rFill.plans[0].filledSlots.length).toBeGreaterThanOrEqual(3);
    for (const f of rFill.plans[0].filledSlots) {
      expect(f.petId).toBe('Umbral Soul');
      expect(new Set(f.skills.filter(Boolean)).size).toBe(4);
    }
  });

  it('applies non-SS backpack SS chaos via applyLinkedStarChange and never yields negative Top-1 when feasible', () => {
    const state = makeDefaultState();
    // 项链切为 S 装破坏者徽记，并通过 applyLinkedStarChange 设置背包 SS 混沌 C6
    state.loadout.Necklace = applyLinkedStarChange(
      {
        slot: 'Necklace',
        gearId: 'Voidwaker Emblem',
        e: 0,
        v: 0,
        c: 0,
        x: 0,
        baseAf: 3,
      },
      'c',
      6,
    );
    expect(state.loadout.Necklace.stashChaos).toBe(true);
    expect(state.loadout.Necklace.c).toBe(6);
    expect(state.loadout.Necklace.e).toBe(0);
    expect(state.loadout.Necklace.v).toBe(0);

    const ctx = buildCombatContextWithTechs(state);
    const res = runGearCoreOptimizer({
      currentLoadout: state.loadout,
      context: ctx,
      budget: {
        relicCores: 120,
        transmuteCores: 10,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 5,
    });
    expect(res.topBuilds.length).toBeGreaterThan(0);
    expect(res.topBuilds[0].gainPercent).toBeGreaterThanOrEqual(-1e-6);
  });
});

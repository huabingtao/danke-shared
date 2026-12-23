import { describe, expect, it } from 'vitest';
import {
  AWAKENING_CORES_COUNT_CUMULATED,
  COMMON_HERO_IDS,
  DAMAGE_CALC_STORAGE_VERSION,
  DEFAULT_SURVIVOR_OPT_MAIN_IDS,
  HERO_DATABASE,
  MATRIX_CORES_COUNT_CUMULATED,
  SHARDS_COUNT_CUMULATED,
  SP_HERO_IDS,
  SYNERGY_ELIGIBLE_HERO_IDS,
  S_HERO_IDS,
  UI_VISIBLE_HERO_IDS,
  aggregateSurvivors,
  buildCombatContextWithTechs,
  calcHarmonyLevels,
  calcHeroesStats,
  calcMatrixStats,
  calcSurvivorResourceSummary,
  calcTeamworkSlotCount,
  createDefaultLoadout,
  createDefaultSurvivorState,
  createDefaultTechPresets,
  createDefaultTechOptConfig,
  createDefaultSkillsState,
  createEmptyAccountProfile,
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  evaluateLoadout,
  formatTeamworkDamageLabel,
  loadDamageCalcState,
  runSurvivorOptimizerAsync,
} from '../src/domains/damage-calc';
import { createMemoryStorageAdapter, writeVersionedStorage } from '../src/platform';

describe('Survivor Database & SIO 1:1 Eval Parity', () => {
  it('exposes 22 visible heroes (6 S, 9 SP, 7 Common) and keeps Bikini Bottom hidden by default', () => {
    expect(S_HERO_IDS.length).toBe(6);
    expect(SP_HERO_IDS.length).toBe(9);
    expect(COMMON_HERO_IDS.length).toBe(7);
    expect(UI_VISIBLE_HERO_IDS.length).toBe(22);
    expect(DEFAULT_SURVIVOR_OPT_MAIN_IDS).toEqual(['Venato', 'Elaine', 'Taloxa']);
    expect(SYNERGY_ELIGIBLE_HERO_IDS.every((id) => HERO_DATABASE[id].rarity !== 'SP')).toBe(true);
    expect(HERO_DATABASE.Spongebob.defaultStars).toBe(0);
    expect(HERO_DATABASE.Common.defaultStars).toBe(5);
  });

  it('matches SIO mod 569402 harmony left/right levels & 18 gold-star crit milestones', () => {
    const heroes = {
      Venato: { stars: 13, level: 120 },
      Elaine: { stars: 7, level: 120 },
      Taloxa: { stars: 10, level: 120 },
    };
    // goldStars = 6+6+6 = 18; redStars = 7+1+4 = 12 => leftLevel = min(6, floor(12/4)+1)=4, rightLevel = min(6, floor(14/4))=3
    const h = calcHarmonyLevels(heroes, 'Venato', 'Elaine', 'Taloxa');
    expect(h).toEqual({ goldStars: 18, redStars: 12, leftLevel: 4, rightLevel: 3 });

    const profile = createEmptyAccountProfile({
      meta: {
        gameMode: 'lme',
        atkBase: 120000,
        atkFinal: 10000,
        maxGear: 230,
        mainHero: 'Venato',
        synergy: true,
        synergyLevel: 50,
        harmonyL: 'Elaine',
        harmonyR: 'Taloxa',
        teamwork: { '0': 'Taloxa', '1': 'Elaine', '2': 'Raphael' },
        matrixLevel: 0,
      },
      heroes: {
        ...heroes,
        Raphael: { stars: 11, level: 120 },
      },
    });
    const agg = aggregateSurvivors(profile, { 'Drone Mode': true }, 'lme');
    // 18 gold stars critRate = 2+3+5+5+5+5+5 = 30; Raphael 5* +8 = 38
    expect(agg.stats.critRate).toBe(38);
    // Venato passives: 1*(10)+3*(20)+11*(30) = 60 adrenaline; 6*(20)+9*(30)+13*(60)=110 damageBoss; 7*(0.5)+13*(0.5)=1 => +1 = 2 crimsonBat
    expect(agg.stats.adrenaline).toBe(60);
    expect(agg.stats.damageBoss).toBe(110);
    expect(agg.stats.crimsonBat).toBe(2);
    // Taloxa teamwork 10* + Drone Mode => lacerationUptime >= 1 + Raphael 0.25 = 1.25
    expect(agg.stats.lacerationUptime).toBeCloseTo(1.25, 6);
    // Taloxa harmony rightLevel=3 => laceration +20 + Taloxa teamwork 7*(10)+8*(15)+10*(25)=50 + Raphael 7/8/10*(30)=30 => 100
    expect(agg.stats.laceration).toBe(100);
  });

  it('matches SIO mod 784167 matrix squad selection and damage thresholds', () => {
    const heroes = {
      Venato: { stars: 13, level: 120 }, // 7 red
      Taloxa: { stars: 10, level: 120 }, // 4 red
      'Master Yang': { stars: 9, level: 120 }, // 3 red
      Elaine: { stars: 7, level: 120 }, // 1 red
      Metalia: { stars: 6, level: 120 }, // 0 red
      Joey: { stars: 6, level: 120 }, // 0 red
    };
    // Total red across top 5 S = 15 => reachableLevel = 5 (needStars 15); 150 matrix cores => fundedLevel = 4 (25+30+35+40=130)
    const res = calcMatrixStats(heroes, 'Venato', true, { matrixCores: 130 }, 'lme');
    expect(res.state.available).toBe(true);
    expect(res.state.members[0]).toBe('Venato');
    expect(res.state.redStars).toBe(15);
    expect(res.state.reachableLevel).toBe(5);
    expect(res.state.effectiveLevel).toBe(4);
    expect(res.stats.matrixDamage).toBe(14); // lv1(6) + lv4(8)
    expect(MATRIX_CORES_COUNT_CUMULATED[4]).toBe(130);
    expect(AWAKENING_CORES_COUNT_CUMULATED.matrix[4]).toBe(5);
  });

  it('formats teamwork damage labels without exposing red/awake tier text', () => {
    const taloxaLabel = formatTeamworkDamageLabel('Taloxa', 10);
    expect(taloxaLabel).toContain('裂伤+50%');
    expect(taloxaLabel).not.toMatch(/红\d|觉\d/);
    expect(formatTeamworkDamageLabel('Elaine', 7)).toContain('兽灵同步 +2%');
    expect(formatTeamworkDamageLabel('Raphael', 5)).toBe('未解锁连携');
  });

  it('integrates survivor multipliers into evaluateLoadout without regressing empty profile', () => {
    const loadout = createDefaultLoadout();
    const sv = createDefaultSurvivorState();
    const techPresets = createDefaultTechPresets();
    const ctxWithSv = buildCombatContextWithTechs({
      context: {
        atkBase: 120000,
        atkFinal: 10000,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme',
        calcMode: 'damage',
      },
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      survivors: sv,
    });
    const ctxNoSv = buildCombatContextWithTechs({
      context: ctxWithSv,
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
    });

    const withSv = evaluateLoadout(loadout, ctxWithSv);
    const noSv = evaluateLoadout(loadout, ctxNoSv);
    expect(withSv.multiplier).toBeGreaterThan(noSv.multiplier * 1.5);
  });

  it('losslessly migrates persisted v2 state into v3 with default survivors', () => {
    const storage = createMemoryStorageAdapter();
    const techPresets = createDefaultTechPresets();
    const v2State = {
      loadout: createDefaultLoadout(),
      context: {
        atkBase: 222222,
        atkFinal: 33333,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme' as const,
        calcMode: 'damage' as const,
      },
      techPreset: 'B' as const,
      techPresets,
      skills: createDefaultSkillsState(techPresets.B),
      techOpt: createDefaultTechOptConfig(),
      collapsed: { equip: true, tech: false, skills: false },
    };
    writeVersionedStorage(storage, 'dc_test_key', 2, v2State);

    const loaded = loadDamageCalcState(storage, 'dc_test_key');
    expect(DAMAGE_CALC_STORAGE_VERSION).toBeGreaterThanOrEqual(3);
    expect(loaded.context.atkBase).toBe(222222);
    expect(loaded.techPreset).toBe('B');
    expect(loaded.collapsed.equip).toBe(true);
    expect(loaded.survivors.harmonyEnabled).toBe(true);
    expect(loaded.survivors.stars.Common).toBe(5);
    expect(loaded.survivors.stars.Spongebob).toBe(0);
    expect(loaded.survivorOpt.mainPool).toEqual(['Venato', 'Elaine', 'Taloxa']);
  });
});

describe('Survivor Optimizer Constraints & Performance', () => {
  it('enforces S resettable, SP non-downgrade, SP excluded from synergy, and resource budgets', async () => {
    const loadout = createDefaultLoadout();
    const sv = createDefaultSurvivorState();
    const techPresets = createDefaultTechPresets();
    const baseContext = buildCombatContextWithTechs({
      context: {
        atkBase: 120000,
        atkFinal: 10000,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme',
        calcMode: 'damage',
      },
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      survivors: sv,
    });

    const curCost = calcSurvivorResourceSummary({
      heroes: baseContext.accountProfile!.heroes,
      synergyEnabled: sv.harmonyEnabled,
      synergyLevel: sv.harmonyLevel,
      mainHero: sv.mainId,
      matrixCores: sv.matrixCores,
    });

    const totalAwakeningCores = curCost.awakeningCores + 30;
    const remainSShards = 1200;
    const remainSpShards = 300;

    const result = await runSurvivorOptimizerAsync({
      loadout,
      baseContext,
      currentStars: sv.stars,
      currentSynergyEnabled: sv.harmonyEnabled,
      currentSynergyLevel: sv.harmonyLevel,
      currentMainId: sv.mainId,
      currentLeftSynergyId: sv.leftSynergyId,
      currentRightSynergyId: sv.rightSynergyId,
      currentTeamworkIds: sv.teamworkIds,
      currentMatrixCores: sv.matrixCores,
      totalAwakeningCores,
      remainSShards,
      remainSpShards,
      minHarmonyLevel: 30,
      maxHarmonyLevel: 80,
      matrixCoresBudget: 30,
      mainPool: [...DEFAULT_SURVIVOR_OPT_MAIN_IDS],
      synergyPool: [...SYNERGY_ELIGIBLE_HERO_IDS],
      teamworkPool: ['Taloxa', 'Elaine', 'Raphael', 'Loki', 'Nezha'],
      topN: 3,
    });

    expect(result).not.toBeNull();
    expect(result!.topBuilds.length).toBeGreaterThan(0);
    expect(result!.topBuilds[0].score).toBeGreaterThanOrEqual(result!.baselineScore);
    expect(result!.elapsedMs).toBeLessThan(3000);

    for (const build of result!.topBuilds) {
      // 主战必须在 mainPool 内
      expect(DEFAULT_SURVIVOR_OPT_MAIN_IDS).toContain(build.mainId);
      // 协同槽绝对不含 SP 特工
      expect(HERO_DATABASE[build.leftSynergyId].rarity).not.toBe('SP');
      expect(HERO_DATABASE[build.rightSynergyId].rarity).not.toBe('SP');
      // 协同等级严格落在 [minHarmonyLevel, maxHarmonyLevel] 内
      expect(build.synergyLevel).toBeGreaterThanOrEqual(30);
      expect(build.synergyLevel).toBeLessThanOrEqual(80);
      // 核心、矩阵能量（已投入 + 背包剩余）与碎片预算严格不超
      expect(build.awakeningCoresUsed).toBeLessThanOrEqual(totalAwakeningCores);
      expect(build.matrixCoresUsed).toBeLessThanOrEqual(sv.matrixCores + 30);
      expect(build.sShardsUsed).toBeLessThanOrEqual(curCost.sShards + remainSShards);
      expect(build.spShardsAdded).toBeLessThanOrEqual(remainSpShards);
      // SP 特工绝对不降星
      for (const spId of SP_HERO_IDS) {
        expect(build.stars[spId]).toBeGreaterThanOrEqual(sv.stars[spId]);
      }
      // 校验单英雄累计碎片口径
      expect(SHARDS_COUNT_CUMULATED.S[1]).toBe(120);
      expect(calcHeroesStats({ heroes: { Donatello: { stars: 10, level: 120 } }, teamwork: ['Raphael', 'Loki'] }).laceration).toBe(6);
    }
  });

  it('strictly enforces maxHarmonyLevel=25 and discovers Venato 13* + Left Metalia 7* (Lv.4 100% poison) + Right Taloxa 10*', async () => {
    const loadout = createDefaultLoadout();
    const sv = createDefaultSurvivorState();
    // 模拟经典核心号：外部默认同调 51，设同调上限 25，核心 134（SP 拉斐尔 10★ 占 4 核 + 维托尔 13★ 90 核 + 塔洛西娅 10★ 15 核 + 凛音 7★ 1 核 + 同调 25 级 24 核 = 134 核）
    sv.stars.Raphael = 10;
    const techPresets = createDefaultTechPresets();
    const baseContext = buildCombatContextWithTechs({
      context: {
        atkBase: 120000,
        atkFinal: 10000,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme',
        calcMode: 'damage',
      },
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      survivors: sv,
    });

    const result = await runSurvivorOptimizerAsync({
      loadout,
      baseContext,
      currentStars: sv.stars,
      currentSynergyEnabled: true,
      currentSynergyLevel: 51,
      currentMainId: 'Venato',
      currentLeftSynergyId: 'Elaine',
      currentRightSynergyId: 'Taloxa',
      currentTeamworkIds: ['Taloxa', 'Elaine', 'Raphael'],
      currentMatrixCores: 0,
      totalAwakeningCores: 134,
      remainSShards: 2000,
      remainSpShards: 0,
      minHarmonyLevel: 0,
      maxHarmonyLevel: 25,
      matrixCoresBudget: 0,
      mainPool: ['Venato', 'Elaine', 'Taloxa'],
      synergyPool: [...SYNERGY_ELIGIBLE_HERO_IDS],
      teamworkPool: ['Taloxa', 'Elaine', 'Raphael'],
      topN: 3,
    });

    expect(result).not.toBeNull();
    expect(result!.topBuilds.length).toBeGreaterThan(0);

    // 1. 严格遵守 maxHarmonyLevel = 25（绝不被外部 51 级兜底绕过）
    for (const b of result!.topBuilds) {
      expect(b.synergyLevel).toBeLessThanOrEqual(25);
      expect(b.awakeningCoresUsed).toBeLessThanOrEqual(134);
    }

    // 2. 排名第一必须发现 左凛音(Metalia, >=7★ 凑满 12 红星激活左 Lv.4 100% 中毒) + 主战维托尔(13★) + 右塔洛西娅(10★)
    const top1 = result!.topBuilds[0];
    expect(top1.mainId).toBe('Venato');
    expect(top1.leftSynergyId).toBe('Metalia');
    expect(top1.rightSynergyId).toBe('Taloxa');
    expect(top1.stars.Venato).toBe(13);
    expect(top1.stars.Taloxa).toBe(10);
    expect(top1.stars.Metalia).toBe(7);
    const h = calcHarmonyLevels(
      {
        Venato: { stars: top1.stars.Venato, level: 120 },
        Metalia: { stars: top1.stars.Metalia, level: 120 },
        Taloxa: { stars: top1.stars.Taloxa, level: 120 },
      },
      top1.mainId,
      top1.leftSynergyId,
      top1.rightSynergyId,
    );
    expect(h.redStars).toBe(12);
    expect(h.leftLevel).toBe(4);
    expect(h.rightLevel).toBe(3);
    // 134 核恰好够 Venato 13★(90) + Taloxa 10★(15) + Metalia 7★(1) + Raphael 10★(4) + 同调25(24) = 134；
    // 无剩余核心再把 Elaine 升至 7★，因此有效已觉醒连携特工为 2 人（Taloxa + Raphael）
    expect(top1.teamworkIds.length).toBe(2);
    expect(top1.teamworkIds).toContain('Taloxa');
    expect(top1.teamworkIds).toContain('Raphael');
  });

  it('unlocks all 4 teamwork slots at S-hero 14* (Awake 8) in both engine and optimizer', async () => {
    expect(calcTeamworkSlotCount(7)).toBe(0);
    expect(calcTeamworkSlotCount(8)).toBe(1);
    expect(calcTeamworkSlotCount(10)).toBe(2);
    expect(calcTeamworkSlotCount(12)).toBe(3);
    expect(calcTeamworkSlotCount(13)).toBe(3);
    expect(calcTeamworkSlotCount(14)).toBe(4);

    const loadout = createDefaultLoadout();
    const sv = createDefaultSurvivorState();
    sv.stars.Raphael = 12;
    sv.stars.Nezha = 12;
    sv.stars.Loki = 12;
    const techPresets = createDefaultTechPresets();
    const baseContext = buildCombatContextWithTechs({
      context: {
        atkBase: 120000,
        atkFinal: 10000,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme',
        calcMode: 'damage',
      },
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      survivors: sv,
    });

    const result = await runSurvivorOptimizerAsync({
      loadout,
      baseContext,
      currentStars: sv.stars,
      currentSynergyEnabled: true,
      currentSynergyLevel: 25,
      currentMainId: 'Venato',
      currentLeftSynergyId: 'Metalia',
      currentRightSynergyId: 'Taloxa',
      currentTeamworkIds: ['Taloxa', 'Raphael', 'Nezha', 'Loki'],
      currentMatrixCores: 25,
      totalAwakeningCores: 195,
      remainSShards: 6000,
      remainSpShards: 0,
      minHarmonyLevel: 0,
      maxHarmonyLevel: 25,
      matrixCoresBudget: 0,
      mainPool: ['Venato'],
      synergyPool: [...SYNERGY_ELIGIBLE_HERO_IDS],
      teamworkPool: ['Taloxa', 'Raphael', 'Nezha', 'Loki', 'Michelangelo'],
      topN: 3,
    });

    expect(result).not.toBeNull();
    const top1 = result!.topBuilds[0];
    expect(top1.stars.Venato).toBe(14);
    expect(top1.teamworkIds.length).toBe(4);
    expect(top1.teamworkIds).not.toContain('Venato');
  });

  it('updates snapshot.attack and snapshot.damage when Spongebob upgrades from 1★ to 5★ (+4% atkHeroPercent)', () => {
    const baseState = createInitialDamageCalcState();
    const s1 = {
      ...baseState,
      survivors: {
        ...baseState.survivors,
        stars: { ...baseState.survivors.stars, Spongebob: 1 },
      },
    };
    const s5 = {
      ...baseState,
      survivors: {
        ...baseState.survivors,
        stars: { ...baseState.survivors.stars, Spongebob: 5 },
      },
    };
    const snap1 = evaluateDamageSnapshot(s1.loadout, buildCombatContextWithTechs(s1));
    const snap5 = evaluateDamageSnapshot(s5.loadout, buildCombatContextWithTechs(s5));

    expect(snap1.finalStats.atkHero).toBeGreaterThan(0);
    expect((snap5.finalStats.atkHeroPercent ?? 0) - (snap1.finalStats.atkHeroPercent ?? 0)).toBe(4);
    expect(snap5.baseAtk).toBeGreaterThan(snap1.baseAtk);
    expect(snap5.attack).toBeGreaterThan(snap1.attack);
    expect(snap5.damage).toBeGreaterThan(snap1.damage);
  });

  it('matches SIO matrix level 10/11 awakening & matrix core costs', () => {
    expect(AWAKENING_CORES_COUNT_CUMULATED.matrix[9]).toBe(17);
    expect(AWAKENING_CORES_COUNT_CUMULATED.matrix[10]).toBe(21);
    expect(AWAKENING_CORES_COUNT_CUMULATED.matrix[11]).toBe(25);
    expect(MATRIX_CORES_COUNT_CUMULATED[9]).toBe(460);
    expect(MATRIX_CORES_COUNT_CUMULATED[10]).toBe(550);
    expect(MATRIX_CORES_COUNT_CUMULATED[11]).toBe(640);
  });

  it('supports Taloxa Laser Mode fallback skill key', () => {
    const withLaser = calcHeroesStats({
      heroes: { Taloxa: { stars: 8, level: 120 } },
      teamwork: ['Taloxa'],
      skills: { Laser: true },
    });
    expect(withLaser.lacerationUptime).toBe(1);
  });

  it('produces valid parity builds in both fast and normal speedMode and obeys core tie-break', async () => {
    const loadout = createDefaultLoadout();
    const sv = createDefaultSurvivorState();
    sv.stars.Raphael = 10;
    const techPresets = createDefaultTechPresets();
    const baseContext = buildCombatContextWithTechs({
      context: {
        atkBase: 120000,
        atkFinal: 10000,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme',
        calcMode: 'damage',
      },
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      survivors: sv,
    });

    const commonInput = {
      loadout,
      baseContext,
      currentStars: sv.stars,
      currentSynergyEnabled: true,
      currentSynergyLevel: 25,
      currentMainId: 'Venato' as const,
      currentLeftSynergyId: 'Metalia' as const,
      currentRightSynergyId: 'Taloxa' as const,
      currentTeamworkIds: ['Taloxa', 'Raphael'] as const,
      currentMatrixCores: 0,
      totalAwakeningCores: 134,
      remainSShards: 2000,
      remainSpShards: 0,
      minHarmonyLevel: 25,
      maxHarmonyLevel: 25,
      matrixCoresBudget: 0,
      mainPool: ['Venato'] as const,
      synergyPool: ['Metalia', 'Taloxa', 'Elaine'] as const,
      teamworkPool: ['Taloxa', 'Raphael'] as const,
      topN: 3,
    };

    const fastRes = await runSurvivorOptimizerAsync({ ...commonInput, speedMode: 'fast' });
    const normalRes = await runSurvivorOptimizerAsync({ ...commonInput, speedMode: 'normal' });

    expect(fastRes).not.toBeNull();
    expect(normalRes).not.toBeNull();
    expect(fastRes!.topBuilds[0].score).toBeCloseTo(normalRes!.topBuilds[0].score, 6);
    expect(fastRes!.topBuilds[0].awakeningCoresUsed).toBeLessThanOrEqual(134);
    expect(normalRes!.topBuilds[0].awakeningCoresUsed).toBeLessThanOrEqual(134);
  });

  it('never resets unlocked S heroes below 1★ (even in Matrix mode)', async () => {
    const loadout = createDefaultLoadout();
    const sv = createDefaultSurvivorState();
    // 已解锁全部 6 名 S 特工（至少 1★），且开启 Matrix 模式，确保优化后无人回退至 0★
    sv.stars['Master Yang'] = 5;
    sv.stars.Joey = 5;
    sv.stars.Metalia = 5;
    sv.stars.Taloxa = 7;
    sv.stars.Elaine = 7;
    sv.stars.Venato = 7;
    sv.matrixCores = 175;
    const techPresets = createDefaultTechPresets();
    const baseContext = buildCombatContextWithTechs({
      context: {
        atkBase: 120000,
        atkFinal: 10000,
        baseCritRate: 0,
        baseCritDamage: 200,
        baseSkillDamage: 0,
        baseShieldDamage: 0,
        baseVulnerability: 0,
        equipLevel: 230,
        ultimateInfiniteSourceStars: 0,
        gravitySingularityStars: 0,
        redCollectibleSetsActive: false,
        gameMode: 'lme',
        calcMode: 'damage',
      },
      techPreset: 'A',
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      survivors: sv,
    });

    const res = await runSurvivorOptimizerAsync({
      loadout,
      baseContext,
      currentStars: sv.stars,
      currentSynergyEnabled: true,
      currentSynergyLevel: 25,
      currentMainId: 'Venato',
      currentLeftSynergyId: 'Metalia',
      currentRightSynergyId: 'Taloxa',
      currentTeamworkIds: ['Taloxa', 'Elaine'],
      currentMatrixCores: 175,
      totalAwakeningCores: 80,
      remainSShards: 0,
      remainSpShards: 0,
      minHarmonyLevel: 0,
      maxHarmonyLevel: 50,
      matrixCoresBudget: 0,
      mainPool: ['Venato', 'Taloxa'],
      synergyPool: ['Metalia', 'Taloxa', 'Elaine', 'Master Yang', 'Joey'],
      teamworkPool: ['Taloxa', 'Elaine'],
      topN: 3,
      speedMode: 'fast',
    });

    expect(res).not.toBeNull();
    expect(res!.topBuilds.length).toBeGreaterThan(0);
    for (const b of res!.topBuilds) {
      for (const sId of ['Master Yang', 'Joey', 'Metalia', 'Taloxa', 'Elaine', 'Venato'] as const) {
        expect(b.stars[sId]).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

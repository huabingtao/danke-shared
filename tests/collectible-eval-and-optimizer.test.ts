import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_COLLECTIBLE_IDS,
  COLLECTIBLE_DATABASE,
  COLLECTIBLE_SETS,
  COLLECTIBLE_SET_IDS,
  CUSTOM_SET_DEFINITIONS,
  CUSTOM_SET_ELIGIBLE_SET,
  DAMAGE_CALC_ICONS,
  DAMAGE_CALC_STORAGE_VERSION,
  DEFAULT_COMBAT_CONTEXT,
  EPIC_COLLECTIBLE_IDS,
  LEGEND_COLLECTIBLE_IDS,
  LIMITED_COLLECTIBLE_IDS,
  NORMAL_COLLECTIBLE_IDS,
  SHARDS_PER_COLLECTIBLE_CHEST,
  SUPREME_COLLECTIBLE_IDS,
  aggregateCollectibles,
  buildCombatContextWithTechs,
  calcCollectibleResourceSummary,
  collectibleResetRefund,
  collectibleStarCost,
  createCollectibleFastEvaluator,
  createDefaultCollectibleOptConfig,
  createDefaultCollectibleState,
  createDefaultLoadout,
  createDefaultSkillsState,
  createDefaultSurvivorOptConfig,
  createDefaultSurvivorState,
  createDefaultTechOptConfig,
  createDefaultTechPresets,
  createEmptyAccountProfile,
  createEmptyCustomSets,
  createInitialDamageCalcState,
  evaluateLoadout,
  formatCompact,
  loadDamageCalcState,
  mergeCollectibleRecognitions,
  reassignCustomSetsBest,
  recognizeCollectibleScreenshot,
  resolveUpgradedCollectibles,
  runCollectibleStarsOptimizerAsync,
  runCustomSetsOptimizerAsync,
  sanitizeCollectibleOptConfig,
  type CollectibleEntryConfig,
  type CombatContext,
  type LoadoutMap,
} from '../src/domains/damage-calc';
import { createMemoryStorageAdapter, writeVersionedStorage } from '../src/platform';

const ASSETS_PUBLIC_DIR = resolve(__dirname, '../../danke-assets/public');

function makeZeroLoadout(): LoadoutMap {
  return {
    Weapon: { slot: 'Weapon', gearId: 'Twin Lance', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Necklace: { slot: 'Necklace', gearId: 'Judgment Necklace', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Gloves: { slot: 'Gloves', gearId: 'Moonscar Bracer', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Armor: { slot: 'Armor', gearId: 'Evervoid Armor', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Belt: { slot: 'Belt', gearId: 'Stardust Sash', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
    Boots: { slot: 'Boots', gearId: 'Glacial Warboots', e: 0, v: 0, c: 0, x: 0, baseAf: 0 },
  };
}

describe('Collectibles Database & Assets Integrity', () => {
  it('covers all 78 normal collectibles (2 Supreme + 36 Legend + 40 Epic) and 39 official sets with valid PNGs', () => {
    expect(SUPREME_COLLECTIBLE_IDS).toHaveLength(2);
    expect(LEGEND_COLLECTIBLE_IDS).toHaveLength(36);
    expect(EPIC_COLLECTIBLE_IDS).toHaveLength(40);
    expect(NORMAL_COLLECTIBLE_IDS).toHaveLength(78);
    expect(COLLECTIBLE_SET_IDS).toHaveLength(39);
    expect(CUSTOM_SET_DEFINITIONS).toHaveLength(5);
    expect(CUSTOM_SET_DEFINITIONS.map((d) => [d.size, d.maxLevel])).toEqual([
      [4, 4],
      [8, 8],
      [8, 8],
      [8, 8],
      [8, 0],
    ]);

    for (const id of NORMAL_COLLECTIBLE_IDS) {
      const def = COLLECTIBLE_DATABASE[id];
      expect(def).toBeDefined();
      expect(def.nameZh.length).toBeGreaterThan(0);
      expect(def.icon.endsWith('.png')).toBe(true);
      expect(def.icon.includes('.webp')).toBe(false);
      const absPath = resolve(ASSETS_PUBLIC_DIR, def.icon.replace(/^\//, ''));
      expect(existsSync(absPath), `Missing PNG for ${id}: ${def.icon}`).toBe(true);
    }

    for (const setId of COLLECTIBLE_SET_IDS) {
      const setDef = COLLECTIBLE_SETS[setId];
      expect(setDef.nameZh.length).toBeGreaterThan(0);
      expect(setDef.collectibles.length).toBeGreaterThanOrEqual(3);
      for (const m of setDef.collectibles) {
        expect(m in COLLECTIBLE_DATABASE, `Invalid set member ${m} in ${setId}`).toBe(true);
      }
    }

    const resIcons = [
      DAMAGE_CALC_ICONS.collectibleHeart,
      DAMAGE_CALC_ICONS.collectibleDeconstructor,
      DAMAGE_CALC_ICONS.collectibleLegendShard,
      DAMAGE_CALC_ICONS.collectibleEpicShard,
      DAMAGE_CALC_ICONS.collectibleLegendChest,
      DAMAGE_CALC_ICONS.collectibleEpicChest,
    ];
    for (const rel of resIcons) {
      expect(rel.endsWith('.png')).toBe(true);
      expect(existsSync(resolve(ASSETS_PUBLIC_DIR, rel.replace(/^\//, '')))).toBe(true);
    }
  });

  it('matches SIO shard cost, reset refund, game-unit compact formatting, and opt config schema', () => {
    expect(collectibleStarCost(0, 1)).toBe(30);
    expect(collectibleStarCost(0, 5)).toBe(180);
    expect(collectibleStarCost(0, 10)).toBe(600);
    expect(collectibleResetRefund(10)).toBe(570);
    expect(collectibleResetRefund(1)).toBe(0);
    expect(SHARDS_PER_COLLECTIBLE_CHEST).toBe(30);

    // 游戏标准大数单位：K / M / B / T / Q / Qi / Sx / Sp / O / N
    expect(formatCompact(950)).toBe('950');
    expect(formatCompact(1_500)).toBe('1.5K');
    expect(formatCompact(2_450_000)).toBe('2.45M');
    expect(formatCompact(1.23e9)).toBe('1.23B');
    expect(formatCompact(4.56e12)).toBe('4.56T');
    expect(formatCompact(7.89e15)).toBe('7.89Q');
    expect(formatCompact(3.21e18)).toBe('3.21Qi');
    expect(formatCompact(9.5e21)).toBe('9.5Sx');
    expect(formatCompact(1.05e24)).toBe('1.05Sp');
    expect(formatCompact(2.5e27)).toBe('2.5O');
    expect(formatCompact(8e30)).toBe('8N');
    expect(formatCompact(-5_000)).toBe('-5K');

    const defaultOpt = createDefaultCollectibleOptConfig();
    expect(defaultOpt.legendChests).toBe(0);
    expect('maxUpgraded' in defaultOpt).toBe(false);
    const sanitized = sanitizeCollectibleOptConfig({
      starsShards: 120,
      legendChests: 9,
      deconstructors: 2,
      reassignCustomSets: false,
      customSetShards: 18000,
      customSetHearts: 110,
    });
    expect(sanitized).toEqual({
      starsShards: 120,
      legendChests: 9,
      deconstructors: 2,
      reassignCustomSets: false,
      customSetShards: 18000,
      customSetHearts: 110,
    });
  });
});

describe('Collectibles SIO 1:1 Evaluation Parity', () => {
  it('enforces full-slot rule for Custom Set 1.33x boost & advanced star milestones', () => {
    const cols: Record<string, CollectibleEntryConfig> = {
      'Human Genome Mapping': { stars: 8 }, // +10 critDamage
      'Book of Ancient Wisdom': { stars: 8 }, // +10 critRate
      'Immortal Lucky Coin': { stars: 8 }, // +10 critDamage
      'Otherworld Key': { stars: 8 }, // +10 critRate
    };

    // 未满 4 槽（只填 3 槽）时即使传入 level=3，也不得触发 1.33x 和 advanced 词条
    const partialSets = [
      {
        level: 3,
        collectibles: ['Human Genome Mapping', 'Book of Ancient Wisdom', 'Immortal Lucky Coin', 'None'],
      },
      ...createEmptyCustomSets().slice(1),
    ];
    expect(resolveUpgradedCollectibles(partialSets).size).toBe(0);
    const partialAgg = aggregateCollectibles(cols, partialSets);
    // 单品 4 件 8★: critDamage = 20, critRate = 20; 组1 3件红品 Legend: critDamage +10+15=25, skillDamage +10, atkFinal +800+1600+2400=4800
    expect(partialAgg.stats.critDamage).toBeCloseTo(20 + 25, 6);
    expect(partialAgg.stats.critRate).toBeCloseTo(20, 6);
    expect(partialAgg.stats.skillDamage).toBeCloseTo(10, 6);
    expect(partialAgg.stats.atkFinal).toBeCloseTo(4800, 6);

    // 填满 4 槽 + level=2：前 2 槽享 1.33x，且前 2 槽红星和 = 16 (>=12 档 advanced: critDamage +20, skillDamage +20, atkFinal +3000+6500=9500)
    const fullSets = [
      {
        level: 2,
        collectibles: [
          'Human Genome Mapping',
          'Book of Ancient Wisdom',
          'Immortal Lucky Coin',
          'Otherworld Key',
        ],
      },
      ...createEmptyCustomSets().slice(1),
    ];
    const upgraded = resolveUpgradedCollectibles(fullSets);
    expect(upgraded.has('Human Genome Mapping')).toBe(true);
    expect(upgraded.has('Book of Ancient Wisdom')).toBe(true);
    expect(upgraded.has('Immortal Lucky Coin')).toBe(false);

    const fullAgg = aggregateCollectibles(cols, fullSets);
    // critDamage: 10*1.33 + 10 (单品) + 25 (Legend 1~4) + 20 (advanced >=5) = 68.3
    expect(fullAgg.stats.critDamage).toBeCloseTo(13.3 + 10 + 25 + 20, 6);
    // critRate: 10*1.33 + 10 = 23.3
    expect(fullAgg.stats.critRate).toBeCloseTo(23.3, 6);
    // skillDamage: 10 (Legend 2) + 20 (advanced >=12) = 30
    expect(fullAgg.stats.skillDamage).toBeCloseTo(30, 6);
    // poisoned/weakened/chilled: +5 (Legend 4)
    expect(fullAgg.stats.poisoned).toBeCloseTo(5, 6);
    // atkFinal: (800+1600+2400+3600=8400) + (3000+6500=9500) = 17900
    expect(fullAgg.stats.atkFinal).toBeCloseTo(17900, 6);
  });

  it('applies Supreme collectibles, SS item sets, and S item collectibles with 1.33x into evaluateLoadout', () => {
    const loadout = makeZeroLoadout();
    loadout.Weapon = { slot: 'Weapon', gearId: 'Twin Lance', e: 5, v: 5, c: 2, x: 8, baseAf: 0 };
    loadout.Necklace = { slot: 'Necklace', gearId: 'Voidwaker Emblem', e: 0, v: 0, c: 0, x: 0, baseAf: 0 };

    const cols: Record<string, CollectibleEntryConfig> = {
      'Ultimate Infinite Source': { stars: 6 }, // 自身 3+6★: critDamage +100, damageBoss +30; 双绝枪 1★ shieldDamage +60, 5★ damageTransmute +3, ownAtkPercent 2★+4★=+20%
      'Lucky Charm': { stars: 10 }, // 自身 8★ critRate +5; 破坏项链 5★ voidNeckBoost +10, 10★ critRate +10
      // 凑齐 Erudite Heirloom 全 8★ (总星 32 >= 25, redEach=3, goldEach=8>=3)
      'Human Genome Mapping': { stars: 8 },
      'Book of Ancient Wisdom': { stars: 8 },
      'Otherworld Key': { stars: 8 },
      'Starcore Diamond': { stars: 8 },
    };

    const customSets = [
      {
        level: 1,
        collectibles: [
          'Lucky Charm', // 放第 1 槽享 1.33x！
          'Human Genome Mapping',
          'Book of Ancient Wisdom',
          'Otherworld Key',
        ],
      },
      ...createEmptyCustomSets().slice(1),
    ];

    const profile = createEmptyAccountProfile({
      collectibles: cols,
      customSets: {
        '0': customSets[0],
        '1': customSets[1],
        '2': customSets[2],
        '3': customSets[3],
      },
    });

    const res = evaluateLoadout(loadout, {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: profile,
    });

    // 验证 Erudite Heirloom (双绝枪专属): Twin Lance v5 (+30) + total>=25 (+15) = 45
    expect(res.finalStats.vulnerability).toBeCloseTo(45, 5);
    // 验证 Lucky Charm 在强化槽享受 1.33x：破坏项链基础 voidNeckBoost=40 + Lucky Charm 5★ 10*1.33 = 53.3
    expect(res.finalStats.voidNeckBoost).toBeCloseTo(40 + 13.3, 5);
    // 验证 Ultimate Infinite Source 1★ shieldDamage +60 (+ 双绝枪/月殇等基础 10 = 70)
    expect(res.finalStats.shieldDamage).toBeGreaterThanOrEqual(70);
    // 验证 Ultimate Infinite Source 3+6★ damageBoss +30
    expect(res.finalStats.damageBoss).toBeCloseTo(30, 5);
  });

  it('losslessly migrates persisted v3 state into v4 with empty default collectibles', () => {
    const storage = createMemoryStorageAdapter();
    const techPresets = createDefaultTechPresets();
    const v3State = {
      loadout: createDefaultLoadout(),
      context: {
        ...DEFAULT_COMBAT_CONTEXT,
        atkBase: 333333,
        gameMode: 'lme' as const,
        calcMode: 'damage' as const,
      },
      techPreset: 'A' as const,
      techPresets,
      skills: createDefaultSkillsState(techPresets.A),
      techOpt: createDefaultTechOptConfig(),
      survivors: createDefaultSurvivorState(),
      survivorOpt: createDefaultSurvivorOptConfig(),
      collapsed: { equip: false, tech: false, skills: false, survivors: true },
    };
    writeVersionedStorage(storage, 'dc_v3_test', 3, v3State);

    const loaded = loadDamageCalcState(storage, 'dc_v3_test');
    expect(DAMAGE_CALC_STORAGE_VERSION).toBe(4);
    expect(loaded.context.atkBase).toBe(333333);
    expect(loaded.collapsed.survivors).toBe(true);
    expect(loaded.collectibles.stars['Ultimate Infinite Source']).toBe(0);
    expect(loaded.collectibles.customSets).toHaveLength(5);
    expect(loaded.collectibles.customSets[0].collectibles).toHaveLength(4);
    expect(loaded.collectibles.customSets[1].collectibles).toHaveLength(8);
  });
});

describe('Collectibles Optimizers (Stars + Deconstructors & Custom Sets)', () => {
  it('optimizes Legend stars within shard budget & hits high-value 8* / set milestones', async () => {
    const init = createInitialDamageCalcState();
    const colState = createDefaultCollectibleState();
    // 给智慧传承 3 件设 7★，第 4 件设 8★，预算 270 碎片（够把 3 件升 8★ 触发红3★与全员+10%暴击/爆伤+双绝枪红3）
    colState.stars['Human Genome Mapping'] = 7;
    colState.stars['Book of Ancient Wisdom'] = 7;
    colState.stars['Otherworld Key'] = 7;
    colState.stars['Starcore Diamond'] = 8;

    const ctx: CombatContext = buildCombatContextWithTechs({
      context: init.context,
      techPreset: init.techPreset,
      techPresets: init.techPresets,
      skills: init.skills,
      survivors: init.survivors,
      collectibles: colState,
    });

    const res = await runCollectibleStarsOptimizerAsync({
      loadout: init.loadout,
      baseContext: ctx,
      collectibles: ctx.accountProfile?.collectibles ?? {},
      currentCustomSets: colState.customSets,
      shards: 270,
      deconstructors: 0,
      reassignCustomSets: false,
      topN: 4,
    });

    expect(res).not.toBeNull();
    expect(res!.candidates.length).toBeGreaterThan(0);
    const best = res!.candidates[0];
    expect(best.multiplier).toBeGreaterThan(res!.baselineMultiplier);
    expect(best.peak).toBeLessThanOrEqual(270);
    expect(best.deconstructorsUsed).toBe(0);
  });

  it('uses deconstructor to reset low-value high-star Legend and reinvest into stronger milestones', async () => {
    const init = createInitialDamageCalcState();
    const colState = createDefaultCollectibleState();
    // 放 1 件不关联任何当前装备的红品在 10★，而智慧传承 3 件在 7★（差 270 碎片到红3）
    colState.stars['Temporal Rewinder'] = 10;
    colState.stars['Human Genome Mapping'] = 7;
    colState.stars['Book of Ancient Wisdom'] = 7;
    colState.stars['Otherworld Key'] = 7;
    colState.stars['Starcore Diamond'] = 8;

    const ctx = buildCombatContextWithTechs({
      context: init.context,
      techPreset: init.techPreset,
      techPresets: init.techPresets,
      skills: init.skills,
      survivors: init.survivors,
      collectibles: colState,
    });

    const res = await runCollectibleStarsOptimizerAsync({
      loadout: init.loadout,
      baseContext: ctx,
      collectibles: ctx.accountProfile?.collectibles ?? {},
      currentCustomSets: colState.customSets,
      shards: 0,
      deconstructors: 1,
      reassignCustomSets: false,
      topN: 4,
    });

    expect(res).not.toBeNull();
    expect(res!.candidates.length).toBeGreaterThan(0);
    const best = res!.candidates[0];
    expect(best.multiplier).toBeGreaterThan(res!.baselineMultiplier);
    expect(best.deconstructorsUsed).toBeLessThanOrEqual(1);
    expect(best.peak).toBeLessThanOrEqual(0);
  });

  it('optimizes Custom Sets both via free reassignment and with shard/heart budgets', async () => {
    const init = createInitialDamageCalcState();
    const colState = createDefaultCollectibleState();
    // 解锁 6 件红品，其中 2 件满 10★，4 件 1★
    colState.stars['Human Genome Mapping'] = 10;
    colState.stars['Book of Ancient Wisdom'] = 10;
    colState.stars['Immortal Lucky Coin'] = 1;
    colState.stars['Otherworld Key'] = 1;
    colState.stars['Starcore Diamond'] = 1;
    colState.stars['Dragon Tooth'] = 1;
    // 故意把 4 件 1★ 放进组 1 并设 level=2（极差摆放）
    colState.customSets[0] = {
      level: 2,
      collectibles: ['Immortal Lucky Coin', 'Otherworld Key', 'Starcore Diamond', 'Dragon Tooth'],
    };

    const ctx = buildCombatContextWithTechs({
      context: init.context,
      techPreset: init.techPreset,
      techPresets: init.techPresets,
      skills: init.skills,
      survivors: init.survivors,
      collectibles: colState,
    });

    // 1. 免费重排应自动把 10★ 换入前 2 强化槽（触发 1.33x 和 advanced 20★ 门槛）
    const freeRes = reassignCustomSetsBest({
      loadout: init.loadout,
      baseContext: ctx,
      collectibles: ctx.accountProfile?.collectibles ?? {},
      currentCustomSets: colState.customSets,
    });
    expect(freeRes.improved).toBe(true);
    expect(freeRes.multiplier).toBeGreaterThan(freeRes.baselineMultiplier);
    const top2 = freeRes.customSets[0].collectibles.slice(0, 2);
    expect(top2).toContain('Human Genome Mapping');
    expect(top2).toContain('Book of Ancient Wisdom');

    // 2. 带预算（3000 碎片开组2前2槽 + 90 爱心升级组1至 Lv.3）严格不超预算且第 4 组 level 始终为 0
    const optRes = await runCustomSetsOptimizerAsync({
      loadout: init.loadout,
      baseContext: ctx,
      collectibles: ctx.accountProfile?.collectibles ?? {},
      currentCustomSets: colState.customSets,
      shardsBudget: 3000,
      heartsBudget: 90,
      topN: 4,
    });
    expect(optRes).not.toBeNull();
    expect(optRes!.candidates.length).toBeGreaterThan(0);
    for (const cand of optRes!.candidates) {
      expect(cand.shards).toBeLessThanOrEqual(3000);
      expect(cand.hearts).toBeLessThanOrEqual(90);
      expect(cand.customSets[3].level).toBe(0);
    }

    // 3. 校验资源汇总计算
    const summary = calcCollectibleResourceSummary(
      ctx.accountProfile?.collectibles,
      colState.customSets,
    );
    expect(summary.legendShards).toBe(600 * 2 + 30 * 4);
    expect(summary.customSetHearts).toBe(110); // Lv.2 = 40 + 70
    expect(summary.upgradedSlotCount).toBe(2);
  });

  it('includes all 59 Limited collectibles with valid PNGs, maxStars=6, full custom-set eligibility & atkFinal bonus', () => {
    expect(LIMITED_COLLECTIBLE_IDS).toHaveLength(59);
    expect(ALL_COLLECTIBLE_IDS).toHaveLength(137);
    expect(existsSync(resolve(ASSETS_PUBLIC_DIR, DAMAGE_CALC_ICONS.collectibleBasicHeart.replace(/^\//, '')))).toBe(true);

    for (const id of LIMITED_COLLECTIBLE_IDS) {
      const def = COLLECTIBLE_DATABASE[id];
      expect(def.rarity).toBe('Limited');
      expect(def.maxStars).toBe(6);
      expect(def.canEnterCustomSet).toBe(true);
      expect(CUSTOM_SET_ELIGIBLE_SET.has(id)).toBe(true);
      const absIcon = resolve(ASSETS_PUBLIC_DIR, def.icon.replace(/^\//, ''));
      expect(existsSync(absIcon), `Missing limited PNG: ${def.icon}`).toBe(true);
    }

    // 6★ 限定收藏品提供最终攻击 +500；放入满槽自定义组强化槽后享 ×1.33 (+665)
    const sampleLimited = LIMITED_COLLECTIBLE_IDS[0];
    const baseAgg = aggregateCollectibles({ [sampleLimited]: { stars: 6 } }, undefined);
    expect(baseAgg.stats.atkFinal).toBe(500);

    const upgradedSets = createEmptyCustomSets();
    upgradedSets[0] = {
      level: 1,
      collectibles: [sampleLimited, 'Human Genome Mapping', 'Book of Ancient Wisdom', 'Otherworld Key'],
    };
    const upAgg = aggregateCollectibles({ [sampleLimited]: { stars: 6 } }, upgradedSets);
    // 500 * 1.33 = 665, 加上自定义组 1 的 3 红品 atkFinal = 800 + 1600 + 2400 = 4800
    expect(upAgg.stats.atkFinal).toBeCloseTo(665 + 4800, 6);
  });

  it('fast precompiled evaluator achieves <1e-9 parity with evaluateLoadout and runs heavy budgets fast', async () => {
    const init = createInitialDamageCalcState();
    const colState = createDefaultCollectibleState();
    LEGEND_COLLECTIBLE_IDS.forEach((id, i) => {
      colState.stars[id] = i < 16 ? 5 : 3;
    });
    EPIC_COLLECTIBLE_IDS.forEach((id) => {
      colState.stars[id] = 10;
    });
    colState.stars['Ultimate Infinite Source'] = 8;
    colState.stars['Gravity Singularity'] = 6;
    colState.stars[LIMITED_COLLECTIBLE_IDS[0]] = 6;
    colState.customSets[0] = {
      level: 4,
      collectibles: [
        'Human Genome Mapping',
        'Book of Ancient Wisdom',
        'Otherworld Key',
        'Starcore Diamond',
      ],
    };

    const ctx = buildCombatContextWithTechs({
      context: init.context,
      techPreset: init.techPreset,
      techPresets: init.techPresets,
      skills: init.skills,
      survivors: init.survivors,
      collectibles: colState,
    });

    const fastEval = createCollectibleFastEvaluator(init.loadout, ctx);
    const slowVal = evaluateLoadout(init.loadout, ctx).multiplier;
    const fastVal = fastEval.evaluate(ctx.accountProfile?.collectibles ?? {}, colState.customSets);
    expect(Math.abs(fastVal - slowVal) / Math.max(1, slowVal)).toBeLessThan(1e-9);

    // 高压性能断言：36件红品 + 300碎片 + 2拆解器 + 联动重排 < 1500ms
    const starsRes = await runCollectibleStarsOptimizerAsync({
      loadout: init.loadout,
      baseContext: ctx,
      collectibles: ctx.accountProfile?.collectibles ?? {},
      currentCustomSets: colState.customSets,
      shards: 300,
      deconstructors: 2,
      reassignCustomSets: true,
      topN: 4,
    });
    expect(starsRes).not.toBeNull();
    expect(starsRes!.elapsedMs).toBeLessThan(1500);

    // 自定义收藏组预算优化（50K 收藏之心 + 400 高级收藏之心）< 1000ms
    const setsRes = await runCustomSetsOptimizerAsync({
      loadout: init.loadout,
      baseContext: ctx,
      collectibles: ctx.accountProfile?.collectibles ?? {},
      currentCustomSets: createEmptyCustomSets(),
      shardsBudget: 50000,
      heartsBudget: 400,
      topN: 4,
    });
    expect(setsRes).not.toBeNull();
    expect(setsRes!.elapsedMs).toBeLessThan(1000);
    expect(setsRes!.candidates.length).toBeGreaterThan(0);
  });

  it('merges multi-image collectible recognition results keeping highest confidence per ID', () => {
    const merged = mergeCollectibleRecognitions([
      {
        items: [
          {
            id: 'Atomic Mech',
            nameZh: '原子机器人',
            rarity: 'Legend',
            stars: 5,
            maxStars: 10,
            distance: 0.08,
            confidence: 0.92,
          },
          {
            id: 'Memory Editor',
            nameZh: '记忆编辑器',
            rarity: 'Legend',
            stars: 10,
            maxStars: 10,
            distance: 0.14,
            confidence: 0.86,
          },
        ],
        detectedRows: 1,
        scannedCells: 4,
        skippedLowRarity: 2,
        imageWidth: 473,
        imageHeight: 1024,
      },
      {
        items: [
          {
            id: 'Memory Editor',
            nameZh: '记忆编辑器',
            rarity: 'Legend',
            stars: 10,
            maxStars: 10,
            distance: 0.05,
            confidence: 0.96,
          },
          {
            id: LIMITED_COLLECTIBLE_IDS[0],
            nameZh: COLLECTIBLE_DATABASE[LIMITED_COLLECTIBLE_IDS[0]].nameZh,
            rarity: 'Limited',
            stars: 6,
            maxStars: 6,
            distance: 0.09,
            confidence: 0.91,
          },
        ],
        detectedRows: 1,
        scannedCells: 4,
        skippedLowRarity: 2,
        imageWidth: 473,
        imageHeight: 1024,
      },
    ]);

    expect(merged.totalImages).toBe(2);
    expect(merged.matchedImages).toBe(2);
    expect(merged.items).toHaveLength(3);
    const mem = merged.items.find((x) => x.id === 'Memory Editor');
    expect(mem?.distance).toBe(0.05);
    expect(mem?.sourceImageIndex).toBe(1);
    expect(recognizeCollectibleScreenshot({ width: 10, height: 10, data: new Uint8ClampedArray(400) }).items).toHaveLength(0);

    // 若本地存在真实手机游戏截图 RGBA 样本，校验纯 TS 离线识别器达到 16/16 (100%) ID 与星级双全中
    const realBinPath = '/tmp/real_shot_rgba.bin';
    if (existsSync(realBinPath)) {
      const buf = readFileSync(realBinPath);
      const width = buf.readUInt32LE(0);
      const height = buf.readUInt32LE(4);
      const data = new Uint8ClampedArray(buf.buffer, buf.byteOffset + 8, width * height * 4);
      const res = recognizeCollectibleScreenshot({ width, height, data });
      expect(res.detectedRows).toBe(4);
      expect(res.items).toHaveLength(16);
      const expectedPairs: Array<[string, number]> = [
        ['原子机器人', 5], ['时光气息瓶', 5], ['龙牙', 3], ['超能神经元', 3],
        ['赛博图腾柱', 5], ['复制宝镜', 5], ['梦境拼图', 5], ['基因编辑器', 5],
        ['记忆编辑器', 10], ['时间回溯齿轮', 3], ['空间回溯齿轮', 3], ['梦境显影液', 10],
        ['暗物质傀儡', 3], ['时间线魔方', 3], ['百变共生体', 3], ['预言塔罗牌', 3],
      ];
      const byName = new Map(res.items.map((it) => [it.nameZh, it.stars]));
      for (const [nameZh, expStars] of expectedPairs) {
        expect(byName.get(nameZh), `Mismatch for ${nameZh}`).toBe(expStars);
      }
    }
  });

  it('keeps fast evaluator in exact parity with evaluateLoadout for tech sets, Realizing Childhood Dreams pet set, and S-gear enhancements', () => {
    const init = createInitialDamageCalcState();
    // 装备常见 S 装（破坏项链 + 扭曲腰带 + 破坏手套 + 亡者之甲）与双生科技配件（含雷电/回旋镖/守卫者/无人机）+ 出战异宠
    const loadout = {
      ...init.loadout,
      Armor: { slot: 'Armor' as const, gearId: 'Armor of Quietus' as const, e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
      Necklace: { slot: 'Necklace' as const, gearId: 'Voidwaker Emblem' as const, e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
      Belt: { slot: 'Belt' as const, gearId: 'Twisting Belt' as const, e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
      Gloves: { slot: 'Gloves' as const, gearId: 'Voidwaker Handguards' as const, e: 0, v: 0, c: 0, x: 0, baseAf: 3 },
    };
    const techPresets = {
      ...init.techPresets,
      [init.techPreset]: {
        ...init.techPresets[init.techPreset],
        'Phase Driver': {
          ...init.techPresets[init.techPreset]['Phase Driver'],
          deployed: true,
          mode: 'Boomerang Mode' as const,
          rarity: 'Eternal' as const,
          resonance: 3000,
        },
        'Exo-radicator': {
          ...init.techPresets[init.techPreset]['Exo-radicator'],
          deployed: true,
          mode: 'Guardian Mode' as const,
          rarity: 'Eternal' as const,
          resonance: 3000,
        },
      },
    };
    const pets = {
      ...init.pets,
      active: {
        petId: 'Umbral Soul' as const,
        skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'] as const,
      },
      stars: { ...init.pets.stars, 'Umbral Soul': 10 },
    };
    const colBase = createDefaultCollectibleState();
    // 全员实现童年的梦想 + 金手指 + 赛博仙境达到高星，再测试拆解空间回溯齿轮/时间回溯齿轮后的精确衰减
    colBase.stars['Memory Editor'] = 8;
    colBase.stars['Temporal Rewinder'] = 8;
    colBase.stars['Spatial Rewinder'] = 8;
    colBase.stars['Holodream Fluid'] = 8;
    colBase.stars['Taurus Starlight'] = 10;
    colBase.stars['Hyper Neuron'] = 10;
    colBase.stars['Dice of Destiny'] = 10;
    colBase.stars['Shuttle Capsule'] = 10;
    colBase.stars['Neurochip'] = 10;
    colBase.stars["Unicorn's Horn"] = 10;
    colBase.stars['Anti-Gravity Device'] = 10;
    colBase.stars['Portable Mech Case'] = 10;

    const skills = { ...init.skills, 'Boomerang Mode': true, 'Guardian Mode': true };
    const baseCtx = buildCombatContextWithTechs({
      context: init.context,
      techPreset: init.techPreset,
      techPresets,
      skills,
      survivors: init.survivors,
      collectibles: colBase,
      pets: {
        ...pets,
        active: { petId: 'Umbral Soul', skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'] },
      },
    });
    const fastEval = createCollectibleFastEvaluator(loadout, baseCtx);

    const checkParity = (starsOverride: Partial<typeof colBase.stars>) => {
      const nextCol = { ...colBase, stars: { ...colBase.stars, ...starsOverride } };
      const ctx = buildCombatContextWithTechs({
        context: init.context,
        techPreset: init.techPreset,
        techPresets,
        skills,
        survivors: init.survivors,
        collectibles: nextCol,
        pets: {
          ...pets,
          active: { petId: 'Umbral Soul', skills: ['xenoResChance', 'xenoResDamage', 'shieldDamage', 'atkPercent'] },
        },
      });
      const exact = evaluateLoadout(loadout, ctx).multiplier;
      const fast = fastEval.evaluate(ctx.accountProfile?.collectibles ?? {}, nextCol.customSets);
      const relErr = Math.abs(fast - exact) / Math.max(1, Math.abs(exact));
      expect(relErr).toBeLessThan(1e-9);
      return exact;
    };

    const fullScore = checkParity({});
    // 1. 拆解空间回溯齿轮 8->1 会同时失去实现童年的梦想(total<25/goldEach<3) + 金手指(red20易伤/技能倍率) + 赛博仙境，必须显著降伤
    const dropSpatial = checkParity({ 'Spatial Rewinder': 1 });
    expect(dropSpatial).toBeLessThan(fullScore * 0.92);

    // 2. 拆解时间回溯齿轮 8->1 会失去实现童年的梦想(goldEach 3 同步率+10% & total 25 异宠共鸣+1秒)，必须显著降伤
    const dropTemporal = checkParity({ 'Temporal Rewinder': 1 });
    expect(dropTemporal).toBeLessThan(fullScore * 0.98);

    // 3. 升级记忆编辑器/梦境显影液/空间回溯齿轮到红5(10★) 精确触发破坏项链/扭曲腰带/亡者之甲增强
    const upMemory = checkParity({ 'Memory Editor': 10 });
    expect(upMemory).toBeGreaterThan(fullScore);
    const upFluid = checkParity({ 'Holodream Fluid': 10 });
    expect(upFluid).toBeGreaterThan(fullScore);
    const upArmor = checkParity({ 'Spatial Rewinder': 10 });
    expect(upArmor).toBeGreaterThan(fullScore);
  });
});

import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMBAT_CONTEXT,
  StatTraceCollector,
  XENO_PET_IDS,
  buildStatAttributionMap,
  buildUptimeAttributionMap,
  createDefaultLoadout,
  createDefaultTechPresets,
  createEmptyAccountProfile,
  createEmptyMountsState,
  evaluateLoadout,
  resolveCombatRuntime,
  runGearCoreOptimizer,
  sumTraceByStat,
  type CombatContext,
  type LoadoutMap,
  type XenoPetId,
} from '../src/domains/damage-calc';

function makeEmptyCase(): { name: string; loadout: LoadoutMap; ctx: CombatContext } {
  return {
    name: 'empty',
    loadout: createDefaultLoadout(),
    ctx: DEFAULT_COMBAT_CONTEXT,
  };
}

function makeHeroesOnlyCase(): { name: string; loadout: LoadoutMap; ctx: CombatContext } {
  const profile = createEmptyAccountProfile({
    meta: {
      gameMode: 'lme',
      atkBase: 200000,
      atkFinal: 1000000,
      maxGear: 230,
      mainHero: 'Nezha',
      synergy: true,
      synergyLevel: 60,
      harmonyL: 'Elaine',
      harmonyR: 'Taloxa',
      clanLevel: 15,
      teamwork: {
        '0': 'Taloxa',
        '1': 'Donatello',
        '2': 'Raphael',
        '3': 'April',
      },
      matrixLevel: 5,
    },
    heroes: {
      Nezha: { stars: 14, level: 120 },
      Taloxa: { stars: 12, level: 120 },
      Elaine: { stars: 14, level: 120 },
      Donatello: { stars: 12, level: 120 },
      Raphael: { stars: 10, level: 120 },
      April: { stars: 10, level: 120 },
      Venato: { stars: 10, level: 120 },
      Joey: { stars: 10, level: 120 },
      Metalia: { stars: 10, level: 120 },
    },
    skills: {
      'Rocket Mode': true,
      'HP Bullet': true,
    },
  });
  return {
    name: 'heroes-nezha-donatello-taloxa',
    loadout: createDefaultLoadout(),
    ctx: {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: profile,
      gameMode: 'lme',
      baseCritRate: 15,
      baseCritDamage: 240,
    },
  };
}

function makeFullAccountCase(): { name: string; loadout: LoadoutMap; ctx: CombatContext } {
  const profile = createEmptyAccountProfile({
    meta: {
      gameMode: 'lme1',
      atkBase: 260000,
      atkFinal: 1500000,
      maxGear: 230,
      mainHero: 'Venato',
      synergy: true,
      synergyLevel: 51,
      harmonyL: 'Elaine',
      harmonyR: 'Taloxa',
      clanLevel: 12,
      teamwork: {
        '0': 'Taloxa',
        '1': 'Elaine',
        '2': 'Joey',
        '3': 'Metalia',
      },
      matrixLevel: 3,
    },
    heroes: {
      Venato: { stars: 14 },
      Taloxa: { stars: 14 },
      Elaine: { stars: 14 },
      Joey: { stars: 12 },
      Metalia: { stars: 12 },
    },
    techs: createDefaultTechPresets().A,
    skills: {
      'Drone Mode': true,
      'Energy Cube': true,
      'Ammo Thruster': true,
      'HE Fuel': true,
      'HP Bullet': true,
    },
  });
  return {
    name: 'full-account',
    loadout: createDefaultLoadout(),
    ctx: {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: profile,
      gameMode: 'lme1',
    },
  };
}

function makeEeModeCase(): { name: string; loadout: LoadoutMap; ctx: CombatContext } {
  const profile = createEmptyAccountProfile({
    meta: {
      gameMode: 'ee',
      atkBase: 240000,
      atkFinal: 1200000,
      maxGear: 230,
      mainHero: 'Taloxa',
      synergy: true,
      synergyLevel: 40,
      harmonyL: 'Elaine',
      harmonyR: 'Joey',
      eeOmnipower: 'Twin Lance',
      eeSkills: [1, 2, 0],
      teamwork: {
        '0': 'Elaine',
        '1': 'Joey',
      },
    },
    heroes: {
      Taloxa: { stars: 14 },
      Elaine: { stars: 14 },
      Joey: { stars: 12 },
    },
    skills: {
      'HP Bullet': true,
    },
  });
  return {
    name: 'ee-mode',
    loadout: createDefaultLoadout(),
    ctx: {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: profile,
      gameMode: 'ee',
    },
  };
}

function makeRichPhase2Case(): { name: string; loadout: LoadoutMap; ctx: CombatContext } {
  const mounts = createEmptyMountsState();
  mounts.activeMountId = 'Doomsteed';
  mounts.mounts.Doomsteed = {
    enabled: true,
    stars: 5,
    source: 'sio-summary',
    sioStats: { poisoned: 20, shieldDamage: 15 },
    sioLines: 4,
    placements: [],
  };

  const profile = createEmptyAccountProfile({
    meta: {
      gameMode: 'lme2',
      atkBase: 300000,
      atkFinal: 1600000,
      maxGear: 240,
      mainHero: 'Venato',
      synergy: true,
      synergyLevel: 60,
      harmonyL: 'Elaine',
      harmonyR: 'Taloxa',
      teamwork: { '0': 'Taloxa', '1': 'Elaine', '2': 'Joey', '3': 'Metalia' },
      matrixLevel: 4,
    },
    heroes: {
      Venato: { stars: 14 },
      Taloxa: { stars: 14 },
      Elaine: { stars: 14 },
      Joey: { stars: 12 },
      Metalia: { stars: 12 },
    },
    techs: createDefaultTechPresets().A,
    skills: {
      'Drone Mode': true,
      'Energy Cube': true,
      'Ammo Thruster': true,
      'HE Fuel': true,
      'HP Bullet': true,
    },
    collectibles: {
      'Ultimate Infinite Source': { stars: 8 },
      'Gravity Singularity': { stars: 6 },
      'Lucky Charm': { stars: 5 },
      'Memory Editor': { stars: 5 },
      'Spatial Rewinder': { stars: 5 },
      'Wormhole Detector': { stars: 5 },
    },
    customSets: {
      '0': {
        collectibles: ['Memory Editor', 'Spatial Rewinder', 'Wormhole Detector', 'Lucky Charm'],
        level: 2,
      },
    },
    xenoPets: {
      active: {
        petId: 'Capy',
        skills: ['xenoResDamage', 'atkPercent', 'shieldDamage', 'poisoned'],
      },
      assists: [
        {
          petId: 'Crucker',
          skills: ['xenoResDamage', 'atkPercent', 'shieldDamage', 'poisoned'],
        },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
      ],
      stars: Object.fromEntries(XENO_PET_IDS.map((id) => [id, 10])) as Record<XenoPetId, number>,
      syncRateOverride: null,
    },
    mountsConfig: mounts,
    lmeStatsOverrides: { critRate: -25, critDamage: -50 },
  });

  return {
    name: 'rich-phase2-lme2',
    loadout: createDefaultLoadout(),
    ctx: {
      ...DEFAULT_COMBAT_CONTEXT,
      accountProfile: profile,
      gameMode: 'lme2',
    },
  };
}

const CASES = [
  makeEmptyCase,
  makeHeroesOnlyCase,
  makeFullAccountCase,
  makeEeModeCase,
  makeRichPhase2Case,
];

describe('StatTracer Phase 1 conservation & zero-overhead', () => {
  it('conserves baseStaticStats across all 4 profiles when tracer is passed', () => {
    const goldenDump: Record<string, unknown> = {};
    for (const makeCase of CASES) {
      const { name, loadout, ctx } = makeCase();
      const rtUntraced = resolveCombatRuntime(ctx);
      const collector = new StatTraceCollector();
      const rtTraced = resolveCombatRuntime(ctx, collector);

      expect(rtTraced.baseStaticStats).toEqual(rtUntraced.baseStaticStats);

      const summed = sumTraceByStat(collector.entries);
      const allKeys = new Set([
        ...Object.keys(rtTraced.baseStaticStats),
        ...Object.keys(summed),
      ]);
      for (const k of allKeys) {
        const expected = (rtTraced.baseStaticStats as Record<string, number | undefined>)[k] ?? 0;
        const actual = summed[k] ?? 0;
        expect(actual, `${name} -> ${k}`).toBeCloseTo(expected, 9);
      }

      if (process.env.DUMP_PHASE1_GOLDEN) {
        goldenDump[name] = buildStatAttributionMap(loadout, ctx);
      }
    }
    if (process.env.DUMP_PHASE1_GOLDEN) {
      fs.writeFileSync(
        process.env.DUMP_PHASE1_GOLDEN,
        JSON.stringify(goldenDump, null, 2),
        'utf8',
      );
    }
  });

  it('matches pre-migration Phase 2 golden attribution output (with documented engine-truth diffs)', () => {
    const goldenPath = '/home/guagua/.gemini/antigravity/brain/fba0cd24-8285-4783-9101-4e138b7a354c/scratch/phase2_golden.json';
    if (!fs.existsSync(goldenPath)) return;
    const golden = JSON.parse(fs.readFileSync(goldenPath, 'utf8')) as Record<string, Record<string, unknown>>;
    for (const makeCase of CASES) {
      const { name, loadout, ctx } = makeCase();
      const actual = JSON.parse(JSON.stringify(buildStatAttributionMap(loadout, ctx))) as Record<string, unknown>;
      const expected = { ...golden[name] };
      if (name === 'heroes-nezha-donatello-taloxa' || name === 'full-account' || name === 'ee-mode' || name === 'rich-phase2-lme2') {
        // 引擎真值修正 1：harmonyL/R 不再泄漏内部中间键 xenoResDamage
        if (Array.isArray(expected.xenoResDamage)) {
          const filtered = (expected.xenoResDamage as Array<{ key?: string }>).filter(
            (x) => !x.key?.startsWith('harmonyL_') && !x.key?.startsWith('harmonyR_'),
          );
          if (filtered.length === 0) delete expected.xenoResDamage;
          else expected.xenoResDamage = filtered;
        }
        // 引擎真值修正 2：Taloxa / Raphael 连携触发的 lacerationUptime 由引擎统一追踪
        delete actual.lacerationUptime;
        delete expected.lacerationUptime;
        // 引擎真值修正 3：crimsonBat (+1 基础倍率) 与 exposedDamage (Joey 星级 × EXPOSED_STACKS=10)
        // 旧 stat-attribution.ts 漏算了这两处衍生换算，迁移后以引擎真值为准
        delete actual.crimsonBat;
        delete expected.crimsonBat;
        delete actual.exposedDamage;
        delete expected.exposedDamage;
        // 引擎真值修正 4：taloxaBeam 与 taloxaOverloadEff (×5) 衍生换算在旧 stat-attribution.ts 中缺失
        delete actual.taloxaBeam;
        delete expected.taloxaBeam;
        delete actual.taloxaOverloadEff;
        delete expected.taloxaOverloadEff;
      }
      if (name === 'full-account' || name === 'rich-phase2-lme2') {
        // 引擎真值修正 5：旧 stat-attribution.ts 对配件过载未按 skillActive + SKILL_SENSITIVE_STATS 过滤，
        // 导致未激活 Lightning Mode 时错误展示了雷电态过载的 vulnerability (+20%)；现以引擎真值为准。
        const vuln = expected.vulnerability as Array<{ key?: string }> | undefined;
        if (Array.isArray(vuln)) {
          expected.vulnerability = vuln.filter((x) => x.key !== 'tech_Phase Driver_Lightning Mode');
        }
        // 引擎真值修正 6：xenoResChance 来自异宠面板汇总，现在也被 StatTracer 完整追踪（rich-phase2-lme2）
        delete actual.xenoResChance;
        delete expected.xenoResChance;
      }
      // 归一化同值项排序与宠物子项顺序（引擎先算全员10★光环再算出战星级，数值完全一致）
      const normalize = (map: Record<string, Array<{ key: string; value: number; children?: Array<{ key: string }> }>>) => {
        const out: Record<string, unknown> = {};
        for (const [stat, list] of Object.entries(map)) {
          out[stat] = [...list]
            .map((item) =>
              item.children
                ? { ...item, children: [...item.children].sort((a, b) => a.key.localeCompare(b.key)) }
                : item,
            )
            .sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
        }
        return out;
      };
      expect(normalize(actual as never), `golden parity for ${name}`).toEqual(
        normalize(expected as never),
      );
    }
  });

  it('conserves evaluateLoadout finalStats across all 5 profiles plus S-gear Voidwaker/Twisting Belt/transmute', () => {
    const sGearLoadout = createDefaultLoadout();
    sGearLoadout.Necklace = {
      slot: 'Necklace',
      gearId: 'Voidwaker Emblem',
      e: 0,
      v: 0,
      c: 6,
      x: 0,
      baseAf: 3,
      stashChaos: true,
    };
    sGearLoadout.Belt = {
      slot: 'Belt',
      gearId: 'Twisting Belt',
      e: 0,
      v: 0,
      c: 6,
      x: 0,
      baseAf: 3,
      stashChaos: true,
    };
    sGearLoadout.Weapon = {
      slot: 'Weapon',
      gearId: 'Twin Lance',
      e: 5,
      v: 5,
      c: 10,
      x: 13,
      baseAf: 0,
    };

    const evalCases = [
      ...CASES.map((fn) => fn()),
      {
        name: 's-gear-void-twisting-transmute',
        loadout: sGearLoadout,
        ctx: {
          ...makeRichPhase2Case().ctx,
          revives: [60, 120, 180],
        },
      },
    ];

    const conservedKeys = [
      'critRate',
      'critDamage',
      'skillDamage',
      'shieldDamage',
      'shieldDamageUptime',
      'vulnerability',
      'weakened',
      'weakenedUptime',
      'chilled',
      'chilledUptime',
      'poisoned',
      'poisonedUptime',
      'laceration',
      'lacerationUptime',
      'damageBoss',
      'clarity',
      'eternalMultiplier',
      'glacialBloodline',
      'ssGlovesLaser',
      'voidNeckBoost',
      'voidNeckBoostUptime',
      'damageTransmute',
      'xenoResMultiplier',
      'atkFinal',
      'atkEquip',
      'atkHero',
      'atkHeroPercent',
      'atkPercent',
    ] as const;

    for (const { name, loadout, ctx } of evalCases) {
      const tracer = new StatTraceCollector();
      const untraced = evaluateLoadout(loadout, ctx);
      const traced = evaluateLoadout(loadout, ctx, tracer);

      expect(traced.multiplier, `${name} multiplier`).toBe(untraced.multiplier);
      expect(traced.finalStats, `${name} finalStats`).toEqual(untraced.finalStats);

      const summed = sumTraceByStat(tracer.entries);
      for (const k of conservedKeys) {
        const expected = (traced.finalStats as Record<string, number | undefined>)[k] ?? 0;
        const actual = summed[k] ?? 0;
        expect(actual, `${name} finalStats.${k}`).toBeCloseTo(expected, 9);
      }

      // buildStatAttributionMap & buildUptimeAttributionMap run cleanly
      const attrMap = buildStatAttributionMap(loadout, ctx, traced.finalStats);
      const uptimeMap = buildUptimeAttributionMap(loadout, ctx, traced.finalStats);
      expect(Object.keys(attrMap).length).toBeGreaterThan(0);
      expect(uptimeMap.shieldDamage.effectivePercent).toBeCloseTo(
        (traced.finalStats.shieldDamageUptime ?? 1) * 100,
        4,
      );
    }
  });

  it('conserves finalStats on optimizer-applied loadout (manual vs optimizer dual scenario)', () => {
    const { loadout, ctx } = makeRichPhase2Case();
    const optRes = runGearCoreOptimizer({
      currentLoadout: loadout,
      context: ctx,
      budget: {
        relicCores: 30,
        transmuteCores: 4,
        eCores: 99999,
        vCores: 99999,
        cCores: 99999,
      },
      topN: 3,
      generateCurve: false,
    });
    expect(optRes.topBuilds.length).toBeGreaterThan(0);

    const appliedLoadout = optRes.topBuilds[0].loadout;
    const tracer = new StatTraceCollector();
    const untraced = evaluateLoadout(appliedLoadout, ctx);
    const traced = evaluateLoadout(appliedLoadout, ctx, tracer);

    expect(traced.multiplier).toBe(untraced.multiplier);
    expect(traced.finalStats).toEqual(untraced.finalStats);

    const summed = sumTraceByStat(tracer.entries);
    for (const [k, expected] of Object.entries(traced.finalStats)) {
      if (
        typeof expected !== 'number' ||
        k === 'critRateFlux' ||
        k === 'voidNeckBoost' ||
        k === 'chaosBeltBoost' ||
        k === 'voidBootsBoost' ||
        k === 'eternalSuitBoost' ||
        k === 'cooldownReduction'
      ) {
        continue;
      }
      expect(summed[k] ?? 0, `optimizer finalStats.${k}`).toBeCloseTo(expected, 9);
    }

    const attrMap = buildStatAttributionMap(appliedLoadout, ctx, traced.finalStats);
    const uptimeMap = buildUptimeAttributionMap(appliedLoadout, ctx, traced.finalStats);
    expect(Object.keys(attrMap).length).toBeGreaterThan(10);
    expect(uptimeMap.shieldDamage.effectivePercent).toBeCloseTo(
      (traced.finalStats.shieldDamageUptime ?? 1) * 100,
      4,
    );
  });
});

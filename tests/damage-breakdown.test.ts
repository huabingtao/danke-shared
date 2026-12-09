import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DAMAGE_CALC_ICONS,
  STAT_SOURCE_BADGE_ICONS,
  S_HERO_SKILL_CATALOG,
  XENO_PET_DATABASE,
  XENO_PET_IDS,
  buildDamageBreakdownGroups,
  buildResultStatRows,
  buildStatAttributionMap,
  buildUptimeAttributionMap,
  calcTotalChaosStars,
  resolveDamageCalcGearDisplayName,
  createDefaultLoadout,
  createDefaultTechPresets,
  createEmptyAccountProfile,
  evaluateDamageSnapshot,
  type CombatContext,
  type XenoPetId,
} from '../src/domains/damage-calc';

function makeContext(overrides: {
  mainHero?: 'Venato' | 'Taloxa' | 'Elaine';
  synergy?: boolean;
  harmonyL?: 'Elaine' | 'Taloxa' | 'Joey' | 'Metalia';
  harmonyR?: 'Elaine' | 'Taloxa' | 'Joey' | 'Metalia';
  activePet?: 'Capy' | 'Crucker' | 'Puffo';
  assistPet?: 'Capy' | 'Crucker' | 'Puffo';
  elaineStars?: number;
  activeMount?: 'Doomsteed' | 'Tech Hoverboard';
}): CombatContext {
  const mainHero = overrides.mainHero ?? 'Venato';
  const synergy = overrides.synergy ?? true;
  const harmonyL = overrides.harmonyL ?? 'Elaine';
  const harmonyR = overrides.harmonyR ?? 'Taloxa';

  const heroes = {
    Venato: { stars: 14 },
    Taloxa: { stars: 14 },
    Elaine: { stars: overrides.elaineStars ?? 14 },
    Joey: { stars: 12 },
    Metalia: { stars: 12 },
  };

  const profile = createEmptyAccountProfile({
    meta: {
      gameMode: 'lme1',
      atkBase: 260000,
      atkFinal: 1500000,
      maxGear: 230,
      mainHero,
      synergy,
      synergyLevel: synergy ? 51 : 0,
      harmonyL: synergy ? harmonyL : undefined,
      harmonyR: synergy ? harmonyR : undefined,
      teamwork: {
        '0': 'Taloxa',
        '1': 'Elaine',
        '2': 'Joey',
        '3': 'Metalia',
      },
      matrixLevel: 0,
    },
    settings: {
      calcMode: 'damage',
      revives: [0, 0, 0],
    },
    heroes,
    techs: createDefaultTechPresets().A,
    skills: {
      'Drone Mode': true,
      'Energy Cube': true,
      'Ammo Thruster': true,
      'HE Fuel': true,
    },
    xenoPets: {
      active: { petId: overrides.activePet ?? 'Capy', skills: ['xenoResDamage', 'atkPercent', 'shieldDamage', 'poisoned'] },
      assists: [
        { petId: overrides.assistPet ?? 'Crucker', skills: ['xenoResDamage', 'atkPercent', 'shieldDamage', 'poisoned'] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
        { petId: null, skills: [null, null, null, null] },
      ],
      stars: Object.fromEntries(XENO_PET_IDS.map((id) => [id, 10])) as Record<XenoPetId, number>,
      syncRateOverride: null,
    },
    mountsConfig: {
      activeMountId: overrides.activeMount ?? 'Tech Hoverboard',
      mounts: {
        Doomsteed: { source: 'board', stars: 0, enabled: false, placements: [] },
        'Tech Hoverboard': { source: 'board', stars: 5, enabled: true, placements: [] },
        'Electric Scooter': { source: 'board', stars: 0, enabled: false, placements: [] },
        'Netherflame Stalker': { source: 'board', stars: 0, enabled: false, placements: [] },
        'Ruinous Warskitter': { source: 'board', stars: 0, enabled: false, placements: [] },
      },
      bag: [],
    },
  });

  return {
    atkBase: 260000,
    atkFinal: 1500000,
    baseCritRate: 0,
    baseCritDamage: 200,
    baseSkillDamage: 0,
    baseShieldDamage: 0,
    baseVulnerability: 0,
    equipLevel: 230,
    ultimateInfiniteSourceStars: 0,
    gravitySingularityStars: 0,
    redCollectibleSetsActive: false,
    gameMode: 'lme1',
    calcMode: 'damage',
    activeSkills: ['Drone Mode', 'Energy Cube', 'Ammo Thruster', 'HE Fuel'],
    accountProfile: profile,
  };
}

describe('damage-breakdown 1:1 sio', () => {
  it('links strictly to mainHero and harmonyL/harmonyR without merging Taloxa overload and harmony', () => {
    const loadout = createDefaultLoadout();
    loadout.Gloves = { ...loadout.Gloves, e: 5, v: 5, c: 6 };

    const venatoGroups = buildDamageBreakdownGroups(
      loadout,
      makeContext({ mainHero: 'Venato', harmonyL: 'Joey', harmonyR: 'Taloxa' }),
    );
    const venatoKeys = venatoGroups.flatMap((g) => g.items.map((i) => `${g.groupKey}:${i.key}`));
    expect(venatoKeys).toContain('crimsonBat:crimsonBat');
    expect(venatoKeys).not.toContain('taloxaOverload:taloxaOverload');
    expect(venatoKeys).not.toContain('wolfclaw:wolfclaw');
    expect(venatoKeys).toContain('harmony:Joey');
    expect(venatoKeys).toContain('harmony:Taloxa');
    expect(venatoKeys).not.toContain('harmony:Metalia');

    const taloxaGroups = buildDamageBreakdownGroups(
      loadout,
      makeContext({ mainHero: 'Taloxa', harmonyL: 'Elaine', harmonyR: 'Taloxa' }),
    );
    const taloxaKeys = taloxaGroups.flatMap((g) => g.items.map((i) => `${g.groupKey}:${i.key}`));
    expect(taloxaKeys).toContain('taloxaOverload:taloxaOverload');
    expect(taloxaKeys).not.toContain('crimsonBat:crimsonBat');
    expect(taloxaKeys).toContain('harmony:Taloxa');
  });

  it('splits yellow/green bars by ssGlovesLaser and excludes crimsonBat from 100% denominator', () => {
    const loadout = createDefaultLoadout();
    loadout.Gloves = { ...loadout.Gloves, e: 5, v: 5, c: 6 };
    const ctx = makeContext({ mainHero: 'Venato', harmonyL: 'Joey', harmonyR: 'Taloxa' });
    const groups = buildDamageBreakdownGroups(loadout, ctx);
    const items = groups.flatMap((g) => g.items);

    const drone = items.find((i) => i.key === 'Drone Mode');
    expect(drone).toBeDefined();
    expect(drone!.isLaserBoosted).toBe(true);
    expect(drone!.boostBarPercent).toBeGreaterThan(0);

    const xeno = items.find((i) => i.groupKey === 'xenoPet');
    expect(xeno).toBeDefined();
    expect(xeno!.isLaserBoosted).toBe(false);
    expect(xeno!.boostBarPercent).toBe(0);

    const crimson = items.find((i) => i.groupKey === 'crimsonBat');
    expect(crimson).toBeDefined();
    expect(crimson!.desaturated).toBe(true);
    expect(crimson!.icon).toBe(DAMAGE_CALC_ICONS.skillVenatoBloodthirst);

    const mount = items.find((i) => i.groupKey === 'mount');
    expect(mount).toBeDefined();
    expect(mount!.totalPercent).toBeGreaterThan(1);

    const nonMutedSum = items
      .filter((i) => !i.desaturated)
      .reduce((acc, i) => acc + i.totalPercent, 0);
    expect(nonMutedSum).toBeGreaterThan(99);
    expect(nonMutedSum).toBeLessThan(101);
  });

  it('populates critRateFlux, excludes ssMiscPath/xenoSyncRate, and uses verified S-hero skill icons', () => {
    const loadout = createDefaultLoadout();
    loadout.Gloves = { ...loadout.Gloves, e: 5, v: 5, c: 6 };
    const ctx = makeContext({ mainHero: 'Venato' });
    const snap = evaluateDamageSnapshot(loadout, ctx);
    expect(snap.finalStats.critRateFlux).toBe(30);

    const rows = buildResultStatRows(snap.finalStats, loadout);
    const critRow = rows.find((r) => r.key === 'critRate');
    expect(critRow?.fluxText).toMatch(/\(.*~.*\)/);
    expect(rows.some((r) => r.key === 'ssMiscPath')).toBe(false);
    expect(rows.some((r) => r.key === 'xenoSyncRate')).toBe(false);
    expect(rows.find((r) => r.key === 'cooldownReduction')?.icon).toBe(
      DAMAGE_CALC_ICONS.statCooldownReduction
    );
    expect(rows.find((r) => r.key === 'crimsonBat')?.icon).toBe(
      DAMAGE_CALC_ICONS.skillVenatoBloodthirst
    );
    expect(rows.find((r) => r.key === 'adrenaline')?.icon).toBe(
      DAMAGE_CALC_ICONS.skillVenatoAdrenalineEvolved
    );

    const assetsPublicDir = path.resolve(__dirname, '../../danke-assets/public');
    for (const entry of S_HERO_SKILL_CATALOG) {
      expect(fs.existsSync(path.join(assetsPublicDir, entry.icon))).toBe(true);
      if (entry.evolvedIcon) {
        expect(fs.existsSync(path.join(assetsPublicDir, entry.evolvedIcon))).toBe(true);
      }
    }
    expect(fs.existsSync(path.join(assetsPublicDir, DAMAGE_CALC_ICONS.xenoSkillSyncRate))).toBe(true);
    expect(fs.existsSync(path.join(assetsPublicDir, DAMAGE_CALC_ICONS.statXenoResonance))).toBe(true);
    expect(fs.existsSync(path.join(assetsPublicDir, DAMAGE_CALC_ICONS.statCooldownReduction))).toBe(true);
  });

  it('attributes stacked stats accurately to subsystems and gear slots', () => {
    const loadout = createDefaultLoadout();
    loadout.Weapon = { ...loadout.Weapon, e: 5, v: 5, c: 10, x: 5 };
    loadout.Gloves = { ...loadout.Gloves, e: 5, v: 5, c: 6, x: 3 };
    const ctx = makeContext({ mainHero: 'Venato', harmonyL: 'Joey', harmonyR: 'Taloxa' });
    const snap = evaluateDamageSnapshot(loadout, ctx);
    const attribution = buildStatAttributionMap(loadout, ctx, snap.finalStats);

    const checkSum = (statKey: keyof typeof snap.finalStats, expectedVal: number) => {
      const items = attribution[statKey];
      expect(items).toBeDefined();
      expect(items!.length).toBeGreaterThan(0);
      for (const item of items!) {
        expect(item.icon).toBeTruthy();
        expect(item.label).toBeTruthy();
        expect(item.valueText).toContain('%');
      }
      const sum = items!.reduce((acc, item) => acc + item.value, 0);
      expect(sum).toBeCloseTo(expectedVal, 3);
    };

    checkSum('atkPercent', snap.finalStats.atkPercent ?? 0);
    checkSum('critRate', snap.finalStats.critRate ?? 0);
    checkSum('critDamage', snap.finalStats.critDamage ?? 200);
    checkSum('skillDamage', snap.finalStats.skillDamage ?? 0);
    checkSum('shieldDamage', snap.finalStats.shieldDamage ?? 0);
    checkSum('damageTransmute', snap.finalStats.damageTransmute ?? 0);
    checkSum('damageBoss', snap.finalStats.damageBoss ?? 0);
    checkSum('cooldownReduction', ((snap.finalStats.cooldownReduction ?? 1) - 1) * 100);

    // 1. 宠物名称校验：幽暗之灵
    expect(XENO_PET_DATABASE['Umbral Soul'].nameZh).toBe('幽暗之灵');

    // 2. 神火归因到哪吒而非维托尔
    const nezhaProfile = createEmptyAccountProfile();
    nezhaProfile.meta.mainHero = 'Venato';
    nezhaProfile.meta.teamwork = { '0': 'Nezha', '1': 'Taloxa' };
    nezhaProfile.heroes = {
      Venato: { stars: 10, level: 120 },
      Nezha: { stars: 12, level: 120 },
      Taloxa: { stars: 10, level: 120 },
    };
    const nezhaCtx: CombatContext = {
      ...ctx,
      accountProfile: nezhaProfile,
    };
    const nezhaSnap = evaluateDamageSnapshot(loadout, nezhaCtx);
    const nezhaAttr = buildStatAttributionMap(loadout, nezhaCtx, nezhaSnap.finalStats);
    const dfSources = nezhaAttr.divineFire ?? [];
    expect(dfSources.some((s) => s.label.includes('哪吒'))).toBe(true);
    expect(dfSources.some((s) => s.label.includes('维托尔'))).toBe(false);

    // 3. 顶层来源列表按数值降序排列；折叠子项保持自然阶段顺序且总和等于父项
    for (const list of Object.values(nezhaAttr)) {
      for (let i = 1; i < list.length; i++) {
        expect(list[i - 1].value).toBeGreaterThanOrEqual(list[i].value);
      }
      for (const item of list) {
        if (item.children) {
          const childSum = item.children.reduce((acc, c) => acc + c.value, 0);
          expect(childSum).toBeCloseTo(item.value, 4);
        }
      }
    }
  });

  it('supports SS weapon morph naming, pet plain names, collapsible gear/tech resonance details, and uptime breakdowns', () => {
    // 1. SS 武器 7 阶变形名称（45+ 均为终极圣剑）
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 0)).toBe('双绝枪');
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 9)).toBe('混沌之风');
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 18)).toBe('神罚之斧');
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 27)).toBe('切月镰刀');
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 36)).toBe('能量双刀');
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 45)).toBe('终极圣剑');
    expect(resolveDamageCalcGearDisplayName('Twin Lance', 54)).toBe('终极圣剑');

    // 2. 满配高混沌星数 + 科技谐振 + 哪吒/燃烧瓶触发概率归因
    const loadout = createDefaultLoadout();
    for (const slot of ['Weapon', 'Necklace', 'Gloves', 'Armor', 'Belt', 'Boots'] as const) {
      loadout[slot] = { ...loadout[slot], e: 5, v: 5, c: 9, x: 5 };
    }
    const profile = createEmptyAccountProfile();
    profile.meta.mainHero = 'Venato';
    profile.meta.teamwork = { '0': 'Nezha', '1': 'Taloxa' };
    profile.heroes = {
      Venato: { stars: 10, level: 120 },
      Nezha: { stars: 12, level: 120 },
      Taloxa: { stars: 10, level: 120 },
    };
    profile.skills = {
      'Drone Mode': true,
      Molotov: true,
      'Molotov Mode': true,
      'Energy Cube': true,
    };
    profile.techs = createDefaultTechPresets().A;
    profile.techs['Twinborn Drone'] = {
      ...profile.techs['Twinborn Drone'],
      mode: 'Drone Mode',
      rarity: 'Eternal',
      resonance: 3000,
    };
    profile.techs['Energy Diffuser'] = {
      ...profile.techs['Energy Diffuser'],
      deployed: true,
      mode: 'Molotov',
      rarity: 'Legend',
      resonance: 2100,
    };
    const baseCtx = makeContext({ mainHero: 'Venato' });
    profile.xenoPets = {
      ...baseCtx.accountProfile!.xenoPets!,
      active: { petId: 'Capy', skills: ['xenoResChance', 'xenoResDamage', 'atkPercent', 'shieldDamage'] },
      stars: {
        ...baseCtx.accountProfile!.xenoPets!.stars,
        Capy: 10,
        'Umbral Soul': 10,
      },
    };
    const ctx: CombatContext = {
      ...baseCtx,
      gameMode: 'lme',
      calcMode: 'damage',
      accountProfile: profile,
    };
    const snap = evaluateDamageSnapshot(loadout, ctx);
    const attr = buildStatAttributionMap(loadout, ctx, snap.finalStats);

    // 宠物来源去掉「异宠系统」前缀
    for (const items of Object.values(attr)) {
      for (const item of items) {
        expect(item.label).not.toContain('异宠系统');
      }
    }

    // 54★ SS 武器在伤害占比与属性归因中均使用「终极圣剑」且折叠包含 混X 明细
    const skillItems = attr.skillDamage ?? [];
    const weaponSkillGroup = skillItems.find((s) => s.label === '终极圣剑');
    expect(weaponSkillGroup).toBeDefined();
    expect(weaponSkillGroup!.children?.some((c) => c.label.startsWith('混'))).toBe(true);

    const groups = buildDamageBreakdownGroups(loadout, ctx);
    const weaponShare = groups.flatMap((g) => g.items).find((i) => i.groupKey === 'weapon');
    expect(weaponShare?.label).toBe('终极圣剑');

    // 月殇护手折叠多条暴击率/爆伤来源
    const critRateGloves = (attr.critRate ?? []).find((s) => s.label === '月殇护手');
    expect(critRateGloves).toBeDefined();

    // 科技配件具体拆解出配件名称与谐振档位
    const vulnItems = attr.vulnerability ?? [];
    const molotovTech = vulnItems.find((s) => s.label.startsWith('燃烧瓶（'));
    expect(molotovTech).toBeDefined();
    expect(molotovTech!.children?.some((c) => c.label.includes('谐振 450'))).toBe(true);

    // 触发概率归因：哪吒神火（5s ÷ 20s + 12★ 缩半）与燃烧瓶中毒（4s ÷ 16s 起步）
    const uptimes = buildUptimeAttributionMap(loadout, ctx, snap.finalStats);
    const dfUptime = uptimes.divineFire;
    expect(dfUptime.sources.some((s) => s.label.includes('哪吒') && (s.detailText ?? '').includes('÷'))).toBe(true);
    expect(dfUptime.effectivePercent).toBeCloseTo(50, 1);

    const poisUptime = uptimes.poisoned;
    expect(poisUptime.sources.some((s) => s.label.includes('燃烧瓶') && (s.detailText ?? '').includes('÷'))).toBe(true);
  });

  it('supports v2 drawer ordering, 光之审判, 2-level collectibles, Twisting Belt, shield providers, and lme2 debuffs', () => {
    const loadout = createDefaultLoadout();
    loadout.Weapon = {
      ...loadout.Weapon,
      gearId: 'Twin Lance',
      e: 5,
      v: 5,
      c: 20,
      x: 5,
    };
    loadout.Gloves = {
      ...loadout.Gloves,
      gearId: 'Moonscar Bracer',
      e: 5,
      v: 4,
      c: 5,
    };
    loadout.Belt = {
      ...loadout.Belt,
      gearId: 'Twisting Belt',
      e: 0,
      v: 0,
      c: 0,
      baseAf: 3,
    };

    const profile = createEmptyAccountProfile();
    profile.skills = {
      'Drone Mode': true,
      Molotov: true,
      'Molotov Mode': true,
      'Energy Cube': true,
    };
    profile.techs['Energy Diffuser'] = {
      ...profile.techs['Energy Diffuser'],
      deployed: true,
      mode: 'Molotov',
      rarity: 'Legend',
      resonance: 2100,
    };
    const baseCtx = makeContext({ mainHero: 'Venato' });
    profile.xenoPets = {
      ...baseCtx.accountProfile!.xenoPets!,
      active: { petId: 'Capy', skills: ['xenoResChance', 'xenoResDamage', 'atkPercent', 'shieldDamage'] },
      stars: {
        ...baseCtx.accountProfile!.xenoPets!.stars,
        Capy: 10,
      },
    };
    profile.collectibles = {
      '601': { stars: 5 },
      '602': { stars: 5 },
    };

    const ctx: CombatContext = {
      ...baseCtx,
      gameMode: 'ee',
      calcMode: 'damage',
      accountProfile: profile,
      lmeStatsOverrides: {
        critRate: -200,
        critDamage: -500,
      },
    };

    // 1. 回响模式不应用 lmeStatsOverrides
    const eeSnap = evaluateDamageSnapshot(loadout, ctx);
    const eeRows = buildResultStatRows(eeSnap.finalStats, loadout, 'ee');
    const eeLaserRow = eeRows.find((r) => r.key === 'ssGlovesLaser');
    expect(eeLaserRow?.label).toBe('光之审判');
    expect(eeRows.some((r) => r.label.includes('激光效率'))).toBe(false);

    const eeAttr = buildStatAttributionMap(loadout, ctx, eeSnap.finalStats);

    // 2. 光之审判 50% + 15% = 65%
    const laserGroup = eeAttr.ssGlovesLaser?.find((s) => s.label === '月殇护手');
    expect(laserGroup?.valueText).toBe('+65%');
    expect(laserGroup?.children?.map((c) => c.valueText)).toEqual(['+50%', '+15%']);

    // 3. 异宠觉醒之力 & 无「特工 · 」前缀
    for (const items of Object.values(eeAttr)) {
      for (const item of items) {
        expect(item.label).not.toContain('异宠觉醒矩阵');
        expect(item.label).not.toContain('特工 · ');
      }
    }

    // 4. 科技谐振按阶位自然升序
    const vulnMolotov = (eeAttr.vulnerability ?? []).find((s) => s.label.startsWith('燃烧瓶（'));
    expect(vulnMolotov?.children?.length).toBeGreaterThan(1);
    const resNumbers = (vulnMolotov?.children ?? [])
      .map((c) => c.label.match(/谐振\s*(\d+)/)?.[1])
      .filter(Boolean)
      .map(Number);
    expect(resNumbers).toEqual([...resNumbers].sort((a, b) => a - b));

    // 5. 扭曲腰带（混乱腰带）归因
    const chaosItems = eeAttr.chaosBeltBoost ?? [];
    expect(chaosItems.some((s) => s.label === '混乱腰带' && (s.children?.length ?? 0) >= 2)).toBe(true);

    // 6. 收藏品与套装两级树形结构
    const atkCollectible = (eeAttr.atkPercent ?? []).find((s) => s.label === '收藏品与套装');
    if (atkCollectible) {
      expect(atkCollectible.children?.some((cat) => (cat.children?.length ?? 0) > 0)).toBe(true);
    }

    // 7. 触发概率归因无 summaryNote，且护盾增伤列出具体护盾来源
    const eeUptimes = buildUptimeAttributionMap(loadout, ctx, eeSnap.finalStats);
    for (const summary of Object.values(eeUptimes)) {
      expect('summaryNote' in summary).toBe(false);
    }
    expect(eeUptimes.shieldDamage.sources.some((s) => s.label.includes('护盾'))).toBe(true);

    // 8. 对战模式 (lme2) 应用 lmeStatsOverrides 并产出 statusBadge
    const lme2Ctx: CombatContext = {
      ...ctx,
      gameMode: 'lme2',
      accountProfile: {
        ...profile,
        meta: {
          ...profile.meta,
          gameMode: 'lme2',
        },
        lmeStatsOverrides: {
          critRate: -5000,
          shieldDamage: -5000,
        },
      },
      lmeStatsOverrides: {
        critRate: -5000,
        shieldDamage: -5000,
      },
    };
    const lme2Snap = evaluateDamageSnapshot(loadout, lme2Ctx);
    const lme2Rows = buildResultStatRows(lme2Snap.finalStats, loadout, 'lme2');
    const lme2CritRow = lme2Rows.find((r) => r.key === 'critRate');
    expect(lme2CritRow?.statusBadge).toBe('无法暴击');
    expect(lme2CritRow?.statusTone).toBe('danger');
    const lme2ShieldRow = lme2Rows.find((r) => r.key === 'shieldDamage');
    expect(lme2ShieldRow?.statusBadge).toBe('已归零');
    const lme2Attr = buildStatAttributionMap(loadout, lme2Ctx, lme2Snap.finalStats);
    expect((lme2Attr.critRate ?? []).some((s) => s.key.startsWith('lme2Debuff') && s.label === '远征对战减益')).toBe(true);
  });

  it('fixes stashChaos 36★ morph naming, removes 出战 text, uses badge icons for resonance/overload, and lists collectible sets standalone', () => {
    // 5 件 SS 合计 27★ + 1 件 S 项链带背包 SS 混 9★ = 36★ → 必须展示「能量双刀」而非「切月镰刀」
    const loadout = createDefaultLoadout();
    loadout.Weapon = { ...loadout.Weapon, gearId: 'Twin Lance', e: 5, v: 5, c: 9, x: 5 };
    loadout.Necklace = { ...loadout.Necklace, gearId: 'Voidwaker Emblem', e: 0, v: 0, c: 9, x: 0, baseAf: 3, stashChaos: true };
    loadout.Gloves = { ...loadout.Gloves, gearId: 'Moonscar Bracer', e: 5, v: 4, c: 6, x: 0 };
    loadout.Armor = { ...loadout.Armor, gearId: 'Evervoid Armor', e: 5, v: 5, c: 6, x: 0 };
    loadout.Belt = { ...loadout.Belt, gearId: 'Stardust Sash', e: 5, v: 5, c: 3, x: 0 };
    loadout.Boots = { ...loadout.Boots, gearId: 'Glacial Warboots', e: 5, v: 5, c: 3, x: 0 };

    expect(calcTotalChaosStars(loadout)).toBe(36);

    const profile = createEmptyAccountProfile();
    profile.skills = {
      Drone: true,
      'Drone Mode': true,
      Lightning: true,
      'Lightning Mode': true,
      Molotov: true,
      'Molotov Mode': true,
      'Energy Cube': true,
    };
    profile.techs = createDefaultTechPresets().A;
    profile.techs['Energy Guidance System'] = {
      ...profile.techs['Energy Guidance System'],
      deployed: true,
      mode: 'Drone Mode',
      rarity: 'Eternal',
      resonance: 3000,
      overload: 6,
    };
    profile.techs['Phase Driver'] = {
      ...profile.techs['Phase Driver'],
      deployed: true,
      mode: 'Lightning Mode',
      rarity: 'Eternal',
      resonance: 3000,
      overload: 6,
    };
    // 凑齐「尝试所有可能性」与「召唤神龙」红3套装
    profile.collectibles = {
      'Atomic Mech': { stars: 10 },
      'Time Essence Bottle': { stars: 10 },
      'Dragon Tooth': { stars: 10 },
      'Hyper Neuron': { stars: 10 },
      'Timeline Cube': { stars: 10 },
      'Plasma Sword': { stars: 10 },
      'Geocore Orb': { stars: 10 },
    };

    const baseCtx = makeContext({ mainHero: 'Venato' });
    profile.xenoPets = {
      ...baseCtx.accountProfile!.xenoPets!,
      active: { petId: 'Nutjob', skills: ['xenoResChance', 'xenoResDamage', 'atkPercent', 'shieldDamage'] },
      stars: {
        ...baseCtx.accountProfile!.xenoPets!.stars,
        Nutjob: 10,
      },
    };
    const ctx: CombatContext = {
      ...baseCtx,
      gameMode: 'lme1',
      calcMode: 'damage',
      accountProfile: profile,
    };

    const snap = evaluateDamageSnapshot(loadout, ctx);
    expect(snap.totalChaosStars).toBe(36);

    const attr = buildStatAttributionMap(loadout, ctx, snap.finalStats);
    const uptimes = buildUptimeAttributionMap(loadout, ctx, snap.finalStats);
    const groups = buildDamageBreakdownGroups(loadout, ctx);

    // 1. 武器混36 在属性明细 & 伤害占比中均为「能量双刀」，不再错误降级为「切月镰刀」
    const weaponSkill = (attr.skillDamage ?? []).find((s) => s.key === 'gear_Weapon');
    expect(weaponSkill?.label).toBe('能量双刀');
    const weaponCritDmg = (attr.critDamage ?? []).find((s) => s.key === 'gear_Weapon');
    expect(weaponCritDmg?.label).toBe('能量双刀');
    expect(weaponCritDmg?.children?.some((c) => c.label === '混36')).toBe(true);
    const weaponShare = groups.flatMap((g) => g.items).find((i) => i.groupKey === 'weapon');
    expect(weaponShare?.label).toBe('能量双刀');

    // 2. 所有来源与伤害占比文案中均不含「出战」
    const collectLabels = (items: { label: string; detailText?: string; children?: any[] }[]): string[] =>
      items.flatMap((i) => [i.label, i.detailText ?? '', ...(i.children ? collectLabels(i.children) : [])]);
    for (const list of Object.values(attr)) {
      for (const txt of collectLabels(list)) {
        expect(txt).not.toContain('出战');
      }
    }
    for (const summary of Object.values(uptimes)) {
      for (const txt of collectLabels(summary.sources)) {
        expect(txt).not.toContain('出战');
      }
    }
    for (const g of groups) {
      for (const it of g.items) {
        expect(it.label).not.toContain('出战');
      }
    }

    // 3. 谐振子项统一为「谐振 XXX」并使用传奇配件红六边形；过载子项统一使用红三角
    const droneSources = Object.values(attr)
      .flat()
      .filter((s) => s.key.startsWith('tech_Energy Guidance System'));
    expect(droneSources.length).toBeGreaterThan(0);
    const allResChildren = Object.values(attr)
      .flat()
      .flatMap((s) => s.children ?? [])
      .filter((c) => c.label.startsWith('谐振'));
    expect(allResChildren.length).toBeGreaterThan(0);
    for (const c of allResChildren) {
      expect(c.icon).toBe(STAT_SOURCE_BADGE_ICONS.legendPartHex);
    }

    const allOvlNodes = Object.values(attr)
      .flat()
      .flatMap((s) => [s, ...(s.children ?? [])])
      .filter((c) => c.label.startsWith('过载') || c.label.includes('· 过载'));
    expect(allOvlNodes.length).toBeGreaterThan(0);
    for (const c of allOvlNodes) {
      expect(c.icon).toBe(STAT_SOURCE_BADGE_ICONS.overloadTriangle);
    }

    // 4. 收藏品套装单独展示一行，明确写出套装中文名
    const critDmgSets = (attr.critDamage ?? []).filter((s) => s.label.startsWith('收藏品套装 · '));
    expect(critDmgSets.some((s) => s.label === '收藏品套装 · 尝试所有可能性')).toBe(true);
    const shieldSets = (attr.shieldDamage ?? []).filter((s) => s.label.startsWith('收藏品套装 · '));
    expect(shieldSets.some((s) => s.label.startsWith('收藏品套装 · 召唤神龙'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildPlanShareTitle,
  decodeSharedPlan,
  encodeSharedPlan,
  formatSurvivorLineupCode,
  type LoadoutMap,
} from '../src/domains/damage-calc';

function makeSampleLoadout(): LoadoutMap {
  return {
    Weapon: {
      slot: 'Weapon',
      gearId: 'Twin Lance',
      e: 5,
      v: 4,
      c: 8,
      x: 6,
      baseAf: 0,
      transmuteEffect: 1,
      transmuteCondition: 2,
    },
    Armor: {
      slot: 'Armor',
      gearId: 'Armor of Quietus',
      e: 0,
      v: 0,
      c: 3,
      x: 0,
      baseAf: 3,
      stashChaos: true,
    },
    Necklace: {
      slot: 'Necklace',
      gearId: 'Voidwaker Emblem',
      e: 0,
      v: 0,
      c: 3,
      x: 0,
      baseAf: 3,
      stashChaos: true,
    },
    Belt: {
      slot: 'Belt',
      gearId: 'Twisting Belt',
      e: 0,
      v: 0,
      c: 0,
      x: 0,
      baseAf: 3,
    },
    Gloves: {
      slot: 'Gloves',
      gearId: 'Moonscar Bracer',
      e: 5,
      v: 4,
      c: 8,
      x: 5,
      baseAf: 0,
      transmuteEffect: 0,
      transmuteCondition: 1,
    },
    Boots: {
      slot: 'Boots',
      gearId: 'Glacial Warboots',
      e: 5,
      v: 4,
      c: 6,
      x: 5,
      baseAf: 0,
    },
  };
}

describe('plan-share codec', () => {
  it('round-trips gear loadout losslessly across game modes within compact URL-safe length', () => {
    const loadout = makeSampleLoadout();
    for (const gameMode of ['lme1', 'lme2', 'ee'] as const) {
      const encoded = encodeSharedPlan({
        version: 'v1',
        module: 'gear',
        gameMode,
        loadout,
      });

      expect(encoded.startsWith('v1.g.')).toBe(true);
      expect(encoded.length).toBeLessThan(120);
      expect(/^[A-Za-z0-9._~-]+$/.test(encoded)).toBe(true);

      const decoded = decodeSharedPlan(encoded);
      expect(decoded).not.toBeNull();
      expect(decoded?.module).toBe('gear');
      expect(decoded?.gameMode).toBe(gameMode);
      if (decoded?.module === 'gear') {
        expect(decoded.loadout).toEqual(loadout);
      }
    }
  });

  it('rejects malformed, wrong-version, or mismatched-slot payloads safely', () => {
    expect(decodeSharedPlan('')).toBeNull();
    expect(decodeSharedPlan(null)).toBeNull();
    expect(decodeSharedPlan('v2.g.0.0~1~2~3~4~5')).toBeNull();
    expect(decodeSharedPlan('v1.x.0.0~1~2~3~4~5')).toBeNull();
    expect(decodeSharedPlan('v1.g.9.0~1~2~3~4~5')).toBeNull();
    expect(decodeSharedPlan('v1.g.0.0~1~2')).toBeNull();
    // 槽位装备错配（Boots 位填 Twin Lance）
    expect(decodeSharedPlan('v1.g.0.0~3~7~1~5~0')).toBeNull();
    // 非法字符
    expect(decodeSharedPlan('v1.g.0.0~3~7~1~5~9abc')).toBeNull();
  });

  it('clamps out-of-range star levels safely during decode', () => {
    const decoded = decodeSharedPlan('v1.g.0.0-99-99-99-99-99~3~7~1~5~9');
    expect(decoded).not.toBeNull();
    expect(decoded?.module).toBe('gear');
    if (decoded?.module === 'gear') {
      expect(decoded.loadout.Weapon).toEqual({
        slot: 'Weapon',
        gearId: 'Twin Lance',
        e: 5,
        v: 5,
        c: 10,
        x: 13,
        baseAf: 3,
      });
    }
  });

  it('builds dynamic jargon share titles within length limit across all modules', () => {
    // 装备：混18 120核 32神炼
    expect(
      buildPlanShareTitle({
        module: 'gear',
        gameMode: 'lme1',
        chaosStars: 18,
        cores: 120,
        transmuteCores: 32,
        deltaMedals: 12,
      }),
    ).toBe('混18 120核 32神炼，远征多12个牌子');

    expect(
      buildPlanShareTitle({
        module: 'gear',
        gameMode: 'ee',
        chaosStars: 18,
        cores: 120,
        transmuteCores: 32,
        gainPercent: 8.5,
      }),
    ).toBe('混18 120核，换这套高了8.5%');

    expect(
      buildPlanShareTitle(
        {
          module: 'gear',
          gameMode: 'lme1',
          chaosStars: 18,
          cores: 120,
          transmuteCores: 32,
          deltaMedals: 0,
          gainPercent: 0,
        },
        () => 0,
      ),
    ).toBe('混18 120核 32神炼，试试这样搭');

    expect(
      buildPlanShareTitle(
        {
          module: 'gear',
          gameMode: 'lme1',
          chaosStars: 18,
          cores: 120,
          transmuteCores: 32,
          deltaMedals: 0,
          gainPercent: 0,
        },
        () => 0.99,
      ),
    ).toBe('120核混18怎么配？看这套');

    // 配件：无彩不写彩
    expect(
      buildPlanShareTitle(
        {
          module: 'tech',
          gameMode: 'ee',
          chipsUsed: 38,
          eternalCount: 0,
          legendCount: 4,
          gainPercent: 6.2,
        },
        () => 0,
      ),
    ).toBe('38芯4红，回响高了6.2%');

    expect(
      buildPlanShareTitle(
        {
          module: 'tech',
          gameMode: 'ee',
          chipsUsed: 38,
          eternalCount: 2,
          legendCount: 4,
          gainPercent: 0,
        },
        () => 0,
      ),
    ).toBe('38芯2彩4红，试试这样搭');

    expect(
      buildPlanShareTitle(
        {
          module: 'tech',
          gameMode: 'lme1',
          chipsUsed: 38,
          eternalCount: 2,
          legendCount: 4,
          deltaMedals: 15,
        },
        () => 0,
      ),
    ).toBe('38芯2彩4红，这样拉谐振多了15牌子');

    // 特工：主战 + 协同按觉醒高低降序（714 -> 741）
    expect(formatSurvivorLineupCode(13, 7, 10)).toBe('741');
    expect(formatSurvivorLineupCode(14, 6, 4)).toBe('800');
    expect(
      buildPlanShareTitle(
        {
          module: 'survivor',
          gameMode: 'ee',
          lineupCode: '741',
          mainHeroName: '塔洛西娅',
          gainPercent: 0,
        },
        () => 0,
      ),
    ).toBe('741 塔洛西娅，试试这样搭');

    expect(
      buildPlanShareTitle(
        {
          module: 'survivor',
          gameMode: 'ee',
          lineupCode: '741',
          mainHeroName: '塔洛西娅',
          gainPercent: 5.8,
        },
        () => 0,
      ),
    ).toBe('741 塔洛西娅，伤害高了5.8%');

    expect(
      buildPlanShareTitle(
        {
          module: 'survivor',
          gameMode: 'lme1',
          lineupCode: '800',
          mainHeroName: '塔洛西娅',
          deltaMedals: 9,
        },
        () => 0,
      ),
    ).toBe('800 塔洛西娅，多打了9个牌子');
  });

  it('round-trips tech plan losslessly and builds titles within length limit', () => {
    const payload = {
      version: 'v1' as const,
      module: 'tech' as const,
      gameMode: 'lme1' as const,
      chipsUsed: 38,
      extraLegendsUsed: 2,
      passives: { exoBracer: true, ammoThruster: false },
      parts: [
        {
          techId: 'Energy Guidance System' as const,
          mode: 'Drone Mode' as const,
          rarity: 'Eternal' as const,
          slots: ['Eternal', 'Legend4', 'Legend'] as [
            'Eternal',
            'Legend4',
            'Legend',
          ],
          multChips: 12,
          mult: 2.4,
          resonance: 2160,
          overload: 3,
        },
        {
          techId: 'Antimatter Maintainer' as const,
          mode: 'Drill Shot Mode' as const,
          rarity: 'Legend' as const,
          slots: ['Legend', 'Epic3', 'None'] as ['Legend', 'Epic3', 'None'],
          multChips: 0,
          mult: 1.0,
          resonance: 900,
          overload: 0,
        },
      ],
    };

    const encoded = encodeSharedPlan(payload);
    expect(encoded.startsWith('v1.t.')).toBe(true);
    expect(encoded.length).toBeLessThan(256);
    expect(/^[A-Za-z0-9._~-]+$/.test(encoded)).toBe(true);

    const decoded = decodeSharedPlan(encoded);
    expect(decoded).toEqual(payload);
    expect(decodeSharedPlan('v1.t.bad')).toBeNull();
    expect(decodeSharedPlan('v1.t.0.0-11-0.0.0-0')).toBeNull(); // tech/mode 错配

    for (const r of [0, 0.5, 0.99]) {
      const t1 = buildPlanShareTitle(
        { module: 'tech', gameMode: 'lme1', chipsUsed: 38, extraLegendsUsed: 2, gainPercent: 12.3 },
        () => r,
      );
      const t2 = buildPlanShareTitle(
        { module: 'tech', gameMode: 'ee', chipsUsed: 38, gainPercent: 0 },
        () => r,
      );
      expect(t1.length).toBeLessThanOrEqual(24);
      expect(t2.length).toBeLessThanOrEqual(24);
    }
  });

  it('round-trips survivor plan losslessly and builds titles within length limit', () => {
    const payload = {
      version: 'v1' as const,
      module: 'survivor' as const,
      gameMode: 'ee' as const,
      mainId: 'Taloxa' as const,
      leftSynergyId: 'Elaine' as const,
      rightSynergyId: 'Master Yang' as const,
      teamworkIds: ['Raphael', 'Loki', 'Nezha'] as ('Raphael' | 'Loki' | 'Nezha')[],
      synergyEnabled: true,
      synergyLevel: 80,
      matrixCores: 1200,
      matrixLevel: 12,
      awakeningCoresUsed: 24,
      stars: {
        Taloxa: 14,
        Elaine: 12,
        'Master Yang': 10,
        Raphael: 7,
        Loki: 7,
        Nezha: 7,
      } as Record<string, number>,
    };

    const encoded = encodeSharedPlan(payload as any);
    expect(encoded.startsWith('v1.s.')).toBe(true);
    expect(encoded.length).toBeLessThan(256);
    expect(/^[A-Za-z0-9._~-]+$/.test(encoded)).toBe(true);

    const decoded = decodeSharedPlan(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.module).toBe('survivor');
    if (decoded?.module === 'survivor') {
      expect(decoded.mainId).toBe('Taloxa');
      expect(decoded.leftSynergyId).toBe('Elaine');
      expect(decoded.rightSynergyId).toBe('Master Yang');
      expect(decoded.teamworkIds).toEqual(['Raphael', 'Loki', 'Nezha']);
      expect(decoded.synergyEnabled).toBe(true);
      expect(decoded.synergyLevel).toBe(80);
      expect(decoded.matrixCores).toBe(1200);
      expect(decoded.matrixLevel).toBe(12);
      expect(decoded.awakeningCoresUsed).toBe(24);
      expect(decoded.stars.Taloxa).toBe(14);
      expect(decoded.stars.Venato).toBe(0);
    }
    expect(decodeSharedPlan('v1.s.bad')).toBeNull();

    for (const r of [0, 0.5, 0.99]) {
      const s1 = buildPlanShareTitle(
        { module: 'survivor', gameMode: 'lme1', awakeningCores: 24, gainPercent: 8.5 },
        () => r,
      );
      const s2 = buildPlanShareTitle(
        { module: 'survivor', gameMode: 'ee', awakeningCores: 24, gainPercent: 0 },
        () => r,
      );
      expect(s1.length).toBeLessThanOrEqual(24);
      expect(s2.length).toBeLessThanOrEqual(24);
    }
  });

  it('formats collectible share titles for medals, damage gain, and fallback', () => {
    expect(
      buildPlanShareTitle({
        module: 'collectible',
        gameMode: 'lme1',
        deltaMedals: 3,
        gainPercent: 4.2,
      }),
    ).toBe('收藏品这样用，远征多3个牌子');

    expect(
      buildPlanShareTitle({
        module: 'collectible',
        gameMode: 'ee',
        gainPercent: 2.6,
      }),
    ).toBe('收藏品这样搭配，伤害高了2.6%');

    expect(
      buildPlanShareTitle({
        module: 'collectible',
        gameMode: 'lme1',
        deltaMedals: 0,
        gainPercent: 0,
      }),
    ).toBe('自定义收藏品怎么升，试试这套搭配');
  });
});

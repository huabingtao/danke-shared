import { describe, expect, it } from 'vitest';
import {
  buildCombatContextWithTechs,
  buildStatAttributionMap,
  clanLevelAtkHeroPercent,
  createEmptyGuildConfig,
  createFullGuildConfig,
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  parseSioConfigString,
  recognizeGuildTurfScreenshot,
  sanitizeGuildConfig,
  sumTurfStats,
} from '../src/domains/damage-calc';

describe('guild-database & damage-calc guild integration', () => {
  it('computes clanLevelAtkHeroPercent 1:1 with guildLevel.csv', () => {
    expect(clanLevelAtkHeroPercent(0)).toBe(0);
    expect(clanLevelAtkHeroPercent(1)).toBe(0);
    expect(clanLevelAtkHeroPercent(2)).toBe(4);
    expect(clanLevelAtkHeroPercent(3)).toBe(4);
    expect(clanLevelAtkHeroPercent(17)).toBe(18);
    expect(clanLevelAtkHeroPercent(18)).toBe(20);
  });

  it('createFullGuildConfig defaults to Lv18 and max turf totals', () => {
    const full = createFullGuildConfig();
    expect(full.clanLevel).toBe(18);
    expect(sumTurfStats(full.turf)).toEqual({
      atkEquipPercent: 39,
      atkHeroPercent: 32,
      lme1Damage: 250,
      lme2Damage: 250,
    });
  });

  it('sanitizeGuildConfig defaults missing to full and snaps invalid tier values', () => {
    expect(sanitizeGuildConfig(undefined)).toEqual(createFullGuildConfig());
    const sanitized = sanitizeGuildConfig({
      clanLevel: 99,
      turf: {
        atkEquipPercent: [7, 16, 999],
        atkHeroPercent: [2],
        lme1Damage: [10, 25],
      },
    });
    expect(sanitized.clanLevel).toBe(18);
    expect(sanitized.turf.atkEquipPercent).toEqual([6, 16]);
    expect(sanitized.turf.atkHeroPercent).toEqual([2, 24]);
    expect(sanitized.turf.lme1Damage).toEqual([10, 20, 90, 90]);
  });

  it('normal mode applies full guild, turf, evoTree and scales lme1 by 3.5x only in lme1', () => {
    const base = createInitialDamageCalcState();

    const fullLme1Ctx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme1', calcMode: 'damage' },
      guild: createFullGuildConfig(),
    });
    const emptyLme1Ctx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme1', calcMode: 'damage' },
      guild: createEmptyGuildConfig(),
    });

    const fullLme1Snap = evaluateDamageSnapshot(base.loadout, fullLme1Ctx);
    const emptyLme1Snap = evaluateDamageSnapshot(base.loadout, emptyLme1Ctx);

    expect(fullLme1Snap.finalStats.lme1Damage).toBe(250);
    expect(emptyLme1Snap.finalStats.lme1Damage ?? 0).toBe(0);
    expect(fullLme1Snap.damage).toBeGreaterThan(emptyLme1Snap.damage * 3.5);

    // 仅改变 lme1Damage，在 lme1 下精确 ×3.5，在 lme2/ee 下完全不变
    const onlyLme1ZeroCtx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme1', calcMode: 'damage' },
      guild: {
        ...createFullGuildConfig(),
        turf: {
          ...createFullGuildConfig().turf,
          lme1Damage: [0, 0, 0, 0],
        },
      },
    });
    const onlyLme1ZeroSnap = evaluateDamageSnapshot(base.loadout, onlyLme1ZeroCtx);
    expect(fullLme1Snap.damage / onlyLme1ZeroSnap.damage).toBeCloseTo(3.5, 6);

    const fullLme2Ctx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme2', calcMode: 'damage' },
      guild: createFullGuildConfig(),
    });
    const noLme2Ctx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme2', calcMode: 'damage' },
      guild: {
        ...createFullGuildConfig(),
        turf: {
          ...createFullGuildConfig().turf,
          lme2Damage: [0, 0, 0, 0],
        },
      },
    });
    expect(
      evaluateDamageSnapshot(base.loadout, fullLme2Ctx).damage /
        evaluateDamageSnapshot(base.loadout, noLme2Ctx).damage,
    ).toBeCloseTo(3.5, 6);

    const noLme1Lme2Ctx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme2', calcMode: 'damage' },
      guild: {
        ...createFullGuildConfig(),
        turf: {
          ...createFullGuildConfig().turf,
          lme1Damage: [0, 0, 0, 0],
        },
      },
    });
    expect(evaluateDamageSnapshot(base.loadout, fullLme2Ctx).damage).toBeCloseTo(
      evaluateDamageSnapshot(base.loadout, noLme1Lme2Ctx).damage,
      6,
    );
  });

  it('simple mode avoids double-counting atk/crit/skillDamage while keeping lme1Damage', () => {
    const base = createInitialDamageCalcState();
    const simplePanel = {
      baseAtk: 500000,
      atkPercent: 400,
      finalAtk: 50000,
      critRate: 120,
      critDamage: 600,
      skillDamage: 300,
      anchorLoadout: base.loadout,
      hasPage1: true,
      hasPage2: false,
    };

    const fullSimpleCtx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme1', calcMode: 'damage' },
      guild: createFullGuildConfig(),
      inputMode: 'simple',
      simplePanel,
    });
    const noAtkGuildSimpleCtx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme1', calcMode: 'damage' },
      guild: {
        clanLevel: 0,
        turf: {
          atkEquipPercent: [0, 0],
          atkHeroPercent: [0, 0],
          lme1Damage: [20, 50, 90, 90],
          lme2Damage: [20, 50, 90, 90],
        },
      },
      inputMode: 'simple',
      simplePanel,
    });

    const s1 = evaluateDamageSnapshot(base.loadout, fullSimpleCtx);
    const s2 = evaluateDamageSnapshot(base.loadout, noAtkGuildSimpleCtx);
    expect(s1.attack).toBeCloseTo(s2.attack, 6);
    expect(s1.damage).toBeCloseTo(s2.damage, 6);
    expect(s1.finalStats.lme1Damage).toBe(250);
  });

  it('traces evoTree, turf, and clanLevel in stat attribution', () => {
    const base = createInitialDamageCalcState();
    const ctx = buildCombatContextWithTechs({
      ...base,
      context: { ...base.context, gameMode: 'lme1', calcMode: 'damage' },
      guild: createFullGuildConfig(),
    });
    const attrMap = buildStatAttributionMap(base.loadout, ctx);

    const equipAtkItems = attrMap.atkEquipPercent;
    expect(equipAtkItems).toBeDefined();
    const equipLabels = equipAtkItems!.map((s) => s.label);
    expect(equipLabels).toContain('领地·装备攻击 I');
    expect(equipLabels).toContain('领地·装备攻击 II');
    expect(equipLabels).toContain('进化树·钟表匠');

    const critItems = attrMap.critRate;
    expect(critItems!.some((s) => s.label === '进化树·弱点识破')).toBe(true);

    const skillItems = attrMap.skillDamage;
    expect(skillItems!.some((s) => s.label === '进化树·材料革命')).toBe(true);
  });

  it('imports turf and clanLevel from SIO config and preserves guild when omitted', () => {
    const base = createInitialDamageCalcState();
    const withGuildPayload = JSON.stringify({
      meta: { atkBase: 100000, atkFinal: 10000, clanLevel: 12 },
      turf: {
        atkEquipPercent: [9, 16],
        atkHeroPercent: [4, 12],
        lme1Damage: [15, 30, 60, 75],
        lme2Damage: [20, 50, 90, 90],
      },
      items: {},
      techs: {},
      heroes: {},
      collectibles: {},
      customSets: {},
    });

    const parsed = parseSioConfigString(withGuildPayload, base);
    expect(parsed.nextState.guild).toEqual({
      clanLevel: 12,
      turf: {
        atkEquipPercent: [9, 16],
        atkHeroPercent: [4, 12],
        lme1Damage: [15, 30, 60, 75],
        lme2Damage: [20, 50, 90, 90],
      },
    });
    expect(parsed.summary.skippedSections).toEqual([]);

    const customBase = {
      ...base,
      guild: {
        clanLevel: 10,
        turf: {
          atkEquipPercent: [6, 8],
          atkHeroPercent: [4, 8],
          lme1Damage: [10, 20, 30, 45],
          lme2Damage: [10, 20, 30, 45],
        },
      },
    };
    const withoutGuildPayload = JSON.stringify({
      meta: { atkBase: 100000, atkFinal: 10000 },
      items: {},
      techs: {},
      heroes: {},
      collectibles: {},
      customSets: {},
    });
    const parsedNoGuild = parseSioConfigString(withoutGuildPayload, customBase);
    expect(parsedNoGuild.nextState.guild).toEqual(customBase.guild);
  });

  it('recognizes guild turf hex board screenshot and rejects invalid images', () => {
    const empty = new Uint8ClampedArray(300 * 500 * 4);
    expect(recognizeGuildTurfScreenshot({ width: 300, height: 500, data: empty }).ok).toBe(false);

    const w = 400;
    const h = 800;
    const data = new Uint8ClampedArray(w * h * 4);
    const fillRect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
      for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
          const i = (y * w + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
    };

    // Draw outer gold hex frame centered at (200, 440) with width 380 (scale = 2.0)
    fillRect(10, 420, 390, 460, 220, 145, 30);
    // Paint the 8 SIO slots with expected tier colors:
    // atkEquipPercent[0]=Lv5(15%), atkEquipPercent[1]=Lv6(24%),
    // atkHeroPercent[0]=Lv4(8%), atkHeroPercent[1]=Lv6(24%),
    // lme1Damage=[Lv4(20%), Lv5(50%), Lv6(90%), Lv6(90%)]
    const slotPaints: [number, number, number, number, number][] = [
      [147.4, 72.2, 0xe5, 0x71, 0x00],
      [52.6, 152.7, 0xa8, 0x0f, 0x28],
      [76.3, 112.2, 0x84, 0x05, 0xc5],
      [99.8, 18.4, 0xa8, 0x0f, 0x28],
      [123.7, 85.7, 0x84, 0x05, 0xc5],
      [52.6, 125.7, 0xe5, 0x71, 0x00],
      [171.1, 58.6, 0xa8, 0x0f, 0x28],
      [171.2, 139.2, 0xa8, 0x0f, 0x28],
      [76.3, 85.7, 0x84, 0x05, 0xc5],
      [147.4, 125.7, 0xe5, 0x71, 0x00],
      [28.9, 58.6, 0xa8, 0x0f, 0x28],
      [28.8, 139.2, 0xa8, 0x0f, 0x28],
    ];
    for (const [sx, sy, r, g, b] of slotPaints) {
      const px = Math.round(200 + (sx - 100) * 2);
      const py = Math.round(440 + (sy - 100) * 2);
      fillRect(px - 18, py - 18, px + 18, py + 18, r, g, b);
    }

    const res = recognizeGuildTurfScreenshot({ width: w, height: h, data });
    expect(res.ok).toBe(true);
    expect(res.recognizedCount).toBe(12);
    expect(res.turf).toEqual({
      atkEquipPercent: [15, 24],
      atkHeroPercent: [8, 24],
      lme1Damage: [20, 50, 90, 90],
      lme2Damage: [20, 50, 90, 90],
    });
  });
});

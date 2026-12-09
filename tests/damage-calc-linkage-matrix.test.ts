import { describe, expect, it } from 'vitest';
import {
  buildCombatContextWithTechs,
  buildResultStatRows,
  computeAttackBreakdown,
  createEmptyMountsState,
  createInitialDamageCalcState,
  deriveExternalAttackResiduals,
  evaluateDamageSnapshot,
  replaceMountBoardSnapshot,
  type ExternalSubsystemContributor,
} from '../src/domains/damage-calc';

describe('Full Subsystem Linkage Matrix (7 Subsystems + Future Extensibility)', () => {
  it('1. 统一攻击拆解 computeAttackBreakdown 与 deriveExternalAttackResiduals 互为精确逆运算', () => {
    const baseState = createInitialDamageCalcState();
    const snap = evaluateDamageSnapshot(baseState.loadout, buildCombatContextWithTechs(baseState));

    const targetPanelBase = Math.round(snap.baseAtk) + 50000;
    const targetPanelFinal = Math.round(snap.finalAtk) + 25000;
    const residuals = deriveExternalAttackResiduals(
      targetPanelBase,
      targetPanelFinal,
      snap.finalStats,
    );

    const updatedState = {
      ...baseState,
      context: {
        ...baseState.context,
        atkBase: residuals.atkBase,
        atkFinal: residuals.atkFinal,
      },
    };
    const nextSnap = evaluateDamageSnapshot(
      updatedState.loadout,
      buildCombatContextWithTechs(updatedState),
    );
    expect(Math.round(nextSnap.baseAtk)).toBe(targetPanelBase);
    expect(Math.round(nextSnap.finalAtk)).toBe(targetPanelFinal);

    const direct = computeAttackBreakdown({
      externalBaseAtk: updatedState.context.atkBase,
      externalFinalAtk: updatedState.context.atkFinal,
      stats: nextSnap.finalStats,
    });
    expect(direct.totalAtk).toBe(nextSnap.attack);
  });

  it('2. 特工星级联动：海绵宝宝 1★→5★ 与 S 特工 4★→5★ 同步变动基础攻击、总攻击与伤害', () => {
    const base = createInitialDamageCalcState();

    // 海绵宝宝 1★ -> 5★ (+4% atkHeroPercent)
    const sb1 = {
      ...base,
      survivors: { ...base.survivors, stars: { ...base.survivors.stars, Spongebob: 1 } },
    };
    const sb5 = {
      ...base,
      survivors: { ...base.survivors, stars: { ...base.survivors.stars, Spongebob: 5 } },
    };
    const snapSb1 = evaluateDamageSnapshot(sb1.loadout, buildCombatContextWithTechs(sb1));
    const snapSb5 = evaluateDamageSnapshot(sb5.loadout, buildCombatContextWithTechs(sb5));
    expect((snapSb5.finalStats.atkHeroPercent ?? 0) - (snapSb1.finalStats.atkHeroPercent ?? 0)).toBe(4);
    expect(snapSb5.baseAtk).toBeGreaterThan(snapSb1.baseAtk);
    expect(snapSb5.attack).toBeGreaterThan(snapSb1.attack);
    expect(snapSb5.damage).toBeGreaterThan(snapSb1.damage);

    // S 特工伊狑 4★ -> 5★ (+8% atkHeroPercent)
    const el4 = {
      ...base,
      survivors: { ...base.survivors, stars: { ...base.survivors.stars, Elaine: 4 } },
    };
    const el5 = {
      ...base,
      survivors: { ...base.survivors, stars: { ...base.survivors.stars, Elaine: 5 } },
    };
    const snapEl4 = evaluateDamageSnapshot(el4.loadout, buildCombatContextWithTechs(el4));
    const snapEl5 = evaluateDamageSnapshot(el5.loadout, buildCombatContextWithTechs(el5));
    expect((snapEl5.finalStats.atkHeroPercent ?? 0) - (snapEl4.finalStats.atkHeroPercent ?? 0)).toBe(8);
    expect(snapEl5.baseAtk).toBeGreaterThan(snapEl4.baseAtk);
    expect(snapEl5.attack).toBeGreaterThan(snapEl4.attack);
  });

  it('3. 同调联动：修改同调等级与协同特工同时联动攻击力、暴伤、冰缓/中毒/虚弱/裂伤等词条与伤害', () => {
    const base = createInitialDamageCalcState();
    const lv0 = {
      ...base,
      survivors: { ...base.survivors, harmonyEnabled: true, harmonyLevel: 0 },
    };
    const lv63 = {
      ...base,
      survivors: { ...base.survivors, harmonyEnabled: true, harmonyLevel: 63 },
    };
    const snap0 = evaluateDamageSnapshot(lv0.loadout, buildCombatContextWithTechs(lv0));
    const snap63 = evaluateDamageSnapshot(lv63.loadout, buildCombatContextWithTechs(lv63));

    // 同调 lv 0 -> 63: atkHero +25200，同时暴伤、技伤、虚弱、中毒、冰缓均上涨
    expect((snap63.finalStats.atkHero ?? 0) - (snap0.finalStats.atkHero ?? 0)).toBe(63 * 400);
    expect(snap63.baseAtk).toBeGreaterThan(snap0.baseAtk);
    expect(snap63.attack).toBeGreaterThan(snap0.attack);
    expect(snap63.finalStats.critDamage ?? 0).toBeGreaterThan(snap0.finalStats.critDamage ?? 0);
    expect(snap63.finalStats.skillDamage ?? 0).toBeGreaterThan(snap0.finalStats.skillDamage ?? 0);
    expect(snap63.finalStats.chilled ?? 0).toBeGreaterThan(snap0.finalStats.chilled ?? 0);
    expect(snap63.finalStats.poisoned ?? 0).toBeGreaterThan(snap0.finalStats.poisoned ?? 0);
    expect(snap63.finalStats.weakened ?? 0).toBeGreaterThan(snap0.finalStats.weakened ?? 0);
    expect(snap63.damage).toBeGreaterThan(snap0.damage);
  });

  it('4. 收藏品联动：限定 6★ 联动最终攻击、套装 25★ 联动攻击加成%、单品 8★ 联动暴伤与伤害', () => {
    const base = createInitialDamageCalcState();
    const s0 = evaluateDamageSnapshot(base.loadout, buildCombatContextWithTechs(base));

    // 限定收藏品 6★ (+500 atkFinal) + 摹仿秀 25★ (+6% atkPercent, +30% critDamage, +20% skillDamage)
    const withCols = {
      ...base,
      collectibles: {
        ...base.collectibles,
        stars: {
          ...base.collectibles.stars,
          'Mystery Star': 6,
          'Nano-Mimetic Mask': 7,
          'Clone Mirror': 6,
          'Cosmic Compass': 6,
          'Infinity Score': 6,
        },
      },
    };
    const s1 = evaluateDamageSnapshot(withCols.loadout, buildCombatContextWithTechs(withCols));
    expect((s1.finalStats.atkFinal ?? 0) - (s0.finalStats.atkFinal ?? 0)).toBe(500);
    expect(s1.finalAtk).toBeGreaterThan(s0.finalAtk);
    expect((s1.finalStats.atkPercent ?? 0) - (s0.finalStats.atkPercent ?? 0)).toBe(6);
    expect(s1.attack).toBeGreaterThan(s0.attack);
    expect(s1.damage).toBeGreaterThan(s0.damage);
  });

  it('5. 装备与科技配件联动：升级装备破坏神铸联动最终攻击与总攻击；升级科技品质联动伤害', () => {
    const base = createInitialDamageCalcState();
    const s0 = evaluateDamageSnapshot(base.loadout, buildCombatContextWithTechs(base));

    // SS 武器破坏神铸 0 -> 5 (+12000 atkFinal, +10% atkPercent)
    const geared = {
      ...base,
      loadout: {
        ...base.loadout,
        Weapon: { ...base.loadout.Weapon, v: 5 },
      },
    };
    const sGear = evaluateDamageSnapshot(geared.loadout, buildCombatContextWithTechs(geared));
    expect(sGear.finalAtk).toBeGreaterThan(s0.finalAtk);
    expect(sGear.attack).toBeGreaterThan(s0.attack);
    expect(sGear.damage).toBeGreaterThan(s0.damage);

    // 科技配件（双生无人机 / Energy Guidance System）共鸣+过载提升 -> resonanceMultiplier 与 damage 同步提升
    const curTechs = base.techPresets[base.techPreset];
    const baseDamageState = {
      ...base,
      context: { ...base.context, calcMode: 'damage' as const },
    };
    const s0Dmg = evaluateDamageSnapshot(
      baseDamageState.loadout,
      buildCombatContextWithTechs(baseDamageState),
    );
    const boostedTechs = {
      ...curTechs,
      'Energy Guidance System': {
        ...curTechs['Energy Guidance System'],
        rarity: 'Eternal' as const,
        deployed: true,
        resonance: 4500,
        overload: 2,
      },
    };
    const teched = {
      ...baseDamageState,
      techPresets: { ...base.techPresets, [base.techPreset]: boostedTechs },
    };
    const sTech = evaluateDamageSnapshot(teched.loadout, buildCombatContextWithTechs(teched));
    expect(sTech.damage).toBeGreaterThan(s0Dmg.damage);
  });

  it('6. 异世宠物联动：未选出战宠时全员 10★ 光环仍生效；配置技能 atkPercent 联动总攻击与同步率', () => {
    const base = createInitialDamageCalcState();
    const noActive0 = evaluateDamageSnapshot(base.loadout, buildCombatContextWithTechs(base));

    // 未选出战宠，将一只异宠升至 10★，全员 10★ 光环应立刻生效
    const noActive10 = {
      ...base,
      pets: {
        ...base.pets,
        active: { ...base.pets.active, petId: null },
        stars: { ...base.pets.stars, Capy: 10 },
      },
    };
    const snapNoActive10 = evaluateDamageSnapshot(
      noActive10.loadout,
      buildCombatContextWithTechs(noActive10),
    );
    expect(snapNoActive10.damage).toBeGreaterThan(noActive0.damage);

    // 选出战宠并携带 atkPercent 技能 -> 攻击加成、总攻击、同步率、伤害全部上涨
    const withActive = {
      ...noActive10,
      pets: {
        ...noActive10.pets,
        active: {
          petId: 'Capy' as const,
          skills: ['atkPercent', null, null, null] as ['atkPercent', null, null, null],
        },
      },
    };
    const snapActive = evaluateDamageSnapshot(
      withActive.loadout,
      buildCombatContextWithTechs(withActive),
    );
    expect(snapActive.finalStats.atkPercent ?? 0).toBeGreaterThan(noActive0.finalStats.atkPercent ?? 0);
    expect(snapActive.attack).toBeGreaterThan(noActive0.attack);
    expect(snapActive.finalStats.xenoSyncRate ?? 0).toBeGreaterThan(0);
    expect(snapActive.damage).toBeGreaterThan(snapNoActive10.damage);
  });

  it('7. 载具联动：通过 replaceMountBoardSnapshot 接入实盘棋盘后，零件固定攻击实时联动最终攻击与总攻击', () => {
    const base = createInitialDamageCalcState();
    const s0 = evaluateDamageSnapshot(base.loadout, buildCombatContextWithTechs(base));

    const mounts1 = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 2,
      setActive: true,
      placements: [
        {
          id: 'p1',
          mountId: 'Doomsteed',
          shape: 'I',
          quality: 'red',
          stat: 'critDamage',
          rotation: 0,
          row: 0,
          col: 0,
        },
      ],
    });
    const withMount = { ...base, mounts: { ...mounts1, referenceFixedAtk: 0 } };
    const sMount = evaluateDamageSnapshot(withMount.loadout, buildCombatContextWithTechs(withMount));

    // red 零件固定攻击 +1500
    expect((sMount.finalStats.atkFinal ?? 0) - (s0.finalStats.atkFinal ?? 0)).toBe(1500);
    expect(sMount.finalAtk - s0.finalAtk).toBe(1500);
    expect(sMount.attack).toBeGreaterThan(s0.attack);
    expect(sMount.damage).toBeGreaterThan(s0.damage);

    // 属性明细应包含基础攻击、最终攻击等关键条目
    const rows = buildResultStatRows(sMount.finalStats, withMount.loadout);
    expect(rows.some((r) => r.key === 'atkPercent')).toBe(true);
  });

  it('8. 未来新分类扩展协议：注册 ExternalSubsystemContributor 后零引擎改动自动联动攻击与伤害', () => {
    const base = createInitialDamageCalcState();
    const baseCtx = buildCombatContextWithTechs(base);
    const s0 = evaluateDamageSnapshot(base.loadout, baseCtx);

    const futureContributor: ExternalSubsystemContributor = () => ({
      id: 'future-clan-tech',
      labelZh: '未来新分类',
      stats: {
        atkHero: 5000,
        atkFinal: 8000,
        atkPercent: 12,
        critDamage: 30,
      },
    });

    const sExt = evaluateDamageSnapshot(base.loadout, {
      ...baseCtx,
      extraContributors: [futureContributor],
    });

    expect((sExt.finalStats.atkHero ?? 0) - (s0.finalStats.atkHero ?? 0)).toBe(5000);
    expect((sExt.finalStats.atkFinal ?? 0) - (s0.finalStats.atkFinal ?? 0)).toBe(8000);
    expect((sExt.finalStats.atkPercent ?? 0) - (s0.finalStats.atkPercent ?? 0)).toBe(12);
    expect(sExt.baseAtk).toBeGreaterThan(s0.baseAtk);
    expect(sExt.finalAtk).toBe(s0.finalAtk + 8000);
    expect(sExt.attack).toBeGreaterThan(s0.attack);
    expect(sExt.damage).toBeGreaterThan(s0.damage);
  });
});

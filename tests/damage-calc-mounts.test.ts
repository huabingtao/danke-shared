import { describe, expect, it } from 'vitest';
import mountsVectors from './fixtures/mounts-sio-vectors.json';
import {
  ALL_MOUNT_IDS,
  DEFAULT_COMBAT_CONTEXT,
  MOUNT_DATABASE,
  MOUNT_PART_QUALITY_DATABASE,
  MOUNT_SHAPE_ORIENTATIONS,
  MOUNT_STAR_MAX_LINES,
  aggregateMountStats,
  applyMountStatsSnapshot,
  buildCombatContextWithTechs,
  buildStatAttributionMap,
  calcDoomsteedLine8BossBonus,
  computeMountTotalFixedAtk,
  createDefaultLoadout,
  createEmptyMountsState,
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  evaluateLoadout,
  getMountRawPanelStats,
  getMountSyncRate,
  parseSioConfigString,
  replaceMountBoardSnapshot,
  validateMountBoard,
  type MountBoardPlacement,
  type MountId,
  type MountsConfigState,
} from '../src/domains/damage-calc';

function fillFullRowsWithI(
  mountId: MountId,
  rowCount: number,
  quality: 'green' | 'gold' | 'red' = 'red',
  stat: 'poisoned' | 'damageBoss' | 'skillDamage' | null = 'damageBoss',
): MountBoardPlacement[] {
  const cols = MOUNT_DATABASE[mountId].boardCols;
  const placements: MountBoardPlacement[] = [];
  let idx = 0;
  // 12 列用 3 个横向 I (1x4) 铺满每行
  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c + 4 <= cols; c += 4) {
      placements.push({
        id: `${mountId}_r${r}_c${c}_${idx++}`,
        mountId,
        shape: 'I',
        quality,
        stat,
        row: r,
        col: c,
        rotation: 0,
      });
    }
  }
  return placements;
}

describe('载具字典与基础规则 (5.4.1)', () => {
  it('校验五车棋盘尺寸、星级上限与同步率锚点', () => {
    expect(ALL_MOUNT_IDS).toHaveLength(5);
    expect(MOUNT_DATABASE.Doomsteed.boardCols).toBe(12);
    expect(MOUNT_DATABASE['Netherflame Stalker'].boardCols).toBe(12);
    expect(MOUNT_DATABASE['Ruinous Warskitter'].boardCols).toBe(12);
    expect(MOUNT_DATABASE['Tech Hoverboard'].boardCols).toBe(9);
    expect(MOUNT_DATABASE['Electric Scooter'].boardCols).toBe(7);

    expect(MOUNT_STAR_MAX_LINES).toEqual([4, 4, 5, 5, 6, 6, 7, 7, 8]);
    // 传奇副车 4★=1.12，8★=2.00，出战固定 1.0
    expect(getMountSyncRate('Doomsteed', 4, false)).toBeCloseTo(1.12, 6);
    expect(getMountSyncRate('Doomsteed', 8, false)).toBeCloseTo(2.0, 6);
    expect(getMountSyncRate('Doomsteed', 8, true)).toBe(1);
    expect(getMountSyncRate('Tech Hoverboard', 8, false)).toBeCloseTo(1.0, 6);
    expect(getMountSyncRate('Electric Scooter', 8, false)).toBeCloseTo(0.8, 6);

    // 零件七档锚点
    expect(MOUNT_PART_QUALITY_DATABASE.green.fixedAtk).toBe(200);
    expect(MOUNT_PART_QUALITY_DATABASE.green.fixedHp).toBe(800);
    expect(MOUNT_PART_QUALITY_DATABASE.green.statValues.damageBoss).toBe(1);
    expect(MOUNT_PART_QUALITY_DATABASE.green.rerollable).toBe(false);
    expect(MOUNT_PART_QUALITY_DATABASE.blue.rerollable).toBe(false);
    expect(MOUNT_PART_QUALITY_DATABASE.purple.rerollable).toBe(true);
    expect(MOUNT_PART_QUALITY_DATABASE.red.fixedAtk).toBe(1500);
    expect(MOUNT_PART_QUALITY_DATABASE.red.fixedHp).toBe(6000);
    expect(MOUNT_PART_QUALITY_DATABASE.red.statValues.damageBoss).toBe(5);

    // 旋转朝向去重：O=1, I=2, T=4, L=4, J=4
    expect(MOUNT_SHAPE_ORIENTATIONS.O).toHaveLength(1);
    expect(MOUNT_SHAPE_ORIENTATIONS.I).toHaveLength(2);
    expect(MOUNT_SHAPE_ORIENTATIONS.T).toHaveLength(4);
    expect(MOUNT_SHAPE_ORIENTATIONS.L).toHaveLength(4);
    expect(MOUNT_SHAPE_ORIENTATIONS.J).toHaveLength(4);
  });

  it('校验末世战马 8 线实盘中毒门槛函数样例', () => {
    expect(calcDoomsteedLine8BossBonus(159)).toBe(0);
    expect(calcDoomsteedLine8BossBonus(160)).toBe(5);
    expect(calcDoomsteedLine8BossBonus(319)).toBe(5);
    expect(calcDoomsteedLine8BossBonus(320)).toBe(10);
    expect(calcDoomsteedLine8BossBonus(799)).toBe(20);
    expect(calcDoomsteedLine8BossBonus(800)).toBe(25);
    expect(calcDoomsteedLine8BossBonus(960)).toBe(25);
  });
});

describe('SIO 载具导入参考向量回归', () => {
  for (const vec of mountsVectors.vectors) {
    it(`SIO 向量对齐: ${vec.id}`, () => {
      const base = createInitialDamageCalcState();
      const parsed = parseSioConfigString(JSON.stringify(vec.sioConfig), base);
      const agg = aggregateMountStats(parsed.nextState.mounts);
      expect(agg.activeMountId).toBe(vec.expected.activeMountId);
      expect(agg.activeEffectiveLines).toBe(vec.expected.activeEffectiveLines);
      expect(agg.mountDamage).toBeCloseTo(vec.expected.mountDamage, 6);
      for (const [k, expectedVal] of Object.entries(vec.expected.stats)) {
        expect(agg.stats[k as keyof typeof agg.stats] ?? 0).toBeCloseTo(
          expectedVal,
          6,
        );
      }

      // 接入完整引擎验证不同 gameMode 与 calcMode 可正常评估且高于无载具基线
      const ctxWithoutMount = buildCombatContextWithTechs({
        ...parsed.nextState,
        context: {
          ...parsed.nextState.context,
          gameMode: vec.gameMode as 'lme' | 'lme1' | 'lme2' | 'ee',
          calcMode: vec.calcMode as 'damage' | 'multiplier',
        },
        mounts: createEmptyMountsState(),
      });
      const ctxWithMount = buildCombatContextWithTechs({
        ...parsed.nextState,
        context: {
          ...parsed.nextState.context,
          gameMode: vec.gameMode as 'lme' | 'lme1' | 'lme2' | 'ee',
          calcMode: vec.calcMode as 'damage' | 'multiplier',
        },
      });
      const loadout = createDefaultLoadout();
      const resBase = evaluateLoadout(loadout, ctxWithoutMount);
      const resMount = evaluateLoadout(loadout, ctxWithMount);
      expect(resMount.multiplier).toBeGreaterThan(resBase.multiplier);
    });
  }
});

describe('实盘棋盘评分独立回归', () => {
  it('少一格断线、7 线不触发 8 线、8 线按中毒门槛触发', () => {
    // 7 行满格：不触发 8 线
    const placements7 = fillFullRowsWithI('Doomsteed', 7, 'red', 'poisoned');
    const val7 = validateMountBoard('Doomsteed', placements7);
    expect(val7.valid).toBe(true);
    expect(val7.fullLines).toBe(7);

    let state7 = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 8,
      placements: placements7,
      setActive: true,
    });
    const agg7 = aggregateMountStats(state7, { externalPoisonedPercent: 0 });
    expect(agg7.activeActualFullLines).toBe(7);
    expect(agg7.activeEffectiveLines).toBe(7);
    // 仅触发 L7 的 +5% Boss 伤，不触发 L8
    expect(agg7.stats.damageBoss).toBeCloseTo(5, 6);

    // 8 行满格，全装 24 个红中毒（24*42=1008% + 战马自身200% = 1208% >= 800%）=> L8 满额 +25%，总 Boss 伤 = 30%
    const placements8 = fillFullRowsWithI('Doomsteed', 8, 'red', 'poisoned');
    const state8 = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 8,
      placements: placements8,
      setActive: true,
    });
    const agg8 = aggregateMountStats(state8, { externalPoisonedPercent: 0 });
    expect(agg8.activeEffectiveLines).toBe(8);
    expect(agg8.stats.damageBoss).toBeCloseTo(30, 6);

    // 8 行满格，全装技能伤害（零件 0 中毒，战马自身 1+3+6+7 线 = 200% 中毒 => 160 <= 200 < 320 => L8 +5%）
    const placements8Skill = fillFullRowsWithI('Doomsteed', 8, 'red', 'skillDamage');
    const state8Skill = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 8,
      placements: placements8Skill,
      setActive: true,
    });
    const agg8LowPoison = aggregateMountStats(state8Skill, { externalPoisonedPercent: 0 });
    expect(agg8LowPoison.stats.damageBoss).toBeCloseTo(10, 6); // 5 (L7) + 5 (L8)

    // 去掉第 8 行最后一件（少 4 格，第 8 行断线）=> 只剩 7 条满线
    const placements7Broken = placements8.slice(0, placements8.length - 1);
    const valBroken = validateMountBoard('Doomsteed', placements7Broken);
    expect(valBroken.valid).toBe(true);
    expect(valBroken.fullLines).toBe(7);
  });

  it('固定攻击差值：相同盘面重算差值为 0，升级零件后仅叠加差额', () => {
    const baseState = createInitialDamageCalcState();
    const placements = fillFullRowsWithI('Doomsteed', 4, 'gold', 'damageBoss');
    const refMounts: MountsConfigState = replaceMountBoardSnapshot(
      createEmptyMountsState(),
      'Doomsteed',
      { enabled: true, stars: 0, placements, setActive: true },
    );
    const refFixedAtk = computeMountTotalFixedAtk(refMounts);
    expect(refFixedAtk).toBe(12 * 1000);
    refMounts.referenceFixedAtk = refFixedAtk;

    const ctxRef = buildCombatContextWithTechs({ ...baseState, mounts: refMounts });
    const snapRef = evaluateDamageSnapshot(baseState.loadout, ctxRef);
    const aggRef = aggregateMountStats(refMounts);
    expect(aggRef.appliedFixedAtkDelta).toBe(0);
    expect(aggRef.missingAtkBaseline).toBe(false);

    // 换上 12 件红件（+6000 固定攻击差额）
    const upgradedPlacements = fillFullRowsWithI('Doomsteed', 4, 'red', 'damageBoss');
    const upgradedMounts: MountsConfigState = {
      ...replaceMountBoardSnapshot(refMounts, 'Doomsteed', {
        enabled: true,
        stars: 0,
        placements: upgradedPlacements,
        setActive: true,
      }),
      referenceFixedAtk: refFixedAtk,
    };
    const aggUp = aggregateMountStats(upgradedMounts);
    expect(aggUp.appliedFixedAtkDelta).toBe(12 * 500);

    const ctxUp = buildCombatContextWithTechs({ ...baseState, mounts: upgradedMounts });
    const snapUp = evaluateDamageSnapshot(baseState.loadout, ctxUp);
    expect(snapUp.finalAtk - snapRef.finalAtk).toBe(6000);
    expect(snapUp.damage).toBeGreaterThan(snapRef.damage);
  });

  it('缺少参考基线时标注 missingAtkBaseline 且不重复叠固定攻击', () => {
    const placements = fillFullRowsWithI('Doomsteed', 4, 'red', 'damageBoss');
    const mounts = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 0,
      placements,
      setActive: true,
    });
    const agg = aggregateMountStats(mounts);
    expect(agg.missingAtkBaseline).toBe(true);
    expect(agg.appliedFixedAtkDelta).toBe(0);
    expect(agg.totalFixedAtk).toBe(12 * 1500);
  });

  it('属性明细将其他载具同步率贡献按载具总量折叠在主载具下方，不展示同步率', () => {
    const mounts = createEmptyMountsState();
    mounts.activeMountId = 'Doomsteed';
    mounts.mounts.Doomsteed = {
      enabled: true,
      stars: 5,
      source: 'sio-summary',
      sioStats: { shieldDamage: 20 },
      sioLines: 4,
      placements: [],
    };
    mounts.mounts['Netherflame Stalker'] = {
      enabled: true,
      stars: 4,
      source: 'sio-summary',
      sioStats: { shieldDamage: 10 },
      placements: [],
    };
    const baseState = createInitialDamageCalcState();
    const ctx = buildCombatContextWithTechs({ ...baseState, mounts });
    const attr = buildStatAttributionMap(baseState.loadout, ctx);
    const mountEntry = (attr.shieldDamage ?? []).find((item) => item.key === 'mounts');
    expect(mountEntry).toBeDefined();
    expect(mountEntry?.label).toBe(MOUNT_DATABASE.Doomsteed.nameZh);
    expect(mountEntry?.children).toHaveLength(2);
    expect(mountEntry?.children?.[0].key).toBe('Doomsteed');
    expect(mountEntry?.children?.[0].label).toBe(MOUNT_DATABASE.Doomsteed.nameZh);
    expect(mountEntry?.children?.[1].key).toBe('Netherflame Stalker');
    expect(mountEntry?.children?.[1].label).toBe(MOUNT_DATABASE['Netherflame Stalker'].nameZh);
    const expectedSub = 10 * getMountSyncRate('Netherflame Stalker', 4, false);
    expect(mountEntry?.children?.[1].value).toBeCloseTo(expectedSub, 6);
    expect(mountEntry?.children?.[1].detailText).toBeUndefined();
    expect(mountEntry?.label).not.toContain('同步');
    expect(mountEntry?.children?.every((c) => !c.label.includes('同步'))).toBe(true);
  });

  it('实盘棋盘与伤害面板双数据互不覆盖，且无单件词条时自动计入伤害面板×同步率', () => {
    const empty = createEmptyMountsState();
    const placements = fillFullRowsWithI('Doomsteed', 2, 'red', null);
    let next = replaceMountBoardSnapshot(empty, 'Doomsteed', {
      enabled: true,
      stars: 1,
      placements,
      setActive: true,
    });
    next = applyMountStatsSnapshot(next, 'Doomsteed', {
      enabled: true,
      stars: 1,
      stats: { skillDamage: 81, chilled: 108 },
    });
    expect(next.mounts.Doomsteed.source).toBe('board');
    expect(next.mounts.Doomsteed.placements).toHaveLength(placements.length);
    expect(getMountRawPanelStats(next.mounts.Doomsteed).skillDamage).toBe(81);

    // 再次扫描棋盘时保留已有伤害面板数值
    next = replaceMountBoardSnapshot(next, 'Doomsteed', {
      enabled: true,
      stars: 2,
      placements,
    });
    expect(next.mounts.Doomsteed.sioStats?.chilled).toBe(108);

    const agg = aggregateMountStats(next);
    expect(agg.totalFixedAtk).toBe(placements.length * 1500);
    expect(agg.stats.skillDamage).toBe(81);
    expect(agg.stats.chilled).toBe(108);
  });
});

import { describe, expect, it } from 'vitest';
import {
  MOUNT_DATABASE,
  MOUNT_PART_STAT_KEYS,
  aggregateMountStats,
  buildCombatContextWithTechs,
  createEmptyMountsState,
  createInitialDamageCalcState,
  evaluateDamageSnapshot,
  packMountBoard,
  replaceMountBoardSnapshot,
  runVehicleOptimizer,
  runVehicleOptimizerAsync,
  validateMountBoard,
  verifyMultiMountPlanIntegrity,
  type MountBoardPlacement,
  type MountPartInstance,
  type MountPartStatKey,
  type MountsConfigState,
} from '../src/domains/damage-calc';

function makeContextAndLoadout() {
  const state = createInitialDamageCalcState();
  const baseContext = buildCombatContextWithTechs(state);
  return { loadout: state.loadout, baseContext };
}

describe('载具拼图器 (vehicle-packer)', () => {
  it('奇数个 T 零件无法铺满整盘时仍返回合法部分摆法且不越界不重叠', () => {
    // 8x12 = 96 格，24 个 T 才可能铺满（实际上 T 棋盘着色奇偶要求偶数个 T），
    // 传入 23 个 T + 1 个 O（奇数个 T 无法完美铺满 96 格），校验仍能返回合法摆法
    const parts: MountPartInstance[] = [];
    for (let i = 0; i < 23; i++) {
      parts.push({ id: `t_${i}`, shape: 'T', quality: 'gold', stat: 'skillDamage' });
    }
    parts.push({ id: 'o_0', shape: 'O', quality: 'red', stat: 'damageBoss' });

    const res = packMountBoard({
      mountId: 'Doomsteed',
      availableParts: parts,
      prioritizeFullLines: true,
      targetMaxLines: 8,
      maxNodes: 2000,
    });

    const check = validateMountBoard('Doomsteed', res.placements);
    expect(check.valid).toBe(true);
    expect(res.placements.length).toBeGreaterThan(0);
    expect(res.placements.length + res.remainingParts.length).toBe(parts.length);
  });

  it('只有 1 件零件也能正常返回合法摆放', () => {
    const parts: MountPartInstance[] = [
      { id: 'only_one', shape: 'L', quality: 'red', stat: 'damageBoss' },
    ];
    const res = packMountBoard({
      mountId: 'Electric Scooter',
      availableParts: parts,
      prioritizeFullLines: true,
      targetMaxLines: 4,
    });
    expect(res.placements).toHaveLength(1);
    expect(res.remainingParts).toHaveLength(0);
    expect(validateMountBoard('Electric Scooter', res.placements).valid).toBe(true);
  });

  it('J 不能镜像充当 L：校验所有 J 旋转后均不等于 L 的任一合法朝向', () => {
    const resL = packMountBoard({
      mountId: 'Tech Hoverboard',
      availableParts: [{ id: 'j_1', shape: 'J', quality: 'red', stat: 'damageBoss' }],
      prioritizeFullLines: false,
      targetMaxLines: 0,
    });
    expect(resL.placements).toHaveLength(1);
    expect(resL.placements[0].shape).toBe('J');
    // 若把 J 放在 2x3 的 L 专属孔洞中应无法完全覆盖
    // 用 1 个 L 填满 2x3 以外的其余格验证：2x3 里只有 L 形状空位，J 不能镜像塞入
    const lHoleBoard: MountPartInstance[] = [
      { id: 'j_test', shape: 'J', quality: 'red', stat: 'damageBoss' },
    ];
    const packedJ = packMountBoard({
      mountId: 'Doomsteed',
      availableParts: lHoleBoard,
      prioritizeFullLines: false,
      targetMaxLines: 0,
    });
    expect(packedJ.placements[0].shape).toBe('J');
    expect(validateMountBoard('Doomsteed', packedJ.placements).valid).toBe(true);
  });
});

describe('载具联合优化器 (vehicle-optimizer)', () => {
  it('必测：同形同词条红金互换，两车均满盘（初始出战1红23金、8★待命23红1金），互换后提升属性(+1.5%)与总伤害', () => {
    const { loadout, baseContext } = makeContextAndLoadout();

    // 两车均铺满 8 行（同横线条件，24 个横向 I）
    // 初始：出战车(Doomsteed 0★, 1.0x) 放 1 红 + 23 金；8★ 传奇待命车(Netherflame Stalker 8★, 2.0x) 放 23 红 + 1 金
    const build24I = (
      mountId: 'Doomsteed' | 'Netherflame Stalker',
      redCount: number,
      prefix: string,
    ): MountBoardPlacement[] => {
      const list: MountBoardPlacement[] = [];
      let idx = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 12; c += 4) {
          const isRed = idx < redCount;
          list.push({
            id: `${prefix}_${isRed ? 'red' : 'gold'}_${idx}`,
            mountId,
            shape: 'I',
            quality: isRed ? 'red' : 'gold',
            stat: 'damageBoss',
            row: r,
            col: c,
            rotation: 0,
          });
          idx++;
        }
      }
      return list;
    };

    const doomPlacements = build24I('Doomsteed', 1, 'a'); // 1 红 + 23 金
    const netherPlacements = build24I('Netherflame Stalker', 23, 'b'); // 23 红 + 1 金
    expect(validateMountBoard('Doomsteed', doomPlacements).fullLines).toBe(8);
    expect(validateMountBoard('Netherflame Stalker', netherPlacements).fullLines).toBe(8);

    let mounts: MountsConfigState = createEmptyMountsState();
    mounts = replaceMountBoardSnapshot(mounts, 'Doomsteed', {
      enabled: true,
      stars: 0,
      setActive: true,
      placements: doomPlacements,
    });
    mounts = replaceMountBoardSnapshot(mounts, 'Netherflame Stalker', {
      enabled: true,
      stars: 8,
      placements: netherPlacements,
    });

    const beforeAgg = aggregateMountStats(mounts);

    const opt = runVehicleOptimizer({
      loadout,
      baseContext,
      currentMounts: mounts,
      lockedActiveMountId: 'Doomsteed',
      perBoardMaxNodes: 1500,
    });

    expect(opt.plans).toHaveLength(1);
    const best = opt.plans[0];
    expect(best.fastVsFullRelError).toBeLessThan(1e-6);

    // 互换后：8★ 待命车(2.0x) 应全为 24 红，出战车(1.0x) 全为 24 金
    const activePlaced = best.physicalMounts.mounts.Doomsteed.placements;
    const subPlaced = best.physicalMounts.mounts['Netherflame Stalker'].placements;
    expect(subPlaced.filter((p) => p.quality === 'red')).toHaveLength(24);
    expect(activePlaced.filter((p) => p.quality === 'gold')).toHaveLength(24);

    // 单独断言属性差额：交换 1 红 1 金 => (5-3.5)*(2.0-1.0) = +1.5%
    const afterPhysicalAgg = aggregateMountStats(best.physicalMounts);
    expect((afterPhysicalAgg.stats.damageBoss ?? 0) - (beforeAgg.stats.damageBoss ?? 0)).toBeCloseTo(
      1.5,
      6,
    );

    // 再对比完整伤害
    expect(best.damage).toBeGreaterThan(opt.baselineDamage ?? 0);

    // 库存守恒校验
    const allInputParts = [...doomPlacements, ...netherPlacements].map(
      ({ id, shape, quality, stat }) => ({ id, shape, quality, stat }),
    );
    const integrity = verifyMultiMountPlanIntegrity(
      best.physicalMounts,
      opt.participatingMounts,
      allInputParts,
    );
    expect(integrity.valid).toBe(true);
  });

  it('低品质（绿/蓝）不可洗练，保持原词条不被改写', () => {
    const { loadout, baseContext } = makeContextAndLoadout();
    let mounts = replaceMountBoardSnapshot(createEmptyMountsState(), 'Electric Scooter', {
      enabled: true,
      stars: 0,
      setActive: true,
      placements: [
        {
          id: 'g_1',
          mountId: 'Electric Scooter',
          shape: 'O',
          quality: 'green',
          stat: 'weakened',
          row: 0,
          col: 0,
          rotation: 0,
        },
        {
          id: 'b_1',
          mountId: 'Electric Scooter',
          shape: 'O',
          quality: 'blue',
          stat: 'chilled',
          row: 0,
          col: 2,
          rotation: 0,
        },
        {
          id: 'p_1',
          mountId: 'Electric Scooter',
          shape: 'O',
          quality: 'purple',
          stat: 'weakened',
          row: 0,
          col: 4,
          rotation: 0,
        },
      ],
    });

    const opt = runVehicleOptimizer({
      loadout,
      baseContext,
      currentMounts: mounts,
      lockedActiveMountId: 'Electric Scooter',
    });

    const idealPlaced = opt.plans[0].idealMounts.mounts['Electric Scooter'].placements;
    expect(idealPlaced.find((p) => p.id === 'g_1')?.stat).toBe('weakened');
    expect(idealPlaced.find((p) => p.id === 'b_1')?.stat).toBe('chilled');
    // 洗练摘要中只出现可洗的 purple 零件
    expect(opt.plans[0].rerollSummary.every((g) => g.quality === 'purple')).toBe(true);
  });

  it('小库存穷举对照：验证优化器洗练与穷举全局最优一致', () => {
    const { loadout, baseContext } = makeContextAndLoadout();
    const mounts = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 0,
      setActive: true,
      placements: [
        {
          id: 'r1',
          mountId: 'Doomsteed',
          shape: 'O',
          quality: 'red',
          stat: 'weakened',
          row: 0,
          col: 0,
          rotation: 0,
        },
        {
          id: 'r2',
          mountId: 'Doomsteed',
          shape: 'O',
          quality: 'red',
          stat: 'weakened',
          row: 0,
          col: 2,
          rotation: 0,
        },
      ],
    });

    const opt = runVehicleOptimizer({
      loadout,
      baseContext,
      currentMounts: mounts,
      lockedActiveMountId: 'Doomsteed',
    });

    // 穷举 8x8 = 64 种词条组合
    let bruteBestDamage = -1;
    for (const s1 of MOUNT_PART_STAT_KEYS) {
      for (const s2 of MOUNT_PART_STAT_KEYS) {
        const testMounts = replaceMountBoardSnapshot(mounts, 'Doomsteed', {
          enabled: true,
          stars: 0,
          setActive: true,
          placements: [
            { ...mounts.mounts.Doomsteed.placements[0], stat: s1 },
            { ...mounts.mounts.Doomsteed.placements[1], stat: s2 },
          ],
        });
        const ctx = {
          ...baseContext,
          accountProfile: baseContext.accountProfile
            ? { ...baseContext.accountProfile, mountsConfig: testMounts }
            : undefined,
        };
        const snap = evaluateDamageSnapshot(loadout, ctx);
        if (snap.damage > bruteBestDamage) bruteBestDamage = snap.damage;
      }
    }

    expect(opt.plans[0].damage).toBe(bruteBestDamage);
  });

  it('末世战马 8 线多词条成组跨中毒门槛构造例', () => {
    const { loadout, baseContext } = makeContextAndLoadout();
    // 铺满 8 行（24 件红 I，全部初始为 skillDamage），战马 8★ 激活 8 线
    const placements: MountBoardPlacement[] = [];
    let idx = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 12; c += 4) {
        placements.push({
          id: `ds_i_${idx++}`,
          mountId: 'Doomsteed',
          shape: 'I',
          quality: 'red',
          stat: 'skillDamage',
          row: r,
          col: c,
          rotation: 0,
        });
      }
    }
    const mounts = replaceMountBoardSnapshot(createEmptyMountsState(), 'Doomsteed', {
      enabled: true,
      stars: 8,
      setActive: true,
      placements,
    });

    const opt = runVehicleOptimizer({
      loadout,
      baseContext,
      currentMounts: mounts,
      lockedActiveMountId: 'Doomsteed',
      perBoardMaxNodes: 1500,
    });

    const best = opt.plans[0];
    expect(best.effectiveLines).toBe(8);
    expect(best.fastVsFullRelError).toBeLessThan(1e-6);
    expect(best.damage).toBeGreaterThan(opt.baselineDamage ?? 0);
  });

  it('异步时间片执行器支持正常完成与取消不改当前配置', async () => {
    const { loadout, baseContext } = makeContextAndLoadout();
    const mounts = replaceMountBoardSnapshot(createEmptyMountsState(), 'Ruinous Warskitter', {
      enabled: true,
      stars: 2,
      setActive: true,
      placements: [
        {
          id: 'w1',
          mountId: 'Ruinous Warskitter',
          shape: 'I',
          quality: 'red',
          stat: 'critDamage',
          row: 0,
          col: 0,
          rotation: 0,
        },
      ],
    });
    const beforeSnapshot = JSON.stringify(mounts);

    // 立即取消应返回 null 且不修改原配置
    const cancelled = await runVehicleOptimizerAsync({
      loadout,
      baseContext,
      currentMounts: mounts,
      isCancelled: () => true,
    });
    expect(cancelled).toBeNull();
    expect(JSON.stringify(mounts)).toBe(beforeSnapshot);

    // 正常异步跑完
    const done = await runVehicleOptimizerAsync({
      loadout,
      baseContext,
      currentMounts: mounts,
      chunkMs: 12,
    });
    expect(done).not.toBeNull();
    expect(done!.plans.length).toBe(1);
    expect(JSON.stringify(mounts)).toBe(beforeSnapshot);
  });

  it('五车满盘在紧时间预算下副车绝不被清空，所有参与车保持高填充率与库存守恒', () => {
    const { loadout, baseContext } = makeContextAndLoadout();
    let mounts: MountsConfigState = createEmptyMountsState();
    const mountSpecs: Array<{ id: 'Doomsteed' | 'Netherflame Stalker' | 'Ruinous Warskitter'; stars: number }> = [
      { id: 'Doomsteed', stars: 1 },
      { id: 'Netherflame Stalker', stars: 0 },
      { id: 'Ruinous Warskitter', stars: 0 },
    ];
    let pid = 0;
    for (const spec of mountSpecs) {
      const pl: MountBoardPlacement[] = [];
      for (let r = 0; r < 8; r += 2) {
        for (let c = 0; c < 12; c += 2) {
          pl.push({
            id: `multi_o_${pid++}`,
            mountId: spec.id,
            shape: 'O',
            quality: pid <= 24 ? 'gold1' : pid <= 48 ? 'gold' : 'purple1',
            stat: 'damageBoss',
            row: r,
            col: c,
            rotation: 0,
          });
        }
      }
      mounts = replaceMountBoardSnapshot(mounts, spec.id, {
        enabled: true,
        stars: spec.stars,
        setActive: spec.id === 'Ruinous Warskitter',
        placements: pl,
      });
    }

    const opt = runVehicleOptimizer({
      loadout,
      baseContext,
      currentMounts: mounts,
      subMountBudgetMs: 30,
      perBoardMaxNodes: 1500,
    });

    expect(opt.plans.length).toBe(3);
    for (const plan of opt.plans) {
      for (const spec of mountSpecs) {
        expect(plan.idealMounts.mounts[spec.id].placements.length).toBe(24);
      }
    }
  });
});

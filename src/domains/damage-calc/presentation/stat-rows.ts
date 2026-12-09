import type { FinalStatsSnapshot, LoadoutMap } from '../engine/multiplier';
import type { SioGameMode } from '../types/account-profile';
import { DAMAGE_CALC_ICONS } from './icons';

export interface ResultStatRow {
  key: string;
  icon: string;
  label: string;
  uptime?: number;
  uptimeColor?: 'high' | 'mid' | 'low';
  valueText: string;
  extraText?: string;
  fluxText?: string;
  helpText?: string;
  statusBadge?: string;
  statusTone?: 'warn' | 'danger';
}

function fmtPct(v: number, digits = 2): string {
  return `${Number(v.toFixed(digits))}%`;
}

function resolveUptimeColor(uptimePct: number): 'high' | 'mid' | 'low' {
  if (uptimePct >= 99.5) return 'high';
  if (uptimePct >= 50) return 'mid';
  return 'low';
}

/**
 * 1:1 复刻 sio-tools mod 297367 结果面板全量词条（含暴击率波动区间、真实触发率、特工专属词条与乘法格式化）
 */
export function buildResultStatRows(
  fs: FinalStatsSnapshot,
  currentLoadout: LoadoutMap,
  gameMode?: SioGameMode,
): ResultStatRow[] {
  const critRateVal = fs.critRate ?? 0;
  const critFlux = fs.critRateFlux ?? 0;
  const critFluxText =
    critFlux > 0
      ? `(${fmtPct(critRateVal - critFlux, 1)}~${fmtPct(critRateVal + critFlux, 1)})`
      : undefined;

  const shieldUptimePct = Math.round((fs.shieldDamageUptime ?? 1) * 100);
  const poisonedUptimePct = Math.round((fs.poisonedUptime ?? 0) * 100);
  const weakenedUptimePct = Math.round((fs.weakenedUptime ?? 0) * 100);
  const chilledUptimePct = Math.round((fs.chilledUptime ?? 0) * 100);
  const lacerationUptimePct = Math.round((fs.lacerationUptime ?? 0) * 100);
  const divineFireUptimePct = Math.round((fs.divineFireUptime ?? 0) * 100);
  const voidNeckUptimePct = Math.round((fs.voidNeckBoostUptime ?? 1) * 100);

  const rows: ResultStatRow[] = [
    {
      key: 'atkPercent',
      icon: DAMAGE_CALC_ICONS.statAtkPercent,
      label: '攻击加成',
      valueText: fmtPct(fs.atkPercent ?? 0),
    },
    {
      key: 'critRate',
      icon: DAMAGE_CALC_ICONS.statCritRate,
      label: '暴击率',
      valueText: fmtPct(critRateVal),
      fluxText: critFluxText,
    },
    {
      key: 'critDamage',
      icon: DAMAGE_CALC_ICONS.statCritDamage,
      label: '暴击伤害',
      valueText: fmtPct(Math.max(200, fs.critDamage ?? 200)),
    },
    {
      key: 'skillDamage',
      icon: DAMAGE_CALC_ICONS.statSkillDamage,
      label: '技能伤害',
      valueText: fmtPct(fs.skillDamage ?? 0),
    },
    {
      key: 'vulnerability',
      icon: DAMAGE_CALC_ICONS.statVulnerability,
      label: '易伤',
      valueText: fmtPct(fs.vulnerability ?? 0),
    },
    {
      key: 'shieldDamage',
      icon: DAMAGE_CALC_ICONS.statShieldDamage,
      label: '护盾增伤',
      uptime: shieldUptimePct,
      uptimeColor: resolveUptimeColor(shieldUptimePct),
      valueText: fmtPct(fs.shieldDamage ?? 0),
    },
    {
      key: 'poisoned',
      icon: DAMAGE_CALC_ICONS.statPoisoned,
      label: '中毒增伤',
      uptime: poisonedUptimePct,
      uptimeColor: resolveUptimeColor(poisonedUptimePct),
      valueText: fmtPct(fs.poisoned ?? 0),
    },
    {
      key: 'weakened',
      icon: DAMAGE_CALC_ICONS.statWeakened,
      label: '虚弱增伤',
      uptime: weakenedUptimePct,
      uptimeColor: resolveUptimeColor(weakenedUptimePct),
      valueText: fmtPct(fs.weakened ?? 0),
    },
    {
      key: 'chilled',
      icon: DAMAGE_CALC_ICONS.statChilled,
      label: '冰缓增伤',
      uptime: chilledUptimePct,
      uptimeColor: resolveUptimeColor(chilledUptimePct),
      valueText: fmtPct(fs.chilled ?? 0),
    },
  ];

  if ((fs.exposedDamage ?? 0) > 0) {
    rows.push({
      key: 'exposedDamage',
      icon: DAMAGE_CALC_ICONS.statVulnerability,
      label: '暴露增伤',
      valueText: fmtPct(fs.exposedDamage ?? 0),
    });
  }

  if (currentLoadout.Armor.gearId === 'Evervoid Armor') {
    rows.push({
      key: 'clarity',
      icon: DAMAGE_CALC_ICONS.gearEvervoidArmor,
      label: '无念',
      valueText: fmtPct(fs.clarity ?? 0),
    });
  }

  if (currentLoadout.Belt.gearId === 'Stardust Sash') {
    rows.push({
      key: 'eternalMultiplier',
      icon: DAMAGE_CALC_ICONS.gearStardustSash,
      label: '星辰束腰',
      valueText: fmtPct(fs.eternalMultiplier ?? 0),
    });
  }

  if (currentLoadout.Belt.gearId === 'Twisting Belt') {
    const minF = fs.minEnergyFlux ?? 90;
    const maxF = fs.maxEnergyFlux ?? 160;
    const avgBoost = (minF + maxF) / 2 - 100;
    rows.push({
      key: 'chaosBeltBoost',
      icon: DAMAGE_CALC_ICONS.gearTwistingBelt,
      label: '扭曲腰带',
      valueText: fmtPct(avgBoost, 1),
      extraText: `(${minF - 100}%~+${maxF - 100}%)`,
    });
  }

  if (currentLoadout.Boots.gearId === 'Glacial Warboots') {
    rows.push({
      key: 'glacialBloodline',
      icon: DAMAGE_CALC_ICONS.gearGlacialWarboots,
      label: '冰霜战靴',
      valueText: fmtPct(fs.glacialBloodline ?? 0),
    });
  }

  if ((fs.laceration ?? 0) > 0) {
    rows.push({
      key: 'laceration',
      icon: DAMAGE_CALC_ICONS.statLaceration,
      label: '裂伤',
      uptime: lacerationUptimePct,
      uptimeColor: resolveUptimeColor(lacerationUptimePct),
      valueText: fmtPct(fs.laceration ?? 0),
    });
  }

  if ((fs.divineFire ?? 0) > 0) {
    rows.push({
      key: 'divineFire',
      icon: DAMAGE_CALC_ICONS.statDivineFire,
      label: '神火',
      uptime: divineFireUptimePct,
      uptimeColor: resolveUptimeColor(divineFireUptimePct),
      valueText: fmtPct(fs.divineFire ?? 0),
    });
  }

  if ((fs.cooldownReduction ?? 0) > 0) {
    rows.push({
      key: 'cooldownReduction',
      icon: DAMAGE_CALC_ICONS.statCooldownReduction,
      label: '冷却减少',
      valueText: fmtPct(((fs.cooldownReduction ?? 1) - 1) * 100, 1),
    });
  }

  if ((fs.damageDealt ?? 0) !== 0) {
    rows.push({
      key: 'damageDealt',
      icon: DAMAGE_CALC_ICONS.statDamageDealt,
      label: '造成伤害',
      valueText: fmtPct(fs.damageDealt ?? 0),
    });
  }

  if ((fs.matrixDamage ?? 0) > 0) {
    rows.push({
      key: 'matrixDamage',
      icon: DAMAGE_CALC_ICONS.survivorAwakeningCore,
      label: '矩阵增伤',
      valueText: fmtPct(fs.matrixDamage ?? 0),
    });
  }

  if ((fs.xenoResMultiplier ?? 0) > 0) {
    rows.push({
      key: 'xenoResMultiplier',
      icon: DAMAGE_CALC_ICONS.statXenoResonance,
      label: '异宠共鸣倍率',
      valueText: fmtPct(fs.xenoResMultiplier ?? 0),
    });
  }

  if (currentLoadout.Gloves.gearId === 'Moonscar Bracer') {
    rows.push({
      key: 'ssGlovesLaser',
      icon: DAMAGE_CALC_ICONS.gearMoonscarBracer,
      label: '光之审判',
      valueText: fmtPct(fs.ssGlovesLaser ?? 100),
    });
  }

  if (currentLoadout.Necklace.gearId === 'Voidwaker Emblem') {
    rows.push({
      key: 'voidNeckBoost',
      icon: DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
      label: '破坏者徽记',
      uptime: voidNeckUptimePct,
      uptimeColor: resolveUptimeColor(voidNeckUptimePct),
      valueText: fmtPct(fs.voidNeckBoost ?? 0, 1),
    });
  }

  if (currentLoadout.Gloves.gearId === 'Voidwaker Handguards' && (fs.voidGlovesInstakill ?? 0) > 1) {
    rows.push({
      key: 'voidGlovesInstakill',
      icon: DAMAGE_CALC_ICONS.gearVoidwakerHandguards,
      label: '破坏者手甲',
      valueText: fmtPct(((fs.voidGlovesInstakill ?? 1) - 1) * 100, 1),
    });
  }

  if ((fs.eternalSuitBoost ?? 1) > 1) {
    rows.push({
      key: 'eternalSuitBoost',
      icon: DAMAGE_CALC_ICONS.gearEternalSuit,
      label: '永恒战衣',
      valueText: fmtPct(((fs.eternalSuitBoost ?? 1) - 1) * 100, 1),
    });
  }

  if ((fs.voidBootsBoost ?? 1) > 1) {
    rows.push({
      key: 'voidBootsBoost',
      icon: DAMAGE_CALC_ICONS.gearVoidwakerTreads,
      label: '破坏者足具',
      valueText: fmtPct(((fs.voidBootsBoost ?? 1) - 1) * 100, 1),
    });
  }

  if ((fs.adrenaline ?? 0) > 0) {
    rows.push({
      key: 'adrenaline',
      icon: DAMAGE_CALC_ICONS.skillVenatoAdrenalineEvolved,
      label: '肾上腺素',
      valueText: fmtPct(fs.adrenaline ?? 0),
    });
  }

  if ((fs.crimsonBat ?? 0) > 0) {
    rows.push({
      key: 'crimsonBat',
      icon: DAMAGE_CALC_ICONS.skillVenatoBloodthirst,
      label: '深红蝙蝠',
      valueText: fmtPct(((fs.crimsonBat ?? 1) - 1) * 100, 1),
    });
  }

  if ((fs.wolfclaw ?? 0) > 0) {
    rows.push({
      key: 'wolfclaw',
      icon:
        (fs.wolfclaw ?? 0) > 2
          ? DAMAGE_CALC_ICONS.skillElaineWolfclaw2
          : DAMAGE_CALC_ICONS.skillElaineWolfclaw,
      label: '狼爪',
      valueText: fmtPct(((fs.wolfclaw ?? 1) - 1) * 100, 1),
    });
  }

  if ((fs.bestialForm ?? 0) > 0) {
    rows.push({
      key: 'bestialForm',
      icon: DAMAGE_CALC_ICONS.skillElaineResonance,
      label: '兽性形态',
      valueText: fmtPct(fs.bestialForm ?? 0),
    });
  }

  if ((fs.taloxaMaxSync ?? 0) > 0) {
    rows.push({
      key: 'taloxaMaxSync',
      icon: DAMAGE_CALC_ICONS.skillTaloxaSync,
      label: '同步上限',
      valueText: fmtPct(fs.taloxaMaxSync ?? 0),
    });
  }

  if ((fs.taloxaSyncLoss ?? 0) > 0) {
    rows.push({
      key: 'taloxaSyncLoss',
      icon: DAMAGE_CALC_ICONS.skillTaloxaSync,
      label: '同步衰减',
      valueText: fmtPct(fs.taloxaSyncLoss ?? 0),
    });
  }

  if ((fs.taloxaBeam ?? 0) > 0) {
    rows.push({
      key: 'taloxaBeam',
      icon: DAMAGE_CALC_ICONS.skillBeamGun,
      label: '光束炮',
      valueText: fmtPct(fs.taloxaBeam ?? 0),
    });
  }

  if ((fs.taloxaOverloadEff ?? 0) > 0) {
    rows.push({
      key: 'taloxaOverloadEff',
      icon: DAMAGE_CALC_ICONS.skillTaloxaOverload,
      label: '超载效率',
      valueText: fmtPct(fs.taloxaOverloadEff ?? 0),
    });
  }

  if ((fs.taloxaOverload ?? 0) > 0) {
    rows.push({
      key: 'taloxaOverload',
      icon: DAMAGE_CALC_ICONS.skillTaloxaOverload,
      label: '塔洛莎过载',
      valueText: fmtPct(fs.taloxaOverload ?? 0),
    });
  }

  if ((fs.joeyWeakSpot ?? 0) > 0) {
    rows.push({
      key: 'joeyWeakSpot',
      icon: DAMAGE_CALC_ICONS.skillJoeyWeakspot,
      label: '弱点识破',
      valueText: fmtPct(fs.joeyWeakSpot ?? 0),
    });
  }

  if ((fs.flashriftRipEfficiency ?? 0) > 0) {
    rows.push({
      key: 'flashriftRipEfficiency',
      icon: DAMAGE_CALC_ICONS.skillJoeyRiftstar,
      label: '碎星拳效率',
      valueText: fmtPct(fs.flashriftRipEfficiency ?? 0),
    });
  }

  if ((fs.flashriftRip ?? 0) > 0) {
    rows.push({
      key: 'flashriftRip',
      icon: DAMAGE_CALC_ICONS.skillJoeyRiftstar,
      label: '碎星百裂拳',
      valueText: fmtPct(fs.flashriftRip ?? 0),
    });
  }

  if ((fs.flashriftRipFinal ?? 0) > 0) {
    rows.push({
      key: 'flashriftRipFinal',
      icon: DAMAGE_CALC_ICONS.skillJoeyRiftstar,
      label: '终结百裂拳',
      valueText: `${Math.round((fs.flashriftRipFinal ?? 0) / 100)}×`,
    });
  }

  rows.push(
    {
      key: 'damageTransmute',
      icon: DAMAGE_CALC_ICONS.afTransmute,
      label: '神炼',
      valueText: fmtPct(fs.damageTransmute ?? 0),
    },
    {
      key: 'damageBoss',
      icon: DAMAGE_CALC_ICONS.statDamageBoss,
      label: '对 Boss 的伤害增加',
      valueText: fmtPct(fs.damageBoss ?? 0),
    }
  );

  if ((gameMode === 'lme1' || gameMode === 'lme') && (fs.lme1Damage ?? 0) !== 0) {
    rows.push({
      key: 'lme1Damage',
      icon: DAMAGE_CALC_ICONS.turfLme1Damage,
      label: '一阶段 Boss 增伤',
      valueText: fmtPct(fs.lme1Damage ?? 0),
    });
  } else if (gameMode === 'lme2' && (fs.lme2Damage ?? 0) !== 0) {
    rows.push({
      key: 'lme2Damage',
      icon: DAMAGE_CALC_ICONS.turfLme2Damage,
      label: '远征对战 Boss 增伤',
      valueText: fmtPct(fs.lme2Damage ?? 0),
    });
  }

  if (gameMode === 'lme2') {
    const zeroCheckKeys = new Set([
      'skillDamage',
      'vulnerability',
      'shieldDamage',
      'poisoned',
      'weakened',
      'chilled',
      'laceration',
      'divineFire',
      'damageBoss',
    ]);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.key === 'critRate') {
        if (critRateVal <= 0) {
          r.statusBadge = '无法暴击';
          r.statusTone = 'danger';
        } else if (critRateVal < 100) {
          r.statusBadge = '未满暴';
          r.statusTone = 'warn';
        }
      } else if (zeroCheckKeys.has(r.key)) {
        const rawVal = (fs as Record<string, number | undefined>)[r.key] ?? 0;
        if (rawVal <= 0) {
          r.statusBadge = '已归零';
          r.statusTone = 'danger';
        }
      }
    }
  }

  return rows;
}

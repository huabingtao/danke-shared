import type { evaluateLoadout, LoadoutMap } from '../engine/multiplier';
import { DAMAGE_CALC_ICONS } from './icons';

export interface ResultStatRow {
  key: string;
  icon: string;
  label: string;
  uptime?: number;
  valueText: string;
  extraText?: string;
}

/**
 * 1:1 复刻模块 52642 (K.c) 结果面板双列属性行 (严格剔除永恒战衣 eternalSuitBoost 与破坏者足具 voidBootsBoost)
 */
export function buildResultStatRows(
  fs: ReturnType<typeof evaluateLoadout>['finalStats'],
  currentLoadout: LoadoutMap
): ResultStatRow[] {
  const rows: ResultStatRow[] = [
    {
      key: 'atkPercent',
      icon: DAMAGE_CALC_ICONS.statAtkPercent,
      label: '攻击加成',
      valueText: `${(fs.atkPercent ?? 0).toFixed(2)}%`,
    },
    {
      key: 'critRate',
      icon: DAMAGE_CALC_ICONS.statCritRate,
      label: '暴击率',
      valueText: `${(fs.critRate ?? 0).toFixed(2)}%`,
    },
    {
      key: 'critDamage',
      icon: DAMAGE_CALC_ICONS.statCritDamage,
      label: '暴击伤害',
      valueText: `${Math.max(200, fs.critDamage ?? 200).toFixed(2)}%`,
    },
    {
      key: 'skillDamage',
      icon: DAMAGE_CALC_ICONS.statSkillDamage,
      label: '技能伤害',
      valueText: `${(fs.skillDamage ?? 0).toFixed(2)}%`,
    },
    {
      key: 'vulnerability',
      icon: DAMAGE_CALC_ICONS.statVulnerability,
      label: '易伤',
      valueText: `${(fs.vulnerability ?? 0).toFixed(2)}%`,
    },
    {
      key: 'shieldDamage',
      icon: DAMAGE_CALC_ICONS.statShieldDamage,
      label: '护盾增伤',
      valueText: `${(fs.shieldDamage ?? 0).toFixed(2)}%`,
    },
    {
      key: 'poisoned',
      icon: DAMAGE_CALC_ICONS.statPoisoned,
      label: '中毒增伤',
      uptime: Math.round((fs.poisonedUptime ?? 0) * 100),
      valueText: `${(fs.poisoned ?? 0).toFixed(2)}%`,
    },
    {
      key: 'weakened',
      icon: DAMAGE_CALC_ICONS.statWeakened,
      label: '虚弱增伤',
      uptime: Math.round((fs.weakenedUptime ?? 0) * 100),
      valueText: `${(fs.weakened ?? 0).toFixed(2)}%`,
    },
    {
      key: 'chilled',
      icon: DAMAGE_CALC_ICONS.statChilled,
      label: '冰缓增伤',
      uptime: Math.round((fs.chilledUptime ?? 0) * 100),
      valueText: `${(fs.chilled ?? 0).toFixed(2)}%`,
    },
  ];

  if (currentLoadout.Armor.gearId === 'Evervoid Armor') {
    rows.push({
      key: 'clarity',
      icon: DAMAGE_CALC_ICONS.gearEvervoidArmor,
      label: '无念',
      valueText: `${(fs.clarity ?? 0).toFixed(2)}%`,
    });
  }

  if (currentLoadout.Belt.gearId === 'Stardust Sash') {
    rows.push({
      key: 'eternalMultiplier',
      icon: DAMAGE_CALC_ICONS.gearStardustSash,
      label: '星辰束腰',
      valueText: `${(fs.eternalMultiplier ?? 0).toFixed(2)}%`,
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
      valueText: `${avgBoost.toFixed(1)}%`,
      extraText: `(${minF - 100}%~+${maxF - 100}%)`,
    });
  }

  if (currentLoadout.Boots.gearId === 'Glacial Warboots') {
    rows.push({
      key: 'glacialBloodline',
      icon: DAMAGE_CALC_ICONS.gearGlacialWarboots,
      label: '冰霜战靴',
      valueText: `${(fs.glacialBloodline ?? 0).toFixed(2)}%`,
    });
  }

  if ((fs.laceration ?? 0) > 0) {
    rows.push({
      key: 'laceration',
      icon: DAMAGE_CALC_ICONS.statLaceration,
      label: '裂伤',
      uptime: 100,
      valueText: `${(fs.laceration ?? 0).toFixed(2)}%`,
    });
  }

  if (currentLoadout.Gloves.gearId === 'Moonscar Bracer') {
    rows.push({
      key: 'ssGlovesLaser',
      icon: DAMAGE_CALC_ICONS.gearMoonscarBracer,
      label: '激光效率',
      valueText: `${(fs.ssGlovesLaser ?? 100).toFixed(2)}%`,
    });
  }

  if (currentLoadout.Necklace.gearId === 'Voidwaker Emblem') {
    rows.push({
      key: 'voidNeckBoost',
      icon: DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
      label: '破坏者徽记',
      uptime: 100,
      valueText: `${(fs.voidNeckBoost ?? 0).toFixed(1)}%`,
    });
  }

  if (currentLoadout.Gloves.gearId === 'Voidwaker Handguards' && (fs.voidGlovesInstakill ?? 0) > 1) {
    rows.push({
      key: 'voidGlovesInstakill',
      icon: DAMAGE_CALC_ICONS.gearVoidwakerHandguards,
      label: '破坏者手甲',
      valueText: `${(((fs.voidGlovesInstakill ?? 1) - 1) * 100).toFixed(1)}%`,
    });
  }

  rows.push(
    {
      key: 'ssMiscPath',
      icon: DAMAGE_CALC_ICONS.gearTwinLance,
      label: 'SS武器伤害',
      valueText: `${(fs.ssMiscPath ?? 0).toFixed(2)}%`,
    },
    {
      key: 'damageTransmute',
      icon: DAMAGE_CALC_ICONS.statDamageDealt,
      label: '神炼',
      valueText: `${(fs.damageTransmute ?? 0).toFixed(2)}%`,
    },
    {
      key: 'damageBoss',
      icon: DAMAGE_CALC_ICONS.statDamageBoss,
      label: '对 Boss 的伤害增加',
      valueText: `${(fs.damageBoss ?? 0).toFixed(2)}%`,
    }
  );

  return rows;
}


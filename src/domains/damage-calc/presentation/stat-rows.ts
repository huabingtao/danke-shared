import type { evaluateLoadout, LoadoutMap } from '../engine/multiplier';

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
      icon: '/sio-icons/pets/skills/atk_percent.webp',
      label: '攻击加成',
      valueText: `${(fs.atkPercent ?? 0).toFixed(2)}%`,
    },
    {
      key: 'critRate',
      icon: '/sio-icons/pets/skills/motivation.webp',
      label: '暴击率',
      valueText: `${(fs.critRate ?? 0).toFixed(2)}%`,
    },
    {
      key: 'critDamage',
      icon: '/sio-icons/pets/skills/inspiration.webp',
      label: '暴击伤害',
      valueText: `${Math.max(200, fs.critDamage ?? 200).toFixed(2)}%`,
    },
    {
      key: 'skillDamage',
      icon: '/sio-icons/pets/skills/encouragement.webp',
      label: '技能伤害',
      valueText: `${(fs.skillDamage ?? 0).toFixed(2)}%`,
    },
    {
      key: 'vulnerability',
      icon: '/sio-icons/stats/vulnerability.webp',
      label: '易伤',
      valueText: `${(fs.vulnerability ?? 0).toFixed(2)}%`,
    },
    {
      key: 'shieldDamage',
      icon: '/sio-icons/pets/skills/shield_damage.webp',
      label: '护盾增伤',
      valueText: `${(fs.shieldDamage ?? 0).toFixed(2)}%`,
    },
    {
      key: 'poisoned',
      icon: '/sio-icons/pets/skills/poisoned.webp',
      label: '中毒增伤',
      uptime: (fs.poisoned ?? 0) > 0 ? 100 : 0,
      valueText: `${(fs.poisoned ?? 0).toFixed(2)}%`,
    },
    {
      key: 'weakened',
      icon: '/sio-icons/pets/skills/weakened.webp',
      label: '虚弱增伤',
      uptime: (fs.weakened ?? 0) > 0 ? 100 : 0,
      valueText: `${(fs.weakened ?? 0).toFixed(2)}%`,
    },
    {
      key: 'chilled',
      icon: '/sio-icons/pets/skills/chilled.webp',
      label: '冰缓增伤',
      uptime: (fs.chilled ?? 0) > 0 ? 100 : 0,
      valueText: `${(fs.chilled ?? 0).toFixed(2)}%`,
    },
  ];

  if (currentLoadout.Armor.gearId === 'Evervoid Armor') {
    rows.push({
      key: 'clarity',
      icon: '/sio-icons/items/evervoid_armor.webp',
      label: '无念',
      valueText: `${(fs.clarity ?? 0).toFixed(2)}%`,
    });
  }

  if (currentLoadout.Belt.gearId === 'Stardust Sash') {
    rows.push({
      key: 'eternalMultiplier',
      icon: '/sio-icons/items/stardust_sash.webp',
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
      icon: '/sio-icons/items/twisting_belt.webp',
      label: '扭曲腰带',
      valueText: `${avgBoost.toFixed(1)}%`,
      extraText: `(${minF - 100}%~+${maxF - 100}%)`,
    });
  }

  if (currentLoadout.Boots.gearId === 'Glacial Warboots') {
    rows.push({
      key: 'glacialBloodline',
      icon: '/sio-icons/items/glacial_warboots.webp',
      label: '冰霜战靴',
      valueText: `${(fs.glacialBloodline ?? 0).toFixed(2)}%`,
    });
  }

  if ((fs.laceration ?? 0) > 0) {
    rows.push({
      key: 'laceration',
      icon: '/sio-icons/stats/laceration.webp',
      label: '裂伤',
      uptime: 100,
      valueText: `${(fs.laceration ?? 0).toFixed(2)}%`,
    });
  }

  if (currentLoadout.Gloves.gearId === 'Moonscar Bracer') {
    rows.push({
      key: 'ssGlovesLaser',
      icon: '/sio-icons/items/moonscar_bracer.webp',
      label: '激光效率',
      valueText: `${(fs.ssGlovesLaser ?? 100).toFixed(2)}%`,
    });
  }

  if (currentLoadout.Necklace.gearId === 'Voidwaker Emblem') {
    rows.push({
      key: 'voidNeckBoost',
      icon: '/sio-icons/items/voidwaker_emblem.webp',
      label: '破坏者徽记',
      uptime: 100,
      valueText: `${(fs.voidNeckBoost ?? 0).toFixed(1)}%`,
    });
  }

  if (currentLoadout.Gloves.gearId === 'Voidwaker Handguards' && (fs.voidGlovesInstakill ?? 0) > 1) {
    rows.push({
      key: 'voidGlovesInstakill',
      icon: '/sio-icons/items/voidwaker_handguards.webp',
      label: '破坏者手甲',
      valueText: `${(((fs.voidGlovesInstakill ?? 1) - 1) * 100).toFixed(1)}%`,
    });
  }

  rows.push(
    {
      key: 'ssMiscPath',
      icon: '/sio-icons/items/twin_lance.webp',
      label: 'SS武器伤害',
      valueText: `${(fs.ssMiscPath ?? 0).toFixed(2)}%`,
    },
    {
      key: 'damageTransmute',
      icon: '/sio-icons/damage_dealt.webp',
      label: '神炼',
      valueText: `${(fs.damageTransmute ?? 0).toFixed(2)}%`,
    },
    {
      key: 'damageBoss',
      icon: '/sio-icons/damage_boss.webp',
      label: '对 Boss 的伤害增加',
      valueText: `${(fs.damageBoss ?? 0).toFixed(2)}%`,
    }
  );

  return rows;
}


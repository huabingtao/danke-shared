import type { SurvivorHeroId } from '../constants/hero-database';
import { MOUNT_DATABASE, isMountId } from '../constants/mount-database';
import { XENO_PET_DATABASE, isXenoPetId } from '../constants/pet-database';
import type { ActiveSkillId } from '../constants/tech-database';
import {
  calcTotalChaosStars,
  evaluateDamageShares,
  type CombatContext,
  type DamageShareGroupKey,
  type LoadoutMap,
} from '../engine/multiplier';
import {
  DAMAGE_CALC_ICONS,
  getActiveSkillIconPath,
  getSurvivorAvatarPath,
  resolveDamageCalcGearDisplayName,
  resolveDamageCalcGearIconPath,
} from './icons';

export interface DamageBreakdownItem {
  key: string;
  label: string;
  roleTag: string;
  icon: string;
  groupKey: DamageShareGroupKey;
  barWidthPercent: number;
  baseBarPercent: number;
  boostBarPercent: number;
  totalPercent: number;
  isLaserBoosted: boolean;
  desaturated: boolean;
}

export interface DamageBreakdownGroup {
  groupKey: DamageShareGroupKey;
  items: DamageBreakdownItem[];
}

const TECH_LABEL_MAP: Partial<Record<string, string>> = {
  'Drone Mode': '双生无人机',
  'Forcefield Mode': '双生力场',
  'Drill Shot Mode': '双生钻头',
  'Rocket Mode': '双生火箭',
  'Soccer Mode': '双生足球',
  'Durian Mode': '双生榴莲',
  'Lightning Mode': '双生雷电',
  'Boomerang Mode': '双生回旋镖',
  'Guardian Mode': '双生守卫者',
  'Laser Mode': '双生激光',
  'Brick Mode': '双生板砖',
  'Molotov Mode': '双生燃烧瓶',
  Molotov: '燃烧瓶',
  Rocket: '火箭发射器',
  Drone: '无人机',
  Drill: '钻头弹',
};

function resolveShareLabelAndIcon(
  item: {
    key: string;
    label: string;
    groupKey: DamageShareGroupKey;
    assistPetId?: string;
  },
  loadout: LoadoutMap,
  ctx: CombatContext,
): { label: string; icon: string } {
  const { key, label, groupKey, assistPetId } = item;
  if (groupKey === 'weapon') {
    const totalChaos = calcTotalChaosStars(loadout);
    return {
      label: resolveDamageCalcGearDisplayName(loadout.Weapon.gearId, totalChaos),
      icon: resolveDamageCalcGearIconPath(loadout.Weapon.gearId, totalChaos),
    };
  }
  if (groupKey === 'taloxaOverload') {
    return { label, icon: DAMAGE_CALC_ICONS.skillTaloxaOverload };
  }
  if (groupKey === 'crimsonBat') {
    return { label, icon: DAMAGE_CALC_ICONS.skillVenatoBloodthirst };
  }
  if (groupKey === 'wolfclaw') {
    const elaineStars = ctx.accountProfile?.heroes?.Elaine?.stars ?? 0;
    return {
      label,
      icon:
        elaineStars >= 6
          ? DAMAGE_CALC_ICONS.skillElaineWolfclaw2
          : DAMAGE_CALC_ICONS.skillElaineWolfclaw,
    };
  }
  if (groupKey === 'tech') {
    return {
      label: TECH_LABEL_MAP[key] ?? label,
      icon: getActiveSkillIconPath(key as ActiveSkillId) || DAMAGE_CALC_ICONS.activeSkillDrone,
    };
  }
  if (groupKey === 'harmony') {
    return {
      label,
      icon: getSurvivorAvatarPath(key as SurvivorHeroId) || DAMAGE_CALC_ICONS.heroTaloxa,
    };
  }
  if (groupKey === 'xenoPet') {
    const petId = ctx.accountProfile?.xenoPets?.active?.petId;
    if (petId && isXenoPetId(petId)) {
      const def = XENO_PET_DATABASE[petId];
      return { label: def.nameZh, icon: def.icon };
    }
    return { label: '异宠', icon: DAMAGE_CALC_ICONS.xenoPetCore };
  }
  if (groupKey === 'elainePet') {
    if (assistPetId && isXenoPetId(assistPetId)) {
      const def = XENO_PET_DATABASE[assistPetId];
      return { label: `${def.nameZh}（伊狑助战）`, icon: def.icon };
    }
    return { label: '伊狑助战宠', icon: DAMAGE_CALC_ICONS.xenoPetCore };
  }
  if (groupKey === 'mount') {
    const mountId = ctx.accountProfile?.mountsConfig?.activeMountId;
    if (mountId && isMountId(mountId)) {
      const def = MOUNT_DATABASE[mountId];
      return { label: `${def.nameZh}（载具）`, icon: def.iconPath };
    }
    return { label: '载具', icon: DAMAGE_CALC_ICONS.mountCore };
  }
  return { label, icon: DAMAGE_CALC_ICONS.statDamageDealt };
}

/**
 * 构建分组后的伤害占比拆解列表（1:1 复刻 sio 浮窗分组、图标与黄绿双段进度条）。
 */
export function buildDamageBreakdownGroups(
  loadout: LoadoutMap,
  ctx: CombatContext,
): DamageBreakdownGroup[] {
  const rawGroups = evaluateDamageShares(loadout, ctx);
  return rawGroups.map((group) => ({
    groupKey: group.groupKey,
    items: group.items
      .map((item) => {
        const { label, icon } = resolveShareLabelAndIcon(item, loadout, ctx);
        return {
          key: item.key,
          label,
          roleTag: item.roleTag,
          icon,
          groupKey: item.groupKey,
          barWidthPercent: item.barWidthPercent,
          baseBarPercent: item.baseBarPercent,
          boostBarPercent: item.boostBarPercent,
          totalPercent: item.totalPercent,
          isLaserBoosted: item.isLaserBoosted,
          desaturated: item.desaturated,
        };
      })
      .sort((a, b) => b.totalPercent - a.totalPercent),
  }));
}

export function buildDamageBreakdown(
  loadout: LoadoutMap,
  ctx: CombatContext,
): DamageBreakdownItem[] {
  return buildDamageBreakdownGroups(loadout, ctx).flatMap((g) => g.items);
}

import {
  COLLECTIBLE_DATABASE,
} from '../constants/collectible-database';
import {
  COLLECTIBLE_SETS,
  type CollectibleSetId,
} from '../constants/collectible-sets';
import {
  EE_AFFIX_DB,
  resolveEeAffixIconPath,
  type EeAffixDef,
} from '../constants/ee-schedule';
import { type GearSlotType } from '../constants/gear-whitelist';
import {
  EVO_TREE_NODES,
  TURF_ROMAN_NUMERALS,
  TURF_SLOT_LABELS,
  type TurfStatKey,
} from '../constants/guild-database';
import {
  EMBER_INTERVAL,
  HERO_DATABASE,
  type SurvivorHeroId,
} from '../constants/hero-database';
import { MOUNT_DATABASE, isMountId } from '../constants/mount-database';
import {
  XENO_PET_DATABASE,
  XENO_SKILL_META,
  isXenoPetId,
} from '../constants/pet-database';
import {
  MATCH_DURATION,
  REVIVAL_INV_DURATION,
  TOUGHENED_DURATION,
  ZEALOT_DURATION,
} from '../constants/sio-database';
import { type StatKey } from '../constants/stat-keys';
import {
  TECH_MODE_LABELS_ZH,
  getTechModeDatabaseEntry,
  getTechModeRawEntry,
  type TechModeId,
} from '../constants/tech-database';
import {
  calcHarmonyLevels,
  calcTeamworkSlotCount,
  normalizeTeamworkList,
} from '../engine/hero-eval';
import { aggregateMountStats } from '../engine/mount-eval';
import {
  DEFAULT_COMBAT_CONTEXT,
  type CombatContext,
  type FinalStatsSnapshot,
  type LoadoutMap,
  calcTotalChaosStars,
  evaluateLoadout,
} from '../engine/multiplier';
import { resolveCombatRuntime } from '../engine/subsystems';
import { StatTraceCollector, type StatTraceEntry } from '../engine/stat-tracer';
import {
  collectDeployedTechItems,
} from '../engine/tech-eval';
import {
  DAMAGE_CALC_ICONS,
  STAT_SOURCE_BADGE_ICONS,
  getSurvivorAvatarPath,
  getTechModeIconPath,
  resolveDamageCalcGearDisplayName,
  resolveDamageCalcGearIconPath,
} from './icons';

export interface StatSourceItem {
  key: string;
  icon: string;
  label: string;
  value: number;
  valueText: string;
  /** 补充计算说明（如：持续 5s / 间隔 20s = 25%） */
  detailText?: string;
  /** 同一装备/配件/宠物/收藏品分类下的子来源（保持自然进阶顺序，点击可展开） */
  children?: StatSourceItem[];
}

export type StatAttributionMap = Record<string, StatSourceItem[]>;

export interface UptimeAttributionSummary {
  statKey: string;
  label: string;
  icon: string;
  rawPercent: number;
  effectivePercent: number;
  sources: StatSourceItem[];
}

export type UptimeAttributionMap = Record<string, UptimeAttributionSummary>;

const EPS = 1e-6;

function formatSignedPct(value: number, digits = 2): string {
  const rounded = Number(value.toFixed(digits));
  const abs = Math.abs(rounded);
  if (abs === 0) return '0%';
  return rounded > 0 ? `+${rounded}%` : `-${abs}%`;
}

const CTX_BASE_STAT_ICONS: Partial<Record<string, string>> = {
  atkPercent: DAMAGE_CALC_ICONS.statAtkPercent,
  critRate: DAMAGE_CALC_ICONS.statCritRate,
  critDamage: DAMAGE_CALC_ICONS.statCritDamage,
  skillDamage: DAMAGE_CALC_ICONS.statSkillDamage,
  shieldDamage: DAMAGE_CALC_ICONS.statShieldDamage,
  vulnerability: DAMAGE_CALC_ICONS.statVulnerability,
  poisoned: DAMAGE_CALC_ICONS.statPoisoned,
  weakened: DAMAGE_CALC_ICONS.statWeakened,
  chilled: DAMAGE_CALC_ICONS.statChilled,
  laceration: DAMAGE_CALC_ICONS.statLaceration,
  divineFire: DAMAGE_CALC_ICONS.statDivineFire,
  damageBoss: DAMAGE_CALC_ICONS.statDamageBoss,
  damageDealt: DAMAGE_CALC_ICONS.statDamageDealt,
};

const SKIP_HERO_INTERNAL_KEYS = new Set([
  'xenoSyncRate',
  'elaineXenoResDamage',
  'xenoResDamage',
  'emberRamp',
  'emberUptime',
]);

const SKIP_COLLECTIBLE_KEYS = new Set(['xenoSyncRate', 'xenoResDuration']);
const SKIP_PET_AWAKENING_KEYS = new Set(['xenoSyncRate', 'xenoResDamage']);

const GEAR_SKIP_STATIC_KEYS = new Set(['minEnergyFlux', 'maxEnergyFlux', 'atkEquip']);
const GEAR_TIER_LABELS: Record<string, string> = {
  e: '永',
  v: '破',
  c: '混',
  x: '神炼',
  baseAf: '神铸',
  cfp: '混',
};

function traceToCollector(
  entries: readonly StatTraceEntry[],
  collector: GroupedSourceCollector,
  loadout: LoadoutMap,
  totalChaosStars: number,
): void {
  const colItemsTree = new Map<string, StatSourceItem[]>();
  const colCustomSetsTree = new Map<string, Map<number, StatSourceItem>>();
  let twistingBeltBaseHandled = false;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const [domain, sub, leaf] = entry.path;
    if (!domain || domain.startsWith('legacy:')) continue;

    if (domain === 'baseDefault') {
      if (entry.stat === 'critDamage') {
        collector.addFlat(
          'critDamage',
          'baseDefault',
          DAMAGE_CALC_ICONS.statCritDamage,
          '基础暴击伤害',
          entry.value,
        );
      }
      continue;
    }

    if (domain === 'ctxBase') {
      const icon = CTX_BASE_STAT_ICONS[entry.stat];
      if (!icon) continue;
      collector.addFlat(entry.stat, 'ctxBase', icon, '基础面板', entry.value);
      continue;
    }

    if (domain === 'passiveSkills') {
      collector.addFlat(
        entry.stat,
        'passiveSkills',
        DAMAGE_CALC_ICONS.passiveHpBullet,
        '局内被动技能',
        entry.value,
      );
      continue;
    }

    if (domain === 'eeSkill' && sub) {
      const slotIdx = Number(entry.meta?.slotIdx ?? 0);
      const choiceIdx = Number(entry.meta?.choiceIdx ?? 0);
      const fallbackName = String(entry.meta?.name ?? '');
      const eeOmnipower = entry.meta?.eeOmnipower ? String(entry.meta.eeOmnipower) : undefined;
      const eeDisp = resolveEeAffixDisplay(slotIdx, choiceIdx, fallbackName, eeOmnipower);
      collector.addFlat(
        entry.stat,
        `eeSkill_${slotIdx}_${choiceIdx}`,
        eeDisp.icon,
        eeDisp.label,
        entry.value,
      );
      continue;
    }

    if (domain === 'hero' && sub) {
      if (SKIP_HERO_INTERNAL_KEYS.has(entry.stat)) continue;
      if (sub === 'clanLevel') {
        collector.addFlat(
          entry.stat,
          'clanLevel',
          DAMAGE_CALC_ICONS.heroCommon,
          '公会等级',
          entry.value,
        );
      } else if (sub === 'harmonyL') {
        const lId = String(entry.meta?.heroId ?? '') as SurvivorHeroId;
        collector.addFlat(
          entry.stat,
          `harmonyL_${lId}`,
          getSurvivorAvatarPath(lId) || DAMAGE_CALC_ICONS.heroTaloxa,
          `同调左槽（${HERO_DATABASE[lId]?.nameZh ?? lId}）`,
          entry.value,
        );
      } else if (sub === 'harmonyR') {
        const rId = String(entry.meta?.heroId ?? '') as SurvivorHeroId;
        collector.addFlat(
          entry.stat,
          `harmonyR_${rId}`,
          getSurvivorAvatarPath(rId) || DAMAGE_CALC_ICONS.heroJoey,
          `同调右槽（${HERO_DATABASE[rId]?.nameZh ?? rId}）`,
          entry.value,
        );
      } else if (sub === 'harmonyMilestones') {
        collector.addFlat(
          entry.stat,
          'harmonyMilestones',
          DAMAGE_CALC_ICONS.heroElaine,
          '同调金星里程碑',
          entry.value,
        );
      } else if (sub === 'synergyLevel') {
        collector.addFlat(
          entry.stat,
          'synergyLevel',
          DAMAGE_CALC_ICONS.heroElaine,
          '特工同调等级',
          entry.value,
        );
      } else if (sub === 'matrixSquad') {
        collector.addFlat(
          entry.stat,
          'matrixSquad',
          DAMAGE_CALC_ICONS.survivorAwakeningCore,
          '特工矩阵小队',
          entry.value,
        );
      } else {
        const id = sub as SurvivorHeroId;
        const heroIcon = getSurvivorAvatarPath(id) || DAMAGE_CALC_ICONS.heroElaine;
        const heroLabel = HERO_DATABASE[id]?.nameZh ?? id;
        const groupKey = `hero_${id}`;
        let childKey = leaf ?? 'misc';
        let childLabel = heroLabel;
        if (leaf === 'level') {
          childLabel = `等级光环 (Lv.${entry.meta?.effLevel ?? 120})`;
        } else if (leaf === 'stars') {
          childLabel = `星级光环 (${entry.meta?.stars ?? 0}★)`;
        } else if (leaf === 'passive') {
          childLabel = `主战被动 (${entry.meta?.stars ?? 0}★)`;
        } else if (leaf === 'sp_synergy') {
          childLabel = `SP 连携加成 (${entry.meta?.spCount ?? 0}名)`;
        } else if (leaf === 'teamwork') {
          childLabel = '连携技能';
        } else {
          childKey = 'derived';
          childLabel = '衍生机制';
        }
        collector.addChild(
          entry.stat,
          groupKey,
          heroIcon,
          heroLabel,
          childKey,
          heroIcon,
          childLabel,
          entry.value,
        );
      }
      continue;
    }

    if (domain === 'collectibles') {
      if (SKIP_COLLECTIBLE_KEYS.has(entry.stat)) continue;
      if (sub === 'item') {
        const colId = String(entry.meta?.id ?? '');
        const stars = Number(entry.meta?.stars ?? 0);
        const upgraded = Boolean(entry.meta?.upgraded);
        const def = COLLECTIBLE_DATABASE[colId as keyof typeof COLLECTIBLE_DATABASE];
        let list = colItemsTree.get(entry.stat);
        if (!list) {
          list = [];
          colItemsTree.set(entry.stat, list);
        }
        list.push({
          key: `col_item_${colId}`,
          icon: def?.icon ?? DAMAGE_CALC_ICONS.collectibleSupremeSource,
          label: `${def?.nameZh ?? colId} (${stars}★${upgraded ? ' ×1.33' : ''})`,
          value: entry.value,
          valueText: formatSignedPct(entry.value),
        });
      } else if (sub === 'set') {
        const setId = String(entry.meta?.setId ?? '');
        const total = Number(entry.meta?.total ?? 0);
        const setGroupKey = `col_set_${setId}`;
        const setLabel = `收藏品套装 · ${getCollectibleSetNameZh(setId)}`;
        collector.addChild(
          entry.stat,
          setGroupKey,
          DAMAGE_CALC_ICONS.collectibleLegendChest,
          setLabel,
          setGroupKey,
          DAMAGE_CALC_ICONS.collectibleLegendChest,
          setLabel,
          entry.value,
          { detailText: `总 ${total}★` },
        );
      } else if (sub === 'customSet') {
        const idx = Number(entry.meta?.index ?? 0);
        let map = colCustomSetsTree.get(entry.stat);
        if (!map) {
          map = new Map<number, StatSourceItem>();
          colCustomSetsTree.set(entry.stat, map);
        }
        const existing = map.get(idx);
        if (existing) {
          existing.value += entry.value;
          existing.valueText = formatSignedPct(existing.value);
        } else {
          map.set(idx, {
            key: `col_cset_${idx}`,
            icon: DAMAGE_CALC_ICONS.collectibleSupremeChoiceChest,
            label: `自定义收藏组 ${idx + 1}`,
            value: entry.value,
            valueText: formatSignedPct(entry.value),
          });
        }
      }
      continue;
    }

    if (domain === 'xenoPets') {
      if (sub === 'global10') {
        if (entry.stat === 'xenoSyncRate') continue;
        const pid = String(entry.meta?.petId ?? '');
        if (!isXenoPetId(pid)) continue;
        const pDef = XENO_PET_DATABASE[pid];
        collector.addChild(
          entry.stat,
          'xenoAwakeningMatrix',
          DAMAGE_CALC_ICONS.xenoPetCore,
          '异宠觉醒之力',
          `global_10_${pid}`,
          pDef.icon,
          `${pDef.nameZh} (10★)`,
          entry.value,
        );
      } else if (sub === 'awakening') {
        if (SKIP_PET_AWAKENING_KEYS.has(entry.stat)) continue;
        collector.addChild(
          entry.stat,
          'xenoAwakeningMatrix',
          DAMAGE_CALC_ICONS.xenoPetCore,
          '异宠觉醒之力',
          'awakening_matrix',
          DAMAGE_CALC_ICONS.xenoPetCore,
          '异宠觉醒之力',
          entry.value,
          { pinFirst: true },
        );
      } else if (sub === 'activeStar') {
        if (entry.stat === 'xenoSyncRate') continue;
        const pid = String(entry.meta?.petId ?? '');
        const disp = getPetDisplay(pid);
        collector.addChild(
          entry.stat,
          pid ? `pet_${pid}` : 'pet_active',
          disp.icon,
          disp.label,
          `active_star_${leaf ?? '0'}`,
          disp.icon,
          `星级技能 (${leaf ?? '0'}★)`,
          entry.value,
        );
      } else if (sub === 'elaineAssistStar') {
        if (entry.stat === 'xenoSyncRate') continue;
        const pid = String(entry.meta?.petId ?? '');
        const disp = getPetDisplay(pid);
        collector.addChild(
          entry.stat,
          pid ? `pet_${pid}` : 'pet_active',
          disp.icon,
          disp.label,
          `elaine_assist_${leaf ?? '0'}`,
          disp.icon,
          `伊狑助战技能 (${leaf ?? '0'}★)`,
          entry.value,
        );
      } else if (sub === 'activeSkill') {
        const pid = String(entry.meta?.petId ?? '');
        const sk = String(entry.meta?.skill ?? '');
        const disp = getPetDisplay(pid);
        const metaSk = XENO_SKILL_META[sk as keyof typeof XENO_SKILL_META];
        if (!metaSk) continue;
        collector.addChild(
          entry.stat,
          pid ? `pet_${pid}` : 'pet_active',
          disp.icon,
          disp.label,
          `active_skill_${sk}`,
          metaSk.icon,
          metaSk.nameZh,
          entry.value,
        );
      } else if (sub === 'assistSkill') {
        const pid = String(entry.meta?.petId ?? '');
        const slotIdx = Number(entry.meta?.slotIdx ?? 0);
        const sk = String(entry.meta?.skill ?? '');
        const disp = getPetDisplay(pid);
        const metaSk = XENO_SKILL_META[sk as keyof typeof XENO_SKILL_META];
        if (!metaSk) continue;
        collector.addChild(
          entry.stat,
          pid ? `pet_${pid}` : 'pet_active',
          disp.icon,
          disp.label,
          `assist_${slotIdx}_${sk}`,
          metaSk.icon,
          `${metaSk.nameZh}（助战）`,
          entry.value,
        );
      } else if (sub === 'derived' && entry.stat === 'xenoResMultiplier') {
        const pid = String(entry.meta?.petId ?? '');
        const disp = getPetDisplay(pid);
        collector.addFlat(
          'xenoResMultiplier',
          pid ? `pet_${pid}` : 'pet_active',
          disp.icon,
          disp.label,
          entry.value,
        );
      }
      continue;
    }

    if (domain === 'techs') {
      const techId = String(entry.meta?.techId ?? '');
      const mode = String(entry.meta?.mode ?? '') as TechModeId;
      const rarity = String(entry.meta?.rarity ?? 'Legend');
      const resonance = Number(entry.meta?.resonance ?? 0);
      const modeIcon = getTechModeIconPath(mode);
      const modeName = TECH_MODE_LABELS_ZH[mode as keyof typeof TECH_MODE_LABELS_ZH] ?? mode;
      const groupKey = `tech_${techId}_${mode}`;
      const groupLabel = resonance > 0 ? `${modeName}（谐振 ${resonance}）` : modeName;

      if (sub === 'rarity') {
        collector.addChild(
          entry.stat,
          groupKey,
          modeIcon,
          groupLabel,
          'rarity',
          modeIcon,
          `品质加成 (${rarity === 'Eternal' ? '永恒' : '传奇'})`,
          entry.value,
        );
      } else if (sub === 'resonance') {
        collector.addChild(
          entry.stat,
          groupKey,
          modeIcon,
          groupLabel,
          `res_${leaf ?? '0'}`,
          STAT_SOURCE_BADGE_ICONS.legendPartHex,
          `谐振 ${leaf ?? '0'}`,
          entry.value,
        );
      } else if (sub === 'overload') {
        collector.addChild(
          entry.stat,
          groupKey,
          modeIcon,
          groupLabel,
          `ovl_${leaf ?? '0'}`,
          STAT_SOURCE_BADGE_ICONS.overloadTriangle,
          `过载 Lv.${leaf ?? '0'}`,
          entry.value,
        );
      } else if (sub === 'colItem') {
        const colName = String(entry.meta?.colName ?? '');
        const colDb = COLLECTIBLE_DATABASE[colName as keyof typeof COLLECTIBLE_DATABASE];
        collector.addChild(
          entry.stat,
          groupKey,
          modeIcon,
          groupLabel,
          `col_${colName}`,
          colDb?.icon ?? modeIcon,
          `收藏品 · ${colDb?.nameZh ?? colName}`,
          entry.value,
        );
      } else if (sub === 'colSet') {
        const setId = String(entry.meta?.setId ?? '');
        const setNameZh = getCollectibleSetNameZh(setId);
        collector.addChild(
          entry.stat,
          `col_set_${setId}`,
          DAMAGE_CALC_ICONS.collectibleLegendChest,
          `收藏品套装 · ${setNameZh}`,
          `tech_${mode}`,
          modeIcon,
          `联动 · ${modeName}`,
          entry.value,
        );
      }
      continue;
    }

    if (domain === 'guild' && sub) {
      if (sub === 'turf') {
        const turfStat = String(entry.meta?.stat ?? entry.stat) as TurfStatKey;
        const idx = typeof entry.meta?.idx === 'number' ? entry.meta.idx : 0;
        const roman = TURF_ROMAN_NUMERALS[idx] ?? String(idx + 1);
        const slotLabel = TURF_SLOT_LABELS[turfStat] ?? turfStat;
        const icon =
          turfStat === 'lme1Damage'
            ? DAMAGE_CALC_ICONS.turfLme1Damage
            : turfStat === 'lme2Damage'
              ? DAMAGE_CALC_ICONS.turfLme2Damage
              : turfStat === 'atkEquipPercent'
                ? DAMAGE_CALC_ICONS.turfAtkEquip
                : DAMAGE_CALC_ICONS.turfAtkHero;
        collector.addFlat(
          entry.stat,
          `guild_turf_${turfStat}_${idx}`,
          icon,
          `领地·${slotLabel} ${roman}`,
          entry.value,
        );
      } else if (sub === 'evoTree') {
        const nodeId = String(entry.meta?.nodeId ?? '');
        const nodeName = EVO_TREE_NODES[nodeId]?.name ?? nodeId;
        collector.addFlat(
          entry.stat,
          `guild_evo_${nodeId}`,
          DAMAGE_CALC_ICONS.statAtkPercent,
          `进化树·${nodeName}`,
          entry.value,
        );
      }
      continue;
    }

    if (domain === 'mounts') {
      const activeMountId = entry.meta?.activeMountId ? String(entry.meta.activeMountId) : undefined;
      const mountId = entry.meta?.mountId ? String(entry.meta.mountId) : activeMountId;
      const groupDisplay = getMountDisplay(activeMountId);
      const childDisplay = getMountDisplay(mountId);
      const childKey = mountId ?? 'mounts';
      collector.addChild(
        entry.stat,
        'mounts',
        groupDisplay.icon,
        groupDisplay.label,
        childKey,
        childDisplay.icon,
        childDisplay.label,
        entry.value,
        { pinFirst: Boolean(entry.meta?.isActive) },
      );
      continue;
    }

    if (domain === 'externalBaseStats') {
      collector.addFlat(
        entry.stat,
        'externalBaseStats',
        DAMAGE_CALC_ICONS.statAtkPercent,
        '截图识别 / 手动校准',
        entry.value,
      );
      continue;
    }

    if (domain === 'lmeStatsOverrides') {
      const gm = String(entry.meta?.gameMode ?? 'lme');
      const isDebuff = gm === 'lme2' && entry.value < 0;
      collector.addFlat(
        entry.stat,
        isDebuff ? 'lme2Debuff' : 'lmeStatsOverrides',
        DAMAGE_CALC_ICONS.testament,
        isDebuff ? '远征对战减益' : '远征词条加成',
        entry.value,
      );
      continue;
    }

    if (domain === 'extraContributors') {
      const id = String(entry.meta?.id ?? '');
      const labelZh = String(entry.meta?.labelZh ?? id);
      collector.addFlat(
        entry.stat,
        `extra_${id}`,
        DAMAGE_CALC_ICONS.statDamageDealt,
        labelZh,
        entry.value,
      );
      continue;
    }

    if (domain === 'gear') {
      const slot = String(entry.meta?.slot ?? 'Weapon') as GearSlotType;
      const gearId = String(entry.meta?.gearId ?? '');
      const gearDisp = getGearDisplay(slot, loadout, totalChaosStars);
      const groupKey = `gear_${slot}`;

      if (sub === 'base') {
        if (gearId === 'Twisting Belt' && !twistingBeltBaseHandled) {
          twistingBeltBaseHandled = true;
          collector.addChild(
            'chaosBeltBoost',
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            'base_flux',
            gearDisp.icon,
            '基础波动 (90%~160%)',
            25,
            { digits: 1 },
          );
        }
        if (GEAR_SKIP_STATIC_KEYS.has(entry.stat)) continue;
        if (gearId === 'Moonscar Bracer' && entry.stat === 'ssGlovesLaser') {
          collector.addChild(
            'ssGlovesLaser',
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            'base_laser',
            gearDisp.icon,
            '基础蓄能',
            entry.value,
            { detailText: '100% × 0.5 = 50%' },
          );
        } else {
          collector.addChild(
            entry.stat,
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            'base',
            gearDisp.icon,
            '基础词条',
            entry.value,
          );
        }
      } else if (sub && sub in GEAR_TIER_LABELS) {
        const lv = Number(entry.meta?.lv ?? leaf ?? 0);
        if (gearId === 'Twisting Belt' && sub === 'baseAf' && lv === 1 && entry.stat === 'minEnergyFlux') {
          collector.addChild(
            'chaosBeltBoost',
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            'af_1',
            gearDisp.icon,
            '神铸1 (-10%~+20%)',
            5,
            { digits: 1 },
          );
          continue;
        }
        if (gearId === 'Twisting Belt' && sub === 'baseAf' && lv === 3 && entry.stat === 'maxEnergyFlux') {
          collector.addChild(
            'chaosBeltBoost',
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            'af_3',
            gearDisp.icon,
            '神铸3 (上限+20%)',
            10,
            { digits: 1 },
          );
          continue;
        }
        if (GEAR_SKIP_STATIC_KEYS.has(entry.stat)) continue;
        if (gearId === 'Moonscar Bracer' && sub === 'v' && lv === 4 && entry.stat === 'ssGlovesLaser') {
          collector.addChild(
            'ssGlovesLaser',
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            'v4_laser',
            gearDisp.icon,
            '破4',
            entry.value,
            { detailText: '30% × 0.5 = 15%' },
          );
          continue;
        }
        collector.addChild(
          entry.stat,
          groupKey,
          gearDisp.icon,
          gearDisp.label,
          `${sub}_${lv}`,
          gearDisp.icon,
          `${GEAR_TIER_LABELS[sub]}${lv}`,
          entry.value,
        );
      } else if (sub === 'colSet' || sub === 'colSetFallback') {
        const setId = String(entry.meta?.setId ?? '');
        const sIdx = Number(entry.meta?.sIdx ?? 0);
        const setLabel = `收藏品套装 · ${getCollectibleSetNameZh(setId)}`;
        if (entry.stat === 'maxEnergyFlux' && gearId === 'Twisting Belt') {
          collector.addChild(
            'chaosBeltBoost',
            `col_set_${setId}`,
            DAMAGE_CALC_ICONS.collectibleLegendChest,
            setLabel,
            `gear_${slot}`,
            gearDisp.icon,
            `联动 · ${gearDisp.label} (上限+${Number(entry.value.toFixed(1))}%)`,
            entry.value / 2,
            { digits: 1 },
          );
        } else if (!GEAR_SKIP_STATIC_KEYS.has(entry.stat)) {
          collector.addChild(
            entry.stat,
            `col_set_${setId}`,
            DAMAGE_CALC_ICONS.collectibleLegendChest,
            setLabel,
            sub === 'colSetFallback' ? `gear_${slot}` : `gear_${slot}_${sIdx}`,
            gearDisp.icon,
            `联动 · ${gearDisp.label}`,
            entry.value,
          );
        }
      } else if (sub === 'colItem') {
        const colId = String(entry.meta?.colId ?? '');
        const stars = Number(entry.meta?.stars ?? 0);
        const scale = Number(entry.meta?.scale ?? 1);
        const colDb = COLLECTIBLE_DATABASE[colId as keyof typeof COLLECTIBLE_DATABASE];
        const colLabel = `${colDb?.nameZh ?? colId} (${stars}★${scale > 1 ? ' ×1.33' : ''})`;
        if (entry.stat === 'maxEnergyFlux' && gearId === 'Twisting Belt') {
          collector.addChild(
            'chaosBeltBoost',
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            `col_${colId}`,
            colDb?.icon ?? gearDisp.icon,
            colLabel,
            entry.value / 2,
            { digits: 1 },
          );
        } else if (!GEAR_SKIP_STATIC_KEYS.has(entry.stat)) {
          collector.addChild(
            entry.stat,
            groupKey,
            gearDisp.icon,
            gearDisp.label,
            `col_${colId}`,
            colDb?.icon ?? gearDisp.icon,
            colLabel,
            entry.value,
          );
        }
      } else if (sub === 'supSource' || sub === 'supGravity') {
        if (GEAR_SKIP_STATIC_KEYS.has(entry.stat)) continue;
        const stars = Number(entry.meta?.stars ?? 0);
        const isSource = sub === 'supSource';
        collector.addChild(
          entry.stat,
          groupKey,
          gearDisp.icon,
          gearDisp.label,
          isSource ? 'sup_source' : 'sup_gravity',
          isSource ? DAMAGE_CALC_ICONS.collectibleSupremeSource : DAMAGE_CALC_ICONS.collectibleSupremeGravity,
          `${isSource ? '终极无限源' : '失重奇点'} (${stars}★)`,
          entry.value,
        );
      }
      continue;
    }

    if (domain === 'dynamic') {
      if (entry.stat === 'ssMiscPath') continue;
      if (sub === 'ssNeckElaineXenoRes') {
        collector.addFlat(
          'xenoResMultiplier',
          'ssNeckElaineXenoRes',
          DAMAGE_CALC_ICONS.gearJudgmentNecklace,
          '神罚项链 × 伊狑',
          entry.value,
        );
      } else if (sub === 'metaliaSynergy') {
        collector.addFlat(
          entry.stat,
          'metaliaSynergy',
          DAMAGE_CALC_ICONS.heroMetalia,
          '美塔莉娅（协同）',
          entry.value,
        );
      } else if (sub === 'metaliaNeckAmp') {
        collector.addChild(
          entry.stat,
          'gear_Necklace',
          DAMAGE_CALC_ICONS.gearJudgmentNecklace,
          '神罚项链',
          'metalia_amp',
          DAMAGE_CALC_ICONS.gearJudgmentNecklace,
          '协同增幅',
          entry.value,
        );
      } else if (sub === 'ssNeckAdrenaline') {
        collector.addFlat(
          'adrenaline',
          'ssNeckAdrenaline',
          DAMAGE_CALC_ICONS.gearJudgmentNecklace,
          '神罚项链（+20%增幅）',
          entry.value,
        );
      } else if (sub === 'ssNeckWeakspot') {
        collector.addFlat(
          'joeyWeakSpot',
          'ssNeckWeakspot',
          DAMAGE_CALC_ICONS.gearJudgmentNecklace,
          '神罚项链（弱点增幅）',
          entry.value,
        );
      } else if (sub === 'gear_Necklace_armor_synergy') {
        collector.addChild(
          entry.stat,
          'gear_Necklace',
          DAMAGE_CALC_ICONS.gearJudgmentNecklace,
          '神罚项链',
          'armor_synergy',
          DAMAGE_CALC_ICONS.gearEvervoidArmor,
          '永寂战甲 永5联动',
          entry.value,
        );
      } else if (sub === 'colSet_Boots_dyn') {
        const bootsDisp = getGearDisplay('Boots', loadout, totalChaosStars);
        const setLabel = `收藏品套装 · ${getCollectibleSetNameZh('Conduct Experiments')}`;
        collector.addChild(
          entry.stat,
          'col_set_Conduct Experiments',
          DAMAGE_CALC_ICONS.collectibleLegendChest,
          setLabel,
          'gear_Boots_dyn',
          bootsDisp.icon,
          `联动 · ${bootsDisp.label}`,
          entry.value,
        );
      } else if (sub === 'colSet_Weapon_c2') {
        const wDisp = getGearDisplay('Weapon', loadout, totalChaosStars);
        const setLabel = `收藏品套装 · ${getCollectibleSetNameZh('Summon the Stand-in!')}`;
        collector.addChild(
          entry.stat,
          'col_set_Summon the Stand-in!',
          DAMAGE_CALC_ICONS.collectibleLegendChest,
          setLabel,
          'gear_Weapon_c2',
          wDisp.icon,
          `联动 · ${wDisp.label} 混2`,
          entry.value,
        );
      } else if (sub === 'transmute_dmg' || sub === 'transmute_eff') {
        const slot = String(entry.meta?.slot ?? 'Weapon') as GearSlotType;
        const xLv = Number(entry.meta?.xLv ?? 0);
        const gDisp = getGearDisplay(slot, loadout, totalChaosStars);
        collector.addChild(
          entry.stat,
          `gear_${slot}`,
          gDisp.icon,
          gDisp.label,
          sub,
          DAMAGE_CALC_ICONS.afTransmute,
          `异星神炼 (${xLv}★)`,
          entry.value,
        );
      } else if (sub?.startsWith('gear_Gloves_')) {
        const gDisp = getGearDisplay('Gloves', loadout, totalChaosStars);
        const ck = sub.slice('gear_Gloves_'.length);
        const labels: Record<string, string> = {
          dyn_e1: '永1 · 100%暴击联动',
          dyn_e3: '永3 · 130%暴击联动',
          dyn_e5: '永5 · 150%暴击联动',
          dyn_x8: '神炼8 · 170%暴击联动',
          dyn_v4: '破4',
          dyn_c6: '混6',
        };
        collector.addChild(
          entry.stat,
          'gear_Gloves',
          gDisp.icon,
          gDisp.label,
          ck,
          gDisp.icon,
          labels[ck] ?? ck,
          entry.value,
        );
      } else if (sub?.startsWith('gear_Boots_')) {
        const bDisp = getGearDisplay('Boots', loadout, totalChaosStars);
        const ck = sub.slice('gear_Boots_'.length);
        const labels: Record<string, string> = {
          dyn_c6: '混6',
          dyn_c10: '混10',
          dyn_x8: '神炼8',
          dyn_x9: '神炼9',
        };
        collector.addChild(
          entry.stat,
          'gear_Boots',
          bDisp.icon,
          bDisp.label,
          ck,
          bDisp.icon,
          labels[ck] ?? ck,
          entry.value,
        );
      } else if (sub?.startsWith('gear_Weapon_')) {
        const wDisp = getGearDisplay('Weapon', loadout, totalChaosStars);
        const ck = sub.slice('gear_Weapon_'.length);
        if (ck === 'dyn_cfp24_neck') {
          collector.addChild(
            entry.stat,
            'gear_Weapon',
            wDisp.icon,
            wDisp.label,
            ck,
            DAMAGE_CALC_ICONS.gearJudgmentNecklace,
            '混24 × 神罚项链',
            entry.value,
          );
        } else if (ck === 'dyn_heirloom') {
          collector.addChild(
            entry.stat,
            'gear_Weapon',
            wDisp.icon,
            wDisp.label,
            ck,
            DAMAGE_CALC_ICONS.collectibleLegendChest,
            '传世红3★联动',
            entry.value,
          );
        } else {
          const count10 = Number(entry.meta?.count10 ?? 0);
          const labels: Record<string, string> = {
            dyn_x8: '神炼8',
            dyn_cfp9: '混9',
            dyn_cfp39_r: '混39（异构融合）',
            dyn_cfp39_l: '混39（异构融合）',
            dyn_cfp39_o: '混39（异构融合）',
            dyn_cfp48: '混48（创星融合）',
            dyn_cfp51: '混51（破灭淬炼）',
            dyn_cfp54: `混54（${count10}件混10）`,
          };
          collector.addChild(
            entry.stat,
            'gear_Weapon',
            wDisp.icon,
            wDisp.label,
            ck,
            wDisp.icon,
            labels[ck] ?? ck,
            entry.value,
          );
        }
      }
      continue;
    }
  }

  for (const [statKey, rawItems] of colItemsTree.entries()) {
    const items = rawItems.filter((c) => Math.abs(c.value) >= EPS);
    if (items.length === 0) continue;
    items.sort((a, b) => b.value - a.value);
    const sum = items.reduce((acc, c) => acc + c.value, 0);
    collector.addPrebuiltGroup(statKey, {
      key: 'collectible_items',
      icon: DAMAGE_CALC_ICONS.collectibleSupremeSource,
      label: '单品收藏品',
      value: sum,
      valueText: formatSignedPct(sum),
      children: items,
    });
  }

  for (const [statKey, map] of colCustomSetsTree.entries()) {
    const items = Array.from(map.values()).filter((c) => Math.abs(c.value) >= EPS);
    if (items.length === 0) continue;
    const sum = items.reduce((acc, c) => acc + c.value, 0);
    collector.addPrebuiltGroup(statKey, {
      key: 'collectible_custom_sets',
      icon: DAMAGE_CALC_ICONS.collectibleSupremeChoiceChest,
      label: '自定义收藏组',
      value: sum,
      valueText: formatSignedPct(sum),
      children: items,
    });
  }
}

const EE_SKILL_NAME_ZH: Record<string, string> = {
  Laceration: '裂伤',
  'Laceration: Dull Edge': '裂伤·钝锋',
  'Laceration: Energy Drain': '裂伤·枯能',
  'Laceration: Imbalance': '裂伤·失调',
  'Laceration: Armor Shatter': '裂伤·裂甲',
  'Divine Fire': '神火',
  'Divine Fire: Dull Edge': '神火·钝锋',
  'Divine Fire: Energy Drain': '神火·枯能',
  'Divine Fire: Imbalance': '神火·失调',
  'Divine Fire: Armor Shatter': '神火·裂甲',
  Headhunter: '猎首',
  'Headhunter: Dull Edge': '猎首·钝锋',
  'Headhunter: Energy Drain': '猎首·枯能',
  'Headhunter: Imbalance': '猎首·失调',
  'Headhunter: Armor Shatter': '猎首·裂甲',
  'Xeno Pet': '异宠',
  'Xeno Pet: Dull Edge': '异宠·钝锋',
  'Xeno Pet: Energy Drain': '异宠·枯能',
  'Xeno Pet: Imbalance': '异宠·失调',
  'Xeno Pet: Armor Shatter': '异宠·裂甲',
  Transmute: '神炼',
  'Transmute: Dull Edge': '神炼·钝锋',
  'Transmute: Energy Drain': '神炼·枯能',
  'Transmute: Imbalance': '神炼·失调',
  'Transmute: Armor Shatter': '神炼·裂甲',
  'Laceration: Headhunter': '裂伤·猎首',
  'Divine Fire: Headhunter': '神火·猎首',
  'Headhunter: Transmute': '猎首·神炼',
  'Xeno Pet: Transmute': '异宠·神炼',
  'Knowledge is Power': '知识就是力量',
  'Death Towards Life': '向死而生',
  'Breath of Fresh Air': '焕然一新',
  'Treasure Hunter': '寻宝猎人',
  'Major Fortune': '鸿运当头',
};

function resolveEeAffixDisplay(
  slotIdx: number,
  choiceIdx: number,
  fallbackName: string,
  eeOmnipower?: string,
): { label: string; icon: string } {
  const allAffixes = Object.values(EE_AFFIX_DB) as EeAffixDef[];
  const matched =
    slotIdx === 1 && eeOmnipower
      ? allAffixes.find((a) => a.slot === 1 && a.omnipowerKey === eeOmnipower)
      : allAffixes.find((a) => a.slot === slotIdx && a.choiceIdx === choiceIdx);
  if (matched) {
    return {
      label: `回响词条（${matched.nameZh}）`,
      icon: resolveEeAffixIconPath(matched),
    };
  }
  const zhName = EE_SKILL_NAME_ZH[fallbackName] ?? fallbackName;
  return {
    label: `回响词条（${zhName}）`,
    icon: '/game-assets/modes/echo/affix-icon-02.png',
  };
}

function getPetDisplay(petId?: string): { label: string; icon: string } {
  if (petId && isXenoPetId(petId)) {
    const def = XENO_PET_DATABASE[petId];
    return {
      label: def.nameZh,
      icon: def.icon,
    };
  }
  return {
    label: '异宠',
    icon: DAMAGE_CALC_ICONS.xenoPetCore,
  };
}

function getMountDisplay(mountId?: string): { label: string; icon: string } {
  if (mountId && isMountId(mountId)) {
    const def = MOUNT_DATABASE[mountId];
    return {
      label: def.nameZh,
      icon: def.iconPath,
    };
  }
  return {
    label: '载具',
    icon: DAMAGE_CALC_ICONS.mountCore,
  };
}

function getGearDisplay(
  slot: GearSlotType,
  loadout: LoadoutMap,
  totalChaosStars: number,
): { label: string; icon: string } {
  const state = loadout[slot];
  return {
    label: resolveDamageCalcGearDisplayName(state.gearId, totalChaosStars),
    icon: resolveDamageCalcGearIconPath(state.gearId, totalChaosStars),
  };
}

interface MutableGroupBucket {
  key: string;
  icon: string;
  label: string;
  digits: number;
  pinnedFirstKey?: string;
  children: Map<string, StatSourceItem>;
}

class GroupedSourceCollector {
  private readonly stats = new Map<string, Map<string, MutableGroupBucket>>();

  addChild(
    statKey: string,
    groupKey: string,
    groupIcon: string,
    groupLabel: string,
    childKey: string,
    childIcon: string,
    childLabel: string,
    value: number | undefined,
    opts?: { digits?: number; detailText?: string; pinFirst?: boolean },
  ): void {
    if (value === undefined || !Number.isFinite(value) || Math.abs(value) < EPS) return;
    const digits = opts?.digits ?? 2;
    let statMap = this.stats.get(statKey);
    if (!statMap) {
      statMap = new Map<string, MutableGroupBucket>();
      this.stats.set(statKey, statMap);
    }
    let group = statMap.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        icon: groupIcon,
        label: groupLabel,
        digits,
        children: new Map<string, StatSourceItem>(),
      };
      statMap.set(groupKey, group);
    }
    if (opts?.pinFirst) {
      group.pinnedFirstKey = childKey;
    }
    const existing = group.children.get(childKey);
    if (existing) {
      existing.value += value;
      existing.valueText = formatSignedPct(existing.value, digits);
      if (opts?.detailText && !existing.detailText) {
        existing.detailText = opts.detailText;
      }
    } else {
      group.children.set(childKey, {
        key: childKey,
        icon: childIcon,
        label: childLabel,
        value,
        valueText: formatSignedPct(value, digits),
        detailText: opts?.detailText,
      });
    }
  }

  addFlat(
    statKey: string,
    key: string,
    icon: string,
    label: string,
    value: number | undefined,
    opts?: { digits?: number; detailText?: string },
  ): void {
    this.addChild(statKey, key, icon, label, key, icon, label, value, opts);
  }

  addPrebuiltGroup(statKey: string, item: StatSourceItem): void {
    if (Math.abs(item.value) < EPS && (!item.children || item.children.length === 0)) return;
    let statMap = this.stats.get(statKey);
    if (!statMap) {
      statMap = new Map<string, MutableGroupBucket>();
      this.stats.set(statKey, statMap);
    }
    const bucket: MutableGroupBucket = {
      key: item.key,
      icon: item.icon,
      label: item.label,
      digits: 2,
      children: new Map<string, StatSourceItem>(),
    };
    if (item.children && item.children.length > 0) {
      for (const ch of item.children) {
        bucket.children.set(ch.key, ch);
      }
    } else {
      bucket.children.set(item.key, item);
    }
    statMap.set(item.key, bucket);
  }

  addStatMapToGroup(
    groupKey: string,
    groupIcon: string,
    groupLabel: string,
    childKey: string,
    childIcon: string,
    childLabel: string,
    stats: Partial<Record<StatKey, number>> | undefined,
    skipKeys?: ReadonlySet<string>,
    scale = 1,
  ): void {
    if (!stats) return;
    for (const [k, v] of Object.entries(stats)) {
      if (skipKeys?.has(k)) continue;
      if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v * scale) < EPS) continue;
      this.addChild(k, groupKey, groupIcon, groupLabel, childKey, childIcon, childLabel, v * scale);
    }
  }

  addStatMapFlat(
    sourceKey: string,
    icon: string,
    label: string,
    stats: Partial<Record<StatKey, number>> | undefined,
    skipKeys?: ReadonlySet<string>,
  ): void {
    this.addStatMapToGroup(sourceKey, icon, label, sourceKey, icon, label, stats, skipKeys);
  }

  toAttributionMap(): StatAttributionMap {
    const result: StatAttributionMap = {};
    for (const [statKey, groupMap] of this.stats.entries()) {
      const topItems: StatSourceItem[] = [];
      for (const group of groupMap.values()) {
        const children = Array.from(group.children.values()).filter(
          (c) => Math.abs(c.value) >= EPS || (c.children && c.children.length > 0),
        );
        if (children.length === 0) continue;
        if (group.pinnedFirstKey) {
          const pinIdx = children.findIndex((c) => c.key === group.pinnedFirstKey);
          if (pinIdx > 0) {
            const [pinned] = children.splice(pinIdx, 1);
            children.unshift(pinned);
          }
        }
        // 折叠子项保持自然进阶顺序（过载 1→18、谐振 100→15000、永→破→混→神炼），不再按数值大小重排
        if (children.length === 1 && !(children[0].children && children[0].children.length > 0)) {
          const only = children[0];
          const label =
            only.label === group.label || only.key === group.key
              ? group.label
              : `${group.label} · ${only.label}`;
          const useChildBadgeIcon =
            only.icon === STAT_SOURCE_BADGE_ICONS.overloadTriangle ||
            only.icon === STAT_SOURCE_BADGE_ICONS.legendPartHex;
          topItems.push({
            key: `${group.key}__${only.key}`,
            icon: useChildBadgeIcon ? only.icon : group.icon || only.icon,
            label,
            value: only.value,
            valueText: only.valueText,
            detailText: only.detailText,
          });
        } else {
          const sum = children.reduce((acc, c) => acc + c.value, 0);
          if (Math.abs(sum) < EPS && children.every((c) => Math.abs(c.value) < EPS)) continue;
          topItems.push({
            key: group.key,
            icon: group.icon,
            label: group.label,
            value: sum,
            valueText: formatSignedPct(sum, group.digits),
            children,
          });
        }
      }
      if (topItems.length === 0) continue;
      topItems.sort((a, b) => b.value - a.value);
      result[statKey] = topItems;
    }
    return result;
  }
}

function getCollectibleSetNameZh(setId: string): string {
  return COLLECTIBLE_SETS[setId as CollectibleSetId]?.nameZh ?? setId;
}

/**
 * 为「属性明细」每一条可叠加属性生成支持折叠分组的来源拆解列表（单数据源：直接消费引擎 StatTracer）。
 */
export function buildStatAttributionMap(
  loadout: LoadoutMap,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  _finalStats?: FinalStatsSnapshot,
): StatAttributionMap {
  const collector = new GroupedSourceCollector();
  const statTracer = new StatTraceCollector();
  const breakdown = evaluateLoadout(loadout, ctx, statTracer);

  traceToCollector(statTracer.entries, collector, loadout, breakdown.totalChaosStars);

  const effCd = breakdown.finalStats.cooldownReduction ?? 1;
  if (effCd > 1) {
    collector.addFlat(
      'cooldownReduction',
      'techCooldown',
      DAMAGE_CALC_ICONS.passiveEnergyCube,
      '冷却缩减（能量块/科技）',
      (effCd - 1) * 100,
      { digits: 1 },
    );
  }

  return collector.toAttributionMap();
}

/**
 * 为带 `[XX% 触发]` 标签的 7 个属性生成触发概率来源拆解与持续时间/间隔计算说明。
 */
export function buildUptimeAttributionMap(
  loadout: LoadoutMap,
  ctx: CombatContext = DEFAULT_COMBAT_CONTEXT,
  finalStats?: FinalStatsSnapshot,
): UptimeAttributionMap {
  const uptimeTracer = new StatTraceCollector();
  const breakdown = evaluateLoadout(loadout, ctx, uptimeTracer);
  const rt = resolveCombatRuntime(ctx);
  const profile = ctx.accountProfile;
  const fs = finalStats ?? breakdown.finalStats;

  const skillsRecord: Record<string, boolean> = { ...(profile?.skills ?? {}) };
  if (ctx.activeSkills) {
    for (const s of ctx.activeSkills) {
      if (!(s in skillsRecord)) skillsRecord[s] = true;
    }
  }

  const buckets = new Map<string, StatSourceItem[]>();
  const pushUptime = (
    statKey: string,
    key: string,
    icon: string,
    label: string,
    pctValue: number,
    detailText?: string,
  ) => {
    if (!Number.isFinite(pctValue) || Math.abs(pctValue) < EPS) return;
    let list = buckets.get(statKey);
    if (!list) {
      list = [];
      buckets.set(statKey, list);
    }
    list.push({
      key,
      icon,
      label,
      value: pctValue,
      valueText: pctValue >= 0 ? `+${Number(pctValue.toFixed(2))}%` : `${Number(pctValue.toFixed(2))}%`,
      detailText,
    });
  };

  // 1. 显式基础触发率
  if (ctx.baseChilledUptime) {
    pushUptime('chilled', 'ctx_base', DAMAGE_CALC_ICONS.statChilled, '基础面板', ctx.baseChilledUptime * 100);
  }
  if (ctx.basePoisonedUptime) {
    pushUptime('poisoned', 'ctx_base', DAMAGE_CALC_ICONS.statPoisoned, '基础面板', ctx.basePoisonedUptime * 100);
  }
  if (ctx.baseWeakenedUptime) {
    pushUptime('weakened', 'ctx_base', DAMAGE_CALC_ICONS.statWeakened, '基础面板', ctx.baseWeakenedUptime * 100);
  }
  if (ctx.baseLacerationUptime) {
    pushUptime('laceration', 'ctx_base', DAMAGE_CALC_ICONS.statLaceration, '基础面板', ctx.baseLacerationUptime * 100);
  }
  if (ctx.baseDivineFireUptime) {
    pushUptime('divineFire', 'ctx_base', DAMAGE_CALC_ICONS.statDivineFire, '基础面板', ctx.baseDivineFireUptime * 100);
  }

  // 2. 护盾来源列表 + 破坏者徽记复活时间轴扣减
  if (loadout.Belt.gearId === 'Stardust Sash') {
    pushUptime('shieldDamage', 'shield_belt', DAMAGE_CALC_ICONS.gearStardustSash, '星辰束腰（永恒充能护盾）', 100, '局内常驻提供护盾覆盖');
  }
  if (loadout.Armor.gearId === 'Evervoid Armor') {
    pushUptime('shieldDamage', 'shield_armor', DAMAGE_CALC_ICONS.gearEvervoidArmor, '永寂战甲（护盾生成）', 100, '提供常驻护盾覆盖');
  }
  if (loadout.Gloves.gearId === 'Moonscar Bracer') {
    pushUptime('shieldDamage', 'shield_gloves', DAMAGE_CALC_ICONS.gearMoonscarBracer, '月殇护手（护盾生成）', 100, '攻击/充能稳定维持护盾');
  }
  if (loadout.Boots.gearId === 'Glacial Warboots') {
    pushUptime('shieldDamage', 'shield_boots', DAMAGE_CALC_ICONS.gearGlacialWarboots, '冰霜战靴（护盾机制）', 100, '配合护盾全程生效');
  }
  if (
    loadout.Belt.gearId !== 'Stardust Sash' &&
    loadout.Armor.gearId !== 'Evervoid Armor' &&
    loadout.Gloves.gearId !== 'Moonscar Bracer' &&
    loadout.Boots.gearId !== 'Glacial Warboots'
  ) {
    pushUptime(
      'shieldDamage',
      'base_shield',
      DAMAGE_CALC_ICONS.statShieldDamage,
      '基础护盾覆盖',
      100,
      `整场 ${MATCH_DURATION}s 默认全程覆盖`,
    );
  }

  if (loadout.Necklace.gearId === 'Voidwaker Emblem') {
    pushUptime(
      'voidNeckBoost',
      'base_void_neck',
      DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
      '破坏者徽记基础',
      100,
      `整场 ${MATCH_DURATION}s 基础全程覆盖`,
    );
    const lastRevive = rt.revives.length > 0 ? rt.revives[rt.revives.length - 1] : 0;
    if (!rt.isVenato && lastRevive > 0) {
      for (const entry of uptimeTracer.entries) {
        if (entry.path[0] !== 'dynamic') continue;
        if (entry.path[1] === 'voidNeckShieldOffset' && Math.abs(entry.value) > EPS) {
          pushUptime(
            'shieldDamage',
            'revive_shield_offset',
            DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
            '复活空窗期扣减',
            entry.value * 100,
            `末次复活 ${lastRevive}s / 无敌 ${REVIVAL_INV_DURATION}s / 坚韧 ${TOUGHENED_DURATION}s / 狂热 ${ZEALOT_DURATION}s`,
          );
        } else if (entry.path[1] === 'voidNeckBoostOffset' && Math.abs(entry.value) > EPS) {
          const hasSSArmor3 = Boolean(entry.meta?.hasSSArmor3);
          pushUptime(
            'voidNeckBoost',
            hasSSArmor3 ? 'revive_void_offset_ss' : 'revive_void_offset',
            hasSSArmor3 ? DAMAGE_CALC_ICONS.gearEvervoidArmor : DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
            hasSSArmor3 ? '永寂永3减半后复活扣减' : '复活压血空窗期扣减',
            entry.value * 100,
            hasSSArmor3
              ? `末次复活 ${lastRevive}s ÷ ${MATCH_DURATION}s × 50%`
              : `末次复活 ${lastRevive}s ÷ ${MATCH_DURATION}s 折算`,
          );
        }
      }
    }
  }

  // 3. 装备静态触发（神罚项链虚弱、冰霜战靴冰缓、SS武器混30虚弱）
  if (loadout.Necklace.gearId === 'Judgment Necklace') {
    pushUptime(
      'weakened',
      'gear_neck',
      DAMAGE_CALC_ICONS.gearJudgmentNecklace,
      '神罚项链',
      100,
      '常驻施加虚弱状态',
    );
  }
  if (loadout.Boots.gearId === 'Glacial Warboots') {
    pushUptime(
      'chilled',
      'gear_boots',
      DAMAGE_CALC_ICONS.gearGlacialWarboots,
      '冰霜战靴',
      100,
      '常驻施加冰缓状态',
    );
  }
  const totalChaosStars = calcTotalChaosStars(loadout);
  if (loadout.Weapon.gearId === 'Twin Lance' && totalChaosStars >= 30) {
    const wName = resolveDamageCalcGearDisplayName('Twin Lance', totalChaosStars);
    const wIcon = resolveDamageCalcGearIconPath('Twin Lance', totalChaosStars);
    pushUptime('weakened', 'weapon_cfp30', wIcon, `${wName} · 混30（狂乱切割）`, 100, '累计攻击命中后常驻施加虚弱');
  }

  // 4. 特工触发（去掉「特工 · 」前缀，含时间与间隔公式）
  const heroesMap = profile?.heroes ?? {};
  const meta = profile?.meta;
  const mainHero = meta?.mainHero;
  const synergyEnabled = Boolean(meta?.synergy);
  const rawTeamwork = normalizeTeamworkList(meta?.teamwork).filter((id) => id !== mainHero);
  const slotCap = mainHero ? calcTeamworkSlotCount(heroesMap[mainHero]?.stars ?? 0) : rawTeamwork.length;
  const teamwork = rawTeamwork.slice(0, slotCap);
  const teamworkSet = new Set<string>(teamwork);

  const nezhaStars = heroesMap.Nezha?.stars ?? 0;
  if (nezhaStars >= 7 && (mainHero === 'Nezha' || teamworkSet.has('Nezha'))) {
    const nIcon = getSurvivorAvatarPath('Nezha');
    pushUptime(
      'divineFire',
      'hero_nezha_7',
      nIcon,
      '哪吒（7★）',
      25,
      `持续 5s ÷ 间隔 ${EMBER_INTERVAL}s = 25%`,
    );
    if (nezhaStars >= 12) {
      pushUptime(
        'divineFire',
        'hero_nezha_12',
        nIcon,
        '哪吒（12★）',
        25,
        `间隔缩半至 ${EMBER_INTERVAL / 2}s：5s ÷ ${EMBER_INTERVAL / 2}s = 50%（+25%）`,
      );
    }
  }

  const lokiStars = heroesMap.Loki?.stars ?? 0;
  if (lokiStars >= 7 && (mainHero === 'Loki' || teamworkSet.has('Loki'))) {
    const lIcon = getSurvivorAvatarPath('Loki');
    const mult = nezhaStars >= 12 ? 2 : 1;
    const interval = nezhaStars >= 12 ? EMBER_INTERVAL / 2 : EMBER_INTERVAL;
    pushUptime(
      'divineFire',
      'hero_loki_7',
      lIcon,
      '洛基（7★）',
      12.5 * mult,
      `持续 2.5s ÷ 间隔 ${interval}s = ${12.5 * mult}%`,
    );
    if (lokiStars >= 10) {
      pushUptime(
        'divineFire',
        'hero_loki_10',
        lIcon,
        '洛基（10★）',
        12.5 * mult,
        `持续 2.5s ÷ 间隔 ${interval}s = +${12.5 * mult}%`,
      );
    }
  }

  const taloxaStars = heroesMap.Taloxa?.stars ?? 0;
  if (mainHero === 'Taloxa' && taloxaStars > 0) {
    pushUptime('laceration', 'hero_taloxa_main', getSurvivorAvatarPath('Taloxa'), '塔洛莎（主战）', 100, '主战技能常驻触发裂伤');
  } else if (teamworkSet.has('Taloxa')) {
    const ok =
      (taloxaStars >= 7 && (skillsRecord['Rocket Mode'] || skillsRecord.Rocket)) ||
      (taloxaStars >= 8 && skillsRecord['Laser Mode']) ||
      (taloxaStars >= 10 && (skillsRecord['Drone Mode'] || skillsRecord.Drone));
    if (ok) {
      pushUptime('laceration', 'hero_taloxa_tw', getSurvivorAvatarPath('Taloxa'), '塔洛莎（连携）', 100, '对应科技激活后常驻触发裂伤');
    }
  }

  const leoStars = heroesMap.Leonardo?.stars ?? 0;
  if (leoStars >= 7 && (mainHero === 'Leonardo' || teamworkSet.has('Leonardo'))) {
    pushUptime('laceration', 'hero_leo', getSurvivorAvatarPath('Leonardo'), '莱昂纳多（7★）', 100, '7★以上常驻触发裂伤');
  }
  if (teamworkSet.has('Raphael')) {
    pushUptime('laceration', 'hero_raph', getSurvivorAvatarPath('Raphael'), '拉斐尔（连携）', 25, '持续 5s ÷ 间隔 20s = 25%');
  }
  if (teamworkSet.has('Michelangelo')) {
    pushUptime('laceration', 'hero_mike', getSurvivorAvatarPath('Michelangelo'), '米开朗基罗（连携）', 25, '持续 5s ÷ 间隔 20s = 25%');
  }

  if (synergyEnabled) {
    const harmony = calcHarmonyLevels(heroesMap, mainHero, meta?.harmonyL, meta?.harmonyR);
    const checkHarmony = (slotHero: string | undefined, lv: number, sideLabel: string) => {
      if (!slotHero || lv <= 0) return;
      if (slotHero === 'Metalia') {
        const icon = getSurvivorAvatarPath('Metalia');
        if (lv >= 4) {
          pushUptime('poisoned', `harm_${sideLabel}`, icon, `同调${sideLabel}（美塔莉娅 4级）`, 100, '4级后中毒常驻 100%');
          pushUptime('weakened', `harm_${sideLabel}`, icon, `同调${sideLabel}（美塔莉娅 4级）`, 100, '4级后虚弱常驻 100%');
          pushUptime('chilled', `harm_${sideLabel}`, icon, `同调${sideLabel}（美塔莉娅 4级）`, 100, '4级后冰缓常驻 100%');
        } else {
          const pct = (1 / 9) * 100;
          const formula = '持续 2s ÷ 间隔 18s ≈ 11.11%';
          pushUptime('poisoned', `harm_${sideLabel}`, icon, `同调${sideLabel}（美塔莉娅 ${lv}级）`, pct, formula);
          pushUptime('weakened', `harm_${sideLabel}`, icon, `同调${sideLabel}（美塔莉娅 ${lv}级）`, pct, formula);
          pushUptime('chilled', `harm_${sideLabel}`, icon, `同调${sideLabel}（美塔莉娅 ${lv}级）`, pct, formula);
        }
      } else if (slotHero === 'Joey' && lv >= 3) {
        pushUptime(
          'weakened',
          `harm_${sideLabel}`,
          getSurvivorAvatarPath('Joey'),
          `同调${sideLabel}（乔伊 ${lv}级）`,
          (5 / 8) * 100,
          '持续 5s ÷ 间隔 8s = 62.5%',
        );
      }
    };
    checkHarmony(meta?.harmonyL, harmony.leftLevel, '左槽');
    checkHarmony(meta?.harmonyR, harmony.rightLevel, '右槽');
  }

  // 5. 异宠触发
  const activePetId = profile?.xenoPets?.active?.petId;
  if (activePetId === 'Puffo') {
    const def = XENO_PET_DATABASE.Puffo;
    pushUptime('poisoned', 'pet_puffo', def.icon, def.nameZh, 100, '持续 5s ÷ 间隔 5s = 100%');
    pushUptime('weakened', 'pet_puffo', def.icon, def.nameZh, 100, '持续 5s ÷ 间隔 5s = 100%');
  } else if (activePetId === 'King Blizzblast') {
    const def = XENO_PET_DATABASE['King Blizzblast'];
    pushUptime('chilled', 'pet_blizz', def.icon, def.nameZh, 100, '持续 5s ÷ 间隔 5s = 100%');
  } else if (activePetId === 'Nutjob') {
    const def = XENO_PET_DATABASE.Nutjob;
    pushUptime('weakened', 'pet_nutjob', def.icon, def.nameZh, 100, '常驻施加虚弱');
  }

  // 6. 科技配件触发（逐配件逐谐振档位，含能量扩散器 4/16 -> 5/16 -> 7/16 -> 7/12 折算）
  const deployedTechItems = collectDeployedTechItems(profile?.techs ?? {});
  for (let i = 0; i < deployedTechItems.length; i++) {
    const item = deployedTechItems[i];
    if (item.requiredSkill && !skillsRecord[item.requiredSkill]) continue;
    if (!skillsRecord[item.mode]) continue;
    const dbEntry = getTechModeDatabaseEntry(item.techId, item.mode);
    const rawEntry = getTechModeRawEntry(item.techId, item.mode);
    if (!dbEntry) continue;

    const modeIcon = getTechModeIconPath(item.mode);
    const modeName = TECH_MODE_LABELS_ZH[item.mode] ?? item.mode;

    const rarStats = dbEntry.deployedRarity[item.rarity];
    if (rarStats) {
      if (rarStats.chilledUptime) pushUptime('chilled', `tech_rar_${item.mode}`, modeIcon, `${modeName}（品质）`, rarStats.chilledUptime * 100, '品质解锁常驻触发');
      if (rarStats.poisonedUptime) pushUptime('poisoned', `tech_rar_${item.mode}`, modeIcon, `${modeName}（品质）`, rarStats.poisonedUptime * 100, '品质解锁常驻触发');
      if (rarStats.weakenedUptime) pushUptime('weakened', `tech_rar_${item.mode}`, modeIcon, `${modeName}（品质）`, rarStats.weakenedUptime * 100, '品质解锁常驻触发');
      if (rarStats.lacerationUptime) pushUptime('laceration', `tech_rar_${item.mode}`, modeIcon, `${modeName}（品质）`, rarStats.lacerationUptime * 100, '品质解锁常驻触发');
    }

    const depResRaw = rawEntry?.deployedResonance;
    if (depResRaw) {
      const resLevels = Object.keys(depResRaw)
        .map(Number)
        .filter((lv) => Number.isFinite(lv) && lv <= item.resonance)
        .sort((a, b) => a - b);
      for (const lv of resLevels) {
        const rStats = depResRaw[lv];
        if (!rStats) continue;
        const molotovHint =
          item.techId === 'Energy Diffuser' && lv === 200
            ? '持续 4s ÷ 间隔 16s = 25%'
            : item.techId === 'Energy Diffuser' && lv === 600
              ? '持续 +1s（5s ÷ 16s = 31.25%，+6.25%）'
              : item.techId === 'Energy Diffuser' && lv === 1650
                ? '持续 +2s（7s ÷ 16s = 43.75%，+12.5%）'
                : item.techId === 'Energy Diffuser' && lv === 2100
                  ? '间隔缩至 12s（7s ÷ 12s = 58.33%，+14.58%）'
                  : '谐振解锁常驻触发';
        if (rStats.chilledUptime) pushUptime('chilled', `tech_res_${item.mode}_${lv}`, modeIcon, `${modeName} · 谐振 ${lv}`, rStats.chilledUptime * 100, molotovHint);
        if (rStats.poisonedUptime) pushUptime('poisoned', `tech_res_${item.mode}_${lv}`, modeIcon, `${modeName} · 谐振 ${lv}`, rStats.poisonedUptime * 100, molotovHint);
        if (rStats.weakenedUptime) pushUptime('weakened', `tech_res_${item.mode}_${lv}`, modeIcon, `${modeName} · 谐振 ${lv}`, rStats.weakenedUptime * 100, molotovHint);
        if (rStats.lacerationUptime) pushUptime('laceration', `tech_res_${item.mode}_${lv}`, modeIcon, `${modeName} · 谐振 ${lv}`, rStats.lacerationUptime * 100, molotovHint);
      }
    }
  }

  // 7. 载具触发
  if (profile?.mountsConfig) {
    const mountAgg = aggregateMountStats(profile.mountsConfig, {
      externalPoisonedPercent: rt.baseStaticStats.poisoned ?? 0,
    });
    if (mountAgg.stats.chilledUptime) {
      const mDisp = getMountDisplay(profile.mountsConfig.activeMountId ?? undefined);
      pushUptime(
        'chilled',
        'mount_chilled',
        mDisp.icon,
        mDisp.label,
        mountAgg.stats.chilledUptime * 100,
        '载具技能估算覆盖 20%',
      );
    }
  }

  const META: Record<string, { label: string; icon: string; fallbackRaw: number }> = {
    shieldDamage: { label: '护盾增伤触发概率', icon: DAMAGE_CALC_ICONS.statShieldDamage, fallbackRaw: (fs.shieldDamageUptime ?? 1) * 100 },
    poisoned: { label: '中毒触发概率', icon: DAMAGE_CALC_ICONS.statPoisoned, fallbackRaw: (fs.poisonedUptime ?? 0) * 100 },
    weakened: { label: '虚弱触发概率', icon: DAMAGE_CALC_ICONS.statWeakened, fallbackRaw: (fs.weakenedUptime ?? 0) * 100 },
    chilled: { label: '冰缓触发概率', icon: DAMAGE_CALC_ICONS.statChilled, fallbackRaw: (fs.chilledUptime ?? 0) * 100 },
    laceration: { label: '裂伤触发概率', icon: DAMAGE_CALC_ICONS.statLaceration, fallbackRaw: (fs.lacerationUptime ?? 0) * 100 },
    divineFire: { label: '神火触发概率', icon: DAMAGE_CALC_ICONS.statDivineFire, fallbackRaw: (fs.divineFireUptime ?? 0) * 100 },
    voidNeckBoost: { label: '破坏者徽记触发概率', icon: DAMAGE_CALC_ICONS.gearVoidwakerEmblem, fallbackRaw: (fs.voidNeckBoostUptime ?? 1) * 100 },
  };

  const out: UptimeAttributionMap = {};
  for (const [statKey, metaInfo] of Object.entries(META)) {
    const sources = buckets.get(statKey) ?? [];
    sources.sort((a, b) => b.value - a.value);
    const rawPercent =
      sources.length > 0
        ? sources.reduce((acc, s) => acc + s.value, 0)
        : metaInfo.fallbackRaw;
    const effectivePercent = Math.min(100, Math.max(0, rawPercent));
    out[statKey] = {
      statKey,
      label: metaInfo.label,
      icon: metaInfo.icon,
      rawPercent,
      effectivePercent,
      sources,
    };
  }

  return out;
}

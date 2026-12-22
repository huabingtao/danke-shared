import {
  COLLECTIBLE_DATABASE,
  type CollectibleId,
} from '../constants/collectible-database';
import { WHITELISTED_GEARS, type WhitelistedGearId } from '../constants/gear-whitelist';
import type { SurvivorHeroId } from '../constants/hero-database';
import type { ActiveSkillId, PassiveSkillId, TechModeId } from '../constants/tech-database';

/**
 * 伤害计算器全量资产真源路径字典（统一指向 danke-assets `/game-assets/...`）。
 * 消费端按各自运行环境拼接前缀：
 * - Web: `resolveAssetUrl(path)`
 * - Miniapp: `resolveDankeIconUrl(path, { assetsBaseUrl })`
 */
/**
 * 属性来源明细专用 UI 徽章令牌（在展示组件中直接渲染与科技配件区一致的红六边形 / 红三角）。
 */
export const STAT_SOURCE_BADGE_ICONS = {
  /** 传奇科技配件红色六边形（用于谐振词条行） */
  legendPartHex: 'badge:legend-hex',
  /** 科技过载红色三角形 ▲（用于所有过载词条行） */
  overloadTriangle: 'badge:overload-tri',
} as const;

export const DAMAGE_CALC_ICONS = {
  // 装备基础图标（SS + S 白名单）
  gearTwinLance: '/game-assets/equipments/ss/ss-weapon-twin-lance.png',
  gearTwinLanceChaos1: '/game-assets/equipments/ss/ss-weapon-twin-lance-chaos-s1-s4.png',
  gearTwinLanceChaos2: '/game-assets/equipments/ss/ss-weapon-twin-lance-axe.png',
  gearTwinLanceChaos3: '/game-assets/equipments/ss/ss-weapon-twin-lance-scythe.png',
  gearTwinLanceChaos4: '/game-assets/equipments/ss/ss-weapon-twin-lance-dual-blades.png',
  gearTwinLanceChaos5: '/game-assets/equipments/ss/ss-weapon-twin-lance-fire-sword.png',
  gearTwinLanceChaos6: '/game-assets/equipments/ss/ss-weapon-twin-lance-chaos-s5.png',
  gearArmorOfQuietus: '/game-assets/equipments/s-grade/chaos-armor-of-quietus.png',
  gearEvervoidArmor: '/game-assets/equipments/ss/ss-armor-evervoid.png',
  gearJudgmentNecklace: '/game-assets/equipments/ss/ss-necklace-judgment.png',
  gearStardustSash: '/game-assets/equipments/ss/ss-belt-stardust-sash.png',
  gearMoonscarBracer: '/game-assets/equipments/ss/ss-gloves-moonscar.png',
  gearGlacialWarboots: '/game-assets/equipments/ss/ss-boots-glacial-warboots.png',
  gearVoidwakerEmblem: '/game-assets/equipments/s-grade/voidwaker-emblem.png',
  gearVoidwakerHandguards: '/game-assets/equipments/s-grade/voidwaker-handguards.png',
  gearTwistingBelt: '/game-assets/equipments/s-grade/chaos-twisting-belt.png',
  gearEternalSuit: '/game-assets/equipments/s-grade/eternal-suit.png',
  gearVoidwakerTreads: '/game-assets/equipments/s-grade/voidwaker-treads.png',

  // 神铸/融合/神炼星级徽章与通用图标
  afBase: '/game-assets/ui-common/af-base.png',
  afEternal: '/game-assets/ui-common/af-eternal.png',
  afVoid: '/game-assets/ui-common/af-void.png',
  afChaos: '/game-assets/ui-common/af-chaos.png',
  afTransmute: '/game-assets/ui-common/af-transmute.png',
  tierEternalLightchaser: '/game-assets/equipments/s-grade/eternal-lightchaser.png',
  tierVoidPower: '/game-assets/equipments/s-grade/void-power.png',
  cfp: '/game-assets/ui-common/chaos-fusion-power.png',
  redStar: '/game-assets/ui-common/red-star.png',

  // 核心与消耗品
  relicCore: '/game-assets/items/cores/relic-core.png',
  transmuteCore: '/game-assets/items/cores/transmute-core.png',
  coreEternal: '/game-assets/items/consumables/eternal-core.png',
  coreVoid: '/game-assets/items/consumables/void-core.png',
  coreChaos: '/game-assets/items/consumables/chaos-core.png',
  testament: '/game-assets/items/consumables/expedition-testament.png',

  // 场景与回响 Boss
  monsterBoss: '/game-assets/ui-common/stat-monster-boss.png',
  echoMainIcon: '/game-assets/modes/echo/echo-main-icon.png',
  bossBoar: '/game-assets/modes/echo/boss-boar.png',
  bossShark: '/game-assets/modes/echo/boss-shark.png',
  bossMechascout: '/game-assets/modes/echo/boss-mechascout.png',
  bossSoldier: '/game-assets/modes/echo/boss-soldier.png',
  affixGoodPerk: '/game-assets/modes/echo/affix-good-perk.png',
  affixMixPerk: '/game-assets/modes/echo/affix-mix-perk.png',
  affixIcon01: '/game-assets/modes/echo/affix-icon-01.png',
  affixIcon02: '/game-assets/modes/echo/affix-icon-02.png',
  affixIcon03: '/game-assets/modes/echo/affix-icon-03.png',
  affixIcon04: '/game-assets/modes/echo/affix-icon-04.png',
  affixIcon05: '/game-assets/modes/echo/affix-icon-05.png',

  // 结果面板词条与属性图标
  statAtk: '/game-assets/pets/skills/xeno-passive-final-atk.png',
  statAtkPercent: '/game-assets/pets/skills/xeno-passive-atk-pct.png',
  statCritRate: '/game-assets/pets/skills/pet-skills-0.png',
  statCritDamage: '/game-assets/pets/skills/pet-skills-1.png',
  statSkillDamage: '/game-assets/pets/skills/pet-skills-2.png',
  statVulnerability: '/game-assets/skills/debuffs/vulnerability.png',
  statShieldDamage: '/game-assets/pets/skills/xeno-passive-shield-dmg.png',
  statPoisoned: '/game-assets/pets/skills/xeno-passive-poison-dmg.png',
  statWeakened: '/game-assets/pets/skills/xeno-passive-weak-dmg.png',
  statChilled: '/game-assets/pets/skills/xeno-passive-chill.png',
  statLaceration: '/game-assets/skills/debuffs/laceration.png',
  statDivineFire: '/game-assets/skills/debuffs/divine-fire.png',
  statCooldownReduction: '/game-assets/ui-common/stat-cooldown-reduction.png',
  statXenoResonance: '/game-assets/pets/skills/xeno-resonance.png',
  skillBeamGun: '/game-assets/skills/active/beam-gun.png',
  statDamageDealt: '/game-assets/ui-common/stat-damage-dealt.png',
  statDamageBoss: '/game-assets/ui-common/stat-damage-boss.png',
  guildMain: '/game-assets/modes/guild/guild-main-icon.png',
  guildEmblem: '/game-assets/modes/guild/guild-emblem.png',
  guildCoin: '/game-assets/modes/guild/guild-coin-icon.png',
  turfAtkEquip: '/game-assets/modes/guild/turf-atk-equip.png',
  turfAtkHero: '/game-assets/modes/guild/turf-atk-hero.png',
  turfLme1Damage: '/game-assets/modes/guild/turf-lme1-damage.png',
  turfLme2Damage: '/game-assets/modes/guild/turf-lme2-damage.png',
  equipTab: '/game-assets/ui-common/equip-tab-icon.png',
  statShieldUp: '/game-assets/ui-common/stat-shield-up.png',
  statShieldPercent: '/game-assets/ui-common/stat-shield-percent.png',

  // 全 6 位 S 特工主/被动技能真实图标（SSOT）
  skillMasterYangPassive: '/game-assets/agents/skills/master-yang-passive.png',
  skillMasterYangBalance: '/game-assets/agents/skills/yin-yang-balance.png',
  skillMetaliaPassive: '/game-assets/agents/skills/metalia-passive.png',
  skillMetaliaHarmony: '/game-assets/agents/skills/metalia-harmony.png',
  skillMetaliaWrath: '/game-assets/agents/skills/metalia-wrath.png',
  skillMetaliaTritone: '/game-assets/agents/skills/tritone-performance.png',
  skillJoeyPassive: '/game-assets/agents/skills/joey-passive.png',
  skillJoeyWeakspot: '/game-assets/agents/skills/joey-weakspot.png',
  skillJoeyDuel: '/game-assets/agents/skills/joey-duel.png',
  skillJoeyDuelDance: '/game-assets/agents/skills/joey-duel-dance.png',
  skillJoeyRiftstar: '/game-assets/agents/skills/riftstar-rip.png',
  skillTaloxaPassive: '/game-assets/agents/skills/taloxa-passive.png',
  skillTaloxaSync: '/game-assets/agents/skills/chain-sync.png',
  skillTaloxaOverload: '/game-assets/agents/skills/taloxa-overload.png',
  skillVenatoPassive: '/game-assets/agents/skills/venato-passive.png',
  skillVenatoBloodthirst: '/game-assets/agents/skills/bloodthirst-pact.png',
  skillVenatoAdrenaline: '/game-assets/agents/skills/venato-adrenaline.png',
  skillVenatoAdrenalineEvolved: '/game-assets/agents/skills/venato-adrenaline-e.png',
  skillElainePassive: '/game-assets/agents/skills/elaine-passive.png',
  skillElaineResonance: '/game-assets/agents/skills/bestial-resonance.png',
  skillElaineWildSense: '/game-assets/agents/skills/elaine-wild-sense.png',
  skillElaineWolfclaw: '/game-assets/agents/skills/elaine-wolfclaw.png',
  skillElaineWolfclaw2: '/game-assets/agents/skills/elaine-wolfclaw-2.png',

  // 异星神炼状态与技能触发条件图标
  statusChilled: '/game-assets/skills/debuffs/status-chilled.png',
  statusPoisoned: '/game-assets/skills/debuffs/status-poisoned.png',
  statusWeakened: '/game-assets/skills/debuffs/status-weakened.png',
  skillTwinLanceE: '/game-assets/skills/active/starforge.png',
  skillTwinLanceV: '/game-assets/skills/active/havoc.png',
  skillDroneE: '/game-assets/accessories/parts/twinborn-drone.png',
  skillLightningE: '/game-assets/accessories/parts/twin-lightning.png',
  skillDurianE: '/game-assets/skills/active/twinborn-caltrops.png',
  skillDrillShotE: '/game-assets/accessories/parts/twin-drill.png',
  skillGuardianE: '/game-assets/accessories/parts/twinborn-guardian.png',
  skillLaserE: '/game-assets/accessories/parts/twin-laser.png',
  skillMolotovE: '/game-assets/accessories/parts/twinborn-molotov.png',
  skillIceArrow: '/game-assets/skills/active/ice-arrow.png',
  expBean: '/game-assets/ui-common/exp-bean.png',
  lv20Badge: '/game-assets/ui-common/lv20-badge.png',
  mineCrystal: '/game-assets/items/consumables/lunar-mine-crystal.png',

  // 科技配件与谐振芯片图标（全量 PNG 真源）
  resonanceChip: '/game-assets/accessories/chips/resonance-chip.png',
  techResonanceEnergy: '/game-assets/accessories/icon-resonance.png',
  techOverload: '/game-assets/accessories/icon-overload.png',
  techLegendPart: '/game-assets/items/chests/legend-part-choice-pack.png',
  // 载具核心、传奇载具碎片与传奇零件图标
  mountCore: '/game-assets/items/cores/mount-core.png',
  mountLegendShard: '/game-assets/items/shards/legend-vehicle-shard.png',
  mountLegendShardChoiceChest: '/game-assets/items/chests/legend-mount-shard-choice-chest.png',
  mountLegendPart: '/game-assets/items/chests/legend-component-choice-pack.png',
  techTwinbornDrone: '/game-assets/accessories/parts/twinborn-drone.png',
  techTwinbornForcefield: '/game-assets/accessories/parts/twin-forcefield.png',
  techTwinbornRocket: '/game-assets/accessories/parts/twin-missile.png',
  techTwinbornDrill: '/game-assets/accessories/parts/twin-drill.png',
  techTwinbornSoccer: '/game-assets/accessories/parts/quantum-bot-soccer.png',
  techTwinbornDurian: '/game-assets/accessories/parts/quantum-bot-durian.png',
  techTwinbornLightning: '/game-assets/accessories/parts/twin-lightning.png',
  techTwinbornBoomerang: '/game-assets/accessories/parts/twinborn-boomerang.png',
  techTwinbornLaser: '/game-assets/accessories/parts/twin-laser.png',
  techTwinbornGuardian: '/game-assets/accessories/parts/twinborn-guardian.png',
  techTwinbornMolotov: '/game-assets/accessories/parts/twinborn-molotov.png',
  techTwinbornBrick: '/game-assets/accessories/parts/twinborn-brick.png',
  techEnergyDiffuser: '/game-assets/accessories/parts/energy-diffuser.png',
  techHiMaintainer: '/game-assets/accessories/parts/hi-maintainer.png',
  techPrecisionDevice: '/game-assets/accessories/parts/precision-device.png',
  techAntimatterGenerator: '/game-assets/accessories/parts/antimatter-generator.png',

  // 局内主动技能与形态角标图标（双生形态统一使用双生超武图标，普通技能使用原版超武图标）
  activeSkillDrone: '/game-assets/skills/active/twinborn-destroyer.png',
  activeSkillForcefield: '/game-assets/skills/active/twinborn-force-barrier.png',
  activeSkillRocket: '/game-assets/skills/active/twinborn-blaster-sharkmaw-gun.png',
  activeSkillDrill: '/game-assets/skills/active/twinborn-frostfire-dualist.png',
  activeSkillSoccer: '/game-assets/skills/active/twinborn-quantum-ball.png',
  activeSkillDurian: '/game-assets/skills/active/twinborn-caltrops.png',
  activeSkillLightning: '/game-assets/skills/active/twinborn-maelstrom.png',
  activeSkillBoomerang: '/game-assets/skills/active/twinborn-magvolt-fang.png',
  activeSkillLaser: '/game-assets/skills/active/twinborn-death-ray.png',
  activeSkillGuardian: '/game-assets/skills/active/twinborn-defender.png',
  activeSkillMolotov: '/game-assets/skills/active/twinborn-fuel-spray.png',
  activeSkillBrick: '/game-assets/skills/active/twinborn-1-ton-iron.png',
  activeSkillBaseDrone: '/game-assets/skills/active/destroyer.png',
  activeSkillBaseRocket: '/game-assets/skills/active/sharkmaw-gun.png',
  activeSkillBaseDrill: '/game-assets/skills/active/whistling-arrow.png',
  activeSkillBaseMolotov: '/game-assets/skills/active/fuel-barrel.png',

  // 局内 5 项被动技能官方图标
  passiveEnergyCube: '/game-assets/skills/passive/energy-cube.png',
  passiveHpBullet: '/game-assets/skills/passive/hi-power-bullet.png',
  passiveExoBracer: '/game-assets/skills/passive/exo-bracer.png',
  passiveAmmoThruster: '/game-assets/skills/passive/ammo-thruster.png',
  passiveHeFuel: '/game-assets/skills/passive/he-fuel.png',

  // 特工核心、碎片与矩阵图标（全量 PNG 真源）
  survivorAwakeningCore: '/game-assets/items/cores/survivor-awakening-core.png',
  sSurvivorShard: '/game-assets/items/shards/s-survivor-shard.png',
  spSurvivorOmniShard: '/game-assets/items/shards/sp-survivor-omni-shard.png',
  matrixEnergy: '/game-assets/items/consumables/matrix-energy.png',

  // 收藏品消耗品与宝箱图标（全量 PNG 真源）
  collectibleBasicHeart: '/game-assets/collectibles/epic/collector-s-heart.png',
  collectibleHeart: '/game-assets/items/consumables/advanced-collector-s-heart.png',
  collectibleDeconstructor: '/game-assets/items/consumables/legend-collectible-deconstructor.png',
  collectibleLegendShard: '/game-assets/items/shards/random-legend-collectible-shard.png',
  collectibleEpicShard: '/game-assets/items/shards/random-epic-collectible-shard.png',
  collectibleLegendChest: '/game-assets/items/chests/legend-collectible-chest.png',
  collectibleEpicChest: '/game-assets/items/chests/epic-collectible-chest.png',
  collectibleSupremeChoiceChest: '/game-assets/items/chests/supreme-collectible-choice-chest.png',
  collectibleSupremeSource: '/game-assets/collectibles/supreme/ultimate-infinite-source.png',
  collectibleSupremeGravity: '/game-assets/collectibles/supreme/zero-gravity-singularity.png',

  // 异世宠物核心、觉醒水晶、头像与技能图标（全量 PNG 真源）
  xenoPetCore: '/game-assets/items/cores/xeno-pet-core.png',
  xenoAwakeningCrystal: '/game-assets/items/consumables/awakening-crystal.png',
  petCapy: '/game-assets/pets/avatars/capybara.png',
  petCrucker: '/game-assets/pets/avatars/clucker.png',
  petPuffo: '/game-assets/pets/avatars/puffo.png',
  petKingBlizzblast: '/game-assets/pets/avatars/snow-king.png',
  petNutjob: '/game-assets/pets/avatars/nutjob.png',
  petGourmeow: '/game-assets/pets/avatars/gourmeow.png',
  petUmbralSoul: '/game-assets/pets/avatars/umbral-soul.png',
  xenoSkillResChance: '/game-assets/pets/skills/xeno-passive-trigger-rate.png',
  xenoSkillResDamage: '/game-assets/pets/skills/xeno-passive-dmg-up.png',
  xenoSkillShieldDamage: '/game-assets/pets/skills/xeno-passive-shield-dmg.png',
  xenoSkillPoisoned: '/game-assets/pets/skills/xeno-passive-poison-dmg.png',
  xenoSkillWeakened: '/game-assets/pets/skills/xeno-passive-weak-dmg.png',
  xenoSkillChilled: '/game-assets/pets/skills/xeno-passive-chill.png',
  xenoSkillAtkPercent: '/game-assets/pets/skills/xeno-passive-atk-pct.png',
  xenoSkillSyncRate: '/game-assets/pets/skills/xeno-sync-rate.png',

  // 特工头像图标
  heroVenato: '/game-assets/agents/avatars/venato.png',
  heroTaloxa: '/game-assets/agents/avatars/taloxa.png',
  heroElaine: '/game-assets/agents/avatars/elaine.png',
  heroMasterYang: '/game-assets/agents/avatars/master-yang.png',
  heroMetalia: '/game-assets/agents/avatars/metallia.png',
  heroJoey: '/game-assets/agents/avatars/joey.png',
  heroRaphael: '/game-assets/agents/avatars/raphael.png',
  heroLeonardo: '/game-assets/agents/avatars/leonardo.png',
  heroLoki: '/game-assets/agents/avatars/loki.png',
  heroNezha: '/game-assets/agents/avatars/nezha.png',
  heroVulcan: '/game-assets/agents/avatars/vulcan.png',
  heroDonatello: '/game-assets/agents/avatars/donatello.png',
  heroMichelangelo: '/game-assets/agents/avatars/michelangelo.png',
  heroSplinter: '/game-assets/agents/avatars/splinter.png',
  heroApril: '/game-assets/agents/avatars/april.png',
  heroCommon: '/game-assets/agents/avatars/common.png',
  heroKing: '/game-assets/agents/avatars/king.png',
  heroTsukuyomi: '/game-assets/agents/avatars/tsukuyomi.png',
  heroCatnips: '/game-assets/agents/avatars/catnips.png',
  heroWorm: '/game-assets/agents/avatars/worm.png',
  heroWesson: '/game-assets/agents/avatars/wesson.png',
  heroYelena: '/game-assets/agents/avatars/yelena.png',
  heroSpongebob: '/game-assets/agents/avatars/sponge-bob-square-pants.png',
  heroPatrick: '/game-assets/agents/avatars/patrick.png',
  heroSandy: '/game-assets/agents/avatars/sandy.png',
  heroSquidward: '/game-assets/agents/avatars/squidward-tentacles.png',
} as const;

const TWIN_LANCE_TIER_ICONS = [
  DAMAGE_CALC_ICONS.gearTwinLance,
  DAMAGE_CALC_ICONS.gearTwinLanceChaos1,
  DAMAGE_CALC_ICONS.gearTwinLanceChaos2,
  DAMAGE_CALC_ICONS.gearTwinLanceChaos3,
  DAMAGE_CALC_ICONS.gearTwinLanceChaos4,
  DAMAGE_CALC_ICONS.gearTwinLanceChaos5,
  DAMAGE_CALC_ICONS.gearTwinLanceChaos6,
] as const;

const GEAR_BASE_ICON_MAP: Record<WhitelistedGearId, string> = {
  'Twin Lance': DAMAGE_CALC_ICONS.gearTwinLance,
  'Armor of Quietus': DAMAGE_CALC_ICONS.gearArmorOfQuietus,
  'Evervoid Armor': DAMAGE_CALC_ICONS.gearEvervoidArmor,
  'Judgment Necklace': DAMAGE_CALC_ICONS.gearJudgmentNecklace,
  'Voidwaker Emblem': DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
  'Stardust Sash': DAMAGE_CALC_ICONS.gearStardustSash,
  'Twisting Belt': DAMAGE_CALC_ICONS.gearTwistingBelt,
  'Moonscar Bracer': DAMAGE_CALC_ICONS.gearMoonscarBracer,
  'Voidwaker Handguards': DAMAGE_CALC_ICONS.gearVoidwakerHandguards,
  'Glacial Warboots': DAMAGE_CALC_ICONS.gearGlacialWarboots,
};

export type DamageCalcTierKey = 'e' | 'v' | 'c' | 'x' | 'baseAf';

/**
 * 装备星级轨道图标映射（供小程序端星级条消费，保持单源 .png）
 */
export const DAMAGE_CALC_TIER_ICONS: Record<DamageCalcTierKey, string> = {
  e: DAMAGE_CALC_ICONS.afEternal,
  v: DAMAGE_CALC_ICONS.afVoid,
  c: DAMAGE_CALC_ICONS.cfp,
  x: DAMAGE_CALC_ICONS.afTransmute,
  baseAf: DAMAGE_CALC_ICONS.afBase,
};

const TWIN_LANCE_TIER_NAMES = [
  '双绝枪',
  '混沌之风',
  '神罚之斧',
  '切月镰刀',
  '能量双刀',
  '终极圣剑',
  '终极圣剑',
] as const;

/**
 * 解析 SS 武器按全局混沌总星数每 9 星进化对应的形态名称
 */
export function resolveTwinLanceMorphName(totalChaosStars = 0): string {
  const tier = Math.min(6, Math.max(0, Math.floor(totalChaosStars / 9)));
  return TWIN_LANCE_TIER_NAMES[tier];
}

/**
 * 解析装备对应的中文展示名称（SS 武器按混沌总星数同步变形名称）
 */
export function resolveDamageCalcGearDisplayName(
  gearId: WhitelistedGearId,
  totalChaosStars = 0,
): string {
  if (gearId === 'Twin Lance') {
    return resolveTwinLanceMorphName(totalChaosStars);
  }
  return WHITELISTED_GEARS[gearId]?.shortNameZh ?? gearId;
}

/**
 * 解析装备对应的 danke-assets 规范路径（含双绝枪按混沌总星数每 9 星进化的 7 阶形态）
 */
export function resolveDamageCalcGearIconPath(
  gearId: WhitelistedGearId,
  totalChaosStars = 0
): string {
  if (gearId === 'Twin Lance') {
    const tier = Math.min(6, Math.max(0, Math.floor(totalChaosStars / 9)));
    return TWIN_LANCE_TIER_ICONS[tier];
  }
  return GEAR_BASE_ICON_MAP[gearId] ?? DAMAGE_CALC_ICONS.gearTwinLance;
}

const TECH_MODE_ICON_MAP: Record<TechModeId, string> = {
  'Drone Mode': DAMAGE_CALC_ICONS.techTwinbornDrone,
  'Forcefield Mode': DAMAGE_CALC_ICONS.techTwinbornForcefield,
  'Drill Shot Mode': DAMAGE_CALC_ICONS.techTwinbornDrill,
  'Rocket Mode': DAMAGE_CALC_ICONS.techTwinbornRocket,
  'Soccer Mode': DAMAGE_CALC_ICONS.techTwinbornSoccer,
  'Durian Mode': DAMAGE_CALC_ICONS.techTwinbornDurian,
  'Lightning Mode': DAMAGE_CALC_ICONS.techTwinbornLightning,
  'Boomerang Mode': DAMAGE_CALC_ICONS.techTwinbornBoomerang,
  'Guardian Mode': DAMAGE_CALC_ICONS.techTwinbornGuardian,
  'Laser Mode': DAMAGE_CALC_ICONS.techTwinbornLaser,
  'Brick Mode': DAMAGE_CALC_ICONS.techTwinbornBrick,
  'Molotov Mode': DAMAGE_CALC_ICONS.techTwinbornMolotov,
  Molotov: DAMAGE_CALC_ICONS.techEnergyDiffuser,
  Rocket: DAMAGE_CALC_ICONS.techHiMaintainer,
  Drone: DAMAGE_CALC_ICONS.techPrecisionDevice,
  Drill: DAMAGE_CALC_ICONS.techAntimatterGenerator,
};

const ACTIVE_SKILL_ICON_MAP: Record<ActiveSkillId, string> = {
  'Drone Mode': DAMAGE_CALC_ICONS.activeSkillDrone,
  'Forcefield Mode': DAMAGE_CALC_ICONS.activeSkillForcefield,
  'Drill Shot Mode': DAMAGE_CALC_ICONS.activeSkillDrill,
  'Rocket Mode': DAMAGE_CALC_ICONS.activeSkillRocket,
  'Soccer Mode': DAMAGE_CALC_ICONS.activeSkillSoccer,
  'Durian Mode': DAMAGE_CALC_ICONS.activeSkillDurian,
  'Lightning Mode': DAMAGE_CALC_ICONS.activeSkillLightning,
  'Boomerang Mode': DAMAGE_CALC_ICONS.activeSkillBoomerang,
  'Guardian Mode': DAMAGE_CALC_ICONS.activeSkillGuardian,
  'Laser Mode': DAMAGE_CALC_ICONS.activeSkillLaser,
  'Brick Mode': DAMAGE_CALC_ICONS.activeSkillBrick,
  'Molotov Mode': DAMAGE_CALC_ICONS.activeSkillMolotov,
  Molotov: DAMAGE_CALC_ICONS.activeSkillBaseMolotov,
  Rocket: DAMAGE_CALC_ICONS.activeSkillBaseRocket,
  Drone: DAMAGE_CALC_ICONS.activeSkillBaseDrone,
  Drill: DAMAGE_CALC_ICONS.activeSkillBaseDrill,
};

const PASSIVE_SKILL_ICON_MAP: Record<PassiveSkillId, string> = {
  'Energy Cube': DAMAGE_CALC_ICONS.passiveEnergyCube,
  'HP Bullet': DAMAGE_CALC_ICONS.passiveHpBullet,
  'Exo Bracer': DAMAGE_CALC_ICONS.passiveExoBracer,
  'Ammo Thruster': DAMAGE_CALC_ICONS.passiveAmmoThruster,
  'HE Fuel': DAMAGE_CALC_ICONS.passiveHeFuel,
};

export function getTechModeIconPath(mode: TechModeId): string {
  return TECH_MODE_ICON_MAP[mode] ?? DAMAGE_CALC_ICONS.techTwinbornDrone;
}

export function getActiveSkillIconPath(skill: ActiveSkillId): string {
  return ACTIVE_SKILL_ICON_MAP[skill] ?? DAMAGE_CALC_ICONS.activeSkillDrone;
}

export function getPassiveSkillIconPath(skill: PassiveSkillId): string {
  return PASSIVE_SKILL_ICON_MAP[skill] ?? DAMAGE_CALC_ICONS.passiveEnergyCube;
}

const SURVIVOR_AVATAR_MAP: Record<SurvivorHeroId, string> = {
  Venato: DAMAGE_CALC_ICONS.heroVenato,
  Taloxa: DAMAGE_CALC_ICONS.heroTaloxa,
  Elaine: DAMAGE_CALC_ICONS.heroElaine,
  'Master Yang': DAMAGE_CALC_ICONS.heroMasterYang,
  Metalia: DAMAGE_CALC_ICONS.heroMetalia,
  Joey: DAMAGE_CALC_ICONS.heroJoey,
  Raphael: DAMAGE_CALC_ICONS.heroRaphael,
  Leonardo: DAMAGE_CALC_ICONS.heroLeonardo,
  Loki: DAMAGE_CALC_ICONS.heroLoki,
  Nezha: DAMAGE_CALC_ICONS.heroNezha,
  Vulcan: DAMAGE_CALC_ICONS.heroVulcan,
  Donatello: DAMAGE_CALC_ICONS.heroDonatello,
  Michelangelo: DAMAGE_CALC_ICONS.heroMichelangelo,
  Splinter: DAMAGE_CALC_ICONS.heroSplinter,
  April: DAMAGE_CALC_ICONS.heroApril,
  Common: DAMAGE_CALC_ICONS.heroCommon,
  King: DAMAGE_CALC_ICONS.heroKing,
  Tsukuyomi: DAMAGE_CALC_ICONS.heroTsukuyomi,
  Catnips: DAMAGE_CALC_ICONS.heroCatnips,
  Worm: DAMAGE_CALC_ICONS.heroWorm,
  Wesson: DAMAGE_CALC_ICONS.heroWesson,
  Yelena: DAMAGE_CALC_ICONS.heroYelena,
  Spongebob: DAMAGE_CALC_ICONS.heroSpongebob,
  Patrick: DAMAGE_CALC_ICONS.heroPatrick,
  Sandy: DAMAGE_CALC_ICONS.heroSandy,
  Squidward: DAMAGE_CALC_ICONS.heroSquidward,
};

export function getSurvivorAvatarPath(heroId: SurvivorHeroId): string {
  return SURVIVOR_AVATAR_MAP[heroId] ?? DAMAGE_CALC_ICONS.heroCommon;
}

export function getCollectibleIconPath(id: CollectibleId): string {
  return COLLECTIBLE_DATABASE[id]?.icon ?? DAMAGE_CALC_ICONS.collectibleLegendChest;
}

export type SHeroId = 'Master Yang' | 'Metalia' | 'Joey' | 'Taloxa' | 'Venato' | 'Elaine';

export interface SHeroSkillCatalogEntry {
  heroId: SHeroId;
  heroNameZh: string;
  category: '觉醒主动' | '觉醒被动' | '局内主动' | '局内被动' | '星级直伤';
  nameZh: string;
  icon: string;
  evolvedIcon?: string;
  statKeys: readonly string[];
}

/**
 * 全 6 位 S 特工主动与被动技能图标及官方中文名称真源汇总表（SSOT）
 */
export const S_HERO_SKILL_CATALOG: readonly SHeroSkillCatalogEntry[] = [
  {
    heroId: 'Master Yang',
    heroNameZh: '杨大师',
    category: '觉醒主动',
    nameZh: '阴阳平衡',
    icon: DAMAGE_CALC_ICONS.skillMasterYangBalance,
    statKeys: ['harmonyYang'],
  },
  {
    heroId: 'Master Yang',
    heroNameZh: '杨大师',
    category: '觉醒被动',
    nameZh: '武魂',
    icon: DAMAGE_CALC_ICONS.skillMasterYangPassive,
    statKeys: ['critRate', 'critDamage', 'skillDamage'],
  },
  {
    heroId: 'Metalia',
    heroNameZh: '凛音',
    category: '觉醒主动',
    nameZh: '三音演奏',
    icon: DAMAGE_CALC_ICONS.skillMetaliaTritone,
    statKeys: ['harmonyMetalia'],
  },
  {
    heroId: 'Metalia',
    heroNameZh: '凛音',
    category: '觉醒被动',
    nameZh: '异常增效',
    icon: DAMAGE_CALC_ICONS.skillMetaliaPassive,
    statKeys: ['shieldDamage', 'poisoned', 'chilled'],
  },
  {
    heroId: 'Metalia',
    heroNameZh: '凛音',
    category: '局内被动',
    nameZh: '和声之力 / 乐章之怒',
    icon: DAMAGE_CALC_ICONS.skillMetaliaHarmony,
    evolvedIcon: DAMAGE_CALC_ICONS.skillMetaliaWrath,
    statKeys: ['poisoned', 'chilled'],
  },
  {
    heroId: 'Joey',
    heroNameZh: '乔伊',
    category: '觉醒主动',
    nameZh: '碎星百裂拳',
    icon: DAMAGE_CALC_ICONS.skillJoeyRiftstar,
    statKeys: ['flashriftRipEfficiency', 'flashriftRip', 'flashriftRipFinal', 'harmonyJoey'],
  },
  {
    heroId: 'Joey',
    heroNameZh: '乔伊',
    category: '觉醒被动',
    nameZh: '格斗宗师',
    icon: DAMAGE_CALC_ICONS.skillJoeyPassive,
    statKeys: ['vulnerable'],
  },
  {
    heroId: 'Joey',
    heroNameZh: '乔伊',
    category: '局内被动',
    nameZh: '决斗 / 决斗之舞 / 弱点识破',
    icon: DAMAGE_CALC_ICONS.skillJoeyWeakspot,
    evolvedIcon: DAMAGE_CALC_ICONS.skillJoeyDuelDance,
    statKeys: ['joeyWeakSpot'],
  },
  {
    heroId: 'Taloxa',
    heroNameZh: '塔洛西娅',
    category: '觉醒主动',
    nameZh: '同步链接 / 超载',
    icon: DAMAGE_CALC_ICONS.skillTaloxaSync,
    evolvedIcon: DAMAGE_CALC_ICONS.skillTaloxaOverload,
    statKeys: ['taloxaMaxSync', 'taloxaSyncLoss', 'taloxaOverloadEff', 'taloxaOverload'],
  },
  {
    heroId: 'Taloxa',
    heroNameZh: '塔洛西娅',
    category: '局内主动',
    nameZh: '光束炮',
    icon: DAMAGE_CALC_ICONS.skillBeamGun,
    statKeys: ['taloxaBeam'],
  },
  {
    heroId: 'Taloxa',
    heroNameZh: '塔洛西娅',
    category: '觉醒被动',
    nameZh: '火控专精',
    icon: DAMAGE_CALC_ICONS.skillTaloxaPassive,
    statKeys: ['laceration'],
  },
  {
    heroId: 'Venato',
    heroNameZh: '维托尔',
    category: '觉醒主动',
    nameZh: '嗜血契约 / 深红蝙蝠',
    icon: DAMAGE_CALC_ICONS.skillVenatoBloodthirst,
    statKeys: ['crimsonBat'],
  },
  {
    heroId: 'Venato',
    heroNameZh: '维托尔',
    category: '觉醒被动',
    nameZh: '背水一战',
    icon: DAMAGE_CALC_ICONS.skillVenatoPassive,
    statKeys: ['critDamage'],
  },
  {
    heroId: 'Venato',
    heroNameZh: '维托尔',
    category: '局内被动',
    nameZh: '肾上腺素 / 高效肾上腺素',
    icon: DAMAGE_CALC_ICONS.skillVenatoAdrenalineEvolved,
    evolvedIcon: DAMAGE_CALC_ICONS.skillVenatoAdrenaline,
    statKeys: ['adrenaline'],
  },
  {
    heroId: 'Elaine',
    heroNameZh: '伊狑',
    category: '觉醒主动',
    nameZh: '兽灵共鸣 / 兽性形态',
    icon: DAMAGE_CALC_ICONS.skillElaineResonance,
    statKeys: ['bestialForm'],
  },
  {
    heroId: 'Elaine',
    heroNameZh: '伊狑',
    category: '星级直伤',
    nameZh: '狼爪（3★狩猎本能 / 6★追猎）',
    icon: DAMAGE_CALC_ICONS.skillElaineWolfclaw,
    evolvedIcon: DAMAGE_CALC_ICONS.skillElaineWolfclaw2,
    statKeys: ['wolfclaw'],
  },
  {
    heroId: 'Elaine',
    heroNameZh: '伊狑',
    category: '觉醒被动',
    nameZh: '宠物亲和',
    icon: DAMAGE_CALC_ICONS.skillElainePassive,
    statKeys: ['elainePetDamage'],
  },
  {
    heroId: 'Elaine',
    heroNameZh: '伊狑',
    category: '局内被动',
    nameZh: '野性感知',
    icon: DAMAGE_CALC_ICONS.skillElaineWildSense,
    statKeys: ['xenoResMultiplier'],
  },
] as const;

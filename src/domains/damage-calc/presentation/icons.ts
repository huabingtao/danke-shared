import type { WhitelistedGearId } from '../constants/gear-whitelist';

/**
 * 伤害计算器全量资产真源路径字典（统一指向 danke-assets `/game-assets/...`）。
 * 消费端按各自运行环境拼接前缀：
 * - Web: `resolveAssetUrl(path)`
 * - Miniapp: `resolveDankeIconUrl(path, { assetsBaseUrl })`
 */
export const DAMAGE_CALC_ICONS = {
  // 装备基础图标（SS + S 白名单）
  gearTwinLance: '/game-assets/equipments/ss/ss-weapon-twin-lance.png',
  gearTwinLanceChaos1: '/game-assets/equipments/ss/ss-weapon-twin-lance-chaos-s1-s4.png',
  gearTwinLanceChaos2: '/game-assets/equipments/ss/ss-weapon-twin-lance-axe.png',
  gearTwinLanceChaos3: '/game-assets/equipments/ss/ss-weapon-twin-lance-scythe.png',
  gearTwinLanceChaos4: '/game-assets/equipments/ss/ss-weapon-twin-lance-dual-blades.png',
  gearTwinLanceChaos5: '/game-assets/equipments/ss/ss-weapon-twin-lance-fire-sword.png',
  gearTwinLanceChaos6: '/game-assets/equipments/ss/ss-weapon-twin-lance-chaos-s5.png',
  gearEvervoidArmor: '/game-assets/equipments/ss/ss-armor-evervoid.png',
  gearJudgmentNecklace: '/game-assets/equipments/ss/ss-necklace-judgment.png',
  gearStardustSash: '/game-assets/equipments/ss/ss-belt-stardust-sash.png',
  gearMoonscarBracer: '/game-assets/equipments/ss/ss-gloves-moonscar.png',
  gearGlacialWarboots: '/game-assets/equipments/ss/ss-boots-glacial-warboots.png',
  gearVoidwakerEmblem: '/game-assets/equipments/s-grade/voidwaker-emblem.png',
  gearVoidwakerHandguards: '/game-assets/equipments/s-grade/voidwaker-handguards.png',
  gearTwistingBelt: '/game-assets/equipments/s-grade/chaos-twisting-belt.png',

  // 神铸/融合/神炼星级徽章与通用图标
  afBase: '/game-assets/ui-common/af-base.png',
  afEternal: '/game-assets/ui-common/af-eternal.png',
  afVoid: '/game-assets/ui-common/af-void.png',
  afChaos: '/game-assets/ui-common/af-chaos.png',
  afTransmute: '/game-assets/ui-common/af-transmute.png',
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
  bossBoar: '/game-assets/modes/echo/boss-boar.png',
  bossShark: '/game-assets/modes/echo/boss-shark.png',
  bossMechascout: '/game-assets/modes/echo/boss-mechascout.png',
  bossSoldier: '/game-assets/modes/echo/boss-soldier.png',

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
  statDamageDealt: '/game-assets/ui-common/stat-damage-dealt.png',
  statDamageBoss: '/game-assets/ui-common/stat-damage-boss.png',
  statShieldUp: '/game-assets/ui-common/stat-shield-up.png',
  statShieldPercent: '/game-assets/ui-common/stat-shield-percent.png',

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
  'Evervoid Armor': DAMAGE_CALC_ICONS.gearEvervoidArmor,
  'Judgment Necklace': DAMAGE_CALC_ICONS.gearJudgmentNecklace,
  'Voidwaker Emblem': DAMAGE_CALC_ICONS.gearVoidwakerEmblem,
  'Stardust Sash': DAMAGE_CALC_ICONS.gearStardustSash,
  'Twisting Belt': DAMAGE_CALC_ICONS.gearTwistingBelt,
  'Moonscar Bracer': DAMAGE_CALC_ICONS.gearMoonscarBracer,
  'Voidwaker Handguards': DAMAGE_CALC_ICONS.gearVoidwakerHandguards,
  'Glacial Warboots': DAMAGE_CALC_ICONS.gearGlacialWarboots,
};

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

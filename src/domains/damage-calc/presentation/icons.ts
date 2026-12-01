import type { WhitelistedGearId } from '../constants/gear-whitelist';

/**
 * 伤害计算器全量资产真源路径字典（统一指向 danke-assets `/game-assets/...`）。
 * 消费端按各自运行环境拼接前缀：
 * - Web: `resolveAssetUrl(path)`
 * - Miniapp: `resolveDankeIconUrl(path, { assetsBaseUrl })`
 */
export const DAMAGE_CALC_ICONS = {
  // 装备基础图标（SS + S 白名单）
  gearTwinLance: '/game-assets/equipments/ss/ss-weapon-twin-lance.webp',
  gearTwinLanceChaos1: '/game-assets/equipments/ss/ss-weapon-twin-lance-chaos-s1-s4.webp',
  gearTwinLanceChaos2: '/game-assets/equipments/ss/ss-weapon-twin-lance-axe.webp',
  gearTwinLanceChaos3: '/game-assets/equipments/ss/ss-weapon-twin-lance-scythe.webp',
  gearTwinLanceChaos4: '/game-assets/equipments/ss/ss-weapon-twin-lance-dual-blades.webp',
  gearTwinLanceChaos5: '/game-assets/equipments/ss/ss-weapon-twin-lance-fire-sword.webp',
  gearTwinLanceChaos6: '/game-assets/equipments/ss/ss-weapon-twin-lance-chaos-s5.webp',
  gearEvervoidArmor: '/game-assets/equipments/ss/ss-armor-evervoid.webp',
  gearJudgmentNecklace: '/game-assets/equipments/ss/ss-necklace-judgment.webp',
  gearStardustSash: '/game-assets/equipments/ss/ss-belt-stardust-sash.webp',
  gearMoonscarBracer: '/game-assets/equipments/ss/ss-gloves-moonscar.webp',
  gearGlacialWarboots: '/game-assets/equipments/ss/ss-boots-glacial-warboots.webp',
  gearVoidwakerEmblem: '/game-assets/equipments/s-grade/voidwaker-emblem.webp',
  gearVoidwakerHandguards: '/game-assets/equipments/s-grade/voidwaker-handguards.webp',
  gearTwistingBelt: '/game-assets/equipments/s-grade/chaos-twisting-belt.webp',

  // 神铸/融合/神炼星级徽章与通用图标
  afBase: '/game-assets/ui-common/af-base.webp',
  afEternal: '/game-assets/ui-common/af-eternal.webp',
  afVoid: '/game-assets/ui-common/af-void.webp',
  afChaos: '/game-assets/ui-common/af-chaos.webp',
  afTransmute: '/game-assets/ui-common/af-transmute.webp',
  cfp: '/game-assets/ui-common/chaos-fusion-power.webp',
  redStar: '/game-assets/ui-common/red-star.webp',

  // 核心与消耗品
  relicCore: '/game-assets/items/cores/relic-core.webp',
  transmuteCore: '/game-assets/items/cores/transmute-core.webp',
  coreEternal: '/game-assets/items/consumables/eternal-core.webp',
  coreVoid: '/game-assets/items/consumables/void-core.webp',
  coreChaos: '/game-assets/items/consumables/chaos-core.webp',
  testament: '/game-assets/items/consumables/expedition-testament.webp',

  // 场景与回响 Boss
  monsterBoss: '/game-assets/ui-common/stat-monster-boss.webp',
  bossBoar: '/game-assets/modes/echo/boss-boar.webp',
  bossShark: '/game-assets/modes/echo/boss-shark.webp',
  bossMechascout: '/game-assets/modes/echo/boss-mechascout.webp',
  bossSoldier: '/game-assets/modes/echo/boss-soldier.webp',

  // 结果面板词条与属性图标
  statAtk: '/game-assets/pets/skills/xeno-passive-final-atk.webp',
  statAtkPercent: '/game-assets/pets/skills/xeno-passive-atk-pct.webp',
  statCritRate: '/game-assets/pets/skills/pet-skills-0.webp',
  statCritDamage: '/game-assets/pets/skills/pet-skills-1.webp',
  statSkillDamage: '/game-assets/pets/skills/pet-skills-2.webp',
  statVulnerability: '/game-assets/skills/debuffs/vulnerability.webp',
  statShieldDamage: '/game-assets/pets/skills/xeno-passive-shield-dmg.webp',
  statPoisoned: '/game-assets/pets/skills/xeno-passive-poison-dmg.webp',
  statWeakened: '/game-assets/pets/skills/xeno-passive-weak-dmg.webp',
  statChilled: '/game-assets/pets/skills/xeno-passive-chill.webp',
  statLaceration: '/game-assets/skills/debuffs/laceration.webp',
  statDamageDealt: '/game-assets/ui-common/stat-damage-dealt.webp',
  statDamageBoss: '/game-assets/ui-common/stat-damage-boss.webp',
  statShieldUp: '/game-assets/ui-common/stat-shield-up.webp',
  statShieldPercent: '/game-assets/ui-common/stat-shield-percent.webp',

  // 异星神炼状态与技能触发条件图标
  statusChilled: '/game-assets/skills/debuffs/status-chilled.webp',
  statusPoisoned: '/game-assets/skills/debuffs/status-poisoned.webp',
  statusWeakened: '/game-assets/skills/debuffs/status-weakened.webp',
  skillTwinLanceE: '/game-assets/skills/active/starforge.webp',
  skillTwinLanceV: '/game-assets/skills/active/havoc.webp',
  skillDroneE: '/game-assets/accessories/parts/twinborn-drone.webp',
  skillLightningE: '/game-assets/accessories/parts/twin-lightning.webp',
  skillDurianE: '/game-assets/skills/active/twinborn-caltrops.webp',
  skillDrillShotE: '/game-assets/accessories/parts/twin-drill.webp',
  skillGuardianE: '/game-assets/accessories/parts/twinborn-guardian.webp',
  skillLaserE: '/game-assets/accessories/parts/twin-laser.webp',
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

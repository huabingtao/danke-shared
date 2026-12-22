import type { EeBossKey } from './sio-database';

export interface EeAffixDef {
  /** 官方 challengeType.csv 词条 ID */
  id: number;
  /** 对应回响词条槽位 (0..3) */
  slot: 0 | 1 | 2 | 3;
  /** 对应 SIO_EE_SKILL_SLOTS[slot][choiceIdx] 下标 */
  choiceIdx: number;
  /** 仅槽位 1 超能配件词条使用：匹配 tech-eval 的 eeOmnipower 关键字 */
  omnipowerKey?: string;
  /** 官方中文词条名 */
  nameZh: string;
  /** 简洁数值效果说明 */
  effectZh: string;
}

export interface EeScheduleEntry {
  id: string;
  season: number;
  round: number;
  /** 北京时间起始时间戳（秒） */
  startTs: number;
  /** 北京时间结束时间戳（秒） */
  endTs: number;
  startDate: string;
  endDate: string;
  bossId: number;
  bossNameZh: string;
  eeBossKey: EeBossKey;
  affixIds: readonly [number, number, number, number];
}

/**
 * 回响之战组别（来源：EchoBattleSubsection2.csv + EchoBattleBoss.csv）
 * 1=见习(0词条) 2=新秀(1词条) 3=精英(2词条) 4=传说(3词条) 5=王者(4词条，含超凡/至尊王者)
 */
export type EeGroupId = 1 | 2 | 3 | 4 | 5;

export interface EeGroupOption {
  id: EeGroupId;
  label: string;
  affixCount: number;
}

export const DEFAULT_EE_GROUP: EeGroupId = 5;

export const EE_GROUPS: readonly EeGroupOption[] = [
  { id: 1, label: '见习', affixCount: 0 },
  { id: 2, label: '新秀', affixCount: 1 },
  { id: 3, label: '精英', affixCount: 2 },
  { id: 4, label: '传说', affixCount: 3 },
  { id: 5, label: '王者', affixCount: 4 },
] as const;

export function normalizeEeGroup(group?: number | null): EeGroupId {
  if (group === 1 || group === 2 || group === 3 || group === 4 || group === 5) {
    return group;
  }
  return DEFAULT_EE_GROUP;
}

export function getEeGroupAffixCount(group?: number | null): number {
  const g = normalizeEeGroup(group);
  return g - 1;
}

export function getEeAffixUnlockGroupLabel(slotIndex: number): string {
  switch (slotIndex) {
    case 0:
      return '新秀组生效';
    case 1:
      return '精英组生效';
    case 2:
      return '传说组生效';
    default:
      return '王者组生效';
  }
}

export interface ResolvedEeBossMeta {
  entry: EeScheduleEntry;
  group: EeGroupId;
  affixCount: number;
  eeBoss: EeBossKey;
  eeSkills: [number, number, number, number];
  eeOmnipower: string;
  affixes: EeAffixDef[];
  allAffixes: EeAffixDef[];
}

/**
 * 回响之战官方词条字典（来源：danke-resource challengeType.csv + Language.csv，1:1 映射 SIO_EE_SKILL_SLOTS）
 */
export const EE_AFFIX_DB: Record<number, EeAffixDef> = {
  // ===== 槽位 0：核心增伤 / 权衡词条（25 项，文案对齐 sio-tools）=====
  220101: { id: 220101, slot: 0, choiceIdx: 0, nameZh: '裂伤', effectZh: '裂伤 +50%' },
  220102: { id: 220102, slot: 0, choiceIdx: 1, nameZh: '裂伤·钝锋', effectZh: '裂伤 +80%，暴击伤害 -50%' },
  220103: { id: 220103, slot: 0, choiceIdx: 2, nameZh: '裂伤·枯能', effectZh: '裂伤 +80%，技能伤害 -50%' },
  220104: { id: 220104, slot: 0, choiceIdx: 3, nameZh: '裂伤·失调', effectZh: '裂伤 +100%，虚弱增伤 -30%，中毒增伤 -30%，冰缓增伤 -30%' },
  220105: { id: 220105, slot: 0, choiceIdx: 4, nameZh: '裂伤·裂甲', effectZh: '裂伤 +80%，护盾增伤 -40%' },

  220201: { id: 220201, slot: 0, choiceIdx: 5, nameZh: '神火', effectZh: '神火 +50%' },
  220202: { id: 220202, slot: 0, choiceIdx: 6, nameZh: '神火·钝锋', effectZh: '神火 +80%，暴击伤害 -50%' },
  220203: { id: 220203, slot: 0, choiceIdx: 7, nameZh: '神火·枯能', effectZh: '神火 +80%，技能伤害 -50%' },
  220204: { id: 220204, slot: 0, choiceIdx: 8, nameZh: '神火·失调', effectZh: '神火 +100%，虚弱增伤 -30%，中毒增伤 -30%，冰缓增伤 -30%' },
  220205: { id: 220205, slot: 0, choiceIdx: 9, nameZh: '神火·裂甲', effectZh: '神火 +80%，护盾增伤 -40%' },

  220301: { id: 220301, slot: 0, choiceIdx: 10, nameZh: '猎首', effectZh: '对 Boss 的伤害增加 +25%' },
  220302: { id: 220302, slot: 0, choiceIdx: 11, nameZh: '猎首·钝锋', effectZh: '对 Boss 的伤害增加 +40%，暴击伤害 -40%' },
  220303: { id: 220303, slot: 0, choiceIdx: 12, nameZh: '猎首·枯能', effectZh: '对 Boss 的伤害增加 +40%，技能伤害 -40%' },
  220304: { id: 220304, slot: 0, choiceIdx: 13, nameZh: '猎首·失调', effectZh: '对 Boss 的伤害增加 +50%，虚弱增伤 -30%，中毒增伤 -30%，冰缓增伤 -30%' },
  220305: { id: 220305, slot: 0, choiceIdx: 14, nameZh: '猎首·裂甲', effectZh: '对 Boss 的伤害增加 +50%，护盾增伤 -30%' },

  220401: { id: 220401, slot: 0, choiceIdx: 15, nameZh: '异宠', effectZh: '异宠增伤 +25%' },
  220402: { id: 220402, slot: 0, choiceIdx: 16, nameZh: '异宠·钝锋', effectZh: '异宠增伤 +40%，暴击伤害 -40%' },
  220403: { id: 220403, slot: 0, choiceIdx: 17, nameZh: '异宠·枯能', effectZh: '异宠增伤 +40%，技能伤害 -40%' },
  220404: { id: 220404, slot: 0, choiceIdx: 18, nameZh: '异宠·失调', effectZh: '异宠增伤 +50%，虚弱增伤 -30%，中毒增伤 -30%，冰缓增伤 -30%' },
  220405: { id: 220405, slot: 0, choiceIdx: 19, nameZh: '异宠·裂甲', effectZh: '异宠增伤 +50%，护盾增伤 -30%' },

  220501: { id: 220501, slot: 0, choiceIdx: 20, nameZh: '神炼', effectZh: '神炼 +15%' },
  220502: { id: 220502, slot: 0, choiceIdx: 21, nameZh: '神炼·钝锋', effectZh: '神炼 +30%，暴击伤害 -30%' },
  220503: { id: 220503, slot: 0, choiceIdx: 22, nameZh: '神炼·枯能', effectZh: '神炼 +30%，技能伤害 -30%' },
  220504: { id: 220504, slot: 0, choiceIdx: 23, nameZh: '神炼·失调', effectZh: '神炼 +40%，虚弱增伤 -30%，中毒增伤 -30%，冰缓增伤 -30%' },
  220505: { id: 220505, slot: 0, choiceIdx: 24, nameZh: '神炼·裂甲', effectZh: '神炼 +40%，护盾增伤 -30%' },

  // ===== 槽位 1：超能配件（对应技能 1.5 倍伤害）=====
  220040: { id: 220040, slot: 1, choiceIdx: 0, omnipowerKey: 'Brick', nameZh: '超能配件·板砖', effectZh: '板砖 技能造成1.5倍伤害' },
  220041: { id: 220041, slot: 1, choiceIdx: 0, omnipowerKey: 'Soccer', nameZh: '超能配件·足球', effectZh: '足球/双生足球 技能造成1.5倍伤害' },
  220042: { id: 220042, slot: 1, choiceIdx: 0, omnipowerKey: 'Drill', nameZh: '超能配件·钻头', effectZh: '钻头/双生钻头 技能造成1.5倍伤害' },
  220043: { id: 220043, slot: 1, choiceIdx: 0, omnipowerKey: 'Boomerang', nameZh: '超能配件·回旋镖', effectZh: '回旋镖/双生回旋镖 技能造成1.5倍伤害' },
  220044: { id: 220044, slot: 1, choiceIdx: 0, omnipowerKey: 'Molotov', nameZh: '超能配件·燃烧瓶', effectZh: '燃烧瓶 技能造成1.5倍伤害' },
  220045: { id: 220045, slot: 1, choiceIdx: 0, omnipowerKey: 'Forcefield', nameZh: '超能配件·力场', effectZh: '力场/双生力场 技能造成1.5倍伤害' },
  220046: { id: 220046, slot: 1, choiceIdx: 0, omnipowerKey: 'Rocket', nameZh: '超能配件·火箭', effectZh: '火箭/双生火箭 技能造成1.5倍伤害' },
  220047: { id: 220047, slot: 1, choiceIdx: 0, omnipowerKey: 'Drone', nameZh: '超能配件·无人机', effectZh: '无人机/双生无人机 技能造成1.5倍伤害' },
  220048: { id: 220048, slot: 1, choiceIdx: 0, omnipowerKey: 'Lightning', nameZh: '超能配件·雷电', effectZh: '雷电/双生雷电 技能造成1.5倍伤害' },
  220049: { id: 220049, slot: 1, choiceIdx: 0, omnipowerKey: 'Laser', nameZh: '超能配件·激光', effectZh: '激光发射器 技能造成1.5倍伤害' },
  220050: { id: 220050, slot: 1, choiceIdx: 0, omnipowerKey: 'Durian', nameZh: '超能配件·榴莲', effectZh: '榴莲/双生榴莲 技能造成1.5倍伤害' },
  220051: { id: 220051, slot: 1, choiceIdx: 0, omnipowerKey: 'Guardian', nameZh: '超能配件·守卫者', effectZh: '守卫者/双生守卫者 技能造成1.5倍伤害' },

  // ===== 槽位 2：联动转化 / 技能增伤（5 项）=====
  220106: { id: 220106, slot: 2, choiceIdx: 0, nameZh: '裂伤·猎首', effectZh: '每有10%对裂伤目标伤害，增加5%对首领增伤，上限30%' },
  220206: { id: 220206, slot: 2, choiceIdx: 1, nameZh: '神火·猎首', effectZh: '每有10%对神火目标伤害，增加5%对首领增伤，上限30%' },
  220306: { id: 220306, slot: 2, choiceIdx: 2, nameZh: '猎首·神炼', effectZh: '每有10%对首领增伤，增加5%对神炼增伤，上限30%' },
  220406: { id: 220406, slot: 2, choiceIdx: 3, nameZh: '异宠·神炼', effectZh: '每有10%异宠增伤，增加5%对神炼增伤，上限30%' },
  220024: { id: 220024, slot: 2, choiceIdx: 4, nameZh: '知识就是力量', effectZh: '技能伤害 +50%' },

  // ===== 槽位 3：通用增益（4 项）=====
  220058: { id: 220058, slot: 3, choiceIdx: 0, nameZh: '向死而生', effectZh: '生命值越低，伤害越高，最高20%' },
  220057: { id: 220057, slot: 3, choiceIdx: 1, nameZh: '如沐春风', effectZh: '造成伤害 +20%' },
  220059: { id: 220059, slot: 3, choiceIdx: 2, nameZh: '寻宝猎人', effectZh: '技能伤害 +100%' },
  220056: { id: 220056, slot: 3, choiceIdx: 3, nameZh: '命大福大', effectZh: '自身高于60%血量，增加30%技能伤害。若维持满血60秒，增加70%技能伤害' },
};

export interface EeSeasonSettlement {
  season: number;
  /** 北京时间结算日起始时间戳（秒） */
  startTs: number;
  /** 北京时间结算日结束时间戳（秒） */
  endTs: number;
  date: string;
}

/**
 * 回响之战官方赛季排期表（S51~S54，来源：EchoBattle.csv + EchoBattleBoss.csv 传奇组词条）
 * 每赛季 9 轮各 3 天（共 27 天），第 28 天（R10）为赛季结算日（见 EE_SEASON_SETTLEMENTS）。
 */
export const EE_BOSS_SCHEDULE: readonly EeScheduleEntry[] = [
  // Season 51 (2026-10-22 ~ 2026-11-17, 结算日 2026-11-18)
  { id: 'S51-R1', season: 51, round: 1, startTs: 1792598400, endTs: 1792857599, startDate: '2026-10-22', endDate: '2026-10-24', bossId: 20104, bossNameZh: '弹力熊', eeBossKey: 'normal', affixIds: [220101, 220040, 220106, 220056] },
  { id: 'S51-R2', season: 51, round: 2, startTs: 1792857600, endTs: 1793116799, startDate: '2026-10-25', endDate: '2026-10-27', bossId: 20267, bossNameZh: '巨野人', eeBossKey: 'normal', affixIds: [220202, 220041, 220206, 220057] },
  { id: 'S51-R3', season: 51, round: 3, startTs: 1793116800, endTs: 1793375999, startDate: '2026-10-28', endDate: '2026-10-30', bossId: 20386, bossNameZh: '双头食人魔', eeBossKey: 'normal', affixIds: [220303, 220042, 220306, 220058] },
  { id: 'S51-R4', season: 51, round: 4, startTs: 1793376000, endTs: 1793635199, startDate: '2026-10-31', endDate: '2026-11-02', bossId: 20241, bossNameZh: '暗黑机甲', eeBossKey: 'normal', affixIds: [220404, 220043, 220406, 220059] },
  { id: 'S51-R5', season: 51, round: 5, startTs: 1793635200, endTs: 1793894399, startDate: '2026-11-03', endDate: '2026-11-05', bossId: 20127, bossNameZh: '剧毒鼠皇', eeBossKey: 'normal', affixIds: [220505, 220044, 220024, 220056] },
  { id: 'S51-R6', season: 51, round: 6, startTs: 1793894400, endTs: 1794153599, startDate: '2026-11-06', endDate: '2026-11-08', bossId: 20103, bossNameZh: '杀手肖恩', eeBossKey: 'soldier', affixIds: [220102, 220045, 220106, 220057] },
  { id: 'S51-R7', season: 51, round: 7, startTs: 1794153600, endTs: 1794412799, startDate: '2026-11-09', endDate: '2026-11-11', bossId: 20271, bossNameZh: '晶体坚石虫', eeBossKey: 'normal', affixIds: [220203, 220046, 220206, 220058] },
  { id: 'S51-R8', season: 51, round: 8, startTs: 1794412800, endTs: 1794671999, startDate: '2026-11-12', endDate: '2026-11-14', bossId: 20126, bossNameZh: '科技霸主', eeBossKey: 'mechascout', affixIds: [220304, 220047, 220306, 220059] },
  { id: 'S51-R9', season: 51, round: 9, startTs: 1794672000, endTs: 1794931199, startDate: '2026-11-15', endDate: '2026-11-17', bossId: 20215, bossNameZh: '远古巨鲨', eeBossKey: 'shark', affixIds: [220405, 220048, 220406, 220056] },

  // Season 52 (2026-11-19 ~ 2026-12-15, 结算日 2026-12-16)
  { id: 'S52-R1', season: 52, round: 1, startTs: 1795017600, endTs: 1795276799, startDate: '2026-11-19', endDate: '2026-11-21', bossId: 20145, bossNameZh: '狂暴钢牙', eeBossKey: 'boar', affixIds: [220501, 220049, 220024, 220057] },
  { id: 'S52-R2', season: 52, round: 2, startTs: 1795276800, endTs: 1795535999, startDate: '2026-11-22', endDate: '2026-11-24', bossId: 20273, bossNameZh: '藤蔓捕手', eeBossKey: 'normal', affixIds: [220103, 220050, 220106, 220058] },
  { id: 'S52-R3', season: 52, round: 3, startTs: 1795536000, endTs: 1795795199, startDate: '2026-11-25', endDate: '2026-11-27', bossId: 20270, bossNameZh: '晶体岩石虫', eeBossKey: 'normal', affixIds: [220204, 220051, 220206, 220059] },
  { id: 'S52-R4', season: 52, round: 4, startTs: 1795795200, endTs: 1796054399, startDate: '2026-11-28', endDate: '2026-11-30', bossId: 20193, bossNameZh: '王牌机长', eeBossKey: 'normal', affixIds: [220305, 220040, 220306, 220056] },
  { id: 'S52-R5', season: 52, round: 5, startTs: 1796054400, endTs: 1796313599, startDate: '2026-12-01', endDate: '2026-12-03', bossId: 20214, bossNameZh: '枯藤领主', eeBossKey: 'normal', affixIds: [220401, 220041, 220406, 220057] },
  { id: 'S52-R6', season: 52, round: 6, startTs: 1796313600, endTs: 1796572799, startDate: '2026-12-04', endDate: '2026-12-06', bossId: 20100, bossNameZh: '夕阳暴君', eeBossKey: 'normal', affixIds: [220502, 220042, 220024, 220058] },
  { id: 'S52-R7', season: 52, round: 7, startTs: 1796572800, endTs: 1796831999, startDate: '2026-12-07', endDate: '2026-12-09', bossId: 20215, bossNameZh: '远古巨鲨', eeBossKey: 'shark', affixIds: [220104, 220043, 220106, 220059] },
  { id: 'S52-R8', season: 52, round: 8, startTs: 1796832000, endTs: 1797091199, startDate: '2026-12-10', endDate: '2026-12-12', bossId: 20384, bossNameZh: '黑洞领主', eeBossKey: 'normal', affixIds: [220205, 220044, 220206, 220059] },
  { id: 'S52-R9', season: 52, round: 9, startTs: 1797091200, endTs: 1797350399, startDate: '2026-12-13', endDate: '2026-12-15', bossId: 20219, bossNameZh: '巨锤统领', eeBossKey: 'normal', affixIds: [220301, 220045, 220306, 220056] },

  // Season 53 (2026-12-17 ~ 2027-01-12, 结算日 2027-01-13)
  { id: 'S53-R1', season: 53, round: 1, startTs: 1797436800, endTs: 1797695999, startDate: '2026-12-17', endDate: '2026-12-19', bossId: 20102, bossNameZh: '破灭之星', eeBossKey: 'normal', affixIds: [220205, 220048, 220206, 220058] },
  { id: 'S53-R2', season: 53, round: 2, startTs: 1797696000, endTs: 1797955199, startDate: '2026-12-20', endDate: '2026-12-22', bossId: 20125, bossNameZh: '电磁蝎王', eeBossKey: 'normal', affixIds: [220402, 220044, 220406, 220056] },
  { id: 'S53-R3', season: 53, round: 3, startTs: 1797955200, endTs: 1798214399, startDate: '2026-12-23', endDate: '2026-12-25', bossId: 20241, bossNameZh: '暗黑机甲', eeBossKey: 'normal', affixIds: [220504, 220046, 220024, 220059] },
  { id: 'S53-R4', season: 53, round: 4, startTs: 1798214400, endTs: 1798473599, startDate: '2026-12-26', endDate: '2026-12-28', bossId: 20274, bossNameZh: '梦魇猎手', eeBossKey: 'normal', affixIds: [220105, 220050, 220106, 220057] },
  { id: 'S53-R5', season: 53, round: 5, startTs: 1798473600, endTs: 1798732799, startDate: '2026-12-29', endDate: '2026-12-31', bossId: 20128, bossNameZh: '海洋巨兽', eeBossKey: 'normal', affixIds: [220204, 220047, 220206, 220059] },
  { id: 'S53-R6', season: 53, round: 6, startTs: 1798732800, endTs: 1798991999, startDate: '2027-01-01', endDate: '2027-01-03', bossId: 20268, bossNameZh: '巨野人领袖', eeBossKey: 'normal', affixIds: [220305, 220040, 220306, 220058] },
  { id: 'S53-R7', season: 53, round: 7, startTs: 1798992000, endTs: 1799251199, startDate: '2027-01-04', endDate: '2027-01-06', bossId: 20386, bossNameZh: '双头食人魔', eeBossKey: 'normal', affixIds: [220404, 220045, 220406, 220056] },
  { id: 'S53-R8', season: 53, round: 8, startTs: 1799251200, endTs: 1799510399, startDate: '2027-01-07', endDate: '2027-01-09', bossId: 20383, bossNameZh: '边境终结者', eeBossKey: 'normal', affixIds: [220102, 220042, 220106, 220057] },
  { id: 'S53-R9', season: 53, round: 9, startTs: 1799510400, endTs: 1799769599, startDate: '2027-01-10', endDate: '2027-01-12', bossId: 20385, bossNameZh: '雷电铁卫', eeBossKey: 'normal', affixIds: [220302, 220041, 220306, 220058] },

  // Season 54 (2027-01-14 ~ 2027-02-09, 结算日 2027-02-10)
  { id: 'S54-R1', season: 54, round: 1, startTs: 1799856000, endTs: 1800115199, startDate: '2027-01-14', endDate: '2027-01-16', bossId: 20127, bossNameZh: '剧毒鼠皇', eeBossKey: 'normal', affixIds: [220304, 220047, 220306, 220058] },
  { id: 'S54-R2', season: 54, round: 2, startTs: 1800115200, endTs: 1800374399, startDate: '2027-01-17', endDate: '2027-01-19', bossId: 20273, bossNameZh: '藤蔓捕手', eeBossKey: 'normal', affixIds: [220204, 220041, 220206, 220056] },
  { id: 'S54-R3', season: 54, round: 3, startTs: 1800374400, endTs: 1800633599, startDate: '2027-01-20', endDate: '2027-01-22', bossId: 20271, bossNameZh: '晶体坚石虫', eeBossKey: 'normal', affixIds: [220403, 220050, 220406, 220059] },
  { id: 'S54-R4', season: 54, round: 4, startTs: 1800633600, endTs: 1800892799, startDate: '2027-01-23', endDate: '2027-01-25', bossId: 20103, bossNameZh: '杀手肖恩', eeBossKey: 'soldier', affixIds: [220505, 220044, 220024, 220057] },
  { id: 'S54-R5', season: 54, round: 5, startTs: 1800892800, endTs: 1801151999, startDate: '2027-01-26', endDate: '2027-01-28', bossId: 20193, bossNameZh: '王牌机长', eeBossKey: 'normal', affixIds: [220403, 220048, 220406, 220058] },
  { id: 'S54-R6', season: 54, round: 6, startTs: 1801152000, endTs: 1801411199, startDate: '2027-01-29', endDate: '2027-01-31', bossId: 20229, bossNameZh: '末日裁决', eeBossKey: 'normal', affixIds: [220202, 220040, 220206, 220059] },
  { id: 'S54-R7', season: 54, round: 7, startTs: 1801411200, endTs: 1801670399, startDate: '2027-02-01', endDate: '2027-02-03', bossId: 20215, bossNameZh: '远古巨鲨', eeBossKey: 'shark', affixIds: [220503, 220051, 220024, 220056] },
  { id: 'S54-R8', season: 54, round: 8, startTs: 1801670400, endTs: 1801929599, startDate: '2027-02-04', endDate: '2027-02-06', bossId: 20214, bossNameZh: '枯藤领主', eeBossKey: 'normal', affixIds: [220405, 220045, 220406, 220056] },
  { id: 'S54-R9', season: 54, round: 9, startTs: 1801929600, endTs: 1802188799, startDate: '2027-02-07', endDate: '2027-02-09', bossId: 20386, bossNameZh: '双头食人魔', eeBossKey: 'normal', affixIds: [220201, 220043, 220206, 220057] },
];

/**
 * 回响之战各赛季结算日（第 10 段，持续 1 天，来源：EchoBattle.csv）
 */
export const EE_SEASON_SETTLEMENTS: readonly EeSeasonSettlement[] = [
  { season: 51, startTs: 1794931200, endTs: 1795017599, date: '2026-11-18' },
  { season: 52, startTs: 1797350400, endTs: 1797436799, date: '2026-12-16' },
  { season: 53, startTs: 1799769600, endTs: 1799855999, date: '2027-01-13' },
  { season: 54, startTs: 1802188800, endTs: 1802275199, date: '2027-02-10' },
];

export function resolveEeSeasonSettlement(season: number): EeSeasonSettlement | null {
  return EE_SEASON_SETTLEMENTS.find((s) => s.season === season) ?? null;
}

export function resolveTodayEeSettlement(nowMs: number = Date.now()): EeSeasonSettlement | null {
  const nowSec = Math.floor(nowMs / 1000);
  return EE_SEASON_SETTLEMENTS.find((s) => nowSec >= s.startTs && nowSec <= s.endTs) ?? null;
}

/** 显式表示「未选中 Boss（结算日 / 无词条）」的排期哨兵值 */
export const EE_SCHEDULE_NONE = 'none';

export function resolveEeScheduleById(id?: string | null): EeScheduleEntry | null {
  if (!id || id === EE_SCHEDULE_NONE) return null;
  return EE_BOSS_SCHEDULE.find((e) => e.id === id) ?? null;
}

/**
 * 严格匹配当天回响之战 Boss 排期；
 * 若当天为赛季结算日或不在任何排期区间内，返回 null（默认不选中）。
 */
export function resolveExactTodayEeBoss(nowMs: number = Date.now()): EeScheduleEntry | null {
  const nowSec = Math.floor(nowMs / 1000);
  return EE_BOSS_SCHEDULE.find((e) => nowSec >= e.startTs && nowSec <= e.endTs) ?? null;
}

/**
 * 根据当前时间戳（默认 Date.now()）自动匹配当天回响之战 Boss 排期（兜底返回最近一期）
 */
export function resolveTodayEeBoss(nowMs: number = Date.now()): EeScheduleEntry {
  const nowSec = Math.floor(nowMs / 1000);
  const exact = EE_BOSS_SCHEDULE.find((e) => nowSec >= e.startTs && nowSec <= e.endTs);
  if (exact) return exact;
  // 若当天为某赛季结算日，锚定到该赛季第 9 轮
  const settle = EE_SEASON_SETTLEMENTS.find((s) => nowSec >= s.startTs && nowSec <= s.endTs);
  if (settle) {
    const r9 = EE_BOSS_SCHEDULE.find((e) => e.season === settle.season && e.round === 9);
    if (r9) return r9;
  }
  if (nowSec < EE_BOSS_SCHEDULE[0].startTs) return EE_BOSS_SCHEDULE[0];
  return EE_BOSS_SCHEDULE[EE_BOSS_SCHEDULE.length - 1];
}

const EE_BOSS_LEGACY_ICON_BY_ID: Record<number, string> = {
  20103: '/game-assets/modes/echo/boss-soldier.png',
  20126: '/game-assets/modes/echo/boss-mechascout.png',
  20145: '/game-assets/modes/echo/boss-boar.png',
  20215: '/game-assets/modes/echo/boss-shark.png',
};

/**
 * 获取回响 Boss 精确展示头像路径（1:1 对应 bossId 官方渲染图）
 */
export function resolveEeBossIconPath(entry?: EeScheduleEntry | null): string {
  if (!entry) return '/game-assets/modes/echo/echo-main-icon.png';
  const legacy = EE_BOSS_LEGACY_ICON_BY_ID[entry.bossId];
  if (legacy) return legacy;
  return `/game-assets/modes/echo/boss-${entry.bossId}.png`;
}

/**
 * 获取回响词条对应的官方图标路径（严格对齐 sio-tools 与 challengeType.csv）
 */
export function resolveEeAffixIconPath(affix: EeAffixDef): string {
  if (affix.slot === 0) {
    return affix.choiceIdx % 5 !== 0
      ? '/game-assets/modes/echo/affix-mix-perk.png'
      : '/game-assets/modes/echo/affix-good-perk.png';
  }
  if (affix.slot === 1) {
    return '/game-assets/modes/echo/affix-good-perk.png';
  }
  if (affix.slot === 2) {
    if (affix.id === 220024) return '/game-assets/modes/echo/affix-icon-03.png';
    return '/game-assets/modes/echo/affix-good-perk.png';
  }
  if (affix.id === 220059) return '/game-assets/modes/echo/affix-icon-01.png';
  if (affix.id === 220056) return '/game-assets/modes/echo/affix-icon-02.png';
  if (affix.id === 220058) return '/game-assets/modes/echo/affix-icon-04.png';
  return '/game-assets/modes/echo/affix-icon-05.png';
}

/**
 * 将排期条目转换为伤害引擎所需的 eeBoss / eeSkills / eeOmnipower 与可读词条列表
 * 按组别截取前 N 条生效词条（见习0 / 新秀1 / 精英2 / 传说3 / 王者4）
 */
export function resolveEeScheduleMeta(
  entry: EeScheduleEntry,
  group?: number | null,
): ResolvedEeBossMeta {
  const resolvedGroup = normalizeEeGroup(group);
  const affixCount = getEeGroupAffixCount(resolvedGroup);
  const eeSkills: [number, number, number, number] = [-1, -1, -1, -1];
  let eeOmnipower = '';
  const allAffixes: EeAffixDef[] = [];
  const affixes: EeAffixDef[] = [];

  for (let i = 0; i < entry.affixIds.length; i++) {
    const bid = entry.affixIds[i];
    const def = EE_AFFIX_DB[bid];
    if (!def) continue;
    allAffixes.push(def);
    if (i < affixCount) {
      affixes.push(def);
      eeSkills[def.slot] = def.choiceIdx;
      if (def.slot === 1 && def.omnipowerKey) {
        eeOmnipower = def.omnipowerKey;
      }
    }
  }

  return {
    entry,
    group: resolvedGroup,
    affixCount,
    eeBoss: entry.eeBossKey,
    eeSkills,
    eeOmnipower,
    affixes,
    allAffixes,
  };
}

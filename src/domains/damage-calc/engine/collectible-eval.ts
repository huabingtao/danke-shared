/**
 * 《弹壳特攻队》收藏品、套装与自定义收藏组求值管线
 * 1:1 复刻 sio-tools.exp0.dev:
 * - mod 18827 (resolveUpgradedCollectibles: 满槽自定义组前 level 槽享 1.33× 强化)
 * - mod 304166 (calcNormalCollectibles + evaluateItemCollectibleBonuses)
 * - mod 148120 (summarizeCollectibleSetStars + evaluateSetStarsBonus + calcGlobalSets)
 * - mod 662874 (calcCustomSetsStats)
 */

import {
  ALL_COLLECTIBLE_IDS,
  COLLECTIBLE_CHESTS_COUNT_CUMULATED,
  COLLECTIBLE_DATABASE,
  COLLECTIBLE_SHARDS_COUNT_CUMULATED,
  EPIC_COLLECTIBLE_IDS,
  LEGEND_COLLECTIBLE_IDS,
  LEGEND_COLLECTIBLE_SET,
  LIMITED_COLLECTIBLE_IDS,
  SUPREME_COLLECTIBLE_HEARTS_COUNT_CUMULATED,
  SUPREME_COLLECTIBLE_IDS,
  customSetsHeartsForLevel,
  customSetsShardsForFilled,
  type CollectibleId,
} from '../constants/collectible-database';
import {
  ALL_OPTIMIZER_SET_MILESTONES,
  COLLECTIBLE_SETS,
  COLLECTIBLE_SET_IDS,
  CORE_GEAR_SET_MEMBERS,
  CUSTOM_SET_ADVANCED_THRESHOLDS,
  CUSTOM_SET_DEFINITIONS,
  ITEM_COLLECTIBLE_LINKS,
  type CollectibleSetId,
  type CollectibleSetStarsMap,
  type CollectibleSetThresholdKey,
} from '../constants/collectible-sets';
import type { StatMap } from '../constants/gear-whitelist';
import type { StatKey } from '../constants/stat-keys';
import type { StatTracer } from './stat-tracer';
import type { CollectibleEntryConfig } from '../types/account-profile';
import { sumThresholdStats } from './stat-vector';

export const CUSTOM_SET_UPGRADE_SCALE = 1.33;
export const COLLECTIBLE_NONE = 'None';

export interface CustomSetEntryLike {
  level?: number;
  collectibles?: readonly (string | null | undefined)[];
}

export interface CollectibleSetStarSummary {
  gold: number;
  red: number;
  total: number;
  goldEach: number;
  redEach: number;
}

export interface CollectibleSetFlagsResult {
  dragonRed3: boolean;
  dragonTotal25: boolean;
  experimentsGold3: boolean;
  experimentsRed3: boolean;
  standInGold3: boolean;
  standInTotal25: boolean;
  heirloomRed3: boolean;
  luckyCharm3: boolean;
}

export interface CollectibleAggregationResult {
  /** 单品自身 + 全局 38 套装 + 4 组自定义收藏组 汇总静态属性 */
  stats: Partial<Record<StatKey, number>>;
  /** 享受 1.33× 强化的收藏品 ID 集合 */
  upgradedCollectibles: ReadonlySet<string>;
  /** 装备动态联动所需的 8 个套装/单品判定标志 */
  setFlags: CollectibleSetFlagsResult;
  /** 是否存在任意显式收藏品配置（任一星级 > 0） */
  hasExplicitCollectibles: boolean;
}

export interface CollectibleResourceSummary {
  /** 至宝累计消耗本体/箱数（对齐 SIO 顶部首位计数） */
  supremeChests: number;
  /** 传说红品累计消耗碎片 */
  legendShards: number;
  /** 传说红品累计消耗本体/自选箱个数（对齐 SIO 顶部第二位计数） */
  legendChests: number;
  /** 史诗金品累计消耗碎片 */
  epicShards: number;
  /** 史诗金品累计消耗本体/自选箱个数（对齐 SIO 顶部第三位计数） */
  epicChests: number;
  /** 至宝累计消耗高级收藏家之心 */
  supremeHearts: number;
  /** 自定义收藏组开槽累计消耗通用碎片 */
  customSetShards: number;
  /** 自定义收藏组强化累计消耗收藏家之心 */
  customSetHearts: number;
  /** 总收藏家之心（至宝 + 自定义组） */
  totalHearts: number;
  /** 已解锁收藏品总数（星级 >= 1） */
  unlockedCount: number;
  /** 满 10 星数量 */
  maxedCount: number;
  /** 至少激活 1 条全局/联动加成的套装数 */
  activeSetCount: number;
  /** 生效中的 1.33× 强化槽数量 */
  upgradedSlotCount: number;
}

export interface CollectibleSetMilestoneStatus {
  key: CollectibleSetThresholdKey;
  value: number;
  label: string;
  reached: boolean;
}

export interface CollectibleSetProgressItem {
  setId: CollectibleSetId;
  nameZh: string;
  members: readonly CollectibleId[];
  summary: CollectibleSetStarSummary;
  milestones: readonly CollectibleSetMilestoneStatus[];
  activeMilestonesCount: number;
  totalMilestonesCount: number;
}

function addStats(
  out: Partial<Record<StatKey, number>>,
  source: StatMap | undefined,
  scale = 1,
  tracer?: StatTracer,
): void {
  if (!source) return;
  for (const [k, raw] of Object.entries(source)) {
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) continue;
    const val = scale === 1 ? raw : raw * scale;
    if (val !== 0) {
      const key = k as StatKey;
      out[key] = (out[key] ?? 0) + val;
      if (tracer) tracer.add(key, val);
    }
  }
}

function getOrderedCustomSets(
  customSets:
    | Record<string, CustomSetEntryLike>
    | readonly CustomSetEntryLike[]
    | undefined,
): (CustomSetEntryLike | undefined)[] {
  const count = CUSTOM_SET_DEFINITIONS.length;
  if (!customSets) return Array<CustomSetEntryLike | undefined>(count).fill(undefined);
  if (Array.isArray(customSets)) {
    return Array.from({ length: count }, (_, i) => customSets[i]);
  }
  const rec = customSets as Record<string, CustomSetEntryLike>;
  return Array.from({ length: count }, (_, i) => rec[String(i)]);
}

/**
 * 1:1 复刻 SIO mod 18827.f：
 * 当某组自定义收藏组所有槽位均已填满（filled === size）时，前 level 个槽位中的收藏品进入 1.33× 强化集合。
 */
export function resolveUpgradedCollectibles(
  customSets:
    | Record<string, CustomSetEntryLike>
    | readonly CustomSetEntryLike[]
    | undefined,
): Set<string> {
  const upgraded = new Set<string>();
  const list = getOrderedCustomSets(customSets);

  for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
    const def = CUSTOM_SET_DEFINITIONS[i];
    const entry = list[i];
    if (!entry) continue;
    const cols = entry.collectibles ?? [];
    let filled = 0;
    for (let j = 0; j < def.size && j < cols.length; j++) {
      const name = cols[j];
      if (name && name !== COLLECTIBLE_NONE) filled++;
    }
    if (filled === def.size) {
      const level = Math.max(0, Math.min(def.maxLevel, Math.floor(entry.level ?? 0)));
      for (let j = 0; j < level && j < cols.length; j++) {
        const name = cols[j];
        if (name && name !== COLLECTIBLE_NONE) {
          upgraded.add(name);
        }
      }
    }
  }
  return upgraded;
}

/**
 * 1:1 复刻 SIO mod 148120.j：计算单个套装的金星和、红星和、总星、全员最低金星、全员最低红星
 */
export function summarizeCollectibleSetStars(
  members: readonly string[],
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
): CollectibleSetStarSummary {
  let gold = 0;
  let red = 0;
  let goldEach = Infinity;
  let redEach = Infinity;

  for (let i = 0; i < members.length; i++) {
    const s = collectibles?.[members[i]]?.stars ?? 0;
    gold += s < 5 ? s : 5;
    red += s > 5 ? s - 5 : 0;
    if (s < goldEach) goldEach = s;
    const redPart = s - 5;
    if (redPart < redEach) redEach = redPart;
  }

  if (goldEach === Infinity) goldEach = 0;
  if (redEach === Infinity) redEach = 0;

  return {
    gold,
    red,
    total: gold + red,
    goldEach,
    redEach,
  };
}

/**
 * 1:1 复刻 SIO mod 148120.N：按固定 9 个门槛位向 out 累加套装属性
 */
export function evaluateSetStarsBonus(
  stars: CollectibleSetStarsMap | undefined,
  summary: CollectibleSetStarSummary,
  out: Partial<Record<StatKey, number>>,
  tracer?: StatTracer,
): void {
  if (!stars) return;
  if (summary.gold >= 10) addStats(out, stars.gold?.[10], 1, tracer);
  if (summary.gold >= 15) addStats(out, stars.gold?.[15], 1, tracer);
  if (summary.red >= 10) addStats(out, stars.red?.[10], 1, tracer);
  if (summary.red >= 15) addStats(out, stars.red?.[15], 1, tracer);
  if (summary.gold >= 20) addStats(out, stars.gold?.[20], 1, tracer);
  if (summary.red >= 20) addStats(out, stars.red?.[20], 1, tracer);
  if (summary.total >= 25) addStats(out, stars.total?.[25], 1, tracer);
  if (summary.goldEach >= 3) addStats(out, stars.goldEach?.[3], 1, tracer);
  if (summary.redEach >= 3) addStats(out, stars.redEach?.[3], 1, tracer);
}

/**
 * 精确对齐游戏 5.5.0 CollectionCustomSetValue.csv / EquipFeature.csv：
 * 累加 5 组自定义收藏组的各槽位最高档位词条（传奇 > 史诗及以上兜底）+ 满槽强化槽进阶词条（传奇星数 > 史诗及以上星数 > 槽位等级基础）
 */
export function evaluateCustomSetsStats(
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
  customSets:
    | Record<string, CustomSetEntryLike>
    | readonly CustomSetEntryLike[]
    | undefined,
  out: Partial<Record<StatKey, number>>,
  tracer?: StatTracer,
): void {
  const list = getOrderedCustomSets(customSets);

  for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
    const def = CUSTOM_SET_DEFINITIONS[i];
    const entry = list[i];
    if (!entry) continue;
    const cols = entry.collectibles ?? [];
    let filled = 0;
    let legendCount = 0;
    for (let j = 0; j < def.size && j < cols.length; j++) {
      const name = cols[j];
      if (name && name !== COLLECTIBLE_NONE) {
        filled++;
        if (LEGEND_COLLECTIBLE_SET.has(name)) legendCount++;
      }
    }

    if (tracer) tracer.enter('customSet', { index: i });
    // type=1：第 1..filled 槽逐档取最高达成品质（传奇优先，未达传奇时由史诗及以上兜底）
    for (let k = 1; k <= filled; k++) {
      if (k <= legendCount) {
        addStats(out, def.legend[k], 1, tracer);
      } else {
        addStats(out, def.epic[k], 1, tracer);
      }
    }

    // type=2：满槽且强化等级 > 0 时，对第 1..level 阶逐档取最高达成档位（传奇星数 > 史诗及以上星数 > 基础强化槽）
    if (filled === def.size) {
      const level = Math.max(0, Math.min(def.maxLevel, Math.floor(entry.level ?? 0)));
      if (level > 0) {
        let upgradedLegendStars = 0;
        let upgradedEpicPlusStars = 0;
        for (let j = 0; j < level && j < cols.length; j++) {
          const name = cols[j];
          if (name && name !== COLLECTIBLE_NONE) {
            const st = collectibles?.[name]?.stars ?? 0;
            upgradedEpicPlusStars += st;
            if (LEGEND_COLLECTIBLE_SET.has(name)) {
              upgradedLegendStars += st;
            }
          }
        }
        for (let m = 1; m <= level; m++) {
          const req = CUSTOM_SET_ADVANCED_THRESHOLDS[m - 1];
          if (upgradedLegendStars >= req) {
            addStats(out, def.advanced[req], 1, tracer);
          } else if (upgradedEpicPlusStars >= req) {
            addStats(out, def.advancedEpic[req], 1, tracer);
          } else {
            addStats(out, def.advancedSlot[m], 1, tracer);
          }
        }
      }
    }
    if (tracer) tracer.leave();
  }
}

/**
 * 完整聚合收藏品系统静态属性（单品自身 ×1.33 + 全局 38 套装 + 4 组自定义收藏组 + 装备动态联动标志）
 */
export function aggregateCollectibles(
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
  customSets:
    | Record<string, CustomSetEntryLike>
    | readonly CustomSetEntryLike[]
    | undefined,
  fallbackRedSetsActive = false,
  tracer?: StatTracer,
): CollectibleAggregationResult {
  const stats: Partial<Record<StatKey, number>> = {};
  const upgradedCollectibles = resolveUpgradedCollectibles(customSets);

  if (tracer) tracer.enter('collectibles');

  let hasExplicitCollectibles = false;
  if (collectibles) {
    for (let i = 0; i < ALL_COLLECTIBLE_IDS.length; i++) {
      const id = ALL_COLLECTIBLE_IDS[i];
      const stars = collectibles[id]?.stars ?? 0;
      if (stars <= 0) continue;
      hasExplicitCollectibles = true;
      const def = COLLECTIBLE_DATABASE[id];
      const scale = upgradedCollectibles.has(id) ? CUSTOM_SET_UPGRADE_SCALE : 1;
      if (tracer) tracer.enter('item', { id, stars, upgraded: scale > 1 });
      addStats(stats, sumThresholdStats(def.stars, stars), scale, tracer);
      if (tracer) tracer.leave();
    }
  }

  // 全局 38 套官方套装（mod 148120.O）
  if (hasExplicitCollectibles && collectibles) {
    for (let i = 0; i < COLLECTIBLE_SET_IDS.length; i++) {
      const setDef = COLLECTIBLE_SETS[COLLECTIBLE_SET_IDS[i]];
      const summary = summarizeCollectibleSetStars(setDef.collectibles, collectibles);
      if (tracer) tracer.enter('set', { setId: setDef.id, total: summary.total });
      evaluateSetStarsBonus(setDef.stars, summary, stats, tracer);
      if (tracer) tracer.leave();
    }
  }

  // 4 组自定义收藏组（mod 662874.f）
  evaluateCustomSetsStats(collectibles, customSets, stats, tracer);

  if (tracer) tracer.leave();

  // 动态套装开关（保留空外围基线对 fallbackRedSetsActive 的向后兼容）
  let setFlags: CollectibleSetFlagsResult;
  if (!hasExplicitCollectibles) {
    setFlags = {
      dragonRed3: fallbackRedSetsActive,
      dragonTotal25: fallbackRedSetsActive,
      experimentsGold3: fallbackRedSetsActive,
      experimentsRed3: fallbackRedSetsActive,
      standInGold3: fallbackRedSetsActive,
      standInTotal25: fallbackRedSetsActive,
      heirloomRed3: fallbackRedSetsActive,
      luckyCharm3: fallbackRedSetsActive,
    };
  } else {
    const dragon = summarizeCollectibleSetStars(CORE_GEAR_SET_MEMBERS.dragon, collectibles);
    const experiments = summarizeCollectibleSetStars(
      CORE_GEAR_SET_MEMBERS.experiments,
      collectibles,
    );
    const standIn = summarizeCollectibleSetStars(CORE_GEAR_SET_MEMBERS.standIn, collectibles);
    const heirloom = summarizeCollectibleSetStars(CORE_GEAR_SET_MEMBERS.heirloom, collectibles);
    setFlags = {
      dragonRed3: dragon.redEach >= 3,
      dragonTotal25: dragon.total >= 25,
      experimentsGold3: experiments.goldEach >= 3,
      experimentsRed3: experiments.redEach >= 3,
      standInGold3: standIn.goldEach >= 3,
      standInTotal25: standIn.total >= 25,
      heirloomRed3: heirloom.redEach >= 3,
      luckyCharm3: (collectibles?.['Lucky Charm']?.stars ?? 0) >= 3,
    };
  }

  return {
    stats,
    upgradedCollectibles,
    setFlags,
    hasExplicitCollectibles,
  };
}

/**
 * 1:1 复刻 SIO mod 835286 + mod 304166.N：
 * 计算单件装备（SS/S）自身的专属收藏品（含 1.33× 强化与至宝自身攻击力）及专属套装静态加成。
 * 注意：至宝 8★ 的 transmuteDamage 随异星神炼条件冷却倍率动态计算，继续在 multiplier.ts registerTransmuteFast 中精确叠加。
 */
export function evaluateItemCollectibleBonuses(
  gearId: string,
  ownAtk: number,
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
  upgradedCollectibles: ReadonlySet<string>,
  tracer?: StatTracer,
): StatMap {
  const links = ITEM_COLLECTIBLE_LINKS[gearId as keyof typeof ITEM_COLLECTIBLE_LINKS];
  if (!links || !collectibles) return {};

  const out: Partial<Record<StatKey, number>> = {};

  if (links.sets) {
    for (let i = 0; i < links.sets.length; i++) {
      const rule = links.sets[i];
      const summary = summarizeCollectibleSetStars(rule.collectibles, collectibles);
      if (tracer) {
        tracer.enter('colSet', {
          setId: rule.setId ?? `gear_${gearId}_${i}`,
          sIdx: i,
          gearId,
        });
      }
      evaluateSetStarsBonus(rule.stars, summary, out, tracer);
      if (tracer) tracer.leave();
    }
  }

  if (links.collectibles) {
    for (const [colId, rule] of Object.entries(links.collectibles)) {
      if (!rule) continue;
      const stars = collectibles[colId]?.stars ?? 0;
      if (stars <= 0) continue;
      const scale = upgradedCollectibles.has(colId) ? CUSTOM_SET_UPGRADE_SCALE : 1;
      if (tracer) tracer.enter('colItem', { colId, stars, scale, gearId });
      addStats(out, sumThresholdStats(rule.stars, stars), scale, tracer);

      if (rule.ownAtkPercent && ownAtk > 0) {
        let pct = 0;
        for (const [lvStr, val] of Object.entries(rule.ownAtkPercent)) {
          if (typeof val === 'number' && Number(lvStr) <= stars) {
            pct += val;
          }
        }
        if (pct > 0) {
          const atkAdd = (ownAtk * pct * scale) / 100;
          out.atkEquip = (out.atkEquip ?? 0) + atkAdd;
          if (tracer) tracer.add('atkEquip', atkAdd);
        }
      }
      if (tracer) tracer.leave();
    }
  }

  return out;
}

/**
 * 汇总当前收藏品与自定义收藏组的资源消耗与达成进度（供顶部胶囊与消耗详情 Sheet 展示）
 */
export function calcCollectibleResourceSummary(
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
  customSets:
    | Record<string, CustomSetEntryLike>
    | readonly CustomSetEntryLike[]
    | undefined,
): CollectibleResourceSummary {
  let supremeChests = 0;
  let legendShards = 0;
  let legendChests = 0;
  let epicShards = 0;
  let epicChests = 0;
  let supremeHearts = 0;
  let unlockedCount = 0;
  let maxedCount = 0;

  for (const id of LEGEND_COLLECTIBLE_IDS) {
    const s = Math.max(0, Math.min(10, Math.floor(collectibles?.[id]?.stars ?? 0)));
    if (s > 0) unlockedCount++;
    if (s >= 10) maxedCount++;
    legendShards += COLLECTIBLE_SHARDS_COUNT_CUMULATED[s] ?? 0;
    legendChests += COLLECTIBLE_CHESTS_COUNT_CUMULATED[s] ?? 0;
  }

  for (const id of EPIC_COLLECTIBLE_IDS) {
    const s = Math.max(0, Math.min(10, Math.floor(collectibles?.[id]?.stars ?? 0)));
    if (s > 0) unlockedCount++;
    if (s >= 10) maxedCount++;
    epicShards += COLLECTIBLE_SHARDS_COUNT_CUMULATED[s] ?? 0;
    epicChests += COLLECTIBLE_CHESTS_COUNT_CUMULATED[s] ?? 0;
  }

  for (const id of SUPREME_COLLECTIBLE_IDS) {
    const s = Math.max(0, Math.min(10, Math.floor(collectibles?.[id]?.stars ?? 0)));
    if (s > 0) unlockedCount++;
    if (s >= 10) maxedCount++;
    supremeHearts += SUPREME_COLLECTIBLE_HEARTS_COUNT_CUMULATED[s] ?? 0;
    supremeChests += COLLECTIBLE_CHESTS_COUNT_CUMULATED[s] ?? 0;
  }

  for (const id of LIMITED_COLLECTIBLE_IDS) {
    const s = Math.max(0, Math.min(6, Math.floor(collectibles?.[id]?.stars ?? 0)));
    if (s > 0) unlockedCount++;
    if (s >= 6) maxedCount++;
  }

  const list = getOrderedCustomSets(customSets);
  let customSetShards = 0;
  let customSetHearts = 0;
  for (let i = 0; i < CUSTOM_SET_DEFINITIONS.length; i++) {
    const def = CUSTOM_SET_DEFINITIONS[i];
    const entry = list[i];
    if (!entry) continue;
    const cols = entry.collectibles ?? [];
    let filled = 0;
    for (let j = 0; j < cols.length; j++) {
      const name = cols[j];
      if (name && name !== COLLECTIBLE_NONE) filled++;
    }
    customSetShards += customSetsShardsForFilled(filled, i);
    if (filled === def.size) {
      const lv = Math.max(0, Math.min(def.maxLevel, Math.floor(entry.level ?? 0)));
      customSetHearts += customSetsHeartsForLevel(lv);
    }
  }

  const upgradedSlotCount = resolveUpgradedCollectibles(customSets).size;

  const setProgress = summarizeAllCollectibleSets(collectibles);
  const activeSetCount = setProgress.filter((s) => s.activeMilestonesCount > 0).length;

  return {
    supremeChests,
    legendShards,
    legendChests,
    epicShards,
    epicChests,
    supremeHearts,
    customSetShards,
    customSetHearts,
    totalHearts: supremeHearts + customSetHearts,
    unlockedCount,
    maxedCount,
    activeSetCount,
    upgradedSlotCount,
  };
}

function formatSetMilestoneLabel(key: CollectibleSetThresholdKey, value: number): string {
  switch (key) {
    case 'goldEach':
      return `全金${value}`;
    case 'redEach':
      return `全红${value}`;
    case 'gold':
      return `金${value}`;
    case 'red':
      return `红${value}`;
    case 'total':
      return `总${value}`;
  }
}

function getSetMilestoneOrder(key: CollectibleSetThresholdKey, value: number): number {
  switch (key) {
    case 'goldEach':
      return 100 + value;
    case 'gold':
      return 200 + value;
    case 'total':
      return 300 + value;
    case 'redEach':
      return 400 + value;
    case 'red':
      return 500 + value;
  }
}

function isSetMilestoneReached(
  summary: CollectibleSetStarSummary,
  key: CollectibleSetThresholdKey,
  value: number,
): boolean {
  return summary[key] >= value;
}

const MERGED_SET_MILESTONES: Record<
  CollectibleSetId,
  readonly { key: CollectibleSetThresholdKey; value: number; label: string }[]
> = (() => {
  const bySet = {} as Record<
    CollectibleSetId,
    readonly { key: CollectibleSetThresholdKey; value: number; label: string }[]
  >;
  const extraBySet = new Map<
    CollectibleSetId,
    { key: CollectibleSetThresholdKey; value: number }[]
  >();
  for (const m of ALL_OPTIMIZER_SET_MILESTONES) {
    const list = extraBySet.get(m.setId);
    if (list) list.push({ key: m.key, value: m.value });
    else extraBySet.set(m.setId, [{ key: m.key, value: m.value }]);
  }

  for (const setId of COLLECTIBLE_SET_IDS) {
    const def = COLLECTIBLE_SETS[setId];
    const seen = new Set<string>();
    const entries: { key: CollectibleSetThresholdKey; value: number }[] = [];
    const push = (key: CollectibleSetThresholdKey, value: number) => {
      if (!Number.isFinite(value)) return;
      const sig = `${key}:${value}`;
      if (seen.has(sig)) return;
      seen.add(sig);
      entries.push({ key, value });
    };

    const collectMap = (
      key: CollectibleSetThresholdKey,
      map: Partial<Record<number, StatMap>> | undefined,
    ) => {
      if (!map) return;
      for (const k of Object.keys(map)) push(key, Number(k));
    };

    collectMap('goldEach', def.stars.goldEach);
    collectMap('gold', def.stars.gold);
    collectMap('total', def.stars.total);
    collectMap('redEach', def.stars.redEach);
    collectMap('red', def.stars.red);

    const extras = extraBySet.get(setId);
    if (extras) {
      for (const m of extras) push(m.key, m.value);
    }

    if (entries.length === 0) {
      push('goldEach', 3);
      push('redEach', 3);
      push('total', 25);
    }

    entries.sort(
      (a, b) => getSetMilestoneOrder(a.key, a.value) - getSetMilestoneOrder(b.key, b.value),
    );
    bySet[setId] = entries.map((e) => ({
      ...e,
      label: formatSetMilestoneLabel(e.key, e.value),
    }));
  }

  return bySet;
})();

/**
 * 计算全部 38 套官方套装的达成进度（供 UI 套装视图展示）
 * 合并全局词条与装备/配件/特工动态联动里程碑（含全金3、全红3、总25等）。
 */
export function summarizeAllCollectibleSets(
  collectibles: Record<string, CollectibleEntryConfig> | undefined,
): CollectibleSetProgressItem[] {
  return COLLECTIBLE_SET_IDS.map((setId) => {
    const def = COLLECTIBLE_SETS[setId];
    const summary = summarizeCollectibleSetStars(def.collectibles, collectibles);
    const milestones: CollectibleSetMilestoneStatus[] = MERGED_SET_MILESTONES[setId].map((m) => ({
      key: m.key,
      value: m.value,
      label: m.label,
      reached: isSetMilestoneReached(summary, m.key, m.value),
    }));

    return {
      setId,
      nameZh: def.nameZh,
      members: def.collectibles,
      summary,
      milestones,
      activeMilestonesCount: milestones.filter((m) => m.reached).length,
      totalMilestonesCount: milestones.length,
    };
  });
}

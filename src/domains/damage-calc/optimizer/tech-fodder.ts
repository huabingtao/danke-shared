import {
  RESONANCE_CHIP_STEPS_TWIN,
  RESONANCE_OVERLOAD_CHIPS_CUMULATED,
  RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED,
  TECH_LEGEND_COUNTS,
  type TechSlotRarity,
} from '../constants/tech-database';

/** 按谐振分值严格降序排列的 10 档有效狗粮品质（不含 None） */
export const FODDER_RARITY_ORDER: readonly Exclude<TechSlotRarity, 'None'>[] = [
  'Eternal',
  'Legend4',
  'Legend3',
  'Legend2',
  'Legend1',
  'Legend',
  'Epic3',
  'Epic2',
  'Epic1',
  'Epic',
] as const;

const SALVAGE_ORDER: readonly Exclude<TechSlotRarity, 'None'>[] = [
  'Legend',
  'Legend1',
  'Legend2',
  'Legend3',
  'Legend4',
] as const;

/**
 * 将拆解红配后多出来的红0余数尽量合回高阶低档红配返还库存（1:1 对齐 mod 753200 distributeInventoryLeftover）
 */
export function distributeInventoryLeftover(
  inv: Partial<Record<TechSlotRarity, number>>,
  leftoverLegends: number,
): void {
  let rem = Math.max(0, Math.floor(leftoverLegends));
  if (rem <= 0) return;
  for (let i = SALVAGE_ORDER.length - 1; i >= 0 && rem > 0; i--) {
    const tier = SALVAGE_ORDER[i];
    const worth = TECH_LEGEND_COUNTS[tier];
    if (worth > 0 && rem >= worth) {
      const add = Math.floor(rem / worth);
      inv[tier] = (inv[tier] ?? 0) + add;
      rem -= add * worth;
    }
  }
}

/**
 * 在装填狗粮槽前，按 Legend → Legend1..Legend4 依次预留指定数量的红0等效配件（绝不拆解 Eternal）
 * 1:1 对齐 mod 753200 reserveLegends
 */
export function reserveLegends(
  inventory: Partial<Record<TechSlotRarity, number>>,
  targetCount: number,
): { remaining: Partial<Record<TechSlotRarity, number>>; reserved: number } {
  const remaining: Partial<Record<TechSlotRarity, number>> = { ...inventory };
  const need = Math.max(0, Math.floor(targetCount));
  if (need <= 0) {
    return { remaining, reserved: 0 };
  }

  let collected = 0;
  for (const tier of SALVAGE_ORDER) {
    if (collected >= need) break;
    const avail = Math.max(0, Math.floor(remaining[tier] ?? 0));
    if (avail <= 0) continue;
    const worth = TECH_LEGEND_COUNTS[tier];
    const take = Math.min(avail, Math.ceil((need - collected) / worth));
    remaining[tier] = avail - take;
    collected += take * worth;
  }

  const actualReserved = Math.min(need, collected);
  const leftover = collected - actualReserved;
  if (leftover > 0) {
    distributeInventoryLeftover(remaining, leftover);
  }
  return { remaining, reserved: actualReserved };
}

/**
 * 计算库存中最多可拆解出的红0总数（不含 Eternal）
 */
export function countAvailableLegends(
  inventory: Partial<Record<TechSlotRarity, number>>,
): number {
  let total = 0;
  for (const tier of SALVAGE_ORDER) {
    total += Math.max(0, Math.floor(inventory[tier] ?? 0)) * TECH_LEGEND_COUNTS[tier];
  }
  return total;
}

/**
 * DP 计算在给定总芯片预算和双生个数下，倍率(>×3.0) + 过载(Lv13..18) 最多能消耗多少额外红0配件
 * 1:1 对齐 mod 753200 getMaxLegend
 */
export function getMaxLegend(chips: number, robotCount: number): number {
  if (!Number.isFinite(chips) || !Number.isFinite(robotCount)) return 0;
  const budget = Math.max(0, Math.floor(chips));
  const n = Math.max(0, Math.floor(robotCount));
  if (budget <= 0 || n <= 0) return 0;

  // 单机器人按总芯片花费最多可消费的红0数：倍率(0..10红) + 过载(0..6红)
  const single = new Int32Array(budget + 1);
  for (const step of RESONANCE_CHIP_STEPS_TWIN) {
    if (step.chips > budget) break;
    for (let lv = 0; lv < RESONANCE_OVERLOAD_CHIPS_CUMULATED.length; lv++) {
      const c = step.chips + RESONANCE_OVERLOAD_CHIPS_CUMULATED[lv];
      if (c > budget) break;
      const l = step.extraLegends + RESONANCE_OVERLOAD_EXTRA_PARTS_CUMULATED[lv];
      if (l > single[c]) single[c] = l;
    }
  }
  for (let c = 1; c <= budget; c++) {
    if (single[c - 1] > single[c]) single[c] = single[c - 1];
  }

  let dp = new Int32Array(budget + 1);
  for (let r = 0; r < n; r++) {
    const next = new Int32Array(budget + 1);
    for (let c = 0; c <= budget; c++) {
      let best = dp[c];
      for (let spend = 1; spend <= c; spend++) {
        const val = dp[c - spend] + single[spend];
        if (val > best) best = val;
      }
      next[c] = best;
    }
    dp = next;
  }
  return dp[budget];
}

/**
 * 截取前 3*O 件最高品质狗粮装填助战槽（不足补 None），溢出部分折算为 extraLegends 并叠加 reservedLegends
 * 1:1 对齐 mod 23070.O
 */
export function sliceFodderPool(
  inventory: Partial<Record<TechSlotRarity, number>>,
  robotCount: number,
  reservedLegends = 0,
): { parts: TechSlotRarity[]; extraLegends: number } {
  const slotTotal = Math.max(0, Math.floor(robotCount)) * 3;
  const expanded: TechSlotRarity[] = [];
  for (const tier of FODDER_RARITY_ORDER) {
    const cnt = Math.max(0, Math.floor(inventory[tier] ?? 0));
    for (let i = 0; i < cnt; i++) {
      expanded.push(tier);
    }
  }

  const parts: TechSlotRarity[] = expanded.slice(0, slotTotal);
  while (parts.length < slotTotal) {
    parts.push('None');
  }

  let extraLegends = Math.max(0, Math.floor(reservedLegends));
  for (let i = slotTotal; i < expanded.length; i++) {
    extraLegends += TECH_LEGEND_COUNTS[expanded[i]];
  }

  return { parts, extraLegends };
}

/**
 * 智能狗粮 6 点探测初始均匀采样点（最多 4 点；后续由调用方在最优点 C 的 ±1 邻域补探 2 点）
 * 1:1 对齐 mod 23070.E
 */
export function pickSmartReserveCandidates(minReserve: number, maxReserve: number): number[] {
  const lo = Math.max(0, Math.floor(minReserve));
  const hi = Math.max(lo, Math.floor(maxReserve));
  const span = hi - lo + 1;
  if (span <= 4) {
    const out: number[] = [];
    for (let v = lo; v <= hi; v++) out.push(v);
    return out;
  }
  const picks = new Set<number>();
  for (let i = 0; i < 4; i++) {
    const v = lo + Math.round((i * (hi - lo)) / 3);
    picks.add(v);
  }
  return Array.from(picks).sort((a, b) => a - b);
}

/**
 * 枚举 r = 0..maxUseful，按 (parts, extraLegends) 签名去重，仅保留首次出现的最小 r，
 * 自动过滤因库存自然溢出而与 r=0 完全等价的冗余预留点。
 */
export function buildUniqueSmartReservePoints(
  inventory: Partial<Record<TechSlotRarity, number>>,
  robotCount: number,
  maxUseful: number,
): number[] {
  const hi = Number.isFinite(maxUseful) ? Math.max(0, Math.floor(maxUseful)) : 0;
  const n = Number.isFinite(robotCount) ? Math.max(0, Math.floor(robotCount)) : 0;
  const seen = new Set<string>();
  const unique: number[] = [];
  for (let r = 0; r <= hi; r++) {
    const { remaining, reserved } = reserveLegends(inventory, r);
    const { parts, extraLegends } = sliceFodderPool(remaining, n, reserved);
    const sig = `${parts.join(',')}|${extraLegends}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(r);
    }
  }
  return unique;
}

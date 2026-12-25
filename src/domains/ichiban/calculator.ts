import {
  ICHIBAN_DIAMOND_PER_TICKET,
  ICHIBAN_JACKPOT_YIELD_THRESHOLD,
  ICHIBAN_POINTS_PER_TICKET,
  ICHIBAN_RECOMMEND_YIELD_THRESHOLD,
  ICHIBAN_WATCH_YIELD_THRESHOLD,
  getIchibanBoxById,
} from "./catalog";
import {
  ICHIBAN_TIER_KEYS,
  type IchibanBoxSpec,
  type IchibanCalculationResult,
  type IchibanState,
  type IchibanStatus,
  type IchibanTierKey,
  type IchibanToggleKey,
} from "./types";

export const DEFAULT_EXCHANGE_FLAGS: Record<IchibanToggleKey, boolean> = {
  A: false,
  LAST: false,
  B: true,
  C: true,
  D: true,
  E: true,
  F: true,
  G: true,
};

export function clampTierCount(
  box: IchibanBoxSpec,
  tier: IchibanTierKey,
  value: number,
): number {
  const max = box.tiers[tier].maxStock;
  if (!Number.isFinite(value)) return max;
  return Math.max(0, Math.min(max, Math.round(value)));
}

export function createDefaultIchibanState(boxId: string): IchibanState {
  const box = getIchibanBoxById(boxId);
  const counts = {} as Record<IchibanTierKey, number>;
  for (const tier of ICHIBAN_TIER_KEYS) {
    counts[tier] = box.tiers[tier].maxStock;
  }
  return {
    boxId: box.id,
    counts,
    exchangeFlags: { ...DEFAULT_EXCHANGE_FLAGS },
  };
}

export function getIchibanStatusLabel(status: IchibanStatus): string {
  switch (status) {
    case "sold_out":
      return "已售罄";
    case "a_empty":
      return "A奖已空";
    case "jackpot":
      return "闭眼全包";
    case "recommend":
      return "推荐全包";
    case "loss":
      return "亏损";
    case "watch":
    default:
      return "建议观望";
  }
}

export function calculateIchibanMetrics(
  box: IchibanBoxSpec,
  state: IchibanState,
): IchibanCalculationResult {
  let remainingDraws = 0;
  let totalPoints = 0;
  let exchangePoints = 0;

  for (const tier of ICHIBAN_TIER_KEYS) {
    const count = clampTierCount(box, tier, state.counts[tier]);
    const tierPts = count * box.tiers[tier].points;
    remainingDraws += count;
    totalPoints += tierPts;
    if (state.exchangeFlags[tier]) {
      exchangePoints += tierPts;
    }
  }

  const hasFinalPrize = remainingDraws > 0;
  if (hasFinalPrize) {
    totalPoints += box.lastTier.points;
    if (state.exchangeFlags.LAST) {
      exchangePoints += box.lastTier.points;
    }
  }

  const rawTickets = remainingDraws * box.ticketCost;
  const rawDiamonds = rawTickets * ICHIBAN_DIAMOND_PER_TICKET;
  const redeemTickets = Math.floor(exchangePoints / ICHIBAN_POINTS_PER_TICKET);
  const leftoverPoints = exchangePoints % ICHIBAN_POINTS_PER_TICKET;
  const netTickets = Math.max(0, rawTickets - redeemTickets);
  const netDiamonds = netTickets * ICHIBAN_DIAMOND_PER_TICKET;
  const yieldRate =
    rawTickets > 0
      ? Math.floor((totalPoints / (rawTickets * ICHIBAN_POINTS_PER_TICKET)) * 100)
      : 0;

  const aRemain = clampTierCount(box, "A", state.counts.A);
  let status: IchibanStatus;
  if (remainingDraws === 0) {
    status = "sold_out";
  } else if (aRemain === 0) {
    status = "a_empty";
  } else if (yieldRate >= ICHIBAN_JACKPOT_YIELD_THRESHOLD) {
    status = "jackpot";
  } else if (yieldRate >= ICHIBAN_RECOMMEND_YIELD_THRESHOLD) {
    status = "recommend";
  } else if (yieldRate >= ICHIBAN_WATCH_YIELD_THRESHOLD) {
    status = "watch";
  } else {
    status = "loss";
  }

  return {
    remainingDraws,
    totalDraws: box.totalDraws,
    hasFinalPrize,
    rawTickets,
    rawDiamonds,
    totalPoints,
    exchangePoints,
    redeemTickets,
    leftoverPoints,
    netTickets,
    netDiamonds,
    yieldRate,
    status,
    statusLabel: getIchibanStatusLabel(status),
  };
}

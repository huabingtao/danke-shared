export const ICHIBAN_TIER_KEYS = ["A", "B", "C", "D", "E", "F", "G"] as const;
export type IchibanTierKey = (typeof ICHIBAN_TIER_KEYS)[number];
export type IchibanToggleKey = IchibanTierKey | "LAST";

export type IchibanTemplateKey =
  | "3p_160_core"
  | "3p_160_dual"
  | "2p_240_core"
  | "2p_120_epic"
  | "3p_80_epic"
  | "2p_80_suit";

export type IchibanStatus =
  | "jackpot"
  | "recommend"
  | "watch"
  | "loss"
  | "a_empty"
  | "sold_out";

export interface IchibanTierSpec {
  itemId: number;
  name: string;
  qty: number;
  maxStock: number;
  points: number;
  icon: string;
  quality: number;
}

export interface IchibanTemplateSpec {
  key: IchibanTemplateKey;
  label: string;
  ticketCost: 2 | 3;
  totalDraws: number;
  maxStocks: Record<IchibanTierKey, number>;
  points: Record<IchibanTierKey, number>;
  lastPoints: number;
}

export interface IchibanBoxSpec {
  id: string;
  boxId: number;
  seasonId: string;
  templateKey: IchibanTemplateKey;
  ticketCost: 2 | 3;
  totalDraws: number;
  name: string;
  shortTitle: string;
  tabLabel?: string;
  tiers: Record<IchibanTierKey, IchibanTierSpec>;
  lastTier: IchibanTierSpec;
}

export interface IchibanState {
  boxId: string;
  counts: Record<IchibanTierKey, number>;
  exchangeFlags: Record<IchibanToggleKey, boolean>;
}

export interface IchibanCalculationResult {
  remainingDraws: number;
  totalDraws: number;
  hasFinalPrize: boolean;
  rawTickets: number;
  rawDiamonds: number;
  totalPoints: number;
  exchangePoints: number;
  redeemTickets: number;
  leftoverPoints: number;
  netTickets: number;
  netDiamonds: number;
  yieldRate: number;
  status: IchibanStatus;
  statusLabel: string;
}

export interface IchibanTierRecognition {
  tier: IchibanTierKey;
  remain: number | null;
  total: number | null;
  dimmed: boolean;
  confidence: number;
}

export interface IchibanRecognitionResult {
  boxId: string;
  templateKey: IchibanTemplateKey;
  ticketCost: 2 | 3;
  counts: Record<IchibanTierKey, number>;
  topRemaining: number | null;
  topTotal: number | null;
  changedTiers: IchibanTierKey[];
  lowConfidenceTiers: IchibanTierKey[];
  tiers: Record<IchibanTierKey, IchibanTierRecognition>;
  minConfidence: number;
  warnings: string[];
}

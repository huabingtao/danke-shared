export interface Lme1MedalsSegment {
  min: number;
  max: number;
  a: number;
  b: number;
  errPct: number;
  p90Pct: number;
  within10Pct: number;
}

export interface Lme1MedalsEstimate {
  /** 预估远征一阶段奖牌分数（四舍五入整数） */
  medals: number;
  /** 社区统计落入预估值 ±10% 区间内的玩家占比（%） */
  within10Pct: number;
  /** 该分段平均相对误差（%） */
  errPct: number;
  /** 该分段 P90 相对误差（%） */
  p90Pct: number;
}

/**
 * 1:1 复刻 SIO module 56507 社区回归分段对数模型：medals = a * ln(v) + b
 * 输入 v 为 calcMode === 'damage' 且 gameMode === 'lme1' 时 evaluateLoadout().multiplier
 */
export const LME1_MEDALS_SEGMENTS: readonly Lme1MedalsSegment[] = [
  { min: 45612e13, max: 288e16, a: 384.31, b: -14847.73, errPct: 7.2, p90Pct: 28.7, within10Pct: 60 },
  { min: 288e16, max: 49e17, a: 217.31, b: -7749.8, errPct: 3, p90Pct: 23.1, within10Pct: 71 },
  { min: 49e17, max: 896e16, a: 243.91, b: -8894.35, errPct: 2.9, p90Pct: 15.7, within10Pct: 81 },
  { min: 896e16, max: Number.POSITIVE_INFINITY, a: 208.02, b: -7328.36, errPct: 1.2, p90Pct: 9.1, within10Pct: 91 },
] as const;

export const LME1_MEDALS_MIN_MULTIPLIER = LME1_MEDALS_SEGMENTS[0].min;

const evalSegment = (seg: Lme1MedalsSegment, v: number): number => seg.a * Math.log(v) + seg.b;

export const LME1_MEDALS_MIN_SCORE = Math.round(
  evalSegment(LME1_MEDALS_SEGMENTS[0], LME1_MEDALS_MIN_MULTIPLIER),
);

/**
 * 根据远征一阶段伤害模式计算结果 v 预估大约一阶段分数（奖牌数）
 * 当 v < 4.5612e17（约 779 分）低于回归区间下限时返回 null
 */
export function estimateLme1Medals(v: number): Lme1MedalsEstimate | null {
  if (!Number.isFinite(v) || v < LME1_MEDALS_SEGMENTS[0].min) {
    return null;
  }
  const seg =
    LME1_MEDALS_SEGMENTS.find((s) => v < s.max) ??
    LME1_MEDALS_SEGMENTS[LME1_MEDALS_SEGMENTS.length - 1];
  const raw = evalSegment(seg, v);
  if (raw <= 0) return null;
  return {
    medals: Math.round(raw),
    within10Pct: seg.within10Pct,
    errPct: seg.errPct,
    p90Pct: seg.p90Pct,
  };
}

/**
 * 反推某一阶段分数对应的 ln(v)（1:1 复刻 module 56507 逆函数）
 */
export function medalsToLogMultiplier(medals: number): number | null {
  const minRaw = evalSegment(LME1_MEDALS_SEGMENTS[0], LME1_MEDALS_SEGMENTS[0].min);
  if (!Number.isFinite(medals) || medals < minRaw) return null;
  const seg =
    LME1_MEDALS_SEGMENTS.find((s) => medals < evalSegment(s, s.max)) ??
    LME1_MEDALS_SEGMENTS[LME1_MEDALS_SEGMENTS.length - 1];
  return (medals - seg.b) / seg.a;
}

/**
 * 估算从 fromMedals 提升至 toMedals 所需的伤害倍率倍数
 */
export function estimateLme1MultiplierRatio(fromMedals: number, toMedals: number): number | null {
  const r1 = medalsToLogMultiplier(fromMedals);
  const r2 = medalsToLogMultiplier(toMedals);
  if (r1 === null || r2 === null) return null;
  return Math.exp(r2 - r1);
}

import type { StatKey } from '../constants/stat-keys';

export interface AttackBreakdownInput {
  /** 外部基础攻击残差（context.atkBase） */
  externalBaseAtk?: number;
  /** 外部最终攻击残差（context.atkFinal） */
  externalFinalAtk?: number;
  /** 各系统汇总属性（finalStats / buf 读取） */
  stats: Partial<Record<StatKey, number>>;
}

export interface AttackBreakdown {
  atkEquipTotal: number;
  atkHeroTotal: number;
  /** 各子系统贡献的基础攻击之和 = atkEquipTotal + atkHeroTotal */
  systemBaseAtk: number;
  /** 外部残差基础攻击 */
  externalBaseAtk: number;
  /** 面板基础攻击 = externalBaseAtk + systemBaseAtk */
  baseAtk: number;
  /** 各子系统贡献的固定最终攻击 */
  systemFinalAtk: number;
  /** 外部残差最终攻击 */
  externalFinalAtk: number;
  /** 面板最终攻击 = externalFinalAtk + systemFinalAtk */
  finalAtk: number;
  /** 攻击加成百分比 (%) */
  atkPercent: number;
  /** 精确总攻击（浮点，用于乘区热路径） */
  exactTotalAtk: number;
  /** 面板总攻击（向上取整，对齐游戏面板展示） */
  totalAtk: number;
}

export interface ExternalAttackResiduals {
  atkBase: number;
  atkFinal: number;
  systemBaseAtk: number;
  systemFinalAtk: number;
}

/**
 * 唯一真源（SSOT）：按 SIO 三层攻击公式统一拆解并计算基础攻击、最终攻击与总攻击。
 * - baseAtk = context.atkBase + atkEquip * (1 + atkEquipPercent/100) + atkHero * (1 + atkHeroPercent/100)
 * - finalAtk = context.atkFinal + atkFinal
 * - totalAtk = ceil(baseAtk * (1 + atkPercent/100) + finalAtk)
 */
export function computeAttackBreakdown(input: AttackBreakdownInput): AttackBreakdown {
  const { stats } = input;
  const externalBaseAtk = input.externalBaseAtk ?? 0;
  const externalFinalAtk = input.externalFinalAtk ?? 0;

  const atkEquipTotal = (stats.atkEquip ?? 0) * ((stats.atkEquipPercent ?? 0) / 100 + 1);
  const atkHeroTotal = (stats.atkHero ?? 0) * ((stats.atkHeroPercent ?? 0) / 100 + 1);
  const systemBaseAtk = atkEquipTotal + atkHeroTotal;
  const baseAtk = externalBaseAtk + systemBaseAtk;

  const systemFinalAtk = stats.atkFinal ?? 0;
  const finalAtk = externalFinalAtk + systemFinalAtk;

  const atkPercent = stats.atkPercent ?? 0;
  const exactTotalAtk = baseAtk * (1 + atkPercent / 100) + finalAtk;
  const totalAtk = Math.ceil(exactTotalAtk);

  return {
    atkEquipTotal,
    atkHeroTotal,
    systemBaseAtk,
    externalBaseAtk,
    baseAtk,
    systemFinalAtk,
    externalFinalAtk,
    finalAtk,
    atkPercent,
    exactTotalAtk,
    totalAtk,
  };
}

/**
 * computeAttackBreakdown 的精确逆运算：
 * 根据玩家输入的面板基础攻击与面板最终攻击，扣减当前已由各子系统算出的攻击，得到外部残差。
 */
export function deriveExternalAttackResiduals(
  panelBaseAtk: number,
  panelFinalAtk: number,
  stats: Partial<Record<StatKey, number>>,
  options?: { clampNonNegative?: boolean },
): ExternalAttackResiduals {
  const breakdown = computeAttackBreakdown({
    externalBaseAtk: 0,
    externalFinalAtk: 0,
    stats,
  });
  const rawBase = Math.round(panelBaseAtk - breakdown.systemBaseAtk);
  const rawFinal = Math.round(panelFinalAtk - breakdown.systemFinalAtk);
  const clamp = Boolean(options?.clampNonNegative);

  return {
    atkBase: clamp ? Math.max(0, rawBase) : rawBase,
    atkFinal: clamp ? Math.max(0, rawFinal) : rawFinal,
    systemBaseAtk: breakdown.systemBaseAtk,
    systemFinalAtk: breakdown.systemFinalAtk,
  };
}

import type { StatKey } from '../constants/stat-keys';
import type { AccountProfile, SioGameMode } from '../types/account-profile';

/**
 * 面向未来新分类的可扩展子系统属性贡献协议：
 * 任何新养成模块只需实现 ExternalSubsystemContributor 并注入 CombatContextLike.extraContributors，
 * 其产出的攻击与增伤词条会自动进入 baseStaticStats -> Float64Array -> 攻击汇总 -> 属性明细 -> 伤害计算。
 */
export interface SubsystemStatContribution {
  id: string;
  labelZh: string;
  stats: Partial<Record<StatKey, number>>;
}

export interface SubsystemContributorContext {
  profile?: AccountProfile;
  gameMode: SioGameMode;
  accumulatedStats: Readonly<Partial<Record<StatKey, number>>>;
}

export type ExternalSubsystemContributor = (
  ctx: SubsystemContributorContext,
) => SubsystemStatContribution | null | undefined;

export function resolveExtraSubsystemContributions(
  contributors: readonly ExternalSubsystemContributor[] | undefined,
  ctx: SubsystemContributorContext,
): SubsystemStatContribution[] {
  if (!contributors || contributors.length === 0) return [];
  const results: SubsystemStatContribution[] = [];
  for (let i = 0; i < contributors.length; i++) {
    const res = contributors[i](ctx);
    if (res && res.stats) {
      results.push(res);
    }
  }
  return results;
}

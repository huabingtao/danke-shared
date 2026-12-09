import type { CollectibleConfigState, SurvivorConfigState } from '../state/schema';

export interface SimpleModeDefaultPreset {
  /** 简单模式默认特工方案（本期留空，后续由业务方补充） */
  survivors: SurvivorConfigState | null;
  /** 简单模式默认收藏品方案（本期留空，后续由业务方补充） */
  collectibles: CollectibleConfigState | null;
}

/**
 * 简单模式外围默认底板预留口子。
 * 本期留空（全项面板由「详细属性」截图残差驱动）；后续配置默认特工与收藏品后将自动接入简单模式计算。
 */
export const SIMPLE_MODE_DEFAULT_PRESET: SimpleModeDefaultPreset = {
  survivors: null,
  collectibles: null,
};

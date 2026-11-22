export const CORE_IDS = [
  'refine_core',
  'pet_core',
  'mount_core',
  'relic_core',
  'resonance_chip',
  'agent_core',
] as const;

export type CoreId = (typeof CORE_IDS)[number];

export interface CoreCatalogItem {
  id: CoreId;
  name: string;
  price: number;
}

export interface CoreRowCounts {
  total: number;
  available: number;
}

export interface CoreInventoryItemView extends CoreCatalogItem, CoreRowCounts {
  diamondValue: number;
}

export interface CoreInventorySummaryView {
  totalCount: number;
  availableCount: number;
  totalDiamondValue: number;
}

export interface CoreInventoryView {
  updatedAt: string | null;
  summary: CoreInventorySummaryView;
  items: Record<CoreId, CoreInventoryItemView>;
}

export const CORE_CATALOG: readonly CoreCatalogItem[] = [
  { id: 'refine_core', name: '神炼核心', price: 21200 },
  { id: 'pet_core', name: '异宠核心', price: 17200 },
  { id: 'mount_core', name: '载具核心', price: 15200 },
  { id: 'relic_core', name: '神器核心', price: 15200 },
  { id: 'resonance_chip', name: '谐振芯片', price: 16300 },
  { id: 'agent_core', name: '特工觉醒核心', price: 15200 },
] as const;

function sanitizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(99999, Math.floor(value)));
}

export function buildCoreInventoryView(
  rawMap: Partial<Record<string, Partial<CoreRowCounts>>> = {},
  updatedAt: Date | string | null = null,
): CoreInventoryView {
  let totalCount = 0;
  let availableCount = 0;
  let totalDiamondValue = 0;
  const items = {} as Record<CoreId, CoreInventoryItemView>;

  for (const meta of CORE_CATALOG) {
    const raw = rawMap[meta.id];
    const total = sanitizeCount(raw?.total);
    const available = Math.min(total, sanitizeCount(raw?.available));
    const diamondValue = total * meta.price;

    totalCount += total;
    availableCount += available;
    totalDiamondValue += diamondValue;

    items[meta.id] = {
      id: meta.id,
      name: meta.name,
      price: meta.price,
      total,
      available,
      diamondValue,
    };
  }

  return {
    updatedAt:
      updatedAt instanceof Date
        ? updatedAt.toISOString()
        : typeof updatedAt === 'string'
          ? updatedAt
          : null,
    summary: {
      totalCount,
      availableCount,
      totalDiamondValue,
    },
    items,
  };
}

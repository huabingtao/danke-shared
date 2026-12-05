import { describe, expect, it, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { createMemoryStorageAdapter, createSwrResource } from '../src/platform';
import {
  buildEventCalendarViewModel,
  type EventCalendarPayload,
} from '../src/domains/event-calendar';
import { useEventCalendarController } from '../src/domains/event-calendar/hooks';

const MOCK_PAYLOAD: EventCalendarPayload = {
  serverDate: '2026-12-02',
  updatedAt: '2026-12-02T00:00:00Z',
  events: [
    {
      mainId: 'ev-active',
      title: '当前装备活动',
      category: 'equip',
      startDate: '2026-12-01',
      endDate: '2026-12-06',
      status: 'active',
      statusHint: '进行中',
      subItems: [],
      tasks: [],
      milestones: [],
      exchanges: [],
    } as unknown as EventCalendarPayload['events'][number],
    {
      mainId: 'ev-upcoming',
      title: '下期宠物活动',
      category: 'pet',
      startDate: '2026-12-07',
      endDate: '2026-12-12',
      status: 'upcoming',
      statusHint: '5天后',
      subItems: [],
      tasks: [],
      milestones: [],
      exchanges: [],
    } as unknown as EventCalendarPayload['events'][number],
    {
      mainId: 'ev-past',
      title: '上期配件活动',
      category: 'collect',
      startDate: '2026-11-25',
      endDate: '2026-11-30',
      status: 'past',
      statusHint: '已结束',
      subItems: [],
      tasks: [],
      milestones: [],
      exchanges: [],
    } as unknown as EventCalendarPayload['events'][number],
  ],
  standaloneItems: [
    {
      id: 'st-1',
      title: '版本更新庆典',
      startDate: '2026-12-08',
      endDate: '2026-12-10',
    } as unknown as EventCalendarPayload['standaloneItems'][number],
  ],
};

describe('event-calendar viewModel & controller hook', () => {
  it('computes active hero, filtered upcoming timeline, and past list', () => {
    const vmAll = buildEventCalendarViewModel(MOCK_PAYLOAD, {
      themeFilter: 'all',
      todayIso: '2026-12-02',
    });
    expect(vmAll.activeEv?.mainId).toBe('ev-active');
    expect(vmAll.timelineEntries.map((e) => e.kind)).toEqual(['event', 'standalone']);
    expect(vmAll.pastList.map((e) => e.mainId)).toEqual(['ev-past']);

    const vmPet = buildEventCalendarViewModel(MOCK_PAYLOAD, {
      themeFilter: 'pet',
      todayIso: '2026-12-02',
    });
    expect(vmPet.timelineEntries.map((e) => e.data.title)).toEqual(['下期宠物活动']);
    expect(vmPet.pastList).toEqual([]);
  });

  it('hydrates from SWR resource, filters by keyword, and selects event detail', async () => {
    const resource = createSwrResource<EventCalendarPayload>({
      storage: createMemoryStorageAdapter(),
      storageKey: 'ev-test',
      cacheOrigin: 'http://localhost:6101',
      ttlMs: 60_000,
      fetcher: vi.fn(async () => MOCK_PAYLOAD),
    });

    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useEventCalendarController({
        resource,
        initialEventId: 'ev-upcoming',
        onSelectedEventChange: onSelect,
      }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.activeEv?.mainId).toBe('ev-active');
    expect(result.current.drawerEvent?.mainId).toBe('ev-upcoming');

    act(() => {
      result.current.setSearchQuery('宠物');
    });
    expect(result.current.timelineEntries).toHaveLength(1);
    expect(result.current.timelineEntries[0].data.title).toBe('下期宠物活动');

    act(() => {
      result.current.closeDetailOverlay();
    });
    expect(result.current.drawerEvent).toBeNull();
    expect(onSelect).toHaveBeenCalledWith(null);
  });
});

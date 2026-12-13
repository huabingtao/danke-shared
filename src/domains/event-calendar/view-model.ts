import {
  buildCalendarRecords,
  computeEventRuntimeStatus,
  getCardSubItems,
  getCarryoverStandaloneSubItems,
  type CalendarRecord,
  type EventCalendarPayload,
  type EventCategory,
  type EventScheduleItem,
  type EventSubItem,
  type StandaloneScheduleItem,
} from './index';
import {
  buildPastTimelineGroups,
  buildTimelineGroups,
  type TimelineGroup,
} from './timeline-groups';

export type EventThemeFilter = 'all' | Exclude<EventCategory, 'other'>;

export const EVENT_THEME_FILTERS: Array<{ key: EventThemeFilter; label: string }> = [
  { key: 'all', label: '全部主题' },
  { key: 'equip', label: '装备 · 载具' },
  { key: 'collect', label: '配件 · 收藏品' },
  { key: 'pet', label: '宠物 · 特工' },
];

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export type TimelineEntry =
  | { kind: 'event'; startDate: string; data: EventScheduleItem }
  | { kind: 'standalone'; startDate: string; data: StandaloneScheduleItem };

export interface EventCalendarViewModelOptions {
  themeFilter: EventThemeFilter;
  searchQuery?: string;
  todayIso: string;
}

export interface EventCalendarViewModel {
  allEvents: EventScheduleItem[];
  activeEv: EventScheduleItem | null;
  carryoverSubItems: EventSubItem[];
  carryoverSubIdSet: Set<string>;
  timelineEntries: TimelineEntry[];
  timelineGroups: TimelineGroup[];
  pastTimelineGroups: TimelineGroup[];
  pastList: EventScheduleItem[];
  calendarRecords: CalendarRecord[];
}

function matchesEventQuery(ev: EventScheduleItem, query: string): boolean {
  if (!query) return true;
  if (ev.title.toLowerCase().includes(query)) return true;
  if (ev.gameplayLabel && ev.gameplayLabel.toLowerCase().includes(query)) return true;
  if (ev.categoryLabel && ev.categoryLabel.toLowerCase().includes(query)) return true;
  if (ev.oneLineTip && ev.oneLineTip.toLowerCase().includes(query)) return true;
  if (ev.highlights?.some((h) => h.name.toLowerCase().includes(query))) return true;
  if (ev.exchanges?.some((ex) => ex.name.toLowerCase().includes(query))) return true;
  if (ev.subItems?.some((si) => si.title.toLowerCase().includes(query))) return true;
  return false;
}

function matchesStandaloneQuery(item: StandaloneScheduleItem, query: string): boolean {
  if (!query) return true;
  if (item.title.toLowerCase().includes(query)) return true;
  if (item.categoryLabel && item.categoryLabel.toLowerCase().includes(query)) return true;
  if (item.highlights?.some((h) => h.name.toLowerCase().includes(query))) return true;
  if (item.detailBullets?.some((b) => b.toLowerCase().includes(query))) return true;
  return false;
}

export function buildEventCalendarViewModel(
  payload: EventCalendarPayload | null,
  options: EventCalendarViewModelOptions,
): EventCalendarViewModel {
  const { themeFilter, todayIso } = options;
  const query = (options.searchQuery ?? '').trim().toLowerCase();

  const allEvents = (payload?.events ?? []).map((ev) => {
    const runtime = computeEventRuntimeStatus(ev, todayIso);
    if (runtime.status === ev.status && runtime.statusHint === ev.statusHint) {
      return ev;
    }
    return { ...ev, status: runtime.status, statusHint: runtime.statusHint };
  });

  const activeEv =
    allEvents.find((e) => e.status === 'active') ||
    allEvents.find((e) => e.status === 'upcoming') ||
    allEvents[0] ||
    null;

  const carryoverSubItems = getCarryoverStandaloneSubItems(
    activeEv,
    payload?.standaloneItems ?? [],
    todayIso,
  );
  const carryoverSubIdSet = new Set(carryoverSubItems.map((si) => si.id));

  const upcomingEvs = allEvents.filter(
    (e) =>
      e.status === 'upcoming' &&
      (activeEv ? e.mainId !== activeEv.mainId : true) &&
      (themeFilter === 'all' || e.category === themeFilter) &&
      matchesEventQuery(e, query),
  );

  const cardSubIds = new Set<string>();
  for (const ev of allEvents) {
    for (const si of getCardSubItems(ev)) {
      cardSubIds.add(si.id);
    }
  }
  for (const si of carryoverSubItems) {
    cardSubIds.add(si.id);
  }

  const timelineEntries: TimelineEntry[] = upcomingEvs.map((ev) => ({
    kind: 'event',
    startDate: ev.startDate,
    data: ev,
  }));

  if (themeFilter === 'all' && activeEv) {
    const seenSt = new Set<string>();
    for (const item of payload?.standaloneItems ?? []) {
      if (!item.id || cardSubIds.has(item.id) || seenSt.has(item.id)) continue;
      seenSt.add(item.id);
      if (item.startDate >= activeEv.startDate && matchesStandaloneQuery(item, query)) {
        timelineEntries.push({ kind: 'standalone', startDate: item.startDate, data: item });
      }
    }
  }
  timelineEntries.sort((a, b) => a.startDate.localeCompare(b.startDate));

  const pastList = allEvents
    .filter(
      (e) =>
        e.status === 'past' &&
        (activeEv ? e.mainId !== activeEv.mainId : true) &&
        (themeFilter === 'all' || e.category === themeFilter) &&
        matchesEventQuery(e, query),
    )
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  const calendarRecords = payload ? buildCalendarRecords(payload) : [];
  const timelineInput = {
    events: allEvents,
    standaloneItems: payload?.standaloneItems ?? [],
    heroMainId: activeEv?.mainId ?? null,
  };
  const timelineGroups = buildTimelineGroups(timelineInput, todayIso);
  const pastTimelineGroups = buildPastTimelineGroups(timelineInput, todayIso);

  return {
    allEvents,
    activeEv,
    carryoverSubItems,
    carryoverSubIdSet,
    timelineEntries,
    timelineGroups,
    pastTimelineGroups,
    pastList,
    calendarRecords,
  };
}

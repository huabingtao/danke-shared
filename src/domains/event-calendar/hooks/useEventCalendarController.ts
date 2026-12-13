import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DankeFeedbackAdapter, SwrResource } from '../../../platform';
import {
  getTodayIsoBjt,
  type CalendarRecord,
  type EventCalendarPayload,
} from '../index';
import {
  buildEventCalendarViewModel,
  type EventThemeFilter,
} from '../view-model';

export interface UseEventCalendarControllerOptions {
  resource: SwrResource<EventCalendarPayload>;
  feedback?: DankeFeedbackAdapter;
  initialPayload?: EventCalendarPayload | null;
  initialEventId?: string | null;
  autoRefreshIntervalMs?: number;
  wrapFirstLoad?: <T>(promise: Promise<T>) => Promise<T>;
  wrapManualRefresh?: <T>(promise: Promise<T>) => Promise<T>;
  formatError?: (error: unknown) => string;
  onSelectedEventChange?: (mainId: string | null) => void;
}

function defaultFormatError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return '活动日程加载失败，请稍后重试';
}

export function useEventCalendarController({
  resource,
  feedback,
  initialPayload = null,
  initialEventId = null,
  autoRefreshIntervalMs = 30 * 1000,
  wrapFirstLoad,
  wrapManualRefresh,
  formatError = defaultFormatError,
  onSelectedEventChange,
}: UseEventCalendarControllerOptions) {
  const [payload, setPayload] = useState<EventCalendarPayload | null>(
    () => resource.peek()?.data ?? initialPayload ?? null,
  );
  const [loading, setLoading] = useState<boolean>(() => !resource.peek()?.data && !initialPayload);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const [themeFilter, setThemeFilter] = useState<EventThemeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPast, setShowPast] = useState(false);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [liveTodayIso, setLiveTodayIso] = useState<string>(() => getTodayIsoBjt());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Overlays state
  const [calOpen, setCalOpen] = useState(false);
  const [drawerEventId, setDrawerEventIdState] = useState<string | null>(initialEventId);
  const [standaloneModalId, setStandaloneModalId] = useState<string | null>(null);
  const [calDetailItem, setCalDetailItem] = useState<CalendarRecord | null>(null);
  const [returnToCal, setReturnToCal] = useState(false);

  const setDrawerEventId = useCallback(
    (nextId: string | null) => {
      setDrawerEventIdState(nextId);
      onSelectedEventChange?.(nextId);
    },
    [onSelectedEventChange],
  );

  useEffect(() => {
    let active = true;
    setFailed('');
    const swr = resource.peek();
    if (attempt === 0 && swr?.isFresh) {
      setLoading(false);
      return;
    }

    const hasCache = Boolean(swr?.data ?? initialPayload);
    const forceRefresh = attempt > 0;
    const rawTask = resource.revalidate({ forceRefresh });
    const task = !hasCache && wrapFirstLoad ? wrapFirstLoad(rawTask) : rawTask;

    task
      .then((res) => {
        if (!active) return;
        if (res.changed || !hasCache || !payload) {
          setPayload(res.data);
        }
        setLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        setLoading(false);
        if (!hasCache) {
          setFailed(formatError(error));
        }
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, resource]);

  const handleRefresh = useCallback(() => {
    if (refreshing) return;
    setRefreshing(true);
    const rawTask = resource.revalidate({ forceRefresh: true });
    const task = wrapManualRefresh ? wrapManualRefresh(rawTask) : rawTask;
    task
      .then((res) => {
        setFailed('');
        if (res.changed || !payload) {
          setPayload(res.data);
        }
      })
      .catch((error) => {
        if (payload) {
          feedback?.toast('刷新失败，已保留当前数据');
        } else {
          setFailed(formatError(error));
        }
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [payload, refreshing, resource, wrapManualRefresh, feedback, formatError]);

  const retry = useCallback(() => {
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  const syncIfDateRolledOver = useCallback(() => {
    const now = new Date();
    setNowMs(now.getTime());
    const nowBjt = getTodayIsoBjt(now);
    setLiveTodayIso((prev) => (prev === nowBjt ? prev : nowBjt));
    if (payload && payload.serverDate && payload.serverDate !== nowBjt) {
      resource
        .revalidate({ forceRefresh: true })
        .then((res) => {
          if (res.changed) {
            setPayload(res.data);
          }
        })
        .catch(() => {
          // 离线时仍由本地 liveTodayIso 自动切换当期置顶活动
        });
    }
  }, [payload, resource]);

  useEffect(() => {
    if (autoRefreshIntervalMs <= 0) return;
    const timer = setInterval(syncIfDateRolledOver, autoRefreshIntervalMs);
    return () => clearInterval(timer);
  }, [syncIfDateRolledOver, autoRefreshIntervalMs]);

  const todayIso =
    payload?.serverDate && payload.serverDate >= liveTodayIso
      ? payload.serverDate
      : liveTodayIso;

  const viewModel = useMemo(
    () => buildEventCalendarViewModel(payload, { themeFilter, searchQuery, todayIso }),
    [payload, themeFilter, searchQuery, todayIso],
  );

  const drawerEvent = useMemo(() => {
    if (!drawerEventId || !payload) return null;
    return (
      viewModel.allEvents.find((e) => e.mainId === drawerEventId) ??
      payload.events.find((e) => e.mainId === drawerEventId) ??
      null
    );
  }, [drawerEventId, payload, viewModel.allEvents]);

  const standaloneModalItem = useMemo(() => {
    if (!standaloneModalId || !payload) return null;
    return payload.standaloneItems.find((s) => s.id === standaloneModalId) ?? null;
  }, [standaloneModalId, payload]);

  const openEventDrawer = useCallback(
    (mainId: string, fromCal = false) => {
      setStandaloneModalId(null);
      setCalDetailItem(null);
      if (!fromCal) {
        setCalOpen(false);
      }
      setReturnToCal(false);
      setDrawerEventId(mainId);
    },
    [setDrawerEventId],
  );

  const openStandaloneModal = useCallback(
    (id: string, fromCal = false) => {
      setDrawerEventId(null);
      setCalDetailItem(null);
      if (!fromCal) {
        setCalOpen(false);
      }
      setReturnToCal(false);
      setStandaloneModalId(id);
    },
    [setDrawerEventId],
  );

  const openCalDetail = useCallback(
    (rec: CalendarRecord) => {
      setDrawerEventId(null);
      setStandaloneModalId(null);
      setReturnToCal(false);
      setCalDetailItem(rec);
    },
    [setDrawerEventId],
  );

  const closeSimpleModal = useCallback(() => {
    setStandaloneModalId(null);
    setCalDetailItem(null);
  }, []);

  const closeDetailOverlay = useCallback(() => {
    setDrawerEventId(null);
    setStandaloneModalId(null);
    setCalDetailItem(null);
    if (returnToCal) {
      setCalOpen(true);
    }
    setReturnToCal(false);
  }, [returnToCal, setDrawerEventId]);

  const handleToggleCalendar = useCallback(() => {
    if (calOpen) {
      setCalOpen(false);
      setReturnToCal(false);
    } else {
      setDrawerEventId(null);
      setStandaloneModalId(null);
      setCalDetailItem(null);
      setReturnToCal(false);
      setCalOpen(true);
    }
  }, [calOpen, setDrawerEventId]);

  const handleSelectCalRecord = useCallback(
    (rec: CalendarRecord) => {
      if (rec.kind === 'event') {
        openEventDrawer(rec.targetId, true);
      } else if (rec.kind === 'standalone') {
        openStandaloneModal(rec.targetId, true);
      } else {
        openCalDetail(rec);
      }
    },
    [openEventDrawer, openStandaloneModal, openCalDetail],
  );

  const toggleCardAttached = useCallback((mainId: string): boolean => {
    let nextExpanded = false;
    setExpandedCards((prev) => {
      nextExpanded = !prev[mainId];
      return { ...prev, [mainId]: nextExpanded };
    });
    return nextExpanded;
  }, []);

  const showPastSection = showPast || themeFilter !== 'all' || searchQuery.trim().length > 0;

  return {
    payload,
    loading,
    failed,
    refreshing,
    themeFilter,
    setThemeFilter,
    searchQuery,
    setSearchQuery,
    showPast,
    setShowPast,
    showPastSection,
    expandedCards,
    toggleCardAttached,
    todayIso,
    nowMs,
    viewModel,
    // Convenience aliases matching miniapp & web consumers
    activeEv: viewModel.activeEv,
    carryoverSubItems: viewModel.carryoverSubItems,
    carryoverSubIdSet: viewModel.carryoverSubIdSet,
    timelineEntries: viewModel.timelineEntries,
    timelineGroups: viewModel.timelineGroups,
    pastTimelineGroups: viewModel.pastTimelineGroups,
    pastList: viewModel.pastList,
    calendarRecords: viewModel.calendarRecords,
    // Overlays
    calOpen,
    setCalOpen,
    drawerEventId,
    drawerEvent,
    standaloneModalItem,
    calDetailItem,
    openEventDrawer,
    openStandaloneModal,
    openCalDetail,
    closeSimpleModal,
    closeDetailOverlay,
    handleToggleCalendar,
    handleSelectCalRecord,
    // Actions
    handleRefresh,
    retry,
    syncIfDateRolledOver,
  };
}

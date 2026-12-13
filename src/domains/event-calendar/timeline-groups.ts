import {
  formatShortDotDate,
  type EventCategory,
  type EventHighlightItem,
  type EventScheduleItem,
  type EventSubItem,
  type StandaloneScheduleItem,
} from './index';

export type TimelineCardKind = 'event' | 'standalone' | 'sub';

export interface TimelineCard {
  key: string;
  kind: TimelineCardKind;
  id: string;
  parentMainId?: string;
  title: string;
  icon: string;
  tag: string;
  category?: EventCategory;
  rewards: EventHighlightItem[];
  snippet: string;
  dateLabel: string;
  startDate: string;
  endDate: string | null;
  status: 'active' | 'redeem' | 'upcoming' | 'past';
  clickable?: boolean;
  eventData?: EventScheduleItem;
  standaloneData?: StandaloneScheduleItem;
  subData?: EventSubItem;
}

export interface TimelineGroup {
  dateIso: string;
  dateKey: string;
  cards: TimelineCard[];
}

export interface BuildTimelineGroupsInput {
  events: EventScheduleItem[];
  standaloneItems: StandaloneScheduleItem[];
  heroMainId?: string | null;
}

export function formatNodeDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}.${m[2]}.${m[3]}`;
  return String(iso).replace(/-/g, '.');
}

export function formatRangeLabel(startDate: string, endDate?: string | null): string {
  const s = formatShortDotDate(startDate);
  if (!s) return '';
  if (endDate && endDate !== startDate) {
    const e = formatShortDotDate(endDate);
    if (e) return `${s}-${e}`;
  }
  return s;
}

function cleanMarkdownLine(line: string): string {
  let out = line.trim();
  if (!out) return '';
  if (/^:::(button|pack-button)\[[^\]]*\]/.test(out)) return '';
  if (/^:::/.test(out)) return '';
  if (/^[-*_]{3,}$/.test(out)) return '';
  if (/^\|[\s:-]+\|/.test(out)) return '';

  // Remove inline image tokens and {{macro}}
  out = out.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  out = out.replace(/\{\{[^}]+\}\}/g, '');
  // Remove color wrappers like {red:text} or <color=#xxx>text</color>
  out = out.replace(/\{[^:}]+:([^}]+)\}/g, '$1');
  out = out.replace(/<\/?color[^>]*>/gi, '');
  // Remove markdown links [text](url) -> text
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Remove headings, quotes, list bullets, bold/italic/code
  out = out.replace(/^#{1,6}\s+/, '');
  out = out.replace(/^>\s*/, '');
  out = out.replace(/^[-*+]\s+/, '');
  out = out.replace(/^\d+[.)]\s+/, '');
  out = out.replace(/[*_`~]/g, '');

  // If it's a markdown table row, join non-empty cells with spaces
  if (out.includes('|')) {
    const cells = out
      .split('|')
      .map((c) => c.trim())
      .filter(Boolean);
    out = cells.join(' · ');
  }

  return out.replace(/\s+/g, ' ').trim();
}

export function extractSnippet(
  input: string | string[] | null | undefined,
  fallback = '点击查看详情',
): string {
  const lines = Array.isArray(input)
    ? input.flatMap((item) => String(item || '').split(/\r?\n/))
    : String(input || '').split(/\r?\n/);

  for (const raw of lines) {
    const cleaned = cleanMarkdownLine(raw);
    if (cleaned) {
      return cleaned;
    }
  }
  return fallback;
}

function resolveEventProgressStatus(
  ev: EventScheduleItem,
  todayIso: string,
): 'active' | 'redeem' | 'upcoming' | 'past' {
  if (ev.status === 'past') return 'past';
  if (ev.status === 'upcoming') return 'upcoming';
  if (ev.hasExtraRedeemDay && ev.redeemDate && todayIso === ev.redeemDate) {
    return 'redeem';
  }
  return 'active';
}

function inferSubItemTag(sub: EventSubItem): string {
  const text = sub.title || '';
  if (/钻石/.test(text)) return '钻石';
  if (/新系统|系统/.test(text)) return '新系统';
  if (/改版|优化/.test(text)) return '改版';
  if (/更新|版本/.test(text)) return '更新';
  if (/特惠|礼包|特卖/.test(text)) return '限时特惠';
  if (/收藏/.test(text)) return '限定收藏';
  return '活动';
}

export function eventToTimelineCard(ev: EventScheduleItem, todayIso: string): TimelineCard {
  const end = ev.hasExtraRedeemDay && ev.redeemDate ? ev.redeemDate : ev.endDate;
  return {
    key: `ev-${ev.mainId}`,
    kind: 'event',
    id: ev.mainId,
    title: ev.title,
    icon: ev.ticket?.icon || '',
    tag: ev.categoryLabel || '活动',
    category: ev.category,
    rewards: (ev.highlights || []).slice(0, 3),
    snippet: extractSnippet(ev.oneLineTip, ev.categoryLabel || '点击查看详情'),
    dateLabel: formatRangeLabel(ev.startDate, end),
    startDate: ev.startDate,
    endDate: end || null,
    status: resolveEventProgressStatus(ev, todayIso),
    clickable: ev.clickable !== false,
    eventData: ev,
  };
}

export function buildTimelineGroups(
  input: BuildTimelineGroupsInput,
  todayIso: string,
): TimelineGroup[] {
  const { events, standaloneItems, heroMainId } = input;
  const groupMap = new Map<string, TimelineCard[]>();
  const standaloneIdSet = new Set<string>();

  const pushCard = (card: TimelineCard) => {
    const groupIso = card.startDate < todayIso ? todayIso : card.startDate;
    const list = groupMap.get(groupIso);
    if (list) {
      list.push(card);
    } else {
      groupMap.set(groupIso, [card]);
    }
  };

  for (const ev of events) {
    if (heroMainId && ev.mainId === heroMainId) continue;
    if (ev.status === 'past') continue;
    pushCard(eventToTimelineCard(ev, todayIso));
  }

  for (const item of standaloneItems) {
    if (!item.id) continue;
    if (standaloneIdSet.has(item.id)) continue;
    standaloneIdSet.add(item.id);
    const effectiveEnd = item.endDate || item.startDate;
    if (effectiveEnd < todayIso) continue;
    const tag = item.categoryLabel || '活动';
    pushCard({
      key: `st-${item.id}`,
      kind: 'standalone',
      id: item.id,
      title: item.title,
      icon: item.icon || '',
      tag,
      rewards: [],
      snippet: extractSnippet(item.cardDesc || item.detailBullets, tag),
      dateLabel: formatRangeLabel(item.startDate, item.endDate),
      startDate: item.startDate,
      endDate: item.endDate,
      status: item.startDate <= todayIso ? 'active' : 'upcoming',
      clickable: item.clickable !== false,
      standaloneData: item,
    });
  }

  const seenSubIds = new Set<string>();
  for (const ev of events) {
    for (const si of ev.subItems || []) {
      if (!si.id || standaloneIdSet.has(si.id) || seenSubIds.has(si.id)) continue;
      seenSubIds.add(si.id);
      const effectiveEnd = si.endDate || si.startDate;
      if (effectiveEnd < todayIso) continue;
      const tag = inferSubItemTag(si);
      pushCard({
        key: `sub-${si.id}`,
        kind: 'sub',
        id: si.id,
        parentMainId: ev.mainId,
        title: si.title,
        icon: si.icon || '',
        tag,
        rewards: [],
        snippet: extractSnippet(si.cardDesc || si.desc, tag),
        dateLabel: formatRangeLabel(si.startDate, si.endDate),
        startDate: si.startDate,
        endDate: si.endDate,
        status: si.startDate <= todayIso ? 'active' : 'upcoming',
        clickable: si.clickable !== false,
        subData: si,
      });
    }
  }

  const kindRank: Record<TimelineCardKind, number> = {
    event: 0,
    standalone: 1,
    sub: 2,
  };

  return Array.from(groupMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateIso, cards]) => ({
      dateIso,
      dateKey: formatNodeDate(dateIso),
      cards: cards.sort((a, b) => {
        const kr = kindRank[a.kind] - kindRank[b.kind];
        if (kr !== 0) return kr;
        const sr = a.startDate.localeCompare(b.startDate);
        if (sr !== 0) return sr;
        return a.title.localeCompare(b.title, 'zh-CN');
      }),
    }));
}

export function buildPastTimelineGroups(
  input: BuildTimelineGroupsInput,
  todayIso: string,
): TimelineGroup[] {
  const { events, standaloneItems, heroMainId } = input;
  const groupMap = new Map<string, TimelineCard[]>();
  const standaloneIdSet = new Set<string>();

  const pushCard = (card: TimelineCard) => {
    const groupIso = card.startDate;
    const list = groupMap.get(groupIso);
    if (list) {
      list.push(card);
    } else {
      groupMap.set(groupIso, [card]);
    }
  };

  for (const ev of events) {
    if (heroMainId && ev.mainId === heroMainId) continue;
    if (ev.status !== 'past') continue;
    pushCard(eventToTimelineCard(ev, todayIso));
  }

  for (const item of standaloneItems) {
    if (!item.id) continue;
    if (standaloneIdSet.has(item.id)) continue;
    standaloneIdSet.add(item.id);
    const effectiveEnd = item.endDate || item.startDate;
    if (effectiveEnd >= todayIso) continue;
    const tag = item.categoryLabel || '活动';
    pushCard({
      key: `past-st-${item.id}`,
      kind: 'standalone',
      id: item.id,
      title: item.title,
      icon: item.icon || '',
      tag,
      rewards: [],
      snippet: extractSnippet(item.cardDesc || item.detailBullets, tag),
      dateLabel: formatRangeLabel(item.startDate, item.endDate),
      startDate: item.startDate,
      endDate: item.endDate,
      status: 'past',
      clickable: item.clickable !== false,
      standaloneData: item,
    });
  }

  const seenSubIds = new Set<string>();
  for (const ev of events) {
    for (const si of ev.subItems || []) {
      if (!si.id || standaloneIdSet.has(si.id) || seenSubIds.has(si.id)) continue;
      seenSubIds.add(si.id);
      const effectiveEnd = si.endDate || si.startDate;
      if (effectiveEnd >= todayIso) continue;
      const tag = inferSubItemTag(si);
      pushCard({
        key: `past-sub-${si.id}`,
        kind: 'sub',
        id: si.id,
        parentMainId: ev.mainId,
        title: si.title,
        icon: si.icon || '',
        tag,
        rewards: [],
        snippet: extractSnippet(si.cardDesc || si.desc, tag),
        dateLabel: formatRangeLabel(si.startDate, si.endDate),
        startDate: si.startDate,
        endDate: si.endDate,
        status: 'past',
        clickable: si.clickable !== false,
        subData: si,
      });
    }
  }

  const kindRank: Record<TimelineCardKind, number> = {
    event: 0,
    standalone: 1,
    sub: 2,
  };

  return Array.from(groupMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateIso, cards]) => ({
      dateIso,
      dateKey: formatNodeDate(dateIso),
      cards: cards.sort((a, b) => {
        const kr = kindRank[a.kind] - kindRank[b.kind];
        if (kr !== 0) return kr;
        const sr = b.startDate.localeCompare(a.startDate);
        if (sr !== 0) return sr;
        return a.title.localeCompare(b.title, 'zh-CN');
      }),
    }));
}

export type EventCategory = 'equip' | 'collect' | 'pet' | 'other';
export type EventStatus = 'active' | 'upcoming' | 'past';

export interface EventTicketInfo {
  name: string;
  price: number;
  initGiven: number;
  adTickets?: number;
  nonChestTotal: number;
  maxTaskTotal: number;
  shopReturn: number;
  icon: string;
  chestMax: number;
}

export interface EventTokenInfo {
  id: string;
  name: string;
  icon: string;
}

export interface EventHighlightItem {
  name: string;
  shortName: string;
  icon: string;
}

export interface EventTaskLine {
  name: string;
  tiers: number;
  maxTarget: number;
  tickets: number;
}

export interface EventChestNode {
  chests: number;
  chestTickets: number;
  taskTotal: number;
  withInitTotal: number;
}

export interface EventMilestoneItem {
  tier: number;
  score: number;
  rewardText: string;
  itemName: string;
  count: number;
  icon: string;
  isCore: boolean;
  isSpotlight: boolean;
}

export interface EventExchangeItem {
  idx: number;
  name: string;
  count: number;
  cost: number;
  tokenName: string;
  tokenIcon: string;
  limitText: string;
  totalCost: number;
  priority: 'must' | 'high' | 'normal' | string;
  priorityLabel: string;
  icon: string;
  diamondUnitValue?: number;
  diamondPerToken?: number;
  isGoodValue?: boolean;
}

export interface EventRankTier {
  range: string;
  rewards: string;
}

export interface EventSpecialMode {
  name: string;
  desc: string;
}

export interface EventSubItem {
  id: string;
  title: string;
  icon: string;
  desc: string;
  startDate: string;
  endDate: string | null;
  placement: 'card' | 'timeline' | string;
}

export interface EventMediaInfo {
  rankImage: string | null;
  gameplayImage: string | null;
  gameplayCaption: string | null;
}

export interface EventScheduleItem {
  id?: string;
  mainId: string;
  slug: string;
  title: string;
  startDate: string;
  endDate: string;
  redeemDate: string | null;
  dateRangeDot: string;
  redeemDot: string;
  hasExtraRedeemDay: boolean;
  category: EventCategory;
  categoryLabel: string;
  gameplayLabel: string;
  linkedTool: string;
  oneLineTip: string;
  status: EventStatus;
  statusHint: string;
  specialMode: EventSpecialMode;
  ticket: EventTicketInfo;
  tokens: EventTokenInfo[];
  highlights: EventHighlightItem[];
  taskLines: EventTaskLine[];
  chestNodes: EventChestNode[];
  milestones: EventMilestoneItem[];
  exchanges: EventExchangeItem[];
  hasRank: boolean;
  rankTiers: EventRankTier[];
  rules: string[];
  subItems: EventSubItem[];
  media: EventMediaInfo;
  isPublished?: boolean;
}

export interface StandaloneScheduleItem {
  id: string;
  title: string;
  icon: string;
  startDate: string;
  endDate: string | null;
  dateRangeDot: string;
  categoryLabel: string;
  highlights: EventHighlightItem[];
  detailBullets: string[];
  isPublished?: boolean;
}

export interface EventCalendarPayload {
  serverDate: string;
  updatedAt: string;
  events: EventScheduleItem[];
  standaloneItems: StandaloneScheduleItem[];
}

export interface CalendarRecord {
  id: string;
  kind: 'event' | 'sub' | 'standalone';
  targetId: string;
  subId?: string;
  title: string;
  desc: string;
  startDate: string;
  endDate: string;
  hasExplicitEnd: boolean;
  category: EventCategory;
  categoryLabel?: string;
  gameplayLabel?: string;
  highlightLabel?: string;
  icon: string;
}

export interface CalendarDayCell {
  iso: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

export interface CalendarBarSegment {
  rec: CalendarRecord;
  colStart: number; // 1..7
  colEnd: number;   // 1..7
  span: number;
  continuesLeft: boolean;
  continuesRight: boolean;
  isFirstInMonth: boolean;
}

export interface CalendarWeekLayout {
  days: CalendarDayCell[];
  lanes: CalendarBarSegment[][];
}

export interface CalendarMonthLayout {
  ym: string;
  title: string;
  weeks: CalendarWeekLayout[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeCategory(value: unknown): EventCategory {
  if (value === 'equip' || value === 'collect' || value === 'pet' || value === 'other') {
    return value;
  }
  return 'other';
}

export function getTodayIsoBjt(now: Date = new Date()): string {
  const bjtMs = now.getTime() + 8 * 60 * 60 * 1000;
  const d = new Date(bjtMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getBjtDayStartMs(isoDate: string): number {
  if (!ISO_DATE_RE.test(isoDate)) return NaN;
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0, 0) - 8 * 60 * 60 * 1000;
}

export function getBjtDayEndMs(isoDate: string): number {
  if (!ISO_DATE_RE.test(isoDate)) return NaN;
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d + 1, 0, 0, 0) - 8 * 60 * 60 * 1000;
}

function formatDurationDaysHoursMins(totalMinutes: number): string {
  const mins = Math.max(1, Math.floor(totalMinutes));
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  if (days > 0) {
    return `${days}天${hours}小时${remMins}分`;
  }
  if (hours > 0) {
    return `${hours}小时${remMins}分`;
  }
  return `${remMins}分`;
}

/**
 * 按东八区（UTC+8）次日 00:00（结束日 24:00）计算活动精确到分钟的倒计时文案。
 */
export function formatEventCountdownBjt(
  ev: { startDate: string; endDate: string; redeemDate?: string | null; hasExtraRedeemDay?: boolean },
  now: Date = new Date(),
): string {
  const effectiveEnd = ev.endDate || ev.startDate;
  if (!ISO_DATE_RE.test(ev.startDate) || !ISO_DATE_RE.test(effectiveEnd)) {
    return '';
  }
  const nowMs = now.getTime();
  const startMs = getBjtDayStartMs(ev.startDate);
  const endMs = getBjtDayEndMs(effectiveEnd);

  if (nowMs < startMs) {
    const diffMins = Math.max(1, Math.ceil((startMs - nowMs) / 60000));
    return `距开启 ${formatDurationDaysHoursMins(diffMins)}`;
  }

  if (nowMs < endMs) {
    const diffMins = Math.max(1, Math.ceil((endMs - nowMs) / 60000));
    return `剩余${formatDurationDaysHoursMins(diffMins)}`;
  }

  if (ev.hasExtraRedeemDay && ev.redeemDate && ISO_DATE_RE.test(ev.redeemDate)) {
    const redeemEndMs = getBjtDayEndMs(ev.redeemDate);
    if (nowMs < redeemEndMs) {
      const diffMins = Math.max(1, Math.ceil((redeemEndMs - nowMs) / 60000));
      return `兑换剩余${formatDurationDaysHoursMins(diffMins)}`;
    }
  }

  return '已结束';
}

export function formatCompactTokenCount(value: number | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num < 1000) return String(Math.round(num));
  const kVal = num / 1000;
  const fixed = kVal >= 100 ? Math.round(kVal).toString() : kVal.toFixed(1).replace(/\.0$/, '');
  return `${fixed}K`;
}

export function formatShortDotDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[2]}.${m[3]}`;
  return String(iso);
}

export function formatCnFullDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

export function formatDateRangeDot(startDate: string, endDate?: string | null): string {
  const s = formatShortDotDate(startDate);
  if (!s) return '';
  if (endDate && endDate !== startDate) {
    return `${s} - ${formatShortDotDate(endDate)}`;
  }
  return `${s} 开启`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  if (!ISO_DATE_RE.test(fromIso) || !ISO_DATE_RE.test(toIso)) return 0;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

export function computeEventRuntimeStatus(
  ev: { startDate: string; endDate: string; redeemDate?: string | null; hasExtraRedeemDay?: boolean },
  todayIso: string,
): { status: EventStatus; statusHint: string } {
  const effectiveEnd = ev.endDate || ev.startDate;
  if (!ISO_DATE_RE.test(ev.startDate) || !ISO_DATE_RE.test(effectiveEnd) || !ISO_DATE_RE.test(todayIso)) {
    return { status: 'upcoming', statusHint: '' };
  }

  if (todayIso < ev.startDate) {
    const daysUntil = diffDaysIso(todayIso, ev.startDate);
    return {
      status: 'upcoming',
      statusHint: daysUntil === 1 ? '明日开启' : `${daysUntil}天后开启`,
    };
  }

  if (todayIso <= effectiveEnd) {
    const daysLeft = diffDaysIso(todayIso, effectiveEnd);
    return {
      status: 'active',
      statusHint: daysLeft === 0 ? '今日截止' : `剩余${daysLeft}天`,
    };
  }

  if (ev.hasExtraRedeemDay && ev.redeemDate && ISO_DATE_RE.test(ev.redeemDate) && todayIso <= ev.redeemDate) {
    return {
      status: 'active',
      statusHint: '今日兑换截止',
    };
  }

  return { status: 'past', statusHint: '已结束' };
}

export function getChestMax(ev: Pick<EventScheduleItem, 'ticket' | 'chestNodes'> | null | undefined): number {
  if (!ev) return 600;
  if (ev.ticket?.chestMax && ev.ticket.chestMax > 0) return Number(ev.ticket.chestMax);
  const nodes = ev.chestNodes || [];
  return nodes.length > 0 ? Number(nodes[nodes.length - 1].chests) : 600;
}

export function getChestNode(
  ev: Pick<EventScheduleItem, 'ticket' | 'chestNodes'> | null | undefined,
  chests: number,
): EventChestNode {
  if (!ev) return { chests: 0, chestTickets: 0, taskTotal: 0, withInitTotal: 0 };
  const nodes = ev.chestNodes || [];
  if (!nodes.length) {
    return {
      chests: 0,
      chestTickets: 0,
      taskTotal: 0,
      withInitTotal: ev.ticket?.nonChestTotal || 0,
    };
  }
  const maxC = getChestMax(ev);
  const clamped = Math.max(0, Math.min(maxC, Number(chests) || 0));
  const exact = nodes.find((n) => n.chests === clamped);
  if (exact) return exact;
  let best = nodes[0];
  for (const n of nodes) {
    if (n.chests <= clamped) best = n;
    else break;
  }
  return best;
}

export function formatTaskLineLabel(tl: Pick<EventTaskLine, 'name' | 'maxTarget'>): string {
  const name = String(tl.name || '');
  const m = name.match(/^(.+?)[（(](.+?)[）)]$/);
  if (m) {
    const baseName = m[1].replace(/游戏$/, '');
    return `${baseName}${tl.maxTarget}${m[2]}`;
  }
  return tl.maxTarget > 0 ? `${name}${tl.maxTarget}次` : name;
}

export function formatSubItemTitle(title: string): string {
  return String(title || '').replace(/^(?:期间换季|本期新开|同期新开|伴随活动)[：:]\s*/, '');
}

export function formatSubItemTime(item: { startDate?: string; endDate?: string | null }): string {
  if (!item?.startDate) return '';
  return formatDateRangeDot(item.startDate, item.endDate);
}

export function getCardSubItems(ev: Pick<EventScheduleItem, 'subItems'> | null | undefined): EventSubItem[] {
  if (!ev || !Array.isArray(ev.subItems)) return [];
  return ev.subItems.filter((item) => item.placement !== 'timeline');
}

export function shiftYearMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatYearMonthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${y}年${m}月`;
}

export function getMonthBounds(ym: string): { monthStart: string; monthEnd: string } {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return {
    monthStart: `${y}-${mm}-01`,
    monthEnd: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function buildCalendarRecords(payload: Pick<EventCalendarPayload, 'events' | 'standaloneItems'>): CalendarRecord[] {
  const records: CalendarRecord[] = [];
  const seenIds = new Set<string>();

  for (const ev of payload.events || []) {
    const id = `ev-${ev.mainId}`;
    if (!seenIds.has(id) && ISO_DATE_RE.test(ev.startDate)) {
      seenIds.add(id);
      records.push({
        id,
        kind: 'event',
        targetId: ev.mainId,
        title: ev.title,
        desc: ev.oneLineTip || '',
        startDate: ev.startDate,
        endDate: ISO_DATE_RE.test(ev.endDate) ? ev.endDate : ev.startDate,
        hasExplicitEnd: Boolean(ev.endDate && ev.endDate !== ev.startDate),
        category: ev.category || 'other',
        categoryLabel: ev.categoryLabel || '',
        gameplayLabel: ev.gameplayLabel || '',
        highlightLabel: ev.highlights?.[0]?.shortName || ev.highlights?.[0]?.name || '',
        icon: ev.ticket?.icon || '',
      });
    }

    for (const si of getCardSubItems(ev)) {
      if (!ISO_DATE_RE.test(si.startDate)) continue;
      const sid = `sub-${si.id}`;
      if (seenIds.has(sid)) continue;
      seenIds.add(sid);
      const validEnd = si.endDate && ISO_DATE_RE.test(si.endDate) ? si.endDate : si.startDate;
      records.push({
        id: sid,
        kind: 'sub',
        targetId: ev.mainId,
        subId: si.id,
        title: formatSubItemTitle(si.title),
        desc: si.desc || '',
        startDate: si.startDate,
        endDate: validEnd,
        hasExplicitEnd: Boolean(si.endDate && ISO_DATE_RE.test(si.endDate)),
        category: 'other',
        icon: si.icon || ev.ticket?.icon || '',
      });
    }
  }

  for (const item of payload.standaloneItems || []) {
    if (!item?.id || !ISO_DATE_RE.test(item.startDate)) continue;
    const stId = `st-${item.id}`;
    if (seenIds.has(stId)) continue;
    seenIds.add(stId);
    const validEnd = item.endDate && ISO_DATE_RE.test(item.endDate) ? item.endDate : item.startDate;
    records.push({
      id: stId,
      kind: 'standalone',
      targetId: item.id,
      title: item.title,
      desc: Array.isArray(item.detailBullets) ? item.detailBullets.join('\n') : '',
      startDate: item.startDate,
      endDate: validEnd,
      hasExplicitEnd: Boolean(item.endDate && ISO_DATE_RE.test(item.endDate)),
      category: 'other',
      icon: item.icon || '',
    });
  }

  return records;
}

export function buildCalendarMonthLayout(
  ym: string,
  records: CalendarRecord[],
  todayIso: string,
): CalendarMonthLayout {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const firstDow = (first.getUTCDay() + 6) % 7; // Monday = 0
  const startUtc = Date.UTC(y, m - 1, 1 - firstDow);

  const rawWeeks: CalendarDayCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const days: CalendarDayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(startUtc + (w * 7 + d) * 24 * 60 * 60 * 1000);
      const iso = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}-${String(cur.getUTCDate()).padStart(2, '0')}`;
      days.push({
        iso,
        day: cur.getUTCDate(),
        inMonth: cur.getUTCMonth() === m - 1,
        isToday: iso === todayIso,
      });
    }
    if (w >= 4 && !days.some((x) => x.inMonth)) break;
    rawWeeks.push(days);
  }

  const { monthStart, monthEnd } = getMonthBounds(ym);
  const monthRecords = records
    .filter((r) => r.startDate <= monthEnd && r.endDate >= monthStart)
    .map((r) => ({
      ...r,
      clipStart: r.startDate < monthStart ? monthStart : r.startDate,
      clipEnd: r.endDate > monthEnd ? monthEnd : r.endDate,
    }));

  const seenInMonth = new Set<string>();
  const weeks: CalendarWeekLayout[] = [];

  for (const days of rawWeeks) {
    const inMonthIndices: number[] = [];
    days.forEach((d, idx) => {
      if (d.inMonth) inMonthIndices.push(idx);
    });
    if (!inMonthIndices.length) continue;

    const firstInIdx = inMonthIndices[0];
    const lastInIdx = inMonthIndices[inMonthIndices.length - 1];
    const wInStart = days[firstInIdx].iso;
    const wInEnd = days[lastInIdx].iso;

    const segs: Omit<CalendarBarSegment, 'isFirstInMonth'>[] = [];
    for (const rec of monthRecords) {
      if (rec.clipStart > wInEnd || rec.clipEnd < wInStart) continue;
      let sIdx = -1;
      let eIdx = -1;
      for (let i = firstInIdx; i <= lastInIdx; i++) {
        const iso = days[i].iso;
        if (iso >= rec.clipStart && iso <= rec.clipEnd) {
          if (sIdx === -1) sIdx = i;
          eIdx = i;
        }
      }
      if (sIdx === -1 || eIdx === -1) continue;
      const colStart = sIdx + 1;
      const colEnd = eIdx + 1;
      segs.push({
        rec,
        colStart,
        colEnd,
        span: colEnd - colStart + 1,
        continuesLeft: rec.startDate < days[sIdx].iso,
        continuesRight: rec.endDate > days[eIdx].iso,
      });
    }

    segs.sort(
      (a, b) =>
        a.colStart - b.colStart ||
        b.span - a.span ||
        String(a.rec.id).localeCompare(String(b.rec.id)),
    );

    const lanes: CalendarBarSegment[][] = [];
    const laneEnds: number[] = [];
    for (const seg of segs) {
      const isFirstInMonth = !seenInMonth.has(seg.rec.id);
      if (isFirstInMonth) seenInMonth.add(seg.rec.id);
      const fullSeg: CalendarBarSegment = { ...seg, isFirstInMonth };

      let placed = false;
      for (let li = 0; li < lanes.length; li++) {
        if (laneEnds[li] < seg.colStart) {
          lanes[li].push(fullSeg);
          laneEnds[li] = seg.colEnd;
          placed = true;
          break;
        }
      }
      if (!placed) {
        lanes.push([fullSeg]);
        laneEnds.push(seg.colEnd);
      }
    }

    weeks.push({ days, lanes });
  }

  return {
    ym,
    title: formatYearMonthTitle(ym),
    weeks,
  };
}

export function parseEventCalendarPayload(
  raw: unknown,
  resolveAssetUrl: (value: unknown) => string | null = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null),
): EventCalendarPayload {
  if (!isRecord(raw) || !Array.isArray(raw.events)) {
    throw new Error('活动日程数据格式异常，请稍后重试');
  }

  const serverDate = ISO_DATE_RE.test(asString(raw.serverDate))
    ? asString(raw.serverDate)
    : getTodayIsoBjt();
  const updatedAt = asString(raw.updatedAt, new Date().toISOString());

  const resolveUrl = (val: unknown): string => resolveAssetUrl(val) ?? '';

  const events: EventScheduleItem[] = [];
  for (const row of raw.events) {
    if (!isRecord(row)) continue;
    const mainId = asString(row.mainId).trim();
    const title = asString(row.title).trim();
    const startDate = asString(row.startDate).trim();
    const endDate = asString(row.endDate).trim() || startDate;
    if (!mainId || !title || !ISO_DATE_RE.test(startDate)) continue;

    const redeemDateRaw = asString(row.redeemDate).trim();
    const redeemDate = ISO_DATE_RE.test(redeemDateRaw) ? redeemDateRaw : null;
    const hasExtraRedeemDay = asBool(row.hasExtraRedeemDay, Boolean(redeemDate));
    const runtime = computeEventRuntimeStatus({ startDate, endDate, redeemDate, hasExtraRedeemDay }, serverDate);

    const rawTicket = isRecord(row.ticket) ? row.ticket : {};
    const ticket: EventTicketInfo = {
      name: asString(rawTicket.name, '活动券'),
      price: asNumber(rawTicket.price, 0),
      initGiven: asNumber(rawTicket.initGiven, 0),
      adTickets: asNumber(rawTicket.adTickets, 1),
      nonChestTotal: asNumber(rawTicket.nonChestTotal, 0),
      maxTaskTotal: asNumber(rawTicket.maxTaskTotal, 0),
      shopReturn: asNumber(rawTicket.shopReturn, 0),
      icon: resolveUrl(rawTicket.icon),
      chestMax: asNumber(rawTicket.chestMax, 600),
    };

    const tokens: EventTokenInfo[] = Array.isArray(row.tokens)
      ? row.tokens.filter(isRecord).map((t) => ({
          id: asString(t.id),
          name: asString(t.name),
          icon: resolveUrl(t.icon),
        }))
      : [];

    const highlights: EventHighlightItem[] = Array.isArray(row.highlights)
      ? row.highlights.filter(isRecord).map((h) => ({
          name: asString(h.name),
          shortName: asString(h.shortName, asString(h.name)),
          icon: resolveUrl(h.icon),
        }))
      : [];

    const taskLines: EventTaskLine[] = Array.isArray(row.taskLines)
      ? row.taskLines.filter(isRecord).map((tl) => ({
          name: asString(tl.name),
          tiers: asNumber(tl.tiers, 0),
          maxTarget: asNumber(tl.maxTarget, 0),
          tickets: asNumber(tl.tickets, 0),
        }))
      : [];

    const chestNodes: EventChestNode[] = Array.isArray(row.chestNodes)
      ? row.chestNodes.filter(isRecord).map((cn) => ({
          chests: asNumber(cn.chests, 0),
          chestTickets: asNumber(cn.chestTickets, 0),
          taskTotal: asNumber(cn.taskTotal, 0),
          withInitTotal: asNumber(cn.withInitTotal, 0),
        }))
      : [];

    const milestones: EventMilestoneItem[] = Array.isArray(row.milestones)
      ? row.milestones.filter(isRecord).map((ms, idx) => ({
          tier: asNumber(ms.tier, idx + 1),
          score: asNumber(ms.score, 0),
          rewardText: asString(ms.rewardText),
          itemName: asString(ms.itemName),
          count: asNumber(ms.count, 1),
          icon: resolveUrl(ms.icon),
          isCore: asBool(ms.isCore, false),
          isSpotlight: asBool(ms.isSpotlight, false),
        }))
      : [];

    const exchanges: EventExchangeItem[] = Array.isArray(row.exchanges)
      ? row.exchanges.filter(isRecord).map((ex, idx) => ({
          idx: asNumber(ex.idx, idx + 1),
          name: asString(ex.name),
          count: asNumber(ex.count, 1),
          cost: asNumber(ex.cost, 0),
          tokenName: asString(ex.tokenName),
          tokenIcon: resolveUrl(ex.tokenIcon),
          limitText: asString(ex.limitText),
          totalCost: asNumber(ex.totalCost, 0),
          priority: asString(ex.priority, 'normal'),
          priorityLabel: asString(ex.priorityLabel),
          icon: resolveUrl(ex.icon),
          diamondUnitValue:
            ex.diamondUnitValue !== undefined && ex.diamondUnitValue !== null
              ? asNumber(ex.diamondUnitValue, 0)
              : undefined,
          diamondPerToken:
            ex.diamondPerToken !== undefined && ex.diamondPerToken !== null
              ? asNumber(ex.diamondPerToken, 0)
              : undefined,
          isGoodValue: Boolean(ex.isGoodValue),
        }))
      : [];

    const rankTiers: EventRankTier[] = Array.isArray(row.rankTiers)
      ? row.rankTiers.filter(isRecord).map((rt) => ({
          range: asString(rt.range),
          rewards: asString(rt.rewards),
        }))
      : [];

    const rules: string[] = Array.isArray(row.rules)
      ? row.rules.map((r) => asString(r)).filter(Boolean)
      : [];

    const subItems: EventSubItem[] = Array.isArray(row.subItems)
      ? row.subItems.filter(isRecord).map((si) => ({
          id: asString(si.id),
          title: formatSubItemTitle(asString(si.title)),
          icon: resolveUrl(si.icon),
          desc: asString(si.desc),
          startDate: asString(si.startDate),
          endDate: asString(si.endDate).trim() || null,
          placement: asString(si.placement, 'card'),
        }))
      : [];

    const rawMedia = isRecord(row.media) ? row.media : {};
    const media: EventMediaInfo = {
      rankImage: resolveAssetUrl(rawMedia.rankImage),
      gameplayImage: resolveAssetUrl(rawMedia.gameplayImage),
      gameplayCaption: asString(rawMedia.gameplayCaption).trim() || null,
    };

    const rawSpecial = isRecord(row.specialMode) ? row.specialMode : {};
    const specialMode: EventSpecialMode = {
      name: asString(rawSpecial.name),
      desc: asString(rawSpecial.desc),
    };

    events.push({
      id: asString(row.id) || undefined,
      mainId,
      slug: asString(row.slug, mainId),
      title,
      startDate,
      endDate,
      redeemDate,
      dateRangeDot: asString(row.dateRangeDot) || formatDateRangeDot(startDate, endDate),
      redeemDot: asString(row.redeemDot) || (redeemDate ? formatShortDotDate(redeemDate) : ''),
      hasExtraRedeemDay,
      category: normalizeCategory(row.category),
      categoryLabel: asString(row.categoryLabel, '其他'),
      gameplayLabel: asString(row.gameplayLabel),
      linkedTool: asString(row.linkedTool),
      oneLineTip: asString(row.oneLineTip),
      status: runtime.status,
      statusHint: runtime.statusHint,
      specialMode,
      ticket,
      tokens,
      highlights,
      taskLines,
      chestNodes,
      milestones,
      exchanges,
      hasRank: asBool(row.hasRank, false),
      rankTiers,
      rules,
      subItems,
      media,
      isPublished: row.isPublished === undefined ? true : Boolean(row.isPublished),
    });
  }

  events.sort((a, b) => a.startDate.localeCompare(b.startDate));

  const standaloneItems: StandaloneScheduleItem[] = [];
  if (Array.isArray(raw.standaloneItems)) {
    for (const item of raw.standaloneItems) {
      if (!isRecord(item)) continue;
      const id = asString(item.id).trim();
      const title = asString(item.title).trim();
      const startDate = asString(item.startDate).trim();
      if (!id || !title || !ISO_DATE_RE.test(startDate)) continue;
      const endDate = asString(item.endDate).trim() || null;
      standaloneItems.push({
        id,
        title,
        icon: resolveUrl(item.icon),
        startDate,
        endDate,
        dateRangeDot: asString(item.dateRangeDot) || formatDateRangeDot(startDate, endDate),
        categoryLabel: asString(item.categoryLabel, '其他'),
        highlights: Array.isArray(item.highlights)
          ? item.highlights.filter(isRecord).map((h) => ({
              name: asString(h.name),
              shortName: asString(h.shortName, asString(h.name)),
              icon: resolveUrl(h.icon),
            }))
          : [],
        detailBullets: Array.isArray(item.detailBullets)
          ? item.detailBullets.map((b) => asString(b)).filter(Boolean)
          : [],
        isPublished: item.isPublished === undefined ? true : Boolean(item.isPublished),
      });
    }
  }
  standaloneItems.sort((a, b) => a.startDate.localeCompare(b.startDate));

  return {
    serverDate,
    updatedAt,
    events,
    standaloneItems,
  };
}

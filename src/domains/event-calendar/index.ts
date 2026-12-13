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
  cardDesc?: string;
  startDate: string;
  endDate: string | null;
  placement: 'card' | 'timeline' | string;
  enableExpandToggle?: boolean;
  clickable?: boolean;
  itemIcons?: Record<string, string>;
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
  scorePerTicket?: number;
  hasDetailData?: boolean;
  clickable?: boolean;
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
  cardDesc?: string;
  enableExpandToggle?: boolean;
  clickable?: boolean;
  itemIcons?: Record<string, string>;
  isPublished?: boolean;
}

export interface StandalonePackItem {
  name: string;
  shortName: string;
  count: number;
  countText: string;
}

export interface StandalonePackTier {
  price: string;
  usd: string;
  items: StandalonePackItem[];
}

export interface StandalonePackDay {
  date: string;
  shortDate: string;
  weekdayLabel: string;
  tiers: StandalonePackTier[];
}

export interface MarkdownInlineSpan {
  text: string;
  bold?: boolean;
  code?: boolean;
  image?: string;
  color?: string;
}

export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; spans: MarkdownInlineSpan[] }
  | { kind: 'bullet'; spans: MarkdownInlineSpan[] }
  | { kind: 'quote'; spans: MarkdownInlineSpan[] }
  | { kind: 'divider' }
  | { kind: 'paragraph'; spans: MarkdownInlineSpan[] }
  | {
      kind: 'table';
      headers: MarkdownInlineSpan[][];
      rows: MarkdownInlineSpan[][][];
      colWidths?: Array<number | null>;
      tableIndex?: number;
    };

export type StandaloneDetailSection =
  | {
      kind: 'markdown';
      blocks: MarkdownBlock[];
      rawText: string;
      displayAsButton?: boolean;
      buttonLabel?: string;
    }
  | {
      kind: 'packs';
      packDays: StandalonePackDay[];
      displayAsButton?: boolean;
      buttonLabel?: string;
    };

export interface ParsedStandaloneDetail {
  packDays: StandalonePackDay[];
  markdownBlocks: MarkdownBlock[];
  rawMarkdownText: string;
  sections: StandaloneDetailSection[];
  beforePackMarkdownText: string;
  afterPackMarkdownText: string;
  packDisplayAsButton: boolean;
  packButtonLabel: string;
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
  cardDesc?: string;
  startDate: string;
  endDate: string;
  hasExplicitEnd: boolean;
  category: EventCategory;
  categoryLabel?: string;
  gameplayLabel?: string;
  highlightLabel?: string;
  icon: string;
  hasDetailData?: boolean;
  clickable?: boolean;
  enableExpandToggle?: boolean;
  itemIcons?: Record<string, string>;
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

/**
 * 提取开始早于当期主活动、但截止今日仍在持续中的独立非核心活动，
 * 转换为附属条目以便收起展示在当期主活动卡片下方。
 */
export function getCarryoverStandaloneSubItems(
  activeEvent: Pick<EventScheduleItem, 'startDate' | 'subItems'> | null | undefined,
  standaloneItems: StandaloneScheduleItem[] | null | undefined,
  todayIso: string,
): EventSubItem[] {
  if (!activeEvent || !Array.isArray(standaloneItems) || !ISO_DATE_RE.test(todayIso)) {
    return [];
  }
  const existingIds = new Set(getCardSubItems(activeEvent).map((si) => si.id));
  const seenIds = new Set<string>();
  const result: EventSubItem[] = [];

  for (const item of standaloneItems) {
    if (!item?.id || !ISO_DATE_RE.test(item.startDate)) continue;
    if (existingIds.has(item.id) || seenIds.has(item.id)) continue;
    const effectiveEnd =
      item.endDate && ISO_DATE_RE.test(item.endDate) ? item.endDate : item.startDate;
    if (item.startDate < activeEvent.startDate && effectiveEnd >= todayIso) {
      seenIds.add(item.id);
      const packSummary = summarizeStandalonePack(item.detailBullets);
      result.push({
        id: item.id,
        title: item.title,
        icon: item.icon || '',
        desc:
          packSummary ||
          (Array.isArray(item.detailBullets) ? item.detailBullets.filter(Boolean).join('；') : ''),
        startDate: item.startDate,
        endDate: item.endDate ?? null,
        placement: 'card',
      });
    }
  }

  result.sort((a, b) => a.startDate.localeCompare(b.startDate));
  return result;
}

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function getWeekdayCn(isoDate: string): string {
  if (!ISO_DATE_RE.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  return WEEKDAY_CN[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] || '';
}

export function shortenPackItemName(name: string): string {
  const clean = name.trim();
  if (!clean) return '';
  if (clean.includes('核心自选宝箱精华')) return '核心精华';
  if (clean.includes('核心自选宝箱')) return '核心自选';
  if (clean.includes('谐振芯片与传奇收藏品')) return '芯片/传奇';
  if (clean.includes('传奇载具碎片')) return '载具碎片';
  if (clean.includes('传奇收藏品碎片')) return '传奇碎片';
  if (clean.includes('至宝收藏品')) return '至宝自选';
  if (clean.includes('史诗收藏品')) return '收藏品箱';
  if (clean.includes('史诗零件')) return '史诗零件';
  if (clean.includes('零件宝箱钥匙')) return '零件钥匙';
  if (clean.includes('S级杰出装备')) return 'S装备箱';
  if (clean.includes('S级杰出军备')) return 'S军备箱';
  if (clean.includes('史诗配件自选')) return '配件自选';
  if (clean.includes('史诗配件宝箱')) return '配件宝箱';
  if (clean.includes('SP特工万能碎片')) return 'SP碎片';
  if (clean.includes('史诗宠物')) return '史诗宠物';
  return clean.length > 5 ? clean.slice(0, 5) : clean;
}

const MARKDOWN_COLOR_ALIASES: Record<string, string> = {
  red: 'red',
  红: 'red',
  红色: 'red',
  orange: 'orange',
  橙: 'orange',
  橙色: 'orange',
  gold: 'gold',
  yellow: 'gold',
  金: 'gold',
  金色: 'gold',
  黄: 'gold',
  黄色: 'gold',
  green: 'green',
  绿: 'green',
  绿色: 'green',
  blue: 'blue',
  蓝: 'blue',
  蓝色: 'blue',
  purple: 'purple',
  紫: 'purple',
  紫色: 'purple',
  gray: 'gray',
  grey: 'gray',
  灰: 'gray',
  灰色: 'gray',
};

function normalizeMarkdownColor(raw: string): string | null {
  const key = raw.trim().toLowerCase();
  if (!key) return null;
  if (MARKDOWN_COLOR_ALIASES[key]) return MARKDOWN_COLOR_ALIASES[key];
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(key)) return key;
  return null;
}

export function parseMarkdownInline(text: string): MarkdownInlineSpan[] {
  const spans: MarkdownInlineSpan[] = [];
  const tokenRe =
    /(!\[[^\]]*\]\([^)]+\)|\{(?:#[0-9a-fA-F]{3,6}|[a-zA-Z\u4e00-\u9fa5]{1,8})[:：][^}]+\}|<color=(?:#[0-9a-fA-F]{3,6}|[a-zA-Z\u4e00-\u9fa5]{1,8})>[^<]+<\/color>|\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      spans.push({ text: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('![')) {
      const imgMatch = token.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (imgMatch) {
        spans.push({ text: imgMatch[1].trim(), image: imgMatch[2].trim() });
      } else {
        spans.push({ text: token });
      }
    } else if (token.startsWith('{') && token.endsWith('}')) {
      const colorMatch = token.match(/^\{([^:：]+)[:：](.+)\}$/);
      const color = colorMatch ? normalizeMarkdownColor(colorMatch[1]) : null;
      if (colorMatch && color) {
        let inner = colorMatch[2];
        let bold = false;
        if (inner.startsWith('**') && inner.endsWith('**') && inner.length > 4) {
          inner = inner.slice(2, -2);
          bold = true;
        }
        spans.push({ text: inner, color, ...(bold ? { bold: true } : {}) });
      } else {
        spans.push({ text: token });
      }
    } else if (token.startsWith('<color=') && token.endsWith('</color>')) {
      const tagMatch = token.match(/^<color=([^>]+)>(.+)<\/color>$/);
      const color = tagMatch ? normalizeMarkdownColor(tagMatch[1]) : null;
      if (tagMatch && color) {
        let inner = tagMatch[2];
        let bold = false;
        if (inner.startsWith('**') && inner.endsWith('**') && inner.length > 4) {
          inner = inner.slice(2, -2);
          bold = true;
        }
        spans.push({ text: inner, color, ...(bold ? { bold: true } : {}) });
      } else {
        spans.push({ text: token });
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      spans.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      spans.push({ text: token.slice(1, -1), code: true });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    spans.push({ text: text.slice(lastIndex) });
  }
  return spans.length > 0 ? spans : [{ text }];
}

function isMarkdownTableRow(line: string): boolean {
  return line.startsWith('|') && line.endsWith('|') && line.length >= 3;
}

function isMarkdownTableSeparator(line: string): boolean {
  if (!isMarkdownTableRow(line)) return false;
  const cells = line
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitMarkdownTableCells(line: string): string[] {
  return line
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim());
}

const EXPLICIT_PACK_PRICE_RE =
  /^(?:[¥￥$]\d+(?:\.\d+)?|免费(?:领取|领)?|\d+(?:\.\d+)?(?:元|钻|钻石|点券|积分))$/;

function matchPackTierLine(
  cleanedLine: string,
  inDateSection: boolean,
): { price: string; usd: string; itemsRaw: string } | null {
  const colonMatch = cleanedLine.match(/^([^:：]+?)\s*[:：]\s*(.+)$/);
  if (!colonMatch) return null;

  const rawHead = colonMatch[1].trim();
  const itemsRaw = colonMatch[2].trim();
  if (!rawHead || !itemsRaw) return null;

  const headMatch = rawHead.match(/^([^（(]+?)(?:\s*[（(]([^）)]+)[）)])?$/);
  if (!headMatch) return null;

  const price = headMatch[1].trim().replace(/^￥/, '¥');
  const usd = (headMatch[2] || '').trim();
  if (!price) return null;

  const isExplicitPrice = EXPLICIT_PACK_PRICE_RE.test(price);
  const isContextualTier =
    inDateSection &&
    price.length <= 20 &&
    !/^[#>\-•【\[]/.test(price) &&
    /[×xX*]\s*\d+/.test(itemsRaw);

  if (!isExplicitPrice && !isContextualTier) return null;
  return { price, usd, itemsRaw };
}

/**
 * 解析独立日程说明：
 * - 自动识别每日多档礼包（日期行 + 价格/免费/钻石档位: 道具×数量）输出 packDays；
 * - 其余内容按标准 Markdown（标题、加粗、行内代码、无序/有序列表、引用、分割线）输出 markdownBlocks。
 */
export function parseStandaloneDetailBlocks(
  input: string | string[] | null | undefined,
): ParsedStandaloneDetail {
  const rawLines = Array.isArray(input)
    ? input.flatMap((line) => String(line ?? '').split('\n'))
    : typeof input === 'string'
      ? input.split('\n')
      : [];

  const packDays: StandalonePackDay[] = [];
  const markdownBlocks: MarkdownBlock[] = [];
  const rawMarkdownLines: string[] = [];
  const rawSections: StandaloneDetailSection[] = [];
  let currentDay: StandalonePackDay | null = null;
  let currentMdSection: {
    kind: 'markdown';
    blocks: MarkdownBlock[];
    rawLines: string[];
    displayAsButton?: boolean;
    buttonLabel?: string;
  } | null = null;
  let currentPacksSection: {
    kind: 'packs';
    packDays: StandalonePackDay[];
    displayAsButton?: boolean;
    buttonLabel?: string;
  } | null = null;
  let inButtonDirective = false;
  let buttonDirectiveLabel = '';
  let inPackButtonDirective = false;
  let packButtonDirectiveLabel = '';
  let pendingTableColWidths: Array<number | null> | null = null;
  let pendingTableColWidthsLine: string | null = null;
  let tableCounter = 0;

  const TABLE_COLS_COMMENT_RE = /^<!--\s*table-cols:\s*([0-9,\s]+?)\s*-->$/i;

  const flushMdSection = () => {
    if (currentMdSection && currentMdSection.blocks.length > 0) {
      // 去掉末尾仅作块间分隔的空行，保留内部空行
      const trimmedEndLines = [...currentMdSection.rawLines];
      while (trimmedEndLines.length > 0 && trimmedEndLines[trimmedEndLines.length - 1] === '') {
        trimmedEndLines.pop();
      }
      while (trimmedEndLines.length > 0 && trimmedEndLines[0] === '') {
        trimmedEndLines.shift();
      }
      rawSections.push({
        kind: 'markdown',
        blocks: currentMdSection.blocks,
        rawText: trimmedEndLines.join('\n'),
        ...(currentMdSection.displayAsButton
          ? { displayAsButton: true, buttonLabel: currentMdSection.buttonLabel }
          : {}),
      });
    }
    currentMdSection = null;
  };

  const flushPacksSection = () => {
    if (currentPacksSection && currentPacksSection.packDays.length > 0) {
      rawSections.push(currentPacksSection);
    }
    currentPacksSection = null;
  };

  const pushMdBlock = (block: MarkdownBlock, rawLine: string) => {
    flushPacksSection();
    if (!currentMdSection) {
      currentMdSection = {
        kind: 'markdown',
        blocks: [],
        rawLines: [],
        ...(inButtonDirective ? { displayAsButton: true, buttonLabel: buttonDirectiveLabel } : {}),
      };
    }
    currentMdSection.blocks.push(block);
    currentMdSection.rawLines.push(rawLine);
    markdownBlocks.push(block);
    rawMarkdownLines.push(rawLine);
  };

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const rawLine = rawLines[lineIdx];
    const line = rawLine.trim();

    if (!inButtonDirective && !inPackButtonDirective) {
      const btnStartMatch = line.match(/^:::button(?:\[(.*?)\])?\s*$/);
      if (btnStartMatch) {
        flushPacksSection();
        flushMdSection();
        currentDay = null;
        inButtonDirective = true;
        buttonDirectiveLabel = (btnStartMatch[1] || '').trim();
        continue;
      }
      const packBtnStartMatch = line.match(/^:::pack-button(?:\[(.*?)\])?\s*$/);
      if (packBtnStartMatch) {
        flushPacksSection();
        flushMdSection();
        currentDay = null;
        inPackButtonDirective = true;
        packButtonDirectiveLabel = (packBtnStartMatch[1] || '').trim();
        continue;
      }
    } else if (line === ':::') {
      if (inButtonDirective) {
        flushMdSection();
        inButtonDirective = false;
        buttonDirectiveLabel = '';
      }
      if (inPackButtonDirective) {
        flushPacksSection();
        currentDay = null;
        inPackButtonDirective = false;
        packButtonDirectiveLabel = '';
      }
      continue;
    }

    if (!line) {
      if (currentMdSection && currentMdSection.blocks.length > 0) {
        currentMdSection.rawLines.push('');
        rawMarkdownLines.push('');
      }
      continue;
    }

    const dateHeadingMatch = line.match(/^(?:#{1,3}\s*)?(\d{4}-\d{2}-\d{2})$/);
    if (dateHeadingMatch) {
      flushMdSection();
      const date = dateHeadingMatch[1];
      currentDay = {
        date,
        shortDate: formatShortDotDate(date),
        weekdayLabel: getWeekdayCn(date),
        tiers: [],
      };
      packDays.push(currentDay);
      if (!currentPacksSection) {
        currentPacksSection = {
          kind: 'packs',
          packDays: [],
          ...(inPackButtonDirective
            ? { displayAsButton: true, buttonLabel: packButtonDirectiveLabel }
            : {}),
        };
      }
      currentPacksSection.packDays.push(currentDay);
      continue;
    }

    const cleanedTierLine = line.replace(/^[-*]\s+/, '').replace(/\*\*/g, '');
    const tierMatch = matchPackTierLine(cleanedTierLine, Boolean(currentDay));
    if (tierMatch) {
      flushMdSection();
      if (!currentDay) {
        currentDay = { date: '', shortDate: '礼包档位', weekdayLabel: '', tiers: [] };
        packDays.push(currentDay);
        if (!currentPacksSection) {
          currentPacksSection = {
            kind: 'packs',
            packDays: [],
            ...(inPackButtonDirective
              ? { displayAsButton: true, buttonLabel: packButtonDirectiveLabel }
              : {}),
          };
        }
        currentPacksSection.packDays.push(currentDay);
      }
      const { price, usd, itemsRaw } = tierMatch;
      const items: StandalonePackItem[] = itemsRaw
        .split(/[、,，]/)
        .map((seg) => seg.trim())
        .filter(Boolean)
        .map((seg) => {
          const itemMatch = seg.match(/^(.+?)\s*[×xX*]\s*(\d+)$/);
          if (itemMatch) {
            const name = itemMatch[1].trim();
            const count = Number(itemMatch[2]) || 1;
            return {
              name,
              shortName: shortenPackItemName(name),
              count,
              countText: `×${count}`,
            };
          }
          return {
            name: seg,
            shortName: shortenPackItemName(seg),
            count: 1,
            countText: '×1',
          };
        });
      currentDay.tiers.push({ price, usd, items });
      continue;
    }

    currentDay = null;
    const tableColsMatch = line.match(TABLE_COLS_COMMENT_RE);
    if (tableColsMatch) {
      const parsedWidths = tableColsMatch[1].split(',').map((seg) => {
        const n = Number(seg.trim());
        return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
      });
      pendingTableColWidths = parsedWidths.some((w) => w !== null) ? parsedWidths : null;
      pendingTableColWidthsLine = rawLine;
      continue;
    }

    if (
      isMarkdownTableRow(line) &&
      lineIdx + 1 < rawLines.length &&
      isMarkdownTableSeparator(rawLines[lineIdx + 1].trim())
    ) {
      const headerCells = splitMarkdownTableCells(line).map((cell) => parseMarkdownInline(cell));
      const tableRawLines = pendingTableColWidthsLine
        ? [pendingTableColWidthsLine, rawLine, rawLines[lineIdx + 1]]
        : [rawLine, rawLines[lineIdx + 1]];
      const rows: MarkdownInlineSpan[][][] = [];
      let nextIdx = lineIdx + 2;
      while (nextIdx < rawLines.length) {
        const candidateRaw = rawLines[nextIdx];
        const candidate = candidateRaw.trim();
        if (!isMarkdownTableRow(candidate)) break;
        tableRawLines.push(candidateRaw);
        rows.push(splitMarkdownTableCells(candidate).map((cell) => parseMarkdownInline(cell)));
        nextIdx += 1;
      }
      flushPacksSection();
      if (!currentMdSection) {
        currentMdSection = {
          kind: 'markdown',
          blocks: [],
          rawLines: [],
          ...(inButtonDirective
            ? { displayAsButton: true, buttonLabel: buttonDirectiveLabel }
            : {}),
        };
      }
      const tableBlock: MarkdownBlock = {
        kind: 'table',
        headers: headerCells,
        rows,
        tableIndex: tableCounter,
        ...(pendingTableColWidths ? { colWidths: pendingTableColWidths } : {}),
      };
      tableCounter += 1;
      pendingTableColWidths = null;
      pendingTableColWidthsLine = null;
      currentMdSection.blocks.push(tableBlock);
      currentMdSection.rawLines.push(...tableRawLines);
      markdownBlocks.push(tableBlock);
      rawMarkdownLines.push(...tableRawLines);
      lineIdx = nextIdx - 1;
      continue;
    }
    pendingTableColWidths = null;
    pendingTableColWidthsLine = null;
    if (/^[-*_]{3,}$/.test(line)) {
      pushMdBlock({ kind: 'divider' }, rawLine);
      continue;
    }
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      pushMdBlock(
        { kind: 'heading', level, spans: parseMarkdownInline(headingMatch[2].trim()) },
        rawLine,
      );
      continue;
    }
    const quoteMatch = line.match(/^>\s*(.+)$/);
    if (quoteMatch) {
      pushMdBlock({ kind: 'quote', spans: parseMarkdownInline(quoteMatch[1].trim()) }, rawLine);
      continue;
    }
    const bulletMatch = line.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      pushMdBlock({ kind: 'bullet', spans: parseMarkdownInline(bulletMatch[1].trim()) }, rawLine);
      continue;
    }
    pushMdBlock({ kind: 'paragraph', spans: parseMarkdownInline(line) }, rawLine);
  }

  flushMdSection();
  flushPacksSection();

  // 若出现孤立日期行但没有解析到任何档位，则回退为普通 Markdown 段落
  const validPackDays = packDays.filter((d) => d.tiers.length > 0);
  if (validPackDays.length === 0 && packDays.length > 0) {
    for (const d of packDays) {
      if (d.date) {
        markdownBlocks.unshift({ kind: 'paragraph', spans: [{ text: d.date }] });
        rawMarkdownLines.unshift(d.date);
      }
    }
  }

  // 归并 sections：过滤掉没有有效档位的孤立日期 packs 区块，并合并相邻且展示模式一致的 markdown 区块
  const sections: StandaloneDetailSection[] = [];
  for (const sec of rawSections) {
    if (sec.kind === 'packs') {
      const validDays = sec.packDays.filter((d) => d.tiers.length > 0);
      if (validDays.length === 0) {
        for (const d of sec.packDays) {
          if (!d.date) continue;
          const fallbackBlock: MarkdownBlock = { kind: 'paragraph', spans: [{ text: d.date }] };
          const last = sections[sections.length - 1];
          if (last && last.kind === 'markdown' && !last.displayAsButton) {
            last.blocks.push(fallbackBlock);
            last.rawText = last.rawText ? `${last.rawText}\n${d.date}` : d.date;
          } else {
            sections.push({ kind: 'markdown', blocks: [fallbackBlock], rawText: d.date });
          }
        }
        continue;
      }
      const last = sections[sections.length - 1];
      if (
        last &&
        last.kind === 'packs' &&
        !last.displayAsButton &&
        !sec.displayAsButton
      ) {
        last.packDays.push(...validDays);
      } else {
        sections.push({
          kind: 'packs',
          packDays: validDays,
          ...(sec.displayAsButton
            ? { displayAsButton: true, buttonLabel: sec.buttonLabel }
            : {}),
        });
      }
    } else {
      const last = sections[sections.length - 1];
      if (
        last &&
        last.kind === 'markdown' &&
        !last.displayAsButton &&
        !sec.displayAsButton
      ) {
        last.blocks.push(...sec.blocks);
        last.rawText = last.rawText ? `${last.rawText}\n${sec.rawText}` : sec.rawText;
      } else {
        sections.push({
          kind: 'markdown',
          blocks: [...sec.blocks],
          rawText: sec.rawText,
          ...(sec.displayAsButton
            ? { displayAsButton: true, buttonLabel: sec.buttonLabel }
            : {}),
        });
      }
    }
  }

  const formatMdSectionForSerialize = (
    s: Extract<StandaloneDetailSection, { kind: 'markdown' }>,
  ): string => {
    if (s.displayAsButton) {
      const label = (s.buttonLabel || '').trim();
      const head = label ? `:::button[${label}]` : ':::button';
      return `${head}\n${s.rawText}\n:::`;
    }
    return s.rawText;
  };

  const firstPackIdx = sections.findIndex((s) => s.kind === 'packs');
  let lastPackIdx = -1;
  for (let i = sections.length - 1; i >= 0; i--) {
    if (sections[i].kind === 'packs') {
      lastPackIdx = i;
      break;
    }
  }

  const rawMarkdownText = rawMarkdownLines.join('\n').trim();
  const beforePackMarkdownText =
    firstPackIdx === -1
      ? sections
          .filter(
            (s): s is Extract<StandaloneDetailSection, { kind: 'markdown' }> =>
              s.kind === 'markdown',
          )
          .map(formatMdSectionForSerialize)
          .join('\n\n')
      : sections
          .slice(0, firstPackIdx)
          .filter(
            (s): s is Extract<StandaloneDetailSection, { kind: 'markdown' }> =>
              s.kind === 'markdown',
          )
          .map(formatMdSectionForSerialize)
          .join('\n\n');
  const afterPackMarkdownText =
    lastPackIdx === -1
      ? ''
      : sections
          .slice(lastPackIdx + 1)
          .filter(
            (s): s is Extract<StandaloneDetailSection, { kind: 'markdown' }> =>
              s.kind === 'markdown',
          )
          .map(formatMdSectionForSerialize)
          .join('\n\n');

  const firstPackSection = sections.find(
    (s): s is Extract<StandaloneDetailSection, { kind: 'packs' }> => s.kind === 'packs',
  );

  return {
    packDays: validPackDays,
    markdownBlocks,
    rawMarkdownText,
    sections,
    beforePackMarkdownText,
    afterPackMarkdownText,
    packDisplayAsButton: Boolean(firstPackSection?.displayAsButton),
    packButtonLabel: firstPackSection?.buttonLabel || '',
  };
}

const TABLE_COLS_DIRECTIVE_RE = /^<!--\s*table-cols:\s*([0-9,\s]+?)\s*-->$/i;

/**
 * 在 Markdown 文本中写入/更新第 `tableIndex` 个表格上方的 `<!-- table-cols: ... -->` 列宽指令。
 * 若所有列宽均被清空，则自动移除对应的列宽指令行。
 */
export function updateMarkdownTableColWidths(
  markdown: string,
  tableIndex: number,
  colWidths: Record<number, number>,
): string {
  const lines = String(markdown || '').split(/\r?\n/);
  let currentTable = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (
      isMarkdownTableRow(line) &&
      i + 1 < lines.length &&
      isMarkdownTableSeparator(lines[i + 1].trim())
    ) {
      if (currentTable === tableIndex) {
        const colCount = splitMarkdownTableCells(line).length;
        const arr: number[] = Array.from({ length: colCount }, (_, idx) => {
          const w = colWidths[idx];
          return typeof w === 'number' && Number.isFinite(w) && w > 0 ? Math.round(w) : 0;
        });
        const hasAny = arr.some((w) => w > 0);
        const commentLine = `<!-- table-cols: ${arr.join(',')} -->`;
        const hasExistingDirective = i > 0 && TABLE_COLS_DIRECTIVE_RE.test(lines[i - 1].trim());

        if (hasAny) {
          if (hasExistingDirective) {
            lines[i - 1] = commentLine;
          } else {
            lines.splice(i, 0, commentLine);
          }
        } else if (hasExistingDirective) {
          lines.splice(i - 1, 1);
        }
        return lines.join('\n');
      }

      currentTable += 1;
      let nextIdx = i + 2;
      while (nextIdx < lines.length && isMarkdownTableRow(lines[nextIdx].trim())) {
        nextIdx += 1;
      }
      i = nextIdx - 1;
    }
  }

  return markdown;
}

/**
 * 将可视化编辑后的礼包矩阵与前/后置附加 Markdown 文本序列化回标准存储格式。
 */
export function serializeStandaloneDetailBlocks(
  packDays: StandalonePackDay[],
  rawMarkdownText = '',
  afterPackMarkdownText = '',
  packOptions?: { displayAsButton?: boolean; buttonLabel?: string },
): string {
  const sections: string[] = [];
  const trimmedMd = rawMarkdownText.trim();
  if (trimmedMd) {
    sections.push(trimmedMd);
  }

  const packLines: string[] = [];
  for (const day of packDays) {
    const dateStr = (day.date || '').trim();
    if (dateStr) {
      packLines.push(dateStr);
    }
    for (const tier of day.tiers) {
      const price = (tier.price || '').trim() || '免费';
      const subtitle = (tier.usd || '').trim();
      const head = subtitle ? `${price}（${subtitle}）` : price;
      const itemsText = tier.items
        .filter((it) => it.name.trim())
        .map((it) => `${it.name.trim()}×${Math.max(1, Number(it.count) || 1)}`)
        .join('、');
      if (itemsText) {
        packLines.push(`${head}: ${itemsText}`);
      }
    }
  }

  if (packLines.length > 0) {
    if (packOptions?.displayAsButton) {
      const label = (packOptions.buttonLabel || '').trim();
      const head = label ? `:::pack-button[${label}]` : ':::pack-button';
      sections.push(`${head}\n${packLines.join('\n')}\n:::`);
    } else {
      sections.push(packLines.join('\n'));
    }
  }

  const trimmedAfterMd = afterPackMarkdownText.trim();
  if (trimmedAfterMd) {
    sections.push(trimmedAfterMd);
  }

  return sections.join('\n\n');
}

function measureMarkdownCharWidth(ch: string, fontSize: number, bold?: boolean, code?: boolean): number {
  const factor = bold ? 1.05 : code ? 0.96 : 1;
  if (ch === ' ' || ch === '\t') return fontSize * 0.34 * factor;
  const codePoint = ch.codePointAt(0) ?? 0;
  // ASCII 半角字符、数字、拉丁字母
  if (codePoint <= 0x00ff) {
    if (/[A-ZWM]/.test(ch)) return fontSize * 0.68 * factor;
    if (/[il1.,:;!|']/.test(ch)) return fontSize * 0.36 * factor;
    return fontSize * 0.56 * factor;
  }
  // 全角中文与标点
  return fontSize * 1.0 * factor;
}

function getMarkdownBlockMetrics(block: MarkdownBlock): { fontSize: number; paddingX: number } {
  if (block.kind === 'heading') {
    const fontSize = block.level === 1 ? 15 : block.level === 2 ? 14 : 13;
    return { fontSize, paddingX: 0 };
  }
  if (block.kind === 'bullet') {
    return { fontSize: 12, paddingX: 14 };
  }
  if (block.kind === 'quote') {
    return { fontSize: 12, paddingX: 24 };
  }
  return { fontSize: 12.5, paddingX: 0 };
}

function countMarkdownBlockLines(block: MarkdownBlock, containerWidth: number): number {
  if (block.kind === 'divider') return 1;
  if (block.kind === 'table') return 1 + block.rows.length;
  const { fontSize, paddingX } = getMarkdownBlockMetrics(block);
  const availWidth = Math.max(80, containerWidth - paddingX);
  let lines = 1;
  let curX = 0;

  for (const span of block.spans) {
    for (const ch of span.text) {
      const w = measureMarkdownCharWidth(ch, fontSize, span.bold, span.code);
      if (curX + w > availWidth && curX > 0) {
        lines += 1;
        curX = w;
      } else {
        curX += w;
      }
    }
  }
  return lines;
}

function truncateBlockSpansToLines(
  block: Exclude<MarkdownBlock, { kind: 'divider' | 'table' }>,
  containerWidth: number,
  maxBlockLines: number,
  reserveLastLineWidth: number,
): MarkdownInlineSpan[] {
  const { fontSize, paddingX } = getMarkdownBlockMetrics(block);
  const availWidth = Math.max(80, containerWidth - paddingX);
  const lastLineLimit = Math.max(24, availWidth - reserveLastLineWidth);

  let curLine = 1;
  let curX = 0;
  const out: MarkdownInlineSpan[] = [];

  for (const span of block.spans) {
    let buf = '';
    let stopped = false;
    for (const ch of span.text) {
      const w = measureMarkdownCharWidth(ch, fontSize, span.bold, span.code);
      const limit = curLine >= maxBlockLines ? lastLineLimit : availWidth;
      if (curX + w > limit) {
        if (curLine >= maxBlockLines) {
          stopped = true;
          break;
        }
        curLine += 1;
        curX = w;
        buf += ch;
      } else {
        curX += w;
        buf += ch;
      }
    }
    if (buf) {
      out.push({
        text: stopped ? buf.replace(/\s+$/, '') : buf,
        ...(span.bold ? { bold: true } : {}),
        ...(span.code ? { code: true } : {}),
        ...(span.color ? { color: span.color } : {}),
      });
    }
    if (stopped) break;
  }

  return out.length > 0 ? out : [{ text: '' }];
}

/**
 * 根据容器真实宽度与各区块字号判断是否超出指定行数（默认 4 行）；
 * 若超出，则将内容精准截断到第 maxLines 行并预留「...展开」内联空间。
 */
export function truncateMarkdownBlocksToLines(
  blocks: MarkdownBlock[],
  containerWidth: number,
  maxLines = 4,
): { exceeded: boolean; blocks: MarkdownBlock[] } {
  if (blocks.length === 0 || maxLines <= 0 || blocks.some((b) => b.kind === 'table')) {
    return { exceeded: false, blocks };
  }
  const safeWidth = Math.max(120, containerWidth || 280);

  let totalLines = 0;
  for (const block of blocks) {
    totalLines += countMarkdownBlockLines(block, safeWidth);
  }
  if (totalLines <= maxLines) {
    return { exceeded: false, blocks };
  }

  const truncated: MarkdownBlock[] = [];
  let linesUsed = 0;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const remaining = maxLines - linesUsed;
    if (remaining <= 0) break;

    if (block.kind === 'divider' || block.kind === 'table') {
      if (remaining > 1) {
        truncated.push(block);
        linesUsed += 1;
      }
      continue;
    }

    const { fontSize } = getMarkdownBlockMetrics(block);
    const suffixReserve = Math.max(44, fontSize * 3.8);
    const blockLines = countMarkdownBlockLines(block, safeWidth);
    const isLastBlock = i === blocks.length - 1;

    if (linesUsed + blockLines < maxLines && !isLastBlock) {
      truncated.push(block);
      linesUsed += blockLines;
      continue;
    }

    // 本块恰好落在第 maxLines 行（后续还有块）或超出第 maxLines 行，截断并预留「...展开」
    const cutSpans = truncateBlockSpansToLines(block, safeWidth, remaining, suffixReserve);
    truncated.push({ ...block, spans: cutSpans });
    break;
  }

  return { exceeded: true, blocks: truncated };
}

export function summarizeStandalonePack(
  input: string | string[] | null | undefined,
): string | null {
  const { packDays } = parseStandaloneDetailBlocks(input);
  if (packDays.length === 0) return null;
  const maxTiersPerDay = Math.max(...packDays.map((d) => d.tiers.length));
  const prices = packDays[0]?.tiers.map((t) => t.price).filter(Boolean) || [];
  const priceSpan =
    prices.length >= 2
      ? `（${prices[0]} ~ ${prices[prices.length - 1]}）`
      : prices.length === 1
        ? `（${prices[0]}）`
        : '';
  return packDays.length > 1
    ? `每日 ${maxTiersPerDay} 档${priceSpan} · 共 ${packDays.length} 天`
    : `共 ${maxTiersPerDay} 档${priceSpan}`;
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
        highlightLabel: String(ev.highlights?.[0]?.name || ev.highlights?.[0]?.shortName || '')
          .replace(/\s*[×xX*]\s*\d+$/, '')
          .trim(),
        icon: ev.ticket?.icon || '',
        hasDetailData: ev.hasDetailData !== false,
        clickable: ev.clickable !== false,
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
        clickable: si.clickable !== false,
        enableExpandToggle: si.enableExpandToggle !== false,
        ...(si.itemIcons ? { itemIcons: si.itemIcons } : {}),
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
      categoryLabel: item.categoryLabel || '',
      icon: item.icon || '',
      clickable: item.clickable !== false,
      enableExpandToggle: item.enableExpandToggle !== false,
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
      ? row.subItems.filter(isRecord).map((si) => {
          const rawSubIcons = isRecord(si.itemIcons) ? si.itemIcons : null;
          const itemIcons: Record<string, string> = {};
          if (rawSubIcons) {
            for (const [k, v] of Object.entries(rawSubIcons)) {
              const resolved = resolveAssetUrl(v);
              if (k && resolved) itemIcons[k] = resolved;
            }
          }
          return {
            id: asString(si.id),
            title: formatSubItemTitle(asString(si.title)),
            icon: resolveUrl(si.icon),
            desc: asString(si.desc),
            ...(asString(si.cardDesc).trim() ? { cardDesc: asString(si.cardDesc).trim() } : {}),
            startDate: asString(si.startDate),
            endDate: asString(si.endDate).trim() || null,
            placement: asString(si.placement, 'card'),
            enableExpandToggle: si.enableExpandToggle === undefined ? true : Boolean(si.enableExpandToggle),
            clickable: si.clickable === undefined ? true : Boolean(si.clickable),
            ...(Object.keys(itemIcons).length > 0 ? { itemIcons } : {}),
          };
        })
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

    const rawRate = Number(row.scorePerTicket);
    const scorePerTicket = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : undefined;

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
      ...(scorePerTicket !== undefined ? { scorePerTicket } : {}),
      hasDetailData: row.hasDetailData === undefined ? true : Boolean(row.hasDetailData),
      clickable: row.clickable === undefined ? true : Boolean(row.clickable),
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
      const rawItemIcons = isRecord(item.itemIcons) ? item.itemIcons : null;
      const itemIcons: Record<string, string> | undefined = rawItemIcons
        ? Object.entries(rawItemIcons).reduce<Record<string, string>>((acc, [k, v]) => {
            const resolved = resolveUrl(v);
            if (k && resolved) acc[k] = resolved;
            return acc;
          }, {})
        : undefined;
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
        ...(asString(item.cardDesc).trim() ? { cardDesc: asString(item.cardDesc).trim() } : {}),
        enableExpandToggle:
          item.enableExpandToggle === undefined ? true : Boolean(item.enableExpandToggle),
        clickable: item.clickable === undefined ? true : Boolean(item.clickable),
        ...(itemIcons && Object.keys(itemIcons).length > 0 ? { itemIcons } : {}),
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

export interface MinigameProgressPreset {
  code: string;
  zhName: string;
  aliases: string[];
  /** Equivalent milestone progress gained per 1 ticket (null when non-linear / fish / bingo). */
  scorePerTicket: number | null;
  note: string;
}

export const MINIGAME_PROGRESS_PRESETS: MinigameProgressPreset[] = [
  {
    code: 'CastleAdventure',
    zhName: '五卡组合探险（冰雪世界）',
    aliases: ['冰雪世界', '五卡组合', '城堡探险', 'CastleAdventure'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'Dive',
    zhName: '海底探险（深海寻宝）',
    aliases: ['海底探险', '深海', 'Dive'],
    scorePerTicket: 3,
    note: '历史均值约 1票≈3.0进度',
  },
  {
    code: 'FloralTreasureHunt',
    zhName: '花海/沙滩寻宝',
    aliases: ['沙滩寻宝', '花海寻宝', '寻宝', 'FloralTreasureHunt'],
    scorePerTicket: 1.4,
    note: '8.8万票实测均值 1票≈1.40进度',
  },
  {
    code: 'Puzzle',
    zhName: '时光拼图',
    aliases: ['拼图', 'Puzzle'],
    scorePerTicket: 1.28,
    note: '8.5万票实测均值 1票≈1.28进度',
  },
  {
    code: 'CastleCards',
    zhName: '古堡翻牌',
    aliases: ['古堡卡牌', '古堡翻牌', '翻牌', 'CastleCards'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'MatchRemove',
    zhName: '相邻格子消除（金秋格子铺）',
    aliases: ['格子铺', '格子消除', '消消乐', 'MatchRemove'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'Plinko',
    zhName: '物理弹球台（甜品弹球）',
    aliases: ['弹球', 'Plinko'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'PathTreasure',
    zhName: '15步路径寻宝（魔法阶梯）',
    aliases: ['魔法阶梯', '路径寻宝', 'PathTreasure'],
    scorePerTicket: 65.27,
    note: '1.98万骰实测均值 1骰≈65.27进度',
  },
  {
    code: 'Bloxx',
    zhName: '云端高塔（叠叠乐）',
    aliases: ['云端高塔', '叠叠乐', 'Bloxx'],
    scorePerTicket: 5.5,
    note: '历史均值约 1票≈5.5进度',
  },
  {
    code: 'FashionShow',
    zhName: '时装秀（角色换装）',
    aliases: ['时装秀', '换装', 'FashionShow'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'Monopoly',
    zhName: '大富翁飞行棋（风筝幸运棋）',
    aliases: ['大富翁', '飞行棋', '幸运棋', 'Monopoly'],
    scorePerTicket: 1,
    note: '1骰=1圈/1进度（按圈数）',
  },
  {
    code: 'Appraise',
    zhName: '五列连线工坊（鲜花/鉴宝）',
    aliases: ['手工坊', '五列连线', '鉴宝', 'Appraise'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'TurntableBattle',
    zhName: '转盘对战',
    aliases: ['转盘对战', 'TurntableBattle'],
    scorePerTicket: 1.45,
    note: '历史均值约 1票≈1.45进度',
  },
  {
    code: 'RandomDefeat',
    zhName: '随机讨伐',
    aliases: ['随机讨伐', 'RandomDefeat'],
    scorePerTicket: 1.48,
    note: '历史均值约 1票≈1.48进度',
  },
  {
    code: 'ColofulGem',
    zhName: '炫彩宝石',
    aliases: ['炫彩宝石', 'ColofulGem'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'RainbowDice',
    zhName: '彩虹骰子',
    aliases: ['彩虹骰子', 'RainbowDice'],
    scorePerTicket: 1,
    note: '1骰=1进度（固定）',
  },
  {
    code: 'SelectTurntable',
    zhName: '自选转盘（末日之战）',
    aliases: ['自选转盘', '末日之战', 'SelectTurntable'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'TreasureHunting',
    zhName: '同心圈层转盘（纽扣派对）',
    aliases: ['纽扣派对', '同心圈层', 'TreasureHunting'],
    scorePerTicket: 0.0741,
    note: '约13.5张券=1进度（前10进度约6.5张/进度）',
  },
  {
    code: 'LuckyDouble',
    zhName: '5消加倍抽奖（幸运加倍）',
    aliases: ['5消加倍抽奖', '幸运加倍', 'LuckyDouble'],
    scorePerTicket: 1,
    note: '1票=1进度（固定）',
  },
  {
    code: 'Fish',
    zhName: '垂钓狂欢（钓鱼）',
    aliases: ['垂钓', '钓鱼', 'Fish'],
    scorePerTicket: null,
    note: '按鱼重计分，无固定单票线性系数',
  },
  {
    code: 'Bingo',
    zhName: '宾果连线（剧院盛典）',
    aliases: ['宾果', '剧院盛典', 'Bingo'],
    scorePerTicket: null,
    note: '按连线随机计分，无固定线性系数',
  },
];

export interface ResolvedTicketRate {
  rate: number | null;
  isEstimated: boolean;
  note: string;
}

export function resolveScorePerTicket(
  event: Pick<EventScheduleItem, 'scorePerTicket' | 'gameplayLabel' | 'title'>,
): ResolvedTicketRate {
  if (typeof event.scorePerTicket === 'number' && Number.isFinite(event.scorePerTicket) && event.scorePerTicket > 0) {
    return {
      rate: event.scorePerTicket,
      isEstimated: event.scorePerTicket !== 1,
      note:
        event.scorePerTicket === 1
          ? ''
          : `按历史均值 1票≈${event.scorePerTicket}进度估算`,
    };
  }
  const haystack = `${event.gameplayLabel || ''} ${event.title || ''}`.toLowerCase();
  for (const preset of MINIGAME_PROGRESS_PRESETS) {
    if (preset.aliases.some((alias) => haystack.includes(alias.toLowerCase()))) {
      return {
        rate: preset.scorePerTicket,
        isEstimated: preset.scorePerTicket !== null && preset.scorePerTicket !== 1,
        note:
          preset.scorePerTicket !== null && preset.scorePerTicket !== 1
            ? preset.note
            : '',
      };
    }
  }
  return { rate: null, isEstimated: false, note: '' };
}

export interface MilestoneCostEstimate {
  freeScore: number;
  isFreeReachable: boolean;
  needTickets: number;
  needGems: number | null;
}

export function estimateMilestoneCost(
  targetScore: number,
  freeTickets: number,
  scorePerTicket: number | null,
  ticketPrice: number,
): MilestoneCostEstimate | null {
  if (scorePerTicket === null || !Number.isFinite(scorePerTicket) || scorePerTicket <= 0) {
    return null;
  }
  const freeScore = Math.floor(freeTickets * scorePerTicket);
  if (targetScore <= freeScore) {
    return {
      freeScore,
      isFreeReachable: true,
      needTickets: 0,
      needGems: 0,
    };
  }
  const needTickets = Math.max(1, Math.ceil((targetScore - freeScore) / scorePerTicket));
  const needGems = ticketPrice > 0 ? needTickets * ticketPrice : null;
  return {
    freeScore,
    isFreeReachable: false,
    needTickets,
    needGems,
  };
}

export const OVERFLOW_EXCHANGE_KEYWORDS = [
  '能量精华',
  '特工精华',
  '宠物饼干',
  '特别行动券',
] as const;

export function isOverflowExchangeItem(name: string): boolean {
  const clean = String(name || '').trim();
  if (!clean) return false;
  return OVERFLOW_EXCHANGE_KEYWORDS.some((kw) => clean.includes(kw));
}

export function sortExchangesByValue(exchanges: EventExchangeItem[]): EventExchangeItem[] {
  const rankBucket = (item: EventExchangeItem): number => {
    const hasPrice = typeof item.diamondPerToken === 'number' && Number.isFinite(item.diamondPerToken) && item.diamondPerToken > 0;
    if (!hasPrice) return 2;
    return isOverflowExchangeItem(item.name) ? 1 : 0;
  };
  return [...exchanges].sort((a, b) => {
    const ba = rankBucket(a);
    const bb = rankBucket(b);
    if (ba !== bb) return ba - bb;
    if (ba < 2) {
      const diff = (b.diamondPerToken ?? 0) - (a.diamondPerToken ?? 0);
      if (Math.abs(diff) > 1e-9) return diff;
    }
    return a.idx - b.idx;
  });
}

export * from './view-model';
export * from './timeline-groups';

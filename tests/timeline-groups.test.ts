import { describe, expect, it } from 'vitest';
import {
  buildEventCalendarViewModel,
  buildTimelineGroups,
  extractSnippet,
  formatNodeDate,
  formatRangeLabel,
  parseEventCalendarPayload,
} from '../src/domains/event-calendar/index';

describe('timeline-groups', () => {
  it('formats node date as YYYY.MM.DD and range labels without spaces', () => {
    expect(formatNodeDate('2026-12-16')).toBe('2026.12.16');
    expect(formatRangeLabel('2026-12-10', '2026-12-21')).toBe('12.10-12.21');
    expect(formatRangeLabel('2026-12-16', '2026-12-16')).toBe('12.16');
    expect(formatRangeLabel('2026-12-16', null)).toBe('12.16');
  });

  it('extracts clean single-line snippets from markdown, tables, and directives', () => {
    expect(
      extractSnippet([
        ':::button[查看礼包]',
        '## 活动说明',
        '每日登录领 {red:300 钻石} 与 **限定头像框**',
      ]),
    ).toBe('活动说明');

    expect(
      extractSnippet(['| 档位 | 内容 |', '|---|---|', '| 30元 | 300钻 |']),
    ).toBe('档位 · 内容');

    expect(extractSnippet(['', '---', ':::'], '钻石')).toBe('钻石');
  });

  it('groups ongoing items under today, excludes hero and past events, and keeps category tags', () => {
    const payload = parseEventCalendarPayload({
      serverDate: '2026-12-13',
      updatedAt: '2026-12-13T00:00:00Z',
      events: [
        {
          mainId: 'hero-1',
          title: '当前主活动',
          startDate: '2026-12-11',
          endDate: '2026-12-15',
          redeemDate: '2026-12-16',
          hasExtraRedeemDay: true,
          category: 'equip',
          categoryLabel: '装备 · 载具',
          highlights: [{ name: '自选S箱', shortName: 'S箱', icon: '/s.png' }],
          subItems: [
            {
              id: 'sub-ongoing',
              title: '同期钻石回馈',
              icon: '/d.png',
              desc: '消费钻石返利',
              startDate: '2026-12-11',
              endDate: '2026-12-15',
              placement: 'card',
            },
          ],
        },
        {
          mainId: 'up-1',
          title: '下期主活动',
          startDate: '2026-12-17',
          endDate: '2026-12-21',
          category: 'collect',
          categoryLabel: '配件 · 收藏品',
          highlights: [
            { name: '红收藏', shortName: '红收藏', icon: '/r1.png' },
            { name: '橙配件', shortName: '橙配件', icon: '/r2.png' },
          ],
        },
        {
          mainId: 'past-1',
          title: '往期活动',
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          category: 'pet',
          categoryLabel: '宠物 · 特工',
        },
      ],
      standaloneItems: [
        {
          id: 'st-ongoing',
          title: '冬季版本更新',
          icon: '/u.png',
          startDate: '2026-12-10',
          endDate: '2026-12-21',
          categoryLabel: '更新',
          detailBullets: ['新增新系统与平衡性调整'],
        },
        {
          id: 'st-future',
          title: '限时特惠礼包',
          icon: '/g.png',
          startDate: '2026-12-17',
          endDate: null,
          categoryLabel: '限时特惠',
          detailBullets: ['连续多日自选礼包'],
        },
      ],
    });

    const vm = buildEventCalendarViewModel(payload, {
      themeFilter: 'all',
      todayIso: '2026-12-13',
    });

    expect(vm.activeEv?.mainId).toBe('hero-1');
    expect(vm.pastList.map((e) => e.mainId)).toEqual(['past-1']);
    expect(vm.timelineGroups.map((g) => g.dateKey)).toEqual(['2026.12.13', '2026.12.17']);

    const todayCards = vm.timelineGroups[0].cards;
    expect(todayCards.map((c) => c.id)).toEqual(['st-ongoing', 'sub-ongoing']);
    expect(todayCards[0].tag).toBe('更新');
    expect(todayCards[0].dateLabel).toBe('12.10-12.21');
    expect(todayCards[0].snippet).toBe('新增新系统与平衡性调整');
    expect(todayCards[1].tag).toBe('钻石');

    const futureCards = vm.timelineGroups[1].cards;
    // Event card comes before standalone card within the same day
    expect(futureCards.map((c) => c.id)).toEqual(['up-1', 'st-future']);
    expect(futureCards[0].kind).toBe('event');
    expect(futureCards[0].rewards).toHaveLength(2);
    expect(futureCards[0].tag).toBe('配件 · 收藏品');
    expect(futureCards[1].dateLabel).toBe('12.17');
  });

  it('deduplicates subItem when same id exists in standaloneItems', () => {
    const groups = buildTimelineGroups(
      {
        events: [
          {
            mainId: 'ev-1',
            slug: 'ev-1',
            title: '主活动',
            startDate: '2026-12-16',
            endDate: '2026-12-20',
            redeemDate: null,
            dateRangeDot: '12.16 - 12.20',
            redeemDot: '',
            hasExtraRedeemDay: false,
            category: 'equip',
            categoryLabel: '装备 · 载具',
            gameplayLabel: '',
            linkedTool: '',
            oneLineTip: '',
            status: 'upcoming',
            statusHint: '',
            specialMode: { name: '', desc: '' },
            ticket: {
              name: '',
              price: 0,
              initGiven: 0,
              nonChestTotal: 0,
              maxTaskTotal: 0,
              shopReturn: 0,
              icon: '',
              chestMax: 0,
            },
            tokens: [],
            highlights: [],
            taskLines: [],
            chestNodes: [],
            milestones: [],
            exchanges: [],
            hasRank: false,
            rankTiers: [],
            rules: [],
            subItems: [
              {
                id: 'shared-1',
                title: '同一活动',
                icon: '',
                desc: 'sub desc',
                startDate: '2026-12-16',
                endDate: null,
                placement: 'card',
              },
            ],
            media: { rankImage: null, gameplayImage: null, gameplayCaption: null },
          },
        ],
        standaloneItems: [
          {
            id: 'shared-1',
            title: '同一活动',
            icon: '',
            startDate: '2026-12-16',
            endDate: null,
            dateRangeDot: '12.16',
            categoryLabel: '新系统',
            highlights: [],
            detailBullets: ['standalone 详情更完整'],
          },
        ],
        heroMainId: 'ev-1',
      },
      '2026-12-13',
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].cards).toHaveLength(1);
    expect(groups[0].cards[0].kind).toBe('standalone');
    expect(groups[0].cards[0].tag).toBe('新系统');
  });
});

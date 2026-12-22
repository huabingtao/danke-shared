import { describe, expect, it } from 'vitest';
import {
  buildCalendarMonthLayout,
  buildCalendarRecords,
  computeEventRuntimeStatus,
  estimateMilestoneCost,
  formatCompactTokenCount,
  formatEventCountdownBjt,
  getCarryoverStandaloneSubItems,
  getChestNode,
  isOverflowExchangeItem,
  parseEventCalendarPayload,
  parseStandaloneDetailBlocks,
  parseMarkdownInline,
  resolveScorePerTicket,
  serializeStandaloneDetailBlocks,
  shiftYearMonth,
  sortExchangesByValue,
  summarizeStandalonePack,
  truncateMarkdownBlocksToLines,
  type EventScheduleItem,
} from '../src/domains/event-calendar/index';

describe('event-calendar domain', () => {
  it('computes runtime status across upcoming, active, redeem day, and past', () => {
    const ev = {
      startDate: '2026-11-22',
      endDate: '2026-11-26',
      redeemDate: '2026-11-27',
      hasExtraRedeemDay: true,
    };

    expect(computeEventRuntimeStatus(ev, '2026-11-20')).toEqual({
      status: 'upcoming',
      statusHint: '2天后开启',
    });
    expect(computeEventRuntimeStatus(ev, '2026-11-21')).toEqual({
      status: 'upcoming',
      statusHint: '明日开启',
    });
    expect(computeEventRuntimeStatus(ev, '2026-11-24')).toEqual({
      status: 'active',
      statusHint: '剩余2天',
    });
    expect(computeEventRuntimeStatus(ev, '2026-11-26')).toEqual({
      status: 'active',
      statusHint: '今日截止',
    });
    expect(computeEventRuntimeStatus(ev, '2026-11-27')).toEqual({
      status: 'active',
      statusHint: '今日兑换截止',
    });
    expect(computeEventRuntimeStatus(ev, '2026-11-28')).toEqual({
      status: 'past',
      statusHint: '已结束',
    });
  });

  it('resolves chest nodes with exact match and floor clamping', () => {
    const mockEv = {
      ticket: {
        name: '树叶',
        price: 100,
        initGiven: 3,
        nonChestTotal: 126,
        maxTaskTotal: 320,
        shopReturn: 10,
        icon: '/icon.webp',
        chestMax: 600,
      },
      chestNodes: [
        { chests: 0, chestTickets: 0, taskTotal: 123, withInitTotal: 126 },
        { chests: 20, chestTickets: 6, taskTotal: 129, withInitTotal: 132 },
        { chests: 100, chestTickets: 25, taskTotal: 148, withInitTotal: 151 },
        { chests: 600, chestTickets: 197, taskTotal: 320, withInitTotal: 323 },
      ],
    } as Pick<EventScheduleItem, 'ticket' | 'chestNodes'>;

    expect(getChestNode(mockEv, 0).withInitTotal).toBe(126);
    expect(getChestNode(mockEv, 35).chestTickets).toBe(6);
    expect(getChestNode(mockEv, 100).withInitTotal).toBe(151);
    expect(getChestNode(mockEv, 999).withInitTotal).toBe(323);
  });

  it('packs overlapping calendar bars into non-overlapping lanes and marks continuation', () => {
    const payload = parseEventCalendarPayload({
      serverDate: '2026-11-26',
      updatedAt: '2026-11-26T12:00:00Z',
      events: [
        {
          mainId: '20260901',
          title: '金秋格子铺',
          startDate: '2026-11-22',
          endDate: '2026-11-26',
          category: 'equip',
          categoryLabel: '装备 · 载具',
          ticket: { icon: '/uploads/t.webp', chestMax: 600 },
          subItems: [
            {
              id: 'sub-1123-destroyer',
              title: '红载具「毁灭战甲」',
              icon: '/uploads/s.webp',
              desc: 'desc',
              startDate: '2026-11-23',
              endDate: null,
              placement: 'card',
            },
          ],
        },
        {
          mainId: '20260904',
          title: '冰雪世界探险',
          startDate: '2026-11-28',
          endDate: '2026-12-02',
          category: 'collect',
          categoryLabel: '配件 · 收藏品',
          ticket: { icon: '/uploads/t2.webp', chestMax: 600 },
        },
      ],
      standaloneItems: [],
    });

    const records = buildCalendarRecords(payload);
    const nov = buildCalendarMonthLayout('2026-11', records, '2026-11-26');
    expect(nov.title).toBe('2026年11月');

    const allSegs = nov.weeks.flatMap((w) => w.lanes.flat());
    const autumnSegs = allSegs.filter((s) => s.rec.targetId === '20260901' && s.rec.kind === 'event');
    expect(autumnSegs.length).toBe(2); // Sun Nov 22 + Mon-Thu Nov 23-26
    expect(autumnSegs[0].isFirstInMonth).toBe(true);
    expect(autumnSegs[0].continuesRight).toBe(true);
    expect(autumnSegs[1].isFirstInMonth).toBe(false);
    expect(autumnSegs[1].continuesLeft).toBe(true);

    // Ensure no lane overlap within any week
    for (const w of nov.weeks) {
      for (const lane of w.lanes) {
        for (let i = 1; i < lane.length; i++) {
          expect(lane[i].colStart).toBeGreaterThan(lane[i - 1].colEnd);
        }
      }
    }

    // Verify year rollover helper
    expect(shiftYearMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftYearMonth('2027-01', -1)).toBe('2026-12');
  });

  it('formats token counts with K unit for values >= 1000', () => {
    expect(formatCompactTokenCount(0)).toBe('0');
    expect(formatCompactTokenCount(750)).toBe('750');
    expect(formatCompactTokenCount(999)).toBe('999');
    expect(formatCompactTokenCount(1000)).toBe('1K');
    expect(formatCompactTokenCount(1500)).toBe('1.5K');
    expect(formatCompactTokenCount(11500)).toBe('11.5K');
    expect(formatCompactTokenCount(30000)).toBe('30K');
    expect(formatCompactTokenCount(130000)).toBe('130K');
  });

  it('formats minute-accurate BJT countdown across upcoming, active, redeem day, and past', () => {
    const ev = {
      startDate: '2026-11-28',
      endDate: '2026-12-02',
      redeemDate: '2026-12-03',
      hasExtraRedeemDay: true,
    };

    // Upcoming: 2026-11-27 10:15:00 +08:00 -> 13h45m before 11-28 00:00
    expect(formatEventCountdownBjt(ev, new Date('2026-11-27T10:15:00+08:00'))).toBe('距开启 13小时45分');
    // Active multi-day: 2026-11-28 11:14:00 +08:00 -> 4d 12h 46m before 12-03 00:00
    expect(formatEventCountdownBjt(ev, new Date('2026-11-28T11:14:00+08:00'))).toBe('剩余4天12小时46分');
    // Active last day hours: 2026-12-02 18:30:00 +08:00 -> 5h 30m
    expect(formatEventCountdownBjt(ev, new Date('2026-12-02T18:30:00+08:00'))).toBe('剩余5小时30分');
    // Active last hour: 2026-12-02 23:25:00 +08:00 -> 35m
    expect(formatEventCountdownBjt(ev, new Date('2026-12-02T23:25:00+08:00'))).toBe('剩余35分');
    // Redeem day: 2026-12-03 10:00:00 +08:00 -> 14h 0m
    expect(formatEventCountdownBjt(ev, new Date('2026-12-03T10:00:00+08:00'))).toBe('兑换剩余14小时0分');
    // Past: 2026-12-04 00:01:00 +08:00
    expect(formatEventCountdownBjt(ev, new Date('2026-12-04T00:01:00+08:00'))).toBe('已结束');
  });

  it('merges ongoing carryover standalone items into active event attached strip', () => {
    const activeEvent = {
      startDate: '2026-11-28',
      subItems: [
        {
          id: 'sub-1128-col-7294',
          title: '限定收藏品：微型黑洞琥珀',
          icon: '/col.png',
          desc: 'desc',
          startDate: '2026-11-28',
          endDate: null,
          placement: 'card',
        },
      ],
    };

    const standaloneItems = [
      {
        id: 'st-20261127-pushgift-50074',
        title: '黑五特惠礼包',
        icon: '/bf.png',
        startDate: '2026-11-27',
        endDate: '2026-12-01',
        dateRangeDot: '11.27 - 12.01',
        categoryLabel: '其他',
        highlights: [],
        detailBullets: ['多档超值礼包限购', '含钻石与核心补给'],
      },
      {
        id: 'st-expired',
        title: '已过期旧活动',
        icon: '',
        startDate: '2026-11-20',
        endDate: '2026-11-25',
        dateRangeDot: '11.20 - 11.25',
        categoryLabel: '其他',
        highlights: [],
        detailBullets: [],
      },
      {
        id: 'st-future',
        title: '12月钻石狂欢',
        icon: '',
        startDate: '2026-12-10',
        endDate: '2026-12-21',
        dateRangeDot: '12.10 - 12.21',
        categoryLabel: '其他',
        highlights: [],
        detailBullets: [],
      },
    ];

    const merged = getCarryoverStandaloneSubItems(activeEvent, standaloneItems, '2026-11-28');
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      id: 'st-20261127-pushgift-50074',
      title: '黑五特惠礼包',
      startDate: '2026-11-27',
      endDate: '2026-12-01',
      desc: '多档超值礼包限购；含钻石与核心补给',
      placement: 'card',
    });
  });

  it('parses daily multi-tier packs and markdown blocks cleanly', () => {
    const bullets = [
      '### 活动亮点',
      '- **每日4档**限时特惠，单包上架 `24小时`',
      '---',
      '2026-11-27',
      '¥128 ($19.99): 钻石×7500、核心自选宝箱精华×8、零件宝箱钥匙×50',
      '¥798 ($119.99): 核心自选宝箱×1、传奇载具碎片自选宝箱×30、史诗零件自选宝箱×38',
      '2026-11-28',
      '¥128 ($19.99): 钻石×7500、核心自选宝箱精华×8、S级杰出装备自选礼包×1',
    ];
    const parsed = parseStandaloneDetailBlocks(bullets);
    expect(parsed.packDays).toHaveLength(2);
    expect(parsed.packDays[0].shortDate).toBe('11.27');
    expect(parsed.packDays[0].tiers).toHaveLength(2);
    expect(parsed.packDays[0].tiers[0].items[0]).toMatchObject({
      name: '钻石',
      count: 7500,
      countText: '×7500',
    });
    expect(parsed.markdownBlocks.map((b) => b.kind)).toEqual(['heading', 'bullet', 'divider']);
    expect(summarizeStandalonePack(bullets)).toBe('每日 2 档（¥128 ~ ¥798） · 共 2 天');
  });

  it('supports free, diamond, and custom tier labels and round-trips cleanly', () => {
    const text = [
      '### 砍价礼包说明',
      '2026-12-22',
      '免费: 钻石×20、高级宠物箱钥匙×1',
      '30000钻（原60000钻）: 特工觉醒与异世宠物核心自选宝箱×1、史诗宠物自选礼包×3',
      '砍后特惠（原¥68）: 钻石×3000、矩阵能量×2',
      '¥68（原¥128砍后 / $9.99）: 钻石×6250',
    ].join('\n');

    const parsed = parseStandaloneDetailBlocks(text);
    expect(parsed.packDays).toHaveLength(1);
    expect(parsed.packDays[0].tiers.map((t) => [t.price, t.usd])).toEqual([
      ['免费', ''],
      ['30000钻', '原60000钻'],
      ['砍后特惠', '原¥68'],
      ['¥68', '原¥128砍后 / $9.99'],
    ]);
    expect(parsed.rawMarkdownText).toBe('### 砍价礼包说明');

    const serialized = serializeStandaloneDetailBlocks(parsed.packDays, parsed.rawMarkdownText);
    const reparsed = parseStandaloneDetailBlocks(serialized);
    expect(reparsed.packDays).toEqual(parsed.packDays);
    expect(reparsed.markdownBlocks).toEqual(parsed.markdownBlocks);
  });

  it('preserves ordered sections (1: rules -> 2: packs -> 3/4: progress) across parse and serialize', () => {
    const text = [
      '## 冬季超值特惠玩法说明',
      '- 叠满 5 张折扣券降至最低价',
      '',
      '2026-12-22',
      '免费: 钻石×20',
      '2026-12-26',
      '¥30（原¥68）: 钻石×3000',
      '',
      '## 冬季超值特惠礼包进度说明',
      '- 仅现金付费礼包计入进度',
      '## 冬季超值特惠礼包进度',
      '- 累计 1 个：伊狑节庆提灯 × 1',
    ].join('\n');

    const parsed = parseStandaloneDetailBlocks(text);
    expect(parsed.sections.map((s) => s.kind)).toEqual(['markdown', 'packs', 'markdown']);
    expect(parsed.beforePackMarkdownText).toBe(
      '## 冬季超值特惠玩法说明\n- 叠满 5 张折扣券降至最低价',
    );
    expect(parsed.afterPackMarkdownText).toBe(
      '## 冬季超值特惠礼包进度说明\n- 仅现金付费礼包计入进度\n## 冬季超值特惠礼包进度\n- 累计 1 个：伊狑节庆提灯 × 1',
    );
    expect(parsed.packDays).toHaveLength(2);

    const roundTrip = serializeStandaloneDetailBlocks(
      parsed.packDays,
      parsed.beforePackMarkdownText,
      parsed.afterPackMarkdownText,
    );
    const reparsed = parseStandaloneDetailBlocks(roundTrip);
    expect(reparsed.sections.map((s) => s.kind)).toEqual(['markdown', 'packs', 'markdown']);
    expect(reparsed.beforePackMarkdownText).toBe(parsed.beforePackMarkdownText);
    expect(reparsed.afterPackMarkdownText).toBe(parsed.afterPackMarkdownText);
    expect(reparsed.packDays).toEqual(parsed.packDays);
  });

  it('supports :::button[label] directive and preserves internal blank lines in markdown sections', () => {
    const text = [
      ':::button[查看玩法说明]',
      '## 冬季超值特惠玩法说明',
      '',
      '- 第一条规则',
      ':::',
      '',
      '2026-12-22',
      '免费: 钻石×20',
    ].join('\n');

    const parsed = parseStandaloneDetailBlocks(text);
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.sections[0]).toMatchObject({
      kind: 'markdown',
      displayAsButton: true,
      buttonLabel: '查看玩法说明',
    });
    expect(parsed.beforePackMarkdownText).toContain(':::button[查看玩法说明]');
    expect(parsed.beforePackMarkdownText).toContain('\n\n- 第一条规则');
  });

  it('supports :::pack-button[label] directive for pack tables and round-trips cleanly', () => {
    const text = [
      ':::pack-button[查看每日礼包]',
      '2026-12-22',
      '免费: 钻石×20',
      ':::',
    ].join('\n');

    const parsed = parseStandaloneDetailBlocks(text);
    expect(parsed.packDisplayAsButton).toBe(true);
    expect(parsed.packButtonLabel).toBe('查看每日礼包');
    expect(parsed.sections).toHaveLength(1);
    expect(parsed.sections[0]).toMatchObject({
      kind: 'packs',
      displayAsButton: true,
      buttonLabel: '查看每日礼包',
    });

    const serialized = serializeStandaloneDetailBlocks(parsed.packDays, '', '', {
      displayAsButton: parsed.packDisplayAsButton,
      buttonLabel: parsed.packButtonLabel,
    });
    expect(serialized).toContain(':::pack-button[查看每日礼包]');
    expect(serialized).toContain(':::');
  });

  it('detects >4 lines based on container width and truncates cleanly for inline expand toggle', () => {
    const shortParsed = parseStandaloneDetailBlocks('## 短标题\n- 只有两行内容');
    const shortResult = truncateMarkdownBlocksToLines(shortParsed.markdownBlocks, 300, 4);
    expect(shortResult.exceeded).toBe(false);
    expect(shortResult.blocks).toEqual(shortParsed.markdownBlocks);

    const longText = [
      '## 冬季超值特惠玩法说明',
      '- 购买礼包时可使用超值折扣券，叠满 5 张可降至最低价（约 5 折）；也可点击请求砍价，使礼包出现在公会成员及好友的砍价列表中。',
      '- 每次帮助他人砍价消耗 1 张超值助力券并可获得奖励，累计 5 人助力即可按最低价购买。',
    ].join('\n');
    const longParsed = parseStandaloneDetailBlocks(longText);
    const longResult = truncateMarkdownBlocksToLines(longParsed.markdownBlocks, 260, 4);
    expect(longResult.exceeded).toBe(true);
    expect(longResult.blocks.length).toBeLessThanOrEqual(2);
    const lastBlock = longResult.blocks[longResult.blocks.length - 1];
    expect(lastBlock.kind).not.toBe('divider');
    if (lastBlock.kind !== 'divider') {
      const renderedText = lastBlock.spans.map((s) => s.text).join('');
      expect(renderedText.length).toBeGreaterThan(0);
      expect(renderedText.length).toBeLessThan(
        longParsed.markdownBlocks[1].kind !== 'divider'
          ? longParsed.markdownBlocks[1].spans.map((s) => s.text).join('').length
          : 999,
      );
    }
  });

  it('parses markdown tables with inline item images cleanly', () => {
    const md = [
      '## 冬季超值特惠礼包进度',
      '| 进度 | 奖励 |',
      '| :--- | :--- |',
      '| 累计 1 个 | ![伊狑节庆提灯](/game-assets/events/5.5.0/item-5645-accessory_5324.webp) 伊狑节庆提灯 × 1 |',
      '| 累计 12 个 | ![核心自选宝箱](/game-assets/items/chests/core-choice-chest.webp) 核心自选宝箱 × 1 |',
    ].join('\n');

    const parsed = parseStandaloneDetailBlocks(md);
    const tableBlock = parsed.markdownBlocks.find((b) => b.kind === 'table');
    expect(tableBlock).toBeDefined();
    if (tableBlock && tableBlock.kind === 'table') {
      expect(tableBlock.headers).toHaveLength(2);
      expect(tableBlock.rows).toHaveLength(2);
      expect(tableBlock.rows[0][1][0]).toEqual({
        text: '伊狑节庆提灯',
        image: '/game-assets/events/5.5.0/item-5645-accessory_5324.webp',
      });
    }
  });

  it('resolves minigame progress rates and estimates milestone gem costs', () => {
    expect(resolveScorePerTicket({ gameplayLabel: '海底探险', title: '秋日海底探险' }).rate).toBe(3);
    expect(resolveScorePerTicket({ gameplayLabel: '五卡组合探险', title: '冰雪世界探险' }).rate).toBe(1);
    expect(resolveScorePerTicket({ gameplayLabel: '垂钓狂欢', title: '凛冬垂钓' }).rate).toBeNull();
    expect(
      resolveScorePerTicket({ scorePerTicket: 1.5, gameplayLabel: '海底探险', title: '秋日海底探险' }).rate,
    ).toBe(1.5);

    expect(estimateMilestoneCost(1200, 350, 3, 100)).toEqual({
      freeScore: 1050,
      isFreeReachable: false,
      needTickets: 50,
      needGems: 5000,
    });
    expect(estimateMilestoneCost(900, 350, 3, 100)).toEqual({
      freeScore: 1050,
      isFreeReachable: true,
      needTickets: 0,
      needGems: 0,
    });
  });

  it('demotes overflow items below normal priced items when sorting exchanges by value', () => {
    expect(isOverflowExchangeItem('能量精华')).toBe(true);
    expect(isOverflowExchangeItem('宠物饼干')).toBe(true);
    expect(isOverflowExchangeItem('高级收藏之心')).toBe(false);

    const sorted = sortExchangesByValue([
      { idx: 1, name: '能量精华', count: 500, cost: 160, tokenName: '雪花', tokenIcon: '', limitText: '', totalCost: 8000, priority: 'normal', priorityLabel: '', icon: '', diamondPerToken: 0.375 },
      { idx: 2, name: '特别行动券', count: 5, cost: 65, tokenName: '雪花', tokenIcon: '', limitText: '', totalCost: 650, priority: 'normal', priorityLabel: '', icon: '' },
      { idx: 3, name: '史诗配件自选礼包', count: 1, cost: 13000, tokenName: '雪花', tokenIcon: '', limitText: '', totalCost: 130000, priority: 'normal', priorityLabel: '', icon: '', diamondPerToken: 0.1923 },
      { idx: 4, name: '高级收藏之心', count: 1, cost: 750, tokenName: '雪花', tokenIcon: '', limitText: '', totalCost: 26250, priority: 'normal', priorityLabel: '', icon: '', diamondPerToken: 0.6667 },
    ]);
    expect(sorted.map((x) => x.name)).toEqual([
      '高级收藏之心',
      '史诗配件自选礼包',
      '能量精华',
      '特别行动券',
    ]);
  });

  it('resolves 1:1 scorePerTicket for 冬季幸运加倍 / 5消加倍抽奖', () => {
    const res = resolveScorePerTicket({
      title: '冬季幸运加倍',
      gameplayLabel: '5消加倍抽奖',
    });
    expect(res.rate).toBe(1);
    expect(res.isEstimated).toBe(false);
  });

  it('parses manual inline color tokens ({red:...}, {橙:...}, {#hex:...}, <color=...>) cleanly', () => {
    const spans = parseMarkdownInline(
      '攻击 {red:+65,000}、{橙:**暴击伤害 +20%**}、{#2563eb:特殊}、<color=#EC1C21>警告</color>',
    );
    expect(spans).toEqual([
      { text: '攻击 ' },
      { text: '+65,000', color: 'red' },
      { text: '、' },
      { text: '暴击伤害 +20%', color: 'orange', bold: true },
      { text: '、' },
      { text: '特殊', color: '#2563eb' },
      { text: '、' },
      { text: '警告', color: '#ec1c21' },
    ]);
  });
});

jest.mock('../src/reports.css', () => ({}));
jest.mock('../src/api', () => ({ opsApi: jest.fn() }));

import {
  buildClickReportView,
  classifyClickEntryGroup,
  formatChannelBreakdown,
  hasKnownLabel,
  label,
  NEW_FEATURE_OPEN_CONTEXTS,
  parseClickContext,
} from '../src/ReportsPage';

describe('Ops ReportsPage click analytics helpers', () => {
  it('maps all 12 new discovery/tools contexts and all legacy contexts/events to clear Chinese labels', () => {
    const expectedNewLabels: Record<string, string> = {
      tools: '工具页',
      discover: '发现页',
      'global-search': '全局搜索',
      'atc-listen': '陆空通话精听',
      'close-reading': '航空英语精读',
      scenes900: '900 句场景演绎',
      'app-guide': '使用指南',
      christmas: '圣诞活动',
      resources: '备考经验',
      hotspot: 'OPI 热点',
      radio: '随身听',
      vocab: '单词学习',
    };

    expect(NEW_FEATURE_OPEN_CONTEXTS).toHaveLength(12);
    for (const ctx of NEW_FEATURE_OPEN_CONTEXTS) {
      expect(label(ctx)).toBe(expectedNewLabels[ctx]);
      expect(label(`web/${ctx}`)).toBe(expectedNewLabels[ctx]);
      expect(hasKnownLabel(ctx)).toBe(true);
    }

    expect(label('voice-study')).toBe('AI 口语对练');
    expect(label('mock-exam')).toBe('模拟练习');
    expect(label('listening')).toBe('听力');
    expect(label('sentences900')).toBe('900 句');
    expect(label('radiotelephony')).toBe('陆空通话');
    expect(label('storytelling')).toBe('故事复述');
    expect(label('membership_31d_v1')).toBe('31 天会员');
    expect(label('bank_open')).toBe('打开题库');
    expect(label('feature_open')).toBe('打开功能');
    expect(label('membership_open')).toBe('开通／续费入口');
    expect(label('purchase')).toBe('确认购买');

    // Unknown historical slug falls back cleanly without crashing
    expect(label('legacy-unknown-slug')).toBe('legacy-unknown-slug');
    expect(hasKnownLabel('legacy-unknown-slug')).toBe(false);
    expect(label('')).toBe('未指定');
  });

  it('parses channel prefixes and classifies new vs legacy entry groups accurately', () => {
    expect(parseClickContext('ios/atc-listen')).toEqual({ channel: 'ios', context: 'atc-listen' });
    expect(parseClickContext('android/tools')).toEqual({ channel: 'android', context: 'tools' });
    expect(parseClickContext('web/global-search')).toEqual({ channel: 'web', context: 'global-search' });
    expect(parseClickContext('hotspot')).toEqual({ channel: 'legacy', context: 'hotspot' });

    expect(classifyClickEntryGroup('feature_open', 'ios/tools')).toBe('new');
    for (const context of ['hotspot', 'vocab', 'resources', 'radio']) {
      expect(classifyClickEntryGroup('feature_open', context)).toBe('legacy');
      expect(classifyClickEntryGroup('feature_open', 'android/' + context)).toBe('new');
    }
    expect(classifyClickEntryGroup('feature_open', 'web/close-reading')).toBe('new');
    expect(classifyClickEntryGroup('feature_open', 'voice-study')).toBe('legacy');
    expect(classifyClickEntryGroup('bank_open', 'listening')).toBe('legacy');
    expect(classifyClickEntryGroup('purchase', 'membership_31d_v1')).toBe('legacy');
  });

  it('does not merge same-name server rows or count historical-only clicks in the new tab', () => {
    const base = { category: '附加功能', event: 'feature_open', context: 'radio' };
    const rows = [
      { ...base, clicks: 7, entryGroup: 'legacy', channels: { legacy: 7 } },
      { ...base, clicks: 2, entryGroup: 'new', channels: { ios: 2 } },
    ];
    const view = buildClickReportView({ rows, entryTab: 'all' });
    expect(view.allRows).toHaveLength(2);
    expect(view.summary).toMatchObject({ totalClicks: 9, legacyEntryClicks: 7, newEntryClicks: 2 });
    const oldOnly = buildClickReportView({ rows: rows.slice(0, 1), entryTab: 'new' });
    expect(oldOnly.visibleRows.find(entry => entry.context === 'radio')?.clicks).toBe(0);
    expect(oldOnly.summary.newEntryActiveCount).toBe(0);
  });

  it('preserves historical legacy-shaped rows, splits new vs legacy, and handles zero-click new contexts gracefully', () => {
    // Simulate a legacy API response without summary/newEntries/users/channels fields
    const legacyPayloadRows = [
      { category: '题库入口', event: 'bank_open', context: 'listening', clicks: 50 },
      { category: '附加功能', event: 'feature_open', context: 'hotspot', clicks: 20 },
      { category: '附加功能', event: 'feature_open', context: 'web/hotspot', clicks: 15 },
      { category: '附加功能', event: 'feature_open', context: 'voice-study', clicks: 12 },
      { category: '附加功能', event: 'feature_open', context: 'legacy-unknown-slug', clicks: 3 },
    ];

    const allView = buildClickReportView({
      rows: legacyPayloadRows,
      entryTab: 'all',
      showZeroNewInAll: false,
    });

    // The same slug was already in use before channel-tagged clicks were added.
    expect(allView.allRows).toHaveLength(5);
    expect(allView.allRows.find((r) => r.context === 'hotspot' && r.entryGroup === 'legacy')).toMatchObject({
      clicks: 20, channels: { ios: 0, android: 0, web: 0, legacy: 20 },
    });
    const hotspot = allView.allRows.find((r) => r.context === 'hotspot' && r.entryGroup === 'new');
    expect(hotspot).toMatchObject({
      label: 'OPI 热点',
      clicks: 15,
      entryGroup: 'new',
      channels: { ios: 0, android: 0, web: 15, legacy: 0 },
    });
    expect(formatChannelBreakdown(hotspot!.channels, hotspot!.clicks)).toBe('Web 15');

    expect(allView.summary).toMatchObject({
      totalClicks: 100,
      uniqueUsers: null,
      newEntryClicks: 15,
      legacyEntryClicks: 85,
      newEntryActiveCount: 1,
      newEntryTotalCount: 12,
      channels: { ios: 0, android: 0, web: 15, legacy: 85 },
      topEntry: { label: '听力', clicks: 50, context: 'listening' },
    });

    // New tab gracefully shows all 12 new discovery/tools entries including zero-click ones
    const newView = buildClickReportView({
      rows: legacyPayloadRows,
      entryTab: 'new',
    });
    expect(newView.visibleRows).toHaveLength(12);
    expect(newView.visibleRows.find((r) => r.context === 'atc-listen')).toMatchObject({
      label: '陆空通话精听',
      clicks: 0,
      entryGroup: 'new',
    });
    expect(formatChannelBreakdown({ ios: 0, android: 0, web: 0, legacy: 0 }, 0)).toBe('尚无点击');

    // Legacy tab isolates only historical/legacy rows and preserves unknown slugs
    const legacyView = buildClickReportView({
      rows: legacyPayloadRows,
      entryTab: 'legacy',
    });
    expect(legacyView.visibleRows).toHaveLength(4);
    expect(legacyView.visibleRows.map((r) => r.context)).toEqual([
      'listening',
      'hotspot',
      'voice-study',
      'legacy-unknown-slug',
    ]);

    // Empty dataset resilience before any traffic arrives
    const emptyNewView = buildClickReportView({
      rows: [],
      entryTab: 'new',
    });
    expect(emptyNewView.visibleRows).toHaveLength(12);
    expect(emptyNewView.summary.totalClicks).toBe(0);
    expect(emptyNewView.summary.newEntryActiveCount).toBe(0);
    expect(emptyNewView.summary.topEntry).toBeNull();
  });
});

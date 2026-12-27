import { useEffect, useMemo, useState } from 'react';
import { opsApi } from './api';
import './reports.css';

export type ClickChannel = 'ios' | 'android' | 'web' | 'legacy';
export type ClickEntryGroup = 'new' | 'legacy';
export type ClickEntryTab = 'all' | 'new' | 'legacy';
export type ClickChannelCounts = Record<ClickChannel, number>;

export const CLICK_CHANNELS: readonly ClickChannel[] = ['ios', 'android', 'web', 'legacy'];

export const CLICK_CHANNEL_LABELS: Readonly<Record<ClickChannel, string>> = {
  ios: 'iOS',
  android: 'Android',
  web: 'Web',
  legacy: '未分端／旧版',
};

const CLICK_CHANNEL_HINTS: Readonly<Record<ClickChannel, string>> = {
  ios: 'TestFlight 与新版 iOS 客户端',
  android: '新版 Android 客户端',
  web: '新版产品 Web 端',
  legacy: '历史记录及未分端旧版 App',
};

export const NEW_FEATURE_OPEN_CONTEXTS = [
  'discover',
  'tools',
  'global-search',
  'atc-listen',
  'close-reading',
  'scenes900',
  'app-guide',
  'christmas',
  'resources',
  'hotspot',
  'radio',
  'vocab',
] as const;

const NEW_FEATURE_OPEN_SET: ReadonlySet<string> = new Set(NEW_FEATURE_OPEN_CONTEXTS);

const LEGACY_FILTER_CONTEXTS = [
  'voice-study',
  'mock-exam',
  'listening',
  'sentences900',
  'radiotelephony',
  'opi',
  'storytelling',
  'courses',
  'app-download',
  'training',
  'teaching',
  'profile',
  'study',
] as const;

const CLICK_CATEGORIES = ['题库入口', '附加功能', '学习工具', 'AI功能', '会员'] as const;

const CLICK_EVENT_KEYS = [
  'bank_open',
  'feature_open',
  'audio_play',
  'record',
  'highlight',
  'tag',
  'dictionary',
  'transcription',
  'analysis',
  'membership_open',
  'purchase',
] as const;

const names: Record<string, string> = {
  // AI capabilities
  transcribe: '语音转写',
  grammar_review: '语法纠错',
  polish: '表达优化',
  grammar_correction: '语法纠错',
  opi_refinement: '表达优化',
  transcription_grammar: '转写＋纠错',
  transcription_opi: '转写＋表达优化',

  // Events
  bank_open: '打开题库',
  feature_open: '打开功能',
  audio_play: '播放音频',
  record: '录音',
  highlight: '高亮',
  tag: '标签',
  dictionary: '单词查询',
  transcription: '语音转写',
  analysis: '分析表达',
  membership_open: '开通／续费入口',
  purchase: '确认购买',

  // New discovery & tools pages (12 canonical feature_open contexts)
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

  // Legacy pages, banks & products
  'voice-study': 'AI 口语对练',
  'mock-exam': '模拟练习',
  courses: '体系课程',
  'app-download': '下载 App',
  training: '专项训练',
  teaching: '飞猪教学',
  'ai-report': '学习报告',
  listening: '听力',
  sentences900: '900 句',
  sentences: '900 句',
  radiotelephony: '陆空通话',
  atc: '陆空通话',
  opi: 'OPI',
  storytelling: '故事复述',
  vocabulary: '单词学习',
  hotspots: 'OPI 热点',
  audio: '随身听',
  mock: '模拟考试',
  study: '学习页',
  profile: '个人中心',
  membership_1d_v1: '1 天会员',
  membership_7d_v1: '7 天会员',
  membership_15d_v1: '15 天会员',
  membership_31d_v1: '31 天会员',
  membership_62d_v1: '62 天会员',
  membership_93d_v1: '93 天会员',
};

const CHANNEL_PREFIX_RE = /^(ios|android|web)\/(.+)$/i;

export const label = (value: string) => {
  const { context } = parseClickContext(value);
  return names[context] ?? names[value] ?? (context || '未指定');
};

export function hasKnownLabel(value: string): boolean {
  const { context } = parseClickContext(value);
  return Boolean(names[context] || names[value]);
}

export function parseClickContext(rawContext: string): { channel: ClickChannel; context: string } {
  const match = CHANNEL_PREFIX_RE.exec(rawContext);
  if (match && match[1] && match[2] !== undefined) {
    return {
      channel: match[1].toLowerCase() as Exclude<ClickChannel, 'legacy'>,
      context: match[2],
    };
  }
  return { channel: 'legacy', context: rawContext };
}

export function classifyClickEntryGroup(event: string, rawContext: string): ClickEntryGroup {
  const { channel, context } = parseClickContext(rawContext);
  return channel !== 'legacy' && event === 'feature_open' && NEW_FEATURE_OPEN_SET.has(context.toLowerCase())
    ? 'new' : 'legacy';
}

export type RawClickRow = {
  category?: string | number | null;
  event?: string | number | null;
  context?: string | number | null;
  clicks?: string | number | null;
  users?: string | number | null;
  entryGroup?: ClickEntryGroup | string | null;
  label?: string | null;
  eventLabel?: string | null;
  channels?: Partial<ClickChannelCounts> | null;
};

export type NormalizedClickRow = {
  category: string;
  event: string;
  context: string;
  clicks: number;
  users: number | null;
  entryGroup: ClickEntryGroup;
  label: string;
  eventLabel: string;
  channels: ClickChannelCounts;
};

export type ClickReportSummary = {
  totalClicks: number;
  uniqueUsers: number | null;
  newEntryClicks: number;
  legacyEntryClicks: number;
  newEntryActiveCount: number;
  newEntryTotalCount: number;
  channels: ClickChannelCounts;
  topEntry: { label: string; clicks: number; context: string } | null;
};

export type ClickReportResponse = {
  rows: RawClickRow[];
  summary?: Partial<ClickReportSummary>;
  newEntries?: RawClickRow[];
  note: string;
  truncated?: boolean;
};

export type ClickReportView = {
  allRows: NormalizedClickRow[];
  visibleRows: NormalizedClickRow[];
  summary: ClickReportSummary;
  counts: {
    all: number;
    newEntries: number;
    legacyEntries: number;
  };
};

function emptyChannels(): ClickChannelCounts {
  return { ios: 0, android: 0, web: 0, legacy: 0 };
}

function normalizeSingleClickRow(row: RawClickRow): NormalizedClickRow {
  const rawContext = String(row.context ?? '');
  const parsed = parseClickContext(rawContext);
  const event = String(row.event ?? '');
  const context = event === 'feature_open' ? parsed.context.toLowerCase() : parsed.context;
  const clicks = Math.max(0, Number(row.clicks ?? 0));
  const users = row.users === undefined || row.users === null ? null : Math.max(0, Number(row.users));
  const entryGroup: ClickEntryGroup =
    row.entryGroup === 'new' || row.entryGroup === 'legacy'
      ? row.entryGroup
      : classifyClickEntryGroup(event, rawContext);

  const channels: ClickChannelCounts = row.channels
    ? {
        ios: Math.max(0, Number(row.channels.ios ?? 0)),
        android: Math.max(0, Number(row.channels.android ?? 0)),
        web: Math.max(0, Number(row.channels.web ?? 0)),
        legacy: Math.max(0, Number(row.channels.legacy ?? 0)),
      }
    : {
        ...emptyChannels(),
        [parsed.channel]: clicks,
      };

  const resolvedLabel = names[context] ?? (typeof row.label === 'string' && row.label ? row.label : label(context));
  const resolvedEventLabel =
    names[event] ?? (typeof row.eventLabel === 'string' && row.eventLabel ? row.eventLabel : label(event));

  return {
    category: String(row.category ?? ''),
    event,
    context,
    clicks,
    users,
    entryGroup,
    label: resolvedLabel,
    eventLabel: resolvedEventLabel,
    channels,
  };
}

export function formatChannelBreakdown(channels: ClickChannelCounts, clicks: number): string {
  if (clicks <= 0) return '尚无点击';
  const parts = CLICK_CHANNELS
    .filter((key) => channels[key] > 0)
    .map((key) => `${CLICK_CHANNEL_LABELS[key]} ${channels[key].toLocaleString('zh-CN')}`);
  return parts.length ? parts.join(' · ') : `未分端／旧版 ${clicks.toLocaleString('zh-CN')}`;
}

export function buildClickReportView(input: {
  rows: RawClickRow[];
  newEntries?: RawClickRow[];
  summary?: Partial<ClickReportSummary>;
  entryTab: ClickEntryTab;
  showZeroNewInAll?: boolean;
  selectedContext?: string;
  selectedCategory?: string;
  selectedFeature?: string;
}): ClickReportView {
  const merged = new Map<string, NormalizedClickRow>();
  for (const raw of input.rows) {
    const item = normalizeSingleClickRow(raw);
    const key = `${item.entryGroup}\u0000${item.category}\u0000${item.event}\u0000${item.context}`;
    const existing = merged.get(key);
    if (existing) {
      existing.clicks += item.clicks;
      existing.users = existing.users === null && item.users === null ? null : (existing.users ?? 0) + (item.users ?? 0);
      existing.channels.ios += item.channels.ios;
      existing.channels.android += item.channels.android;
      existing.channels.web += item.channels.web;
      existing.channels.legacy += item.channels.legacy;
    } else {
      merged.set(key, item);
    }
  }

  const allRows = [...merged.values()];

  const newEntriesByContext = new Map<string, NormalizedClickRow>();
  for (const row of allRows) {
    if (row.entryGroup === 'new' && row.event === 'feature_open') {
      newEntriesByContext.set(row.context, row);
    }
  }
  for (const rawEntry of input.newEntries ?? []) {
    const normalized = normalizeSingleClickRow(rawEntry);
    if (normalized.entryGroup === 'new' && !newEntriesByContext.has(normalized.context)) {
      newEntriesByContext.set(normalized.context, normalized);
    }
  }

  const canIncludeNewCatalog =
    (!input.selectedCategory || input.selectedCategory === '附加功能')
    && (!input.selectedFeature || input.selectedFeature === 'feature_open');

  const newCatalogRows: NormalizedClickRow[] = canIncludeNewCatalog
    ? NEW_FEATURE_OPEN_CONTEXTS
        .filter((ctx) => !input.selectedContext || input.selectedContext === ctx)
        .map((ctx) => {
          const found = newEntriesByContext.get(ctx);
          if (found) return found;
          return {
            category: '附加功能',
            event: 'feature_open',
            context: ctx,
            clicks: 0,
            users: input.summary?.uniqueUsers !== undefined ? 0 : null,
            entryGroup: 'new',
            label: label(ctx),
            eventLabel: label('feature_open'),
            channels: emptyChannels(),
          };
        })
    : [];

  const legacyRows = allRows.filter((row) => row.entryGroup === 'legacy');
  const zeroNewRows = newCatalogRows.filter((row) => row.clicks === 0);

  let visibleRows: NormalizedClickRow[];
  if (input.entryTab === 'new') {
    visibleRows = newCatalogRows;
  } else if (input.entryTab === 'legacy') {
    visibleRows = legacyRows;
  } else {
    visibleRows = input.showZeroNewInAll ? [...allRows, ...zeroNewRows] : allRows;
  }

  const channels = emptyChannels();
  let totalClicks = 0;
  let newEntryClicks = 0;
  let legacyEntryClicks = 0;
  let topRow: NormalizedClickRow | null = null;

  for (const row of allRows) {
    totalClicks += row.clicks;
    if (row.entryGroup === 'new') newEntryClicks += row.clicks;
    else legacyEntryClicks += row.clicks;
    channels.ios += row.channels.ios;
    channels.android += row.channels.android;
    channels.web += row.channels.web;
    channels.legacy += row.channels.legacy;
    if (row.clicks > 0 && (!topRow || row.clicks > topRow.clicks)) {
      topRow = row;
    }
  }

  const activeNewCount = NEW_FEATURE_OPEN_CONTEXTS.filter(
    (ctx) => (newEntriesByContext.get(ctx)?.clicks ?? 0) > 0,
  ).length;

  const summary: ClickReportSummary = {
    totalClicks: input.summary?.totalClicks ?? totalClicks,
    uniqueUsers:
      input.summary?.uniqueUsers === undefined || input.summary?.uniqueUsers === null
        ? null
        : Number(input.summary.uniqueUsers),
    newEntryClicks: input.summary?.newEntryClicks ?? newEntryClicks,
    legacyEntryClicks: input.summary?.legacyEntryClicks ?? legacyEntryClicks,
    newEntryActiveCount: input.summary?.newEntryActiveCount ?? activeNewCount,
    newEntryTotalCount: input.summary?.newEntryTotalCount ?? NEW_FEATURE_OPEN_CONTEXTS.length,
    channels: input.summary?.channels
      ? {
          ios: Number(input.summary.channels.ios ?? 0),
          android: Number(input.summary.channels.android ?? 0),
          web: Number(input.summary.channels.web ?? 0),
          legacy: Number(input.summary.channels.legacy ?? 0),
        }
      : channels,
    topEntry: topRow ? { label: topRow.label, clicks: topRow.clicks, context: topRow.context } : null,
  };

  return {
    allRows,
    visibleRows,
    summary,
    counts: {
      all: input.showZeroNewInAll ? allRows.length + zeroNewRows.length : allRows.length,
      newEntries: newCatalogRows.length,
      legacyEntries: legacyRows.length,
    },
  };
}

const date = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type Row = Record<string, string | number | null | undefined>;

function csv(rows: Row[], filename = '统计.csv') {
  if (!rows.length) return;
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/^\s*[=+@-]/, "'$&").replaceAll('"', '""')}"`;
  const blob = new Blob(
    ['\ufeff' + [headers.map(cell).join(','), ...rows.map((row) => headers.map((k) => cell(row[k])).join(','))].join('\r\n')],
    { type: 'text/csv;charset=utf-8' },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const CLICK_PRESETS = [
  { key: '7d', label: '近 7 天', days: 6 },
  { key: '30d', label: '近 30 天', days: 29 },
  { key: '90d', label: '近 90 天', days: 89 },
  { key: '365d', label: '近 1 年', days: 364 },
] as const;

function shareText(part: number, total: number): string {
  if (total <= 0) return '0.0%';
  return `${((100 * part) / total).toFixed(1)}%`;
}

export function ReportsPage({ kind }: { kind: 'clicks' | 'usage' }) {
  const [from, setFrom] = useState(date(6));
  const [to, setTo] = useState(date(0));
  const [preset, setPreset] = useState<string>('7d');
  const [account, setAccount] = useState('');
  const [feature, setFeature] = useState('');
  const [category, setCategory] = useState('');
  const [context, setContext] = useState('');
  const [channel, setChannel] = useState<'' | ClickChannel>('');
  const [status, setStatus] = useState('');
  const [entryTab, setEntryTab] = useState<ClickEntryTab>('all');
  const [showZeroNewInAll, setShowZeroNewInAll] = useState(false);
  const [clickSortBy, setClickSortBy] = useState<'clicks' | 'users'>('clicks');

  const [rows, setRows] = useState<Row[]>([]);
  const [clickResponse, setClickResponse] = useState<ClickReportResponse | null>(null);
  const [appliedFilters, setAppliedFilters] = useState({ context: '', category: '', feature: '' });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(false);
  const [page, setPage] = useState(0);
  const [descending, setDescending] = useState(true);

  async function query(overrides?: {
    from?: string;
    to?: string;
    account?: string;
    feature?: string;
    category?: string;
    context?: string;
    channel?: '' | ClickChannel;
    status?: string;
  }) {
    const nextFrom = overrides?.from ?? from;
    const nextTo = overrides?.to ?? to;
    const nextAccount = overrides?.account ?? account;
    const nextFeature = overrides?.feature ?? feature;
    const nextCategory = overrides?.category ?? category;
    const nextContext = overrides?.context ?? context;
    const nextChannel = overrides?.channel ?? channel;
    const nextStatus = overrides?.status ?? status;

    setBusy(true);
    setError('');
    setPage(0);
    try {
      const end = new Date(nextTo + 'T00:00:00');
      end.setDate(end.getDate() + 1);
      const params: Record<string, string> = {
        from: new Date(nextFrom + 'T00:00:00').toISOString(),
        to: end.toISOString(),
        account: nextAccount,
        feature: nextFeature,
        category: nextCategory,
        context: nextContext,
        status: nextStatus,
      };
      if (kind === 'clicks' && nextChannel) {
        params.channel = nextChannel;
      }
      const q = new URLSearchParams(params);
      if (kind === 'clicks') {
        const data = await opsApi<ClickReportResponse>(`/v1/admin/reports/clicks?${q}`);
        setClickResponse(data);
        setAppliedFilters({ context: nextContext, category: nextCategory, feature: nextFeature });
        setRows(data.rows as unknown as Row[]);
        setNote(data.note);
      } else {
        const data = await opsApi<{ rows: Row[]; note: string; truncated?: boolean }>(`/v1/admin/reports/usage?${q}`);
        setRows(data.rows);
        setNote(
          data.note
            + (data.truncated ? ' 本次超过10000条，请缩小日期范围后查询，当前合计仅覆盖已返回记录。' : ''),
        );
      }
    } catch {
      setError('查询失败，请检查连接与时间范围后重试。');
      setRows([]);
      setClickResponse(null);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void query();
  }, []);

  const clickView = useMemo(
    () =>
      kind === 'clicks'
        ? buildClickReportView({
            rows: clickResponse?.rows ?? [],
            newEntries: clickResponse?.newEntries,
            summary: clickResponse?.summary,
            entryTab,
            showZeroNewInAll,
            selectedContext: appliedFilters.context,
            selectedCategory: appliedFilters.category,
            selectedFeature: appliedFilters.feature,
          })
        : null,
    [kind, clickResponse, entryTab, showZeroNewInAll, appliedFilters],
  );

  const sortedClickRows = useMemo(() => {
    if (!clickView) return [];
    const list = [...clickView.visibleRows];
    list.sort((a, b) => {
      const av = clickSortBy === 'users' ? (a.users ?? -1) : a.clicks;
      const bv = clickSortBy === 'users' ? (b.users ?? -1) : b.clicks;
      if (av !== bv) return (av - bv) * (descending ? -1 : 1);
      return a.label.localeCompare(b.label, 'zh-CN');
    });
    return list;
  }, [clickView, clickSortBy, descending]);

  const usageShown = useMemo<Row[]>(() => {
    if (kind !== 'usage') return [];
    if (detail) {
      return rows.map((r) => ({
        时间: new Date(String(r.created_at)).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }),
        用户ID: r.account_id,
        功能: label(String(r.capability)),
        状态: r.status,
        消耗单位: Number(r.quota_units),
        '预计费用（元）': r.estimated_cny ?? '待确认',
        输入Token: r.input_tokens,
        输出Token: r.output_tokens,
        音频秒数: r.audio_duration_seconds,
        费用依据: r.cost_basis ?? '计费数据待确认',
      }));
    }
    const grouped = new Map<string, Row>();
    for (const r of rows) {
      const id = String(r.account_id);
      const g = grouped.get(id) ?? {
        用户ID: id,
        总消耗单位: 0,
        '可估算费用（元）': 0,
        费用待确认条数: 0,
      };
      const k = label(String(r.capability));
      g[k + '（单位）'] = Number(g[k + '（单位）'] ?? 0) + Number(r.quota_units);
      g['总消耗单位'] = Number(g['总消耗单位']) + Number(r.quota_units);
      if (r.estimated_cny == null) {
        g['费用待确认条数'] = Number(g['费用待确认条数']) + 1;
      } else {
        g['可估算费用（元）'] = Number(g['可估算费用（元）']) + Number(r.estimated_cny);
        g[k + '（元）'] = Number(g[k + '（元）'] ?? 0) + Number(r.estimated_cny);
      }
      grouped.set(id, g);
    }
    return [...grouped.values()];
  }, [rows, kind, detail]);

  if (kind === 'clicks') {
    const summary = clickView?.summary;
    const totalClicks = summary?.totalClicks ?? 0;
    const pageRows = sortedClickRows.slice(page * 20, page * 20 + 20);
    const totalPages = Math.max(1, Math.ceil(sortedClickRows.length / 20));

    function applyPreset(key: string, days: number) {
      const nextFrom = date(days);
      const nextTo = date(0);
      setPreset(key);
      setFrom(nextFrom);
      setTo(nextTo);
      void query({ from: nextFrom, to: nextTo });
    }

    function toggleChannel(next: ClickChannel) {
      const resolved: '' | ClickChannel = channel === next ? '' : next;
      setChannel(resolved);
      void query({ channel: resolved });
    }

    function resetFilters() {
      const nextFrom = date(6);
      const nextTo = date(0);
      setPreset('7d');
      setFrom(nextFrom);
      setTo(nextTo);
      setFeature('');
      setCategory('');
      setContext('');
      setChannel('');
      setEntryTab('all');
      setShowZeroNewInAll(false);
      void query({ from: nextFrom, to: nextTo, feature: '', category: '', context: '', channel: '' });
    }

    function exportClicksCsv() {
      const exportRows: Row[] = sortedClickRows.map((row) => ({
        入口分组: row.entryGroup === 'new' ? '新入口（发现与工具）' : '其他入口与历史记录',
        页面或功能: row.label,
        原始标识: row.context || '未指定',
        分类: row.category,
        事件: row.eventLabel,
        iOS点击: row.channels.ios,
        Android点击: row.channels.android,
        Web点击: row.channels.web,
        未分端及旧版点击: row.channels.legacy,
        去重用户数: row.users ?? '—',
        点击次数: row.clicks,
        占比: shareText(row.clicks, totalClicks),
      }));
      csv(exportRows, `点击统计-${from}-${to}.csv`);
    }

    return (
      <section className="report-page">
        <div className="reports-header">
          <div>
            <h1>点击统计</h1>
            <p className="muted">仅统计已接入客户端的真实点击（登录用户），不含自动加载或历史推算。</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void query()}>
            {busy ? '读取中…' : '刷新'}
          </button>
        </div>

        <form
          className="report-filters"
          onSubmit={(e) => {
            e.preventDefault();
            void query();
          }}
        >
          <div className="reports-presets" role="group" aria-label="快捷时间范围">
            {CLICK_PRESETS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={preset === item.key}
                disabled={busy}
                onClick={() => applyPreset(item.key, item.days)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <label>
            开始日期
            <input
              type="date"
              required
              value={from}
              onChange={(e) => {
                setPreset('custom');
                setFrom(e.target.value);
              }}
            />
          </label>
          <label>
            结束日期
            <input
              type="date"
              required
              value={to}
              onChange={(e) => {
                setPreset('custom');
                setTo(e.target.value);
              }}
            />
          </label>
          <label>
            分类
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">全部</option>
              {CLICK_CATEGORIES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            页面／功能
            <select value={context} onChange={(e) => setContext(e.target.value)}>
              <option value="">全部</option>
              <optgroup label="发现与工具（含历史同名入口）">
                {NEW_FEATURE_OPEN_CONTEXTS.map((v) => (
                  <option key={v} value={v}>
                    {label(v)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="旧入口与题库">
                {LEGACY_FILTER_CONTEXTS.map((v) => (
                  <option key={v} value={v}>
                    {label(v)}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label>
            事件
            <select value={feature} onChange={(e) => setFeature(e.target.value)}>
              <option value="">全部</option>
              {CLICK_EVENT_KEYS.map((v) => (
                <option key={v} value={v}>
                  {label(v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            端渠道
            <select value={channel} onChange={(e) => setChannel(e.target.value as '' | ClickChannel)}>
              <option value="">全部渠道</option>
              {CLICK_CHANNELS.map((v) => (
                <option key={v} value={v}>
                  {CLICK_CHANNEL_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {busy ? '读取中…' : '查询'}
          </button>
          <button type="button" onClick={resetFilters}>
            重置条件
          </button>
        </form>

        {error ? (
          <p className="notice error" role="alert">
            {error}
          </p>
        ) : null}
        {note ? <p className="report-note">{note}</p> : null}

        {summary ? (
          <>
            <div className="reports-metrics">
              <article className="reports-metric-card">
                <span>所选区间总点击</span>
                <strong>{summary.totalClicks.toLocaleString('zh-CN')}</strong>
                <small>
                  {summary.topEntry
                    ? `Top 1：${summary.topEntry.label}（${summary.topEntry.clicks.toLocaleString('zh-CN')} 次）`
                    : '所选范围内暂无真实点击'}
                </small>
              </article>
              <article className="reports-metric-card">
                <span>去重用户数</span>
                <strong>
                  {summary.uniqueUsers === null ? '—' : summary.uniqueUsers.toLocaleString('zh-CN')}
                </strong>
                <small>所选条件下触发点击的登录账号</small>
              </article>
              <article className="reports-metric-card">
                <span>新入口（发现与工具）</span>
                <strong>{summary.newEntryClicks.toLocaleString('zh-CN')}</strong>
                <small>
                  占比 {shareText(summary.newEntryClicks, totalClicks)} · {summary.newEntryActiveCount} /{' '}
                  {summary.newEntryTotalCount} 个新入口已有流量
                </small>
              </article>
              <article className="reports-metric-card">
                <span>其他入口与历史记录</span>
                <strong>{summary.legacyEntryClicks.toLocaleString('zh-CN')}</strong>
                <small>
                  占比 {shareText(summary.legacyEntryClicks, totalClicks)} · 含题库、学习工具和未分端历史点击
                </small>
              </article>
            </div>

            <div className="reports-channel-section">
              <p className="reports-section-label">
                <span>分端渠道汇总（点击卡片快速筛选）</span>
                <span>{channel ? `当前筛选：${CLICK_CHANNEL_LABELS[channel]}` : '当前范围：全部渠道'}</span>
              </p>
              <div className="reports-channel-grid">
                {CLICK_CHANNELS.map((key) => {
                  const value = summary.channels[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      className="reports-channel-card"
                      aria-pressed={channel === key}
                      disabled={busy}
                      onClick={() => toggleChannel(key)}
                    >
                      <span className="reports-channel-head">
                        <span>{CLICK_CHANNEL_LABELS[key]}</span>
                        <span>{shareText(value, totalClicks)}</span>
                      </span>
                      <span className="reports-channel-value">{value.toLocaleString('zh-CN')}</span>
                      <small>{CLICK_CHANNEL_HINTS[key]}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : null}

        <div className="reports-toolbar">
          <div className="reports-segments" role="group" aria-label="新旧入口分组">
            <button
              type="button"
              aria-pressed={entryTab === 'all'}
              onClick={() => {
                setEntryTab('all');
                setPage(0);
              }}
            >
              全部入口（{clickView?.counts.all ?? 0}）
            </button>
            <button
              type="button"
              aria-pressed={entryTab === 'new'}
              onClick={() => {
                setEntryTab('new');
                setPage(0);
              }}
            >
              新入口 · 发现与工具（{clickView?.counts.newEntries ?? 0}）
            </button>
            <button
              type="button"
              aria-pressed={entryTab === 'legacy'}
              onClick={() => {
                setEntryTab('legacy');
                setPage(0);
              }}
            >
              其他入口与历史记录（{clickView?.counts.legacyEntries ?? 0}）
            </button>
          </div>

          <div className="reports-toolbar-actions">
            {entryTab === 'all' ? (
              <label className="reports-zero-toggle">
                <input
                  type="checkbox"
                  checked={showZeroNewInAll}
                  onChange={(e) => {
                    setShowZeroNewInAll(e.target.checked);
                    setPage(0);
                  }}
                />
                含 0 点击新入口
              </label>
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (clickSortBy === 'clicks') {
                  setDescending(!descending);
                } else {
                  setClickSortBy('clicks');
                  setDescending(true);
                }
              }}
            >
              按点击次数{clickSortBy === 'clicks' ? (descending ? '降序' : '升序') : ''} ↓↑
            </button>
            <button
              type="button"
              onClick={() => {
                if (clickSortBy === 'users') {
                  setDescending(!descending);
                } else {
                  setClickSortBy('users');
                  setDescending(true);
                }
              }}
            >
              按去重用户{clickSortBy === 'users' ? (descending ? '降序' : '升序') : ''} ↓↑
            </button>
            <button type="button" disabled={!sortedClickRows.length} onClick={exportClicksCsv}>
              导出 CSV
            </button>
          </div>
        </div>

        <div className="rules-table-scroll">
          <table className="rules-table reports-clicks-table">
            <thead>
              <tr>
                <th>入口分组</th>
                <th>页面／功能</th>
                <th>分类</th>
                <th>事件</th>
                <th>分端构成</th>
                <th className="num">去重用户</th>
                <th className="num">点击次数／占比</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => {
                const ratio = totalClicks > 0 ? Math.min(100, (100 * row.clicks) / totalClicks) : 0;
                const isZero = row.clicks === 0;
                return (
                  <tr key={`${row.entryGroup}:${row.category}:${row.event}:${row.context}`} className={isZero ? 'reports-zero-row' : undefined}>
                    <td>
                      <span className={`reports-group-pill ${row.entryGroup === 'new' ? 'is-new' : 'is-legacy'}`}>
                        {row.entryGroup === 'new' ? '新入口' : '其他与历史'}
                      </span>
                    </td>
                    <td>
                      <div className="reports-entry-cell">
                        <span className="reports-entry-title">{row.label}</span>
                        <span className="reports-entry-slug">
                          {row.context || '未指定'}
                          {row.context && !hasKnownLabel(row.context) ? ' · 历史标识' : ''}
                        </span>
                      </div>
                    </td>
                    <td>{row.category || '—'}</td>
                    <td>{row.eventLabel}</td>
                    <td>
                      <span className="reports-channel-breakdown">
                        {formatChannelBreakdown(row.channels, row.clicks)}
                      </span>
                    </td>
                    <td className="num">
                      {row.users === null ? '—' : row.users.toLocaleString('zh-CN')}
                    </td>
                    <td className="num">
                      {isZero ? (
                        <span className="reports-zero-caption">0 · 待接入流量</span>
                      ) : (
                        <div className="reports-share-cell">
                          <span className="reports-share-numbers">
                            <strong>{row.clicks.toLocaleString('zh-CN')}</strong>
                            <span>{shareText(row.clicks, totalClicks)}</span>
                          </span>
                          <div className="reports-share-track" aria-hidden="true">
                            <div className="reports-share-fill" style={{ width: `${ratio.toFixed(1)}%` }} />
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!sortedClickRows.length && !busy ? (
            <p className="empty-state">
              {entryTab === 'legacy'
                ? '所选范围内暂无旧入口或历史点击记录。'
                : '所选范围暂无点击记录，可切换至「新入口 · 发现与工具」查看全部 12 个新版页面状态。'}
            </p>
          ) : null}
        </div>

        <div className="rules-actions">
          <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
            上一页
          </button>
          <span>
            {page + 1} / {totalPages}
          </span>
          <button type="button" disabled={(page + 1) * 20 >= sortedClickRows.length} onClick={() => setPage(page + 1)}>
            下一页
          </button>
        </div>
      </section>
    );
  }

  const sortKey = detail ? '时间' : '总消耗单位';
  const sorted = [...usageShown].sort(
    (a, b) =>
      (typeof a[sortKey] === 'number'
        ? Number(a[sortKey]) - Number(b[sortKey])
        : String(a[sortKey]).localeCompare(String(b[sortKey])))
      * (descending ? -1 : 1),
  );
  const columns = [...new Set(usageShown.flatMap((r) => Object.keys(r)))];

  return (
    <section className="report-page">
      <h1>AI 用量与费用</h1>
      <p className="muted">只查看数据，不修改用户额度。</p>
      <form
        className="report-filters"
        onSubmit={(e) => {
          e.preventDefault();
          void query();
        }}
      >
        <label>
          开始日期
          <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          结束日期
          <input type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label>
          用户 ID
          <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="全部用户" />
        </label>
        <label>
          状态
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">全部</option>
            <option value="success">成功</option>
            <option value="failed">失败</option>
          </select>
        </label>
        <label>
          项目
          <select value={feature} onChange={(e) => setFeature(e.target.value)}>
            <option value="">全部</option>
            {['transcribe', 'grammar_review', 'polish'].map((v) => (
              <option key={v} value={v}>
                {label(v)}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy}>
          {busy ? '读取中…' : '查询'}
        </button>
        <button
          type="button"
          onClick={() => {
            setAccount('');
            setFeature('');
            setCategory('');
            setContext('');
            setStatus('');
            setFrom(date(6));
            setTo(date(0));
          }}
        >
          重置条件
        </button>
      </form>
      {error ? (
        <p className="notice error" role="alert">
          {error}
        </p>
      ) : null}
      {note && <p className="report-note">{note}</p>}
      <div className="rules-heading">
        <p className="report-total">
          当前结果：{usageShown.length} 项 · 消耗 {rows.reduce((n, r) => n + Number(r.quota_units), 0)} 单位；已可估算 ¥
          {rows.reduce((n, r) => n + Number(r.estimated_cny ?? 0), 0).toFixed(4)}，
          {rows.filter((r) => r.estimated_cny == null).length} 条费用待确认
        </p>
        <div>
          <button
            type="button"
            onClick={() => {
              setDetail(!detail);
              setPage(0);
            }}
          >
            {detail ? '按用户汇总' : '调用明细'}
          </button>{' '}
          <button type="button" onClick={() => setDescending(!descending)}>
            按{sortKey}
            {descending ? '降序' : '升序'} ↓↑
          </button>{' '}
          <button type="button" disabled={!usageShown.length} onClick={() => csv(usageShown)}>
            导出 CSV
          </button>
        </div>
      </div>
      <div className="rules-table-scroll">
        <table className="rules-table">
          <thead>
            <tr>
              {columns.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(page * 20, page * 20 + 20).map((r, i) => (
              <tr key={i}>
                {columns.map((k) => (
                  <td key={k}>
                    {typeof r[k] === 'number' && !Number.isInteger(r[k]) ? Number(r[k]).toFixed(4) : r[k] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!usageShown.length && !busy ? <p className="empty-state">所选范围暂无数据。</p> : null}
      </div>
      <div className="rules-actions">
        <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
          上一页
        </button>
        <span>
          {page + 1} / {Math.max(1, Math.ceil(usageShown.length / 20))}
        </span>
        <button type="button" disabled={(page + 1) * 20 >= usageShown.length} onClick={() => setPage(page + 1)}>
          下一页
        </button>
      </div>
    </section>
  );
}

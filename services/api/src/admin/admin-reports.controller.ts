import { BadRequestException, Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service';
import { CommerceService } from '../commerce/commerce.service';
import { RequireAdminAuthGuard } from './admin-auth.guard';
import { AdminRoleGuard, OpsRoles } from './admin-role.guard';
import { AdminAuditService } from './admin-audit.service';
import type { OpsAuthenticatedRequest } from './admin.types';

const querySchema = z.object({
  from: z.iso.datetime(), to: z.iso.datetime(),
  account: z.string().max(100).default(''), feature: z.string().max(80).default(''),
  category: z.string().max(80).default(''), context: z.string().max(100).default(''),
  status: z.string().max(40).default(''),
}).refine((v) => Date.parse(v.to) > Date.parse(v.from) && Date.parse(v.to) - Date.parse(v.from) <= 366 * 86400000);

export const CLICK_CHANNELS = ['ios', 'android', 'web', 'legacy'] as const;
export type ClickChannel = (typeof CLICK_CHANNELS)[number];
export type ClickEntryGroup = 'new' | 'legacy';

export const NEW_FEATURE_OPEN_CONTEXTS = [
  'tools',
  'discover',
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

const CLICK_CONTEXT_LABELS: Readonly<Record<string, string>> = {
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

const CLICK_EVENT_LABELS: Readonly<Record<string, string>> = {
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
};

const CLICK_CHANNEL_PREFIX = /^(ios|android|web)\/(.+)$/i;

export function parseStoredClickContext(rawContext: string): { channel: ClickChannel; context: string } {
  const match = CLICK_CHANNEL_PREFIX.exec(rawContext);
  if (match && match[1] && match[2] !== undefined) {
    return {
      channel: match[1].toLowerCase() as Exclude<ClickChannel, 'legacy'>,
      context: match[2],
    };
  }
  return { channel: 'legacy', context: rawContext };
}

export function classifyClickEntryGroup(event: string, storedContext: string): ClickEntryGroup {
  const { channel, context } = parseStoredClickContext(storedContext);
  return channel !== 'legacy' && event === 'feature_open' && NEW_FEATURE_OPEN_SET.has(context.toLowerCase())
    ? 'new' : 'legacy';
}

export function clickContextLabel(baseContext: string): string {
  return CLICK_CONTEXT_LABELS[baseContext] ?? (baseContext || '未指定');
}

export function clickEventLabel(event: string): string {
  return CLICK_EVENT_LABELS[event] ?? event;
}

export type ClickChannelCounts = Record<ClickChannel, number>;

export type ClickReportRow = {
  category: string;
  event: string;
  context: string;
  clicks: number;
  users: number;
  entryGroup: ClickEntryGroup;
  label: string;
  eventLabel: string;
  channels: ClickChannelCounts;
};

export type ClickReportSummary = {
  totalClicks: number;
  uniqueUsers: number;
  newEntryClicks: number;
  legacyEntryClicks: number;
  newEntryActiveCount: number;
  newEntryTotalCount: number;
  channels: ClickChannelCounts;
};

const clicksQuerySchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  account: z.string().max(100).default(''),
  feature: z.string().max(80).default(''),
  category: z.string().max(80).default(''),
  context: z.string().max(100).default(''),
  status: z.string().max(40).default(''),
  channel: z.enum(['', ...CLICK_CHANNELS]).default(''),
  entryGroup: z.enum(['', 'new', 'legacy']).default(''),
}).refine((v) => Date.parse(v.to) > Date.parse(v.from) && Date.parse(v.to) - Date.parse(v.from) <= 366 * 86400000);

function emptyChannelCounts(): ClickChannelCounts {
  return { ios: 0, android: 0, web: 0, legacy: 0 };
}

function toClickReportRow(raw: Record<string, unknown>): ClickReportRow {
  const event = String(raw.event ?? '');
  const context = String(raw.context ?? '');
  const rawEntryGroup = raw.entry_group === 'new' || raw.entry_group === 'legacy'
    ? raw.entry_group
    : classifyClickEntryGroup(event, context);
  const channels: ClickChannelCounts = {
    ios: Number(raw.ios_clicks ?? 0),
    android: Number(raw.android_clicks ?? 0),
    web: Number(raw.web_clicks ?? 0),
    legacy: Number(raw.legacy_clicks ?? 0),
  };
  return {
    category: String(raw.category ?? ''),
    event,
    context,
    clicks: Number(raw.clicks ?? 0),
    users: Number(raw.users ?? 0),
    entryGroup: rawEntryGroup,
    label: clickContextLabel(context),
    eventLabel: clickEventLabel(event),
    channels,
  };
}

@Controller('v1/admin/reports')
@UseGuards(RequireAdminAuthGuard, AdminRoleGuard)
@OpsRoles('admin')
export class AdminReportsController {
  constructor(private readonly database: DatabaseService, private readonly commerce: CommerceService, private readonly audit: AdminAuditService) {}
  private async record(request: OpsAuthenticatedRequest, action: string) {
    await this.audit.record({ requestId: request.id, actorStaffId: request.opsStaff!.id, actorRole: request.opsStaff!.role,
      action, targetType: 'report', reason: '管理员查看使用统计与权益' });
  }
  @Get('usage')
  async usage(@Query() query: unknown, @Req() request: OpsAuthenticatedRequest) {
    const parsed = querySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('invalid_report_filter');
    const q = parsed.data;
    await this.record(request, 'ops.usage.read');
    const rows = await this.database.db.execute(sql`
      select id, user_id as account_id, request_id, capability, status, model, quota_units,
        input_tokens, output_tokens, audio_duration_seconds, cost_microunits, attempt_count, created_at
      from ai_usage_logs where created_at >= ${q.from}::timestamptz and created_at < ${q.to}::timestamptz
        and (${q.account} = '' or user_id::text = ${q.account})
        and (${q.feature} = '' or capability = ${q.feature}) and (${q.status} = '' or status = ${q.status})
      order by created_at desc limit 10001`);
    return { requestId: request.id, data: { rows: rows.slice(0, 10000).map(row => ({...row, estimated_cny: row.cost_microunits == null ? null : Number(row.cost_microunits) / 1_000_000, cost_basis: row.cost_microunits == null ? '计费数据缺失' : '2026-09-13刊例价；输入按缓存未命中；未扣优惠'})), truncated: rows.length > 10000,
      note: '费用为用量估算；历史缺失计费数据标记待确认。未扣除服务商免费额度、套餐及折扣，不能代替账单。' } };
  }
  @Get('clicks')
  async clicks(@Query() query: unknown, @Req() request: OpsAuthenticatedRequest) {
    const parsed = clicksQuerySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('invalid_report_filter');
    const q = parsed.data;
    await this.record(request, 'ops.clicks.read');

    const parsedContext = q.context ? parseStoredClickContext(q.context) : null;
    const contextFilter = parsedContext ? parsedContext.context : '';
    const explicitContextChannel = parsedContext && parsedContext.channel !== 'legacy' ? parsedContext.channel : '';
    const conflictingChannel = Boolean(q.channel && explicitContextChannel && q.channel !== explicitContextChannel);
    const channelFilter = q.channel || explicitContextChannel;

    const rawRows: Array<Record<string, unknown>> = [];
    let uniqueUsers = 0;

    if (!conflictingChannel) {
      // Old clients used the same slugs (radio, hotspot, resources, vocab) without
      // a channel prefix. Group on both source and slug before counting users.
      // GROUPING SETS keeps the per-entry and overall distinct counts on one snapshot.
      const entries = sql.join(NEW_FEATURE_OPEN_CONTEXTS.map(value => sql`${value}`), sql`, `);
      const result = await this.database.db.execute(sql`
        with normalized as (
          select category, event, account_id,
            case
              when lower(context) like 'ios/%' then 'ios'
              when lower(context) like 'android/%' then 'android'
              when lower(context) like 'web/%' then 'web'
              else 'legacy'
            end as channel,
            case
              when lower(context) like 'ios/%' then substr(context, 5)
              when lower(context) like 'android/%' then substr(context, 9)
              when lower(context) like 'web/%' then substr(context, 5)
              else context
            end as slug
          from product_click_events
          where created_at >= ${q.from}::timestamptz and created_at < ${q.to}::timestamptz
            and (${q.feature} = '' or event = ${q.feature})
            and (${q.category} = '' or category = ${q.category})
        ),
        classified as (
          select category, event, account_id, channel,
            case when event = 'feature_open' then lower(slug) else slug end as base_context,
            case when channel <> 'legacy' and event = 'feature_open' and lower(slug) in (${entries})
              then 'new' else 'legacy' end as entry_group
          from normalized
        )
        select category, event, base_context as context, entry_group,
          grouping(event) as is_total,
          count(*)::int as clicks,
          count(distinct account_id)::int as users,
          count(*) filter (where channel = 'ios')::int as ios_clicks,
          count(*) filter (where channel = 'android')::int as android_clicks,
          count(*) filter (where channel = 'web')::int as web_clicks,
          count(*) filter (where channel = 'legacy')::int as legacy_clicks
        from classified
        where (${contextFilter} = '' or lower(base_context) = lower(${contextFilter}))
          and (${channelFilter} = '' or channel = ${channelFilter})
          and (${q.entryGroup} = '' or entry_group = ${q.entryGroup})
        group by grouping sets ((category, event, base_context, entry_group), ())
        order by clicks desc, event asc, base_context asc, entry_group asc`);
      for (const row of result) {
        if (Number(row.is_total) === 1) uniqueUsers = Number(row.users);
        else rawRows.push(row);
      }
    }

    const rows = rawRows.map((row) => toClickReportRow(row));
    const channels = emptyChannelCounts();
    let totalClicks = 0;
    let newEntryClicks = 0;
    let legacyEntryClicks = 0;

    const newRowMap = new Map<string, ClickReportRow>();
    for (const row of rows) {
      totalClicks += row.clicks;
      if (row.entryGroup === 'new') {
        newEntryClicks += row.clicks;
        if (row.event === 'feature_open') {
          const normalizedKey = row.context.toLowerCase();
          const existing = newRowMap.get(normalizedKey);
          if (existing) {
            existing.clicks += row.clicks;
            existing.users += row.users;
            existing.channels.ios += row.channels.ios;
            existing.channels.android += row.channels.android;
            existing.channels.web += row.channels.web;
            existing.channels.legacy += row.channels.legacy;
          } else {
            newRowMap.set(normalizedKey, {
              ...row,
              context: normalizedKey,
              channels: { ...row.channels },
            });
          }
        }
      } else {
        legacyEntryClicks += row.clicks;
      }
      channels.ios += row.channels.ios;
      channels.android += row.channels.android;
      channels.web += row.channels.web;
      channels.legacy += row.channels.legacy;
    }

    const newEntries: ClickReportRow[] = NEW_FEATURE_OPEN_CONTEXTS.map((ctx) => {
      const matched = newRowMap.get(ctx);
      if (matched) return matched;
      return {
        category: '附加功能',
        event: 'feature_open',
        context: ctx,
        clicks: 0,
        users: 0,
        entryGroup: 'new',
        label: clickContextLabel(ctx),
        eventLabel: clickEventLabel('feature_open'),
        channels: emptyChannelCounts(),
      };
    });

    const summary: ClickReportSummary = {
      totalClicks,
      uniqueUsers,
      newEntryClicks,
      legacyEntryClicks,
      newEntryActiveCount: newEntries.filter((entry) => entry.clicks > 0).length,
      newEntryTotalCount: NEW_FEATURE_OPEN_CONTEXTS.length,
      channels,
    };

    return {
      requestId: request.id,
      data: {
        rows,
        summary,
        newEntries,
        note: '新入口仅统计带 iOS、Android 或 Web 标识的发现与工具入口点击。未分端的同名记录计入历史，人数按账号去重。',
      },
    };
  }
  @Get('accounts/:id')
  async account(@Param('id') id: string, @Query('environment') environment: string, @Req() request: OpsAuthenticatedRequest) {
    if (!z.uuid().safeParse(id).success || !['production', 'sandbox'].includes(environment)) throw new BadRequestException('invalid_account');
    await this.record(request, 'ops.allowance.read');
    const {allowance, membership} = await this.commerce.adminBalance(id.toLowerCase(), environment as 'production' | 'sandbox');
    const history = await this.database.db.execute(sql`select applied_at, membership_days, ai_points, reason
      from ops_entitlement_adjustments where account_id = ${id}::uuid and environment = ${environment}
      order by applied_at desc limit 100`);
    return { requestId: request.id, data: { allowance: allowance.summary, available: allowance.available,
      total: allowance.total, history, membership } };
  }
}

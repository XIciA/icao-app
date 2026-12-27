import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import {
  FEATURE_OPEN_CONTEXT_ALLOWLIST,
  LEGACY_FEATURE_OPEN_CONTEXTS,
  NEW_FEATURE_OPEN_CONTEXTS,
  normalizeClickEventContext,
  ProductClicksController,
} from '../src/product-clicks.controller';
import {
  AdminReportsController,
  classifyClickEntryGroup,
  clickContextLabel,
  parseStoredClickContext,
} from '../src/admin/admin-reports.controller';
import type { AuthenticatedRequest } from '../src/auth/auth.types';
import type { DatabaseService } from '../src/database/database.service';
import type { CommerceService } from '../src/commerce/commerce.service';
import type { AdminAuditService } from '../src/admin/admin-audit.service';
import type { OpsAuthenticatedRequest } from '../src/admin/admin.types';

const VALID_UUID = '00000000-0000-4000-8000-000000000001';

function createInsertMock() {
  const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn().mockReturnValue({ onConflictDoNothing });
  const insert = vi.fn().mockReturnValue({ values });
  const database = { db: { insert } } as unknown as DatabaseService;
  return { database, insert, values, onConflictDoNothing };
}

describe('ProductClicksController', () => {
  it('accepts all 12 new feature_open contexts (unprefixed and channel-prefixed) and stores expected category', async () => {
    expect(NEW_FEATURE_OPEN_CONTEXTS).toEqual([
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
    ]);

    const { database, values, onConflictDoNothing } = createInsertMock();
    const controller = new ProductClicksController(database);
    const request = { id: 'req-1', user: { id: 'acct-1' } } as AuthenticatedRequest;

    const batch = NEW_FEATURE_OPEN_CONTEXTS.flatMap((ctx, index) => [
      {
        id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        event: 'feature_open' as const,
        context: ctx,
      },
      {
        id: `00000000-0000-4000-8000-${String(index + 101).padStart(12, '0')}`,
        event: 'feature_open' as const,
        context: `${index % 3 === 0 ? 'ios' : index % 3 === 1 ? 'android' : 'Web'}/${ctx.toUpperCase()}`,
      },
    ]);

    const response = await controller.capture(batch, request);
    expect(response).toEqual({ requestId: 'req-1', data: { received: 24 } });
    expect(onConflictDoNothing).toHaveBeenCalledOnce();

    const inserted = values.mock.calls[0]![0] as Array<{
      event: string;
      context: string;
      accountId: string;
      category: string;
    }>;
    expect(inserted).toHaveLength(24);
    expect(inserted.every((row) => row.category === '附加功能' && row.accountId === 'acct-1')).toBe(true);
    expect(inserted[0]!.context).toBe('tools');
    expect(inserted[1]!.context).toBe('ios/tools');
    expect(inserted[5]!.context).toBe('web/global-search');
  });

  it('preserves all legacy events and legacy contexts with unchanged categories', async () => {
    const { database, values } = createInsertMock();
    const controller = new ProductClicksController(database);
    const request = { id: 'req-legacy', user: { id: 'acct-legacy' } } as AuthenticatedRequest;

    const payload = [
      { id: '00000000-0000-4000-8000-000000000010', event: 'bank_open', context: 'listening' },
      { id: '00000000-0000-4000-8000-000000000011', event: 'feature_open', context: 'voice-study' },
      { id: '00000000-0000-4000-8000-000000000012', event: 'feature_open', context: 'mock-exam' },
      { id: '00000000-0000-4000-8000-000000000013', event: 'audio_play', context: '' },
      { id: '00000000-0000-4000-8000-000000000014', event: 'record', context: 'study' },
      { id: '00000000-0000-4000-8000-000000000015', event: 'transcription', context: 'ios/opi' },
      { id: '00000000-0000-4000-8000-000000000016', event: 'analysis', context: 'radiotelephony' },
      { id: '00000000-0000-4000-8000-000000000017', event: 'membership_open', context: 'profile' },
      { id: '00000000-0000-4000-8000-000000000018', event: 'purchase', context: 'membership_31d_v1' },
    ];

    const res = await controller.capture(payload, request);
    expect(res.data.received).toBe(payload.length);

    const inserted = values.mock.calls[0]![0] as Array<{ event: string; context: string; category: string }>;
    expect(inserted.map((row) => [row.event, row.category, row.context])).toEqual([
      ['bank_open', '题库入口', 'listening'],
      ['feature_open', '附加功能', 'voice-study'],
      ['feature_open', '附加功能', 'mock-exam'],
      ['audio_play', '学习工具', ''],
      ['record', '学习工具', 'study'],
      ['transcription', 'AI功能', 'ios/opi'],
      ['analysis', 'AI功能', 'radiotelephony'],
      ['membership_open', '会员', 'profile'],
      ['purchase', '会员', 'membership_31d_v1'],
    ]);

    for (const ctx of LEGACY_FEATURE_OPEN_CONTEXTS) {
      expect(FEATURE_OPEN_CONTEXT_ALLOWLIST.has(ctx)).toBe(true);
      expect(normalizeClickEventContext('feature_open', ctx)).toBe(ctx);
    }
  });

  it('rejects raw user text, unknown feature_open contexts, PII, and malformed payloads', async () => {
    const { database, insert } = createInsertMock();
    const controller = new ProductClicksController(database);
    const request = { id: 'req-bad', user: { id: 'acct-1' } } as AuthenticatedRequest;

    const invalidContexts: Array<[string, string]> = [
      ['feature_open', ''],
      ['feature_open', 'unknown-slug'],
      ['feature_open', 'mayday engine failure'],
      ['feature_open', 'global-search?q=mayday'],
      ['feature_open', 'foo/tools'],
      ['feature_open', 'web/unknown-slug'],
      ['feature_open', 'web/ios/tools'],
      ['feature_open', '用户搜索关键词'],
      ['feature_open', 'pilot@example.com'],
      ['feature_open', '13800138000'],
      ['bank_open', 'free text search'],
      ['bank_open', '13800138000'],
      ['audio_play', 'ios/'],
      ['dictionary', '../secret'],
    ];

    for (const [event, context] of invalidContexts) {
      await expect(
        controller.capture([{ id: VALID_UUID, event, context }], request),
      ).rejects.toThrow(BadRequestException);
    }

    // Strict schema rejects extra unknown fields and invalid batch lengths.
    await expect(
      controller.capture([{ id: VALID_UUID, event: 'feature_open', context: 'tools', queryText: 'mayday' }], request),
    ).rejects.toThrow(BadRequestException);
    await expect(controller.capture([], request)).rejects.toThrow(BadRequestException);
    expect(insert).not.toHaveBeenCalled();
  });
});

describe('AdminReportsController.clicks', () => {
  it('keeps admin guards and roles intact', () => {
    expect(Reflect.getMetadata('ops_roles', AdminReportsController)).toEqual(['admin']);
    expect(
      Reflect.getMetadata('__guards__', AdminReportsController).map((guard: { name: string }) => guard.name),
    ).toEqual(['RequireAdminAuthGuard', 'AdminRoleGuard']);
  });

  it('preserves legacy history, classifies new vs legacy entries, aggregates channels, and exposes zero-click new contexts', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([
        {
          category: '题库入口',
          event: 'bank_open',
          context: 'listening',
          entry_group: 'legacy',
          clicks: 42,
          users: 18,
          ios_clicks: 10,
          android_clicks: 2,
          web_clicks: 5,
          legacy_clicks: 25,
        },
        {
          category: '附加功能',
          event: 'feature_open',
          context: 'atc-listen',
          entry_group: 'new',
          clicks: 19,
          users: 9,
          ios_clicks: 7,
          android_clicks: 0,
          web_clicks: 12,
          legacy_clicks: 0,
        },
        {
          category: '附加功能',
          event: 'feature_open',
          context: 'hotspot',
          entry_group: 'new',
          clicks: 10,
          users: 7,
          ios_clicks: 6,
          android_clicks: 0,
          web_clicks: 4,
          legacy_clicks: 0,
        },
        {
          category: '附加功能',
          event: 'feature_open',
          context: 'hotspot',
          entry_group: 'legacy',
          clicks: 20,
          users: 9,
          ios_clicks: 0,
          android_clicks: 0,
          web_clicks: 0,
          legacy_clicks: 20,
        },
        {
          category: '附加功能',
          event: 'feature_open',
          context: 'voice-study',
          entry_group: 'legacy',
          clicks: 11,
          users: 6,
          ios_clicks: 3,
          android_clicks: 0,
          web_clicks: 0,
          legacy_clicks: 8,
        },
        { is_total: 1, users: 27, clicks: 102 },
      ]);
    const record = vi.fn().mockResolvedValue(undefined);

    const controller = new AdminReportsController(
      { db: { execute } } as unknown as DatabaseService,
      {} as CommerceService,
      { record } as unknown as AdminAuditService,
    );

    const response = await controller.clicks(
      { from: '2026-12-20T00:00:00.000Z', to: '2026-12-27T00:00:00.000Z' },
      { id: 'ops-req-1', opsStaff: { id: 'staff-1', role: 'admin' } } as OpsAuthenticatedRequest,
    );

    expect(record).toHaveBeenCalledOnce();
    expect(response.requestId).toBe('ops-req-1');
    expect(response.data.note).toContain('未分端的同名记录计入历史');

    // Backward-compatible row shape + enriched fields
    expect(response.data.rows).toHaveLength(5);
    expect(response.data.newEntries.find(entry => entry.context === 'hotspot')).toMatchObject({
      clicks: 10, users: 7, channels: { ios: 6, android: 0, web: 4, legacy: 0 },
    });
    expect(response.data.rows[0]).toEqual({
      category: '题库入口',
      event: 'bank_open',
      context: 'listening',
      clicks: 42,
      users: 18,
      entryGroup: 'legacy',
      label: '听力',
      eventLabel: '打开题库',
      channels: { ios: 10, android: 2, web: 5, legacy: 25 },
    });
    expect(response.data.rows[1]).toEqual({
      category: '附加功能',
      event: 'feature_open',
      context: 'atc-listen',
      clicks: 19,
      users: 9,
      entryGroup: 'new',
      label: '陆空通话精听',
      eventLabel: '打开功能',
      channels: { ios: 7, android: 0, web: 12, legacy: 0 },
    });

    // Summary aggregates channels and new vs legacy accurately
    expect(response.data.summary).toEqual({
      totalClicks: 102,
      uniqueUsers: 27,
      newEntryClicks: 29,
      legacyEntryClicks: 73,
      newEntryActiveCount: 2,
      newEntryTotalCount: 12,
      channels: { ios: 26, android: 2, web: 21, legacy: 53 },
    });

    // All 12 new entries exist gracefully, including 0-click ones before traffic arrives
    expect(response.data.newEntries).toHaveLength(12);
    expect(response.data.newEntries.find((entry) => entry.context === 'atc-listen')?.clicks).toBe(19);
    expect(response.data.newEntries.find((entry) => entry.context === 'close-reading')).toEqual({
      category: '附加功能',
      event: 'feature_open',
      context: 'close-reading',
      clicks: 0,
      users: 0,
      entryGroup: 'new',
      label: '航空英语精读',
      eventLabel: '打开功能',
      channels: { ios: 0, android: 0, web: 0, legacy: 0 },
    });

    // Verify parameterized SQL extracts channels cleanly without DB schema changes
    const queries = execute.mock.calls.map((call) => new PgDialect().sqlToQuery(call[0]));
    expect(queries[0]!.sql).toContain("when lower(context) like 'ios/%' then 'ios'");
    expect(queries[0]!.sql).toContain('substr(context, 9)');
    expect(queries).toHaveLength(1);
    expect(queries[0]!.sql).toContain("channel <> 'legacy' and event = 'feature_open'");
    expect(queries[0]!.sql).toContain('group by grouping sets ((category, event, base_context, entry_group), ())');
    expect(queries[0]!.sql).toContain('count(distinct account_id)::int as users');
    expect(queries[0]!.params).toEqual(expect.arrayContaining([...NEW_FEATURE_OPEN_CONTEXTS]));
  });

  it('rejects invalid date filters and handles channel-prefixed context queries safely', async () => {
    const execute = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ unique_users: 0 }]);
    const record = vi.fn().mockResolvedValue(undefined);
    const controller = new AdminReportsController(
      { db: { execute } } as unknown as DatabaseService,
      {} as CommerceService,
      { record } as unknown as AdminAuditService,
    );
    const req = { id: 'ops-req-2', opsStaff: { id: 'staff-1', role: 'admin' } } as OpsAuthenticatedRequest;

    await expect(
      controller.clicks({ from: '2026-12-27T00:00:00.000Z', to: '2026-12-20T00:00:00.000Z' }, req),
    ).rejects.toThrow(BadRequestException);

    // Conflicting explicit channel vs prefixed context returns empty cleanly without hitting DB
    const conflictRes = await controller.clicks(
      { from: '2026-12-20T00:00:00.000Z', to: '2026-12-27T00:00:00.000Z', context: 'ios/tools', channel: 'web' },
      req,
    );
    expect(conflictRes.data.rows).toEqual([]);
    expect(conflictRes.data.summary.totalClicks).toBe(0);
    expect(conflictRes.data.newEntries).toHaveLength(12);
    expect(execute).not.toHaveBeenCalled();

    // Pure classification & label helpers
    expect(parseStoredClickContext('web/scenes900')).toEqual({ channel: 'web', context: 'scenes900' });
    expect(parseStoredClickContext('hotspot')).toEqual({ channel: 'legacy', context: 'hotspot' });
    expect(classifyClickEntryGroup('feature_open', 'ios/christmas')).toBe('new');
    for (const context of ['hotspot', 'vocab', 'resources', 'radio']) {
      expect(classifyClickEntryGroup('feature_open', context)).toBe('legacy');
      expect(classifyClickEntryGroup('feature_open', 'web/' + context)).toBe('new');
    }
    expect(classifyClickEntryGroup('bank_open', 'listening')).toBe('legacy');
    expect(clickContextLabel('close-reading')).toBe('航空英语精读');
    expect(clickContextLabel('voice-study')).toBe('AI 口语对练');
  });
});

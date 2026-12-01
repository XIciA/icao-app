import { BadRequestException, Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import type { OperationsChannel, OperationsData, OperationsOrder } from '@icao/contracts';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { DatabaseService } from '../database/database.service';
import { RequireAdminAuthGuard } from './admin-auth.guard';
import { AdminRoleGuard, OpsRoles } from './admin-role.guard';
import { AdminAuditService } from './admin-audit.service';
import type { OpsAuthenticatedRequest } from './admin.types';
import { beijingDay, dayStart, nextDay, summarizeOrders, voucherPayment } from './operations-data';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
});
export const operationsFilter = z.object({ from: date, to: date }).strict().refine(q =>
  q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) < 366 * 86400000 && q.to <= beijingDay(new Date()));

@Controller('v1/admin/operations')
@UseGuards(RequireAdminAuthGuard, AdminRoleGuard)
@OpsRoles('admin')
export class AdminOperationsController {
  constructor(private readonly database: DatabaseService, private readonly audit: AdminAuditService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async report(@Query() query: unknown, @Req() request: OpsAuthenticatedRequest) {
    const parsed = operationsFilter.safeParse(query);
    if (!parsed.success) throw new BadRequestException('invalid_operations_filter');
    const { from, to } = parsed.data;
    const now = new Date();
    const today = beijingDay(now);
    await this.audit.record({ requestId: request.id, actorStaffId: request.opsStaff!.id, actorRole: request.opsStaff!.role,
      action: 'ops.operations_data.read', targetType: 'report', reason: '管理员查看运营数据', metadata: { from, to } });
    const data = await this.database.db.transaction(async tx => {
      const users = await tx.execute(sql`select count(*)::int as total,
        count(*) filter(where status='active')::int as active,
        count(*) filter(where created_at >= ${dayStart(today)}::timestamptz)::int as today_new from accounts`);
      const registrations = await tx.execute(sql`select to_char(created_at at time zone 'Asia/Shanghai','YYYY-MM-DD') as day,
        count(*)::int as count from accounts where created_at >= ${dayStart(from)}::timestamptz
        and created_at < ${dayStart(nextDay(to))}::timestamptz group by 1`);
      // Existing explicit interaction events only: no login, token refresh, polling or staff actions.
      const coverage = await tx.execute(sql`select min(created_at) as first from product_click_events`);
      const activity = await tx.execute(sql`select to_char(created_at at time zone 'Asia/Shanghai','YYYY-MM-DD') as day,
        count(distinct account_id)::int as count from product_click_events
        where (created_at >= ${dayStart(from)}::timestamptz and created_at < ${dayStart(nextDay(to))}::timestamptz)
          or (created_at >= ${dayStart(today)}::timestamptz and created_at <= ${now.toISOString()}::timestamptz)
        group by 1`);
      const online = await tx.execute(sql`select o.id,o.account_id,o.external_order_id,o.channel,o.product_key,o.duration_days,o.status,o.purchased_at,
        a.price_milliunits,a.currency,w.amount_fen,w.trade_type,w.state as wechat_state,
        d.payload->>'displayName' as display_name
        from commerce_orders o
        left join apple_transactions a on a.order_id=o.id and a.environment=o.environment and a.account_id=o.account_id
        left join wechat_payment_attempts w on w.transaction_id=o.external_order_id and w.account_id=o.account_id and o.channel='wechat_pay'
        left join user_documents d on d.user_id=o.account_id and d.document_key='account_profile'
        where o.environment='production' and (
          (o.purchased_at >= ${dayStart(from)}::timestamptz and o.purchased_at < ${dayStart(nextDay(to))}::timestamptz)
          or (o.purchased_at >= ${dayStart(today)}::timestamptz and o.purchased_at <= ${now.toISOString()}::timestamptz))
        order by o.purchased_at desc,o.id limit 10001`);
      const vouchers = await tx.execute(sql`select x.id,x.account_id,x.membership_days,x.reason,x.applied_at,
        d.payload->>'displayName' as display_name from ops_entitlement_adjustments x
        left join user_documents d on d.user_id=x.account_id and d.document_key='account_profile'
        where x.environment='production' and x.membership_days>0 and x.reason ~ '(券|优惠)'
        and ((x.applied_at >= ${dayStart(from)}::timestamptz and x.applied_at < ${dayStart(nextDay(to))}::timestamptz)
          or (x.applied_at >= ${dayStart(today)}::timestamptz and x.applied_at <= ${now.toISOString()}::timestamptz))
        order by x.applied_at desc,x.id limit 10001`);
      if (online.length > 10000 || vouchers.length > 10000) throw new BadRequestException('operations_range_too_large');
      const orders: OperationsOrder[] = [];
      const seen = new Set<string>();
      for (const row of online) {
        if (seen.has(String(row.id))) continue;
        seen.add(String(row.id));
        const apple = row.channel === 'apple_app_store';
        const amount = apple ? row.price_milliunits == null ? null : Number(row.price_milliunits)
          : row.amount_fen == null ? null : Number(row.amount_fen) * 10;
        const currency = apple ? row.currency == null ? null : String(row.currency) : amount === null ? null : 'CNY';
        const channel: OperationsChannel = apple ? 'apple' : row.channel === 'wechat_pay'
          ? row.trade_type === 'APP' ? 'android' : row.trade_type === 'NATIVE' ? 'wechat_web' : 'other' : 'other';
        orders.push({ id: String(row.id), accountId: String(row.account_id), displayName: row.display_name == null ? null : String(row.display_name),
          reference: String(row.external_order_id), channel, product: `会员 ${row.duration_days} 天`, status: String(row.status),
          paidAt: new Date(row.purchased_at as string).toISOString(), amount, currency,
          refundedAmount: row.status === 'refunded' ? amount : 0, reason: null, review: false,
          basis: apple ? 'Apple 已验证交易' : '支付渠道已确认交易' });
      }
      for (const row of vouchers) {
        const payment = voucherPayment(String(row.reason));
        if (payment.amount === 0 && !payment.review) continue;
        orders.push({ id: String(row.id), accountId: String(row.account_id), displayName: row.display_name == null ? null : String(row.display_name),
          reference: String(row.id), channel: 'voucher', product: `会员 ${row.membership_days} 天`,
          paidAt: new Date(row.applied_at as string).toISOString(), status: payment.review ? 'review' : 'recorded',
          amount: payment.amount, currency: 'CNY', refundedAmount: null, reason: String(row.reason), review: payment.review,
          basis: '操作备注实付金额；按开通时间归属，非微信账单对账' });
      }
      const rangeOrders = orders.filter(row => beijingDay(row.paidAt) >= from && beijingDay(row.paidAt) <= to)
        .sort((a,b) => b.paidAt.localeCompare(a.paidAt) || a.id.localeCompare(b.id));
      const activitySince = coverage[0]?.first ? beijingDay(coverage[0].first as string) : null;
      const active = new Map(activity.map(row => [String(row.day), Number(row.count)]));
      const registered = new Map(registrations.map(row => [String(row.day), Number(row.count)]));
      // First capture day is partial; never turn unavailable historic coverage into zero.
      const dailyActive = (day: string) => !activitySince || day <= activitySince ? null : active.get(day) ?? 0;
      const daily: OperationsData['daily'] = [];
      for (let day = from; day <= to; day = nextDay(day)) daily.push({ date: day, newUsers: registered.get(day) ?? 0,
        activeUsers: dailyActive(day), payment: summarizeOrders(rangeOrders.filter(row => beijingDay(row.paidAt) === day)) });
      return { updatedAt: now.toISOString(), from, to,
        users: { total: Number(users[0]!.total), activeAccounts: Number(users[0]!.active), todayNew: Number(users[0]!.today_new), todayActive: dailyActive(today) },
        activitySince, today: summarizeOrders(orders.filter(row => beijingDay(row.paidAt) === today)),
        summary: summarizeOrders(rangeOrders), channels: (['apple','android','wechat_web','voucher','other'] as OperationsChannel[])
          .map(channel => ({ channel, summary: summarizeOrders(rangeOrders.filter(row => row.channel === channel)) })),
        daily, orders: rangeOrders } satisfies OperationsData;
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
    return { requestId: request.id, data };
  }
}

import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import type { OperationsOrder } from '@icao/contracts';
import { beijingDay, nextDay, summarizeOrders, voucherPayment } from '../src/admin/operations-data';
import { AdminOperationsController, operationsFilter } from '../src/admin/admin-operations.controller';
import type { DatabaseService } from '../src/database/database.service';
import type { AdminAuditService } from '../src/admin/admin-audit.service';
import type { OpsAuthenticatedRequest } from '../src/admin/admin.types';
import { PgDialect } from 'drizzle-orm/pg-core';

const order = (overrides: Partial<OperationsOrder> = {}): OperationsOrder => ({ id:'a',accountId:'u',displayName:null,reference:'a',channel:'apple',product:'month',paidAt:'2026-11-01T00:00:00Z',status:'verified',amount:18000,currency:'CNY',refundedAmount:0,reason:null,basis:'verified',review:false,...overrides });
describe('operations cash accounting', () => {
  it.each([
    ['第一次使用 50 元代金券，抵扣 50 元，已支付 18 元，开通 31 天会员。',18000,false],
    ['第二次使用50 元代金券，剩余 22 元，已支付 6 元，开通 7 天会员。',6000,false],
    ['剩余22元，已支付46元',46000,false],
    ['已支付18元，收费18元',18000,false],
    ['实收：18.50元',18500,false],
    ['抵扣 28 元，开通 7 天会员，代金券余额 22 元。',0,false],
    ['使用50元代金券免费开7天',0,false],
    ['首次用券开三个月-50=118',null,true],
    ['首次用券开通三个月，118元',null,true],
    ['优惠券开通31天',null,true],
    ['优惠券已支付18元，实收6元',null,true],
    ['优惠券未支付18元',null,true],
    ['优惠券已支付18元，已退款',null,true],
  ])('parses %s conservatively', (text,amount,review) => expect(voucherPayment(text)).toEqual({amount,review}));
  it('separates currencies, deduplicates payers, retains historical paid orders and does not invent missing amounts',()=>{
    const value=summarizeOrders([order(),order({id:'b',status:'refunded',refundedAmount:18000}),order({id:'c',accountId:'v',currency:'USD',amount:2990}),order({id:'d',accountId:'x',amount:null}),order({id:'e',accountId:'z',amount:null,review:true,channel:'voucher'}),order({id:'f',amount:0})]);
    expect(value).toEqual({orders:4,payers:3,pending:2,amounts:[{currency:'CNY',paid:36000,refunded:18000},{currency:'USD',paid:2990,refunded:0}]});
  });
  it('uses Beijing midnight and rejects invalid dates/ranges',()=>{
    expect(beijingDay('2026-11-30T16:00:00Z')).toBe('2026-12-01');
    expect(beijingDay('2026-11-30T15:59:59Z')).toBe('2026-11-30');
    expect(nextDay('2024-02-28')).toBe('2024-02-29');
    expect(operationsFilter.safeParse({from:'2026-02-30',to:'2026-03-01'}).success).toBe(false);
    expect(operationsFilter.safeParse({from:'2020-01-01',to:'2026-01-01'}).success).toBe(false);
    expect(operationsFilter.safeParse({from:'2026-01-02',to:'2026-01-01'}).success).toBe(false);
  });
  it('exposes only an authenticated administrator endpoint',()=>{
    expect(Reflect.getMetadata('ops_roles',AdminOperationsController)).toEqual(['admin']);
    expect(Reflect.getMetadata('__guards__',AdminOperationsController).map((guard: {name:string})=>guard.name)).toEqual(['RequireAdminAuthGuard','AdminRoleGuard']);
  });
  it('separates APP and QR payments and reads a consistent snapshot with explicit production filters',async()=>{
    const execute=vi.fn()
      .mockResolvedValueOnce([{total:10,active:8,today_new:2}])
      .mockResolvedValueOnce([{day:'2026-11-01',count:3}])
      .mockResolvedValueOnce([{first:'2026-10-01T00:00:00Z'}])
      .mockResolvedValueOnce([{day:'2026-11-01',count:4}])
      .mockResolvedValueOnce([
        {id:'a',account_id:'u',external_order_id:'wx1',channel:'wechat_pay',product_key:'month',duration_days:31,status:'verified',purchased_at:'2026-11-01T00:00:00Z',amount_fen:6800,trade_type:'APP'},
        {id:'b',account_id:'u',external_order_id:'wx2',channel:'wechat_pay',product_key:'month',duration_days:31,status:'refunded',purchased_at:'2026-11-01T00:00:00Z',amount_fen:6800,trade_type:'NATIVE'},
      ])
      .mockResolvedValueOnce([{id:'c',account_id:'v',membership_days:31,reason:'代金券已支付18元',applied_at:'2026-11-01T00:00:00Z'},
        {id:'d',account_id:'x',membership_days:7,reason:'代金券免费开通',applied_at:'2026-11-01T00:00:00Z'},
        {id:'e',account_id:'y',membership_days:93,reason:'首次用券，118元',applied_at:'2026-11-01T00:00:00Z'}]);
    const transaction=vi.fn(async (work, options: unknown)=>{ expect(options).toEqual({isolationLevel:'repeatable read',accessMode:'read only'}); return work({execute}); });const record=vi.fn();
    const controller=new AdminOperationsController({db:{transaction}} as unknown as DatabaseService,{record} as unknown as AdminAuditService);
    const {data}=await controller.report({from:'2026-11-01',to:'2026-11-02'},{id:'test',opsStaff:{id:'staff',role:'admin'}} as OpsAuthenticatedRequest);
    expect(data.summary).toEqual({orders:3,payers:2,pending:1,amounts:[{currency:'CNY',paid:154000,refunded:68000}]});
    expect(data.channels.find(c=>c.channel==='android')!.summary.orders).toBe(1);
    expect(data.channels.find(c=>c.channel==='wechat_web')!.summary.orders).toBe(1);
    expect(data.daily[0]).toMatchObject({date:'2026-11-01',newUsers:3,activeUsers:4});
    expect(data.daily[1]).toMatchObject({newUsers:0,activeUsers:0});
    expect(transaction.mock.calls[0]![1]).toEqual({isolationLevel:'repeatable read',accessMode:'read only'});
    const queries=execute.mock.calls.map(call=>new PgDialect().sqlToQuery(call[0]));
    expect(queries[4]!.sql).toContain("o.environment='production'");
    expect(queries[5]!.sql).toContain("x.environment='production'");
    expect(record).toHaveBeenCalledOnce();
  });
});

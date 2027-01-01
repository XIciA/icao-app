import { HttpException } from '@nestjs/common';
import type postgres from 'postgres';
import { z } from 'zod';

import { end, campaigns, type Campaign } from './campaigns';
export const dayCN = (now: number) => new Date(now + 28800000).toISOString().slice(0, 10);
export const version = z.number().int().nonnegative();
export const timing = z.iso.date().optional();
const stale = (): never => {
  throw new HttpException('stale', 409);
};
export const userChange = z
  .object({
    ticket: z.string().max(48),
    revision: version,
    action: z.enum(['redeem', 'schedule', 'cancel']),
    date: timing,
  })
  .strict();
export const staffChange = z
  .object({
    revision: version,
    intent: z.literal('membership'),
    action: z.enum([
      'redeem',
      'schedule',
      'cancel',
      'adjust',
      'void',
      'restore',
      'retry',
      'review',
      'resolve',
    ]),
    date: timing,
    days: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional(),
    last4: z.string().regex(/^\d{4}$/),
    reason: z.string().trim().min(2).max(150),
    code: z.string().regex(/^RY5(-[0-9A-F]{4}){4}$/),
  })
  .strict();
type Command = z.infer<typeof userChange> | z.infer<typeof staffChange>;
type Principal = { account: string; principal: string } | { staff: string };
export function activation(db: postgres.Sql, clock: () => number) {
  // The coupon is the persistent work item. A failed or interrupted commit never
  // consumes the credit. Claims, edits and the worker serialize on the same row.
  async function deliver(account: string, campaign: Campaign = 'christmas') {
    return db.begin(async (tx) => {
      await tx`set local lock_timeout='3s'`;
      await tx`set local statement_timeout='8s'`;
      const [row] =
        await tx`select * from gift.coupons where account=${account} and campaign=${campaign} and due_at<=now()
        and coalesce(retry_at,due_at)<=now() and voided_at is null for update`;
      if (!row) return;
      try {
        await tx.savepoint(async (conn) => {
          await conn`select gift.fulfil(${account},${campaign})`;
        });
      } catch (error) {
        const problem = (error as { code?: string }).code === 'P4404' ? 'account' : 'service';
        await tx`update gift.coupons set attempts=least(100,attempts+1),problem=${problem},
          retry_at=now()+interval '30 seconds' * power(2,least(attempts,7)),revision=revision+1 where account=${account} and campaign=${campaign}`;
        if (row.problem !== problem)
          await tx`insert into gift.history(campaign,account,actor,action,reason,days,revision,due_at)
          values(${campaign},${account},'system','failed',${problem === 'account' ? '账号暂不可用，保留权益' : '权益服务暂不可用，将重试'},${row.days},${row.revision + 1},${row.due_at})`;
        console.error('gift_grant_deferred', problem, (error as { code?: string }).code);
      }
    });
  }

  let working = false;
  async function tick() {
    if (working) return;
    working = true;
    try {
      const due =
        await db`select account,campaign from gift.coupons where due_at<=now() and coalesce(retry_at,due_at)<=now()
        and voided_at is null order by due_at limit 40`;
      for (const row of due) {
        try {
          await deliver(row.account, row.campaign);
        } catch {
          console.error('gift_delivery_retry');
        }
      }
    } catch {
      console.error('gift_queue_unavailable');
    } finally {
      working = false;
    }
  }

  async function change(who: Principal, q: Command, campaign: Campaign) {
    const actor = 'staff' in who ? who.staff : 'self';
    const account = await db.begin(async (tx) => {
      const [c] = await tx`select c.*,m.phone,m.auth_user_id from gift.coupons c
        left join gift.members m on m.account=c.account
        where c.campaign=${campaign} and ${'account' in who ? tx`c.account=${who.account}` : tx`c.code=${'code' in q ? q.code : ''}`}
        for update of c`;
      if (!c || c.revision !== q.revision || !c.phone) return stale();
      if ('account' in who) {
        if ('code' in q || q.ticket !== c.code || c.auth_user_id !== who.principal) return stale();
      } else if (!('code' in q) || q.last4 !== c.phone.slice(-4)) return stale();
      const now = clock();
      const action = q.action;
      const reason =
        'reason' in q
          ? q.reason
          : { redeem: '本人确认开通', schedule: '本人预约开通', cancel: '本人取消预约' }[q.action];
      if (
        now < Date.parse(campaigns[campaign].open) ||
        (now >= end && !['retry', 'review', 'resolve'].includes(action))
      )
        throw new HttpException('closed', 409);
      if (
        (q.date !== undefined) !== (action === 'schedule') ||
        ('days' in q && q.days !== undefined) !== (action === 'adjust')
      )
        return stale();
      if (Boolean(c.voided_at) !== (action === 'restore')) return stale();
      const future = c.due_at && +c.due_at > now;
      let due: Date | null = c.due_at;
      let by: string | null = c.requested_by;
      let days: number = c.days;
      let review = Boolean(c.review);
      let run = false;
      switch (action) {
        case 'schedule':
          if (c.credited || (due && !future) || !q.date || q.date <= dayCN(now) || q.date > '2027-12-31')
            throw new HttpException('invalid_date', 409);
          due = new Date(q.date + 'T00:00:00+08:00');
          by = actor;
          break;
        case 'cancel':
          if (!future || c.credited) return stale();
          due = null;
          by = null;
          break;
        case 'redeem':
          if (c.credited || (due && !future)) return stale();
          due = new Date(now);
          by = actor;
          run = true;
          break;
        case 'void':
          if (c.credited || (due && !future)) return stale();
          due = null;
          by = null;
          break;
        case 'restore':
          break;
        case 'adjust': {
          if (campaign !== 'christmas') return stale();
          if (!('days' in q) || !q.days || q.days === days || q.days < c.credited || (due && !future))
            return stale();
          days = q.days;
          if (c.credited) {
            due = new Date(now);
            by = actor;
            run = true;
          }
          break;
        }
        case 'retry':
          if (!c.problem || !due || future) return stale();
          run = true;
          break;
        case 'review':
        case 'resolve':
          if (!c.credited || review === (action === 'review')) return stale();
          review = !review;
          break;
      }
      if (action === 'review' || action === 'resolve') {
        await tx`update gift.coupons set review=${review},revision=revision+1 where account=${c.account} and campaign=${campaign}`;
      } else {
        await tx`update gift.coupons set due_at=${run ? tx`now()` : due},requested_by=${by},days=${days},
          voided_at=${action === 'void' ? new Date(now) : null},retry_at=null,problem=null,attempts=0,revision=revision+1
          where account=${c.account} and campaign=${campaign}`;
      }
      await tx`insert into gift.history(campaign,account,actor,action,reason,days,revision,due_at)
       values(${campaign},${c.account},${actor},${action},${reason},${days},${c.revision + 1},${due})`;
      return run ? String(c.account) : null;
    });
    if (account) await deliver(account, campaign);
  }
  return { change, tick, deliver };
}

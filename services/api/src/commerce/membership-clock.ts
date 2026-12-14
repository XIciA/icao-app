import { sql } from 'drizzle-orm';
import type { CommerceTransaction } from './ai-usage-rules.service';
import type { CommerceEnvironment } from './product-catalog';

export type PauseEvent = { sequence: number; action: string; at: number; reason: string };

// These account events are append-only. The shared segment projection is still
// the authority for all product reads. Never infer a pause from an expiry.
export async function readClock(tx: CommerceTransaction, account: string, env: CommerceEnvironment) {
  const rows = await tx.execute(sql`
    select sequence, action, floor(extract(epoch from created_at)*1000)::bigint as at_ms, reason
    from ops_audit_events
    where target_type='account' and target_id=${account} and metadata->>'environment'=${env}
      and action in ('ops.entitlement.pause','ops.entitlement.resume')
    order by sequence`);
  return membershipClock(rows.map(row => ({
    sequence: Number(row.sequence), at: Number(row.at_ms), reason: String(row.reason), action: String(row.action),
  })));
}

export function membershipClock(events: PauseEvent[]) {
  let pending: PauseEvent | undefined;
  const closed: { start: number; end: number }[] = [];
  for (const event of events) {
    if (event.action === 'ops.entitlement.pause' && !pending) pending = event;
    else if (event.action === 'ops.entitlement.resume' && pending && event.at >= pending.at) {
      closed.push({ start: pending.at, end: event.at });
      pending = undefined;
    } else throw new Error('membership_event_order_invalid');
  }
  // Rebuild in source order. A purchase inside a pause begins at resume.
  // While paused, project the unspent tail relative to the fixed cutoff.
  function window(effectiveAt: Date, duration: number, cursor?: Date) {
    let start = Math.max(cursor?.getTime() ?? 0, Math.min(+effectiveAt, pending?.at ?? Infinity));
    let end = start + duration;
    for (const gap of closed) {
      if (end <= gap.start) break;
      if (start >= gap.end) continue;
      end += gap.end - Math.max(start, gap.start);
      if (start >= gap.start) start = gap.end;
    }
    return { startsAt: new Date(start), endsAt: new Date(end) };
  }
  return { pending, sequence: events.at(-1)?.sequence ?? 0, window };
}

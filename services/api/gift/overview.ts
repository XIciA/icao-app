import type postgres from 'postgres';
import { campaigns, type Campaign } from './campaigns';

export async function overview(sql: postgres.TransactionSql, scope: Campaign | 'all') {
  const keys: Campaign[] = scope === 'all' ? ['newyear', 'christmas'] : [scope];
  // Aggregate by activity and across activities from the same snapshot, including empty campaigns.
  const results = await sql`
    with periods(campaign, starts, stops) as (values
      ('newyear',${campaigns.newyear.open}::timestamptz,${campaigns.newyear.freeze}::timestamptz),
      ('christmas',${campaigns.christmas.open}::timestamptz,${campaigns.christmas.freeze}::timestamptz)
    ), active as (select * from periods where campaign in ${sql(keys)}),
    traffic as (
      select coalesce(a.campaign,'all') campaign,count(distinct visitor)::int as views,
        count(distinct visitor) filter(where web_at is not null)::int as web,
        count(distinct visitor) filter(where downloaded is not null)::int as downloads,
        count(distinct visitor) filter(where linked is not null)::int as linked_visitors
      from active a left join gift.visits using(campaign) group by rollup(a.campaign)
    ), signups as (
      select a.campaign,m.account,m.registered from active a join gift.members m
        on m.first_phone and m.registered>=a.starts and m.registered<a.stops
    ), acquisition as (
      select coalesce(a.campaign,'all') campaign,count(distinct s.account)::int registered,
        count(distinct v.linked)::int linked
      from active a left join signups s using(campaign)
      left join gift.visits v on v.campaign=a.campaign and v.linked=s.account
        and v.seen<=s.registered and v.linked_at>=s.registered
      group by rollup(a.campaign)
    ), claims as (
      select coalesce(a.campaign,'all') campaign, count(c.account)::int coupons,
        count(distinct c.account)::int people, count(c.redeemed)::int used,
        count(distinct c.account) filter(where c.redeemed is not null)::int recipients,
        coalesce(sum(c.credited),0)::int credited,coalesce(sum(c.days),0)::int days,
        count(*) filter(where state='scheduled')::int scheduled,count(*) filter(where state='failed')::int failed,
        count(*) filter(where state='processing')::int processing,count(*) filter(where review)::int reviews,
        count(*) filter(where state='unused')::int unused,count(*) filter(where state='void')::int voided,
        count(*) filter(where state='expired')::int expired,count(*) filter(where state='used')::int completed,
        count(*) filter(where c.days>10)::int inviters,count(*) filter(where c.days=30)::int maxed
      from active a left join gift.monitor c using(campaign) group by rollup(a.campaign)
    )
    select *, (select count(*)::int from gift.referrals r where r.campaign in ${sql(keys)}
      and (claims.campaign='all' or r.campaign=claims.campaign)) invited
    from claims join traffic using(campaign) join acquisition using(campaign) order by campaign desc`;

  // Count each browser on its first date in scope. A later extension adds days, not another redemption.
  const daily = await sql`
    with visitors as (
      select min(seen) seen, min(downloaded) downloaded, min(web_at) web_at
      from gift.visits where campaign in ${sql(keys)} group by visitor
    ), events as (
      select seen stamp,'visit' kind,0 amount from visitors
      union all select downloaded,'download',0 from visitors
      union all select web_at,'web',0 from visitors
      union all select issued,'claim',0 from gift.coupons where campaign in ${sql(keys)}
      union all select redeemed,'used',0 from gift.coupons where campaign in ${sql(keys)}
      union all select r.at,'referral',0 from gift.referrals r where campaign in ${sql(keys)}
      union all select h.at,'credit',h.added from gift.history h
        where campaign in ${sql(keys)} and action in ('credit','extend')
    )
    select (stamp at time zone 'Asia/Shanghai')::date::text as day,
      count(*) filter(where kind='visit')::int visits,count(*) filter(where kind='download')::int downloads,
      count(*) filter(where kind='web')::int web,count(*) filter(where kind='claim')::int claims,
      count(*) filter(where kind='referral')::int referrals,count(*) filter(where kind='used')::int used,
      coalesce(sum(amount),0)::int credited
    from events where stamp is not null group by day order by day desc`;
  return {
    totals: results.find((r) => r.campaign === scope),
    comparison: scope === 'all' ? results.filter((r) => r.campaign !== 'all') : [],
    daily,
  };
}

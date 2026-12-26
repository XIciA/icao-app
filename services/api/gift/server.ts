import 'reflect-metadata';
import { activation, userChange, staffChange } from './activation';
import fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import postgres from 'postgres';
import { randomBytes, createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { PhoneAuthService } from '../src/auth/phone-auth.service';
import { DatabaseService } from '../src/database/database.service';
import type { ApiConfig } from '../src/config';
import { verifyOpsPassword } from '../src/admin/admin-crypto';
import { opsLoginSchema } from '../src/admin/admin.schemas';

const open = '2026-12-24T16:44:00+08:00',
  freeze = '2027-01-01T00:00:00+08:00',
  close = '2028-01-01T00:00:00+08:00';
export const phaseAt = (now: number) =>
  now < Date.parse(open)
    ? 'soon'
    : now < Date.parse(freeze)
      ? 'claim'
      : now < Date.parse(close)
        ? 'redeem'
        : 'ended';
const phone = z.string().regex(/^1[3-9]\d{9}$/);
const posters = ['internal', 'official', 'moment', 'xhs', 'douyin', 'other', 'invite'] as const;
const channels = [...posters, 'group', 'academy', 'bilibili', 'direct'] as const;
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const mask = (s: string) => s.slice(0, 3) + '****' + s.slice(-4);
const fail = (s: string, n = 400): never => {
  throw new HttpException(s, n);
};
const closed = () => fail('closed', 409);
const parse = <T>(schema: z.ZodType<T>, r: FastifyRequest) => schema.parse(r.body);
type Admin = { email: string; role: string };
const giftLogin = z.object({ username: z.literal('gift'), password: z.string().min(12).max(128) }).strict();
type StaffSession = { until: number } & ({ kind: 'gift' } | { kind: 'ops'; token: string });
type Ports = {
  giftPasswordHash?: string;
  now: () => number;
  origin: string;
  secret: string;
  dir: string;
  url: string;
  release: string;
  otp: Pick<PhoneAuthService, 'startExisting' | 'verifyLogin'>;
  staff: (
    op: 'login' | 'me' | 'logout',
    token?: string,
    body?: unknown,
  ) => Promise<{ staff: Admin; accessToken?: string }>;
};
export function buildGift(p: Ports) {
  const app = fastify({ logger: false, bodyLimit: 4096, requestTimeout: 20000 });
  const db = postgres(p.url, { max: 5, prepare: false, connection: { application_name: 'icao-gift' } });
  const grants = activation(db, p.now);
  const phase = () => phaseAt(p.now());
  const secure = p.origin.startsWith('https://');
  const mac = (s: string) =>
    createHmac('sha256', p.secret)
      .update('gift-2026:' + s)
      .digest('hex');
  const cookieName = (key: string) => (secure ? '__Host-' : '') + 'gift-' + key;
  function cookie(r: FastifyRequest, key: string) {
    const item = (r.headers.cookie ?? '').split(/;\s*/).find((s) => s.startsWith(cookieName(key) + '='));
    return item?.slice(cookieName(key).length + 1) ?? '';
  }
  function remember(rep: FastifyReply, key: string, value: string, seconds: number) {
    rep.header(
      'set-cookie',
      cookieName(key) +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        seconds +
        (secure ? '; Secure' : ''),
    );
  }
  const ip = (r: FastifyRequest) => String(r.headers['x-real-ip'] ?? r.ip);
  async function limit(key: string, max: number, seconds: number) {
    const [row] = await db`insert into gift.limits (bucket,expiry,hits)
      values (${mac(key)},now()+${seconds}*interval '1 second',1)
      on conflict(bucket) do update set
       hits=case when gift.limits.expiry<=now() then 1 else gift.limits.hits+1 end,
       expiry=case when gift.limits.expiry<=now() then excluded.expiry else gift.limits.expiry end
      returning hits`;
    if (Number(row?.hits) > max) fail('slow', 429);
  }
  const sessions = new Map<string, StaffSession>();
  const timer = setInterval(async () => {
    for (const [key, s] of sessions) if (s.until <= Date.now()) sessions.delete(key);
    try {
      await db`delete from gift.sessions where expires<now()`;
      await db`delete from gift.challenges where expires<now()`;
      await db`delete from gift.limits where expiry<now()`;
    } catch {
      console.error('gift_cleanup_failed');
    }
  }, 300000);
  timer.unref();
  const deliveries = setInterval(() => void grants.tick(), 15000);
  deliveries.unref();
  app.addHook('onReady', async () => {
    await db`select account,credited,state from gift.monitor limit 0`;
    await db`select expires,paused from gift.balance limit 0`;
    await grants.tick();
  });
  app.addHook('onClose', async () => {
    clearInterval(timer);
    clearInterval(deliveries);
    await db.end();
  });
  app.addHook('onRequest', async (r, res) => {
    res
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      );
    if (r.method === 'POST') {
      if (
        r.headers.origin !== p.origin ||
        r.headers['x-gift'] !== '1' ||
        !/^application\/json(?:;|$)/i.test(r.headers['content-type'] ?? '')
      )
        fail('origin', 403);
      await limit('post:' + ip(r), 150, 60);
    }
  });
  app.setErrorHandler((e: Error & { statusCode?: number }, _r, res) => {
    const status =
      e instanceof HttpException ? e.getStatus() : e instanceof z.ZodError ? 400 : (e.statusCode ?? 500);
    if (status >= 500) console.error('gift_error', e.name, (e as { code?: string }).code ?? status);
    const retry =
      status === 429 && e instanceof HttpException
        ? (e.getResponse() as { retryIn?: number }).retryIn
        : undefined;
    res.code(status).send({
      retryIn: retry,
      error:
        status === 429
          ? 'slow'
          : status >= 500
            ? 'unavailable'
            : e instanceof HttpException
              ? e.message
              : 'invalid',
    });
  });
  app.setNotFoundHandler((_r, res) => res.code(404).send({ error: 'not_found' }));
  const music = readFileSync(join(p.dir, 'snowflight.mp3'));
  app.get('/snowflight.mp3', async (_r, res) =>
    res.type('audio/mpeg').header('Cache-Control', 'public, max-age=86400').send(music),
  );
  for (const topic of ['bank', 'review', 'words', 'opi', 'tools', 'course']) {
    const file = 'intro-' + topic + '.webp';
    const data = readFileSync(join(p.dir, file));
    app.get('/' + file, async (_r, res) =>
      res.type('image/webp').header('Cache-Control', 'public, max-age=3600').send(data),
    );
  }
  for (const [route, file] of Object.entries({
    ...Object.fromEntries(posters.map((key) => [`/poster-${key}.jpg`, `poster-${key}.jpg`])),
    '/': 'index.html',
    '/admin': 'admin.html',
    '/admin/': 'admin.html',
    '/app.js': 'app.js',
    '/intro.js': 'intro.js',
    '/admin.js': 'admin.js',
    '/qr.js': 'qr.js',
    '/bg-mobile.jpg': 'bg-mobile.jpg',
    '/bg-desktop.jpg': 'bg-desktop.jpg',
  })) {
    const data = readFileSync(join(p.dir, file));
    app.get(route, async (_r, res) =>
      res
        .type(
          file.endsWith('.jpg')
            ? 'image/jpeg'
            : file.endsWith('.js')
              ? 'text/javascript; charset=utf-8'
              : 'text/html; charset=utf-8',
        )
        .send(data),
    );
  }
  app.get('/health', async () => {
    await db`select account from gift.coupons limit 0`;
    return { ok: true, phase: phase(), release: p.release };
  });
  async function visitor(r: FastifyRequest, res: FastifyReply, source: string, action = 'visit') {
    if (!['soon', 'claim'].includes(phase())) return null;
    const seen = cookie(r, 'visitor').split('.');
    let id = seen[0] ?? '';
    if (!z.uuid().safeParse(id).success || seen[1] !== mac(id)) {
      id = randomUUID();
      remember(res, 'visitor', id + '.' + mac(id), 86400 * 14);
    }
    if (action === 'visit' && seen[1] === mac(id)) {
      const [existing] = await db`select visitor,channel from gift.visits where visitor=${id}`;
      if (existing) return existing;
    }
    const channel = channels.find((c) => c === source) ?? 'direct';
    const [v] =
      await db`insert into gift.visits(visitor,channel,downloaded,web_at) values(${id},${channel},case when ${action === 'download'} then now() end,case when ${action === 'web'} then now() end)
      on conflict(visitor) do update set web_at=coalesce(gift.visits.web_at,excluded.web_at), downloaded=coalesce(gift.visits.downloaded,excluded.downloaded) returning visitor,channel`;
    return v!;
  }
  async function current(r: FastifyRequest) {
    const [m] =
      await db`select m.account,m.phone,m.auth_user_id from gift.sessions s join gift.members m on m.account=s.account and m.auth_user_id=s.principal
      where s.digest=${digest(cookie(r, 'user'))} and s.expires>now() and (m.revoked is null or m.revoked<s.created)`;
    return m;
  }
  async function coupon(account: string, mobile: string) {
    const [pass] = await db`select code,days,issued,redeemed,revision,credited,due_at,state,expires,paused
        from gift.monitor join gift.balance using(account) where account=${account}`;
    if (!pass) return null;
    const friends = await db`select masked,at from gift.referrals where inviter=${account} order by slot`;
    const records =
      await db`select action,at,coalesce(added,days) as days from gift.history where account=${account} and action in ('credit','extend','schedule','cancel') order by revision desc limit 20`;
    return { ...pass, phone: mask(mobile), friends, records, now: p.now() };
  }
  const source = z.object({ source: z.string().max(25).optional() });
  app.post('/api/status', async (r, res) => {
    await visitor(r, res, parse(source, r).source ?? 'direct');
    const m = await current(r);
    return { phase: phase(), pass: m ? await coupon(m.account, m.phone) : null };
  });
  for (const action of ['web', 'download'])
    app.post('/api/' + action, async (r, res) => {
      await visitor(r, res, parse(source, r).source ?? 'direct', action);
      return { ok: true };
    });
  app.post('/api/logout', async (r, res) => {
    await db`delete from gift.sessions where digest=${digest(cookie(r, 'user'))}`;
    remember(res, 'user', '', 0);
    return { ok: true };
  });
  app.post('/api/send', async (r) => {
    if (!['claim', 'redeem'].includes(phase())) closed();
    const { phone: num } = parse(z.object({ phone }).strict(), r);
    await limit('sms:' + ip(r), 14, 600);
    await limit('phone:' + num, 5, 3600);
    const [m] = await db`select auth_user_id from gift.members where phone=${num}`;
    if (!m) {
      await new Promise((resolve) => setTimeout(resolve, 700 + Math.random() * 800));
      return { id: randomUUID(), wait: 60 };
    }
    const grant = await p.otp.startExisting('+86' + num, ip(r));
    await db`insert into gift.challenges (id,principal,expires) values (${grant.challengeId},${m.auth_user_id},now()+interval '5 minutes')`;
    return { id: grant.challengeId, wait: 60 };
  });
  app.post('/api/verify', async (r, res) => {
    const mode = phase();
    if (mode !== 'claim' && mode !== 'redeem') closed();
    const {
      phone: num,
      id,
      token,
    } = parse(z.object({ phone, id: z.uuid(), token: z.string().regex(/^\d{6}$/) }).strict(), r);
    await limit('verify:' + ip(r), 40, 600);
    const [m] =
      await db`select m.account,m.auth_user_id from gift.challenges c join gift.members m on m.auth_user_id=c.principal
      where c.id=${id} and c.expires>now() and m.phone=${num}`;
    if (!m) return fail('invalid_phone_otp', 403);
    await p.otp.verifyLogin({ challengeId: id, phone: '+86' + num, token, purpose: 'login' }, ip(r));
    const v = await visitor(r, res, 'direct');
    const raw = random();
    await db.begin(async (tx) => {
      const [ok] = await tx`delete from gift.challenges where id=${id} and principal=${m.auth_user_id}
        and exists(select 1 from public.phone_otp_intents where id=${id} and verified_auth_user_id=${m.auth_user_id} and status='consumed') returning id`;
      if (!ok) fail('invalid_phone_otp', 403);
      if (mode !== phase()) closed();
      if (mode === 'claim') {
        await tx`insert into gift.coupons(account,code,channel) values(${m.account},${'RY5-' + randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g)!.join('-')},${v?.channel ?? 'direct'}) on conflict(account) do nothing`;
        if (v)
          await tx`update gift.visits set linked=${m.account},linked_at=now() where visitor=${v.visitor} and linked is null`;
      }
      await tx`delete from gift.sessions where digest=${digest(cookie(r, 'user'))}`;
      await tx`insert into gift.sessions(digest,account,principal,expires) values(${digest(raw)},${m.account},${m.auth_user_id},now()+interval '7 days')`;
    });
    const pass = await coupon(m.account, num);
    if (!pass) {
      await db`delete from gift.sessions where digest=${digest(raw)}`;
      return fail('no_coupon', 404);
    }
    remember(res, 'user', raw, 7 * 86400);
    return { phase: phase(), pass };
  });
  app.post('/api/redeem', async (r) => {
    const m = await current(r);
    if (!m) return fail('login', 401);
    await limit('redeem:' + m.account, 30, 600);
    await grants.change({ account: m.account, principal: m.auth_user_id }, parse(userChange, r));
    return { phase: phase(), pass: await coupon(m.account, m.phone) };
  });
  app.post('/api/invite', async (r) => {
    if (phase() !== 'claim') closed();
    const { phone: num } = parse(z.object({ phone }).strict(), r);
    const m = await current(r);
    if (!m) return fail('login', 401);
    await limit('invite:' + m.account, 8, 3600);
    await limit('invite-ip:' + ip(r), 60, 3600);
    await db.begin(async (tx) => {
      const [own] =
        await tx`select days,redeemed,voided_at from gift.coupons where account=${m.account} for update`;
      if (!own || own.voided_at || own.days >= 30 || phase() !== 'claim') return closed();
      const [friend] =
        await tx`select account from gift.members where phone=${num} and account<>${m.account}`;
      if (!friend) return fail('ineligible', 409);
      const [slots] = await tx`select count(*)::int as n from gift.referrals where inviter=${m.account}`;
      if (!slots || slots.n >= 2) return closed();
      const [added] = await tx`insert into gift.referrals(friend,inviter,phone_key,masked,slot)
        values(${friend.account},${m.account},${mac(num)},${mask(num)},${slots.n + 1}) on conflict do nothing returning slot`;
      if (!added) fail('ineligible', 409);
      const [after] = await tx`update gift.coupons set days=days+10,revision=revision+1,
        due_at=case when redeemed is not null then now() else due_at end,
        requested_by=case when redeemed is not null then 'invite' else requested_by end
        where account=${m.account} returning days,revision,due_at`;
      await tx`insert into gift.history(account,actor,action,reason,days,revision,due_at)
        values(${m.account},'self','invite','好友助力增加 10 天',${after!.days},${after!.revision},${after!.due_at})`;
    });
    await grants.deliver(m.account);
    return { phase: phase(), pass: await coupon(m.account, m.phone) };
  });
  app.post('/api/admin/login', async (r, res) => {
    await limit('admin:' + ip(r), 7, 600);
    const local = giftLogin.safeParse(r.body);
    const until = Date.now() + 8 * 3600000;
    let session: StaffSession;
    let email: string;
    if (local.success) {
      await limit('gift-login', 30, 60);
      if (!p.giftPasswordHash || !(await verifyOpsPassword(local.data.password, p.giftPasswordHash)))
        return fail('admin_login', 401);
      session = { kind: 'gift', until };
      email = local.data.username;
    } else {
      const input = opsLoginSchema.parse(r.body);
      const auth = await p.staff('login', undefined, { ...input, deviceName: 'Gift · 核销台' });
      if (!auth.accessToken || auth.staff.role !== 'admin') return fail('admin_only', 403);
      session = { kind: 'ops', token: auth.accessToken, until };
      email = auth.staff.email;
    }
    const key = random();
    sessions.delete(digest(cookie(r, 'admin')));
    sessions.set(digest(key), session);
    remember(res, 'admin', key, 8 * 3600);
    return { email };
  });
  async function staff(r: FastifyRequest) {
    const s = sessions.get(digest(cookie(r, 'admin')));
    if (!s || s.until <= Date.now()) return fail('login', 401);
    // The dedicated account is local to this process and has no upstream token.
    if (s.kind === 'gift') return { email: 'gift' };
    const { staff: actor } = await p.staff('me', s.token);
    if (actor.role !== 'admin') return fail('admin_only', 403);
    return actor;
  }
  app.post('/api/admin/logout', async (r, res) => {
    const k = digest(cookie(r, 'admin'));
    const s = sessions.get(k);
    remember(res, 'admin', '', 0);
    sessions.delete(k);
    if (s?.kind === 'ops') await p.staff('logout', s.token);
    return { ok: true };
  });
  app.post('/api/admin/report', async (r) => {
    const actor = await staff(r);
    const { search, filter, page, channel } = parse(
      z
        .object({
          search: z.string().trim().max(64),
          filter: z.enum([
            'all',
            'used',
            'unused',
            'processing',
            'scheduled',
            'failed',
            'void',
            'expired',
            'review',
          ]),
          page: z.number().int().min(0).max(100000),
          channel: z.enum(['all', ...channels]),
        })
        .strict(),
      r,
    );
    const rows = await db`select c.code,c.days,c.issued,c.redeemed,c.operator,c.revision,c.channel,
      c.due_at,c.requested_by,c.state,c.credited,c.problem,c.attempts,c.retry_at,c.review,b.expires,b.paused,
      m.name,m.phone,m.registered, count(*) over()::int as matches
      from gift.monitor c join gift.balance b on b.account=c.account left join gift.members m on m.account=c.account
      where (${filter}='all' or c.state=${filter} or (${filter}='review' and c.review))
        and (${channel}='all' or c.channel=${channel})
        and (${search}='' or position(upper(${search}) in c.code)>0 or position(${search} in m.phone)>0 or position(lower(${search}) in lower(m.name))>0)
      order by (c.state='failed') desc,c.review desc,c.issued desc,c.code limit 30 offset ${page * 30}`;
    const [totals] = await db`select count(*)::int as coupons,count(redeemed)::int as used,
      count(*) filter(where state='scheduled')::int scheduled,count(*) filter(where state='failed')::int failed,
      count(*) filter(where state='processing')::int processing,count(*) filter(where review)::int reviews,
      count(*) filter(where state='unused')::int unused,count(*) filter(where state='void')::int voided,
      coalesce(sum(days),0)::int as days, count(*) filter(where days>10)::int as inviters,
      count(*) filter(where days=30)::int as maxed,(select count(*)::int from gift.referrals) as invited,
      (select count(distinct account)::int from gift.members where first_phone and registered>=${open} and registered<${freeze}) as registered
      from gift.monitor`;
    const breakdown = await db`with traffic as (
      select channel,count(*)::int as views,count(web_at)::int as web,count(downloaded)::int as downloads from gift.visits group by channel
    ), conversions as (
      select c.channel,count(*)::int as claims,count(*) filter(where m.first_phone and m.registered>=${open} and m.registered<${freeze}
        and exists(select 1 from gift.visits v where v.linked=c.account and v.channel=c.channel and v.seen<=m.registered
          and v.linked_at>=m.registered))::int as linked
      from gift.coupons c left join gift.members m on m.account=c.account group by c.channel
    ) select * from traffic full join conversions using(channel) order by views desc nulls last`;
    const daily =
      await db`select day::text as day, sum(visits)::int visits,sum(downloads)::int downloads,sum(claims)::int claims,sum(referrals)::int referrals,sum(used)::int used from (
        select (seen at time zone 'Asia/Shanghai')::date as day,1 visits,0 downloads,0 claims,0 referrals,0 used from gift.visits
        union all select (downloaded at time zone 'Asia/Shanghai')::date,0,1,0,0,0 from gift.visits where downloaded is not null
        union all select (issued at time zone 'Asia/Shanghai')::date,0,0,1,0,0 from gift.coupons
        union all select (r.at at time zone 'Asia/Shanghai')::date,0,0,0,1,0 from gift.referrals r
        union all select (redeemed at time zone 'Asia/Shanghai')::date,0,0,0,0,1 from gift.coupons where redeemed is not null
      ) d group by day order by day desc`;
    const events =
      await db`select h.actor,h.action,h.days,h.at,h.reason,h.due_at,c.code from gift.history h join gift.coupons c using(account) order by h.id desc limit 50`;
    return { phase: phase(), now: p.now(), email: actor.email, rows, totals, breakdown, daily, events };
  });
  const code = z.string().regex(/^RY5(-[0-9A-F]{4}){4}$/);
  app.post('/api/admin/history', async (r) => {
    await staff(r);
    const q = parse(z.object({ code }), r);
    return db`select h.actor,h.at,h.action,h.reason,h.days,h.due_at from gift.history h join gift.coupons c using(account)
      where c.code=${q.code} order by h.revision desc`;
  });
  app.post('/api/admin/change', async (r) => {
    const actor = await staff(r);
    await limit('ops-change:' + actor.email, 120, 600);
    const q = parse(staffChange, r);
    await grants.change({ staff: actor.email }, q);
    const [row] = await db`select state,credited,days,review from gift.monitor where code=${q.code}`;
    return { ok: true, ...row };
  });
  return app;
}
async function main() {
  const config = z
    .object({
      DATABASE_URL: z.url(),
      SUPABASE_URL: z.url(),
      SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
      ACCOUNT_IDENTITY_HASH_SECRET: z.string().min(32),
      GIFT_RELEASE: z.string().min(8),
      GIFT_MODE: z.enum(['testing', 'production']),
      GIFT_SECRET: z.string().min(36),
      GIFT_ADMIN_PASSWORD_HASH: z.string().min(64).max(256).optional(),
    })
    .parse(process.env);
  const production = config.GIFT_MODE === 'production';
  const database = new URL(config.DATABASE_URL);
  if (database.username !== 'icao_gift' || database.pathname !== (production ? '/postgres' : '/icao_testing'))
    throw new Error('gift_environment');
  const authDb = new DatabaseService({ databaseUrl: config.DATABASE_URL });
  const otp = new PhoneAuthService(
    {
      supabaseUrl: config.SUPABASE_URL,
      supabasePublishableKey: config.SUPABASE_PUBLISHABLE_KEY,
      accountIdentityHashSecret: config.ACCOUNT_IDENTITY_HASH_SECRET,
    } as ApiConfig,
    authDb,
  );
  const app = buildGift({
    now: Date.now,
    otp: production
      ? otp
      : { startExisting: async () => fail('disabled', 403), verifyLogin: async () => fail('disabled', 403) },
    ...(production && config.GIFT_ADMIN_PASSWORD_HASH
      ? { giftPasswordHash: config.GIFT_ADMIN_PASSWORD_HASH }
      : {}),
    secret: config.GIFT_SECRET,
    release: config.GIFT_RELEASE,
    url: config.DATABASE_URL,
    origin: production ? 'https://gift.readyoufife.com' : 'http://127.0.0.1:18769',
    dir: join(__dirname, 'public'),
    staff: async (op, token, body) => {
      if (!production) return fail('test_admin_disabled', 403);
      const res = await fetch('http://icao-ops-api:3102/v1/admin/auth/' + op, {
        method: op === 'me' ? 'GET' : 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8500),
        headers: {
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) return fail('admin_login', res.status);
      return ((await res.json()) as { data: { staff: Admin; accessToken?: string } }).data;
    },
  });
  app.addHook('onClose', () => authDb.onModuleDestroy());
  await app.listen({ host: '0.0.0.0', port: 4186 });
  process.on('SIGTERM', () => void app.close());
}
if (require.main === module)
  void main().catch(() => {
    console.error('gift_start_failed');
    process.exit(1);
  });

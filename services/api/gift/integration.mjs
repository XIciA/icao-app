import postgres from 'postgres';
import { CommerceService } from '../dist/gift-build/src/commerce/commerce.service.js';
import { activation } from '../dist/gift-build/gift/activation.js';
import { drizzle } from 'drizzle-orm/postgres-js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildGift, phaseAt } from '../dist/gift-build/gift/server.js';
import { hashOpsPassword } from '../dist/gift-build/src/admin/admin-crypto.js';
import { DatabaseService } from '../dist/gift-build/src/database/database.service.js';
import { PhoneAuthService } from '../dist/gift-build/src/auth/phone-auth.service.js';

assert.match(process.env.PGHOST, /^\/tmp\/gift-pg\.[a-zA-Z0-9]+$/);
const root = postgres({
  max: 1,
  path: process.env.PGHOST + '/.s.PGSQL.54812',
  database: 'postgres',
  user: 'postgres',
  onnotice: () => {},
});
await root.unsafe(`
create role anon; create role authenticated;
create schema auth;
create table auth.users(id uuid primary key,phone text,phone_confirmed_at timestamptz default now(),deleted_at timestamptz,banned_until timestamptz);
create table public.accounts(id uuid primary key,created_at timestamptz default '2025-04-01',sessions_revoked_at timestamptz,status text default 'active');
create table public.account_identities(auth_user_id uuid,account_id uuid,provider text default 'phone',created_at timestamptz default '2025-04-01');
create table public.user_documents(user_id uuid,document_key text,payload jsonb);
create table public.phone_otp_intents(
id uuid primary key default gen_random_uuid(),dispatch_sequence bigserial,phone_digest text,purpose text,account_id uuid,attempt_count int default 0,last_attempt_at timestamptz,dispatch_lease_until timestamptz,provider_completed_at timestamptz,otp_token_digest text,provider_rejected boolean default false,verified_auth_user_id uuid,verification_token uuid,status text,otp_not_before timestamptz,expires_at timestamptz,consumed_at timestamptz,created_at timestamptz default now());
create table public.sms_delivery_attempts(otp_intent_id uuid,status text,submission_started_at timestamptz);
alter table public.phone_otp_intents enable row level security;
alter table public.sms_delivery_attempts enable row level security;
`);
// Use the production ledger DDL, including its uniqueness, FK and append-only guards.
const ddl = (name) => readFileSync('drizzle/' + name + '.sql', 'utf8');
await root.unsafe(ddl('0015_commerce_domain').split('ALTER TABLE "ai_point_batches" ADD CONSTRAINT')[0]);
await root.unsafe(ddl('0029_curvy_talon'));
await root.unsafe(ddl('0042_weekly_ai_allowance').split('UPDATE "commerce_products"')[0]);
await root.unsafe(ddl('0049_admin_global_allowances'));
const commerce = new CommerceService({}, { db: drizzle(root) });

for (const script of ['001-gift', '002-activation']) {
  for (let i = 0; i < 2; i++) await root.unsafe(readFileSync('gift/' + script + '.sql', 'utf8'));
}

await root`alter role icao_gift login`;
const phones = [
  '13800000001',
  '13800000002',
  '13800000003',
  '13800000004',
  '13800000005',
  '13800000006',
  '13800000007',
  '13800000008',
  '13800000009',
];
const ids = new Map(),
  accounts = new Map();
for (const n of phones) {
  const id = randomUUID(),
    uid = randomUUID();
  await root`insert into auth.users(id,phone) values(${uid},${'86' + n})`;
  await root`insert into public.accounts(id) values(${id})`;
  await root`insert into public.account_identities(auth_user_id,account_id) values(${uid},${id})`;
  accounts.set(n, id);
  ids.set('+86' + n, uid);
}
process.env.PGUSER = 'icao_gift';
const url = 'postgresql:///postgres';
const dir = resolve('dist/gift-build/gift/public'),
  origin = 'http://127.0.0.1:18769';
const authDb = new DatabaseService({ databaseUrl: url });
const otp = new PhoneAuthService({ accountIdentityHashSecret: randomUUID() }, authDb);
const token = '482135';
otp.client = () => ({
  auth: {
    signInWithOtp: async ({ phone, options }) => {
      assert.equal(options.shouldCreateUser, false);
      assert.ok(ids.has(phone));
      const [intent] =
        await root`select id from public.phone_otp_intents where phone_digest=${otp.phoneDigest(phone)} and status='dispatching'`;
      await root`update public.phone_otp_intents set otp_token_digest=${otp.otpTokenDigest(intent.id, token)} where id=${intent.id}`;
      return { error: null };
    },
    verifyOtp: async ({ phone, token: code }) => {
      assert.equal(code, token);
      return {
        data: {
          user: { id: ids.get(phone), phone: phone.slice(1) },
          session: { access_token: 'private', refresh_token: 'private' },
        },
        error: null,
      };
    },
  },
});
let now = process.argv[2] === 'preview' ? Date.now() : Date.parse('2026-12-24T08:44:00Z');
let admin = true;
let upstreamCalls = 0;
const preview = process.argv[2] === 'preview';
const giftPassword = preview ? 'preview-only' : randomUUID();
const app = buildGift({
  dir,
  origin,
  url,
  otp,
  now: () => (preview ? Date.now() : now),
  release: 'local-only',
  secret: randomUUID(),
  giftPasswordHash: await hashOpsPassword(giftPassword),
  staff: async () => {
    upstreamCalls++;
    return {
      staff: { role: admin ? 'admin' : 'support', email: 'a@example.org' },
      accessToken: 'local',
    };
  },
});
if (preview) {
  const { localPreview } = await import('./preview.mjs');
  await localPreview({ app, root, ids, accounts, token, origin });
  console.log('fixture preview listening');
} else {
  try {
    const landing = await app.inject({ method: 'GET', url: '/' });
    assert.match(landing.body, /二〇二七，送你七天/);
    assert.match(landing.body, /2027\.1\.1 - 2027\.1\.7 领券/);
    assert.match(landing.body, /· 全年可兑/);
    assert.equal(
      (await app.inject({ method: 'GET', url: '/newyear-title.png' })).headers['content-type'],
      'image/png',
    );
    assert.match(landing.body, /poster="\/lantern.webp"/);
    assert.doesNotMatch(landing.body, /brand\.png|brand-icon/);
    const christmas = await app.inject({ method: 'GET', url: '/christmas' });
    assert.match(christmas.body, /圣诞登机牌/);
    assert.doesNotMatch(christmas.body, /lantern\.webp/);
    for (const file of ['lantern.webp', 'newyear.mp3', 'lantern-loop.mp4', 'poster-newyear.jpg']) {
      const asset = await app.inject({ method: 'GET', url: '/' + file });
      assert.equal(asset.statusCode, 200);
      assert.deepEqual(asset.rawPayload, readFileSync(resolve(dir, file)));
    }
    for (const file of ['lantern-loop.mp4', 'newyear.mp3', 'snowflight.mp3']) {
      const bytes = readFileSync(resolve(dir, file));
      const media = (range) => app.inject({ method: 'GET', url: '/' + file, headers: { range } });
      const probe = await media('bytes=0-1');
      assert.equal(probe.statusCode, 206);
      assert.equal(probe.headers['content-type'], file.endsWith('.mp4') ? 'video/mp4' : 'audio/mpeg');
      assert.deepEqual(probe.rawPayload, bytes.subarray(0, 2));
      assert.equal(probe.headers['content-range'], 'bytes 0-1/' + bytes.length);
      assert.deepEqual((await media('bytes=-15')).rawPayload, bytes.subarray(-15));
      assert.deepEqual((await media('bytes=400-')).rawPayload, bytes.subarray(400));
      assert.equal((await media('bytes=999999999-')).statusCode, 416);
    }
    const intro = await app.inject({ method: 'GET', url: '/intro.js' });
    assert.equal(intro.statusCode, 200);
    assert.match(intro.headers['content-type'], /javascript/);
    for (const topic of ['bank', 'review', 'words', 'opi', 'tools', 'course']) {
      const file = 'intro-' + topic + '.webp';
      const image = await app.inject({ method: 'GET', url: '/' + file });
      assert.equal(image.statusCode, 200);
      assert.equal(image.headers['content-type'], 'image/webp');
      assert.equal(image.headers['set-cookie'], undefined);
      assert.deepEqual(image.rawPayload, readFileSync(resolve(dir, file)));
    }
    assert.equal((await app.inject({ method: 'GET', url: '/intro-other.webp' })).statusCode, 404);
    const music = await app.inject({ method: 'GET', url: '/snowflight.mp3' });
    assert.equal(music.statusCode, 200);
    assert.equal(music.headers['content-type'], 'audio/mpeg');
    assert.deepEqual(music.rawPayload, readFileSync(resolve(dir, 'snowflight.mp3')));
    const client = (campaign = 'christmas') => {
      const jar = {};
      return async (path, payload = {}, expected = 200) => {
        const res = await app.inject({
          url: '/api/' + path,
          method: 'POST',
          headers: {
            origin,
            'x-gift': '1',
            'x-gift-campaign': campaign,
            'x-real-ip':
              campaign === 'all' ? '192.0.2.28' : campaign === 'newyear' ? '192.0.2.27' : '127.0.0.1',
            cookie: Object.entries(jar)
              .map(([k, v]) => k + '=' + v)
              .join('; '),
          },
          payload,
        });
        assert.equal(res.statusCode, expected, path + ' ' + res.body.slice(0, 120));
        for (const c of res.cookies) jar[c.name] = c.value;
        assert.ok(!res.body.includes('private'));
        return res.json();
      };
    };
    const posters = ['internal', 'official', 'moment', 'xhs', 'douyin', 'other', 'invite'];
    for (const key of posters) {
      const image = await app.inject({ method: 'GET', url: '/poster-' + key + '.jpg' });
      assert.equal(image.statusCode, 200);
      assert.equal(image.headers['content-type'], 'image/jpeg');
      assert.deepEqual(image.rawPayload, readFileSync(resolve(dir, 'poster-' + key + '.jpg')));
      const visit = client();
      await visit('status', { source: key });
      await visit('status', { source: 'group' });
    }
    const a = client(),
      b = client(),
      manager = client();
    const login = async (c, phone) => {
      const { id } = await c('send', { phone });
      await c('verify', { id, phone, token: '000000' }, 403);
      const result = await c('verify', { id, phone, token });
      await c('verify', { id, phone, token }, 403);
      return result.pass;
    };
    assert.equal(phaseAt(now - 1), 'soon');
    assert.equal((await app.inject({ method: 'POST', url: '/api/status', payload: {} })).statusCode, 403);
    await a('status', { source: 'moment' });
    await a('download');
    await a('web');
    await a('status', { source: 'xhs' });
    const unknown = '13900000000';
    const fake = await a('send', { phone: unknown });
    await a('verify', { phone: unknown, id: fake.id, token }, 403);
    const ca = await login(a, phones[0]),
      cb = await login(b, phones[1]);
    assert.equal(ca.days, 10);
    assert.notEqual(ca.code, cb.code);
    await a('invite', { phone: phones[0] }, 409);
    await a('invite', { phone: unknown }, 409);
    const race = await Promise.allSettled([
      a('invite', { phone: phones[2] }),
      b('invite', { phone: phones[2] }),
    ]);
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    assert.match(String(race.find((r) => r.status === 'rejected').reason), /ineligible/);
    const win = race[0].status === 'fulfilled' ? a : b;
    const original = win === a ? ca : cb;
    const { pass } = await win('invite', { phone: phones[3] });
    assert.equal(pass.days, 30);
    assert.equal(pass.code, original.code);
    assert.equal(pass.friends.length, 2);
    await win('invite', { phone: phones[4] }, 409);
    const report = { search: '', filter: 'all', page: 0, channel: 'all' };
    await manager('admin/report', report, 401);
    const local = client();
    const localLogin = { username: 'gift', password: giftPassword };
    await local('admin/login', { ...localLogin, password: randomUUID() }, 401);
    await local('admin/login', { ...localLogin, username: 'other' }, 400);
    await local('admin/login', { ...localLogin, role: 'admin' }, 400);
    await local('admin/report', report, 401);
    await local('admin/login', localLogin);
    assert.equal((await local('admin/report', report)).email, 'gift');
    await local('admin/logout');
    await local('admin/report', report, 401);
    assert.equal(upstreamCalls, 0);
    const creds = { email: 'a@example.org', password: randomUUID() };
    admin = false;
    await manager('admin/login', creds, 403);
    admin = true;
    await manager('admin/login', creds);
    const result = await manager('admin/report', report);
    assert.equal(result.totals.invited, 2);
    assert.equal(result.totals.coupons, 2);
    assert.equal(result.breakdown.find((r) => r.channel === 'moment').web, 1);
    for (const key of posters) {
      const row = result.breakdown.find((r) => r.channel === key);
      assert.equal(row.views, key === 'moment' ? 2 : 1, key);
      await manager('admin/report', { ...report, channel: key });
    }
    assert.ok(!result.breakdown.some((r) => r.channel === 'group'));
    const change = {
      intent: 'membership',
      code: pass.code,
      action: 'redeem',
      reason: '核对',
      revision: pass.revision,
      last4: pass.phone.slice(-4),
    };
    const day = 86400000;
    const self = (pass, action = 'redeem', date) => ({
      ticket: pass.code,
      revision: pass.revision,
      action,
      ...(date ? { date } : {}),
    });
    const winnerId = accounts.get(phones[win === a ? 0 : 1]);
    await manager('admin/change', { ...change, last4: '9999' }, 409);
    await manager('admin/change', { ...change, intent: undefined }, 400);
    const previousCalls = upstreamCalls;
    await local('admin/login', localLogin);
    const paid = await local('admin/change', change);
    assert.equal(paid.credited, 30);
    const audit = await local('admin/history', { code: pass.code });
    assert.equal(audit[0].actor, 'gift');
    assert.equal(upstreamCalls, previousCalls);
    await manager('admin/change', change, 409);
    await manager('admin/change', { ...change, action: 'undo' }, 400);
    const used = (await win('status')).pass;
    assert.equal(used.state, 'used');
    await manager('admin/change', { ...change, action: 'void', revision: used.revision }, 409);
    await manager('admin/change', { ...change, action: 'adjust', days: 10, revision: used.revision }, 409);
    await manager('admin/change', { ...change, action: 'review', revision: used.revision });
    await manager('admin/change', { ...change, action: 'resolve', revision: used.revision + 1 });
    assert.equal((await commerce.adminMembership(winnerId, 'production')).expiresAt, used.expires);
    const actual = await commerce.currentEntitlement(winnerId);
    assert.equal(actual.production.membership.active, true);
    assert.equal(actual.production.membership.expiresAt, used.expires);
    assert.equal(actual.sandbox.membership.active, false);
    const own = client(),
      initial = await login(own, phones[4]);
    await client()('redeem', self(initial), 401);
    await own('redeem', { ...self(initial), days: 30 }, 400);
    await own('redeem', self(used), 409);
    await own('redeem', self(initial, 'schedule', '2026-12-23'), 409);
    await own('redeem', self(initial, 'schedule', '2028-01-01'), 409);
    await own('redeem', self(initial, 'schedule', '2027-02-29'), 400);
    let booked = (await own('redeem', self(initial, 'schedule', '2027-12-31'))).pass;
    assert.equal(booked.due_at, '2027-12-30T16:00:00.000Z');
    assert.equal(booked.state, 'scheduled');
    booked = (await own('redeem', self(booked, 'schedule', '2027-05-01'))).pass;
    await own('redeem', self(initial), 409);
    const idle = (await own('redeem', self(booked, 'cancel'))).pass;
    assert.equal(idle.state, 'unused');
    const double = await Promise.allSettled([own('redeem', self(idle)), own('redeem', self(idle))]);
    assert.equal(double.filter((x) => x.status === 'fulfilled').length, 1);
    const live = (await own('status')).pass;
    assert.equal(live.credited, 10);
    const plus = (await own('invite', { phone: phones[5] })).pass;
    assert.equal(plus.credited, 20);
    assert.equal(+new Date(plus.expires) - new Date(live.expires), 10 * day);
    const final = (await own('invite', { phone: phones[6] })).pass;
    assert.equal(final.credited, 30);
    assert.equal(+new Date(final.expires) - new Date(live.expires), 20 * day);
    const account = accounts.get(phones[4]);
    assert.equal((await commerce.adminMembership(account, 'production')).expiresAt, final.expires);
    assert.equal((await root`select count(*)::int n from gift.credits where account=${account}`)[0].n, 3);
    const next = client(),
      draft = await login(next, phones[5]);
    const edit = (action, revision, more = {}) => ({
      ...change,
      last4: draft.phone.slice(-4),
      action,
      code: draft.code,
      revision,
      ...more,
    });
    await local('admin/change', edit('void', 0));
    await next('redeem', self((await next('status')).pass), 409);
    await next('invite', { phone: phones[7] }, 409);
    await local('admin/change', edit('restore', 1));
    await local('admin/change', edit('adjust', 2, { days: 20 }));
    await local('admin/change', edit('schedule', 3, { date: '2027-01-09' }));
    const raised = (await next('invite', { phone: phones[7] })).pass;
    assert.equal(raised.days, 30);
    assert.equal(raised.state, 'scheduled');
    assert.equal(raised.credited, 0);
    const target = accounts.get(phones[5]);
    await root`update gift.coupons set due_at=now()-interval '1 second' where account=${target}`;
    const runtime = postgres(url, { max: 2 });
    try {
      const worker = activation(runtime, Date.now);
      await Promise.all([worker.tick(), worker.deliver(target)]);
      assert.equal((await next('status')).pass.credited, 30);
      assert.equal((await root`select count(*)::int n from gift.credits where account=${target}`)[0].n, 1);
      await assert.rejects(runtime`update public.ops_entitlement_adjustments set membership_days=0`, {
        code: '42501',
      });
      await assert.rejects(runtime`update gift.coupons set credited=0`, { code: '42501' });
      const delayed = client(),
        card = await login(delayed, phones[6]);
      const dest = accounts.get(phones[6]);
      await root.unsafe(
        "create function fail_credit() returns trigger language plpgsql as $$ begin raise exception 'offline'; end $$;create trigger fail_credit before insert on gift.credits for each row execute function fail_credit()",
      );
      const failed = (await delayed('redeem', self(card))).pass;
      assert.equal(failed.state, 'failed');
      assert.equal(failed.credited, 0);
      assert.equal(
        (
          await root`select count(*)::int n from public.ops_entitlement_adjustments where account_id=${dest}`
        )[0].n,
        0,
      );
      await root.unsafe('drop trigger fail_credit on gift.credits');
      await root`update gift.coupons set retry_at=now() where account=${dest}`;
      await worker.tick();
      assert.equal((await delayed('status')).pass.credited, 10);
      await worker.tick();
      assert.equal((await root`select count(*)::int n from gift.credits where account=${dest}`)[0].n, 1);
      const staffId = (await root`select actor from gift.issuer`)[0].actor;
      const membership = () => commerce.adminMembership(dest, 'production');
      const switchState = async (action) =>
        commerce.changeMembership({
          accountId: dest,
          environment: 'production',
          action,
          revision: (await membership()).revision,
          reason: '暂停或恢复测试会员权益',
          staffId,
          requestId: randomUUID(),
        });
      await switchState('pause');
      const paused = await membership();
      const extended = (await delayed('invite', { phone: phones[8] })).pass;
      assert.equal(extended.paused, true);
      assert.equal(extended.records[0].days, 10);
      assert.equal(extended.credited, 20);
      assert.equal((await membership()).remainingMs, paused.remainingMs + 10 * day);
      await switchState('resume');
      const resumed = (await delayed('status')).pass;
      assert.equal((await membership()).expiresAt, resumed.expires);
      const beforeEdit = Date.parse(resumed.expires);
      const topUp = {
        ...change,
        action: 'adjust',
        days: 30,
        code: resumed.code,
        revision: resumed.revision,
        last4: phones[6].slice(-4),
      };
      assert.equal((await local('admin/change', topUp)).credited, 30);
      await local('admin/change', topUp, 409);
      assert.equal(
        Date.parse((await commerce.currentEntitlement(dest)).production.membership.expiresAt),
        beforeEdit + 10 * day,
      );
      assert.equal(
        (await root`select sum(amount)::int as n from gift.credits where account=${dest}`)[0].n,
        30,
      );
      assert.equal(
        (
          await root`select count(*)::int as n from gift.issuer i join ops_staff_accounts a on i.actor=a.id join ops_staff_sessions s on i.trace=s.id where a.disabled_at is not null and s.revoked_at is not null and s.expires_at<now()`
        )[0].n,
        1,
      );
      for (const role of ['anon', 'authenticated'])
        assert.equal(
          (await root`select has_function_privilege(${role}, 'gift.fulfil(uuid)', 'EXECUTE') as permitted`)[0]
            .permitted,
          false,
        );
    } finally {
      await runtime.end();
    }
    now = Date.parse('2026-12-31T16:00:00Z');
    assert.equal(phaseAt(now - 1), 'claim');
    await win('invite', { phone: phones[4] }, 409);
    await win('logout');
    assert.equal((await win('status')).pass, null);
    await win('send', { phone: win === a ? phones[0] : phones[1] }, 429);
    await root`update public.phone_otp_intents set provider_completed_at=now()-interval '90 seconds'`;
    assert.equal((await login(win, win === a ? phones[0] : phones[1])).code, pass.code);
    // A Christmas holder can claim once more. A different event cannot change the old ticket.
    assert.equal(phaseAt(now - 1, 'newyear'), 'soon');
    assert.equal(phaseAt(now, 'newyear'), 'claim');
    const ny = client('newyear');
    const nyAdmin = client('newyear');
    await nyAdmin('admin/login', localLogin);
    const empty = await nyAdmin('admin/report', { ...report, panel: 'stats' });
    assert.equal(empty.totals.people, 0);
    assert.equal(empty.totals.views, 0);
    assert.deepEqual(empty.daily, []);
    await ny('status', { source: 'official' });
    const resetCooldown = async () =>
      root`update public.phone_otp_intents set provider_completed_at=now()-interval '90 seconds'`;
    await resetCooldown();
    const nyPass = await login(ny, phones[4]);
    assert.equal(nyPass.days, 7);
    assert.notEqual(nyPass.code, final.code);
    assert.deepEqual(nyPass.friends, []);
    assert.deepEqual(nyPass.records, []);
    await ny('invite', { phone: phones[3] }, 409);
    await ny('redeem', self(final), 409);
    await nyAdmin(
      'admin/change',
      { ...change, code: nyPass.code, revision: 0, action: 'adjust', days: 30, last4: phones[4].slice(-4) },
      409,
    );
    assert.deepEqual(await nyAdmin('admin/history', { code: final.code }), []);
    const reservation = (await ny('redeem', self(nyPass, 'schedule', '2027-01-03'))).pass;
    assert.equal(reservation.state, 'scheduled');
    const bookedStats = await nyAdmin('admin/report', { ...report, panel: 'stats' });
    assert.equal(bookedStats.totals.scheduled, 1);
    assert.equal(bookedStats.totals.credited, 0);
    const cancelled = (await ny('redeem', self(reservation, 'cancel'))).pass;
    const nyBooked = (await ny('redeem', self(cancelled, 'schedule', '2027-01-04'))).pass;
    const grant = (await ny('redeem', self(nyBooked))).pass;
    assert.equal(grant.credited, 7);
    assert.equal(+new Date(grant.expires) - new Date(final.expires), 7 * day);
    await ny('redeem', self(nyBooked), 409);
    await resetCooldown();
    assert.equal((await login(ny, phones[4])).code, nyPass.code);
    const stats = await nyAdmin('admin/report', report);
    assert.equal(stats.totals.coupons, 1);
    assert.equal(stats.totals.used, 1);
    assert.equal(stats.totals.invited, 0);
    assert.equal(stats.rows[0].code, nyPass.code);
    assert.ok(stats.events.every((r) => r.code === nyPass.code));
    assert.deepEqual(stats.breakdown, []);
    assert.equal(stats.totals.credited, 7);
    assert.equal(stats.totals.linked_visitors, 1);
    assert.equal(stats.totals.recipients, 1);
    assert.equal(stats.rows[0].campaign, 'newyear');
    await nyAdmin('admin/report', { ...report, channel: 'official' }, 400);
    // Same browser returns for the second campaign via a different entrance.
    await root`insert into gift.visits(campaign,visitor,channel,seen)
      select 'newyear',visitor,'direct','2027-01-02 00:01+08' from gift.visits where campaign='christmas' limit 1`;
    const all = client('all');
    await all('admin/report', report, 401);
    await all('admin/login', localLogin);
    await all('admin/history', { code: nyPass.code }, 400);
    await all('admin/change', change, 400);
    await all('status', {}, 400);
    const combined = await all('admin/report', { ...report, panel: 'stats' });
    assert.deepEqual(combined.rows, []);
    assert.deepEqual(combined.events, []);
    assert.deepEqual(combined.breakdown, []);
    assert.equal(combined.comparison.length, 2);
    const previous = (await local('admin/report', report)).totals;
    assert.equal(combined.totals.coupons, previous.coupons + 1);
    assert.equal(combined.totals.people, previous.people);
    assert.equal(combined.totals.views, previous.views + 1);
    assert.equal(combined.totals.credited, previous.credited + 7);
    assert.equal(combined.totals.recipients, previous.recipients);
    for (const [field, key] of [
      ['visits', 'views'],
      ['claims', 'coupons'],
      ['used', 'used'],
      ['credited', 'credited'],
    ])
      assert.equal(
        combined.daily.reduce((n, d) => n + d[field], 0),
        combined.totals[key],
        field,
      );
    const filtered = await all('admin/report', {
      ...report,
      panel: 'coupons',
      search: nyPass.code,
      filter: 'used',
    });
    assert.equal(filtered.rows.length, 1);
    assert.equal(filtered.rows[0].campaign, 'newyear');
    assert.equal(filtered.totals, undefined);
    assert.ok(
      (await all('admin/report', { ...report, panel: 'activity' })).events.some(
        (h) => h.campaign === 'newyear',
      ),
    );
    console.log('PASS admin overview, scope isolation, unique accounts, browser deduplication and credits');
    assert.ok((await local('admin/report', report)).rows.every((r) => r.days !== 7));
    assert.equal((await root`select sum(amount)::int d from gift.credits where account=${account}`)[0].d, 37);
    const cutoff = Date.parse('2027-01-08T00:00:00+08:00');
    assert.equal(phaseAt(cutoff - 1, 'newyear'), 'claim');
    now = cutoff;
    assert.equal(phaseAt(now, 'newyear'), 'redeem');
    await resetCooldown();
    const late = client('newyear');
    const lateId = await late('send', { phone: phones[8] });
    await late('verify', { phone: phones[8], id: lateId.id, token }, 404);
    assert.equal((await ny('status')).pass.code, nyPass.code);
    // Two due events for the same account must serialize on the membership ledger.
    const dual = accounts.get(phones[8]);
    assert.equal((await root`select count(*)::int n from gift.coupons where account=${dual}`)[0].n, 0);
    await root`insert into gift.coupons(campaign,account,code,channel,days,due_at,requested_by)
       values('christmas',${dual},'legacy-due','direct',10,now(),'self'),
             ('newyear',${dual},'new-due','direct',7,now(),'self')`;
    const queueDb = postgres(url, { max: 4 });
    try {
      const queue = activation(queueDb, Date.now);
      await Promise.all([
        queue.deliver(dual, 'christmas'),
        queue.deliver(dual, 'newyear'),
        queue.deliver(dual, 'newyear'),
      ]);
      const [balance] =
        await root`select count(*)::int n,extract(epoch from max(ends_at)-min(starts_at))::int seconds from membership_entitlement_segments where account_id=${dual}`;
      assert.equal(balance.n, 2);
      assert.equal(balance.seconds, 17 * 86400);
    } finally {
      await queueDb.end();
    }
    console.log('PASS independent New Year coupon, booking, stacking, restricted reports, closed claims');
    admin = false;
    await manager('admin/report', report, 403);
    now = Date.parse('2027-12-31T16:00:00Z');
    assert.equal(phaseAt(now - 1), 'redeem');
    await a('send', { phone: phones[0] }, 409);
    console.log(
      'PASS OTP intent, replay, same-account recovery, old friend race, cap, channels, admin permissions, booking, redemption, pause/resume, top-up, rollback, time boundaries',
    );
  } finally {
    await app.close();
    await authDb.onModuleDestroy();
    await root.end();
  }
}

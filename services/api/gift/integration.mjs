import postgres from 'postgres';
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
for (let i = 0; i < 2; i++) await root.unsafe(readFileSync('gift/001-gift.sql', 'utf8'));
await root`alter role icao_gift login`;
const phones = ['13800000001', '13800000002', '13800000003', '13800000004', '13800000005'];
const ids = new Map();
for (const n of phones) {
  const id = randomUUID(),
    uid = randomUUID();
  await root`insert into auth.users(id,phone) values(${uid},${'86' + n})`;
  await root`insert into public.accounts(id) values(${id})`;
  await root`insert into public.account_identities(auth_user_id,account_id) values(${uid},${id})`;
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
let now = Date.parse('2026-12-24T08:44:00Z');
let admin = true;
let upstreamCalls = 0;
const giftPassword = randomUUID();
const app = buildGift({
  dir,
  origin,
  url,
  otp,
  now: () => now,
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
if (process.argv[2] === 'preview') {
  await app.listen({ port: 18769, host: '127.0.0.1' });
  console.log('fixture preview listening');
} else {
  try {
    const music = await app.inject({ method: 'GET', url: '/snowflight.mp3' });
    assert.equal(music.statusCode, 200);
    assert.equal(music.headers['content-type'], 'audio/mpeg');
    assert.deepEqual(music.rawPayload, readFileSync(resolve(dir, 'snowflight.mp3')));
    const client = () => {
      const jar = {};
      return async (path, payload = {}, expected = 200) => {
        const res = await app.inject({
          url: '/api/' + path,
          method: 'POST',
          headers: {
            origin,
            'x-gift': '1',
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
      code: pass.code,
      action: 'redeem',
      reason: '核对',
      revision: pass.revision,
      last4: pass.phone.slice(-4),
    };
    await manager('admin/change', change, 409);
    now = Date.parse('2026-12-31T16:00:00Z');
    assert.equal(phaseAt(now - 1), 'claim');
    await win('invite', { phone: phones[4] }, 409);
    await manager('admin/change', { ...change, last4: '9999' }, 409);
    const previousCalls = upstreamCalls;
    await local('admin/login', localLogin);
    await local('admin/change', change);
    const audit = await local('admin/history', { code: pass.code });
    assert.equal(audit[0].actor, 'gift');
    assert.equal(upstreamCalls, previousCalls);
    await manager('admin/change', change, 409);
    assert.ok((await win('status')).pass.redeemed);
    await manager('admin/change', { ...change, action: 'undo', revision: change.revision + 1 });
    assert.equal((await manager('admin/history', { code: pass.code })).length, 2);
    await win('logout');
    assert.equal((await win('status')).pass, null);
    await win('send', { phone: win === a ? phones[0] : phones[1] }, 429);
    await root`update public.phone_otp_intents set provider_completed_at=now()-interval '90 seconds'`;
    assert.equal((await login(win, win === a ? phones[0] : phones[1])).code, pass.code);
    admin = false;
    await manager('admin/report', report, 403);
    now = Date.parse('2027-12-31T16:00:00Z');
    assert.equal(phaseAt(now - 1), 'redeem');
    await a('send', { phone: phones[0] }, 409);
    console.log(
      'PASS OTP intent, replay, same-account recovery, old friend race, cap, channels, admin permissions, redemption, rollback, time boundaries',
    );
  } finally {
    await app.close();
    await authDb.onModuleDestroy();
    await root.end();
  }
}

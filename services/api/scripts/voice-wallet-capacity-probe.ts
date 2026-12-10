/** Opt-in local PostgreSQL wallet/renewal probe. No environment file or external
 * provider is read. Synthetic identities only; random loopback ports; durability on.
 * Usage (from services/api): pnpm exec tsx scripts/voice-wallet-capacity-probe.ts [output.json]
 * This measures wallet/service behavior, not audio, HTTP/JWT verification or vendor capacity.
 */
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { CURRENT_AI_CONSENT_POLICY_VERSION } from '@icao/contracts';
import { VOICE_BILLING_POLICY } from '@icao/contracts/voice-practice';
import { VoiceMeter } from '../src/voice-study/voice-meter';
import { VoiceAuthorizationMonitor } from '../src/voice-study/voice-authorization';
import { VoiceBillingService } from '../src/voice-study/voice-billing.service';
import { SessionSecurityService } from '../src/auth/session-security.service';
import { AiService } from '../src/ai/ai.service';
import { AiUsageRulesService } from '../src/commerce/ai-usage-rules.service';
import { AiAllowanceService } from '../src/commerce/ai-allowance.service';
import { PersistentCommerceBenefitsService } from '../src/commerce/persistent-commerce-benefits.service';
import { INITIAL_AI_RULE_ID } from '../src/commerce/ai-allowance-domain';
import * as schema from '../src/database/schema';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const percentile = (values: number[], p: number) => Number([...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))]?.toFixed(2));
async function main() {
  const root = mkdtempSync(join(tmpdir(), 'icao-voice-wallet-'));
  const data = join(root, 'data');
  let started = false;
  let client: ReturnType<typeof postgres> | undefined;
  const meters: VoiceMeter[] = [], monitors: VoiceAuthorizationMonitor[] = [];
  let monitorTimer: ReturnType<typeof setInterval> | undefined;
  const eventLoop = monitorEventLoopDelay({ resolution: 10 });
  // Only influences isolated service behavior; no runtime environment is sourced.
  process.env.ICAO_DATA_ENVIRONMENT = 'production';
  try {
    const port = await new Promise<number>((accept, reject) => {
      const listener = createServer();
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', () => {
        const address = listener.address();
        if (!address || typeof address === 'string') return reject(new Error('local_port_unavailable'));
        listener.close(error => error ? reject(error) : accept(address.port));
      });
    });
    execFileSync('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', data, '-o', `-h 127.0.0.1 -k ${root} -p ${port}`, '-w', 'start'], { stdio: 'ignore' });
    started = true;
    client = postgres({ host: '127.0.0.1', port, username: 'postgres', database: 'postgres', max: 5, prepare: false, onnotice: () => {} });
    await client.unsafe(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_admin;
      GRANT USAGE, CREATE ON SCHEMA public TO supabase_admin;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, phone text);
      CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL);
      CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text NOT NULL,public boolean NOT NULL,file_size_limit bigint,allowed_mime_types text[]);`);
    const migrations = readdirSync('drizzle').filter(name => /^00\d\d_.*\.sql$/u.test(name)).sort();
    for (const file of migrations) await client.unsafe(readFileSync(join('drizzle', file), 'utf8').replaceAll('--> statement-breakpoint', ''));
    const [settings] = await client`select current_setting('fsync') as fsync, current_setting('synchronous_commit') as synchronous_commit, current_setting('full_page_writes') as full_page_writes`;
    assert.equal(settings?.fsync, 'on'); assert.equal(settings?.synchronous_commit, 'on'); assert.equal(settings?.full_page_writes, 'on');
    let statements = 0;
    const db = drizzle(client, { schema, logger: { logQuery: () => { statements++; } } });
    const database = { db } as never;
    const rules = new AiUsageRulesService();
    const allowance = new AiAllowanceService(rules);
    const benefits = new PersistentCommerceBenefitsService(allowance, rules);
    const billing = new VoiceBillingService(database, allowance, benefits);
    const ai = new AiService(database, {} as never, {} as never, benefits);
    const security = new SessionSecurityService(database);
    const accounts = Array.from({ length: 100 }, () => ({ id: randomUUID(), sessionId: randomUUID() }));
    await client`insert into auth.users ${client(accounts.map(account => ({ id: account.id })), 'id')}`;
    await client`insert into auth.sessions ${client(accounts.map(account => ({ id: account.sessionId, user_id: account.id })), 'id', 'user_id')}`;
    await db.insert(schema.accounts).values(accounts.map(a => ({ id: a.id })));
    const begin = new Date(Date.now() - 60_000), end = new Date(Date.now() + 86_400_000);
    const orders = accounts.map(a => ({ id: randomUUID(), environment: 'production', channel: 'apple_app_store', externalOrderId: randomUUID(), accountId: a.id,
      originalAccountId: a.id, productKey: 'membership_93d_v1', externalProductId: 'com.readyoufife.ios.membership.93d.v1', durationDays: 93,
      aiPointRuleVersion: 'ai-weekly-v1', aiUsageRuleVersionId: INITIAL_AI_RULE_ID, membershipGrantSource: 'purchase_discovery',
      membershipEffectiveAt: begin, membershipContributionMs: end.getTime() - begin.getTime(), purchasedAt: begin }));
    await db.insert(schema.commerceOrders).values(orders);
    await db.insert(schema.membershipEntitlementSegments).values(orders.map(order => ({ environment: 'production', accountId: order.accountId, orderId: order.id, revision: 1, startsAt: begin, endsAt: end })));
    await db.insert(schema.aiConsentAuthorities).values(accounts.map(a => ({ userId: a.id, policyVersion: CURRENT_AI_CONSENT_POLICY_VERSION, active: true, revision: 1, updatedAt: begin })));
    await db.insert(schema.aiConsents).values(accounts.map(a => ({ userId: a.id, policyVersion: CURRENT_AI_CONSENT_POLICY_VERSION, acceptedAt: begin, revision: 1 })));
    const balances = async () => Promise.all(accounts.map(a => db.transaction(tx => allowance.summary(tx, a.id, 'production'))));
    const before = await balances();
    const grants = await Promise.all(accounts.map(a => ai.admitOperation(a.id)));
    const quotes = await Promise.all(accounts.map(a => billing.authorize(a.id, 'production', VOICE_BILLING_POLICY.version, 20)));
    assert(quotes.every(q => q.metered && q.pointsPerMinute === 20));
    const debitTimes: number[] = [], renewalTimes: number[] = [];
    const renewalCount = Array.from({ length: 100 }, () => 0);
    const failures: Record<string, number> = {};
    let peakRss = process.memoryUsage().rss;
    monitorTimer = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 100);
    eventLoop.enable(); statements = 0;
    const cpuStart = process.cpuUsage(), phaseStart = performance.now();
    accounts.forEach((account, index) => {
      let meter: VoiceMeter;
      const stop = (code: string) => { failures[code] = (failures[code] ?? 0) + 1; meter.stop(); authority.stop(); };
      const authority = new VoiceAuthorizationMonitor(async () => {
        const at = performance.now();
        // JWT verifier is deliberately outside this probe; session revocation
        // and both consent renewal transactions use the real database services.
        await security.assertActive({ sessionId: account.sessionId } as never);
        grants[index] = await ai.renewOperationGrant(account.id, grants[index]!);
        renewalCount[index]!++;
        renewalTimes.push(performance.now() - at);
      }, () => stop('authorization_failed'));
      meter = new VoiceMeter(async (sequence, open) => {
        const at = performance.now();
        await billing.charge(account.id, 'production', `probe:${account.id}:${sequence}`, open, 20, quotes[index]!.ruleVersion);
        debitTimes.push(performance.now() - at);
      }, stop);
      meters.push(meter); monitors.push(authority);
    });
    await Promise.all(meters.map(meter => meter.start()));
    await sleep(35_000);
    meters.forEach(meter => meter.stop()); monitors.forEach(monitor => monitor.stop());
    await sleep(5_100); // Let an already pending debit finish or hit its existing deadline.
    const phaseMs = performance.now() - phaseStart;
    const phaseStatements = statements, cpu = process.cpuUsage(cpuStart);
    const after = await balances();
    assert.deepEqual(failures, {});
    assert(renewalCount.every(count => count >= 1));
    const rows = await db.select().from(schema.aiPointReservations);
    assert(rows.every(row => row.status === 'settled' && row.points === 1));
    accounts.forEach((account, index) => {
      const count = rows.filter(row => row.accountId === account.id).length;
      assert.equal(before[index]!.available - after[index]!.available, count);
      assert.equal(meters[index]!.pointsCharged, count);
    });
    const settledBeforeWait = rows.length;
    await sleep(3_100);
    assert.equal((await db.select().from(schema.aiPointReservations)).length, settledBeforeWait);

    // Replay and cancellation use the real wallet and ledger; no callback can
    // bypass ownership or make an uncommitted transaction count as a debit.
    const account = accounts[0]!;
    const balance = () => db.transaction(tx => allowance.summary(tx, account.id, 'production'));
    const duplicateBefore = (await balance()).available;
    await Promise.all([0, 1].map(() => billing.charge(account.id, 'production', 'probe-duplicate', () => true, 20, quotes[0]!.ruleVersion)));
    assert.equal((await balance()).available, duplicateBefore - 1);
    let checks = 0;
    await assert.rejects(billing.charge(account.id, 'production', 'probe-cancelled', () => ++checks === 1, 20, quotes[0]!.ruleVersion), /voice_session_closed/);
    assert.equal((await balance()).available, duplicateBefore - 1);
    assert.equal((await db.select().from(schema.aiPointReservations).where(eq(schema.aiPointReservations.operationId, 'probe-cancelled'))).length, 0);
    // Model a short/disconnected transport while the charge is awaiting the
    // same advisory wallet lock; socket heartbeat behavior is tested separately.
    let locked!: () => void;
    const acquired = new Promise<void>(resolve => { locked = resolve; });
    const holder = db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`account:${account.id}`}, 0))`);
      locked(); await sleep(200);
    });
    await acquired;
    const shortFailures: string[] = [];
    const short = new VoiceMeter((sequence, open) => billing.charge(account.id, 'production', `probe-short:${sequence}`, open, 20, quotes[0]!.ruleVersion), code => { shortFailures.push(code); });
    meters.push(short);
    const shortStart = short.start(); await sleep(20); short.stop();
    await holder; await shortStart;
    assert.equal((await balance()).available, duplicateBefore - 1);
    assert.equal((await db.select().from(schema.aiPointReservations).where(sql`${schema.aiPointReservations.operationId} like 'probe-short:%'`)).length, 0);
    assert.equal(short.canForward, false);

    const depleted = accounts[1]!;
    // Exhaust through real reservations/settlements, retaining the database's
    // ledger conservation triggers rather than changing a balance by hand.
    const depletedBalance = await db.transaction(tx => allowance.summary(tx, depleted.id, 'production'));
    for (let index = 0; index < depletedBalance.available; index++) {
      await billing.charge(depleted.id, 'production', `probe-drain:${index}`, () => true, 20, quotes[1]!.ruleVersion);
    }
    let depletedFailure = '';
    const empty = new VoiceMeter((sequence, open) => billing.charge(depleted.id, 'production', `probe-empty:${sequence}`, open, 20, quotes[1]!.ruleVersion), code => { depletedFailure = code; });
    meters.push(empty); await empty.start();
    assert.equal(depletedFailure, 'insufficient_ai_points'); assert.equal(empty.canForward, false); assert.equal(empty.pointsCharged, 0);
    await db.insert(schema.accountSessionRevocations).values({ sessionId: accounts[2]!.sessionId, userId: accounts[2]!.id });
    await assert.rejects(security.assertActive({ sessionId: accounts[2]!.sessionId } as never), /session_revoked/);
    await ai.revokeConsent(accounts[3]!.id);
    await assert.rejects(ai.renewOperationGrant(accounts[3]!.id, grants[3]!), /ai_consent_required/);

    const report = {
      scope: 'local-real-postgresql-wallet-and-renewal', at: new Date().toISOString(),
      sourceSha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      probeSha256: createHash('sha256').update(readFileSync(resolve('scripts/voice-wallet-capacity-probe.ts'))).digest('hex'),
      syntheticAccounts: 100, maxDatabaseConnections: 5, databaseDurability: settings, migrationFiles: migrations.length,
      sustainedSeconds: 35, phaseMs: Math.round(phaseMs), pointsPerMinute: 20,
      committedDebits: rows.length, renewalChecks: renewalTimes.length, minRenewalsPerAccount: Math.min(...renewalCount),
      debitLatencyMs: { p50: percentile(debitTimes, .5), p95: percentile(debitTimes, .95), p99: percentile(debitTimes, .99), max: Math.round(Math.max(...debitTimes)) },
      renewalLatencyMs: { p50: percentile(renewalTimes, .5), p95: percentile(renewalTimes, .95), p99: percentile(renewalTimes, .99), max: Math.round(Math.max(...renewalTimes)) },
      failures, statements: phaseStatements, nodeCpuMs: Math.round((cpu.user + cpu.system) / 1000), nodePeakRssMiB: Math.round(peakRss / 1024 / 1024),
      eventLoopP99Ms: Number((eventLoop.percentile(99) / 1e6).toFixed(2)), hostLogicalCpus: cpus().length,
      checks: { perAccountLedgerMatches: true, stoppedMetersMakeNoFurtherDebits: true, duplicateOperationDebitsOnce: true,
        cancelledTransactionRollsBack: true, disconnectedDuringLockWaitDoesNotDebit: true, insufficientBalanceStops: true,
        revokedSessionRejected: true, revokedConsentRejected: true },
      realProvider: false, realAudioTransport: false, realJwtVerifier: false, realStorage: false, realWallet: true,
      externalPaidCalls: 0, extraCostCny: 0,
      limits: ['Local hardware, not ECS capacity', '35 seconds at 20 points/minute; not 120 points/minute or 20-minute endurance',
        'JWT verification, audio transport, Storage and review inference are outside this probe',
        'No 100-user real-provider or physical-device verification'],
    };
    const output = resolve(process.argv[2] ?? '.generated/voice-wallet-capacity.json');
    mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    meters.forEach(meter => meter.stop()); monitors.forEach(monitor => monitor.stop());
    clearInterval(monitorTimer); eventLoop.disable();
    if (client) await client.end({ timeout: 5 });
    if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
    rmSync(root, { recursive: true, force: true });
  }
}
void main().catch(error => {
  const cause = error?.cause;
  console.error(cause?.code ? JSON.stringify({ code: cause.code, message: cause.message, constraint: cause.constraint_name }) : error instanceof Error ? error.message : 'wallet_probe_failed');
  process.exitCode = 1;
});

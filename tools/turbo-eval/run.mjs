import { readFileSync, lstatSync, mkdirSync, rmdirSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { cases } from '../ai-review/cases.mjs';
import { boundaries } from './boundaries.mjs';
import { bankTests, blindTests, spokenTargets } from './bank.mjs';
import { checkObservation } from '../ai-review/check.mjs';
import { fixtureRequest } from './fixtures.mjs';

// Keep reservations outside the checkout and across restarts. No automatic replay after a timeout.
// Upper estimate in millionths of a yuan; charge every input token at the higher audio rate.
const directory = join(homedir(), '.config/icao-app');
const ledger = join(directory, 'turbo-eval-20261216.json');
const cap = 20_000_000;
const reserve = 1_600_000; // covers >32k input tokens + 2k output per bounded fixture
const output = fileURLToPath(new URL('../../.generated/ai-review/turbo/', import.meta.url));
export function estimate(usage) {
  const { prompt_tokens: input, completion_tokens: generated } = usage ?? {};
  if (!Number.isSafeInteger(input) || input <= 0 || !Number.isSafeInteger(generated) || generated < 0
    || input > 32768 || generated > 2048 || usage.total_tokens !== input + generated) throw new Error('unknown_usage');
  return input * 45 + generated * 15;
}
export function reserveRun(rows, id) {
  if (rows.some(item => item.id === id || !Number.isSafeInteger(item.bound) || item.bound < 0 || (item.bound === 0 && item.rejected !== 'ModelNotOpen'))) throw new Error('duplicate_or_unknown_charge');
  if (rows.reduce((sum, row) => sum + row.bound, reserve) > cap) throw new Error('budget_limit');
  rows.push({ id, bound: reserve, time: new Date().toISOString() });
}
function persist(rows) {
  writeFileSync(ledger + '.new', JSON.stringify(rows, null, 2), { mode: 0o600, flag: 'wx' });
  renameSync(ledger + '.new', ledger);
}
function key() {
  const path = join(directory, 'ark-test.key');
  const stat = lstatSync(path);
  if (!stat.isFile() || (stat.mode & 0o077) || stat.uid !== process.getuid()) throw new Error('insecure_key_file');
  const token = readFileSync(path, 'utf8').trim();
  if (!/^[a-zA-Z0-9_-]{28,150}$/.test(token)) throw new Error('invalid_key');
  return token;
}
async function evaluate(test, rows, round) {
  const request = fixtureRequest(test);
  const id = round + '-' + test.id;
  const path = join(output, id + '.json');
  if (rows.some(item => (item.id === id || item.testId === id) && item.done && existsSync(path))) {
    console.log('cached', id);
    return;
  }
  const token = key();
  const attempt = rows.filter(item => item.testId === id && item.rejected === 'ModelNotOpen').length;
  if (attempt >= 4) throw new Error('model_activation_pending');
  reserveRun(rows, attempt ? id + '-retry' + attempt : id);
  const entry = rows.at(-1);
  entry.testId = id;
  persist(rows);
  const start = Date.now();
  const response = await fetch('https://ark.cn-beijing.volces.com/api/v3/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(75000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(request),
  });
  const payload = await response.json();
  if (!response.ok) {
    const code = String(payload.error?.code ?? 'unknown');
    if (response.status === 404 && code === 'ModelNotOpen' && !payload.usage) {
      Object.assign(entry, { bound: 0, rejected: code });
      persist(rows);
      console.log('rejected before inference', id, code);
      await delay((attempt + 1) * 1000);
      return evaluate(test, rows, round);
    }
    throw new Error('Ark ' + response.status + ' ' + (/^[a-zA-Z0-9_.-]{1,100}$/.test(code) ? code : 'unknown'));
  }
  const elapsedMs = Date.now() - start;
  const bound = estimate(payload.usage);
  const choice = payload.choices?.[0];
  const result = JSON.parse(choice?.message?.content);
  if (choice.finish_reason !== 'stop') throw new Error('incomplete_output');
  const failures = test.blind ? (result.answer && Array.isArray(result.heard) ? [] : ['blind_shape'])
    : checkObservation(test, result);
  const summary = { id, elapsedMs, bound, failures };
  writeFileSync(path, JSON.stringify({ ...summary, usage: payload.usage, model: payload.model, result }, null, 2), { flag: 'wx', mode: 0o600 });
  Object.assign(entry, { bound, done: true });
  persist(rows);
  console.log(JSON.stringify(summary));
}

async function run() {
  const [, , mode, round, ...ids] = process.argv;
  const variants = [...bankTests, ...boundaries, ...cases.filter(item => item.module === 'sentences900' && item.audioText)]
    .flatMap(item => ['compare', 'guided', 'balanced', 'annotated'].map(contrast => ({ ...item, contrast, id: contrast + '-' + item.id })));
  const chosen = ids.length ? ids.map(id => [...cases, ...bankTests, ...blindTests, ...spokenTargets, ...variants].find(item => item.id === id)) : cases;
  if (chosen.includes(undefined)) throw new Error('unknown_fixture');
  if (mode !== '--live') {
    for (const test of chosen) fixtureRequest(test);
    console.log('Prepared offline:', chosen.length);
    return;
  }
  if (!ids.length || !/^r[1-9][0-9]?$/.test(round)) throw new Error('explicit_round_and_cases_required');
  mkdirSync(output, { recursive: true });
  mkdirSync(ledger + '.lock', { mode: 0o700 });
  try {
    const rows = existsSync(ledger) ? JSON.parse(readFileSync(ledger, 'utf8')) : [];
    if (new Set(ids).size !== ids.length) throw new Error('duplicate_case');
    // Only fixed fixtures may run here. Reserve synchronously before each fetch.
    while (chosen.length) {
      const available = cap - rows.reduce((sum, row) => sum + row.bound, 0);
      const group = chosen.splice(0, Math.max(1, Math.min(3, Math.floor(available / reserve))));
      const runs = await Promise.allSettled(group.map(test => evaluate(test, rows, round)));
      const failed = runs.find(item => item.status === 'rejected');
      if (failed) throw failed.reason;
    }
  } finally {
    rmdirSync(ledger + '.lock');
  }
}
if (import.meta.main) {
  try { await run(); } catch (error) {
    console.error(/^[A-Za-z0-9_. -]{1,120}$/.test(error.message) ? error.message : 'evaluation_failed');
    process.exitCode = 1;
  }
}

// Offline rerun of the recorded evaluation. Consumes no model calls or API keys.
import { readdirSync, readFileSync } from 'node:fs';
import { bankTests, spokenTargets } from './bank.mjs';
import { checkObservation } from '../ai-review/check.mjs';

const root = new URL('../../.generated/ai-review/turbo/', import.meta.url);
const data = readdirSync(root).filter(name => name.endsWith('.json'))
  .map(file => JSON.parse(readFileSync(new URL(file, root), 'utf8')));
const lookup = new Map(data.map(d => [d.id, d]));

function statistics(rows) {
  const times = rows.map(row => row.elapsedMs).sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(times.length * p) - 1];
  return { n: rows.length, p50ms: percentile(.5), p95ms: percentile(.95) };
}

for (const round of ['r6-', 'r7-compare-', 'r8-guided-', 'r9-balanced-', 'r10-balanced-', 'r11-annotated-', 'r12-']) {
  for (const group of ['bank-', 'swap-']) {
    const checks = round === 'r12-' ? spokenTargets.filter(test => test.id.startsWith('spoken-' + group))
      : bankTests.filter(test => test.id.startsWith(group) && (round === 'r11-annotated-'
      ? test.input.question.includes('(') : !test.annotated && test.holdout === round.startsWith('r10-')));
    const rows = checks.map(test => lookup.get(round + test.id));
    const failures = checks.flatMap((test, i) => {
      const flags = rows[i] ? checkObservation(test, rows[i].result) : ['missing_response'];
      return flags.length ? [test.id + '=' + flags.join(',')] : [];
    });
    const found = rows.filter(Boolean);
    const flagged = found.filter(item => item.result.issues?.length > 0);
    console.log(round + group, { ...statistics(found), flagged: flagged.length, passed: checks.length - failures.length, failures });
  }
}
const estimate = data.reduce((sum, row) => {
  const usage = row.usage;
  const audio = usage.prompt_tokens_details?.audio_tokens ?? (row.id.includes('overall') ? 0 : usage.prompt_tokens);
  return sum + usage.prompt_tokens * 3 + audio * 42 + usage.completion_tokens * 15;
}, 0);
console.log('All recorded calls', statistics(data), { estimatedCnyNoDiscount: estimate / 1e6,
  upperCny: data.reduce((sum, row) => sum + row.bound, 0) / 1e6 });

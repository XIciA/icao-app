import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { voiceIndex } from './natural-voice-index.mjs';
const hash = s => createHash('sha256').update(s).digest('hex');
const input = ['runway', 'hold short of'].map(normalized => ({ normalized, id: hash(normalized) }));
const checksum = hash('sample');
const qa = Object.fromEntries(input.map(({ id }) => [id, { checksum, size: 6, duration: 1.5 }]));
const sent = new Set([checksum]);
const bytes = () => Buffer.from('sample');
test('stable order and deduplication of repeated plans', () => {
  const a = voiceIndex(input, qa, [sent, sent], bytes);
  const b = voiceIndex([...input, ...input].reverse(), qa, [sent, sent], bytes);
  assert.deepEqual(a, b);
  assert.equal(a.index.length, 272);
  assert.equal(a.index.slice(0, 64), input.map(i => i.id).sort()[0]);
});
test('unverified, corrupt or mismatched assets cannot ship', () => {
  assert.throws(() => voiceIndex(input, qa, [sent, new Set()], bytes));
  assert.throws(() => voiceIndex(input, qa, [sent, sent], () => Buffer.from('broken')));
  assert.throws(() => voiceIndex(input.slice(1), qa, [sent, sent], bytes));
  assert.throws(() => voiceIndex([{...input[0], normalized: 'other'}], qa, [sent, sent], bytes));
});

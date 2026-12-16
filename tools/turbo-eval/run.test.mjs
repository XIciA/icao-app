import { Buffer } from "node:buffer";
import test from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../ai-review/cases.mjs';
import { requestFor } from './fixtures.mjs';
import { estimate, reserveRun } from './run.mjs';

test('submit only task data and binary media, no ground truth, filenames or audio script', () => {
  for (const item of cases) {
    const wav = item.audioText ? Buffer.from('fixture recording') : undefined;
    const image = item.input.imageId ? Buffer.from('fixture image') : undefined;
    const body = requestFor(item, { wav, image });
    const { imageId, ...data } = item.input;
    const parts = body.messages[1].content;
    assert.deepEqual(JSON.parse(parts[0].text), data);
    assert.equal(parts.length, 1 + Number(Boolean(wav)) + Number(Boolean(image)));
    if (wav) {
      assert.ok(!JSON.stringify(parts).includes(item.audioText));
      assert.equal(parts.at(-1).input_audio.data, wav.toString('base64'));
    }
    if (image) assert.ok(!JSON.stringify(body).includes(imageId));
    if (wav || image) assert.throws(() => requestFor(item), /fixture_media_mismatch/);
  }
});

test('round budget includes failures, refuses duplicates and fails closed on incomplete usage', () => {
  const rows = [];
  for (let i = 0; i < 12; i++) reserveRun(rows, String(i));
  assert.throws(() => reserveRun(rows, '4'), /duplicate/);
  assert.throws(() => reserveRun(rows, '13'), /budget_limit/);
  assert.throws(() => estimate(undefined), /unknown_usage/);
  assert.throws(() => estimate({ prompt_tokens: 4, completion_tokens: 1, total_tokens: 6 }), /unknown_usage/);
  assert.equal(estimate({ prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 }), 195);
  assert.ok(estimate({ prompt_tokens: 32768, completion_tokens: 2048, total_tokens: 34816 }) < rows[0].bound);
});

test('blind controls hide both question and expected values, pairs change only the reference', async () => {
  const { bankTests, blindTests } = await import('./bank.mjs');
  const wav = Buffer.from('fixture audio');
  assert.equal(blindTests.length, 23);
  for (const [index, blind] of blindTests.entries()) {
    const pair = bankTests.slice(index * 2, index * 2 + 2);
    assert.notEqual(pair[0].input.question, pair[1].input.question);
    assert.ok(pair.every(item => item.bankAudio === blind.bankAudio));
    assert.equal(requestFor(blind, { wav }).messages[1].content[1].text, '{}');
    const bodies = pair.map(item => requestFor({ ...item, contrast: 'balanced' }, { wav }));
    assert.equal(bodies[0].messages[0].content, bodies[1].messages[0].content);
    assert.deepEqual(bodies[0].messages[1].content[0], bodies[1].messages[1].content[0]);
    for (const body of bodies) assert.ok(!JSON.stringify(body).includes(blind.bankAudio));
  }
});

test('the pronunciation notes are removed only from the eight selected pairs', async () => {
  const { bankTests, spokenTargets } = await import('./bank.mjs');
  assert.equal(spokenTargets.length, 16);
  assert.equal(new Set(spokenTargets.map(item => item.bankAudio)).size, 8);
  for (const item of spokenTargets) {
    const original = bankTests.find(row => item.id === 'spoken-' + row.id);
    assert.match(original.input.question, /\(/);
    assert.doesNotMatch(item.input.question, /[()]/);
    assert.equal(item.bankAudio, original.bankAudio);
    assert.deepEqual(item.expected, original.expected);
  }
});

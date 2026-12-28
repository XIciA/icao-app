import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha = value => createHash('sha256').update(value).digest('hex');
const digest = /^[a-f0-9]{64}$/;

// Only ship a reference when the same immutable object has been read back in
// both environments. Old clients continue to use the original pronunciation URL.
export function voiceIndex(plan, verified, environments, getBytes) {
  const required = new Set();
  for (const { id, normalized } of plan) {
    if (!normalized?.trim() || id !== sha(normalized)) throw Error('Invalid pronunciation input');
    required.add(id);
  }
  if (!required.size || required.size !== Object.keys(verified).length || environments.length !== 2) {
    throw Error('Incomplete voice release');
  }
  const parts = [];
  for (const id of [...required].sort()) {
    const file = verified[id];
    if (!file || !digest.test(file.checksum) || !environments.every(e => e.has(file.checksum))) {
      throw Error('Missing verified audio for ' + id);
    }
    const bytes = getBytes(id);
    if (file.size !== bytes.length || file.size < 1 || file.size > 0xffffffff ||
        sha(bytes) !== file.checksum || !(file.duration > 0)) throw Error('Invalid audio for ' + id);
    parts.push(id + file.checksum + file.size.toString(16).padStart(8, '0'));
  }
  const index = parts.join('');
  return { revision: sha(index), index };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , folder, mode, target] = process.argv;
  if (!folder || !['--snapshot', '--publish'].includes(mode) || (mode === '--publish' && !target)) {
    throw Error('Usage: node tools/natural-voice-index.mjs <validated-release-dir> --snapshot | --publish <web-root>');
  }
  const dir = resolve(folder);
  const read = name => readFileSync(join(dir, name), 'utf8');
  const snapshot = mode === '--snapshot';
  if ((!snapshot && JSON.parse(read('pending.json')).length) || Object.keys(JSON.parse(read('rejected.json'))).length) {
    throw Error('Resolve pending or failed QA items first');
  }
  const plan = readdirSync(dir).filter(f => f.endsWith('.plan.json')).flatMap(f => JSON.parse(read(f)));
  const verified = JSON.parse(read('verified.json'));
  const sent = ['test', 'production'].map(env => new Set(read(env + '.delivered').trim().split(/\s+/)));
  // Ship a self-contained baseline. Do not reference any unpublished files,
  // even while a newer batch is in flight or undergoing a second review.
  const rows = snapshot ? Object.fromEntries(Object.entries(verified).filter(([, file]) =>
    sent.every(e => e.has(file.checksum)))) : verified;
  const release = voiceIndex(
    snapshot ? plan.filter(row => rows[row.id]) : plan, rows, sent,
    id => readFileSync(join(dir, 'validated', id + '.mp3')),
  );
  const { revision, index } = release;
  const count = index.length / 136;
  if (count > 32768) throw Error('Too many records');
  if (snapshot) {
    writeFileSync(new URL('../src/features/vocabulary/natural-voice-index.json', import.meta.url), JSON.stringify(release) + '\n');
  } else {
    const out = join(resolve(target), 'learning-voice');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, revision + '.json'), JSON.stringify(index) + '\n');
    writeFileSync(join(out, 'v1.json'), JSON.stringify({ revision, count }) + '\n');
  }
  console.log({ revision, count });
}

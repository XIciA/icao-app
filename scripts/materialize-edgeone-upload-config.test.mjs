import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const entry = '/_expo/static/js/web/index-aabb.js';
const assets = '/assets/node_modules/.pnpm/router@1/node_modules/router/';
const script = 'scripts/materialize-edgeone-upload-config.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'edgeone-test-'));
  t.after(() => rm(root, { recursive: true }));
  const put = async (path, body) => {
    await mkdir(join(root, dirname(path)), { recursive: true });
    await writeFile(join(root, path), body);
  };
  await put('/index.html', `<script src="${entry}"></script>`);
  await put(entry, `const a="${assets}back.1234.png",b="/assets/book.png";`);
  await put(assets + 'back.1234.png', 'original');
  return {
    put,
    read: (path) => readFile(join(root, path), 'utf8'),
    build: () => promisify(execFile)(process.execPath, [script, root]),
  };
}

test('moves Metro resources and scale variants, rotating only the affected entry URL', async (t) => {
  const { read, put, build } = await fixture(t);
  await put(assets + 'back.1234@2x.png', 'scaled');
  const expected = (await read(entry)).replace(assets, '/assets/vendor/');
  const digest = createHash('sha256').update(expected).digest('hex').slice(0, 32);
  const next = entry.replace('aabb', digest);
  await build();
  await build();
  assert.equal(await read('index.html'), `<script src="${next}"></script>`);
  assert.equal(await read(next), expected);
  assert.equal(await read('/assets/vendor/back.1234.png'), 'original');
  assert.equal(await read('/assets/vendor/back.1234@2x.png'), 'scaled');
  await assert.rejects(read(entry), { code: 'ENOENT' });
});

test('rejects missing resources and ambiguous names before moving any files', async (t) => {
  const { read, put, build } = await fixture(t);
  await put(entry, `const a="${assets}missing.ttf";`);
  await assert.rejects(build(), /edgeone_asset_missing/);
  await put('/assets/node_modules/other/back.1234.png', 'collision');
  await assert.rejects(build(), /edgeone_asset_conflict/);
  assert.equal(await read(assets + 'back.1234.png'), 'original');
});

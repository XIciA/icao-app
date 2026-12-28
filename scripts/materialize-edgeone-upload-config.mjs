import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';

// EdgeOne omits node_modules even inside an Expo export. Keep Metro's hashed
// filenames (including @2x etc.) and update only generated static asset URLs.
async function publishVendorAssets(output) {
  const htmlFile = join(output, 'index.html');
  const html = await readFile(htmlFile, 'utf8');
  const entry = html.match(/src="(\/_expo\/static\/js\/web\/index-[\da-f]+\.js)"/u)?.[1];
  if (!entry) throw new Error('edgeone_web_entry_missing');
  const source = await readFile(join(output, entry), 'utf8');
  const prefix = '/assets/node_modules/';
  const directory = join(output, prefix);
  const files = new Map();
  const names = new Set();
  if ((await readdir(join(output, 'assets'))).includes('node_modules')) {
    for (const file of await readdir(directory, { recursive: true, withFileTypes: true })) {
      if (file.isDirectory()) continue;
      if (!file.isFile() || names.has(file.name)) throw new Error('edgeone_asset_conflict:' + file.name);
      names.add(file.name);
      const path = join(file.parentPath, file.name);
      files.set(('/' + relative(output, path)).replaceAll('\\', '/'), '/assets/vendor/' + file.name);
    }
  }
  const rewritten = source.replace(/\/assets\/node_modules\/[^"'\s]+/gu, (url) => {
    if (!files.has(url)) throw new Error('edgeone_asset_missing:' + url);
    return files.get(url);
  });
  if (!files.size) return;
  if (source === rewritten) throw new Error('edgeone_asset_entry_mismatch');

  // The JS is immutable on the CDN. Never reuse the original URL for changed bytes.
  const digest = createHash('sha256').update(rewritten).digest('hex').slice(0, 32);
  const next = entry.replace(basename(entry), `index-${digest}.js`);
  await mkdir(join(output, 'assets/vendor'));
  for (const [from, to] of files) await rename(join(output, from), join(output, to));
  await writeFile(join(output, next), rewritten, { flag: 'wx' });
  await writeFile(htmlFile, html.replaceAll(entry, next));
  await unlink(join(output, entry));
}

const sourcePath = resolve('edgeone.json');
const output = resolve(process.argv[2] ?? 'dist');
const outputPath = join(output, 'edgeone.json');
const source = JSON.parse(await readFile(sourcePath, 'utf8'));

const uploadConfig = Object.fromEntries(
  ['redirects', 'rewrites', 'headers']
    .filter((key) => source[key] !== undefined)
    .map((key) => [key, source[key]]),
);

await publishVendorAssets(output);
await writeFile(outputPath, `${JSON.stringify(uploadConfig, null, 2)}\n`, 'utf8');
console.log(`EdgeOne direct-upload configuration written to ${outputPath}.`);

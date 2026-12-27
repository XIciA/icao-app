import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';
import { addAsset, assetLimit } from '../src/admin/discovery-assets';
import { sectionsSchema, visibleSections, type Sections } from '../src/admin/discovery-schema';
import type { Extension } from '../src/discovery/discovery-files';

/** Trusted operator input only. Relative files may be symlinks to approved local
 * sources. No source path or symlink is copied into the transferable bundle. */
export async function packDiscovery(seed: string, output: string) {
  const raw = JSON.parse(await readFile(seed, 'utf8')) as { sections: Sections };
  if (!Array.isArray(raw?.sections)) throw new Error('invalid discovery seed');
  await mkdir(dirname(output), { recursive: true });
  const dir = await mkdtemp(`${output}.partial-`);
  const files = new Map<string, string>();
  const convert = async (value: string) => {
    if (typeof value !== 'string') throw new Error('expected a file path');
    if (value.startsWith('https://')) return value;
    if (isAbsolute(value) || value.split(/[\\/]/).includes('..') || /^[a-z][a-z0-9+.-]*:/i.test(value)) {
      throw new Error('use relative paths in the seed, or symlinks inside the seed directory');
    }
    const path = await realpath(join(dirname(seed), value));
    const prior = files.get(path);
    if (prior) return prior;
    const suffix = (extname(value) || extname(path)).toLowerCase().replace(/^\.jpeg$/, '.jpg').slice(1);
    if (!['jpg', 'png', 'webp', 'mp4', 'mp3', 'm4a', 'zip'].includes(suffix)) throw new Error(`unsupported file extension: ${suffix}`);
    const input = await stat(path);
    if (!input.isFile() || input.size > assetLimit(suffix as Extension)) throw new Error('invalid discovery asset size');
    const temp = join(dir, randomUUID());
    await copyFile(path, temp, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    const ref = await addAsset(dir, temp, suffix as Extension);
    await unlink(temp);
    files.set(path, ref);
    return ref;
  };
  try {
    for (const section of raw.sections) {
      for (const item of section.items) {
        if (item.cover) item.cover = await convert(item.cover);
        if (item.package) item.package = await convert(item.package);
        if (item.media) item.media = await convert(item.media);
        for (const line of item.lines ?? []) if (line.image) line.image = await convert(line.image);
      }
    }
    const parsed = z.strictObject({ sections: sectionsSchema }).safeParse(raw);
    if (!parsed.success) {
      throw new Error(parsed.error.issues.slice(0, 10).map(issue => `${issue.path.join('.')}: ${issue.message}`).join('\n'));
    }
    const { sections } = parsed.data;
    visibleSections(sections);
    await writeFile(join(dir, 'draft.json'), JSON.stringify({ sections }), { flag: 'wx', mode: 0o640 });
    await rename(dir, output);
    return {
      files: new Set(files.values()).size,
      sections: sections.map(section => ({ id: section.id, items: section.items.length })),
    };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

if (require.main === module) {
  const base = resolve(__dirname, '../../../.generated');
  const seed = resolve(process.argv[2] ?? join(base, 'discovery-seed', 'seed.json'));
  const output = resolve(process.argv[3] ?? join(base, 'discovery-package'));
  packDiscovery(seed, output).then(
    summary => console.log(JSON.stringify({ output, ...summary }, null, 2)),
    error => { console.error(error.message); process.exitCode = 1; },
  );
}

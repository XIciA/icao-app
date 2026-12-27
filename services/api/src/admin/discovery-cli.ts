import { randomUUID } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { mkdir, open, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { assetPath, discoveryRoot, revision, type Extension } from '../discovery/discovery-files';
import { DiscoveryAdminService } from './discovery-admin.service';
import { addAsset, assetLimit } from './discovery-assets';
import { fileReferences, parseRequest, sectionsSchema, visibleSections, type Sections } from './discovery-schema';

const service = new DiscoveryAdminService();
const bundle = z.strictObject({ sections: sectionsSchema });

async function input(path: string, limit: number) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const stat = await handle.stat();
  if (!stat.isFile() || stat.size > limit) {
    await handle.close();
    throw new Error('invalid_discovery_bundle_file');
  }
  return handle;
}

async function stage(directory: string) {
  const root = discoveryRoot();
  const draft = await input(join(directory, 'draft.json'), 12_000_000);
  let sections: Sections;
  try {
    sections = parseRequest(bundle, JSON.parse(await draft.readFile('utf8'))).sections;
  } finally {
    await draft.close();
  }
  visibleSections(sections);
  await mkdir(join(root, 'uploads'), { recursive: true });
  for (const filename of fileReferences(sections)) {
    const ext = filename.split('.')[1] as Extension;
    const source = await input(assetPath(directory, filename), assetLimit(ext));
    const temporary = join(root, 'uploads', `${randomUUID()}.part`);
    try {
      await pipeline(source.createReadStream(), createWriteStream(temporary, { flags: 'wx', mode: 0o640 }));
      await addAsset(root, temporary, ext, filename);
    } finally {
      await source.close();
      await unlink(temporary).catch(() => undefined);
    }
  }
  await service.preview(sections);
  return sections;
}

function summary(data: Awaited<ReturnType<typeof service.read>>) {
  const { sections, ...state } = data;
  return { ...state, sections: sections.map(section => ({ id: section.id, items: section.items.length })) };
}

/** The operator CLI shares the same validation, lock and commit as the ops API.
 * Read commands emit JSON on stdout for controlled offline review. */
export async function runDiscoveryCli(args: string[]) {
  const [command, base, arg] = args;
  if (args.length === 1) {
    if (command === 'status') return summary(await service.read());
    if (command === 'draft') return service.read();
    if (command === 'published') return service.published();
    if (command === 'preview') return service.preview((await service.read()).sections);
  }
  const editor = { actor: 'discovery-cli', requestId: randomUUID() };
  if (args.length === 2 && (command === 'publish' || command === 'disable')) {
    return summary(await service.change(parseRequest(revision, base), { action: command }, editor));
  }
  if (args.length === 3 && arg && (command === 'restore' || command === 'import')) {
    const version = parseRequest(revision, base);
    if (command === 'restore') {
      return summary(await service.change(version, { action: 'restore', version: parseRequest(z.uuidv4(), arg) }, editor));
    }
    if ((await service.read()).version !== version) throw new Error('discovery_version_conflict');
    const sections = await stage(resolve(arg));
    return summary(await service.change(version, { action: 'draft', sections }, editor));
  }
  throw new Error('usage: discovery-cli status|draft|published|preview|import BASE DIR|publish BASE|restore BASE VERSION|disable BASE');
}

if (require.main === module) {
  runDiscoveryCli(process.argv.slice(2)).then(
    output => process.stdout.write(`${JSON.stringify(output)}\n`),
    error => { console.error(error.message); process.exitCode = 1; },
  );
}

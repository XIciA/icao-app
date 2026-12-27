import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  assetPath, discoveryRoot, readSnapshot, readState, type DiscoveryState, type Extension,
} from '../discovery/discovery-files';
import { inspectAsset } from './discovery-assets';
import {
  checkDraft, fileReferences, parseRequest, releaseIndex, sectionsSchema, visibleSections, type Sections,
} from './discovery-schema';

type Change = { action: 'draft'; sections: Sections } | { action: 'publish' | 'disable' } | { action: 'restore'; version: string };
type Editor = { actor: string; requestId: string };

async function writeNew(path: string, data: unknown) {
  const handle = await open(path, 'wx', 0o640);
  try {
    await handle.writeFile(JSON.stringify(data));
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function load(root: string, version: string) {
  if (version === '0') return [];
  const snapshot = await readSnapshot<{ sections: unknown }>(join(root, 'versions', `${version}.json`));
  return parseRequest(sectionsSchema, snapshot.sections);
}

async function preview(root: string, sections: Sections) {
  const visible = visibleSections(sections);
  if (!visible.length) throw new BadRequestException('discovery_no_visible_sections');
  for (const file of fileReferences(visible)) {
    await inspectAsset(assetPath(root, file), file.split('.')[1] as Extension, false);
  }
  return visible;
}

/** The reader loads one small index per edition, then one file per requested lesson.
 * It never needs to parse an entire book to serve a list or a range request. */
async function materialize(root: string, version: string, visible: Sections) {
  const release = join(root, 'releases', version);
  await mkdir(join(release, 'items'), { recursive: true });
  for (const section of visible) {
    for (const item of section.items) {
      await writeNew(join(release, 'items', `${item.id}.json`), item);
    }
  }
  await writeNew(join(release, 'index.json'), releaseIndex(visible));
}

@Injectable()
export class DiscoveryAdminService {
  async read() {
    const root = discoveryRoot();
    const state = await readState(root);
    return { ...state, sections: await load(root, state.version) };
  }

  async published() {
    const root = discoveryRoot();
    const { publishedVersion: version } = await readState(root);
    if (!version) return { version: '0', sections: [] };
    return { version, sections: visibleSections(await load(root, version)) };
  }

  async preview(sections: Sections) {
    return { sections: await preview(discoveryRoot(), sections) };
  }

  async change(baseVersion: string, change: Change, editor: Editor) {
    const root = discoveryRoot();
    await mkdir(join(root, 'versions'), { recursive: true });
    // Exclusive creation also serializes the CLI and other ops workers. An interrupted
    // writer leaves the previously published edition readable and fails closed.
    const lock = join(root, '.writer');
    await mkdir(lock).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new ConflictException('discovery_writer_busy');
      throw error;
    });
    try {
      const previous = await readState(root);
      if (baseVersion !== previous.version) throw new ConflictException('discovery_version_conflict');
      if (change.action === 'restore' && !previous.history.some(v => v.version === change.version)) {
        throw new NotFoundException('discovery_version_not_found');
      }
      const sections = change.action === 'draft' ? change.sections :
        await load(root, change.action === 'restore' ? change.version : previous.version);
      checkDraft(sections);
      const version = randomUUID();
      const at = new Date().toISOString();
      const next: DiscoveryState = { ...previous, version };
      if (change.action === 'disable') next.publishedVersion = null;
      if (change.action === 'publish') {
        await materialize(root, version, await preview(root, sections));
        next.publishedVersion = version;
        next.history = [{ version, publishedAt: at }, ...previous.history];
      }
      await writeNew(join(root, 'versions', `${version}.json`), {
        ...editor, at, baseVersion, action: change.action,
        restoredFrom: change.action === 'restore' ? change.version : undefined, sections,
      });
      const temporary = join(root, `.state-${version}.json`);
      try {
        await writeNew(temporary, next);
        // The single same-volume rename is the commit point. Readers either see
        // all of the previous version or all of the new version.
        await rename(temporary, join(root, 'state.json'));
      } catch (error) {
        await unlink(temporary).catch(() => undefined);
        throw error;
      }
      return { ...next, sections };
    } finally {
      await rmdir(lock);
    }
  }
}

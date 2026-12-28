import type { EditorialDetailResponse } from '@icao/contracts';
import { Directory, File } from 'expo-file-system';
import { loadFreshEditorialArticle, resolveEditorialCover } from '@/features/editorial/repository.native';
import { artworkSources } from '@/components/visual/artwork-sources';
import { getDiscoverySnapshot, getFreshDiscoveryCatalog, loadResource, type Detail } from '@/features/discovery-next/catalog';
import { getNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot } from '@/features/native-commercial-testflight/commerce-environment';
import { currentQuestionBankContentAccountId, discoveryDownloadDirectory, questionBankContentAccountGeneration } from '../data/member-content-cache.native';
import { discoveryAssets, localFile, type TransferContext, type LocalFile } from './discovery-assets.native';

export type DownloadEntry = {
  id: string; kind: 'editorial' | 'article' | 'read' | 'listen'; title: string; version: string;
};
export type SavedEntry = DownloadEntry & { bytes: number };
type RecordData = { detail?: Detail; editorial?: EditorialDetailResponse; cover?: string };
type Index = SavedEntry & { files: LocalFile[]; textSize: number };
type Library = { identity: string; root: Directory };
const entryKeyPattern = /^(?:item|editorial)-[a-z0-9-]{1,128}$/;
const corrupt = () => new Error('校验失败');

export function downloadKey({ kind, id }: Pick<DownloadEntry, 'id'|'kind'>) {
  const key = (kind === 'editorial' ? 'editorial-' : 'item-') + id;
  if (!entryKeyPattern.test(key)) throw corrupt();
  return key;
}

export function discoveryOwner() {
  const account = currentQuestionBankContentAccountId();
  if (account) return JSON.stringify([account, questionBankContentAccountGeneration(), nativeCommerceEnvironmentSnapshot()]);
}
export function discoveryLibrary(): Library | undefined {
  const account = currentQuestionBankContentAccountId();
  const identity = discoveryOwner();
  if (account && identity) return { identity, root: discoveryDownloadDirectory(account, getNativeCommerceEnvironment()) };
}

function versions(folder: Directory) {
  return folder.exists ? folder.list()
    .filter((d): d is Directory => d instanceof Directory && /^v\d{13,16}$/.test(d.name))
    .sort((a,b) => Number(b.name.slice(1)) - Number(a.name.slice(1))) : [];
}

async function findVersion(folder: Directory) {
  for (const dir of versions(folder)) {
    try {
      const index: Index = JSON.parse(await new File(dir, 'index.json').text());
      const body = new File(dir, 'content.json');
      if (downloadKey(index) !== folder.name || !index.title || !body.exists ||
          !index.textSize || body.size !== index.textSize || !Array.isArray(index.files)) continue;
      const uris = new Map(index.files.map(file => [file.name, localFile(dir, file).uri]));
      const resolve = (name: unknown) => {
        if (!name) return undefined;
        if (typeof name !== 'string' || !uris.has(name)) throw corrupt();
        return uris.get(name);
      };
      return { index, resolve, body, dir };
    } catch { /* Ignore incomplete or externally damaged generations. */ }
  }
}

export async function scanDownloads(library: Library) {
  const entries: Record<string, SavedEntry> = {};
  const partials: Record<string, DownloadEntry> = {};
  if (library.root.exists) for (const folder of library.root.list()) {
    if (!entryKeyPattern.test(folder.name) || !(folder instanceof Directory)) continue;
    if (library.identity !== discoveryOwner()) break;
    const saved = await findVersion(folder);
    if (saved) {
      const { id, kind, title, version, bytes } = saved.index;
      entries[folder.name] = { id, kind, title, version, bytes };
    }
    try {
      const latest = versions(folder)[0];
      if (!latest || latest.name === saved?.dir.name) continue;
      const pending = new File(latest, 'request.json');
      if (pending.exists) {
        const entry: DownloadEntry = JSON.parse(await pending.text());
        if (downloadKey(entry) === folder.name) partials[folder.name] = entry;
      }
    } catch { /* A torn request is not a valid saved download. */ }
  }
  return { entries, partials };
}

export async function readSavedItem(id: string, editorial: boolean, expectedAccount?: string) {
  if (expectedAccount !== undefined && expectedAccount !== currentQuestionBankContentAccountId()) return;
  const library = discoveryLibrary();
  if (!library) return;
  const key = downloadKey({ id, kind: editorial ? 'editorial' : 'article' });
  const saved = await findVersion(new Directory(library.root, key));
  if (!saved) return;
  const data: RecordData = JSON.parse(await saved.body.text());
  if (library.identity !== discoveryOwner()) return;
  if (editorial && data.editorial?.article.slug === id) {
    return { editorial: { ...data.editorial, coverUrl: saved.resolve(data.cover) } };
  }
  const item = data.detail;
  if (editorial || !item || item.id !== id || item.kind !== saved.index.kind) return;
  const { catalog, loaded, failed } = getDiscoverySnapshot();
  if (loaded && !failed && catalog.version !== 'local' &&
      !catalog.sections.some(s => s.items.some(r => r.id === id && r.kind === item.kind && !r.href))) return;
  const detail: Detail = {
    ...item, cover: saved.resolve(item.cover), media: saved.resolve(item.media),
    lines: item.lines?.map(line => ({ ...line, image: saved.resolve(line.image) })),
  };
  return { detail };
}

async function prepare(entry: DownloadEntry, assets: ReturnType<typeof discoveryAssets>, signal: AbortSignal) {
  const { id, kind } = entry;
  if (kind === 'editorial') {
    const editorial = await loadFreshEditorialArticle(id);
    const article = editorial.article;
    const cover = artworkSources['article-' + id] ? undefined : await assets.add(await resolveEditorialCover(article), article.cover);
    return { data: { editorial, cover }, title: article.title, version: String(article.version) };
  }
  const fresh = await getFreshDiscoveryCatalog(signal);
  if (!fresh.sections.some(section => section.items.some(item => item.id === id && item.kind === kind && !item.href))) {
    throw new Error('resource_not_found');
  }
  const item = await loadResource(id, { forceRefresh: true, signal });
  if (item.kind !== kind || item.href || (kind === 'article' ? !item.body?.trim() : !item.media || !item.lines?.length)) throw corrupt();
  const { title, subtitle, source, intro, duration, body } = item;
  const detail: Detail = { id, kind, title, subtitle, source, intro, duration, body,
    media: await assets.add(item.media), cover: await assets.add(item.cover),
    lines: item.lines && await Promise.all(item.lines.map(async line => ({
      ...line, image: typeof line.image === 'string' ? await assets.add(line.image) : undefined,
    }))),
  };
  return { data: { detail }, title, version: fresh.version };
}

// Every generation owns its files. Only the final, readable index publishes it.
// A crash before that point leaves the previous version and reusable files intact.
export async function saveItem(library: Library, entry: DownloadEntry, context: TransferContext): Promise<SavedEntry> {
  const check = () => {
    if (!context.current() || library.identity !== discoveryOwner()) throw new Error('已暂停');
  };
  const folder = new Directory(library.root, downloadKey(entry));
  check();
  const old = versions(folder);
  const number = Math.max(Date.now(), Number(old[0]?.name.slice(1) ?? 0) + 1);
  const staging = old.length && !new File(old[0], 'index.json').exists
    ? old[0] : new Directory(folder, 'v' + number);
  staging.create({ intermediates: true, idempotent: true });
  const request = new File(staging, 'request.json');
  request.write(JSON.stringify(entry));
  const assets = discoveryAssets();
  const { data, title, version } = await prepare(entry, assets, context.signal);
  check();
  const previous = old.find(dir => dir.name !== staging.name);
  const files = await assets.download(staging, context, previous);
  if (entry.kind !== 'editorial' && (await getFreshDiscoveryCatalog(context.signal)).version !== version) {
    throw new Error('release_changed');
  }
  check();
  const content = new File(staging, 'content.json');
  const text = JSON.stringify(data);
  content.write(text);
  const record = { ...entry, title, version, bytes: files.reduce((n,f) => n + f.size, content.size) };
  const index = new File(staging, 'index.json');
  const metadata = JSON.stringify({ ...record, files, textSize: content.size } satisfies Index);
  if (await content.text() !== text) throw corrupt();
  check();
  const keep = new Set(['content.json', 'index.json', ...files.map(file => file.name)]);
  for (const file of staging.list()) if (!keep.has(file.name)) file.delete();
  for (const file of files) localFile(staging, file);
  index.write(metadata);
  if (index.textSync() !== metadata) throw corrupt();
  for (const prior of old) {
    if (prior.name === staging.name) continue;
    try { prior.delete(); } catch { /* A later update can reclaim an in-use copy. */ }
  }
  return record;
}

export function removeSavedItem(library: Library, entry: DownloadEntry) {
  if (library.identity !== discoveryOwner()) return;
  const folder = new Directory(library.root, downloadKey(entry));
  if (folder.exists) folder.delete();
}

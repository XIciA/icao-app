import { Paths } from 'expo-file-system';
import { discoveryLibrary, discoveryOwner, saveItem, scanDownloads, type DownloadEntry } from '../discovery-library.native';
import { readDiscoveryDownload, readEditorialDownload, startDiscoveryDownload, pauseDiscoveryDownload, discoveryDownloads,
  inspectDiscoveryDownloads, deleteDiscoveryDownload } from '../discovery-offline.native';

const { createHash } = jest.requireActual('node:crypto');
const { mkdtempSync, readFileSync, rmSync, truncateSync, readdirSync } = jest.requireActual('node:fs');
const { tmpdir } = jest.requireActual('node:os');
const { join } = jest.requireActual('node:path');
const { Buffer } = jest.requireActual('node:buffer');
let mockRoot: string;
let mockAccount = 'a';
let mockGeneration = 1;
let mockVersion = 'one';
let mockWithdrawn = false;
let mockNetwork = { type: 'WIFI', isConnected: true };
const mockFresh = jest.fn();
const mockLoad = jest.fn();
const mockTransfer = jest.fn();
const mockRelease = jest.fn();
const mockEditorial = jest.fn();
const mockHash = (text: string) => createHash('sha256').update(text).digest('hex');
const media = 'https://assets.example/v1/discovery/assets/' + mockHash('song') + '.m4a?signature=sample';
const picture = 'https://assets.example/v1/discovery/assets/' + mockHash('jpeg') + '.jpg';
const entry: DownloadEntry = { id: 'fuel', title: 'Fuel', kind: 'read', version: 'one' };
const context = () => ({ current: () => true, signal: new AbortController().signal, report: jest.fn() });
const detail = () => ({ ...entry, media, title: mockVersion, cover: picture, lines: [{ en: 'Fuel', image: picture, start: 0, end: 1 }] });
const directory = () => ({ version: mockVersion, sections: [{ items: mockWithdrawn ? [] : [entry] }] });

jest.mock('expo-file-system', () => {
  const fs = jest.requireActual('node:fs');
  const path = jest.requireActual('node:path');
  class Base {
    uri: string;
    constructor(...parts: (string | Base)[]) {
      this.uri = path.join(...parts.map(part => typeof part === 'string' ? part : part.uri));
    }
    get exists() { return fs.existsSync(this.uri); }
    get name() { return path.basename(this.uri); }
    delete() { fs.rmSync(this.uri, { recursive: true }); }
  }
  class File extends Base {
    get size() { return fs.statSync(this.uri).size; }
    write(value: string) { fs.writeFileSync(this.uri, value); }
    textSync() { return fs.readFileSync(this.uri, 'utf8'); }
    async bytes() { return fs.readFileSync(this.uri); }
    async text() { return fs.readFileSync(this.uri, 'utf8'); }
  }
  class Directory extends Base {
    create() { fs.mkdirSync(this.uri, { recursive: true }); }
    move(to: Base) { fs.renameSync(this.uri, to.uri); this.uri = to.uri; }
    list() {
      return fs.readdirSync(this.uri).map((name: string) => fs.statSync(path.join(this.uri, name)).isDirectory()
        ? new Directory(this, name) : new File(this, name));
    }
  }
  return { Directory, File, Paths: { availableDiskSpace: 1024 ** 3 } };
});
jest.mock('@/platform/audio/audio-session-orchestrator', () => ({ audioSessionOrchestrator: { getActiveOwner: () => null } }));
jest.mock('expo-file-system/legacy', () => ({
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    const fs = jest.requireActual('node:fs');
    if (from.startsWith('mock:')) fs.writeFileSync(to, from.slice(5));
    else fs.copyFileSync(from, to);
  },
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA256' },
  digest: async (_: string, bytes: Uint8Array) => jest.requireActual('node:crypto').createHash('sha256').update(bytes).digest(),
}));
jest.mock('expo-network', () => ({
  NetworkStateType: { CELLULAR: 'CELLULAR' }, getNetworkStateAsync: async () => mockNetwork,
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.mock('@/components/visual/artwork-sources', () => ({ artworkSources: { 'article-air': 3 } }));
jest.mock('@/features/native-commercial-testflight/commerce-environment', () => ({
  getNativeCommerceEnvironment: () => 'production', nativeCommerceEnvironmentSnapshot: () => 'production',
}));
jest.mock('../../data/member-content-cache.native', () => ({
  currentQuestionBankContentAccountId: () => mockAccount, questionBankContentAccountGeneration: () => mockGeneration,
  discoveryDownloadDirectory: (id: string) => new (jest.requireMock('expo-file-system').Directory)(mockRoot, id),
}));
jest.mock('../../data/shared-resource-transfers.native', () => ({
  acquireResourceTransfer: (...args: unknown[]) => mockTransfer(...args), processResourceBytes: (fn: () => unknown) => fn(),
}));
jest.mock('@/features/discovery-next/catalog', () => ({
  getDiscoverySnapshot: () => ({ catalog: mockFresh.getMockImplementation()?.(), loaded: mockWithdrawn, failed: false }),
  getFreshDiscoveryCatalog: () => mockFresh(), loadResource: () => mockLoad(),
}));
jest.mock('@/features/editorial/repository.native', () => ({ loadFreshEditorialArticle: () => mockEditorial() }));

const originalFetch = global.fetch;
const transfer = (text: string) => ({
  file: { uri: 'mock:' + text, exists: true, size: text.length, bytes: async () => Buffer.from(text), copy: (file: { write(s: string): void }) => file.write(text) },
  release: mockRelease,
});
beforeEach(() => {
  jest.clearAllMocks();
  mockRoot = mkdtempSync(join(tmpdir(), 'icao-library-'));
  mockGeneration++;
  mockAccount = 'a';
  mockWithdrawn = false;
  mockVersion = 'one';
  mockNetwork = { type: 'WIFI', isConnected: true };
  jest.replaceProperty(Paths, 'availableDiskSpace', 1024 ** 3);
  mockFresh.mockImplementation(directory);
  mockLoad.mockImplementation(detail);
  mockTransfer.mockImplementation(async (_key, url) => transfer(url === media ? 'song' : 'jpeg'));
  global.fetch = jest.fn(async () => ({ status: 200, headers: { get: () => '4' } })) as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = originalFetch;
  rmSync(mockRoot, { recursive: true, force: true });
  jest.restoreAllMocks();
});

it('publishes relative verified files, deduplicates repeated images and opens with no network after a rescan', async () => {
  const library = discoveryLibrary()!;
  const saved = await saveItem(library, entry, context());
  expect(mockTransfer).toHaveBeenCalledTimes(2);
  expect(mockRelease).toHaveBeenCalledTimes(2);
  expect((await scanDownloads(library)).entries['item-fuel']).toEqual(saved);
  const dir = join(mockRoot, 'a', 'item-fuel');
  const body = readFileSync(join(dir, readdirSync(dir)[0], 'content.json'), 'utf8');
  expect(body).not.toMatch(/signature|https:|file:|icao-library/);
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  const item = await readDiscoveryDownload('fuel');
  expect(item?.lines?.[0].image).toEqual(item?.cover);
  expect(readFileSync(item!.media!, 'utf8')).toBe('song');
  expect(global.fetch).not.toHaveBeenCalled();
  truncateSync(item!.media!, 1);
  expect(await readDiscoveryDownload('fuel')).toBeUndefined();
  expect((await scanDownloads(library)).entries).toEqual({});
});

it('never exposes a failed update, reuses checked partial files and discards obsolete versions only after commit', async () => {
  const library = discoveryLibrary()!;
  await saveItem(library, entry, context());
  mockVersion = 'two';
  const other = 'https://assets.example/v1/discovery/assets/' + mockHash('next') + '.m4a';
  mockLoad.mockImplementation(() => ({ ...detail(), media: other }));
  mockTransfer.mockImplementation(async () => transfer('oops'));
  await expect(saveItem(library, entry, context())).rejects.toThrow('校验失败');
  expect((await readDiscoveryDownload('fuel'))?.title).toBe('one');
  expect(mockRelease).toHaveBeenCalledTimes(3);
  mockTransfer.mockImplementation(async () => transfer('next'));
  await saveItem(library, entry, context());
  expect((await readDiscoveryDownload('fuel'))?.title).toBe('two');
  expect(readdirSync(join(mockRoot, 'a', 'item-fuel'))).toHaveLength(1);
});

it('rejects publication changes and a relogin before the commit, even for the same account', async () => {
  const library = discoveryLibrary()!;
  mockFresh.mockImplementationOnce(directory).mockImplementationOnce(() => ({ version: 'changed' }));
  await expect(saveItem(library, entry, context())).rejects.toThrow('release_changed');
  expect(await readDiscoveryDownload(entry.id)).toBeUndefined();
  mockLoad.mockImplementationOnce(() => { mockGeneration++; return detail(); });
  await expect(saveItem(library, entry, context())).rejects.toThrow('已暂停');
  expect(await readDiscoveryDownload(entry.id)).toBeUndefined();
  expect((await scanDownloads(discoveryLibrary()!)).partials['item-fuel']).toEqual(entry);
});

it('checks capacity before transferring and blocks traversal, oversized files and removed content', async () => {
  const library = discoveryLibrary()!;
  await expect(saveItem(library, { ...entry, id: '../unsafe' }, context())).rejects.toThrow('校验失败');
  jest.replaceProperty(Paths, 'availableDiskSpace', 1024);
  await expect(saveItem(library, entry, context())).rejects.toThrow('空间不足');
  global.fetch = jest.fn(async () => ({ status: 200, headers: { get: () => '100000000' } })) as unknown as typeof fetch;
  await expect(saveItem(library, entry, context())).rejects.toThrow('校验失败');
  mockWithdrawn = true;
  await expect(saveItem(library, entry, context())).rejects.toThrow('resource_not_found');
  expect(mockTransfer).not.toHaveBeenCalled();
});

it('keeps bundled-cover editorial, text articles and dialogue apart across accounts', async () => {
  const library = discoveryLibrary()!;
  const article = { slug: 'air', title: 'Air', blocks: ['Example'], version: 4 };
  mockEditorial.mockResolvedValue({ article });
  await saveItem(library, { ...entry, kind: 'editorial', id: 'air' }, context());
  expect((await readEditorialDownload('air'))?.article).toEqual(article);
  mockFresh.mockImplementation(() => ({ version: mockVersion, sections: [{ items: [{ ...entry, kind: 'article' }] }] }));
  mockLoad.mockResolvedValueOnce({ ...entry, kind: 'article', body: 'Article text' });
  await saveItem(library, { ...entry, kind: 'article' }, context());
  expect((await readDiscoveryDownload('fuel'))?.body).toBe('Article text');
  expect(mockTransfer).not.toHaveBeenCalled();
  mockFresh.mockImplementation(() => ({ version: mockVersion, sections: [{ items: [{ ...entry, kind: 'listen' }] }] }));
  mockLoad.mockResolvedValueOnce({ ...detail(), kind: 'listen' });
  await saveItem(library, { ...entry, kind: 'listen' }, context());
  expect((await readDiscoveryDownload('fuel'))?.kind).toBe('listen');
  mockAccount = 'other';
  expect(await readEditorialDownload('air')).toBeUndefined();
  expect(await readDiscoveryDownload('fuel')).toBeUndefined();
  expect((await scanDownloads(discoveryLibrary()!)).entries).toEqual({});
});

it('serializes rapid presses, lets pause win, checks cellular consent and confines deletion to one entry', async () => {
  await inspectDiscoveryDownloads();
  const owner = discoveryOwner()!;
  const finish = () => new Promise(resolve => setTimeout(resolve, 25));
  startDiscoveryDownload(entry, owner, false);
  pauseDiscoveryDownload(entry, owner);
  await finish();
  expect(discoveryDownloads().jobs['item-fuel'].status).toBe('已暂停');
  expect(mockTransfer).not.toHaveBeenCalled();
  mockNetwork.type = 'CELLULAR';
  startDiscoveryDownload(entry, owner, false);
  await finish();
  expect(discoveryDownloads().jobs['item-fuel'].status).toBe('等待 Wi-Fi');
  startDiscoveryDownload(entry, owner, true);
  startDiscoveryDownload(entry, owner, true);
  await finish();
  expect(discoveryDownloads().saved['item-fuel']?.id).toBe('fuel');
  expect(mockTransfer).toHaveBeenCalledTimes(2);
  mockAccount = 'other';
  deleteDiscoveryDownload(entry, owner);
  mockAccount = 'a';
  expect(await readDiscoveryDownload(entry.id)).toBeDefined();
  deleteDiscoveryDownload(entry, owner);
  expect(await readDiscoveryDownload(entry.id)).toBeUndefined();
});

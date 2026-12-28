import { reconcileDownloadedBank, observeDownloadRuntime, prepareDownloads, downloadSnapshot, loadDownloadManifest, startDownload, cancelDownload, checkDownloadUpdates, deleteDownload } from '../download-manager.native';
import { Paths } from 'expo-file-system';
import { AppState } from 'react-native';
import { waitFor } from '@testing-library/react-native';
import type { OfflineManifest } from '@icao/contracts';
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_algo: string, value: string) => value === '[{"id":"card"}]' ? 'b'.repeat(64) : 'c'.repeat(64),
}));
jest.mock('@/features/vocabulary/offline-content.native', () => ({ prepareVocabularyDownload: jest.fn(async () => undefined), verifyVocabularyDownload: jest.fn(async () => undefined) }));
jest.mock('@/features/vocabulary/voice-catalog', () => ({
  VOICE_WIDTH: 136, prepareVoiceCatalog: () => undefined,
  currentVoiceCatalog: () => ({ revision: 'test', index: '7'.repeat(64) + '8'.repeat(64) + '00000064' }),
}));
jest.mock('@/features/vocabulary/speech.native', () => ({ stopVocabularySpeech: jest.fn(async () => undefined) }));
const mockValues = new Map<string, string>();
let mockAccount = 'a';
let mockAccountGeneration = 1;
const mockRequest = jest.fn();
const mockNetwork = jest.fn();
const mockNetworkListeners = new Set<(value: any) => void>();
let mockStorageFail = false;
const mockCache = jest.fn();
const mockPrepared = jest.fn();
const mockVerify = jest.fn();
const mockReadTopic = jest.fn();
const mockRebaseTopic = jest.fn();
const mockInvalidate = jest.fn(async () => undefined);
const mockRemove = jest.fn(async () => undefined);
jest.mock('@/platform/storage', () => ({ __esModule: true, default: {
  removeItem: async (key: string) => { mockValues.delete(key); },
  getItem: async (key: string) => mockValues.get(key) ?? null,
  setItem: async (key: string, value: string) => { if (mockStorageFail) throw new Error('storage_failed'); mockValues.set(key, value); },
} }));
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('@/platform/audio/audio-session-orchestrator', () => ({ audioSessionOrchestrator: { stopContentPlayback: jest.fn(async () => undefined), getActiveOwner: () => undefined } }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: () => mockNetwork(), NetworkStateType: { CELLULAR: 'CELLULAR' }, addNetworkStateListener: (listener: (value: any) => void) => { mockNetworkListeners.add(listener); return { remove() { mockNetworkListeners.delete(listener); } }; } }));
jest.mock('expo-file-system', () => ({ Paths: { availableDiskSpace: 1e12 } }));
jest.mock('../../data/repository.native', () => ({ remoteQuestionBankRepository: { getDataset: jest.fn(async () => undefined) } }));
jest.mock('../../data/member-content-cache.native', () => ({
  currentQuestionBankContentAccountId: () => mockAccount, questionBankContentAccountGeneration: () => mockAccountGeneration,
  invalidateOfflineResource: (...args: unknown[]) => (mockInvalidate as Function)(...args), invalidateOfflineTopic: jest.fn(),
  offlineCredentialNeedsRefresh: async () => false, renewOfflineCredentials: jest.fn(),
  offlineResourcePrepared: (...args: unknown[]) => mockPrepared(...args),
  readMemberTopicCache: (...args: unknown[]) => mockReadTopic(...args),
  rebaseOfflineTopic: (...args: unknown[]) => mockRebaseTopic(...args),
  cacheMemberResource: (...args: unknown[]) => mockCache(...args),
  verifyOfflineResource: (...args: unknown[]) => mockVerify(...args),
  removeOfflineResources: (...args: unknown[]) => (mockRemove as Function)(...args),
}));
const manifest = (scope: 'selected' | 'all' = 'selected'): OfflineManifest => ({ bankId: 'listening', scope, version: 1, checksum: 'a'.repeat(64), fingerprint: scope, sizeBytes: 100,
  topics: [], resources: [{ publicPath: '/question-bank-assets/one.mp3', checksum: 'a'.repeat(64), sizeBytes: 100 }] });
let iteration = 0;
beforeEach(async () => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove() {} }));
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  mockStorageFail = false; mockNetworkListeners.clear(); mockAccount = `account-${++iteration}`; mockValues.clear(); mockRequest.mockReset(); mockInvalidate.mockClear(); mockRemove.mockClear();
  mockCache.mockReset().mockResolvedValue('file:sealed'); mockPrepared.mockReset().mockResolvedValue(false); mockVerify.mockReset().mockResolvedValue(true);
  mockReadTopic.mockReset(); mockRebaseTopic.mockReset();
  mockNetwork.mockResolvedValue({ isConnected: false }); await prepareDownloads();
});
test('interrupted expansion preserves the saved subset and cancellation preserves recovery state', async () => {
  mockAccount += '-saved';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'idle', saved: manifest(), completed: 1, total: 1 } }));
  await prepareDownloads(); await startDownload(manifest('all'));
  await waitFor(() => expect(downloadSnapshot().listening?.phase).toBe('paused'));
  expect(downloadSnapshot().listening?.saved?.scope).toBe('selected');
  expect(downloadSnapshot().listening?.target?.scope).toBe('all');
  await cancelDownload('listening');
  expect(downloadSnapshot().listening?.saved?.scope).toBe('selected');
});
test('known changed resource is invalidated; a failed check never invalidates another resource', async () => {
  mockAccount += '-saved';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  await prepareDownloads(); mockNetwork.mockResolvedValue({ isConnected: true });
  mockRequest.mockResolvedValue({ ...manifest(), fingerprint: 'new', resources: [{ ...manifest().resources[0], checksum: 'b'.repeat(64) }] });
  expect(await checkDownloadUpdates()).toBe('1 项有更新');
  expect(mockInvalidate).toHaveBeenCalledWith('/question-bank-assets/one.mp3', 'a'.repeat(64));
  mockInvalidate.mockClear(); mockRequest.mockRejectedValue(new Error('offline'));
  expect(await checkDownloadUpdates()).toBe('检查失败'); expect(mockInvalidate).not.toHaveBeenCalled();
  expect(downloadSnapshot().listening?.outdated).toBe(true);
});
test('late manifest is rejected after account switch, even before another page mounts', async () => {
  let done!: (value: OfflineManifest) => void;
  mockRequest.mockReturnValue(new Promise(resolve => { done = resolve; }));
  const loading = loadDownloadManifest('listening', 'selected');
  await waitFor(() => expect(mockRequest).toHaveBeenCalled());
  mockAccount = 'different'; done(manifest());
  await expect(loading).rejects.toThrow('账号已切换');
});
test('re-entering the same account does not reuse an earlier session manifest', async () => {
  let finish!: (result: OfflineManifest) => void;
  mockRequest.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(manifest());
  const pending = loadDownloadManifest('listening', 'selected');
  await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(1));
  mockAccountGeneration++;
  const next = loadDownloadManifest('listening', 'selected');
  await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(2));
  finish(manifest());
  await expect(pending).rejects.toThrow('账号已切换');
  await expect(next).resolves.toEqual(manifest());
});
test('deletion removes package data without touching any personal storage', async () => {
  mockAccount += '-saved';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  mockValues.set('notes', 'keep'); await prepareDownloads();
  await deleteDownload('listening');
  expect(downloadSnapshot().listening).toBeUndefined(); expect(mockValues.get('notes')).toBe('keep');
  expect(mockRemove).toHaveBeenCalledWith(['/question-bank-assets/one.mp3'], []);
});

test('successful package verifies files, persists its manifest separately and reaches completed state', async () => {
  mockNetwork.mockResolvedValue({ isConnected: true, type: 'WIFI' });
  mockRequest.mockImplementation(async (url: string) => url.includes('resolve-batch')
    ? [{ ...manifest().resources[0], url: 'https://media.test/one', expiresIn: 300 }] : manifest());
  mockCache.mockImplementation(async () => { mockPrepared.mockResolvedValue(true); return 'file:sealed'; });
  await startDownload(manifest());
  await waitFor(() => expect(downloadSnapshot().listening?.saved).toBeDefined());
  expect(mockVerify).toHaveBeenCalledWith('/question-bank-assets/one.mp3', manifest().resources[0]);
  expect(downloadSnapshot().listening?.target).toBeUndefined();
  expect(downloadSnapshot().listening?.phase).toBe('idle');
  await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
  const raw = JSON.parse(mockValues.get(`icao.downloads.v1.${mockAccount}.production`)!);
  expect(typeof raw.listening.saved).toBe('string');
  expect(JSON.parse(mockValues.get(raw.listening.saved)!)).toEqual(manifest());
});
test('resume fetches the latest manifest before signing any resource', async () => {
  mockNetwork.mockResolvedValue({ isConnected: true, type: 'WIFI' });
  const updated = { ...manifest(), version: 2, checksum: 'c'.repeat(64), fingerprint: 'new', resources: [{ ...manifest().resources[0], checksum: 'b'.repeat(64) }] };
  mockRequest.mockImplementation(async (url: string) => url.includes('resolve-batch')
    ? [{ ...updated.resources[0], url: 'https://media.test/new', expiresIn: 300 }] : updated);
  mockCache.mockImplementation(async () => { mockPrepared.mockResolvedValue(true); return 'file:sealed'; });
  await startDownload(manifest());
  await waitFor(() => expect(downloadSnapshot().listening?.saved?.version).toBe(2));
  expect(mockCache.mock.calls[0][2].checksum).toBe('b'.repeat(64));
  await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
});
test('cancel while the manifest refresh is pending cannot write content or restore the task', async () => {
  mockNetwork.mockResolvedValue({ isConnected: true, type: 'WIFI' });
  let resolve!: (value: OfflineManifest) => void;
  mockRequest.mockReturnValue(new Promise(done => { resolve = done; }));
  await startDownload(manifest());
  await waitFor(() => expect(mockRequest).toHaveBeenCalled());
  await cancelDownload('listening'); resolve(manifest());
  await new Promise(done => setTimeout(done, 20));
  expect(mockCache).not.toHaveBeenCalled();
  expect(downloadSnapshot().listening?.phase).toBe('paused');
  expect(downloadSnapshot().listening?.saved).toBeUndefined();
});

test('three vocabulary books use independent packages, public audio and shared deletion protection', async () => {
  mockNetwork.mockResolvedValue({ isConnected: true, type: 'WIFI' });
  const book = (scope: 'preview' | 'icao4'): OfflineManifest => ({ ...manifest(), bankId: 'vocabulary', scope, fingerprint: scope,
    vocabulary: { bookId: scope, wordChecksums: { [scope]: 'a'.repeat(64) } },
    resources: [{ ...manifest().resources[0], publicPath: `/pronunciation-assets/${'b'.repeat(64)}.mp3` }] });
  mockRequest.mockImplementation(async (url: string) => url.includes('resolve-batch')
    ? [{ ...book('preview').resources[0], url: 'https://media.test/word', expiresIn: 300 }]
    : book(url.endsWith('icao4') ? 'icao4' : 'preview'));
  mockCache.mockImplementation(async () => { mockPrepared.mockResolvedValue(true); return 'file:sealed'; });
  await startDownload(book('preview'));
  await waitFor(() => expect(downloadSnapshot()['vocabulary:preview']?.latest).toBeDefined());
  await startDownload(book('icao4'));
  await waitFor(() => expect(downloadSnapshot()['vocabulary:icao4']?.latest).toBeDefined());
  expect(mockCache).toHaveBeenCalledWith(book('preview').resources[0].publicPath, expect.any(String), expect.any(Object), expect.objectContaining({ publicDownload: true, required: true }));
  expect(mockRequest.mock.calls.some(([url]) => url.includes('credentials'))).toBe(false);
  await deleteDownload('vocabulary:preview');
  expect(downloadSnapshot()['vocabulary:preview']).toBeUndefined();
  expect(downloadSnapshot()['vocabulary:icao4']?.saved?.scope).toBe('icao4');
  expect(mockRemove).toHaveBeenLastCalledWith([], []);
  await deleteDownload('vocabulary:icao4');
  expect(mockRemove).toHaveBeenLastCalledWith([book('preview').resources[0].publicPath], []);
});

describe('upgrading offline vocabulary pronunciation', () => {
  const legacy = `/pronunciation-assets/${'7'.repeat(64)}.mp3`;
  const voice = `/pronunciation-assets/${'8'.repeat(64)}.mp3`;
  const book = (scope: 'preview' | 'icao4' = 'preview'): OfflineManifest => ({
    ...manifest(), bankId: 'vocabulary', scope, fingerprint: scope,
    vocabulary: { bookId: scope, wordChecksums: { shared: 'a'.repeat(64) } },
    resources: [{ publicPath: legacy, checksum: 'b'.repeat(64), sizeBytes: 100 }],
  });
  async function restore(shared = false) {
    mockAccount += '-voice';
    mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({
      'vocabulary:preview': { phase: 'idle', saved: book() },
      ...(shared ? { 'vocabulary:icao4': { phase: 'idle', saved: book('icao4') } } : {}),
    }));
    await prepareDownloads();
    mockNetwork.mockResolvedValue({ isConnected: true });
    mockPrepared.mockResolvedValue(true);
    mockRequest.mockImplementation(async (url: string) => book(url.endsWith('icao4') ? 'icao4' : 'preview'));
  }
  test('checking an optional voice upgrade and failing verification preserve approved legacy audio', async () => {
    await restore();
    expect(await checkDownloadUpdates()).toBe('1 项有更新');
    const target = downloadSnapshot()['vocabulary:preview']!.latest!;
    expect(target.resources[0].publicPath).toBe(voice);
    expect(mockInvalidate).not.toHaveBeenCalled();
    mockVerify.mockResolvedValue(false);
    await startDownload(target);
    await waitFor(() => expect(downloadSnapshot()['vocabulary:preview']?.phase).toBe('paused'));
    expect(downloadSnapshot()['vocabulary:preview']?.saved).toEqual(book());
    expect(mockInvalidate).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
  });
  test('failing to save the new manifest never drops the previous voice', async () => {
    await restore();
    mockVerify.mockImplementationOnce(async () => { mockStorageFail = true; return true; });
    try {
      await startDownload(book());
      await waitFor(() => expect(downloadSnapshot()['vocabulary:preview']?.phase).toBe('error'));
      expect(downloadSnapshot()['vocabulary:preview']?.saved).toEqual(book());
      expect(mockInvalidate).not.toHaveBeenCalled();
      expect(mockRemove).not.toHaveBeenCalled();
    } finally { mockStorageFail = false; }
  });
  test('replacement cleanup waits for the last saved book and successful commit', async () => {
    await restore(true);
    expect(await checkDownloadUpdates()).toBe('2 项有更新');
    await startDownload(book());
    await waitFor(() => expect(downloadSnapshot()['vocabulary:preview']?.saved?.resources[0].publicPath).toBe(voice));
    expect(mockRemove).not.toHaveBeenCalled();
    await startDownload(book('icao4'));
    await waitFor(() => expect(mockRemove).toHaveBeenCalledWith([legacy], []));
    expect(downloadSnapshot()['vocabulary:icao4']?.saved?.resources[0].publicPath).toBe(voice);
    expect(mockInvalidate).not.toHaveBeenCalled();
  });
  test('removing a word in a second book keeps the original while the first book still offers it', async () => {
    await restore(true);
    mockRequest.mockImplementation(async (url: string) => url.endsWith('preview') ? book() : {
      ...book('icao4'), fingerprint: 'removed', resources: [],
      vocabulary: { bookId: 'icao4', wordChecksums: {} },
    });
    expect(await checkDownloadUpdates()).toBe('2 项有更新');
    expect(mockInvalidate).not.toHaveBeenCalled();
  });
  test('cleanup leaves the original for another book whose interrupted download still references it', async () => {
    await restore();
    mockAccount += '-resuming';
    mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({
      'vocabulary:preview': { phase: 'idle', saved: book() },
      'vocabulary:icao4': { phase: 'paused', target: book('icao4') },
    }));
    await startDownload(book());
    await waitFor(() => expect(downloadSnapshot()['vocabulary:preview']?.saved?.resources[0].publicPath).toBe(voice));
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
  });
  test.each(['changed', 'removed'])('does not hide a %s publication behind a local voice substitution', async change => {
    await restore();
    const updated = { ...book(), fingerprint: 'updated',
      resources: change === 'changed' ? [{ ...book().resources[0], checksum: 'c'.repeat(64) }] : [] };
    mockRequest.mockResolvedValue(updated);
    expect(await checkDownloadUpdates()).toBe('1 项有更新');
    expect(mockInvalidate).toHaveBeenCalledWith(legacy, 'b'.repeat(64));
  });
});

test('an update check started by the old account never invalidates the new account package', async () => {
  mockAccount += '-saved';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  await prepareDownloads(); mockNetwork.mockResolvedValue({ isConnected: true });
  let resolve!: (value: OfflineManifest) => void;
  mockRequest.mockReturnValue(new Promise(done => { resolve = done; }));
  const checking = checkDownloadUpdates();
  const rejected = expect(checking).rejects.toThrow('账号已切换');
  await waitFor(() => expect(mockRequest).toHaveBeenCalled());
  mockAccount += '-other';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'idle', saved: manifest('all') } }));
  await prepareDownloads(); resolve(manifest()); await rejected;
  expect(mockInvalidate).not.toHaveBeenCalled();
  expect(downloadSnapshot().listening?.saved?.scope).toBe('all');
});

test('a word removed from one book does not invalidate audio still published in another downloaded book', async () => {
  mockAccount += '-shared';
  const book = (scope: 'preview' | 'icao4'): OfflineManifest => ({ ...manifest(), bankId: 'vocabulary', scope, fingerprint: scope,
    resources: [{ ...manifest().resources[0], publicPath: `/pronunciation-assets/${'b'.repeat(64)}.mp3` }],
    vocabulary: { bookId: scope, wordChecksums: { shared: 'a'.repeat(64) } } });
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({
    'vocabulary:preview': { phase: 'idle', saved: book('preview') }, 'vocabulary:icao4': { phase: 'idle', saved: book('icao4') },
  }));
  await prepareDownloads(); mockNetwork.mockResolvedValue({ isConnected: true }); mockPrepared.mockResolvedValue(true);
  mockRequest.mockImplementation(async (url: string) => url.endsWith('preview')
    ? { ...book('preview'), fingerprint: 'removed', resources: [], vocabulary: { bookId: 'preview', wordChecksums: {} } } : book('icao4'));
  expect(await checkDownloadUpdates()).toBe('1 项有更新');
  expect(mockInvalidate).not.toHaveBeenCalled();
  expect(downloadSnapshot()['vocabulary:icao4']?.outdated).toBe(false);
});

function multiManifest() {
  return { ...manifest(), sizeBytes: 1000, resources: [100, 200, 300, 400].map((sizeBytes, index) => ({ ...manifest().resources[0], publicPath: `/question-bank-assets/file-${index}.mp3`, sizeBytes })) };
}
function prepareMulti() {
  const value = multiManifest();
  mockNetwork.mockResolvedValue({ isConnected: true, type: 'WIFI' });
  mockRequest.mockImplementation(async (url: string) => url.includes('resolve-batch')
    ? value.resources.map(resource => ({ ...resource, url: `https://media.test${resource.publicPath}`, expiresIn: 300 })) : value);
  return value;
}
test('downloads bounded resources concurrently and reports bytes before any resource finishes', async () => {
  const value = prepareMulti();
  const held: { finish(): void; options: any }[] = [];
  mockCache.mockImplementation((_path, _url, _metadata, options) => new Promise(resolve => { held.push({ finish: () => resolve('file:sealed'), options }); }));
  await startDownload(value); await waitFor(() => expect(held).toHaveLength(4));
  held[0].options.onProgress(0.5); // 50 bytes out of 1000, not 1/4 files.
  expect(downloadSnapshot().listening?.downloadedBytes).toBe(50);
  expect(downloadSnapshot().listening?.completed).toBe(0);
  held[0].finish(); held[1].finish(); await waitFor(() => expect(downloadSnapshot().listening?.completed).toBe(2));
  expect(downloadSnapshot().listening?.downloadedBytes).toBe(300);
  held[2].finish(); held[3].finish();
  await waitFor(() => expect(downloadSnapshot().listening?.saved).toBeDefined());
  expect(mockVerify).toHaveBeenCalledTimes(4); expect(downloadSnapshot().listening?.downloadedBytes).toBe(1000);
  await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
});
test('one failed worker stops dispatch and waits for siblings; their late progress cannot revive the package', async () => {
  const value = prepareMulti();
  const held: { finish(): void; fail(): void; options: any }[] = [];
  mockCache.mockImplementation((_path, _url, _metadata, options) => new Promise((resolve, reject) => {
    held.push({ finish: () => resolve('file:sealed'), fail: () => reject(new Error('network_interrupted')), options });
  }));
  await startDownload(value); await waitFor(() => expect(held).toHaveLength(4)); held[0].fail();
  await waitFor(() => expect(held[1].options.isCurrent()).toBe(false));
  held[1].options.onProgress(1); expect(downloadSnapshot().listening?.downloadedBytes ?? 0).toBe(0);
  expect(mockVerify).not.toHaveBeenCalled(); held.slice(1).forEach(task => task.finish());
  await waitFor(() => expect(downloadSnapshot().listening?.phase).toBe('paused'));
  expect(held).toHaveLength(4); expect(downloadSnapshot().listening?.saved).toBeUndefined();
});
test('cancel then immediate resume waits for old workers and does not accept their completion', async () => {
  const value = prepareMulti(); const held: { finish(): void; options: any }[] = [];
  mockCache.mockImplementation((_path, _url, _metadata, options) => new Promise(resolve => { held.push({ finish: () => resolve('file:sealed'), options }); }));
  await startDownload(value); await waitFor(() => expect(held).toHaveLength(4));
  await cancelDownload('listening'); await startDownload(value);
  expect(downloadSnapshot().listening?.phase).toBe('queued');
  expect(held[0].options.isCurrent()).toBe(false); held[0].options.onProgress(1);
  expect(downloadSnapshot().listening?.downloadedBytes ?? 0).toBe(0);
  held.forEach(task => task.finish()); await waitFor(() => expect(held).toHaveLength(8));
  expect(downloadSnapshot().listening?.saved).toBeUndefined();
  await cancelDownload('listening'); held.slice(4).forEach(task => task.finish());
  await new Promise(resolve => setTimeout(resolve, 20)); expect(mockVerify).not.toHaveBeenCalled();
});
test('switching account while workers run ignores old progress and completion', async () => {
  const value = prepareMulti(); const held: { finish(): void; options: any }[] = [];
  mockCache.mockImplementation((_path, _url, _metadata, options) => new Promise(resolve => { held.push({ finish: () => resolve('file:sealed'), options }); }));
  await startDownload(value); await waitFor(() => expect(held).toHaveLength(4));
  mockAccount += '-new'; await prepareDownloads();
  held.forEach(task => { task.options.onProgress(1); task.finish(); });
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(downloadSnapshot()).toEqual({}); expect(mockVerify).not.toHaveBeenCalled();
});

test('reused files do not transfer again and final integrity failure never marks the package complete', async () => {
  const value = prepareMulti();
  mockPrepared.mockImplementation(async path => path === value.resources[0].publicPath);
  mockVerify.mockImplementation(async path => path !== value.resources[0].publicPath);
  await startDownload(value); await waitFor(() => expect(downloadSnapshot().listening?.phase).toBe('paused'));
  expect(mockCache).toHaveBeenCalledTimes(3); expect(downloadSnapshot().listening?.saved).toBeUndefined();
  expect(downloadSnapshot().listening?.target).toEqual(value);
});

test('concurrent workers renew an expired signature batch once before downloading remaining files', async () => {
  const value = prepareMulti();
  value.sizeBytes *= 2;
  value.resources.push(...value.resources.map(r => ({ ...r, publicPath: r.publicPath + '.extra' })));
  const clock = jest.spyOn(Date, 'now'); const originalNow = Date.now(); let elapsed = 0;
  clock.mockImplementation(() => originalNow + elapsed);
  let count = 0;
  mockCache.mockImplementation(async () => { if (++count === 2) elapsed = 301000; return 'file:sealed'; });
  try {
    await startDownload(value); await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
    expect(mockCache).toHaveBeenCalledTimes(8);
    expect(mockRequest.mock.calls.filter(([url]) => url.includes('resolve-batch'))).toHaveLength(2);
  } finally { clock.mockRestore(); }
});

function emitNetwork(value: any) {
  mockNetwork.mockResolvedValue(value);
  for (const listener of [...mockNetworkListeners]) listener(value);
}

test('app runtime resumes network interruption after screen subscriptions leave; user pause stays paused', async () => {
  const value = prepareMulti();
  const stop = observeDownloadRuntime();
  const held: { finish(): void; options: any }[] = [];
  mockCache.mockImplementation((_path, _url, _metadata, options) => new Promise(resolve => { held.push({ finish: () => resolve('file:sealed'), options }); }));
  try {
    await startDownload(value); await waitFor(() => expect(held).toHaveLength(4));
    emitNetwork({ isConnected: false });
    await waitFor(() => expect(downloadSnapshot().listening?.error).toBe('等待网络'));
    expect(downloadSnapshot().listening?.autoResume).toBe(true);
    held.forEach(task => task.finish());
    emitNetwork({ isConnected: true, type: 'WIFI' });
    await waitFor(() => expect(held).toHaveLength(8));
    await cancelDownload('listening');
    held.slice(4).forEach(task => task.finish());
    emitNetwork({ isConnected: false }); emitNetwork({ isConnected: true, type: 'WIFI' });
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(held).toHaveLength(8);
    expect(downloadSnapshot().listening?.autoResume).toBe(false);
  } finally { stop(); }
});

test('inactive does not pause downloads, background pauses and active resumes', async () => {
  const value = prepareMulti(); let onState!: (value: import('react-native').AppStateStatus) => void;
  const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => { onState = callback; return { remove() {} }; });
  const held: { finish(): void; options: any }[] = [];
  mockCache.mockImplementation((_path, _url, _metadata, options) => new Promise(resolve => { held.push({ finish: () => resolve('file:sealed'), options }); }));
  const stop = observeDownloadRuntime();
  try {
    await startDownload(value); await waitFor(() => expect(held).toHaveLength(4));
    onState('inactive'); expect(downloadSnapshot().listening?.phase).toBe('downloading');
    onState('background'); expect(downloadSnapshot().listening?.phase).toBe('paused');
    held.forEach(task => task.finish()); onState('active');
    await waitFor(() => expect(held).toHaveLength(8));
    await cancelDownload('listening'); held.slice(4).forEach(task => task.finish());
    await new Promise(resolve => setTimeout(resolve, 20));
  } finally { stop(); listener.mockRestore(); }
});

test('cold restart restores automatic task intent but never a manually paused package', async () => {
  const value = prepareMulti(); mockAccount += '-restart';
  mockValues.set("icao.downloads.v1." + mockAccount + ".production", JSON.stringify({
    listening: { phase: 'downloading', target: value },
    storytelling: { phase: 'paused', target: { ...value, bankId: 'storytelling' }, autoResume: false },
  }));
  const stop = observeDownloadRuntime();
  try {
    await waitFor(() => expect(downloadSnapshot().listening?.saved).toBeDefined());
    expect(downloadSnapshot().storytelling?.phase).toBe('paused');
    expect(mockRequest.mock.calls.some(([url]) => url.includes('storytelling'))).toBe(false);
    await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
  } finally { stop(); }
});

test('storage failure of one task does not mark a completed package failed', async () => {
  mockAccount += '-storage';
  mockValues.set("icao.downloads.v1." + mockAccount + ".production", JSON.stringify({ storytelling: { phase: 'idle', saved: { ...manifest(), bankId: 'storytelling' } } }));
  await prepareDownloads(); mockStorageFail = true;
  await expect(startDownload(manifest())).rejects.toThrow('storage_failed');
  expect(downloadSnapshot().listening?.phase).toBe('error');
  expect(downloadSnapshot().storytelling?.phase).toBe('idle');
  expect(downloadSnapshot().storytelling?.saved).toBeDefined();
  mockStorageFail = false;
});

test('newly verified files skip duplicate final hashing; reused files still verify', async () => {
  const value = prepareMulti();
  mockPrepared.mockImplementation(async path => path === value.resources[0].publicPath);
  mockCache.mockImplementation(async (_path, _url, _metadata, options) => { options.onVerified(); return 'file:sealed'; });
  await startDownload(value);
  await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
  expect(mockCache).toHaveBeenCalledTimes(3);
  expect(mockVerify).toHaveBeenCalledTimes(1);
  expect(mockVerify).toHaveBeenCalledWith(value.resources[0].publicPath, value.resources[0]);
  // Ample disk: one native lookup per file. A matching post-download version
  // needs neither another full scan nor a second credential renewal.
  expect(mockPrepared).toHaveBeenCalledTimes(value.resources.length);
  expect(downloadSnapshot().listening?.outdated).toBe(false);
});

test('a slow optional freshness check cannot stall the next package', async () => {
  const value = manifest();
  const story = { ...value, bankId: 'storytelling' };
  let finish!: (result: OfflineManifest) => void;
  let checks = 0;
  mockPrepared.mockResolvedValue(true);
  mockNetwork.mockResolvedValue({ isConnected: true });
  mockRequest.mockImplementation(async (url: string) => {
    if (url.includes('storytelling')) return story;
    if (++checks === 1) return value;
    return new Promise(resolve => { finish = resolve; });
  });
  await startDownload(value);
  await startDownload(story);
  try {
    await waitFor(() => expect(downloadSnapshot().storytelling?.saved).toBeDefined());
    expect(downloadSnapshot().listening?.saved).toEqual(value);
  } finally { finish?.(value); }
  await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
});

test('a failed package does not stop the next queued bank', async () => {
  const first = prepareMulti();
  const next = { ...first, bankId: 'storytelling', resources: [{ ...first.resources[0], publicPath: '/question-bank-assets/story.mp3' }] } as OfflineManifest;
  mockRequest.mockImplementation(async (url: string, options: any) => {
    if (url.includes('resolve-batch')) return JSON.parse(options.body).resources.map((resource: any) => ({ ...resource, sizeBytes: 100, url: 'https://test/audio', expiresIn: 300 }));
    return url.includes('storytelling') ? next : first;
  });
  mockCache.mockImplementation(async path => { if (path !== '/question-bank-assets/story.mp3') throw new Error('resource_checksum_mismatch'); return 'file:sealed'; });
  await startDownload(first); await startDownload(next);
  await waitFor(() => expect(downloadSnapshot().storytelling?.latest).toBeDefined());
  expect(downloadSnapshot().listening?.phase).toBe('paused');
  expect(downloadSnapshot().listening?.saved).toBeUndefined();
  expect(downloadSnapshot().storytelling?.phase).toBe('idle');
});

test('a rate-limited download resumes after its cooldown without a page or a new network event', async () => {
  jest.useFakeTimers();
  const value = prepareMulti();
  const normalRequest = mockRequest.getMockImplementation()!;
  mockRequest.mockRejectedValueOnce(Object.assign(new Error('content_credential_rate_limited'), { code: 'content_credential_rate_limited', status: 429, retryAfterSeconds: 5 })).mockImplementation(normalRequest);
  const stop = observeDownloadRuntime();
  try {
    await startDownload(value); await jest.advanceTimersByTimeAsync(0);
    expect(downloadSnapshot().listening).toMatchObject({ phase: 'paused', autoResume: true, error: '稍后重试', errorCode: 'content_credential_rate_limited' });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(4999); expect(mockRequest).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(downloadSnapshot().listening?.saved).toEqual(value);
    expect(downloadSnapshot().listening?.target).toBeUndefined();
  } finally { stop(); jest.useRealTimers(); }
});

test.each(['pause', 'delete', 'account'] as const)('a scheduled retry cannot undo %s', async action => {
  jest.useFakeTimers(); const value = prepareMulti();
  mockRequest.mockRejectedValue(Object.assign(new Error('content_credential_rate_limited'), { status: 429, retryAfterSeconds: 5 }));
  const stop = observeDownloadRuntime();
  try {
    await startDownload(value); await jest.advanceTimersByTimeAsync(0);
    if (action === 'pause') await cancelDownload('listening');
    else if (action === 'delete') await deleteDownload('listening');
    else { mockAccount += '-switched'; await prepareDownloads(); }
    await jest.advanceTimersByTimeAsync(6000);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    if (action === 'pause') expect(downloadSnapshot().listening?.autoResume).toBe(false);
    else expect(downloadSnapshot().listening).toBeUndefined();
  } finally { stop(); jest.useRealTimers(); }
});

test('restart preserves the cooldown without resuming manual pauses', async () => {
  jest.useFakeTimers(); const value = prepareMulti(); mockAccount += '-cooldown';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({
    listening: { phase: 'paused', target: value, autoResume: true, retryAt: Date.now() + 5000, error: '稍后重试' },
    storytelling: { phase: 'paused', target: { ...value, bankId: 'storytelling' }, autoResume: false },
  }));
  const stop = observeDownloadRuntime();
  try {
    await jest.advanceTimersByTimeAsync(0); expect(mockRequest).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(5000);
    expect(downloadSnapshot().listening?.saved).toBeDefined();
    expect(downloadSnapshot().storytelling?.autoResume).toBe(false);
  } finally { stop(); jest.useRealTimers(); }
});

test('an update check does not call an unfinished download up to date', async () => {
  mockAccount += '-unfinished';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'paused', target: manifest(), autoResume: false } }));
  await prepareDownloads();
  expect(await checkDownloadUpdates()).toBe('有未完成下载');
  expect(downloadSnapshot().listening?.autoResume).toBe(false);
});


test('3596169 credential failures recover once while explicit manual pauses remain paused', async () => {
  const value = prepareMulti(); mockAccount += '-legacy';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({
    listening: { phase: 'paused', target: value, autoResume: false, error: '待验证' },
    storytelling: { phase: 'paused', target: { ...value, bankId: 'storytelling' }, autoResume: false },
  }));
  await prepareDownloads();
  expect(downloadSnapshot().listening).toMatchObject({ autoResume: true, errorCode: 'legacy_credential_failure' });
  const stop = observeDownloadRuntime();
  try {
    await waitFor(() => expect(downloadSnapshot().listening?.saved).toBeDefined());
    expect(downloadSnapshot().storytelling?.autoResume).toBe(false);
  } finally { stop(); }
});

test('concurrent catalog refreshes share one comparison but a later check revalidates', async () => {
  mockAccount += '-reconcile';
  mockValues.set(`icao.downloads.v1.${mockAccount}.production`, JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  await prepareDownloads();
  mockRequest.mockResolvedValue(manifest());
  mockPrepared.mockResolvedValue(true);
  await Promise.all([reconcileDownloadedBank('listening'), reconcileDownloadedBank('listening')]);
  expect(mockPrepared).toHaveBeenCalledTimes(1);
  await reconcileDownloadedBank('listening');
  expect(mockPrepared).toHaveBeenCalledTimes(2);
});

test('pausing while probing local files cannot restart preparation or overwrite the pause', async () => {
  const value = prepareMulti();
  let unblock!: (value: boolean) => void;
  mockPrepared.mockReturnValueOnce(new Promise<boolean>(resolve => { unblock = resolve; }));
  await startDownload(value);
  await waitFor(() => expect(mockPrepared).toHaveBeenCalled());
  await cancelDownload('listening');
  unblock(false);
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(downloadSnapshot().listening).toMatchObject({ phase: 'paused', autoResume: false, target: value });
  expect(mockCache).not.toHaveBeenCalled();
});

test('a stale automatic restart cannot undo a manual pause during a network change', async () => {
  const value = prepareMulti();
  mockNetwork.mockResolvedValue({ isConnected: false });
  await startDownload(value);
  await waitFor(() => expect(downloadSnapshot().listening?.autoResume && downloadSnapshot().listening?.phase).toBe('paused'));
  const oldTarget = downloadSnapshot().listening!.target!;
  await cancelDownload('listening');
  mockNetwork.mockResolvedValue({ isConnected: true, type: 'WIFI' });
  await startDownload(oldTarget, false, true);
  expect(downloadSnapshot().listening).toMatchObject({ phase: 'paused', autoResume: false });
  expect(mockRequest).not.toHaveBeenCalled();
});

test('disk pressure stops an update before it invalidates the saved package', async () => {
  const disk = Paths as { availableDiskSpace: number };
  const original = disk.availableDiskSpace;
  mockAccount += '-disk';
  mockValues.set('icao.downloads.v1.' + mockAccount + '.production', JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  const replacement = { ...manifest(), version: 2, fingerprint: 'updated', resources: [{ ...manifest().resources[0], checksum: 'c'.repeat(64) }] };
  mockNetwork.mockResolvedValue({ isConnected: true });
  mockRequest.mockResolvedValue(replacement);
  try {
    disk.availableDiskSpace = 0;
    await startDownload(replacement);
    await waitFor(() => expect(downloadSnapshot().listening?.phase).toBe('paused'));
    expect(downloadSnapshot().listening).toMatchObject({ saved: manifest(), target: replacement, error: '空间不足' });
    expect(mockInvalidate).not.toHaveBeenCalled();
    expect(mockCache).not.toHaveBeenCalled();
  } finally { disk.availableDiskSpace = original; }
});

test('failure to save the final pointer leaves the previous package selected and update resumable', async () => {
  mockAccount += '-final-save';
  mockValues.set('icao.downloads.v1.' + mockAccount + '.production', JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  mockNetwork.mockResolvedValue({ isConnected: true });
  mockRequest.mockImplementation(async (url: string) => url.endsWith('all') ? manifest('all') : manifest());
  mockPrepared.mockResolvedValue(true);
  mockVerify.mockImplementationOnce(async () => { mockStorageFail = true; return true; });
  try {
    await startDownload(manifest('all'));
    await waitFor(() => expect(downloadSnapshot().listening?.phase).toBe('error'));
    expect(downloadSnapshot().listening).toMatchObject({ saved: manifest(), target: manifest('all'), error: '保存失败' });
  } finally { mockStorageFail = false; }
});

test('invalid manifest data cannot mark a saved resource obsolete', async () => {
  mockAccount += '-invalid';
  mockValues.set('icao.downloads.v1.' + mockAccount + '.production', JSON.stringify({ listening: { phase: 'idle', saved: manifest() } }));
  await prepareDownloads();
  mockNetwork.mockResolvedValue({ isConnected: true });
  const entry = manifest().resources[0];
  for (const bad of [
    { resources: [{ ...entry, checksum: '' }] },
    { resources: [{ ...entry, publicPath: '/pronunciation-assets/' + 'c'.repeat(64) + '.mp3' }] },
    { resources: [entry, entry], sizeBytes: 200 },
    { resources: [{ ...entry, sizeBytes: 0 }] },
    { resources: [{ ...entry, sizeBytes: 52_428_801 }], sizeBytes: 52_428_801 },
    { version: -1 }, { resources: [], topics: [{ topicId: 'incomplete' }] },
  ]) {
    mockRequest.mockResolvedValueOnce({ ...manifest(), ...bad });
    expect(await checkDownloadUpdates()).toBe('检查失败');
  }
  expect(mockInvalidate).not.toHaveBeenCalled();
  expect(downloadSnapshot().listening?.saved).toEqual(manifest());
});

test('retry after a dropped transfer renews its expired signed address without resending completed files', async () => {
  jest.useFakeTimers();
  const value = prepareMulti();
  let signatures = 0;
  const completed = new Set<string>();
  mockPrepared.mockImplementation(async path => completed.has(path));
  mockRequest.mockImplementation(async (url: string, options: any) => {
    if (!url.includes('resolve-batch')) return value;
    const signed = ++signatures;
    return JSON.parse(options.body).resources.map(({ publicPath }: { publicPath: string }) => ({
      ...value.resources.find(r => r.publicPath === publicPath), url: 'https://media.test/' + signed, expiresIn: 300,
    }));
  });
  mockCache.mockImplementation(async (path, url) => {
    if (path === value.resources[0].publicPath && url.endsWith('/1')) throw new Error('download_interrupted');
    completed.add(path); return 'file:ok';
  });
  try {
    await startDownload(value);
    await jest.advanceTimersByTimeAsync(1000);
    expect(downloadSnapshot().listening?.saved).toEqual(value);
    expect(signatures).toBe(2);
    expect(mockCache).toHaveBeenCalledTimes(5);
  } finally { jest.useRealTimers(); }
});

test('pause aborts outstanding batch requests and lets the queued package continue', async () => {
  const value = prepareMulti();
  const story = { ...manifest(), bankId: 'storytelling' };
  let pending: AbortSignal | undefined;
  mockRequest.mockImplementation(async (url: string, options: RequestInit) => {
    if (url.includes('storytelling')) return story;
    if (!url.includes('resolve-batch')) return value;
    if (pending) return [{ ...story.resources[0], url: 'https://media.test/next', expiresIn: 60 }];
    return new Promise((_resolve, reject) => {
      pending = options.signal!;
      pending.addEventListener('abort', () => reject(new Error('aborted')));
    });
  });
  await startDownload(value);
  await waitFor(() => expect(pending).toBeDefined());
  await startDownload(story);
  await cancelDownload('listening');
  expect(pending?.aborted).toBe(true);
  await waitFor(() => expect(downloadSnapshot().storytelling?.latest).toBeDefined());
  expect(downloadSnapshot().listening).toMatchObject({ phase: 'paused', autoResume: false });
  expect(mockCache).toHaveBeenCalledTimes(1);
});

test('pausing a stalled manifest refresh frees the queue without waiting for the API timeout', async () => {
  const value = prepareMulti();
  const story = { ...manifest(), bankId: 'storytelling' };
  let pending: AbortSignal | undefined;
  let release!: () => void;
  mockRequest.mockImplementation(async (url: string, options: RequestInit) => {
    if (url.includes('storytelling')) return story;
    if (url.includes('resolve-batch')) return [{ ...story.resources[0], url: 'https://media.test/next', expiresIn: 60 }];
    return new Promise((resolve, reject) => {
      release = () => resolve(value);
      pending = options.signal ?? undefined;
      pending?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  });
  try {
    await startDownload(value);
    await waitFor(() => expect(mockRequest).toHaveBeenCalled());
    await startDownload(story);
    await cancelDownload('listening');
    expect(pending?.aborted).toBe(true);
    await waitFor(() => expect(downloadSnapshot().storytelling?.latest).toBeDefined());
    expect(downloadSnapshot().listening?.phase).toBe('paused');
  } finally { release?.(); }
});

test.each(['valid', 'expired', 'wrong-release', 'corrupt'] as const)('resume only reuses verified cached topic data (%s)', async scenario => {
  const digest = 'b'.repeat(64);
  const value: OfflineManifest = { ...manifest(), resources: [], topics: [{
    bankId: 'listening', categoryId: 'category', topicId: 'topic', cardIds: ['card'], cardChecksums: { card: digest },
    cardResources: { card: [] }, metadataChecksum: digest, checksum: digest, sizeBytes: 100,
  }] };
  mockAccount += '-recover';
  mockValues.set('icao.downloads.v1.' + mockAccount + '.production', JSON.stringify({
    listening: { phase: 'paused', target: value, completed: 1, total: 1 },
  }));
  mockNetwork.mockResolvedValue({ isConnected: true });
  mockReadTopic.mockResolvedValue(scenario === 'expired' ? undefined : {
    id: 'topic', cards: [{ id: 'card', ...(scenario === 'corrupt' ? { extra: true } : {}) }],
    contentRelease: { bankId: 'listening', version: scenario === 'wrong-release' ? 2 : 1, checksum: value.checksum },
  });
  mockRequest.mockImplementation(async (url: string) => {
    if (url.includes('/categories/')) throw new Error('membership_required');
    return value;
  });
  await startDownload(value);
  if (scenario === 'valid') {
    await waitFor(() => expect(downloadSnapshot().listening?.latest).toBeDefined());
    expect(downloadSnapshot().listening?.saved).toEqual(value);
    expect(mockRequest.mock.calls.some(([url]) => url.includes('/categories/'))).toBe(false);
  } else {
    await waitFor(() => expect(downloadSnapshot().listening?.phase).toBe('paused'));
    expect(downloadSnapshot().listening?.saved).toBeUndefined();
    expect(mockRequest.mock.calls.some(([url]) => url.includes('/categories/'))).toBe(true);
  }
  expect(mockRebaseTopic).not.toHaveBeenCalled();
});

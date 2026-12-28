
let mockOffline = false;
jest.mock('@/features/question-bank/platform/use-connectivity', () => ({ useConnectivity: () => mockOffline ? 'offline' : 'online' }));
const mockSaved = { 'item-call-a': { id: 'call-a', kind: 'listen', title: 'Call A', version: 'radio-test', bytes: 40 } };
const mockDiscovery = { catalog: { version: 'radio-test', sections: [
  { id: 'atc', title: '精听', kind: 'listen', items: ['call-a', 'call-b'].map(id => ({ id, kind: 'listen', title: id, duration: 22 })) },
  { id: 'eng', title: '精读', kind: 'read', items: [{ id: 'article-a', kind: 'read', title: 'Fuel', duration: 63 }] },
] }, loaded: true, failed: false };
const mockDetail = (id: string) => ({ id, title: id, kind: id.startsWith('call') ? 'listen' : 'read',
  media: 'https://example.test/' + id + '.mp3?token=private',
  lines: [{ en: 'Turn right', zh: '右转', start: 0, end: 4 }, { en: 'Runway three', zh: '三号跑道', start: 4, end: 10 }] });
const mockLoadDetail = jest.fn(async (id: string) => mockDetail(id));
const mockReadDownload = jest.fn();
jest.mock('@/features/discovery-next/catalog', () => ({
  getDiscoverySnapshot: () => mockDiscovery, subscribeDiscoveryCatalog: () => () => undefined, refreshDiscovery: jest.fn(),
  loadResource: (id: string) => mockLoadDetail(id),
}));
jest.mock('@/features/question-bank/downloads/discovery-offline', () => ({
  readDiscoveryDownload: (id: string, owner: string) => mockReadDownload(id, owner),
  discoveryDownloads: () => ({ saved: mockSaved }), inspectDiscoveryDownloads: async () => undefined,
  subscribeDiscoveryDownloads: () => () => undefined,
}));
/* eslint-disable import/first */
import React from 'react';
import { AppState } from 'react-native';
import { Asset } from 'expo-asset';
import { act, render } from '@testing-library/react-native';
import type { RadioPlayerContextValue } from '../types';
import { RadioOperationCoordinator } from '../operation-coordinator';

jest.mock('expo-network', () => ({ getNetworkStateAsync: async () => ({ isConnected: true }), addNetworkStateListener: () => ({ remove() {} }) }));
const mockTracks = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, bankId: 'listening', bankTitle: '听力', categoryId: 'c', categoryTitle: 'C', topicId: 'topic', topicTitle: 'T', title: `T${i}`, audioText: '', audioPath: `/audio/${i}.mp3`, durationSeconds: 20, stableIndex: i }));
const mockCatalogs = [{ bankId: 'listening', title: '听力', nameEn: 'Listening', tracks: mockTracks }];
let mockSession: {user:{id:string}} | undefined = { user: { id: 'user-a' } };
let mockAccountPending = false;
let mockAccountId: string | undefined;
const mockClearAccount = jest.fn(async () => undefined);
const mockProgress = jest.fn(async () => ({ position: 3, duration: 20 }));
beforeEach(() => { jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({remove() {}})); mockAccountPending = false; mockAccountId = undefined; mockProgress.mockReset().mockResolvedValue({position:3,duration:20}); });
let mockProfile = { studyScope: 'all', target: 'icao4-first' };
const mockSelectionCatalogs = (selection?: { scope: string; target?: string }) => selection?.target === 'icao4-recert'
  ? [{ ...mockCatalogs[0], bankId: 'radiotelephony', tracks: mockTracks.map(track => ({ ...track, bankId: 'radiotelephony' })) }] : selection?.scope === 'crash'
  ? [{ ...mockCatalogs[0], tracks: mockTracks.slice(0, 2) }] : mockCatalogs;
let mockQueue: any[] = [];
let mockActive = 0;
let mockPlaybackHandler: ((event: any) => void) | undefined;
let mockContext: RadioPlayerContextValue;
let mockPlayback = 'paused';
let mockDeactivate: () => Promise<void>;
const mockResolve = jest.fn(async (path: string) => `file://${path}`);
const mockPlay = jest.fn(async () => undefined);
const mockPause = jest.fn(async () => undefined);
const mockAcquire = jest.fn(async () => ({ token: 'lease' }));
const mockCoordinator = new RadioOperationCoordinator();
const mockLoadCatalogs = jest.fn(async (_selection?: unknown, _options?: { complete?: boolean; directoryOnly?: boolean; onProgress?: (datasets: never[]) => void }) => []);
const mockHydrateTopic = jest.fn(async (value: unknown) => value);
const mockSaveSnapshot = jest.fn(async (_value: string) => undefined);
const mockReadSnapshot = jest.fn(async (): Promise<string | undefined> => undefined);
const mockEnsure = jest.fn(async (): Promise<void> => undefined);
const mockSeek = jest.fn(async (_position: number) => undefined);

const mockAnnotationStore = { version: 2, legacyImported: true, tagDefinitions: [{ id: 'good', label: '好题', color: 'green' }], highlightDefinitions: [], entries: Object.fromEntries(['t0', 't2', 't4'].map(cardId => [cardId, { bankId: 'listening', categoryId: 'c', topicId: 'topic', cardId, tagIds: ['good'], highlights: [], note: '', updatedAt: '' }])) };
jest.mock('@/features/question-bank/annotations/use-question-annotations', () => ({ useQuestionAnnotations: () => ({ store: mockAnnotationStore }) }));

jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ restoring: false, canAccessApp: !!mockSession, session: mockSession, account: mockSession && !mockAccountPending ? { accountId: mockAccountId ?? mockSession.user.id } : undefined }) }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => mockProfile }));
jest.mock('@/features/native-commercial-testflight/commerce-environment', () => ({ nativeCommerceEnvironmentSnapshot: () => 'production', subscribeNativeCommerceEnvironment: () => () => undefined }));
jest.mock('@/features/question-bank/data/repository.native', () => ({ getEmbeddedQuestionBanks: () => [] }));
jest.mock('@/features/question-bank/platform/resource-service', () => ({ resolveQuestionBankAsset: () => undefined, resolveRemoteQuestionBankAsset: (path: string) => mockResolve(path) }));
jest.mock('../catalog.native', () => ({ getEmbeddedRadioCatalogs: (selection: { scope: string }) => mockSelectionCatalogs(selection), loadRadioCatalogDatasets: (...args: Parameters<typeof mockLoadCatalogs>) => mockLoadCatalogs(...args), deriveRadioCatalogs: (_datasets: unknown, selection: { scope: string }) => mockSelectionCatalogs(selection).map(catalog => ({ ...catalog, tracks: catalog.tracks.map(track => ({ ...track })) })) }));
jest.mock('../catalog-hydration.native', () => ({ mergeRadioCatalogProgress: (incoming: unknown) => incoming, hydrateRadioCatalogTopic: (value: unknown) => mockHydrateTopic(value), nextRadioCatalogTopic: () => undefined }));
jest.mock('@/platform/audio', () => ({ audioSessionOrchestrator: { acquire: () => mockAcquire(), release: async () => undefined, register: (_owner: string, client: { deactivate: () => Promise<void> }) => { mockDeactivate = client.deactivate; return () => undefined; } } }));
jest.mock('../radio-player-storage', () => ({ activateRadioPlayerSession: async () => true, clearRadioPlayerAccountData: () => mockClearAccount(), readRadioPlayerSnapshot: () => mockReadSnapshot(), registerRadioPlayerRuntimeReset: () => () => undefined, saveRadioPlayerSnapshot: (value: string) => mockSaveSnapshot(value) }));
jest.mock('../track-player-runtime', () => ({
  ensureRadioTrackPlayer: () => mockEnsure(), setRadioContentPlaybackRate: () => undefined,
  setRadioRemoteHandlers: () => undefined,
  setRadioPlaybackHandler: (handler: typeof mockPlaybackHandler) => { mockPlaybackHandler = handler; },
  mutateRadioPlayer: (valid: () => boolean, fn: () => Promise<unknown>) => mockCoordinator.run(valid, fn),
}));
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: {
    reset: async () => { mockQueue = []; mockActive = 0; },
    add: async (tracks: any) => { mockQueue.push(...(Array.isArray(tracks) ? tracks : [tracks])); },
    remove: async (indexes: number[]) => { mockQueue = mockQueue.filter((_, i) => !indexes.includes(i)); mockActive -= indexes.length; },
    removeUpcomingTracks: async () => { mockQueue = mockQueue.slice(0, mockActive + 1); },
    getQueue: async () => [...mockQueue], getActiveTrackIndex: async () => mockActive,
    getActiveTrack: async () => mockQueue[mockActive], getProgress: () => mockProgress(),
    setRate: async () => undefined, setRepeatMode: async () => undefined, seekTo: (position: number) => mockSeek(position),
    skipToNext: async () => { mockActive += 1; mockPlaybackHandler?.({ type: 'active', track: mockQueue[mockActive] }); },
    pause: () => mockPause(), play: () => mockPlay(),
  },
  usePlaybackState: () => ({ state: mockPlayback }), useProgress: () => ({ position: 0, duration: 20 }),
  State: { Paused: 'paused', Playing: 'playing', Ended: 'ended', Buffering: 'buffering', Loading: 'loading' },
  RepeatMode: { Off: 'off', Track: 'track' },
  Event: { PlaybackActiveTrackChanged: 'active', PlaybackError: 'error', PlaybackQueueEnded: 'ended', RemoteDuck: 'duck' },
}));

import { RadioPlayerProvider, useRadioPlayer } from '../RadioPlayerProvider';
function Observer() { mockContext = useRadioPlayer(); return null; }
async function flush() { await act(async () => { for (let i = 0; i < 80; i += 1) await Promise.resolve(); }); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }

describe('radio native queue integration', () => {
  beforeEach(() => { mockAccountPending = false; mockPlayback = 'paused'; mockProfile = { studyScope: 'all', target: 'icao4-first' }; mockQueue = []; mockActive = 0; jest.clearAllMocks(); mockReadSnapshot.mockReset().mockResolvedValue(undefined); mockHydrateTopic.mockReset().mockImplementation(async value => value); mockLoadCatalogs.mockReset().mockResolvedValue([]); mockResolve.mockImplementation(async (path) => `file://${path}`); });
  afterEach(() => jest.restoreAllMocks());

  it('applies filtering to buffered audio, next/previous and shuffle while retaining the current track', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    await act(() => mockContext.play()); await flush();
    const playCalls = mockPlay.mock.calls.length;
    await act(() => mockContext.setQueueFilter!({ tags: true, tagIds: ['good'], highlights: false, highlightIds: [], notes: false })); await flush();
    expect(mockContext.currentTrack?.id).toBe('t0');
    expect(mockContext.currentCatalog?.tracks.map(item => item.id)).toEqual(['t0', 't2', 't4']);
    expect(mockContext.catalogs[0].tracks).toHaveLength(6);
    expect(mockPlay).toHaveBeenCalledTimes(playCalls);
    expect(mockQueue.filter(item => item.radioTrackKind === 'content').every(item => ['t0', 't2', 't4'].includes(item.radioTrackId))).toBe(true);
    await act(() => mockContext.next(false)); await flush();
    expect(mockContext.currentTrack?.id).toBe('t2');
    await act(() => mockContext.previous()); await flush();
    expect(mockContext.currentTrack?.id).toBe('t0');
    await act(() => mockContext.setMode('shuffle')); await flush();
    await act(() => mockContext.next(false)); await flush();
    expect(['t0', 't2', 't4']).toContain(mockContext.currentTrack?.id);
    await view.unmount();
  });

  it('pauses an excluded current track, handles no matches, and restores the full queue', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t1', true)); await flush();
    const playCalls = mockPlay.mock.calls.length;
    await act(() => mockContext.setQueueFilter!({ tags: true, tagIds: [], highlights: false, highlightIds: [], notes: false })); await flush();
    expect(mockContext.currentTrack?.id).toBe('t0');
    expect(mockPlay).toHaveBeenCalledTimes(playCalls);
    await act(() => mockContext.setQueueFilter!({ tags: false, tagIds: [], highlights: false, highlightIds: [], notes: true })); await flush();
    expect(mockContext.currentTrack).toBeUndefined();
    expect(mockQueue).toEqual([]);
    await act(() => mockContext.next()); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(playCalls);
    await act(() => mockContext.setQueueFilter!({ tags: false, tagIds: [], highlights: false, highlightIds: [], notes: false })); await flush();
    expect(mockContext.currentCatalog?.tracks).toHaveLength(6);
    expect(mockContext.currentTrack?.id).toBe('t0');
    expect(mockPlay).toHaveBeenCalledTimes(playCalls);
    await view.unmount();
  });

  it('can select an authorized bank whose protected questions are not loaded yet', async () => {
    mockCatalogs.push({ bankId: 'radiotelephony', title: '陆空通话', nameEn: 'Radiotelephony', tracks: [] });
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.activateSession()); await flush();
      const calls = mockLoadCatalogs.mock.calls.length;
      await act(() => mockContext.selectBank('radiotelephony')); await flush();
      expect(mockContext.currentCatalog?.bankId).toBe('radiotelephony');
      expect(mockLoadCatalogs).toHaveBeenCalledTimes(calls); // Switching must not cancel whole-directory hydration.
    } finally { await view.unmount(); mockCatalogs.pop(); }
  });

  it('removes buffered unavailable tracks when the downloadable catalog shrinks without a user filter', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.activateSession()); await flush();
      await act(() => mockContext.selectTrack('t0', true)); await flush();
      expect(mockQueue.filter(item => item.radioTrackKind === 'content').length).toBeGreaterThan(1);
      await act(() => {
        mockCatalogs[0].tracks = [mockTracks[0], mockTracks[4]];
        mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress?.([]);
      }); await flush();
      expect(mockContext.currentTrack?.id).toBe('t0');
      expect(mockQueue.filter(item => item.radioTrackKind === 'content').every(item => ['t0', 't4'].includes(item.radioTrackId))).toBe(true);
      await act(() => mockContext.next(false)); await flush();
      expect(mockContext.currentTrack?.id).toBe('t4');
    } finally { await view.unmount(); mockCatalogs[0].tracks = mockTracks; }
  });

  it('restores a remembered member question after switching back to an unloaded bank', async () => {
    mockCatalogs.push({ bankId: 'radiotelephony', title: '陆空通话', nameEn: 'Radiotelephony', tracks: [] });
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.activateSession()); await flush();
      await act(() => mockContext.selectTrack('t4', false)); await flush();
      mockCatalogs[0].tracks = mockTracks.slice(0, 1);
      await act(() => mockContext.selectBank('radiotelephony')); await flush();
      await act(() => mockContext.selectBank('listening')); await flush();
      await act(() => {
        mockCatalogs[0].tracks = mockTracks;
        mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress?.([]);
      }); await flush();
      expect(mockContext.currentTrack?.id).toBe('t4');
    } finally { await view.unmount(); mockCatalogs[0].tracks = mockTracks; mockCatalogs.pop(); }
  });

  it('keeps startup metadata-only and requests only missing directory positions when the radio session opens', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockLoadCatalogs).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ complete: false, bankId: 'listening' }));
    await act(() => mockContext.activateSession()); await flush();
    expect(mockLoadCatalogs).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ complete: true, directoryOnly: true, bankId: 'listening' }));
    await view.unmount();
  });

  it('keeps one cold audio preparation through directory updates and plays its first result', async () => {
    const slow = deferred<string>();
    mockResolve.mockImplementation(path => path === '/audio/0.mp3' ? slow.promise : Promise.resolve(`file://${path}`));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    const progress = mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress;
    for (let i = 0; i < 5; i++) {
      await act(() => progress?.([])); await flush();
      expect(mockContext.currentCatalog?.tracks).toHaveLength(6);
      expect(mockContext.currentIndex).toBe(0);
    }
    await act(() => { void mockContext.play(); }); await flush();
    expect(mockResolve).toHaveBeenCalledTimes(1);
    await act(() => slow.resolve('file:///first.mp3')); await flush();
    expect(mockQueue[0]).toMatchObject({ radioTrackId: 't0', url: 'file:///first.mp3' });
    expect(mockContext.loading).toBe(false);
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(mockResolve.mock.calls.filter(([path]) => path === '/audio/0.mp3')).toHaveLength(1);
    await act(() => progress?.([])); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('keeps the latest bank selection while an older bank is still preparing', async () => {
    const slow = deferred<string>();
    mockCatalogs.push({ bankId: 'radiotelephony', title: '陆空通话', nameEn: 'Radiotelephony', tracks: [{ ...mockTracks[5], bankId: 'radiotelephony', id: 'other', audioPath: '/other.mp3' }] });
    mockResolve.mockImplementation(path => path === '/audio/0.mp3' ? slow.promise : Promise.resolve(`file://${path}`));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.activateSession()); await flush();
      await act(() => mockContext.selectBank('radiotelephony')); await flush();
      await act(() => slow.resolve('file:///old-bank.mp3')); await flush();
      expect(mockContext.currentCatalog?.bankId).toBe('radiotelephony');
      expect(mockQueue[0]).toMatchObject({ radioBankId: 'radiotelephony', radioTrackId: 'other' });
      expect(mockQueue.some(track => track.url === 'file:///old-bank.mp3')).toBe(false);
      expect(mockContext.loading).toBe(false);
    } finally { await view.unmount(); mockCatalogs.pop(); }
  });

  it.each([false, true])('keeps metadata hydration stable and honors a newer selection: %s', async (switchTrack) => {
    const topic = deferred<unknown>();
    mockHydrateTopic.mockImplementation(() => topic.promise);
    mockCatalogs[0].tracks = [{ ...mockTracks[0], audioPath: '', contentLoaded: false } as typeof mockTracks[number], ...mockTracks.slice(1)];
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.setMode('repeatOne')); await flush();
      await act(() => mockContext.activateSession()); await flush();
      for (let i = 0; i < 3; i++) {
        await act(() => mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress?.([])); await flush();
      }
      expect(mockHydrateTopic).toHaveBeenCalledTimes(1);
      expect(mockResolve).not.toHaveBeenCalled();
      if (switchTrack) { await act(() => mockContext.selectTrack('t5', true)); await flush(); }
      else { await act(() => { void mockContext.play(); }); await flush(); }
      mockCatalogs[0].tracks = mockTracks;
      await act(() => mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress?.([])); await flush();
      await act(() => topic.resolve([])); await flush();
      expect(mockContext.currentCatalog?.tracks).toHaveLength(6);
      expect(mockQueue[0].radioTrackId).toBe(switchTrack ? 't5' : 't0');
      expect(mockContext.loading).toBe(false);
      expect(mockPlay).toHaveBeenCalledTimes(1);
      if (switchTrack) expect(mockResolve.mock.calls.some(([path]) => path === '/audio/0.mp3')).toBe(false);
    } finally { await view.unmount(); mockCatalogs[0].tracks = mockTracks; }
  });

  it('preserves the restored position while directory refreshes and Play reuse the initial preparation', async () => {
    mockReadSnapshot.mockResolvedValueOnce(JSON.stringify({ schemaVersion: 1, bankId: 'listening', trackId: 't0', position: 7,
      mode: 'repeatOne', subtitleMode: 'off', rate: 1, intervalSeconds: 0, bankTrackIds: { listening: 't0' } }));
    const slow = deferred<string>();
    mockResolve.mockImplementation(() => slow.promise);
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    await act(() => mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress?.([])); await flush();
    await act(() => { void mockContext.play(); }); await flush();
    await act(() => slow.resolve('file:///restored.mp3')); await flush();
    expect(mockResolve).toHaveBeenCalledTimes(1);
    expect(mockSeek).toHaveBeenCalledWith(7);
    expect(mockPlay).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('never installs an old account audio result after the owner changes', async () => {
    const oldSession = mockSession;
    const slow = deferred<string>();
    mockResolve.mockImplementationOnce(() => slow.promise);
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.activateSession()); await flush();
      mockSession = { user: { id: 'user-b' } };
      await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
      await act(() => slow.resolve('file:///old-account.mp3')); await flush();
      expect(mockQueue.some(track => track.url === 'file:///old-account.mp3')).toBe(false);
      expect(mockContext.loading).toBe(false);
    } finally { await view.unmount(); mockSession = oldSession; }
  });

  it('replaces an in-flight source when its audio path changes and ignores the old completion', async () => {
    const slow = deferred<string>();
    mockResolve.mockImplementation(path => path === '/audio/0.mp3' ? slow.promise : Promise.resolve(`file://${path}`));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    try {
      await act(() => mockContext.activateSession()); await flush();
      mockCatalogs[0].tracks = [{ ...mockTracks[0], audioPath: '/updated.mp3' }, ...mockTracks.slice(1)];
      await act(() => mockLoadCatalogs.mock.calls.at(-1)?.[1]?.onProgress?.([])); await flush();
      await act(() => slow.resolve('file:///outdated.mp3')); await flush();
      expect(mockQueue[0].url).toBe('file:///updated.mp3');
      expect(mockContext.loading).toBe(false);
    } finally { await view.unmount(); mockCatalogs[0].tracks = mockTracks; }
  });

  it('clears a failed preparation so explicit retry can succeed', async () => {
    mockResolve.mockRejectedValue(Object.assign(new Error('not_found'), { status: 404 }));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    expect(mockContext.loading).toBe(false);
    expect(mockContext.error).toBeDefined();
    mockResolve.mockImplementation(async path => `file://${path}`);
    await act(() => mockContext.retry()); await flush();
    expect(mockContext.error).toBeUndefined();
    expect(mockQueue[0].radioTrackId).toBe('t0');
    expect(mockPlay).toHaveBeenCalled();
    await view.unmount();
  });

  it('shows directory failures and lets the user retry without restarting the app', async () => {
    mockLoadCatalogs.mockRejectedValueOnce(new Error('network unavailable'));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockContext.catalogError).toBe('播放目录加载失败，请重试'); expect(mockContext.error).toBeUndefined();
    expect(mockContext.loading).toBe(false);
    await act(() => mockContext.retryCatalog?.()); await flush();
    expect(mockLoadCatalogs).toHaveBeenCalledTimes(2);
    expect(mockContext.error).toBeUndefined();
    expect(mockContext.catalogError).toBeUndefined();
    expect(mockContext.loading).toBe(false);
    expect(mockContext.catalogs[0].tracks).toHaveLength(6);
    await view.unmount();
  });

  it('clears the previous scope queue and rejects its late audio preparation', async () => {
    const slow = deferred<string>();
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    mockResolve.mockImplementation((path) => path === '/audio/5.mp3' ? slow.promise : Promise.resolve(`file://${path}`));
    await act(() => mockContext.selectTrack('t5', true)); await flush();
    mockProfile = { ...mockProfile, studyScope: 'crash' };
    await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    const playCount = mockPlay.mock.calls.length;
    slow.resolve('file:///audio/5.mp3'); await flush();
    expect(mockContext.catalogs[0].tracks.map(track => track.id)).toEqual(['t0', 't1']);
    expect(mockContext.currentTrack).toBeUndefined(); // Out-of-scope identity stays remembered, never replaced by the first question.
    expect(mockQueue).toEqual([]);
    expect(mockPlay).toHaveBeenCalledTimes(playCount);
    await view.unmount();
  });

  it.each(['order', 'repeatOne', 'shuffle'] as const)('keeps bundled artwork on every content and interval through %s transitions', async (mode) => {
    const artwork = 'file:///app/assets/icon-native.png';
    jest.spyOn(Asset, 'fromModule').mockReturnValue({ localUri: null, uri: artwork } as Asset);
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.setMode(mode));
    await act(() => mockContext.setIntervalSeconds(5)); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    expect(mockQueue.filter((track) => track.radioTrackKind === 'content')).toHaveLength(4);
    expect(mockQueue.filter((track) => track.radioTrackKind === 'interval')).toHaveLength(3);
    expect(mockQueue.every((track) => track.artwork === artwork)).toBe(true);
    mockActive = 1;
    await act(() => mockPlaybackHandler?.({ type: 'active', track: mockQueue[1] })); await flush();
    expect(mockContext.waitingForNext).toBe(true);
    expect(mockQueue[mockActive].artwork).toBe(artwork);
    mockActive = 2;
    await act(() => mockPlaybackHandler?.({ type: 'active', track: mockQueue[2] })); await flush();
    await act(() => mockContext.pause()); await flush();
    await act(() => mockContext.play()); await flush();
    expect(mockQueue.every((track) => track.artwork === artwork)).toBe(true);
    expect(mockQueue[0].radioTrackKind).toBe('content');
    await view.unmount();
  });

  it('still plays and prepares successors if artwork resolution fails', async () => {
    jest.spyOn(Asset, 'fromModule').mockImplementation(() => { throw new Error('missing_artwork'); });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    expect(mockPlay).toHaveBeenCalled();
    expect(mockQueue).toHaveLength(4);
    expect(mockContext.error).toBeUndefined();
    await view.unmount();
  });

  it('keeps a bounded prepared native window while automatic transitions prune history', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    expect(mockQueue.map((track) => track.radioTrackId)).toEqual(['t0', 't1', 't2', 't3']);
    mockActive = 1;
    await act(() => mockPlaybackHandler?.({ type: 'active', track: mockQueue[1] })); await flush();
    expect(mockContext.currentTrack?.id).toBe('t1');
    expect(mockQueue.map((track) => track.radioTrackId)).toEqual(['t1', 't2', 't3', 't4']);
    expect(mockQueue).toHaveLength(4);
    await view.unmount();
  });
  it('starts selected audio without waiting for the next resource and lets pause win', async () => {
    const next = deferred<string>();
    mockResolve.mockImplementation((path) => path === '/audio/1.mp3' ? next.promise : Promise.resolve(`file://${path}`));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    expect(mockPlay).toHaveBeenCalled();
    await act(() => mockContext.pause()); await flush();
    const playCount = mockPlay.mock.calls.length;
    next.resolve('file:///audio/1.mp3'); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(playCount);
    await view.unmount();
  });
  it('discards a late selected resource after stop and does not recreate the queue', async () => {
    const slow = deferred<string>();
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    mockResolve.mockImplementation((path) => path === '/audio/5.mp3' ? slow.promise : Promise.resolve(`file://${path}`));
    await act(() => mockContext.selectTrack('t5', true)); await flush();
    await act(() => mockContext.stopAndClear()); await flush();
    const playCount = mockPlay.mock.calls.length;
    slow.resolve('file:///audio/5.mp3'); await flush();
    expect(mockQueue).toEqual([]);
    expect(mockPlay).toHaveBeenCalledTimes(playCount);
    expect(mockContext.sessionVisible).toBe(false);
    await view.unmount();
  });
  it('does not restart playback when the user pauses during current resource preparation', async () => {
    const slow = deferred<string>();
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    mockResolve.mockImplementation((path) => path === '/audio/5.mp3' ? slow.promise : Promise.resolve(`file://${path}`));
    await act(() => mockContext.selectTrack('t5', true)); await flush();
    await act(() => mockContext.pause()); await flush();
    const playCount = mockPlay.mock.calls.length;
    slow.resolve('file:///audio/5.mp3'); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(playCount);
    expect(mockQueue[0].radioTrackId).toBe('t5');
    await view.unmount();
  });
  it('does not download radio resources merely because the App started', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockResolve).not.toHaveBeenCalled();
    expect(mockQueue).toEqual([]);
    await view.unmount();
  });
  it('performs one automatic content retry then exposes an actionable error', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    const initialPlayCount = mockPlay.mock.calls.length;
    await act(() => mockPlaybackHandler?.({ type: 'error', code: 'network-error' })); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(initialPlayCount + 1);
    await act(() => mockPlaybackHandler?.({ type: 'error', code: 'network-error' })); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(initialPlayCount + 1);
    expect(mockContext.error).toContain('网络');
    expect(mockContext.loading).toBe(false);
    await view.unmount();
  });
  it('does not append the old order-mode prefetch after changing to repeat-one', async () => {
    const delayed = deferred<string>();
    mockResolve.mockImplementation((path) => path === '/audio/1.mp3' ? delayed.promise : Promise.resolve(`file://${path}`));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    await act(() => mockContext.setMode('repeatOne')); await flush();
    delayed.resolve('file:///audio/1.mp3'); await flush();
    expect(mockQueue.map((track) => track.radioTrackId)).toEqual(['t0']);
    await view.unmount();
  });

  it('resumes only when the interruption ended permits it and user intent is unchanged', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    const playingCount = mockPlay.mock.calls.length;
    await act(() => mockPlaybackHandler?.({ type: 'duck', paused: true })); await flush();
    await act(() => mockPlaybackHandler?.({ type: 'duck', paused: false })); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(playingCount + 1);
    await act(() => mockPlaybackHandler?.({ type: 'duck', paused: true })); await flush();
    await act(() => mockContext.pause()); await flush();
    await act(() => mockPlaybackHandler?.({ type: 'duck', paused: false })); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(playingCount + 1);
    await view.unmount();
  });

  it('removing an active gap in repeat-one switches to content instead of repeating silence', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.setMode('repeatOne'));
    await act(() => mockContext.setIntervalSeconds(5)); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    expect(mockQueue[1].radioTrackKind).toBe('interval');
    mockActive = 1;
    await act(() => mockPlaybackHandler?.({ type: 'active', track: mockQueue[1] })); await flush();
    expect(mockContext.waitingForNext).toBe(true);
    await act(() => mockContext.setIntervalSeconds(0)); await flush();
    expect(mockQueue).toHaveLength(1);
    expect(mockQueue[0].radioTrackKind).toBe('content');
    expect(mockQueue[0].radioTrackId).toBe('t0');
    expect(mockContext.waitingForNext).toBe(false);
    await view.unmount();
  });

  it('pauses unconditionally for an exclusive owner transfer even if Play is tapped while queued', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    const blocked = deferred<void>();
    const gate = mockCoordinator.run(() => true, () => blocked.promise);
    await Promise.resolve();
    const before = mockPause.mock.calls.length;
    await act(async () => {
      const deactivation = mockDeactivate();
      // This sets playback intent immediately, while native transfer is still waiting.
      const slow = deferred<string>();
      mockResolve.mockImplementation(() => slow.promise);
      const playing = mockContext.play();
      await Promise.resolve();
      blocked.resolve();
      await gate;
      await deactivation;
      expect(mockPause.mock.calls.length).toBeGreaterThan(before);
      mockContext.stopAndClear();
      slow.resolve('file:///unused.mp3');
      await playing;
    });
    await flush();
    await view.unmount();
  });
  it('does not restart an automatically advanced track when Next is tapped before refill', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectTrack('t0', true)); await flush();
    mockActive = 1;
    await act(async () => {
      mockPlaybackHandler?.({ type: 'active', track: mockQueue[1] });
      await mockContext.next();
    });
    await flush();
    expect(mockContext.currentTrack?.id).toBe('t2');
    expect(mockQueue[0].radioTrackId).toBe('t2');
    await view.unmount();
  });

});


it('keeps playing, pause and timeline available while directory hydration is still pending', async () => {
  let finish!: (value: never[]) => void;
  mockLoadCatalogs.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  mockPlayback = 'playing';
  const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
  expect(mockContext.catalogLoading).toBe(true);
  expect(mockContext.loading).toBe(false);
  expect(mockContext.buffering).toBe(false);
  expect(mockContext.playing).toBe(true);
  await act(() => mockContext.pause()); await flush();
  expect(mockPause).toHaveBeenCalled();
  await act(async () => finish([])); await flush();
  expect(mockContext.catalogLoading).toBe(false);
  await view.unmount();
});

it('refreshes radio content on same-account membership activation without waiting for relogin',async()=>{
 const {beginCommerceEntitlementGeneration,publishCommerceEntitlementChange,resetCommerceEntitlementEventsForTests}=jest.requireActual('@/features/native-commercial-testflight/commerce-entitlement-events') as typeof import('@/features/native-commercial-testflight/commerce-entitlement-events');
 resetCommerceEntitlementEventsForTests();mockLoadCatalogs.mockClear();
 const owner=beginCommerceEntitlementGeneration('user-a');
 const view=await render(<RadioPlayerProvider><Observer/></RadioPlayerProvider>);await flush();
 const before=mockLoadCatalogs.mock.calls.length;
 await act(()=>{publishCommerceEntitlementChange({...owner,reason:'purchase',snapshot:{serverTime:'2026-10-25T01:00:00Z',membership:{active:true,expiresAt:'2027-01-01T00:00:00Z'}} as never});});await flush();
 expect(mockLoadCatalogs.mock.calls.length).toBe(before+1);
 await act(()=>{publishCommerceEntitlementChange({...owner,reason:'manual-refresh',snapshot:{serverTime:'2026-10-25T01:01:00Z',membership:{active:true,expiresAt:'2027-01-01T00:00:00Z'}} as never});});await flush();
 expect(mockLoadCatalogs.mock.calls.length).toBe(before+1);
 await view.unmount();resetCommerceEntitlementEventsForTests();
});

it('allows an unsigned guest to load the directory and play free audio', async () => {
  const session = mockSession;
  mockSession = undefined;
  mockLoadCatalogs.mockResolvedValue([]);
  mockResolve.mockImplementation(async path => `file://${path}`);
  const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
  try {
    await flush();
    expect(mockLoadCatalogs).toHaveBeenCalled();
    await act(async () => { await mockContext.play(); });
    await flush();
    expect(mockQueue.some(track => track.radioTrackId === mockTracks[0].id)).toBe(true);
  } finally { await view.unmount(); mockSession = session; }
});

describe('durable radio resume', () => {
  const snapshot = (playing = true) => JSON.stringify({ schemaVersion: 3, userId: 'user-a', bankId: 'listening', trackId: 't4', position: 12,
    mode: 'shuffle', subtitleMode: 'bilingual', rate: 1.25, intervalSeconds: 5, bankTrackIds: { listening: 't4' }, playing,
    filter: { tags: true, tagIds: ['good'], highlights: false, highlightIds: [], notes: false }, shuffle: { history: ['t0', 't4', 't2'], cursor: 1 } });
  beforeEach(() => { mockSession = {user:{id:'user-a'}}; mockProfile = { studyScope: 'all', target: 'icao4-first' }; mockQueue = []; mockActive = 0; mockPlayback = 'paused'; jest.clearAllMocks(); mockReadSnapshot.mockReset(); mockLoadCatalogs.mockReset().mockResolvedValue([]); mockHydrateTopic.mockReset().mockImplementation(async x => x); mockResolve.mockReset().mockImplementation(async p => `file://${p}`); });
  it('waits for the stable account identity before touching an existing snapshot', async () => {
    mockSession = { user: { id: 'auth-user-different-from-account' } };
    mockAccountId = 'user-a'; mockAccountPending = true;
    mockReadSnapshot.mockResolvedValue(snapshot());
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockReadSnapshot).not.toHaveBeenCalled(); expect(mockSaveSnapshot).not.toHaveBeenCalled(); expect(mockClearAccount).not.toHaveBeenCalled();
    mockAccountPending = false;
    await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockContext.currentTrack?.id).toBe('t4'); expect(mockContext.position).toBe(12);
    expect(mockContext.queueFilter?.tagIds).toEqual(['good']); expect(mockClearAccount).not.toHaveBeenCalled();
    await view.unmount();
  });
  it('uses the hydrated profile default only before any question has been selected', async () => {
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockSaveSnapshot).not.toHaveBeenCalled();
    mockProfile = { studyScope: 'all', target: 'icao4-recert' };
    await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockContext.currentCatalog?.bankId).toBe('radiotelephony');
    await act(() => mockContext.play()); await flush();
    expect(mockPlay).toHaveBeenCalled();
    await view.unmount();
  });
  it('selects a matching question when a saved bank question is excluded by the active filter', async () => {
    const saved = JSON.parse(snapshot(false)); saved.trackId = 't0'; saved.bankTrackIds.listening = 't1';
    mockReadSnapshot.mockResolvedValue(JSON.stringify(saved));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.selectBank('listening')); await flush();
    expect(mockContext.currentTrack?.id).toBe('t0'); expect(mockPlay).not.toHaveBeenCalled();
    await view.unmount();
  });
  it('coalesces background saving with the final native close sample', async () => {
    let background: ((state: import('react-native').AppStateStatus) => void) | undefined;
    const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, callback) => { background = callback; return {remove() {}}; });
    mockReadSnapshot.mockResolvedValue(snapshot(false));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    const progress = deferred<{position:number;duration:number}>(); mockProgress.mockReturnValueOnce(progress.promise);
    await act(() => mockContext.stopAndClear());
    await act(() => background?.('background'));
    await act(async () => progress.resolve({position:14,duration:20})); await flush();
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]).position).toBe(14);
    await view.unmount(); listener.mockRestore();
  });
  it('resumes the prepared shuffle successor after closing during an interval', async () => {
    mockReadSnapshot.mockResolvedValue(snapshot());
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    const gap = mockQueue.findIndex(track => track.radioTrackKind === 'interval'); mockActive = gap;
    await act(() => mockPlaybackHandler?.({type:'active',track:mockQueue[gap]})); await flush();
    expect(mockContext.waitingForNext).toBe(true);
    await act(() => mockContext.stopAndClear()); await flush();
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]).completed).toBe(true);
    await act(() => mockContext.activateSession()); await flush();
    expect(mockContext.currentTrack?.id).toBe('t2');
    expect(mockQueue[0].radioTrackId).toBe('t2');
    await view.unmount();
  });
  it('waits for storage, restores settings/filter/random history, and stays silent until explicit entry', async () => {
    const read = deferred<string>(); mockReadSnapshot.mockReturnValue(read.promise);
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    expect(mockSaveSnapshot).not.toHaveBeenCalled(); expect(mockPlay).not.toHaveBeenCalled();
    read.resolve(snapshot()); await flush();
    expect(mockContext.currentTrack?.id).toBe('t4'); expect(mockContext.mode).toBe('shuffle');
    expect(mockContext.rate).toBe(1.25); expect(mockContext.subtitleMode).toBe('bilingual');
    expect(mockContext.intervalSeconds).toBe(5); expect(mockContext.queueFilter?.tagIds).toEqual(['good']);
    expect(mockPlay).not.toHaveBeenCalled();
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]).position).toBe(12);
    await act(() => mockContext.activateSession()); await flush();
    expect(mockSeek).toHaveBeenCalledWith(12); expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(mockQueue.filter(x => x.radioTrackKind === 'content')[1].radioTrackId).toBe('t2');
    await view.unmount();
  });
  it('preserves explicit pause across entry and persists native position before close resets it', async () => {
    mockReadSnapshot.mockResolvedValue(snapshot(false));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    expect(mockPlay).not.toHaveBeenCalled(); expect(mockSeek).toHaveBeenCalledWith(12);
    await act(() => mockContext.stopAndClear()); await flush();
    const saved = JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]);
    expect(saved.trackId).toBe('t4'); expect(saved.playing).toBe(false); expect(saved.position).toBe(3); // Actual native progress; hook still reports zero.
    await act(() => mockContext.activateSession()); await flush();
    expect(mockPlay).not.toHaveBeenCalled();
    await view.unmount();
  });
  it('finishes a close snapshot and native reset before handing audio to a new owner', async () => {
    mockReadSnapshot.mockResolvedValue(snapshot(false));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    const write = deferred<undefined>(); mockSaveSnapshot.mockReturnValueOnce(write.promise);
    await act(() => mockContext.stopAndClear()); await flush();
    let transferred = false;
    const transfer = mockDeactivate().then(() => { transferred = true; });
    await flush(); expect(transferred).toBe(false); expect(mockQueue.length).toBeGreaterThan(0);
    await act(async () => {write.resolve(undefined); await transfer;}); await flush();
    expect(mockQueue).toEqual([]);
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]).position).toBe(3);
    await view.unmount();
  });
  it('does not overwrite a missing remembered identity during a temporary catalog failure', async () => {
    const missing = JSON.parse(snapshot()); missing.trackId = 'temporarily-unavailable'; missing.shuffle = {history:[missing.trackId],cursor:0};
    mockReadSnapshot.mockResolvedValue(JSON.stringify(missing)); mockLoadCatalogs.mockRejectedValue(new Error('network timeout'));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    expect(mockContext.currentTrack).toBeUndefined(); expect(mockPlay).not.toHaveBeenCalled();
    expect(mockSaveSnapshot.mock.calls.map(([raw])=>JSON.parse(raw)).every(x=>x.trackId===missing.trackId && x.position===12)).toBe(true);
    await view.unmount();
  });
  it('persists an empty filter without substituting the default first question', async () => {
    mockReadSnapshot.mockResolvedValue(snapshot(false));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.setQueueFilter!({tags:false,tagIds:[],highlights:false,highlightIds:[],notes:true})); await flush();
    expect(mockContext.currentTrack).toBeUndefined();
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]).filter.notes).toBe(true);
    await view.unmount();
  });
});


it('keeps navigation mounted and remembers an entry made while native setup is pending', async () => {
  const setup = deferred<void>(); mockEnsure.mockImplementationOnce(() => setup.promise);
  let mounts = 0, unmounts = 0;
  function Screen() { const radio = useRadioPlayer(); const activate = React.useRef(radio.activateSession); React.useEffect(() => { mounts += 1; activate.current(); return () => { unmounts += 1; }; }, []); return null; }
  const view = await render(<RadioPlayerProvider><Screen /><Observer /></RadioPlayerProvider>);
  expect(mounts).toBe(1);
  await act(() => setup.resolve()); await flush();
  expect(mounts).toBe(1); expect(unmounts).toBe(0);
  expect(mockContext.sessionVisible).toBe(true);
  await view.unmount();
});

it('persists first-use preferences and filters before any playback', async () => {
  mockReadSnapshot.mockResolvedValue(undefined); mockSaveSnapshot.mockClear();
  const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
  await act(() => { mockContext.setRate(1.5); mockContext.setMode('shuffle'); mockContext.setIntervalSeconds(3); mockContext.setSubtitleMode('english'); }); await flush();
  await act(() => mockContext.setQueueFilter!({ tags: true, tagIds: ['good'], highlights: false, highlightIds: [], notes: false })); await flush();
  await act(() => mockContext.stopAndClear()); await flush();
  const saved = JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]);
  expect(saved).toMatchObject({ trackId: 't0', rate: 1.5, mode: 'shuffle', intervalSeconds: 3, subtitleMode: 'english', playing: false, filter: {tags: true} });
  await view.unmount();
});

describe('native discovery radio', () => {
  beforeEach(() => {
    mockSession = { user: { id: 'user-a' } };
    mockQueue = []; mockActive = 0;
    jest.clearAllMocks();
    mockReadSnapshot.mockReset().mockResolvedValue(undefined);
    mockLoadCatalogs.mockReset().mockResolvedValue([]);
    mockOffline = false; mockReadDownload.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('loads only the active native window and keeps the next subtitles when browsing 93 articles and 59 calls', async () => {
    const original = mockDiscovery.catalog.sections;
    mockDiscovery.catalog.sections = original.map(section => ({ ...section, items: Array.from(
      { length: section.kind === 'read' ? 93 : 59 },
      (_, i) => ({ ...section.items[0], id: (section.kind === 'read' ? 'article-' : 'call-') + i }),
    ) }));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    try {
      await flush(); await act(() => mockContext.activateSession()); await flush();
      expect(mockLoadDetail).not.toHaveBeenCalled();
      await act(() => mockContext.selectBank('series-eng')); await flush();
      expect(mockContext.currentCatalog?.tracks).toHaveLength(93);
      expect(mockContext.catalogs.find(item => item.bankId === 'series-atc')?.tracks).toHaveLength(59);
      expect(mockLoadDetail.mock.calls.map(([id]) => id)).toEqual(['article-0', 'article-1', 'article-2', 'article-3']);
      for (const item of mockContext.currentCatalog!.tracks.slice(80, 90)) {
        await act(async () => { await mockContext.resolveSeriesTrack!(item); });
      }
      const tracks = mockContext.currentCatalog!.tracks;
      expect(tracks.filter(item => item.series?.lines)).toHaveLength(8);
      expect(tracks.slice(0, 4).every(item => item.series?.lines?.length === 2)).toBe(true);
      expect(mockQueue).toHaveLength(4);
      mockActive = 1;
      await act(() => mockPlaybackHandler?.({ type: 'active', track: mockQueue[1] })); await flush();
      expect(mockContext.currentTrack?.series?.id).toBe('article-1');
      expect(mockContext.currentTrack?.series?.lines?.[1]?.zh).toBe('三号跑道');
      expect(mockLoadDetail.mock.calls.filter(([id]) => id === 'article-1')).toHaveLength(1);
      expect(mockQueue).toHaveLength(4);
    } finally {
      await view.unmount();
      mockDiscovery.catalog.sections = original;
    }
  });

  it('uses the existing native queue, locally downloaded media first and the requested sentence offset, without storing private content', async () => {
    mockReadDownload.mockImplementation(async id => id === 'call-a' ? { ...mockDetail(id), media: 'file:///call-a' } : undefined);
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    await act(() => mockContext.selectBank('series-atc')); await flush();
    expect(mockContext.currentCatalog?.tracks).toHaveLength(2);
    expect(mockContext.currentTrack?.series?.lines).toHaveLength(2);
    expect(mockQueue[0]).toMatchObject({ radioBankId: 'series-atc', url: 'file:///call-a', radioTrackId: 'discovery:call-a' });
    expect(mockQueue[1]).toMatchObject({ radioBankId: 'series-atc', url: mockDetail('call-b').media });
    expect(mockReadDownload).toHaveBeenCalledWith('call-a', 'user-a');
    expect(mockLoadDetail).not.toHaveBeenCalledWith('call-a');
    expect(mockPlay).not.toHaveBeenCalled();
    await act(() => mockContext.selectTrack('discovery:call-a', true, 4)); await flush();
    expect(mockSeek).toHaveBeenLastCalledWith(4);
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockSaveSnapshot.mock.calls)).not.toMatch(/token=private|Runway three|file:\/\/\//);
    await act(() => mockContext.next(false)); await flush();
    expect(mockContext.currentTrack?.series?.id).toBe('call-b');
    await act(() => mockContext.selectBank('listening')); await flush();
    expect(mockQueue[0].radioBankId).toBe('listening');
    await view.unmount();
  });

  it('does not double the native discovery timeout, and a retry still prefers downloads for successors', async () => {
    mockReadDownload.mockImplementation(async id => id === 'call-b' ? { ...mockDetail(id), media: 'file:///call-b' } : undefined);
    mockLoadDetail.mockRejectedValueOnce(new Error('discovery_timeout'));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    await act(() => mockContext.selectBank('series-atc')); await flush();
    expect(mockContext.error).toContain('超时');
    expect(mockLoadDetail).toHaveBeenCalledTimes(1);
    await act(() => mockContext.retry()); await flush();
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(mockQueue[1].url).toBe('file:///call-b');
    expect(mockLoadDetail).not.toHaveBeenCalledWith('call-b');
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0])).toMatchObject({ trackId: 'discovery:call-a', playing: true });
    await view.unmount();
  });

  it('keeps an unavailable old selection until the user deliberately recovers to a playable track', async () => {
    mockReadSnapshot.mockResolvedValue(JSON.stringify({ userId: 'user-a', schemaVersion: 3, bankId: 'listening', trackId: 'gone', position: 72, playing: true }));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    expect(mockContext.currentTrack).toBeUndefined();
    expect(mockContext.recoverSelection).toBeDefined();
    expect(mockSaveSnapshot).not.toHaveBeenCalled();
    expect(mockPlay).not.toHaveBeenCalled();
    await act(() => mockContext.recoverSelection!()); await flush();
    expect(mockContext.currentTrack?.id).toBe('t0');
    expect(mockPlay).not.toHaveBeenCalled();
    expect(JSON.parse(mockSaveSnapshot.mock.calls.at(-1)![0]).unavailable.listening).toEqual({ trackId: 'gone', position: 72 });
    await view.unmount();
  });

  it('lists only verified downloads offline, reads no remote discovery resource and resumes at the saved time', async () => {
    mockOffline = true;
    mockReadSnapshot.mockResolvedValue(JSON.stringify({ userId: 'user-a', schemaVersion: 3, bankId: 'series-atc', trackId: 'discovery:call-a', position: 5 }));
    mockReadDownload.mockImplementation(async id => ({ ...mockDetail(id), media: 'file:///local-' + id }));
    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>); await flush();
    await act(() => mockContext.activateSession()); await flush();
    expect(mockContext.offline).toBe(true);
    expect(mockContext.currentCatalog?.tracks.map(track => track.id)).toEqual(['discovery:call-a']);
    expect(mockContext.catalogs.find(item => item.bankId === 'series-eng')).toBeUndefined();
    expect(mockQueue[0].url).toBe('file:///local-call-a');
    expect(mockLoadDetail).not.toHaveBeenCalled();
    expect(mockSeek).toHaveBeenCalledWith(5);
    await view.unmount();
    mockOffline = false;
  });
});

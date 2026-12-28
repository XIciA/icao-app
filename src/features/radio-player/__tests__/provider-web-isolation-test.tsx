
const mockDiscovery = { catalog: { version: 'radio-test', sections: [
  { id: 'atc', title: '精听', kind: 'listen', items: ['call-a', 'call-b'].map(id => ({ id, kind: 'listen', title: id, duration: 22 })) },
  { id: 'eng', title: '精读', kind: 'read', items: [{ id: 'article-a', kind: 'read', title: 'Fuel', duration: 63 }] },
] }, loaded: true, failed: false };
const mockDetail = (id: string) => ({ id, title: id, kind: id.startsWith('call') ? 'listen' : 'read',
  media: 'https://example.test/' + id + '.mp3?token=private',
  lines: [{ en: 'Turn right', zh: '右转', start: 0, end: 4 }, { en: 'Runway three', zh: '三号跑道', start: 4, end: 10 }] });
const mockLoadDetail = jest.fn(async (id: string) => mockDetail(id));
const mockReadDownload = jest.fn(async (_id: string, _owner: string) => undefined);
const mockBlank = { catalog: { version: 'empty', sections: [] }, loaded: true, failed: false };
let mockWithDiscovery = false;
jest.mock('@/features/discovery-next/catalog', () => ({
  getDiscoverySnapshot: () => mockWithDiscovery ? mockDiscovery : mockBlank, subscribeDiscoveryCatalog: () => () => undefined, refreshDiscovery: jest.fn(),
  loadResource: (id: string) => mockLoadDetail(id),
}));
jest.mock('@/features/question-bank/downloads/discovery-offline', () => ({
  readDiscoveryDownload: (id: string, owner: string) => mockReadDownload(id, owner),
}));
jest.mock('@/components/navigation/useAppRouter', () => ({useAppRouter:()=>({push:jest.fn()})}));
/* eslint-disable import/first */
import React from 'react';
import { act, render } from '@testing-library/react-native';
import type { RadioPlayerContextValue } from '../types';
const mockTrack = { id: 'public', bankId: 'listening', bankTitle: '听力', categoryId: 'c', categoryTitle: 'C', topicId: 't', topicTitle: 'T', title: 'Public', audioText: 'public', audioPath: '/public.mp3', durationSeconds: 20, stableIndex: 0 };
const mockPublic = [{ bankId: 'listening', title: '听力', nameEn: 'Listening', tracks: [mockTrack] }];
const mockPrivate = [{ ...mockPublic[0], tracks: [{ ...mockTrack, id: 'private', audioText: 'member A secret', audioPath: '/private.mp3' }] }];
let mockAuth: any;
let mockValue: RadioPlayerContextValue;
const mockLoad = jest.fn();
const mockStorage = new Map<string, string>();
const mockRead = jest.fn(async (key: string) => mockStorage.get(key) ?? null);
const mockWrite = jest.fn(async (key: string, value: string) => { mockStorage.set(key, value); });
const mockResolve = jest.fn(async () => 'https://example.test/audio');
const emptyStatus = () => ({ duration: 0, currentTime: 0, playing: false, isBuffering: false, isLoaded: false, didJustFinish: false });
let mockCurrentStatus = emptyStatus();
const mockPlayer = {
  setLockScreenMetadata: jest.fn(), clearLockScreenMetadata: jest.fn(),
  pause: jest.fn(), play: jest.fn(), replace: jest.fn(), setPlaybackRate: jest.fn(), seekTo: jest.fn(async (_position: number): Promise<void> => undefined),
  get currentStatus() { return mockCurrentStatus; },
  get isLoaded() { return mockCurrentStatus.isLoaded; },
};
const mockAnnotations = { version: 2, legacyImported: true, tagDefinitions: [{ id: 'good', label: '好题', color: 'green' }], highlightDefinitions: [], entries: { public: { bankId: 'listening', categoryId: 'c', topicId: 't', cardId: 'public', tagIds: ['good'], highlights: [], note: '', updatedAt: '' } } };
jest.mock('@/features/question-bank/annotations/use-question-annotations', () => ({ useQuestionAnnotations: () => ({ store: mockAnnotations }) }));
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ uri: 'https://example.test/app-master.png' }) } }));
jest.mock('@/platform/audio/browser-audio-player', () => ({ useBrowserAudioPlayer: () => mockPlayer }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('@/config/web-runtime', () => ({ isEdgeOneProductionWeb: () => true }));
jest.mock('../catalog.browser', () => ({ getEmbeddedRadioCatalogs: () => mockPublic, loadRadioCatalogs: () => mockLoad() }));
jest.mock('@/features/question-bank/platform/resource-service', () => ({ resolveRemoteQuestionBankAsset: () => mockResolve(), resolveQuestionBankAsset: () => undefined }));
jest.mock('@/platform/audio', () => ({ audioSessionOrchestrator: { acquire: async () => ({token: 'lease'}), release: async () => undefined, register: () => () => undefined } }));
jest.mock('@/platform/storage', () => ({ __esModule: true, default: { getItem: (key: string) => mockRead(key), setItem: (key: string, value: string) => mockWrite(key, value), removeItem: async (key: string) => { mockStorage.delete(key); } } }));
import { beginCommerceEntitlementGeneration, publishCommerceEntitlementChange, resetCommerceEntitlementEventsForTests } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { clearRadioPlayerAccountData } from '../radio-player-storage';
import { RadioPlayerProvider, useRadioPlayer } from '../RadioPlayerProvider.browser';
function Observer() { mockValue = useRadioPlayer(); return null; }
const tree = () => <RadioPlayerProvider><Observer /></RadioPlayerProvider>;
async function flush() { await act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); }); }
function account(id?: string) { mockAuth = { restoring: false, session: id ? {user: {id}} : undefined, account: id ? {accountId: id} : undefined, canAccessApp: !!id }; }
function deferred<T>() { let resolve!: (value:T)=>void; return { promise: new Promise<T>(r=>{resolve=r;}), resolve: (value:T)=>resolve(value) }; }
beforeEach(() => {
  mockWithDiscovery = false; jest.clearAllMocks(); mockStorage.clear(); mockRead.mockImplementation(async key => mockStorage.get(key) ?? null); resetCommerceEntitlementEventsForTests(); account('A');
  mockCurrentStatus = emptyStatus();
  mockPlayer.replace.mockImplementation(() => { mockCurrentStatus = emptyStatus(); });
  mockLoad.mockResolvedValue(mockPrivate); mockResolve.mockResolvedValue('https://example.test/audio');
});

it('waits for the current guest directory before requesting an audio URL', async () => {
  account();
  const load = deferred<typeof mockPublic>();
  mockLoad.mockReturnValue(load.promise);
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  expect(mockValue.selectionReady).toBe(false);
  expect(mockValue.loading).toBe(true);
  expect(mockResolve).not.toHaveBeenCalled();
  await act(async () => load.resolve(mockPublic)); await flush();
  expect(mockValue.selectionReady).toBe(true);
  expect(mockResolve).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it('clears member A content synchronously on logout and keeps it cleared when B is offline', async () => {
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  expect(mockValue.currentTrack?.audioText).toBe('member A secret');
  account(); await view.rerender(tree());
  expect(mockValue.catalogs).toEqual(mockPublic); expect(mockPlayer.pause).toHaveBeenCalled(); expect(mockPlayer.replace).toHaveBeenCalledWith(null);
  mockLoad.mockRejectedValue(new Error('offline')); account('B'); await view.rerender(tree()); await flush(); await act(() => mockValue.activateSession()); await flush();
  expect(mockValue.catalogs).toEqual(mockPublic); expect(mockValue.catalogError).toContain('播放列表加载失败'); expect(mockValue.error).toBeUndefined();
  await view.unmount();
});

it('discards A catalogue and audio URL responses after switching to B', async () => {
  const load = deferred<typeof mockPrivate>(); const audio = deferred<string>();
  mockLoad.mockReturnValue(load.promise); mockResolve.mockReturnValue(audio.promise);
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  account('B'); mockLoad.mockRejectedValue(new Error('offline')); mockResolve.mockRejectedValue(new Error('offline')); await view.rerender(tree()); await flush();
  await act(async () => { load.resolve(mockPrivate); audio.resolve('https://example.test/A-secret'); }); await flush();
  expect(mockValue.catalogs).toEqual(mockPublic);
  expect(mockPlayer.replace).not.toHaveBeenCalledWith('https://example.test/A-secret');
  await view.unmount();
});

it('clears protected content immediately when membership is revoked, even if reload fails', async () => {
  const event = beginCommerceEntitlementGeneration('A');
  publishCommerceEntitlementChange({ ...event, snapshot: {membership: {active: true}} as any });
  const view = await render(tree()); await flush(); await act(() => mockValue.activateSession()); await flush();
  expect(mockValue.currentTrack?.audioText).toBe('member A secret');
  mockLoad.mockRejectedValue(new Error('offline'));
  await act(() => { publishCommerceEntitlementChange({ ...event, snapshot: {membership: {active: false}} as any, reason: 'membership-expired' }); }); await flush();
  expect(mockValue.catalogs).toEqual(mockPublic);
  await view.unmount();
});

it('advances once per actual media completion while old loaded/ended events survive replacement', async () => {
  const tracks = Array.from({ length: 3 }, (_, index) => ({ ...mockTrack, id: `track-${index}`, audioPath: `/track-${index}.mp3` }));
  mockLoad.mockResolvedValue([{ ...mockPublic[0], tracks }]);
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 20 };
  await view.rerender(tree()); await flush();
  await act(() => mockValue.play()); await flush();
  expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  expect(mockPlayer.setLockScreenMetadata).toHaveBeenLastCalledWith(expect.objectContaining({
    title: mockValue.currentTrack?.title,
    artwork: [{ src: 'https://example.test/app-master.png', type: 'image/png' }],
  }));

  const nextAudio = deferred<string>(); mockResolve.mockReturnValue(nextAudio.promise);
  mockCurrentStatus = { ...mockCurrentStatus, currentTime: 20, didJustFinish: true };
  await view.rerender(tree()); await flush();
  expect(mockValue.currentTrack?.id).toBe('track-1');
  expect(mockValue.loading).toBe(true);
  expect(mockValue.position).toBe(0);
  await view.rerender(tree()); await flush();
  expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  expect(mockValue.currentTrack?.id).toBe('track-1');

  await act(async () => nextAudio.resolve('https://example.test/second')); await flush();
  expect(mockValue.loading).toBe(true);
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 11 };
  await view.rerender(tree()); await flush();
  expect(mockValue.currentTrack?.id).toBe('track-1');
  expect(mockValue.duration).toBe(11);
  expect(mockPlayer.play).toHaveBeenCalledTimes(2);
  expect(mockPlayer.setLockScreenMetadata).toHaveBeenCalledTimes(2);

  mockCurrentStatus = { ...mockCurrentStatus, currentTime: 5, playing: true };
  await view.rerender(tree()); await flush();
  expect(mockValue.position).toBe(5);
  expect(mockValue.currentTrack?.id).toBe('track-1');
  mockCurrentStatus = { ...mockCurrentStatus, currentTime: 11, playing: false, didJustFinish: true };
  await view.rerender(tree()); await flush();
  expect(mockValue.currentTrack?.id).toBe('track-2');
  expect(mockPlayer.play).toHaveBeenCalledTimes(2);
  await view.unmount();
});

it('waits for the replacement in repeat-one mode instead of replaying the old ended status', async () => {
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 20 };
  await view.rerender(tree()); await flush();
  await act(() => mockValue.setMode('repeatOne'));
  await act(() => mockValue.play()); await flush();
  mockCurrentStatus = { ...mockCurrentStatus, currentTime: 20, didJustFinish: true };
  await view.rerender(tree()); await flush();
  expect(mockValue.currentTrack?.id).toBe('private');
  expect(mockValue.loading).toBe(true);
  expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 20 };
  await view.rerender(tree()); await flush();
  expect(mockPlayer.play).toHaveBeenCalledTimes(2);
  expect(mockValue.position).toBe(0);
  await view.unmount();
});


it('does not restart directory loading when a heartbeat refresh leaves content access unchanged', async () => {
  const event = beginCommerceEntitlementGeneration('A');
  const snapshot = { membership: { active: true, expiresAt: '2027-01-01T00:00:00Z' }, serverTime: '2026-10-25T00:00:00Z' } as any;
  publishCommerceEntitlementChange({ ...event, snapshot });
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  const calls = mockLoad.mock.calls.length;
  await act(() => { publishCommerceEntitlementChange({ ...event, snapshot: { ...snapshot, serverTime: '2026-10-25T00:00:01Z' } }); });
  await flush();
  expect(mockLoad).toHaveBeenCalledTimes(calls);
  await view.unmount();
});

it('filters the browser queue and clears empty results without autoplay', async () => {
  const view = await render(tree()); await flush();
  await act(() => mockValue.setQueueFilter!({ tags: false, tagIds: [], highlights: false, highlightIds: [], notes: true })); await flush();
  expect(mockValue.currentTrack).toBeUndefined();
  expect(mockPlayer.pause).toHaveBeenCalled();
  expect(mockPlayer.replace).toHaveBeenCalledWith(null);
  await act(() => mockValue.next()); await flush();
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await act(() => mockValue.setQueueFilter!({ tags: false, tagIds: [], highlights: false, highlightIds: [], notes: false })); await flush();
  expect(mockValue.currentTrack).toBeDefined();
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await view.unmount();
});

const resumeSnapshot = (playing = true) => JSON.stringify({schemaVersion: 3, userId: 'A', bankId: 'listening', trackId: 'private', position: 9, playing, mode: 'shuffle', subtitleMode: 'bilingual', rate: 1.25, intervalSeconds: 5, bankTrackIds: {listening: 'private'}, filter: {tags:false,tagIds:[],highlights:false,highlightIds:[],notes:false}, shuffle:{history:['private'],cursor:0}});
it('restores browser memory only after storage resolves, then seeks before explicit-entry playback', async () => {
  const read = deferred<string>(); mockRead.mockReturnValue(read.promise);
  const view = await render(tree()); await flush();
  expect(mockWrite).not.toHaveBeenCalled(); expect(mockPlayer.play).not.toHaveBeenCalled();
  await act(async () => read.resolve(resumeSnapshot())); await flush();
  expect(mockValue.position).toBe(9); expect(mockValue.rate).toBe(1.25); expect(mockPlayer.play).not.toHaveBeenCalled();
  await act(() => mockValue.activateSession()); await flush();
  mockCurrentStatus = {...emptyStatus(), isLoaded:true, duration:20};
  mockPlayer.seekTo.mockImplementation(async position => {mockCurrentStatus={...mockCurrentStatus,currentTime:position};});
  await view.rerender(tree()); await flush();
  expect(mockPlayer.seekTo).toHaveBeenCalledWith(9); expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  expect(JSON.parse(mockStorage.get('icao.radio-player.v1')!).position).toBe(9);
  await view.unmount();
});
it('retains a paused browser session on reopen and prevents writes after account cleanup', async () => {
  mockStorage.set('icao.radio-player.v1', resumeSnapshot(false));
  const view = await render(tree()); await flush(); await act(() => mockValue.activateSession()); await flush();
  mockCurrentStatus = {...emptyStatus(),isLoaded:true,duration:20}; await view.rerender(tree()); await flush();
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await act(() => mockValue.stopAndClear()); await flush(); await act(() => mockValue.activateSession()); await flush();
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await act(() => clearRadioPlayerAccountData()); await flush();
  await act(() => mockValue.setRate(1.5)); await flush();
  expect(mockStorage.has('icao.radio-player.v1')).toBe(false);
  await view.unmount();
});

it('keeps account memory while the auth user is resolved to a different stable account id', async () => {
  mockStorage.set('icao.radio-player.v1', resumeSnapshot());
  mockAuth = {restoring:false,session:{user:{id:'auth-user-A'}},account:undefined};
  const view = await render(tree()); await flush();
  expect(mockRead).not.toHaveBeenCalled(); expect(mockWrite).not.toHaveBeenCalled();
  expect(mockStorage.has('icao.radio-player.v1')).toBe(true);
  mockAuth.account = {accountId:'A'}; await view.rerender(tree()); await flush();
  expect(mockValue.position).toBe(9); expect(mockValue.rate).toBe(1.25);
  expect(JSON.parse(mockStorage.get('icao.radio-player.v1')!).trackId).toBe('private');
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await view.unmount();
});

it('retains explicit resume intent when membership finishes loading after entry', async () => {
  mockStorage.set('icao.radio-player.v1', resumeSnapshot());
  const event = beginCommerceEntitlementGeneration('A');
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  await act(() => publishCommerceEntitlementChange({...event,snapshot:{membership:{active:true}} as any})); await flush();
  mockCurrentStatus = {...emptyStatus(),isLoaded:true,duration:20}; await view.rerender(tree()); await flush();
  expect(mockPlayer.seekTo).toHaveBeenCalledWith(9); expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it('selects an available filtered bank question instead of its excluded memory', async () => {
  const saved = JSON.parse(resumeSnapshot(false)); saved.trackId = 'public';
  saved.filter = {tags:true,tagIds:['good'],highlights:false,highlightIds:[],notes:false};
  mockStorage.set('icao.radio-player.v1', JSON.stringify(saved)); mockLoad.mockResolvedValue(mockPublic);
  const view = await render(tree()); await flush();
  await act(() => mockValue.selectBank('listening')); await flush();
  expect(mockValue.currentTrack?.id).toBe('public'); expect(mockPlayer.play).not.toHaveBeenCalled();
  await view.unmount();
});

it('does not restart the completed question when resuming from the inter-question interval', async () => {
  const next = {...mockTrack,id:'next',audioPath:'/next.mp3'};
  mockLoad.mockResolvedValue([{...mockPrivate[0],tracks:[mockPrivate[0].tracks[0],next]}]);
  const saved = JSON.parse(resumeSnapshot()); saved.completed = true;
  saved.shuffle = {history:['private','next'],cursor:0}; saved.position = 20;
  mockStorage.set('icao.radio-player.v1', JSON.stringify(saved));
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  expect(mockValue.currentTrack?.id).toBe('next');
  mockCurrentStatus = {...emptyStatus(),isLoaded:true,duration:20}; await view.rerender(tree()); await flush();
  expect(mockPlayer.play).toHaveBeenCalledTimes(1); expect(mockValue.position).toBe(0);
  await view.unmount();
});


it('saves first-use preferences without requiring playback', async () => {
  mockLoad.mockResolvedValue(mockPublic);
  const view = await render(tree()); await flush();
  await act(() => { mockValue.setRate(1.5); mockValue.setMode('shuffle'); mockValue.setIntervalSeconds(3); mockValue.setSubtitleMode('english'); }); await flush();
  await act(() => mockValue.setQueueFilter!({ tags: true, tagIds: ['good'], highlights: false, highlightIds: [], notes: false })); await flush();
  await act(() => mockValue.stopAndClear()); await flush();
  const snapshots = [...mockStorage.values()].map(value => { try { return JSON.parse(value); } catch { return {}; } }).filter(value => value.schemaVersion === 3);
  expect(snapshots).toEqual(expect.arrayContaining([expect.objectContaining({rate: 1.5, mode: 'shuffle', intervalSeconds: 3, subtitleMode: 'english', playing: false, filter: expect.objectContaining({tags: true})})]));
  await view.unmount();
});

it('skips redundant browser storage writes while paused, retries on write failure, and keeps action references stable across progress ticks', async () => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
  try {
    const view = await render(tree()); await flush();
    await act(() => mockValue.activateSession()); await flush();
    mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 20 };
    await view.rerender(tree()); await flush();
    await act(() => mockValue.play()); await flush();
    mockCurrentStatus = { ...mockCurrentStatus, playing: true, currentTime: 2 };
    await view.rerender(tree()); await flush();

    // Pure progress ticks must keep catalog and action callback references stable.
    const refs = {
      catalogs: mockValue.catalogs,
      currentCatalog: mockValue.currentCatalog,
      currentTrack: mockValue.currentTrack,
      play: mockValue.play,
      pause: mockValue.pause,
      toggle: mockValue.toggle,
      seek: mockValue.seek,
      next: mockValue.next,
      previous: mockValue.previous,
      selectBank: mockValue.selectBank,
      selectTrack: mockValue.selectTrack,
      setMode: mockValue.setMode,
      setSubtitleMode: mockValue.setSubtitleMode,
      setRate: mockValue.setRate,
      setIntervalSeconds: mockValue.setIntervalSeconds,
      retry: mockValue.retry,
      stopAndClear: mockValue.stopAndClear,
    };
    for (let t = 3; t <= 6; t += 1) {
      mockCurrentStatus = { ...mockCurrentStatus, playing: true, currentTime: t };
      await view.rerender(tree());
    }
    await flush();
    expect(mockValue.position).toBe(6);
    expect(mockValue.catalogs).toBe(refs.catalogs);
    expect(mockValue.currentCatalog).toBe(refs.currentCatalog);
    expect(mockValue.currentTrack).toBe(refs.currentTrack);
    expect(mockValue.play).toBe(refs.play);
    expect(mockValue.pause).toBe(refs.pause);
    expect(mockValue.toggle).toBe(refs.toggle);
    expect(mockValue.seek).toBe(refs.seek);
    expect(mockValue.next).toBe(refs.next);
    expect(mockValue.previous).toBe(refs.previous);
    expect(mockValue.selectBank).toBe(refs.selectBank);
    expect(mockValue.selectTrack).toBe(refs.selectTrack);
    expect(mockValue.setMode).toBe(refs.setMode);
    expect(mockValue.setSubtitleMode).toBe(refs.setSubtitleMode);
    expect(mockValue.setRate).toBe(refs.setRate);
    expect(mockValue.setIntervalSeconds).toBe(refs.setIntervalSeconds);
    expect(mockValue.retry).toBe(refs.retry);
    expect(mockValue.stopAndClear).toBe(refs.stopAndClear);

    // Simulate a transient write failure when pausing, then verify automatic retry and zero idle writes afterwards.
    mockWrite.mockRejectedValueOnce(new Error('quota_busy'));
    const writesBeforePause = mockWrite.mock.calls.length;
    await act(() => {
      mockValue.pause();
      mockCurrentStatus = { ...mockCurrentStatus, playing: false };
    });
    await view.rerender(tree()); await flush();
    expect(mockWrite).toHaveBeenCalledTimes(writesBeforePause + 1);
    expect(JSON.parse(mockStorage.get('icao.radio-player.v1')!).playing).toBe(true);

    await act(() => { jest.advanceTimersByTime(2_000); }); await flush();
    expect(mockWrite).toHaveBeenCalledTimes(writesBeforePause + 2);
    expect(JSON.parse(mockStorage.get('icao.radio-player.v1')!)).toMatchObject({ playing: false, position: 6 });

    const writesAfterRecovery = mockWrite.mock.calls.length;
    await act(() => { jest.advanceTimersByTime(6_000); }); await flush();
    expect(mockWrite).toHaveBeenCalledTimes(writesAfterRecovery);

    await view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('uses one Web audio element per whole discovery item, seeks before play and advances to the next call only after the clip ends', async () => {
  mockWithDiscovery = true;
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  await act(() => mockValue.selectBank('series-atc')); await flush();
  expect(mockValue.currentTrack?.series?.id).toBe('call-a');
  expect(mockValue.currentCatalog?.tracks).toHaveLength(2);
  expect(mockValue.currentTrack?.series?.lines).toHaveLength(2);
  expect(mockPlayer.replace).toHaveBeenLastCalledWith(mockDetail('call-a').media);
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await act(() => mockValue.selectTrack('discovery:call-a', true, 4)); await flush();
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 10 };
  await view.rerender(tree()); await flush();
  expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(4);
  expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  mockCurrentStatus = { ...mockCurrentStatus, currentTime: 10, didJustFinish: true };
  await view.rerender(tree()); await flush();
  expect(mockValue.currentTrack?.series?.id).toBe('call-b');
  expect(mockPlayer.replace).toHaveBeenLastCalledWith(mockDetail('call-b').media);
  expect(mockLoadDetail).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(mockWrite.mock.calls)).not.toMatch(/token=private|Runway three/);
  await view.unmount();
});

it('keeps a large Web directory lazy and retries a failed article without starting a queue preview', async () => {
  mockWithDiscovery = true;
  const original = mockDiscovery.catalog.sections;
  mockDiscovery.catalog.sections = original.map(section => ({ ...section, items: Array.from(
    { length: section.kind === 'read' ? 93 : 59 },
    (_, i) => ({ ...section.items[0], id: (section.kind === 'read' ? 'article-' : 'call-') + i }),
  ) }));
  const view = await render(tree());
  try {
    await flush(); await act(() => mockValue.activateSession()); await flush();
    expect(mockLoadDetail).not.toHaveBeenCalled();
    mockLoadDetail.mockRejectedValueOnce(new Error('network-timeout'));
    await act(() => mockValue.selectBank('series-eng')); await flush();
    expect(mockValue.currentCatalog?.tracks).toHaveLength(93);
    expect(mockValue.error).toContain('重试');
    expect(mockLoadDetail).toHaveBeenCalledTimes(1);
    await act(() => mockValue.retry()); await flush();
    expect(mockValue.currentTrack?.series?.lines).toHaveLength(2);
    expect(mockLoadDetail).toHaveBeenCalledTimes(2);
    const before = mockPlayer.replace.mock.calls.length;
    const last = mockValue.currentCatalog!.tracks[92];
    await act(async () => { await Promise.all([mockValue.resolveSeriesTrack!(last), mockValue.resolveSeriesTrack!(last)]); });
    expect(mockLoadDetail).toHaveBeenCalledTimes(3);
    expect(mockPlayer.replace).toHaveBeenCalledTimes(before);
    expect(mockValue.currentTrack?.id).toBe('discovery:article-0');
    mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 63 };
    await view.rerender(tree()); await flush();
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockWrite.mock.calls.at(-1)![1])).toMatchObject({ trackId: 'discovery:article-0', playing: true });
  } finally {
    await view.unmount();
    mockDiscovery.catalog.sections = original;
  }
});

it('starts the Web media timeout after the signed URL arrives and preserves the pending seek during a slow detail response', async () => {
  jest.useFakeTimers();
  mockWithDiscovery = true;
  const late = deferred<ReturnType<typeof mockDetail>>();
  mockLoadDetail.mockReturnValueOnce(late.promise);
  const view = await render(tree());
  try {
    await flush(); await act(() => mockValue.activateSession()); await flush();
    await act(() => mockValue.selectBank('series-eng')); await flush();
    await act(() => mockValue.selectTrack('discovery:article-a', true, 4)); await flush();
    await act(() => { jest.advanceTimersByTime(9000); }); await flush();
    expect(mockLoadDetail).toHaveBeenCalledTimes(1);
    expect(mockValue.loading).toBe(true);
    expect(mockValue.error).toBeUndefined();
    await act(() => late.resolve(mockDetail('article-a'))); await flush();
    mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 63 };
    await view.rerender(tree()); await flush();
    expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(4);
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  } finally {
    await view.unmount();
    jest.useRealTimers();
  }
});

it('discards protected discovery text and late signed audio when the account changes', async () => {
  mockWithDiscovery = true;
  const late = deferred<ReturnType<typeof mockDetail>>();
  mockLoadDetail.mockReturnValueOnce(late.promise);
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  await act(() => mockValue.selectBank('series-eng')); await flush();
  account('B');
  await view.rerender(tree()); await flush();
  await act(() => late.resolve(mockDetail('article-a'))); await flush();
  expect(JSON.stringify(mockValue.catalogs)).not.toContain('Runway three');
  expect(mockPlayer.replace).not.toHaveBeenCalledWith(mockDetail('article-a').media);
  await view.unmount();
});


it('restores a separate transport cursor for an article after switching to a bank and back', async () => {
  mockWithDiscovery = true;
  const view = await render(tree()); await flush();
  await act(() => mockValue.activateSession()); await flush();
  await act(() => mockValue.selectBank('series-eng')); await flush();
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 63 };
  await view.rerender(tree()); await flush();
  mockCurrentStatus = { ...mockCurrentStatus, currentTime: 7.5 };
  await view.rerender(tree()); await flush();
  await act(() => mockValue.selectBank('listening')); await flush();
  expect(mockValue.currentTrack?.bankId).toBe('listening');
  expect(JSON.parse(mockWrite.mock.calls.at(-1)![1]).bookmarks['series-eng']).toEqual({ trackId: 'discovery:article-a', position: 7.5 });
  await act(() => mockValue.selectBank('series-eng')); await flush();
  mockCurrentStatus = { ...emptyStatus(), isLoaded: true, duration: 63 };
  await view.rerender(tree()); await flush();
  expect(mockPlayer.seekTo).toHaveBeenLastCalledWith(7.5);
  expect(mockPlayer.play).not.toHaveBeenCalled();
  await view.unmount();
});

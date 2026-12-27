/* eslint-disable import/first */
import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, render } from '@testing-library/react-native';
import publicBanksJson from '@/features/question-bank/data/question-bank-public.json';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import type { RadioPlayerContextValue } from '../types';
import { RadioOperationCoordinator } from '../operation-coordinator';

const mockUseSyncExternalStore = React.useSyncExternalStore;
const mockPublicBanks = publicBanksJson as unknown as QuestionBankDataset[];
const mockStorageMap = new Map<string, string>();
const mockStorageGet = jest.fn(async (key: string) => mockStorageMap.get(key) ?? null);
const mockStorageSet = jest.fn(async (key: string, value: string) => { mockStorageMap.set(key, value); });
const mockStorageRemove = jest.fn(async (key: string) => { mockStorageMap.delete(key); });

jest.mock('@/platform/storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockStorageGet(key),
    setItem: (key: string, value: string) => mockStorageSet(key, value),
    removeItem: (key: string) => mockStorageRemove(key),
  },
}));

jest.mock('expo-network', () => ({
  getNetworkStateAsync: async () => ({ isConnected: true }),
  addNetworkStateListener: () => ({ remove() {} }),
}));

let mockSession: { user: { id: string } } | undefined = { user: { id: 'user-a' } };
let mockProfile = { studyScope: 'all' as const, target: 'icao4-first' as const };
let mockAppStateHandler: ((state: AppStateStatus) => void) | undefined;
let mockQueue: any[] = [];
let mockActive = 0;
let mockProgressState = { position: 0, duration: 20 };
const mockProgressListeners = new Set<() => void>();
let mockPlaybackStateValue = 'paused';
const mockPlaybackListeners = new Set<() => void>();

function emitProgress(position: number, duration = 20) {
  mockProgressState = { position, duration };
  mockProgressListeners.forEach((listener) => listener());
}
function emitPlaybackState(state: string) {
  mockPlaybackStateValue = state;
  mockPlaybackListeners.forEach((listener) => listener());
}

const mockGetProgress = jest.fn(async () => ({ ...mockProgressState }));
const mockPlay = jest.fn(async () => undefined);
const mockPause = jest.fn(async () => undefined);
const mockSeek = jest.fn(async (position: number) => { emitProgress(position, mockProgressState.duration); });
const mockResolve = jest.fn(async (path: string) => `file://${path}`);
const mockCoordinator = new RadioOperationCoordinator();
const mockLoadQuestionBank = jest.fn(async (bankId: string) => ({
  dataset: mockPublicBanks.find((bank) => bank.id === bankId),
}));

jest.mock('@/features/question-bank/annotations/use-question-annotations', () => ({
  useQuestionAnnotations: () => ({
    store: { version: 2, legacyImported: true, tagDefinitions: [], highlightDefinitions: [], entries: {} },
    hydrated: true,
  }),
}));
jest.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    restoring: false,
    session: mockSession,
    account: mockSession ? { accountId: mockSession.user.id } : undefined,
  }),
}));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => mockProfile }));
jest.mock('@/features/native-commercial-testflight/commerce-environment', () => ({
  nativeCommerceEnvironmentSnapshot: () => 'production',
  subscribeNativeCommerceEnvironment: () => () => undefined,
  getNativeCommerceEnvironmentState: () => ({ accountId: mockSession?.user.id ?? null, generation: 1 }),
}));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  nativeCommerceEnvironmentSnapshot: () => 'production',
  subscribeNativeCommerceEnvironment: () => () => undefined,
  getNativeCommerceEnvironmentState: () => ({ accountId: mockSession?.user.id ?? null, generation: 1 }),
}));
jest.mock('@/features/question-bank/data/repository.native', () => ({
  getEmbeddedQuestionBanks: () => mockPublicBanks,
  loadQuestionBank: (bankId: string) => mockLoadQuestionBank(bankId),
  questionBankRepository: { getTopic: jest.fn(async () => undefined) },
}));
jest.mock('@/features/question-bank/platform/resource-service', () => ({
  resolveQuestionBankAsset: () => undefined,
  resolveRemoteQuestionBankAsset: (path: string) => mockResolve(path),
}));
jest.mock('@/platform/audio', () => ({
  audioSessionOrchestrator: {
    acquire: async () => ({ token: 'lease' }),
    release: async () => undefined,
    register: () => () => undefined,
  },
}));
jest.mock('../track-player-runtime', () => ({
  ensureRadioTrackPlayer: async () => undefined,
  setRadioContentPlaybackRate: () => undefined,
  setRadioRemoteHandlers: () => undefined,
  setRadioPlaybackHandler: () => undefined,
  mutateRadioPlayer: (valid: () => boolean, fn: () => Promise<unknown>) => mockCoordinator.run(valid, fn),
}));
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: {
    reset: async () => { mockQueue = []; mockActive = 0; },
    add: async (tracks: any) => { mockQueue.push(...(Array.isArray(tracks) ? tracks : [tracks])); },
    remove: async (indexes: number[]) => { mockQueue = mockQueue.filter((_, i) => !indexes.includes(i)); mockActive -= indexes.length; },
    removeUpcomingTracks: async () => { mockQueue = mockQueue.slice(0, mockActive + 1); },
    getQueue: async () => [...mockQueue],
    getActiveTrackIndex: async () => mockActive,
    getActiveTrack: async () => mockQueue[mockActive],
    getProgress: () => mockGetProgress(),
    setRate: async () => undefined,
    setRepeatMode: async () => undefined,
    seekTo: (position: number) => mockSeek(position),
    skipToNext: async () => { mockActive += 1; },
    pause: () => mockPause(),
    play: () => mockPlay(),
  },
  usePlaybackState: () => {
    const state = mockUseSyncExternalStore(
      (listener) => { mockPlaybackListeners.add(listener); return () => { mockPlaybackListeners.delete(listener); }; },
      () => mockPlaybackStateValue,
      () => mockPlaybackStateValue,
    );
    return { state };
  },
  useProgress: () => mockUseSyncExternalStore(
    (listener) => { mockProgressListeners.add(listener); return () => { mockProgressListeners.delete(listener); }; },
    () => mockProgressState,
    () => mockProgressState,
  ),
  State: { Paused: 'paused', Playing: 'playing', Ended: 'ended', Buffering: 'buffering', Loading: 'loading' },
  RepeatMode: { Off: 'off', Track: 'track' },
  Event: { PlaybackActiveTrackChanged: 'active', PlaybackError: 'error', PlaybackQueueEnded: 'ended', RemoteDuck: 'duck' },
}));

import * as studyScopeModule from '@/features/question-bank/lib/study-scope';
import * as catalogNativeModule from '../catalog.native';
import * as accessModule from '../access';
import {
  beginCommerceEntitlementGeneration,
  publishCommerceEntitlementChange,
  resetCommerceEntitlementEventsForTests,
} from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { clearRadioPlayerAccountData, RADIO_PLAYER_STORAGE_KEY } from '../radio-player-storage';
import { RadioPlayerProvider, useRadioPlayer } from '../RadioPlayerProvider';

let ctx: RadioPlayerContextValue;
function Observer() {
  ctx = useRadioPlayer();
  return null;
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 60; i += 1) await Promise.resolve();
  });
}

describe('radio player high-frequency performance regressions', () => {
  beforeEach(async () => {
    jest.useRealTimers();
    mockStorageMap.clear();
    mockSession = { user: { id: 'user-a' } };
    mockProfile = { studyScope: 'all', target: 'icao4-first' };
    mockQueue = [];
    mockActive = 0;
    mockProgressState = { position: 0, duration: 20 };
    mockPlaybackStateValue = 'paused';
    mockProgressListeners.clear();
    mockPlaybackListeners.clear();
    mockAppStateHandler = undefined;
    resetCommerceEntitlementEventsForTests();
    await clearRadioPlayerAccountData();
    jest.clearAllMocks();
    mockStorageGet.mockImplementation(async (key: string) => mockStorageMap.get(key) ?? null);
    mockStorageSet.mockImplementation(async (key: string, value: string) => { mockStorageMap.set(key, value); });
    mockStorageRemove.mockImplementation(async (key: string) => { mockStorageMap.delete(key); });
    mockGetProgress.mockImplementation(async () => ({ ...mockProgressState }));
    mockLoadQuestionBank.mockImplementation(async (bankId: string) => ({
      dataset: mockPublicBanks.find((bank) => bank.id === bankId),
    }));
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, callback) => {
      mockAppStateHandler = callback;
      return { remove() {} };
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    resetCommerceEntitlementEventsForTests();
  });

  it('triggers zero 5-bank scope/catalog recomputations across 10 fixed-track progress ticks while recomputing on scope, permission, and catalog changes', async () => {
    const scopeDatasetSpy = jest.spyOn(studyScopeModule, 'scopeDataset');
    const getEmbeddedSpy = jest.spyOn(catalogNativeModule, 'getEmbeddedRadioCatalogs');
    const deriveCatalogsSpy = jest.spyOn(catalogNativeModule, 'deriveRadioCatalogs');
    const visibleCatalogsSpy = jest.spyOn(accessModule, 'visibleRadioCatalogs');

    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();
    await act(() => ctx.activateSession());
    await flush();
    await act(async () => {
      await ctx.play();
      emitPlaybackState('playing');
    });
    await flush();

    // Verify we loaded the real 5-bank catalog before measuring steady-state ticks.
    expect(mockPublicBanks).toHaveLength(5);
    expect(ctx.catalogs.length).toBeGreaterThanOrEqual(4);
    expect(ctx.currentTrack).toBeDefined();

    scopeDatasetSpy.mockClear();
    getEmbeddedSpy.mockClear();
    deriveCatalogsSpy.mockClear();
    visibleCatalogsSpy.mockClear();

    const baselineRefs = {
      catalogs: ctx.catalogs,
      currentCatalog: ctx.currentCatalog,
      currentTrack: ctx.currentTrack,
      queueFilter: ctx.queueFilter,
      activateSession: ctx.activateSession,
      play: ctx.play,
      pause: ctx.pause,
      toggle: ctx.toggle,
      seek: ctx.seek,
      next: ctx.next,
      previous: ctx.previous,
      selectBank: ctx.selectBank,
      selectTrack: ctx.selectTrack,
      setMode: ctx.setMode,
      setSubtitleMode: ctx.setSubtitleMode,
      setRate: ctx.setRate,
      setIntervalSeconds: ctx.setIntervalSeconds,
      setQueueFilter: ctx.setQueueFilter,
      retry: ctx.retry,
      retryCatalog: ctx.retryCatalog,
      stopAndClear: ctx.stopAndClear,
    };

    for (let second = 1; second <= 10; second += 1) {
      await act(() => { emitProgress(second, 20); });
    }
    await flush();

    expect(ctx.position).toBe(10);
    expect(scopeDatasetSpy).toHaveBeenCalledTimes(0);
    expect(getEmbeddedSpy).toHaveBeenCalledTimes(0);
    expect(deriveCatalogsSpy).toHaveBeenCalledTimes(0);
    expect(visibleCatalogsSpy).toHaveBeenCalledTimes(0);

    // Downstream isolation: catalog references and all action callbacks stay referentially stable on pure position ticks.
    expect(ctx.catalogs).toBe(baselineRefs.catalogs);
    expect(ctx.currentCatalog).toBe(baselineRefs.currentCatalog);
    expect(ctx.currentTrack).toBe(baselineRefs.currentTrack);
    expect(ctx.queueFilter).toBe(baselineRefs.queueFilter);
    expect(ctx.activateSession).toBe(baselineRefs.activateSession);
    expect(ctx.play).toBe(baselineRefs.play);
    expect(ctx.pause).toBe(baselineRefs.pause);
    expect(ctx.toggle).toBe(baselineRefs.toggle);
    expect(ctx.seek).toBe(baselineRefs.seek);
    expect(ctx.next).toBe(baselineRefs.next);
    expect(ctx.previous).toBe(baselineRefs.previous);
    expect(ctx.selectBank).toBe(baselineRefs.selectBank);
    expect(ctx.selectTrack).toBe(baselineRefs.selectTrack);
    expect(ctx.setMode).toBe(baselineRefs.setMode);
    expect(ctx.setSubtitleMode).toBe(baselineRefs.setSubtitleMode);
    expect(ctx.setRate).toBe(baselineRefs.setRate);
    expect(ctx.setIntervalSeconds).toBe(baselineRefs.setIntervalSeconds);
    expect(ctx.setQueueFilter).toBe(baselineRefs.setQueueFilter);
    expect(ctx.retry).toBe(baselineRefs.retry);
    expect(ctx.retryCatalog).toBe(baselineRefs.retryCatalog);
    expect(ctx.stopAndClear).toBe(baselineRefs.stopAndClear);

    // 1) Exam scope change MUST recompute accurately.
    const allListeningCount = ctx.catalogs.find((bank) => bank.bankId === 'listening')!.tracks.length;
    mockProfile = { studyScope: 'crash' as any, target: 'icao4-first' };
    await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();
    const crashListeningCount = ctx.catalogs.find((bank) => bank.bankId === 'listening')!.tracks.length;
    expect(scopeDatasetSpy.mock.calls.length).toBeGreaterThan(0);
    expect(crashListeningCount).toBeLessThan(allListeningCount);

    // 2) Membership permission change MUST recompute accurately.
    scopeDatasetSpy.mockClear();
    visibleCatalogsSpy.mockClear();
    await act(() => {
      const entitlement = beginCommerceEntitlementGeneration('user-a');
      publishCommerceEntitlementChange({
        ...entitlement,
        reason: 'purchase',
        snapshot: {
          serverTime: '2026-10-25T01:00:00Z',
          membership: { active: true, expiresAt: '2028-01-01T00:00:00Z' },
        } as never,
      });
    });
    await flush();
    expect(visibleCatalogsSpy.mock.calls.length).toBeGreaterThan(0);
    expect(scopeDatasetSpy.mock.calls.length).toBeGreaterThan(0);

    // 3) Explicit catalog reload MUST recompute accurately.
    scopeDatasetSpy.mockClear();
    await act(() => ctx.retryCatalog?.());
    await flush();
    expect(scopeDatasetSpy.mock.calls.length).toBeGreaterThan(0);

    await view.unmount();
  });

  it('triggers zero redundant storage writes while paused across 10s, while persisting pause, seek, track switch, speed/interval, background, and restart resume', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });

    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();

    const freeTracks = ctx.catalogs[0].tracks.filter((track) => !track.requiresMembership);
    expect(freeTracks.length).toBeGreaterThanOrEqual(3);
    const firstTrack = freeTracks[0];
    const secondTrack = freeTracks[1];

    await act(() => ctx.activateSession());
    await flush();
    await act(() => ctx.selectTrack(firstTrack.id, true));
    await flush();
    await act(() => {
      emitPlaybackState('playing');
      emitProgress(4, 20);
    });
    await flush();

    // Pause -> persists paused state once, then idle intervals must trigger ZERO duplicate writes or bridge polls.
    await act(() => {
      ctx.pause();
      emitPlaybackState('paused');
    });
    await flush();

    const pausedSnapshot = JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!);
    expect(pausedSnapshot).toMatchObject({
      userId: 'user-a',
      trackId: firstTrack.id,
      position: 4,
      playing: false,
    });

    const writesAfterPause = mockStorageSet.mock.calls.length;
    const progressSamplesAfterPause = mockGetProgress.mock.calls.length;

    await act(() => { jest.advanceTimersByTime(10_000); });
    await flush();

    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterPause);
    expect(mockGetProgress).toHaveBeenCalledTimes(progressSamplesAfterPause);

    // Seek while paused -> persists exact position immediately, then zero idle writes.
    await act(async () => { await ctx.seek(11); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterPause + 1);
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!).position).toBe(11);

    await act(() => { jest.advanceTimersByTime(6_000); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterPause + 1);

    // Track switch while paused -> persists once (no double write).
    const writesBeforeSwitch = mockStorageSet.mock.calls.length;
    await act(() => ctx.selectTrack(secondTrack.id, false));
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesBeforeSwitch + 1);
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!)).toMatchObject({
      trackId: secondTrack.id,
      position: 0,
      playing: false,
    });

    // Speed & interval change while paused -> persists accurately, then zero idle writes.
    await act(() => { ctx.setRate(1.25); });
    await flush();
    await act(() => { ctx.setIntervalSeconds(5); });
    await flush();
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!)).toMatchObject({
      trackId: secondTrack.id,
      rate: 1.25,
      intervalSeconds: 5,
      playing: false,
    });

    const writesAfterPrefs = mockStorageSet.mock.calls.length;
    await act(() => { jest.advanceTimersByTime(6_000); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterPrefs);

    // App background with unchanged state -> zero redundant write.
    await act(() => { mockAppStateHandler?.('background'); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterPrefs);

    // App background after native position moved -> flushes exact new position.
    await act(() => {
      emitProgress(7, 20);
      mockAppStateHandler?.('background');
    });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterPrefs + 1);
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!).position).toBe(7);

    // Close & full app restart -> restores exact saved track, position, speed, interval, and paused state.
    await act(() => ctx.stopAndClear());
    await flush();
    await view.unmount();

    mockPlay.mockClear();
    mockSeek.mockClear();
    mockProgressState = { position: 0, duration: 20 };

    const restarted = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();
    expect(ctx.currentTrack?.id).toBe(secondTrack.id);
    expect(ctx.position).toBe(7);
    expect(ctx.rate).toBe(1.25);
    expect(ctx.intervalSeconds).toBe(5);
    expect(mockPlay).not.toHaveBeenCalled();

    await act(() => ctx.activateSession());
    await flush();
    expect(mockSeek).toHaveBeenCalledWith(7);
    expect(mockPlay).not.toHaveBeenCalled();

    // After restart & reopen while still paused, advancing 6s triggers zero redundant writes.
    const writesAfterRestart = mockStorageSet.mock.calls.length;
    await act(() => { jest.advanceTimersByTime(6_000); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterRestart);

    await restarted.unmount();
  });

  it('retries after a simulated write failure without losing paused state and clears dedup cache on account switch', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });

    const view = await render(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();
    const freeTrack = ctx.catalogs[0].tracks.find((track) => !track.requiresMembership)!;

    await act(() => ctx.activateSession());
    await flush();
    await act(() => ctx.selectTrack(freeTrack.id, true));
    await flush();
    await act(() => {
      emitPlaybackState('playing');
      emitProgress(6, 20);
    });
    await flush();

    // Simulate a single transient storage write failure right when pausing.
    mockStorageSet.mockRejectedValueOnce(new Error('sqlite_busy'));
    const writesBeforeFailedPause = mockStorageSet.mock.calls.length;
    await act(() => {
      ctx.pause();
      emitPlaybackState('paused');
    });
    await flush();

    expect(mockStorageSet).toHaveBeenCalledTimes(writesBeforeFailedPause + 1);
    // Failed write MUST NOT have persisted playing:false or poisoned dedup state.
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!).playing).toBe(true);

    // Next 2s retry succeeds and persists the paused snapshot cleanly.
    await act(() => { jest.advanceTimersByTime(2_000); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesBeforeFailedPause + 2);
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!)).toMatchObject({
      userId: 'user-a',
      trackId: freeTrack.id,
      position: 6,
      playing: false,
    });

    // Once retry succeeded, subsequent idle intervals while paused trigger ZERO additional writes.
    const writesAfterRecovery = mockStorageSet.mock.calls.length;
    await act(() => { jest.advanceTimersByTime(6_000); });
    await flush();
    expect(mockStorageSet).toHaveBeenCalledTimes(writesAfterRecovery);

    // Account switch user-a -> user-b clears previous account data and resets dedup cache.
    mockSession = { user: { id: 'user-b' } };
    await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();
    expect(mockStorageMap.has(RADIO_PLAYER_STORAGE_KEY)).toBe(false);

    await act(() => ctx.selectTrack(freeTrack.id, false));
    await flush();
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!)).toMatchObject({
      userId: 'user-b',
      trackId: freeTrack.id,
      playing: false,
    });

    // Switch back to user-a -> writing the exact same track & paused state still persists (not suppressed by stale cache).
    mockSession = { user: { id: 'user-a' } };
    await view.rerender(<RadioPlayerProvider><Observer /></RadioPlayerProvider>);
    await flush();
    expect(mockStorageMap.has(RADIO_PLAYER_STORAGE_KEY)).toBe(false);

    await act(() => ctx.selectTrack(freeTrack.id, false));
    await flush();
    expect(JSON.parse(mockStorageMap.get(RADIO_PLAYER_STORAGE_KEY)!)).toMatchObject({
      userId: 'user-a',
      trackId: freeTrack.id,
      playing: false,
    });

    await view.unmount();
  });
});

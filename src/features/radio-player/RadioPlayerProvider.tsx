import { playbackSpeeds as speedOptions } from '@/platform/audio/playback-speeds';
import { useConnectivity } from '@/features/question-bank/platform/use-connectivity';
import { downloadAvailabilityVersion, subscribeDownloadAvailability } from '@/features/question-bank/downloads/download-events';
import { useRadioQueueFilter } from './use-radio-queue-filter';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { contentFailure } from '@/features/question-bank/lib/content-failure';
import { canPlayRadioTrack, hasRadioMembership, visibleRadioCatalogs } from './access';
import { commerceContentAccessSnapshot, subscribeCommerceEntitlementChanges } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { normalizeStudyScope } from '@icao/contracts';
import { useProfile } from '@/features/account/profile-store.native';
import { scopeDataset } from '@/features/question-bank/lib/study-scope';
import TrackPlayer, {
  Event,
  RepeatMode,
  State,
  usePlaybackState,
  useProgress,
} from 'react-native-track-player';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { resolveQuestionBankAsset, resolveRemoteQuestionBankAsset } from '@/features/question-bank/platform/resource-service';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  nativeCommerceEnvironmentSnapshot,
  subscribeNativeCommerceEnvironment,
} from '@/features/native-commercial-testflight/commerce-environment';
import { getEmbeddedQuestionBanks } from '@/features/question-bank/data/repository.native';
import { contentReleaseOf } from '@/features/question-bank/data/content-version.native';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import { audioSessionOrchestrator, type AudioLease } from '@/platform/audio';

import { deriveRadioCatalogs, getEmbeddedRadioCatalogs, loadRadioCatalogDatasets, type RadioStudySelection } from './catalog.native';
import { mergeRadioCatalogProgress, hydrateRadioCatalogTopic, nextRadioCatalogTopic } from './catalog-hydration.native';
import { reportRadioFailure, radioCanRetry, radioErrorMessage, withRadioTimeout } from './operation-coordinator';
import { clampRadioInterval } from './radio-interval';
import {
  createNativeRadioIntervalTrack,
  selectNativeShuffleTrack as selectShuffleTrack,
  ensureRadioIntervalSilenceAsset,
  getRadioArtwork,
  getRadioNativeQueueBehavior,
  isNativeRadioContentTrack,
  isNativeRadioIntervalTrack,
  type NativeRadioContentTrack,
} from './native-queue';
import { nextTrack, previousTrack, type ShuffleState } from './queue';
import type { RadioQueueFilter } from './queue-filter';
import { parseRadioSnapshot, type RadioSnapshot, type RadioBookmarks } from './radio-snapshot';
import {
  activateRadioPlayerSession,
  clearRadioPlayerAccountData,
  readRadioPlayerSnapshot,
  registerRadioPlayerRuntimeReset,
  saveRadioPlayerSnapshot,
} from './radio-player-storage';
import { mutateRadioPlayer, setRadioPlaybackHandler, type RadioPlaybackEvent, ensureRadioTrackPlayer, setRadioContentPlaybackRate, setRadioRemoteHandlers } from './track-player-runtime';
import { useRadioSeries } from './use-radio-series';
import { isRadioSeries } from './types';
import { refreshDiscovery } from '../discovery-next/catalog';
import type { RadioBankId, RadioCatalog, RadioPlaybackMode, RadioPlayerContextValue, RadioSubtitleMode, RadioTrack } from './types';



const RadioContext = createContext<RadioPlayerContextValue | undefined>(undefined);

function findTrack(catalogs: RadioCatalog[], bankId: RadioBankId, trackId: string) {
  const catalog = catalogs.find((item) => item.bankId === bankId);
  const track = catalog?.tracks.find((item) => item.id === trackId) ?? (!trackId ? catalog?.tracks[0] : undefined);
  return { catalog, track };
}

type ReadyRadioStore = {
  value: RadioPlayerContextValue | undefined;
  listeners: Set<() => void>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => RadioPlayerContextValue | undefined;
  publish: (next: RadioPlayerContextValue) => void;
};

function createReadyRadioStore(): ReadyRadioStore {
  const store: ReadyRadioStore = {
    value: undefined,
    listeners: new Set(),
    subscribe(listener) {
      store.listeners.add(listener);
      return () => { store.listeners.delete(listener); };
    },
    getSnapshot() {
      return store.value;
    },
    publish(next) {
      if (Object.is(store.value, next)) return;
      store.value = next;
      store.listeners.forEach((listener) => listener());
    },
  };
  return store;
}

function RadioContextBridge({
  store,
  unavailable,
  children,
}: PropsWithChildren<{ store: ReadyRadioStore; unavailable: RadioPlayerContextValue }>) {
  const readyValue = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return <RadioContext.Provider value={readyValue ?? unavailable}>{children}</RadioContext.Provider>;
}

export function RadioPlayerProvider({ children }: PropsWithChildren) {
  const profile = useProfile();
  const [playerReady, setPlayerReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activationRequested, setActivationRequested] = useState(false);
  const mounted = useRef(true);
  const readyStore = useRef<ReadyRadioStore | undefined>(undefined);
  readyStore.current ??= createReadyRadioStore();
  const initialize = useCallback(async () => {
    setFailed(false);
    try {
      await withRadioTimeout(ensureRadioTrackPlayer());
      if (mounted.current) setPlayerReady(true);
    } catch {
      if (mounted.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void initialize();
    return () => { mounted.current = false; };
  }, [initialize]);
  // Radio initialization must not strand the entire App on an empty screen.
  // Native hooks mount only after setup; other features remain accessible on failure.
  const selection = useMemo<RadioStudySelection>(
    () => ({ scope: normalizeStudyScope(profile.studyScope), target: profile.target }),
    [profile.studyScope, profile.target],
  );
  const embeddedCatalogs = useMemo(() => getEmbeddedRadioCatalogs(selection), [selection]);
  const unavailable = useMemo<RadioPlayerContextValue>(() => {
    const noop = () => undefined;
    return {
      selectionReady: false, catalogs: embeddedCatalogs, currentCatalog: embeddedCatalogs[0], currentTrack: embeddedCatalogs[0]?.tracks[0], currentIndex: 0,
      mode: 'order', subtitleMode: 'off', rate: 1, intervalSeconds: 0, intervalRemaining: 0,
      waitingForNext: false, speedOptions, playing: false, loading: !failed, buffering: false,
      error: failed ? '播放器暂时无法启动，请重试' : undefined,
      position: 0, duration: 0, sessionVisible: false,
      activateSession: () => { setActivationRequested(true); if (failed) void initialize(); },
      play: initialize, pause: noop, toggle: initialize, seek: async () => undefined,
      next: initialize, previous: initialize, selectBank: noop, selectTrack: noop,
      setMode: noop, setSubtitleMode: noop, setRate: noop, setIntervalSeconds: noop,
      retry: () => { void initialize(); }, stopAndClear: noop,
    };
  }, [embeddedCatalogs, failed, initialize]);
  return (
    <>
      {playerReady ? (
        <ReadyRadioPlayerProvider
          onValue={readyStore.current.publish}
          activationRequested={activationRequested}
          selection={selection}
          embeddedCatalogs={embeddedCatalogs}
        />
      ) : null}
      <RadioContextBridge store={readyStore.current} unavailable={unavailable}>
        {children}
      </RadioContextBridge>
    </>
  );
}

function ReadyRadioPlayerProvider({
  onValue,
  activationRequested,
  selection,
  embeddedCatalogs,
}: {
  onValue: (value: RadioPlayerContextValue) => void;
  activationRequested: boolean;
  selection: RadioStudySelection;
  embeddedCatalogs: RadioCatalog[];
}) {
  const auth = useAuth();
  const router = useAppRouter();
  const accountOwner = auth.session ? auth.account?.accountId : undefined;
  const accountPending = Boolean(auth.session && !accountOwner);
  const memberRedirect = useRef(() => undefined as void);
  memberRedirect.current = () => router.push('/account/membership?next=%2Fcontent%2Fradio');
  const commerceEnvironmentSnapshot = useSyncExternalStore(
    subscribeNativeCommerceEnvironment,
    nativeCommerceEnvironmentSnapshot,
    nativeCommerceEnvironmentSnapshot,
  );
  const selectionRef = useRef(selection); selectionRef.current = selection;
  const contentAccessSnapshot = useSyncExternalStore(subscribeCommerceEntitlementChanges, commerceContentAccessSnapshot, commerceContentAccessSnapshot);
  const connectivity = useConnectivity();
  const offline = connectivity === 'offline';
  const packageVersion = useSyncExternalStore(subscribeDownloadAvailability, downloadAvailabilityVersion, downloadAvailabilityVersion);
  const [storedCatalogs, setCatalogs] = useState(embeddedCatalogs);
  const memberAccess = hasRadioMembership();
  const bankCatalogs = useMemo(() => visibleRadioCatalogs(storedCatalogs, memberAccess), [storedCatalogs, memberAccess]);
  const queueFilter = useRadioQueueFilter(bankCatalogs, accountOwner ?? 'guest');
  const restoreFilter = queueFilter.setFilter;
  const queueFilterActive = useRef(false); queueFilterActive.current = queueFilter.active;
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string>();
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [bankId, setBankId] = useState<RadioBankId>(embeddedCatalogs[0]?.bankId ?? 'listening');
  const [trackId, setTrackId] = useState(embeddedCatalogs[0]?.tracks[0]?.id ?? '');
  const [bankTrackIds, setBankTrackIds] = useState<Partial<Record<RadioBankId, string>>>({});
  const [mode, setModeState] = useState<RadioPlaybackMode>('order');
  const [subtitleMode, setSubtitleModeState] = useState<RadioSubtitleMode>('off');
  const [rate, setRateState] = useState(1);
  const [intervalSeconds, setIntervalSecondsState] = useState(0);
  const [waitingForNext, setWaitingForNextState] = useState(false);
  const [sourceState, setSourceState] = useState<{ loading: boolean; error?: string }>({ loading: false });
  const [sessionVisible, setSessionVisible] = useState(false);
  const { catalogs: series, loading: seriesLoading, resolveSeriesTrack, previewSeriesTrack, append } = useRadioSeries(
    sessionVisible, auth.canAccessApp ? accountOwner : undefined, offline, trackId,
  );
  const sourceCatalogs = useMemo(() => series.length ? bankCatalogs.concat(series) : bankCatalogs, [bankCatalogs, series]);
  const catalogs = useMemo(() => series.length ? queueFilter.catalogs.concat(series) : queueFilter.catalogs, [queueFilter.catalogs, series]);
  const projectBanks = queueFilter.project;
  const projectCatalogs = useCallback((banks: RadioCatalog[]) => append(projectBanks(banks)), [append, projectBanks]);
  const [playbackIntentActive, setPlaybackIntentActive] = useState(false);
  const [saveRetryPending, setSaveRetryPending] = useState(false);
  const [restored, setRestored] = useState(false);
  const [shuffle, setShuffle] = useState<ShuffleState>({ history: trackId ? [trackId] : [], cursor: trackId ? 0 : -1 });
  const playback = usePlaybackState();
  const progress = useProgress(250);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const generation = useRef(0);
  const queueRevision = useRef(0);
  const recovery = useRef<Promise<void> | undefined>(undefined);
  const recoveryAttempts = useRef(new Map<string, number>());
  const upcomingTask = useRef<Promise<void> | undefined>(undefined);
  const upcomingReady = useRef<Promise<void> | undefined>(undefined);
  const preparedTrackId = useRef<string | undefined>(undefined);
  const preparingTrack = useRef<{ key: string; audioPath: string; request: number; promise: Promise<void> } | undefined>(undefined);
  const requestedTrackId = useRef<string | undefined>(undefined);
  const queuedNextTrackId = useRef<string | undefined>(undefined);
  const pendingPlay = useRef(false);
  const playbackIntent = useRef(false);
  const snapshotReady = useRef(false);
  const hasSelection = useRef(false);
  const resumeCompleted = useRef(false);
  const closingSnapshot = useRef<Promise<void> | undefined>(undefined);
  const snapshotWriteSequence = useRef(0);
  const snapshotSessionEpoch = useRef(0);
  const persistedSnapshot = useRef<{ epoch: number; sequence: number; payload: string } | undefined>(undefined);
  const inFlightSnapshot = useRef<{ epoch: number; payload: string; promise: Promise<void> } | undefined>(undefined);
  const visibleRef = useRef(false);
  const savedFilter = useRef(queueFilter.filter); savedFilter.current = queueFilter.filter;
  const interrupted = useRef<{ request: number; resume: boolean } | undefined>(undefined);
  const bookmarks = useRef<RadioBookmarks>({});
  const unavailable = useRef<RadioBookmarks>({});
  const pendingSeek = useRef(0);
  const nativeTransitionTrackId = useRef<string | undefined>(undefined);
  const nativeTrackInstance = useRef(0);
  const activeNativeContentTrack = useRef<NativeRadioContentTrack | undefined>(undefined);
  const catalogDatasetOwner = useRef<string | undefined>(undefined);
  const embeddedDatasetsSelection = useRef<RadioStudySelection | undefined>(undefined);
  const catalogDatasets = useRef<QuestionBankDataset[] | undefined>(undefined);
  const catalogHydrationGeneration = useRef(0);
  const topicHydrations = useRef(new Map<string, Promise<void>>());
  const waitingForNextRef = useRef(false);
  const audioLease = useRef<AudioLease | undefined>(undefined);
  const activeSessionUserId = useRef<string | undefined>(undefined);
  const stateRef = useRef({ bankId, trackId, bankTrackIds, catalogs, intervalSeconds, mode, subtitleMode, rate, position: 0, shuffle });
  const playbackOwnerKey = useMemo(
    () => JSON.stringify([accountOwner ?? 'guest', commerceEnvironmentSnapshot, contentAccessSnapshot, selection]),
    [accountOwner, commerceEnvironmentSnapshot, contentAccessSnapshot, selection],
  );
  const playbackOwner = useRef(playbackOwnerKey);
  playbackOwner.current = playbackOwnerKey;

  const ensureCatalogDatasets = useCallback(() => {
    if (
      catalogDatasets.current
      && (catalogDatasetOwner.current === playbackOwner.current
        || (!catalogDatasetOwner.current && embeddedDatasetsSelection.current === selectionRef.current))
    ) {
      return catalogDatasets.current;
    }
    const embedded = getEmbeddedQuestionBanks().map((bank) => scopeDataset(bank, selectionRef.current.scope, selectionRef.current.target));
    catalogDatasets.current = embedded;
    catalogDatasetOwner.current = undefined;
    embeddedDatasetsSelection.current = selectionRef.current;
    return embedded;
  }, []);

  const setPlaybackIntent = useCallback((active: boolean) => {
    playbackIntent.current = active;
    if (mountedRef.current) setPlaybackIntentActive(active);
  }, []);

  const resetPersistedSnapshotState = useCallback(() => {
    snapshotSessionEpoch.current += 1;
    persistedSnapshot.current = undefined;
    inFlightSnapshot.current = undefined;
    if (mountedRef.current) setSaveRetryPending(false);
  }, []);

  const effectiveBankId = hasSelection.current ? bankId : catalogs[0]?.bankId ?? bankId;
  const effectiveTrackId = hasSelection.current ? trackId : '';
  const { currentCatalog, currentTrack, currentIndex } = useMemo(() => {
    const catalog = catalogs.find((item) => item.bankId === effectiveBankId);
    if (!catalog) return { currentCatalog: undefined, currentTrack: undefined, currentIndex: -1 };
    if (!effectiveTrackId) {
      const first = catalog.tracks[0];
      return { currentCatalog: catalog, currentTrack: first, currentIndex: first ? 0 : -1 };
    }
    const index = catalog.tracks.findIndex((item) => item.id === effectiveTrackId);
    return {
      currentCatalog: catalog,
      currentTrack: index >= 0 ? catalog.tracks[index] : undefined,
      currentIndex: index,
    };
  }, [catalogs, effectiveBankId, effectiveTrackId]);
  const contentDuration = currentTrack?.durationSeconds || 0;
  const duration = waitingForNext ? contentDuration : progress.duration || contentDuration;
  const position = waitingForNext ? contentDuration : currentTrack && preparedTrackId.current === currentTrack.id ? progress.position : pendingSeek.current;
  const intervalRemaining = waitingForNext
    ? Math.max(0, Math.ceil((progress.duration || intervalSeconds) - progress.position))
    : 0;
  const playing = playback.state === State.Playing;
  const buffering = playback.state === State.Buffering || playback.state === State.Loading;
  const playbackStateRef = useRef(playback.state); playbackStateRef.current = playback.state;
  const playingRef = useRef(playing); playingRef.current = playing;
  const durationRef = useRef(duration); durationRef.current = duration;
  const currentSelectionRef = useRef({ currentCatalog, currentTrack });
  currentSelectionRef.current = { currentCatalog, currentTrack };
  stateRef.current = {
    bankId: currentCatalog?.bankId ?? bankId,
    trackId: currentTrack?.id ?? trackId,
    bankTrackIds,
    catalogs,
    intervalSeconds,
    mode,
    subtitleMode,
    rate,
    position,
    shuffle,
  };

  const rememberSelection = useCallback(() => {
    if (!snapshotReady.current) return false;
    if (!hasSelection.current) {
      hasSelection.current = true;
      setBankId(stateRef.current.bankId); setTrackId(stateRef.current.trackId);
    }
    return true;
  }, []);

  const saveSnapshot = useCallback(async () => {
    if (closingSnapshot.current) return closingSnapshot.current;
    const sessionEpoch = snapshotSessionEpoch.current;
    const writeSequence = ++snapshotWriteSequence.current;
    const current = { ...stateRef.current };
    const userId = activeSessionUserId.current;
    const request = generation.current;
    const intent = playbackIntent.current;
    const completed = resumeCompleted.current;
    const filter = savedFilter.current;
    if (!snapshotReady.current || !userId || !hasSelection.current) return;
    const nativeId = activeNativeContentTrack.current?.id;
    const canSample = !preparingTrack.current && preparedTrackId.current === current.trackId && !waitingForNextRef.current;
    if (current.mode === 'shuffle' && activeNativeContentTrack.current) {
      const native = await TrackPlayer.getQueue().catch(() => []);
      const index = native.findIndex(track => track.id === nativeId);
      if (index >= 0) {
        const tail = native.slice(index + 1).filter(isNativeRadioContentTrack).map(track => track.radioTrackId);
        if (tail.length) current.shuffle = { ...current.shuffle, history: [...current.shuffle.history.slice(0, current.shuffle.cursor + 1), ...tail] };
      }
    }
    if (!snapshotReady.current || !userId || !hasSelection.current || sessionEpoch !== snapshotSessionEpoch.current) return;
    if (canSample) {
      try { current.position = (await TrackPlayer.getProgress()).position; } catch { /* Keep the last observed position. */ }
    }
    if (writeSequence !== snapshotWriteSequence.current || sessionEpoch !== snapshotSessionEpoch.current) return;
    if ((request !== generation.current && (current.bankId !== stateRef.current.bankId || current.trackId !== stateRef.current.trackId)) || userId !== activeSessionUserId.current || !snapshotReady.current) return;
    if (!preparedTrackId.current && stateRef.current.trackId === current.trackId) { pendingSeek.current = current.position; stateRef.current.position = current.position; }
    const selectedTrack = findTrack(current.catalogs, current.bankId, current.trackId).track;
    // An unresolved directory is not a decision to replace the saved identity.
    if (!selectedTrack && !queueFilterActive.current) return;
    const payload = JSON.stringify({
      schemaVersion: 3,
      userId,
      playing: intent, completed,
      filter,
      shuffle: current.shuffle,
      bankId: current.bankId,
      trackId: current.trackId,
      categoryId: selectedTrack?.categoryId,
      topicId: selectedTrack?.topicId,
      position: current.position,
      mode: current.mode,
      subtitleMode: current.subtitleMode,
      rate: current.rate,
      intervalSeconds: current.intervalSeconds,
      bankTrackIds: current.bankTrackIds,
      bookmarks: bookmarks.current, unavailable: unavailable.current,
    } satisfies RadioSnapshot);
    if (persistedSnapshot.current?.epoch === sessionEpoch && persistedSnapshot.current.payload === payload) {
      if (mountedRef.current) setSaveRetryPending(false);
      return;
    }
    if (inFlightSnapshot.current?.epoch === sessionEpoch && inFlightSnapshot.current.payload === payload) {
      return inFlightSnapshot.current.promise;
    }
    const write:Promise<void> = Promise.resolve().then(async () => {
      try {
        await saveRadioPlayerSnapshot(payload);
        if (
          sessionEpoch === snapshotSessionEpoch.current
          && (!persistedSnapshot.current || persistedSnapshot.current.epoch !== sessionEpoch || writeSequence >= persistedSnapshot.current.sequence)
        ) {
          persistedSnapshot.current = { epoch: sessionEpoch, sequence: writeSequence, payload };
          if (writeSequence === snapshotWriteSequence.current && mountedRef.current) setSaveRetryPending(false);
        }
      } catch (error) {
        if (sessionEpoch === snapshotSessionEpoch.current && mountedRef.current) setSaveRetryPending(true);
        throw error;
      } finally {
        if (inFlightSnapshot.current?.promise === write) inFlightSnapshot.current = undefined;
      }
    });
    inFlightSnapshot.current = { epoch: sessionEpoch, payload, promise: write };
    return write;
  }, []);

  const persistSnapshot = useCallback(() => {
    void saveSnapshot().catch(() => undefined);
  }, [saveSnapshot]);

  const releaseRadioLease = useCallback(async (lease = audioLease.current) => {
    if (lease) await audioSessionOrchestrator.release(lease).catch(() => undefined);
    if (audioLease.current?.token === lease?.token) audioLease.current = undefined;
  }, []);

  const setWaitingForNext = useCallback((waiting: boolean) => {
    waitingForNextRef.current = waiting;
    if (waiting) resumeCompleted.current = true;
    setWaitingForNextState(waiting);
  }, []);

  const resetAccountRuntime = useCallback(async () => {
    bookmarks.current = {}; unavailable.current = {};
    snapshotReady.current = false; hasSelection.current = false; resumeCompleted.current = false; setPlaybackIntent(false); visibleRef.current = false;
    resetPersistedSnapshotState();
    catalogHydrationGeneration.current += 1;
    topicHydrations.current.clear();
    catalogDatasetOwner.current = undefined;
    catalogDatasets.current = undefined;
    embeddedDatasetsSelection.current = undefined;
    generation.current += 1;
    queueRevision.current += 1;
    recoveryAttempts.current.clear();
    interrupted.current = undefined;
    pendingPlay.current = false;
    pendingSeek.current = 0;
    preparedTrackId.current = undefined;
    requestedTrackId.current = undefined;
    queuedNextTrackId.current = undefined;
    nativeTransitionTrackId.current = undefined;
    activeNativeContentTrack.current = undefined;
    waitingForNextRef.current = false;
    const firstBankId = embeddedCatalogs[0]?.bankId ?? 'listening';
    const firstTrackId = embeddedCatalogs[0]?.tracks[0]?.id ?? '';
    const emptyShuffle: ShuffleState = {
      history: firstTrackId ? [firstTrackId] : [],
      cursor: firstTrackId ? 0 : -1,
    };
    stateRef.current = {
      bankId: firstBankId,
      trackId: firstTrackId,
      bankTrackIds: {},
      catalogs: embeddedCatalogs,
      intervalSeconds: 0,
      mode: 'order',
      subtitleMode: 'off',
      rate: 1,
      position: 0,
      shuffle: emptyShuffle,
    };
    setCatalogs(embeddedCatalogs);
    setCatalogLoading(false);
    setCatalogError(undefined);
    setBankId(firstBankId);
    setTrackId(firstTrackId);
    setBankTrackIds({});
    setModeState('order');
    setSubtitleModeState('off');
    setRateState(1);
    setIntervalSecondsState(0);
    setWaitingForNextState(false);
    setSourceState({ loading: false });
    setSessionVisible(false);
    setRestored(false);
    setShuffle(emptyShuffle);
    const lease = audioLease.current;
    await mutateRadioPlayer(() => true, () => TrackPlayer.reset()).catch(() => undefined);
    await releaseRadioLease(lease);
  }, [embeddedCatalogs, releaseRadioLease, resetPersistedSnapshotState, setPlaybackIntent]);

  useEffect(() => registerRadioPlayerRuntimeReset(resetAccountRuntime), [resetAccountRuntime]);
  // Entitlement/profile refreshes invalidate playback, never the durable resume record.
  useEffect(() => {
    if (hasRadioMembership() || isRadioSeries(stateRef.current.bankId)) return;
    pendingPlay.current = false;
    void mutateRadioPlayer(() => !hasRadioMembership(), () => TrackPlayer.pause()).catch(() => undefined);
  }, [contentAccessSnapshot]);

  const hydrateTopic = useCallback(async (identity: Pick<RadioTrack, 'bankId' | 'categoryId' | 'topicId'>) => {
    const bankId = identity.bankId;
    if (isRadioSeries(bankId)) return;
    const request = catalogHydrationGeneration.current;
    const key = `${request}:${identity.bankId}:${identity.categoryId}:${identity.topicId}`;
    let task = topicHydrations.current.get(key);
    if (!task) {
      task = (async () => {
        const initial = ensureCatalogDatasets();
        const hydrated = await withRadioTimeout(hydrateRadioCatalogTopic(initial, bankId, identity.categoryId, identity.topicId));
        if (catalogHydrationGeneration.current !== request || initial === hydrated) return;
        const topic = hydrated.find((bank) => bank.id === identity.bankId)?.categories
          .find((category) => category.id === identity.categoryId)?.topics.find((item) => item.id === identity.topicId);
        if (!topic) return;
        // Concurrent topics merge independently; a late response never restores an older whole catalog.
        const currentDatasets = catalogDatasets.current ?? initial;
        catalogDatasets.current = currentDatasets.map((bank) => bank.id !== identity.bankId ? bank : {
          ...bank,
          categories: bank.categories.map((category) => category.id !== identity.categoryId ? category : {
            ...category, topics: category.topics.map((item) => item.id === identity.topicId ? topic : item),
          }),
        });
        const nextCatalogs = deriveRadioCatalogs(catalogDatasets.current, selectionRef.current);
        stateRef.current.catalogs = projectCatalogs(visibleRadioCatalogs(nextCatalogs));
        setCatalogs(nextCatalogs);
      })();
      topicHydrations.current.set(key, task);
    }
    try { await task; }
    finally { if (topicHydrations.current.get(key) === task) topicHydrations.current.delete(key); }
  }, [ensureCatalogDatasets, projectCatalogs]);

  const hydrateTrackTopic = useCallback(async (track: RadioTrack) => {
    await hydrateTopic(track);
    return findTrack(stateRef.current.catalogs, track.bankId, track.id);
  }, [hydrateTopic]);

  const hydrateFollowingTrackTopic = useCallback(async (track: RadioTrack) => {
    const request = catalogHydrationGeneration.current;
    if (isRadioSeries(track.bankId)) return {};
    const nextTopic = nextRadioCatalogTopic(ensureCatalogDatasets(), { ...track, bankId: track.bankId });
    if (!nextTopic) return {};
    await hydrateTopic(nextTopic);
    if (request !== catalogHydrationGeneration.current) return {};
    const catalog = stateRef.current.catalogs.find((candidate) => candidate.bankId === nextTopic.bankId);
    return { catalog, track: catalog?.tracks.find((item) => item.categoryId === nextTopic.categoryId && item.topicId === nextTopic.topicId) };
  }, [ensureCatalogDatasets, hydrateTopic]);

  const resolveTrack = useCallback(async (track: RadioTrack, forceRefresh = false, isCurrent: () => boolean = () => true): Promise<NativeRadioContentTrack> => {
    const request = generation.current;
    if (!canPlayRadioTrack(track)) throw new Error('membership_required');
    if (track.series) {
      track = await resolveSeriesTrack(track, forceRefresh);
      if (request !== generation.current || !isCurrent()) throw new Error('content_request_cancelled');
    } else if (track.contentLoaded === false) {
      const hydrated = await hydrateTrackTopic(track);
      if (request !== generation.current || !isCurrent()) throw new Error('content_request_cancelled');
      if (hydrated.track?.id !== track.id || !hydrated.track.audioPath) throw new Error('radio_topic_unavailable');
      track = hydrated.track;
    }
    const local = track.series ? track.audioPath : resolveQuestionBankAsset(track.audioPath);
    const remote = track.series ? undefined : await withRadioTimeout(resolveRemoteQuestionBankAsset(track.audioPath, { forceRefresh, preferDownloaded: true, isCurrent: () => request === generation.current && isCurrent() }));
    const uri = remote ?? local;
    if (!uri) throw new Error('resource_unavailable');
    return {
      id: `radio:${track.bankId}:${track.id}:${request}:${nativeTrackInstance.current += 1}`,
      url: uri,
      title: track.title,
      artist: '听你五个',
      artwork: getRadioArtwork(),
      album: track.series ? track.bankTitle : `${track.bankTitle} · ${track.topicTitle}`,
      duration: track.durationSeconds,
      radioTrackId: track.id,
      radioBankId: track.bankId,
      radioTrackKind: 'content',
      radioGeneration: request,
    };
  }, [hydrateTrackTopic, resolveSeriesTrack]);

  const chooseUpcoming = useCallback(async (catalog: RadioCatalog, track: RadioTrack, currentMode: RadioPlaybackMode, currentShuffle: ShuffleState) => {
    if (currentMode === 'repeatOne' && canPlayRadioTrack(track)) return track;
    const lastTopicTrack = catalog.tracks.filter((candidate) => (
      candidate.categoryId === track.categoryId && candidate.topicId === track.topicId
    )).at(-1)?.id === track.id;
    if (!track.series && !offline && !queueFilterActive.current && hasRadioMembership() && currentMode === 'order' && lastTopicTrack) {
      const following = await hydrateFollowingTrackTopic(track);
      if (following.track) return following.track;
    }
    const hydratedCatalog = stateRef.current.catalogs.find((item) => item.bankId === catalog.bankId) ?? catalog;
    const result = nextTrack(hydratedCatalog.tracks, track.id, currentMode, currentShuffle);
    return hydratedCatalog.tracks.find((item) => item.id === result.trackId);
  }, [hydrateFollowingTrackTopic, offline]);

  const appendUpcoming = useCallback(async (
    catalog: RadioCatalog,
    track: RadioTrack,
    forceRefresh = false,
    nativeSource?: NativeRadioContentTrack,
  ) => {
    const request = generation.current;
    const revision = ++queueRevision.current;
    const valid = () => request === generation.current && revision === queueRevision.current
      && (!nativeSource || activeNativeContentTrack.current?.id === nativeSource.id);
    const currentMode = stateRef.current.mode;
    const currentInterval = stateRef.current.intervalSeconds;
    const behavior = getRadioNativeQueueBehavior(currentMode, currentInterval);
    let ready!: () => void;
    upcomingReady.current = new Promise<void>((resolve) => { ready = resolve; });
    const task = (async () => {
      // Keep native content and at most three prepared successors, never an unbounded history.
      await mutateRadioPlayer(valid, async () => {
        const activeIndex = await TrackPlayer.getActiveTrackIndex();
        if (activeIndex && activeIndex > 0) await TrackPlayer.remove(Array.from({ length: activeIndex }, (_, i) => i));
        await TrackPlayer.setRepeatMode(behavior.repeatsCurrentNatively && !waitingForNextRef.current ? RepeatMode.Track : RepeatMode.Off);
      });
      if (behavior.repeatsCurrentNatively || !valid()) return;
      let source = nativeSource ?? activeNativeContentTrack.current;
      let previous = track;
      let previousCatalog = catalog;
      let projectedShuffle = stateRef.current.shuffle;
      // Resources are resolved outside the mutation lock, so a slow prefetch cannot block stop or selection.
      const nativeQueue = await TrackPlayer.getQueue();
      if (!valid()) return;
      const activeIndex = await TrackPlayer.getActiveTrackIndex() ?? 0;
      let prepared = nativeQueue.slice(activeIndex + 1).filter(isNativeRadioContentTrack);
      if (prepared.length) {
        ready();
        const last = prepared.at(-1)!;
        const result = findTrack(stateRef.current.catalogs, last.radioBankId, last.radioTrackId);
        if (result.track && result.catalog) { previous = result.track; previousCatalog = result.catalog; source = last; }
        for (const item of prepared) projectedShuffle = selectShuffleTrack(projectedShuffle, item.radioTrackId);
        queuedNextTrackId.current = prepared[0].radioTrackId;
      }
      for (let count = prepared.length; count < 3 && valid(); count += 1) {
        const upcoming = await chooseUpcoming(previousCatalog, previous, currentMode, projectedShuffle);
        if (!upcoming || !valid()) return;
        let nativeUpcoming: NativeRadioContentTrack;
        try { nativeUpcoming = await resolveTrack(upcoming, forceRefresh, valid); }
        catch (error) {
          if (upcoming.series && (offline || forceRefresh || /timeout/i.test(String(error)))) throw error;
          if (!radioCanRetry(error) || !valid()) throw error;
          nativeUpcoming = await resolveTrack(upcoming, true, valid);
        }
        if (!valid()) return;
        if (behavior.includesInterval) await ensureRadioIntervalSilenceAsset(currentInterval);
        await mutateRadioPlayer(valid, async () => {
          await TrackPlayer.add(behavior.includesInterval && source && !(count === 0 && waitingForNextRef.current)
            ? [createNativeRadioIntervalTrack(source, currentInterval, ++nativeTrackInstance.current), nativeUpcoming]
            : [nativeUpcoming]);
          if (count === 0) queuedNextTrackId.current = upcoming.id;
        });
        ready();
        source = nativeUpcoming;
        previous = upcoming;
        previousCatalog = stateRef.current.catalogs.find((item) => item.bankId === upcoming.bankId) ?? catalog;
        projectedShuffle = selectShuffleTrack(projectedShuffle, upcoming.id);
      }
    })();
    upcomingTask.current = task;
    try { await task; }
    finally { ready(); if (upcomingTask.current === task) upcomingTask.current = undefined; }
  }, [chooseUpcoming, offline, resolveTrack]);

  const prepareTrack = useCallback(async (
    catalog: RadioCatalog,
    track: RadioTrack,
    { autoPlay, forceRefresh = false, position = 0 }: { autoPlay: boolean; forceRefresh?: boolean; position?: number },
  ) => {
    if (resumeCompleted.current && track.id === stateRef.current.trackId) {
      const current = stateRef.current;
      const nextId = queuedNextTrackId.current ?? nextTrack(catalog.tracks, track.id, current.mode, current.shuffle).trackId;
      const next = catalog.tracks.find(item => item.id === nextId);
      if (next) {
        track = next; position = 0; pendingSeek.current = 0;
        current.trackId = next.id; current.position = 0;
        current.shuffle = selectShuffleTrack(current.shuffle, next.id);
        setTrackId(next.id); setShuffle(current.shuffle);
      }
      resumeCompleted.current = false;
    }
    if (!canPlayRadioTrack(track)) {
      pendingPlay.current = false;
      await TrackPlayer.pause();
      setSourceState({ loading: false, error: '该音频需要会员，点击播放开通。' });
      return;
    }
    const owner = playbackOwner.current;
    const release = track.series ? undefined : contentReleaseOf(ensureCatalogDatasets().find(bank => bank.id === track.bankId));
    const key = JSON.stringify([owner, track.bankId, track.categoryId, track.topicId, track.id, release?.version, release?.checksum]);
    const pending = preparingTrack.current;
    // Immutable directory/text updates do not cancel the same in-flight audio.
    // Explicit retries, changed sources and new owners still start a new request.
    if (!forceRefresh && pending?.request === generation.current && pending.key === key
      && (!pending.audioPath || !track.audioPath || pending.audioPath === track.audioPath)) {
      if (autoPlay) pendingPlay.current = !interrupted.current;
      return pending.promise;
    }
    const request = ++generation.current;
    queueRevision.current += 1;
    const valid = () => request === generation.current && owner === playbackOwner.current;
    const preparation = { key, audioPath: track.audioPath, request, promise: Promise.resolve() };
    preparingTrack.current = preparation;
    pendingPlay.current = autoPlay && !interrupted.current;
    pendingSeek.current = Math.max(0, position);
    preparedTrackId.current = undefined;
    activeNativeContentTrack.current = undefined;
    queuedNextTrackId.current = undefined;
    setWaitingForNext(false);
    setSourceState({ loading: true });
    preparation.promise = (async () => {
      try {
        await ensureRadioTrackPlayer();
        await mutateRadioPlayer(valid, () => TrackPlayer.pause());
        if (!valid()) return;
        await releaseRadioLease();
        if (!valid()) return;
        let nativeTrack: NativeRadioContentTrack;
        try { nativeTrack = await resolveTrack(track, forceRefresh); }
        catch (error) {
          if (track.series && (offline || forceRefresh || /timeout/i.test(String(error)))) throw error;
          if (!radioCanRetry(error) || !valid()) throw error;
          nativeTrack = await resolveTrack(track, true);
        }
        if (!valid()) return;
        await mutateRadioPlayer(valid, async () => {
          const current = stateRef.current;
          await TrackPlayer.reset();
          activeNativeContentTrack.current = nativeTrack;
          // Publish identity before native events can arrive for the new queue.
          preparedTrackId.current = track.id;
          await TrackPlayer.add(nativeTrack);
          await TrackPlayer.setRepeatMode(getRadioNativeQueueBehavior(current.mode, current.intervalSeconds).repeatsCurrentNatively ? RepeatMode.Track : RepeatMode.Off);
          setRadioContentPlaybackRate(current.rate);
          await TrackPlayer.setRate(current.rate);
          const target = Math.max(0, position);
          const seek = track.durationSeconds > 0 ? Math.min(target, Math.max(0, track.durationSeconds - 0.25)) : target;
          if (seek > 0) await TrackPlayer.seekTo(seek);
          if (!valid()) return;
          pendingSeek.current = seek;
          setSourceState({ loading: false });
        });
        if (!valid()) return;
        if (pendingPlay.current) {
          const lease = await audioSessionOrchestrator.acquire('radio', 'radio-autoplay');
          if (!valid() || !pendingPlay.current) { await releaseRadioLease(lease); return; }
          audioLease.current = lease;
          await mutateRadioPlayer(() => valid() && pendingPlay.current && canPlayRadioTrack(track), () => TrackPlayer.play());
          if (valid() && playbackIntent.current) persistSnapshot();
        }
        if (!valid()) return;
        // Starting the requested content never waits for the next three downloads.
        void appendUpcoming(catalog, track, !track.series && forceRefresh, nativeTrack).catch((error) => {
          reportRadioFailure(error, request, 'prefetch');
          // Current playback remains available; exhaustion has a bounded recovery path.
        });
      } catch (error) {
        if (!valid()) return;
        pendingPlay.current = false;
        await releaseRadioLease();
        reportRadioFailure(error, generation.current, 'operation');
        setSourceState({ loading: false, error: radioErrorMessage(error) });
      } finally {
        if (preparingTrack.current === preparation) preparingTrack.current = undefined;
      }
    })();
    return preparation.promise;
  }, [appendUpcoming, ensureCatalogDatasets, offline, persistSnapshot, releaseRadioLease, resolveTrack, setWaitingForNext]);

  useEffect(() => {
    if (auth.restoring || accountPending) return;
    let active = true;
    const requestGeneration = catalogHydrationGeneration.current + 1;
    catalogHydrationGeneration.current = requestGeneration;
    topicHydrations.current.clear();
    const owner = playbackOwnerKey;
    const previousDatasets = catalogDatasetOwner.current === owner ? catalogDatasets.current : undefined;
    setCatalogLoading(true);
    setCatalogError(undefined);
    let lastPublished: QuestionBankDataset[] | undefined;
    const publish = (datasets: QuestionBankDataset[]) => {
      if (!active || catalogHydrationGeneration.current !== requestGeneration) return;
      if (datasets === lastPublished) return;
      lastPublished = datasets;
      datasets = mergeRadioCatalogProgress(datasets, catalogDatasetOwner.current === owner ? (catalogDatasets.current ?? []) : []);
      catalogDatasetOwner.current = owner;
      catalogDatasets.current = datasets;
      const next = deriveRadioCatalogs(datasets, selectionRef.current);
      if (next.length || offline) {
        stateRef.current.catalogs = projectCatalogs(visibleRadioCatalogs(next));
        setCatalogs(next);
      }
    };
    void loadRadioCatalogDatasets(selectionRef.current, { complete: sessionVisible, directoryOnly: true, bankId: stateRef.current.bankId, getPriorityBankId: () => stateRef.current.bankId, previousDatasets, isCurrent: () => active && catalogHydrationGeneration.current === requestGeneration, onProgress: publish }).then(publish).catch((error) => {
      if (active && catalogHydrationGeneration.current === requestGeneration) {
        if (offline) { stateRef.current.catalogs = projectCatalogs([]); setCatalogs([]); }
        setCatalogError(contentFailure(error)?.title ?? '播放目录加载失败，请重试');
      }
    }).finally(() => {
      if (active && catalogHydrationGeneration.current === requestGeneration) setCatalogLoading(false);
    });
    return () => {
      active = false;
      if (catalogHydrationGeneration.current === requestGeneration) catalogHydrationGeneration.current += 1;
    };
  }, [auth.restoring, accountPending, accountOwner, catalogRetry, playbackOwnerKey, projectCatalogs, selection, sessionVisible, packageVersion, offline]);

  useEffect(() => {
    if (auth.restoring || accountPending) return;
    let active = true;
    const userId = accountOwner;
    resetPersistedSnapshotState();
    if (!userId) {
      setRestored(true);
      void clearRadioPlayerAccountData()
        .then(() => { if (active) { activeSessionUserId.current = undefined; snapshotReady.current = true; setRestored(true); } })
        .catch(() => undefined);
      return () => { active = false; };
    }
    const activateAndRestore = async () => {
      if (activeSessionUserId.current && activeSessionUserId.current !== userId) {
        await clearRadioPlayerAccountData();
      }
      if (!active) return;
      if (!await activateRadioPlayerSession() || !active) return;
      activeSessionUserId.current = userId;
      snapshotReady.current = false;
      setRestored(false);
      const raw = await readRadioPlayerSnapshot();
      if (!active) return;
      // Restore identity/settings before any directory request. A failed network
      // request cannot convert a saved member question into the bundled first one.
      const value = raw ? parseRadioSnapshot(raw, userId) : undefined;
      bookmarks.current = value?.bookmarks ?? {};
      unavailable.current = value?.unavailable ?? {};
      hasSelection.current = Boolean(value);
      resumeCompleted.current = value?.completed === true;
      if (value) {
        pendingSeek.current = value.position;
        setPlaybackIntent(value.playing);
        pendingPlay.current = visibleRef.current && value.playing;
        setBankId(value.bankId); setTrackId(value.trackId);
        setBankTrackIds(value.bankTrackIds);
        setModeState(value.mode); setSubtitleModeState(value.subtitleMode);
        setRateState(value.rate); setIntervalSecondsState(value.intervalSeconds);
        setShuffle(value.shuffle); savedFilterSignature.current = JSON.stringify(value.filter); restoreFilter(value.filter);
      } else {
        setPlaybackIntent(false);
      }
      snapshotReady.current = true;
    };
    void activateAndRestore().catch(() => {
      if (active) setCatalogError('续播记录暂时无法读取，原记录已保留，请重试');
    }).finally(() => { if (active) setRestored(true); });
    return () => { active = false; snapshotReady.current = false; };
  }, [auth.restoring, accountPending, accountOwner, resetPersistedSnapshotState, restoreFilter, restoreAttempt, setPlaybackIntent]);

  useEffect(() => audioSessionOrchestrator.register('radio', {
    deactivate: async () => {
      pendingPlay.current = false;
      setPlaybackIntent(false);
      if (interrupted.current) interrupted.current.resume = false;
      // Exclusive owner transfer must pause even when a new Play intent arrives meanwhile.
      await mutateRadioPlayer(() => true, () => TrackPlayer.pause());
      await saveSnapshot();
      audioLease.current = undefined;
    },
  }), [saveSnapshot, setPlaybackIntent]);

  useEffect(() => {
    if (!currentTrack?.series && queueFilter.active && (queueFilter.annotations.hydrated === false || queueFilter.annotations.loadErrorMessage)) return;
    if (!restored || !snapshotReady.current || !currentCatalog || !currentTrack || !sessionVisible) return;
    if (preparedTrackId.current === currentTrack.id || nativeTransitionTrackId.current === currentTrack.id || requestedTrackId.current === currentTrack.id) {
      nativeTransitionTrackId.current = undefined;
      requestedTrackId.current = undefined;
      return;
    }
    const restorePosition = preparedTrackId.current ? 0 : pendingSeek.current;
    void prepareTrack(currentCatalog, currentTrack, { autoPlay: pendingPlay.current, position: restorePosition });
  }, [accountOwner, currentCatalog, currentTrack, prepareTrack, restored, sessionVisible, queueFilter.active, queueFilter.annotations.hydrated, queueFilter.annotations.loadErrorMessage]);

  const playbackEvent = useRef<(event: RadioPlaybackEvent) => void>(() => undefined);
  playbackEvent.current = (event) => {
    if (event.type === Event.RemoteDuck) {
      if (event.paused) {
        interrupted.current ??= { request: generation.current, resume: pendingPlay.current };
        if (event.permanent) interrupted.current.resume = false;
        pendingPlay.current = false;
        void mutateRadioPlayer(() => !pendingPlay.current, () => TrackPlayer.pause()).catch(() => undefined);
        if (event.permanent) interrupted.current = undefined;
      } else {
        const interruption = interrupted.current;
        interrupted.current = undefined;
        if (interruption?.resume && interruption.request === generation.current) void play();
      }
      return;
    }
    if (event.type === Event.PlaybackError || event.type === Event.PlaybackQueueEnded) {
      reportRadioFailure(event, generation.current, event.type);
      if (recovery.current || !pendingPlay.current || !preparedTrackId.current || !activeNativeContentTrack.current) return;
      const request = generation.current;
      const valid = () => generation.current === request && pendingPlay.current;
      const task = (async () => {
        const active = await TrackPlayer.getActiveTrack();
        if (!valid()) return;
        const current = stateRef.current;
        const result = isNativeRadioContentTrack(active)
          ? findTrack(current.catalogs, active.radioBankId, active.radioTrackId)
          : findTrack(current.catalogs, current.bankId, current.trackId);
        if (!result.catalog || !result.track) return;
        let { catalog, track } = result;
        if (event.type === Event.PlaybackQueueEnded || isNativeRadioIntervalTrack(active)) {
          setSourceState({ loading: true });
          if (upcomingReady.current) await withRadioTimeout(upcomingReady.current);
          if (!valid()) return;
          const queued = queuedNextTrackId.current;
          const upcoming = (queued && catalog.tracks.find((item) => item.id === queued))
            || await chooseUpcoming(catalog, track, current.mode, current.shuffle);
          if (!valid()) return;
          if (!upcoming) { pendingPlay.current = false; setSourceState({ loading: false }); return; }
          track = upcoming;
          catalog = stateRef.current.catalogs.find((item) => item.bankId === track.bankId) ?? catalog;
        }
        const key = `${track.bankId}:${track.id}`;
        const attempts = recoveryAttempts.current.get(key) ?? 0;
        if (attempts >= 1) throw Object.assign(new Error('audio_playback_failed'), { code: event.code });
        recoveryAttempts.current.set(key, attempts + 1);
        if (!valid()) return;
        stateRef.current.trackId = track.id;
        stateRef.current.bankId = catalog.bankId;
        requestedTrackId.current = track.id;
        setTrackId(track.id);
        setBankId(catalog.bankId);
        const resumePosition = event.type === Event.PlaybackError && isNativeRadioContentTrack(active)
          ? (await TrackPlayer.getProgress()).position : 0;
        if (!valid()) return;
        await prepareTrack(catalog, track, { autoPlay: pendingPlay.current, forceRefresh: true, position: resumePosition });
      })().catch(async (error) => {
        if (request !== generation.current) return;
        pendingPlay.current = false;
        await releaseRadioLease();
        reportRadioFailure(error, generation.current, 'operation');
        setSourceState({ loading: false, error: radioErrorMessage(error) });
      });
      recovery.current = task;
      void task.finally(() => { if (recovery.current === task) recovery.current = undefined; });
      return;
    }
    const native = event.track;
    if (isNativeRadioIntervalTrack(native)) {
      if (native.radioGeneration !== generation.current || native.radioSourceTrackId !== stateRef.current.trackId) return;
      setWaitingForNext(true);
      setSourceState({ loading: false });
      return;
    }
    if (!isNativeRadioContentTrack(native) || native.radioGeneration !== generation.current) return;
    if (queueFilterActive.current && !stateRef.current.catalogs.some(catalog => catalog.bankId === native.radioBankId && catalog.tracks.some(track => track.id === native.radioTrackId))) {
      // A native transition can race removal of the old prepared tail.
      pause();
      const selected = findTrack(stateRef.current.catalogs, stateRef.current.bankId, stateRef.current.trackId).track;
      if (selected) chooseTrack(selected.id, false);
      else stopAndClear();
      return;
    }
    hasSelection.current = true; resumeCompleted.current = false;
    activeNativeContentTrack.current = native;
    if (queuedNextTrackId.current === native.radioTrackId) queuedNextTrackId.current = undefined;
    setWaitingForNext(false);
    const { catalog, track } = findTrack(stateRef.current.catalogs, native.radioBankId, native.radioTrackId);
    if (!catalog || !track) return;
    const changed = native.radioTrackId !== stateRef.current.trackId;
    preparedTrackId.current = track.id;
    setSourceState({ loading: false });
    if (changed) {
      for (const key of recoveryAttempts.current.keys()) if (key !== `${track.bankId}:${track.id}`) recoveryAttempts.current.delete(key);
      const nextShuffle = selectShuffleTrack(stateRef.current.shuffle, track.id);
      resumeCompleted.current = false; pendingSeek.current = 0;
      stateRef.current = { ...stateRef.current, bankId: catalog.bankId, trackId: track.id, bankTrackIds: { ...stateRef.current.bankTrackIds, [catalog.bankId]: track.id }, shuffle: nextShuffle, position: 0 };
      nativeTransitionTrackId.current = track.id;
      setBankId(catalog.bankId);
      setTrackId(track.id);
      setBankTrackIds((value) => ({ ...value, [catalog.bankId]: track.id }));
      setShuffle(nextShuffle);
    }
    if (track.series) {
      // A live catalog update during playback can replace the transcript cache
      // while an already prepared native audio item continues playing.
      if (!track.series.lines) void resolveSeriesTrack(track).catch(() => undefined);
      void appendUpcoming(catalog, track, false, native).catch(() => undefined);
      return;
    }
    void hydrateTrackTopic(track).then((hydrated) => {
      if (activeNativeContentTrack.current?.id !== native.id) return;
      return appendUpcoming(hydrated.catalog ?? catalog, hydrated.track ?? track, false, native);
    }).catch(() => undefined);
  };
  useEffect(() => {
    setRadioPlaybackHandler((event) => playbackEvent.current(event));
    return () => setRadioPlaybackHandler(undefined);
  }, []);

  const play = useCallback(async () => {
    if (interrupted.current) return;
    if (!snapshotReady.current) return;
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    if (!canPlayRadioTrack(track)) { memberRedirect.current(); return; }
    hasSelection.current = true;
    setBankId(catalog.bankId); setTrackId(track.id);
    visibleRef.current = true; setSessionVisible(true);
    setPlaybackIntent(true); pendingPlay.current = true;
    const request = generation.current;
    try {
      recoveryAttempts.current.delete(`${track.bankId}:${track.id}`);
      const nativeProgress = preparedTrackId.current === track.id ? await TrackPlayer.getProgress() : undefined;
      if (request !== generation.current || !pendingPlay.current) return;
      const resumePosition = waitingForNextRef.current || playbackStateRef.current === State.Ended ? 0 : nativeProgress?.position ?? current.position;
      await prepareTrack(catalog, track, { autoPlay: true, position: resumePosition });
    } catch (error) {
      if (request !== generation.current) return;
      pendingPlay.current = false;
      reportRadioFailure(error, generation.current, 'operation');
      setSourceState({ loading: false, error: radioErrorMessage(error) });
    }
  }, [prepareTrack, setPlaybackIntent]);

  const pause = useCallback(() => {
    setPlaybackIntent(false);
    pendingPlay.current = false;
    if (interrupted.current) interrupted.current.resume = false;
    setSourceState((value) => ({ ...value, loading: false }));
    const lease = audioLease.current;
    void mutateRadioPlayer(() => !pendingPlay.current, () => TrackPlayer.pause()).then(() => releaseRadioLease(lease)).catch(() => undefined);
    persistSnapshot();
  }, [persistSnapshot, releaseRadioLease, setPlaybackIntent]);

  const chooseTrack = useCallback((nextTrackId: string, autoPlay = true, offset = 0) => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, nextTrackId);
    if (!catalog || !track) return;
    if (autoPlay && !canPlayRadioTrack(track)) { memberRedirect.current(); return; }
    const start = Number.isFinite(offset) ? Math.max(0, offset) : 0;
    // An explicit selection starts a new intent, even when reselecting the same
    // question while its remembered seek position is still being prepared.
    generation.current += 1;
    hasSelection.current = true; resumeCompleted.current = false;
    setPlaybackIntent(autoPlay);
    pendingPlay.current = autoPlay && !interrupted.current;
    pendingSeek.current = start;
    recoveryAttempts.current.clear();
    stateRef.current.trackId = track.id;
    stateRef.current.position = start;
    setWaitingForNext(false);
    requestedTrackId.current = track.id;
    setTrackId(track.id);
    stateRef.current.bankTrackIds = { ...current.bankTrackIds, [catalog.bankId]: track.id };
    setBankTrackIds(stateRef.current.bankTrackIds);
    const nextShuffle = selectShuffleTrack(stateRef.current.shuffle, track.id);
    stateRef.current.shuffle = nextShuffle;
    setShuffle(nextShuffle);
    setSourceState({ loading: true });
    if (autoPlay) { visibleRef.current = true; setSessionVisible(true); }
    persistSnapshot();
    void prepareTrack(catalog, track, { autoPlay: pendingPlay.current, position: start });
  }, [persistSnapshot, prepareTrack, setPlaybackIntent, setWaitingForNext]);

  const next = useCallback(async (autoPlay = true) => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    const request = generation.current;
    try {
      // The prepared native successor is authoritative for a random forward step.
      const prepared = queuedNextTrackId.current && current.mode !== 'repeatOne'
        ? catalog.tracks.find((item) => item.id === queuedNextTrackId.current) : undefined;
      const upcoming = prepared ?? await chooseUpcoming(catalog, track, current.mode === 'repeatOne' ? 'order' : current.mode, current.shuffle);
      if (request !== generation.current || !upcoming) return;
      chooseTrack(upcoming.id, autoPlay);
    } catch (error) {
      if (request !== generation.current) return;
      reportRadioFailure(error, generation.current, 'operation');
      setSourceState({ loading: false, error: radioErrorMessage(error) });
    }
  }, [chooseTrack, chooseUpcoming]);

  const previous = useCallback(async () => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    const result = previousTrack(catalog.tracks, track.id, current.mode, current.shuffle);
    if (!result.trackId) return;
    stateRef.current.shuffle = result.shuffle;
    setShuffle(result.shuffle);
    chooseTrack(result.trackId, true);
  }, [chooseTrack]);

  const seek = useCallback(async (position: number) => {
    if (waitingForNextRef.current) return;
    const request = generation.current;
    const target = Math.max(0, Math.min(durationRef.current, position));
    await mutateRadioPlayer(() => request === generation.current, () => TrackPlayer.seekTo(target));
    if (request === generation.current) { stateRef.current.position = target; pendingSeek.current = target; await saveSnapshot(); }
  }, [saveSnapshot]);

  const stopAndClear = useCallback(() => {
    // Closing hides/stops transport; the last play/pause intent and position survive.
    pendingSeek.current = stateRef.current.position;
    const saved = saveSnapshot();
    closingSnapshot.current = saved;
    void saved.finally(() => { if (closingSnapshot.current === saved) closingSnapshot.current = undefined; }).catch(() => undefined);
    visibleRef.current = false;
    // Invalidate pending audio immediately; save owns a frozen state and samples before reset.
    generation.current += 1;
    queueRevision.current += 1;
    requestedTrackId.current = undefined;
    pendingPlay.current = false;
    preparedTrackId.current = undefined;
    queuedNextTrackId.current = undefined;
    activeNativeContentTrack.current = undefined;
    setWaitingForNext(false);
    const lease = audioLease.current;
    const request = generation.current;
    // Reserve the transport queue now so an owner transfer cannot overtake the
    // pending snapshot and later be deactivated by this radio reset.
    void mutateRadioPlayer(() => request === generation.current, async () => {
      await TrackPlayer.pause();
      await saved;
      if (request === generation.current) await TrackPlayer.reset();
    }).then(() => releaseRadioLease(lease)).catch(() => {
      setSourceState({ loading: false, error: '音频停止失败，请稍后重试' });
    });
    setSourceState({ loading: false });
    setSessionVisible(false);
  }, [releaseRadioLease, saveSnapshot, setWaitingForNext]);

  useEffect(() => {
    if (!restored || catalogLoading || catalogError || !preparedTrackId.current || currentTrack) return;
    if (queueFilter.active && (queueFilter.annotations.hydrated === false || queueFilter.annotations.loadErrorMessage)) return;
    const visible = visibleRef.current;
    stopAndClear(); visibleRef.current = visible; setSessionVisible(visible);
  }, [restored, catalogLoading, catalogError, currentTrack, queueFilter.active, queueFilter.annotations.hydrated, queueFilter.annotations.loadErrorMessage, stopAndClear]);

  const previousSelection = useRef(selection);
  useEffect(() => {
    if (previousSelection.current === selection) return;
    previousSelection.current = selection;
    const wasVisible = visibleRef.current;
    stopAndClear();
    if (wasVisible) { pendingPlay.current = playbackIntent.current; visibleRef.current = true; setSessionVisible(true); }
  }, [selection, stopAndClear]);

  useEffect(() => {
    if (restored) persistSnapshot();
  }, [restored, bankId, trackId, mode, subtitleMode, rate, intervalSeconds, queueFilter.filter, shuffle, persistSnapshot]);

  useEffect(() => {
    setRadioRemoteHandlers({ next: () => next(true), pause, play, previous, seek, stop: stopAndClear });
    return () => setRadioRemoteHandlers(undefined);
  }, [next, pause, play, previous, seek, stopAndClear]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') persistSnapshot(); });
    return () => { subscription.remove(); };
  }, [persistSnapshot]);

  const shouldPeriodicSave = sessionVisible && (playing || waitingForNext || playbackIntentActive || saveRetryPending);
  useEffect(() => {
    if (!shouldPeriodicSave) return;
    const interval = setInterval(() => { persistSnapshot(); }, 2_000);
    return () => { clearInterval(interval); };
  }, [persistSnapshot, shouldPeriodicSave]);

  const replacePreparedUpcoming = useCallback(async (
    catalog: RadioCatalog,
    track: RadioTrack,
    _nextMode: RadioPlaybackMode,
    _nextInterval: number,
  ) => {
    const request = generation.current;
    const revision = ++queueRevision.current;
    const valid = () => request === generation.current && revision === queueRevision.current;
    await mutateRadioPlayer(valid, async () => {
      await TrackPlayer.removeUpcomingTracks();
      queuedNextTrackId.current = undefined;
    });
    if (!valid()) return;
    await appendUpcoming(catalog, track, false, activeNativeContentTrack.current);
  }, [appendUpcoming]);

  const previousFilterSignature = useRef(queueFilter.signature);
  const savedFilterSignature = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const currentFilterSignature = JSON.stringify(queueFilter.filter);
    if (savedFilterSignature.current === undefined) savedFilterSignature.current = currentFilterSignature;
    if (!restored || !snapshotReady.current || (queueFilter.active && (queueFilter.annotations.hydrated === false || queueFilter.annotations.loadErrorMessage))) { previousFilterSignature.current = queueFilter.signature; return; }
    const filterChanged = savedFilterSignature.current !== currentFilterSignature;
    savedFilterSignature.current = currentFilterSignature;
    if (previousFilterSignature.current === queueFilter.signature && !filterChanged) return;
    previousFilterSignature.current = queueFilter.signature;
    const current = stateRef.current;
    if (isRadioSeries(current.bankId)) return;
    const catalog = current.catalogs.find(item => item.bankId === current.bankId);
    const retained = catalog?.tracks.find(item => item.id === trackId);
    // Directory expansion or temporary absence is not a user selection.
    if (!filterChanged && !retained) {
      if (preparedTrackId.current && !catalogLoading && !catalogError) {
        const visible = visibleRef.current; stopAndClear(); visibleRef.current = visible; setSessionVisible(visible);
      }
      return;
    }
    if (!filterChanged && !preparedTrackId.current) return;
    const first = retained ?? catalog?.tracks[0];
    if (filterChanged) {
      const nextShuffle = { history: first ? [first.id] : [], cursor: first ? 0 : -1 };
      current.shuffle = nextShuffle; setShuffle(nextShuffle);
    }
    // Invalidate already-buffered successors before another native transition.
    queueRevision.current += 1;
    queuedNextTrackId.current = undefined;
    if (!retained) {
      pause();
      if (first) chooseTrack(first.id, false);
      else { const visible = visibleRef.current; stopAndClear(); visibleRef.current = visible; setSessionVisible(visible); }
    } else if (preparedTrackId.current === retained.id && catalog) {
      void replacePreparedUpcoming(catalog, retained, current.mode, current.intervalSeconds).catch((error) => {
        pause();
        setSourceState({ loading: false, error: radioErrorMessage(error) });
      });
    }
  }, [restored, catalogLoading, catalogError, queueFilter.signature, queueFilter.filter, queueFilter.active, queueFilter.annotations.hydrated, queueFilter.annotations.loadErrorMessage, trackId, chooseTrack, pause, replacePreparedUpcoming, stopAndClear]);

  const setMode = useCallback((nextMode: RadioPlaybackMode) => {
    if (!rememberSelection()) return;
    stateRef.current.mode = nextMode;
    persistSnapshot();
    setModeState(nextMode);
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    void replacePreparedUpcoming(catalog, track, nextMode, current.intervalSeconds).catch(() => undefined);
  }, [persistSnapshot, rememberSelection, replacePreparedUpcoming]);

  const setRate = useCallback((nextRate: number) => {
    if (!rememberSelection()) return;
    stateRef.current.rate = nextRate;
    persistSnapshot();
    setRadioContentPlaybackRate(nextRate);
    setRateState(nextRate);
    if (!waitingForNextRef.current) {
      const request = generation.current;
      void mutateRadioPlayer(() => request === generation.current && stateRef.current.rate === nextRate, () => TrackPlayer.setRate(nextRate)).catch(() => undefined);
    }
  }, [persistSnapshot, rememberSelection]);

  const setIntervalSeconds = useCallback((nextValue: number) => {
    if (!rememberSelection()) return;
    const nextInterval = clampRadioInterval(nextValue);
    if (nextInterval === stateRef.current.intervalSeconds) return;
    stateRef.current.intervalSeconds = nextInterval;
    setIntervalSecondsState(nextInterval);
    queueRevision.current += 1;
    const request = generation.current;
    const valid = () => request === generation.current && stateRef.current.intervalSeconds === nextInterval;
    void (async () => {
      const current = stateRef.current;
      const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
      if (!catalog || !track) return;
      const active = await TrackPlayer.getActiveTrack();
      if (!valid()) return;
      if (isNativeRadioIntervalTrack(active) && nextInterval === 0) {
        const queued = queuedNextTrackId.current;
        const upcoming = current.mode === 'repeatOne' ? track
          : (queued && catalog.tracks.find((item) => item.id === queued))
            || await chooseUpcoming(catalog, track, current.mode, current.shuffle);
        const stillActive = await TrackPlayer.getActiveTrack();
        if (!valid() || !upcoming || stillActive?.id !== active.id) return;
        // Select content, never set native repeat on the active silence or skip an already-started successor.
        chooseTrack(upcoming.id, pendingPlay.current);
        await saveSnapshot();
        return;
      }
      if (isNativeRadioIntervalTrack(active) && nextInterval > 0 && activeNativeContentTrack.current) {
        await ensureRadioIntervalSilenceAsset(nextInterval);
        await mutateRadioPlayer(valid, async () => {
          const stillActive = await TrackPlayer.getActiveTrack();
          if (stillActive?.id !== active.id) return;
          await TrackPlayer.removeUpcomingTracks();
          await TrackPlayer.add(createNativeRadioIntervalTrack(activeNativeContentTrack.current!, nextInterval, ++nativeTrackInstance.current));
          await TrackPlayer.skipToNext(0);
        });
      }
      if (!valid()) return;
      const latest = stateRef.current;
      const selected = findTrack(latest.catalogs, latest.bankId, latest.trackId);
      if (selected.catalog && selected.track) await replacePreparedUpcoming(selected.catalog, selected.track, latest.mode, nextInterval);
      await saveSnapshot();
    })().catch((error) => {
      if (!valid()) return;
      reportRadioFailure(error, generation.current, 'operation');
      setSourceState({ loading: false, error: radioErrorMessage(error) });
    });
  }, [rememberSelection, chooseTrack, chooseUpcoming, replacePreparedUpcoming, saveSnapshot]);

  const activateSession = useCallback(() => {
    if (!visibleRef.current) pendingPlay.current = playbackIntent.current;
    visibleRef.current = true;
    setSessionVisible(true);
  }, []);

  useEffect(() => { if (activationRequested) activateSession(); }, [activationRequested, activateSession]);

  const setQueueFilter = useCallback((filter: RadioQueueFilter) => {
    if (rememberSelection()) restoreFilter(filter);
  }, [rememberSelection, restoreFilter]);

  const retryCatalog = useCallback(() => {
    if (isRadioSeries(stateRef.current.bankId)) { void refreshDiscovery(); return; }
    if (!snapshotReady.current) setRestoreAttempt(value => value + 1);
    setCatalogRetry(value => value + 1);
  }, []);

  const toggle = useCallback(async () => {
    if (playingRef.current) pause();
    else await play();
  }, [pause, play]);

  const selectBank = useCallback((nextBankId: RadioBankId) => {
    const current = stateRef.current;
    const catalog = current.catalogs.find((item) => item.bankId === nextBankId);
    const resume = bookmarks.current[nextBankId];
    const savedId = current.bankTrackIds[nextBankId] ?? resume?.trackId;
    const nextId = savedId && catalog?.tracks.some((track) => track.id === savedId)
      ? savedId
      : catalog?.tracks[0]?.id;
    if (!catalog || !snapshotReady.current || (current.bankId === nextBankId && current.trackId)) return;
    if (current.trackId) {
      const point = { trackId: current.trackId, position: current.position };
      if (findTrack(current.catalogs, current.bankId, current.trackId).track) bookmarks.current[current.bankId] = point;
      else unavailable.current[current.bankId] = point;
    }
    const position = resume && resume.trackId === nextId && (isRadioSeries(nextBankId) || isRadioSeries(current.bankId))
      ? resume.position : 0;
    hasSelection.current = true; resumeCompleted.current = false;
    if (!nextId || (savedId && !queueFilterActive.current && !catalog.tracks.some(track => track.id === savedId))) {
      // Keep the remembered member question until the selected bank expands.
      setPlaybackIntent(false); stopAndClear();
      visibleRef.current = true; setSessionVisible(true);
      stateRef.current.bankId = nextBankId;
      stateRef.current.trackId = savedId ?? '';
      setBankId(nextBankId);
      setTrackId(savedId ?? '');
      return;
    }
    stateRef.current.bankId = nextBankId;
    stateRef.current.shuffle = { history: [nextId], cursor: 0 };
    setBankId(nextBankId);
    chooseTrack(nextId, false, position);
  }, [chooseTrack, setPlaybackIntent, stopAndClear]);

  const setSubtitleMode = useCallback((nextValue: RadioSubtitleMode) => {
    if (!rememberSelection()) return;
    stateRef.current.subtitleMode = nextValue;
    setSubtitleModeState(nextValue);
    persistSnapshot();
  }, [persistSnapshot, rememberSelection]);

  const retry = useCallback(() => {
    recoveryAttempts.current.clear();
    const { currentCatalog: catalog, currentTrack: track } = currentSelectionRef.current;
    if (track?.series && snapshotReady.current && !interrupted.current) setPlaybackIntent(true);
    if (catalog && track) void prepareTrack(catalog, track, { autoPlay: true, forceRefresh: true, position: stateRef.current.position });
  }, [prepareTrack, setPlaybackIntent]);

  const seriesSelected = isRadioSeries(effectiveBankId);
  const directoryLoading = seriesSelected ? seriesLoading && !currentCatalog : catalogLoading;
  const selectionReady = restored && snapshotReady.current && (seriesSelected ? !!currentCatalog : (!queueFilter.active || (queueFilter.annotations.hydrated && !queueFilter.annotations.loadErrorMessage)));
  const recoveryTrack = selectionReady && !directoryLoading && !currentTrack && currentCatalog?.complete !== false
    ? currentCatalog?.tracks.find(track => canPlayRadioTrack(track)) : undefined;
  const recoverSelection = useMemo(() => recoveryTrack ? () => {
    const current = stateRef.current;
    if (current.bankId !== recoveryTrack.bankId || findTrack(current.catalogs, current.bankId, current.trackId).track) return;
    unavailable.current[current.bankId] = { trackId: current.trackId, position: current.position };
    chooseTrack(recoveryTrack.id, false);
  } : undefined, [recoveryTrack, chooseTrack]);
  const resolvedCatalogError = seriesSelected
    ? (restored && !directoryLoading && !currentTrack ? '上次内容暂不可用，续播记录已保留。' : undefined)
    : catalogError ?? (restored && !catalogLoading && !currentTrack && trackId ? (offline ? '当前离线内容未包含续播题目，记录已保留' : !memberAccess ? '续播题目暂不可用，请确认会员权限；记录已保留' : '当前目录中找不到续播题目，请重试或选择其他题目；记录已保留') : undefined);
  const value = useMemo<RadioPlayerContextValue>(() => ({
    catalogs: sourceCatalogs,
    resolveSeriesTrack: previewSeriesTrack, recoverSelection,
    selectionReady,
    queueFilter: queueFilter.filter,
    setQueueFilter,
    currentCatalog,
    currentTrack,
    currentIndex,
    mode,
    subtitleMode,
    rate,
    intervalSeconds,
    intervalRemaining,
    waitingForNext,
    speedOptions,
    playing,
    loading: sourceState.loading,
    catalogLoading: directoryLoading,
    offline,
    catalogError: resolvedCatalogError,
    retryCatalog,
    buffering,
    error: sourceState.error,
    position,
    duration,
    sessionVisible,
    activateSession,
    play,
    pause,
    toggle,
    seek,
    next,
    previous,
    selectBank,
    selectTrack: chooseTrack,
    setMode,
    setSubtitleMode,
    setRate,
    setIntervalSeconds,
    retry,
    stopAndClear,
  }), [selectionReady, previewSeriesTrack, recoverSelection, directoryLoading, offline, sourceCatalogs, queueFilter.filter, setQueueFilter, activateSession, buffering, resolvedCatalogError, retryCatalog, chooseTrack, currentCatalog, currentIndex, currentTrack, duration, intervalRemaining, intervalSeconds, mode, next, pause, play, playing, position, previous, rate, retry, seek, selectBank, sessionVisible, setIntervalSeconds, setMode, setRate, setSubtitleMode, sourceState.error, sourceState.loading, stopAndClear, subtitleMode, toggle, waitingForNext]);

  useLayoutEffect(() => { onValue(value); }, [onValue, value]);
  return null;
}

export function useRadioPlayer() {
  const value = useContext(RadioContext);
  if (!value) throw new Error('useRadioPlayer must be used inside RadioPlayerProvider');
  return value;
}

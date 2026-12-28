import { playbackSpeeds as speedOptions } from '@/platform/audio/playback-speeds';
import { Asset } from 'expo-asset';
import { APP_BRAND_LOGO_SOURCE } from '@/components/brand/AppBrandLogo';
import { useRadioQueueFilter } from './use-radio-queue-filter';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { canPlayRadioTrack, hasRadioMembership, visibleRadioCatalogs } from './access';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import { hydrateRadioCatalogTopic, mergeRadioCatalogProgress } from './catalog-hydration.native';
import { normalizeStudyScope } from '@icao/contracts';
import { useProfile } from '@/features/account/profile-store.native';
import { useBrowserAudioPlayer } from '@/platform/audio/browser-audio-player';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { resolveQuestionBankAsset, resolveRemoteQuestionBankAsset } from '@/features/question-bank/platform/resource-service';
import { useAuth } from '@/features/auth/AuthProvider';
import { audioSessionOrchestrator, type AudioLease } from '@/platform/audio';
import { activateRadioPlayerSession, clearRadioPlayerAccountData, readRadioPlayerSnapshot, registerRadioPlayerRuntimeReset, saveRadioPlayerSnapshot } from './radio-player-storage';
import { parseRadioSnapshot, type RadioSnapshot, type RadioBookmarks } from './radio-snapshot';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { commerceContentAccessSnapshot, getCommerceEntitlementSnapshot, subscribeCommerceEntitlementChanges } from '@/features/native-commercial-testflight/commerce-entitlement-events';

import { deriveRadioCatalogs, getEmbeddedRadioCatalogs, loadRadioCatalogs } from './catalog.browser';
import { nextManualTrack, nextTrack, previousTrack, selectShuffleTrack, type ShuffleState } from './queue';
import type { RadioQueueFilter } from './queue-filter';
import { clampRadioInterval } from './radio-interval';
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

export function RadioPlayerProvider({ children }: PropsWithChildren) {
  const auth = useAuth();
  const router = useAppRouter();
  const memberRedirect = useRef(() => undefined as void);
  memberRedirect.current = () => router.push('/account/membership?next=%2Fcontent%2Fradio');
  const entitlementRevision = useSyncExternalStore(subscribeCommerceEntitlementChanges, commerceContentAccessSnapshot, commerceContentAccessSnapshot);
  const catalogDatasets = useRef<QuestionBankDataset[]>([]);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string>();
  const profile = useProfile();
  const selection = useMemo(() => ({ scope: normalizeStudyScope(profile.studyScope), target: profile.target }), [profile.studyScope, profile.target]);
  const embeddedCatalogs = useMemo(() => getEmbeddedRadioCatalogs(selection), [selection]);
  const formalWeb = isEdgeOneProductionWeb();
  const signedIn = Boolean(auth.session);
  const accountOwner = auth.session ? auth.account?.accountId : undefined;
  const accountPending = Boolean(auth.session && !accountOwner);
  const activeAccount = useRef<string | undefined>(undefined);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const entitlement = getCommerceEntitlementSnapshot();
  const contentOwner = formalWeb
    ? `${auth.session?.user.id ?? 'signed-out'}:${auth.account?.accountId ?? 'none'}:${entitlement?.generation ?? 0}:${entitlement?.snapshot?.membership.active === true}:${selection.scope}:${selection.target}`
    : 'legacy';
  const contentOwnerRef = useRef(contentOwner); contentOwnerRef.current = contentOwner;
  const [loadedCatalogs, setLoadedCatalogs] = useState({ owner: contentOwner, catalogs: embeddedCatalogs, published: false });
  // Embedded titles can paint immediately, but their old audio paths may be
  // retired or have different access rules. Wait for the first scoped directory,
  // not the completion of background hydration across every bank.
  const directoryReady = !formalWeb || (loadedCatalogs.owner === contentOwner && loadedCatalogs.published);
  // Fail closed during render; an effect alone would expose the old owner's
  // protected transcript for one frame while a new account is loading/offline.
  const memberAccess = hasRadioMembership();
  const bankCatalogs = useMemo(() => visibleRadioCatalogs(loadedCatalogs.owner === contentOwner ? loadedCatalogs.catalogs : embeddedCatalogs, memberAccess), [loadedCatalogs, contentOwner, embeddedCatalogs, memberAccess]);
  const queueFilter = useRadioQueueFilter(bankCatalogs, accountOwner ?? 'guest');
  const restoreFilter = queueFilter.setFilter;
  const defaultCatalogs = useRef(embeddedCatalogs); defaultCatalogs.current = embeddedCatalogs;
  const [bankId, setBankId] = useState<RadioBankId>(embeddedCatalogs[0]?.bankId ?? 'listening');
  const [trackId, setTrackId] = useState(embeddedCatalogs[0]?.tracks[0]?.id ?? '');
  const [bankTrackIds, setBankTrackIds] = useState<Partial<Record<RadioBankId, string>>>({});
  const [mode, setModeState] = useState<RadioPlaybackMode>('order');
  const [subtitleMode, setSubtitleModeState] = useState<RadioSubtitleMode>('off');
  const [rate, setRateState] = useState(1);
  const [intervalSeconds, setIntervalSecondsState] = useState(0);
  const [intervalRemaining, setIntervalRemaining] = useState(0);
  const [waitingForNext, setWaitingForNext] = useState(false);
  const [sessionVisible, setSessionVisible] = useState(false);
  const { catalogs: series, loading: seriesLoading, resolveSeriesTrack, previewSeriesTrack } = useRadioSeries(
    sessionVisible, auth.canAccessApp ? accountOwner : undefined, false, trackId,
  );
  const sourceCatalogs = useMemo(() => series.length ? bankCatalogs.concat(series) : bankCatalogs, [bankCatalogs, series]);
  const catalogs = useMemo(() => series.length ? queueFilter.catalogs.concat(series) : queueFilter.catalogs, [queueFilter.catalogs, series]);
  const [playbackIntentActive, setPlaybackIntentActive] = useState(false);
  const [saveRetryPending, setSaveRetryPending] = useState(false);
  const [sourceState, setSourceState] = useState<{ loading: boolean; error?: string }>({ loading: false });
  const [restored, setRestored] = useState(false);
  const [shuffle, setShuffle] = useState<ShuffleState>({ history: trackId ? [trackId] : [], cursor: trackId ? 0 : -1 });
  const player = useBrowserAudioPlayer();
  const status = player.currentStatus;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const generation = useRef(0);
  const preparedTrackId = useRef<string | undefined>(undefined);
  const loadingTrackId = useRef<string | undefined>(undefined);
  const installedTrackId = useRef<string | undefined>(undefined);
  const pendingPlay = useRef(false);
  const playbackIntent = useRef(false);
  const snapshotReady = useRef(false);
  const hasSelection = useRef(false);
  const resumeCompleted = useRef(false);
  const visibleRef = useRef(false);
  const snapshotOwner = useRef(accountOwner); snapshotOwner.current = accountOwner;
  const savedFilter = useRef(queueFilter.filter); savedFilter.current = queueFilter.filter;
  const queueFilterActive = useRef(false); queueFilterActive.current = queueFilter.active;
  const snapshotWriteSequence = useRef(0);
  const snapshotSessionEpoch = useRef(0);
  const persistedSnapshot = useRef<{ epoch: number; sequence: number; payload: string } | undefined>(undefined);
  const inFlightSnapshot = useRef<{ epoch: number; payload: string; promise: Promise<void> } | undefined>(undefined);
  const bookmarks = useRef<RadioBookmarks>({});
  const unavailable = useRef<RadioBookmarks>({});
  const pendingSeek = useRef(0);
  const handledFinish = useRef(false);
  const audioLease = useRef<AudioLease | undefined>(undefined);
  const intervalTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const stateRef = useRef({ bankId, trackId, bankTrackIds, catalogs, intervalSeconds, mode, subtitleMode, rate, shuffle, position: 0 });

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
  const sourceMatches = Boolean(currentTrack && installedTrackId.current === currentTrack.id);
  const duration = (sourceMatches ? status.duration : 0) || currentTrack?.durationSeconds || 0;
  const position = sourceMatches && preparedTrackId.current === currentTrack?.id ? status.currentTime || 0 : pendingSeek.current;
  const playing = sourceMatches && status.playing;
  const buffering = sourceMatches && (status.isBuffering || status.timeControlStatus === 'waiting');
  const statusRef = useRef(status); statusRef.current = status;
  const currentTrackRef = useRef(currentTrack); currentTrackRef.current = currentTrack;
  const durationRef = useRef(duration); durationRef.current = duration;
  const playingRef = useRef(playing); playingRef.current = playing;
  const waitingForNextRef = useRef(waitingForNext); waitingForNextRef.current = waitingForNext;
  stateRef.current = { bankId: currentCatalog?.bankId ?? bankId, trackId: currentTrack?.id ?? trackId, bankTrackIds, catalogs, intervalSeconds, mode, subtitleMode, rate, shuffle, position };

  const releaseLease = useCallback(async (lease = audioLease.current) => {
    if (lease) await audioSessionOrchestrator.release(lease).catch(() => undefined);
    if (audioLease.current?.token === lease?.token) audioLease.current = undefined;
  }, []);

  const clearIntervalTimer = useCallback(() => {
    if (intervalTimer.current) clearInterval(intervalTimer.current);
    intervalTimer.current = undefined;
    waitingForNextRef.current = false;
    setWaitingForNext(false);
    setIntervalRemaining(0);
  }, []);

  const rememberSelection = useCallback(() => {
    if (!snapshotReady.current) return false;
    if (!hasSelection.current) {
      hasSelection.current = true;
      setBankId(stateRef.current.bankId); setTrackId(stateRef.current.trackId);
    }
    return true;
  }, []);

  const saveSnapshot = useCallback(() => {
    const sessionEpoch = snapshotSessionEpoch.current;
    const writeSequence = ++snapshotWriteSequence.current;
    const current = stateRef.current;
    const userId = snapshotOwner.current;
    if (!snapshotReady.current || !hasSelection.current || !userId) return Promise.resolve();
    const selectedTrack = findTrack(current.catalogs, current.bankId, current.trackId).track;
    // An unresolved directory is not a decision to replace the saved identity.
    if (!selectedTrack && !queueFilterActive.current) return Promise.resolve();
    const payload = JSON.stringify({
      schemaVersion: 3,
      userId,
      playing: playbackIntent.current, completed: resumeCompleted.current, filter: savedFilter.current, shuffle: current.shuffle,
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
      return Promise.resolve();
    }
    if (inFlightSnapshot.current?.epoch === sessionEpoch && inFlightSnapshot.current.payload === payload) {
      return inFlightSnapshot.current.promise;
    }
    const write = saveRadioPlayerSnapshot(payload).then(() => {
      if (
        sessionEpoch === snapshotSessionEpoch.current
        && (!persistedSnapshot.current || persistedSnapshot.current.epoch !== sessionEpoch || writeSequence >= persistedSnapshot.current.sequence)
      ) {
        persistedSnapshot.current = { epoch: sessionEpoch, sequence: writeSequence, payload };
        if (writeSequence === snapshotWriteSequence.current && mountedRef.current) setSaveRetryPending(false);
      }
    }, (error) => {
      if (sessionEpoch === snapshotSessionEpoch.current && mountedRef.current) setSaveRetryPending(true);
      throw error;
    }).finally(() => {
      if (inFlightSnapshot.current?.promise === write) inFlightSnapshot.current = undefined;
    });
    inFlightSnapshot.current = { epoch: sessionEpoch, payload, promise: write };
    return write;
  }, []);

  const persistSnapshot = useCallback(() => {
    void saveSnapshot().catch(() => undefined);
  }, [saveSnapshot]);

  const resolveTrack = useCallback(async (track: RadioTrack, forceRefresh = false) => {
    const remote = await resolveRemoteQuestionBankAsset(track.audioPath, { forceRefresh }).catch(() => undefined);
    const uri = remote ?? resolveQuestionBankAsset(track.audioPath);
    if (!uri) throw new Error('resource_unavailable');
    return uri;
  }, []);

  const prepareTrack = useCallback(async (track: RadioTrack, { autoPlay, forceRefresh = false, position: nextPosition = 0 }: { autoPlay: boolean; forceRefresh?: boolean; position?: number }) => {
    if (!track.series && !directoryReady) {
      pendingPlay.current = autoPlay;
      pendingSeek.current = Math.max(0, nextPosition);
      return;
    }
    if (resumeCompleted.current && track.id === stateRef.current.trackId) {
      const current = stateRef.current;
      const catalog = current.catalogs.find(item => item.bankId === track.bankId);
      const result = nextTrack(catalog?.tracks ?? [], track.id, current.mode, current.shuffle);
      const next = catalog?.tracks.find(item => item.id === result.trackId);
      if (next) {
        track = next; nextPosition = 0;
        current.trackId = next.id; current.position = 0; current.shuffle = result.shuffle;
        setTrackId(next.id); setShuffle(result.shuffle);
      }
      resumeCompleted.current = false;
    }
    if (!canPlayRadioTrack(track)) {
      pendingPlay.current = false; player.pause();
      setSourceState({ loading: false, error: '该音频需要会员，点击播放开通。' });
      return;
    }
    const request = generation.current + 1;
    const owner = contentOwnerRef.current;
    generation.current = request;
    pendingPlay.current = autoPlay;
    pendingSeek.current = Math.max(0, nextPosition);
    preparedTrackId.current = undefined;
    loadingTrackId.current = track.id;
    installedTrackId.current = undefined;
    handledFinish.current = false;
    clearIntervalTimer();
    setSourceState({ loading: true });
    try {
      player.pause();
      await releaseLease();
      if (request !== generation.current || owner !== contentOwnerRef.current) return;
      if (track.series) {
        track = await resolveSeriesTrack(track, forceRefresh);
      } else if (track.contentLoaded === false && !isRadioSeries(track.bankId)) {
        const hydrated = await hydrateRadioCatalogTopic(catalogDatasets.current, track.bankId, track.categoryId, track.topicId);
        if (request !== generation.current || owner !== contentOwnerRef.current) return;
        catalogDatasets.current = mergeRadioCatalogProgress(hydrated, catalogDatasets.current);
        const nextCatalogs = deriveRadioCatalogs(catalogDatasets.current, selection);
        const ready = nextCatalogs.find(bank => bank.bankId === track.bankId)?.tracks.find(item => item.id === track.id);
        if (!ready?.audioPath) throw new Error('radio_topic_unavailable');
        track = ready;
        setLoadedCatalogs({ owner, catalogs: nextCatalogs, published: true });
      }
      const uri = track.series ? track.audioPath : await resolveTrack(track, forceRefresh);
      if (request !== generation.current || owner !== contentOwnerRef.current) return;
      player.replace(uri);
      installedTrackId.current = track.id;
      setSourceState({ loading: true });
    } catch {
      if (request !== generation.current || owner !== contentOwnerRef.current) return;
      loadingTrackId.current = undefined;
      pendingPlay.current = false;
      setSourceState({ loading: false, error: '音频加载失败，请重试或切换下一首' });
    }
  }, [clearIntervalTimer, directoryReady, player, releaseLease, resolveTrack, resolveSeriesTrack, selection]);

  const startPreparedPlayback = useCallback(async () => {
    const track = currentTrackRef.current;
    const currentStatus = statusRef.current;
    if (!track || !canPlayRadioTrack(track) || preparedTrackId.current !== track.id || !currentStatus.isLoaded) return;
    let lease: AudioLease | undefined;
    const request = generation.current;
    const owner = contentOwnerRef.current;
    try {
      lease = await audioSessionOrchestrator.acquire('radio', 'web-radio-play');
      if (request !== generation.current || owner !== contentOwnerRef.current || !pendingPlay.current) { await releaseLease(lease); return; }
      audioLease.current = lease;
      if (currentStatus.didJustFinish || currentStatus.currentTime >= Math.max(0, currentStatus.duration - 0.1)) await player.seekTo(0);
      if (request !== generation.current || owner !== contentOwnerRef.current || !pendingPlay.current) { await releaseLease(lease); return; }
      player.setPlaybackRate(stateRef.current.rate);
      await player.play();
      if (request !== generation.current || owner !== contentOwnerRef.current || !pendingPlay.current) { await releaseLease(lease); return; }
      try {
        player.setLockScreenMetadata({
          title: track.title,
          artist: '听你五个',
          album: track.bankTitle,
          artwork: [{ src: Asset.fromModule(APP_BRAND_LOGO_SOURCE).uri, type: 'image/png' }],
        });
      } catch { /* Artwork resolution is optional; keep audio playing. */ }
      visibleRef.current = true; setSessionVisible(true);
      setSourceState({ loading: false });
      if (playbackIntent.current) persistSnapshot();
    } catch (error) {
      if (lease) await releaseLease(lease);
      if (request !== generation.current || owner !== contentOwnerRef.current) return;
      pendingPlay.current = false;
      const blocked = error instanceof Error && error.name === 'NotAllowedError';
      setSourceState({ loading: false, error: blocked ? '点击播放继续收听' : '音频播放失败，请重试或切换下一首' });
    }
  }, [persistSnapshot, player, releaseLease]);

  const chooseTrack = useCallback((nextTrackId: string, autoPlay = true, offset = 0) => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, nextTrackId);
    if (!catalog || !track) return;
    if (autoPlay && !canPlayRadioTrack(track)) { memberRedirect.current(); return; }
    const start = Number.isFinite(offset) ? Math.max(0, offset) : 0;
    hasSelection.current = true; resumeCompleted.current = false;
    setPlaybackIntent(autoPlay); pendingSeek.current = start;
    stateRef.current.trackId = track.id; stateRef.current.position = start;
    setTrackId(track.id);
    setBankTrackIds((value) => ({ ...value, [catalog.bankId]: track.id }));
    setShuffle((value) => selectShuffleTrack(value, track.id));
    if (autoPlay) { visibleRef.current = true; setSessionVisible(true); }
    void prepareTrack(track, { autoPlay, position: start });
  }, [prepareTrack, setPlaybackIntent]);

  const next = useCallback(async (autoPlay = true) => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    const result = nextManualTrack(catalog.tracks, track.id, current.mode, current.shuffle);
    if (!result.trackId) return;
    setShuffle(result.shuffle);
    chooseTrack(result.trackId, autoPlay);
  }, [chooseTrack]);

  const previous = useCallback(async () => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    const result = previousTrack(catalog.tracks, track.id, current.mode, current.shuffle);
    if (!result.trackId) return;
    setShuffle(result.shuffle);
    chooseTrack(result.trackId, true);
  }, [chooseTrack]);

  const advanceAutomatically = useCallback(() => {
    const current = stateRef.current;
    const { catalog, track } = findTrack(current.catalogs, current.bankId, current.trackId);
    if (!catalog || !track) return;
    const result = nextTrack(catalog.tracks, track.id, current.mode, current.shuffle);
    if (!result.trackId) return;
    setShuffle(result.shuffle);
    chooseTrack(result.trackId, true);
  }, [chooseTrack]);

  useLayoutEffect(() => {
    if (!formalWeb) return;
    generation.current += 1;
    pendingPlay.current = signedIn && activeAccount.current === accountOwner && visibleRef.current && playbackIntent.current;
    pendingSeek.current = stateRef.current.position;
    preparedTrackId.current = undefined; loadingTrackId.current = undefined; installedTrackId.current = undefined;
    clearIntervalTimer(); player.pause(); player.replace(null);
    void releaseLease();
    catalogDatasets.current = [];
    setLoadedCatalogs({ owner: contentOwner, catalogs: embeddedCatalogs, published: false });
    setCatalogError(undefined); setCatalogLoading(false); setSourceState({ loading: false });
    if (!signedIn) { visibleRef.current = false; setSessionVisible(false); }

  }, [accountOwner, clearIntervalTimer, contentOwner, embeddedCatalogs, formalWeb, player, releaseLease, signedIn]);

  useEffect(() => {
    if (auth.restoring || accountPending || !sessionVisible) return;
    let active = true;
    setCatalogError(undefined);
    setCatalogLoading(true);
    const publish = (nextCatalogs: RadioCatalog[]) => {
      if (catalogDatasets.current.length) nextCatalogs = deriveRadioCatalogs(catalogDatasets.current, selection);
      if (active && contentOwnerRef.current === contentOwner) setLoadedCatalogs({ owner: contentOwner, catalogs: nextCatalogs, published: true });
    };
    void loadRadioCatalogs(selection, stateRef.current.bankId, () => active && contentOwnerRef.current === contentOwner, publish, () => stateRef.current.bankId, {
      previousDatasets: catalogDatasets.current,
      onDatasets: datasets => {
        if (active && contentOwnerRef.current === contentOwner) catalogDatasets.current = mergeRadioCatalogProgress(datasets, catalogDatasets.current);
      },
    }).then(publish).catch(() => { if (active && contentOwnerRef.current === contentOwner && formalWeb) setCatalogError('播放列表加载失败，请检查网络后重试'); }).finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [auth.restoring, accountPending, accountOwner, sessionVisible, entitlementRevision, catalogAttempt, contentOwner, formalWeb, selection]);

  useEffect(() => registerRadioPlayerRuntimeReset(async () => {
    bookmarks.current = {}; unavailable.current = {};
    snapshotReady.current = false; setPlaybackIntent(false); pendingPlay.current = false;
    resetPersistedSnapshotState();
    visibleRef.current = false; generation.current += 1; pendingSeek.current = 0;
    preparedTrackId.current = undefined; loadingTrackId.current = undefined; installedTrackId.current = undefined;
    clearIntervalTimer(); player.pause(); player.replace(null); await releaseLease();
    setSessionVisible(false); setBankTrackIds({}); setTrackId(''); hasSelection.current = false;
    setModeState('order'); setSubtitleModeState('off'); setRateState(1); setIntervalSecondsState(0);
    setShuffle({ history: [], cursor: -1 });
  }), [clearIntervalTimer, player, releaseLease, resetPersistedSnapshotState, setPlaybackIntent]);

  useEffect(() => {
    if (auth.restoring || accountPending) return;
    let active = true;
    snapshotReady.current = false; setRestored(false);
    resetPersistedSnapshotState();
    const restore = async () => {
      if (!accountOwner || (activeAccount.current && activeAccount.current !== accountOwner)) await clearRadioPlayerAccountData();
      if (!active) return;
      activeAccount.current = accountOwner;
      if (accountOwner && !await activateRadioPlayerSession()) return;
      const raw = accountOwner ? await readRadioPlayerSnapshot() : null;
      if (!active) return;
      const value = raw ? parseRadioSnapshot(raw, accountOwner) : undefined;
      bookmarks.current = value?.bookmarks ?? {};
      unavailable.current = value?.unavailable ?? {};
      hasSelection.current = Boolean(value); resumeCompleted.current = value?.completed === true;
      if (value) {
        setBankId(value.bankId); setTrackId(value.trackId); setBankTrackIds(value.bankTrackIds);
        setModeState(value.mode); setSubtitleModeState(value.subtitleMode); setRateState(value.rate);
        setIntervalSecondsState(value.intervalSeconds); setShuffle(value.shuffle);
        pendingSeek.current = value.position; setPlaybackIntent(value.playing);
        pendingPlay.current = visibleRef.current && value.playing;
        savedFilterSignature.current = JSON.stringify(value.filter); restoreFilter(value.filter);
      } else {
        pendingSeek.current = 0; setPlaybackIntent(false);
        setModeState('order'); setSubtitleModeState('off'); setRateState(1); setIntervalSecondsState(0);
        setBankId(defaultCatalogs.current[0]?.bankId ?? 'listening'); setTrackId(defaultCatalogs.current[0]?.tracks[0]?.id ?? '');
        setBankTrackIds({}); setShuffle({ history: [], cursor: -1 });
      }
      snapshotReady.current = true;
    };
    void restore().catch(() => { if (active) setCatalogError('续播记录读取失败，原记录已保留'); })
      .finally(() => { if (active) setRestored(true); });
    return () => { active = false; snapshotReady.current = false; };
  }, [auth.restoring, accountPending, accountOwner, resetPersistedSnapshotState, restoreAttempt, restoreFilter, setPlaybackIntent]);

  useEffect(() => audioSessionOrchestrator.register('radio', {
    deactivate: async () => {
      generation.current += 1;
      pendingPlay.current = false; setPlaybackIntent(false);
      player.pause(); persistSnapshot();
      player.clearLockScreenMetadata();
      audioLease.current = undefined;
      clearIntervalTimer();
    },
  }), [clearIntervalTimer, persistSnapshot, player, setPlaybackIntent]);

  useEffect(() => {
    if (!currentTrack?.series && queueFilter.active && (queueFilter.annotations.hydrated === false || queueFilter.annotations.loadErrorMessage)) return;
    if (!restored || !snapshotReady.current || !sessionVisible || !currentTrack || loadingTrackId.current === currentTrack.id || preparedTrackId.current === currentTrack.id) return;
    const restoredPosition = pendingSeek.current;
    void prepareTrack(currentTrack, { autoPlay: pendingPlay.current, position: restoredPosition });
  }, [auth.session?.user.id, currentTrack, prepareTrack, restored, sessionVisible, queueFilter.active, queueFilter.annotations.hydrated, queueFilter.annotations.loadErrorMessage]);

  useEffect(() => {
    if (!currentTrack || !sourceMatches || loadingTrackId.current !== currentTrack.id || !status.isLoaded) return;
    loadingTrackId.current = undefined;
    player.setPlaybackRate(rate);
    const seek = Math.min(pendingSeek.current, Math.max(0, (status.duration || currentTrack.durationSeconds) - 0.25));
    const request = generation.current;
    const finish = async () => {
      if (seek > 0) await player.seekTo(seek);
      if (request !== generation.current) return;
      pendingSeek.current = seek; preparedTrackId.current = currentTrack.id;
      stateRef.current.position = seek; setSourceState({ loading: false });
      if (pendingPlay.current) await startPreparedPlayback();
    };
    void finish().catch(() => {
      if (request !== generation.current) return;
      pendingPlay.current = false;
      setSourceState({ loading: false, error: '定位音频失败，请重试' });
    });
  }, [currentTrack, player, rate, sourceMatches, startPreparedPlayback, status.duration, status.isLoaded]);

  useEffect(() => {
    if (!sourceState.loading) return;
    // The signed discovery detail has its own bounded request. Start the
    // media watchdog after replace(), not while still waiting for that URL.
    if (currentTrack?.series && installedTrackId.current !== currentTrack.id) return;
    const timeout = setTimeout(() => {
      if (loadingTrackId.current) {
        generation.current += 1;
        loadingTrackId.current = undefined;
        pendingPlay.current = false;
        setSourceState({ loading: false, error: '音频加载超时，请重试' });
      }
    }, 8_000);
    return () => clearTimeout(timeout);
  }, [sourceState, currentTrack?.id, currentTrack?.series]);

  useEffect(() => {
    if (status.playbackState !== 'error') return;
    pendingPlay.current = false;
    void releaseLease();
    setSourceState({ loading: false, error: '音频播放失败，请重试或切换下一首' });
  }, [releaseLease, status.playbackState]);

  useEffect(() => {
    if (!pendingPlay.current || !sourceMatches || !status.didJustFinish || handledFinish.current || preparedTrackId.current !== currentTrack?.id) return;
    handledFinish.current = true;
    void releaseLease();
    if (intervalSeconds <= 0) {
      advanceAutomatically();
      return;
    }
    resumeCompleted.current = true;
    waitingForNextRef.current = true;
    setWaitingForNext(true);
    setIntervalRemaining(intervalSeconds);
    const request = generation.current;
    let remaining = intervalSeconds;
    intervalTimer.current = setInterval(() => {
      if (request !== generation.current || !pendingPlay.current) return;
      if (--remaining > 0) setIntervalRemaining(remaining);
      else { clearIntervalTimer(); advanceAutomatically(); }
    }, 1_000);
  }, [advanceAutomatically, auth.session?.user.id, clearIntervalTimer, currentTrack?.id, intervalSeconds, releaseLease, sourceMatches, status.didJustFinish]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => { if (nextState !== 'active') persistSnapshot(); });
    return () => { subscription.remove(); };
  }, [persistSnapshot]);

  const shouldPeriodicSave = sessionVisible && (playing || waitingForNext || playbackIntentActive || saveRetryPending);
  useEffect(() => {
    if (!shouldPeriodicSave) return;
    const timer = setInterval(() => { persistSnapshot(); }, 2_000);
    return () => { clearInterval(timer); };
  }, [persistSnapshot, shouldPeriodicSave]);

  useEffect(() => () => {
    generation.current += 1;
    clearIntervalTimer();
    player.pause();
    void releaseLease();
  }, [clearIntervalTimer, player, releaseLease]);

  const play = useCallback(async () => {
    const track = currentTrackRef.current;
    if (!track || !snapshotReady.current) return;
    if (!canPlayRadioTrack(track)) { memberRedirect.current(); return; }
    hasSelection.current = true; setBankId(track.bankId); setTrackId(track.id); stateRef.current.trackId = track.id;
    setPlaybackIntent(true);
    pendingPlay.current = true;
    clearIntervalTimer();
    if (resumeCompleted.current || preparedTrackId.current !== track.id || !statusRef.current.isLoaded) {
      await prepareTrack(track, { autoPlay: true, position: stateRef.current.position });
      return;
    }
    await startPreparedPlayback();
  }, [clearIntervalTimer, prepareTrack, setPlaybackIntent, startPreparedPlayback]);

  const pause = useCallback(() => {
    setPlaybackIntent(false);
    pendingPlay.current = false;
    clearIntervalTimer();
    player.pause();
    void releaseLease();
    persistSnapshot();
  }, [clearIntervalTimer, persistSnapshot, player, releaseLease, setPlaybackIntent]);

  const seek = useCallback(async (nextPosition: number) => {
    if (waitingForNextRef.current) return;
    const target = Math.max(0, Math.min(durationRef.current, nextPosition));
    const request = generation.current;
    await player.seekTo(target);
    if (request !== generation.current) return;
    pendingSeek.current = target; stateRef.current.position = target; await saveSnapshot();
  }, [player, saveSnapshot]);

  const setRate = useCallback((nextRate: number) => {
    if (!rememberSelection()) return;
    setRateState(nextRate);
    stateRef.current.rate = nextRate;
    player.setPlaybackRate(nextRate);
  }, [player, rememberSelection]);

  const setIntervalSeconds = useCallback((value: number) => {
    if (!rememberSelection()) return;
    const nextInterval = clampRadioInterval(value);
    setIntervalSecondsState(nextInterval);
    stateRef.current.intervalSeconds = nextInterval;
    if (waitingForNextRef.current && nextInterval === 0) {
      clearIntervalTimer();
      advanceAutomatically();
    }
  }, [advanceAutomatically, clearIntervalTimer, rememberSelection]);

  const stopAndClear = useCallback(() => {
    pendingSeek.current = stateRef.current.position;
    persistSnapshot(); visibleRef.current = false;
    generation.current += 1;
    pendingPlay.current = false;
    preparedTrackId.current = undefined;
    loadingTrackId.current = undefined;
    installedTrackId.current = undefined;
    clearIntervalTimer();
    player.pause();
    player.replace(null);
    void releaseLease();
    setSessionVisible(false);
    setSourceState({ loading: false });
  }, [clearIntervalTimer, persistSnapshot, player, releaseLease]);

  useEffect(() => {
    if (!restored || catalogLoading || catalogError || !preparedTrackId.current || currentTrack) return;
    if (queueFilter.active && (queueFilter.annotations.hydrated === false || queueFilter.annotations.loadErrorMessage)) return;
    const visible = visibleRef.current;
    stopAndClear(); visibleRef.current = visible; setSessionVisible(visible);
  }, [restored, catalogLoading, catalogError, currentTrack, queueFilter.active, queueFilter.annotations.hydrated, queueFilter.annotations.loadErrorMessage, stopAndClear]);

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
    if (isRadioSeries(bankId)) return;
    const catalog = catalogs.find(item => item.bankId === bankId);
    const retained = catalog?.tracks.find(item => item.id === trackId);
    if (!filterChanged) return;
    const first = retained ?? catalog?.tracks[0];
    setShuffle({ history: first ? [first.id] : [], cursor: first ? 0 : -1 });
    if (!retained) {
      pause();
      if (first) chooseTrack(first.id, false);
      else { const visible = visibleRef.current; stopAndClear(); visibleRef.current = visible; setSessionVisible(visible); }
    }
  }, [restored, queueFilter.signature, queueFilter.filter, queueFilter.active, queueFilter.annotations.hydrated, queueFilter.annotations.loadErrorMessage, catalogs, bankId, trackId, chooseTrack, pause, stopAndClear]);

  useEffect(() => {
    if (restored) persistSnapshot();
  }, [restored, bankId, trackId, mode, subtitleMode, rate, intervalSeconds, queueFilter.filter, shuffle, persistSnapshot]);

  const setQueueFilter = useCallback((filter: RadioQueueFilter) => {
    if (rememberSelection()) restoreFilter(filter);
  }, [rememberSelection, restoreFilter]);

  const retryCatalog = useCallback(() => {
    if (isRadioSeries(stateRef.current.bankId)) { void refreshDiscovery(); return; }
    if (!snapshotReady.current) setRestoreAttempt(value => value + 1);
    setCatalogAttempt(value => value + 1);
  }, []);

  const activateSession = useCallback(() => {
    if (!visibleRef.current) pendingPlay.current = playbackIntent.current;
    visibleRef.current = true;
    setSessionVisible(true);
  }, []);

  const toggle = useCallback(async () => {
    if (playingRef.current || waitingForNextRef.current) pause();
    else await play();
  }, [pause, play]);

  const selectBank = useCallback((nextBankId: RadioBankId) => {
    const current = stateRef.current;
    const catalog = current.catalogs.find((item) => item.bankId === nextBankId);
    const resume = bookmarks.current[nextBankId];
    const savedId = current.bankTrackIds[nextBankId] ?? resume?.trackId;
    const nextId = savedId && catalog?.tracks.some((track) => track.id === savedId) ? savedId : catalog?.tracks[0]?.id;
    const track = catalog?.tracks.find((item) => item.id === nextId);
    if (!catalog || !snapshotReady.current || (current.bankId === nextBankId && current.trackId)) return;
    if (current.trackId) {
      const point = { trackId: current.trackId, position: current.position };
      if (findTrack(current.catalogs, current.bankId, current.trackId).track) bookmarks.current[current.bankId] = point;
      else unavailable.current[current.bankId] = point;
    }
    const position = resume && resume.trackId === nextId && (isRadioSeries(nextBankId) || isRadioSeries(current.bankId))
      ? resume.position : 0;
    hasSelection.current = true; resumeCompleted.current = false; setPlaybackIntent(false); pendingPlay.current = false;
    if (!track || (savedId && !queueFilterActive.current && !catalog.tracks.some(item => item.id === savedId))) {
      stopAndClear();
      visibleRef.current = true; setSessionVisible(true);
      setBankId(catalog.bankId);
      setTrackId(savedId ?? '');
      return;
    }
    hasSelection.current = true; setPlaybackIntent(false); pendingPlay.current = false;
    stateRef.current.bankId = catalog.bankId;
    stateRef.current.trackId = track.id;
    stateRef.current.position = position;
    setBankTrackIds(value => ({ ...value, [catalog.bankId]: track.id }));
    setBankId(catalog.bankId);
    setTrackId(track.id);
    setShuffle({ history: [track.id], cursor: 0 });
    void prepareTrack(track, { autoPlay: false, position });
  }, [prepareTrack, setPlaybackIntent, stopAndClear]);

  const setMode = useCallback((nextMode: RadioPlaybackMode) => {
    if (!rememberSelection()) return;
    stateRef.current.mode = nextMode;
    setModeState(nextMode);
  }, [rememberSelection]);

  const setSubtitleMode = useCallback((nextValue: RadioSubtitleMode) => {
    if (!rememberSelection()) return;
    stateRef.current.subtitleMode = nextValue;
    setSubtitleModeState(nextValue);
  }, [rememberSelection]);

  const retry = useCallback(() => {
    const track = currentTrackRef.current;
    if (track?.series && snapshotReady.current) setPlaybackIntent(true);
    if (track) void prepareTrack(track, { autoPlay: true, forceRefresh: true, position: stateRef.current.position });
  }, [prepareTrack, setPlaybackIntent]);

  const seriesSelected = isRadioSeries(effectiveBankId);
  const directoryLoading = seriesSelected ? seriesLoading && !currentCatalog : catalogLoading;
  const selectionReady = restored && snapshotReady.current && (seriesSelected ? !!currentCatalog : directoryReady && (!queueFilter.active || (queueFilter.annotations.hydrated && !queueFilter.annotations.loadErrorMessage)));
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
    : catalogError ?? (restored && sessionVisible && !catalogLoading && hasSelection.current && !currentTrack
    ? '上次音频不在当前可用目录或筛选范围内，续播记录已保留，可重试或重新选择。' : undefined);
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
    playing: playing || waitingForNext,
    loading: sourceState.loading || (sessionVisible && !seriesSelected && !directoryReady && !catalogError),
    catalogLoading: directoryLoading,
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
  }), [selectionReady, seriesSelected, previewSeriesTrack, recoverSelection, directoryLoading, directoryReady, sourceCatalogs, queueFilter.filter, setQueueFilter, buffering, catalogError, resolvedCatalogError, retryCatalog, activateSession, chooseTrack, currentCatalog, currentIndex, currentTrack, duration, intervalRemaining, intervalSeconds, mode, next, pause, play, playing, position, previous, rate, retry, seek, selectBank, sessionVisible, setIntervalSeconds, setMode, setRate, setSubtitleMode, sourceState.error, sourceState.loading, stopAndClear, subtitleMode, toggle, waitingForNext]);

  return <RadioContext.Provider value={value}>{children}</RadioContext.Provider>;
}

export function useRadioPlayer() {
  const value = useContext(RadioContext);
  if (!value) throw new Error('useRadioPlayer must be used inside RadioPlayerProvider');
  return value;
}

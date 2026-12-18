import { consumeSentenceReplay, type SentenceReplayLedger } from '@/features/mock-exam/sentence-replay';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useAudioPlayerStatus } from 'expo-audio';
import { useQuestionRecording } from '@/platform/audio/use-question-recording';
import { Headphones, RotateCcw } from '@/components/ui/icons';
import { AppText, Button } from '@/components/ui';
import { colors } from '@/theme';
import { audioSessionOrchestrator, useSessionManagedAudioPlayer, type AudioLease } from '@/platform/audio';
import { emitAudioDiagnostic } from '@/platform/audio/audio-diagnostics';
import { observeAudioInterruption } from '../../../../modules/icao-audio-interruption/src';

type Phase = 'loading' | 'playing' | 'paused' | 'ended' | 'error';
type Props = { resourceError?: string; resourceUnavailable?: boolean; replay?: { ledger: SentenceReplayLedger; group: string; item: string; blocked: boolean }; exam?: boolean; autoPlay?: boolean; questionId?: string; uri?: string; text?: string; label: string; resolving?: boolean; onRetry?: () => void; pauseRequest: number; onPlayed?: () => void; onPlaybackStart?: () => void; practiceControls?: ReactNode };

/** Exam presentation of the shared study audio owner. No user transport controls. */
export function ExamQuestionAudio({ resourceError, resourceUnavailable, replay, exam = true, autoPlay = true, questionId, uri: providedUri, text, label, resolving: providedResolving, onRetry: retryProvided, pauseRequest, onPlayed, onPlaybackStart, practiceControls }: Props) {
  const replayRef = useRef(replay); replayRef.current = replay;
  const replayPending = useRef(false);
  const replayStarting = useRef(false);
  const initialCompleted = Boolean(replay?.ledger.completedItems[replay.item]);
  autoPlay = autoPlay && !initialCompleted;
  const recording = useQuestionRecording(providedUri ? undefined : questionId, text);
  const uri = providedUri ?? recording.uri;
  const resolving = providedResolving || recording.resolving;
  const onRetry = () => { retryProvided?.(); recording.retry(); };
  const player = useSessionManagedAudioPlayer(null, { updateInterval: 200, preferredForwardBufferDuration: 10 });
  const status = useAudioPlayerStatus(player);
  const [awaitingAudioGesture, setAwaitingAudioGesture] = useState(() => Boolean(autoPlay && text?.trim() && Platform.OS === 'web'));
  const [phase, setPhase] = useState<Phase>(initialCompleted ? 'ended' : autoPlay && !awaitingAudioGesture ? 'loading' : 'paused');
  const [interruptionReplay, setInterruptionReplay] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const lease = useRef<AudioLease | undefined>(undefined);
  const generation = useRef(0);
  const mounted = useRef(true);
  const appState = useRef(AppState.currentState ?? 'active');
  const phaseRef = useRef<Phase>(phase);
  const audible = useRef(false);
  const playbackPosition = useRef(0);
  const wantPlay = useRef(autoPlay && !awaitingAudioGesture);
  const sourceReplacedStatus = useRef(status);
  const latestStatus = useRef(status);
  latestStatus.current = status;
  const interrupted = useRef(false);
  const eligibleForInterruption = useRef(false);
  const systemInterrupted = useRef(false);
  const awaitingReplay = useRef(false);
  const played = useRef(false);
  const callbacks = useRef({ uri, text, resolving, onPlaybackStart });
  callbacks.current = { uri, text, resolving, onPlaybackStart };
  const operations = useRef({ play: (_restart = false) => {}, pause: () => {} });

  const update = useCallback((next: Phase) => { phaseRef.current = next; if (mounted.current) setPhase(next); }, []);
  const fail = useCallback((code: string) => {
    setAwaitingAudioGesture(false);
    emitAudioDiagnostic({ scope: 'playback', owner: 'study', level: 'error', code, reason: 'exam-question', phase: phaseRef.current });
    const failedReplay = replayPending.current && replayRef.current?.ledger.completedItems[replayRef.current.item];
    replayPending.current = false; replayStarting.current = false;
    update(failedReplay ? 'ended' : 'error');
  }, [update]);
  const releaseSpecific = useCallback((current: AudioLease | undefined) => {
    if (!current) return;
    if (lease.current?.token === current.token && lease.current.owner === current.owner) lease.current = undefined;
    void audioSessionOrchestrator.release(current).catch(() => undefined);
  }, []);
  const release = useCallback(() => releaseSpecific(lease.current), [releaseSpecific]);
  function pause() {
    generation.current += 1;
    wantPlay.current = false;
    try { if (player.currentTime > 0) playbackPosition.current = player.currentTime; player.pause(); } catch { /* Released or unavailable media still allows exit. */ }
    release();
    if (phaseRef.current !== 'ended') update('paused');
  }
  async function play(restart = false) {
    if (replayPending.current && replayRef.current?.blocked) { replayPending.current = false; replayStarting.current = false; return; }
    if (callbacks.current.resolving || appState.current !== 'active' || (systemInterrupted.current || (awaitingReplay.current && !restart))) {
      if (phaseRef.current === 'ended') { replayPending.current = false; replayStarting.current = false; }
      return;
    }
    if (Platform.OS !== 'web' && callbacks.current.uri && !latestStatus.current.isLoaded) { wantPlay.current = true; update('loading'); return; }
    wantPlay.current = false;
    setAwaitingAudioGesture(false);
    const request = ++generation.current;
    let acquired: AudioLease | undefined;
    try {
      acquired = await audioSessionOrchestrator.acquire('study', 'exam-question');
      if (!mounted.current || request !== generation.current || appState.current !== 'active') { await audioSessionOrchestrator.release(acquired); return; }
      lease.current = acquired;
      if (restart || replayPending.current) {
        playbackPosition.current = 0;
      }
      if (!mounted.current || request !== generation.current) { releaseSpecific(acquired); return; }
      eligibleForInterruption.current = true;
      // File playback uses the same session owner as ordinary study.
      if (!mounted.current || request !== generation.current) { releaseSpecific(acquired); return; }
      callbacks.current.onPlaybackStart?.();
      if (callbacks.current.uri) {
        if (restart || replayPending.current || playbackPosition.current > 0) await player.seekTo(playbackPosition.current);
        if (!mounted.current || request !== generation.current) { releaseSpecific(acquired); return; }
        player.setPlaybackRate(1);
        if (replayPending.current && replayRef.current?.blocked) { replayPending.current = false; replayStarting.current = false; releaseSpecific(acquired); return; }
        player.play();
        update(Platform.OS === 'web' ? 'loading' : 'playing');
      } else { update('error'); release(); }
    } catch (error) {
      if (mounted.current && request === generation.current) fail(error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : 'exam_play_start_failed');
      releaseSpecific(acquired);
    }
  }
  operations.current = { play: (restart = false) => { void play(restart); }, pause };

  useEffect(() => {
    mounted.current = true;
    const unregister = audioSessionOrchestrator.register('study', { deactivate: async () => {
      operations.current.pause();
      interrupted.current = false; eligibleForInterruption.current = false; awaitingReplay.current = false; setInterruptionReplay(false);
    } });
    const subscription = observeAudioInterruption(event => {
      if (event.phase === 'began') {
        systemInterrupted.current = true;
        if (!eligibleForInterruption.current || !['playing', 'paused'].includes(phaseRef.current)) return;
        interrupted.current = true;
        awaitingReplay.current = true;
        setInterruptionReplay(false);
        operations.current.pause();
      } else {
        systemInterrupted.current = false;
        if (interrupted.current && awaitingReplay.current && eligibleForInterruption.current) setInterruptionReplay(true);
      }
    });
    const appSubscription = AppState.addEventListener('change', next => {
      appState.current = next;
      if (next !== 'active' && (phaseRef.current === 'playing' || phaseRef.current === 'loading')) { interrupted.current = true; operations.current.pause(); }
      else if (next === 'active' && interrupted.current && !awaitingReplay.current) { interrupted.current = false; operations.current.play(); }
      else if (next === 'active' && phaseRef.current === 'loading') { wantPlay.current = true; setLoadAttempt(value => value + 1); }
    });
    return () => { mounted.current = false; unregister(); subscription.remove(); appSubscription.remove(); generation.current += 1; try { player.pause(); } catch { /* Player disposed. */ } release(); };
  // One instance is mounted for each immutable exam item. Callbacks use refs.
   
  }, [player, release]);

  useEffect(() => {
    if (resolving) {
      // A catalog/fallback path is not yet the authorized playback source.
      // Keep automatic playback queued until the shared asset loader finishes.
      wantPlay.current = wantPlay.current || phaseRef.current === 'playing';
      if (wantPlay.current) update('loading');
      return;
    }
    if (!uri) return;
    sourceReplacedStatus.current = status;
    try {
      wantPlay.current = wantPlay.current || phaseRef.current === 'playing';
      player.replace(uri);
      update(wantPlay.current ? 'loading' : initialCompleted ? 'ended' : 'paused');
    } catch { fail('exam_source_replace_failed'); }
  // Source updates refresh the same immutable question, preserving elapsed time.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, uri, resolving, loadAttempt]);
  useEffect(() => {
    if (resolving || !uri || status === sourceReplacedStatus.current) return;
    if (uri && wantPlay.current && status !== sourceReplacedStatus.current && status.isLoaded && status.playbackState !== 'error') operations.current.play();
    if (Platform.OS === 'web' && status.playing && phaseRef.current === 'loading') update('playing');
    if (!exam && !played.current && lease.current && status.playbackState !== 'error'
        && ((status.playing && status.currentTime > 0) || status.didJustFinish)) {
      played.current = true;
      onPlayed?.();
    }
    if ((status.playing || status.didJustFinish) && replayPending.current && replayRef.current) {
      const current = replayRef.current;
      consumeSentenceReplay(current.ledger, current.group, current.item);
      replayPending.current = false; replayStarting.current = false;
    }
    if (status.currentTime > 0) { audible.current = true; playbackPosition.current = status.currentTime; }
    if (awaitingReplay.current && status.playing) { try { player.pause(); } catch { /* Interruption is already paused. */ } }
    if (uri && status.didJustFinish && phaseRef.current === 'playing') { eligibleForInterruption.current = false; if (replayRef.current) replayRef.current.ledger.completedItems[replayRef.current.item] = true; update('ended'); release(); }
    if (uri && status.playbackState === 'error' && phaseRef.current !== 'error') { operations.current.pause(); eligibleForInterruption.current = false; fail('exam_media_load_failed'); }
  // The player status drives readiness; transports are stable per item.
   
  }, [player, status, uri, resolving, release, fail, update, exam, onPlayed]);
  useEffect(() => { if (!uri && text?.trim() && wantPlay.current && !resolving) operations.current.play(); }, [uri, text, resolving, loadAttempt]);
  useEffect(() => {
    // Signed URL resolution has its own timeout and retry path. The
    // player's 15-second startup watchdog only begins once media is resolved.
    if (resolving || (phase !== 'loading' && !(phase === 'playing' && !audible.current))) return;
    const timer = setTimeout(() => { if (phaseRef.current === 'loading' || (phaseRef.current === 'playing' && !audible.current)) { operations.current.pause(); eligibleForInterruption.current = false; fail('exam_first_frame_timeout'); } }, 15_000);
    return () => clearTimeout(timer);
  }, [phase, loadAttempt, resolving, fail]);
  const previousPauseRequest = useRef(pauseRequest);
  useEffect(() => {
    if (pauseRequest === previousPauseRequest.current) return;
    previousPauseRequest.current = pauseRequest;
    replayPending.current = false; replayStarting.current = false;
    operations.current.pause(); eligibleForInterruption.current = false; interrupted.current = false; awaitingReplay.current = false; setInterruptionReplay(false);
  }, [pauseRequest]);

  const canRetry = !resourceUnavailable && phase === 'error' && (!exam || !audible.current);
  const labelText = resourceUnavailable ? resourceError ?? '音频暂不可用' : awaitingAudioGesture ? (resolving ? '正在准备音频…' : '点击播放题目') : phase === 'loading' ? '正在准备音频…' : phase === 'playing' ? '音频播放中' : phase === 'ended' ? '音频已播放' : interruptionReplay ? (replay ? '音频已中断，可继续播放' : '音频已中断，可重播本题音频') : phase === 'error' ? '音频暂不可用，可继续作答或进入下一题' : '音频已中断，可继续作答或进入下一题';
  const replayUsed = Boolean(replay?.ledger.usedGroups[replay.group]);
  const replayDisabled = replayUsed || replay?.blocked || resolving || phase !== 'ended';
  return <View style={styles.root}>
    <View style={styles.row}>
      {exam ? <View style={[styles.dot, phase === 'playing' && styles.live]} /> : <Headphones color={colors.mutedForeground} size={17} />}
      <AppText style={styles.title}>{label}</AppText>
      <AppText accessibilityLiveRegion="polite" color={colors.mutedForeground} style={styles.state}>{labelText}</AppText>
    </View>
    {!exam ? <Button size="sm" variant="outline" disabled={resourceUnavailable || Platform.OS === 'web' && resolving} onPress={() => { if (phase === 'playing') { eligibleForInterruption.current = false; operations.current.pause(); } else { awaitingReplay.current = false; interrupted.current = false; setInterruptionReplay(false); operations.current.play(phase === 'ended' || phase === 'error' || interruptionReplay); } }}>{phase === 'playing' ? '暂停' : phase === 'ended' ? '重新播放' : '播放题目'}</Button> : null}
    {exam && awaitingAudioGesture ? <Button size="sm" variant="outline" disabled={resolving || replay?.blocked} onPress={() => operations.current.play()}>播放题目</Button> : null}
    {exam && replay ? <Pressable accessibilityRole="button" disabled={replayDisabled} accessibilityState={{ disabled: replayDisabled }}
      style={[styles.replay, replayUsed && styles.replayUsed]} onPress={() => {
      if (replayStarting.current || replay.blocked || phaseRef.current !== 'ended' || replay.ledger.usedGroups[replay.group]) return;
      replayStarting.current = true; replayPending.current = true; operations.current.play(true);
    }}>
      <RotateCcw color={replayUsed ? '#8E8E93' : colors.primary} size={14} />
      <AppText style={styles.replayLabel} color={replayUsed ? '#8E8E93' : colors.primary}>
        {replayUsed ? '本组重听已使用' : 'Say Again · 本组剩余 1 次'}
      </AppText>
    </Pressable> : null}
    {interruptionReplay && exam ? <Button size="sm" variant="outline" disabled={replay?.blocked} onPress={() => { if (appState.current !== 'active' || systemInterrupted.current) return; awaitingReplay.current = false; interrupted.current = false; setInterruptionReplay(false); operations.current.play(!replayRef.current); }}>{replay ? '继续播放题目音频' : '重播本题音频'}</Button> : null}
    {canRetry ? <Button size="sm" variant="outline" onPress={() => { onRetry?.(); wantPlay.current = true; update('loading'); setLoadAttempt(value => value + 1); }}>重新加载音频</Button> : null}
    {exam && practiceControls ? <>
      <View style={styles.line} />
      <AppText color={colors.mutedForeground} style={styles.hint}>
        {replay ? '听完示范句后直接英文复述，如有遗漏可使用本组唯一一次 Say Again。' : '听完音频后，请点击下方开始口述作答，每题仅可录音一次。'}
      </AppText>
    </> : null}
    {practiceControls}
  </View>;
}
const styles = StyleSheet.create({
  root: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  live: { backgroundColor: '#248A3D' },
  title: { flexGrow: 1, flexShrink: 1, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  state: { fontSize: 12.5, lineHeight: 17, flexShrink: 1 },
  replay: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primary08, paddingHorizontal: 14, minHeight: 36, borderRadius: 999 },
  replayLabel: { fontSize: 13.5, lineHeight: 18, fontVariant: ['tabular-nums'], fontWeight: '600' },
  replayUsed: { backgroundColor: '#EFEFF4', opacity: 0.88 },
  line: { backgroundColor: colors.border, height: 1, marginVertical: 2 },
  hint: { fontSize: 14, lineHeight: 22 },
});

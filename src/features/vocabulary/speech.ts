import * as Speech from 'expo-speech';
import { normalizeVocabularyPronunciation } from '@icao/contracts/vocabulary-live';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { BrowserAudioPlayer } from '@/platform/audio/browser-audio-player';
import { audioSessionOrchestrator, type AudioLease } from '@/platform/audio/audio-session-orchestrator';
import { resolveRemoteQuestionBankAsset } from '@/features/question-bank/platform/resource-service.web';
import { naturalVoiceFile } from './natural-voice';
import { Alert } from 'react-native';

const wordProfile = { language: 'en-US', pitch: 0.98, rate: 0.82 } as const;
const sentenceProfile = { language: 'en-US', pitch: 1, rate: 0.91 } as const;

let generation = 0;
let finishCurrent: (() => void) | undefined;
let registered = false;
const player = new BrowserAudioPlayer();

function registerVoice() {
  if (registered) return;
  registered = true;
  audioSessionOrchestrator.register('wordSpeech', { deactivate: () => { void stopVocabularySpeech(); } });
}

async function playRecorded(uri: string, current: () => boolean, signal?: AbortSignal, onStart?: () => void) {
  let lease: AudioLease | undefined;
  try {
    registerVoice();
    lease = await audioSessionOrchestrator.acquire('wordSpeech', 'recorded-pronunciation');
    if (!current()) return false;
    return await new Promise<boolean>((resolve) => {
      let started = false, settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        signal?.removeEventListener('abort', cancel);
        if (finishCurrent === cancel) finishCurrent = undefined;
        try { player.replace(null); } catch { /* The browser may have already released the element. */ }
        resolve(ok && current());
      };
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, 60_000);
      const unsubscribe = player.subscribe(() => {
        const status = player.currentStatus;
        if (!current() || status.playbackState === 'error') return cancel();
        if (status.didJustFinish) return finish(true);
        if (status.playing && !started) { started = true; onStart?.(); }
      });
      finishCurrent = cancel;
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        player.replace(uri);
        void player.play().catch(cancel);
      } catch { cancel(); }
    });
  } catch { return false; }
  finally { if (lease) await audioSessionOrchestrator.release(lease).catch(() => undefined); }
}

function profile(text: string) {
  return /[.!?]$/.test(text) || text.split(/\s+/).length > 5 ? sentenceProfile : wordProfile;
}

async function speakOnce(text: string, current: () => boolean, signal?: AbortSignal, onStart?: () => void) {
  const normalized = normalizeVocabularyPronunciation(text);
  if (!normalized || !current()) return false;
  if (typeof Audio !== 'undefined') {
    try {
      const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA256, normalized);
      if (!current()) return false;
      const voice = naturalVoiceFile(hash);
      if (voice) {
        const uri = await resolveRemoteQuestionBankAsset(voice.publicPath);
        if (!current()) return false;
        if (uri) return playRecorded(uri, current, signal, onStart);
      }
    } catch { /* A missing resource can still use local speech on Web. */ }
  }
  if (!current()) return false;
  const value = normalized.replace(/(?:^|\s)(?:\d{1,3})?(?:[ABCPNQM]|[MP][12]|PIL|CTL|ATC|Pilot|Controller|Instructor|Student|Ramp|Engineer|Captain|Mechanic|Technician|Question)\s*[:：]\s*/gi, ' ').trim();
  if (!value) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false, started = false;
    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', cancel);
      if (finishCurrent === dismiss) finishCurrent = undefined;
      resolve(result && current());
    };
    const dismiss = () => finish(false);
    finishCurrent = dismiss;
    const cancel = () => { void stopVocabularySpeech(); finish(false); };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      Speech.speak(value.slice(0, Speech.maxSpeechInputLength), {
        ...profile(value),
        onStart: () => { if (!settled && !started && !signal?.aborted) { started = true; onStart?.(); } },
        onDone: () => finish(true),
        onError: () => finish(false),
        onStopped: () => finish(false),
      });
    } catch {
      finish(false);
    }
  });
}

export async function stopVocabularySpeech() {
  generation += 1;
  finishCurrent?.();
  try { await Speech.stop(); } catch { /* Speech failure must not block learning. */ }
}

export async function speakVocabulary(word: string, example?: string, signal?: AbortSignal, onStart?: () => void) {
  const stopping = stopVocabularySpeech();
  const request = generation;
  const current = () => request === generation && !signal?.aborted;
  await stopping;
  const wordPlayed = await speakOnce(word, current, signal, onStart);
  if (!wordPlayed) return false;
  if (example?.trim()) return speakOnce(example, current, signal);
  return true;
}

export async function speakVocabularyWithFeedback(word: string, example?: string, onStart?: () => void) {
  const playback = speakVocabulary(word, example, undefined, onStart);
  const request = generation;
  const played = await playback;
  if (!played && request === generation) Alert.alert('暂时无法播放发音', '请检查设备音量或系统语音设置。你仍然可以继续学习。');
  return played;
}

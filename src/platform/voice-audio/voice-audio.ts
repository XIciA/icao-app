import { nativeVoiceAudio } from '../../../modules/icao-voice-audio/src';
import type { VoiceAudio } from './types';

export function createVoiceAudio(): VoiceAudio {
  let generation = 0;
  let listener: { remove(): void } | undefined;
  return {
    async start(onPcm) {
      const operation = ++generation;
      if (!nativeVoiceAudio) throw new Error('voice_native_build_required');
      if (!await nativeVoiceAudio.requestPermission()) throw new Error('voice_microphone_denied');
      if (operation !== generation) return;
      listener = nativeVoiceAudio.addListener('onPcm', event => { if (operation === generation && event.audio) onPcm(event.audio); });
      try { await nativeVoiceAudio.start(); } catch (error) { listener.remove(); listener = undefined; throw error; }
    },
    async stop() { ++generation; listener?.remove(); listener = undefined; await nativeVoiceAudio?.stop(); },
    setMuted(muted) { nativeVoiceAudio?.setMuted(muted); },
    async play(audio) { await nativeVoiceAudio?.play(audio); },
    async playReference(uri, speed) { if (!nativeVoiceAudio) throw new Error('voice_native_build_required'); await nativeVoiceAudio.playReference(uri, speed); },
    async clearOutput() { await nativeVoiceAudio?.clearOutput(); },
  };
}

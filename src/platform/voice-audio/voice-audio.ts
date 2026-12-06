import { nativeVoiceAudio } from '../../../modules/icao-voice-audio/src';
import type { VoiceAudio } from './types';
/** A running engine is not proof of a microphone stream: require the first PCM frame. */
export function createVoiceAudio(): VoiceAudio {
  let generation = 0,
    ready = false;
  let listeners: { remove(): void }[] = [];
  let pendingStart: ((error: Error) => void) | undefined;
  let output: string[] = [];
  const detach = () => {
    listeners.forEach((l) => l.remove());
    listeners = [];
  };
  return {
    async requestCapturePermission() {
      if (!nativeVoiceAudio) throw new Error('voice_native_build_required');
      if (!(await nativeVoiceAudio.requestPermission()))
        throw new Error('voice_microphone_denied');
    },
    async start(onPcm, onError) {
      const operation = ++generation;
      ready = false;
      detach();
      if (!nativeVoiceAudio) throw new Error('voice_native_build_required');
      if (!(await nativeVoiceAudio.requestPermission()))
        throw new Error('voice_microphone_denied');
      if (operation !== generation) return;
      let resolveFrame!: () => void;
      const firstFrame = new Promise<void>((resolve, reject) => {
        resolveFrame = resolve;
        pendingStart = reject;
      });
      // Install rejection handling before native startup, which can fail before the first frame.
      const captureStarted = firstFrame.then(() => undefined);
      void captureStarted.catch(() => undefined);
      const timer = setTimeout(
        () => {
          // Stage evidence (engine running, tap callbacks, route) lands in the native log.
          void nativeVoiceAudio?.diagnostics?.().catch(() => undefined);
          pendingStart?.(new Error('voice_microphone_no_frames'));
        },
        5000,
      );
      listeners = [
        nativeVoiceAudio.addListener('onPcm', (event) => {
          if (operation !== generation || !event.audio) return;
          resolveFrame();
          onPcm(event.audio);
        }),
        nativeVoiceAudio.addListener('onError', (event) => {
          if (operation !== generation) return;
          const error = new Error(event.code ?? 'voice_native_capture_failed');
          if (!ready) pendingStart?.(error);
          else onError?.(error);
        }),
      ];
      try {
        await nativeVoiceAudio.start();
        await captureStarted;
        if (operation !== generation) return;
        while (output.length && operation === generation) {
          const frame = output.shift()!;
          await nativeVoiceAudio.play(frame);
        }
        if (operation === generation) ready = true;
      } catch (error) {
        if (operation === generation) {
          detach();
          await nativeVoiceAudio.stop();
        }
        throw error;
      } finally {
        clearTimeout(timer);
        if (operation === generation) pendingStart = undefined;
      }
    },
    async stop() {
      ++generation;
      ready = false;
      pendingStart?.(new Error('voice_capture_cancelled'));
      pendingStart = undefined;
      detach();
      output = [];
      await nativeVoiceAudio?.stop();
    },
    setMuted(value) {
      nativeVoiceAudio?.setMuted(value);
    },
    async play(audio) {
      if (ready) await nativeVoiceAudio?.play(audio);
      else {
        if (output.reduce((n, v) => n + v.length, 0) + audio.length > 1920000)
          throw new Error('voice_output_backpressure');
        output.push(audio);
      }
    },
    async clearOutput() {
      output = [];
      await nativeVoiceAudio?.clearOutput();
    },
  };
}

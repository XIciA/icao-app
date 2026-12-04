import type { RecordingMediaProbe } from './recording-media-probe';

const PROBE_TIMEOUT_MS = 4_000;

export const recordingMediaProbe: RecordingMediaProbe = {
  async probe(raw, sourceUri) {
    if (raw.kind !== 'web-blob' || !sourceUri) throw new Error('recording_media_unreadable');
    const media = new Audio();
    media.preload = 'metadata';
    try {
      const result = await new Promise<{ durationMs?: number; hasAudioTrack: boolean; playable: boolean }>((resolve, reject) => {
        let settled = false;
        const timeout = setTimeout(() => finish(undefined, new Error('recording_media_unreadable')), PROBE_TIMEOUT_MS);
        const cleanup = () => {
          clearTimeout(timeout);
          media.removeEventListener('canplay', onCanPlay);
          media.removeEventListener('error', onError);
        };
        const finish = (
          result?: { durationMs?: number; hasAudioTrack: boolean; playable: boolean },
          error?: Error,
        ) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (error) reject(error);
          else if (result) resolve(result);
        };
        const onCanPlay = () => finish({
          durationMs: Number.isFinite(media.duration) && media.duration > 0 ? media.duration * 1_000 : undefined,
          hasAudioTrack: true,
          playable: true,
        });
        const onError = () => finish(undefined, new Error('recording_media_unreadable'));
        media.addEventListener('canplay', onCanPlay);
        media.addEventListener('error', onError);
        media.src = sourceUri;
        media.load();
      });
      const expected = raw.recorderDurationMs;
      const tolerance = Math.max(500, Math.max(result.durationMs ?? 0, expected ?? 0) * 0.2);
      if ((!result.durationMs || (expected && Math.abs(result.durationMs - expected) > tolerance)) && typeof OfflineAudioContext !== 'undefined') {
        // Streaming containers can expose an interim duration in WebKit. Verify
        // the complete bytes rather than accepting wall-clock time as audio.
        const decoder = new OfflineAudioContext(1, 1, 44_100);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const decoded = await Promise.race([
            raw.blob.arrayBuffer().then(bytes => decoder.decodeAudioData(bytes)),
            new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('recording_media_unreadable')), PROBE_TIMEOUT_MS); }),
          ]);
          if (!decoded.numberOfChannels || !Number.isFinite(decoded.duration) || decoded.duration <= 0) throw new Error('recording_media_unreadable');
          return { durationMs: decoded.duration * 1_000, hasAudioTrack: true, playable: true };
        } finally { if (timer) clearTimeout(timer); }
      }
      return result;
    } finally {
      media.removeAttribute('src');
      media.load();
    }
  },
};

export type { RecordingMediaProbe, RecordingMediaProbeResult } from './recording-media-probe';

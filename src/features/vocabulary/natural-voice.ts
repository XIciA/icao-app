import type { OfflineManifest, OfflineResource } from '@icao/contracts';
import { currentVoiceCatalog, VOICE_WIDTH as WIDTH } from './voice-catalog';

// Fixed-width binary search avoids allocating a map of every spoken text
// during app startup. Both the source and audio fingerprints are full SHA-256.

export function naturalVoiceFile(hash: string, index = currentVoiceCatalog().index): OfflineResource | undefined {
  if (!/^[a-f0-9]{64}$/.test(hash)) return;
  let lo = 0, hi = index.length / WIDTH;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const at = mid * WIDTH;
    const key = index.slice(at, at + 64);
    if (key < hash) lo = mid + 1;
    else if (key > hash) hi = mid;
    else {
      const checksum = index.slice(at + 64, at + 128);
      const sizeBytes = parseInt(index.slice(at + 128, at + WIDTH), 16);
      return { publicPath: `/pronunciation-assets/${checksum}.mp3`, checksum, sizeBytes };
    }
  }
}

// Old clients and already-complete downloads retain their signed resources.
// New downloads resolve by the same immutable content keys as online speech.
export function withNaturalVoice(manifest: OfflineManifest, index = currentVoiceCatalog().index, revision = currentVoiceCatalog().revision.slice(0, 16)) {
  if (manifest.bankId !== 'vocabulary' || !manifest.vocabulary || !index) return manifest;
  const files = new Map<string, OfflineResource>();
  let changed = false, sizeBytes = manifest.sizeBytes;
  for (const file of manifest.resources) {
    const key = /^\/pronunciation-assets\/([a-f0-9]{64})\.mp3$/.exec(file.publicPath)?.[1];
    const voice = key && naturalVoiceFile(key, index);
    const resource = voice || file;
    if (voice) changed = true;
    sizeBytes -= file.sizeBytes;
    if (!files.has(resource.publicPath)) {
      files.set(resource.publicPath, resource);
      sizeBytes += resource.sizeBytes;
    }
  }
  return changed ? { ...manifest, resources: [...files.values()], sizeBytes,
    fingerprint: `${manifest.fingerprint}-voice-${revision}` } : manifest;
}

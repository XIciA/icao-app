import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Platform } from 'react-native';
import Storage from '@/platform/storage';
import bundled from './natural-voice-index.json';

export const VOICE_WIDTH = 136;
const MAX_LENGTH = 32_768 * VOICE_WIDTH;
const KEY = 'icao.voice-catalog.v1';
const SIX_HOURS = 6 * 60 * 60 * 1000;
const hash = /^[a-f0-9]{64}$/;
type Catalog = { revision: string; index: string };

export function validVoiceRows(index: string) {
  if (!index || index.length > MAX_LENGTH || index.length % VOICE_WIDTH || /[^a-f0-9]/.test(index)) return false;
  let last = '';
  for (let pos = 0; pos < index.length; pos += VOICE_WIDTH) {
    const key = index.slice(pos, pos + 64);
    const size = parseInt(index.slice(pos + 128, pos + VOICE_WIDTH), 16);
    if (key <= last || !size || size > 16 * 1024 * 1024) return false;
    last = key;
  }
  return true;
}

let live: Catalog = bundled;
let restored: Promise<void> | undefined;
let refreshing: Promise<void> | undefined;
let nextCheck = 0;
export const currentVoiceCatalog = () => live;

// Only fixed-width data is accepted. The catalog cannot supply a host, an
// arbitrary path or any executable content. URLs still go through the API.
async function accept(revision: string, index: string) {
  if (!hash.test(revision) || typeof index !== 'string' || index.length < live.index.length ||
      !validVoiceRows(index) || await digestStringAsync(CryptoDigestAlgorithm.SHA256, index) !== revision) return false;
  live = { revision, index };
  return true;
}

async function restore() {
  const cached = await Storage.getItem(KEY);
  if (!cached || cached.length > MAX_LENGTH + 128) return;
  const { revision, index } = JSON.parse(cached);
  await accept(revision, index);
}

async function refresh() {
  const root = Platform.OS === 'web' ? '/learning-voice/' : 'https://readyoufife.com/learning-voice/';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);
  try {
    const get = async (file: string, limit: number) => {
      const res = await fetch(root + file, {
        credentials: 'omit', cache: 'no-cache', signal: controller.signal,
      });
      if (!res.ok || Number(res.headers.get('content-length')) > limit) throw Error('voice_unavailable');
      const raw = await res.text();
      if (raw.length > limit) throw Error('voice_size');
      return JSON.parse(raw);
    };
    const { revision, count } = await get('v1.json', 512);
    if (typeof revision !== 'string' || !hash.test(revision) || !Number.isSafeInteger(count) ||
        count * VOICE_WIDTH < live.index.length || count * VOICE_WIDTH > MAX_LENGTH) return;
    if (revision !== live.revision) {
      const index = await get(revision + '.json', count * VOICE_WIDTH + 4);
      if (typeof index !== 'string' || index.length !== count * VOICE_WIDTH || !await accept(revision, index)) return;
      await Storage.setItem(KEY, JSON.stringify(live)).catch(() => undefined);
    }
    nextCheck = Date.now() + SIX_HOURS;
  } finally {
    clearTimeout(timeout);
  }
}

// Do not hold up page transitions, pronunciation or bank downloads on a network
// refresh. A failed publication always leaves the last good catalog in place.
export function prepareVoiceCatalog() {
  if (process.env.EXPO_PUBLIC_ICAO_DATA_ENVIRONMENT !== 'production' ||
      process.env.EXPO_PUBLIC_ICAO_API_URL?.replace(/\/$/, '') !== 'https://api.readyoufife.com') return;
  restored ??= restore().catch(() => undefined);
  if (!refreshing && Date.now() >= nextCheck) {
    nextCheck = Date.now() + 5 * 60_000;
    refreshing = restored.then(refresh).catch(() => undefined).finally(() => { refreshing = undefined; });
  }
  return restored;
}

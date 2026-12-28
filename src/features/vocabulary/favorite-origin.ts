import { useEffect, useState } from 'react';
import { favoriteOriginEpoch, favoriteOriginOwner, favoriteOriginScope } from '@/features/sync/learning-sync';
import { getApiBaseUrl } from '@/platform/api-client';
import Storage from '@/platform/storage';
import { favoriteKeyForWord, normalizeFavoriteWord, type FavoriteSource, type WordFavoriteReference } from './favorites';

const labels: Record<FavoriteSource, string> = {
  bank: '题库', vocabulary: '单词学习', read: '航空英语精读', listen: '陆空通话精听', search: '全局搜索',
};

type Origins = {
  sources: Record<string, FavoriteSource | 'history'>;
  // Only dictionary entries with an explicit catalog tombstone can add
  // a marker here. This object is never merged into a learning document.
  local: Record<string, string>;
};
const empty: Origins = { sources: {}, local: {} };
const listeners = new Set<() => void>();

export function subscribeFavoriteOrigins(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function currentKey() {
  const environment = getApiBaseUrl();
  const scope = await favoriteOriginScope();
  if (!scope || environment !== getApiBaseUrl()) return;
  return {
    owner: scope.owner,
    key: 'icao.local.favorite-origin.v1.' + JSON.stringify([environment, scope.owner, scope.generation]),
  };
}

async function read(key: string): Promise<Origins> {
  const data = JSON.parse(await Storage.getItem(key) || '{}');
  const sources = data?.sources && typeof data.sources === 'object' && !Array.isArray(data.sources) ? data.sources : {};
  const local: Record<string, string> = {};
  for (const [word, at] of Object.entries(data?.local || {})) {
    if (typeof at === 'string' && Number.isFinite(Date.parse(at))) local[word] = at;
  }
  return { sources, local };
}

export async function readFavoriteOrigins(owner: string) {
  const scope = await currentKey();
  return scope?.owner === owner ? read(scope.key) : empty;
}

function keysFor(reference: WordFavoriteReference) {
  const keys = ['word.' + normalizeFavoriteWord(reference.word)];
  const key = favoriteKeyForWord(reference.word);
  if (key) keys.push('key.' + key);
  if (reference.wordId) keys.push('key.' + reference.wordId);
  return keys;
}

function known(origins: Origins, keys: string[]) {
  return keys.map(key => origins.sources[key]).find(item => item === 'history' || Object.hasOwn(labels, item));
}

export function captureFavoriteScope() {
  return currentKey().catch(() => undefined);
}

// The existing vocabulary mutation queue serializes these read/modify/writes.
// An origin is optional on synced words; a local-only save must report errors.
export async function rememberFavoriteOrigin(
  reference: WordFavoriteReference, previouslySaved: boolean, captured: ReturnType<typeof captureFavoriteScope>,
  localOnly?: { favorite?: boolean },
) {
  const scope = await captured;
  if (!scope || scope.key !== (await currentKey())?.key) throw new Error('learning_owner_or_generation_changed');
  const origins = await read(scope.key);
  const word = normalizeFavoriteWord(reference.word);
  const keys = keysFor(reference);
  const source = known(origins, keys) || (previouslySaved ? 'history' : reference.source);
  const wasLocal = Object.hasOwn(origins.local, word);
  if (localOnly) {
    if (favoriteKeyForWord(word)) throw new Error('vocabulary_catalog_changed');
    if (localOnly.favorite ?? !wasLocal) origins.local[word] = new Date().toISOString();
    else delete origins.local[word];
  } else {
    if (!wasLocal && (!source || keys.every(key => origins.sources[key] === source))) return;
    // A normal explicit edit after catalog reinstatement supersedes the local marker.
    delete origins.local[word];
  }
  if (source) for (const key of keys) origins.sources[key] = source;
  await Storage.setItem(scope.key, JSON.stringify(origins));
  for (const callback of listeners) callback();
}

export function favoriteOriginLabel(origins: Origins | undefined, reference: WordFavoriteReference) {
  const source = known(origins ?? empty, keysFor(reference));
  return source && source !== 'history' ? '收藏自 · ' + labels[source] : '历史收藏';
}

export function useFavoriteOrigins() {
  const revision = favoriteOriginEpoch?.() ?? '';
  const owner = favoriteOriginOwner?.();
  const environment = getApiBaseUrl();
  const [snapshot, setSnapshot] = useState<{ owner: string; environment?: string; revision: string; origins: Origins }>();
  useEffect(() => {
    if (!owner) return;
    let epoch = 0;
    const refresh = () => {
      const request = ++epoch;
      void readFavoriteOrigins(owner).catch(() => empty).then(origins => {
        if (epoch === request) setSnapshot({ owner, environment, revision, origins });
      });
    };
    const unsubscribe = subscribeFavoriteOrigins(refresh);
    refresh();
    return () => { epoch++; unsubscribe(); };
  }, [owner, environment, revision]);
  if (!owner) return empty;
  return snapshot && snapshot.owner === owner && snapshot.environment === environment && snapshot.revision === revision
    ? snapshot.origins : undefined;
}

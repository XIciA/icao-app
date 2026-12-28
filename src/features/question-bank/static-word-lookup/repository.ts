import staticLookupDataset from './data/dataset.json';
import { isWordLookupRelease, type WordLookupEntry, type WordLookupRelease } from '@icao/contracts';
import Storage from '@/platform/storage';
import { apiFetch, getApiBaseUrl } from '@/platform/api-client';
import { normalizeStaticLookupWord } from './normalize';

export type StaticWordLookupEntry = WordLookupEntry;
let staticEntries: WordLookupEntry[] = staticLookupDataset.entries;
let entries = new Map(staticEntries.map(entry => [entry.word, entry]));
const listeners = new Set<() => void>();
// All entries from the last deployed static snapshot are in the bundle.
// Revalidating its ETag avoids downloading it at launch, and prevents older
// on-disk definitions from replacing editorial corrections in this build.
const bundledBase = '090b317e0f39d79ea855253b3f72d3abeb042b48394d51df3ceb2370d1624c8e';
let checksum = bundledBase;
let source: string | undefined;
let running: { base: string | undefined; task: Promise<void> } | undefined;
let nextRefresh = 0;
let generation = 0;
let revision = 0;

function apply(release: WordLookupRelease) {
  if (release.checksum === checksum) return;
  const bundled = release.checksum === bundledBase;
  const next = new Map(staticLookupDataset.entries.map(entry => [entry.word, entry]));
  if (!bundled) for (const entry of release.entries) next.set(entry.word, entry);
  entries = next;
  staticEntries = bundled ? staticLookupDataset.entries : [...entries.values()];
  checksum = release.checksum;
  revision += 1;
  for (const listener of listeners) listener();
}

/** Optional content refresh: retain bundled/cached definitions through network or cache failures. */
export async function refreshStaticWordLookup({ background = false } = {}) {
  const base = getApiBaseUrl();
  if (running && running.base === base) return running.task;
  if (background && base === source && Date.now() < nextRefresh) return;
  const requested = ++generation;
  const current = () => generation === requested && base === getApiBaseUrl();
  nextRefresh = Date.now() + 15_000;
  const task = (async () => {
    const key = `icao.content.word-lookup.v1.${base}`;
    if (source !== base) {
      source = base; checksum = bundledBase;
      const hadLiveData = staticEntries !== staticLookupDataset.entries;
      entries = new Map(staticLookupDataset.entries.map(entry => [entry.word, entry]));
      staticEntries = staticLookupDataset.entries;
      if (hadLiveData) { revision += 1; for (const listener of listeners) listener(); }
      try {
        const raw = await Storage.getItem(key);
        if (!current()) return;
        const cached: unknown = raw ? JSON.parse(raw) : undefined;
        if (isWordLookupRelease(cached)) apply(cached);
      } catch { /* Embedded definitions remain available. */ }
    }
    try {
      if (!current()) return;
      const response = await apiFetch('/v1/app-content/word-lookup', { headers: checksum ? { 'if-none-match': `"${checksum}"` } : {} });
      if (!current()) return;
      if (response.status === 304) { nextRefresh = Date.now() + 300_000; return; }
      if (!response.ok) return;
      const body = await response.json() as { data?: unknown };
      if (!current() || !isWordLookupRelease(body.data)) return;
      nextRefresh = Date.now() + 300_000;
      apply(body.data);
      await Storage.setItem(key, JSON.stringify(body.data)).catch(() => undefined);
    } catch { /* Offline lookup uses the last valid content. */ }
  })();
  running = { base, task };
  try { await task; } finally { if (running?.task === task) running = undefined; }
}

export function subscribeStaticWordLookup(listener: () => void) {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
export function staticWordLookupRevision() { return revision; }
export function findStaticWordLookup(value: string) {
  const word = normalizeStaticLookupWord(value.replace(/[‘ʼ]/g, "'").replace(/[‐‑]/g, '-'));
  if (!word) return undefined;
  const exact = entries.get(word);
  if (exact || !/[’']/.test(word)) return exact;
  return entries.get(word.replace(/’/g, "'")) ?? entries.get(word.replace(/'/g, '’'));
}
export function hasStaticWordLookup(value: string) { return Boolean(findStaticWordLookup(value)); }
export function getStaticWordLookupEntries() { return staticEntries; }

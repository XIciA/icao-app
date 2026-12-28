import type {
  ApiSuccessEnvelope,
  EditorialArticle,
  EditorialDetailResponse,
  EditorialListResponse,
  ResolvedResource,
} from '@icao/contracts';

import { Platform } from 'react-native';
import { apiFetch, getApiBaseUrl, parseApiErrorResponse } from '@/platform/api-client';
import Storage from '@/platform/storage';

const cacheScope = () => encodeURIComponent(editorialBaseUrl() ?? 'unconfigured');
const listCacheKey = () => `icao.editorial.v2.${cacheScope()}.list.resource`;
const detailCacheKey = (slug: string) => `icao.editorial.v2.${cacheScope()}.detail.${slug}`;
const assetCacheKey = (path: string) => `icao.editorial.v2.${cacheScope()}.asset.${path}`;

type Cached<T> = T & { cachedAt: string };
export type EditorialLoadSource = 'remote' | 'cache';
export type EditorialLoadResult<T> = {
  data: T;
  source: EditorialLoadSource;
  warning?: 'editorial_remote_unavailable';
  coverUrl?: string;
};

type Summary = EditorialListResponse['items'][number];
type Release = EditorialListResponse | EditorialDetailResponse;
const lists = new Map<string, Promise<EditorialLoadResult<EditorialListResponse>>>();
const details = new Map<string, Promise<EditorialLoadResult<EditorialDetailResponse>>>();
const covers = new Map<string, Promise<string>>();

// A cached directory may predate a download. Only a live result can establish
// withdrawal. This availability state is neither persisted nor shared by APIs.
let confirmed: { key: string; slugs: Set<string> } | undefined;
const removed = new Set<string>();
const listeners = new Set<() => void>();
export function subscribeEditorialAvailability(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
export function editorialWithdrawn(slug: string) {
  return removed.has(detailCacheKey(slug)) || (confirmed?.key === listCacheKey() && !confirmed.slugs.has(slug));
}
function publishAvailability() {
  for (const listener of listeners) listener();
}

function shared<T>(pending: Map<string, Promise<T>>, key: string, start: () => Promise<T>) {
  const running = pending.get(key);
  if (running) return running;
  const task = start().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

function previewBaseUrl() {
  return process.env.EXPO_PUBLIC_ICAO_EDITORIAL_PREVIEW_URL?.replace(/\/$/, '');
}

function editorialBaseUrl() {
  return previewBaseUrl() ?? getApiBaseUrl();
}

async function fetchEditorial(path: string, init: RequestInit) {
  const preview = previewBaseUrl();
  if (!preview) return apiFetch(path, init, 12_000);
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  return fetch(`${preview}${path}`, { ...init, headers });
}

async function readCache<T>(key: string, valid: (data: T) => boolean) {
  try {
    const raw = await Storage.getItem(key);
    if (!raw) return undefined;
    const value = JSON.parse(raw) as Cached<T>;
    if (valid(value)) return value;
  } catch { /* A corrupt or unavailable optional cache must not prevent a fetch. */ }
  return undefined;
}

async function writeCache<T>(key: string, value: T) {
  await Storage.setItem(key, JSON.stringify({ ...value, cachedAt: new Date().toISOString() })).catch(() => undefined);
}

const validSlug = (slug: string) => typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
const checksum = (value: string) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validRelease = (value: Release) => !!value && Number.isSafeInteger(value.version) && value.version > 0 && checksum(value.checksum);
const validSummary = (item: Summary) => !!item && validSlug(item.slug) && typeof item.title === 'string' &&
  Number.isSafeInteger(item.version) && typeof item.cover?.publicPath === 'string' &&
  item.cover.publicPath.startsWith('/editorial-assets/') && checksum(item.cover.checksum) &&
  Number.isSafeInteger(item.cover.sizeBytes) && item.cover.sizeBytes > 0;
const validList = (value: EditorialListResponse) => validRelease(value) && Array.isArray(value.items) &&
  value.items.every(item => validSummary(item) && item.channel === 'resource');

function validDetail(value: EditorialDetailResponse, slug: string) {
  if (!validRelease(value) || !validSummary(value.article) || value.article.slug !== slug) return false;
  const { blocks, sourceLinks } = value.article;
  return Array.isArray(blocks) && blocks.length > 0 && blocks.every(block => block && (
    block.type === 'list' ? Array.isArray(block.items) && block.items.every(item => typeof item === 'string')
      : ['paragraph', 'heading', 'callout'].includes(block.type) && typeof block.text === 'string'
  )) && Array.isArray(sourceLinks) && sourceLinks.every(link => link && typeof link.url === 'string');
}

// Public JSON is shared by API origin. Downloads, signed-in state and local paths
// must never be written into this cache or reused in a different account.
async function revalidate<T extends Release>(
  key: string, path: string, cached: T | undefined, valid: (data: T) => boolean,
): Promise<EditorialLoadResult<T>> {
  if (!editorialBaseUrl()) throw new Error('editorial_api_not_configured');
  // EdgeOne shares this repository. Its CORS allow-list permits If-None-Match,
  // but not a caller-provided Cache-Control, and does not expose the ETag header.
  const web = Platform.OS === 'web';
  const headers: Record<string, string> = web ? {} : { 'cache-control': 'no-cache' };
  if (cached) headers['if-none-match'] = `"${cached.checksum}"`;
  const response = await fetchEditorial(path, web ? { headers, cache: 'no-cache' } : { headers });
  const etag = response.headers?.get('etag');
  if (response.status === 304) {
    if (!cached || (!(web && !etag) && etag !== headers['if-none-match'])) throw new Error('invalid_editorial_304');
    return { data: cached, source: 'cache' };
  }
  if (!response.ok) {
    if ([401, 403, 404, 410].includes(response.status)) await Storage.removeItem(key).catch(() => undefined);
    throw await parseApiErrorResponse(response, 'editorial_http');
  }
  const { data } = await response.json() as ApiSuccessEnvelope<T>;
  if (response.status !== 200 || !valid(data) || (etag && etag !== `"${data.checksum}"`)) {
    throw new Error('invalid_editorial_response');
  }
  await writeCache(key, data);
  return { data, source: 'remote' };
}

function unavailable<T>(error: unknown, cached?: T): EditorialLoadResult<T> {
  const status = (error as { status?: number })?.status;
  if (!cached || (status && [401, 403, 404, 410].includes(status))) throw error;
  return { data: cached, source: 'cache', warning: 'editorial_remote_unavailable' };
}

export async function loadResourceEditorial(onCached?: (value: EditorialListResponse) => void) {
  const key = listCacheKey();
  const cached = await readCache(key, validList);
  if (cached) onCached?.(cached);
  try {
    return await shared(lists, key, async () => {
      const result = await revalidate(key, '/v1/editorial?channel=resource', cached, validList);
      if (key === listCacheKey()) {
        confirmed = { key, slugs: new Set(result.data.items.map(item => item.slug)) };
        for (const slug of confirmed.slugs) removed.delete(detailCacheKey(slug));
        publishAvailability();
      }
      return result;
    });
  } catch (error) {
    if (confirmed?.key === key) {
      confirmed = undefined;
      publishAvailability();
    }
    return unavailable<EditorialListResponse>(error, cached);
  }
}

async function requestArticle(slug: string, onCached?: (data: EditorialDetailResponse) => void) {
  if (!validSlug(slug)) throw new Error('invalid_editorial_slug');
  const key = detailCacheKey(slug);
  const valid = (data: EditorialDetailResponse) => validDetail(data, slug);
  const cached = await readCache(key, valid);
  if (cached) onCached?.(cached);
  return shared(details, key, async () => {
    try {
      const result = await revalidate(key, `/v1/editorial/${slug}`, cached, valid);
      if (removed.delete(key)) publishAvailability();
      return result;
    } catch (error) {
      if ([404, 410].includes((error as { status?: number })?.status ?? 0)) {
        removed.add(key);
        publishAvailability();
      }
      throw error;
    }
  });
}

/** A download needs a successful server response or an exact ETag revalidation. */
export async function loadFreshEditorialArticle(slug: string): Promise<EditorialDetailResponse> {
  if (Platform.OS === 'web') throw new Error('editorial_download_native_only');
  const { data } = await requestArticle(slug);
  return data;
}

export async function loadEditorialArticle(
  slug: string, onCached?: (value: EditorialDetailResponse) => void, accountId?: string | null,
): Promise<EditorialLoadResult<EditorialDetailResponse> | undefined> {
  if (!validSlug(slug)) throw new Error('invalid_editorial_slug');
  if (editorialWithdrawn(slug)) return undefined;
  if (Platform.OS !== 'web' && !previewBaseUrl() && accountId !== null) {
    // Only the native repository can reach the account-scoped download store.
    // Load it lazily to keep its import of loadFreshEditorialArticle acyclic.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const store = require('@/features/question-bank/downloads/discovery-offline') as typeof import('@/features/question-bank/downloads/discovery-offline');
    const saved = await store.readEditorialDownload(slug, accountId).catch(() => undefined);
    if (editorialWithdrawn(slug)) return undefined;
    if (saved && validDetail(saved, slug)) {
      const { coverUrl, ...data } = saved;
      return { source: 'cache', data, coverUrl };
    }
  }
  let cached: EditorialDetailResponse | undefined;
  try {
    return await requestArticle(slug, data => { cached = data; onCached?.(data); });
  } catch (error) {
    if ([404, 410].includes((error as {status?: number})?.status ?? 0)) return undefined;
    return unavailable(error, cached);
  }
}

export async function resolveEditorialCover(article: EditorialArticle | Summary) {
  const preview = previewBaseUrl();
  const { publicPath, checksum } = article.cover;
  if (preview) return `${preview}${publicPath}`;
  const key = assetCacheKey(publicPath);
  return shared(covers, key + '.' + checksum, async () => {
    const valid = (data: ResolvedResource) => data?.publicPath === publicPath && data.checksum === checksum && !!data.url;
    const cached = await readCache(key, valid);
    if (cached && Date.now() < Date.parse(cached.cachedAt) + cached.expiresIn * 1000 - 30_000) return cached.url;
    const response = await apiFetch(`/v1/resources/resolve?path=${encodeURIComponent(publicPath)}&checksum=${checksum}`, {}, 12_000);
    if (!response.ok) throw await parseApiErrorResponse(response, 'editorial_http');
    const { data } = await response.json() as ApiSuccessEnvelope<ResolvedResource>;
    if (!valid(data)) throw new Error('invalid_editorial_asset');
    await writeCache(key, data);
    return data.url;
  });
}

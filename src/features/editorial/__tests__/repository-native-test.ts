import { Platform } from 'react-native';
import { apiFetch, getApiBaseUrl } from '@/platform/api-client';
import Storage from '@/platform/storage';
import {
  editorialWithdrawn, loadEditorialArticle, loadFreshEditorialArticle, loadResourceEditorial, resolveEditorialCover,
  subscribeEditorialAvailability,
} from '../repository.native';

const mockReadDownload = jest.fn();
jest.mock('@/features/question-bank/downloads/discovery-offline', () => ({
  readEditorialDownload: (slug: string) => mockReadDownload(slug),
}));
jest.mock('@/platform/storage', () => ({ __esModule: true, default: {
  getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn(),
} }));
jest.mock('@/platform/api-client', () => ({
  getApiBaseUrl: jest.fn(), apiFetch: jest.fn(),
  parseApiErrorResponse: async ({ status }: Response) => Object.assign(new Error('editorial_http'), { status }),
}));

const request = jest.mocked(apiFetch);
const storage = new Map<string, string>();
const summary = {
  slug: 'test-article', id: 'resource-id', title: '文章', badge: '资料', summary: '摘要',
  category: 'planning', publishedAt: null, tags: [], channel: 'resource' as const, version: 4,
  cover: { alt: '', publicPath: '/editorial-assets/test-article/cover.jpg', width: 800 as const, height: 500 as const,
    mimeType: 'image/jpeg' as const, sizeBytes: 42, checksum: 'c'.repeat(64) },
};
const slug = summary.slug;
const release = { checksum: 'a'.repeat(64), version: 7 };
const article = { ...summary, blocks: [{ type: 'paragraph', text: '正文' }], sourceLinks: [] };
const detail = { ...release, article };
const list = { ...release, items: [summary] };
const etag = `"${release.checksum}"`;
function response(status = 200, data: unknown = detail, tag = etag): Response {
  return { status, ok: status === 200, json: async () => ({ data }),
    headers: new Headers({ etag: tag }) } as Response;
}

let origin = 0;
beforeEach(() => {
  jest.resetAllMocks();
  storage.clear();
  mockReadDownload.mockResolvedValue(undefined);
  jest.mocked(getApiBaseUrl).mockReturnValue('https://test-' + (++origin) + '.invalid');
  jest.mocked(Storage.getItem).mockImplementation(async key => storage.get(key) ?? null);
  jest.mocked(Storage.setItem).mockImplementation(async (key, value) => { storage.set(key, String(value)); });
  jest.mocked(Storage.removeItem).mockImplementation(async key => { storage.delete(key); });
});

it('opens a matching download without signing or contacting the server, but revalidates on a download request', async () => {
  mockReadDownload.mockResolvedValue({ ...detail, coverUrl: 'file:///offline/image.jpg' });
  await expect(loadEditorialArticle(slug)).resolves.toEqual({ data: detail, source: 'cache', coverUrl: 'file:///offline/image.jpg' });
  expect(request).not.toHaveBeenCalled();
  expect(storage.size).toBe(0);
  request.mockRejectedValue(new Error('offline'));
  await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('offline');
  expect(mockReadDownload).toHaveBeenCalledTimes(1);
});

it('never reuses a previous account’s download or resolves native files on web', async () => {
  request.mockResolvedValue(response());
  mockReadDownload.mockResolvedValueOnce({ ...detail, coverUrl: 'file:///account-a.jpg' });
  await expect(loadEditorialArticle(slug)).resolves.toMatchObject({ coverUrl: 'file:///account-a.jpg' });
  await expect(loadEditorialArticle(slug)).resolves.toMatchObject({ source: 'remote' });
  expect(mockReadDownload).toHaveBeenCalledTimes(2);
  const original = Platform.OS;
  try {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    await expect(loadEditorialArticle(slug)).resolves.toMatchObject({ source: 'remote' });
    expect(mockReadDownload).toHaveBeenCalledTimes(2);
    request.mockResolvedValueOnce(response(304, undefined, ''));
    await expect(loadEditorialArticle(slug)).resolves.toMatchObject({ source: 'cache' });
    expect(request).toHaveBeenLastCalledWith('/v1/editorial/test-article', {
      headers: { 'if-none-match': etag }, cache: 'no-cache',
    }, 12_000);
    await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('editorial_download_native_only');
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
  }
});

it('shows a valid cached article while refreshing and distinguishes a stale read from a fresh download', async () => {
  request.mockResolvedValueOnce(response());
  await loadFreshEditorialArticle(slug);
  const shown = jest.fn();
  request.mockRejectedValue(new Error('offline'));
  await expect(loadEditorialArticle(slug, shown)).resolves.toMatchObject({ source: 'cache', warning: 'editorial_remote_unavailable' });
  expect(shown).toHaveBeenCalledWith(expect.objectContaining(detail));
  await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('offline');
  request.mockResolvedValue(response(304));
  await expect(loadFreshEditorialArticle(slug)).resolves.toMatchObject(detail);
  expect(request).toHaveBeenLastCalledWith('/v1/editorial/test-article', { headers: {
    'if-none-match': etag, 'cache-control': 'no-cache',
  } }, 12_000);
});

it('rejects unsolicited and inconsistent ETags, malformed replies and wrong slugs', async () => {
  request.mockResolvedValueOnce(response(304)).mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response(304, null, '"wrong"')).mockResolvedValueOnce(response(200, detail, '"wrong"'))
    .mockResolvedValueOnce(response(200, { ...detail, article: { ...article, blocks: [{ type: 'list' }] } }))
    .mockResolvedValueOnce(response(200, { ...detail, article: { ...article, slug: 'other' } }));
  await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('invalid_editorial_304');
  await loadFreshEditorialArticle(slug);
  await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('invalid_editorial_304');
  for (let i = 0; i < 3; i++) await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('invalid_editorial_response');
  expect(Storage.setItem).toHaveBeenCalledTimes(1);
});

it.each([401, 403, 404, 410])('does not retain unavailable content after status %d', async status => {
  request.mockResolvedValueOnce(response()).mockResolvedValueOnce(response(status)).mockRejectedValue(new Error('offline'));
  await loadFreshEditorialArticle(slug);
  if (status === 404 || status === 410) await expect(loadEditorialArticle(slug)).resolves.toBeUndefined();
  else await expect(loadEditorialArticle(slug)).rejects.toMatchObject({ status });
  expect(storage.size).toBe(0);
  if (status === 404 || status === 410) await expect(loadEditorialArticle(slug)).resolves.toBeUndefined();
  else await expect(loadEditorialArticle(slug)).rejects.toThrow('offline');
});

it('shares concurrent matching requests without sharing state across API origins', async () => {
  request.mockResolvedValueOnce(response(200, list)).mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response(200, { ...summary.cover, url: 'https://assets.invalid/cover', expiresIn: 900 }));
  await Promise.all([loadResourceEditorial(), loadResourceEditorial()]);
  await Promise.all([loadFreshEditorialArticle(slug), loadFreshEditorialArticle(slug)]);
  await Promise.all([resolveEditorialCover(summary), resolveEditorialCover(summary)]);
  expect(request).toHaveBeenCalledTimes(3);
  const shown = jest.fn();
  request.mockRejectedValue(new Error('offline'));
  await expect(loadResourceEditorial(shown)).resolves.toMatchObject({ data: list, warning: 'editorial_remote_unavailable' });
  expect(shown).toHaveBeenCalledWith(expect.objectContaining(list));
  jest.mocked(getApiBaseUrl).mockReturnValue('https://other.invalid');
  await expect(loadResourceEditorial()).rejects.toThrow('offline');
  await expect(loadFreshEditorialArticle(slug)).rejects.toThrow('offline');
});

it('blocks an offline copy after a live removal, but not based on an unconfirmed cached list', async () => {
  const notify = jest.fn();
  const unsubscribe = subscribeEditorialAvailability(notify);
  mockReadDownload.mockResolvedValue(detail);
  request.mockResolvedValueOnce(response(200, { ...release, items: [] }));
  await loadResourceEditorial();
  expect(notify).toHaveBeenCalled();
  expect(editorialWithdrawn(slug)).toBe(true);
  await expect(loadEditorialArticle(slug)).resolves.toBeUndefined();
  expect(mockReadDownload).not.toHaveBeenCalled();
  request.mockRejectedValueOnce(new Error('offline'));
  await expect(loadResourceEditorial()).resolves.toMatchObject({ warning: 'editorial_remote_unavailable' });
  await expect(loadEditorialArticle(slug)).resolves.toMatchObject({ data: detail, source: 'cache' });
  request.mockResolvedValueOnce(response(304));
  await loadResourceEditorial();
  await expect(loadEditorialArticle(slug)).resolves.toBeUndefined();
  request.mockResolvedValueOnce(response(200, list));
  await loadResourceEditorial();
  await expect(loadEditorialArticle(slug)).resolves.toMatchObject({ data: detail, source: 'cache' });
  unsubscribe();
});

it('rechecks withdrawal after waiting for the native file', async () => {
  let finish!: (value: typeof detail) => void;
  mockReadDownload.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const reading = loadEditorialArticle(slug);
  request.mockResolvedValueOnce(response(200, { ...release, items: [] }));
  await loadResourceEditorial();
  finish(detail);
  await expect(reading).resolves.toBeUndefined();
});

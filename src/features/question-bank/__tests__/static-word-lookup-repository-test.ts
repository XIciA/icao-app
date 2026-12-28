import { apiFetch } from '@/platform/api-client';
import storage from '@/platform/storage';
import { refreshStaticWordLookup, subscribeStaticWordLookup, findStaticWordLookup, hasStaticWordLookup } from '../static-word-lookup/repository';

describe('static word lookup repository', () => {
  it('matches editorial quote and hyphen variants without changing canonical keys', () => {
    expect(findStaticWordLookup('radar’s')?.word).toBe("radar's");
    expect(findStaticWordLookup('go‑around')?.word).toBe('go-around');
  });

  it('returns the approved local descent entry with a single US IPA', () => {
    expect(findStaticWordLookup('descent,')).toEqual({
      word: 'descent',
      ipa: '/dɪˈsent/',
      aviationMeaning: 'n. 下降',
      generalMeaning: 'n. 斜坡；恶化；沦落；血统',
    });
    expect(hasStaticWordLookup('A320')).toBe(false);
  });
});

jest.mock('@/platform/api-client', () => ({ apiFetch: jest.fn(), getApiBaseUrl: () => 'https://dictionary.test' }));
jest.mock('@/platform/storage', () => ({ __esModule: true, default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) } }));

it('refreshes definitions, persists them for offline startup, and retains the bundle after an older API response', async () => {
  const changed = jest.fn(); const unsubscribe = subscribeStaticWordLookup(changed);
  const entry = { word: 'newword', ipa: '/njuːwɜːd/', aviationMeaning: 'n. 测试新增词', generalMeaning: 'n. 测试新增词' };
  jest.mocked(apiFetch).mockResolvedValueOnce({ ok: false, status: 404 } as Response);
  await refreshStaticWordLookup();
  expect(findStaticWordLookup('descent')).toBeDefined();
  jest.mocked(apiFetch).mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { checksum: 'a'.repeat(64), entries: [entry] } }) } as Response);
  await refreshStaticWordLookup();
  expect(findStaticWordLookup('newword')).toEqual(entry);
  expect(storage.setItem).toHaveBeenCalledWith(expect.stringContaining('https://dictionary.test'), expect.stringContaining('newword'));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(findStaticWordLookup('descent')).toBeDefined();
  unsubscribe();
});

it('restores a downloaded definition after restart without network access', async () => {
  let cached: string | null = null;
  const entry = { word: 'offlineflightword', ipa: '/flaɪt/', aviationMeaning: 'n. 离线测试词', generalMeaning: 'n. 离线测试词' };
  jest.mocked(storage.getItem).mockImplementation(async () => cached);
  jest.mocked(storage.setItem).mockImplementation(async (_key, value) => { cached = typeof value === 'string' ? value : null; });
  jest.mocked(apiFetch).mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { checksum: 'b'.repeat(64), entries: [entry] } }) } as Response);
  await refreshStaticWordLookup();
  expect(cached).toContain('offlineflightword');
  let restarted!: typeof import('../static-word-lookup/repository');
  jest.isolateModules(() => { restarted = jest.requireActual('../static-word-lookup/repository'); });
  expect(restarted.findStaticWordLookup('offlineflightword')).toBeUndefined();
  jest.mocked(apiFetch).mockRejectedValueOnce(new Error('offline'));
  await restarted.refreshStaticWordLookup();
  expect(restarted.findStaticWordLookup('offlineflightword')).toEqual(entry);
  expect(restarted.findStaticWordLookup('descent')).toBeDefined();
});

it('coalesces background refreshes when multiple lookup surfaces open in succession', async () => {
  jest.mocked(apiFetch).mockReset().mockResolvedValue({ ok: false, status: 304 } as Response);
  await Promise.all([refreshStaticWordLookup(), refreshStaticWordLookup()]);
  await refreshStaticWordLookup({ background: true });
  expect(apiFetch).toHaveBeenCalledTimes(1);
  await refreshStaticWordLookup();
  expect(apiFetch).toHaveBeenCalledTimes(2);
});

it('keeps bundled corrections when a prior client cached the old server snapshot', async () => {
  const checksum = '090b317e0f39d79ea855253b3f72d3abeb042b48394d51df3ceb2370d1624c8e';
  let repo!: typeof import('../static-word-lookup/repository');
  jest.isolateModules(() => { repo = jest.requireActual('../static-word-lookup/repository'); });
  const current = repo.findStaticWordLookup('descent')!;
  const old = { ...current, aviationMeaning: 'n. 旧释义' };
  jest.mocked(storage.getItem).mockResolvedValue(JSON.stringify({ checksum, entries: [old] }));
  jest.mocked(apiFetch).mockReset().mockResolvedValueOnce({ status: 304 } as Response);
  await repo.refreshStaticWordLookup();
  expect(apiFetch).toHaveBeenCalledWith('/v1/app-content/word-lookup', { headers: { 'if-none-match': '"'+checksum+'"' } });
  expect(repo.findStaticWordLookup('descent')).toEqual(current);
  const publish = (hash: string) => jest.mocked(apiFetch).mockResolvedValueOnce({
    ok: true, status: 200, json: async () => ({ data: { checksum: hash, entries: [old] } }),
  } as Response);
  publish('e'.repeat(64));
  await repo.refreshStaticWordLookup();
  expect(repo.findStaticWordLookup('descent')).toEqual(old);
  publish(checksum);
  await repo.refreshStaticWordLookup();
  expect(repo.findStaticWordLookup('descent')).toEqual(current);
});

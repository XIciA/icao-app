import { Linking, Platform } from 'react-native';
import { checkAppUpdate, dismissAppUpdate, openAppUpdate, resetAppUpdateSessionForTests } from '../app-updates.native';

const mockStorage = new Map<string, string>();
const mockFetch = jest.fn();
let mockDistribution = 'sandbox';
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.1.2', nativeBuildVersion: '100' }));
jest.mock('@icao/distribution-environment', () => ({ getIcaoDistributionEnvironment: () => mockDistribution }));
jest.mock('@/platform/storage', () => ({ getItem: async (key: string) => mockStorage.get(key) ?? null, setItem: async (key: string, value: string) => { mockStorage.set(key, value); } }));
jest.mock('@/platform/api-client', () => ({ withApiRequestTimeout: (action: (signal: AbortSignal) => unknown) => action(new AbortController().signal) }));
const release = { channel: 'ios-testflight' as const, version: '1.1.3', build: 101, available: true as const, notes: '改进学习体验', publishedAt: '2026-09-23T00:00:00Z', url: 'https://testflight.apple.com/join/ABC123' };
const response = () => ({ ok: true, json: async () => ({ schemaVersion: 1, releases: [release] }) });
const originalFetch = global.fetch;
const originalOS = Platform.OS;
beforeEach(() => { resetAppUpdateSessionForTests(); mockStorage.clear(); mockFetch.mockReset().mockResolvedValue(response()); global.fetch = mockFetch; mockDistribution = 'sandbox'; Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' }); });
afterAll(() => { global.fetch = originalFetch; Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS }); });
it('uses the installed distribution channel, throttles automatic checks, and lets manual checks through', async () => {
  expect(await checkAppUpdate()).toEqual(release);
  expect(await checkAppUpdate()).toEqual(release); expect(mockFetch).toHaveBeenCalledTimes(1); // Deferred presentation retains the candidate.
  expect(await checkAppUpdate(true)).toEqual(release);
  mockDistribution = 'production';
  expect(await checkAppUpdate(true)).toBeUndefined();
});
it('does not keep retrying an unavailable manifest on every foreground transition', async () => {
  mockFetch.mockRejectedValueOnce(new Error('offline'));
  await expect(checkAppUpdate()).rejects.toThrow('offline');
  expect(await checkAppUpdate()).toBeUndefined(); expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(await checkAppUpdate(true)).toEqual(release);
});
it('honours dismissal for automatic prompts while manual checks still offer that version', async () => {
  await dismissAppUpdate(release);
  expect(await checkAppUpdate()).toBeUndefined();
  expect(await checkAppUpdate(true)).toEqual(release);
});
it('shares an in-flight fetch and performs no native update checks on web', async () => {
  const [a, b] = await Promise.all([checkAppUpdate(true), checkAppUpdate(true)]);
  expect(a).toEqual(release); expect(b).toEqual(release); expect(mockFetch).toHaveBeenCalledTimes(1);
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  expect(await checkAppUpdate(true)).toBeUndefined(); expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('opens the auto-download page only for official Android, preserving other channel URLs', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await openAppUpdate({ ...release, channel: 'android-apk', url: 'https://cloud.readyoufife.com/storage/v1/object/public/app-releases/android/app.apk' });
  expect(open).toHaveBeenLastCalledWith('https://readyoufife.com/download?android=auto');
  for (const channel of ['android-test', 'ios-app-store', 'ios-testflight'] as const) {
    await openAppUpdate({ ...release, channel });
    expect(open).toHaveBeenLastCalledWith(release.url);
  }
  open.mockRestore();
});

it('checks again after cold launch despite legacy persistent suppression and preserves the next release path', async () => {
  mockStorage.set('icao.app-update.last-check.v1', String(Date.now()));
  mockStorage.set('icao.app-update.dismissed.v1', JSON.stringify({key: 'ios-testflight:1.1.3:101'}));
  expect(await checkAppUpdate()).toEqual(release);
  await dismissAppUpdate(release);
  expect(await checkAppUpdate()).toBeUndefined();
  resetAppUpdateSessionForTests();
  expect(await checkAppUpdate()).toEqual(release);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});
it('retries transient failures after one minute, not a full day', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(100000);
  mockFetch.mockRejectedValueOnce(new Error('offline'));
  await expect(checkAppUpdate()).rejects.toThrow('offline');
  now.mockReturnValue(160001);
  expect(await checkAppUpdate()).toEqual(release);
  now.mockRestore();
});

it('offers Android updates on each cold launch without preventing continued use', async () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  const android = { ...release, channel: 'android-apk', url: 'https://cloud.readyoufife.com/storage/v1/object/public/app-releases/android/app.apk', sha256: 'a'.repeat(64), sizeBytes: 1234 };
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({schemaVersion: 1, releases: [android]}) });
  expect(await checkAppUpdate()).toEqual(android);
  await dismissAppUpdate(android as any); expect(await checkAppUpdate()).toBeUndefined();
  resetAppUpdateSessionForTests(); expect(await checkAppUpdate()).toEqual(android);
});

import { createHash } from 'node:crypto';
import Storage from '@/platform/storage';
import { currentVoiceCatalog, prepareVoiceCatalog, validVoiceRows } from '../voice-catalog';

const row = (letter: string) => letter.repeat(64) + 'a'.repeat(64) + '000011ee';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
jest.mock('../natural-voice-index.json', () => ({ revision: 'old', index: '0'.repeat(128) + '000011ee' }));
jest.mock('@/platform/storage', () => ({ getItem: jest.fn(), setItem: jest.fn(async () => {}) }));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'sha256' },
  digestStringAsync: async (_: string, text: string) => jest.requireActual<typeof import('node:crypto')>('node:crypto').createHash('sha256').update(text).digest('hex'),
}));

test('only accepts strictly ordered, positive-size fixed-width entries', () => {
  expect(validVoiceRows(row('1') + row('a'))).toBe(true);
  for (const text of ['', row('2') + row('1'), row('1') + row('1'), row('1').slice(1),
    row('z'), '0'.repeat(136), row('f').slice(0, 128) + 'ffffffff']) {
    expect(validVoiceRows(text)).toBe(false);
  }
});

test('uses offline copies immediately, skips corrupt updates, and activates new audio without a build', async () => {
  const saved = { ...process.env };
  const before = global.fetch;
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  const mockFetch = jest.fn();
  const response = (data: unknown) => ({ ok: true, headers: { get: () => null }, text: async () => JSON.stringify(data) });
  const settle = async () => { for (let j = 0; j < 30; j++) await Promise.resolve(); };
  try {
    global.fetch = mockFetch;
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'https://api.readyoufife.com';
    process.env.EXPO_PUBLIC_ICAO_DATA_ENVIRONMENT = 'testing';
    await prepareVoiceCatalog();
    expect(mockFetch).not.toHaveBeenCalled();
    process.env.EXPO_PUBLIC_ICAO_DATA_ENVIRONMENT = 'production';
    const offline = row('0') + row('1');
    const next = offline + row('3');
    const pointer = { revision: hash(next), count: 3 };
    jest.mocked(Storage.getItem).mockResolvedValueOnce(JSON.stringify({ index: offline, revision: hash(offline) }));
    mockFetch.mockResolvedValueOnce(response(pointer)).mockResolvedValueOnce(response(offline + row('2')));
    await Promise.all([prepareVoiceCatalog(), prepareVoiceCatalog()]);
    await settle();
    expect(currentVoiceCatalog().index).toBe(offline);
    expect(Storage.setItem).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    now.mockReturnValue(400_000);
    mockFetch.mockResolvedValueOnce(response(pointer)).mockResolvedValueOnce(response(next));
    await prepareVoiceCatalog();
    await settle();
    expect(currentVoiceCatalog().index).toBe(next);
    expect(Storage.setItem).toHaveBeenCalledTimes(1);
    await prepareVoiceCatalog();
    await settle();
    expect(mockFetch).toHaveBeenCalledTimes(4);
  } finally {
    now.mockRestore();
    process.env = saved;
    global.fetch = before;
  }
});

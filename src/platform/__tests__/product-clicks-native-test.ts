import { Platform } from 'react-native';
import {
  FEATURE_OPEN_CONTEXT_ALLOWLIST,
  LEGACY_FEATURE_OPEN_CONTEXTS,
  NEW_FEATURE_OPEN_CONTEXTS,
  normalizeProductClickContext,
  setClickStudyContext,
  trackProductClick,
  type ProductClick,
} from '../product-clicks.native';
import * as apiClient from '../api-client';

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => '11111111-1111-4111-8111-111111111111'),
}));

jest.mock('../api-client', () => ({
  apiAccessToken: jest.fn(),
  getApiBaseUrl: jest.fn(),
}));

const mockAccessToken = jest.mocked(apiClient.apiAccessToken);
const mockBaseUrl = jest.mocked(apiClient.getApiBaseUrl);
const originalFetch = global.fetch;

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('product-clicks.native', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'ios';
    setClickStudyContext('study');
    mockAccessToken.mockResolvedValue('test-access-token');
    mockBaseUrl.mockReturnValue('https://api.example.test');
    fetchMock.mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('accepts and normalizes all 12 new feature_open contexts across iOS, Android, and Web', () => {
    expect(NEW_FEATURE_OPEN_CONTEXTS).toEqual([
      'tools',
      'discover',
      'global-search',
      'atc-listen',
      'close-reading',
      'scenes900',
      'app-guide',
      'christmas',
      'resources',
      'hotspot',
      'radio',
      'vocab',
    ]);

    for (const ctx of NEW_FEATURE_OPEN_CONTEXTS) {
      expect(FEATURE_OPEN_CONTEXT_ALLOWLIST.has(ctx)).toBe(true);
      expect(normalizeProductClickContext('feature_open', ctx, 'ios')).toBe(`ios/${ctx}`);
      expect(normalizeProductClickContext('feature_open', ctx, 'android')).toBe(`android/${ctx}`);
      expect(normalizeProductClickContext('feature_open', ctx, 'web')).toBe(`web/${ctx}`);
      expect(normalizeProductClickContext('feature_open', ctx, null)).toBe(ctx);
      expect(normalizeProductClickContext('feature_open', ctx, 'macos')).toBe(ctx);
      expect(normalizeProductClickContext('feature_open', ctx.toUpperCase(), 'web')).toBe(`web/${ctx}`);
      expect(normalizeProductClickContext('feature_open', `web/${ctx}`, 'ios')).toBe(`web/${ctx}`);
    }
  });

  it('preserves all legacy feature_open contexts and legacy non-feature events', () => {
    for (const ctx of LEGACY_FEATURE_OPEN_CONTEXTS) {
      expect(normalizeProductClickContext('feature_open', ctx, 'ios')).toBe(`ios/${ctx}`);
    }

    const legacyCases: [ProductClick, string, string][] = [
      ['bank_open', 'listening', 'ios/listening'],
      ['bank_open', 'sentences900', 'ios/sentences900'],
      ['bank_open', 'radiotelephony', 'ios/radiotelephony'],
      ['bank_open', 'opi', 'ios/opi'],
      ['bank_open', 'storytelling', 'ios/storytelling'],
      ['audio_play', 'study', 'ios/study'],
      ['record', 'mock-exam', 'ios/mock-exam'],
      ['highlight', 'listening', 'ios/listening'],
      ['tag', 'opi', 'ios/opi'],
      ['dictionary', 'sentences900', 'ios/sentences900'],
      ['transcription', 'opi', 'ios/opi'],
      ['analysis', 'radiotelephony', 'ios/radiotelephony'],
      ['membership_open', 'profile', 'ios/profile'],
      ['purchase', 'membership_31d_v1', 'ios/membership_31d_v1'],
      ['audio_play', '', ''],
    ];

    for (const [event, context, expected] of legacyCases) {
      expect(normalizeProductClickContext(event, context, 'ios')).toBe(expected);
    }
  });

  it('rejects arbitrary text, raw user search queries, PII, and unknown feature_open contexts', async () => {
    const invalidFeatureInputs = [
      '',
      'unknown-page',
      'mayday fuel emergency',
      'global-search?q=mayday',
      'tools/subpage',
      'foo/tools',
      'web/ios/tools',
      '中文搜索词',
      'pilot@airline.com',
      '13800138000',
      '../secret',
      ' tools ',
    ];

    for (const input of invalidFeatureInputs) {
      expect(normalizeProductClickContext('feature_open', input, 'web')).toBeNull();
      trackProductClick('feature_open', input);
    }

    const invalidLegacyInputs = [
      'mayday fuel emergency',
      'listening?q=test',
      '中文输入',
      'user@example.com',
      '13800138000',
      'a//b',
      '../etc',
      'ios/',
    ];

    for (const input of invalidLegacyInputs) {
      expect(normalizeProductClickContext('bank_open', input, 'ios')).toBeNull();
      trackProductClick('bank_open', input);
    }

    await flushMicrotasks();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back setClickStudyContext to study when given raw user text', async () => {
    setClickStudyContext('radiotelephony');
    trackProductClick('audio_play');
    await flushMicrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(firstBody).toEqual([
      {
        id: '11111111-1111-4111-8111-111111111111',
        event: 'audio_play',
        context: 'ios/radiotelephony',
      },
    ]);

    setClickStudyContext('raw user answer text!');
    trackProductClick('record');
    await flushMicrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
    expect(secondBody[0].context).toBe('ios/study');
  });

  it('posts normalized channel-tagged payload to /v1/product-clicks and fails silently without auth', async () => {
    Platform.OS = 'web';
    trackProductClick('feature_open', 'atc-listen');
    await flushMicrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/v1/product-clicks',
      expect.objectContaining({
        method: 'POST',
        headers: {
          authorization: 'Bearer test-access-token',
          'content-type': 'application/json',
        },
      }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual([
      {
        id: '11111111-1111-4111-8111-111111111111',
        event: 'feature_open',
        context: 'web/atc-listen',
      },
    ]);

    fetchMock.mockClear();
    mockAccessToken.mockResolvedValue(undefined);
    trackProductClick('feature_open', 'close-reading');
    await flushMicrotasks();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

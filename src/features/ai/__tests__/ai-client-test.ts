const mockApiRequest = jest.fn();
const mockGetItem = jest.fn(async (_key: string) => null as string | null);
const mockRemoveItem = jest.fn(async (_key: string) => undefined);
const mockSetItem = jest.fn(async (_key: string, _value: string) => undefined);
const mockCreateAudioUploadForm = jest.fn();
let mockAccountId = 'account-a';
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => ({ accountId: mockAccountId, generation: 1, status: 'active', environment: 'sandbox' }),
  subscribeNativeCommerceEnvironment: () => () => undefined,
}));
const source = { bankId: 'radiotelephony' as const, categoryId: 'c', topicId: 't', version: 1, checksum: 'a'.repeat(64) };

jest.mock('@/platform/api-client', () => {
  const actual = jest.requireActual('@/platform/api-client');
  return {
    ...actual,
    apiRequest: (...args: unknown[]) => mockApiRequest(...args),
  };
});

jest.mock('@/platform/audio-upload', () => ({
  createAudioUploadForm: (...args: unknown[]) => mockCreateAudioUploadForm(...args),
}));

jest.mock('@/platform/storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItem(key),
    removeItem: (key: string) => mockRemoveItem(key),
    setItem: (key: string, value: string) => mockSetItem(key, value),
  },
}));

describe('Native AI client failure handling', () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_ICAO_API_URL;

  beforeEach(() => {
    jest.resetModules();
    mockAccountId = 'account-a';
    mockApiRequest.mockReset();
    mockGetItem.mockReset();
    mockGetItem.mockResolvedValue(null);
    mockRemoveItem.mockReset();
    mockRemoveItem.mockResolvedValue(undefined);
    mockSetItem.mockClear();
    mockCreateAudioUploadForm.mockReset();
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'https://api.example.test';
    const api = jest.requireActual('@/platform/api-client') as typeof import('@/platform/api-client');
    api.setApiAccessTokenProvider(async () => 'test-access-token');
  });

  afterEach(() => {
    jest.useRealTimers();
    process.env.EXPO_PUBLIC_ICAO_API_URL = originalApiUrl;
    const api = jest.requireActual('@/platform/api-client') as typeof import('@/platform/api-client');
    api.setApiAccessTokenProvider(undefined);
  });

  function client() {
    return jest.requireActual('@/features/ai/ai-client.native') as typeof import('@/features/ai/ai-client.native');
  }

  it('does not silently accept or retry when another device has revoked consent', async () => {
    const { ApiClientError } = jest.requireActual('@/platform/api-client') as typeof import('@/platform/api-client');
    mockApiRequest.mockRejectedValueOnce(new ApiClientError('ai_consent_required', 428, 'request-consent-1'));

    await expect(client().reviewLearningAnswer({
      source, questionId: 'question-1', transcript: 'Ready.',
    })).rejects.toMatchObject({ code: 'ai_consent_required', requestId: 'request-consent-1' });

    expect(mockApiRequest).toHaveBeenCalledTimes(1);
    expect(mockApiRequest).not.toHaveBeenCalledWith('/v1/ai/consent', expect.objectContaining({ method: 'POST' }));
    expect(mockRemoveItem).toHaveBeenCalledWith('icao.ai.consent.ai-learning-privacy-v5.https%3A%2F%2Fapi.example.test.account-a');
  });

  it('treats the server as authoritative when this device has an old accepted cache', async () => {
    mockGetItem.mockResolvedValue('accepted');
    mockApiRequest.mockResolvedValueOnce({
      accepted: false,
      policyVersion: 'ai-learning-privacy-v5',
    });

    await expect(client().getCachedAiConsentHint()).resolves.toBe(true);
    await expect(client().hasAiConsent()).resolves.toBe(false);

    expect(mockApiRequest).toHaveBeenCalledWith('/v1/ai/consent', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(mockRemoveItem).toHaveBeenCalledWith('icao.ai.consent.ai-learning-privacy-v5.https%3A%2F%2Fapi.example.test.account-a');
  });

  it('does not carry consent from the previous account after an account switch', async () => {
    mockApiRequest
      .mockResolvedValueOnce({ accepted: true, policyVersion: 'ai-learning-privacy-v5', acceptedAt: '2026-08-14T00:00:00.000Z' })
      .mockResolvedValueOnce({ accepted: false, policyVersion: 'ai-learning-privacy-v5' });

    await expect(client().hasAiConsent()).resolves.toBe(true);
    mockAccountId = 'account-b';
    await expect(client().hasAiConsent()).resolves.toBe(false);
    expect(mockRemoveItem).toHaveBeenCalledWith(expect.stringContaining('.account-b'));

    expect(mockSetItem).toHaveBeenCalledTimes(1);
    expect(mockRemoveItem).toHaveBeenCalledTimes(1);
  });

  it('rejects an accepted status for a superseded policy version', async () => {
    mockApiRequest.mockResolvedValueOnce({
      accepted: true,
      policyVersion: 'ai-learning-privacy-v4',
      acceptedAt: '2026-08-14T00:00:00.000Z',
    });

    await expect(client().hasAiConsent()).resolves.toBe(false);
    expect(mockSetItem).not.toHaveBeenCalled();
    expect(mockRemoveItem).toHaveBeenCalledTimes(1);
  });

  it('uses a short-lived explicit-flow challenge after the user accepts', async () => {
    mockApiRequest
      .mockResolvedValueOnce({
        challenge: 'explicit-consent-challenge-token-1234567890',
        expiresAt: '2026-08-25T00:05:00.000Z',
        flowRevision: 'native-explicit-consent-v2',
        policyVersion: 'ai-learning-privacy-v5',
      })
      .mockResolvedValueOnce({
        acceptedAt: '2026-08-25T00:00:00.000Z',
        policyVersion: 'ai-learning-privacy-v5',
      });

    await client().acceptAiConsent();

    expect(mockApiRequest).toHaveBeenNthCalledWith(1, '/v1/ai/consent/challenge', expect.objectContaining({
      body: JSON.stringify({
        policyVersion: 'ai-learning-privacy-v5',
        flowRevision: 'native-explicit-consent-v2',
      }),
      method: 'POST',
    }));
    expect(mockApiRequest).toHaveBeenNthCalledWith(2, '/v1/ai/consent', expect.objectContaining({
      body: JSON.stringify({
        accepted: true,
        policyVersion: 'ai-learning-privacy-v5',
        flowRevision: 'native-explicit-consent-v2',
        challenge: 'explicit-consent-challenge-token-1234567890',
      }),
      method: 'POST',
    }));
    expect(mockSetItem).toHaveBeenCalledWith('icao.ai.consent.ai-learning-privacy-v5.https%3A%2F%2Fapi.example.test.account-a', 'accepted');
  });

  it('does not retry a potentially chargeable upstream failure', async () => {
    const { ApiClientError } = jest.requireActual('@/platform/api-client') as typeof import('@/platform/api-client');
    mockApiRequest.mockRejectedValueOnce(new ApiClientError('ai_upstream_limited', 503, 'request-limited-1'));

    await expect(client().reviewLearningAnswer({
      source, questionId: 'question-2', transcript: 'Ready.',
    })).rejects.toMatchObject({
      capability: 'grammar', code: 'ai_upstream_limited', requestId: 'request-limited-1', retryable: true,
    });
    expect(mockApiRequest).toHaveBeenCalledTimes(1);
  });

  it('forwards an external cancellation signal to the native review request', async () => {
    mockApiRequest.mockResolvedValueOnce({
      grammar: { correctedText: 'Ready.', issues: [] },
      promptVersion: 'deepseek-review:v1',
    });
    const controller = new AbortController();

    await client().reviewLearningAnswer({
      source, questionId: 'question-signal', transcript: 'Ready.',
    }, controller.signal, '81000000-0000-4000-8000-000000000001');

    expect(mockApiRequest).toHaveBeenCalledWith('/v1/ai/learning-review', expect.objectContaining({
      headers: expect.objectContaining({ 'x-ai-operation-id': '81000000-0000-4000-8000-000000000001' }),
      signal: expect.any(AbortSignal),
    }), 150_000);
  });

  it('uploads only audio, its exact source, and optional exam binding for a spoken answer', async () => {
    const form = { append: jest.fn() };
    const send = jest.fn(async () => ({ ok: true, json: async () => ({ data: { transcript: 'Original words.' } }) }));
    mockCreateAudioUploadForm.mockResolvedValue({ form, fetch: send });
    const mock = { sessionId: 's', itemId: 'i', recordingId: 'r' };
    await client().reviewLearningAnswer({ source, questionId: 'q', recordingUri: 'file:///answer.m4a', mock });
    expect(mockCreateAudioUploadForm).toHaveBeenCalledWith('file:///answer.m4a', {
      source: JSON.stringify(source), questionId: 'q', mock: JSON.stringify(mock),
    });
    expect(send).toHaveBeenCalledWith(expect.stringContaining('/v1/ai/learning-review'), expect.objectContaining({ method: 'POST' }));
    expect(form.append).not.toHaveBeenCalled();
    await expect(client().reviewLearningAnswer({ source, questionId: 'q', recordingUri: 'file:///answer.m4a', transcript: 'Edit' })).rejects.toThrow('ai_invalid_answer');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('reads verified prices and charges 900 text at the recording rate', async () => {
    const costs = { transcription: 9, grammar_correction: 2, opi_refinement: 3, transcription_grammar: 11, transcription_opi: 12 };
    const quote = { accountId: 'account-a', environment: 'sandbox', available: 35, costs, ruleVersion: '1' };
    mockApiRequest.mockResolvedValueOnce(quote).mockResolvedValueOnce({ ...quote, accountId: 'account-b' });
    await expect(client().getLearningReviewPricing()).resolves.toEqual(quote);
    await expect(client().getLearningReviewPricing()).rejects.toThrow('ai_pricing_unavailable');
    const price = client().learningReviewCost;
    expect(['text', 'audio'].map(basis => price(costs, 'sentences900', basis as 'audio' | 'text'))).toEqual([9, 9]);
    expect(price(costs, 'storytelling', 'audio')).toBe(11);
    expect(price(costs, 'radiotelephony', 'text')).toBe(2);
    expect(price(costs, 'opi', 'text')).toBe(3);
    expect(price(costs, 'opi', 'audio')).toBe(12);
  });

  it('allows ASR its bounded 90 second request window', async () => {
    jest.useFakeTimers();
    const uploadFetch = jest.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }));
    mockCreateAudioUploadForm.mockResolvedValue({ form: {} as FormData, fetch: uploadFetch });

    const controller = new AbortController();
    const pending = client().transcribePracticeRecording(
      'file:///recording.m4a',
      controller.signal,
      '81000000-0000-4000-8000-000000000002',
    );
    const observed = expect(pending).rejects.toMatchObject({
      capability: 'transcribe',
      code: 'ai_timeout',
      retryable: true,
    });

    await jest.advanceTimersByTimeAsync(90_001);
    await observed;
    expect(uploadFetch).toHaveBeenCalledTimes(1);
    expect(uploadFetch).toHaveBeenCalledWith(expect.stringContaining('/v1/ai/practice-transcribe'), expect.objectContaining({
      headers: expect.objectContaining({ 'x-ai-operation-id': '81000000-0000-4000-8000-000000000002' }),
    }));
  });
});

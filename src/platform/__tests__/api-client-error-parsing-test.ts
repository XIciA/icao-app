const mockFetch = jest.fn();

describe('API client primitive JSON and error envelope parsing', () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_ICAO_API_URL;

  beforeEach(() => {
    jest.resetModules();
    mockFetch.mockReset();
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'https://api.example.test';
    globalThis.fetch = mockFetch;
  });

  afterEach(() => {
    process.env.EXPO_PUBLIC_ICAO_API_URL = originalApiUrl;
  });

  it.each([
    'plain string body',
    123,
    true,
    null,
    ['unexpected-array'],
  ])('handles primitive or array JSON %p safely on non-OK and OK responses in native api-client', async (payload) => {
    const { ApiClientError, apiRequest, apiRequestWithAccessToken, parseApiErrorResponse } = jest.requireActual('@/platform/api-client') as typeof import('@/platform/api-client');

    const errorResponse = {
      ok: false,
      status: 502,
      headers: { get: () => '15' },
      json: async () => payload,
    } as unknown as Response;

    await expect(parseApiErrorResponse(errorResponse, 'test_http')).resolves.toMatchObject({
      code: 'test_http_502',
      status: 502,
      retryAfterSeconds: 15,
    });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      headers: { get: () => null },
      json: async () => payload,
    } as unknown as Response);
    await expect(apiRequest('/v1/test')).rejects.toMatchObject({
      code: 'api_http_502',
      status: 502,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => payload,
    } as unknown as Response);
    await expect(apiRequestWithAccessToken('/v1/test', 'token')).rejects.toBeInstanceOf(ApiClientError);
  });

  it.each([
    'plain string body',
    123,
    true,
    null,
    ['unexpected-array'],
  ])('handles primitive or array JSON %p safely in web api-client', async (payload) => {
    jest.doMock('@/config/web-runtime', () => ({ isEdgeOneProductionWeb: () => true }));
    const { ApiClientError, apiRequest, parseApiErrorResponse } = jest.requireActual('@/platform/api-client.web') as typeof import('@/platform/api-client.web');

    const errorResponse = {
      ok: false,
      status: 502,
      headers: { get: () => '20' },
      json: async () => payload,
    } as unknown as Response;

    await expect(parseApiErrorResponse(errorResponse, 'web_http')).resolves.toMatchObject({
      code: 'web_http_502',
      status: 502,
      retryAfterSeconds: 20,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => payload,
    } as unknown as Response);
    await expect(apiRequest('/v1/test')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('classifies media_upload_busy as retryable service busy with or without HTTP 503 status', async () => {
    const { ApiClientError } = jest.requireActual('@/platform/api-client') as typeof import('@/platform/api-client');
    const { classifyRequestError } = jest.requireActual('@/platform/request-error') as typeof import('@/platform/request-error');

    expect(classifyRequestError(new ApiClientError('media_upload_busy', 503, 'req_media_1'))).toMatchObject({
      category: 'service',
      kind: 'service',
      action: 'retry',
      retryable: true,
      requestId: 'req_media_1',
    });

    expect(classifyRequestError(new Error('media_upload_busy'))).toMatchObject({
      category: 'service',
      kind: 'service',
      action: 'retry',
      retryable: true,
    });
  });
});

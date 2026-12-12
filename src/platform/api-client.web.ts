import type { ApiSuccessEnvelope } from '@icao/contracts';

import { isEdgeOneProductionWeb } from '@/config/web-runtime';

let accessTokenProvider: (() => Promise<string | undefined>) | undefined;
let accessTokenRefresher: (() => Promise<string | undefined>) | undefined;
let sessionInvalidatedHandler: (() => Promise<void> | void) | undefined;
let recentApiError: { code: string; requestId?: string; occurredAt: number } | undefined;

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly requestId?: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = 'ApiClientError';
  }
}

export function rememberApiError(code: string, status: number, requestId?: string, retryAfterSeconds?: number) {
  recentApiError = { code, requestId, occurredAt: Date.now() };
  return new ApiClientError(code, status, requestId, retryAfterSeconds);
}

export function getRecentApiError(maxAgeMilliseconds = 10 * 60 * 1_000) {
  if (!recentApiError || Date.now() - recentApiError.occurredAt > maxAgeMilliseconds) return undefined;
  return { code: recentApiError.code, requestId: recentApiError.requestId };
}

export function setApiAccessTokenProvider(provider: (() => Promise<string | undefined>) | undefined) {
  accessTokenProvider = provider;
}

export function setApiAuthRecovery(options?: {
  refresh: () => Promise<string | undefined>;
  onInvalidated: () => Promise<void> | void;
}) {
  accessTokenRefresher = options?.refresh;
  sessionInvalidatedHandler = options?.onInvalidated;
}

export function getApiBaseUrl() {
  if (isEdgeOneProductionWeb()) return process.env.EXPO_PUBLIC_ICAO_API_URL?.replace(/\/$/u, '');
  return '/api';
}

function route(path: string) {
  const routes: Record<string, string> = {
    '/v1/ai/consent': '/api/ai/consent',
    '/v1/ai/word-lookup': '/api/ai/word-lookup',
    '/v1/ai/grammar-review': '/api/ai/grammar-review',
    '/v1/ai/polish': '/api/ai/polish',
    '/v1/ai/transcribe': '/api/ai/transcribe',
  };
  return routes[path] ?? `/api/unavailable?path=${encodeURIComponent(path)}`;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function readEnvelopeError(body: unknown): {
  code?: string;
  requestId?: string;
  retryAfterSeconds?: number;
} | undefined {
  if (!isJsonRecord(body) || !('error' in body) || !isJsonRecord(body.error)) return undefined;
  const retryAfter = body.error.retryAfterSeconds;
  return {
    code: typeof body.error.code === 'string' && body.error.code ? body.error.code : undefined,
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
    retryAfterSeconds: typeof retryAfter === 'number' && Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter
      : undefined,
  };
}

export async function parseApiErrorResponse(response: Response, fallbackPrefix = 'api_http'): Promise<ApiClientError> {
  const body = await response.json().catch(() => undefined) as unknown;
  const headerRetryAfter = typeof response.headers?.get === 'function'
    ? Number(response.headers.get('retry-after') ?? '')
    : Number.NaN;
  const envelopeError = readEnvelopeError(body);
  const rawRetryAfter = envelopeError?.retryAfterSeconds !== undefined
    ? envelopeError.retryAfterSeconds
    : Number.isFinite(headerRetryAfter) && headerRetryAfter > 0
      ? headerRetryAfter
      : undefined;
  const code = envelopeError?.code ?? `${fallbackPrefix}_${response.status}`;
  const requestId = envelopeError?.requestId ?? (isJsonRecord(body) && typeof body.requestId === 'string' ? body.requestId : undefined);
  return rememberApiError(
    code,
    response.status,
    requestId,
    rawRetryAfter !== undefined ? Math.ceil(rawRetryAfter) : undefined,
  );
}

async function fetchOnce(path: string, init: RequestInit, token?: string) {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (isEdgeOneProductionWeb() && token) headers.set('authorization', `Bearer ${token}`);
  const controller = new AbortController();
  let abortSource: 'external' | 'timeout' | undefined;
  const abort = (source: 'external' | 'timeout') => {
    if (abortSource) return;
    abortSource = source;
    controller.abort();
  };
  const forwardExternalAbort = () => abort('external');
  const timeout = setTimeout(() => abort('timeout'), 45_000);
  if (init.signal?.aborted) forwardExternalAbort();
  else init.signal?.addEventListener('abort', forwardExternalAbort, { once: true });
  try {
    const baseUrl = getApiBaseUrl();
    if (!baseUrl) throw new Error('api_not_configured');
    return await fetch(isEdgeOneProductionWeb() ? `${baseUrl}${path}` : route(path), {
      ...init,
      credentials: isEdgeOneProductionWeb() ? 'omit' : 'include',
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (abortSource === 'timeout') {
      throw new ApiClientError('ai_timeout', 408);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener('abort', forwardExternalAbort);
  }
}

export async function apiFetch(path: string, init: RequestInit = {}) {
  let response = await fetchOnce(path, init, await accessTokenProvider?.());
  return recoverApiUnauthorized(response, (token) => fetchOnce(path, init, token));
}

export async function recoverApiUnauthorized(
  response: Response,
  retry: (token: string) => Promise<Response>,
) {
  if (response.status !== 401) return response;
  const refreshed = await accessTokenRefresher?.().catch(() => undefined);
  if (refreshed) response = await retry(refreshed);
  if (response.status === 401) await sessionInvalidatedHandler?.();
  return response;
}

export async function apiAccessToken() {
  return accessTokenProvider?.();
}

export async function invalidateApiSession() {
  await sessionInvalidatedHandler?.();
}

export async function apiRequest<T>(path: string, init: RequestInit = {}) {
  const response = await apiFetch(path, init);
  if (!response.ok) {
    throw await parseApiErrorResponse(response);
  }
  const body = await response.json().catch(() => undefined) as unknown;
  if (!isJsonRecord(body)) {
    throw rememberApiError(`api_http_${response.status}`, response.status);
  }
  const envelopeError = readEnvelopeError(body);
  if (envelopeError) {
    throw rememberApiError(
      envelopeError.code ?? `api_http_${response.status}`,
      response.status,
      envelopeError.requestId,
      envelopeError.retryAfterSeconds,
    );
  }
  if ('error' in body) {
    throw rememberApiError(
      `api_http_${response.status}`,
      response.status,
      typeof body.requestId === 'string' ? body.requestId : undefined,
    );
  }
  return (body as ApiSuccessEnvelope<T>).data;
}

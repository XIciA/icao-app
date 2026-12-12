import { ApiClientError, parseApiErrorResponse } from '../api-client';
import {
  classifyRequestError,
  formatInlineRequestError,
  isCancelledRequestError,
  isConfirmedMembershipError,
  requestErrorActionLabel,
  safeRequestId,
} from '../request-error';

describe('request-error classification and API error parsing', () => {
  it('classifies all nine error categories and unknown fallback accurately', () => {
    expect(classifyRequestError(new ApiClientError('invalid_session', 401, 'req-1'))).toMatchObject({
      category: 'auth-expired',
      kind: 'login',
      action: 'login',
      retryable: false,
      requestId: 'req-1',
    });

    expect(classifyRequestError(new ApiClientError('membership_required', 403, 'req-2'))).toMatchObject({
      category: 'membership-required',
      kind: 'membership',
      action: 'membership',
      retryable: false,
      requestId: 'req-2',
    });

    expect(classifyRequestError(new ApiClientError('forbidden_role', 403, 'req-3'))).toMatchObject({
      category: 'permission-denied',
      kind: 'permission',
      action: 'none',
      retryable: false,
      requestId: 'req-3',
    });

    expect(classifyRequestError(new ApiClientError('ai_rate_limited', 429, 'req-4', 12))).toMatchObject({
      category: 'rate-limited',
      kind: 'rate-limit',
      action: 'retry',
      retryable: true,
      retryAfterSeconds: 12,
      requestId: 'req-4',
    });
    expect(classifyRequestError(new ApiClientError('ai_rate_limited', 429, 'req-4', 12)).description).toContain('12 秒');

    expect(classifyRequestError(new TypeError('Network request failed'))).toMatchObject({
      category: 'network',
      kind: 'network',
      action: 'retry',
      retryable: true,
    });
    expect(classifyRequestError(new ApiClientError('ai_timeout', 408))).toMatchObject({
      category: 'network',
      kind: 'network',
      action: 'retry',
      retryable: true,
    });

    expect(classifyRequestError(new ApiClientError('internal_error', 503, 'req-5'))).toMatchObject({
      category: 'service',
      kind: 'service',
      action: 'retry',
      retryable: true,
      requestId: 'req-5',
    });

    expect(classifyRequestError(new ApiClientError('hotspot_not_found', 404, 'req-6'))).toMatchObject({
      category: 'not-found',
      kind: 'unavailable',
      action: 'none',
      retryable: false,
      requestId: 'req-6',
    });
    expect(classifyRequestError({ status: 410 })).toMatchObject({
      category: 'not-found',
      kind: 'unavailable',
      action: 'none',
      retryable: false,
    });

    expect(classifyRequestError(new ApiClientError('offline_content_missing', 0))).toMatchObject({
      category: 'offline-content',
      kind: 'download',
      action: 'download',
      retryable: false,
    });
    expect(classifyRequestError(new ApiClientError('offline_authorization_required', 0))).toMatchObject({
      category: 'offline-content',
      kind: 'verification',
      action: 'retry',
      retryable: true,
    });

    const abortError = new Error('Aborted');
    abortError.name = 'AbortError';
    expect(isCancelledRequestError(abortError)).toBe(true);
    expect(classifyRequestError(abortError)).toMatchObject({
      category: 'cancelled',
      action: 'none',
      retryable: false,
    });

    expect(classifyRequestError(new Error('unexpected failure'))).toMatchObject({
      category: 'unknown',
      kind: 'failure',
      action: 'retry',
      retryable: true,
    });
  });

  it('parses API error JSON envelopes, Retry-After headers, and invalid JSON fallbacks', async () => {
    const jsonResponse = {
      status: 429,
      headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '15' : null) },
      json: async () => ({
        requestId: 'req_rate_1',
        error: { code: 'feedback_rate_limited', message: 'too many', retryAfterSeconds: 9.2 },
      }),
    } as unknown as Response;
    const parsedJson = await parseApiErrorResponse(jsonResponse, 'fallback_http');
    expect(parsedJson).toBeInstanceOf(ApiClientError);
    expect(parsedJson.code).toBe('feedback_rate_limited');
    expect(parsedJson.status).toBe(429);
    expect(parsedJson.requestId).toBe('req_rate_1');
    expect(parsedJson.retryAfterSeconds).toBe(10);

    const headerFallbackResponse = {
      status: 429,
      headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '7' : null) },
      json: async () => {
        throw new SyntaxError('invalid json');
      },
    } as unknown as Response;
    const parsedFallback = await parseApiErrorResponse(headerFallbackResponse, 'vocabulary_http');
    expect(parsedFallback.code).toBe('vocabulary_http_429');
    expect(parsedFallback.status).toBe(429);
    expect(parsedFallback.retryAfterSeconds).toBe(7);
  });

  it('confirms membership only for explicit membership codes and never arbitrary 403', () => {
    expect(isConfirmedMembershipError({ code: 'membership_required', status: 403 })).toBe(true);
    expect(isConfirmedMembershipError({ code: 'voice_membership_required', status: 403 })).toBe(true);
    expect(isConfirmedMembershipError({ code: 'content_access_revoked', status: 403 })).toBe(false);
    expect(isConfirmedMembershipError({ status: 403 })).toBe(false);
  });

  it('validates safe request IDs and formats inline errors without leaking raw strings', () => {
    expect(safeRequestId({ requestId: 'req_ABC-123' })).toBe('req_ABC-123');
    expect(safeRequestId({ requestId: 'unsafe https://private.example/leak' })).toBeUndefined();

    expect(formatInlineRequestError(new ApiClientError('request_failed', 503), '兜底文案')).toBe(
      '服务暂时繁忙：服务暂时不可用，请稍后手动重试。',
    );
    expect(formatInlineRequestError(new Error('https://private.example/secret'), '兜底文案')).toBe('兜底文案');
    expect(formatInlineRequestError(new ApiClientError('request_aborted', 0), '兜底文案')).toBe('');

    expect(requestErrorActionLabel('login')).toBe('重新登录');
    expect(requestErrorActionLabel('membership')).toBe('查看会员');
    expect(requestErrorActionLabel('download')).toBe('前往下载管理');
    expect(requestErrorActionLabel('retry')).toBe('重试');
    expect(requestErrorActionLabel('none')).toBeUndefined();
  });
});

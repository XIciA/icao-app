import { contentFailure } from '../lib/content-failure';

it.each([
  [{ status: 401 }, 'login', 'login'],
  [{ code: 'membership_required', status: 403 }, 'membership', 'membership'],
  [{ status: 403 }, 'permission', 'none'],
  [{ code: 'content_access_revoked', status: 403 }, 'permission', 'none'],
  [{ status: 404 }, 'unavailable', 'none'],
  [{ status: 410 }, 'unavailable', 'none'],
  [{ status: 408 }, 'network', 'retry'],
  [{ code: 'ai_timeout' }, 'network', 'retry'],
  [{ status: 429 }, 'rate-limit', 'retry'],
  [{ status: 503 }, 'service', 'retry'],
  [new TypeError('Network request failed'), 'network', 'retry'],
  [{ code: 'offline_content_missing' }, 'download', 'download'],
])('keeps recovery actions tied to the confirmed error cause', (error, kind, action) => {
  expect(contentFailure(error)).toMatchObject({ kind, action });
});
it('does not guess an expired account from an unknown failure', () => {
  expect(contentFailure(new Error('unknown'))).toBeUndefined();
});

import { COMMERCE_ENVIRONMENT_HEADER } from '@icao/contracts';
import { apiRequest } from './api-client';
import {
  getNativeCommerceEnvironmentState,
  subscribeNativeCommerceEnvironment,
} from '@/features/native-commercial-testflight/commerce-environment.native';
export async function accountRequest<T>(
  path: string,
  init: Omit<RequestInit, 'body'> & { body?: unknown } = {},
): Promise<T> {
  const owner = getNativeCommerceEnvironmentState();
  const controller = new AbortController();
  const assertOwner = () => {
    const now = getNativeCommerceEnvironmentState();
    if (
      !owner.accountId ||
      now.accountId !== owner.accountId ||
      now.generation !== owner.generation ||
      now.status !== 'active'
    )
      throw new Error('request_aborted');
  };
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort, { once: true });
  if (init.signal?.aborted) abort();
  const unsubscribe = subscribeNativeCommerceEnvironment(() => {
    try {
      assertOwner();
    } catch {
      abort();
    }
  });
  try {
    assertOwner();
    const multipart = init.body instanceof FormData;
    const result = await apiRequest<T>(
      path,
      {
        ...init,
        body:
          init.body === undefined
            ? undefined
            : multipart
              ? (init.body as FormData)
              : JSON.stringify(init.body),
        headers: {
          [COMMERCE_ENVIRONMENT_HEADER]: owner.environment,
          ...(multipart || init.body === undefined
            ? {}
            : { 'content-type': 'application/json' }),
          ...init.headers,
        },
        signal: controller.signal,
      },
      path.endsWith('/analyze') ? 150000 : undefined,
    );
    assertOwner();
    if (controller.signal.aborted) throw new Error('request_aborted');
    return result;
  } finally {
    unsubscribe();
    init.signal?.removeEventListener('abort', abort);
  }
}

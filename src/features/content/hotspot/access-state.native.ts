import { classifyRequestError, safeRequestId } from '@/platform/request-error';

import type { QuestionBankStudyPackage } from '@/features/question-bank/types';
import type { OpiHotspotBrief, ResolvedOpiHotspotTopic } from './types';

type HotspotAccessFailureBase = {
  brief?: OpiHotspotBrief;
  requestId?: string;
};

export type HotspotAccessResult =
  | {
    status: 'ready';
    brief: OpiHotspotBrief;
    topics: ResolvedOpiHotspotTopic[];
    session: QuestionBankStudyPackage;
  }
  | (HotspotAccessFailureBase & { status: 'login-required' })
  | (HotspotAccessFailureBase & { status: 'membership-required' })
  | (HotspotAccessFailureBase & { status: 'permission-denied' })
  | (HotspotAccessFailureBase & { status: 'offline-authorization-expired' })
  | (HotspotAccessFailureBase & { status: 'rate-limited'; retryAfterSeconds?: number })
  | (HotspotAccessFailureBase & { status: 'not-found' })
  | (HotspotAccessFailureBase & { status: 'network-error' })
  | (HotspotAccessFailureBase & { status: 'service-error' })
  | (HotspotAccessFailureBase & { status: 'content-unavailable' });

export function safeHotspotRequestId(error: unknown) {
  return safeRequestId(error);
}

export function isHotspotNetworkFailure(error: unknown) {
  return classifyRequestError(error).category === 'network' || error instanceof TypeError;
}

export function classifyHotspotFailure(
  brief: OpiHotspotBrief | undefined,
  error: unknown,
): Exclude<HotspotAccessResult, { status: 'ready' }> {
  const classified = classifyRequestError(error);
  const requestId = classified.requestId ?? safeRequestId(error);
  const base = {
    ...(brief ? { brief } : {}),
    ...(requestId ? { requestId } : {}),
  };

  if (classified.category === 'network' || error instanceof TypeError) {
    return { status: 'network-error', ...base };
  }

  switch (classified.category) {
    case 'auth-expired':
      return { status: 'login-required', ...base };
    case 'membership-required':
      return { status: 'membership-required', ...base };
    case 'permission-denied':
      return { status: 'permission-denied', ...base };
    case 'rate-limited':
      return {
        status: 'rate-limited',
        ...base,
        ...(classified.retryAfterSeconds ? { retryAfterSeconds: classified.retryAfterSeconds } : {}),
      };
    case 'not-found':
      return { status: 'not-found', ...base };
    case 'service':
      return { status: 'service-error', ...base };
    case 'offline-content':
      if (classified.code === 'offline_authorization_required') {
        return { status: 'offline-authorization-expired', ...base };
      }
      return { status: 'content-unavailable', ...base };
    default:
      return { status: 'content-unavailable', ...base };
  }
}

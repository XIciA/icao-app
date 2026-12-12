export type RequestErrorCategory =
  | 'auth-expired'
  | 'membership-required'
  | 'permission-denied'
  | 'rate-limited'
  | 'network'
  | 'service'
  | 'not-found'
  | 'offline-content'
  | 'cancelled'
  | 'unknown';

export type RequestErrorAction = 'none' | 'retry' | 'login' | 'membership' | 'download';

export type RequestErrorStateKind =
  | 'login'
  | 'membership'
  | 'permission'
  | 'rate-limit'
  | 'network'
  | 'service'
  | 'unavailable'
  | 'download'
  | 'verification'
  | 'failure';

export type ClassifiedRequestError = {
  category: RequestErrorCategory;
  kind: RequestErrorStateKind;
  action: RequestErrorAction;
  title: string;
  description: string;
  retryable: boolean;
  requestId?: string;
  retryAfterSeconds?: number;
  code?: string;
  status?: number;
};

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/u;

const CANCELLED_CODES = new Set([
  'request_aborted',
  'ai_cancelled',
  'content_account_changed',
  'content_request_cancelled',
  'exam_draw_cancelled',
  'learning_owner_or_generation_changed',
  'commerce_operation_cancelled',
  'commerce_account_changed',
]);

const AUTH_EXPIRED_CODES = new Set([
  'unauthorized',
  'missing_bearer_token',
  'invalid_access_token',
  'invalid_session',
  'session_revoked',
  'invite_account_required',
  'auth_session_expired',
  'login_method_unlinked',
  'unsupported_auth_identity',
  'identity_account_conflict',
  'auth_request_not_completed',
]);

const MEMBERSHIP_REQUIRED_CODES = new Set([
  'membership_required',
  'voice_membership_required',
]);

const PERMISSION_DENIED_CODES = new Set([
  'sandbox_environment_not_authorized',
  'content_access_revoked',
  'voice_preview_not_enabled',
  'account_not_active',
]);

const RATE_LIMITED_CODES = new Set([
  'content_credential_rate_limited',
  'ai_rate_limited',
  'ai_upstream_limited',
  'account_deletion_status_rate_limited',
  'voice_service_busy',
  'invite_login_rate_limited',
  'phone_otp_rate_limited',
  'phone_binding_otp_rate_limited',
  'sms_rate_limited',
  'wechat_auth_rate_limited',
  'feedback_rate_limited',
]);

const NOT_FOUND_CODES = new Set([
  'hotspot_not_found',
  'hotspot_question_unavailable',
  'hotspot_topic_unavailable',
  'question_bank_not_found',
  'question_bank_topic_not_found',
  'invalid_question_bank',
  'invalid_question_bank_topic',
  'app_content_release_not_found',
  'editorial_not_found',
  'editorial_release_not_found',
  'resource_not_found',
  'feedback_not_found',
  'feedback_reply_not_found',
  'wechat_checkout_not_found',
  'shared_resource_not_found',
  'shared_recording_unavailable',
  'content_release_mismatch',
  'invalid_content_release',
  'invalid_content_scope',
  'account_deletion_job_not_found',
  'ai_operation_result_deleted',
]);

const NETWORK_CODES = new Set([
  'network_error',
  'network_unavailable',
  'network_failed',
  'request_timeout',
  'ai_timeout',
  'hotspot_directory_unavailable',
]);

const SERVICE_CODES = new Set([
  'internal_error',
  'database_unavailable',
  'resource_signing_failed',
  'content_credentials_unavailable',
  'download_resource_unavailable',
  'media_upload_busy',
  'phone_auth_unavailable',
  'voice_service_not_configured',
  'vocabulary_book_unavailable',
  'vocabulary_live_baseline_missing',
  'vocabulary_live_active_release_missing',
  'vocabulary_live_release_missing',
  'vocabulary_live_release_invalid',
  'editorial_release_invalid',
  'apple_commerce_unavailable',
  'wechat_pay_unavailable',
  'feedback_storage_failed',
  'ai_upstream_failed',
  'ai_upstream_auth_failed',
  'ai_upstream_balance_insufficient',
  'ai_not_configured',
  'api_not_configured',
  'editorial_api_not_configured',
  'vocabulary_api_unavailable',
]);

type ErrorFields = {
  code?: string;
  status?: number;
  requestId?: string;
  retryAfterSeconds?: number;
  name?: string;
  message?: string;
};

function readErrorFields(error: unknown): ErrorFields {
  if (!error || typeof error !== 'object') return {};
  const record = error as {
    code?: unknown;
    status?: unknown;
    requestId?: unknown;
    retryAfterSeconds?: unknown;
    name?: unknown;
    message?: unknown;
  };
  const message = typeof record.message === 'string' ? record.message : undefined;
  const rawCode = typeof record.code === 'string'
    ? record.code
    : message && /^[a-z0-9_]+$/u.test(message)
      ? message
      : undefined;
  let status = typeof record.status === 'number' && Number.isFinite(record.status)
    ? record.status
    : undefined;
  if (status === undefined && rawCode) {
    const match = rawCode.match(/_http_(\d{3})$/u);
    if (match) status = Number(match[1]);
  }
  const retryAfterSeconds = typeof record.retryAfterSeconds === 'number'
    && Number.isFinite(record.retryAfterSeconds)
    && record.retryAfterSeconds > 0
    ? Math.ceil(record.retryAfterSeconds)
    : undefined;
  return {
    code: rawCode,
    status,
    requestId: typeof record.requestId === 'string' ? record.requestId : undefined,
    retryAfterSeconds,
    name: typeof record.name === 'string' ? record.name : undefined,
    message,
  };
}

export function safeRequestId(error: unknown): string | undefined {
  const { requestId } = readErrorFields(error);
  return requestId && SAFE_REQUEST_ID_PATTERN.test(requestId) ? requestId : undefined;
}

export function isCancelledRequestError(error: unknown): boolean {
  const { code, status, name } = readErrorFields(error);
  if (code && CANCELLED_CODES.has(code)) return true;
  return name === 'AbortError' && status !== 408 && code !== 'ai_timeout' && code !== 'request_timeout';
}

export function isConfirmedMembershipError(error: unknown): boolean {
  const { code } = readErrorFields(error);
  return Boolean(code && MEMBERSHIP_REQUIRED_CODES.has(code));
}

function classifyOfflineCode(code: string | undefined): ClassifiedRequestError | undefined {
  switch (code) {
    case 'offline_content_incomplete':
      return {
        category: 'offline-content',
        kind: 'download',
        action: 'download',
        title: '这部分内容未下载',
        description: '联网后可继续学习。',
        retryable: false,
      };
    case 'offline_content_missing':
      return {
        category: 'offline-content',
        kind: 'download',
        action: 'download',
        title: '内容未下载',
        description: '联网后可学习。',
        retryable: false,
      };
    case 'offline_content_outdated':
    case 'offline_resource_outdated':
      return {
        category: 'offline-content',
        kind: 'download',
        action: 'download',
        title: '内容需要更新',
        description: '联网更新对应题库后可继续学习。',
        retryable: false,
      };
    case 'offline_authorization_required':
      return {
        category: 'offline-content',
        kind: 'verification',
        action: 'retry',
        title: '需要联网验证',
        description: '联网验证后可继续使用本机内容。',
        retryable: true,
      };
    case 'offline_resource_unavailable':
      return {
        category: 'offline-content',
        kind: 'download',
        action: 'download',
        title: '本机内容不可用',
        description: '联网修复下载后可继续学习。',
        retryable: false,
      };
    case 'offline_resource_missing':
      return {
        category: 'offline-content',
        kind: 'download',
        action: 'download',
        title: '音频未下载，联网后可播放',
        description: '联网后可播放或前往下载管理。',
        retryable: false,
      };
    default:
      return undefined;
  }
}

export function classifyRequestError(error: unknown): ClassifiedRequestError {
  const fields = readErrorFields(error);
  const { code, status, retryAfterSeconds, message } = fields;
  const requestId = safeRequestId(error);
  const meta = {
    ...(requestId ? { requestId } : {}),
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
    ...(code ? { code } : {}),
    ...(status !== undefined ? { status } : {}),
  };

  if (isCancelledRequestError(error)) {
    return {
      category: 'cancelled',
      kind: 'failure',
      action: 'none',
      title: '',
      description: '',
      retryable: false,
      ...meta,
    };
  }

  if (
    status === 401
    || code === 'session_revoked'
    || (code && AUTH_EXPIRED_CODES.has(code) && status !== 403)
  ) {
    return {
      category: 'auth-expired',
      kind: 'login',
      action: 'login',
      title: '请重新登录后继续',
      description: '登录状态已失效，重新登录后可返回当前位置。',
      retryable: false,
      ...meta,
    };
  }

  if (isConfirmedMembershipError(error)) {
    return {
      category: 'membership-required',
      kind: 'membership',
      action: 'membership',
      title: '这部分内容需要会员',
      description: '请查看会员权益后继续。',
      retryable: false,
      ...meta,
    };
  }

  if (status === 403 || (code && PERMISSION_DENIED_CODES.has(code))) {
    return {
      category: 'permission-denied',
      kind: 'permission',
      action: 'none',
      title: '当前账号无法访问这部分内容',
      description: '请确认账号权限，或返回其他内容。',
      retryable: false,
      ...meta,
    };
  }

  if (status === 429 || (code && RATE_LIMITED_CODES.has(code))) {
    return {
      category: 'rate-limited',
      kind: 'rate-limit',
      action: 'retry',
      title: '请求过于频繁，请稍后重试',
      description: retryAfterSeconds
        ? `当前请求较多，请约 ${retryAfterSeconds} 秒后手动重试。`
        : '当前请求较多，请稍后手动重试。',
      retryable: true,
      ...meta,
    };
  }

  if (
    status === 404
    || status === 410
    || (code && NOT_FOUND_CODES.has(code))
    || message === '对练报告不存在'
  ) {
    return {
      category: 'not-found',
      kind: 'unavailable',
      action: 'none',
      title: '内容不可用',
      description: '该内容不存在或已更新，请返回查看其他内容。',
      retryable: false,
      ...meta,
    };
  }

  const offline = classifyOfflineCode(code);
  if (offline) {
    return {
      ...offline,
      ...meta,
    };
  }

  if (
    status === 408
    || (code && NETWORK_CODES.has(code))
    || (error instanceof TypeError && (!message || /network|fetch|load|failed|offline|timeout/iu.test(message)))
  ) {
    return {
      category: 'network',
      kind: 'network',
      action: 'retry',
      title: '暂时无法连接网络',
      description: '网络异常或请求超时，请检查网络后重试。',
      retryable: true,
      ...meta,
    };
  }

  if ((status !== undefined && status >= 500) || (code && SERVICE_CODES.has(code))) {
    return {
      category: 'service',
      kind: 'service',
      action: 'retry',
      title: '服务暂时繁忙',
      description: '服务暂时不可用，请稍后手动重试。',
      retryable: true,
      ...meta,
    };
  }

  return {
    category: 'unknown',
    kind: 'failure',
    action: 'retry',
    title: '暂时无法加载',
    description: '请稍后重试。若仍有问题，可在「我的 → 意见反馈」提交反馈。',
    retryable: true,
    ...meta,
  };
}

export function formatInlineRequestError(
  error: unknown,
  fallback = '暂时无法加载，请重试。',
): string {
  const classified = classifyRequestError(error);
  if (classified.category === 'cancelled') return '';
  if (classified.category === 'unknown') return fallback;
  return classified.description ? `${classified.title}：${classified.description}` : classified.title;
}

export function requestErrorActionLabel(
  action: RequestErrorAction,
  retryLabel = '重试',
): string | undefined {
  switch (action) {
    case 'login':
      return '重新登录';
    case 'membership':
      return '查看会员';
    case 'download':
      return '前往下载管理';
    case 'retry':
      return retryLabel;
    case 'none':
    default:
      return undefined;
  }
}

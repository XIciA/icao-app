import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { apiAccessToken, getApiBaseUrl } from './api-client';

export type ProductClick =
  | 'bank_open'
  | 'feature_open'
  | 'audio_play'
  | 'record'
  | 'highlight'
  | 'tag'
  | 'dictionary'
  | 'transcription'
  | 'analysis'
  | 'membership_open'
  | 'purchase';

export type ClickChannel = 'ios' | 'android' | 'web';

export const NEW_FEATURE_OPEN_CONTEXTS = [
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
] as const;

export const LEGACY_FEATURE_OPEN_CONTEXTS = [
  'voice-study',
  'mock-exam',
  'courses',
  'app-download',
  'training',
  'teaching',
  'ai-report',
  'vocabulary',
  'hotspots',
  'audio',
  'mock',
  'study',
] as const;

export type NewFeatureOpenContext = (typeof NEW_FEATURE_OPEN_CONTEXTS)[number];
export type LegacyFeatureOpenContext = (typeof LEGACY_FEATURE_OPEN_CONTEXTS)[number];
export type FeatureOpenContext = NewFeatureOpenContext | LegacyFeatureOpenContext;

export const FEATURE_OPEN_CONTEXT_ALLOWLIST: ReadonlySet<string> = new Set([
  ...NEW_FEATURE_OPEN_CONTEXTS,
  ...LEGACY_FEATURE_OPEN_CONTEXTS,
]);

const CHANNEL_PREFIX_PATTERN = /^(ios|android|web)\/(.+)$/i;
const FEATURE_SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SAFE_LEGACY_CONTEXT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}(?:\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,31})?$/;
const NUMERIC_PII_PATTERN = /^\d{7,}$/;

function resolveClickChannel(platform: string | null | undefined): ClickChannel | undefined {
  if (platform === 'ios' || platform === 'android' || platform === 'web') return platform;
  return undefined;
}

/**
 * Validates and normalizes click context against strict allowlist / safe-slug rules.
 * Returns null if the context is unsafe or arbitrary user text so it is never transmitted.
 */
export function normalizeProductClickContext(
  event: ProductClick,
  rawContext: string,
  platform: string | null | undefined = Platform.OS,
): string | null {
  if (typeof rawContext !== 'string' || rawContext.length > 100) return null;

  let explicitChannel: ClickChannel | undefined;
  let baseContext = rawContext;
  const prefixed = CHANNEL_PREFIX_PATTERN.exec(rawContext);
  if (prefixed) {
    explicitChannel = prefixed[1].toLowerCase() as ClickChannel;
    baseContext = prefixed[2];
  }

  let normalizedBase: string;
  if (event === 'feature_open') {
    if (!FEATURE_SLUG_PATTERN.test(baseContext)) return null;
    normalizedBase = baseContext.toLowerCase();
    if (!FEATURE_OPEN_CONTEXT_ALLOWLIST.has(normalizedBase)) return null;
  } else if (baseContext === '') {
    if (explicitChannel) return null;
    return '';
  } else {
    if (!SAFE_LEGACY_CONTEXT_PATTERN.test(baseContext) || NUMERIC_PII_PATTERN.test(baseContext)) {
      return null;
    }
    normalizedBase = baseContext;
  }

  const channel = explicitChannel ?? resolveClickChannel(platform);
  const fullContext = channel ? `${channel}/${normalizedBase}` : normalizedBase;
  return fullContext.length <= 100 ? fullContext : null;
}

let studyContext = 'study';

export function setClickStudyContext(context: string) {
  if (typeof context === 'string' && SAFE_LEGACY_CONTEXT_PATTERN.test(context) && !NUMERIC_PII_PATTERN.test(context)) {
    studyContext = context;
    return;
  }
  studyContext = 'study';
}

/** Best-effort counts only. No text, recording or answer is collected; never blocks learning. */
export function trackProductClick(event: ProductClick, context = studyContext) {
  const normalizedContext = normalizeProductClickContext(event, context, Platform.OS);
  if (normalizedContext === null) return;
  const body = JSON.stringify([{ id: randomUUID(), event, context: normalizedContext }]);
  void (async () => {
    const token = await apiAccessToken();
    const base = getApiBaseUrl();
    if (!token || !base) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      await fetch(`${base}/v1/product-clicks`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  })().catch(() => {});
}

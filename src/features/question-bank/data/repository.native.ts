import { requestContentCredentials } from './content-credential-client.native';
import { getConnectivity } from '../platform/network-service';
import { Platform } from 'react-native';
import { orderQuestionBanks } from '../lib/bank-order';
import { commerceContentAccessSnapshot, getCommerceEntitlementSnapshot } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { naturalDatasetTitles, naturalTopicTitles } from '../lib/question-titles';
import { sameContentRelease, withContentRelease, type ContentReleaseReference } from './content-version.native';
import publicData from './question-bank-public.json';
import publicRelease from './question-bank-public-release.json';
import Storage from '@/platform/storage';
import type {
  ApiSuccessEnvelope,
  ContentAccessScope,
  QuestionBankRelease,
  QuestionBankTopicRelease,
} from '@icao/contracts';
import { COMMERCE_ENVIRONMENT_HEADER, CONTENT_ACCESS_POLICY_VERSION, QUESTION_BANK_CATALOG_VERSION, FREE_CONTENT_SELECTION_VERSION } from '@icao/contracts';

import type { QuestionBankDataset, QuestionBankId, QuestionBankTopic } from '../types';
import {
  getNativeCommerceEnvironment,
  nativeCommerceEnvironmentSnapshot,
} from '@/features/native-commercial-testflight/commerce-environment';
import { ApiClientError, apiAccessToken, apiFetch, apiRequest, getApiBaseUrl, parseApiErrorResponse } from '@/platform/api-client';
import {
  suspendQuestionBankMemberAccess,
  currentQuestionBankContentAccountId,
  questionBankContentAccountGeneration,
  readMemberTopicCache,
  writeMemberTopicCache,
  invalidateOfflineTopic,
  isOfflineTopicInvalid,
  inspectOfflineMemberTopicAccess,
} from './member-content-cache';

const datasets = orderQuestionBanks((publicData as QuestionBankDataset[]).map(naturalDatasetTitles));
const CATALOG_CACHE_PREFIX = 'icao.content.v5.catalog.';
const LEGACY_CACHE_PREFIXES = ['icao.content.v1.bank.', 'icao.content.v2.catalog.', 'icao.content.v4.catalog.'];

type CachedRelease = QuestionBankRelease<QuestionBankDataset> & { cachedAt: string };
export type QuestionBankSource = 'remote' | 'cache' | 'embedded';
export type QuestionBankLoadResult = { dataset: QuestionBankDataset; source: QuestionBankSource; warning?: string; warningError?: unknown };

export type QuestionBankRepository = {
  getDataset(id: QuestionBankId): Promise<QuestionBankDataset | undefined>;
  getTopic(bankId: QuestionBankId, categoryId: string, topicId: string, expected?: ContentReleaseReference): Promise<QuestionBankTopic | undefined>;
};

const catalogListeners = new Set<(dataset: QuestionBankDataset) => void>();
export function subscribeQuestionBankCatalog(listener: (dataset: QuestionBankDataset) => void) {
  catalogListeners.add(listener); return () => { catalogListeners.delete(listener); };
}

let legacyCacheCleanup: Promise<void> | undefined;

function contentContext() {
  return {
    accountId: currentQuestionBankContentAccountId(),
    accountGeneration: questionBankContentAccountGeneration(),
    environment: getNativeCommerceEnvironment(),
    environmentSnapshot: nativeCommerceEnvironmentSnapshot(),
    contentAccessSnapshot: commerceContentAccessSnapshot(),
  };
}

function contentContextIsCurrent(context: ReturnType<typeof contentContext>) {
  return context.accountId === currentQuestionBankContentAccountId()
    && context.accountGeneration === questionBankContentAccountGeneration()
    && context.environment === getNativeCommerceEnvironment()
    && context.environmentSnapshot === nativeCommerceEnvironmentSnapshot()
    && context.contentAccessSnapshot === commerceContentAccessSnapshot();
}

function assertContentContextCurrent(context: ReturnType<typeof contentContext>) {
  if (!contentContextIsCurrent(context)) throw new ApiClientError('content_account_changed', 409);
}

function ensureLegacyFullCacheRemoved() {
  if (!legacyCacheCleanup) {
    legacyCacheCleanup = Storage.getAllKeys()
      .then(async (keys) => {
        const legacy = keys.filter((key) => LEGACY_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)));
        if (legacy.length > 0) await Storage.multiRemove(legacy);
      })
      .catch(() => undefined);
  }
  return legacyCacheCleanup;
}

function cacheKey(accountId: string, environment: string, id: QuestionBankId) {
  return `${CATALOG_CACHE_PREFIX}${accountId}.${environment}.${id}`;
}

function currentMembership(accountId: string, environment: string) {
  const entitlement = getCommerceEntitlementSnapshot();
  if (!entitlement) return undefined;
  if (entitlement.accountId !== accountId || entitlement.environment !== environment) return false;
  return entitlement.snapshot?.membership.active;
}

async function readCachedCatalog(accountId: string | undefined, environment: string, id: QuestionBankId): Promise<(CachedRelease & { revalidate?: boolean }) | undefined> {
  if (!accountId) return undefined;
  const value = await Storage.getItem(cacheKey(accountId, environment, id));
  if (!value) return undefined;
  try {
    const cached = JSON.parse(value) as CachedRelease;
    if (cached.dataset?.id !== id) return undefined;
    const access = cached.dataset.access;
    if (!access?.membershipActive) return cached;
    // The directory contains public cards and names only. Keep its release and
    // offline routing, but never use an old membership flag after a downgrade.
    const verified = currentMembership(accountId, environment);
    const unexpired = Boolean(access.membershipExpiresAt && Date.parse(access.membershipExpiresAt) > Date.now());
    if (access.environment === environment && (verified ?? unexpired)) return cached;
    return { ...cached, revalidate: true, dataset: {
      ...cached.dataset, access: { ...access, membershipActive: false },
    } };
  } catch {
    return undefined;
  }
}

export const embeddedQuestionBankRepository: QuestionBankRepository = {
  async getDataset(id) {
    return datasets.find((dataset) => dataset.id === id);
  },
  async getTopic(bankId, categoryId, topicId) {
    const dataset = datasets.find((item) => item.id === bankId);
    return dataset?.categories.find((category) => category.id === categoryId)?.topics.find((topic) => topic.id === topicId);
  },
};

// Clearing revoked offline material increments the same generation used by
// account switches. Admit only this synchronous, request-owned increment; any
// later account/permission change is still rejected after the cleanup awaits.
async function clearExpiredMemberContent(context: ReturnType<typeof contentContext>) {
  assertContentContextCurrent(context);
  const cleanup = suspendQuestionBankMemberAccess(context.accountId!);
  context.accountGeneration = questionBankContentAccountGeneration();
  await cleanup.catch(() => undefined);
  assertContentContextCurrent(context);
}

type SharedContent<T> = { value: T; context: ReturnType<typeof contentContext> };

const remoteQuestionBankSource = {
  async getDataset(id: QuestionBankId, signal: AbortSignal | undefined, context: ReturnType<typeof contentContext>) {
    await ensureLegacyFullCacheRemoved();
    const { accountId, environment } = context;
    const cached = await readCachedCatalog(accountId, environment, id);
    const accessState = (cached?.dataset as QuestionBankDataset | undefined)?.access?.membershipActive === true ? 'member' : 'free';
    const hasRadioDirectory = cached?.dataset.categories?.every(category => category.topics.every(topic => Array.isArray(topic.radioEntries)));
    const headers = {
      [COMMERCE_ENVIRONMENT_HEADER]: environment,
      ...(cached && !cached.revalidate && hasRadioDirectory ? { 'if-none-match': `"${cached.checksum}.${CONTENT_ACCESS_POLICY_VERSION}.${FREE_CONTENT_SELECTION_VERSION}.${QUESTION_BANK_CATALOG_VERSION}.${accessState}"` } : {}),
    };
    const response = await apiFetch(`/v1/question-banks/${encodeURIComponent(id)}`, { headers, signal });
    assertContentContextCurrent(context);
    if (response.status === 304 && cached) {
      if (accountId && await Storage.getItem(`icao.downloads.v1.${accountId}.${environment}`)) {
        const { reconcileDownloadedBank } = await import('../downloads/download-manager.native');
        await reconcileDownloadedBank(id).catch(() => undefined);
        assertContentContextCurrent(context);
      }
      return cached.dataset;
    }
    if (response.status === 404) return undefined;
    if (!response.ok) throw await parseApiErrorResponse(response, 'question_bank_http');
    const body = await response.json() as ApiSuccessEnvelope<QuestionBankRelease<QuestionBankDataset>>;
    assertContentContextCurrent(context);
    if (!body.data?.dataset || body.data.dataset.id !== id || !Number.isSafeInteger(body.data.version) || body.data.version < 1 || !/^[a-f0-9]{64}$/.test(body.data.checksum)) throw new Error('invalid_question_bank_response');
    body.data.dataset = withContentRelease(body.data.dataset, { bankId: id, version: body.data.version, checksum: body.data.checksum });
    if (accountId && body.data.dataset.access?.membershipActive === false) {
      await clearExpiredMemberContent(context);
    }
    if (accountId) {
      if (await Storage.getItem(`icao.downloads.v1.${accountId}.${environment}`)) {
        const { reconcileDownloadedBank } = await import('../downloads/download-manager.native');
        await reconcileDownloadedBank(id).catch(() => undefined);
      }
      assertContentContextCurrent(context);
      await Storage.setItem(
        cacheKey(accountId, environment, id),
        JSON.stringify({ ...body.data, cachedAt: new Date().toISOString() } satisfies CachedRelease),
      ).catch(() => undefined);
    }
    return body.data.dataset;
  },
  async getTopic(bankId: QuestionBankId, categoryId: string, topicId: string, expected: ContentReleaseReference | undefined, context: ReturnType<typeof contentContext>) {
    const { accountId, environment } = context;
    const scope = { bankId, categoryId, topicId, ...(expected ? { version: expected.version } : {}) } satisfies ContentAccessScope & { version?: number };
    // Local persistence is optional for an online read. A device/keychain read
    // failure must not prevent the separately authorized server request.
    const readLocal = async () => {
      if (!accountId || currentMembership(accountId, environment) === false) return undefined;
      try { return await readMemberTopicCache(accountId, scope); }
      catch { assertContentContextCurrent(context); return undefined; }
    };
    const local = await readLocal();
    if (local && local.cards.length >= local.declaredCardCount && sameContentRelease(local, expected) && !await isOfflineTopicInvalid(scope)) return local;
    if (await getConnectivity() === 'offline') {
      if (local && sameContentRelease(local, expected) && local.cards.length) return { ...local, offlineContent: await isOfflineTopicInvalid(scope) ? 'outdated' as const : 'partial' as const };
      if (await isOfflineTopicInvalid(scope)) throw new ApiClientError('offline_content_outdated', 0);
      const access = await inspectOfflineMemberTopicAccess(scope);
      throw new ApiClientError(access === 'expired' || access === 'invalid' ? 'offline_authorization_required' : 'offline_content_missing', 0);
    }
    try {
      const release = await apiRequest<QuestionBankTopicRelease<QuestionBankTopic>>(
        `/v1/question-banks/${encodeURIComponent(bankId)}/categories/${encodeURIComponent(categoryId)}/topics/${encodeURIComponent(topicId)}${expected ? `?version=${expected.version}&checksum=${expected.checksum}` : ''}`,
        { headers: { [COMMERCE_ENVIRONMENT_HEADER]: environment } },
      );
      assertContentContextCurrent(context);
      release.topic = withContentRelease(release.topic, { bankId: release.bankId, version: release.version, checksum: release.checksum });
      if (!sameContentRelease(release.topic, expected) || release.bankId !== bankId || release.categoryId !== categoryId || release.topic.id !== topicId) {
        throw new Error('invalid_question_bank_topic_response');
      }
      if (accountId && release.access.membershipActive === false) {
        await clearExpiredMemberContent(context);
      }
      if (Platform.OS !== 'web' && accountId && release.access.membershipActive && release.topic.access?.level === 'member') {
        try {
          const [credential] = await requestContentCredentials([scope], { isCurrent: () => contentContextIsCurrent(context) });
          assertContentContextCurrent(context);
          // Verification is still mandatory before any offline cache is
          // written. Online topic access was separately authorized by the API.
          await writeMemberTopicCache(accountId, scope, release.topic, credential);
        } catch (error) {
          assertContentContextCurrent(context);
          // Never suppress revoked access or invalid request/owner boundaries.
          // A transient credential service or local cache failure must not
          // discard a topic already returned by the authenticated topic API.
          if (error instanceof ApiClientError && (error.status === 401 || error.status === 403
            || error.code === 'content_account_changed')) throw error;
        }
        assertContentContextCurrent(context);
      }
      return release.topic;
    } catch (error) {
      if (!(error instanceof ApiClientError && error.status >= 400 && error.status < 500)
        && await getConnectivity() === 'offline') {
        const cached = await readLocal();
        assertContentContextCurrent(context);
        if (cached && sameContentRelease(cached, expected) && cached.cards.length) return { ...cached, offlineContent: await isOfflineTopicInvalid(scope) ? 'outdated' as const : 'partial' as const };
        if (await isOfflineTopicInvalid(scope)) throw new ApiClientError('offline_content_outdated', 0);
        const access = await inspectOfflineMemberTopicAccess(scope);
        throw new ApiClientError(access === 'expired' || access === 'invalid' ? 'offline_authorization_required' : 'offline_content_missing', 0);
      }
      const mayUseOffline = !(error instanceof ApiClientError)
        || error.status === 408
        || error.status === 429
        || error.status >= 500;
      if (accountId && mayUseOffline) {
        const cached = await readLocal();
        assertContentContextCurrent(context);
        if (cached && sameContentRelease(cached, expected)) return cached;
      }
      if (
        accountId
        && error instanceof ApiClientError
        && error.code !== 'content_account_changed'
        && (error.code === 'membership_required' || error.code === 'content_access_revoked')
      ) {
        await invalidateOfflineTopic(scope).catch(() => undefined);
      }
      throw error;
    }
  },
};

// Only in-flight work is shared. Completed content still belongs to the existing
// repository/cache, and each caller receives its own JSON payload to project.
const pendingCatalogs = new Map<string, Promise<SharedContent<QuestionBankDataset | undefined>>>();
const pendingTopics = new Map<string, Promise<SharedContent<QuestionBankTopic | undefined>>>();

async function sharedContentRequest<T>(
  pending: Map<string, Promise<SharedContent<T>>>,
  identity: readonly unknown[],
  load: (context: ReturnType<typeof contentContext>) => Promise<T>,
  isolated = false,
): Promise<T> {
  const context = contentContext();
  const base = getApiBaseUrl();
  const assertCurrent = (owner = context) => {
    assertContentContextCurrent(owner);
    if (getApiBaseUrl() !== base) throw new ApiClientError('content_account_changed', 409);
  };
  const key = JSON.stringify([base, context, ...identity]);
  let request = isolated ? undefined : pending.get(key);
  if (!request) {
    request = Promise.resolve().then(async () => {
      assertCurrent();
      const value = await load(context);
      assertCurrent();
      return { value, context };
    });
    if (!isolated) {
      request = request.finally(() => { if (pending.get(key) === request) pending.delete(key); });
      // Store the settled-cleanup promise so a retry never joins failed work.
      pending.set(key, request);
    }
  }
  const { value, context: owner } = await request;
  assertCurrent(owner);
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

export const remoteQuestionBankRepository = {
  getDataset(id: QuestionBankId, signal?: AbortSignal) {
    // A caller-owned abort must not cancel requests used by another screen.
    return sharedContentRequest(pendingCatalogs, [id], (context) => remoteQuestionBankSource.getDataset(id, signal, context), Boolean(signal));
  },
  getTopic(bankId: QuestionBankId, categoryId: string, topicId: string, expected?: ContentReleaseReference) {
    const release = expected ? { ...expected } : undefined;
    return sharedContentRequest(pendingTopics,
      [bankId, categoryId, topicId, release?.bankId, release?.version, release?.checksum],
      (context) => remoteQuestionBankSource.getTopic(bankId, categoryId, topicId, release, context));
  },
} satisfies QuestionBankRepository;

export async function loadQuestionBank(id: QuestionBankId): Promise<QuestionBankLoadResult | undefined> {
  const context = contentContext();
  const base = getApiBaseUrl();
  const assertCurrent = () => {
    assertContentContextCurrent(context);
    if (getApiBaseUrl() !== base) throw new ApiClientError('content_account_changed', 409);
  };
  await ensureLegacyFullCacheRemoved();
  assertCurrent();
  if (base) {
    const local = await readCachedCatalog(context.accountId, context.environment, id);
    assertCurrent();
    if (local) {
      void remoteQuestionBankRepository.getDataset(id).then(dataset => {
        if (dataset && contentContextIsCurrent(context)) catalogListeners.forEach(listener => listener(naturalDatasetTitles(dataset)));
      }).catch(() => undefined);
      return { dataset: naturalDatasetTitles(local.dataset), source: 'cache' };
    }
    try {
      const remote = await remoteQuestionBankRepository.getDataset(id);
      if (remote) return { dataset: naturalDatasetTitles(remote), source: 'remote' };
    } catch (error) {
      assertCurrent();
      const cached = await readCachedCatalog(
        context.accountId,
        context.environment,
        id,
      );
      assertCurrent();
      if (cached) return { dataset: naturalDatasetTitles(cached.dataset), source: 'cache', warning: 'question_bank_remote_unavailable', warningError: error };
      const embedded = await embeddedQuestionBankRepository.getDataset(id);
      return embedded ? { dataset: embedded, source: 'embedded', warning: 'question_bank_remote_unavailable', warningError: error } : undefined;
    }
  }
  const embedded = await embeddedQuestionBankRepository.getDataset(id);
  return embedded ? { dataset: embedded, source: 'embedded' } : undefined;
}

export const questionBankRepository: QuestionBankRepository = {
  async getDataset(id) {
    return (await loadQuestionBank(id))?.dataset;
  },
  async getTopic(bankId, categoryId, topicId, expected) {
    let topic: QuestionBankTopic | undefined;
    try {
      topic = getApiBaseUrl() ? await remoteQuestionBankRepository.getTopic(bankId, categoryId, topicId, expected)
        : await embeddedQuestionBankRepository.getTopic(bankId, categoryId, topicId);
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'content_account_changed') throw error;
      if (currentQuestionBankContentAccountId() || await apiAccessToken()) throw error;
      // The embedded payload contains only the generated public subset. Guests
      // can still study it offline or during the server rollout.
      topic = await embeddedQuestionBankRepository.getTopic(bankId, categoryId, topicId);
      if (!topic) throw error;
    }
    if (topic?.access?.level === 'member' && topic.cards.length === 0) throw new ApiClientError('membership_required', 403);
    return topic ? naturalTopicTitles(bankId, topic) : undefined;
  },
};

export function getEmbeddedQuestionBankIds() {
  return datasets.map((dataset) => dataset.id);
}

export function getEmbeddedQuestionBanks() {
  return datasets;
}

export function getNativePublicQuestionBankRelease() {
  return publicRelease;
}

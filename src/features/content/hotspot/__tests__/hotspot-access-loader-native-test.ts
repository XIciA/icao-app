import liveHotspots from '../../../../../docs/workstreams/app-self-check/evidence/hotspots-20261103.json';
import type { OpiHotspotBrief } from '../types';
import * as nativeHotspotRepository from '../repository.native';
import completeQuestionBanks from '@/features/question-bank/data/question-bank.json';
import {
  inspectOfflineMemberTopicAccess,
} from '@/features/question-bank/data/member-content-cache.native';
import {
  loadQuestionBank,
  questionBankRepository,
} from '@/features/question-bank/data/repository';
import { getConnectivity } from '@/features/question-bank/platform/network-service';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import { ApiClientError } from '@/platform/api-client';

import { loadHotspotAccess } from '../access-loader.native';
import { loadHotspotBriefs } from '../repository';

jest.mock('@/features/question-bank/data/member-content-cache.native', () => ({
  inspectOfflineMemberTopicAccess: jest.fn(),
}));
jest.mock('@/features/question-bank/data/repository', () => ({
  loadQuestionBank: jest.fn(),
  questionBankRepository: { getTopic: jest.fn() },
}));
jest.mock('@/features/question-bank/platform/network-service', () => ({
  getConnectivity: jest.fn(),
}));

const mockInspectOfflineAccess = jest.mocked(inspectOfflineMemberTopicAccess);
const mockLoadQuestionBank = jest.mocked(loadQuestionBank);
const mockGetTopic = jest.mocked(questionBankRepository.getTopic);
const mockGetConnectivity = jest.mocked(getConnectivity);

describe('native OPI hotspot access loader', () => {
  const brief = loadHotspotBriefs()[0];
  const completeOpiDataset = (completeQuestionBanks as QuestionBankDataset[])
    .find((bank) => bank.id === 'opi');

  function catalogWithoutRequestedCards() {
    if (!completeOpiDataset) throw new Error('missing_opi_fixture');
    const requestedTopicIds = new Set(brief.topics.map((topic) => topic.topicId));
    return {
      ...completeOpiDataset,
      categories: completeOpiDataset.categories.map((category) => ({
        ...category,
        topics: category.topics.map((topic) => (
          requestedTopicIds.has(topic.id) ? { ...topic, scopeCardIds: { crash: [], ...topic.scopeCardIds, all: topic.cards.map(card => card.id), selected: topic.cards.map(card => card.id) }, cards: [] } : topic
        )),
      })),
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();
    // Keep bundled hotspot fixtures stable instead of waiting for a real content request.
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline_test_fixture'));
    mockGetConnectivity.mockResolvedValue('online');
    mockInspectOfflineAccess.mockResolvedValue('missing');
  });

  afterEach(() => jest.restoreAllMocks());

  it('resolves all 28 published daily hotspots against the current complete bank, including old topic references', async () => {
    if (!completeOpiDataset) throw new Error('missing_opi_fixture');
    mockLoadQuestionBank.mockResolvedValue({ dataset: completeOpiDataset, source: 'remote' });
    const read = jest.spyOn(nativeHotspotRepository, 'loadHotspotBrief');
    for (const published of liveHotspots.briefs) {
      read.mockResolvedValue(published as OpiHotspotBrief);
      const result = await loadHotspotAccess(published.id);
      expect({ id: published.id, status: result.status }).toEqual({ id: published.id, status: 'ready' });
      if (result.status !== 'ready') continue;
      const expected = [...new Set(published.topics.flatMap(topic => topic.cardIds))].sort();
      expect([...new Set(result.session.items.map(item => item.card.id))].sort()).toEqual(expected);
    }
  });

  it('returns ready only after resolving the requested questions', async () => {
    expect(completeOpiDataset).toBeDefined();
    if (!completeOpiDataset) return;
    mockLoadQuestionBank.mockResolvedValue({ dataset: completeOpiDataset, source: 'embedded' });

    const result = await loadHotspotAccess(brief.id);

    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.topics).toHaveLength(brief.topics.length);
    expect(result.session.items).toHaveLength(
      brief.topics.reduce((count, topic) => count + topic.cardIds.length, 0),
    );
    expect(mockGetTopic).not.toHaveBeenCalled();
  });

  it('retargets old hotspot topic references using stable card IDs before authorized loading', async () => {
    if (!completeOpiDataset) throw new Error('missing_opi_fixture');
    const requested = new Set(brief.topics.map(topic => topic.topicId));
    const relocated = {
      ...completeOpiDataset,
      categories: completeOpiDataset.categories.map(category => ({ ...category,
        topics: category.topics.map(topic => requested.has(topic.id)
          ? { ...topic, id: `${topic.id}-moved` } : topic),
      })),
    };
    mockLoadQuestionBank.mockResolvedValue({ dataset: relocated, source: 'remote' });
    const result = await loadHotspotAccess(brief.id);
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.brief.topics.every(topic => topic.topicId.endsWith('-moved'))).toBe(true);
    expect(result.session.items.map(item => item.card.id).sort()).toEqual(
      brief.topics.flatMap(topic => topic.cardIds).sort());
  });

  it('preserves the public brief when membership is required and does not expose the API code', async () => {
    mockLoadQuestionBank.mockResolvedValue({ dataset: catalogWithoutRequestedCards(), source: 'remote' });
    mockGetTopic.mockRejectedValue(
      new ApiClientError('membership_required', 403, 'request-safe_1'),
    );

    const result = await loadHotspotAccess(brief.id);

    expect(result).toMatchObject({
      brief: { id: brief.id },
      requestId: 'request-safe_1',
      status: 'membership-required',
    });
    expect(JSON.stringify(result)).not.toContain('membership_required');
  });

  it('distinguishes an expired offline authorization from a general network failure', async () => {
    mockLoadQuestionBank.mockResolvedValue({ dataset: catalogWithoutRequestedCards(), source: 'cache' });
    mockGetTopic.mockRejectedValue(new TypeError('https://private.example/member-topic'));
    mockGetConnectivity.mockResolvedValue('offline');
    mockInspectOfflineAccess.mockResolvedValue('expired');

    const expiredResult = await loadHotspotAccess(brief.id);
    expect(expiredResult.status).toBe('offline-authorization-expired');
    expect(JSON.stringify(expiredResult)).not.toContain('private.example');

    mockInspectOfflineAccess.mockResolvedValue('missing');
    const networkResult = await loadHotspotAccess(brief.id);
    expect(networkResult.status).toBe('network-error');
    expect(JSON.stringify(networkResult)).not.toContain('private.example');
  });

  it('returns a terminal network state when connectivity inspection rejects', async () => {
    mockLoadQuestionBank.mockResolvedValue({ dataset: catalogWithoutRequestedCards(), source: 'cache' });
    mockGetTopic.mockRejectedValue(new TypeError('network transport failed'));
    mockGetConnectivity.mockRejectedValue(new Error('network inspection failed'));

    await expect(loadHotspotAccess(brief.id)).resolves.toMatchObject({
      brief: { id: brief.id },
      status: 'network-error',
    });
  });

  it('returns a terminal network state when offline cache inspection rejects', async () => {
    mockLoadQuestionBank.mockResolvedValue({ dataset: catalogWithoutRequestedCards(), source: 'cache' });
    mockGetTopic.mockRejectedValue(new TypeError('network transport failed'));
    mockGetConnectivity.mockResolvedValue('offline');
    mockInspectOfflineAccess.mockRejectedValue(new Error('secure cache inspection failed'));

    await expect(loadHotspotAccess(brief.id)).resolves.toMatchObject({
      brief: { id: brief.id },
      status: 'network-error',
    });
  });

  it('does not claim an unknown brief is deleted when the directory is offline', async () => {
    await expect(loadHotspotAccess('unknown-hotspot')).resolves.toEqual({ status: 'network-error' });
    expect(mockLoadQuestionBank).not.toHaveBeenCalled();
  });

  it('redacts internal failures and only keeps a validated request ID', async () => {
    mockLoadQuestionBank.mockResolvedValue({ dataset: catalogWithoutRequestedCards(), source: 'remote' });
    mockGetTopic.mockRejectedValue(
      new ApiClientError('internal_origin_failure', 503, 'request-safe_2'),
    );

    const safeResult = await loadHotspotAccess(brief.id);
    expect(safeResult).toMatchObject({ requestId: 'request-safe_2', status: 'service-error' });
    expect(JSON.stringify(safeResult)).not.toContain('internal_origin_failure');

    mockGetTopic.mockRejectedValue(
      new ApiClientError('internal_origin_failure', 503, 'unsafe request https://private.example'),
    );
    const unsafeResult = await loadHotspotAccess(brief.id);
    expect(unsafeResult.status).toBe('service-error');
    if (unsafeResult.status !== 'service-error') return;
    expect(unsafeResult.requestId).toBeUndefined();
    expect(JSON.stringify(unsafeResult)).not.toContain('private.example');
  });

  it.each([
    [new ApiClientError('unauthorized', 401, 'req_auth'), 'login-required'],
    [new ApiClientError('membership_required', 403, 'req_mem'), 'membership-required'],
    [new ApiClientError('content_access_revoked', 403, 'req_perm'), 'permission-denied'],
    [new ApiClientError('request_failed', 403, 'req_bare_403'), 'permission-denied'],
    [new ApiClientError('ai_rate_limited', 429, 'req_rate', 18), 'rate-limited'],
    [new TypeError('https://secret.invalid/network'), 'network-error'],
    [new ApiClientError('internal_error', 502, 'req_svc'), 'service-error'],
    [new ApiClientError('hotspot_topic_unavailable', 404, 'req_404'), 'not-found'],
    [new Error('https://secret.invalid/unknown'), 'content-unavailable'],
  ] as const)('classifies topic failure %p into %s without leaking secrets', async (error, expectedStatus) => {
    mockLoadQuestionBank.mockResolvedValue({ dataset: catalogWithoutRequestedCards(), source: 'remote' });
    mockGetTopic.mockRejectedValue(error);

    const result = await loadHotspotAccess(brief.id);
    expect(result.status).toBe(expectedStatus);
    if (expectedStatus === 'rate-limited' && result.status === 'rate-limited') {
      expect(result.retryAfterSeconds).toBe(18);
    }
    expect(JSON.stringify(result)).not.toContain('secret.invalid');
  });

  it('propagates warningError when catalog falls back without dataset or targets', async () => {
    mockLoadQuestionBank.mockResolvedValue({
      dataset: undefined as unknown as QuestionBankDataset,
      source: 'embedded',
      warning: 'question_bank_remote_unavailable',
      warningError: new ApiClientError('rate_limited', 429, 'req_warn', 15),
    } as never);

    const missingDatasetResult = await loadHotspotAccess(brief.id);
    expect(missingDatasetResult).toMatchObject({
      status: 'rate-limited',
      retryAfterSeconds: 15,
      requestId: 'req_warn',
      brief: { id: brief.id },
    });

    const emptyCatalog = { ...completeOpiDataset!, categories: [] };
    mockLoadQuestionBank.mockResolvedValue({
      dataset: emptyCatalog,
      source: 'embedded',
      warning: 'question_bank_remote_unavailable',
      warningError: new ApiClientError('service_down', 503, 'req_warn_2'),
    } as never);
    const missingTargetsDegraded = await loadHotspotAccess(brief.id);
    expect(missingTargetsDegraded).toMatchObject({
      status: 'service-error',
      requestId: 'req_warn_2',
      brief: { id: brief.id },
    });

    mockLoadQuestionBank.mockResolvedValue({
      dataset: emptyCatalog,
      source: 'remote',
    });
    const missingTargetsFresh = await loadHotspotAccess(brief.id);
    expect(missingTargetsFresh).toEqual({ status: 'not-found' });
  });
});

import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react-native';
import type { TranscribeReviewResult } from '@icao/contracts/commerce-rules';
import { Platform } from 'react-native';
import {
  freezeMockReport, getLearningReviewPricing, hasAiConsent, lookupAiOperation, reviewLearningAnswer,
} from '@/features/ai/ai-client.native';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';
import { withContentRelease } from '@/features/question-bank/data/content-version.native';
import { useStudySession } from '@/features/question-bank/hooks/useStudySession.native';
import data from '@/features/question-bank/data/question-bank.json';
import { toStudyReviewPackage } from '@/features/question-bank/lib/study-review.native';
import {
  clearAiResultRecords, deleteLearningRecord, getLearningRecords, loadLearningRecordRecordings,
  loadLearningRecordReview, loadMockReport, resetLearningRecordStorageForTests, upsertLearningRecord,
} from '@/features/question-bank/platform/learning-record-storage.native';
import type { LearningStore } from '@/features/question-bank/platform/learning-store.native';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import type { LearningRecord, QuestionBankDataset, QuestionBankStudyPackage } from '@/features/question-bank/types';
import Storage from '@/platform/storage';
import { prepareMockReport, quoteMockReport } from '../ai-report';
import { MockReport } from '../MockReport';
import { verifyMockAnswers } from '../report-media';
import { runMockReport } from '../report-runtime';
import type { MockExamItem, MockExamSession } from '../types.native';

jest.mock('@/features/ai/ai-client.native', () => ({
  createAiOperationId: jest.fn(), freezeMockReport: jest.fn(), hasAiConsent: jest.fn(),
  getLearningReviewPricing: jest.fn(), reviewLearningAnswer: jest.fn(), lookupAiOperation: jest.fn(),
}));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: jest.fn(),
}));
jest.mock('@/features/sync/learning-sync.native', () => ({
  captureLearningWriteContext: () => ({ ownerToken: 'user', aiToken: 1 }),
  assertLearningWriteContext: jest.fn(), inLocalLearningWorkspace: (_: unknown, run: () => unknown) => run(),
  enqueueLearningRecord: async (_record: LearningRecord, _context: unknown, writes?: [string, string][]) => {
    if (writes) await jest.requireActual('@/platform/storage').default.multiSet(writes);
  },
}));
jest.mock('@/features/question-bank/recording/recording-repository', () => ({ recordingRepository: {
  cleanupSession: jest.fn(), discard: jest.fn(), assetExists: () => true,
  retainForRecord: (asset: RecordingAsset) => ({ ...asset, persistentPath: asset.id, uri: 'file:///' + asset.id }),
  restoreSaved: (asset: RecordingAsset) => ({ ...asset, uri: 'file:///' + asset.id }),
} }));

const pricing = {
  accountId: 'pilot', environment: 'sandbox' as const, available: 100, ruleVersion: 'rules',
  costs: { transcription: 5, transcription_grammar: 8, transcription_opi: 10, grammar_correction: 3, opi_refinement: 5 },
};
const dataset = withContentRelease(data.find((bank) => bank.id === 'sentences900') as QuestionBankDataset,
  { bankId: 'sentences900', version: 1, checksum: 'a'.repeat(64) });
const category = dataset.categories[0];
const topic = category.topics[0];
const items: MockExamItem[] = topic.cards.slice(0, 2).map((card, index) => ({
  number: index + 1, id: 'item-' + index, moduleId: dataset.id, sectionId: 'group', dataset, category, topic, card,
  source: { bankId: dataset.id, topicId: topic.id, categoryId: category.id, cardId: card.id },
}));
const paper: MockExamSession = {
  id: 'mock-session', config: { examType: 'icao4-first', modules: [dataset.id] },
  items, sections: [], mode: 'custom', startedAt: new Date().toISOString(), seed: 1,
};
const quote = quoteMockReport(paper, ['sentences900'], pricing);
const pkg: QuestionBankStudyPackage = {
  id: paper.id, items, progressMode: 'session-only', startedAt: paper.startedAt, mockReportQuote: quote,
  record: { id: 'exam', source: 'mock-exam', recordType: 'mock_exam', bankId: 'mock_exam', bankTitle: '模拟考试', categoryTitle: '4级', topicTitle: '900 句' },
};
const store: LearningStore = {
  getCardState: jest.fn(), getTopicStates: async () => ({}), saveCardState: async () => undefined,
  getRecords: getLearningRecords, addRecord: record => upsertLearningRecord(record),
};
const asset = (index: number): RecordingAsset => ({
  id: 'audio-' + index, sessionId: paper.id, cardId: items[index].card.id, byteSize: 1000, durationMillis: 5000,
  createdAt: paper.startedAt, format: 'wav', mimeType: 'audio/wav', storageKind: 'native-file', uri: 'file:///temporary',
});
function response(id: string): TranscribeReviewResult {
  return {
    transcript: 'Flight level 310.',
    review: { grammar: { issues: [], correctedText: 'Flight level 310.' }, promptVersion: 'deepseek-review:v2',
      display: { version: 1, basis: 'audio', status: 'completed', answerText: 'Flight level 310.', blocks: [] } },
    aiPoints: { operationId: id, estimated: 5, charged: 5, remaining: 95, ruleVersion: pricing.ruleVersion },
  };
}

async function submit(action: 'exit' | 'complete' | 'early', recordings = [asset(0)]) {
  const hook = await renderHook(() => useStudySession({ studyPackage: pkg, store }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  for (const [i, value] of recordings.entries()) {
    if (i) await act(async () => { hook.result.current.goTo(i); });
    await act(async () => { await hook.result.current.recordAnswer(value); });
  }
  const mockReport = prepareMockReport(quote, verifyMockAnswers(quote.questions, hook.result.current.recordings));
  await act(async () => {
    await hook.result.current.finish(action === 'complete' ? 'complete' : 'abort', action === 'exit' ? undefined : { mockReport });
  });
  const saved = hook.result.current.report!;
  await hook.unmount();
  return saved;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await Storage.clear();
  resetLearningRecordStorageForTests();
  const { createAiOperationId } = jest.requireMock('@/features/ai/ai-client.native');
  let n = 0;
  createAiOperationId.mockImplementation(() => 'operation-' + ++n);
  jest.mocked(getNativeCommerceEnvironmentState).mockReturnValue({
    ...pricing, distributionEnvironment: 'sandbox', status: 'active', generation: 1, revision: 1,
  });
  jest.mocked(getLearningReviewPricing).mockResolvedValue(pricing);
  jest.mocked(hasAiConsent).mockResolvedValue(true);
  jest.mocked(freezeMockReport).mockImplementation(async ({ sessionId, points }) => ({ sessionId, points }));
  jest.mocked(reviewLearningAnswer).mockImplementation(async (_input, _signal, id) => response(id!));
});

it('reloads a missing completed review without resubmitting or charging again', async () => {
  const record = await submit('complete');
  await runMockReport(record);
  const storage = jest.requireActual<typeof import('@/features/question-bank/platform/learning-record-storage.native')>(
    '@/features/question-bank/platform/learning-record-storage.native',
  );
  const load = jest.spyOn(storage, 'loadLearningRecordReview').mockResolvedValue({ ...record, studyFeedback: {} });
  try {
    const view = await render(<MockReport record={record} onOpen={jest.fn()} />);
    await waitFor(() => expect(view.getByText(/评分完成/)).toBeTruthy());
    expect(view.getByText('已评分，点评暂时不可用。')).toBeTruthy();
    load.mockRestore();
    await fireEvent.press(view.getByText('重新读取点评'));
    await waitFor(() => expect(view.getByText('Flight level 310.')).toBeTruthy());
    expect(freezeMockReport).toHaveBeenCalledTimes(1);
    expect(reviewLearningAnswer).toHaveBeenCalledTimes(1);
    await view.unmount();
  } finally {
    load.mockRestore();
  }
});

it('persists a confirmed early submission, scores once on opening, and reads the same report from history', async () => {
  const record = await submit('early');
  expect(record).toMatchObject({ hasMockReport: true, reason: 'abort' });
  const open = jest.fn();
  const view = await render(<MockReport record={record} onOpen={open} />);
  await waitFor(() => expect(view.getByText(/已评 1 \/ 1 题 · 已用 5 点/)).toBeTruthy());
  expect(view.getByText(/已评 1 \/ 共 2 题/)).toBeTruthy();
  expect(view.getAllByText('Flight level 310.')).toHaveLength(1);
  expect(view.queryByText('未作答，已跳过')).toBeNull();
  await fireEvent.press(view.getByText('900 句'));
  expect(view.queryByText('Flight level 310.')).toBeNull();
  await fireEvent.press(view.getByText('900 句'));
  await fireEvent.press(view.getByText('已跳过 1 题'));
  expect(view.getByText('未作答，已跳过')).toBeTruthy();
  await fireEvent.press(view.getByLabelText('第 1 题点评'));
  expect(view.queryByText('Flight level 310.')).toBeNull();
  await fireEvent.press(view.getByLabelText('查看第 1 题原题与作答'));
  expect(open).toHaveBeenCalledWith(items[0].id);
  await fireEvent.press(view.getByLabelText('第 1 题点评'));
  expect(view.getByText('Flight level 310.')).toBeTruthy();
  await view.unmount();
  expect(freezeMockReport).toHaveBeenCalledWith(expect.objectContaining({ points: 5,
    ready: [expect.objectContaining({ recordingId: 'audio-0', itemId: items[0].id })] }));
  expect(reviewLearningAnswer).toHaveBeenCalledWith(expect.objectContaining({
    recordingUri: 'file:///audio-0', mock: { sessionId: paper.id, itemId: items[0].id, recordingId: 'audio-0' },
  }), undefined, 'operation-1');
  const history = await loadLearningRecordReview(record);
  expect(history.studyFeedback?.[items[0].id].transcript).toBe('Flight level 310.');
  await runMockReport(history);
  expect(reviewLearningAnswer).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(await getLearningRecords({ includeDetails: true }))).not.toMatch(/persistentPath|file:\/\/|audio-0/);
  const studyPackage = toStudyReviewPackage(history)!;
  const practice = await renderHook(() => useStudySession({ studyPackage, store }));
  await waitFor(() => expect(practice.result.current.recording?.id).toBe('audio-0'));
  await act(async () => { await practice.result.current.recordAnswer({ ...asset(0), id: 'replacement' }); });
  expect((await loadLearningRecordRecordings(record.id))[items[0].id].id).toBe('audio-0');
  await practice.unmount();
  await clearAiResultRecords();
  expect(await loadMockReport(record.id)).toBeUndefined();
  expect((await loadLearningRecordReview(record)).studyFeedback).toEqual({});
});

it('does not authorize AI on ordinary exit, even with a selected quote and a saved recording', async () => {
  const record = await submit('exit');
  await runMockReport(record);
  expect(await loadMockReport(record.id)).toBeUndefined();
  expect(getLearningReviewPricing).not.toHaveBeenCalled();
  expect(freezeMockReport).not.toHaveBeenCalled();
  expect(reviewLearningAnswer).not.toHaveBeenCalled();
});

it('coalesces duplicate starts, looks up a timed-out result and resumes only the next item', async () => {
  const record = await submit('complete', [asset(0), asset(1)]);
  jest.mocked(reviewLearningAnswer).mockRejectedValueOnce(new Error('timeout'));
  jest.mocked(lookupAiOperation).mockResolvedValueOnce({ state: 'pending' })
    .mockResolvedValueOnce({ state: 'completed', capability: 'transcription', result: response('operation-1') });
  await Promise.all([runMockReport(record), runMockReport(record)]);
  expect(reviewLearningAnswer).toHaveBeenCalledTimes(1);
  jest.mocked(getLearningReviewPricing).mockResolvedValue({ ...pricing, available: 5 });
  await runMockReport(record);
  expect(reviewLearningAnswer).toHaveBeenCalledTimes(2);
  expect(jest.mocked(reviewLearningAnswer).mock.calls[1][0].mock?.itemId).toBe(items[1].id);
  expect((await loadMockReport(record.id))?.jobs.map((job) => job.status)).toEqual(['completed', 'completed']);
  await deleteLearningRecord(record.id);
  expect(await loadMockReport(record.id)).toBeUndefined();
  expect(await getLearningRecords()).toEqual([]);
});

it('keeps scoring with bonus or legacy points when the receipt shows zero base points', async () => {
  const record = await submit('complete', [asset(0), asset(1)]);
  jest.mocked(getLearningReviewPricing).mockResolvedValue({ ...pricing, available: 10 });
  jest.mocked(reviewLearningAnswer).mockImplementation(async (_input, _signal, id) => {
    const result = response(id!);
    result.aiPoints!.remaining = 0;
    return result;
  });
  await runMockReport(record);
  expect(reviewLearningAnswer).toHaveBeenCalledTimes(2);
  expect((await loadMockReport(record.id))?.jobs.map((job) => job.status)).toEqual(['completed', 'completed']);
});

it('requires a fresh confirmation of a lower price after a rejected initial freeze, keeping the exact same answers', async () => {
  const record = await submit('early');
  const changed = { ...pricing, costs: { ...pricing.costs, transcription: 4 }, ruleVersion: 'new' };
  jest.mocked(getLearningReviewPricing).mockResolvedValue(changed);
  jest.mocked(freezeMockReport).mockRejectedValueOnce(new Error('mock_report_quote_changed'));
  jest.mocked(reviewLearningAnswer).mockImplementation(async (_input, _signal, id) => {
    const result = response(id!);
    Object.assign(result.aiPoints!, { charged: 4, estimated: 4, ruleVersion: 'new' });
    return result;
  });
  const view = await render(<MockReport record={record} onOpen={jest.fn()} />);
  await waitFor(() => expect(view.getByText(/报价已更新 · 最多 4 点/)).toBeTruthy());
  await fireEvent.press(view.getByText('暂不评分'));
  await runMockReport(record);
  expect(freezeMockReport).toHaveBeenCalledTimes(1);
  expect(reviewLearningAnswer).not.toHaveBeenCalled();
  await fireEvent.press(view.getByText('查看新报价'));
  await fireEvent.press(view.getByText('确认新报价并评分'));
  await waitFor(() => expect(view.getByText(/已评 1 \/ 1 题 · 已用 4 点/)).toBeTruthy());
  const original = jest.mocked(freezeMockReport).mock.calls[0][0];
  expect(freezeMockReport).toHaveBeenNthCalledWith(2, {
    ...original, points: 4, ruleVersion: 'new', ready: [{ ...original.ready[0], unitPoints: 4 }],
  });
  expect(reviewLearningAnswer).toHaveBeenCalledTimes(1);
  expect((await loadMockReport(record.id))?.proposed).toBeUndefined();
  await view.unmount();
});

it('does not re-quote a scope error, a network failure or an increase beyond authorization', async () => {
  const record = await submit('complete');
  for (const code of ['mock_report_scope_changed', 'timeout']) {
    jest.mocked(freezeMockReport).mockRejectedValueOnce(new Error(code));
    await runMockReport(record);
  }
  expect(getLearningReviewPricing).toHaveBeenCalledTimes(2);
  jest.mocked(getLearningReviewPricing).mockResolvedValueOnce(pricing)
    .mockResolvedValueOnce({ ...pricing, costs: { ...pricing.costs, transcription: 6 } });
  jest.mocked(freezeMockReport).mockRejectedValueOnce(new Error('mock_report_quote_changed'));
  await runMockReport(record);
  expect((await loadMockReport(record.id))?.proposed).toBeUndefined();
  expect(reviewLearningAnswer).not.toHaveBeenCalled();
});

it('keeps a frozen queue unchanged if a retry reports a price error', async () => {
  const record = await submit('complete');
  jest.mocked(reviewLearningAnswer).mockRejectedValueOnce(new Error('timeout'));
  jest.mocked(lookupAiOperation).mockResolvedValueOnce({ state: 'missing' });
  await runMockReport(record);
  expect((await loadMockReport(record.id))?.frozen).toBe(true);
  jest.mocked(freezeMockReport).mockRejectedValueOnce(new Error('mock_report_quote_changed'));
  await runMockReport(record, 'operation-1');
  expect((await loadMockReport(record.id))?.proposed).toBeUndefined();
  expect(getLearningReviewPricing).toHaveBeenCalledTimes(2);
  expect(reviewLearningAnswer).toHaveBeenCalledTimes(1);
});

it('does not upload if consent is withdrawn or a record disappears during pricing', async () => {
  const record = await submit('complete');
  jest.mocked(hasAiConsent).mockResolvedValueOnce(false);
  await runMockReport(record);
  expect(freezeMockReport).not.toHaveBeenCalled();
  jest.mocked(getLearningReviewPricing).mockImplementationOnce(async () => {
    await deleteLearningRecord(record.id);
    return pricing;
  });
  await runMockReport(record);
  expect(freezeMockReport).not.toHaveBeenCalled();
  expect(reviewLearningAnswer).not.toHaveBeenCalled();
});

it('retains selected Web blobs before cleanup and never includes audio in synchronized records', async () => {
  const os = Platform.OS;
  const reader = global.FileReader;
  const fetch = global.fetch;
  try {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    global.fetch = jest.fn(async () => ({ blob: async () => ({ size: 1000 }) })) as unknown as typeof global.fetch;
    global.FileReader = class {
      result = 'data:audio/wav;base64,YWJj';
      onload?: () => void;
      readAsDataURL() { this.onload?.(); }
    } as unknown as typeof FileReader;
    const record = await submit('early', [{ ...asset(0), storageKind: 'web-blob', uri: 'blob:temporary' }]);
    expect((await loadLearningRecordRecordings(record.id))[items[0].id].uri).toBe('data:audio/wav;base64,YWJj');
    expect(JSON.stringify(await getLearningRecords({ includeDetails: true }))).not.toContain('base64');
    await runMockReport(record);
    expect(jest.mocked(reviewLearningAnswer).mock.calls[0][0].recordingUri).toBe('data:audio/wav;base64,YWJj');
  } finally {
    global.FileReader = reader;
    global.fetch = fetch;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: os });
  }
});

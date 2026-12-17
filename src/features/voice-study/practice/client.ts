import { Platform } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { CURRENT_AI_CONSENT_POLICY_VERSION } from '@icao/contracts';
import type {
  PracticeReport,
  PracticeReportSummary,
  PracticeQuestion,
  PracticeLevel,
  PracticeMode,
} from '@icao/contracts/voice-practice';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import Storage from '@/platform/storage';
import { accountRequest } from '@/platform/account-request';
import { getApiBaseUrl } from '@/platform/api-client';
import { getNativeCommerceEnvironmentState } from '@/features/native-commercial-testflight/commerce-environment.native';
import {
  getLearningDataGeneration,
  captureLearningWriteContext,
  assertLearningWriteContext,
} from '@/features/sync/learning-sync.native';
import {
  retainArchiveFile,
  restoreArchiveFile,
  discardArchiveFile,
} from '@/features/learning-collaboration/archive-file';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
const base = '/v1/voice-practice/reports';
const prefix = 'icao.voice-practice.v1.';
let localQueue: Promise<unknown> = Promise.resolve();
function local<T>(fn: () => Promise<T>) {
  const next = localQueue.catch(() => undefined).then(fn);
  localQueue = next;
  return next;
}
const clearEpochs = new Map<string, number>();
function scope() {
  const o = getNativeCommerceEnvironmentState();
  if (!o.accountId || o.status !== 'active') throw new Error('请先登录');
  return `${prefix}${o.accountId}.${encodeURIComponent(getApiBaseUrl() ?? '')}.`;
}
export function listPracticeReports() {
  return accountRequest<PracticeReportSummary[]>(base);
}
export function getPracticeReport(id: string) {
  return accountRequest<PracticeReport>(`${base}/${id}`);
}
export async function savePracticeReport(report: PracticeReport) {
  const context = captureLearningWriteContext();
  const dataGeneration = await getLearningDataGeneration();
  assertLearningWriteContext(context);
  const r = await accountRequest<PracticeReport>(`${base}/${report.id}`, {
    method: 'PUT',
    body: {
      report: {
        ...report,
        attempts: report.attempts.map(
          ({ analysis: _analysis, analysisError: _error, ...attempt }) =>
            attempt,
        ),
      },
      dataGeneration,
    },
  });
  assertLearningWriteContext(context);
  return r;
}
export async function createPracticeReport(
  level: PracticeLevel,
  mode: PracticeMode,
  questions: PracticeQuestion[] = [],
  topicCategoryIds?: string[],
) {
  const now = new Date().toISOString();
  return savePracticeReport({
    id: randomUUID(),
    revision: 0,
    level,
    mode,
    topicCategoryIds,
    title: mode === 'exam' ? 'OPI 模拟考试' : '口语对练',
    questions,
    attempts: [],
    currentId: questions[0]?.id,
    createdAt: now,
    updatedAt: now,
  });
}
export function summarizePracticeReport(id: string) {
  return accountRequest<PracticeReport>(`${base}/${id}/summary/analyze`, {
    method: 'POST',
    body: { policyVersion: CURRENT_AI_CONSENT_POLICY_VERSION },
  });
}
export function analyzePracticeAttempt(id: string, aid: string) {
  return accountRequest<PracticeReport>(
    `${base}/${id}/attempts/${aid}/analyze`,
    { method: 'POST', body: { policyVersion: CURRENT_AI_CONSENT_POLICY_VERSION } },
  );
}
type Pending = {
  id: string;
  reportId: string;
  questionId: string;
  asset: RecordingAsset;
  transcript: string;
  createdAt: string;
  dataGeneration: number;
};
export async function savePracticeAnswer(
  report: PracticeReport,
  questionId: string,
  asset: RecordingAsset,
  transcript: string,
) {
  const assertOwner = captureCollaborationOwner(),
    context = captureLearningWriteContext(),
    root = scope(),
    epoch = clearEpochs.get(root) ?? 0,
    key = root + `pending.${report.id}.${asset.id}`;
  let pending: Pending | undefined =
    JSON.parse((await Storage.getItem(key)) ?? 'null') ?? undefined;
  assertOwner();
  assertLearningWriteContext(context);
  if (!pending) {
    const id = randomUUID(),
      dataGeneration = await getLearningDataGeneration();
    const retained = await retainArchiveFile(asset, id);
    try {
      assertOwner();
      assertLearningWriteContext(context);
      pending = {
        id,
        reportId: report.id,
        questionId,
        asset: retained,
        transcript,
        createdAt: asset.createdAt,
        dataGeneration,
      };
      await local(async () => {
        assertOwner();
        assertLearningWriteContext(context);
        if ((clearEpochs.get(root) ?? 0) !== epoch)
          throw new Error('学习数据已清除');
        await Storage.setItem(key, JSON.stringify(pending));
      });
    } catch (error) {
      await discardArchiveFile(retained);
      throw error;
    }
  }
  // A concurrent sync can add other attempts. Only this recording's durable
  // id is covered by the current call's review permission.
  return { report: await flushPracticeAnswer(key, pending, assertOwner), attemptId: pending.id };
}
async function flushPracticeAnswer(
  key: string,
  p: Pending,
  assertOwner: () => void,
) {
  assertOwner();
  if (p.dataGeneration !== (await getLearningDataGeneration()))
    throw new Error('学习数据已清除，此录音不再上传');
  let latest = await getPracticeReport(p.reportId);
  assertOwner();
  if (!latest.attempts.some((a) => a.id === p.id)) {
    const asset = await restoreArchiveFile(p.asset);
    assertOwner();
    const form = new FormData();
    form.append(
      'payload',
      JSON.stringify({
        id: p.id,
        durationMillis: Math.round(asset.durationMillis),
        dataGeneration: p.dataGeneration,
      }),
    );
    if (Platform.OS === 'web')
      form.append('audio', await (await fetch(asset.uri)).blob(), 'answer.wav');
    else
      form.append('audio', {
        uri: asset.uri,
        name: 'answer.wav',
        type: asset.mimeType,
      } as unknown as Blob);
    assertOwner();
    await accountRequest(`${base}/${p.reportId}/audio`, {
      method: 'POST',
      body: form,
    });
    assertOwner();
    latest = await getPracticeReport(p.reportId);
    if (!latest.attempts.some((a) => a.id === p.id))
      latest = await savePracticeReport({
        ...latest,
        // Persist the next exam position in the same revision as the answer.
        // response.done/background saving does not necessarily receive a model
        // `next` tool call; leaving currentId behind would record the next turn
        // against an already answered question and fail the server's order check.
        ...(latest.mode === 'exam' ? {
          currentId: latest.questions.find(q => !q.removed && q.kind === 'practice' &&
            q.id !== p.questionId && !latest.attempts.some(a => a.questionId === q.id))?.id,
        } : {}),
        attempts: [
          ...latest.attempts,
          {
            id: p.id,
            questionId: p.questionId,
            transcript: p.transcript,
            mediaId: p.id,
            createdAt: p.createdAt,
          },
        ],
      });
  }
  assertOwner();
  await Storage.removeItem(key);
  await discardArchiveFile(p.asset);
  return latest;
}
export async function retryPracticeAnswers(reportId: string) {
  const assertOwner = captureCollaborationOwner(),
    key = scope() + `pending.${reportId}.`;
  let latest = await getPracticeReport(reportId);
  for (const k of (await Storage.getAllKeys()).filter((k) =>
    k.startsWith(key),
  )) {
    const p = JSON.parse(
      (await Storage.getItem(k)) ?? 'null',
    ) as Pending | null;
    if (p) latest = await flushPracticeAnswer(k, p, assertOwner);
  }
  return latest;
}
export async function deletePracticeReport(id: string) {
  const assertOwner = captureCollaborationOwner(),
    root = scope();
  await accountRequest(`${base}/${id}`, { method: 'DELETE' });
  assertOwner();
  for (const key of (await Storage.getAllKeys()).filter((k) =>
    k.startsWith(root + `pending.${id}.`),
  )) {
    const p = JSON.parse(
      (await Storage.getItem(key)) ?? 'null',
    ) as Pending | null;
    if (p) await discardArchiveFile(p.asset);
    await Storage.removeItem(key);
  }
  await Storage.removeItem(root + id);
}
export async function clearPracticeLocalData(accountId: string) {
  const roots = (await Storage.getAllKeys())
    .filter((key) => key.startsWith(prefix + accountId + '.'))
    .map((key) => key.slice(0, key.indexOf('.pending.') + 1))
    .filter((key) => key.startsWith(prefix));
  const current = getNativeCommerceEnvironmentState();
  if (current.accountId === accountId && current.status === 'active')
    roots.push(scope());
  for (const root of roots)
    clearEpochs.set(root, (clearEpochs.get(root) ?? 0) + 1);
  await local(async () => {
    for (const key of (await Storage.getAllKeys()).filter((k) =>
      k.startsWith(prefix + accountId + '.'),
    )) {
      if (key.includes('.pending.')) {
        const p = JSON.parse(
          (await Storage.getItem(key)) ?? 'null',
        ) as Pending | null;
        if (p) await discardArchiveFile(p.asset);
      }
      await Storage.removeItem(key);
    }
  });
}

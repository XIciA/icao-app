import { recordingReviewCosts } from '@icao/contracts/learning-ai';
import type { AiAllowanceResponse, AiRuleCosts } from '@icao/contracts/commerce-rules';
import { contentReleaseOf, type ContentReleaseReference } from '@/features/question-bank/data/content-version.native';
import { withStudyMaterials } from '@/features/question-bank/lib/study-materials.native';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { MOCK_EXAM_MODULES } from './rules.native';
import type { MockExamConfig, MockExamItem, MockExamModuleId, MockExamSession } from './types.native';

export type ReportModule = Exclude<MockExamModuleId, 'listening'>;
export type ReportOwner = { accountId: string; environment: AiAllowanceResponse['environment'] };
export type ReportPricing = ReportOwner & {
  ruleVersion: string;
  costs: Pick<AiRuleCosts, 'transcription' | 'transcription_grammar' | 'transcription_opi'>;
  available: number;
};

export const reportCostKeys = recordingReviewCosts satisfies Record<ReportModule, keyof ReportPricing['costs']>;

// Passing true is the explicit switch-on action. On exam changes pass the previous
// selection, so re-adding a module never silently expands the authorized scope.
export function selectMockReportModules(config: MockExamConfig, request: boolean | readonly MockExamModuleId[] = false) {
  return MOCK_EXAM_MODULES[config.examType].filter((id): id is ReportModule =>
    id !== 'listening' && config.modules.includes(id) && (request === true || (request !== false && request.includes(id))));
}

type Question = {
  itemId: string;
  moduleId: ReportModule;
  source: MockExamItem['source'];
  release?: ContentReleaseReference;
  imageIds: string[];
  unitPoints: number;
};

function totals(questions: Question[]) {
  const modules = [...new Set(questions.map((item) => item.moduleId))].map((moduleId) => {
    const rows = questions.filter((item) => item.moduleId === moduleId);
    const unitPoints = rows[0].unitPoints;
    return { moduleId, count: rows.length, unitPoints, points: rows.length * unitPoints };
  });
  return { modules, points: modules.reduce((sum, row) => sum + row.points, 0) };
}

export function quoteMockReport(session: MockExamSession, selection: readonly ReportModule[], pricing: ReportPricing) {
  const selected = selectMockReportModules(session.config, selection);
  const questions: Question[] = [];
  const seen = new Set<string>();
  for (const item of session.items) {
    const { id, moduleId, card, source } = item;
    if (moduleId === 'listening' || !selected.includes(moduleId) || card.kind === 'image' || card.retired) continue;
    const unitPoints = pricing.costs[reportCostKeys[moduleId]];
    if (!Number.isSafeInteger(unitPoints) || unitPoints <= 0 || !pricing.ruleVersion || !pricing.accountId) {
      throw new Error('mock_report_pricing_unavailable');
    }
    if (seen.has(id) || source.bankId !== moduleId || source.cardId !== card.id ||
      source.topicId !== item.topic.id || source.categoryId !== item.category.id || item.dataset.id !== moduleId) {
      throw new Error('mock_report_invalid_paper');
    }
    seen.add(id);
    const release = contentReleaseOf(item.topic) ?? contentReleaseOf(item.dataset);
    questions.push({
      itemId: id, moduleId, source: { ...source }, unitPoints, release: release && { ...release },
      imageIds: withStudyMaterials(item).materials?.map((image) => image.id) ?? [],
    });
  }
  const costs = totals(questions);
  const { accountId, environment, ruleVersion, available } = pricing;
  return {
    sessionId: session.id, owner: { accountId, environment }, ruleVersion, questions, ...costs,
    available, affordable: Number.isSafeInteger(available) && available >= costs.points,
  };
}

export type ReportQuote = ReturnType<typeof quoteMockReport>;

// The builder already chose the questions. Reset the provisional clock only on
// explicit start, after dismissing any stale result from a previous exam scope.
export function startQuotedMockExam(
  session: MockExamSession, config: MockExamConfig, quote: ReportQuote, startedAt: Date,
): MockExamSession {
  const selected = MOCK_EXAM_MODULES[config.examType].filter((id) => config.modules.includes(id));
  if (quote.sessionId !== session.id || session.config.examType !== config.examType ||
      session.config.modules.length !== selected.length || selected.some((id) => !session.config.modules.includes(id))) {
    throw new Error('mock_report_stale_paper');
  }
  if (!quote.affordable) throw new Error('mock_report_insufficient_balance');
  return { ...session, startedAt: startedAt.toISOString() };
}

export type VerifiedAnswer = {
  recording: Pick<RecordingAsset, 'id' | 'cardId' | 'sessionId'>;
  readable: boolean;
  readableImageIds?: readonly string[];
};
export type VerifiedAnswers = Readonly<Record<string, VerifiedAnswer | undefined>>;
type Skipped = { itemId: string; moduleId: ReportModule; reason: 'unanswered' | 'unavailable' | 'missing_image' };

export function checkReportMedia(sessionId: string, question: Question, answer?: VerifiedAnswer): Skipped['reason'] | undefined {
  if (!answer) return 'unanswered';
  const recording = answer.recording;
  if (!answer.readable || !recording?.id || recording.cardId !== question.source.cardId || recording.sessionId !== sessionId) {
    return 'unavailable';
  }
  if (question.imageIds.some((id) => !answer.readableImageIds?.includes(id))) return 'missing_image';
}

// Preview only. The caller checks media using the existing repository before confirmation.
// Do not persist URIs, blobs, raw audio or learner text in the batch metadata.
export function prepareMockReport(quote: ReportQuote, answers: VerifiedAnswers) {
  const ready: (Question & { recordingId: string })[] = [];
  const skipped: Skipped[] = [];
  for (const question of quote.questions) {
    const { itemId, moduleId } = question;
    const answer = answers[itemId];
    const reason = checkReportMedia(quote.sessionId, question, answer);
    if (reason) skipped.push({ itemId, moduleId, reason });
    else ready.push({ ...question, recordingId: answer!.recording.id });
  }
  return { owner: quote.owner, sessionId: quote.sessionId, ruleVersion: quote.ruleVersion, ready, skipped, ...totals(ready) };
}

export type ReportPreview = ReturnType<typeof prepareMockReport>;

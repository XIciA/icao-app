import { beforeEach, describe, it, expect, vi } from 'vitest';
import { practiceDimensions, type PracticeAnalysis, type PracticeDimensions, type PracticeReport } from '@icao/contracts/voice-practice';
import { overallContentSchema, practiceReportSchema, practiceReviewSchema } from '../../src/voice-study/practice.schemas';
import { AiService, type AiOperationGrant } from '../../src/ai/ai.service';
import { generateTurbo, turboEnabled } from '../../src/ai/turbo-provider';
import { AiController } from '../../src/ai/ai.controller';

vi.mock('../../src/ai/turbo-provider', () => ({
  TURBO_MODEL: 'turbo-test', turboEnabled: vi.fn(), generateTurbo: vi.fn(),
}));
const dimensions = () => Object.fromEntries(practiceDimensions.map(key => [key, {
  description: '表达清楚。', suggestion: '保持完整表达。', evidence: 'observed',
}])) as PracticeDimensions;
const id = '12345678-1234-4123-8123-123456789012';
const now = new Date().toISOString();
const audio = { bytes: Buffer.from('private-recording'), mimeType: 'audio/wav' };
const grant = {} as AiOperationGrant;
const report = (analysis: PracticeAnalysis): PracticeReport => ({
  id, revision: 1, level: 'icao4', mode: 'free', title: 'practice',
  questions: [{ id: 'q', text: 'Why?', category: 'OPI', kind: 'practice' }],
  attempts: [{ id, questionId: 'q', mediaId: id, transcript: 'Previous transcription', createdAt: now, analysis }],
  createdAt: now, updatedAt: now,
});
const legacy: PracticeAnalysis = { content: '旧建议', language: 'old', organization: 'old', corrected: 'Hello', polished: 'Hello' };
let ai: AiService;
const run = vi.fn(async (v: {action: () => Promise<{data: object}>}) => ({ ...(await v.action()).data, aiPoints: { charged: 3 } }));
function provider(output: unknown) {
  vi.mocked(generateTurbo).mockImplementation(async input => ({
    data: input.validate(structuredClone(output)), meta: { audioDurationSeconds: input.audio ? 1.5 : undefined },
  }));
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(turboEnabled).mockReturnValue(true);
  ai = new AiService({} as never, {} as never, {} as never);
  Object.assign(ai, { run });
});

describe('private practice feedback', () => {
  it('does not guess which dimension an unlabeled overall finding belongs to', () => {
    expect(overallContentSchema.safeParse({overview:'本次进步明显。', dimensions:Object.values(dimensions())}).success).toBe(false);
    expect(overallContentSchema.safeParse({overview:'本次进步明显。', dimensions:dimensions()}).success).toBe(true);
  });

  it('hears this recording with its topic and prior context, excluding this turn’s potentially inaccurate captions', async () => {
    provider({ dimensions: dimensions(), polished: 'I enjoy flying.', improvementNote: '先说明理由。' });
    const previousTurns = [{ question: 'Did you fly?', answer: 'Yes.' }];
    const result = await ai.practiceReview('u', 'r', { question: 'Why?', audio, previousTurns }, grant, 'op');
    expect(generateTurbo).toHaveBeenCalledTimes(1);
    const call = vi.mocked(generateTurbo).mock.calls[0]![0];
    expect(call.audio).toBe(audio);
    expect(JSON.parse(call.prompt)).toEqual({ question: 'Why?', previousTurns });
    expect(call.system).toContain('直接听本次录音');
    expect(result).toMatchObject({ version: 5, audioEvidence: { status: 'reviewed', durationMillis: 1500 } });
    expect(result).not.toHaveProperty('aiPoints');
    expect(result.dimensions?.pronunciation.evidence).toBe('observed');
    expect(practiceReportSchema.safeParse(report(result)).success).toBe(true);
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ provider: 'ark', pointCapability: 'opi_refinement', operationId: 'op' }));
  });

  it('uses each saved evaluation in order without uploading audio, transcripts or media identifiers again', async () => {
    provider({ dimensions: dimensions(), overview: '本轮回答切题。' });
    const current = report({ ...legacy, version: 5, dimensions: dimensions(), audioEvidence: { status: 'reviewed' } });
    current.attempts.push({ ...current.attempts[0]!, id: '12345678-1234-4123-8123-123456789013' });
    const result = await ai.practiceOverall('u', 'r', current, grant, 'op');
    const call = vi.mocked(generateTurbo).mock.calls[0]![0];
    expect(call.audio).toBeUndefined();
    expect(call.prompt).not.toContain('Previous transcription');
    expect(call.prompt).not.toContain(id);
    expect(JSON.parse(call.prompt).map((item: {questionIndex: number}) => item.questionIndex)).toEqual([1, 1]);
    expect(result).toMatchObject({ version: 5, basis: 'audio', attemptIds: current.attempts.map(a => a.id) });
    expect(result.dimensions.fluency.evidence).toBe('observed');
    expect(result).not.toHaveProperty('aiPoints');
    expect(practiceReportSchema.safeParse({ ...current, overall: result }).success).toBe(true);
  });

  it('never treats transcript-only legacy sound judgments as audio observations', async () => {
    const values = dimensions();
    values.pronunciation.description = '旧文字推断';
    const old = report({ ...legacy, version: 4, dimensions: values });
    provider({ dimensions: dimensions(), overview: '本轮回答切题。' });
    const result = await ai.practiceOverall('u', 'r', old, grant, 'op');
    expect(result.basis).toBe('text');
    expect(result.dimensions.pronunciation.evidence).toBe('insufficient');
    expect(result.dimensions.fluency.evidence).toBe('insufficient');
    expect(vi.mocked(generateTurbo).mock.calls[0]![0].prompt).not.toContain('旧文字推断');
    expect(practiceReportSchema.safeParse(old).success).toBe(true);
    expect(practiceReportSchema.safeParse(report(legacy)).success).toBe(true);
  });

  it('requires all six dimensions and rejects invented scores', async () => {
    const values = dimensions();
    const invalid = { dimensions: { ...values, pronunciation: { ...values.pronunciation, score: 5 } }, polished: '', improvementNote: '' };
    expect(practiceReviewSchema.safeParse(invalid).success).toBe(false);
    provider(invalid);
    await expect(ai.practiceReview('u', 'r', { question: 'Why?', audio }, grant, 'op')).rejects.toThrow();
  });

  it('refuses to fall back or debit a new operation when unavailable', async () => {
    vi.mocked(turboEnabled).mockReturnValue(false);
    await expect(ai.practiceReview('u', 'r', { question: 'Why?', audio }, grant, 'op')).rejects.toThrow('ai_not_configured');
    await expect(ai.practiceOverall('u', 'r', report(legacy), grant, 'op')).rejects.toThrow('ai_not_configured');
    await expect(ai.practiceTranscribe('u', 'r', audio.bytes, audio.mimeType, grant, new AbortController().signal, 'op')).rejects.toThrow('ai_not_configured');
    expect(generateTurbo).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it('retains internal recognition for custom questions and re-recordings, with no selectable model', async () => {
    provider({ transcript: '  Fly now.  ' });
    const request = {
      id: 'r', user: { id: 'u' }, headers: { 'x-ai-operation-id': id }, raw: { once: vi.fn() },
      file: vi.fn(async () => ({ fieldname: 'audio', file: { truncated: false }, mimetype: audio.mimeType, toBuffer: async () => audio.bytes })),
    };
    vi.spyOn(ai, 'admitOperation').mockResolvedValue(grant);
    const controller = new AiController(ai);
    const result = await controller.practiceTranscribe(request as never);
    expect(result.data.transcript).toBe('Fly now.');
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ pointCapability: 'transcription', operationId: id, provider: 'ark' }));
    await expect(controller.practiceTranscribe({ ...request, headers: {} } as never)).rejects.toThrow('invalid_ai_operation_id');
    provider({ transcript: '   ' });
    await expect(controller.practiceTranscribe(request as never)).rejects.toThrow('no_speech_detected');
  });
});

it('uses the old text provider only for explicit legacy grants and never as a fallback', async () => {
  const oldGrant = { policyVersion: 'ai-learning-privacy-v4' } as AiOperationGrant;
  const previous = {
    textModel: () => 'legacy',
    generateValidated: vi.fn().mockResolvedValueOnce({
      data: { dimensions: dimensions(), polished: 'My answer.', improvementNote: '保持简洁。' }, meta: {},
    }).mockResolvedValueOnce({ data: { overview: '切题。', dimensions: dimensions() }, meta: {} }),
  };
  const service = new AiService({} as never, previous as never, {} as never);
  Object.assign(service, { run });
  const text = { question: 'Why?', answer: 'My answer.' };
  vi.mocked(turboEnabled).mockReturnValue(false);
  const result = await service.practiceReview('u', 'r', text, oldGrant, 'old-op');
  expect(result.version).toBe(4);
  expect(result.audioEvidence).toBeUndefined();
  expect(result.dimensions?.pronunciation.evidence).toBe('limited');
  const summary = await service.practiceOverall('u', 'r', report(result), oldGrant, 'summary-op');
  expect(summary.version).toBe(4);
  expect(summary.dimensions.fluency.evidence).toBe('limited');
  await expect(service.practiceReview('u', 'r', { question: 'Why?', audio }, oldGrant, 'op')).rejects.toThrow('ai_consent_required');
  await expect(service.practiceReview('u', 'r', text, grant, 'op')).rejects.toThrow('ai_consent_required');
  await expect(service.practiceReview('u', 'r', { question: 'Why?', audio }, grant, 'op')).rejects.toThrow('ai_not_configured');
  expect(previous.generateValidated).toHaveBeenCalledTimes(2);
  expect(generateTurbo).not.toHaveBeenCalled();
});

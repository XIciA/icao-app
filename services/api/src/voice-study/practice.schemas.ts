import { z } from 'zod';
import { PRACTICE_QUESTION_LIMIT } from '@icao/contracts/voice-practice';
const id = z.string().uuid();
export const practiceQuestionSchema = z
  .object({
    id: z.string().min(1).max(240),
    text: z.string().min(1).max(6000),
    category: z.string().max(200),
    topic: z.string().max(200).optional(),
    kind: z.enum(['practice', 'discussion']),
    source: z
      .object({
        categoryId: z.string().max(200),
        topicId: z.string().max(200),
        cardId: z.string().max(200),
      })
      .strict()
      .optional(),
    image: z.string().max(2000).optional(),
    imageAlt: z.string().max(2000).optional(),
    tier: z.number().int().min(0).max(20).optional(),
    removed: z.boolean().optional(),
    explanation: z.string().max(12000).optional(),
  })
  .strict();
export const feedbackSchema = z.object({
  description: z.string().min(1).max(1200), suggestion: z.string().min(1).max(1200),
  evidence: z.enum(['observed', 'limited', 'insufficient']),
}).strict();
export const dimensionsSchema = z.object({
  pronunciation: feedbackSchema, structure: feedbackSchema, vocabulary: feedbackSchema,
  fluency: feedbackSchema, comprehension: feedbackSchema, interactions: feedbackSchema,
}).strict();
export const overallContentSchema = z.object({ overview: z.string().min(1).max(1600), dimensions: dimensionsSchema }).strict();
export const overallSchema = overallContentSchema.extend({
  version: z.union([z.literal(4), z.literal(5)]).optional(),
  basis: z.enum(['audio', 'text']).optional(),
  attemptIds: z.array(id).max(1000),
});
export const practiceAnalysisSchema = z.object({
  content: z.string().max(4000), language: z.string().max(4000), organization: z.string().max(4000),
  corrected: z.string().max(12000), polished: z.string().max(12000), consolidate: z.boolean().optional(),
  version: z.union([z.literal(3), z.literal(4), z.literal(5)]).optional(), dimensions: dimensionsSchema.optional(),
  audioEvidence: z.object({ status: z.enum(['reviewed', 'unavailable']), reason: z.string().max(400).optional(), durationMillis: z.number().optional() }).strict().optional(),
  improvementNote: z.string().max(1200).optional(),
}).strict();
export const practiceReviewSchema = z.object({
  dimensions: dimensionsSchema, polished: z.string().max(12000), improvementNote: z.string().max(1200),
}).strict();
export const practiceTranscriptSchema = z.object({ transcript: z.string().trim().max(12000) }).strict();
export const practiceReportSchema = z
  .object({
    id,
    revision: z.number().int().nonnegative(),
    overall: overallSchema.optional(),
    level: z.enum(['preview', 'icao4', 'icao5']),
    mode: z.enum(['list', 'free', 'exam']),
    topicCategoryIds: z.array(z.string().min(1).max(200)).min(1).max(32).optional(),
    title: z.string().max(200),
    questions: z.array(practiceQuestionSchema).max(PRACTICE_QUESTION_LIMIT),
    attempts: z
      .array(
        z
          .object({
            id,
            questionId: z.string().max(240),
            transcript: z.string().trim().max(12000),
            mediaId: id,
            createdAt: z.string().datetime(),
            analysis: practiceAnalysisSchema.optional(),
            analysisError: z.boolean().optional(),
          })
          .strict(),
      )
      .max(1000),
    currentId: z.string().max(240).optional(),
    queueId: z.string().max(240).optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    duration: z.object({ kind: z.enum(['call', 'answers']), millis: z.number().int().nonnegative() }).strict().optional(),
    deadline: z.string().datetime().optional(),
    endedAt: z.string().datetime().optional(),
  })
  .strict()
  .superRefine((r, c) => {
    const topics = r.topicCategoryIds;
    if (topics && (r.mode === 'exam' || new Set(topics).size !== topics.length ||
        topics.some(id => !r.questions.some(q => q.kind === 'practice' && q.source?.categoryId === id))))
      c.addIssue({ code: 'custom', message: 'invalid_practice_topics' });
    const ids = new Set(r.questions.map((q) => q.id));
    if (
      ids.size !== r.questions.length ||
      new Set(r.attempts.map((a) => a.id)).size !== r.attempts.length ||
      r.attempts.some((a) => !ids.has(a.questionId)) ||
      (r.currentId && !ids.has(r.currentId))
    )
      c.addIssue({ code: 'custom', message: 'invalid_practice_identity' });
  });

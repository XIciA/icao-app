import { z } from 'zod';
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
export const practiceAnalysisSchema = z
  .object({
    content: z.string().max(4000),
    language: z.string().max(4000),
    organization: z.string().max(4000),
    corrected: z.string().max(12000),
    polished: z.string().max(12000),
    consolidate: z.boolean().optional(),
  })
  .strict();
export const practiceReportSchema = z
  .object({
    id,
    revision: z.number().int().nonnegative(),
    level: z.enum(['preview', 'icao4', 'icao5']),
    mode: z.enum(['list', 'free', 'exam']),
    title: z.string().max(200),
    questions: z.array(practiceQuestionSchema).max(500),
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
    deadline: z.string().datetime().optional(),
    endedAt: z.string().datetime().optional(),
  })
  .strict()
  .superRefine((r, c) => {
    const ids = new Set(r.questions.map((q) => q.id));
    if (
      ids.size !== r.questions.length ||
      new Set(r.attempts.map((a) => a.id)).size !== r.attempts.length ||
      r.attempts.some((a) => !ids.has(a.questionId)) ||
      (r.currentId && !ids.has(r.currentId))
    )
      c.addIssue({ code: 'custom', message: 'invalid_practice_identity' });
  });

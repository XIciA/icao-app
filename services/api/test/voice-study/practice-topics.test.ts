import { expect, it } from 'vitest';
import { practiceReportSchema } from '../../src/voice-study/practice.schemas';

const now = new Date().toISOString();
const report = {
  id: '12345678-1234-4123-8123-123456789012', revision: 1,
  level: 'icao4', mode: 'list', title: '口语对练', createdAt: now, updatedAt: now,
  questions: ['weather', 'abnormal'].map(categoryId => ({
    id: categoryId, kind: 'practice', category: categoryId, text: 'Why?',
    source: { categoryId, topicId: 't', cardId: 'c' },
  })),
  attempts: [],
};
it('persists tag scope separately from fixed lists, including during a free-chat break', () => {
  expect(practiceReportSchema.parse(report).topicCategoryIds).toBeUndefined();
  const tagged = { ...report, topicCategoryIds: ['weather'] };
  expect(practiceReportSchema.parse(tagged).topicCategoryIds).toEqual(['weather']);
  expect(practiceReportSchema.parse({ ...tagged, mode: 'free' }).topicCategoryIds).toEqual(['weather']);
  expect(practiceReportSchema.safeParse({ ...tagged, mode: 'exam' }).success).toBe(false);
  for (const ids of [[], ['weather', 'weather'], ['other']]) {
    expect(practiceReportSchema.safeParse({ ...tagged, topicCategoryIds: ids }).success).toBe(false);
  }
});

import type { PracticeQuestion, PracticeReport } from '@icao/contracts/voice-practice';

export function pendingQuestions(report: PracticeReport) {
  const answered = new Set(report.attempts.map(a => a.questionId));
  return report.questions.filter(q => q.kind === 'practice' && !q.removed && !answered.has(q.id));
}

export function selectedTopics(report: PracticeReport) {
  if (report.mode !== 'list' || !report.topicCategoryIds?.length) return undefined;
  return report.topicCategoryIds.flatMap(id => {
    const question = report.questions.find(q => q.source?.categoryId === id);
    return question ? [question.category] : [];
  });
}

// Keep removed questions in the exclusion set. A picture is part of a question:
// "Describe this picture" with two different pictures is not a duplicate.
export function practiceExclusions(questions: readonly PracticeQuestion[]) {
  const ids = new Set<string>();
  const prompts = new Set<string>();
  const key = (q: PracticeQuestion) =>
    JSON.stringify([q.image, q.text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.?!]+$/, '')]);
  const add = (q: PracticeQuestion) => {
    if (q.kind !== 'practice') return;
    ids.add(q.id);
    prompts.add(key(q));
  };
  questions.forEach(add);
  return { add, has: (q: PracticeQuestion) => ids.has(q.id) || prompts.has(key(q)) };
}

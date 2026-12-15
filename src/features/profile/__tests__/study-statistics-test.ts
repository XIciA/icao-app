import { studyStatistics } from '../study-statistics';

const today = new Date(2026, 0, 1, 9);
const record = (day: number) => ({ id: String(day), bankId: 'listening' as const, createdAt: new Date(2026, 0, day, 8).toISOString(), durationSeconds: 75, completedCount: 1, studiedCount: 3 });

it('rolls over local years, groups sessions by day and keeps streaks separate from the selected range', () => {
  const stats = studyStatistics([record(-9), record(-8), record(-7), record(0), record(1)], today);
  expect(stats.total).toMatchObject({ days: 5, questions: 15, seconds: 375 });
  expect(stats.longest).toBe(3);
  expect(stats.streak).toBe(2);
  expect(stats.range('week').days).toBe(2);
  expect(stats.range('month').days).toBe(5);
  expect(stats.range('year').items.slice(-2).map(m => m.days)).toEqual([4,1]);
  expect(stats.range('year').banks.get('listening')).toBe(375);
  expect(studyStatistics([record(0)], today).streak).toBe(0);
});

it('counts the latest revision once, uses mock answers and excludes AI results and invalid dates', () => {
  const stats = studyStatistics([
    { ...record(0), sessionId: 'abc' },
    { ...record(1), sessionId: 'abc' },
    { ...record(1), id: 'ai', recordType: 'ai_result' },
    { ...record(1), id: 'mock', recordType: 'mock_exam', bankId: 'mock_exam', answeredCount: 17 },
    { ...record(1), id: 'bad', createdAt: 'bad date' },
  ], today);
  expect(stats.count).toBe(2);
  expect(stats.total).toMatchObject({ days: 1, seconds: 150, questions: 20 });
  expect(stats.range('week').items[6].questions).toBe(20);
  expect(studyStatistics([], today).total.days).toBe(0);
});

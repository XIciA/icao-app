import { expect, it } from 'vitest';
import { teachingExam, examToday, examDraft, changeExamDate, examError } from '@icao/contracts/learning-collaboration';

it('uses the China calendar day and never infers failure from a missing result', () => {
  expect(teachingExam({ examPassed:false }).summary).toBe('待报名');
  expect(teachingExam({ examTime:'预计三月' }).summary).toBe('待报名');
  const d = { examDate:'2026-03-01' };
  expect(teachingExam(d, examToday(new Date('2026-03-01T15:59:59Z'))).summary).toBe('待考试 · 2026-03-01');
  expect(teachingExam(d, examToday(new Date('2026-03-01T16:00:00Z'))).summary).toBe('待出成绩 · 2026-03-01');
  expect(teachingExam({ ...d, examPassed:true,passDate:'2026-03-04' }).summary).toBe('已通过 · 通过于 2026-03-04');
});
it('preserves deliberate pass date changes and prevents premature results', () => {
  const d = changeExamDate(examDraft({examPassed:true}), '2026-03-01');
  expect(d.passDate).toBe('2026-03-01');
  expect(changeExamDate({...d,passDate:'2026-03-03'},'2026-03-02').passDate).toBe('2026-03-03');
  expect(examError(d,'2026-02-28')).not.toBe('');
  expect(examError({...d,passDate:'2026-03-06'},'2026-03-04')).not.toBe('');
  expect(examError(d,'2026-03-01')).toBe('');
});

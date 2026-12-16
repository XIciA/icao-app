/** Dates are calendar days in China. Passing an exam never closes an enrolment. */
export type TeachingExamFields = {
  examDate?: string;
  examTime?: string; // historical free-form scheduling text
  examPassed?: boolean;
  passDate?: string;
  examRevision?: string;
  legacyExamTime?: string;
  examResults?: { date: string; result: '未通过' | '已通过'; passDate?: string }[];
};
export const examChoices = { planned: '待报名', scheduled: '待考试', failed: '未通过', passed: '已通过' } as const;
export type TeachingExamDraft = {
  kind: 'exam-status'; choice: keyof typeof examChoices; date: string; passDate: string; revision: string;
};

export function examToday(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function teachingExam(d: TeachingExamFields = {}, today = examToday()) {
  const date = d.examDate && validDate(d.examDate) ? d.examDate :
    d.examTime && validDate(d.examTime) ? d.examTime : '';
  const label = d.examPassed ? '已通过' : !date ? '待报名' : date < today ? '待出成绩' : '待考试';
  const when = d.examPassed ? d.passDate : date;
  const detail = when ? (d.examPassed ? '通过于 ' : '') + when : '';
  return { label, date, detail, summary: [label, detail].filter(Boolean).join(' · ') };
}

export function examOptions(draft: TeachingExamDraft, today = examToday()) {
  return { ...examChoices, scheduled: draft.date && draft.date < today ? '待出成绩' : '待考试' };
}
export function examDraft(d: TeachingExamFields): TeachingExamDraft {
  const { date } = teachingExam(d);
  return { kind: 'exam-status', revision: d.examRevision || '', choice: d.examPassed ? 'passed' : date ? 'scheduled' : 'planned',
    date, passDate: d.passDate || date };
}
export function changeExamDate(d: TeachingExamDraft, date: string): TeachingExamDraft {
  return { ...d, date, passDate: !d.passDate || d.passDate === d.date ? date : d.passDate };
}
export function examPayload(d: TeachingExamDraft): TeachingExamDraft {
  return { ...d, date: d.choice === 'planned' ? '' : d.date, passDate: d.choice === 'passed' ? d.passDate : '' };
}
export function examError(input: TeachingExamDraft, today = examToday()) {
  if (input.choice === 'planned') return input.date || input.passDate ? '待报名无需填写日期' : '';
  if (!validDate(input.date)) return '请填写有效的考试日期';
  if (input.choice !== 'passed' && input.passDate) return '只有已通过的考试可以填写通过日期';
  if (input.choice === 'scheduled') return '';
  if (input.date > today) return '考试日期尚未到，不能录入结果';
  if (input.choice === 'passed') {
    if (!validDate(input.passDate)) return '请填写有效的通过日期';
    if (input.passDate < input.date || input.passDate > today) return '通过日期应在考试当天至今天之间';
  }
  return '';
}

import { useState } from 'react';
import {
  changeExamDate, examOptions, examDraft, examError, examPayload, teachingExam,
  type TeachingDossier, type TeachingExamDraft,
} from '@icao/contracts/learning-collaboration';

type Props = { dossier: TeachingDossier; busy: boolean; run: (path: string, body: unknown) => Promise<boolean> };

export function TeachingExamEditor({ dossier, busy, run }: Props) {
  const [draft, setDraft] = useState<TeachingExamDraft>();
  const exam = teachingExam(dossier);
  const error = draft && (draft.revision !== (dossier.examRevision || '') ? '考试信息已更新，请取消后重新编辑' : examError(examPayload(draft)));
  async function save() {
    if (draft && !busy && !error && await run(`/${dossier.studentId}/learning`, examPayload(draft))) setDraft(undefined);
  }
  if (draft) return <>
    <label>考试状态<select disabled={busy} value={draft.choice}
      onChange={e => setDraft({ ...draft, choice: e.target.value as TeachingExamDraft['choice'] })}>
      {Object.entries(examOptions(draft)).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
    </select></label>
    {draft.choice !== 'planned' && <label>考试日期<input required type="date" value={draft.date} disabled={busy}
      onChange={e => setDraft(changeExamDate(draft, e.target.value))}/></label>}
    {draft.choice === 'passed' && <label>通过日期<input required type="date" value={draft.passDate} min={draft.date} disabled={busy}
      onChange={e => setDraft({ ...draft, passDate: e.target.value })}/></label>}
    {draft.choice === 'failed' && <p>本次结果将保存在考试记录中，首页将回到待报名。</p>}
    {draft.choice === 'scheduled' && <p>考试日后将自动显示待出成绩。</p>}
    {error && <p role="alert">{error}</p>}
    <div className="actions">
      <button disabled={busy} onClick={() => setDraft(undefined)}>取消</button>
      <button disabled={busy || !!error} onClick={() => void save()}>保存考试信息</button>
    </div>
  </>;
  return <>
    <p>考试状态 <span className={dossier.examPassed ? 'exam-passed' : 'exam-pending'}>{exam.label}</span></p>
    {exam.date && <p>考试日期 {exam.date}</p>}
    {dossier.examTime && dossier.examTime !== exam.date && <p>原考试安排 {dossier.examTime}</p>}
    {dossier.legacyExamTime && <p>历史考试安排 {dossier.legacyExamTime}</p>}
    {dossier.examPassed && <p>通过日期 {dossier.passDate || '待补充'}</p>}
    <button disabled={busy} onClick={() => setDraft(examDraft(dossier))}>编辑考试信息</button>
    {!!dossier.examResults?.length && <details><summary>考试记录</summary>
      {dossier.examResults.slice().reverse().map((item, i) => <p key={i}>{item.date} · {item.result}{item.passDate && ' · 通过于 ' + item.passDate}</p>)}
    </details>}
  </>;
}

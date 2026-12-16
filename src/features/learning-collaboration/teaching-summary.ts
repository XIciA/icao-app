import { countsAsRegularLesson, teachingHomeworkStatus, type TeachingDashboard } from '@icao/contracts/learning-collaboration';

/** Summary for the signed-in profile and the teaching dashboard share exactly the same scope. */
export function teachingSummary(dashboard: TeachingDashboard) {
  const teacher = dashboard.profile?.role === 'teacher';
  const students = dashboard.relations ?? [];
  const passedIds = new Set(dashboard.dossiers?.filter(d => d.examPassed).map(d => d.studentId));
  const passed = students.filter(s => passedIds.has(s.studentId)).length;
  const closed = new Set(dashboard.dossiers?.filter(d => d.graduated).map(d => d.studentId));
  const activeCount = students.filter(s => !closed.has(s.studentId)).length;
  const active = (dashboard.items ?? []).filter(item => item.status !== 'void');
  // Historical credits may belong to a different instructor.
  const taught = active.filter(item => item.teacherId === dashboard.profile?.userId && countsAsRegularLesson(item)).length;
  const homework = active.filter(item => item.kind === 'homework');
  const questions = active.filter(item => item.kind === 'question');
  const homeworkCount = homework.filter(item => teachingHomeworkStatus(item) === (teacher ? 'submitted' : 'pending')).length;
  const questionCount = questions.filter(item => item.status === 'pending').length;
  const homeworkUnread = homework.some(item => item.unread);
  const questionUnread = questions.some(item => item.unread);
  const unread = homeworkUnread || questionUnread;
  const tasks = [homeworkCount ? `待批 ${homeworkCount}` : '', questionCount ? `答疑 ${questionCount}` : ''].filter(Boolean).join(' · ');
  const detail = teacher ? tasks || `${activeCount} 位在读` : homeworkCount ? `${homeworkCount} 份待交` :
    unread ? '老师有新回复' : students[0]?.name ? `${students[0].name}带教` : '待分配教师';
  return { activeCount, passed, taught, homeworkCount, questionCount, homeworkUnread, questionUnread, detail, unread };
}

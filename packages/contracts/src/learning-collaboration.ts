export type TeachingRole = 'student' | 'teacher';
export type TeachingProfile = { accessSuspended?: boolean; userId: string; role: TeachingRole; name: string; status: 'approved' | 'pending' | 'rejected'; inviteCode: string; phone?: string; applicationNote?: string; reviewReply?: string; rejectionReason?: string };
export type TeachingRelation = { studentId: string; teacherId: string; name: string; sharedAt: string | null };
export type CollaborationQuestion = {
  bankId: string; categoryId: string; topicId: string; cardId: string;
  /** Server-owned content from the release captured by this explicit share. */
  sourceCard?: Record<string, unknown>;
  sourceLocation?: { categoryName: string; categoryNameEn?: string; topicName: string; topicNameEn?: string; categoryIndex: number; topicIndex: number; cardIndex: number };
  title: string; audioText: string; referenceText?: string; choices?: string[];
  image?: string; imageAlt?: string; materials?: { image: string; imageAlt: string }[];
  audio?: string; audioTextZh?: string; referenceTextZh?: string;
  resourceChecksums?: Record<string,string>;
  learningState?: { visited: boolean; completed: boolean; recorded: boolean };
  answerText?: string; selectedChoiceIndex?: number; correctChoiceIndex?: number;
  note: string; tags: { label: string; color: string }[];
  highlights: { blockId: string; wordIndex: number; color: string; label?: string; quote: string; contentFingerprint?: string }[];
  recordingIds: string[]; updatedAt: string;
};
export type CollaborationStudyCatalog<Dataset = Record<string, unknown>> = {
  syncedAt: string;
  banks: { dataset: Dataset; metadataComplete: boolean; progress: Record<string, { visited: boolean; completed: boolean; recorded: boolean }> }[];
};
export type CollaborationMedia = { id: string; name: string; mimeType: string; durationMillis: number; createdAt?: string; url?: string };
export type TeachingMessage = { id: string; by: string; role: TeachingRole; text: string; mediaIds: string[]; createdAt: string; updatedAt?: string };
export const teachingTrainingCounts: Readonly<Record<string, number>> = {
  frequency: 36, runway: 36, distance: 36, procedure: 36, phrases: 225,
};
export type TeachingTrainingGoal = { topicId: string; count: number };
export type TeachingTrainingMarks = Record<string, { understood: boolean; updatedAt: string }>;
export type TeachingTask = {
  id: string; text: string; submissions: TeachingMessage[];
  training?: TeachingTrainingGoal;
  /** Student-only projection. Progress is never stored in shared item history. */
  trainingProgress?: number;
};
export const lessonRatings = ['优', '良', '中', '差'] as const;
export type LessonRating = typeof lessonRatings[number];
export type TeachingItem = {
  id: string; kind: 'lesson' | 'homework' | 'question'; studentId: string; teacherId: string;
  title: string; status: string; createdAt: string; updatedAt: string; unread?: boolean; unreadVersion?: number;
  data: {
    history?: { at: string; by: string; data: Record<string, unknown> }[]; question?: CollaborationQuestion; messages?: TeachingMessage[];
    requirementsUpdatedAt?: string; tasks?: TeachingTask[]; date?: string; start?: string; end?: string;
    lessonType?: TeachingLessonType; /** Legacy storage only; no deadline behavior. */ dueAt?: string; number?: number; score?: number;
    attitude?: LessonRating; effect?: LessonRating; lessonImageIds?: string[];
    comment?: string; note?: string;
  };
};
export type TeachingDashboard = { profile: TeachingProfile | null; relations: TeachingRelation[]; items: TeachingItem[]; dossiers?: TeachingDossier[] };
export type CommunitySummary = {
  enabled: boolean;
  tags: { color: string; count: number; labels?: { label: string; count: number }[] }[];
  highlights: { blockId: string; wordIndex: number; color: string; quote: string; contentFingerprint: string; count: number }[];
  notes: { id: string; text: string }[];
};

export type TeachingFollowup = { id: string; text: string; visibility: 'student' | 'internal'; by: string; author: string; at: string; history?: { text: string; at: string; by: string }[] };
export type TeachingLearningRevision = {
  id: string; before: string; after: string; by: string; author: string;
  role: 'teacher' | 'admin'; at: string; source?:'spreadsheet'; color?:string;
};
export * from './teaching-exam.ts';
export type TeachingDossier = import('./teaching-exam.ts').TeachingExamFields & {
  studentId: string; name: string; phone: string; studentNumber: string; teacherId?: string; teacherName?: string; supervisorName?: string;
  course: string; enrolledAt: string; historicalLessonsPending?:boolean; historicalLessons: number; completedLessons: number; graduated: boolean;
  nameInitials?: string; alertsPausedUntil?: string; learningHistory?: TeachingLearningRevision[];
  learningSummary: string; summaryHistory?: { text: string; by: string; at: string }[];
  examinations: { id: string; time: string; status: '备考中' | '已报名' | '已考待结果' | '已出结果'; result: string; note: string }[];
  followups: TeachingFollowup[];
};
/** A read-only projection: keep legacy records intact, without inventing missing authors. */
export function teachingLearningHistory(d: TeachingDossier) {
  const entries: { id: string; label: string; before?: string; text: string; author: string; at: string; color?:string }[] =
    (d.learningHistory ?? []).map(h => ({ id: h.id, color:h.color,label: h.source==='spreadsheet'?'表格导入（模拟跟进）':h.before ? '修改学情' : '填写学情', before: h.before || undefined, text: h.after, author: `${h.author} · ${h.role === 'admin' ? '管理员' : '教师'}`, at: h.at }));
  (d.summaryHistory ?? []).forEach((h, i) => {
    if (h.text) entries.push({ id: `summary-${i}`, label: '历史学情（修改前）', text: h.text, author: '历史记录 · 未记录姓名', at: h.at });
  });
  for (const f of d.followups) {
    entries.push({ id: f.id, label: '历史跟进', text: f.text, author: f.history?.length ? '历史记录 · 未记录修改人姓名' : f.author, at: f.history?.at(-1)?.at ?? f.at });
    (f.history ?? []).forEach((h, i) => entries.push({ id: `${f.id}-${i}`, label: '历史跟进（修改前）', text: h.text, author: '历史记录 · 未记录修改人姓名', at: h.at }));
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

export type TeachingAdminProfile = TeachingProfile & { phone: string; createdAt: string; dossier?: TeachingDossier; testing?: { virtualStudent?: boolean; enrollmentSupplementedAt?: string; originalStudentNumber?: string } };
export type TeachingAdminDashboard = { profiles: TeachingAdminProfile[]; items: TeachingItem[]; audit: { id: string; action: string; at: string; actor: string; target: string; reason?: string; before?: unknown; after?: unknown }[] };
export type TeachingHomeworkTemplate = { id: string; title: string; tasks: string[]; updatedAt: string };

/** One review state for clients, API responses and persisted homework updates. */
export function teachingHomeworkStatus(item: Pick<TeachingItem, 'status' | 'data'>): 'pending' | 'submitted' | 'completed' | 'void' {
  if (item.status === 'void') return 'void';
  const tasks = item.data.tasks ?? [];
  if (!tasks.length || tasks.some(task => !task.submissions.length)) return 'pending';
  const latestWork = Math.max(Date.parse(item.data.requirementsUpdatedAt ?? '') || 0,
    ...tasks.flatMap(task => task.submissions.map(message => Date.parse(message.updatedAt ?? message.createdAt) || 0)));
  // Editing an old comment is not a new review of a student's later submission.
  const latestReview = Math.max(0, ...(item.data.messages ?? []).filter(message => message.role === 'teacher').map(message => Date.parse(message.createdAt) || 0));
  return latestReview > 0 && latestReview >= latestWork ? 'completed' : 'submitted';
}

export type TeachingLessonType = 'regular' | 'observation' | 'test';
export const teachingLessonTypes: Record<TeachingLessonType,string> = {regular:'常规课',observation:'旁听课',test:'测试课'};
export function teachingStudentNumber(initials:string,date:string) { return `${initials.trim().toUpperCase()}${date ? date.replaceAll('-','') : '待补日期'}`; }
// Older records use the regular-lesson title for every type. Keep their stored serial intact.
export function teachingRecordTitle({kind, data, title}: Pick<TeachingItem, 'kind' | 'data' | 'title'>): string {
  const type = data.lessonType;
  if (kind !== 'lesson' || !type || type === 'regular') return title;
  return teachingLessonTypes[type] + (data.number ? ` · 记录 ${data.number}` : '');
}

export function countsAsRegularLesson(item: Pick<TeachingItem,'kind'|'status'|'data'>) { return item.kind==='lesson' && item.status==='completed' && (item.data.lessonType??'regular')==='regular'; }
export type TeachingAlertRules = {
 exam: {enabled:boolean;days:number};
 score: {enabled:boolean;count:number;below:number;lessonTypes:TeachingLessonType[]};
 inactivity: {enabled:boolean;days:number};
};
export const defaultTeachingAlertRules: TeachingAlertRules = {
 exam:{enabled:true,days:10},score:{enabled:true,count:3,below:3,lessonTypes:['regular','observation','test']},
 inactivity:{enabled:true,days:5},
};
export type TeachingAlert = {id:string;kind:keyof TeachingAlertRules;studentId:string;studentName:string;teacherId?:string;teacherName?:string;reason:string;itemIds:string[]};
export type TeachingAlertDashboard = {rules:TeachingAlertRules;revision:number;alerts:TeachingAlert[];computedAt:string};

export function teachingTimeLabel(value: string, now = new Date()): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '时间待补';
  const parts = (d: Date) => new Date(d.getTime() + 8 * 3600000).toISOString();
  const at = parts(date), today = parts(now);
  const day = at.slice(0,10) === today.slice(0,10) ? '今天' : `${at.slice(0,4) === today.slice(0,4) ? '' : `${at.slice(0,4)}年`}${Number(at.slice(5,7))}月${Number(at.slice(8,10))}日`;
  return `${day} ${at.slice(11,16)}`;
}
export function directTeachingQuestionTitle(text: string) {
  return text.trim().split(/[\n。！？!?]/u)[0]?.trim().slice(0,80) || (text.trim() ? text.trim().slice(0,80) : '语音提问');
}

// Public course names only. Package terms belong exclusively to teaching operations.
export const teachingCourseNames = [
  'ICAO 4 初考基础班', 'ICAO 4 初考包过班', 'ICAO 4 初考冲刺班',
  'ICAO 4 复考基础班', 'ICAO 4 复考包过班', 'ICAO 4 复考冲刺班',
  'ICAO 4 预习课程', 'OPI 专项深测', '全板块深测',
] as const;
export type TeachingCourseName = typeof teachingCourseNames[number];
export function isTeachingCourse(value: string): value is TeachingCourseName {
  return teachingCourseNames.some(name => name === value);
}

// Teaching contact numbers may include a country prefix and visual separators.
// Login/identity matching must never use this editable contact field.
export function isTeachingContact(value: string) {
  return /^\+?[0-9][0-9 -]{5,18}[0-9]$/.test(value) && /^\+?\d{7,15}$/.test(value.replace(/[ -]/g, ''));
}

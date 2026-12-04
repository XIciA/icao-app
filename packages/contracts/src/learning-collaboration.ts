export type TeachingRole = 'student' | 'teacher';
export type TeachingProfile = { userId: string; role: TeachingRole; name: string; status: 'approved' | 'pending' | 'rejected'; inviteCode: string; phone?: string; applicationNote?: string; rejectionReason?: string };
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
export type CollaborationMedia = { id: string; name: string; mimeType: string; durationMillis: number; url?: string };
export type TeachingMessage = { id: string; by: string; role: TeachingRole; text: string; mediaIds: string[]; createdAt: string; updatedAt?: string };
export type TeachingTask = { id: string; text: string; submissions: TeachingMessage[] };
export type TeachingItem = {
  id: string; kind: 'lesson' | 'homework' | 'question'; studentId: string; teacherId: string;
  title: string; status: string; createdAt: string; updatedAt: string;
  data: {
    history?: { at: string; by: string; data: Record<string, unknown> }[]; question?: CollaborationQuestion; messages?: TeachingMessage[];
    requirementsUpdatedAt?: string; tasks?: TeachingTask[]; date?: string; start?: string; end?: string;
    number?: number; score?: number; comment?: string; note?: string;
  };
};
export type TeachingDashboard = { profile: TeachingProfile | null; relations: TeachingRelation[]; items: TeachingItem[]; dossiers?: TeachingDossier[] };
export type CommunitySummary = {
  enabled: boolean;
  tags: { color: string; count: number }[];
  highlights: { blockId: string; wordIndex: number; color: string; quote: string; contentFingerprint: string; count: number }[];
  notes: { id: string; text: string }[];
};

export type TeachingFollowup = { id: string; text: string; visibility: 'student' | 'internal'; by: string; author: string; at: string; history?: { text: string; at: string; by: string }[] };
export type TeachingDossier = {
  studentId: string; name: string; phone: string; studentNumber: string; teacherId?: string; teacherName?: string; supervisorName?: string;
  course: string; enrolledAt: string; historicalLessons: number; completedLessons: number; graduated: boolean;
  learningSummary: string; summaryHistory?: { text: string; by: string; at: string }[];
  examinations: { id: string; time: string; status: '备考中' | '已报名' | '已考待结果' | '已出结果'; result: string; note: string }[];
  followups: TeachingFollowup[];
};
export type TeachingAdminProfile = TeachingProfile & { phone: string; createdAt: string; dossier?: TeachingDossier };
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

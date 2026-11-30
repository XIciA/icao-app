export type TeachingRole = 'student' | 'teacher';
export type TeachingProfile = { userId: string; role: TeachingRole; name: string; status: 'approved' | 'pending'; inviteCode: string };
export type TeachingRelation = { studentId: string; teacherId: string; name: string; sharedAt: string | null };
export type CollaborationQuestion = {
  bankId: string; categoryId: string; topicId: string; cardId: string;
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
export type CollaborationMedia = { id: string; name: string; mimeType: string; durationMillis: number; url?: string };
export type TeachingMessage = { id: string; by: string; role: TeachingRole; text: string; mediaIds: string[]; createdAt: string };
export type TeachingTask = { id: string; text: string; submissions: TeachingMessage[] };
export type TeachingItem = {
  id: string; kind: 'lesson' | 'homework' | 'question'; studentId: string; teacherId: string;
  title: string; status: string; createdAt: string; updatedAt: string;
  data: {
    question?: CollaborationQuestion; messages?: TeachingMessage[];
    tasks?: TeachingTask[]; date?: string; start?: string; end?: string;
    number?: number; score?: number; comment?: string; note?: string;
  };
};
export type TeachingDashboard = { profile: TeachingProfile | null; relations: TeachingRelation[]; items: TeachingItem[] };
export type CommunitySummary = {
  enabled: boolean;
  tags: { color: string; count: number }[];
  highlights: { blockId: string; wordIndex: number; color: string; quote: string; contentFingerprint: string; count: number }[];
  notes: { id: string; text: string }[];
};

/** Shared disclosure and server metering unit; charged from the existing AI wallet. */
export const VOICE_BILLING_POLICY = { version: 'voice-points-v1', intervalMs: 3000, pointsPerInterval: 1, pointsPerMinute: 20 } as const;

export type PracticeLevel = 'preview' | 'icao4' | 'icao5';
export type PracticeMode = 'list' | 'free' | 'exam';
export const PRACTICE_QUESTION_LIMIT = 500;
export type PracticeQuestion = {
  id: string;
  text: string;
  category: string;
  topic?: string;
  kind: 'practice' | 'discussion';
  source?: { categoryId: string; topicId: string; cardId: string };
  image?: string;
  imageAlt?: string;
  tier?: number;
  removed?: boolean;
  explanation?: string;
};
export const practiceDimensions = ['pronunciation', 'structure', 'vocabulary', 'fluency', 'comprehension', 'interactions'] as const;
export type PracticeDimension = typeof practiceDimensions[number];
export type PracticeFeedback = { description: string; suggestion: string; evidence: 'observed' | 'limited' | 'insufficient' };
export type PracticeDimensions = Record<PracticeDimension, PracticeFeedback>;
export type PracticeOverall = { version?: 4 | 5; basis?: 'audio' | 'text'; overview: string; dimensions: PracticeDimensions; attemptIds: string[] };
export type PracticeAnalysis = {
  version?: 3 | 4 | 5;
  dimensions?: PracticeDimensions;
  audioEvidence?: { status: 'reviewed' | 'unavailable'; reason?: string; durationMillis?: number };
  improvementNote?: string;
  content: string;
  language: string;
  organization: string;
  corrected: string;
  polished: string;
  /** Legacy reports only; no longer generated or used to classify answers. */
  consolidate?: boolean;
};
export type PracticeAttempt = {
  id: string;
  questionId: string;
  transcript: string;
  mediaId: string;
  createdAt: string;
  analysis?: PracticeAnalysis;
  analysisError?: boolean;
};
export type PracticeReport = {
  id: string;
  revision: number;
  overall?: PracticeOverall;
  level: PracticeLevel;
  mode: PracticeMode;
  /** Only sessions started from topic tags have an automatically replenished queue. */
  topicCategoryIds?: string[];
  title: string;
  questions: PracticeQuestion[];
  attempts: PracticeAttempt[];
  currentId?: string;
  queueId?: string;
  createdAt: string;
  updatedAt: string;
  /** Server-measured connected time, or recorded answer lengths for legacy reports. */
  duration?: { kind: 'call' | 'answers'; millis: number };
  deadline?: string;
  endedAt?: string;
};
export type PracticeReportSummary = Pick<
  PracticeReport,
  | 'id'
  | 'title'
  | 'level'
  | 'mode'
  | 'createdAt'
  | 'updatedAt'
  | 'duration'
  | 'endedAt'
  | 'deadline'
> & { answered: number; total: number };

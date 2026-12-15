import type { ListeningExamResult } from '@/features/mock-exam/listening-exam';
import type { RecordingAsset } from './types';
import type { CardLearningState, QuestionBankStudyPackage } from '../types';

export type StudyLoginContinuation = {
  key: string;
  sessionId: string;
  startedAt: number;
  states: Record<string, CardLearningState>;
  // Display state may include earlier progress. Saving or scoring must only use this attempt.
  attemptStates?: Record<string, CardLearningState>;
  practiceStarted?: boolean;
  listeningResult?: ListeningExamResult;
  feedbackCardIds?: string[];
  answers: Record<string, string>;
  recordings: Record<string, RecordingAsset>;
  accountId?: string;
  currentItemId?: string;
  visitedItemIds?: string[];
  studyPackage?: QuestionBankStudyPackage;
  returnPath?: string;
};
// In-memory, one-use navigation handoff. Audio still belongs to RecordingRepository.
// Nothing is uploaded or added to the synchronized LearningRecord contract.
const pending = new Map<string, { value: StudyLoginContinuation; release(): void }>();
export function retainStudyForLogin(value: StudyLoginContinuation, owner: { retainSessionForLogin(id: string): void; releaseSessionFromLogin(id: string): void }) {
  cancelStudyLogin();
  const token = `login-study-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  pending.set(token, { value, release: () => owner.releaseSessionFromLogin(value.sessionId) });
  owner.retainSessionForLogin(value.sessionId);
  return token;
}
export function peekStudyLogin(token: string | undefined, key: string, accountId?: string) {
  const value = token ? pending.get(token) : undefined;
  return value?.value.key === key && (!value.value.accountId || value.value.accountId === accountId) ? value.value : undefined;
}
export function peekStudyLoginPackage(token: string | undefined, accountId?: string) {
  const value = token ? pending.get(token)?.value : undefined;
  return value?.studyPackage && (!value.accountId || value.accountId === accountId) ? value : undefined;
}
export function finishStudyLogin(token: string | undefined) {
  const value = token ? pending.get(token) : undefined;
  if (!value || !token) return;
  pending.delete(token);
  value.release();
}
export function cancelStudyLogin() {
  for (const token of pending.keys()) finishStudyLogin(token);
}

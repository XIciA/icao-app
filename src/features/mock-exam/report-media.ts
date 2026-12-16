import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import type { ReportQuote, VerifiedAnswer } from './ai-report';

export function verifyMockAnswers(questions: ReportQuote['questions'], recordings: Record<string, RecordingAsset>) {
  const answers: Record<string, VerifiedAnswer> = {};
  for (const question of questions) {
    const recording = recordings[question.itemId];
    if (!recording) continue;
    // Only the authorized server release supplies the actual picture bytes.
    const ready = question.release?.bankId === question.moduleId;
    const readable = recording.storageKind === 'web-blob' && recording.uri.startsWith('data:audio/')
      ? recording.byteSize > 0 : recordingRepository.assetExists(recording);
    answers[question.itemId] = { recording, readable: ready && readable, readableImageIds: ready ? question.imageIds : [] };
  }
  return answers;
}

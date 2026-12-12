import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import { wavFromPcm } from './pcm';
export async function saveVoiceAnswer(chunks: Uint8Array[], cardId: string, sessionId: string) {
  const wav = wavFromPcm(chunks); const duration = (wav.length - 44) / 32;
  return recordingRepository.commitRaw({ kind: 'web-blob', blob: new Blob([wav], { type: 'audio/wav' }), format: 'wav', mimeType: 'audio/wav', operationDurationMs: duration, recorderDurationMs: duration, cardId, sessionId });
}

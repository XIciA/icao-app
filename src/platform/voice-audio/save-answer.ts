import { File, Paths } from 'expo-file-system';
import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import { wavFromPcm } from './pcm';
export async function saveVoiceAnswer(chunks: Uint8Array[], cardId: string, sessionId: string) {
  const wav = wavFromPcm(chunks); const duration = (wav.length - 44) / 32;
  const file = new File(Paths.cache, `voice-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`); file.write(wav);
  return recordingRepository.commitRaw({ kind: 'native-file', uri: file.uri, format: 'wav', mimeType: 'audio/wav', operationDurationMs: duration, recorderDurationMs: duration, cardId, sessionId });
}

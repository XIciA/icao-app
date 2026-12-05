import type { PracticeDimensions } from '@icao/contracts/voice-practice';
/** Transcript clues are limited evidence, never a claim that original sound was reviewed. */
export function limitTranscriptFeedback(dimensions: PracticeDimensions, transcript: string) {
  for (const key of ['pronunciation', 'fluency'] as const) {
    if (!transcript.trim()) {
      dimensions[key] = { evidence: 'insufficient', description: '本次没有可分析的转写内容，暂不能作出初步判断。', suggestion: '可以重新回答这道题，保存完整的回答内容。' };
    } else {
      const value = dimensions[key];
      if (value.evidence !== 'insufficient') {
        value.evidence = 'limited';
        if (!value.description.startsWith('从转写')) value.description = `从转写看，${value.description}`;
      }
    }
  }
}

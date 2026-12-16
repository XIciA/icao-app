import { practiceDimensions, type PracticeDimensions, type PracticeReport } from '@icao/contracts/voice-practice';

/** Summaries use compact findings, not a second upload of the recordings or a
 * transcript-based reinterpretation of the student's pronunciation. */
export function practiceOverallInput(report: PracticeReport) {
  const indices = new Map<string, number>();
  const records = report.attempts.map(attempt => {
    if (!indices.has(attempt.questionId)) indices.set(attempt.questionId, indices.size + 1);
    const analysis = attempt.analysis;
    const audio = analysis?.version === 5 && analysis.audioEvidence?.status === 'reviewed';
    const dimensions = analysis?.dimensions;
    const findings = dimensions && Object.fromEntries(practiceDimensions.flatMap(key => {
      if (!audio && (key === 'pronunciation' || key === 'fluency')) return [];
      const value = dimensions[key];
      return [[key, { description: value.description, suggestion: value.suggestion, evidence: value.evidence }]];
    }));
    return {
      questionIndex: indices.get(attempt.questionId),
      source: audio ? 'audio' : 'text',
      findings,
      // Old reports without dimension fields still have their original coaching.
      legacy: dimensions ? undefined : [analysis?.content, analysis?.language, analysis?.organization].filter(Boolean),
    };
  });
  const available = (key: 'pronunciation' | 'fluency') => report.attempts.some(({ analysis }) =>
    analysis?.version === 5 && analysis.audioEvidence?.status === 'reviewed' &&
    analysis.dimensions && analysis.dimensions[key].evidence !== 'insufficient');
  return {
    prompt: JSON.stringify(records),
    basis: records.some(record => record.source === 'audio') ? 'audio' as const : 'text' as const,
    guard(dimensions: PracticeDimensions) {
      for (const key of ['pronunciation', 'fluency'] as const) {
        if (!available(key)) dimensions[key] = {
          evidence: 'insufficient',
          description: '这次还无法判断。',
          suggestion: key === 'pronunciation' ? '下次试着清楚地说出关键词。' : '下次试着连贯地说完一个完整句子。',
        };
      }
    },
  };
}

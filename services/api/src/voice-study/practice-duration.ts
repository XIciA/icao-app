import type { PracticeReport } from '@icao/contracts/voice-practice';

type Timing = { id: string; cardId: string | null; durationMillis: number };

/** Session close is emitted once by the realtime owner. A call can end long
 * before the report is closed, or after the user has resumed another session. */
export function addCallDuration(previous: PracticeReport['duration'], millis: number) {
  return { kind: 'call' as const, millis: (previous?.kind === 'call' ? previous.millis : 0) + Math.round(millis) };
}

/** Historical recordings establish speaking time only. Never infer a call
 * length from dates or count abandoned uploads and duplicate attachments. */
export function answerDuration(report: PracticeReport, recordings: Map<string, Timing>) {
  const ids = new Set(report.attempts.map(a => a.mediaId));
  if (!ids.size) return undefined;
  let millis = 0;
  for (const id of ids) {
    const recording = recordings.get(id);
    if (!recording || recording.cardId !== report.id || !Number.isSafeInteger(recording.durationMillis)
        || recording.durationMillis <= 0 || recording.durationMillis > 3_600_000) return undefined;
    millis += recording.durationMillis;
  }
  return { kind: 'answers' as const, millis };
}

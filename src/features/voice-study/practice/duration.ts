import type { PracticeReport } from '@icao/contracts/voice-practice';

export function practiceDuration(duration: PracticeReport['duration']) {
  if (!duration || !Number.isSafeInteger(duration.millis) || duration.millis <= 0) return undefined;
  const seconds = Math.round(duration.millis / 1000);
  return {
    label: duration.kind === 'call' ? '通话时长' : '作答时长',
    value: seconds ? Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒' : '不足 1 秒',
  };
}

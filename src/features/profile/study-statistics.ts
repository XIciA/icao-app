import type { LearningRecord } from '@/features/question-bank/types';

export type StatsRange = 'week' | 'month' | 'year';
type Summary = Pick<LearningRecord, 'id'|'sessionId'|'recordType'|'bankId'|'createdAt'|'updatedAt'|'durationSeconds'|'studiedCount'|'completedCount'|'answeredCount'>;
type Amounts = { seconds: number; questions: number };
type Bucket = Amounts & { key: string; banks: Map<Summary['bankId'], number>; days: number };
const emptyBucket = (key: string): Bucket => ({ key, seconds: 0, questions: 0, banks: new Map(), days: 0 });
const amount = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0;
const dayKey = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
const dayDate = (date: Date, offset: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
function append(to: Bucket, from: Bucket) {
  to.seconds += from.seconds;
  to.questions += from.questions;
  to.days += from.days;
  from.banks.forEach((seconds, bank) => to.banks.set(bank, (to.banks.get(bank) ?? 0) + seconds));
}

/** Calendar days follow the user's device, including time changes at DST boundaries. */
export function studyStatistics(records: readonly Summary[], now = new Date()) {
  const latest = new Map<string, Summary>();
  for (const record of records) {
    if (record.recordType === 'ai_result' || !Number.isFinite(Date.parse(record.createdAt))) continue;
    const key = record.sessionId || record.id;
    const prev = latest.get(key);
    if (!prev || Date.parse(record.updatedAt ?? record.createdAt) > Date.parse(prev.updatedAt ?? prev.createdAt)) latest.set(key, record);
  }
  const days = new Map<string, Bucket>();
  const months = new Map<string, Bucket>();
  const total = emptyBucket('all');
  for (const entry of latest.values()) {
    const date = new Date(entry.createdAt);
    if (date >= dayDate(now, 1)) continue;
    const key = dayKey(date);
    const bucket = days.get(key) ?? emptyBucket(key);
    const seconds = amount(entry.durationSeconds);
    const questions = amount((entry.recordType === 'mock_exam' ? entry.answeredCount : entry.studiedCount) ?? entry.completedCount);
    if (!seconds && !questions) continue;
    bucket.questions += questions;
    bucket.seconds += seconds;
    bucket.days = 1;
    bucket.banks.set(entry.bankId, (bucket.banks.get(entry.bankId) ?? 0) + seconds);
    days.set(key, bucket);
  }
  let longest = 0, streak = 0, previous = '';
  for (const key of Array.from(days.keys()).sort((a, b) => compareDays(a, b))) {
    const date = dateOf(key);
    const day = days.get(key)!;
    const monthKey = dayKey(new Date(date.getFullYear(), date.getMonth(), 1));
    const month = months.get(monthKey) ?? emptyBucket(monthKey);
    append(month, day);
    months.set(monthKey, month);
    append(total, day);
    streak = dayKey(dayDate(date, -1)) === previous ? streak + 1 : 1;
    longest = Math.max(streak, longest);
    previous = key;
  }
  if (previous !== dayKey(now)) streak = 0;

  function range(period: StatsRange) {
    const annual = period === 'year';
    const count = annual ? 12 : period === 'month' ? 30 : 7;
    const aggregate = emptyBucket(period);
    const items = Array.from({ length: count }, (_, i) => {
      const offset = i - count + 1;
      const date = annual ? new Date(now.getFullYear(), now.getMonth() + offset, 1) : dayDate(now, offset);
      const key = dayKey(date);
      const bucket = (annual ? months : days).get(key) ?? emptyBucket(key);
      append(aggregate, bucket);
      const label = annual ? String(date.getMonth() + 1) : !offset ? '今' : '日一二三四五六'[date.getDay()];
      const full = annual ? `${date.getFullYear()} 年 ${label} 月` : `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
      return { ...bucket, label, full, date };
    });
    return { ...aggregate, items, average: aggregate.seconds / count, annual };
  }
  return { range, total, streak, longest, count: latest.size };
}

function dateOf(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function compareDays(a: string, b: string) { return dateOf(a).getTime() - dateOf(b).getTime(); }

// Course dates and times are civil time in Beijing, including for members studying abroad.
export function lessonClock(at: Date) {
  const stamp = new Date(at.getTime() + 8 * 3600000).toISOString();
  return { date: stamp.slice(0, 10), time: stamp.slice(11, 16) };
}

export function lessonCalendarDay(at = new Date()) {
  const [year, month, day] = lessonClock(at).date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

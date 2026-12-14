import type { CommunitySummary } from '@icao/contracts/learning-collaboration';

export const circumference = 2 * Math.PI * 82;

export function ringSegments(tags: CommunitySummary['tags']) {
  const visible = tags.filter(row => row.count > 0);
  const total = visible.reduce((sum, row) => sum + row.count, 0);
  let preceding = 0;
  return visible.map(row => {
    const offset = preceding / total * circumference;
    preceding += row.count;
    return { ...row, offset, length: row.count / total * circumference };
  });
}

// Native SVG hit testing can see the entire underlying circle of a dashed stroke.
export function ringHit(segments: ReturnType<typeof ringSegments>, x: number, y: number) {
  const radius = Math.hypot(x - 110, y - 110);
  if (radius < 60 || radius > 104) return;
  const turns = Math.atan2(x - 110, 110 - y) / (2 * Math.PI);
  const distance = (turns < 0 ? turns + 1 : turns) * circumference;
  return segments.find(row => distance < row.offset + row.length);
}

import { isWideLayout } from '@/components/platform/adaptive-layout';

export const railInset = 18;
export const railGap = 12;

export function bankColumnWidth(width: number) {
  return isWideLayout(width) ? Math.min(width * 0.9, 1140) + 2 * railInset : width;
}

export function bankRailLayout(width: number, frameWidth: number, count: number) {
  const cardWidth = isWideLayout(width) ? Math.min(width * 0.21, 212) : Math.min(width * 0.42, 198);
  const available = Math.min(frameWidth, bankColumnWidth(width));
  const required = count * cardWidth + Math.max(0, count - 1) * railGap + 2 * railInset;
  return { cardWidth, fits: required <= available };
}

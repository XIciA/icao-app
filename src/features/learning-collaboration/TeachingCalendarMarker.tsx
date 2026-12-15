import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
import type { TeachingItem } from '@icao/contracts/learning-collaboration';
import { Platform } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

const palette = [ANNOTATION_PALETTE.green, ANNOTATION_PALETTE.blue, ANNOTATION_PALETTE.purple, ANNOTATION_PALETTE.orange, ANNOTATION_PALETTE.pink, ANNOTATION_PALETTE.teal, ANNOTATION_PALETTE.indigo, ANNOTATION_PALETTE.brown, ANNOTATION_PALETTE.cyan, ANNOTATION_PALETTE.slate, ANNOTATION_PALETTE.yellow, ANNOTATION_PALETTE.red];

/** Use the full roster, never the selected month or filtered lessons. */
export function studentColor(id: string, studentIds: string[] = [id]) {
  const index = [...new Set(studentIds)].sort().indexOf(id);
  return palette[Math.max(0, index) % palette.length];
}

export function studentIdsOnDate(items: TeachingItem[], date: string) {
  return [...new Set(items.filter(item => item.kind === 'lesson' && item.status === 'completed' && item.data.date === date).map(item => item.studentId))].sort();
}

export function sectorPath(index: number, count: number) {
  const start = index * Math.PI * 2 / count - Math.PI / 2;
  const end = (index + 1) * Math.PI * 2 / count - Math.PI / 2;
  const point = (angle: number) => `${10 + 10 * Math.cos(angle)} ${10 + 10 * Math.sin(angle)}`;
  return `M 10 10 L ${point(start)} A 10 10 0 ${count === 1 ? 1 : 0} 1 ${point(end)} Z`;
}

/** Each distinct student receives an equal part, regardless of lesson count. */
export function CalendarStudentMarker({ colors, size = 20 }: { colors: string[]; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 20 20" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true })}>
    {colors.length === 1 ? <Circle cx={10} cy={10} r={10} fill={colors[0]} /> : colors.map((color, index) => <Path key={index} d={sectorPath(index, colors.length)} fill={color} stroke="white" strokeWidth={0.6} />)}
  </Svg>;
}

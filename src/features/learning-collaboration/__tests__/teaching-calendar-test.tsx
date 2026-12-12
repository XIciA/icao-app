import type { TeachingItem } from '@icao/contracts/learning-collaboration';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
import { Circle, Path } from 'react-native-svg';
import { CalendarStudentMarker, sectorPath, studentColor, studentIdsOnDate } from '../TeachingCalendarMarker';

it('assigns green first and keeps roster colors stable across input order and one-student views', () => {
  const ids = ['student-c', 'student-a', 'student-b'];
  expect(studentColor('student-a', ids)).toBe(ANNOTATION_PALETTE.green);
  expect(new Set(ids.map(id => studentColor(id, ids))).size).toBe(3);
  for (const id of ids) expect(studentColor(id, ids)).toBe(studentColor(id, [...ids].reverse()));
  expect(studentColor('student-c', ['student-c'])).toBe(ANNOTATION_PALETTE.green);
});

it('counts each student once per date and excludes void or non-lesson items', () => {
  const item = (id: string, studentId: string, extra: Partial<TeachingItem> = {}): TeachingItem => ({ id, studentId, teacherId: 'teacher', kind: 'lesson', status: 'completed', title: '课程', data: { date: '2026-12-03' }, createdAt: '', updatedAt: '', ...extra });
  expect(studentIdsOnDate([item('1', 'b'), item('2', 'a'), item('3', 'b'), item('4', 'c', { status: 'void' }), item('5', 'd', { kind: 'homework' }), item('6', 'e', { data: { date: '2026-12-04' } })], '2026-12-03')).toEqual(['a', 'b']);
});

it('renders one solid circle or equal half and third sectors', () => {
  expect(CalendarStudentMarker({ colors: ['green'] }).props.children.type).toBe(Circle);
  const halves = CalendarStudentMarker({ colors: ['green', 'blue'] }).props.children;
  expect(halves).toHaveLength(2);
  expect(halves.every((element: { type: unknown }) => element.type === Path)).toBe(true);
  expect(halves.map((element: { props: { d: string } }) => element.props.d)).toEqual([sectorPath(0, 2), sectorPath(1, 2)]);
  const thirds = CalendarStudentMarker({ colors: ['green', 'blue', 'purple'] }).props.children;
  expect(thirds.map((element: { props: { fill: string } }) => element.props.fill)).toEqual(['green', 'blue', 'purple']);
  expect(new Set([0, 1, 2].map(index => sectorPath(index, 3))).size).toBe(3);
});

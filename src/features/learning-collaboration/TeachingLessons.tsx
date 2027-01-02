import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import {
  teachingRecordTitle,
  type TeachingDashboard,
  type TeachingItem,
} from '@icao/contracts/learning-collaboration';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { Button, Screen } from '@/components/ui';
import { CalendarDays } from '@/components/ui/icons';
import { TeachingCalendar, useTeachingCalendarState } from './TeachingCalendar';
import { studentColor } from './TeachingCalendarMarker';
import { teachingStyles, TeachingGroup, TeachingRow } from './TeachingControls';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingLessonDetail } from './TeachingLessonDetail';
import {
  localDate,
  StudentPicker,
  TeachingLessonForm,
  validateLesson,
  type LessonDraft,
} from './TeachingLessonForm';
import {
  formatLessonDate,
  formatLessonTimeRange,
  getLessonImageIds,
  lessonSummaryLabel,
  type LessonRating,
} from './TeachingLessonRating';
import { TeachingStatus } from './TeachingStatus';

export { studentColor } from './TeachingCalendarMarker';
export { localDate, StudentPicker, validateLesson, type LessonDraft };
export type { LessonRating };

export function TeachingLessons({
  dashboard,
  onBack,
  onCreate,
  onEdit,
  initialMode = 'calendar',
  initialItemId,
  initialStudentId = '',
}: {
  dashboard: TeachingDashboard;
  onBack: () => void;
  onCreate: (draft: LessonDraft) => Promise<void>;
  onEdit?: (id: string, draft: LessonDraft) => Promise<void>;
  initialMode?: 'calendar' | 'create';
  initialItemId?: string;
  initialStudentId?: string;
}) {
  const [selection, setView] = useState<'calendar' | 'create' | TeachingItem>(() =>
    initialMode === 'create'
      ? 'create'
      : (dashboard.items.find((item) => item.id === initialItemId && item.kind === 'lesson') ??
        'calendar'),
  );
  const view =
    typeof selection === 'object'
      ? (dashboard.items.find((item) => item.id === selection.id) ?? 'calendar')
      : selection;
  const [editing, setEditing] = useState(false);
  const [notesEditing, setNotesEditing] = useState(false);
  const calendarState = useTeachingCalendarState();
  const wide = isWideLayout(useAppViewportDimensions().width);
  const [createReturnsHome, setCreateReturnsHome] = useState(initialMode === 'create');
  const [visibleCount, setVisibleCount] = useState(20);
  const [student, setStudent] = useState(initialStudentId);
  const teacher = dashboard.profile?.role === 'teacher';
  const studentIds = [
    ...new Set([
      ...dashboard.relations.map((relation) => relation.studentId),
      ...dashboard.items.filter((item) => item.kind === 'lesson').map((item) => item.studentId),
    ]),
  ];
  const colorFor = (id: string) => studentColor(id, teacher ? studentIds : [id]);
  const lessons = dashboard.items.filter(
    (item) =>
      item.kind === 'lesson' &&
      item.status === 'completed' &&
      (!teacher || !student || item.studentId === student),
  );
  const records = [...lessons].sort((a, b) =>
    `${b.data.date ?? ''} ${b.data.start ?? ''}`.localeCompare(
      `${a.data.date ?? ''} ${a.data.start ?? ''}`,
    ),
  );
  const nested =
    (view === 'create' && !createReturnsHome) ||
    (typeof view === 'object' && view.id !== initialItemId);
  const back = useLocalBack(
    editing || notesEditing || nested,
    () => {
      if (editing) setEditing(false);
      else if (notesEditing) setNotesEditing(false);
      else if (nested) setView('calendar');
      else onBack();
    },
    editing ? 'edit' : notesEditing ? 'notes' : typeof view === 'object' ? view.id : view,
  );

  if (editing && typeof view === 'object' && view.status === 'completed') {
    return (
      <TeachingLessonForm
        key={view.id}
        dashboard={dashboard}
        initial={view}
        onBack={back}
        onSubmit={async (draft) => {
          await onEdit?.(view.id, draft);
          setEditing(false);
        }}
      />
    );
  }
  if (view === 'create') {
    return (
      <TeachingLessonForm
        key="create"
        dashboard={dashboard}
        defaultStudentId={student || undefined}
        onBack={back}
        onSubmit={async (value) => {
          await onCreate(value);
          if (createReturnsHome) onBack();
          else setView('calendar');
        }}
      />
    );
  }

  const openLesson = (item: TeachingItem) => {
    setNotesEditing(false);
    setEditing(false);
    setView(item);
  };

  return (
    <Screen
      scroll
      header={
        <TopBar
          title="课程记录"
          onBack={back}
          actionWidth={teacher && view === 'calendar' ? 112 : undefined}
          right={
            teacher && view === 'calendar' ? (
              <Button
                size="sm"
                onPress={() => {
                  setCreateReturnsHome(false);
                  setView('create');
                }}
              >
                填写课程单
              </Button>
            ) : undefined
          }
        />
      }
      contentStyle={
        view === 'calendar'
          ? teachingStyles.widePage
          : wide
            ? styles.wideDetailPage
            : teachingStyles.page
      }
    >
      {typeof view === 'object' ? (
        <TeachingLessonDetail
          item={view}
          dashboard={dashboard}
          teacher={teacher}
          studentDotColor={teacher ? colorFor(view.studentId) : undefined}
          onEdit={onEdit}
          onOpenFullEdit={() => setEditing(true)}
          notesEditing={notesEditing}
          onNotesEditingChange={setNotesEditing}
        />
      ) : (
        <View style={[styles.layout, wide && styles.split]}>
          <View style={[styles.column, wide && styles.flex]}>
            {teacher ? (
              <StudentPicker
                relations={dashboard.relations}
                value={student}
                onChange={(id) => {
                  setStudent(id);
                  calendarState.setSelectedDate('');
                  setVisibleCount(20);
                }}
                allowAll
              />
            ) : null}
            <TeachingCalendar
              state={calendarState}
              dashboard={dashboard}
              student={student}
              onLesson={openLesson}
            />
          </View>
          <View style={[styles.column, wide && styles.flex]}>
            <TeachingGroup heading="上课记录" summary={`${records.length} 节`}>
              {records.length ? (
                records.slice(0, visibleCount).map((item, index) => {
                  const title = teacher
                    ? `${dashboard.relations.find((relation) => relation.studentId === item.studentId)?.name ?? '学生'} · ${teachingRecordTitle(item)}`
                    : teachingRecordTitle(item);
                  const time = formatLessonTimeRange(item.data.start, item.data.end);
                  const noteCount = getLessonImageIds(item).length;
                  return (
                    <TeachingRow
                      key={item.id}
                      first={!index}
                      onPress={() => openLesson(item)}
                      title={title}
                      detail={[
                        lessonSummaryLabel(item.data.lessonType),
                        formatLessonDate(item.data.date),
                        time,
                        noteCount > 0 ? `笔记\u00A0${noteCount}\u00A0张` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      lead={<View style={[styles.dot, { backgroundColor: colorFor(item.studentId) }]} />}
                      status={<TeachingStatus label="已上课" tone="completed" />}
                    />
                  );
                })
              ) : (
                <TeachingEmptyState embedded title="暂无课程记录" icon={CalendarDays} />
              )}
            </TeachingGroup>
            {records.length > visibleCount ? (
              <Button variant="outline" onPress={() => setVisibleCount((n) => n + 20)}>
                加载更多记录
              </Button>
            ) : null}
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  wideDetailPage: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 56,
    gap: 16,
  },
  layout: { gap: 16 },
  split: { flexDirection: 'row', alignItems: 'flex-start', gap: 22 },
  column: { gap: 12, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flex: { flex: 1 },
});

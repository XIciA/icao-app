import { isWideLayout } from '@/components/platform/adaptive-layout';
import {
  teachingRecordTitle,
  type TeachingDashboard,
  type TeachingItem,
} from '@icao/contracts/learning-collaboration';
import { Pressable, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Screen } from '@/components/ui';
import { ChevronRight, ImageIcon, NotebookPen } from '@/components/ui/icons';
import { colors, radii } from '@/theme';
import { teachingStyles } from './TeachingControls';
import { TeachingEmptyState } from './TeachingEmptyState';
import { TeachingGallery } from './TeachingImages';
import {
  formatLessonDate,
  formatLessonTimeRange,
  getLessonImageIds,
  lessonSummaryLabel,
  readLessonData,
  studentNotedLessons,
} from './TeachingLessonRating';

export { studentNotedLessons };

export function TeachingLessonNotes({
  dashboard,
  onBack,
  onOpenLesson,
  onOpenSchedule,
}: {
  dashboard: TeachingDashboard;
  onBack: () => void;
  onOpenLesson: (item: TeachingItem) => void;
  onOpenSchedule?: () => void;
}) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const lessons = studentNotedLessons(dashboard);
  const totalImages = lessons.reduce((sum, item) => sum + getLessonImageIds(item).length, 0);

  return (
    <Screen
      scroll
      header={<TopBar title="课堂笔记" onBack={onBack} />}
      contentStyle={wide ? styles.widePage : teachingStyles.page}
    >
      {lessons.length > 0 ? (
        <>
          <View style={styles.summaryBar}>
            <AppText style={styles.summaryLabel}>按上课时间倒序汇总</AppText>
            <AppText style={styles.summaryCount}>
              共 {lessons.length} 节 · {totalImages} 张
            </AppText>
          </View>

          <View style={styles.list}>
            {lessons.map((item) => {
              const lesson = readLessonData(item);
              const imageIds = lesson.lessonImageIds;
              const timeRange = formatLessonTimeRange(lesson.start, lesson.end);
              const scheduleParts = [
                lessonSummaryLabel(lesson.lessonType),
                formatLessonDate(lesson.date),
                timeRange,
              ].filter(Boolean);

              return (
                <View key={item.id} style={styles.card}>
                  <View style={styles.cardHead}>
                    <View style={styles.headCopy}>
                      <AppText style={styles.lessonTitle} numberOfLines={2}>
                        {teachingRecordTitle(item)}
                      </AppText>
                      <View style={styles.scheduleMetaRow}>
                        {scheduleParts.map((part, partIdx) => (
                          <AppText key={`${partIdx}:${part}`} style={styles.scheduleMeta}>
                            {partIdx > 0 ? `·\u00A0${part}` : part}
                          </AppText>
                        ))}
                      </View>
                    </View>
                    <View style={styles.countPill}>
                      <ImageIcon size={12} color={colors.primary} />
                      <AppText style={styles.countText}>共 {imageIds.length} 张</AppText>
                    </View>
                  </View>

                  <TeachingGallery ids={imageIds} />

                  {lesson.comment.trim() ? (
                    <AppText style={styles.commentPreview} numberOfLines={2}>
                      {lesson.comment.trim()}
                    </AppText>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`查看${teachingRecordTitle(item)}课程记录`}
                    onPress={() => onOpenLesson(item)}
                    style={({ pressed }) => [styles.footerLink, pressed && styles.footerLinkPressed]}
                  >
                    <AppText style={styles.footerLinkText}>查看对应课程记录</AppText>
                    <ChevronRight size={15} color={colors.primary} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </>
      ) : (
        <TeachingEmptyState
          icon={NotebookPen}
          title="暂无课堂笔记"
          description="老师在课程单上传或课后补传课堂笔记后，会按上课时间倒序汇总在这里。"
          actionLabel={onOpenSchedule ? '查看课程记录' : undefined}
          onAction={onOpenSchedule}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  widePage: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 56,
    gap: 16,
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
  },
  summaryLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  summaryCount: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.tertiary,
    fontVariant: ['tabular-nums'],
  },
  list: { gap: 14 },
  card: {
    borderRadius: 20,
    backgroundColor: '#f5f5f7',
    padding: 16,
    gap: 12,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  lessonTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.foreground,
  },
  scheduleMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 2,
  },
  scheduleMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.mutedForeground,
    fontVariant: ['tabular-nums'],
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.full,
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  countText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  commentPreview: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.mutedForeground,
  },
  footerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.12)',
    paddingTop: 11,
    marginTop: 2,
  },
  footerLinkPressed: { opacity: 0.7 },
  footerLinkText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.primary,
  },
});

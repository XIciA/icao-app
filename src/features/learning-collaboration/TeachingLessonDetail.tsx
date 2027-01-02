import { isWideLayout } from '@/components/platform/adaptive-layout';
import {
  teachingLessonTypes,
  teachingRecordTitle,
  teachingTimeLabel,
  type TeachingDashboard,
  type TeachingItem,
} from '@icao/contracts/learning-collaboration';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Button } from '@/components/ui';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  EyeOff,
  History,
  ImageIcon,
  ImagePlus,
  Pencil,
} from '@/components/ui/icons';
import { colors, radii } from '@/theme';
import { LessonImagesEditor, TeachingGallery } from './TeachingImages';
import { validateLesson } from './TeachingLessonForm';
import {
  buildLessonDraftFromItem,
  formatLessonDate,
  formatLessonScore,
  formatLessonTimeRange,
  LESSON_RATING_META,
  LessonRatingBadge,
  lessonSummaryLabel,
  MAX_LESSON_IMAGES,
  normalizeLessonImageIds,
  readLessonData,
  readLessonSnapshot,
  type LessonDraft,
} from './TeachingLessonRating';
import { TeachingStatus } from './TeachingStatus';

type Snapshot = ReturnType<typeof readLessonSnapshot>;
type HistoryChange = { label: string; summary: string };

function formatTextDiff(before: string, after: string): string {
  const prev = before.trim();
  const next = after.trim();
  if (!prev && next) return '已填写';
  if (prev && !next) return '已清空';
  return '内容已更新';
}

function formatNotesDiff(before: string[], after: string[]): string {
  if (before.length === 0 && after.length > 0) return `0 张 → ${after.length} 张`;
  if (before.length > 0 && after.length === 0) return `${before.length} 张 → 0 张（已清空）`;
  if (before.length !== after.length) return `${before.length} 张 → ${after.length} 张`;
  return `${after.length} 张（图片已替换或调整顺序）`;
}

function describeSnapshotChanges(before: Snapshot, after: Snapshot): HistoryChange[] {
  const changes: HistoryChange[] = [];

  if (before.lessonType !== after.lessonType || before.number !== after.number) {
    const prevType = `${teachingLessonTypes[before.lessonType]}${before.number ? ` #${before.number}` : ''}`;
    const nextType = `${teachingLessonTypes[after.lessonType]}${after.number ? ` #${after.number}` : ''}`;
    changes.push({ label: '课程信息', summary: `${prevType} → ${nextType}` });
  }

  const prevSchedule = [formatLessonDate(before.date), formatLessonTimeRange(before.start, before.end)].filter(Boolean).join(' ');
  const nextSchedule = [formatLessonDate(after.date), formatLessonTimeRange(after.start, after.end)].filter(Boolean).join(' ');
  if (prevSchedule !== nextSchedule) {
    changes.push({ label: '上课时间', summary: `${prevSchedule || '未填写'} → ${nextSchedule || '未填写'}` });
  }

  if (before.comment !== after.comment) {
    changes.push({ label: '课后评语', summary: formatTextDiff(before.comment, after.comment) });
  }

  if (JSON.stringify(before.lessonImageIds) !== JSON.stringify(after.lessonImageIds)) {
    changes.push({
      label: '课堂笔记',
      summary: formatNotesDiff(before.lessonImageIds, after.lessonImageIds),
    });
  }

  if (before.attitude !== after.attitude) {
    changes.push({
      label: '学习态度',
      summary: `${before.attitude ?? '未评价'} → ${after.attitude ?? '未评价'}`,
    });
  }

  if (before.effect !== after.effect) {
    changes.push({
      label: '课堂学习效果',
      summary: `${before.effect ?? '未评价'} → ${after.effect ?? '未评价'}`,
    });
  }

  if (before.score !== after.score) {
    const prevScore = formatLessonScore(before.score);
    const nextScore = formatLessonScore(after.score);
    changes.push({
      label: '综合评分',
      summary: `${prevScore !== null ? `${prevScore}\u00A0/\u00A05` : '未评价'} → ${nextScore !== null ? `${nextScore}\u00A0/\u00A05` : '未评价'}`,
    });
  }

  if (before.note !== after.note) {
    changes.push({ label: '内部备注', summary: formatTextDiff(before.note, after.note) });
  }

  return changes;
}

export function TeachingLessonDetail({
  item,
  dashboard,
  teacher,
  studentDotColor,
  onEdit,
  onOpenFullEdit,
  notesEditing,
  onNotesEditingChange,
  initialHistoryOpen = false,
}: {
  item: TeachingItem;
  dashboard: TeachingDashboard;
  teacher: boolean;
  studentDotColor?: string;
  onEdit?: (id: string, draft: LessonDraft) => Promise<void>;
  onOpenFullEdit?: () => void;
  notesEditing: boolean;
  onNotesEditingChange: (open: boolean) => void;
  initialHistoryOpen?: boolean;
}) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const lesson = readLessonData(item);
  const canEdit = teacher && Boolean(onEdit) && item.status === 'completed';

  const [historyOpen, setHistoryOpen] = useState(initialHistoryOpen);
  const [draftImageIds, setDraftImageIds] = useState<string[]>(lesson.lessonImageIds);
  const [notesUploading, setNotesUploading] = useState(false);
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesError, setNotesError] = useState<string>();
  const saveLock = useRef(false);

  const savedImageKey = lesson.lessonImageIds.join('|');
  useEffect(() => {
    if (!notesEditing) {
      setDraftImageIds(lesson.lessonImageIds);
      setNotesError(undefined);
      setNotesUploading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, savedImageKey, notesEditing]);

  useEffect(() => {
    if (notesEditing && item.status !== 'completed') {
      onNotesEditingChange(false);
    }
  }, [item.status, notesEditing, onNotesEditingChange]);

  const studentName =
    dashboard.relations.find((relation) => relation.studentId === item.studentId)?.name ??
    dashboard.profile?.name ??
    '学生';
  const timeRange = formatLessonTimeRange(lesson.start, lesson.end);
  const scoreDisplay = formatLessonScore(lesson.score);
  const hasNotes = lesson.lessonImageIds.length > 0;
  const notesChanged =
    JSON.stringify(normalizeLessonImageIds(draftImageIds)) !== JSON.stringify(lesson.lessonImageIds);

  const startQuickNotesEdit = () => {
    setDraftImageIds([...lesson.lessonImageIds]);
    setNotesError(undefined);
    setNotesUploading(false);
    onNotesEditingChange(true);
  };

  const cancelQuickNotesEdit = () => {
    if (notesSaving) return;
    setDraftImageIds([...lesson.lessonImageIds]);
    setNotesError(undefined);
    setNotesUploading(false);
    onNotesEditingChange(false);
  };

  const saveQuickNotes = async () => {
    if (!canEdit || !onEdit || saveLock.current) return;
    if (notesUploading) {
      const msg = '课堂笔记图片正在上传或有失败项，请等待上传完成并处理失败项后再保存。';
      setNotesError(msg);
      Alert.alert('请等待图片处理', msg);
      return;
    }

    const normalized = normalizeLessonImageIds(draftImageIds).slice(0, MAX_LESSON_IMAGES);
    const draft = buildLessonDraftFromItem(item, { lessonImageIds: normalized });
    const validationError = validateLesson(draft);
    if (validationError) {
      setNotesError(validationError);
      Alert.alert('无法保存课堂笔记', validationError);
      return;
    }

    setNotesError(undefined);
    saveLock.current = true;
    setNotesSaving(true);
    try {
      await onEdit(item.id, draft);
      onNotesEditingChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '请稍后重试，已选择的图片会保留。';
      setNotesError(msg);
      Alert.alert('课堂笔记未保存', msg);
    } finally {
      saveLock.current = false;
      setNotesSaving(false);
    }
  };

  const history = teacher ? lesson.history : [];

  return (
    <View style={styles.container}>
      {/* Hero Summary Card */}
      <View style={styles.card}>
        <View style={styles.heroTop}>
          <View style={styles.heroTitleWrap}>
            <AppText variant="sectionTitle" style={styles.heroTitle}>
              {teachingRecordTitle(item)}
            </AppText>
            <TeachingStatus
              label={item.status === 'void' ? '已作废' : '已上课'}
              tone={item.status === 'void' ? 'neutral' : 'completed'}
            />
          </View>
        </View>

        <View style={styles.metaList}>
          <View style={styles.metaRow}>
            {studentDotColor ? (
              <View style={[styles.dot, { backgroundColor: studentDotColor }]} />
            ) : null}
            <AppText style={styles.studentName}>{studentName}</AppText>
            <AppText style={styles.metaSep}>·</AppText>
            <AppText style={styles.metaText}>{lessonSummaryLabel(lesson.lessonType)}</AppText>
          </View>
          {lesson.date || timeRange ? (
            <View style={styles.timeRow}>
              {lesson.date ? <AppText style={styles.timeText}>{formatLessonDate(lesson.date)}</AppText> : null}
              {timeRange ? <AppText style={styles.timeText}>{timeRange}</AppText> : null}
            </View>
          ) : null}
        </View>
      </View>

      {/* Public Content Card: 课后评语 + 课堂笔记 */}
      <View style={styles.card}>
        <View style={styles.block}>
          <AppText style={styles.blockTitle}>课后评语</AppText>
          <AppText style={[styles.bodyText, !lesson.comment && styles.mutedText]}>
            {lesson.comment || '未填写评语'}
          </AppText>
        </View>

        <View style={styles.divider} />

        <View style={styles.block}>
          <View style={styles.notesHeader}>
            <View style={styles.notesHeaderLeft}>
              <AppText style={styles.blockTitle}>课堂笔记</AppText>
              {notesEditing ? (
                <View style={[styles.countPill, draftImageIds.length > 0 && styles.countPillActive]}>
                  <ImageIcon
                    size={12}
                    color={draftImageIds.length > 0 ? colors.primary : colors.mutedForeground}
                  />
                  <AppText
                    style={[
                      styles.countPillText,
                      draftImageIds.length > 0 && styles.countPillTextActive,
                    ]}
                  >
                    {draftImageIds.length}/{MAX_LESSON_IMAGES} 张
                  </AppText>
                </View>
              ) : hasNotes ? (
                <View style={[styles.countPill, styles.countPillActive]}>
                  <ImageIcon size={12} color={colors.primary} />
                  <AppText style={[styles.countPillText, styles.countPillTextActive]}>
                    共 {lesson.lessonImageIds.length} 张
                  </AppText>
                </View>
              ) : null}
            </View>

            {canEdit && !notesEditing ? (
              <Button
                size="sm"
                variant={hasNotes ? 'outline' : 'tinted'}
                leading={
                  hasNotes ? (
                    <Pencil size={13} color={colors.foreground} />
                  ) : (
                    <ImagePlus size={14} color={colors.primary} />
                  )
                }
                onPress={startQuickNotesEdit}
              >
                {hasNotes ? '管理课堂笔记' : '添加课堂笔记'}
              </Button>
            ) : null}
          </View>

          {notesEditing && canEdit ? (
            <View style={styles.quickEditor}>
              <AppText style={styles.quickEditorHint}>
                直接为本节课补传、替换或移除笔记图片，其余课程单信息保持不变。
              </AppText>

              <LessonImagesEditor
                key={item.id}
                ids={draftImageIds}
                onChange={(next) => {
                  setDraftImageIds(normalizeLessonImageIds(next).slice(0, MAX_LESSON_IMAGES));
                  if (notesError) setNotesError(undefined);
                }}
                onBusy={setNotesUploading}
                disabled={notesSaving}
              />

              {notesUploading ? (
                <View style={styles.uploadingBanner} accessibilityRole="alert">
                  <ActivityIndicator size="small" color={colors.primary} />
                  <AppText style={styles.uploadingText}>
                    图片正在上传或存在失败项，完成并处理后即可保存…
                  </AppText>
                </View>
              ) : null}

              {notesError ? (
                <View style={styles.errorBanner} accessibilityRole="alert">
                  <AlertCircle size={15} color={colors.destructive} />
                  <AppText style={styles.errorBannerText}>{notesError}</AppText>
                </View>
              ) : null}

              <View style={styles.quickActions}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={notesSaving}
                  onPress={cancelQuickNotesEdit}
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  disabled={notesSaving || notesUploading || !notesChanged}
                  loading={notesSaving}
                  onPress={() => void saveQuickNotes()}
                >
                  {notesSaving
                    ? '正在保存'
                    : notesUploading
                      ? '等待图片完成…'
                      : '保存课堂笔记'}
                </Button>
              </View>
            </View>
          ) : hasNotes ? (
            <TeachingGallery ids={lesson.lessonImageIds} />
          ) : (
            <AppText style={styles.mutedText}>
              {teacher ? '本节课暂未上传课堂笔记' : '本节课暂无课堂笔记'}
            </AppText>
          )}
        </View>
      </View>

      {/* Teacher-only Internal Section — NEVER rendered for students */}
      {teacher ? (
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <AppText style={styles.sectionHeading}>内部评价与备注</AppText>
            <View style={styles.privatePill}>
              <EyeOff size={12} color={colors.mutedForeground} />
              <AppText style={styles.privatePillText}>仅教师可见</AppText>
            </View>
          </View>

          <View style={[styles.metricsWrap, wide && styles.metricsWide]}>
            <View style={[styles.metricTile, wide && styles.metricTileWide]}>
              <AppText style={styles.metricLabel}>学习态度</AppText>
              <LessonRatingBadge value={lesson.attitude} />
              {lesson.attitude ? (
                <AppText style={styles.metricDesc}>
                  {LESSON_RATING_META.attitude.descriptions[lesson.attitude]}
                </AppText>
              ) : null}
            </View>

            <View style={[styles.metricTile, wide && styles.metricTileWide]}>
              <AppText style={styles.metricLabel}>课堂学习效果</AppText>
              <LessonRatingBadge value={lesson.effect} />
              {lesson.effect ? (
                <AppText style={styles.metricDesc}>
                  {LESSON_RATING_META.effect.descriptions[lesson.effect]}
                </AppText>
              ) : null}
            </View>

            <View style={[styles.metricTile, wide && styles.metricTileWide]}>
              <AppText style={styles.metricLabel}>综合评分</AppText>
              {scoreDisplay !== null ? (
                <View style={styles.scoreValueRow}>
                  <AppText style={styles.scoreNumber}>{scoreDisplay}</AppText>
                  <AppText style={styles.scoreUnit}>/ 5</AppText>
                </View>
              ) : (
                <LessonRatingBadge value={null} />
              )}
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.block}>
            <AppText style={styles.blockTitle}>内部备注</AppText>
            <AppText style={[styles.bodyText, !lesson.note && styles.mutedText]}>
              {lesson.note || '未填写备注'}
            </AppText>
          </View>

          {canEdit && onOpenFullEdit ? (
            <Button
              variant="outline"
              disabled={notesEditing}
              leading={<Pencil size={15} color={colors.foreground} />}
              onPress={onOpenFullEdit}
            >
              修改课程单
            </Button>
          ) : null}
        </View>
      ) : null}

      {/* Teacher-only Modification History — NEVER rendered for students */}
      {teacher && history.length > 0 ? (
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: historyOpen }}
            onPress={() => setHistoryOpen((prev) => !prev)}
            style={styles.historyToggle}
          >
            <View style={styles.historyToggleLeft}>
              <History size={16} color={colors.foreground} />
              <AppText style={styles.sectionHeading}>
                {historyOpen ? '收起修改记录' : `修改记录（${history.length}）`}
              </AppText>
            </View>
            {historyOpen ? (
              <ChevronUp size={18} color={colors.mutedForeground} />
            ) : (
              <ChevronDown size={18} color={colors.mutedForeground} />
            )}
          </Pressable>

          {historyOpen ? (
            <View style={styles.historyList}>
              {history
                .map((entry, idx) => ({ entry, idx }))
                .reverse()
                .map(({ entry, idx }) => {
                  const before = readLessonSnapshot(entry.data);
                  const after =
                    idx + 1 < history.length
                      ? readLessonSnapshot(history[idx + 1]!.data)
                      : readLessonSnapshot(item.data);
                  const changes = describeSnapshotChanges(before, after);
                  const editorName =
                    dashboard.profile?.userId === entry.by ? dashboard.profile.name : '教师';
                  const prevScore = formatLessonScore(before.score);

                  return (
                    <View key={`${entry.at}:${idx}`} style={styles.historyItem}>
                      <View style={styles.historyHead}>
                        <AppText style={styles.historyRevision}>修订 {idx + 1}</AppText>
                        <AppText style={styles.historyMeta}>
                          {editorName} · {teachingTimeLabel(entry.at)}
                        </AppText>
                      </View>

                      {changes.length > 0 ? (
                        <View style={styles.diffBox}>
                          {changes.map((change) => (
                            <View key={change.label} style={styles.diffRow}>
                              <AppText style={styles.diffLabel}>{change.label}</AppText>
                              <AppText style={styles.diffSummary}>{change.summary}</AppText>
                            </View>
                          ))}
                        </View>
                      ) : null}

                      <View style={styles.snapshotBox}>
                        <AppText style={styles.snapshotTitle}>修订前记录快照</AppText>
                        <View style={styles.snapshotMetrics}>
                          {before.date || before.start || before.end ? (
                            <>
                              {before.date ? (
                                <AppText style={styles.snapshotLine}>{formatLessonDate(before.date)}</AppText>
                              ) : null}
                              {formatLessonTimeRange(before.start, before.end) ? (
                                <AppText style={styles.snapshotLine}>
                                  {formatLessonTimeRange(before.start, before.end)}
                                </AppText>
                              ) : null}
                            </>
                          ) : (
                            <AppText style={styles.snapshotLine}>未记录时间</AppText>
                          )}
                        </View>
                        <View style={styles.snapshotMetrics}>
                          <AppText style={styles.snapshotLine}>
                            学习态度：{before.attitude ?? '未评价'}
                          </AppText>
                          <AppText style={styles.snapshotLine}>
                            课堂学习效果：{before.effect ?? '未评价'}
                          </AppText>
                          <AppText style={styles.snapshotLine}>
                            综合评分：{prevScore !== null ? `${prevScore}\u00A0/\u00A05` : '未评价'}
                          </AppText>
                        </View>
                        <AppText style={styles.snapshotLine}>
                          课堂笔记：{before.lessonImageIds.length > 0 ? `共 ${before.lessonImageIds.length} 张` : '无'}
                        </AppText>
                        {before.comment ? (
                          <AppText style={styles.snapshotText}>评语：{before.comment}</AppText>
                        ) : null}
                        {before.note ? (
                          <AppText style={styles.snapshotText}>内部备注：{before.note}</AppText>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  card: {
    gap: 14,
    borderRadius: 20,
    backgroundColor: '#f5f5f7',
    padding: 16,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  heroTitle: {
    flexShrink: 1,
  },
  metaList: { gap: 4 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  studentName: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.foreground,
  },
  metaSep: {
    fontSize: 13,
    color: colors.tertiary,
  },
  metaText: {
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.mutedForeground,
  },
  timeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
  },
  timeText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.mutedForeground,
    fontVariant: ['tabular-nums'],
  },
  block: { gap: 8 },
  blockTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.foreground,
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.foreground,
  },
  mutedText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.tertiary,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(60, 60, 67, 0.12)',
  },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  notesHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.full,
    backgroundColor: 'rgba(60, 60, 67, 0.08)',
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  countPillActive: {
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
  },
  countPillText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.mutedForeground,
    fontVariant: ['tabular-nums'],
  },
  countPillTextActive: {
    color: colors.primary,
  },
  quickEditor: {
    borderRadius: 16,
    backgroundColor: colors.card,
    padding: 14,
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(60, 60, 67, 0.10)',
  },
  quickEditorHint: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.mutedForeground,
  },
  uploadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 122, 255, 0.09)',
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  uploadingText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: colors.primary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(215, 0, 21, 0.09)',
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.destructive,
  },
  quickActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  sectionHeading: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.foreground,
  },
  privatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: radii.full,
    backgroundColor: 'rgba(60, 60, 67, 0.08)',
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  privatePillText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  metricsWrap: { gap: 10 },
  metricsWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  metricTile: {
    borderRadius: 14,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  metricTileWide: {
    flex: 1,
    minWidth: 0,
  },
  metricLabel: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  metricDesc: {
    fontSize: 12,
    lineHeight: 16.5,
    color: colors.mutedForeground,
  },
  scoreValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  scoreNumber: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.foreground,
    fontVariant: ['tabular-nums'],
  },
  scoreUnit: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  historyToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 28,
  },
  historyToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  historyList: { gap: 12 },
  historyItem: {
    borderRadius: 14,
    backgroundColor: colors.card,
    padding: 13,
    gap: 10,
  },
  historyHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  historyRevision: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.foreground,
  },
  historyMeta: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.mutedForeground,
    fontVariant: ['tabular-nums'],
  },
  diffBox: {
    borderRadius: 10,
    backgroundColor: 'rgba(0, 122, 255, 0.06)',
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 5,
  },
  diffRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
    rowGap: 2,
  },
  diffLabel: {
    minWidth: 84,
    flexShrink: 0,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.foreground,
  },
  diffSummary: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 88,
    fontSize: 12,
    lineHeight: 17,
    color: '#0066D6',
    fontVariant: ['tabular-nums'],
  },
  snapshotBox: {
    gap: 5,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.10)',
  },
  snapshotMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 4,
  },
  snapshotTitle: {
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.tertiary,
  },
  snapshotLine: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.mutedForeground,
    fontVariant: ['tabular-nums'],
  },
  snapshotText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.foreground,
  },
});

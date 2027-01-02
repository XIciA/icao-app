import { isWideLayout } from '@/components/platform/adaptive-layout';
import {
  countsAsRegularLesson,
  teachingLessonTypes,
  type TeachingDashboard,
  type TeachingItem,
  type TeachingLessonType,
  type TeachingRelation,
} from '@icao/contracts/learning-collaboration';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Button, Screen, TextField } from '@/components/ui';
import { AlertCircle, CalendarDays, EyeOff, ImageIcon, X } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';
import { lessonClock } from './lesson-clock';
import { studentColor } from './TeachingCalendarMarker';
import { teachingStyles } from './TeachingControls';
import { TeachingEmptyState } from './TeachingEmptyState';
import { LessonImagesEditor } from './TeachingImages';
import {
  isLessonRating,
  LessonRatingField,
  MAX_LESSON_IMAGES,
  normalizeLessonImageIds,
  parseLessonScoreInput,
  readLessonData,
  type LessonDraft,
  type LessonRating,
} from './TeachingLessonRating';
import { TeachingSelectField } from './TeachingSelectField';

export type { LessonDraft, LessonRating } from './TeachingLessonRating';

export function localDate(date = new Date()) {
  return lessonClock(date).date;
}

export function validateLesson(draft: LessonDraft, now = new Date()): string | undefined {
  if (!draft.studentId) return '请选择学生。';
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.start) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.end)
  ) {
    return '请填写有效的日期和时间。';
  }
  const date = new Date(`${draft.date}T00:00:00+08:00`);
  if (
    !Number.isFinite(date.getTime()) ||
    new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 10) !== draft.date
  ) {
    return '请填写有效的上课日期。';
  }
  if (draft.start === draft.end) return '开始与结束时间不能相同。';
  let ended = new Date(`${draft.date}T${draft.end}:00+08:00`).getTime();
  if (draft.end < draft.start) ended += 86400000;
  if (ended > now.getTime()) return '课程单只记录已经结束的课程，请核对时间。';
  if (!Number.isInteger(draft.number) || draft.number < 1) {
    return draft.lessonType && draft.lessonType !== 'regular'
      ? '记录序号应为正整数。'
      : '课时序号应为正整数。';
  }
  if (draft.score !== null && draft.score !== undefined) {
    if (typeof draft.score !== 'number' || !Number.isFinite(draft.score) || draft.score < 0 || draft.score > 5) {
      return '综合评分须在 0—5 分之间，可留空。';
    }
  }
  if (draft.attitude !== null && draft.attitude !== undefined && !isLessonRating(draft.attitude)) {
    return '学习态度选项无效。';
  }
  if (draft.effect !== null && draft.effect !== undefined && !isLessonRating(draft.effect)) {
    return '课堂学习效果选项无效。';
  }
  const imageIds = draft.lessonImageIds ?? [];
  if (imageIds.length > MAX_LESSON_IMAGES) {
    return `每课时最多上传 ${MAX_LESSON_IMAGES} 张课堂笔记图片。`;
  }
  if (new Set(imageIds).size !== imageIds.length) {
    return '课堂笔记图片存在重复项，请重新核对。';
  }
  return undefined;
}

export function StudentPicker({
  relations,
  value,
  onChange,
  allowAll = false,
  surface = 'plain',
}: {
  relations: TeachingRelation[];
  value: string;
  onChange: (id: string) => void;
  allowAll?: boolean;
  surface?: 'plain' | 'grouped';
}) {
  const ids = relations.map((r) => r.studentId);
  const items = relations.map(({ studentId, name }) => ({ studentId, name }));
  if (allowAll) items.unshift({ studentId: '', name: '全部学生' });
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.picker}
      contentContainerStyle={styles.chips}
    >
      {items.map(({ studentId, name }) => {
        const selected = value === studentId;
        return (
          <Pressable
            key={studentId}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={name}
            onPress={() => onChange(studentId)}
            style={[
              styles.chip,
              surface === 'grouped' && styles.groupedChip,
              selected && styles.active,
            ]}
          >
            {!!studentId && (
              <View style={[styles.dot, { backgroundColor: studentColor(studentId, ids) }]} />
            )}
            <AppText style={[styles.chipText, selected && styles.activeText]}>{name}</AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function TeachingLessonForm({
  dashboard,
  onBack,
  onSubmit,
  initial,
  defaultStudentId,
}: {
  dashboard: TeachingDashboard;
  onBack: () => void;
  onSubmit: (draft: LessonDraft) => Promise<void>;
  initial?: TeachingItem;
  defaultStudentId?: string;
}) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const initialData = initial ? readLessonData(initial) : undefined;
  const [id] = useState(() => initial?.id ?? randomUUID());
  const [studentId, setStudentId] = useState(
    initial?.studentId ?? defaultStudentId ?? dashboard.relations[0]?.studentId ?? '',
  );
  const [openedAt] = useState(Date.now);
  const [date, setDate] = useState(() => initialData?.date || localDate(new Date(openedAt - 3600000)));
  const [start, setStart] = useState(
    () => initialData?.start || lessonClock(new Date(openedAt - 3600000)).time,
  );
  const [end, setEnd] = useState(() => initialData?.end || lessonClock(new Date(openedAt)).time);
  const nextNumber = (student: string) =>
    (dashboard.dossiers?.find((d) => d.studentId === student)?.historicalLessons ?? 0) +
    (dashboard.dossiers?.find((d) => d.studentId === student)?.completedLessons ??
      dashboard.items.filter((item) => countsAsRegularLesson(item) && item.studentId === student).length) +
    1;
  const [lessonType, setLessonType] = useState<TeachingLessonType>(initialData?.lessonType ?? 'regular');
  const [manualNumbers, setManualNumbers] = useState<Partial<Record<TeachingLessonType, string>>>({});
  const suggestedNumber = () => {
    if (initial && initialData?.lessonType === lessonType && initialData.number) return initialData.number;
    if (lessonType === 'regular') return nextNumber(studentId);
    return dashboard.items.reduce(
      (next, item) =>
        item.kind === 'lesson' && item.studentId === studentId && item.data.lessonType === lessonType
          ? Math.max(next, (item.data.number ?? 0) + 1)
          : next,
      1,
    );
  };
  const number = manualNumbers[lessonType] ?? String(suggestedNumber());
  const numberLabel =
    lessonType === 'regular' ? '第几课时' : `${teachingLessonTypes[lessonType]}记录序号`;

  // 005 & 006 optional fields: never pre-select or inherit ratings on a new lesson.
  const [comment, setComment] = useState(initialData?.comment ?? '');
  const [lessonImageIds, setLessonImageIds] = useState<string[]>(
    () => (initialData ? [...initialData.lessonImageIds] : []),
  );
  const [attitude, setAttitude] = useState<LessonRating | null>(() => initialData?.attitude ?? null);
  const [effect, setEffect] = useState<LessonRating | null>(() => initialData?.effect ?? null);
  const [scoreText, setScoreText] = useState(() =>
    initialData && initialData.score !== null ? String(initialData.score) : '',
  );
  const [note, setNote] = useState(initialData?.note ?? '');

  const [imagesBusy, setImagesBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string>();
  const lock = useRef(false);

  const scoreParsed = parseLessonScoreInput(scoreText);
  const liveScoreError = scoreText.trim().length > 0 && !scoreParsed.valid ? scoreParsed.error : undefined;

  const studentIds = dashboard.relations.map((r) => r.studentId);
  const selectedStudentName =
    dashboard.relations.find((r) => r.studentId === studentId)?.name ?? '未选择学生';

  const handleImagesChange = (nextIds: string[]) => {
    setLessonImageIds(normalizeLessonImageIds(nextIds).slice(0, MAX_LESSON_IMAGES));
    if (formError) setFormError(undefined);
  };

  const save = async () => {
    if (lock.current) return;
    if (imagesBusy) {
      const msg = '课堂笔记图片正在上传或有失败项，请等待上传完成并处理失败项后再提交。';
      setFormError(msg);
      Alert.alert('请等待图片处理', msg);
      return;
    }

    const parsedScore = parseLessonScoreInput(scoreText);
    const parsedNumber = number.trim() ? Number(number) : NaN;
    const draft: LessonDraft = {
      id,
      lessonType,
      studentId,
      date: date.trim(),
      start: start.trim(),
      end: end.trim(),
      number: parsedNumber,
      score: parsedScore.valid ? parsedScore.value : NaN,
      attitude,
      effect,
      lessonImageIds: normalizeLessonImageIds(lessonImageIds),
      comment,
      note,
    };

    const error = !parsedScore.valid ? parsedScore.error : validateLesson(draft);
    if (error) {
      setFormError(error);
      Alert.alert('请核对课程单', error);
      return;
    }

    setFormError(undefined);
    lock.current = true;
    setBusy(true);
    try {
      await onSubmit(draft);
    } catch (err) {
      const message = err instanceof Error ? err.message : '请稍后重试，已填写的内容会保留。';
      setFormError(message);
      Alert.alert('课程单未提交', message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const submitDisabled = busy || imagesBusy;

  return (
    <Screen
      scroll
      keyboard
      header={<TopBar title={initial ? '修改课程单' : '填写课程单'} onBack={onBack} />}
      contentStyle={wide ? styles.wideFormPage : teachingStyles.page}
    >
      {!dashboard.relations.length ? (
        <TeachingEmptyState title="暂无学生" icon={CalendarDays} />
      ) : (
        <>
          {/* 1. 基础课程信息 */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <AppText style={styles.cardHeading}>基础课程信息</AppText>
              <AppText style={styles.cardSub}>必填</AppText>
            </View>

            <View style={styles.fieldGroup}>
              <AppText variant="button" style={styles.fieldLabel}>
                学生
              </AppText>
              {initial ? (
                <View style={styles.readonlyStudent}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: studentColor(studentId, studentIds.length ? studentIds : [studentId]) },
                    ]}
                  />
                  <AppText style={styles.readonlyStudentText}>{selectedStudentName}</AppText>
                </View>
              ) : (
                <StudentPicker
                  relations={dashboard.relations}
                  value={studentId}
                  surface="grouped"
                  onChange={(value) => {
                    if (value !== studentId) {
                      if (busy || imagesBusy || lessonImageIds.length > 0) {
                        Alert.alert('暂时无法切换学生', '请先完成当前操作并移除课堂笔记，避免把图片发给其他学生。');
                        return;
                      }
                      setStudentId(value);
                      setManualNumbers({});
                      if (formError) setFormError(undefined);
                    }
                  }}
                />
              )}
            </View>

            <TeachingSelectField
              label="课程类型"
              value={lessonType}
              onChange={(next) => {
                setLessonType(next);
                if (formError) setFormError(undefined);
              }}
              options={teachingLessonTypes}
              disabled={busy}
            />

            <View style={wide ? styles.twoCol : styles.stack}>
              <View style={wide ? styles.flex : undefined}>
                <TextField
                  label="上课日期（北京时间）"
                  accessibilityLabel="上课日期"
                  value={date}
                  onChangeText={(value) => {
                    setDate(value);
                    if (formError) setFormError(undefined);
                  }}
                  placeholder="YYYY-MM-DD"
                  editable={!busy}
                />
              </View>
              <View style={wide ? styles.flex : undefined}>
                <TextField
                  label={numberLabel}
                  accessibilityLabel={numberLabel}
                  value={number}
                  onChangeText={(value) => {
                    setManualNumbers((previous) => ({ ...previous, [lessonType]: value }));
                    if (formError) setFormError(undefined);
                  }}
                  keyboardType="number-pad"
                  editable={!busy}
                />
              </View>
            </View>

            <AppText style={styles.helperCaption}>
              {lessonType === 'regular' ? '本次计入 1 课时' : '单独记录，不计入常规课时'}
            </AppText>

            <View style={styles.row}>
              <View style={styles.flex}>
                <TextField
                  label="开始时间"
                  accessibilityLabel="开始时间"
                  value={start}
                  onChangeText={(value) => {
                    setStart(value);
                    if (formError) setFormError(undefined);
                  }}
                  placeholder="HH:MM"
                  editable={!busy}
                />
              </View>
              <View style={styles.flex}>
                <TextField
                  label="结束时间"
                  accessibilityLabel="结束时间"
                  value={end}
                  onChangeText={(value) => {
                    setEnd(value);
                    if (formError) setFormError(undefined);
                  }}
                  placeholder="HH:MM"
                  editable={!busy}
                />
              </View>
            </View>
          </View>

          {/* 2. 学生可见内容：课后评语 → 课堂笔记 */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <AppText style={styles.cardHeading}>学生可见内容</AppText>
              <View style={styles.publicPill}>
                <AppText style={styles.publicPillText}>学生可见 · 均选填</AppText>
              </View>
            </View>

            <TextField
              label="课后评语（选填，学生可见）"
              accessibilityLabel="课后评语"
              placeholder="记录本节课表现、重点回顾与课后练习建议"
              value={comment}
              onChangeText={(value) => {
                setComment(value);
                if (formError) setFormError(undefined);
              }}
              multiline
              maxLength={20000}
              editable={!busy}
            />

            <View style={styles.divider} />

            <View style={styles.notesSection}>
              <View style={styles.notesHeader}>
                <View style={styles.notesTitleWrap}>
                  <AppText variant="button" style={styles.fieldLabel}>
                    课堂笔记（选填，学生可见）
                  </AppText>
                </View>
                <View style={[styles.countPill, lessonImageIds.length > 0 && styles.countPillActive]}>
                  <ImageIcon
                    size={12}
                    color={lessonImageIds.length > 0 ? colors.primary : colors.mutedForeground}
                  />
                  <AppText
                    style={[
                      styles.countPillText,
                      lessonImageIds.length > 0 && styles.countPillTextActive,
                    ]}
                  >
                    {lessonImageIds.length}/{MAX_LESSON_IMAGES} 张
                  </AppText>
                </View>
              </View>

              <AppText style={styles.helperCaption}>
                支持相册多选、拍照或选择图片，学生可在课程记录与「课堂笔记」中集中查看。
              </AppText>

              <LessonImagesEditor
                key={id}
                ids={lessonImageIds}
                onChange={handleImagesChange}
                onBusy={setImagesBusy}
                disabled={busy}
              />

              {imagesBusy ? (
                <View style={styles.uploadingBanner} accessibilityRole="alert">
                  <ActivityIndicator size="small" color={colors.primary} />
                  <AppText style={styles.uploadingText}>
                    课堂笔记图片正在上传或存在失败项，完成并处理后即可提交…
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>

          {/* 3. 内部评价与备注：学习态度 → 课堂学习效果 → 综合评分 → 内部备注 */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <AppText style={styles.cardHeading}>内部评价与备注</AppText>
              <View style={styles.privatePill}>
                <EyeOff size={12} color={colors.mutedForeground} />
                <AppText style={styles.privatePillText}>仅教师可见 · 均选填</AppText>
              </View>
            </View>

            <LessonRatingField
              kind="attitude"
              value={attitude}
              onChange={(next) => {
                setAttitude(next);
                if (formError) setFormError(undefined);
              }}
              disabled={busy}
            />

            <View style={styles.divider} />

            <LessonRatingField
              kind="effect"
              value={effect}
              onChange={(next) => {
                setEffect(next);
                if (formError) setFormError(undefined);
              }}
              disabled={busy}
            />

            <View style={styles.divider} />

            <View style={styles.scoreBlock}>
              <TextField
                label="综合评分（选填，学生不可见）"
                accessibilityLabel="综合评分"
                value={scoreText}
                onChangeText={(value) => {
                  setScoreText(value);
                  if (formError) setFormError(undefined);
                }}
                keyboardType="decimal-pad"
                placeholder="0—5 分，允许小数，可留空"
                error={liveScoreError}
                editable={!busy}
                trailing={
                  scoreText.length > 0 && !busy ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="清空综合评分"
                      hitSlop={8}
                      onPress={() => {
                        setScoreText('');
                        if (formError) setFormError(undefined);
                      }}
                      style={styles.clearButton}
                    >
                      <X size={14} color={colors.mutedForeground} />
                    </Pressable>
                  ) : null
                }
              />
              <AppText style={styles.helperCaption}>
                留空记为未评价；填写 0 为有效分数。与学习态度、课堂学习效果相互独立，不自动折算。
              </AppText>
            </View>

            <View style={styles.divider} />

            <TextField
              label="内部备注（选填，学生不可见）"
              accessibilityLabel="内部备注"
              placeholder="记录仅供内部跟进的备注信息"
              value={note}
              onChangeText={(value) => {
                setNote(value);
                if (formError) setFormError(undefined);
              }}
              multiline
              maxLength={20000}
              editable={!busy}
            />
          </View>

          {formError ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <AlertCircle size={16} color={colors.destructive} />
              <AppText style={styles.errorBannerText}>{formError}</AppText>
            </View>
          ) : null}

          <View style={styles.submitWrap}>
            {imagesBusy ? (
              <AppText style={styles.submitHint}>图片上传完成并处理失败项后自动恢复提交</AppText>
            ) : (
              <AppText style={styles.submitHint}>
                以上评语、笔记、三项评价及内部备注均可留空，填写基础信息即可提交。
              </AppText>
            )}
            <Button size="lg" disabled={submitDisabled} loading={busy} onPress={() => void save()}>
              {busy
                ? '正在提交'
                : imagesBusy
                  ? '等待图片完成…'
                  : initial
                    ? '保存修改'
                    : '提交课程单'}
            </Button>
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  wideFormPage: {
    width: '100%',
    maxWidth: 740,
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 56,
    gap: 18,
  },
  card: {
    gap: 14,
    borderRadius: 20,
    backgroundColor: '#f5f5f7',
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  cardHeading: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.foreground,
  },
  cardSub: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  publicPill: {
    borderRadius: radii.full,
    backgroundColor: 'rgba(0, 122, 255, 0.10)',
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  publicPillText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    color: colors.primary,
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
  fieldGroup: { gap: spacing[2] },
  fieldLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.foreground,
  },
  readonlyStudent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: radii.md,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
  },
  readonlyStudentText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.foreground,
  },
  twoCol: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
  },
  stack: { gap: 14 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[2.5],
  },
  flex: { flex: 1, minWidth: 0 },
  helperCaption: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.mutedForeground,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(60, 60, 67, 0.12)',
  },
  notesSection: { gap: 10 },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  notesTitleWrap: { flexShrink: 1 },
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
  uploadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 122, 255, 0.09)',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  uploadingText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: colors.primary,
  },
  scoreBlock: { gap: 6 },
  clearButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(60, 60, 67, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(215, 0, 21, 0.09)',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: colors.destructive,
  },
  submitWrap: { gap: 8 },
  submitHint: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.mutedForeground,
    textAlign: 'center',
  },
  picker: { flexGrow: 0, flexShrink: 0, minHeight: 32, maxHeight: 52 },
  chips: { gap: 6, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
    minHeight: 28,
    borderRadius: 99,
    backgroundColor: '#f5f5f7',
    paddingHorizontal: 9.5,
  },
  groupedChip: { backgroundColor: '#ffffff' },
  active: { backgroundColor: '#1d1d1f' },
  chipText: { color: '#3a3a3c', fontSize: 12, lineHeight: 16, fontWeight: '500' },
  activeText: { color: '#fff', fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});

import type { TeachingDashboard, TeachingItem, TeachingLessonType } from '@icao/contracts/learning-collaboration';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Check } from '@/components/ui/icons';
import { colors, radii, spacing } from '@/theme';

export const LESSON_RATINGS = ['优', '良', '中', '差'] as const;
export type LessonRating = (typeof LESSON_RATINGS)[number];
export type LessonRatingKind = 'attitude' | 'effect';

export const MAX_LESSON_IMAGES = 9;

export type CompatibleLessonData = TeachingItem['data'] & {
  attitude?: LessonRating;
  effect?: LessonRating;
  lessonImageIds?: string[];
  score?: number;
};

export type LessonDraft = {
  lessonType?: TeachingLessonType;
  id: string;
  studentId: string;
  date: string;
  start: string;
  end: string;
  number: number;
  score: number | null;
  attitude: LessonRating | null;
  effect: LessonRating | null;
  lessonImageIds: string[];
  comment: string;
  note: string;
};

export type LessonRatingMeta = {
  title: string;
  descriptions: Record<LessonRating, string>;
};

export const LESSON_RATING_META: Record<LessonRatingKind, LessonRatingMeta> = {
  attitude: {
    title: '学习态度',
    descriptions: {
      优: '主动参与，准备充分',
      良: '配合积极，基本专注',
      中: '需要提醒和引导',
      差: '参与度低，明显准备不足',
    },
  },
  effect: {
    title: '课堂学习效果',
    descriptions: {
      优: '能够独立完成并灵活运用',
      良: '基本掌握，少量提示即可完成',
      中: '部分掌握，需要反复练习',
      差: '核心内容尚未掌握',
    },
  },
};

export const LESSON_RATING_TONES: Record<
  LessonRating,
  { backgroundColor: string; borderColor: string; color: string; pillBg: string }
> = {
  优: {
    backgroundColor: 'rgba(36, 138, 61, 0.13)',
    borderColor: '#248A3D',
    color: '#1D7A36',
    pillBg: 'rgba(36, 138, 61, 0.12)',
  },
  良: {
    backgroundColor: 'rgba(0, 122, 255, 0.12)',
    borderColor: '#007AFF',
    color: '#0066D6',
    pillBg: 'rgba(0, 122, 255, 0.11)',
  },
  中: {
    backgroundColor: 'rgba(201, 96, 0, 0.12)',
    borderColor: '#C96000',
    color: '#A84E00',
    pillBg: 'rgba(201, 96, 0, 0.12)',
  },
  差: {
    backgroundColor: 'rgba(215, 0, 21, 0.11)',
    borderColor: '#D70015',
    color: '#C20013',
    pillBg: 'rgba(215, 0, 21, 0.10)',
  },
};

export function isLessonRating(value: unknown): value is LessonRating {
  return typeof value === 'string' && (LESSON_RATINGS as readonly string[]).includes(value);
}

export function normalizeLessonImageIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of ids) {
    if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

export function getLessonImageIds(item: Pick<TeachingItem, 'data'>): string[] {
  const data = item.data as CompatibleLessonData | undefined;
  return normalizeLessonImageIds(data?.lessonImageIds);
}

export function studentNotedLessons(dashboard: TeachingDashboard): TeachingItem[] {
  return dashboard.items
    .filter(
      (item) =>
        item.kind === 'lesson' &&
        item.status === 'completed' &&
        getLessonImageIds(item).length > 0,
    )
    .sort((a, b) => {
      const aKey = `${a.data.date ?? ''} ${a.data.start ?? ''}`;
      const bKey = `${b.data.date ?? ''} ${b.data.start ?? ''}`;
      const byTime = bKey.localeCompare(aKey);
      return byTime !== 0 ? byTime : b.updatedAt.localeCompare(a.updatedAt);
    });
}

export function readLessonSnapshot(raw: Record<string, unknown> | CompatibleLessonData | undefined) {
  const data = (raw ?? {}) as Record<string, unknown>;
  const lessonType: TeachingLessonType =
    data.lessonType === 'observation' || data.lessonType === 'test' ? data.lessonType : 'regular';
  const score = typeof data.score === 'number' && Number.isFinite(data.score) ? data.score : null;
  const attitude = isLessonRating(data.attitude) ? data.attitude : null;
  const effect = isLessonRating(data.effect) ? data.effect : null;
  const lessonImageIds = normalizeLessonImageIds(data.lessonImageIds);
  const number =
    typeof data.number === 'number' && Number.isInteger(data.number) && data.number >= 1
      ? data.number
      : undefined;
  return {
    lessonType,
    date: typeof data.date === 'string' ? data.date : '',
    start: typeof data.start === 'string' ? data.start : '',
    end: typeof data.end === 'string' ? data.end : '',
    number,
    score,
    attitude,
    effect,
    lessonImageIds,
    comment: typeof data.comment === 'string' ? data.comment : '',
    note: typeof data.note === 'string' ? data.note : '',
  };
}

export function readLessonData(item: Pick<TeachingItem, 'data'>) {
  const data = (item.data ?? {}) as CompatibleLessonData;
  return {
    ...readLessonSnapshot(data),
    history: Array.isArray(data.history) ? data.history : [],
  };
}

export function inferLessonNumber(item: Pick<TeachingItem, 'title' | 'data'>): number {
  const data = item.data as CompatibleLessonData | undefined;
  if (typeof data?.number === 'number' && Number.isInteger(data.number) && data.number >= 1) {
    return data.number;
  }
  const match = item.title.match(/\d+/);
  if (match) {
    const parsed = Number(match[0]);
    if (Number.isInteger(parsed) && parsed >= 1) return parsed;
  }
  return 1;
}

export function buildLessonDraftFromItem(
  item: TeachingItem,
  overrides: Partial<LessonDraft> = {},
): LessonDraft {
  const snapshot = readLessonData(item);
  return {
    id: item.id,
    studentId: item.studentId,
    lessonType: snapshot.lessonType,
    date: snapshot.date,
    start: snapshot.start,
    end: snapshot.end,
    number: inferLessonNumber(item),
    score: snapshot.score,
    attitude: snapshot.attitude,
    effect: snapshot.effect,
    lessonImageIds: [...snapshot.lessonImageIds],
    comment: snapshot.comment,
    note: snapshot.note,
    ...overrides,
  };
}

export function lessonSummaryLabel(type: TeachingLessonType = 'regular'): string {
  return type === 'regular' ? '常规课' : '不计入常规课时';
}

export function formatLessonDate(date?: string): string {
  return date ? date.replace(/-/g, '\u2011') : '';
}

export function formatLessonTimeRange(start?: string, end?: string): string {
  if (!start && !end) return '';
  const range = [start, end].filter(Boolean).join('\u2060—\u2060');
  return start && end && end < start ? `${range}\u2060（次日）` : range;
}

export function formatLessonScore(score: unknown): string | null {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return String(score);
}

export function parseLessonScoreInput(
  raw: string,
): { valid: true; value: number | null } | { valid: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, value: null };
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { valid: false, error: '综合评分请填写 0—5 之间的有效数字（允许小数），或留空。' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 5) {
    return { valid: false, error: '综合评分须在 0—5 分之间，可留空。' };
  }
  return { valid: true, value: num };
}

export function LessonRatingBadge({
  value,
  emptyLabel = '未评价',
}: {
  value: LessonRating | null | undefined;
  emptyLabel?: string;
}) {
  if (!isLessonRating(value)) {
    return (
      <View style={styles.emptyBadge}>
        <AppText style={styles.emptyBadgeText}>{emptyLabel}</AppText>
      </View>
    );
  }
  const tone = LESSON_RATING_TONES[value];
  return (
    <View style={[styles.ratingBadge, { backgroundColor: tone.pillBg }]}>
      <AppText style={[styles.ratingBadgeText, { color: tone.color }]}>{value}</AppText>
    </View>
  );
}

export function LessonRatingField({
  kind,
  value,
  onChange,
  disabled = false,
  defaultHelpOpen = false,
}: {
  kind: LessonRatingKind;
  value: LessonRating | null;
  onChange: (next: LessonRating | null) => void;
  disabled?: boolean;
  defaultHelpOpen?: boolean;
}) {
  const [helpOpen, setHelpOpen] = useState(defaultHelpOpen);
  const meta = LESSON_RATING_META[kind];

  return (
    <View style={styles.field}>
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <AppText variant="button" style={styles.label}>
            {meta.title}
          </AppText>
          <View style={styles.optionalTag}>
            <AppText style={styles.optionalTagText}>选填</AppText>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`查看${meta.title}参考描述`}
          accessibilityState={{ expanded: helpOpen }}
          hitSlop={8}
          onPress={() => setHelpOpen((prev) => !prev)}
          style={({ pressed }) => [
            styles.helpButton,
            helpOpen && styles.helpButtonActive,
            pressed && styles.pressed,
          ]}
        >
          <AppText style={[styles.helpGlyph, helpOpen && styles.helpGlyphActive]}>?</AppText>
        </Pressable>
      </View>

      <View style={styles.optionsRow}>
        {LESSON_RATINGS.map((rating) => {
          const selected = value === rating;
          const tone = LESSON_RATING_TONES[rating];
          return (
            <Pressable
              key={rating}
              accessibilityRole="button"
              accessibilityLabel={`${meta.title} ${rating}`}
              accessibilityHint={selected ? '再次点击可取消选择' : `选择${rating}`}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(selected ? null : rating)}
              style={({ pressed }) => [
                styles.option,
                selected && {
                  backgroundColor: tone.backgroundColor,
                  borderColor: tone.borderColor,
                },
                pressed && !disabled && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              {selected ? <Check size={13} color={tone.color} strokeWidth={2.4} /> : null}
              <AppText
                style={[
                  styles.optionText,
                  selected && { color: tone.color, fontWeight: '700' },
                ]}
              >
                {rating}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <AppText style={styles.hint}>
        {value
          ? `已选「${value}」：${meta.descriptions[value]}（再次点击可取消）`
          : '未评价 · 点选后再次点击可取消'}
      </AppText>

      {helpOpen ? (
        <View style={styles.rubricCard}>
          <View style={styles.rubricHeader}>
            <AppText style={styles.rubricTitle}>{meta.title} · 参考标准</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`收起${meta.title}参考描述`}
              hitSlop={8}
              onPress={() => setHelpOpen(false)}
            >
              <AppText style={styles.rubricClose}>收起</AppText>
            </Pressable>
          </View>
          {LESSON_RATINGS.map((rating, index) => {
            const active = value === rating;
            const tone = LESSON_RATING_TONES[rating];
            return (
              <View
                key={rating}
                style={[
                  styles.rubricRow,
                  index > 0 && styles.rubricDivider,
                  active && { backgroundColor: tone.backgroundColor },
                ]}
              >
                <View style={[styles.rubricGrade, { backgroundColor: tone.pillBg }]}>
                  <AppText style={[styles.rubricGradeText, { color: tone.color }]}>{rating}</AppText>
                </View>
                <AppText style={[styles.rubricDesc, active && styles.rubricDescActive]}>
                  {meta.descriptions[rating]}
                </AppText>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing[2] },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1.5],
    flexShrink: 1,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.foreground,
  },
  optionalTag: {
    borderRadius: radii.full,
    backgroundColor: 'rgba(60, 60, 67, 0.08)',
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  optionalTagText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
    color: colors.mutedForeground,
  },
  helpButton: {
    minWidth: 26,
    minHeight: 26,
    borderRadius: radii.full,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(60, 60, 67, 0.09)',
  },
  helpButtonActive: {
    backgroundColor: colors.primary,
  },
  helpGlyph: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.mutedForeground,
  },
  helpGlyphActive: {
    color: '#FFFFFF',
  },
  optionsRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  option: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    borderRadius: radii.md,
    borderWidth: 1.25,
    borderColor: 'rgba(60, 60, 67, 0.14)',
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
  },
  optionText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.foreground,
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.mutedForeground,
  },
  rubricCard: {
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(60, 60, 67, 0.12)',
    overflow: 'hidden',
  },
  rubricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: 'rgba(60, 60, 67, 0.03)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(60, 60, 67, 0.10)',
  },
  rubricTitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.foreground,
  },
  rubricClose: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.primary,
  },
  rubricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  rubricDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(60, 60, 67, 0.09)',
  },
  rubricGrade: {
    minWidth: 28,
    minHeight: 26,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rubricGradeText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
  },
  rubricDesc: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    color: colors.mutedForeground,
  },
  rubricDescActive: {
    color: colors.foreground,
    fontWeight: '500',
  },
  ratingBadge: {
    alignSelf: 'flex-start',
    borderRadius: radii.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
    minHeight: 24,
    justifyContent: 'center',
  },
  ratingBadgeText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
  },
  emptyBadge: {
    alignSelf: 'flex-start',
    borderRadius: radii.full,
    backgroundColor: 'rgba(60, 60, 67, 0.07)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    minHeight: 24,
    justifyContent: 'center',
  },
  emptyBadgeText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: colors.tertiary,
  },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.45 },
});

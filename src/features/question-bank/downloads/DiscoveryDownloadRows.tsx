import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';

import { AppText } from '@/components/ui';
import { ChevronDown, ChevronRight, Trash2 } from '@/components/ui/icons';
import { colors, fonts, radii, spacing } from '@/theme';

export interface DiscoveryDownloadRowItem {
  key: string;
  group: string;
  title: string;
  subtitle?: string;
  status: string;
  downloaded?: boolean;
  progress?: number;
  action?: string;
  onAction?: () => void;
  onOpen?: () => void;
  onRemove?: () => void;
}

export interface DiscoveryDownloadRowsProps {
  rows: DiscoveryDownloadRowItem[];
}

interface RowGroup {
  name: string;
  items: DiscoveryDownloadRowItem[];
  downloadedCount: number;
  hasDownloading: boolean;
  hasUpdate: boolean;
}

interface StatusStyle {
  backgroundColor: string;
  color: string;
  fillColor: string;
}

const NEUTRAL_STATUS: StatusStyle = {
  backgroundColor: colors.secondary,
  color: colors.mutedForeground,
  fillColor: colors.primary,
};

const DOWNLOADED_STATUS: StatusStyle = {
  backgroundColor: colors.answerCorrectBackground,
  color: colors.successForeground,
  fillColor: colors.successForeground,
};

const DOWNLOADING_STATUS: StatusStyle = {
  backgroundColor: colors.primary10,
  color: colors.primary,
  fillColor: colors.primary,
};

const UPDATE_STATUS: StatusStyle = {
  backgroundColor: 'rgba(201, 96, 0, 0.12)',
  color: colors.accent,
  fillColor: colors.accent,
};

const PAUSED_STATUS: StatusStyle = {
  backgroundColor: 'rgba(201, 96, 0, 0.08)',
  color: colors.accent,
  fillColor: colors.accent,
};

const ERROR_STATUS: StatusStyle = {
  backgroundColor: 'rgba(215, 0, 21, 0.10)',
  color: colors.destructive,
  fillColor: colors.destructive,
};

function getStatusStyle(status: string): StatusStyle {
  if (status === '已下载') return DOWNLOADED_STATUS;
  if (status === '下载中') return DOWNLOADING_STATUS;
  if (status === '有更新') return UPDATE_STATUS;
  if (status === '已暂停') return PAUSED_STATUS;
  if (status === '未下载') return NEUTRAL_STATUS;
  if (status.includes('失败') || status.includes('错误')) return ERROR_STATUS;
  return NEUTRAL_STATUS;
}

function normalizeProgress(progress?: number): number | undefined {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) return undefined;
  return Math.max(0, Math.min(1, progress));
}

function shouldShowProgress(status: string, progress: number | undefined): progress is number {
  if (progress === undefined || status === '已下载') return false;
  if (status === '下载中' || status === '已暂停') return true;
  return progress > 0 && progress < 1;
}

function groupRows(rows: DiscoveryDownloadRowItem[]): RowGroup[] {
  const map = new Map<string, RowGroup>();
  const ordered: RowGroup[] = [];

  for (const row of rows) {
    let group = map.get(row.group);
    if (!group) {
      group = {
        name: row.group,
        items: [],
        downloadedCount: 0,
        hasDownloading: false,
        hasUpdate: false,
      };
      map.set(row.group, group);
      ordered.push(group);
    }

    group.items.push(row);
    if (row.downloaded ?? (row.status === '已下载')) group.downloadedCount += 1;
    if (row.status === '下载中') group.hasDownloading = true;
    if (row.status === '有更新') group.hasUpdate = true;
  }

  return ordered;
}

export function DiscoveryDownloadRows({ rows }: DiscoveryDownloadRowsProps) {
  const { width } = useLayoutDimensions();
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => groupRows(rows), [rows]);

  if (rows.length === 0) return null;

  const small = width < 360;

  function toggleGroup(name: string) {
    setExpandedGroups(current => ({
      ...current,
      [name]: !current[name],
    }));
  }

  return (
    <View style={styles.list}>
      {groups.map((group, groupIndex) => {
        const expanded = Boolean(expandedGroups[group.name]);
        const summaryLabel = `已下载 ${group.downloadedCount}/${group.items.length}`;
        const hints: string[] = [];
        if (!expanded && group.hasDownloading) hints.push('下载中');
        if (!expanded && group.hasUpdate) hints.push('有更新');
        const headerA11yLabel = [group.name, summaryLabel, ...hints].join('，');

        return (
          <View key={group.name} style={styles.group}>
            {groupIndex > 0 ? <View style={styles.groupSeparator} /> : null}
            <Pressable
              accessibilityLabel={headerA11yLabel}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => toggleGroup(group.name)}
              style={({ pressed }) => [
                styles.groupHeader,
                small ? styles.groupHeaderSmall : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <View style={styles.groupTitleWrap}>
                <AppText style={styles.groupTitle} numberOfLines={2}>
                  {group.name}
                </AppText>
              </View>
              <View style={styles.groupMeta}>
                {!expanded && group.hasDownloading ? (
                  <View style={[styles.hintBadge, { backgroundColor: DOWNLOADING_STATUS.backgroundColor }]}>
                    <AppText variant="micro" style={[styles.hintText, { color: DOWNLOADING_STATUS.color }]}>
                      下载中
                    </AppText>
                  </View>
                ) : null}
                {!expanded && group.hasUpdate ? (
                  <View style={[styles.hintBadge, { backgroundColor: UPDATE_STATUS.backgroundColor }]}>
                    <AppText variant="micro" style={[styles.hintText, { color: UPDATE_STATUS.color }]}>
                      有更新
                    </AppText>
                  </View>
                ) : null}
                <AppText variant="caption" color={colors.mutedForeground} style={styles.groupCount}>
                  {summaryLabel}
                </AppText>
                {expanded ? (
                  <ChevronDown size={16} strokeWidth={1.75} color="#C7C7CC" />
                ) : (
                  <ChevronRight size={16} strokeWidth={1.75} color="#C7C7CC" />
                )}
              </View>
            </Pressable>

            {expanded ? (
              <View style={styles.memberList}>
                {group.items.map((row, rowIndex) => (
                  <MemberRow
                    key={row.key}
                    row={row}
                    small={small}
                    first={rowIndex === 0}
                  />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function MemberRow({
  row,
  small,
  first,
}: {
  row: DiscoveryDownloadRowItem;
  small: boolean;
  first: boolean;
}) {
  const statusStyle = getStatusStyle(row.status);
  const progress = normalizeProgress(row.progress);
  const showProgress = shouldShowProgress(row.status, progress);
  const percent = showProgress ? Math.round(progress * 100) : 0;
  const hasAction = Boolean(row.action && row.onAction);
  const hasRemove = Boolean(row.onRemove);
  const isPauseAction = row.action === '暂停';

  const contentBody = (
    <View style={styles.rowContent}>
      <AppText style={styles.rowTitle} numberOfLines={2} ellipsizeMode="tail">
        {row.title}
      </AppText>
      <View style={styles.metaRow}>
        <View style={[styles.statusBadge, { backgroundColor: statusStyle.backgroundColor }]}>
          <AppText
            variant="micro"
            style={[styles.statusText, { color: statusStyle.color }]}
            accessibilityLiveRegion="polite"
          >
            {row.status}
          </AppText>
        </View>
        {row.subtitle ? (
          <AppText
            variant="caption"
            color={colors.mutedForeground}
            style={styles.subtitle}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {row.subtitle}
          </AppText>
        ) : null}
      </View>
      {showProgress ? (
        <View
          accessibilityLabel={`${row.title}下载进度`}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
          style={styles.progressRow}
        >
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { backgroundColor: statusStyle.fillColor, width: `${percent}%` },
              ]}
            />
          </View>
          <AppText
            variant="micro"
            color={colors.mutedForeground}
            style={styles.percent}
            maxFontSizeMultiplier={1.15}
          >
            {percent}%
          </AppText>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.row, small ? styles.rowSmall : null]}>
      <View style={[styles.rowSeparator, first ? styles.rowSeparatorFirst : small ? styles.rowSeparatorSmall : null]} />
      {row.onOpen ? (
        <Pressable
          accessibilityLabel={row.title}
          accessibilityRole="button"
          onPress={row.onOpen}
          style={({ pressed }) => [styles.rowOpenArea, pressed ? styles.pressed : null]}
        >
          {contentBody}
        </Pressable>
      ) : (
        <View style={styles.rowOpenArea}>{contentBody}</View>
      )}
      {hasAction || hasRemove ? (
        <View style={styles.actions}>
          {hasAction ? (
            <Pressable
              accessibilityLabel={`${row.action} ${row.title}`}
              accessibilityRole="button"
              hitSlop={6}
              onPress={row.onAction}
              style={({ pressed }) => [
                styles.actionButton,
                small ? styles.actionButtonSmall : null,
                isPauseAction ? styles.actionButtonPause : styles.actionButtonPrimary,
                pressed ? styles.actionPressed : null,
              ]}
            >
              <AppText
                variant="micro"
                style={[
                  styles.actionLabel,
                  isPauseAction ? styles.actionLabelPause : styles.actionLabelPrimary,
                ]}
              >
                {row.action}
              </AppText>
            </Pressable>
          ) : null}
          {hasRemove ? (
            <Pressable
              accessibilityLabel={`删除 ${row.title}`}
              accessibilityRole="button"
              hitSlop={4}
              onPress={row.onRemove}
              style={({ pressed }) => [
                styles.removeButton,
                pressed ? styles.removePressed : null,
              ]}
            >
              <Trash2 size={17} strokeWidth={1.75} color={colors.destructive} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: colors.card,
    borderRadius: radii.xl,
    overflow: 'hidden',
  },
  group: {
    backgroundColor: colors.card,
  },
  groupSeparator: {
    backgroundColor: colors.border,
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing[4],
  },
  groupHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[2.5],
    justifyContent: 'space-between',
    minHeight: 54,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  groupHeaderSmall: {
    gap: spacing[2],
    paddingHorizontal: spacing[3],
  },
  groupTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  groupTitle: {
    color: colors.foreground,
    fontFamily: fonts.sansMedium,
    fontSize: 15.5,
    fontWeight: '600',
    lineHeight: 21,
  },
  groupMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: spacing[1.5],
  },
  groupCount: {
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    lineHeight: 18,
  },
  hintBadge: {
    borderRadius: radii.full,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  hintText: {
    fontFamily: fonts.sansMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    lineHeight: 14,
  },
  memberList: {
    backgroundColor: colors.card,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[2.5],
    minHeight: 54,
    paddingLeft: spacing[6],
    paddingRight: spacing[4],
    position: 'relative',
  },
  rowSmall: {
    gap: spacing[2],
    paddingLeft: spacing[4],
    paddingRight: spacing[3],
  },
  rowSeparator: {
    backgroundColor: colors.border,
    height: StyleSheet.hairlineWidth,
    left: spacing[6],
    position: 'absolute',
    right: 0,
    top: 0,
  },
  rowSeparatorFirst: {
    left: 0,
  },
  rowSeparatorSmall: {
    left: spacing[4],
  },
  rowOpenArea: {
    borderRadius: radii.sm,
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
    paddingVertical: spacing[2.5],
  },
  rowContent: {
    gap: spacing[1.5],
  },
  rowTitle: {
    color: colors.foreground,
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 20,
  },
  metaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1.5],
  },
  statusBadge: {
    borderRadius: radii.full,
    paddingHorizontal: spacing[2],
    paddingVertical: 2.5,
  },
  statusText: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 16,
  },
  subtitle: {
    flexShrink: 1,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    lineHeight: 16,
    minWidth: 0,
  },
  progressRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[2],
    paddingTop: 2,
  },
  track: {
    backgroundColor: 'rgba(60, 60, 67, 0.10)',
    borderRadius: radii.full,
    flex: 1,
    height: 5,
    overflow: 'hidden',
  },
  fill: {
    borderRadius: radii.full,
    height: '100%',
  },
  percent: {
    fontFamily: fonts.sansRegular,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    lineHeight: 16,
    minWidth: 32,
    textAlign: 'right',
  },
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: spacing[1],
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: radii.full,
    justifyContent: 'center',
    minHeight: 32,
    paddingHorizontal: spacing[3],
  },
  actionButtonSmall: {
    paddingHorizontal: spacing[2.5],
  },
  actionButtonPrimary: {
    backgroundColor: colors.primary10,
  },
  actionButtonPause: {
    backgroundColor: colors.secondary,
  },
  actionPressed: {
    opacity: 0.72,
  },
  actionLabel: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 17,
  },
  actionLabelPrimary: {
    color: colors.primary,
  },
  actionLabelPause: {
    color: colors.foreground,
  },
  removeButton: {
    alignItems: 'center',
    borderRadius: radii.full,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  removePressed: {
    backgroundColor: 'rgba(215, 0, 21, 0.08)',
  },
  pressed: {
    backgroundColor: 'rgba(60, 60, 67, 0.05)',
  },
});

import { TopBar } from '@/components/navigation/TopBar';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { ChevronRight } from '@/components/ui/icons';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { PropsWithChildren, ReactNode } from 'react';

import { AppText, Screen } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

export function AccountScreen({
  children,
  background,
  header,
}: {
  children: ReactNode;
  background?: ReactNode;
  header?: ReactNode;
}) {
  return (
    <Screen background={background} bottomInset canvas={colors.grouped} contentStyle={styles.screen} header={header} scroll>
      <View style={styles.container}>{children}</View>
    </Screen>
  );
}

export function AccountTopBar({ title }: { title: string }) {
  const router = useRouter();
  return (
    <TopBar
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/profile'))}
      style={styles.topbar}
      title={title}
    />
  );
}

export function SectionLabel({ title }: { title: string }) {
  return <AppText style={styles.sectionLabel} variant="groupTitle">{title}</AppText>;
}

export function RowGroup({ children }: PropsWithChildren) {
  return <View style={styles.rowGroup}>{children}</View>;
}

export function Row({
  label,
  icon: Icon,
  value,
  onPress,
  isLast,
}: {
  label: string;
  icon?: any;
  value?: string;
  onPress?: () => void;
  isLast?: boolean;
}) {
  const content = (
    <>
      {Icon ? (
        <View style={styles.iconBox}>
          <Icon color={colors.primary} size={16} strokeWidth={1.8} />
        </View>
      ) : null}
      <AppText style={styles.rowLabel}>{label}</AppText>
      {value ? (
        <AppText color={colors.mutedForeground} numberOfLines={1} style={styles.rowValue}>
          {value}
        </AppText>
      ) : null}
      {onPress ? <ChevronRight color="#C7C7CC" size={16} strokeWidth={1.75} /> : null}
      {!isLast ? <View style={[styles.rowDivider, Icon ? styles.rowDividerWithIcon : null]} testID="account-row-divider" /> : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
      >
        {content}
      </Pressable>
    );
  }
  return <View style={styles.row}>{content}</View>;
}

export function Avatar({ size = 56, icon: Icon, uri }: { size?: number; icon?: any; uri?: string | null }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      {uri ? (
        <Image accessibilityLabel="用户头像" source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />
      ) : Icon ? (
        <Icon color={colors.primary} size={size / 2} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingTop: spacing[2] },
  container: { alignSelf: 'center', maxWidth: 660, width: '100%' },
  topbar: { marginBottom: spacing[2], marginHorizontal: -18 },
  sectionLabel: {
    letterSpacing: 0.065,
    marginBottom: spacing[2],
    marginLeft: 14,
    marginTop: spacing[5],
  },
  rowGroup: {
    backgroundColor: colors.card,
    borderRadius: radii.xl,
    overflow: 'hidden',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing[3],
    minHeight: 52,
    paddingHorizontal: 15,
    paddingVertical: spacing[3],
    position: 'relative',
  },
  rowPressed: { backgroundColor: 'rgba(60, 60, 67, 0.06)' },
  rowLabel: { color: colors.foreground, flex: 1, fontSize: 15.5, lineHeight: 21 },
  rowValue: {
    flexShrink: 1,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    lineHeight: 19,
    maxWidth: '48%',
    textAlign: 'right',
  },
  rowDivider: {
    backgroundColor: colors.border,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    left: 15,
    position: 'absolute',
    right: 0,
  },
  rowDividerWithIcon: { left: 57 },
  iconBox: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 122, 255, 0.11)',
    borderRadius: 8.5,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  avatar: { alignItems: 'center', backgroundColor: colors.primary10, justifyContent: 'center', overflow: 'hidden' },
});

import { BookX, Clock3, Download, FileText, RefreshCw, Shield, UserRound, WifiOff } from '@/components/ui/icons';
import { ScrollView, StyleSheet, View } from 'react-native';
import { colors, spacing } from '@/theme';
import { AppText, Button } from '../ui';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { stateTonePalette, type StateTone } from './EmptyState';

const states: Record<string, { title: string; description?: string; icon: typeof Shield; tone: StateTone }> = {
  membership: { title: '会员内容', description: '开通或续费听你五个 VIP 后可继续学习。', icon: Shield, tone: 'amber' },
  download: { title: '内容未就绪', description: '当前内容尚未下载完成，请联网获取后重试。', icon: Download, tone: 'blue' },
  failure: { title: '暂时无法加载', description: '若重试后仍有问题，可在「我的 → 反馈中心」提交反馈。', icon: RefreshCw, tone: 'red' },
  unavailable: { title: '内容不可用', description: '该内容可能已调整或暂未开放。', icon: BookX, tone: 'neutral' },
  empty: { title: '暂无内容', icon: FileText, tone: 'neutral' },
  verification: { title: '需要联网验证', description: '请连接网络以确认当前账号与学习权限。', icon: WifiOff, tone: 'amber' },
  scope: { title: '不在当前学习范围', description: '可返回调整筛选条件或题库范围。', icon: BookX, tone: 'blue' },
  'account-deletion': { title: '账号正在注销', icon: UserRound, tone: 'neutral' },
  account: { title: '暂时无法确认账号状态', description: '请检查网络后重新确认。', icon: RefreshCw, tone: 'amber' },
  login: { title: '请重新登录后继续', description: '登录状态已失效，重新登录后即可恢复。', icon: UserRound, tone: 'blue' },
  'rate-limit': { title: '请求过于频繁，请稍后重试', icon: Clock3, tone: 'amber' },
  network: { title: '暂时无法连接网络', description: '请检查网络连接状态后再试。', icon: WifiOff, tone: 'neutral' },
  service: { title: '服务暂时繁忙', description: '请稍等片刻后重试。', icon: RefreshCw, tone: 'amber' },
  permission: { title: '当前账号无法访问这部分内容', icon: Shield, tone: 'red' },
};
export type IntermediateStateKind =
  | 'membership'
  | 'download'
  | 'failure'
  | 'unavailable'
  | 'empty'
  | 'verification'
  | 'scope'
  | 'account-deletion'
  | 'account'
  | 'login'
  | 'rate-limit'
  | 'network'
  | 'service'
  | 'permission';

type Props = {
  kind: IntermediateStateKind;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  busy?: boolean;
  surface?: 'plain' | 'grouped';
  /** Local nested screens must supply their own return target. */
  onReturn?: () => void;
  allowReturn?: boolean;
};

/** One prompt surface, at most two actions. Business decisions remain with callers. */
export function CenteredState({ kind, actionLabel, onAction, secondaryLabel, onSecondary, busy, surface, onReturn, allowReturn = true }: Props) {
  const router = useAppRouter();
  const back = onReturn ?? (() => router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const { title, description, icon: Icon, tone } = states[kind];
  const palette = stateTonePalette[tone];
  const primary = onAction ?? (allowReturn ? back : undefined);
  const secondary = onSecondary ?? (onAction && allowReturn && onAction !== onReturn ? back : undefined);
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.root} testID="intermediate-prompt">
    <View style={[styles.hero, { backgroundColor: palette.bg }]}><Icon color={palette.icon} size={28} strokeWidth={1.9} /></View>
    <AppText accessibilityRole="header" style={styles.title} variant="sectionTitle">{title}</AppText>
    {description ? <AppText variant="caption" color={colors.mutedForeground} style={styles.description}>{description}</AppText> : null}
    {primary || secondary ? (
      <View style={styles.actions}>
        {primary ? <Button accessibilityLabel={onAction ? actionLabel ?? '重试' : '返回'} disabled={busy} onPress={primary}>{onAction ? actionLabel ?? '重试' : '返回'}</Button> : null}
        {secondary ? <Button accessibilityLabel={secondaryLabel ?? '返回'} disabled={busy} onPress={secondary} surface={surface} variant="secondary">{secondaryLabel ?? '返回'}</Button> : null}
      </View>
    ) : null}
  </ScrollView>;
}
const styles = StyleSheet.create({
  scroll: { backgroundColor: 'transparent', flex: 1, width: '100%' },
  root: { alignItems: 'center', flexGrow: 1, justifyContent: 'center', paddingTop: spacing[6], paddingHorizontal: spacing[4], paddingBottom: 48 },
  hero: { alignItems: 'center', borderRadius: 18, height: 60, justifyContent: 'center', width: 60 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3, marginTop: spacing[4], textAlign: 'center' },
  description: { fontSize: 14.5, lineHeight: 22, marginTop: spacing[2], maxWidth: 310, textAlign: 'center' },
  actions: { marginTop: spacing[6], width: '100%', maxWidth: 280, gap: 9 },
});

import { isWideLayout } from '@/components/platform/adaptive-layout';
import { hotspotCenters, hotspotSources } from '@icao/contracts/app-content';
import { Artwork } from '@/components/visual/Artwork';
import { PhotoShade } from '@/components/visual/PhotoShade';
import { hotspotArt } from './hotspot-art';
import { StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { CenteredState } from '@/components/states/CenteredState';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';
import type { HotspotAccessResult } from './access-state.native';
import type { OpiHotspotBrief } from './types';

type UnavailableResult = Exclude<HotspotAccessResult, { status: 'ready' }>;

export function HotspotBriefCard({ brief }: { brief: OpiHotspotBrief }) {
  const totalQuestions = brief.topics.reduce((sum, topic) => sum + topic.cardIds.length, 0);
  const wide = isWideLayout(useLayoutDimensions().width);
  return (
    <View style={[styles.heroCard, wide && styles.wide]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Artwork id={hotspotArt(brief)} style={styles.cover} />
        <PhotoShade tone="hotspot" />
      </View>
      <View style={styles.centers}>
        {hotspotCenters(brief).map(center => <AppText key={center} style={styles.kicker}>{center}</AppText>)}
        <AppText style={styles.kicker}>{brief.date}</AppText>
      </View>
      <AppText style={[styles.heroTitle, wide && styles.wideTitle]}>{brief.title}</AppText>
      <AppText style={styles.summary}>
        本日汇总 {hotspotSources(brief).length} 份反馈，共 {totalQuestions} 道题。
      </AppText>
    </View>
  );
}

export function HotspotAccessNotice({
  result,
  onLogin,
  onMembership,
  onRetry,
  onReturn,
}: {
  result: UnavailableResult;
  onLogin?: () => void;
  onMembership: () => void;
  onRetry: () => void;
  onReturn?: () => void;
}) {
  if (result.status === 'login-required') {
    return (
      <CenteredState
        onReturn={onReturn}
        actionLabel="重新登录"
        onAction={onLogin ?? onRetry}
        kind="login"
      />
    );
  }
  if (result.status === 'membership-required') {
    return (
      <CenteredState
        onReturn={onReturn}
        actionLabel="查看会员"
        onAction={onMembership}
        kind="membership"
      />
    );
  }
  if (result.status === 'permission-denied') {
    return (
      <CenteredState
        onReturn={onReturn}
        kind="permission"
      />
    );
  }
  if (result.status === 'offline-authorization-expired') {
    return (
      <CenteredState
        onReturn={onReturn}
        actionLabel="重新验证"
        onAction={onRetry}
        kind="verification"
      />
    );
  }
  if (result.status === 'rate-limited') {
    return (
      <CenteredState
        onReturn={onReturn}
        actionLabel="重试"
        onAction={onRetry}
        kind="rate-limit"
      />
    );
  }
  if (result.status === 'network-error') {
    return (
      <CenteredState
        onReturn={onReturn}
        actionLabel="重试"
        onAction={onRetry}
        kind="network"
      />
    );
  }
  if (result.status === 'service-error') {
    return (
      <CenteredState
        onReturn={onReturn}
        actionLabel="重试"
        onAction={onRetry}
        kind="service"
      />
    );
  }
  if (result.status === 'not-found') {
    return (
      <CenteredState
        onReturn={onReturn}
        kind="unavailable"
      />
    );
  }
  return (
    <CenteredState
      onReturn={onReturn}
      actionLabel="重新检查"
      onAction={onRetry}
      kind="failure"
    />
  );
}

const styles = StyleSheet.create({
  heroCard: { gap: 6, borderRadius: 24, overflow: 'hidden', minHeight: 196, padding: 20, justifyContent: 'flex-end', backgroundColor: '#1a2333' },
  wide: { minHeight: 236, padding: 26 },
  cover: { width: '100%', height: '100%' },
  centers: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kicker: { color: '#FFFFFFDB', fontSize: 12, fontWeight: '600', letterSpacing: 0.24, lineHeight: 16 },
  heroTitle: { fontSize: 22, lineHeight: 27, fontWeight: '700', color: colors.card, letterSpacing: -0.44 },
  wideTitle: { fontSize: 26, lineHeight: 32 },
  summary: { color: '#FFFFFFD6', fontSize: 13, lineHeight: 18 },
});

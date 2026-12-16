import { ProfileLayout, ServiceRow } from './ProfileLayout';
import { useCommerceRuntime } from '@/features/native-commercial-testflight/CommerceRuntimeProvider';
import { AiAllowanceCard } from './AiAllowanceCard.native';
import { teachingSummary } from '@/features/learning-collaboration/teaching-summary';
import { useTeachingDashboard } from '@/features/learning-collaboration/client';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useGuide } from '@/features/usage-guide/GuideBindings';
import { unreadFeedback } from '@/features/feedback/feedback-history-client.native';
import { trackProductClick } from '@/platform/product-clicks.native';
import { useFocusEffect } from 'expo-router';
import { Crown, Download, GraduationCap, MessageCircle, Settings, Sparkles } from '@/components/ui/icons';
import { useCallback, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { ServiceIcon } from '@/components/visual/ServiceIcon';
import { ProfileLearningCard } from './ProfileLearningCard.native';

import { useAuth } from '@/features/auth/AuthProvider';
import { useProfile } from '@/features/account/profile-store.native';
import { ProfileIdentityCard } from './ProfileIdentityCard.native';

export function ProfileHomeScreen() {
  const router = useRouter();
  const guide = useGuide();
  const auth = useAuth();
  const profile = useProfile();
  const { dashboard } = useTeachingDashboard();
  const teachingRole = dashboard?.profile?.status === 'approved' && !dashboard.profile.accessSuspended ? dashboard.profile.role : undefined;
  const teaching = teachingRole && dashboard ? teachingSummary(dashboard) : undefined;
  const cloudWeb = Platform.OS === 'web' && isEdgeOneProductionWeb();
  const commerce = useCommerceRuntime();
  const membership = commerce.entitlement?.membership;
  const expiry = membership?.expiresAt && membership.active ? membership.expiresAt.slice(0, 7) + ' 到期' : undefined;
  const offer = membership?.active === false && !membership.expiresAt && commerce.phase === 'ready';
  const [examUnread, setExamUnread] = useState<{accountId:string;value:boolean}>();
  const [feedbackUnread, setFeedbackUnread] = useState<{accountId:string;value:boolean}>();
  const accountId = auth.accountReady ? auth.account?.accountId : undefined;
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const refresh = () => {
        if (!accountId) return;
        void unreadFeedback('exam_report').then(result => { if(active)setExamUnread({accountId,value:result.unread}); }).catch(() => undefined);
        void unreadFeedback().then(result => { if(active)setFeedbackUnread({accountId,value:result.unread}); }).catch(() => undefined);
      };
      refresh();
      const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
      return () => {
        active = false;
        foreground.remove();
      };
    }, [accountId]),
  );
  const accountLabel = auth.restoring
    ? '正在确认账号…'
    : auth.session
      ? `${Platform.OS === 'web' ? cloudWeb ? '听你五个 Web' : 'Web 体验版' : '听你五个账号'} · ${auth.session.user.displayName ?? '已登录'}`
      : '尚未登录';

  function openMembership() {
    trackProductClick('membership_open','profile');
    router.push('/account/membership');
  }
  const unread = Boolean((examUnread?.accountId === accountId && examUnread?.value) || (feedbackUnread?.accountId === accountId && feedbackUnread?.value));
  return (
    <ProfileLayout identity={<>
      <ProfileIdentityCard profile={profile} teachingRole={teachingRole} accountLabel={accountLabel}
        teacherSummary={teachingRole === 'teacher' && teaching ? `${teaching.activeCount} 位在读 · ${teaching.passed} 位已通过` : undefined}
        onOpenTeaching={() => router.push('/teaching?view=home')}
        onOpenProfile={() => { guide?.event('setup-profile'); router.push('/account/profile'); }} />
      {offer && <Pressable accessibilityRole="button" style={({ pressed }) => [styles.offer, pressed && styles.offerPressed]} onPress={openMembership}>
        <ServiceIcon icon={Crown} color="#f6ad2d" size={28} />
        <View style={styles.grow}><AppText numberOfLines={1} variant="button" color="#5c4009">开通听你五个 VIP</AppText><AppText numberOfLines={1} variant="caption" color="#8c6a24">查看会员权益与 AI 使用额度</AppText></View>
        <AppText variant="button" color="#9a6700">查看</AppText>
      </Pressable>}
      <ProfileLearningCard />
    </>}>
      <ServiceRow first label="飞猪 ICAO" icon={GraduationCap} tone="blue" detail={teaching?.detail} unread={teaching?.unread} onPress={() => router.push('/teaching')} />
      <ServiceRow label="会员权益" icon={Crown} tone="gold" detail={expiry ?? (offer ? '去开通' : undefined)} onPress={openMembership} />
      <AiAllowanceCard serviceRow={detail => <ServiceRow label="AI 使用额度" icon={Sparkles} tone="indigo" detail={detail} onPress={() => router.push('/account/ai-quota')} />} />
      {Platform.OS !== 'web' && <ServiceRow label="下载管理" icon={Download} tone="cyan" onPress={() => router.push('/account/downloads')} />}
      {cloudWeb && <ServiceRow label="下载 App" icon={Download} tone="blue" onPress={() => router.push('/download')} />}
      <ServiceRow label="反馈中心" icon={MessageCircle} tone="orange" unread={unread} onPress={() => router.push('/info/feedback?center=1&compose=1&source=exam_report')} />
      <ServiceRow label="设置" icon={Settings} tone="slate" onPress={() => router.push('/account/settings')} />
    </ProfileLayout>
  );
}
const styles = StyleSheet.create({
  offer: { flexDirection:'row',alignItems:'center',gap:12,borderRadius:20,paddingVertical:12,paddingHorizontal:16,backgroundColor:'#fff5df' },
  offerPressed: { opacity: 0.78 },
  grow: { flex:1, minWidth:0 },
});

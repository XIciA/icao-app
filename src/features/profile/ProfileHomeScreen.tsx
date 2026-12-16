import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronRight, Crown, Download, MessageCircle, Settings } from '@/components/ui/icons';
import { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { ProfileAvatar } from '@/features/account/ProfileAvatar';
import { useProfile } from '@/features/account/profile-store';
import { useAuth } from '@/features/auth/AuthProvider';
import { readAnnotationStore } from '@/features/question-bank/annotations/annotation-store';
import { sqliteLearningStore } from '@/features/question-bank/platform/learning-store';
import type { LearningRecord } from '@/features/question-bank/types';
import { readVocabularyState } from '@/features/vocabulary/persistence';
import { ProfileLayout, ServiceRow } from './ProfileLayout';

const shortcuts = [
  { title: '学习记录', unit: '次', route: '/learning-records' },
  { title: '我的标注', unit: '条', route: '/annotations' },
  { title: '单词收藏', unit: '词', route: '/word-favorites' },
] as const;

export function ProfileHomeScreen() {
  const router = useRouter();
  const auth = useAuth();
  const profile = useProfile();
  const cloudWeb = Platform.OS === 'web' && isEdgeOneProductionWeb();
  const [records, setRecords] = useState<LearningRecord[]>([]);
  const [annotationCount, setAnnotationCount] = useState<number>();
  const [favoriteCount, setFavoriteCount] = useState<number>();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void sqliteLearningStore.getRecords().then((items) => {
        if (active) setRecords(items);
      }).catch(() => undefined);
      void readAnnotationStore().then((store) => {
        if (!active) return;
        const count = Object.values(store.entries).filter(
          (entry) => entry.tagIds.length || entry.highlights.length || entry.note.trim(),
        ).length;
        setAnnotationCount(count);
      }).catch(() => undefined);
      void readVocabularyState().then((state) => {
        if (!active) return;
        setFavoriteCount(Object.values(state.words).filter((item) => item.favorite).length);
      }).catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  const isIos = Platform.OS === 'ios';
  const isWeb = Platform.OS === 'web';
  const showFeedback = !isWeb || cloudWeb;
  const sessionRecords = useMemo(() => records.filter((item) => item.recordType !== 'ai_result'), [records]);
  const cards = useMemo(() => sessionRecords.reduce((sum, item) => sum + item.completedCount, 0), [sessionRecords]);
  const displayName = auth.session?.user.displayName ?? '飞行学员';
  const accountLabel = auth.restoring
    ? '正在确认账号…'
    : auth.session
      ? `${isWeb ? (cloudWeb ? '听你五个 Web' : 'Web 体验版') : '听你五个账号'} · ${displayName}`
      : '尚未登录';
  const counts = [sessionRecords.length, annotationCount, favoriteCount];

  return (
    <ProfileLayout
      identity={
        <>
          <Pressable
            accessibilityLabel={`个人资料，${accountLabel}`}
            accessibilityRole="button"
            onPress={() => router.push('/account/profile')}
            style={({ pressed }) => [styles.identityCard, pressed && styles.identityPressed]}
          >
            <ProfileAvatar name={displayName} size={54} uri={profile.avatarUri} />
            <View style={styles.copy}>
              <AppText numberOfLines={1} style={styles.name}>{displayName}</AppText>
              <AppText ellipsizeMode="middle" numberOfLines={1} style={styles.meta}>
                {accountLabel} · 目标 {profile.targetLevel}
              </AppText>
            </View>
            <ChevronRight color="#c7c7cc" size={16} />
          </Pressable>

          <View style={styles.learningCard}>
            <View style={styles.summaryBlock}>
              <AppText style={styles.eyebrow}>学习概览</AppText>
              <View style={styles.kpiRow}>
                <View style={styles.kpiCell}>
                  <AppText style={styles.kpiValue}>{cards}<AppText style={styles.unit}> 题</AppText></AppText>
                  <AppText style={styles.kpiLabel}>累计练习</AppText>
                </View>
                <View style={[styles.kpiCell, styles.divider]}>
                  <AppText style={styles.kpiValue}>{sessionRecords.length}<AppText style={styles.unit}> 次</AppText></AppText>
                  <AppText style={styles.kpiLabel}>学习次数</AppText>
                </View>
              </View>
            </View>
            <View style={styles.shortcuts}>
              {shortcuts.map((item, i) => (
                <Pressable
                  accessibilityLabel={item.title}
                  accessibilityRole="button"
                  key={item.route}
                  onPress={() => router.push(item.route)}
                  style={({ pressed }) => [styles.shortcut, i > 0 && styles.divider, pressed && styles.pressed]}
                >
                  <AppText numberOfLines={1} style={styles.shortcutLabel}>{item.title}</AppText>
                  <AppText style={styles.count}>
                    {counts[i] ?? '–'}<AppText style={styles.unit}> {item.unit}</AppText>
                  </AppText>
                </Pressable>
              ))}
            </View>
          </View>
        </>
      }
    >
      {isIos ? (
        <ServiceRow first icon={Crown} label="会员权益" onPress={() => router.push('/account/membership')} tone="gold" />
      ) : null}
      {isWeb ? (
        <ServiceRow first={!isIos} icon={Download} label="下载 App" onPress={() => router.push('/download')} tone="blue" />
      ) : null}
      {showFeedback ? (
        <ServiceRow
          first={!isIos && !isWeb}
          icon={MessageCircle}
          label="反馈中心"
          onPress={() =>
            router.push({
              pathname: '/info/[slug]',
              params: { slug: 'feedback', source: 'profile', sourceRoute: '/profile' },
            })
          }
          tone="orange"
        />
      ) : null}
      <ServiceRow
        first={!isIos && !isWeb && !showFeedback}
        icon={Settings}
        label="设置"
        onPress={() => router.push('/account/settings')}
        tone="slate"
      />
    </ProfileLayout>
  );
}

const styles = StyleSheet.create({
  identityCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 20, backgroundColor: '#f5f5f7', paddingVertical: 15, paddingLeft: 18, paddingRight: 16 },
  identityPressed: { backgroundColor: '#ececef' },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  name: { fontSize: 20, fontWeight: '600', letterSpacing: -0.44, lineHeight: 25 },
  meta: { fontSize: 13, lineHeight: 17, color: '#6e6e73', fontVariant: ['tabular-nums'] },
  learningCard: { backgroundColor: '#f5f5f7', borderRadius: 20, overflow: 'hidden', paddingHorizontal: 18 },
  summaryBlock: { paddingTop: 15, paddingBottom: 12, gap: 10 },
  eyebrow: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: '#6e6e73', letterSpacing: -0.1 },
  kpiRow: { flexDirection: 'row' },
  kpiCell: { flex: 1, minWidth: 0, gap: 2 },
  kpiValue: { fontSize: 24, lineHeight: 28, fontWeight: '700', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  kpiLabel: { fontSize: 12, lineHeight: 16, color: '#8e8e93' },
  shortcuts: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(60,60,67,0.12)', flexDirection: 'row', paddingTop: 13, paddingBottom: 15 },
  shortcut: { flex: 1, minWidth: 0, minHeight: 44, gap: 4, paddingVertical: 2, paddingRight: 6 },
  divider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: 'rgba(60,60,67,0.12)', paddingLeft: 12 },
  shortcutLabel: { fontSize: 13, lineHeight: 18, color: '#6e6e73', fontWeight: '500' },
  count: { fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 12, lineHeight: 15, color: '#6e6e73', fontWeight: '500' },
  pressed: { opacity: 0.6 },
});

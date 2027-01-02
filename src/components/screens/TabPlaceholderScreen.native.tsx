import { isWideLayout } from '@/components/platform/adaptive-layout';
import { WebsiteFiling } from '../ui/WebsiteFiling';
import { StudyBankIconBadge } from '@/features/profile/StudyBankIcon';
import { InitialStudySetup } from '@/features/profile/InitialStudySetup.native';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { accountEntryLabel, publicAccountStatus } from '@/features/auth/public-account-status';
import { trackProductClick } from '@/platform/product-clicks.native';
import { ProfileAvatar } from '@/features/account/ProfileAvatar';
import { examGoal } from '@/features/account/profile-model';
import { useProfile } from '@/features/account/profile-store.native';
import { ChevronDown, ChevronRight, type LucideIcon } from '@/components/ui/icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';

import { usePublicStudyCatalog, useStudyCatalog } from '@/features/question-bank/hooks/useStudyCatalog.native';

import { colors, spacing } from '@/theme';

import { AppText, Screen } from '../ui';
import { bankColumnWidth } from '@/features/question-bank/lib/bank-rail-layout';
import { BankRail } from '@/features/question-bank/components/BankRail';
import { StudyPreferencesSheet } from '@/features/profile/StudyPreferencesSheet.native';
import { bankAbilities } from '@/features/question-bank/lib/catalog-browser';
import { useSentenceBrowseMode } from '@/features/question-bank/lib/use-sentence-browse-mode';
import { STUDY_SCOPE_OPTIONS } from '@/features/question-bank/lib/study-scope-options';
import type { QuestionBankDataset } from '@/features/question-bank/types';
import { normalizeStudyScope } from '@icao/contracts';

export type FoundationEntry = {
  slug: string;
  title: string;
  description: string;
  meta: string;
  icon: LucideIcon;
  enabled?: boolean;
};

type Props = {
  title: string;
  subtitle: string;
  eyebrow?: string;
  headerLeading?: ReactNode;
  headerTrailing?: ReactNode;
  entries: FoundationEntry[];
  onEntryPress: (entry: FoundationEntry) => void;
};

// The existing route uses this component only for the question-bank home.
export function TabPlaceholderScreen(props: Props) {
  const auth = useAuth();
  return auth.canAccessApp ? <AuthenticatedQuestionBankHome {...props} /> : <GuestQuestionBankHome {...props} />;
}

function GuestQuestionBankHome(props: Props) {
  const login = useLoginEntry();
  const status = publicAccountStatus(useAuth());
  const catalog = usePublicStudyCatalog(status === 'guest');
  const entries = props.entries.map(entry => ({
    ...entry, meta: catalog.find(bank => bank.id === entry.slug)?.summary ?? entry.meta,
  }));
  const router = useRouter();
  const headerLeading = <Pressable accessibilityRole="button" accessibilityLabel={accountEntryLabel(status)} hitSlop={6}
    disabled={status === 'restoring'} style={styles.accountEntry}
    onPress={() => login('/account/profile')}><ProfileAvatar size={36} uri={null} />
    {status !== 'guest' ? <AppText variant="caption" style={styles.accountEntryText}>{accountEntryLabel(status)}</AppText> : null}
  </Pressable>;
  return <QuestionBankHome {...props} headerLeading={headerLeading} entries={entries} title="题库" subtitle="最全题库" catalog={catalog} guest
    onEntryPress={(entry) => router.push({ pathname: '/question-bank/[bankId]', params: { bankId: entry.slug } })} />;
}

function AuthenticatedQuestionBankHome(props: Props) {
  const { entries } = props;
  const profile = useProfile();
  const accountId = useAuth().account?.accountId;
  const [preferences, setPreferences] = useState(false);
  const router = useRouter();
  const headerLeading = <Pressable accessibilityRole="button" accessibilityLabel="打开个人资料" hitSlop={6} onPress={() => router.push('/account/profile')} style={({ pressed }) => pressed ? { opacity: 0.7 } : undefined}><ProfileAvatar size={36} uri={profile.avatarUri} /></Pressable>;
  const goal = examGoal(profile.target);
  const catalog = useStudyCatalog();
  const visibleEntries = goal.banks.flatMap((id) => entries.filter((entry) => entry.slug === id).map((entry) => ({ ...entry, meta: catalog.find((bank) => bank.id === id)?.summary ?? '此范围暂无内容' })));
  return <><QuestionBankHome {...props} headerLeading={headerLeading} entries={visibleEntries}
    title={goal.label} catalog={catalog} onPreferences={() => setPreferences(true)}
    subtitle={STUDY_SCOPE_OPTIONS.find(option => option.value === normalizeStudyScope(profile.studyScope))!.title}
    onEntryPress={(entry) => router.push({ pathname: '/question-bank/[bankId]', params: { bankId: entry.slug } })} />
    <StudyPreferencesSheet visible={preferences} accountId={accountId} profile={profile} onClose={() => setPreferences(false)} />
    <InitialStudySetup />
  </>;
}

export function QuestionBankHome({ title, subtitle, headerLeading, entries, onEntryPress, shared = false, catalog, onPreferences }: Props & {
  guest?: boolean; shared?: boolean; catalog?: QuestionBankDataset[]; onPreferences?: () => void;
}) {
  const { width } = useLayoutDimensions();
  const [sceneMode] = useSentenceBrowseMode();
  const wide = isWideLayout(width);
  return <Screen bottomInset scroll contentStyle={styles.content}>
    <View style={[styles.inner, wide && { maxWidth: bankColumnWidth(width), paddingTop: 14 }]}>
      <View style={styles.header}>
        {shared && headerLeading}
        <Pressable disabled={!onPreferences} accessibilityRole={onPreferences ? 'button' : 'header'}
          accessibilityLabel={onPreferences ? '备考设置：' + title + ' · ' + subtitle : title}
          onPress={onPreferences} style={({ pressed }) => [styles.heading, pressed && styles.pressed]}>
          <View style={styles.titleRow}>
            <AppText style={styles.title}>{title}</AppText>
            {onPreferences ? <View style={styles.chevron}><ChevronDown size={18} color="#3a3a3c" /></View> : null}
          </View>
          <AppText style={styles.scope}>{subtitle}</AppText>
        </Pressable>
        {!shared && headerLeading}
      </View>
      {entries.map((entry, index) => {
        const bank = catalog?.find(item => item.id === entry.slug);
        return <View key={entry.slug} style={index ? { marginTop: wide ? 24 : 20 } : undefined}>
          <Pressable accessibilityRole="button" accessibilityLabel={entry.title + '，打开'}
            accessibilityHint={entry.meta} disabled={entry.enabled === false}
            onPress={() => { trackProductClick('bank_open', entry.slug); onEntryPress(entry); }}
            style={({ pressed }) => [styles.section, shared && styles.shared, pressed && styles.pressed]}>
            {shared && <StudyBankIconBadge icon={entry.icon} />}
            <View style={styles.sectionCopy}>
              <View style={styles.sectionRow}>
                <AppText style={styles.sectionTitle}>{entry.title}</AppText>
                <ChevronRight color="#8e8e93" size={18} strokeWidth={2.5} />
              </View>
              <AppText style={styles.description}>{bank ? bankAbilities[bank.id] : entry.meta}</AppText>
            </View>
          </Pressable>
          {bank && entry.enabled !== false ? <BankRail key={bank.id === 'sentences900' ? String(sceneMode) : bank.id} bank={bank} sceneMode={sceneMode} /> : null}
        </View>;
      })}
      <WebsiteFiling />
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  accountEntry: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  accountEntryText: { flexShrink: 1 },
  content: { paddingHorizontal: 0, paddingTop: 6, paddingBottom: 172 },
  inner: { width: '100%', alignSelf: 'center', paddingTop: 4 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 16, paddingHorizontal: 18 },
  heading: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 30, lineHeight: 35, letterSpacing: -0.78, fontWeight: '700', flexShrink: 1 },
  chevron: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', marginTop: 2, borderRadius: 12, backgroundColor: '#f2f2f7' },
  scope: { fontSize: 13, lineHeight: 17, fontWeight: '500', color: '#6e6e73' },
  section: { marginHorizontal: 18, marginBottom: 12 },
  shared: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: colors.secondary, borderRadius: 18, padding: 14, marginBottom: 0 },
  sectionCopy: { flexShrink: 1, gap: 3 },
  sectionRow: { flexDirection: 'row', gap: 2, alignItems: 'center' },
  sectionTitle: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.46 },
  description: { color: '#6e6e73', fontSize: 12.5, lineHeight: 17, letterSpacing: -0.06 },
  pressed: { opacity: 0.72 },
});

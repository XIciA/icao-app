import { useLocalSearchParams } from 'expo-router';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { studyMaterial, studySurface } from '@/features/question-bank/components/study-material';
import { GuideAnchor, useGuide, useGuideConfirmation, useGuideAvailability } from '@/features/usage-guide/GuideBindings';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';
import { AudioLines, BookOpen, Check, Headphones, History, MessageCircle, RadioTower, type LucideIcon } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { TopBar } from '@/components/navigation/TopBar';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppText, Button, Screen } from '@/components/ui';
import { buildMockExamSession, toQuestionBankStudyPackage } from '@/features/mock-exam/build-session.native';
import { discardLegacyMockExamDraft } from '@/features/mock-exam/legacy-draft-cleanup';
import { useReportSetup } from '@/features/mock-exam/use-report-setup';
import { startQuotedMockExam } from '@/features/mock-exam/ai-report';
import { LearningReviewConsent } from '@/features/ai/LearningReviewConsent';
import { MOCK_EXAM_MODULES } from '@/features/mock-exam/rules.native';
import type { MockExamModuleId, MockExamType } from '@/features/mock-exam/types.native';
import { QuestionBankStudyScreen } from '@/features/question-bank/components/QuestionBankStudyScreen';
import type { QuestionBankStudyPackage } from '@/features/question-bank/types';
import { useProfile } from '@/features/account/profile-store.native';
import { colors } from '@/theme';

const examTypes: { id: MockExamType; title: string }[] = [
  { id: 'icao4-first', title: '4级初考' }, { id: 'icao4-recert', title: '4级复考' },
  { id: 'icao5-first', title: '5级初考' }, { id: 'icao5-recert', title: '5级复考' },
];
const modules: Record<MockExamModuleId, { title: string; icon: LucideIcon; color: string }> = {
  listening: { title: '听力', icon: Headphones, color: '#007AFF' },
  sentences900: { title: '900 句', icon: BookOpen, color: '#0E7C8C' },
  radiotelephony: { title: '陆空通话', icon: RadioTower, color: '#5856D6' },
  storytelling: { title: '故事复诵', icon: AudioLines, color: '#9F6308' },
  opi: { title: 'OPI', icon: MessageCircle, color: '#1D7A36' },
};

function initialSelection(type: MockExamType, bankId?: string) {
  const allowed = MOCK_EXAM_MODULES[type];
  const preset = allowed.find(id => id === bankId);
  return new Set(preset ? [preset] : allowed);
}

function MockExamErrorAction({ action }: { action: 'login' | 'membership' }) {
  const login = useLoginEntry();
  return (
    <Button
      variant="outline"
      onPress={() => login(action === 'membership' ? '/account/membership?next=%2Fcontent%2Fmock-exam' : '/content/mock-exam')}
    >
      {action === 'membership' ? '查看会员' : '重新登录'}
    </Button>
  );
}

export function MockExamScreen() {
  return <NativeScreenBoundary title="模拟练习" fallbackHref="/(tabs)/discover"><MockExamContent /></NativeScreenBoundary>;
}

function MockExamContent() {
  const guide = useGuide();
  const featureTitle = '模拟练习';
  const router = useAppRouter();
  const { bankId: bankParam } = useLocalSearchParams<{ bankId?: string | string[] }>();
  const bankId = Array.isArray(bankParam) ? bankParam[0] : bankParam;
  const profile = useProfile();
  const touchedType = useRef(false);
  const generation = useRef(0);
  const starting = useRef(false);
  const [examType, setExamType] = useState<MockExamType>(profile.target);
  const [selected, setSelected] = useState(() => initialSelection(profile.target, bankId));
  const [studyPackage, setStudyPackage] = useState<QuestionBankStudyPackage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [errorCause, setErrorCause] = useState<unknown>();
  useEffect(() => { void discardLegacyMockExamDraft(); return () => { generation.current += 1; }; }, []);
  useEffect(() => {
    if (touchedType.current) return;
    setExamType(profile.target);
    setSelected(initialSelection(profile.target, bankId));
  }, [bankId, profile.target]);
  const allowed = MOCK_EXAM_MODULES[examType];
  const selectedIds = allowed.filter((id) => selected.has(id));
  const report = useReportSetup({ examType, modules: selectedIds });
  useGuideConfirmation('mock-scope', selectedIds.length > 0);
  useGuideAvailability('mock-exam', error);
  const toggleModule = (id: MockExamModuleId) => {
    if (busy) return;
    touchedType.current = true;
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setError(undefined);
    setErrorCause(undefined);
  };
  const chooseType = (next: MockExamType) => { if (busy) return; touchedType.current = true; setExamType(next); setSelected(new Set(MOCK_EXAM_MODULES[next])); setError(undefined); setErrorCause(undefined); };
  const start = async () => {
    if (!selectedIds.length || starting.current || report.blocked) return;
    starting.current = true;
    touchedType.current = true;
    const request = ++generation.current;
    setBusy(true); setError(undefined); setErrorCause(undefined);
    try {
      const config = { examType, modules: selectedIds };
      const next = report.paper && report.quote
        ? startQuotedMockExam(report.paper, config, report.quote, new Date())
        : await buildMockExamSession(config);
      if (generation.current === request) {
        setStudyPackage({ ...toQuestionBankStudyPackage(next), mockReportQuote: report.quote });
        report.switchReport(false);
        guide?.event('mock-start');
      }
    }
    catch (cause) { if (generation.current === request) { setErrorCause(cause); setError(mockExamFailureMessage(cause)); } }
    finally { if (generation.current === request) { starting.current = false; setBusy(false); } }
  };
  if (studyPackage) return <QuestionBankStudyScreen onReturn={() => setStudyPackage(undefined)} returnLabel={`返回${featureTitle}`} sourceRoute="/content/mock-exam" studyPackage={studyPackage} />;
  const errorCategory = errorCause !== undefined ? classifyRequestError(errorCause).category : undefined;
  const errorAction = errorCategory === 'auth-expired' ? 'login' : errorCategory === 'membership-required' ? 'membership' : undefined;
  return <Screen scroll header={<TopBar title={featureTitle} right={
    <Pressable accessibilityRole="button" accessibilityLabel="模拟历史" disabled={busy} hitSlop={5}
      style={styles.history} onPress={() => router.push('/learning-records?filter=mock_exam')}>
      <GlassSurface />
      <History color={colors.foreground} size={19} strokeWidth={1.8} />
    </Pressable>
  } />}>
    <View style={styles.setup}>
      <View style={styles.section}>
        <AppText style={styles.label}>选择考试类型</AppText>
        <View style={styles.types} accessibilityRole="radiogroup" accessibilityLabel="考试类型">
          <GuideAnchor id="mock-type" />
          {examTypes.map(({ id, title }) => <Pressable key={id} disabled={busy} onPress={() => chooseType(id)}
            accessibilityRole="radio" accessibilityState={{ checked: examType === id, disabled: busy }}
            style={[styles.type, examType === id && styles.active]}>
            <AppText style={[styles.typeLabel, examType === id && styles.selectedLabel]}>{title}</AppText>
          </Pressable>)}
        </View>
      </View>
      <View style={styles.section}>
        <View style={styles.row}>
          <AppText style={styles.label}>包含考试板块</AppText>
          <AppText style={styles.meta}>{selectedIds.length} / {allowed.length}</AppText>
        </View>
        <View style={styles.list}>
          <GuideAnchor id="mock-scope" />
          {allowed.map((id, index) => {
            const entry = modules[id];
            const checked = selected.has(id);
            return <Pressable key={id} disabled={busy} onPress={() => toggleModule(id)}
              accessibilityRole="checkbox" accessibilityLabel={entry.title} accessibilityState={{ checked, disabled: busy }}
              style={({ pressed }) => [styles.module, pressed && styles.pressed]}>
              {index > 0 && <View style={styles.separator} />}
              <RecordIcon icon={entry.icon} color={entry.color} />
              <AppText style={styles.title}>{entry.title}</AppText>
              <View style={[styles.checkBox, checked && styles.checkBoxActive]}>
                {checked && <Check color={colors.primaryForeground} size={13} strokeWidth={2.6} />}
              </View>
            </Pressable>;
          })}
        </View>
      </View>
      {report.allowed.length > 0 ? <View style={styles.section}>
        <View style={styles.list}>
          <View style={styles.module}>
            <AppText style={styles.title}>交卷后生成 AI 评分报告</AppText>
            <Switch accessibilityLabel="交卷后生成 AI 评分报告" disabled={busy} value={report.active} onValueChange={report.switchReport} />
          </View>
          {report.active && report.allowed.map((id) => {
            const checked = report.selected.includes(id);
            const row = report.all?.modules.find((entry) => entry.moduleId === id);
            return <Pressable key={id} accessibilityRole="checkbox" accessibilityState={{ checked }}
              accessibilityLabel={modules[id].title + '评分'} disabled={busy} onPress={() => report.toggle(id)}
              style={({ pressed }) => [styles.module, pressed && styles.pressed]}>
              <View style={styles.separator} />
              <View style={[styles.checkBox, checked && styles.checkBoxActive]}>
                {checked && <Check color={colors.primaryForeground} size={13} strokeWidth={2.6} />}
              </View>
              <AppText style={styles.title}>{modules[id].title}</AppText>
              {row && <AppText style={styles.meta}>{row.count} 题 × {row.unitPoints} 点　{checked ? row.points : 0} 点</AppText>}
            </Pressable>;
          })}
        </View>
        {report.active && (report.error ? <>
          <AppText color={colors.destructive} variant="caption">{report.error}</AppText>
          <Button variant="outline" size="sm" onPress={report.retry}>重新计算</Button>
        </> : report.quote ? <>
          <AppText style={styles.label}>预计最多 {report.quote.points} 点 · 可用 {report.quote.available} 点</AppText>
          <AppText style={styles.label}>{report.quote.affordable ? '只评有录音的题，按实际成功题数扣点。' : '点数不足，可减少评分板块或关闭报告。'}</AppText>
        </> : <AppText style={styles.label}>正在准备试卷和计算点数…</AppText>)}
        {report.consent && <LearningReviewConsent visible onChoice={(accepted) => void report.chooseConsent(accepted)} />}
      </View> : selectedIds.length ? <AppText style={styles.label}>听力自动计分，不消耗 AI 点数。</AppText> : null}
      {error && <View style={styles.section}>
        <AppText color={colors.destructive} variant="caption" accessibilityRole="alert">{error}</AppText>
        {errorAction && <MockExamErrorAction action={errorAction} />}
      </View>}
      <Button guideId="mock-start" disabled={!selectedIds.length || busy || report.blocked} onPress={() => void start()} size="lg" style={styles.start}>
        {busy ? '正在生成试卷…' : selectedIds.length ? '开始模拟' : '请至少选择 1 个板块'}
      </Button>
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  history: { ...glassShell, ...studyMaterial.pill, width: 40, height: 40, paddingHorizontal: 0 },
  setup: { width: '100%', maxWidth: 680, alignSelf: 'center', gap: 22, paddingTop: 4, paddingBottom: 32 },
  section: { gap: 8 },
  row: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  label: { fontWeight: '500', fontSize: 13, lineHeight: 18, letterSpacing: 0.065, color: colors.mutedForeground, paddingHorizontal: 4 },
  meta: { fontSize: 12.5, lineHeight: 17, color: '#8E8E93', fontVariant: ['tabular-nums'], paddingRight: 4 },
  types: { flexDirection: 'row', backgroundColor: 'rgba(118,118,128,0.12)', padding: 3, borderRadius: 12 },
  type: { alignItems: 'center', borderRadius: 9, flex: 1, justifyContent: 'center', paddingVertical: 7, paddingHorizontal: 4 },
  typeLabel: { textAlign: 'center', color: '#3A3A3C', fontSize: 12.5, fontWeight: '500', lineHeight: 17 },
  selectedLabel: { color: colors.foreground, fontWeight: '600' },
  active: { backgroundColor: colors.card, boxShadow: '0px 1px 4px rgba(0,0,0,0.08)' },
  list: { backgroundColor: studySurface, borderRadius: 20, overflow: 'hidden' },
  module: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 54, paddingVertical: 12, paddingLeft: 16, paddingRight: 14 },
  separator: { position: 'absolute', left: 58, right: 0, top: 0, height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  pressed: { backgroundColor: 'rgba(60,60,67,0.06)' },
  title: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  checkBox: { alignItems: 'center', backgroundColor: colors.card, borderColor: 'rgba(60,60,67,0.24)', borderRadius: 11, borderWidth: 1.5, height: 22, justifyContent: 'center', width: 22 },
  checkBoxActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  start: { marginTop: 4, minHeight: 50, borderRadius: 999 },
});

export function mockExamFailureMessage(error: unknown) {
  if (error instanceof Error && /^(题库数量不足：|OPI 暂无包含|请至少选择一个考试板块)/u.test(error.message)) {
    return `${error.message} 可调整板块后重新生成。`;
  }
  const classified = classifyRequestError(error);
  switch (classified.category) {
    case 'auth-expired':
      return '登录状态已失效，请重新登录后再生成试卷。尚未开始考试。';
    case 'membership-required':
      return '所选板块包含会员内容，请在个人中心查看会员权益后重试。';
    case 'permission-denied':
      return '当前账号暂无法访问所选考试内容，请确认账号权限后重试。尚未开始考试。';
    case 'rate-limited':
      return classified.retryAfterSeconds
        ? `请求过于频繁，请约 ${classified.retryAfterSeconds} 秒后手动重试。尚未开始考试。`
        : '请求过于频繁，请稍后手动重试。尚未开始考试。';
    case 'network':
      return '题库请求未完成，请检查网络后重试。尚未开始考试。';
    case 'service':
      return '服务暂时繁忙，请稍后手动重试。尚未开始考试。';
    case 'not-found':
      return '部分题库内容已更新或暂不可用，请调整板块或稍后重试。尚未开始考试。';
    case 'offline-content':
      return `${formatInlineRequestError(error)} 尚未开始考试。`;
    default:
      return '所选题库内容暂未加载完整，请重新生成；若持续失败，可通过帮助与反馈联系我们。尚未开始考试。';
  }
}

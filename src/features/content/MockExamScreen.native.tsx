import { studyBankIcons } from '@/features/profile/StudyBankIcon';
import { GuideAnchor, useGuide, useGuideConfirmation, useGuideAvailability } from '@/features/usage-guide/GuideBindings';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError } from '@/platform/request-error';
import { Check, Sparkles } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { TopBar } from '@/components/navigation/TopBar';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { buildMockExamSession, toQuestionBankStudyPackage } from '@/features/mock-exam/build-session.native';
import { discardLegacyMockExamDraft } from '@/features/mock-exam/legacy-draft-cleanup';
import { MOCK_EXAM_MODULES, MOCK_EXAM_TYPE_LABELS } from '@/features/mock-exam/rules.native';
import type { MockExamModuleId, MockExamType } from '@/features/mock-exam/types.native';
import { QuestionBankStudyScreen } from '@/features/question-bank/components/QuestionBankStudyScreen';
import type { QuestionBankStudyPackage } from '@/features/question-bank/types';
import { useProfile } from '@/features/account/profile-store.native';
import { colors, radii, spacing } from '@/theme';

const modules: { id: MockExamModuleId; title: string; icon: typeof studyBankIcons.listening }[] = [
  { id: 'listening', title: '听力', icon: studyBankIcons.listening }, { id: 'sentences900', title: '900 句', icon: studyBankIcons.sentences900 }, { id: 'radiotelephony', title: '陆空通话', icon: studyBankIcons.radiotelephony }, { id: 'storytelling', title: '故事复诵', icon: studyBankIcons.storytelling }, { id: 'opi', title: 'OPI', icon: studyBankIcons.opi },
];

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
  return <NativeScreenBoundary title="模拟考试" fallbackHref="/(tabs)/discover"><MockExamContent /></NativeScreenBoundary>;
}

function MockExamContent() {
  const guide = useGuide();
  const featureTitle = '模拟考试';
  const profile = useProfile();
  const touchedType = useRef(false);
  const generation = useRef(0);
  const starting = useRef(false);
  const [examType, setExamType] = useState<MockExamType>('icao4-first');
  const [selected, setSelected] = useState<Set<MockExamModuleId>>(() => new Set(MOCK_EXAM_MODULES['icao4-first']));
  const [studyPackage, setStudyPackage] = useState<QuestionBankStudyPackage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [errorCause, setErrorCause] = useState<unknown>();
  useEffect(() => { void discardLegacyMockExamDraft(); return () => { generation.current += 1; }; }, []);
  useEffect(() => { if (!touchedType.current) { setExamType(profile.target); setSelected(new Set(MOCK_EXAM_MODULES[profile.target])); } }, [profile.target]);
  const allowed = MOCK_EXAM_MODULES[examType];
  const selectedIds = allowed.filter((id) => selected.has(id));
  useGuideConfirmation('mock-scope', selectedIds.length > 0);
  useGuideAvailability('mock-exam', error);
  const complete = selectedIds.length === allowed.length;
  const chooseType = (next: MockExamType) => { if (busy) return; touchedType.current = true; setExamType(next); setSelected(new Set(MOCK_EXAM_MODULES[next])); setError(undefined); setErrorCause(undefined); };
  const start = async () => {
    if (!selectedIds.length || starting.current) return;
    starting.current = true;
    touchedType.current = true;
    const request = ++generation.current;
    setBusy(true); setError(undefined); setErrorCause(undefined);
    try { const next = await buildMockExamSession({ examType, modules: selectedIds }); if (generation.current === request) { setStudyPackage(toQuestionBankStudyPackage(next)); guide?.event('mock-start'); } }
    catch (cause) { if (generation.current === request) { setErrorCause(cause); setError(mockExamFailureMessage(cause)); } }
    finally { if (generation.current === request) { starting.current = false; setBusy(false); } }
  };
  if (studyPackage) return <QuestionBankStudyScreen onReturn={() => setStudyPackage(undefined)} returnLabel={`返回${featureTitle}`} sourceRoute="/content/mock-exam" studyPackage={studyPackage} />;
  const errorCategory = errorCause !== undefined ? classifyRequestError(errorCause).category : undefined;
  const errorAction = errorCategory === 'auth-expired' ? 'login' : errorCategory === 'membership-required' ? 'membership' : undefined;
  return <Screen scroll contentStyle={styles.screen} header={<TopBar title={featureTitle} />}><View style={styles.setup}>
    <Section title="考试类型"><View style={styles.types}><GuideAnchor id="mock-type" />{(Object.keys(MOCK_EXAM_MODULES) as MockExamType[]).map((id) => <Pressable disabled={busy} key={id} onPress={() => chooseType(id)} style={[styles.type, examType === id && styles.active]}><AppText style={styles.center} variant="sectionTitle">{MOCK_EXAM_TYPE_LABELS[id].replace(' 初考', '').replace(' 复考', '')}</AppText><View style={styles.typeCaption}><AppText color={examType === id ? colors.primary : colors.mutedForeground} variant="caption">{id.endsWith('recert') ? '复考' : '初考'}</AppText>{examType === id ? <View style={styles.typeCheck}><Check color={colors.primaryForeground} size={10} /></View> : null}</View></Pressable>)}</View></Section>
    <Section right={`已选 ${selectedIds.length}/${allowed.length}`} title="考试板块"><View style={styles.moduleGrid}><GuideAnchor id="mock-scope" />{modules.filter((entry) => allowed.includes(entry.id)).map((entry) => { const Icon = entry.icon; const checked = selected.has(entry.id); return <Pressable disabled={busy} key={entry.id} onPress={() => { touchedType.current = true;  setSelected((current) => { const next = new Set(current); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); return next; }); }} style={[styles.module, checked && styles.active]}><View style={styles.moduleIcon}><Icon color={checked ? colors.primary : colors.mutedForeground} size={18} /></View><AppText style={styles.copy} variant="button">{entry.title}</AppText><View style={[styles.checkBox, checked && styles.checkBoxActive]}>{checked ? <Check color={colors.primaryForeground} size={11} /> : null}</View></Pressable>; })}</View><AppText variant="micro">{complete ? '已选择全部规则板块，将生成一套完整练习卷。' : '当前为自选练习，学习记录会保留所选板块。'}</AppText></Section>
    <Card style={styles.notice}><AppText variant="button">本次说明</AppText><AppText variant="caption">题目音频自动播放，不能重播或返回上一题。未作答可以继续，口语可重录。听力提交后显示本次分数和练习等级。</AppText></Card>
    {error ? <AppText color={colors.destructive} variant="caption">{error}</AppText> : null}
    {error && errorAction ? <MockExamErrorAction action={errorAction} /> : null}
    <Button guideId="mock-start" disabled={!selectedIds.length || busy} leading={<Sparkles color={colors.primaryForeground} size={18} />} onPress={() => void start()} size="lg">{busy ? '正在生成试卷…' : selectedIds.length ? `开始${complete ? '完整' : '自选'}练习` : '请至少选择一个板块'}</Button>
  </View></Screen>;
}

function Section({ title, right, children }: { title: string; right?: string; children: React.ReactNode }) { return <View style={styles.section}><View style={styles.row}><AppText variant="sectionTitle">{title}</AppText>{right ? <AppText variant="micro">{right}</AppText> : null}</View>{children}</View>; }
const styles = StyleSheet.create({ screen: { paddingHorizontal: 0 }, setup: { gap: spacing[5], padding: spacing[5], paddingBottom: spacing[6] }, section: { gap: spacing[2] }, row: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, types: { flexDirection: 'row', gap: spacing[2] }, type: { alignItems: 'center', backgroundColor: colors.card, borderColor: colors.border, borderRadius: radii.xl, borderWidth: 1, flex: 1, gap: 1, justifyContent: 'center', minHeight: 68 }, typeCaption: { alignItems: 'center', flexDirection: 'row', gap: spacing[1] }, typeCheck: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.full, height: 18, justifyContent: 'center', width: 18 }, active: { backgroundColor: colors.primary06, borderColor: colors.primary }, center: { textAlign: 'center' }, moduleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }, module: { alignItems: 'center', borderColor: colors.border, borderRadius: radii.xl, borderWidth: 1, flexDirection: 'row', gap: spacing[2], minHeight: 58, padding: spacing[2], width: '48%' }, moduleIcon: { alignItems: 'center', backgroundColor: colors.primary08, borderRadius: radii.lg, height: 36, justifyContent: 'center', width: 36 }, copy: { flex: 1 }, checkBox: { alignItems: 'center', borderColor: colors.border, borderRadius: 6, borderWidth: 1, height: 20, justifyContent: 'center', width: 20 }, checkBoxActive: { backgroundColor: colors.primary, borderColor: colors.primary }, notice: { gap: spacing[2] }, });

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

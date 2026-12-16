import { feedbackKind, feedbackTitle, examFeedbackOptions } from '@/features/feedback/feedback-config';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { UserGuideScreen } from '@/features/usage-guide/UserGuideScreen';
import { FeedbackDateField } from '@/features/feedback/FeedbackDateField';
import { FeedbackHistory } from '@/features/feedback/FeedbackHistory.native';
import { requestPhotoSelectionPermission } from '@/platform/photo-permission.native';
import { AboutPage } from './AboutPage.native';
import type { VersionedFeedbackQuestionContext } from '@icao/contracts/feedback-ops';
import type {
  FeedbackCategory,
  FeedbackDiagnosticFeature,
  FeedbackSource,
} from '@icao/contracts';
import { useNavigation, usePreventRemove } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import {
  CheckCircle2,
  ImagePlus,
  ShieldCheck,
  X,
} from '@/components/ui/icons';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, View } from 'react-native';

import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen, TextField } from '@/components/ui';
import {
  createClientSubmissionId,
  submitFeedback,
} from '@/features/feedback/feedback-client.native';
import { colors, radii, spacing } from '@/theme';

import { builtinAppContent, loadAppContent } from '@/features/app-content/repository.native';
import { LegalDocumentBody } from '@/features/app-content/LegalDocumentBody.native';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';

const SentenceTutorialScreen = lazy(() => import('@/features/usage-guide/SentenceTutorialScreen').then(module => ({ default: module.SentenceTutorialScreen })));

type InfoSlug = 'about' | 'help' | 'guide' | 'tutorial' | 'feedback' | 'agreement' | 'privacy' | 'services';
const pages: InfoSlug[] = ['about', 'help', 'guide', 'tutorial', 'feedback', 'agreement', 'privacy', 'services'];
const MAX_IMAGE_COUNT = 3;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CATEGORY_OPTIONS: { label: string; value: FeedbackCategory }[] = [
  { label: '功能建议', value: 'feature_suggestion' },
  { label: '内容纠错', value: 'content_correction' },
  { label: '其他', value: 'other' },
];

export function InfoScreen() {
  const params = useLocalSearchParams<FeedbackParams & { slug: InfoSlug }>();
  const { slug } = params;
  const page: InfoSlug = pages.includes(slug) ? slug : 'help';
  const resetKey = JSON.stringify([slug, params.source, params.sourceRoute, params.bankId, params.categoryId, params.topicId, params.cardId, params.bankVersion, params.bankChecksum, params.correlationId, params.feature]);
  return <NativeScreenBoundary title={page === 'about' ? '关于听你五个' : page === 'feedback' ? '意见反馈' : page === 'tutorial' ? '新手教程' : page === 'help' || page === 'guide' ? '使用指南' : '政策与条款'} fallbackHref={page === 'about' ? '/account/settings' : '/(tabs)/profile'} resetKey={resetKey}><InfoContent /></NativeScreenBoundary>;
}

function InfoContent() {
  const { slug, compose, source, feature } = useLocalSearchParams<{ slug: InfoSlug; compose?: string; source?: string; feature?: string }>();
  const page: InfoSlug = pages.includes(slug) ? slug : 'help';
  if (page === 'about') return <AboutPage />;
  if (page === 'help' || page === 'guide') return <UserGuideScreen />;
  if (page === 'tutorial') return <Suspense fallback={<GlobalLoadingScreen />}><SentenceTutorialScreen /></Suspense>;
  if (page === 'feedback') return compose === '1' || source === 'study' || feature ? <FeedbackPage /> : <FeedbackHistory />;
  return <LegalPage page={page} />;
}

function Page({
  title,
  children,
  scroll = true,
}: {
  title: string;
  children: React.ReactNode;
  scroll?: boolean;
}) {
  return <Screen canvas="#f2f2f7" scroll={scroll} keyboard contentStyle={styles.screen} header={<TopBar title={title} />}>{children}</Screen>;
}

type FeedbackParams = {
  center?: string;
  source?: FeedbackSource;
  sourceRoute?: string;
  feature?: FeedbackDiagnosticFeature;
  correlationId?: string;
  bankId?: string;
  categoryId?: string;
  topicId?: string;
  cardId?: string;
  bankVersion?: string;
  bankChecksum?: string;
};

function FeedbackPage() {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<FeedbackParams>();
  const center = params.center === '1' && params.source !== 'study' && !params.feature;
  const [tab, setTab] = useState(params.source === 'exam_report' ? 0 : 1);
  const kind = center ? tab === 0 ? 'exam_report' : 'opinion' : feedbackKind(params.source);
  const source: FeedbackSource = kind !== 'opinion' ? kind : params.source === 'study' ? 'study' : 'profile';
  const diagnosticCorrelationId = typeof params.correlationId === 'string' && params.correlationId.length > 0
    ? params.correlationId
    : undefined;
  const diagnosticFeature: FeedbackDiagnosticFeature | undefined = diagnosticCorrelationId && (params.feature === 'recording' || params.feature === 'ai')
    ? params.feature
    : undefined;
  const initialCategory: FeedbackCategory = center && tab === 2 ? 'content_correction' : diagnosticFeature
    ? 'other'
    : kind === 'exam_report' ? 'opi' : kind === 'opi_hotspot' ? 'opi' : source === 'study' ? 'content_correction' : 'feature_suggestion';
  const initialDescription = diagnosticFeature === 'recording'
    ? '录音功能出现异常，请协助排查。'
    : diagnosticFeature === 'ai'
      ? 'AI 评分出现异常，请协助排查。'
      : '';
  const question = useMemo<VersionedFeedbackQuestionContext | undefined>(() => (
    source === 'study' && params.bankId && params.categoryId && params.topicId && params.cardId
      ? {
          bankId: params.bankId,
          categoryId: params.categoryId,
          topicId: params.topicId,
          cardId: params.cardId,
          ...(params.bankVersion && Number.isSafeInteger(Number(params.bankVersion)) && Number(params.bankVersion) > 0 ? { bankVersion: Number(params.bankVersion) } : {}),
          ...(params.bankChecksum ? { bankChecksum: params.bankChecksum } : {}),
        }
      : undefined
  ), [params.bankId, params.bankVersion, params.bankChecksum, params.cardId, params.categoryId, params.topicId, source]);
  const [clientSubmissionId, setClientSubmissionId] = useState(createClientSubmissionId);
  const submittedFingerprint = useRef<string | undefined>(undefined);
  const [category, setCategory] = useState<FeedbackCategory>(initialCategory);
  const [description, setDescription] = useState(initialDescription);
  const [contact, setContact] = useState('');
  const [examDate, setExamDate] = useState('');
  const [examCenter, setExamCenter] = useState('');
  const [images, setImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [ticketNumber, setTicketNumber] = useState('');
  const mounted = useRef(true);
  const submission = useRef<AbortController | undefined>(undefined);
  const confirmingExit = useRef(false);
  const dirty = description.length > 0 || contact.length > 0 || images.length > 0 || (kind === 'exam_report' && (examDate.length > 0 || examCenter.length > 0));

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; submission.current?.abort(); };
  }, []);

  useEffect(() => {
    setClientSubmissionId(createClientSubmissionId());
    setCategory(initialCategory);
    setDescription(initialDescription);
    setContact('');
    setExamDate('');
    setExamCenter('');
    submittedFingerprint.current = undefined;
    setImages([]);
    setError('');
    setTicketNumber('');
  }, [diagnosticCorrelationId, initialCategory, initialDescription, params.bankId, params.cardId, params.categoryId, params.topicId, source]);

  usePreventRemove(dirty && !ticketNumber, ({ data }) => {
    if (confirmingExit.current) return;
    confirmingExit.current = true;
    Alert.alert('放弃本次反馈？', submitting ? '提交结果尚未确认。离开后将停止等待，服务端可能已经收到本次反馈。' : '未提交的文字和图片不会保存。', [
      { text: '继续填写', style: 'cancel', onPress: () => { confirmingExit.current = false; } },
      { text: '放弃', style: 'destructive', onPress: () => { confirmingExit.current = false; submission.current?.abort(); navigation.dispatch(data.action); } },
    ], { onDismiss: () => { confirmingExit.current = false; } });
  });

  async function chooseImages() {
    if (submission.current) return;
    try {
      const remaining = MAX_IMAGE_COUNT - images.length;
      if (remaining <= 0) {
        Alert.alert('最多添加 3 张图片');
        return;
      }
      const permission = await requestPhotoSelectionPermission(() => void chooseImages(), () => mounted.current && !submission.current);
      if (!mounted.current) return;
      if (!permission) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: remaining,
        quality: 1,
      });
      if (!mounted.current || submission.current) return;
      if (result.canceled) return;
      const candidates = result.assets.slice(0, remaining);
      const accepted: ImagePicker.ImagePickerAsset[] = [];
      let rejectedFormat = false;
      let rejectedSize = false;
      for (const asset of candidates) {
        if (!isSupportedImage(asset)) {
          rejectedFormat = true;
          continue;
        }
        if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_IMAGE_BYTES) {
          rejectedSize = true;
          continue;
        }
        if (!images.some((current) => current.uri === asset.uri) && !accepted.some((current) => current.uri === asset.uri)) {
          accepted.push(asset);
        }
      }
      setImages((current) => [...current, ...accepted].slice(0, MAX_IMAGE_COUNT));
      if (rejectedFormat || rejectedSize) {
        Alert.alert(
          '部分图片未添加',
          [rejectedFormat ? '仅支持 JPEG、PNG、WebP。' : '', rejectedSize ? '每张图片不能超过 5 MB。' : ''].filter(Boolean).join('\n'),
        );
      }
    } catch {
      if (mounted.current) setError('暂时无法添加图片，请重试。已填写的内容仍保留。');
    }
  }

  async function submit() {
    if (description.trim().length < 5 || submission.current) return;
    const operation = new AbortController();
    submission.current = operation;
    setSubmitting(true);
    setError('');
    try {
      const fingerprint = JSON.stringify({ category, description, contact, ...(kind === 'exam_report' ? { examDate, examCenter } : {}), question, images: images.map((image) => image.uri) });
      const submissionId = submittedFingerprint.current !== undefined && submittedFingerprint.current !== fingerprint
        ? createClientSubmissionId() : clientSubmissionId;
      submittedFingerprint.current = fingerprint;
      if (submissionId !== clientSubmissionId) setClientSubmissionId(submissionId);
      const result = await submitFeedback({
        clientSubmissionId: submissionId,
        category,
        description,
        contact,
        ...(kind === 'exam_report' ? { examDate: examDate || undefined, examCenter: examCenter.trim() || undefined } : {}),
        source,
        sourceRoute: params.sourceRoute ?? (source === 'study' ? '/question-bank/study' : kind === 'opi_hotspot' ? '/content/hotspot' : '/(tabs)/profile'),
        question,
        images,
        diagnosticFeature,
        diagnosticCorrelationId,
        signal: operation.signal,
      });
      if (mounted.current && !operation.signal.aborted) setTicketNumber(result.ticketNumber);
    } catch (cause) {
      if (mounted.current && !operation.signal.aborted) setError(feedbackErrorMessage(cause));
    } finally {
      if (submission.current === operation) submission.current = undefined;
      if (mounted.current) setSubmitting(false);
    }
  }

  function reset() {
    setClientSubmissionId(createClientSubmissionId());
    setCategory(initialCategory);
    setDescription(initialDescription);
    setContact('');
    setExamDate('');
    setExamCenter('');
    submittedFingerprint.current = undefined;
    setImages([]);
    setError('');
    setTicketNumber('');
  }

  if (ticketNumber) {
    return (
      <Page title={kind === 'opinion' ? '提交反馈' : feedbackTitle(kind)}>
        <View style={styles.result}>
          <View style={styles.resultIcon}><CheckCircle2 color={colors.primary} size={38} /></View>
          <AppText variant="sectionTitle">反馈已收到</AppText>

          <View style={styles.ticket}><AppText color={colors.primary} style={styles.tabular} variant="cardTitle">{ticketNumber}</AppText></View>
          <View style={styles.resultActions}>
            <Button onPress={() => {
              if (source === 'study' && router.canGoBack()) { router.back(); return; }
              const routeBank = /^\/question-bank\/(listening|sentences900|radiotelephony|opi|storytelling)(?:\/|$)/.exec(params.sourceRoute ?? '')?.[1];
              if (source === 'study' && routeBank) router.replace({ pathname: '/question-bank/[bankId]', params: { bankId: routeBank } });
              else if (kind === 'opinion') router.dismissTo('/info/feedback');
              else router.dismissTo({ pathname: '/info/[slug]', params: { slug: 'feedback', source: kind } });
            }} size="lg">{source === 'study' ? '返回学习' : '查看反馈记录'}</Button>
            <Button onPress={reset} size="lg" surface="grouped" variant="secondary">再提一条</Button>
          </View>
        </View>
      </Page>
    );
  }

  return (
    <Page title={center ? '反馈中心' : kind === 'opinion' ? '提交反馈' : feedbackTitle(kind)}>
      <View style={styles.feedback}>
        {center && <View style={styles.tabs}>
          {['考情反馈','意见反馈','题目纠错'].map((label,i) => <Pressable key={label} disabled={submitting} accessibilityRole="tab" accessibilityState={{ selected:tab === i }} style={[styles.tab,tab === i && styles.activeTab]} onPress={() => {
            if (tab === i || submitting) return;
            if (!dirty) { setTab(i); return; }
            Alert.alert('放弃本次反馈？','切换后未提交的内容不会保留。',[
              {text:'继续填写',style:'cancel'}, {text:'放弃',style:'destructive',onPress:() => setTab(i)},
            ]);
          }}><AppText style={[styles.tabText, tab === i && styles.tabTextActive]}>{label}</AppText></Pressable>)}
        </View>}
        {question ? (
          <View style={styles.context}>
            <AppText color={colors.primary} variant="button">已关联当前题目</AppText>
            <AppText numberOfLines={1} variant="micro">{question.bankId} · {question.cardId}</AppText>
          </View>
        ) : null}
        {diagnosticFeature ? (
          <View style={styles.diagnosticNotice}>
            <ShieldCheck color={colors.primary} size={18} />
            <View style={styles.flex}>
              <AppText variant="button">将附带本次故障的脱敏诊断</AppText>
              <AppText variant="micro">
                只有你点击“提交反馈”后，才会尝试附带本机仍保留且与本次错误编号完全一致的诊断，最多 30 条技术事件；不包含录音、回答、文件地址、Token 或账号信息。
              </AppText>
            </View>
          </View>
        ) : null}
        {center && tab === 2 ? <AppText color={colors.mutedForeground} variant="caption">请注明题库、题号或题目原文。也可以在学习页纠错，自动关联题目。</AppText> : kind === 'opi_hotspot' ? <AppText color={colors.mutedForeground} variant="caption">OPI 热点 · 提交后由团队整理审核</AppText> : <Choice disabled={submitting} options={kind === 'exam_report' ? examFeedbackOptions : CATEGORY_OPTIONS} value={category} onChange={setCategory} />}
        {kind === 'exam_report' && <>
          <FeedbackDateField value={examDate} onChange={setExamDate} disabled={submitting} />
          <TextField label="考点名称" accessibilityLabel="考点名称" placeholder="例如：上海、北京、广州考点（选填）" value={examCenter} onChangeText={setExamCenter} maxLength={100} editable={!submitting} />
        </>}
        <TextField
          editable={!submitting}
          error={description.length > 0 && description.trim().length < 5 ? '请至少输入 5 个字' : undefined}
          label="问题描述"
          maxLength={500}
          multiline
          onChangeText={setDescription}
          placeholder={kind === 'opi_hotspot' ? '请描述你收集到的 OPI 热点题目或线索。' : kind === 'exam_report' ? '请描述相关题型的考情。' : source === 'study' || (center && tab === 2) ? '请描述题目中需要纠正的内容。' : '请详细描述你的建议或遇到的问题。'}
          style={styles.textarea}
          value={description}
        />
        <AppText color={colors.mutedForeground} style={styles.count} variant="micro">{description.length} / 500</AppText>
        <View style={styles.uploadGroup}>
          <View style={styles.imageHeader}>
            <AppText style={styles.fieldHeading} variant="button">添加图片（选填）</AppText>
            <AppText color={colors.mutedForeground} style={styles.tabular} variant="micro">{images.length} / 3 · 每张不超过 5 MB</AppText>
          </View>
          <View style={styles.imageList}>
            {images.map((image, index) => (
              <View key={`${image.uri}-${index}`} style={styles.preview}>
                <Image accessibilityLabel={`反馈图片 ${index + 1}`} source={{ uri: image.uri }} style={styles.previewImage} />
                <Pressable
                  accessibilityLabel={`移除反馈图片 ${index + 1}`}
                  disabled={submitting}
                  hitSlop={8}
                  onPress={() => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                  style={({ pressed }) => [styles.removeImage, pressed ? styles.pressed : null]}
                >
                  <X color={colors.primaryForeground} size={12} strokeWidth={2.5} />
                </Pressable>
              </View>
            ))}
            {images.length < MAX_IMAGE_COUNT ? (
              <Pressable accessibilityLabel="添加反馈图片" disabled={submitting} onPress={() => void chooseImages()} style={({ pressed }) => [styles.upload, pressed ? styles.pressed : null]}>
                <ImagePlus color={colors.primary} size={20} />
                <AppText color={colors.mutedForeground} variant="micro">添加</AppText>
              </Pressable>
            ) : null}
          </View>
        </View>
        <TextField
          editable={!submitting}
          label="联系方式（选填）"
          maxLength={100}
          onChangeText={setContact}
          placeholder="手机号、邮箱或其他方便联系你的方式"
          value={contact}
        />
        {error ? (
          <View accessibilityLiveRegion="polite" style={styles.error}>
            <AppText color={colors.destructive} variant="caption">{error}</AppText>
          </View>
        ) : null}
        <Button disabled={description.trim().length < 5 || submitting} loading={submitting} onPress={() => void submit()} size="lg" testID="feedback-submit">
          {submitting ? '正在提交…' : '提交反馈'}
        </Button>
        {center && <Button surface="grouped" variant="secondary" disabled={submitting} onPress={() => router.push({pathname:'/info/[slug]',params:{slug:'feedback',source:kind === 'exam_report' ? 'exam_report' : 'profile'}})}>查看历史反馈记录</Button>}
      </View>
    </Page>
  );
}

function isSupportedImage(asset: ImagePicker.ImagePickerAsset) {
  const mimeType = asset.mimeType?.toLowerCase();
  if (mimeType) return ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
  const name = asset.fileName?.toLowerCase() ?? asset.uri.toLowerCase();
  return /\.(jpe?g|png|webp)(?:$|[?#])/u.test(name);
}

function feedbackErrorMessage(cause: unknown) {
  const code = cause instanceof Error ? cause.message : 'feedback_submit_failed';
  if (code === 'feedback_rate_limited') return '提交较频繁，请稍后再试。';
  if (code === 'feedback_image_too_large') return '有图片超过 5 MB，请移除后重试。';
  if (code === 'invalid_feedback_image') return '图片格式无效，请仅使用 JPEG、PNG 或 WebP。';
  if (code === 'missing_bearer_token' || code === 'invalid_bearer_token') return '登录状态已失效，请重新登录后提交。';
  if (code === 'web_demo_feature_unavailable') return 'Web 体验版暂不提供意见反馈，请在 iOS 或 Android App 中提交。';
  return '提交失败，请检查网络后重试。你的文字和图片已保留。';
}

function LegalPage({ page }: { page: 'agreement' | 'privacy' | 'services' }) {
  const isAgreement = page === 'agreement';
  const documentId = page === 'services' ? 'thirdPartyServices' : page;
  const [document, setDocument] = useState(builtinAppContent.legal[documentId]);
  useEffect(() => {
    let active = true;
    setDocument(builtinAppContent.legal[documentId]);
    void loadAppContent().then(({ data }) => { if (active) setDocument(data.payload.legal[documentId]); }).catch(() => undefined);
    return () => { active = false; };
  }, [documentId]);
  return (
    <Screen scroll contentStyle={styles.legal} header={<TopBar title={page === 'services' ? '第三方服务清单' : isAgreement ? '用户协议' : '隐私政策'} />} >
      <LegalDocumentBody document={document} />
    </Screen>
  );
}

function Choice({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { label: string; value: FeedbackCategory }[];
  value: FeedbackCategory;
  onChange: (value: FeedbackCategory) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.choice}>
      <AppText style={styles.fieldHeading} variant="button">反馈类型</AppText>
      <View style={styles.chips}>
        {options.map((option) => (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: option.value === value, disabled }}
            disabled={disabled}
            key={option.value}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [styles.chip, option.value === value && styles.chipSelected, pressed && !disabled ? styles.pressed : null]}
          >
            <AppText style={[styles.chipText, option.value === value && styles.chipTextSelected]}>{option.label}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legal: { paddingHorizontal: 0, width: '100%', alignSelf: 'center', maxWidth: 716, paddingBottom: 56 },
  tabs: { flexDirection: 'row', width: '100%', maxWidth: 380, alignSelf: 'center', backgroundColor: 'rgba(118,118,128,0.12)', borderRadius: 12, padding: 3, gap: 3 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36, borderRadius: 9, paddingHorizontal: 6 },
  activeTab: {
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  tabText: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', color: colors.mutedForeground },
  tabTextActive: { fontWeight: '600', color: colors.foreground },
  fieldHeading: { fontSize: 13.5, lineHeight: 18, fontWeight: '600', color: colors.foreground },
  tabular: { fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.78 },
  screen: { paddingHorizontal: 0, alignSelf: 'center', width: '100%', maxWidth: 696 },
  flex: { flex: 1 },
  feedback: { gap: 16, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 48 },
  context: { backgroundColor: colors.card, borderColor: 'rgba(0, 122, 255, 0.20)', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, gap: spacing[1], paddingHorizontal: 14, paddingVertical: 12 },
  diagnosticNotice: { alignItems: 'flex-start', backgroundColor: colors.card, borderColor: 'rgba(0, 122, 255, 0.20)', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: spacing[2.5], paddingHorizontal: 14, paddingVertical: 12 },
  choice: { gap: spacing[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  chip: { backgroundColor: colors.card, borderColor: 'rgba(60, 60, 67, 0.14)', borderRadius: radii.full, borderWidth: 1, justifyContent: 'center', minHeight: 36, paddingHorizontal: spacing[3.5], paddingVertical: spacing[1.5] },
  chipSelected: { backgroundColor: colors.primary10, borderColor: colors.primary },
  chipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '500', color: colors.foreground },
  chipTextSelected: { fontWeight: '600', color: colors.primary },
  textarea: { fontSize: 15.5, lineHeight: 23, minHeight: 112, textAlignVertical: 'top' },
  count: { fontVariant: ['tabular-nums'], marginTop: -spacing[2.5], textAlign: 'right' },
  uploadGroup: { gap: 12, borderRadius: 20, backgroundColor: colors.card, padding: 16 },
  imageHeader: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing[2] },
  imageList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2.5] },
  upload: { alignItems: 'center', backgroundColor: colors.secondary, borderColor: 'rgba(60, 60, 67, 0.18)', borderRadius: radii.md, borderStyle: 'dashed', borderWidth: 1, gap: spacing[1], height: 82, justifyContent: 'center', width: 82 },
  preview: { height: 82, position: 'relative', width: 82 },
  previewImage: { borderColor: colors.border, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, height: 82, width: 82 },
  removeImage: { alignItems: 'center', backgroundColor: 'rgba(29, 29, 31, 0.84)', borderColor: colors.card, borderRadius: radii.full, borderWidth: 1.5, height: 22, justifyContent: 'center', position: 'absolute', right: -6, top: -6, width: 22 },
  error: { backgroundColor: 'rgba(215, 0, 21, 0.08)', borderColor: 'rgba(215, 0, 21, 0.18)', borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, padding: spacing[3] },
  result: { alignItems: 'center', flexGrow: 1, gap: spacing[3], justifyContent: 'center', paddingHorizontal: 24, paddingVertical: spacing[8] },
  resultIcon: { alignItems: 'center', backgroundColor: colors.primary10, borderRadius: radii.full, height: 80, justifyContent: 'center', width: 80 },
  ticket: { backgroundColor: colors.card, borderColor: 'rgba(0, 122, 255, 0.18)', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, marginTop: spacing[2], paddingHorizontal: spacing[5], paddingVertical: spacing[3] },
  resultActions: { gap: spacing[2.5], marginTop: spacing[4], maxWidth: 360, width: '100%' },
});

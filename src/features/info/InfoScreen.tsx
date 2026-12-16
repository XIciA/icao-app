import { feedbackKind, feedbackTitle, examFeedbackOptions } from '@/features/feedback/feedback-config';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { UserGuideScreen } from '@/features/usage-guide/UserGuideScreen';
import { FeedbackDateField } from '@/features/feedback/FeedbackDateField';
import { FeedbackHistory } from '@/features/feedback/FeedbackHistory.native';
import { requestPhotoSelectionPermission } from '@/platform/photo-permission.native';
import { AboutPage } from './AboutPage.native';
import type { AppContentLegalDocument } from '@icao/contracts/app-content';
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
import { Alert, Image, Platform, Pressable, StyleSheet, View } from 'react-native';

import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen, TextField } from '@/components/ui';
import { isEdgeOneProductionWeb, isVercelLegacyWeb } from '@/config/web-runtime';
import {
  createClientSubmissionId,
  submitFeedback,
} from '@/features/feedback/feedback-client';
import { colors, radii, spacing } from '@/theme';

import { builtinAppContent, loadAppContent } from '@/features/app-content/repository.native';
import { LegalDocumentBody } from '@/features/app-content/LegalDocumentBody.native';
import { NativeScreenBoundary } from '@/components/states/NativeScreenBoundary.native';
import { resolveLegalRuntimeCopy } from './legal-release-surface';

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
  const { slug, compose, source, feature, ticket } = useLocalSearchParams<{ slug: InfoSlug; compose?: string; source?: string; feature?: string; ticket?: string }>();
  const page: InfoSlug = pages.includes(slug) ? slug : 'help';
  if (page === 'about') return <AboutPage />;
  if (page === 'help' || page === 'guide') return <UserGuideScreen />;
  if (page === 'tutorial') return <Suspense fallback={<GlobalLoadingScreen />}><SentenceTutorialScreen /></Suspense>;
  if (page === 'feedback') {
    const showComposer = compose === '1' || source === 'study' || Boolean(feature) || (!isEdgeOneProductionWeb() && !ticket);
    return showComposer ? <FeedbackPage /> : <FeedbackHistory />;
  }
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
      ? 'AI 转写或分析功能出现异常，请协助排查。'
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
  const confirmingExit = useRef(false);
  const dirty = description.length > 0 || contact.length > 0 || images.length > 0 || (kind === 'exam_report' && (examDate.length > 0 || examCenter.length > 0));

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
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
      { text: '放弃', style: 'destructive', onPress: () => { confirmingExit.current = false; navigation.dispatch(data.action); } },
    ], { onDismiss: () => { confirmingExit.current = false; } });
  });

  async function chooseImages() {
    if (submitting) return;
    try {
      const remaining = MAX_IMAGE_COUNT - images.length;
      if (remaining <= 0) {
        Alert.alert('最多添加 3 张图片');
        return;
      }
      const permission = await requestPhotoSelectionPermission(() => void chooseImages(), () => mounted.current && !submitting);
      if (!mounted.current || !permission) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: remaining,
        quality: 1,
      });
      if (!mounted.current || submitting || result.canceled) return;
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
    if (description.trim().length < 5 || submitting) return;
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
      });
      if (mounted.current) setTicketNumber(result.ticketNumber);
    } catch (cause) {
      if (mounted.current) setError(feedbackErrorMessage(cause));
    } finally {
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
    const canViewHistory = isEdgeOneProductionWeb();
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
              else if (!canViewHistory) router.replace('/(tabs)/profile');
              else if (kind === 'opinion') router.dismissTo('/info/feedback');
              else router.dismissTo({ pathname: '/info/[slug]', params: { slug: 'feedback', source: kind } });
            }} size="lg">{source === 'study' ? '返回学习' : canViewHistory ? '查看反馈记录' : '返回我的'}</Button>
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
          {['考情反馈', '意见反馈', '题目纠错'].map((label, i) => <Pressable key={label} disabled={submitting} accessibilityRole="tab" accessibilityState={{ selected: tab === i }} style={[styles.tab, tab === i && styles.activeTab]} onPress={() => {
            if (tab === i || submitting) return;
            if (!dirty) { setTab(i); return; }
            Alert.alert('放弃本次反馈？', '切换后未提交的内容不会保留。', [
              { text: '继续填写', style: 'cancel' }, { text: '放弃', style: 'destructive', onPress: () => setTab(i) },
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
        {center && isEdgeOneProductionWeb() && <Button surface="grouped" variant="secondary" disabled={submitting} onPress={() => router.push({ pathname: '/info/[slug]', params: { slug: 'feedback', source: kind === 'exam_report' ? 'exam_report' : 'profile' } })}>查看历史反馈记录</Button>}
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

function buildLegacyLegalDocument(page: 'agreement' | 'privacy'): AppContentLegalDocument {
  const isAgreement = page === 'agreement';
  const {
    agreementAccountDescription,
    agreementCommerceDescription,
    agreementContentDescription,
    privacyAccountDescription,
    textAiDescription,
    thirdPartyDescription,
    aiRecordsDescription,
    aiGeneratedContentDescription,
    minorDescription,
  } = resolveLegalRuntimeCopy(Platform.OS);
  const intro = isAgreement
    ? '欢迎使用由云启航科（成都）科技有限公司提供的听你五个。在登录或使用本应用前，请仔细阅读并充分理解本协议。'
    : '云启航科（成都）科技有限公司重视您的个人信息与隐私。本政策按听你五个当前实际功能说明数据的收集、使用、存储、共享和删除方式。';
  const clauses: [string, string][] = isAgreement ? [
    ['协议主体与适用范围', '本协议是您与云启航科（成都）科技有限公司就使用听你五个 iOS、Android 正式 App 及其相关服务达成的约定。您开始使用服务即表示已阅读并同意本协议及隐私政策。'],
    ['账号与登录', agreementAccountDescription],
    ['学习服务与 AI 边界', '本应用提供航空英语题库、音频、录音、转写和 AI 辅助反馈。练习结果仅供学习参考，不代表 ICAO、民航监管机构、考试机构或用人单位的官方评分、认证或专业结论。'],
    ...(aiGeneratedContentDescription ? [['AI 生成内容标识', aiGeneratedContentDescription] as [string, string]] : []),
    ['内容与知识产权', agreementContentDescription],
    ['用户内容与反馈', '您应确保提交的回答、录音、文字、图片和联系方式合法且不侵犯他人权益。您授权我们在提供转写、分析、同步、客服和故障处理所必需的范围内处理这些内容，具体规则见隐私政策。'],
    ['使用规范', '不得利用本服务实施违法活动、攻击或绕过访问控制、干扰服务器、冒用他人身份、传播恶意程序，或以自动化方式消耗超出正常学习所需的资源。'],
    ...(agreementCommerceDescription ? [['会员购买', agreementCommerceDescription] as [string, string]] : []),
    ['服务变更与可用性', '我们会尽力保障服务连续和数据安全，但网络、设备、第三方服务、维护或不可抗力可能造成暂时中断。涉及重要功能、收费或个人信息处理规则的重大变化，将依法提前告知并在需要时重新取得同意。'],
    ['退出、注销与责任', '您可以退出账号、退出全部设备或在应用内申请注销。注销会删除账号及依法无需继续保留的关联数据，且通常无法恢复。任何一方违反本协议或法律规定的，应依法承担相应责任。'],
    ['联系与争议处理', '产品支持请联系 support@yunqihangke.com，法律事务请联系 legal@yunqihangke.com。本协议适用中华人民共和国法律；争议应先友好协商，协商不成的，依法向有管辖权的人民法院处理。'],
  ] : [
    ['处理者与联系方式', '个人信息处理者为云启航科（成都）科技有限公司，注册地址为成都未来科技城（成都东部新区未来大道118号3层9号-3）。隐私问题、权利请求或投诉请联系 privacy@yunqihangke.com。'],
    ['账号与安全信息', privacyAccountDescription],
    ['学习与本地数据', '我们处理做题状态、学习进度、收藏、标注、笔记、回答、学习记录和用户文档，用于本机学习和登录后的云端同步。部分数据先保存在设备本地；登录时会提示您确认旧本机数据归属。'],
    ['麦克风、录音与 AI', `只有您主动开始口语练习时才申请麦克风权限。录音先保存在应用缓存；只有您点击“转写”并明确同意后，录音才会经我们的服务器发送至腾讯云语音识别。${textAiDescription}音频签名链接默认有效 10 分钟，处理完成后删除，异常残留最长保留 24 小时。您可以拒绝或在“设置—账号与隐私”撤回同意，不影响无需 AI 的功能。`],
    ['反馈、诊断与相册权限', '提交反馈时，我们处理反馈内容、可选联系方式、来源页面、App/系统版本、错误编号及关联题目。只有您从录音或 AI 错误区域点击“提交诊断”并继续提交反馈时，才会随工单附带与本次故障错误编号完全一致的脱敏技术事件。允许字段限于功能类型、诊断编号、App/构建/平台/系统版本、相对时间、处理阶段、稳定错误码、状态、耗时、大小、格式及必要的请求编号；单次最多 30 条，本机最多保留 50 条并在 24 小时后自动清除，服务端诊断最长保留 365 天并由定时任务清除。诊断不包含录音、回答、文件地址（URI）、Token 或账号信息。只有您主动添加图片时才调用系统照片选择器；图片存入私有存储并按当前政策期限清理，反馈文字用于工单处理，账号注销时会删除依法无需继续保留的关联数据。'],
    ['AI 记录与保存期限', aiRecordsDescription],
    ['第三方处理与共享', `${thirdPartyDescription}我们仅在实现对应功能所需范围内提供数据，不出售个人信息；除取得您的同意、履行合同所必需或法律法规另有要求外，不向无关第三方提供。正式第三方清单和链接将在公开隐私政策中持续更新。`],
    ['您的权利与账号注销', '您可以在“设置—账号与隐私”撤回 AI 同意、删除全部 AI 结果或清除学习数据，也可以在“学习记录”删除单条 AI 结果。清除学习数据仍保留账号、会员和订单；您还可以退出当前或全部设备，并在账号安全页面申请注销。您也可通过 privacy@yunqihangke.com 请求查阅、更正、补充或解释个人信息处理规则，我们会依法核验身份并处理。'],
    ['未成年人、保护措施与更新', minorDescription],
  ];
  return {
    id: page,
    title: isAgreement ? '用户服务协议' : '隐私政策',
    version: 'v4.1',
    consentVersion: 'v4.1',
    effectiveAt: '2026-08-29',
    intro,
    requiresReconsent: false,
    sections: clauses.map(([title, body]) => ({ title, body })),
  };
}

function LegalPage({ page }: { page: 'agreement' | 'privacy' | 'services' }) {
  const isAgreement = page === 'agreement';
  const legacyPage = page === 'agreement' || page === 'privacy' ? page : undefined;
  const legacy = Boolean(legacyPage && isVercelLegacyWeb(Platform.OS));
  const documentId = page === 'services' ? 'thirdPartyServices' : page;
  const [document, setDocument] = useState<AppContentLegalDocument>(() => (
    legacy && legacyPage ? buildLegacyLegalDocument(legacyPage) : builtinAppContent.legal[documentId]
  ));
  useEffect(() => {
    if (legacy && legacyPage) {
      setDocument(buildLegacyLegalDocument(legacyPage));
      return undefined;
    }
    let active = true;
    setDocument(builtinAppContent.legal[documentId]);
    void loadAppContent().then(({ data }) => { if (active) setDocument(data.payload.legal[documentId]); }).catch(() => undefined);
    return () => { active = false; };
  }, [documentId, legacy, page]);
  return (
    <Screen scroll contentStyle={styles.legal} header={<TopBar title={page === 'services' ? '第三方服务清单' : isAgreement ? '用户协议' : '隐私政策'} />}>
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

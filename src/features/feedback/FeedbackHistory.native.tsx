import { feedbackKind, feedbackTitle, feedbackCategories } from './feedback-config';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { MyFeedbackDetail, MyFeedbackItem } from '@icao/contracts/feedback-ops';
import { AppText, Button, Card, Screen, Tag } from '@/components/ui';
import { AlertCircle, Check, ChevronRight, Clock3, MessageCircle, Plus, RefreshCw } from '@/components/ui/icons';
import { TopBar } from '@/components/navigation/TopBar';
import { colors, motion, radii, spacing } from '@/theme';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { getMyFeedback, listMyFeedback, markFeedbackRead } from './feedback-history-client.native';
import { CenteredState } from '@/components/states/CenteredState';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';

function FeedbackLoginState({ actionLabel, destination, onReturn }: { actionLabel?: string; destination: string; onReturn: () => void }) {
  const login = useLoginEntry();
  return <CenteredState allowReturn={false} kind="login" surface="grouped" actionLabel={actionLabel ?? '重新登录'} onAction={() => login(destination)} onReturn={onReturn} />;
}

function FeedbackInlineLoginButton({ destination }: { destination: string }) {
  const login = useLoginEntry();
  return <Button size="sm" variant="tinted" onPress={() => login(destination)}>重新登录</Button>;
}

const category: Record<string,string> = feedbackCategories;
const status: Record<string,string> = { received: '待处理', processing: '处理中', resolved: '已处理' };
const date = (value:string) => new Date(value).toLocaleString('zh-CN', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false });

function FeedbackStatus({ value }: { value: string }) {
  const resolved = value === 'resolved';
  const processing = value === 'processing';
  const Icon = resolved ? Check : processing ? RefreshCw : Clock3;
  const color = resolved ? colors.successForeground : processing ? colors.primary : colors.mutedForeground;
  return <Tag size="md" tone={resolved ? 'success' : processing ? 'primary' : 'muted'} leading={<Icon size={14} color={color} />}>
    {status[value] ?? '待处理'}
  </Tag>;
}

function FeedbackTags({ item }: { item: MyFeedbackItem }) {
  return <View style={styles.row}><Tag size="md" tone="muted">{category[item.category] ?? '反馈'}</Tag><FeedbackStatus value={item.status} /></View>;
}
function ExamDetails({ item }: { item: MyFeedbackItem }) {
  if (item.source !== 'exam_report' || (!item.examDate && !item.examCenter)) return null;
  return <View style={{ gap: spacing[1] }}>
    {item.examDate ? <AppText style={styles.tabular} variant="caption">考试时间：{item.examDate}</AppText> : null}
    {item.examCenter ? <AppText variant="caption">考点名称：{item.examCenter}</AppText> : null}
  </View>;
}

function FeedbackImage({ url }: { url: string; multiple: boolean }) {
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  return <><Pressable accessibilityRole="button" accessibilityLabel="查看反馈图片" onPress={() => setExpanded(true)}>
    {failed ? <View style={[styles.imageUnavailable, styles.thumbnail]}><AppText variant="caption">图片暂时无法显示</AppText></View> : <Image source={{ uri: url }} resizeMode="cover" accessibilityLabel="反馈图片" style={[styles.image, styles.thumbnail]} onError={() => setFailed(true)} />}
  </Pressable><Modal visible={expanded} transparent animationType="fade" onRequestClose={() => setExpanded(false)}>
    <View style={[styles.imageModal, {
      paddingTop: Math.max(insets.top, 16) + 12,
      paddingBottom: Math.max(insets.bottom, 16) + 12,
      paddingLeft: Math.max(insets.left, spacing[4]),
      paddingRight: Math.max(insets.right, spacing[4]),
    }]}>
      <View style={styles.imageModalBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="关闭图片" hitSlop={8} onPress={() => setExpanded(false)} style={({ pressed }) => [styles.imageClosePill, pressed ? styles.pressed : null]}>
          <AppText style={styles.imageCloseText}>关闭图片</AppText>
        </Pressable>
      </View>
      <Image source={{ uri: url }} resizeMode="contain" style={styles.fullImage} />
    </View>
  </Modal></>;
}
export function FeedbackHistory() {
  const auth = useAuth();
  const { source } = useLocalSearchParams<{ source?: string }>();
  const account = auth.accountReady ? auth.account?.accountId : undefined;
  // Re-mount on account change so no previous account's content survives a switch.
  return <History key={`${account ?? 'signed-out'}:${feedbackKind(source)}`} account={account} />;
}
function History({account}:{account?:string}) {
  const router = useRouter();
  const [items,setItems] = useState<MyFeedbackItem[]>([]);
  const [cursor,setCursor] = useState<string|null>(null);
  const { ticket: selected, source } = useLocalSearchParams<{ ticket?: string; source?: string }>();
  const kind = feedbackKind(source);
  const insets = useSafeAreaInsets();
  const [detail,setDetail] = useState<MyFeedbackDetail>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [errorCause,setErrorCause] = useState<unknown>(undefined);
  const [attempt,setAttempt] = useState(0);
  const [page,setPage] = useState<string>();
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    setError(''); setErrorCause(undefined); setBusy(true); setDetail(undefined);
    if (!account) { setBusy(false); return () => controller.abort(); }
    void (async () => {
      if (selected) {
        const value = await getMyFeedback(selected,controller.signal);
        if (controller.signal.aborted) return;
        setDetail(value);
        const last = value.replies.at(-1);
        if (last && value.unread) await markFeedbackRead(selected,last.id,controller.signal);
      } else {
        const value = await listMyFeedback(page,controller.signal,kind);
        if (!controller.signal.aborted) { setItems(old => page ? [...old, ...value.items.filter(row => !old.some(item => item.ticketNumber === row.ticketNumber))] : value.items); setCursor(value.nextCursor); }
      }
    })().catch((cause) => {
      if (!controller.signal.aborted) {
        setErrorCause(cause);
        setError(formatInlineRequestError(cause, '反馈记录读取失败，请重试。') || '反馈记录读取失败，请重试。');
      }
    })
      .finally(() => { if(!controller.signal.aborted)setBusy(false); });
    return () => controller.abort();
  // Manual retry recreates the focused request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[account,selected,page,attempt,kind]));
  const back = () => { if (router.canGoBack()) router.back(); else router.replace(selected ? '/info/feedback' : '/(tabs)/profile'); };
  const hasContent = selected ? !!detail : items.length > 0;
  const destination = selected ? `/info/feedback?ticket=${encodeURIComponent(selected)}` : '/info/feedback';
  const classifiedError = error ? classifyRequestError(errorCause) : undefined;
  const title = selected ? '反馈详情' : feedbackTitle(kind);
  if (!hasContent && busy) {
    return (
      <Screen canvas="#f2f2f7" contentStyle={styles.screen} header={<TopBar title={title} onBack={back} />}>
        <View style={styles.stateFill}>
          <InlineLoadingState label="正在读取反馈记录…" />
        </View>
      </Screen>
    );
  }
  if (!hasContent && error) {
    const action = classifiedError?.action ?? 'retry';
    const actionLabel = requestErrorActionLabel(action);
    if (action === 'login') {
      return (
        <Screen canvas="#f2f2f7" contentStyle={styles.screen} header={<TopBar title={title} onBack={back} />}>
          <FeedbackLoginState actionLabel={actionLabel} destination={destination} onReturn={back} />
        </Screen>
      );
    }
    return (
      <Screen canvas="#f2f2f7" contentStyle={styles.screen} header={<TopBar title={title} onBack={back} />}>
        <CenteredState allowReturn={false} kind={classifiedError?.kind ?? 'failure'} surface="grouped" actionLabel={actionLabel} onAction={action === 'none' ? undefined : () => setAttempt(v => v + 1)} onReturn={back} />
      </Screen>
    );
  }
  if (!selected && !hasContent) {
    return (
      <Screen canvas="#f2f2f7" contentStyle={styles.screen} header={<TopBar title={title} onBack={back} />}>
        <View style={styles.stateFill}>
          <EmptyState
            icon={MessageCircle}
            title="暂无反馈记录"
            description="提交考情线索、功能建议或题目纠错后，会在这里跟进处理进度。"
            actionLabel="提交反馈"
            onAction={() => router.push({ pathname: '/info/[slug]', params: { slug: 'feedback', compose: '1', source: kind === 'opinion' ? 'profile' : kind } })}
          />
        </View>
      </Screen>
    );
  }
  return <Screen canvas="#f2f2f7" contentStyle={styles.screen} header={<TopBar title={title} onBack={back}/>}>
    <ScrollView style={styles.body} contentContainerStyle={[styles.content, { paddingBottom: spacing[4] + (selected ? insets.bottom : 0) }]} showsVerticalScrollIndicator={false}>
      {error ? <Card style={styles.error}>
        <View style={styles.errorRow}>
          <AlertCircle size={18} color={colors.destructive} />
          <AppText color={colors.destructive} style={styles.flex}>{error}</AppText>
        </View>
        {classifiedError?.action === 'login' ? <FeedbackInlineLoginButton destination={destination} /> : classifiedError?.action === 'none' ? null : <Button size="sm" variant="secondary" onPress={() => setAttempt(v=>v+1)}>重试</Button>}
      </Card> : null}
      {busy && <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel="正在读取反馈">
        <ActivityIndicator color={colors.primary} /><AppText color={colors.mutedForeground} variant="caption">正在读取…</AppText>
      </View>}
      {selected ? detail && <View style={styles.detail}>
        <View style={styles.summary}>
          <FeedbackTags item={detail} />
          <AppText style={styles.tabular} variant="caption">提交于 {new Date(detail.createdAt).getFullYear()}/{date(detail.createdAt)}</AppText>
        </View>
        <Card style={styles.detailCard}>
          <AppText style={styles.identity}>我的反馈</AppText>
          <ExamDetails item={detail} />
          <AppText style={styles.bodyText} color={colors.foreground} selectable>{detail.description}</AppText>
          {detail.attachments.length > 0 && <View style={styles.attachments}>
            <AppText style={styles.tabular} variant="caption">附图 · {detail.attachments.length} 张</AppText>
            <View style={styles.images}>{detail.attachments.map(image => <FeedbackImage key={image.id} url={image.url} multiple={detail.attachments.length > 1} />)}</View>
          </View>}
        </Card>
        <Card style={styles.detailCard}>
          <AppText style={styles.identity} color={colors.primary}>听你五个团队回复</AppText>
          {detail.replies.length > 0 ? detail.replies.map((reply, index) => <View key={reply.id} style={[styles.reply, index > 0 ? styles.replyDivider : null]}>
            <View style={styles.replyHeading}><AppText style={styles.tabular} variant="caption">{date(reply.createdAt)}</AppText></View>
            <AppText style={styles.bodyText} color={colors.foreground} selectable>{reply.text}</AppText>
          </View>) : <View style={styles.noReply}>
            <MessageCircle size={20} color={colors.mutedForeground} />
            <AppText style={styles.flex}>暂无回复，可稍后在这里查看。</AppText>
          </View>}
        </Card>
      </View> : <View style={styles.listSection}>
        {items.length > 0 && <Card style={styles.inbox}>
          {items.map((item, index) => {
            const latest = item.replies.at(-1);
            return <Pressable key={item.ticketNumber} accessibilityRole="button"
              accessibilityLabel={`${category[item.category] ?? '反馈'}，${status[item.status] ?? '待处理'}，${item.description}${item.unread ? '，有新回复' : ''}`}
              onPress={() => router.push({ pathname: '/info/[slug]', params: { slug: 'feedback', source: kind === 'opinion' ? 'profile' : kind, ticket: item.ticketNumber } })}
              style={({ pressed }) => [styles.record, index > 0 ? styles.recordDivider : null, pressed ? styles.pressed : null]}>
              <View style={styles.recordMain}>
                <FeedbackTags item={item} />
                <ExamDetails item={item} />
                <View style={{ gap: spacing[1] }}><AppText variant="caption">我的反馈</AppText><AppText style={styles.bodyText} color={colors.foreground} numberOfLines={2}>{item.description}</AppText></View>
                {latest && <View style={styles.replyPreview}>
                  <View style={styles.previewHeading}><AppText style={styles.identity} color={colors.primary}>团队回复</AppText>{item.unread && <AppText variant="caption" color={colors.primary}>· 新回复</AppText>}</View>
                  <AppText style={styles.bodyText} color={colors.foreground} numberOfLines={2}>{latest.text}</AppText>
                </View>}
                <View style={styles.row}>
                  <AppText style={styles.tabular} variant="caption">{date(item.createdAt)}</AppText>
                  <ChevronRight size={16} color="#c7c7cc" />
                </View>
              </View>
            </Pressable>;
          })}
        </Card>}
        {cursor && <Button textColor={colors.primary} variant="ghost" disabled={busy} onPress={()=>setPage(cursor)}>查看更多</Button>}
      </View>}
    </ScrollView>
    {!selected && <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}><Button size="lg" leading={<Plus size={18} color={colors.primaryForeground} />} onPress={() => router.push({pathname:'/info/[slug]',params:{slug:'feedback',compose:'1',source:kind === 'opinion' ? 'profile' : kind}})}>提交反馈</Button></View>}
  </Screen>;
}
const styles = StyleSheet.create({
  identity: { fontSize: 14, fontWeight: '600', lineHeight: 21 },
  bodyText: { fontSize: 15, lineHeight: 24 },
  tabular: { fontVariant: ['tabular-nums'] },
  imageModal: { flex: 1, backgroundColor: 'rgba(11, 13, 18, 0.96)', gap: spacing[3] },
  imageModalBar: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  imageClosePill: { backgroundColor: 'rgba(255, 255, 255, 0.16)', borderColor: 'rgba(255, 255, 255, 0.22)', borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.full, minHeight: 38, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  imageCloseText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  fullImage: { flex: 1, width: '100%' },
  stateFill: { flex: 1, justifyContent: 'center', paddingHorizontal: 18 },
  screen: { paddingHorizontal: 0, alignSelf: 'center', width: '100%', maxWidth: 696 },
  body: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 10, flexGrow: 1 },
  footer: { paddingHorizontal: 18, paddingTop: spacing[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: '#f2f2f7' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2], flexWrap: 'wrap' },
  category: { flexShrink: 1 },
  listSection: { gap: spacing[3] },
  inbox: { padding: 0, borderRadius: 20, backgroundColor: '#fff', overflow: 'hidden' },
  record: { flexDirection: 'row', gap: 11, paddingRight: 14, marginLeft: 16, paddingVertical: 12 },
  recordDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  recordIcon: { width: 34, height: 34, borderRadius: radii.md, backgroundColor: colors.primary08, alignItems: 'center', justifyContent: 'center' },
  recordMain: { flex: 1, minWidth: 0, gap: 6 },
  pressed: { opacity: 0.88, transform: [{ scale: motion.pressScale }] },
  replyPreview: { backgroundColor: colors.primary08, borderRadius: 12, paddingHorizontal: spacing[3], paddingVertical: spacing[2], gap: spacing[1] },
  previewHeading: { flexDirection: 'row', gap: spacing[2], alignItems: 'center', flexWrap: 'wrap' },
  detail: { gap: spacing[4] },
  summary: { gap: spacing[2], marginBottom: spacing[1] },
  detailCard: { borderRadius: 20, backgroundColor: '#fff', gap: 16 },
  reply: { gap: spacing[3] },
  replyHeading: { gap: spacing[1] },
  replyDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[4] },
  noReply: { backgroundColor: '#f5f5f7', borderRadius: 16, padding: spacing[4], flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  attachments: { gap: spacing[2], marginTop: spacing[1] },
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  image: { borderRadius: radii.sm, backgroundColor: colors.muted },
  singleImage: { width: '100%', maxHeight: 320, minHeight: 80 },
  thumbnail: { width: 120, height: 96 },
  imageUnavailable: { padding: spacing[3], backgroundColor: colors.muted, borderRadius: radii.sm, justifyContent: 'center', alignItems: 'center' },
  loading: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing[2], paddingVertical: spacing[5] },
  error: { alignItems: 'flex-start', backgroundColor: '#fff', borderColor: 'rgba(215, 0, 21, 0.22)', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, gap: spacing[2.5], marginBottom: spacing[4] },
  errorRow: { alignItems: 'center', flexDirection: 'row', gap: spacing[2], width: '100%' },
});

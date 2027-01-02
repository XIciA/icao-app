import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useLocalBack } from '@/components/navigation/useLocalBack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import type { CollaborationMedia, CollaborationQuestion, CollaborationStudyCatalog, TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText, Screen } from '@/components/ui';
import { BookOpen, ChevronRight, RefreshCw } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { PhotoShade } from '@/components/visual/PhotoShade';
import { colors, spacing } from '@/theme';
import { getEmbeddedQuestionBanks } from '@/features/question-bank/data/repository.native';
import { bankAbilities, bankUnit, categoryArt } from '@/features/question-bank/lib/catalog-browser';
import { QuestionBankCatalog } from '@/features/question-bank/components/QuestionBankCatalog.native';
import { QuestionBankStudyScreen } from '@/features/question-bank/components/QuestionBankStudyScreen.native';
import { clientVisibleSignedResourceUrl } from '@/features/question-bank/platform/remote-resource-service.native';
import type { QuestionBankCategory, QuestionBankDataset, QuestionBankId, QuestionBankStudyPackage, QuestionBankTopic } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { collaborationRequest } from './client';
import { studentColor } from './TeachingCalendarMarker';
import { TeachingEmptyState } from './TeachingEmptyState';
import { sharedCatalogDatasets, sharedCatalogProgress, sharedStudyPackage } from './shared-study-adapter';

const BANK_COVER_ARTWORK: Record<QuestionBankId, string> = {
  listening: 'listening-10-english',
  sentences900: 'sentences-4',
  radiotelephony: 'atc-special',
  storytelling: 'story-pilot',
  opi: 'opi-weather',
};

function bankCoverArtworkId(bank: QuestionBankDataset): string {
  return BANK_COVER_ARTWORK[bank.id] ?? bank.categories.map(categoryArt).find(Boolean) ?? '';
}

function formatSyncTime(value: string) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  return parsed.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function StudentSpaceLoginState({ title, actionLabel, studentId }: { title: string; actionLabel?: string; studentId: string }) {
  const login = useLoginEntry();
  return <TeachingEmptyState title={title} icon={RefreshCw} actionLabel={actionLabel ?? '重新登录'} onAction={() => login(`/teaching?view=space&studentId=${encodeURIComponent(studentId)}`)} />;
}

type SharedBankCardStats = {
  bank: QuestionBankDataset;
  artId: string;
  unit: string;
  total: number;
  completed: number;
  recorded: number;
  pct: number;
  ability: string;
};

type SpacePage = { questions: CollaborationQuestion[]; total: number; nextOffset: number | null; syncedAt: string };
type StudentSpaceProps = { dashboard: TeachingDashboard; studentId: string; onBack: () => void; onRefresh: () => Promise<void> };
export function TeachingStudentSpace(props: StudentSpaceProps) {
  return <StudentSpace key={`${props.dashboard.profile?.userId ?? ''}:${props.studentId}`} {...props} />;
}
function StudentSpace({ dashboard, studentId, onBack, onRefresh }: StudentSpaceProps) {
  const wide = isWideLayout(useAppViewportDimensions().width);
  const [catalog, setCatalog] = useState<CollaborationStudyCatalog<QuestionBankDataset>>();
  const [bankId, setBankId] = useState<string>();
  const [selectedTopic, setSelectedTopic] = useState<{ category: QuestionBankCategory; topic: QuestionBankTopic }>();
  const [studyPackage, setStudyPackage] = useState<QuestionBankStudyPackage>();
  const [catalogBusy, setCatalogBusy] = useState(false); const [catalogError, setCatalogError] = useState<unknown>(undefined);
  const [topicBusy, setTopicBusy] = useState(false); const [topicError, setTopicError] = useState<unknown>(undefined);
  const [retry, setRetry] = useState(0);
  const busy = catalogBusy || Boolean(selectedTopic && topicBusy);
  const failureError = (selectedTopic ? topicError : undefined) ?? catalogError;
  const failed = failureError !== undefined;
  const relation = dashboard.relations.find(row => row.studentId === studentId);
  const rosterIds = useMemo(() => dashboard.relations.map(row => row.studentId), [dashboard.relations]);
  const datasets = useMemo(() => catalog ? sharedCatalogDatasets(catalog, getEmbeddedQuestionBanks()) : [], [catalog]);
  const dataset = datasets.find(bank => bank.id === bankId);
  const progress = useMemo(() => dataset ? sharedCatalogProgress(dataset, catalog?.banks.find(bank => bank.dataset.id === bankId)?.progress ?? {}) : {}, [dataset, catalog, bankId]);
  const bankStats = useMemo<SharedBankCardStats[]>(() => datasets.map(bank => {
    const entry = catalog?.banks.find(item => item.dataset.id === bank.id);
    const states = Object.values(entry?.progress ?? {});
    const total = bank.declaredCardCount;
    const completed = total > 0 ? Math.min(total, states.filter(item => item?.completed).length) : 0;
    const recorded = states.filter(item => item?.recorded).length;
    const pct = total > 0 ? Math.min(100, Math.round((completed * 100) / total)) : 0;
    return {
      bank,
      artId: bankCoverArtworkId(bank),
      unit: bankUnit(bank),
      total,
      completed,
      recorded,
      pct,
      ability: bankAbilities[bank.id] ?? bank.description,
    };
  }), [catalog, datasets]);
  useEffect(() => {
    if (!relation?.sharedAt) return;
    let active = true; setCatalogBusy(true); setCatalogError(undefined);
    void collaborationRequest<CollaborationStudyCatalog<QuestionBankDataset>>(`/space/${encodeURIComponent(studentId)}/catalog`)
      .then(result => { if (active) setCatalog(result); }).catch((error) => { if (active) setCatalogError(error ?? new Error('student_space_catalog_failed')); }).finally(() => { if (active) setCatalogBusy(false); });
    return () => { active = false; };
  }, [studentId, relation?.sharedAt, retry]);
  useEffect(() => {
    if (!dataset || !selectedTopic || !catalog) return;
    let active = true; setTopicBusy(true); setTopicError(undefined); setStudyPackage(undefined);
    async function loadTopic() {
      const questions: CollaborationQuestion[] = []; let offset: number | null = 0;
      while (offset !== null && active) {
        const result: SpacePage = await collaborationRequest(`/space/${encodeURIComponent(studentId)}?bankId=${encodeURIComponent(dataset!.id)}&categoryId=${encodeURIComponent(selectedTopic!.category.id)}&topicId=${encodeURIComponent(selectedTopic!.topic.id)}&offset=${offset}`);
        if (!active) return;
        if (result.syncedAt !== catalog!.syncedAt) {
          const refreshed = await collaborationRequest<CollaborationStudyCatalog<QuestionBankDataset>>(`/space/${encodeURIComponent(studentId)}/catalog`);
          if (active) setCatalog(refreshed);
          return;
        }
        questions.push(...result.questions); offset = result.nextOffset;
      }
      if (!active) return;
      const next = sharedStudyPackage(dataset!, selectedTopic!.category, selectedTopic!.topic, questions, studentId, catalog!.syncedAt);
      const recordings: Record<string, RecordingAsset> = {};
      for (const question of questions.filter(question => question.recordingIds.length)) {
        recordings[question.cardId] = { id: question.recordingIds[0], cardId: question.cardId, sessionId: next.id,
          uri: '', durationMillis: 0, mimeType: 'audio/webm', format: 'webm', byteSize: 0, createdAt: question.updatedAt, storageKind: 'web-blob',
          resolvePlayback: async () => {
            // Older shares may include removed recordings. The newest readable
            // shared take remains playable without blocking this question group.
            for (const id of question.recordingIds) {
              try {
                const media = await collaborationRequest<CollaborationMedia>(`/media/${encodeURIComponent(id)}`);
                if (!media.url || !media.mimeType.startsWith('audio/')) continue;
                return { id: media.id, cardId: question.cardId, sessionId: next.id, uri: clientVisibleSignedResourceUrl(media.url), durationMillis: media.durationMillis,
                  mimeType: media.mimeType, format: media.mimeType.includes('wav') ? 'wav' : media.mimeType.includes('ogg') ? 'ogg' : media.mimeType.includes('mp4') ? 'm4a' : 'webm', byteSize: 0, createdAt: question.updatedAt, storageKind: 'web-blob' };
              } catch { /* Try another take that was explicitly included in this share. */ }
            }
            throw new Error('shared_recording_unavailable');
          },
        };
      }
      next.readOnlySnapshot!.recordings = recordings;
      next.readOnlySnapshot!.resolveAsset = async (path, cardId) => {
        const question = questions.find(entry => (!cardId || entry.cardId === cardId) && (entry.audio === path || entry.image === path || entry.materials?.some(material => material.image === path) || entry.sourceCard?.audio === path || entry.sourceCard?.image === path));
        if (!question) throw new Error('shared_resource_not_found');
        const value = await collaborationRequest<{ url: string }>(`/space/${encodeURIComponent(studentId)}/resource?bankId=${encodeURIComponent(question.bankId)}&cardId=${encodeURIComponent(question.cardId)}&path=${encodeURIComponent(path)}`);
        return clientVisibleSignedResourceUrl(value.url);
      };
      if (active) setStudyPackage(next);
    }
    void loadTopic().catch((error) => { if (active) setTopicError(error ?? new Error('student_space_topic_failed')); }).finally(() => { if (active) setTopicBusy(false); });
    return () => { active = false; };
  }, [dataset, selectedTopic, catalog, studentId, retry]);
  const selectBank = useCallback((id: string) => { setBankId(id); setSelectedTopic(undefined); setStudyPackage(undefined); setTopicBusy(false); setTopicError(undefined); }, []);
  const returnToBanks = useCallback(() => setBankId(undefined), []);
  const openTopic = useCallback((category: QuestionBankCategory, topic: QuestionBankTopic) => setSelectedTopic({ category, topic }), []);
  const sharedSource = useMemo(() => ({ datasets, progress, onBack: returnToBanks, onSelectBank: selectBank, onOpenTopic: openTopic }), [datasets, progress, returnToBanks, selectBank, openTopic]);
  const back = useLocalBack(Boolean(selectedTopic || (bankId && !dataset)), () => { if (selectedTopic) { setSelectedTopic(undefined); setStudyPackage(undefined); setTopicBusy(false); setTopicError(undefined); } else if (bankId) setBankId(undefined); else onBack(); }, selectedTopic ? 'topic' : bankId);
  if (!relation?.sharedAt) return <Screen header={<TopBar title="学生学习空间" onBack={onBack} />}><TeachingEmptyState title="学生尚未共享学习" icon={BookOpen} actionLabel="刷新" onAction={() => { void onRefresh().catch(error => Alert.alert('未能刷新', formatInlineRequestError(error, '请稍后重试') || '请稍后重试')); }} /></Screen>;
  if (busy || failed) {
    if (busy) return <Screen header={<TopBar title={selectedTopic?.topic.name ?? '学生学习空间'} onBack={back} />} contentStyle={styles.state}><ActivityIndicator color={colors.primary} /></Screen>;
    const classified = classifyRequestError(failureError);
    const title = classified.category === 'unknown' ? '暂时无法加载' : classified.title;
    const actionLabel = requestErrorActionLabel(classified.action, '重试');
    return (
      <Screen header={<TopBar title={selectedTopic?.topic.name ?? '学生学习空间'} onBack={back} />} contentStyle={styles.state}>
        {classified.action === 'login'
          ? <StudentSpaceLoginState title={title} actionLabel={actionLabel} studentId={studentId} />
          : <TeachingEmptyState
            title={title}
            icon={RefreshCw}
            actionLabel={classified.action === 'none' ? undefined : actionLabel}
            onAction={classified.action === 'none' ? undefined : () => setRetry(n => n + 1)}
          />}
      </Screen>
    );
  }
  if (studyPackage) return studyPackage.items.length ? <QuestionBankStudyScreen key={studyPackage.id} studyPackage={studyPackage} onReturn={back} returnLabel="返回学生题库" /> : <Screen header={<TopBar title={selectedTopic?.topic.name ?? '学生学习空间'} onBack={back} />}><TeachingEmptyState title="暂无共享题目" icon={BookOpen} /></Screen>;
  if (dataset) return <QuestionBankCatalog dataset={dataset} sharedSource={sharedSource} />;
  if (!catalog) return <Screen header={<TopBar title="学生学习空间" onBack={onBack} />} contentStyle={styles.state}><ActivityIndicator color={colors.primary} /></Screen>;
  const title = `${relation.name}的学习空间`;
  const subtitle = `同步于 ${formatSyncTime(catalog.syncedAt)}`;
  if (!datasets.length) {
    return (
      <Screen header={<TopBar title={title} onBack={onBack} />} contentStyle={styles.state}>
        <TeachingEmptyState
          icon={BookOpen}
          title="暂无共享题目"
          description={`${subtitle}。学员练习并再次同步后，可刷新查看。`}
          actionLabel="刷新"
          onAction={() => setRetry(n => n + 1)}
        />
      </Screen>
    );
  }

  const accent = studentColor(studentId, rosterIds.length ? rosterIds : [studentId]);
  const totalShared = bankStats.reduce((sum, item) => sum + item.total, 0);
  const totalCompleted = bankStats.reduce((sum, item) => sum + item.completed, 0);
  const rows: SharedBankCardStats[][] = [];
  if (wide) {
    for (let i = 0; i < bankStats.length; i += 2) rows.push(bankStats.slice(i, i + 2));
  }

  const refreshButton = <Pressable
    accessibilityRole="button"
    accessibilityLabel="刷新学习空间"
    hitSlop={8}
    onPress={() => setRetry(n => n + 1)}
    style={({ pressed }) => [styles.refreshCircle, pressed && styles.pressed]}
  >
    <GlassSurface />
    <RefreshCw size={18} color={colors.foreground} strokeWidth={1.8} />
  </Pressable>;

  const renderBankCard = (item: SharedBankCardStats) => {
    const { bank, artId, unit, total, completed, recorded, pct, ability } = item;
    const progressDetail = [
      `已练 ${completed} / ${total} ${unit}`,
      recorded > 0 ? `${recorded} 条录音` : bank.categories.length > 0 ? `${bank.categories.length} ${bank.categoryUnit}` : '',
    ].filter(Boolean).join(' · ');

    return (
      <Pressable
        key={bank.id}
        accessibilityRole="button"
        accessibilityLabel={`${bank.title}，共 ${total} ${unit}，已练 ${completed} ${unit}`}
        onPress={() => selectBank(bank.id)}
        style={({ pressed }) => [styles.bankCard, wide && styles.wideBankCard, pressed && styles.cardPressed]}
      >
        <View style={styles.cover}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {artId ? <Artwork id={artId} style={styles.coverImage} resizeMode="cover" /> : null}
            <PhotoShade tone="hotspot" />
          </View>
          <View style={styles.countBadge}>
            <AppText style={styles.countBadgeText}>{total} {unit}</AppText>
          </View>
          <View style={styles.coverCopy}>
            <AppText numberOfLines={1} style={styles.coverTitle}>{bank.title}</AppText>
            {ability ? <AppText numberOfLines={1} style={styles.coverSub}>{ability}</AppText> : null}
          </View>
        </View>
        <View style={styles.cardFooter}>
          <View style={styles.footerTop}>
            <AppText numberOfLines={1} style={styles.footerDetail}>{progressDetail}</AppText>
            <View style={styles.footerRight}>
              <AppText style={[styles.footerPct, pct > 0 && styles.footerPctActive]}>{pct}%</AppText>
              <ChevronRight size={15} color="#c7c7cc" strokeWidth={2} />
            </View>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <Screen scroll header={<TopBar title={title} onBack={onBack} right={refreshButton} />} contentStyle={wide ? styles.widePage : styles.page}>
      <View style={styles.summaryCard}>
        <View style={styles.summaryTop}>
          <View style={[styles.avatar, { backgroundColor: `${accent}24` }]}>
            <AppText style={[styles.avatarText, { color: accent }]}>{Array.from(relation.name)[0] ?? '学'}</AppText>
          </View>
          <View style={styles.summaryCopy}>
            <View style={styles.summaryNameRow}>
              <AppText numberOfLines={1} style={styles.summaryName}>{relation.name}</AppText>
              <View style={styles.readonlyPill}><AppText style={styles.readonlyPillText}>只读查看</AppText></View>
            </View>
            <AppText numberOfLines={1} style={styles.summarySync}>{subtitle}</AppText>
          </View>
        </View>
        <View style={styles.divider} />
        <View style={styles.metrics}>
          {[
            { label: '共享题库', value: bankStats.length },
            { label: '共享题目', value: totalShared },
            { label: '已练题目', value: totalCompleted },
          ].map((metric, index) => (
            <View key={metric.label} style={styles.metric}>
              {index > 0 ? <View style={styles.metricSep} /> : null}
              <AppText style={styles.metricValue}>{metric.value}</AppText>
              <AppText style={styles.metricLabel}>{metric.label}</AppText>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.sectionBlock}>
        <View style={styles.sectionHead}>
          <AppText style={styles.sectionTitle}>共享题库</AppText>
          <AppText style={styles.sectionMeta}>{bankStats.length} 个题库</AppText>
        </View>
        {wide ? (
          <View style={styles.gridRows}>
            {rows.map((pair, rowIndex) => (
              <View key={rowIndex} style={styles.gridRow}>
                {pair.map(renderBankCard)}
                {pair.length === 1 ? <View style={styles.gridSpacer} /> : null}
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.cardList}>
            {bankStats.map(renderBankCard)}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing[4] },
  page: { width: '100%', maxWidth: 696, alignSelf: 'center', paddingTop: 8, paddingBottom: 48, gap: 22 },
  widePage: { width: '100%', maxWidth: 976, alignSelf: 'center', paddingTop: 10, paddingBottom: 56, gap: 26 },
  refreshCircle: { ...glassShell, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.72, transform: [{ scale: 0.972 }] },
  summaryCard: { borderRadius: 20, backgroundColor: colors.secondary, overflow: 'hidden' },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 15, paddingBottom: 13 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700' },
  summaryCopy: { flex: 1, minWidth: 0, gap: 2 },
  summaryNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  summaryName: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.25, color: colors.foreground, flexShrink: 1 },
  readonlyPill: { paddingHorizontal: 8, minHeight: 22, borderRadius: 99, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(60, 60, 67, 0.08)' },
  readonlyPillText: { fontSize: 11.5, lineHeight: 15, fontWeight: '500', color: colors.mutedForeground },
  summarySync: { fontSize: 12.5, lineHeight: 17, color: colors.mutedForeground, fontVariant: ['tabular-nums'] },
  divider: { marginHorizontal: 16, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60, 60, 67, 0.12)' },
  metrics: { flexDirection: 'row', paddingVertical: 11, paddingHorizontal: 8 },
  metric: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  metricSep: { position: 'absolute', left: 0, top: '18%', bottom: '18%', width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60, 60, 67, 0.12)' },
  metricValue: { fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.5, color: colors.foreground, fontVariant: ['tabular-nums'] },
  metricLabel: { fontSize: 12, lineHeight: 16, color: colors.tertiary },
  sectionBlock: { gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.46, color: colors.foreground },
  sectionMeta: { fontSize: 13, lineHeight: 18, color: colors.tertiary, fontVariant: ['tabular-nums'] },
  cardList: { gap: 14 },
  gridRows: { gap: 16 },
  gridRow: { flexDirection: 'row', gap: 16 },
  gridSpacer: { flex: 1 },
  bankCard: { borderRadius: 20, overflow: 'hidden', backgroundColor: colors.secondary },
  wideBankCard: { flex: 1, minWidth: 0 },
  cardPressed: { opacity: 0.88, transform: [{ scale: 0.985 }] },
  cover: { aspectRatio: 16 / 10, minHeight: 156, backgroundColor: '#1c2a3a', justifyContent: 'flex-end', paddingHorizontal: 16, paddingVertical: 14, overflow: 'hidden' },
  coverImage: { width: '100%', height: '100%' },
  countBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: 'rgba(14, 20, 34, 0.62)', borderWidth: 0.5, borderColor: 'rgba(255, 255, 255, 0.22)', borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4 },
  countBadgeText: { color: '#ffffff', fontSize: 12, lineHeight: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  coverCopy: { gap: 3 },
  coverTitle: { color: '#ffffff', fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.44, textShadowColor: 'rgba(0, 0, 0, 0.28)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  coverSub: { color: 'rgba(255, 255, 255, 0.86)', fontSize: 12.5, lineHeight: 17, fontWeight: '500', textShadowColor: 'rgba(0, 0, 0, 0.24)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  cardFooter: { paddingHorizontal: 15, paddingVertical: 12, gap: 8 },
  footerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  footerDetail: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18, color: colors.mutedForeground, fontVariant: ['tabular-nums'] },
  footerRight: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 },
  footerPct: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.tertiary, fontVariant: ['tabular-nums'] },
  footerPctActive: { color: colors.primary },
  progressTrack: { height: 4, borderRadius: 99, backgroundColor: 'rgba(60, 60, 67, 0.10)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 99, backgroundColor: colors.primary },
});

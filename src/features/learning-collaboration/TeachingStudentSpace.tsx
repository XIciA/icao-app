import { useLocalBack } from '@/components/navigation/useLocalBack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet } from 'react-native';
import type { CollaborationMedia, CollaborationQuestion, CollaborationStudyCatalog, TeachingDashboard } from '@icao/contracts/learning-collaboration';
import { TopBar } from '@/components/navigation/TopBar';
import { Screen } from '@/components/ui';
import { ArrowLeft, BookOpen, RefreshCw } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import { QuestionBankHome } from '@/components/screens/TabPlaceholderScreen.native';
import { studyDatasetIcons } from '@/features/profile/StudyBankIcon';
import { getEmbeddedQuestionBanks } from '@/features/question-bank/data/repository.native';
import { QuestionBankCatalog } from '@/features/question-bank/components/QuestionBankCatalog.native';
import { QuestionBankStudyScreen } from '@/features/question-bank/components/QuestionBankStudyScreen.native';
import { clientVisibleSignedResourceUrl } from '@/features/question-bank/platform/remote-resource-service.native';
import type { QuestionBankCategory, QuestionBankDataset, QuestionBankStudyPackage, QuestionBankTopic } from '@/features/question-bank/types';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { classifyRequestError, formatInlineRequestError, requestErrorActionLabel } from '@/platform/request-error';
import { collaborationRequest } from './client';
import { TeachingEmptyState } from './TeachingEmptyState';
import { sharedCatalogDatasets, sharedCatalogProgress, sharedStudyPackage } from './shared-study-adapter';

function StudentSpaceLoginState({ title, actionLabel, studentId }: { title: string; actionLabel?: string; studentId: string }) {
  const login = useLoginEntry();
  return <TeachingEmptyState title={title} icon={RefreshCw} actionLabel={actionLabel ?? '重新登录'} onAction={() => login(`/teaching?view=space&studentId=${encodeURIComponent(studentId)}`)} />;
}

type SpacePage = { questions: CollaborationQuestion[]; total: number; nextOffset: number | null; syncedAt: string };
type StudentSpaceProps = { dashboard: TeachingDashboard; studentId: string; onBack: () => void; onRefresh: () => Promise<void> };
export function TeachingStudentSpace(props: StudentSpaceProps) {
  return <StudentSpace key={`${props.dashboard.profile?.userId ?? ''}:${props.studentId}`} {...props} />;
}
function StudentSpace({ dashboard, studentId, onBack, onRefresh }: StudentSpaceProps) {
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
  const datasets = useMemo(() => catalog ? sharedCatalogDatasets(catalog, getEmbeddedQuestionBanks()) : [], [catalog]);
  const dataset = datasets.find(bank => bank.id === bankId);
  const progress = useMemo(() => dataset ? sharedCatalogProgress(dataset, catalog?.banks.find(bank => bank.dataset.id === bankId)?.progress ?? {}) : {}, [dataset, catalog, bankId]);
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
  const back = useLocalBack(Boolean(bankId || selectedTopic), () => { if (selectedTopic) { setSelectedTopic(undefined); setStudyPackage(undefined); setTopicBusy(false); setTopicError(undefined); } else if (bankId) setBankId(undefined); else onBack(); }, selectedTopic ? 'topic' : bankId);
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
  const subtitle = `同步于 ${new Date(catalog.syncedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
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
  return <QuestionBankHome shared title={title} subtitle={subtitle} headerLeading={<Pressable accessibilityRole="button" accessibilityLabel="返回" onPress={onBack} style={styles.back}><ArrowLeft size={22} color={colors.foreground} /></Pressable>} entries={datasets.map(bank => ({ slug: bank.id, title: bank.title, description: bank.description, meta: bank.summary, icon: studyDatasetIcons[bank.icon], enabled: true }))} onEntryPress={entry => selectBank(entry.slug)} />;
}
const styles = StyleSheet.create({ state: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing[4] }, back: { minWidth: 44, minHeight: 44, justifyContent: 'center' } });

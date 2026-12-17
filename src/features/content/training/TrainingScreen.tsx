import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, View } from 'react-native';
import { EmptyState, InlineLoadingState } from '@/components/states/EmptyState';
import { useAuth } from '@/features/auth/AuthProvider';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen } from '@/components/ui';
import { BookMarked, ChevronRight, Compass, Plane, RadioTower, RefreshCw, Route } from '@/components/ui/icons';
import { colors } from '@/theme';
import { syncTrainingProgress } from '@/features/learning-collaboration/training-sync';
import { trainingTopics, type TrainingTopic } from './catalog';
import { readPhrasePosition, readTrainingProgress, type PhrasePosition, type TrainingProgress } from './progress';
import { subscribeTrainingReset, trainingResetEpoch } from './training-storage';
import { readSessions, type Round } from './sessions';
import { TrainingPractice } from './TrainingPractice';
import { Meter, s } from './TrainingUI';

export function TrainingScreen() {
  const { topicId } = useLocalSearchParams<{ topicId?: string }>();
  return <TrainingEntry topicId={topicId} />;
}

export function TrainingEntry({ topicId }: { topicId?: string }) {
  const { account } = useAuth();
  const owner = account?.accountId ?? 'guest';
  const reset = useSyncExternalStore(subscribeTrainingReset, () => trainingResetEpoch(owner), () => 0);
  return <TrainingWorkspace key={`${owner}:${reset}:${topicId ?? ''}`} owner={owner} topicId={topicId} />;
}

const icons = [RadioTower, Plane, Compass, Route, BookMarked];
const tints = [colors.primary, colors.answerCorrect, '#5856D6', colors.accent, colors.destructive];

function TrainingWorkspace({ owner, topicId }: { owner: string; topicId?: string }) {
  const router = useRouter();
  const [topic, setTopic] = useState(() => trainingTopics.find(t => t.id === topicId));
  const [marks, setMarks] = useState<TrainingProgress>({});
  const [saved, setSaved] = useState<Record<string, Round>>({});
  const [phrase, setPhrase] = useState<PhrasePosition>();
  const [ready, setReady] = useState(false);
  const [focused, setFocused] = useState(true);
  const [error, setError] = useState(false);
  const [offline, setOffline] = useState(false);
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  useEffect(() => {
    if (!focused) return;
    let active = true;
    setError(false);
    void Promise.all([readTrainingProgress(owner), readSessions(owner), readPhrasePosition(owner)])
      .then(async ([local, sessions, position]) => {
        if (!active) return;
        setSaved(sessions); setPhrase(position); setMarks(local); setReady(true);
        try {
          const latest = await syncTrainingProgress(owner);
          if (active) {
            setMarks(current => {
              const merged = { ...current };
              for (const [id, value] of Object.entries(latest)) {
                if (!merged[id] || Date.parse(merged[id].updatedAt) <= Date.parse(value.updatedAt)) merged[id] = value;
              }
              return merged;
            });
            setOffline(false);
          }
        } catch { if (active) setOffline(true); }
      }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [owner, reload, focused]);

  const home = () => {
    if (topicId) {
      if (router.canGoBack()) router.back();
      else router.replace('/content/training');
      return;
    }
    setTopic(undefined);
    setReload(n => n + 1);
  };
  const retry = () => setReload(n => n + 1);
  if (topic && ready) return <TrainingPractice key={topic.id} owner={owner} topic={topic}
    marks={marks} focused={focused} onSaved={setMarks} onBack={home} initial={saved[topic.id]}
    position={topic.kind === 'phrases' ? phrase : undefined} offline={offline} retry={retry} />;

  const open = (item: TrainingTopic) => item.kind === 'phrases' ? router.push('/emergency-phrases') : setTopic(item);
  return <Screen canvas={colors.grouped} scroll header={<TopBar title="专项训练" onBack={topicId ? home : () => router.dismissTo('/teaching')} />} contentStyle={s.page}>
    {error ? <EmptyState icon={RefreshCw} tone="red" title="暂时无法读取练习记录" actionLabel="重新加载" onAction={retry} />
      : !ready ? <InlineLoadingState label="正在读取练习记录" />
      : <>
        {offline && <Button variant="ghost" onPress={retry}>当前显示本机记录，点击重试同步</Button>}
        <AppText variant="groupTitle">听辨训练 · 模拟音频</AppText>
        <View style={s.list}>
          {trainingTopics.slice(0, 4).map((item, i) => <TopicRow key={item.id} {...{ item, i, marks, open }} saved={saved[item.id]} />)}
        </View>
        <AppText variant="groupTitle">词组训练 · 8 个主题</AppText>
        <View style={s.list}>
          <TopicRow item={trainingTopics[4]} i={4} marks={marks} open={open} saved={saved.phrases} />
        </View>
        <AppText variant="caption">已练包含所有自评记录。选择「待巩固」可以集中重练还没掌握的内容。</AppText>
      </>}
  </Screen>;
}

function TopicRow({ item, i, marks, open, saved }: {
  item: TrainingTopic; i: number; marks: TrainingProgress; open: (item: TrainingTopic) => void; saved?: Round;
}) {
  const learned = item.items.filter(entry => marks[entry.id]).length;
  const weak = item.items.filter(entry => marks[entry.id]?.understood === false).length;
  const Icon = icons[i];
  return <Pressable accessibilityRole="button" accessibilityLabel={`打开${item.name}`} onPress={() => open(item)}
    style={({ pressed }) => [s.row, s.line, i > 0 && i < 4 && s.separator, pressed && s.pressed]}>
    <View style={[s.icon, { backgroundColor: tints[i] }]}><Icon color={colors.card} size={22} /></View>
    <View style={s.stack}>
      <AppText variant="cardTitle">{item.name}</AppText>
      <AppText variant="caption">{item.description}</AppText>
      {!!learned && <Meter done={learned} total={item.items.length} />}
      {!!weak && <AppText variant="caption" color={colors.accent}>{weak} 条待巩固</AppText>}
    </View>
    <View>
      <AppText variant="caption">{learned} / {item.items.length}</AppText>
      {!!saved && <AppText variant="caption" color={colors.primary}>继续练习</AppText>}
    </View>
    <ChevronRight color={colors.tertiary} size={16} />
  </Pressable>;
}

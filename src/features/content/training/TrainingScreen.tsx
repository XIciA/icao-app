import { useRouter } from 'expo-router';
import { Asset } from 'expo-asset';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthProvider';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { ArrowUpRight, BookMarked, CheckCircle2, Radio } from '@/components/ui/icons';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { colors, radii, spacing } from '@/theme';
import { trainingAudioAssets } from './audio-assets';
import { trainingTopics, type TrainingTopic } from './catalog';
import { readTrainingProgress, saveTrainingMark, type TrainingProgress } from './progress';

export function TrainingScreen() {
  const { account } = useAuth();
  const owner = account?.accountId ?? 'guest';
  return <TrainingWorkspace key={owner} owner={owner} />;
}

function TrainingWorkspace({ owner }: { owner: string }) {
  const router = useRouter();
  const [topic, setTopic] = useState<TrainingTopic>();
  const [marks, setMarks] = useState<TrainingProgress>({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setTopic(undefined); setMarks({}); setReady(false); setError(false);
    void readTrainingProgress(owner).then(next => { if (active) { setMarks(next); setReady(true); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [owner, reload]);
  if (topic) return <TrainingPractice key={`${owner}:${topic.id}`} owner={owner} topic={topic} marks={marks} onSaved={setMarks} onBack={() => setTopic(undefined)} />;
  return <Screen scroll header={<TopBar title="专项训练" onBack={() => router.dismissTo('/teaching')} />} contentStyle={styles.page}>
    <AppText color={colors.mutedForeground}>循序渐进，把每一个细节听清楚。</AppText>
    {error ? <Card style={styles.section}><AppText>练习记录暂未读取成功，请重试。</AppText><Button onPress={() => setReload(value => value + 1)}>重新加载</Button></Card> : !ready ? <ActivityIndicator color={colors.primary} accessibilityLabel="正在读取练习记录" /> :
      <View style={styles.grid}>{trainingTopics.map(item => {
        const learned = item.items.filter(entry => marks[entry.id]).length;
        const Icon = item.kind === 'phrases' ? BookMarked : Radio;
        return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`打开${item.name}`} onPress={() => item.kind === 'phrases' ? router.push('/emergency-phrases') : setTopic(item)} style={styles.tile}>
          <View style={styles.row}><View style={styles.icon}><Icon color={colors.primary} size={24} /></View><ArrowUpRight color={colors.mutedForeground} size={18} /></View>
          <AppText variant="cardTitle">{item.name}</AppText><AppText variant="caption">{item.description}</AppText>
          <AppText variant="caption" color={colors.mutedForeground}>{item.items.length} 条 · {item.kind === 'phrases' ? '短语练习' : '模拟音频'}{learned ? ` · 已练 ${learned}` : ''}</AppText>
        </Pressable>;
      })}</View>}
  </Screen>;
}

function TrainingPractice({ owner, topic, marks, onSaved, onBack }: {
  owner: string; topic: TrainingTopic; marks: TrainingProgress; onSaved: (next: TrainingProgress) => void; onBack: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);
  const [uri, setUri] = useState<string>();
  const [audioError, setAudioError] = useState(false);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const savingRef = useRef(false);
  const item = topic.items[index];
  const phrase = topic.kind === 'phrases';
  useEffect(() => {
    const request = ++generation.current;
    setUri(undefined); setAudioError(false); setRevealed(false);
    if (item.audioKey) void Asset.fromModule(trainingAudioAssets[item.audioKey]).downloadAsync()
      .then(asset => { if (generation.current === request) setUri(asset.localUri ?? asset.uri); })
      .catch(() => { if (generation.current === request) setAudioError(true); });
    return () => { generation.current = request + 1; };
  }, [item.id, item.audioKey, retry]);
  const mark = async (understood: boolean) => {
    if (savingRef.current) return;
    const request = generation.current;
    savingRef.current = true; setSaving(true);
    try {
      const next = await saveTrainingMark(owner, item.id, understood);
      if (request === generation.current) { onSaved(next); setRevealed(true); }
    } catch { if (request === generation.current) Alert.alert('未能保存', '本条练习尚未保存，请重试。'); }
    finally { savingRef.current = false; if (request === generation.current) setSaving(false); }
  };
  const learned = topic.items.filter(entry => marks[entry.id]).length;
  return <Screen scroll header={<TopBar title={topic.name} onBack={onBack} />} contentStyle={styles.page}>
    {complete ? <Card style={styles.section}><CheckCircle2 color={colors.successForeground} size={36} /><AppText variant="sectionTitle">本组练习已完成</AppText><AppText>已练 {learned} / {topic.items.length} 条</AppText><Button onPress={onBack}>返回专项训练</Button></Card> : <>
      <View style={styles.row}><AppText>{phrase ? '看中文，尝试说出英文' : '听辨练习 · 模拟音频'}</AppText><AppText>{index + 1} / {topic.items.length}</AppText></View>
      <Card style={styles.section}>
        {phrase ? <AppText variant="sectionTitle" style={styles.prompt}>{item.prompt}</AppText> : <StudyAudioPlayer key={item.id} label={topic.name} generatedAudio uri={uri} playbackKey={`training:${item.id}`} autoPlayRequest={1} resolving={!uri && !audioError} resourceError={audioError ? '音频未能加载，请重试' : undefined} onRetry={() => setRetry(value => value + 1)} />}
        {topic.id === 'procedure' ? <AppText variant="caption" color={colors.mutedForeground}>演示程序代码，仅用于字母与数字听辨。</AppText> : null}
        {revealed ? <><AppText style={styles.answer} variant="sectionTitle">{item.answer}</AppText><AppText color={colors.mutedForeground}>已标记：{marks[item.id]?.understood ? phrase ? '会了' : '听清了' : phrase ? '不会' : '没听清'}</AppText></> : <AppText variant="caption" color={colors.mutedForeground}>{phrase ? '回想英文后选择掌握情况' : '可以重听，再选择这次听辨情况'}</AppText>}
      </Card>
      {revealed ? <><View style={styles.actions}><Button style={styles.flex} disabled={index === 0} variant="outline" onPress={() => setIndex(value => value - 1)}>上一条</Button><Button style={styles.flex} onPress={() => index === topic.items.length - 1 ? setComplete(true) : setIndex(value => value + 1)}>{index === topic.items.length - 1 ? '完成练习' : '下一条'}</Button></View><Button variant="ghost" onPress={() => setRevealed(false)}>重新选择</Button></> : <View style={styles.actions}><Button style={styles.flex} variant="outline" disabled={saving} onPress={() => void mark(false)}>{saving ? '正在保存' : phrase ? '不会' : '没听清'}</Button><Button style={styles.flex} disabled={saving} onPress={() => void mark(true)}>{saving ? '正在保存' : phrase ? '会了' : '听清了'}</Button></View>}
    </>}
  </Screen>;
}

const styles = StyleSheet.create({
  page: { gap: spacing[5], paddingTop: spacing[5], paddingBottom: spacing[8] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  tile: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: radii.xxl, padding: spacing[4], gap: spacing[3], flexGrow: 1, flexBasis: '46%', minWidth: 144 },
  row: { alignItems: 'center', justifyContent: 'space-between', flexDirection: 'row', gap: spacing[2] },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary08, borderRadius: radii.xl },
  section: { gap: spacing[5] },
  prompt: { textAlign: 'center', paddingVertical: spacing[6] },
  answer: { textAlign: 'center' },
  actions: { flexDirection: 'row', gap: spacing[3] },
  flex: { flex: 1 },
});

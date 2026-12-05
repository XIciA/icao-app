import { Asset } from 'expo-asset';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthProvider';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { StudyAudioPlayer } from '@/features/question-bank/components/StudyAudioPlayer';
import { spacing } from '@/theme';
import phrases from './assets/emergency-phrases.json';
import { emergencyAudioAssets } from './emergency-audio-assets';
import { readTrainingProgress, saveTrainingMark, readPhrasePosition, savePhrasePosition, type TrainingProgress } from './progress';

export function EmergencyPhraseScreen() {
  const { account } = useAuth();
  return <PhraseWorkspace key={account?.accountId ?? 'guest'} owner={account?.accountId ?? 'guest'} />;
}

function PhraseWorkspace({ owner }: { owner: string }) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [listening, setListening] = useState(false);
  const [directory, setDirectory] = useState(false);
  const [marks, setMarks] = useState<TrainingProgress>({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uri, setUri] = useState<string>();
  const [audioError, setAudioError] = useState(false);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => {
    let active = true;
    void Promise.all([readTrainingProgress(owner), readPhrasePosition(owner)]).then(([next, position]) => {
      if (!active) return;
      setMarks(next);
      if (position) { const found = phrases.findIndex(p => p.id === position.id); if (found >= 0) setIndex(found); setRevealed(position.revealed); setExpanded(position.expanded); setListening(position.listening); }
      setReady(true); setError(false);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [owner, retry]);
  const item = phrases[index];
  useEffect(() => {
    let active = true; setUri(undefined); setAudioError(false);
    void Asset.fromModule(emergencyAudioAssets[item.id]).downloadAsync().then(a => { if (active) setUri(a.localUri ?? a.uri); }).catch(() => { if (active) setAudioError(true); });
    return () => { active = false; };
  }, [item.id, retry]);
  const persist = async (next = { id: item.id, revealed, expanded, listening }) => { await savePhrasePosition(owner, next); };
  const update = async (nextIndex: number, nextReveal = false) => {
    try { await persist({ id: phrases[nextIndex].id, revealed: nextReveal, expanded, listening }); setIndex(nextIndex); setRevealed(nextReveal); setDirectory(false); }
    catch { Alert.alert('未能保存位置', '请重试。'); }
  };
  const mark = async (understood: boolean) => {
    if (saving) return; setSaving(true);
    try { setMarks(await saveTrainingMark(owner, item.id, understood)); }
    catch { Alert.alert('未能保存', '请重试，本条掌握状态尚未保存。'); }
    finally { setSaving(false); }
  };
  const toggle = async (kind: 'revealed' | 'expanded' | 'listening') => {
    const next = { id: item.id, revealed, expanded, listening }; next[kind] = !next[kind];
    try { await persist(next); setRevealed(next.revealed); setExpanded(next.expanded); setListening(next.listening); }
    catch { Alert.alert('未能保存', '请重试。'); }
  };
  const openSentence = async (ref: typeof item.references[number]) => {
    try {
      await persist();
      router.push({ pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]', params: { bankId: 'sentences900', categoryId: ref.categoryId, topicId: ref.topicId, cardId: ref.cardId, returnTo: 'training' } });
    } catch { Alert.alert('未能保存位置', '请重试后进入原句。'); }
  };
  return <Screen scroll header={<TopBar title={directory ? '紧急情况词组目录' : '900句退阶练习'} onBack={() => directory ? setDirectory(false) : router.dismissTo('/content/training')} />} contentStyle={styles.page}>
    {!ready ? error ? <><AppText>学习记录暂未读取成功。</AppText><Button onPress={() => setRetry(n => n + 1)}>重新加载</Button></> : <ActivityIndicator accessibilityLabel="读取词组记录" /> : directory ? <>
      <AppText>共 {phrases.length} 个词组 · 保留原文8类主题</AppText>
      {phrases.map((p, i) => <Button key={p.id} variant="outline" onPress={() => void update(i)}>{p.en} · {p.cn}{marks[p.id] ? marks[p.id].understood ? ' ✓' : ' · 待巩固' : ''}</Button>)}
    </> : <>
      <View style={styles.row}><AppText variant="caption">{item.groups.join(' / ')}</AppText><AppText>{index + 1}/{phrases.length}</AppText></View>
      <View style={styles.row}><Button variant="ghost" onPress={() => void toggle('listening')}>{listening ? '切换看词记忆' : '切换听音辨义'}</Button><Button variant="ghost" onPress={() => setDirectory(true)}>词组目录</Button></View>
      <Card style={styles.card}>
        {!listening || revealed ? <AppText variant="pageTitle" style={styles.center}>{item.en}</AppText> : <AppText style={styles.center}>先听词组，想一想它的意思</AppText>}
        {focused ? <StudyAudioPlayer key={item.id} label="词组发音" generatedAudio uri={uri} playbackKey={`training:${item.id}`} resolving={!uri && !audioError} resourceError={audioError ? '词组音频暂不可用' : undefined} onRetry={() => setRetry(n => n + 1)} /> : null}
        {revealed ? <AppText variant="sectionTitle" style={styles.center}>{item.cn}</AppText> : null}
        <Button variant="ghost" onPress={() => void toggle('revealed')}>{revealed ? '隐藏释义' : listening ? '显示词组与释义' : '显示中文释义'}</Button>
      </Card>
      <AppText variant="caption">{marks[item.id] ? marks[item.id].understood ? '已标记：认识' : '已标记：待巩固' : '这个词组掌握得怎么样？'}</AppText>
      <View style={styles.row}><Button style={styles.flex} disabled={saving} variant="outline" onPress={() => void mark(false)}>待巩固</Button><Button style={styles.flex} disabled={saving} onPress={() => void mark(true)}>认识</Button></View>
      <Button variant="ghost" onPress={() => void toggle('expanded')}>{expanded ? '收起' : '展开'}对应的900句（{item.references.length}）</Button>
      {expanded ? item.references.map(ref => <Card key={ref.cardId} style={styles.card}><AppText variant="cardTitle">第{Number(ref.cardId.split('-').pop())}句</AppText><AppText>{ref.text}</AppText><Button variant="outline" onPress={() => void openSentence(ref)}>学习该句 ↗</Button></Card>) : null}
      <View style={styles.row}><Button style={styles.flex} disabled={index === 0} variant="outline" onPress={() => void update(index - 1)}>上一词组</Button><Button style={styles.flex} onPress={() => index + 1 < phrases.length ? void update(index + 1) : setDirectory(true)}>{index + 1 < phrases.length ? '下一词组' : '回到目录'}</Button></View>
    </>}
  </Screen>;
}
const styles = StyleSheet.create({ page: { gap: spacing[4], paddingVertical: spacing[5] }, card: { gap: spacing[4] }, row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[2], flexWrap: 'wrap' }, center: { textAlign: 'center', paddingVertical: spacing[3] }, flex: { flex: 1 } });

import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { TeachingTrainingSharing } from '@icao/contracts/learning-collaboration';
import { AppText, Button, Card } from '@/components/ui';
import { colors } from '@/theme';
import { getTrainingSharing, setTrainingSharing } from './training-sync';
import { topicLabels } from './training-labels';

export function TrainingSharing({ studentId, teacherId, name }: {
  studentId?: string; teacherId?: string; name?: string;
}) {
  const [result, setResult] = useState<TeachingTrainingSharing>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(false);
  const focused = useIsFocused();
  useEffect(() => {
    setResult(undefined);
    setError(false);
    if (!focused) return;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const id = ++revision;
      clearTimeout(timer);
      try {
        const data = await getTrainingSharing(studentId);
        if (revision !== id) return;
        if (teacherId && teacherId !== data.teacherId) throw new Error('relation_changed');
        setResult(data);
        setError(false);
        if (studentId) timer = setTimeout(() => void load(), 15000);
      } catch {
        if (revision === id) { setResult(undefined); setError(true); }
      }
    };
    void load();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void load();
      else { revision++; clearTimeout(timer); setResult(undefined); }
    });
    return () => { revision++; clearTimeout(timer); sub.remove(); };
  }, [studentId, teacherId, attempt, focused]);
  const change = async () => {
    if (pending.current || !teacherId || !result || studentId) return;
    pending.current = true;
    setBusy(true);
    try { setResult(await setTrainingSharing(teacherId, !result.enabled)); }
    catch { setError(true); }
    finally { setBusy(false); pending.current = false; }
  };
  return <Card style={{gap:12}}>
    <AppText variant="cardTitle">专项训练共享</AppText>
    {error ? <>
      <AppText color={colors.mutedForeground}>暂时无法确认共享状态，请重新读取。</AppText>
      <Button variant="outline" onPress={() => setAttempt(n=>n+1)}>重新读取</Button>
    </> : !result ? <AppText>正在读取共享状态…</AppText> : <>
      {studentId ? <AppText color={colors.mutedForeground}>{result.enabled ? '已授权查看训练汇总' : '学员暂未共享专项训练'}</AppText>
        : <AppText color={colors.mutedForeground}>仅向授课教师{name ? '「'+name+'」' : ''}共享各专项练习进度与待巩固项。可随时停止共享，不影响作业完成记录。</AppText>}
      {result.enabled && result.topics.map(t => <View key={t.topicId} style={{gap:4}}>
        <AppText variant="button">{topicLabels[t.topicId]} · 已练 {t.practiced} 条 · 待巩固 {t.weak} 条</AppText>
        {t.weakIds.length > 0 && <AppText color={colors.mutedForeground}>待巩固题号 {t.weakIds.map(id => Number(id.split('-').pop())+1).join('、')}</AppText>}
      </View>)}
      {!studentId && teacherId && <Button variant={result.enabled?'outline':'primary'} disabled={busy} onPress={() => void change()}>
        {busy?'保存中…':result.enabled?'停止共享专项训练':'同意并共享专项训练'}
      </Button>}
    </>}
  </Card>;
}

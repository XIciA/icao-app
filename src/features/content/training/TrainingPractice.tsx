import { useLocalBack } from '@/components/navigation/useLocalBack';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { CheckCircle2, ChevronRight } from '@/components/ui/icons';
import { colors } from '@/theme';
import phrases from './assets/emergency-phrases.json';
import type { TrainingTopic } from './catalog';
import { savePhrasePosition, saveTrainingMark, type PhrasePosition, type TrainingProgress } from './progress';
import { levels, makeRound, modes, saveSession, type Mode, type Round } from './sessions';
import { Choices, DrillAudio, Meter, s } from './TrainingUI';

const studyModes = ['中译英', '听音辨义', '看词记忆'] as const;
const themes = [...new Set(phrases.flatMap(item => item.groups))];
type StudyMode = typeof studyModes[number];
type Props = {
  owner: string; topic: TrainingTopic; marks: TrainingProgress; focused: boolean;
  onSaved: (marks: TrainingProgress) => void; onBack: () => void; initial?: Round;
  position?: PhrasePosition; offline: boolean; retry: () => void;
};

export function TrainingPractice({ owner, topic, marks, focused, onSaved, onBack, initial, position, offline, retry }: Props) {
  const router = useRouter();
  const phrase = topic.kind === 'phrases';
  const [round, setRound] = useState(() => {
    if (initial) return initial;
    const first = makeRound(topic, marks, '顺序');
    if (position) first.index = Math.max(0, first.ids.indexOf(position.id));
    return first;
  });
  const [study, setStudy] = useState<StudyMode>(() => position?.listening ? '听音辨义'
    : initial?.recall || !position ? '中译英' : '看词记忆');
  const [revealed, setRevealed] = useState(!!position?.revealed && position.id === round.ids[round.index]);
  const [expanded, setExpanded] = useState(position?.expanded ?? false);
  const [directory, setDirectory] = useState(false);
  const [complete, setComplete] = useState(false);
  const [played, setPlayed] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const back = useLocalBack(directory || topic.kind !== 'phrases' || saving, () => {
    if (busy.current) return;
    if (directory) setDirectory(false);
    else onBack();
  }, directory ? 'directory' : 'practice');
  const id = round.ids[round.index];
  const itemIndex = topic.items.findIndex(entry => entry.id === id);
  const item = topic.items[itemIndex];
  const info = phrase ? phrases[itemIndex] : undefined;
  const listening = !phrase || study === '听音辨义';
  const recall = phrase && study === '中译英';
  const answered = Object.values(round.answered);
  const weak = topic.items.filter(entry => marks[entry.id]?.understood === false);
  const level = round.level ?? 0;

  // Prevent a late save on one question from advancing or revealing another.
  async function run(work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try { await work(); }
    catch { Alert.alert('未能保存练习进度', '请检查本机存储空间后重试。'); }
    finally { busy.current = false; setSaving(false); }
  }

  async function persist(next: Round, show: boolean, mode = study, open = expanded) {
    const session = { ...next, recall: mode === '中译英' };
    await saveSession(owner, topic.id, session);
    if (phrase) await savePhrasePosition(owner, { id: next.ids[next.index], revealed: show, expanded: open, listening: mode === '听音辨义' });
    setRound(session);
    setStudy(mode);
    setExpanded(open);
    setRevealed(show);
  }

  const change = (next: Round, mode = study) => {
    if (!next.ids.length) { Alert.alert('暂无待巩固内容', '本次标记为未掌握的内容会出现在这里。'); return; }
    void run(async () => {
      await persist(next, false, mode, false);
      setDirectory(false);
      setComplete(false);
      setPlayed(false);
    });
  };

  const start = (order: Mode, nextLevel = level, group?: string) => change(makeRound(topic, marks, order, nextLevel, group));
  const mark = (understood: boolean) => void run(async () => {
    const next = await saveTrainingMark(owner, id, understood);
    onSaved(next);
    await persist({ ...round, answered: { ...round.answered, [id]: understood } }, true);
  });
  const advance = () => {
    if (round.index < round.ids.length - 1) change({ ...round, index: round.index + 1 });
    else void run(async () => {
      await saveSession(owner, topic.id);
      if (phrase) await savePhrasePosition(owner, { id: phrases[0].id, expanded: false, revealed: false, listening: study === '听音辨义' });
      setComplete(true);
    });
  };

  const title = directory ? '紧急情况词组目录' : phrase ? '900句退阶练习' : topic.name;
  const oneMore = !phrase && round.mode !== '待巩固' && level < levels.length - 1;
  return <Screen key={directory ? 'directory' : complete ? 'summary' : id} canvas={colors.grouped} scroll
    header={<TopBar title={title} onBack={back} />}
    contentStyle={s.page}>
    {offline && <Button variant="ghost" onPress={retry}>当前显示本机记录，点击重试同步</Button>}
    {directory ? <PhraseDirectory marks={marks} onStart={group => start('顺序', 0, group)}
      jump={(index, group) => change({ ...makeRound(topic, marks, '顺序', 0, group), index })} /> : complete ?
      <Card style={s.section}>
        <CheckCircle2 color={colors.successForeground} size={36} />
        <AppText variant="sectionTitle">本轮练习结束</AppText>
        <AppText>本轮自评 {answered.length} 条 · 已掌握 {answered.filter(Boolean).length} 条 · 待巩固 {answered.filter(v => !v).length} 条</AppText>
        <Meter done={answered.length} total={round.ids.length} />
        {!!weak.length && <Button disabled={saving} onPress={() => start('待巩固')}>复习本专项待巩固（{weak.length}）</Button>}
        {oneMore && <Button variant={weak.length ? 'outline' : 'primary'} onPress={() => start('顺序', level + 1)}>进入{levels[level + 1]}练习</Button>}
        <Button variant="outline" onPress={() => start('随机', level, round.group)}>随机再练一轮</Button>
        <Button variant="ghost" onPress={onBack}>返回专项训练</Button>
      </Card> : <>
      {phrase ? <Choices options={studyModes} value={study} change={mode => { if (mode !== study) change(round, mode); }} disabled={saving} /> :
        <Choices options={levels} value={round.mode === '待巩固' ? undefined : levels[level]} disabled={saving}
          change={value => { if (round.mode === '待巩固' || value !== levels[level]) start('顺序', levels.indexOf(value)); }} />}
      <View style={s.row}>
        <AppText style={s.flex} variant="widgetTitle">{info ? round.group ?? info.groups.join(' / ') : '听辨练习 · 模拟音频'}</AppText>
        {phrase && <Button size="sm" variant="ghost" disabled={saving} onPress={() => setDirectory(true)}>词组目录</Button>}
        <AppText variant="caption">{round.index + 1}/{round.ids.length}</AppText>
      </View>
      <Card style={s.section}>
        <Meter done={answered.length} total={round.ids.length} />
        {info && !listening && <AppText variant="sectionTitle" style={s.center}>{recall ? info.cn : info.en}</AppText>}
        {focused && <DrillAudio key={`${id}:${study}:${round.mode}`} id={id}
          name={phrase ? '词组发音' : topic.name} onPlayed={() => setPlayed(true)} />}
        {!revealed ? <AppText variant="caption" style={s.center}>{recall ? '听发音，试着跟读，再核对答案' :
          phrase ? '想一想这个词组的意思' : '听完后自评，可重复播放'}</AppText> :
          <View style={s.panel}>
            {(listening || recall) && <AppText variant="sectionTitle" style={s.center}>{item.answer}</AppText>}
            {info && !recall && <AppText style={s.center}>{info.cn}</AppText>}
            <AppText variant="caption" style={s.center}>{marks[id] ? '已标记：' +
              (marks[id].understood ? (phrase ? '认识' : '听清了') : (phrase ? '待巩固' : '没听清')) : '这个词组掌握得怎么样？'}</AppText>
          </View>}
        {topic.id === 'procedure' && <AppText variant="caption">演示程序代码，仅用于字母与数字听辨。</AppText>}
        {revealed && round.answered[id] !== undefined ? <>
          <View style={s.row}>
            <Button style={s.flex} variant="outline" disabled={saving || !round.index} onPress={() => change({ ...round, index: round.index - 1 })}>上一条</Button>
            <Button style={s.flex} disabled={saving} onPress={advance}>{round.index + 1 === round.ids.length ? '完成练习' : '下一条'}</Button>
          </View>
          <Button variant="ghost" disabled={saving} onPress={() => void run(() => persist(round, false))}>重新选择</Button>
        </> : <>
          <View style={s.row}>
            <Button style={s.flex} variant="outline" disabled={saving || (listening && !played && !revealed)} onPress={() => mark(false)}>{phrase ? '不会' : '没听清'}</Button>
            <Button style={s.flex} disabled={saving || (listening && !played && !revealed)} onPress={() => mark(true)}>{phrase ? '会了' : '听清了'}</Button>
          </View>
          {phrase && !revealed && <Button variant="ghost" disabled={saving} onPress={() => void run(() => persist(round, true))}>查看答案</Button>}
        </>}
      </Card>
      <Choices options={modes} value={round.mode} disabled={saving}
        change={order => { if (order !== round.mode) start(order, level, order === '待巩固' ? undefined : round.group); }} />
      <AppText variant="caption">本专项共 {weak.length} 条待巩固。切换练习范围会开始新一轮，保留已有自评。</AppText>
      {info && revealed && <Card style={s.section}>
        <Button variant="ghost" onPress={() => void run(() => persist(round, true, study, !expanded))}>{expanded ? '收起' : '展开'}对应的900句（{info.references.length}）</Button>
        {expanded && info.references.map(ref => <View key={ref.cardId} style={s.panel}>
          <AppText variant="caption">第{Number(ref.cardId.split('-').pop())}句</AppText>
          <AppText>{ref.text}</AppText>
          <Button variant="ghost" disabled={saving} onPress={() => void run(async () => {
            await persist(round, true);
            router.push({ pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]', params: {
              bankId: 'sentences900', categoryId: ref.categoryId, topicId: ref.topicId, cardId: ref.cardId, returnTo: 'training',
            } });
          })}>学习该句 ↗</Button>
        </View>)}
      </Card>}
    </>}
  </Screen>;
}

function PhraseDirectory({ marks, onStart, jump }: {
  marks: TrainingProgress; onStart: (group?: string) => void; jump: (index: number, group?: string) => void;
}) {
  const [group, setGroup] = useState<string>();
  const list = phrases.filter(item => !group || item.groups.includes(group));
  return <>
    <AppText variant="groupTitle">{phrases.length} 个词组 · {themes.length} 个主题</AppText>
    <View style={s.list}>
      {themes.map((name, index) => <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: group === name }}
        onPress={() => setGroup(group === name ? undefined : name)} style={[s.row, s.line, index > 0 && s.separator]}>
        <AppText style={s.flex} color={group === name ? colors.primary : colors.foreground}>{name}</AppText>
        <AppText variant="caption">{phrases.filter(item => item.groups.includes(name)).length}</AppText>
        <ChevronRight color={colors.tertiary} size={16} />
      </Pressable>)}
    </View>
    <Button onPress={() => onStart(group)}>{group ? '练习所选主题' : '练习全部词组'}</Button>
    <View style={s.list}>{list.map((item, i) => <Pressable key={item.id} accessibilityRole="button"
      style={[s.row, s.line, i > 0 && s.separator]} onPress={() => jump(i, group)}>
      <View style={s.stack}><AppText>{item.en}</AppText><AppText variant="caption">{item.cn}</AppText></View>
      {marks[item.id] && <AppText variant="caption">{marks[item.id].understood ? '认识' : '待巩固'}</AppText>}
    </Pressable>)}</View>
  </>;
}

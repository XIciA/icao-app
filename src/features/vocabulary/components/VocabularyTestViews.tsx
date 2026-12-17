import { ChevronLeft, BarChart3, Check, Clock3, RotateCcw, Volume2 } from '@/components/ui/icons';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Card, Screen, Tag } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

import { speakVocabulary, speakVocabularyWithFeedback, stopVocabularySpeech } from '../speech';
import {
  buildVocabularyTestResult,
  selectVocabularyQuestion,
  toVocabularyTestWords,
  VOCABULARY_TEST_SECONDS,
  VOCABULARY_TEST_TOTAL,
  type VocabularyTestQuestion,
} from '../test-engine';
import type { VocabularyBook, VocabularyTestAnswer, VocabularyTestResult } from '../types';
import { VocabularyLearningDetails } from './VocabularyLearningDetails';
import { VocabularyProgress } from './VocabularyProgress';

export function VocabularyTestIntroView({ lastTest, onBack, onStart }: { lastTest?: VocabularyTestResult; onBack: () => void; onStart: () => void }) {
  return (
    <Screen scroll contentStyle={styles.zero} header={<TopBar title="词汇测评" onBack={onBack} />}>
      <View style={styles.page}>
        <View style={styles.hero}><BarChart3 color={colors.primary} size={34} /></View>
        <View style={styles.heading}><AppText variant="pageTitle">30 题词汇测评</AppText><AppText style={styles.center}>快速了解当前词汇识别情况，并得到下一步学习建议。</AppText></View>
        <Card style={styles.rulesCard}>
          <Rule number="1" title="每题 10 秒" description="凭第一反应选择“认识”或“不认识”，超时按不认识计。" />
          <Rule number="2" title="题目动态调整" description="前 5 题校准，随后根据最近作答表现调整词汇难度。" />
          <Rule number="3" title="答后立即确认" description="选择后显示释义；如果误点“认识”，可在进入下一题前改正。" />
        </Card>
        <View style={styles.notice}><AppText variant="caption">测评只反映当前词汇识别情况，不等同于正式 ICAO 英语等级考试或官方评级。</AppText></View>
        {lastTest ? <Card style={styles.lastResult}><AppText variant="caption">上次测评</AppText><View style={styles.rowBetween}><AppText variant="sectionTitle">{lastTest.verdict}</AppText><AppText color={colors.primary} variant="sectionTitle">{lastTest.totalRate}%</AppText></View><AppText variant="caption">{new Date(lastTest.completedAt).toLocaleString('zh-CN')}</AppText></Card> : null}
        <Button onPress={onStart} size="lg">开始 30 题测评</Button>
        <Button onPress={onBack} size="lg" variant="ghost">稍后再测</Button>
      </View>
    </Screen>
  );
}

function Rule({ number, title, description }: { number: string; title: string; description: string }) {
  return <View style={styles.rule}><View style={styles.ruleNumber}><AppText color={colors.primary} variant="button">{number}</AppText></View><View style={styles.grow}><AppText variant="cardTitle">{title}</AppText><AppText variant="caption">{description}</AppText></View></View>;
}

export function VocabularyTestRunner({ books, onExit, onFinish }: { books: VocabularyBook[]; onExit: () => void; onFinish: (result: VocabularyTestResult) => void }) {
  const insets = useSafeAreaInsets();
  const [words] = useState(() => toVocabularyTestWords(books));
  const [content] = useState(() => new Map(books.flatMap(book => book.words).map(word => [word.id, word])));
  const [answers, setAnswers] = useState<VocabularyTestAnswer[]>([]);
  const [question, setQuestion] = useState<VocabularyTestQuestion | undefined>(() => selectVocabularyQuestion({ words, answers: [], usedIds: new Set(), mode: 'normal', questionNo: 1 }));
  const [seconds, setSeconds] = useState(VOCABULARY_TEST_SECONDS);
  const [deadline, setDeadline] = useState(() => Date.now() + VOCABULARY_TEST_SECONDS * 1000);
  const [revealed, setRevealed] = useState(false);
  const [chosenCorrect, setChosenCorrect] = useState<boolean>();

  useEffect(() => {
    if (!question) return;
    void speakVocabulary(question.word.word);
    return () => { void stopVocabularySpeech(); };
  }, [question]);

  const submit = useCallback((correct: boolean) => {
    if (!question || revealed) return;
    const answer: VocabularyTestAnswer = {
      wordId: question.word.id,
      word: question.word.word,
      meaning: question.word.meaning,
      bookId: question.word.bookId,
      bookName: question.word.bookName,
      level: question.word.level,
      questionNo: answers.length + 1,
      mode: question.mode,
      phase: question.phase,
      correct,
    };
    setAnswers((current) => [...current, answer]);
    setChosenCorrect(correct);
    setRevealed(true);
  }, [answers.length, question, revealed]);

  useEffect(() => {
    if (revealed) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0) submit(false);
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [deadline, revealed, submit]);

  if (!question) return null;
  const questionNo = answers.length + (revealed ? 0 : 1);
  const phaseLabel = question.phase === 'calibration' ? '校准' : question.phase === 'adaptive' ? '动态调整' : '结果验证';

  const next = () => {
    if (answers.length >= VOCABULARY_TEST_TOTAL) {
      void stopVocabularySpeech();
      onFinish(buildVocabularyTestResult(answers));
      return;
    }
    const nextNo = answers.length + 1;
    const nextQuestion = selectVocabularyQuestion({
      words,
      answers,
      usedIds: new Set(answers.map((answer) => answer.wordId)),
      mode: question.mode,
      questionNo: nextNo,
    });
    if (!nextQuestion) {
      onFinish(buildVocabularyTestResult(answers));
      return;
    }
    setQuestion(nextQuestion);
    setSeconds(VOCABULARY_TEST_SECONDS);
    setDeadline(Date.now() + VOCABULARY_TEST_SECONDS * 1000);
    setRevealed(false);
    setChosenCorrect(undefined);
  };

  const reviseAsUnknown = () => {
    setAnswers((current) => current.map((answer, index) => index === current.length - 1 ? { ...answer, correct: false } : answer));
    setChosenCorrect(false);
  };
  const exit = () => {
    void stopVocabularySpeech();
    onExit();
  };

  const source = content.get(question.word.id);
  return (
    <Screen contentStyle={styles.zero}>
      <View style={styles.testTopBar}>
        <Pressable accessibilityLabel="返回" accessibilityRole="button" hitSlop={8} onPress={exit} style={styles.iconButton}>
          <ChevronLeft color={colors.foreground} size={21} />
        </Pressable>
        <View style={styles.topCenter}>
          <AppText variant="button">{questionNo} / {VOCABULARY_TEST_TOTAL}</AppText><Tag tone="primary">{phaseLabel}</Tag>
        </View>
        <View accessibilityLabel={'剩余'+seconds+'秒'} style={[styles.timer, seconds <= 3 && !revealed && styles.timerUrgent]}>
          <Clock3 color={seconds <= 3 && !revealed ? colors.destructive : colors.foreground} size={13} />
          <AppText color={revealed ? '#8e8e93' : seconds <= 3 ? colors.destructive : colors.foreground} variant="button">{seconds}s</AppText>
        </View>
      </View>
      <VocabularyProgress thin value={questionNo / VOCABULARY_TEST_TOTAL} />
      <ScrollView key={question.word.id} contentContainerStyle={styles.runnerContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.testWordArea,revealed && styles.compact]}>
          <AppText accessibilityRole="header" style={styles.testWord} variant="pageTitle">{question.word.word}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={'播放'+question.word.word+'发音'} hitSlop={5}
            onPress={() => void speakVocabularyWithFeedback(source?.pronunciationText ?? question.word.word)} style={styles.sound}>
            <Volume2 color="#007aff" size={15} /><AppText color="#007aff" variant="caption">播放发音</AppText>
          </Pressable>
        </View>
        {revealed ? (
          <View style={styles.answerCard}>
            <View style={styles.rowBetween}><AppText variant="caption">释义</AppText>
              <Tag tone={chosenCorrect?'primary':'destructive'}>{chosenCorrect ? '认识' : '不认识'}</Tag>
            </View>
            <AppText style={styles.testMeaning}>{question.word.meaning}</AppText>
            {source && <VocabularyLearningDetails word={source} examplesOnly />}
            {chosenCorrect && <Pressable accessibilityRole="button" accessibilityLabel="改为不认识" onPress={reviseAsUnknown} style={styles.reviseButton}>
              <AppText color={colors.destructive} variant="button">其实不认识，改为不认识</AppText>
            </Pressable>}
          </View>
        ) : <AppText style={styles.center} variant="caption">快速判断是否掌握该词释义</AppText>}
      </ScrollView>
      <View style={[styles.testActions, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
        {revealed ? <Button style={styles.cta} onPress={next}>{answers.length >= VOCABULARY_TEST_TOTAL ? '查看测评结果' : '下一题'}</Button>
          : <View style={styles.answerButtons}>
            <Button onPress={() => submit(false)} style={[styles.flexButton,styles.soft]} variant="outline">不认识</Button>
            <Button onPress={() => submit(true)} style={[styles.flexButton,styles.cta]}>认识</Button>
          </View>}
      </View>
    </Screen>
  );
}

export function VocabularyTestResultView({ result, onBack, onRestart, onReview }: {
  result: VocabularyTestResult; onBack: () => void; onRestart: () => void; onReview?: () => void;
}) {
  const wrong = result.answers.filter((answer) => !answer.correct);
  return (
    <Screen scroll contentStyle={styles.zero} header={<TopBar title="测评结果" onBack={onBack} />}>
      <View style={styles.report}>
        <View style={styles.column} testID="vocabulary-result-summary">
          <View style={styles.resultCard}>
            <View style={styles.rowBetween}>
              <View><AppText variant="caption">总识别率</AppText>
                <AppText style={styles.score} variant="pageTitle">{result.totalRate}%</AppText>
              </View>
              <Tag tone="primary">{result.verdict}</Tag>
            </View>
            <VocabularyProgress value={result.totalRate/100} />
            <AppText variant="caption">答对 {result.correct} / {result.total} 题</AppText>
            <AppText>{result.judgment}</AppText><AppText>{result.suggestion}</AppText>
          </View>
          <View style={styles.resultCard}>
            <AppText variant="cardTitle">分项掌握率</AppText>
            {([3,4,5] as const).map(level => {
              const stat = result.levelStats[level];
              return <View key={level} style={styles.bar}>
                <View style={styles.rowBetween}>
                  <AppText>ICAO {level} 级词汇 · {stat.correct} / {stat.total}</AppText>
                  <AppText variant="button">{stat.rate === null ? '—' : stat.rate+'%'}</AppText>
                </View>
                <VocabularyProgress value={(stat.rate ?? 0)/100} />
              </View>;
            })}
          </View>
          <AppText variant="caption">本结果仅用于安排词汇学习，不是正式 ICAO 等级结论。</AppText>
        </View>
        <View style={styles.column} testID="vocabulary-result-words">
          <AppText variant="sectionTitle">本次错词 ({wrong.length})</AppText>
          {wrong.length ? <View>{wrong.map(answer => <View key={answer.wordId} style={styles.wrongCard}>
            <View style={styles.grow}><AppText variant="cardTitle">{answer.word}</AppText><AppText variant="caption">{answer.meaning}</AppText></View>
            <Pressable accessibilityRole="button" accessibilityLabel={'播放'+answer.word+'发音'}
              onPress={() => void speakVocabularyWithFeedback(answer.word)} style={styles.smallSound}>
              <Volume2 color="#007aff" size={16} />
            </Pressable>
          </View>)}</View> : <View style={styles.perfectCard}><Check color="#248a3d" size={20} /><AppText>本次没有错词，继续保持。</AppText></View>}
          {!!wrong.length && onReview && <Button style={styles.cta} onPress={onReview}>复习本次错词</Button>}
          <Button leading={<RotateCcw color={colors.foreground} size={17} />} variant="outline" style={styles.soft} onPress={onRestart}>重新测评</Button>
          <Button onPress={onBack} variant="ghost">返回单词学习</Button>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  zero: { paddingHorizontal: 0 },
  grow: { flex: 1 },
  page: {alignSelf:'center',width:'100%',maxWidth:776,gap:16,padding:18,paddingBottom:36},
  report:{alignSelf:'center',width:'100%',maxWidth:976,flexDirection:'row',flexWrap:'wrap',padding:18,paddingBottom:36,gap:22},
  column:{flexGrow:1,flexShrink:1,flexBasis:365,minWidth:0,maxWidth:'100%',gap:16},
  resultCard:{backgroundColor:'#f5f5f7',borderRadius:24,padding:20,gap:12},
  score:{fontSize:47,fontWeight:'700',lineHeight:54},
  bar:{gap:6},
  wrongCard:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:13,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'rgba(60,60,67,.12)'},
  smallSound:{alignItems:'center',backgroundColor:'rgba(0,122,255,.10)',borderRadius:18,height:36,justifyContent:'center',width:36},
  perfectCard:{alignItems:'center',flexDirection:'row',gap:12},
  hero: { alignItems: 'center', alignSelf: 'center', backgroundColor: colors.primary10, borderRadius: radii.xxl, height: 72, justifyContent: 'center', marginTop: spacing[4], width: 72 },
  heading: { alignItems: 'center', gap: spacing[2] },
  center: { textAlign: 'center' },
  rulesCard: { gap: spacing[5], padding: spacing[5] },
  rule: { alignItems: 'flex-start', flexDirection: 'row', gap: spacing[3] },
  ruleNumber: { alignItems: 'center', backgroundColor: colors.primary10, borderRadius: radii.full, height: 30, justifyContent: 'center', width: 30 },
  notice: { backgroundColor: colors.secondary, borderRadius: radii.lg, padding: spacing[3] },
  lastResult: { gap: spacing[2] },
  rowBetween: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  testTopBar:{alignItems:'center',flexDirection:'row',justifyContent:'space-between',minHeight:56,paddingHorizontal:14},
  iconButton:{alignItems:'center',borderRadius:20,height:40,justifyContent:'center',width:40,backgroundColor:'#fff',boxShadow:'0 6px 28px rgba(15,23,42,.10), 0 0.5px 1px rgba(15,23,42,.14)'},
  topCenter:{alignItems:'center',flexDirection:'row',gap:7},
  timer:{alignItems:'center',backgroundColor:'#f5f5f7',borderRadius:15,flexDirection:'row',gap:4,minHeight:30,justifyContent:'center',paddingHorizontal:10},
  timerUrgent:{backgroundColor:'rgba(215,0,21,.10)'},
  runnerContent:{alignSelf:'center',width:'100%',maxWidth:776,paddingHorizontal:18,paddingTop:12,paddingBottom:24,gap:16},
  testWordArea:{alignItems:'center',paddingTop:52,paddingBottom:14,gap:12},
  compact:{paddingTop:10,paddingBottom:2},
  testWord:{fontSize:31,fontWeight:'700',letterSpacing:-.85,lineHeight:undefined,textAlign:'center'},
  sound:{alignItems:'center',backgroundColor:'rgba(0,122,255,.1)',borderRadius:18,minHeight:36,justifyContent:'center',gap:7,paddingHorizontal:15,flexDirection:'row'},
  answerCard:{gap:12,paddingTop:14,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'rgba(60,60,67,.12)'},
  reviseButton:{alignSelf:'center',minHeight:44,justifyContent:'center'},
  testMeaning:{fontSize:20,lineHeight:28,fontWeight:'600'},
  testActions:{backgroundColor:'rgba(255,255,255,.96)',borderTopColor:'rgba(60,60,67,.09)',borderTopWidth:StyleSheet.hairlineWidth,paddingHorizontal:18,paddingTop:10,alignSelf:'center',width:'100%',maxWidth:776},
  answerButtons:{flexDirection:'row',gap:10},
  flexButton:{flex:1},
  cta:{backgroundColor:'#007aff',borderRadius:15,minHeight:50,borderWidth:0},
  soft:{backgroundColor:'#f5f5f7',borderRadius:15,minHeight:50,borderWidth:0},
});

import { VocabularyLearningDetails } from './VocabularyLearningDetails';
import { OfflineBadge } from '@/features/question-bank/components/OfflineBadge';
import { GuideAnchor, useGuide } from '@/features/usage-guide/GuideBindings';
import { Check, CheckCircle2, ChevronLeft, RotateCcw, Star, Volume2 } from '@/components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen, Tag } from '@/components/ui';
import { colors, spacing } from '@/theme';

import { isWordFavorite } from '../favorites';
import { progressFor } from '../progress-store';
import { primaryOriginalExampleFor } from '../original-examples';
import { speakVocabulary, speakVocabularyWithFeedback, stopVocabularySpeech } from '../speech';
import type { VocabularyState, VocabularyWord, VocabularyWordStatus } from '../types';
import { VocabularyFrequency } from './VocabularyFrequency';
import { VocabularyProgress } from './VocabularyProgress';

export type VocabularySessionSummary = Record<'known' | 'vague' | 'forgot' | 'wrong', number>;

export function VocabularyStudyView({
  bookName,
  offline = false,
  busy = false,
  savedStatus,
  words,
  index,
  revealed,
  state,
  onExit,
  onChoose,
  onWrong,
  onNext,
  onToggleFavorite,
}: {
  bookName?: string;
  offline?: boolean;
  busy?: boolean;
  savedStatus?: VocabularyWordStatus;
  words: VocabularyWord[];
  index: number;
  revealed: boolean;
  state: VocabularyState;
  onExit: () => void;
  onChoose: (status: Exclude<VocabularyWordStatus, 'new' | 'wrong'>) => Promise<unknown> | unknown;
  onWrong: () => Promise<unknown> | unknown;
  onNext: () => void;
  onToggleFavorite: () => Promise<unknown> | unknown;
}) {
  const insets = useSafeAreaInsets();
  const guide = useGuide();
  const word = words[index]!;
  const [speechLoading, setSpeechLoading] = useState(false);
  const speechRequest = useRef(0), speechPending = useRef(false);
  const progress = progressFor(word.id, state);
  const markedWrong = savedStatus === 'wrong';
  const learned = words.filter(item => (state.words[item.id]?.status ?? 'new') !== 'new').length;
  const favorite = isWordFavorite({ word: word.word, wordId: word.id }, state);

  useEffect(() => {
    const requests = speechRequest;
    requests.current++; speechPending.current = false; setSpeechLoading(false);
    void speakVocabulary(word.pronunciationText ?? word.word);
    return () => { requests.current++; speechPending.current = false; void stopVocabularySpeech(); };
  }, [word.id, word.word, word.pronunciationText]);

  const playWord = () => {
    if (speechPending.current) return;
    const request = ++speechRequest.current;
    speechPending.current = true; setSpeechLoading(true);
    const release = () => {
      if (request !== speechRequest.current) return false;
      speechPending.current = false; setSpeechLoading(false); return true;
    };
    void speakVocabularyWithFeedback(word.pronunciationText ?? word.word, undefined, () => {
      if (release()) guide?.event('vocab-speech');
    }).finally(release);
  };

  const choose = (status: Exclude<VocabularyWordStatus, 'new' | 'wrong'>) => {
    void onChoose(status);
    void speakVocabulary(word.pronunciationText ?? word.word, primaryOriginalExampleFor(word)?.text);
  };

  return (
    <Screen contentStyle={styles.zero}>
      <View style={styles.topBar}>
        <Pressable accessibilityLabel="返回上一页" hitSlop={8} disabled={busy} onPress={() => { void stopVocabularySpeech(); onExit(); }} style={styles.iconButton}><ChevronLeft color={colors.foreground} size={21} /></Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><AppText variant="button" accessibilityHint={'第 '+(index+1)+' 词'}>已学 {learned} / {words.length}</AppText><OfflineBadge offline={offline} /></View>
        <Pressable disabled={busy} accessibilityState={{ busy }} accessibilityLabel={favorite ? '取消收藏' : '收藏'} hitSlop={8} onPress={() => { if (guide?.current === 'vocab' && favorite) guide.event('vocab-favorite'); else void onToggleFavorite(); }} style={styles.iconButton}>
          <GuideAnchor id="vocab-favorite" /><Star color={favorite ? '#e08e00' : '#8e8e93'} fill={favorite ? '#e08e00' : 'transparent'} size={21} />
        </Pressable>
      </View>
      <VocabularyProgress thin value={learned/words.length} />
      <ScrollView key={word.id} contentContainerStyle={styles.studyContent} showsVerticalScrollIndicator={false}>
        <View style={styles.between}>
          <VocabularyFrequency compact word={word} />
          <AppText style={styles.book}>{bookName}</AppText>
        </View>
        <View style={[styles.wordCenter, revealed && styles.compact]}>
          <AppText accessibilityRole="header" style={styles.studyWord} variant="pageTitle">{word.word}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={'播放'+word.word+'发音'} accessibilityState={{ busy: speechLoading }}
            disabled={speechLoading} onPress={playWord} style={styles.sound} hitSlop={5}>
            <GuideAnchor id="vocab-speech" />
            <Volume2 color="#007aff" size={15} />
            <AppText style={styles.playText}>{speechLoading ? '加载中' : '播放发音'}</AppText>
          </Pressable>
        </View>
        {revealed ? (
          <View style={styles.reveal}><GuideAnchor id="vocab-meaning" />
            <View style={styles.between}><AppText style={styles.book}>释义</AppText>
              {savedStatus && <Tag tone={markedWrong ? 'destructive' : 'primary'}>{statusText[savedStatus]}</Tag>}
            </View>
            <AppText style={styles.meaning}>{word.learningContent?.partOfSpeech ? <AppText style={styles.partOfSpeech}>{word.learningContent.partOfSpeech} </AppText> : null}{word.meaning}</AppText>
            <VocabularyLearningDetails word={word} />
          </View>
        ) : (
          <View style={styles.prompt}><AppText style={styles.book}>先回忆中文释义，再点下方自评</AppText>
            {progress.status !== 'new' && <Tag tone="muted">上次：{statusText[progress.status]}</Tag>}
          </View>
        )}
      </ScrollView>
      <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
        {revealed ? (
          <View key={word.id + ':revealed'} style={styles.actionRow}><GuideAnchor id="vocab-next" />
            <Pressable accessibilityRole="button" accessibilityLabel={markedWrong ? '已标记记错' : '记错了'}
              accessibilityState={{ busy, disabled: busy || markedWrong }} disabled={busy || markedWrong}
              onPress={() => void onWrong()} style={[styles.flexButton, styles.forget, markedWrong && styles.markedWrong]}>
              {markedWrong && <Check size={15} color="#fff" />}
              <AppText variant="button" color={markedWrong?'#fff':'#d70015'}>{markedWrong?'已标记记错':'记错了'}</AppText>
            </Pressable>
            <Button disabled={busy} onPress={() => { guide?.event('vocab-next'); onNext(); }}
              style={[styles.flexButton,styles.blue,styles.next]}>{index === words.length - 1 ? '完成本轮' : '下一词'}</Button>
          </View>
        ) : (
          <View key={word.id + ':rating'} style={styles.actionRow}><GuideAnchor id="vocab-rating" />
            <Pressable accessibilityRole="button" disabled={busy} onPress={()=>choose('forgot')} style={[styles.flexButton,styles.forget]}>
              <AppText variant="button" color="#d70015">忘记</AppText>
            </Pressable>
            <Button disabled={busy} onPress={() => choose('vague')} style={[styles.flexButton,styles.soft]} variant="secondary">模糊</Button>
            <Button disabled={busy} onPress={() => choose('known')} style={[styles.flexButton,styles.blue]}>认识</Button>
          </View>
        )}
      </View>
    </Screen>
  );
}

const statusText: Record<VocabularyWordStatus, string> = { new: '未学', known: '认识', vague: '模糊', forgot: '忘记', wrong: '记错' };

export function VocabularyCompletionView({
  returnLabel = '返回词书',
  total,
  summary,
  onBack,
  onRestart,
  onReview,
  onViewWords,
}: {
  total: number;
  summary: VocabularySessionSummary;
  returnLabel?: string;
  onBack: () => void;
  onRestart: () => void;
  onReview: () => void;
  onViewWords: () => void;
}) {
  const needsReview = summary.vague + summary.forgot + summary.wrong;
  return (
    <Screen scroll contentStyle={styles.zero} header={<TopBar title="学习完成" onBack={onBack} />}>
      <View style={styles.completionPage}>
        <View style={styles.done}>
          <View style={styles.medallion}><CheckCircle2 color="#248a3d" size={28} /></View>
          <View style={styles.prompt}><AppText style={styles.doneHeading}>本轮学习完成</AppText>
            <AppText style={styles.book}>本次共学习 {total} 个高频航空词汇</AppText></View>
          <View style={styles.summaryGrid}>
            {(['known','vague','forgot','wrong'] as const).map(key => <View style={styles.summaryCard} key={key}>
              <AppText style={styles.summaryValue}>{summary[key]}</AppText>
              <AppText variant="caption">{statusText[key]}</AppText>
            </View>)}
          </View>
        </View>
        <Button style={[styles.cta,styles.blue]} leading={<RotateCcw size={15} color="#fff" />} disabled={!needsReview} onPress={onReview}>复习本轮薄弱词</Button>
        <View style={styles.actionRow}>
          <Button onPress={onBack} variant="outline" style={[styles.flexButton,styles.soft]}>{returnLabel}</Button>
          <Button onPress={onRestart} variant="outline" style={[styles.flexButton,styles.soft]}>再学一遍</Button>
        </View>
        <Button onPress={onViewWords} variant="ghost">查看本轮单词</Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  zero:{paddingHorizontal:0,backgroundColor:'#fff'},
  topBar:{alignItems:'center',flexDirection:'row',justifyContent:'space-between',minHeight:56,paddingHorizontal:14},
  iconButton:{alignItems:'center',borderRadius:20,height:40,justifyContent:'center',width:40,backgroundColor:'#fff',boxShadow:'0 6px 28px rgba(15,23,42,.10), 0 0.5px 1px rgba(15,23,42,.14)'},
  studyContent:{flexGrow:1,alignSelf:'center',maxWidth:776,width:'100%',paddingHorizontal:18,paddingTop:12,paddingBottom:24,gap:16},
  between:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
  book:{fontSize:13,fontWeight:'500',lineHeight:18,color:'#8e8e93'},
  wordCenter:{alignItems:'center',gap:12,paddingTop:52,paddingHorizontal:6,paddingBottom:14},
  compact:{paddingTop:10,paddingBottom:2},
  studyWord:{fontSize:31,fontWeight:'700',letterSpacing:-.85,lineHeight:undefined,textAlign:'center'},
  sound:{alignItems:'center',backgroundColor:'rgba(0,122,255,.1)',borderRadius:18,minHeight:36,justifyContent:'center',gap:7,paddingHorizontal:15,flexDirection:'row'},
  playText:{fontWeight:'600',fontSize:13.5,lineHeight:18,color:'#007aff'},
  reveal:{gap:12,paddingTop:14,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'rgba(60,60,67,.12)'},
  partOfSpeech:{fontSize:14,fontWeight:'600',color:'#007aff'},
  meaning:{fontSize:20,lineHeight:28,letterSpacing:-.32,fontWeight:'600'},
  prompt:{alignItems:'center',gap:10},
  actions:{backgroundColor:'rgba(255,255,255,.96)',borderTopColor:'rgba(60,60,67,.09)',borderTopWidth:StyleSheet.hairlineWidth,paddingHorizontal:18,paddingTop:10,width:'100%',maxWidth:776,alignSelf:'center'},
  actionRow:{flexDirection:'row',gap:10},
  flexButton:{flex:1,paddingHorizontal:6,borderRadius:15,minHeight:50,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:5},
  next:{flex:1.55},
  forget:{backgroundColor:'rgba(215,0,21,.09)'},
  markedWrong:{backgroundColor:'#d70015'},
  cta:{borderRadius:14,minHeight:46},
  soft:{backgroundColor:'#f5f5f7',borderWidth:0},
  blue:{backgroundColor:'#007aff',borderWidth:0},
  completionPage:{gap:16,padding:18,alignSelf:'center',width:'100%',maxWidth:776},
  done:{borderRadius:26,paddingTop:28,paddingHorizontal:18,paddingBottom:22,gap:16,alignItems:'center',backgroundColor:'#f5f5f7'},
  medallion:{alignItems:'center',backgroundColor:'rgba(36,138,61,.13)',borderRadius:18,height:60,justifyContent:'center',width:60},
  doneHeading:{fontSize:22,lineHeight:29,fontWeight:'700',letterSpacing:-.5},
  summaryGrid:{flexDirection:'row',width:'100%',paddingTop:14,borderTopColor:'rgba(60,60,67,.12)',borderTopWidth:StyleSheet.hairlineWidth},
  summaryCard:{alignItems:'center',flex:1,gap:3,paddingVertical:4},
  summaryValue:{fontSize:20,lineHeight:26,fontWeight:'700'},
});

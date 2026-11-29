import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { AppText, Button, Screen } from '@/components/ui';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { useQuestionBank } from '@/features/question-bank/hooks/useQuestionBank.native';
import { VoiceStudyPanel } from './VoiceStudyPanel';
import { setVoiceOpenSentences, stopVoiceSession } from './voice-session';
import { spacing } from '@/theme';
export function VoiceStudyHomeScreen() {
  const [mode, setMode] = useState<'free' | 'agent'>('free');
  const handoff = useRef(false);
  useFocusEffect(useCallback(() => { handoff.current = false; return () => { if (!handoff.current) void stopVoiceSession(); }; }, []));
  const router = useAppRouter(); const bank = useQuestionBank('sentences900');
  useEffect(() => {
    setVoiceOpenSentences(() => {
      if (bank.status !== 'ready') return false;
      const category = bank.data.categories.find(item => item.topics.length > 0), topic = category?.topics[0];
      if (category && topic) { handoff.current = true; router.push({ pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]', params: { bankId: 'sentences900', categoryId: category.id, topicId: topic.id } }); return true; }
      return false;
    });
  }, [bank, router]);
  return <Screen scroll contentStyle={{ gap: spacing[5] }}>
    <AppText variant="pageTitle">AI 语音对练</AppText>
    <View style={{ flexDirection: 'row', gap: spacing[3] }}>
      <Button variant={mode === 'free' ? 'primary' : 'outline'} onPress={() => { void stopVoiceSession(); setMode('free'); }}>自由对话</Button>
      <Button variant={mode === 'agent' ? 'primary' : 'outline'} onPress={() => { void stopVoiceSession(); setMode('agent'); }}>语音学习</Button>
    </View>
    <AppText>{mode === 'free' ? '像打电话一样练习航空英语。' : '开启通话后说“我要学习九百句”，再说“开始播放”。也可以直接打开题目，用语音播放、重播和切题。'}</AppText>
    <VoiceStudyPanel mode={mode} />
  </Screen>;
}

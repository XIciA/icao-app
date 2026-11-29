import { Pressable, StyleSheet, View, Linking } from 'react-native';
import { AppText } from '@/components/ui';
import { Volume2 } from '@/components/ui/icons';
import { colors, spacing } from '@/theme';
import type { VocabularyWord } from '../types';
import { speakVocabularyWithFeedback } from '../speech';

/** Shared by the native/Web word list and study card; older cached catalogs still render. */
export function VocabularyLearningDetails({ word }: { word: VocabularyWord }) {
  const content = word.learningContent;
  const examples = content?.examples ?? [{ text: word.example, translation: word.exampleTranslation, source: { kind: 'reviewed-vocabulary', label: '航空例句' } }];
  return <View style={styles.sections}>
    {examples.map((example, index) => <View key={`${word.id}:example:${index}`} style={styles.section}>
      <View style={styles.heading}><AppText variant="button">{example.source.kind === 'question-bank' ? '题库例句' : index > 0 ? '补充例句' : '航空例句'}</AppText>{example.text === word.example ? <Pressable accessibilityRole="button" accessibilityLabel={index > 0 ? '播放补充例句' : '播放例句'} onPress={() => { void speakVocabularyWithFeedback(example.text); }} style={styles.sound}><Volume2 color={colors.primary} size={17} /></Pressable> : null}</View>
      <AppText>{example.text}</AppText>
      <AppText variant="caption">{example.translation}</AppText>
      <AppText variant="caption" color={colors.mutedForeground}>来源：{example.source.label}</AppText>
    </View>)}
    {content?.collocations.length ? <View style={styles.section}><AppText variant="button">词组搭配</AppText>{content.collocations.map(item => <View key={item.wordId} style={styles.entry}><AppText>{item.word}</AppText><AppText variant="caption">{item.meaning}</AppText><AppText variant="caption" color={colors.mutedForeground}>{item.source.label}</AppText></View>)}</View> : null}
    {content?.derivatives.length ? <View style={styles.section}><AppText variant="button">派生词与同根词</AppText>{content.derivatives.map(item => <View key={item.wordId} style={styles.entry}><AppText>{item.word}</AppText><AppText variant="caption">{item.meaning}</AppText></View>)}<AppText variant="caption" color={colors.mutedForeground}>派生关系：Princeton WordNet 3.0；释义：航空词库</AppText></View> : null}
    {content?.roots.length ? <View style={styles.section}><AppText variant="button">词根与构词</AppText>{content.roots.map((item,index) => <View key={`${item.part}:${index}`} style={styles.entry}><AppText>{item.part}</AppText><AppText variant="caption">{item.meaning}</AppText>{item.source.url ? <Pressable accessibilityRole="link" accessibilityLabel={`查看${item.part}构词来源`} onPress={() => { void Linking.openURL(item.source.url!).catch(() => undefined); }} style={styles.sourceLink}><AppText variant="caption" color={colors.primary}>{item.source.label}</AppText></Pressable> : null}</View>)}</View> : null}
  </View>;
}

const styles = StyleSheet.create({
  sections: { alignSelf: 'stretch', gap: spacing[4] },
  section: { gap: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[3] },
  heading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  entry: { gap: spacing[1], paddingBottom: spacing[2] },
  sound: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
  sourceLink: { minHeight: 44, justifyContent: 'center' },
});

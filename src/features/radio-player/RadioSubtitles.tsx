import { memo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { ImageQuestionCard } from '@/features/question-bank/components/ImageQuestionCard';
import { colors, spacing } from '@/theme';
import { RadioImageThumbnail } from './RadioImageThumbnail';
import { tokenizeEnglishText } from '../discovery-next/ui/helpers';
import type { RadioSubtitleMode, RadioTrack } from './types';

type Lookup = { word: string; sentence: string; translation?: string; offset: number; source: 'read' | 'listen' | 'bank' };

function English({ sentence, translation, source, onPress }: Omit<Lookup, 'word' | 'offset'> & { onPress: (value: Lookup) => void }) {
  let cursor = 0;
  return <AppText selectable style={styles.english}>{tokenizeEnglishText(sentence).map(token => {
    const offset = cursor;
    cursor += token.text.length;
    if (token.kind !== 'word') return token.text;
    return <Text key={offset} accessibilityRole="button" accessibilityLabel={`查词 ${token.text}`}
      onPress={() => onPress({ word: token.text, sentence, translation, offset, source })}>{token.text}</Text>;
  })}</AppText>;
}

// Do not load the dictionary (or trigger its update hooks) on every playback tick.
function LookupSheet({ value, close, readOnly }: { value: Lookup; close: () => void; readOnly?: boolean }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { WordLookup } = require('../discovery-next/WordLookup') as typeof import('../discovery-next/WordLookup');
  return <WordLookup {...value} readOnly={readOnly} onClose={close}/>;
}

/** Re-render on a sentence boundary, not on every 250 ms progress sample. */
export const RadioSubtitles = memo(function RadioSubtitles({ track, mode, lineIndex = 0, onLookup, readOnly }: {
  track?: RadioTrack; mode: RadioSubtitleMode; lineIndex?: number; readOnly?: boolean; onLookup?: () => void;
}) {
  const [lookup, setLookup] = useState<Lookup>();
  const show = (value: Lookup) => { onLookup?.(); setLookup(value); };
  const series = track?.series;
  const line = series?.lines?.[lineIndex];
  const [imageOpen, setImageOpen] = useState(false);
  const bilingual = mode === 'bilingual';
  if (mode === 'off') return null;
  return <>
    <ScrollView key={lineIndex} accessibilityLabel={series ? '随身听同步字幕' : '题目原文与参考答案'} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} style={styles.scroll}>
      {track?.materials?.length ? <View style={styles.materials}>
        {track.materials.map(material => <RadioImageThumbnail key={material.image} {...material} onPress={() => setImageOpen(true)} />)}
      </View> : null}
      <View style={styles.section}>
        {series ? line ? <>
          <AppText style={styles.eyebrow}>{line.who || line.heading || (series.kind === 'read' ? '航空英语精读' : '陆空通话精听')} · {lineIndex + 1} / {series.lines?.length}</AppText>
          <English sentence={line.en} translation={line.zh} source={series.kind} onPress={show}/>
          {bilingual && !!line.zh && <AppText selectable style={styles.chinese}>{line.zh}</AppText>}
        </> : <AppText variant="caption">正在准备字幕…</AppText> : <>
          <AppText style={styles.eyebrow}>音频原文</AppText>
          {track?.audioText ? <English sentence={track.audioText} translation={track.audioTextZh} source="bank" onPress={show}/>
            : <AppText style={styles.english}>当前曲目暂无英文原文。</AppText>}
          {bilingual ? <AppText selectable style={styles.chinese}>{track?.audioTextZh || '当前曲目暂无中文译文。'}</AppText> : null}
        </>}
      </View>
      {track?.referenceLabel ? <View style={[styles.section, styles.reference]}>
        <AppText style={styles.eyebrow}>{track.referenceLabel}</AppText>
        {track.referenceText ? <English sentence={track.referenceText} translation={track.referenceTextZh} source="bank" onPress={show}/>
          : <AppText style={styles.english}>当前题目暂无参考答案。</AppText>}
        {bilingual && track.referenceText ? <AppText selectable style={styles.chinese}>{track.referenceTextZh || '当前参考答案暂无中文译文。'}</AppText> : null}
      </View> : null}
    </ScrollView>
    {lookup && <LookupSheet value={lookup} readOnly={readOnly} close={() => setLookup(undefined)}/>}
    <BottomSheet accessibilityLabel="题目图片" visible={imageOpen} onClose={() => setImageOpen(false)} footer={<Button onPress={() => setImageOpen(false)}>关闭图片</Button>}>
      {track?.materials?.map(material => <ImageQuestionCard key={material.image} imagePath={material.image} imageAlt={material.imageAlt} />)}
    </BottomSheet>
  </>;
});

const styles = StyleSheet.create({
  scroll: { alignSelf: 'stretch', flex: 1 },
  content: { gap: 18, paddingBottom: 12, paddingHorizontal: 4, paddingTop: 4 },
  section: { gap: 8 },
  reference: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 16 },
  eyebrow: { color: '#8e8e93', fontSize: 11.5, fontWeight: '600', lineHeight: 15, letterSpacing: 0.345 },
  english: { color: colors.foreground, fontSize: 17.5, lineHeight: 27.3, fontWeight: '500', letterSpacing: -0.175 },
  chinese: { color: '#6e6e73', fontSize: 14.5, lineHeight: 22.6 },
  materials: { gap: spacing[3] },
});

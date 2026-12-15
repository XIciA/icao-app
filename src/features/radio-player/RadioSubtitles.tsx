import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { ImageQuestionCard } from '@/features/question-bank/components/ImageQuestionCard';
import { colors, spacing } from '@/theme';
import { RadioImageThumbnail } from './RadioImageThumbnail';
import type { RadioSubtitleMode, RadioTrack } from './types';

/** Mounted per source card by the player so every new question starts at the top. */
export function RadioSubtitles({ track, mode }: { track?: RadioTrack; mode: RadioSubtitleMode }) {
  const [imageOpen, setImageOpen] = useState(false);
  const bilingual = mode === 'bilingual';
  if (mode === 'off') return null;
  return <>
    <ScrollView accessibilityLabel="题目原文与参考答案" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} style={styles.scroll}>
      {track?.materials?.length ? <View style={styles.materials}>
        {track.materials.map(material => <RadioImageThumbnail key={material.image} {...material} onPress={() => setImageOpen(true)} />)}
      </View> : null}
      <View style={styles.section}>
        <AppText style={styles.eyebrow}>音频原文</AppText>
        <AppText selectable style={styles.english}>{track?.audioText || '当前曲目暂无英文原文。'}</AppText>
        {bilingual ? <AppText selectable style={styles.chinese}>{track?.audioTextZh || '当前曲目暂无中文译文。'}</AppText> : null}
      </View>
      {track?.referenceLabel ? <View style={[styles.section, styles.reference]}>
        <AppText style={styles.eyebrow}>{track.referenceLabel}</AppText>
        <AppText selectable style={styles.english}>{track.referenceText || '当前题目暂无参考答案。'}</AppText>
        {bilingual && track.referenceText ? <AppText selectable style={styles.chinese}>{track.referenceTextZh || '当前参考答案暂无中文译文。'}</AppText> : null}
      </View> : null}
    </ScrollView>
    <BottomSheet accessibilityLabel="题目图片" visible={imageOpen} onClose={() => setImageOpen(false)} footer={<Button onPress={() => setImageOpen(false)}>关闭图片</Button>}>
      {track?.materials?.map(material => <ImageQuestionCard key={material.image} imagePath={material.image} imageAlt={material.imageAlt} />)}
    </BottomSheet>
  </>;
}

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

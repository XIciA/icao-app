import { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { practiceDimensions, type PracticeDimensions as Dimensions } from '@icao/contracts/voice-practice';
import { AppText } from '@/components/ui';
import { colors, spacing } from '@/theme';
const labels = { pronunciation: '发音', structure: '结构', vocabulary: '词汇', fluency: '流利度', comprehension: '理解能力', interactions: '应对能力' };
export function PracticeDimensions({ dimensions }: { dimensions: Dimensions }) {
  const [wide, setWide] = useState(false);
  return <View style={s.list} onLayout={e => setWide(e.nativeEvent.layout.width >= 600)}>{practiceDimensions.map((key, index) => {
    const value = dimensions[key];
    return <View key={key} style={[s.dimension, index > 0 && s.divider, wide && s.wide]}>
      <View style={[s.heading, wide && s.wideHeading]}><AppText variant="cardTitle">{labels[key]}</AppText>
        {value.evidence === 'insufficient' ? <AppText variant="caption" color={colors.mutedForeground}>证据不足</AppText> : null}
      </View>
      <View style={s.content}>
        <AppText color={colors.foreground}>{value.description}</AppText>
        <View style={s.advice}>
          <AppText variant="caption" color={colors.mutedForeground}>建议</AppText>
          <AppText style={s.adviceText} color={colors.mutedForeground}>{value.suggestion}</AppText>
        </View>
      </View>
    </View>;
  })}</View>;
}
const s = StyleSheet.create({
  list: { width: '100%' },
  dimension: { gap: spacing[3], paddingVertical: spacing[5] },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  wide: { flexDirection: 'row', gap: spacing[6] },
  heading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing[2] },
  wideHeading: { width: 112, alignItems: 'flex-start', flexDirection: 'column' },
  content: { flex: 1, gap: spacing[3] },
  advice: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[3] },
  adviceText: { flex: 1 },
});

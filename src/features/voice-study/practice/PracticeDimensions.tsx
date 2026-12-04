import { View, StyleSheet } from 'react-native';
import { practiceDimensions, type PracticeDimensions as Dimensions } from '@icao/contracts/voice-practice';
import { AppText } from '@/components/ui';
import { colors, spacing } from '@/theme';
const labels = { pronunciation: '发音', structure: '结构', vocabulary: '词汇', fluency: '流利度', comprehension: '理解能力', interactions: '应对能力' };
export function PracticeDimensions({ dimensions }: { dimensions: Dimensions }) {
  return <View style={s.list}>{practiceDimensions.map(key => {
    const value = dimensions[key];
    return <View key={key} style={s.dimension}>
      <View style={s.heading}><AppText variant="button">{labels[key]}</AppText>
        {value.evidence === 'insufficient' ? <AppText variant="caption" color={colors.mutedForeground}>证据不足</AppText> : null}
      </View>
      <AppText>{value.description}</AppText>
      <AppText color={colors.mutedForeground}><AppText variant="button" color={colors.mutedForeground}>建议 · </AppText>{value.suggestion}</AppText>
    </View>;
  })}</View>;
}
const s = StyleSheet.create({
  list: { gap: spacing[5] },
  dimension: { gap: spacing[2] },
  heading: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
});

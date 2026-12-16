import { View, StyleSheet } from 'react-native';
import { practiceDimensions, type PracticeDimensions as Dimensions } from '@icao/contracts/voice-practice';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';
const labels = { pronunciation: '发音', structure: '结构', vocabulary: '词汇', fluency: '流利度', comprehension: '理解能力', interactions: '应对能力' };
export function PracticeDimensions({ dimensions }: { dimensions: Dimensions }) {
  return <View style={s.list}>{practiceDimensions.map((key, index) => {
    const value = dimensions[key];
    return <View key={key} style={s.dimension}>
      {index > 0 && <View style={s.divider} />}
      <View style={s.heading}><AppText style={s.title}>{labels[key]}</AppText>
        {value.evidence === 'insufficient' ? <View style={s.badge}><AppText variant="caption" color={colors.mutedForeground}>暂无法判断</AppText></View> : null}
      </View>
      <View style={s.content}>
        {value.evidence !== 'insufficient' ? <AppText style={s.description}>{value.description}</AppText> : null}
        {value.evidence === 'insufficient' || value.suggestion.trim() !== value.description.trim()
          ? <AppText style={s.tip}>{value.suggestion}</AppText> : null}
      </View>
    </View>;
  })}</View>;
}
const s = StyleSheet.create({
  list: { width: '100%', borderRadius: 22, overflow: 'hidden', backgroundColor: '#F5F5F7' },
  dimension: { gap: 6, paddingVertical: 15, paddingHorizontal: 17 },
  divider: { position: 'absolute', top: 0, left: 17, right: 17, height: 0.5, backgroundColor: 'rgba(60,60,67,0.12)' },
  heading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  title: { fontSize: 15.5, lineHeight: 21, fontWeight: '600' },
  content: { gap: 6 },
  description: { fontSize: 14, lineHeight: 22 },
  tip: { fontSize: 13, lineHeight: 19.5, color: colors.mutedForeground },
  badge: { backgroundColor: 'rgba(118,118,128,0.11)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
});

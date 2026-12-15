import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { colors } from '@/theme';

export function PracticeReportLayout({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [wide, setWide] = useState(false);
  return <View onLayout={event => setWide(event.nativeEvent.layout.width >= 780)} style={[s.wrap, wide && s.wide]}>
    <View style={[s.column, wide && s.flex]}>{summary}</View>
    <View style={[s.column, wide && s.flex]}>
      <AppText style={s.label}>全部记录</AppText>
      {children}
    </View>
  </View>;
}

const s = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 940, alignSelf: 'center', gap: 18 },
  wide: { flexDirection: 'row', alignItems: 'flex-start' },
  flex: { flex: 1 },
  column: { gap: 8, minWidth: 0 },
  label: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground, paddingLeft: 4, fontWeight: '500' },
});

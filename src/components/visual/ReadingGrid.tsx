import { isWideLayout } from '@/components/platform/adaptive-layout';
import { Children, type ReactNode } from 'react';
import { View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';

/** The workbench's medium reading width, with a one-column fallback on phones. */
export function ReadingGrid({ children, gap }: { children: ReactNode; gap: number }) {
  const wide = isWideLayout(useLayoutDimensions().width);
  const cards = Children.toArray(children);
  const spacing = wide ? gap + 3 : gap;
  return <View style={{ gap: spacing }}>
    {wide ? cards.map((child, i) => i % 2 === 0 && (
      <View key={i} style={{ flexDirection: 'row', gap: spacing }}>
        <View style={{ flex: 1 }}>{child}</View>
        <View style={{ flex: 1 }}>{cards[i + 1]}</View>
      </View>
    )) : cards}
  </View>;
}

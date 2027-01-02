import type { PropsWithChildren } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';

import { resolveAppFrameWidth } from './useAppViewportDimensions';
import { useLayoutDimensions } from './useLayoutDimensions';

export function AppContentFrame({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const { width } = useLayoutDimensions();
  const contentWidth = resolveAppFrameWidth(width);
  // Keep native compact pages stretched inside their safe area. Never replace
  // the child tree when resizing an active recording or exam.
  const frame: ViewStyle | undefined = Platform.OS === 'web' || contentWidth < width
    ? { alignSelf: 'center', width: contentWidth, maxWidth: '100%' }
    : undefined;
  return <View style={[style, frame]} testID="app-content-frame">{children}</View>;
}

import { Platform } from 'react-native';

import { resolveContentWidth } from './adaptive-layout';
import { useLayoutDimensions } from './useLayoutDimensions';

export function resolveAppFrameWidth(windowWidth: number) {
  return Platform.OS === 'android' ? windowWidth : resolveContentWidth(windowWidth);
}

/** Content coordinates for controls inside AppContentFrame, including live window resizing. */
export function useAppViewportDimensions() {
  const viewport = useLayoutDimensions();
  const width = resolveAppFrameWidth(viewport.width);
  return width === viewport.width ? viewport : { ...viewport, width };
}

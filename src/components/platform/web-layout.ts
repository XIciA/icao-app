import { useMemo } from 'react';
import {
  CONTENT_LAYOUT as WEB_CONTENT_LAYOUT,
  DESKTOP_FRAME_MIN_WIDTH,
  resolveContentWidth as resolveWebContentWidth,
} from './adaptive-layout';
import { useLayoutDimensions } from './useLayoutDimensions';

export const WEB_LAYOUT_BREAKPOINTS = Object.freeze({
  desktop: DESKTOP_FRAME_MIN_WIDTH,
  tablet: 768,
});

export { WEB_CONTENT_LAYOUT, resolveWebContentWidth };

export type WebLayoutMode = 'mobile' | 'tablet' | 'desktop';

export function resolveWebLayoutMode(width: number): WebLayoutMode {
  if (width >= WEB_LAYOUT_BREAKPOINTS.desktop) return 'desktop';
  if (width >= WEB_LAYOUT_BREAKPOINTS.tablet) return 'tablet';
  return 'mobile';
}

export function useWebLayout() {
  const viewport = useLayoutDimensions();
  const mode = useMemo(() => resolveWebLayoutMode(viewport.width), [viewport.width]);
  const contentWidth = useMemo(() => resolveWebContentWidth(viewport.width), [viewport.width]);

  return {
    ...viewport,
    contentWidth,
    isDesktop: mode === 'desktop',
    isMobile: mode === 'mobile',
    isTablet: mode === 'tablet',
    mode,
  } as const;
}

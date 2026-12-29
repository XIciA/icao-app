import { useLayoutDimensions } from './useLayoutDimensions';

import { resolveWebContentWidth } from './web-layout';

export function useAppViewportDimensions() {
  const viewport = useLayoutDimensions();
  return { ...viewport, width: resolveWebContentWidth(viewport.width) };
}

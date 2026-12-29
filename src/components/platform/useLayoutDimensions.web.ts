import { useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';

function layoutWidth() {
  return typeof document === 'undefined' ? 0 : document.documentElement?.clientWidth || 0;
}

function subscribe(notify: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
}

const serverWidth = () => 0;

export function useLayoutDimensions() {
  const viewport = useWindowDimensions();
  // Safari page zoom changes the layout viewport. RN Web multiplies the visual
  // viewport by its scale, which can leave that value unchanged across resizes.
  const width = useSyncExternalStore(subscribe, layoutWidth, serverWidth);
  return width > 0 && width !== viewport.width ? { ...viewport, width } : viewport;
}

import { useLayoutEffect, useRef, useState } from 'react';
import type { View } from 'react-native';

import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { spacing } from '@/theme';
import { SPEED_MENU_HEIGHT, SPEED_MENU_WIDTH } from './study-audio-styles';

// measureInWindow and the modal share window coordinates even on a centered page.
export function useSpeedMenuAnchor(visible: boolean) {
  const { width, height } = useLayoutDimensions();
  const speedButtonRef = useRef<View>(null);
  const [anchor, setAnchor] = useState<{ right: number; top: number; bottom: number }>();
  useLayoutEffect(() => {
    if (!visible) return;
    let active = true;
    speedButtonRef.current?.measureInWindow((x, y, w, h) => {
      if (active && w > 0 && h > 0) setAnchor({ right: x + w, top: y, bottom: y + h });
    });
    return () => { active = false; };
  }, [visible, width, height]);

  const gap = spacing[2];
  const above = (anchor?.top ?? height) - SPEED_MENU_HEIGHT - gap;
  const top = anchor && above < gap ? anchor.bottom + gap : above;
  const left = (anchor?.right ?? width - spacing[5]) - SPEED_MENU_WIDTH;
  const speedMenuPosition = visible ? {
    left: Math.max(gap, Math.min(width - SPEED_MENU_WIDTH - gap, left)),
    top: Math.max(gap, Math.min(height - SPEED_MENU_HEIGHT - gap, top)),
  } : undefined;
  return { speedButtonRef, speedMenuPosition };
}

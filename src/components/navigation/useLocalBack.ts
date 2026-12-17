import { usePreventRemove } from '@react-navigation/native';
import { useRef } from 'react';
import { Platform } from 'react-native';

/** Buttons and system back share one action, including pending-save protection. */
export function useLocalBack(enabled: boolean, onBack: () => void, layer?: string) {
  const last = useRef<{ layer?: string; until: number } | undefined>(undefined);
  const back = () => {
    // A newly revealed parent screen must accept its own back press immediately.
    const now = Date.now();
    if (last.current && last.current.layer === layer && now < last.current.until) return;
    last.current = { layer, until: now + 450 };
    onBack();
  };
  usePreventRemove(Platform.OS !== 'web' && enabled, back);
  return back;
}

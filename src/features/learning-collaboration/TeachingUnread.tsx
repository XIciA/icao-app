import { useEffect, useRef } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { StyleSheet, View } from 'react-native';
import type { TeachingItem } from '@icao/contracts/learning-collaboration';
import { colors } from '@/theme';
import { captureCollaborationOwner, collaborationRequest, refreshTeachingDashboardStrict } from './client';

export function TeachingUnreadDot({ unread, floating = false }: { unread?: boolean; floating?: boolean }) {
  return unread ? <View accessibilityLabel="有新内容" accessibilityRole="image" style={[styles.dot, floating && styles.floating]} /> : null;
}
/** Only the detail screen acknowledges the exact recipient revision it rendered. */
export function useTeachingRead(item?: TeachingItem) {
  const focused = useIsFocused();
  const inFlight = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focused || !item?.unread || !item.unreadVersion) return;
    const key = `${item.id}:${item.unreadVersion}`;
    if (inFlight.current === key) return;
    inFlight.current = key;
    const assertOwner = captureCollaborationOwner();
    void (async () => {
      try {
        assertOwner();
        await collaborationRequest(`/items/${item.id}/read`, { method: 'POST', body: { version: item.unreadVersion } });
        assertOwner();
        await refreshTeachingDashboardStrict();
      } catch { /* Keep the dot if acknowledgement fails; refresh or re-entry retries. */ }
      finally { if (inFlight.current === key) inFlight.current = undefined; }
    })();
  }, [focused, item]);
}
const styles = StyleSheet.create({
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent, flexShrink: 0 },
  floating: { position: 'absolute', right: -2, top: -2, borderWidth: 2, borderColor: colors.card, width: 12, height: 12, borderRadius: 6 },
});

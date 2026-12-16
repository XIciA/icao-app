import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { loadHotspotBriefs, refreshHotspotDirectory } from '@/features/content/hotspot/repository.native';
import type { VocabularyBookId } from '@/features/vocabulary/types';

export const bookArt: Partial<Record<VocabularyBookId, string>> = {
  preview: 'vocab-preview', icao4: 'vocab-level4', icao5: 'vocab-level5',
};

export type BriefLoadStatus = 'loading' | 'ready' | 'cached' | 'error';

export function useDiscoveryBriefs(onStatus?: (status: BriefLoadStatus) => void, attempt = 0) {
  const [briefs, setBriefs] = useState(loadHotspotBriefs);
  useFocusEffect(useCallback(() => {
    let active = true;
    onStatus?.('loading');
    void refreshHotspotDirectory().then(result => {
      if (!active) return;
      setBriefs(result.briefs);
      onStatus?.(result.warning ? 'cached' : 'ready');
    }).catch(() => {
      // Retain the last public index even if a refresh fails.
      if (active) onStatus?.('error');
    });
    return () => { active = false; };
    // Retrying invalidates the current focused request even if the source did not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onStatus, attempt]));
  return briefs;
}

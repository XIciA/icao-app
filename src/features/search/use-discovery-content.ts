import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { loadHotspotBriefs, refreshHotspotDirectory } from '@/features/content/hotspot/repository.native';
import type { VocabularyBookId } from '@/features/vocabulary/types';

export const bookArt: Partial<Record<VocabularyBookId, string>> = {
  preview: 'vocab-preview', icao4: 'vocab-level4', icao5: 'vocab-level5',
};

export function useDiscoveryBriefs() {
  const [briefs, setBriefs] = useState(loadHotspotBriefs);
  useFocusEffect(useCallback(() => {
    let active = true;
    void refreshHotspotDirectory().then(result => {
      if (active) setBriefs(result.briefs);
    }).catch(() => { /* The last public index remains usable offline. */ });
    return () => { active = false; };
  }, []));
  return briefs;
}

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { normalizeStudyScope } from '@icao/contracts';
import { useProfile } from '@/features/account/profile-store.native';
import { nativeCommerceEnvironmentSnapshot, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { getEmbeddedQuestionBanks, loadQuestionBank, subscribeQuestionBankCatalog } from '../data/repository.native';
import { scopeDataset } from '../lib/study-scope';

export function useStudyCatalog(enabled = true) {
  const profile = useProfile();
  return useCatalog(enabled, profile);
}

export function usePublicStudyCatalog(enabled: boolean) {
  return useCatalog(enabled, { target: 'icao5-first', studyScope: 'all' });
}

function useCatalog(enabled: boolean, profile: Pick<ReturnType<typeof useProfile>, 'target' | 'studyScope'>) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot, nativeCommerceEnvironmentSnapshot);
  const [loaded, setLoaded] = useState<{ owner: string; datasets: ReturnType<typeof getEmbeddedQuestionBanks> }>();
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let active = true;
    // A slow cache read in one bank must not overwrite another bank's live refresh.
    const refreshed = new Set<string>();
    const publish = (dataset: ReturnType<typeof getEmbeddedQuestionBanks>[number]) => {
      if (!active) return;
      setLoaded(current => {
        const datasets = current?.owner === owner ? current.datasets : getEmbeddedQuestionBanks();
        const previous = datasets.find(bank => bank.id === dataset.id);
        if (current?.owner === owner && JSON.stringify(previous) === JSON.stringify(dataset)) return current;
        return { owner, datasets: datasets.map(bank => bank.id === dataset.id ? dataset : bank) };
      });
    };
    const unsubscribe = subscribeQuestionBankCatalog(dataset => {
      refreshed.add(dataset.id);
      publish(dataset);
    });
    for (const bank of getEmbeddedQuestionBanks()) {
      void loadQuestionBank(bank.id).then(result => {
        if (!refreshed.has(bank.id) && result?.dataset) publish(result.dataset);
      }).catch(() => { /* Retain the last known directory for just this bank. */ });
    }
    return () => { active = false; unsubscribe(); };
  }, [owner, enabled]));
  return useMemo(() => (loaded?.owner === owner ? loaded.datasets : getEmbeddedQuestionBanks())
    .map((bank) => scopeDataset(bank, normalizeStudyScope(profile.studyScope), profile.target))
    .filter((bank) => bank.declaredCardCount > 0), [loaded, owner, profile.studyScope, profile.target]);
}

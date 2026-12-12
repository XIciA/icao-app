import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { normalizeStudyScope } from '@icao/contracts';
import { useProfile } from '@/features/account/profile-store.native';
import { nativeCommerceEnvironmentSnapshot, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { getEmbeddedQuestionBanks, loadQuestionBank, subscribeQuestionBankCatalog } from '../data/repository.native';
import { scopeDataset } from '../lib/study-scope';

export function useStudyCatalog(enabled = true) {
  const profile = useProfile();
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot, nativeCommerceEnvironmentSnapshot);
  const [loaded, setLoaded] = useState<{ owner: string; datasets: ReturnType<typeof getEmbeddedQuestionBanks> }>();
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let active = true;
    void Promise.all(getEmbeddedQuestionBanks().map(async (bank) => (await loadQuestionBank(bank.id))?.dataset ?? bank))
      .then((datasets) => { if (active) setLoaded(current => current?.owner === owner && JSON.stringify(current.datasets) === JSON.stringify(datasets) ? current : { owner, datasets }); })
      .catch(() => { /* The built-in directory remains usable offline. */ });
    const unsubscribe = subscribeQuestionBankCatalog(dataset => {
      if (active) setLoaded(current => {
        const datasets = current?.owner === owner ? current.datasets : getEmbeddedQuestionBanks();
        const previous = datasets.find(bank => bank.id === dataset.id);
        if (current?.owner === owner && JSON.stringify(previous) === JSON.stringify(dataset)) return current;
        return { owner, datasets: datasets.map(bank => bank.id === dataset.id ? dataset : bank) };
      });
    });
    return () => { active = false; unsubscribe(); };
  }, [owner, enabled]));
  return useMemo(() => (loaded?.owner === owner ? loaded.datasets : getEmbeddedQuestionBanks())
    .map((bank) => scopeDataset(bank, normalizeStudyScope(profile.studyScope), profile.target))
    .filter((bank) => bank.declaredCardCount > 0), [loaded, owner, profile.studyScope, profile.target]);
}

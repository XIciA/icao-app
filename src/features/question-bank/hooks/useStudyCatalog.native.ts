import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { normalizeStudyScope } from '@icao/contracts';
import { useProfile } from '@/features/account/profile-store.native';
import { nativeCommerceEnvironmentSnapshot, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { commerceContentAccessSnapshot, subscribeCommerceEntitlementChanges } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { getEmbeddedQuestionBanks, loadQuestionBank, subscribeQuestionBankCatalog } from '../data/repository.native';
import { scopeDataset } from '../lib/study-scope';

// Catalogs are JSON data. Compare the full contents (including access and
// release data) without building two large strings on every focus event.
function equalCatalogValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equalCatalogValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(b, key) || !equalCatalogValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

export function useStudyCatalog(enabled = true) {
  const profile = useProfile();
  return useCatalog(enabled, profile);
}

export function usePublicStudyCatalog(enabled: boolean) {
  return useCatalog(enabled, { target: 'icao5-first', studyScope: 'all' }, true);
}

function useCatalog(enabled: boolean, profile: Pick<ReturnType<typeof useProfile>, 'target' | 'studyScope'>, publicOnly = false) {
  const environment = useSyncExternalStore(subscribeNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot, nativeCommerceEnvironmentSnapshot);
  const access = useSyncExternalStore(subscribeCommerceEntitlementChanges, commerceContentAccessSnapshot, commerceContentAccessSnapshot);
  const owner = JSON.stringify([environment, access, publicOnly]);
  const [loaded, setLoaded] = useState<{ owner: string; datasets: ReturnType<typeof getEmbeddedQuestionBanks> }>();
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    let active = true;
    // A slow cache read in one bank must not overwrite another bank's live refresh.
    const refreshed = new Set<string>();
    const publish = (dataset: ReturnType<typeof getEmbeddedQuestionBanks>[number], refreshedRemotely = false) => {
      // The auth surface may already show the guest home while logout is
      // retiring the previous commerce owner and its in-flight catalog.
      if (!active || (publicOnly && dataset.access?.membershipActive)) return;
      if (refreshedRemotely) refreshed.add(dataset.id);
      setLoaded(current => {
        const datasets = current?.owner === owner ? current.datasets : getEmbeddedQuestionBanks();
        const previous = datasets.find(bank => bank.id === dataset.id);
        if (current?.owner === owner && equalCatalogValue(previous, dataset)) return current;
        return { owner, datasets: datasets.map(bank => bank.id === dataset.id ? dataset : bank) };
      });
    };
    const unsubscribe = subscribeQuestionBankCatalog(dataset => publish(dataset, true));
    for (const bank of getEmbeddedQuestionBanks()) {
      void loadQuestionBank(bank.id).then(result => {
        if (!refreshed.has(bank.id) && result?.dataset) publish(result.dataset);
      }).catch(() => { /* Retain the last known directory for just this bank. */ });
    }
    return () => { active = false; unsubscribe(); };
  }, [owner, enabled, publicOnly]));
  return useMemo(() => (enabled && loaded?.owner === owner ? loaded.datasets : getEmbeddedQuestionBanks())
    .map((bank) => scopeDataset(bank, normalizeStudyScope(profile.studyScope), profile.target))
    .filter((bank) => bank.declaredCardCount > 0), [enabled, loaded, owner, profile.studyScope, profile.target]);
}

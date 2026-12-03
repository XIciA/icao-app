import { useCallback, useContext, useEffect, useState } from 'react';

import { isEdgeOneProductionWeb } from '@/config/web-runtime';
import { resolveQuestionBankAsset, resolveRemoteQuestionBankAsset } from '../platform/resource-service';
import { QuestionBankAssetResolverContext, type QuestionBankAssetResolver } from './asset-resolver-context';
export { QuestionBankAssetResolverContext } from './asset-resolver-context';

type AssetState = {
  path?: string;
  resolver?: QuestionBankAssetResolver;
  resolving: boolean;
  uri?: string;
  error?: string;
  unavailable?: boolean;
};

/** Shared snapshots resolve only through their student-scoped resource authority. */
export function useQuestionBankAsset(path?: string, resolver?: QuestionBankAssetResolver) {
  const contextResolver = useContext(QuestionBankAssetResolverContext);
  const sharedResolver = resolver ?? contextResolver;
  const production = isEdgeOneProductionWeb();
  const local = sharedResolver ? undefined : resolveQuestionBankAsset(path);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AssetState>({ path, resolver: sharedResolver, resolving: Boolean(path && (production || sharedResolver)), uri: local });

  useEffect(() => {
    let active = true;
    const base = { path, resolver: sharedResolver };
    if (!path || (!production && !sharedResolver)) {
      setState({ ...base, resolving: false, uri: local });
      return () => { active = false; };
    }
    setState({ ...base, resolving: true, uri: local });
    void (sharedResolver ? sharedResolver(path) : resolveRemoteQuestionBankAsset(path, { forceRefresh: attempt > 0 }))
      .then((remote) => {
        if (active) setState({ ...base, resolving: false, uri: remote ?? local,
          ...(!remote && sharedResolver ? { unavailable: true, error: '共享资源暂时无法加载' } : {}) });
      })
      .catch(() => {
        if (active) setState({ ...base, resolving: false, uri: local,
          ...(sharedResolver ? { unavailable: true, error: '共享资源暂时无法加载' } : {}) });
      });
    return () => { active = false; };
  }, [attempt, local, path, production, sharedResolver]);

  const retry = useCallback(() => {
    if (production || sharedResolver) setAttempt((current) => current + 1);
  }, [production, sharedResolver]);
  const current = state.path === path && state.resolver === sharedResolver ? state : {
    path, resolving: Boolean(path && (production || sharedResolver)), uri: local,
  } as AssetState;
  return { uri: current.uri, resolving: current.resolving, error: current.error, unavailable: current.unavailable, retry };
}

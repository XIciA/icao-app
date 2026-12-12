import { useCallback, useContext, useEffect, useState } from 'react';

import { classifyRequestError, type ClassifiedRequestError } from '@/platform/request-error';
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
  failure?: ClassifiedRequestError;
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
    setState(previous => ({ ...base, resolving: !(previous.path === path && previous.resolver === sharedResolver && previous.uri), uri: previous.path === path && previous.resolver === sharedResolver ? previous.uri ?? local : local }));
    void (sharedResolver ? sharedResolver(path) : resolveRemoteQuestionBankAsset(path, { forceRefresh: attempt > 0 }))
      .then((remote) => {
        if (!remote && sharedResolver) throw new Error('shared_resource_unavailable');
        if (active) setState({ ...base, resolving: false, uri: remote ?? local,
          ...(!remote && sharedResolver ? { unavailable: true, error: '共享资源暂时无法加载' } : {}) });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const classified = classifyRequestError(error);
        const failure = sharedResolver && classified.action === 'download'
          ? { ...classified, action: 'retry' as const, retryable: true } : classified;
        const transient = ['network', 'service', 'rate-limited'].includes(failure.category);
        setState(previous => {
          if (!active) return previous;
          if (failure.category === 'cancelled') return { ...previous, resolving: false };
          const retained = transient && previous.path === path && previous.resolver === sharedResolver ? previous.uri ?? local : undefined;
          return { ...base, resolving: false, uri: retained, failure, unavailable: !retained,
            error: failure.category === 'unknown' ? '资源暂时无法加载' : failure.title };
        });
      });
    return () => { active = false; };
  }, [attempt, local, path, production, sharedResolver]);

  const retry = useCallback(() => {
    if (production || sharedResolver) setAttempt((current) => current + 1);
  }, [production, sharedResolver]);
  const current = state.path === path && state.resolver === sharedResolver ? state : {
    path, resolving: Boolean(path && (production || sharedResolver)), uri: local,
  } as AssetState;
  return { failure: current.failure, uri: current.uri, resolving: current.resolving, error: current.error, unavailable: current.unavailable, retry };
}

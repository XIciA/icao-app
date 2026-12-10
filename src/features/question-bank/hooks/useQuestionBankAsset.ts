import { useContext, useCallback, useEffect, useRef, useState } from 'react';

import { classifyRequestError, type ClassifiedRequestError } from '@/platform/request-error';
import { useConnectivity } from '../platform/use-connectivity';
import { resolveQuestionBankAsset, resolveRemoteQuestionBankAsset } from '../platform/resource-service';

import { QuestionBankAssetResolverContext } from './asset-resolver-context';
export { QuestionBankAssetResolverContext } from './asset-resolver-context';

type QuestionBankAssetState = {
  path?: string;
  resolver?: (path: string) => Promise<string | undefined>;
  failure?: ClassifiedRequestError;
  uri?: string;
  resolving: boolean;
  error?: string;
  unavailable?: boolean;
};

export function useQuestionBankAsset(path?: string, resolver?: (path: string) => Promise<string | undefined>): { uri?: string; resolving: boolean; error?: string; unavailable?: boolean; failure?: ClassifiedRequestError; retry(): void } {
  const contextResolver = useContext(QuestionBankAssetResolverContext);
  const sharedResolver = resolver ?? contextResolver;
  const connectivity = useConnectivity();
  const [state, setState] = useState<QuestionBankAssetState>({
    path, resolver: sharedResolver,
    uri: sharedResolver ? undefined : resolveQuestionBankAsset(path),
    resolving: Boolean(path),
  });
  const [attempt, setAttempt] = useState(0);
  const previousConnectivity = useRef(connectivity);
  useEffect(() => {
    const recovered = previousConnectivity.current === 'offline' && connectivity === 'online';
    previousConnectivity.current = connectivity;
    // A healthy local player must survive connectivity changes without replacing
    // its source or resetting playback. Only retry an unavailable resource.
    if (recovered && state.unavailable) setAttempt(value => value + 1);
  }, [connectivity, state.unavailable]);

  useEffect(() => {
    let active = true;
    const local = sharedResolver ? undefined : resolveQuestionBankAsset(path);
    setState(previous => ({ path, resolver: sharedResolver, uri: previous.path === path && previous.resolver === sharedResolver ? previous.uri ?? local : local, resolving: Boolean(path) && !(previous.path === path && previous.resolver === sharedResolver && previous.uri) }));
    if (!path) {
      setState({ path, resolver: sharedResolver, uri: undefined, resolving: false });
      return () => { active = false; };
    }
    void (sharedResolver ? sharedResolver(path) : resolveRemoteQuestionBankAsset(path, { forceRefresh: attempt > 0 }))
      .then((remote) => {
        if (!remote && sharedResolver) throw new Error('shared_resource_unavailable');
        if (active) setState({ path, resolver: sharedResolver, uri: remote ?? local, resolving: false });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const classified = classifyRequestError(error);
        // Shared snapshots must never route into the viewer's ordinary downloads.
        const failure = sharedResolver && classified.action === 'download'
          ? { ...classified, action: 'retry' as const, retryable: true } : classified;
        const transient = ['network', 'service', 'rate-limited'].includes(failure.category);
        setState(previous => {
          if (!active) return previous;
          const retained = transient && previous.path === path && previous.resolver === sharedResolver ? previous.uri ?? local : undefined;
          if (failure.category === 'cancelled') return { ...previous, resolving: false };
          return { path, resolver: sharedResolver, uri: retained, resolving: false,
            error: failure.category === 'unknown' ? '资源暂时无法加载' : failure.title,
            failure, unavailable: !retained };
        });
      });
    return () => { active = false; };
  }, [attempt, path, sharedResolver]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);
  const currentState = state.path === path && state.resolver === sharedResolver
    ? state
    : { path, uri: sharedResolver ? undefined : resolveQuestionBankAsset(path), resolving: Boolean(path) };
  return { failure: currentState.failure, unavailable: currentState.unavailable, error: currentState.error, uri: currentState.uri, resolving: currentState.resolving, retry };
}

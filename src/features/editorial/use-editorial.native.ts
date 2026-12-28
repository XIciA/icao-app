import type { EditorialArticle, EditorialArticleSummary, EditorialDetailResponse, EditorialListResponse } from '@icao/contracts';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { artworkSources } from '@/components/visual/artwork-sources';
import { useAuth } from '@/features/auth/AuthProvider';

import * as repository from './repository';
import type { EditorialLoadSource } from './repository';

// This hook is also used by the Web discovery rail. Keep the runtime imports
// platform-resolved. The Web repository may ignore the optional cache callback.
const { loadResourceEditorial: loadList, loadEditorialArticle: loadDetail, resolveEditorialCover,
  subscribeEditorialAvailability = () => () => undefined, editorialWithdrawn = () => false,
} = repository as typeof import('./repository.native');

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'empty'; verified?: boolean }
  | { status: 'error'; error: unknown; retry: () => void }
  | { status: 'ready'; value: T; source: EditorialLoadSource; warning: boolean; verified?: boolean };

type Summary = EditorialArticleSummary & { coverUrl?: string };
type Article = EditorialArticle & { coverUrl?: string };

export function useResourceEditorial(coverLimit = Infinity, refreshKey = 0) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState<Summary[]>>({ status: 'loading' });
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useFocusEffect(useCallback(() => {
    let active = true;
    let current: EditorialListResponse | undefined;
    let next = 0;
    let count = 0;
    let resolving = 0;
    const sign = async () => {
      resolving++;
      try {
        while (active && current && next < count) {
          const release = current;
          const index = next++;
          const item = release.items[index];
          if (artworkSources['article-' + item.slug] != null) continue;
          const coverUrl = await resolveEditorialCover(item).catch(() => undefined);
          if (!active || current !== release || !coverUrl) continue;
          setState(previous => previous.status === 'ready' && previous.value[index]?.slug === item.slug
            ? { ...previous, value: previous.value.map((row, i) => i === index ? { ...row, coverUrl } : row) }
            : previous);
        }
      } finally { resolving--; }
    };
    function show(data: EditorialListResponse, source: EditorialLoadSource = 'cache', warning = false, verified = false) {
      if (!active) return;
      const unchanged = current && (current === data || (!!data.checksum && data.checksum === current.checksum));
      setState(previous => {
        if (!data.items.length) return { status: 'empty', verified };
        if (unchanged && previous.status === 'ready') return { ...previous, source, warning, verified };
        const covers = new Map(previous.status === 'ready' ? previous.value.map(row => [row.slug, row]) : []);
        const value = data.items.map(row => {
          const prior = covers.get(row.slug);
          return prior?.coverUrl && prior.cover.checksum === row.cover.checksum ? { ...row, coverUrl: prior.coverUrl } : row;
        });
        return { status: 'ready', value, source, warning, verified };
      });
      if (unchanged) return;
      current = data;
      next = 0;
      count = Math.min(data.items.length, Math.max(0, Math.floor(coverLimit)));
      // Cached covers and their refreshed replacements share one bounded queue.
      while (resolving < 4 && next < count) void sign();
    }
    setState(previous => previous.status === 'ready' || previous.status === 'empty' ? { ...previous, verified: false } : { status: 'loading' });
    void loadList(show).then(result => show(result.data, result.source, Boolean(result.warning), !result.warning)).catch((error: unknown) => {
      if (!active) return;
      const status = (error as { status?: number })?.status;
      setState(previous => previous.status === 'ready' && status !== 401 && status !== 403 && status !== 404 && status !== 410
        ? { ...previous, warning: true, verified: false } : { status: 'error', error, retry });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, retry, coverLimit, refreshKey]));
  return state;
}

export function useEditorialArticle(slug: string): LoadState<Article> {
  const accountId = useAuth().account?.accountId;
  const withdrawn = useSyncExternalStore(subscribeEditorialAvailability, () => editorialWithdrawn(slug), () => false);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{ slug: string; accountId?: string; state: LoadState<Article> }>();
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    let active = true;
    let current: EditorialDetailResponse | undefined;
    function update(state: LoadState<Article>) {
      if (active) setSnapshot({ slug, accountId, state });
    }
    function show(data: EditorialDetailResponse, source: EditorialLoadSource = 'cache', warning = false, coverUrl?: string) {
      if (!active) return;
      if (current && (current === data || (!!data.checksum && data.checksum === current.checksum))) {
        setSnapshot(previous => previous?.state.status === 'ready'
          ? { ...previous, state: { ...previous.state, source, warning } } : previous);
        return;
      }
      current = data;
      const article = data.article;
      update({ status: 'ready', value: coverUrl ? { ...article, coverUrl } : article, source, warning });
      if (coverUrl || artworkSources['article-' + slug] != null) return;
      void resolveEditorialCover(article).then(url => {
        if (!active || !url || current !== data) return;
        setSnapshot(previous => previous?.state.status === 'ready'
          ? { ...previous, state: { ...previous.state, value: { ...article, coverUrl: url } } } : previous);
      }).catch(() => undefined);
    }
    setSnapshot(previous => previous?.slug === slug && previous.accountId === accountId && previous.state.status === 'ready'
      ? previous : undefined);
    if (withdrawn) return;
    void loadDetail(slug, show, accountId ?? null).then(result => {
      if (!result) update({ status: 'empty' });
      else show(result.data, result.source, Boolean(result.warning), result.coverUrl);
    }).catch((error: unknown) => update({ status: 'error', error, retry }));
    return () => { active = false; };
  }, [attempt, retry, slug, accountId, withdrawn]);
  if (withdrawn) return { status: 'empty' };
  return snapshot?.slug === slug && snapshot.accountId === accountId ? snapshot.state : { status: 'loading' };
}

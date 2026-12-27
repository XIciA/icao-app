import type { EditorialArticle, EditorialArticleSummary } from '@icao/contracts';
import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { artworkSources } from '@/components/visual/artwork-sources';

import {
  loadEditorialArticle,
  loadResourceEditorial,
  resolveEditorialCover,
  type EditorialLoadSource,
} from './repository';

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error'; error: unknown; retry: () => void }
  | { status: 'ready'; value: T; source: EditorialLoadSource; warning: boolean };

export function useResourceEditorial(coverLimit = Infinity) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState<(EditorialArticleSummary & { coverUrl?: string })[]>>({ status: 'loading' });
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useFocusEffect(useCallback(() => {
    let active = true;
    setState({ status: 'loading' });
    void loadResourceEditorial()
      .then(async (result) => {
        if (!active) return;
        const items = result.data.items;
        setState(items.length === 0
          ? { status: 'empty' }
          : { status: 'ready', value: items, source: result.source, warning: Boolean(result.warning) });
        // Text is usable immediately; slow cover signing must not gate the list.
        const count = Math.min(items.length, Math.max(0, Math.floor(coverLimit)));
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(4, count) }, async () => {
          while (active && next < count) {
            const index = next++;
            if (artworkSources['article-' + items[index].slug] != null) continue;
            const coverUrl = await resolveEditorialCover(items[index]).catch(() => undefined);
            if (!active || !coverUrl) continue;
            setState(current => current.status === 'ready'
              ? { ...current, value: current.value.map((item, i) => i === index ? { ...item, coverUrl } : item) }
              : current);
          }
        }));
      })
      .catch((error: unknown) => {
        if (active) setState({ status: 'error', error, retry });
      });
    return () => {
      active = false;
    };
    // A retry invalidates the focused loader even when its inputs stay unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, retry, coverLimit]));
  return state;
}

export function useEditorialArticle(slug: string) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState<EditorialArticle & { coverUrl?: string }>>({ status: 'loading' });
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    void loadEditorialArticle(slug)
      .then(async (result) => {
        if (!active) return;
        if (!result) {
          setState({ status: 'empty' });
          return;
        }
        setState({
          status: 'ready', value: result.data.article,
          source: result.source, warning: Boolean(result.warning),
        });
        if (artworkSources['article-' + result.data.article.slug] != null) return;
        const coverUrl = await resolveEditorialCover(result.data.article).catch(() => undefined);
        if (active && coverUrl) {
          setState(current => current.status === 'ready'
            ? { ...current, value: { ...current.value, coverUrl } } : current);
        }
      })
      .catch((error: unknown) => {
        if (active) setState({ status: 'error', error, retry });
      });
    return () => {
      active = false;
    };
  }, [attempt, retry, slug]);
  return state;
}

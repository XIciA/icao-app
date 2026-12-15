import { useEffect, useRef, useState } from 'react';
import Storage from '@/platform/storage';
import { VOCABULARY_ORDER_KEY, type VocabularyStudyOrder } from './study-order';

const alphaKey = VOCABULARY_ORDER_KEY + '.alphabetical-start';

export function useStudyOrder() {
  const [order, setOrder] = useState<VocabularyStudyOrder>('frequency');
  const [ready, setReady] = useState(false);
  const alphabetical = useRef<string | undefined>(undefined);
  const changed = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void Promise.all([Storage.getItem(VOCABULARY_ORDER_KEY),Storage.getItem(alphaKey)]).then(([value,token]) => {
      if (active) alphabetical.current = token ?? undefined;
      if (active && !changed.current && (value === 'frequency' || value === 'random' || value === 'alphabetical')) setOrder(value);
    }).catch(() => undefined).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);
  const chooseOrder = (value: VocabularyStudyOrder) => {
    changed.current = true;
    setOrder(value);
    writes.current = writes.current.catch(() => undefined).then(() => Storage.setItem(VOCABULARY_ORDER_KEY, value));
    void writes.current.catch(() => undefined);
  };
  const rememberAlphabetical = (startedAt: string) => {
    alphabetical.current = startedAt;
    writes.current = writes.current.catch(() => undefined).then(() => Storage.setItem(alphaKey, startedAt));
    void writes.current.catch(() => undefined);
  };
  return { order, chooseOrder, ready, alphabetical, rememberAlphabetical };
}

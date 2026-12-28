import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
// Defer file-system and download dependencies until an offline radio session.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const library = () => require('../question-bank/downloads/discovery-offline.native') as typeof import('../question-bank/downloads/discovery-offline.native');
const idle = () => () => undefined;
const none = () => undefined;

const saved = () => library().discoveryDownloads().saved;
export function useRadioDownloads(account?: string) {
  const entries = useSyncExternalStore(account ? library().subscribeDiscoveryDownloads : idle, account ? saved : none, none);
  const [checked, setChecked] = useState<string>();
  useEffect(() => {
    if (!account) { setChecked(undefined); return; }
    let current = true;
    void library().inspectDiscoveryDownloads().catch(() => undefined).then(() => { if (current) setChecked(account); });
    return () => { current = false; };
  }, [account]);
  const items = useMemo(() => account && entries ? Object.values(entries) : undefined, [entries, account]);
  return { items, loading: !!account && checked !== account };
}

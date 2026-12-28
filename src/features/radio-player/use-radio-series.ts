import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getDiscoverySnapshot, loadResource, subscribeDiscoveryCatalog } from '../discovery-next/catalog';
import { resolveSeriesDetail, seriesCatalogs } from './series';
import { useRadioDownloads } from './radio-downloads';
import type { RadioCatalog, RadioTrack } from './types';

const empty: RadioCatalog[] = [];
type Entry = { track: RadioTrack; expires: number };
const idle = () => () => undefined;
type Session = {
  memory: Map<string, Entry>;
  playback: Set<string>;
  requests: Map<string, Promise<RadioTrack>>;
  controller: AbortController;
};

/** Both audio transports consume the same public directory and account-checked,
 * lazy payloads. A queue preview doesn't select a track or start playback. */
export function useRadioSeries(enabled: boolean, account: string | undefined, offline: boolean, selected: string) {
  const { catalog, failed, loaded } = useSyncExternalStore(enabled ? subscribeDiscoveryCatalog : idle, getDiscoverySnapshot, getDiscoverySnapshot);
  const downloads = useRadioDownloads(enabled && offline ? account : undefined);
  const [revision, setRevision] = useState(0);
  const activeTrack = useRef(selected);
  activeTrack.current = selected;
  // A changed login, directory or native download index must sever every
  // in-flight reader, even if two owners requested an identically named item.
  const session = useMemo<Session>(() => ({
    memory: new Map(), playback: new Set(), requests: new Map(), controller: new AbortController(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [enabled, account, offline, catalog.version, downloads.items]);
  const current = useRef(session);
  current.current = session;
  useEffect(() => {
    if (session.controller.signal.aborted) session.controller = new AbortController();
    return () => session.controller.abort();
  }, [session]);
  const base = useMemo(() => enabled && account ? seriesCatalogs(catalog, downloads.items, failed || !loaded || catalog.version === 'local') : empty,
    [account, catalog, downloads.items, enabled, failed, loaded]);
  const catalogs = useMemo(() => {
    if (!revision || !session.memory.size) return base;
    return base.map(item => ({ ...item, tracks: item.tracks.map(track => session.memory.get(track.id)?.track ?? track) }));
  }, [base, revision, session]);
  const resolve = useCallback(async (track: RadioTrack, forceRefresh = false, preview = false) => {
    if (!enabled || !account || !track.series) throw new Error('content_account_changed');
    const { memory, requests, controller, playback } = session;
    const { signal } = controller;
    const key = track.id;
    // Native playback queues the current article/call and three successors.
    // Browsing other transcripts must not leave those tracks without subtitles.
    if (!preview) {
      playback.delete(key);
      playback.add(key);
      if (playback.size > 4) playback.delete(playback.values().next().value!);
    }
    const cached = memory.get(key);
    if (!forceRefresh && cached && cached.expires > Date.now()) return cached.track;
    const pending = requests.get(key);
    if (pending && !forceRefresh) return pending;
    const id = track.series.id;
    const ensureCurrent = () => {
      if (signal.aborted || current.current !== session || requests.get(key) !== task) throw new Error('content_request_cancelled');
    };
    const open = async () => {
      // Load the native file-system dependency only for an explicit selection.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { readDiscoveryDownload } = require('../question-bank/downloads/discovery-offline') as typeof import('../question-bank/downloads/discovery-offline');
      const local = (!forceRefresh || offline) ? await readDiscoveryDownload(id, account).catch(() => undefined) : undefined;
      if (signal.aborted || current.current !== session) throw new Error('content_request_cancelled');
      const detail = local ?? (offline ? undefined : await loadResource(id, { signal, forceRefresh }));
      ensureCurrent();
      const ready = resolveSeriesDetail(track, detail);
      memory.delete(key);
      memory.set(key, { track: ready, expires: Date.now() + 20 * 60_000 });
      // Keep only a small working set (native successors + current + queue previews).
      for (const candidate of memory.keys()) {
        if (memory.size <= 8) break;
        if (candidate !== activeTrack.current && !playback.has(candidate)) memory.delete(candidate);
      }
      setRevision(value => value + 1);
      return ready;
    };
    const task = open();
    requests.set(key, task);
    try { return await task; }
    finally { if (requests.get(key) === task) requests.delete(key); }
  }, [enabled, account, session, offline]);
  // Stable callbacks let native queue operations finish through unrelated bank refreshes.
  // Download changes and live publications can replace the directory while
  // an already prepared player keeps running. Rehydrate only that transcript.
  const lastLoaded = useRef<{ account?: string; id: string } | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !account || !selected.startsWith('discovery:')) { lastLoaded.current = undefined; return; }
    const track = catalogs.find(bank => bank.tracks.some(item => item.id === selected))?.tracks.find(item => item.id === selected);
    if (!track) { lastLoaded.current = undefined; return; }
    if (track.series?.lines) { lastLoaded.current = { account, id: selected }; return; }
    if (lastLoaded.current?.account === account && lastLoaded.current.id === selected) {
      lastLoaded.current = undefined;
      void resolve(track).catch(() => undefined);
    }
  }, [enabled, account, selected, catalogs, resolve]);
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;
  const resolveSeriesTrack = useCallback((track: RadioTrack, force = false) => resolveRef.current(track, force), []);
  const previewSeriesTrack = useCallback((track: RadioTrack, force = false) => resolveRef.current(track, force, true), []);
  const list = useRef(catalogs);
  list.current = catalogs;
  const append = useCallback((banks: RadioCatalog[]) => list.current.length ? banks.concat(list.current) : banks, []);
  return { catalogs, resolveSeriesTrack, previewSeriesTrack, append, loading: offline ? downloads.loading : !loaded && catalog.version === 'local' };
}

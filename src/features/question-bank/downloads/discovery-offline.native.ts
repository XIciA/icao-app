import * as Network from 'expo-network';
import { compactDownloadError } from './download-feedback';
import { discoveryLibrary, discoveryOwner, downloadKey, readSavedItem, removeSavedItem,
  saveItem, scanDownloads, type DownloadEntry, type SavedEntry } from './discovery-library.native';

export async function readDiscoveryDownload(id: string, expectedAccount?: string) {
  try { return (await readSavedItem(id, false, expectedAccount))?.detail; } catch { return undefined; }
}
export async function readEditorialDownload(slug: string, expectedAccount?: string) {
  try { return (await readSavedItem(slug, true, expectedAccount))?.editorial; } catch { return undefined; }
}

type Job = { entry: DownloadEntry; status: string; progress?: number };
type Snapshot = { saved: Record<string, SavedEntry>; jobs: Record<string, Job> };
const empty: Snapshot = { saved: {}, jobs: {} };
const listeners = new Set<() => void>();
const controllers = new Map<string, AbortController>();
let owner: string | undefined;
let state = empty;
let revision = 0;
let scan = 0;
let queue = Promise.resolve();
export const discoveryDownloads = () => owner && owner === discoveryOwner() ? state : empty;
export function subscribeDiscoveryDownloads(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish(next: Snapshot) {
  if (next.saved !== state.saved) revision++;
  state = next;
  for (const listener of listeners) listener();
}
function syncOwner() {
  const identity = discoveryOwner();
  if (identity === owner) return;
  for (const job of controllers.values()) job.abort();
  controllers.clear();
  owner = identity;
  queue = Promise.resolve();
  publish(empty);
}
export function observeDiscoveryDownloads() {
  syncOwner();
  return syncOwner;
}

export async function inspectDiscoveryDownloads(): Promise<void> {
  syncOwner();
  const library = discoveryLibrary();
  if (!library) return;
  const check = ++scan;
  const ticket = revision;
  const { entries, partials } = await scanDownloads(library);
  if (library.identity !== discoveryOwner() || owner !== library.identity) return;
  // Never replace newer completion/deletion state with a slow disk listing.
  if (check !== scan) return;
  if (revision !== ticket) return inspectDiscoveryDownloads();
  const jobs = { ...state.jobs };
  for (const [key, entry] of Object.entries(partials)) jobs[key] ??= { entry, status: '已暂停' };
  publish({ saved: entries, jobs });
}

function patch(key: string, job?: Job, saved?: SavedEntry | null) {
  const next = { jobs: { ...state.jobs }, saved: saved === undefined ? state.saved : { ...state.saved } };
  if (job) next.jobs[key] = job;
  else delete next.jobs[key];
  if (saved) next.saved[key] = saved;
  if (saved === null) delete next.saved[key];
  publish(next);
}

export function startDiscoveryDownload(entry: DownloadEntry, identity: string, cellular: boolean) {
  syncOwner();
  const library = discoveryLibrary();
  if (!library || identity !== library.identity) throw new Error('待登录');
  const key = downloadKey(entry);
  if (controllers.has(key)) return;
  const controller = new AbortController();
  const current = () => controllers.get(key) === controller && identity === discoveryOwner() && !controller.signal.aborted;
  controllers.set(key, controller);
  patch(key, { entry, status: '等待下载' });
  queue = queue.then(async () => {
    if (!current()) return;
    let connection: ReturnType<typeof Network.addNetworkStateListener> | undefined;
    let stopped = '';
    try {
      const check = (network: Network.NetworkState) => {
        if (!current()) return;
        if (network.isConnected === false || network.isInternetReachable === false) stopped = '等待网络';
        else if (!cellular && network.type === Network.NetworkStateType.CELLULAR) stopped = '等待 Wi-Fi';
        if (stopped) {
          controller.abort();
          controllers.delete(key);
          patch(key, { entry, status: stopped });
        }
      };
      connection = Network.addNetworkStateListener(check);
      check(await Network.getNetworkStateAsync());
      if (!current()) return;
      patch(key, { entry, status: '下载中', progress: 0 });
      let last = 0;
      let lastReport = 0;
      const saved = await saveItem(library, entry, {
        current, signal: controller.signal,
        report: value => {
          if (!current() || value <= last) return;
          const now = Date.now();
          if (now - lastReport < 180 && value < 1) return;
          last = value;
          lastReport = now;
          patch(key, { entry, status: '下载中', progress: Math.min(0.98, value) });
        },
      });
      if (current()) patch(key, undefined, saved);
    } catch (error) {
      if (current()) patch(key, { entry, status: compactDownloadError(error) });
    } finally {
      if (controllers.get(key) === controller) controllers.delete(key);
      connection?.remove();
    }
  }).catch(() => undefined);
}

export function pauseDiscoveryDownload(entry: DownloadEntry, identity: string) {
  if (identity !== discoveryOwner() || identity !== owner) return;
  const key = downloadKey(entry);
  controllers.get(key)?.abort();
  controllers.delete(key);
  patch(key, { entry, status: '已暂停', progress: state.jobs[key]?.progress });
}

export function deleteDiscoveryDownload(entry: DownloadEntry, identity: string) {
  const library = discoveryLibrary();
  if (identity !== owner || library?.identity !== identity) return;
  const key = downloadKey(entry);
  controllers.get(key)?.abort();
  controllers.delete(key);
  removeSavedItem(library, entry);
  patch(key, undefined, null);
}

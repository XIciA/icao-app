import { CryptoDigestAlgorithm, digest, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { copyAsync } from 'expo-file-system/legacy';
import { audioSessionOrchestrator } from '@/platform/audio/audio-session-orchestrator';

import { acquireResourceTransfer, processResourceBytes } from '../data/shared-resource-transfers.native';
import { retryResourceTransfer } from './resource-addresses';
import { runResourceWorkers } from './resource-work-queue';

type Asset = { name: string; url: string; size: number; checksum?: string };
export type LocalFile = { name: string; size: number; checksum: string };
export type TransferContext = {
  signal: AbortSignal; current(): boolean; report(value: number): void;
};
const MB = 1024 * 1024;
const hashPattern = /^[0-9a-f]{64}$/;
const extensions = /\.(m4a|mp3|jpg|jpeg|webp|png)$/i;
const invalid = () => new Error('校验失败');
const assertCurrent = (current: () => boolean) => {
  if (!current()) throw new Error('已暂停');
};

async function contentLength(url: string, signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel);
  const timeout = setTimeout(cancel, 12000);
  try {
    if (signal.aborted) throw new Error('已暂停');
    const response = await fetch(url, { method: 'HEAD', signal: controller.signal, cache: 'no-store' });
    if (response.status !== 200) throw Object.assign(new Error('download_http'), { status: response.status });
    return Number(response.headers.get('content-length'));
  } catch (error) {
    if (controller.signal.aborted) throw new Error('network_timeout');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

async function checksum(file: File, size: number, current: () => boolean) {
  if (!file.exists || file.size !== size) throw invalid();
  return processResourceBytes(async () => {
    assertCurrent(current);
    const bytes = await file.bytes();
    if (bytes.length !== size) throw invalid();
    const hash = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, bytes));
    return Array.from(hash).map(b => b.toString(16).padStart(2, '0')).join('');
  });
}

export function localFile(directory: Directory, file: LocalFile) {
  if (!/^[0-9a-f]{64}\.(?:m4a|mp3|jpg|jpeg|webp|png)$/.test(file.name) ||
      !hashPattern.test(file.checksum) || !Number.isSafeInteger(file.size) || file.size <= 0) throw invalid();
  const local = new File(directory, file.name);
  if (!local.exists || local.size !== file.size) throw invalid();
  return local;
}

// Keep URLs only in this short-lived plan. Even if iOS relocates the app container,
// the committed record contains only relative filenames and verified lengths.
export function discoveryAssets() {
  const assets = new Map<string, Asset>();
  async function add(url?: string, expected?: { checksum: string; sizeBytes: number }) {
    if (!url) return undefined;
    const address = new URL(url);
    const ext = extensions.exec(address.pathname)?.[1]?.toLowerCase();
    if (address.protocol !== 'https:' || !ext || address.username || address.password) throw invalid();
    const internal = /^\/v1\/discovery\/assets\/([0-9a-f]{64})\./.exec(address.pathname);
    const hash = expected?.checksum ?? internal?.[1];
    if (hash && !hashPattern.test(hash)) throw invalid();
    const name = (hash ?? await digestStringAsync(CryptoDigestAlgorithm.SHA256, url)) + '.' + ext;
    assets.set(name, { name, url, checksum: hash, size: expected?.sizeBytes ?? 0 });
    return name;
  }

  async function download(directory: Directory, context: TransferContext, previous?: Directory) {
    const { signal, current, report } = context;
    const files = [...assets.values()];
    const completed: LocalFile[] = [];
    const progress = new Map<string, number>();
    let total = 0;
    await runResourceWorkers(files, 2, current, async (asset, active) => {
      if (!asset.size) asset.size = await retryResourceTransfer(() => contentLength(asset.url, signal), active);
      if (!Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 48 * MB) throw invalid();
      total += asset.size;
    });
    let remaining = total;
    let largest = 0;
    const ready = new Set<string>();
    for (const asset of files) {
      const target = new File(directory, asset.name);
      if (target.exists && asset.checksum && target.size === asset.size &&
          await checksum(target, asset.size, current) === asset.checksum) {
        remaining -= asset.size;
        ready.add(asset.name);
      } else largest = Math.max(largest, asset.size);
    }
    if (Paths.availableDiskSpace < remaining + largest * 2 + 64 * MB) throw new Error('空间不足');
    await runResourceWorkers(files, 2, current, async (asset, active) => {
      const target = new File(directory, asset.name);
      const onProgress = (value: number) => {
        progress.set(asset.name, asset.size * value);
        report([...progress.values()].reduce((sum, n) => sum+n, 0) / total);
      };
      // A manual retry can reuse complete, hash-matching assets in the partial directory.
      if (asset.checksum && ready.has(asset.name)) {
        completed.push({ name: asset.name, size: asset.size, checksum: asset.checksum });
        onProgress(1);
        return;
      }
      assertCurrent(active);
      if (target.exists) target.delete();
      // A catalog publish can be unrelated to this item. Reuse matching local
      // media instead of making the user download the same audio again.
      const old = previous && new File(previous, asset.name);
      if (old?.exists && asset.checksum && old.size === asset.size &&
          await checksum(old, asset.size, active) === asset.checksum) {
        assertCurrent(active);
        await copyAsync({ from: old.uri, to: target.uri });
        assertCurrent(active);
        const record = { name: asset.name, size: asset.size, checksum: asset.checksum };
        localFile(directory, record);
        completed.push(record);
        onProgress(1);
        return;
      }
      const transfer = await retryResourceTransfer(() => acquireResourceTransfer(
        'discovery:' + target.uri, asset.url, asset.size, true,
        { isCurrent: active, onProgress, isPlaybackActive: () => Boolean(audioSessionOrchestrator.getActiveOwner()) },
      ), active);
      if (!transfer) throw new Error('download_interrupted');
      try {
        const hash = await checksum(transfer.file, asset.size, active);
        if (asset.checksum && hash !== asset.checksum) throw invalid();
        assertCurrent(active);
        await copyAsync({ from: transfer.file.uri, to: target.uri });
        assertCurrent(active);
        const record = { name: asset.name, size: asset.size, checksum: hash };
        localFile(directory, record);
        completed.push(record);
        onProgress(1);
      } finally { transfer.release(); }
    });
    return completed;
  }
  return { add, download };
}

import Storage from '@/platform/storage';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
const key = (path: string) => `icao.teaching.audio.v1.${path}`;
export async function retainArchiveFile(asset: RecordingAsset, id: string): Promise<RecordingAsset> {
  const blob = await (await fetch(asset.uri)).blob();
  if (blob.size !== asset.byteSize) throw new Error('录音文件不完整，请重试');
  const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('录音保存失败')); reader.readAsDataURL(blob); });
  await Storage.setItem(key(id), data);
  return { ...asset, persistentPath: id, uri: '' };
}
export async function restoreArchiveFile(asset: RecordingAsset): Promise<RecordingAsset> { const uri = asset.persistentPath ? await Storage.getItem(key(asset.persistentPath)) : null; if (!uri) throw new Error('录音文件暂时无法读取'); return { ...asset, uri }; }
export async function discardArchiveFile(asset: RecordingAsset) { if (asset.persistentPath) await Storage.removeItem(key(asset.persistentPath)); }

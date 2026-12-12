import { recordingRepository } from '@/features/question-bank/recording/recording-repository';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
export async function retainArchiveFile(asset: RecordingAsset, id: string): Promise<RecordingAsset> { return recordingRepository.retainForRecord(asset, `teaching-${id}`); }
export async function restoreArchiveFile(asset: RecordingAsset): Promise<RecordingAsset> { const restored = recordingRepository.restoreSaved(asset); if (!restored) throw new Error('录音文件暂时无法读取，已保留待上传记录'); return restored; }
export async function discardArchiveFile(asset: RecordingAsset) { recordingRepository.discard(asset); }

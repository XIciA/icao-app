import { ApiClientError } from '@/platform/api-client';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import { getLearningDataGeneration } from '@/features/sync/learning-sync.native';
import { collaborationRequest, captureCollaborationOwner } from './client';

export function teachingAttachmentErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 400 || error.status === 415) {
      return '附件格式不支持或文件已损坏。请选择 JPG、PNG、WebP、PDF、TXT、DOCX、XLSX 或 ZIP。语音请使用“录音”。';
    }
    if (error.status === 413) return '附件不能超过 32 MB';
    if (error.status === 401 || error.status === 403) return '当前账号无法上传附件，请刷新教学页面后重试。';
    return '附件上传失败，请稍后重试。';
  }
  return error instanceof Error && error.message === '附件不能超过 32 MB'
    ? error.message
    : '附件上传失败，请稍后重试。';
}

export async function uploadTeachingFile(file: File, id: string): Promise<CollaborationMedia> {
  const assertOwner = captureCollaborationOwner();
  const dataGeneration = await getLearningDataGeneration();
  assertOwner();
  const form = new FormData();
  form.append('payload', JSON.stringify({ id, name: file.name, durationMillis: 0, dataGeneration }));
  form.append('audio', file, file.name);
  return collaborationRequest<CollaborationMedia>('/media', { method: 'POST', body: form });
}

export async function uploadTeachingAttachment(
  file: { uri: string; name: string; mimeType: string },
  id: string,
): Promise<CollaborationMedia> {
  const assertOwner = captureCollaborationOwner();
  const dataGeneration = await getLearningDataGeneration();
  assertOwner();
  const form = new FormData();
  form.append('payload', JSON.stringify({ id, name: file.name, durationMillis: 0, dataGeneration }));
  form.append('audio', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
  return collaborationRequest<CollaborationMedia>('/media', { method: 'POST', body: form });
}

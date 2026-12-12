import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { CollaborationMedia } from '@icao/contracts/learning-collaboration';
import type { RecordingAsset } from '@/features/question-bank/recording/types';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import { clientVisibleSignedResourceUrl } from '@/features/question-bank/platform/remote-resource-service.native';
import { getNativeCommerceEnvironmentState, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment.native';
import { captureCollaborationOwner, collaborationRequest } from './client';

export function latestAnswerMedia(rows: CollaborationMedia[]) {
  return rows.filter(row => row.mimeType.startsWith('audio/') && row.durationMillis > 0)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id))[0];
}
/** A playback reference to an existing archive, never a new local or teacher recording. */
export function useLatestAnswerRecording(item: QuestionBankStudyItem | undefined, local: RecordingAsset | undefined, enabled: boolean, sessionId: string) {
  const owner = useSyncExternalStore(subscribeNativeCommerceEnvironment, getNativeCommerceEnvironmentState, getNativeCommerceEnvironmentState);
  const key = `${owner.accountId}:${owner.generation}:${owner.status}:${item?.dataset.id}:${item?.card.id}`;
  const [result, setResult] = useState<{ key: string; media?: CollaborationMedia; error?: boolean }>();
  const [attempt, setAttempt] = useState(0);
  const bankId = item?.dataset.id; const cardId = item?.card.id;
  useEffect(() => {
    if (!enabled || local || !bankId || !cardId || owner.status !== 'active' || !owner.accountId) return;
    let active = true;
    const timer = setTimeout(() => {
      void collaborationRequest<CollaborationMedia[]>(`/media?bankId=${encodeURIComponent(bankId)}&cardId=${encodeURIComponent(cardId)}`)
        .then(rows => { if (active) setResult({ key, media: latestAnswerMedia(rows) }); })
        .catch(() => { if (active) setResult({ key, error: true }); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [enabled, local, bankId, cardId, key, owner.accountId, owner.status, attempt]);
  const media = result?.key === key ? result.media : undefined;
  const archived = useMemo<RecordingAsset | undefined>(() => {
    if (!media || !cardId) return;
    const assertOwner = captureCollaborationOwner();
    const asset: RecordingAsset = { id: media.id, cardId, sessionId, uri: '', durationMillis: media.durationMillis,
      mimeType: media.mimeType, format: media.mimeType.includes('wav') ? 'wav' : media.mimeType.includes('ogg') ? 'ogg' : media.mimeType.includes('mp4') ? 'm4a' : 'webm',
      byteSize: 0, createdAt: media.createdAt ?? '', storageKind: 'web-blob' };
    return { ...asset, resolvePlayback: async () => {
      assertOwner();
      const signed = await collaborationRequest<CollaborationMedia>(`/media/${encodeURIComponent(media.id)}`);
      assertOwner();
      if (!signed.url || !signed.mimeType.startsWith('audio/')) throw new Error('recording_unavailable');
      return { ...asset, uri: clientVisibleSignedResourceUrl(signed.url) };
    } };
  }, [media, cardId, sessionId]);
  return { recording: local ?? (enabled ? archived : undefined), error: !local && result?.key === key && result.error, retry: () => setAttempt(n => n + 1) };
}

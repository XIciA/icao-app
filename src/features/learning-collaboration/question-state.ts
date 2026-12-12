import type { CollaborationQuestion, CollaborationMedia } from '@icao/contracts/learning-collaboration';
import type { QuestionBankStudyItem } from '@/features/question-bank/types';
import { readAnnotationStore, getAnnotationEntry } from '@/features/question-bank/annotations/annotation-store.native';
import { storageTarget } from '@/features/question-bank/data/directory-storage-identity';
import { collaborationRequest } from './client';
export async function captureCollaborationQuestion(item: QuestionBankStudyItem, answerText?: string, selectedChoiceIndex?: number): Promise<CollaborationQuestion> {
  const target = storageTarget({ bankId: item.dataset.id, categoryId: item.category.id, topicId: item.topic.id, cardId: item.card.id });
  const store = await readAnnotationStore();
  const entry = getAnnotationEntry(store, target);
  const recordings = await collaborationRequest<CollaborationMedia[]>(`/media?bankId=${encodeURIComponent(target.bankId)}&cardId=${encodeURIComponent(target.cardId)}`);
  return { ...target, title: item.card.taskTitle ?? item.topic.name, audioText: item.card.audioText ?? '', audioTextZh: item.card.audioTextZh, referenceText: item.card.referenceText, referenceTextZh: item.card.referenceTextZh, choices: item.card.choices, correctChoiceIndex: item.card.correctChoiceIndex, audio: item.card.audio, answerText, selectedChoiceIndex,
    note: entry?.note ?? '', tags: (entry?.tagIds ?? []).flatMap(id => { const d = store.tagDefinitions.find(row => row.id === id); return d ? [{ label: d.label, color: d.color }] : []; }),
    highlights: (entry?.highlights ?? []).flatMap(mark => { const d = store.highlightDefinitions.find(row => row.id === mark.colorId); return d ? [{ blockId: mark.blockId, wordIndex: mark.wordIndex, quote: mark.quote, color: d.color, label: d.label, contentFingerprint: mark.contentFingerprint }] : []; }),
    ...(item.card.kind === 'image' ? { image: item.card.image, imageAlt: item.card.imageAlt } : {}), materials: item.materials?.map(material => ({ image: material.image, imageAlt: material.imageAlt })), recordingIds: recordings.map(row => row.id), updatedAt: new Date().toISOString(),
  };
}

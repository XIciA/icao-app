import type { QuestionBankDataset } from '@/features/question-bank/types';
import type { PracticeQuestion } from '@icao/contracts/voice-practice';
import {
  loadQuestionBank,
  questionBankRepository,
} from '@/features/question-bank/data/repository.native';
import { contentReleaseOf } from '@/features/question-bank/data/content-version.native';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
import { refreshHotspotBriefs } from '@/features/content/hotspot/repository.native';
export async function practiceDirectory() {
  const result = await loadQuestionBank('opi');
  if (!result) throw new Error('OPI 题库暂不可用');
  return result.dataset;
}
export async function practiceTopic(
  categoryId: string,
  topicId: string,
  releaseDataset?: QuestionBankDataset,
): Promise<PracticeQuestion[]> {
  const assertOwner = captureCollaborationOwner();
  const dataset = releaseDataset ?? (await practiceDirectory());
  assertOwner();
  const category = dataset.categories.find((c) => c.id === categoryId);
  if (!category) throw new Error('分类不存在');
  const topic = await questionBankRepository.getTopic(
    'opi',
    categoryId,
    topicId,
    contentReleaseOf(dataset),
  );
  assertOwner();
  if (!topic) throw new Error('专题暂不可用');
  const picture = topic.cards.find((c) => c.kind === 'image' && !c.retired);
  return topic.cards
    .filter((c) => !c.retired && c.kind !== 'image')
    .map((card) => ({
      id: `opi/${categoryId}/${topicId}/${card.id}`,
      text: card.audioText || card.taskTitle,
      category: category.name,
      topic: topic.name,
      kind: 'practice',
      source: { categoryId, topicId, cardId: card.id },
      tier:
        card.studyTier ?? topic.cardStudyTiers?.[card.id] ?? topic.studyTier,
      image: picture?.kind === 'image' ? picture.image : undefined,
      imageAlt: picture?.kind === 'image' ? picture.imageAlt : undefined,
    }));
}
export async function examQuestions(random = Math.random) {
  const assertOwner = captureCollaborationOwner(),
    dataset = await practiceDirectory();
  assertOwner();
  const topics = dataset.categories.flatMap((c) =>
    c.topics.map((t) => ({ categoryId: c.id, topicId: t.id })),
  );
  const pool: PracticeQuestion[] = [];
  for (let start = 0; start < topics.length; start += 3) {
    const batch = await Promise.all(
      topics.slice(start, start + 3).map(async (t) => {
        try {
          return await practiceTopic(t.categoryId, t.topicId, dataset);
        } catch (error) {
          if ((error as { status?: number }).status === 403) return [];
          throw error;
        }
      }),
    );
    assertOwner();
    pool.push(...batch.flat());
  }
  if (pool.length < 10)
    throw new Error('当前可用 OPI 题目不足十道，暂不能开始模考');
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // Only explicit content tiers determine order; unknown tiers stay in their sampled order.
  return pool
    .slice(0, 10)
    .sort(
      (a, b) =>
        (a.tier ?? Number.MAX_SAFE_INTEGER) -
        (b.tier ?? Number.MAX_SAFE_INTEGER),
    );
}
export const practiceHotspots = refreshHotspotBriefs;

export async function practiceScope(categoryId: string, topicId?: string) {
  const dataset = await practiceDirectory();
  const category = dataset.categories.find((c) => c.id === categoryId);
  if (!category) throw new Error('分类不存在');
  const result: PracticeQuestion[] = [];
  for (const topic of category.topics.filter(
    (t) => !topicId || t.id === topicId,
  ))
    result.push(...(await practiceTopic(categoryId, topic.id, dataset)));
  return result;
}

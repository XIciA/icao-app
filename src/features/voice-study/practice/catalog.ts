import type { QuestionBankDataset } from '@/features/question-bank/types';
import { PRACTICE_QUESTION_LIMIT, type PracticeQuestion } from '@icao/contracts/voice-practice';
import { practiceExclusions } from './topic-queue';
import {
  getEmbeddedQuestionBanks,
  loadQuestionBank,
  questionBankRepository,
} from '@/features/question-bank/data/repository.native';
import { contentReleaseOf } from '@/features/question-bank/data/content-version.native';
import { captureCollaborationOwner } from '@/features/learning-collaboration/client';
import { refreshHotspotBriefs } from '@/features/content/hotspot/repository.native';
import { mockExamTopicCardCount } from '@/features/mock-exam/topic-loader.native';
import { isConfirmedMembershipError } from '@/platform/request-error';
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
const EXAM_QUESTION_COUNT = 10;
export const EXAM_DRAW_CANCELLED = 'exam_draw_cancelled';
type DrawCandidate = {
  categoryId: string;
  topicId: string;
  /** Undrawn questions: the catalog count until hydrated, then the real remainder. */
  weight: number;
  questions?: PracticeQuestion[];
};
function weightedIndex(weights: number[], random: () => number) {
  let point = random() * weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < weights.length; i++) {
    if (point < weights[i]) return i;
    point -= weights[i];
  }
  // Floating-point remainder: fall back to the last drawable topic.
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i] > 0) return i;
  return -1;
}
/**
 * Draw ten distinct exam questions uniformly from every authorized OPI question,
 * the same way as the question-bank mock exam: catalog counts choose topics and
 * only drawn topics are hydrated (concurrently, at most ten per round). Loading
 * all 200+ authorized topics first blocked the practice screen for ~28 s.
 * Cancellation stops the draw at the next await; nothing is created from it.
 */
export async function examQuestions(random = Math.random, signal?: AbortSignal) {
  const assertOwner = captureCollaborationOwner();
  const assertActive = () => {
    assertOwner();
    if (signal?.aborted) throw new Error(EXAM_DRAW_CANCELLED);
  };
  // Settle as soon as the user cancels; a slow request's late result is ignored.
  const cancelled = new Promise<never>((_, reject) => {
    if (signal?.aborted) reject(new Error(EXAM_DRAW_CANCELLED));
    signal?.addEventListener('abort', () => reject(new Error(EXAM_DRAW_CANCELLED)), { once: true });
  });
  cancelled.catch(() => undefined);
  const until = <T,>(work: Promise<T>) => Promise.race([work, cancelled]);
  const dataset = await until(practiceDirectory());
  assertActive();
  const candidates: DrawCandidate[] = dataset.categories.flatMap((c) =>
    c.topics
      .map((t) => ({ categoryId: c.id, topicId: t.id, weight: mockExamTopicCardCount(dataset, t) }))
      .filter((t) => t.weight > 0),
  );
  const picked: PracticeQuestion[] = [];
  while (picked.length < EXAM_QUESTION_COUNT) {
    // Draw the missing slots without replacement, proportional to undrawn questions.
    const slots = new Map<DrawCandidate, number>();
    for (let n = picked.length; n < EXAM_QUESTION_COUNT; n++) {
      const weights = candidates.map((c) => c.weight - (slots.get(c) ?? 0));
      const index = weightedIndex(weights, random);
      if (index < 0) break;
      slots.set(candidates[index], (slots.get(candidates[index]) ?? 0) + 1);
    }
    if (!slots.size) break;
    await until(Promise.all(
      [...slots.keys()].filter((c) => !c.questions).map(async (c) => {
        try {
          c.questions = await practiceTopic(c.categoryId, c.topicId, dataset);
        } catch (error) {
          if (!isConfirmedMembershipError(error)) throw error;
          c.questions = [];
        }
      }),
    ));
    assertActive();
    for (const [candidate, count] of slots) {
      const questions = candidate.questions!;
      for (let i = 0; i < count && questions.length; i++)
        picked.push(questions.splice(Math.floor(random() * questions.length), 1)[0]);
      // Unfilled slots (image/retired/denied cards) are redrawn from what remains.
      candidate.weight = questions.length;
    }
  }
  if (picked.length < EXAM_QUESTION_COUNT)
    throw new Error('当前可用 OPI 题目不足十道，暂不能开始模考');
  // Only explicit content tiers determine order; unknown tiers stay in their sampled order.
  return picked.sort(
    (a, b) =>
      (a.tier ?? Number.MAX_SAFE_INTEGER) - (b.tier ?? Number.MAX_SAFE_INTEGER),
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


// Labels come from the shipped bank. Draw against one current authorized release,
// resolving only the chosen topics so selecting eight categories never fetches the entire bank.
export function practiceCategories() {
  return getEmbeddedQuestionBanks().find(bank => bank.id === 'opi')?.categories.map(({ id, name }) => ({ id, name })) ?? [];
}


const TOPIC_BATCH = 5;
/**
 * Choose the least represented category first (ties are random). Use the whole
 * session for balancing so a batch boundary never favours the first selection.
 * Reserve slots before loading anything: even one category can fetch in parallel.
 */
export async function practiceSelection(
  categoryIds: readonly string[],
  random = Math.random,
  previous: readonly PracticeQuestion[] = [],
) {
  const ids = [...new Set(categoryIds)];
  if (!ids.length) return [];
  const assertOwner = captureCollaborationOwner();
  const dataset = await practiceDirectory();
  assertOwner();
  const used = practiceExclusions(previous);
  const target = previous.length ? Math.min(TOPIC_BATCH, PRACTICE_QUESTION_LIMIT - previous.length)
    : Math.max(TOPIC_BATCH, ids.length);
  const groups = ids.map(id => {
    const category = dataset.categories.find(candidate => candidate.id === id);
    if (!category) throw new Error('OPI 分类已更新，请重新选择');
    const topics: DrawCandidate[] = category.topics.map(t => ({
      categoryId: id, topicId: t.id, weight: mockExamTopicCardCount(dataset, t),
    })).filter(t => t.weight > 0);
    return {
      category, topics, denied: undefined as unknown,
      count: previous.filter(q => q.source?.categoryId === id).length,
    };
  });
  const picked: PracticeQuestion[] = [];
  while (picked.length < target) {
    const slots: { group: typeof groups[number]; topic: DrawCandidate }[] = [];
    for (let n = picked.length; n < target; n++) {
      const available = groups.filter(g => g.topics.some(t => t.weight > 0));
      if (!available.length) break;
      const min = Math.min(...available.map(g => g.count));
      const least = available.filter(g => g.count === min);
      const group = least[Math.floor(random() * least.length)];
      const topic = group.topics[weightedIndex(group.topics.map(t => t.weight), random)];
      slots.push({ group, topic });
      group.count++;
      topic.weight--;
    }
    if (!slots.length) break;
    const loading = new Map(slots.map(({ group, topic }) => [topic, group]));
    await Promise.all([...loading].map(async ([topic, group]) => {
      if (topic.questions) return;
      try {
        topic.questions = await practiceTopic(topic.categoryId, topic.topicId, dataset);
      } catch (error) {
        if (!isConfirmedMembershipError(error)) throw error;
        group.denied = error;
        topic.questions = [];
      }
    }));
    assertOwner();
    // Resolve collisions in draw order, never in network response order.
    for (const { group, topic } of slots) {
      const unseen = topic.questions!.filter(q => !used.has(q));
      if (unseen.length) {
        const [question] = unseen.splice(Math.floor(random() * unseen.length), 1);
        used.add(question);
        picked.push(question);
      } else {
        group.count--;
      }
      topic.questions = unseen;
      topic.weight = unseen.length;
    }
  }
  // Preserve the start-time permission check for every chosen category.
  // Later an exhausted category simply yields its slots to other selected tags.
  if (!previous.length) {
    const empty = groups.find(group => !group.count);
    if (empty) {
      if (empty.denied) throw empty.denied;
      throw new Error('「' + empty.category.name + '」暂无可用题目，请调整话题后重试');
    }
  }
  return picked;
}

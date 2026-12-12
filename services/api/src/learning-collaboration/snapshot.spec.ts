import { expect, it } from 'vitest';
import { orderSharedQuestionRecordings, projectLearningSnapshot, snapshotCatalog, snapshotDirectory } from './snapshot';

const release = {
  id: 'listening', title: '听力', study: { interaction: 'choices', tools: { choices: true } },
  access: { membershipActive: true },
  categories: [{ id: 'category-b', name: '第二组', topics: [{ id: 'topic-z', name: '训练组',
    access: { level: 'member' }, scopeCardIds: { all: ['card-b', 'card-a'], selected: ['card-a'], crash: [] },
    cards: [
      { id: 'card-b', taskTitle: '先听这一题', audioText: 'Old wording', choices: ['A', 'B'], choicesZh: ['甲', '乙'], audioDurationSeconds: 12, audio: '/audio.mp3' },
      { id: 'card-a', taskTitle: '再听这一题', audioText: 'Another question' },
      { id: 'retired', retired: true, audioText: 'Removed' },
    ],
  }] }],
};

it('keeps ordered release metadata and full source cards while catalog omits private question bodies', () => {
  const mutableRelease = structuredClone(release);
  const questions = projectLearningSnapshot({ releases: [{ bankId: 'listening', payload: mutableRelease }], states: [], annotations: {}, records: [], media: [] }, '2026-12-03T00:00:00Z').get('listening')!;
  const dataset = snapshotDirectory('listening', release, questions);
  const rows = [{ bankId: 'listening', cardId: '__bank__', data: { dataset, questions, syncedAt: '2026-12-03T00:00:00Z' } }];
  const first = snapshotCatalog(rows, '2026-12-03T00:00:00Z').banks[0]!;
  expect(first.metadataComplete).toBe(true);
  expect(first.dataset.study).toEqual(release.study);
  expect(first.dataset.categories[0]).toMatchObject({ id: 'category-b', name: '第二组', topics: [{ id: 'topic-z', name: '训练组', cards: [], scopeCardIds: { all: ['card-b', 'card-a'], selected: ['card-a'], crash: [] } }] });
  expect(JSON.stringify(first.dataset)).not.toContain('Old wording');
  expect(JSON.stringify(first.dataset)).not.toContain('membershipActive');
  expect(JSON.stringify(first.dataset)).not.toContain('"access"');
  expect(questions[0]).toMatchObject({ sourceCard: { choicesZh: ['甲', '乙'], audioDurationSeconds: 12 }, sourceLocation: { categoryIndex: 0, topicIndex: 0, cardIndex: 0, categoryName: '第二组', topicName: '训练组' } });
  // Release objects can change after sync; source content must remain a frozen projection.
  mutableRelease.categories[0]!.topics[0]!.cards[0]!.audioText = 'New wording';
  expect(questions[0]!.sourceCard?.audioText).toBe('Old wording');
});

it('uses single-question overlays for progress and reconstructs legacy snapshot directories without live content', () => {
  const questions = projectLearningSnapshot({ releases: [{ bankId: 'listening', payload: release }], states: [], annotations: {}, records: [], media: [] }, '2026-12-03T00:00:00Z').get('listening')!;
  const catalog = snapshotCatalog([
    { bankId: 'listening', cardId: '__bank__', data: { questions } },
    { bankId: 'listening', cardId: 'card-a', data: { ...questions[1], learningState: { visited: true, completed: true, recorded: false } } },
  ], '2026-12-03T00:00:00Z');
  expect(catalog.banks[0]!.metadataComplete).toBe(false);
  expect(catalog.banks[0]!.progress['card-a']).toEqual({ visited: true, completed: true, recorded: false });
  expect(catalog.banks[0]!.dataset.categories[0]?.topics[0]).toMatchObject({ name: '训练组', cards: [], scopeCardIds: { all: ['card-b', 'card-a'] } });
});

it('orders shared recordings newest first without adding an unshared newer recording', () => {
  const questions = projectLearningSnapshot({ releases: [{ bankId: 'listening', payload: release }], states: [], annotations: {}, records: [], media: [
    { id: 'old', bankId: 'listening', cardId: 'card-b', createdAt: '2026-12-01T00:00:00Z' },
    { id: 'new', bankId: 'listening', cardId: 'card-b', createdAt: '2026-12-02T00:00:00Z' },
  ] }, '2026-12-03T00:00:00Z').get('listening')!;
  expect(questions[0]!.recordingIds).toEqual(['new', 'old']);
  const legacy = { ...questions[0]!, recordingIds: ['old', 'new'] };
  expect(orderSharedQuestionRecordings([legacy], ['private-newest', 'new', 'old'])[0]!.recordingIds).toEqual(['new', 'old']);
  expect(legacy.recordingIds).toEqual(['old', 'new']);
});

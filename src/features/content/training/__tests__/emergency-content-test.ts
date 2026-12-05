import level3 from '../../../../../content/question-banks/banks/sentences900/topics/sentence900-3级-main.json';
import level4 from '../../../../../content/question-banks/banks/sentences900/topics/sentence900-4级-main.json';
import level5 from '../../../../../content/question-banks/banks/sentences900/topics/sentence900-5级-main.json';
import phrases from '../assets/emergency-phrases.json';
import previous from '../assets/phrases.json';
import { trainingTopics } from '../catalog';

const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
it('covers every source entry, preserves existing identities and only links to verified original sentences', () => {
  expect(phrases).toHaveLength(225);
  expect(phrases.reduce((n, p) => n + p.groups.length, 0)).toBe(234);
  expect(new Set(phrases.flatMap(p => p.groups)).size).toBe(8);
  previous.forEach((p, i) => expect(phrases[i]).toMatchObject({ id: `phrases-${i}`, en: p.en, cn: p.cn }));
  const topics = [level3, level4, level5];
  for (const phrase of phrases) {
    expect(phrase.references.length).toBeGreaterThan(0);
    for (const ref of phrase.references) {
      const topic = topics.find(t => t.id === ref.topicId);
      const card = topic!.cards.find((c: { id: string }) => c.id === ref.cardId);
      expect(card!.audioText).toBe(ref.text);
      expect(` ${normal(ref.text)} `).toContain(` ${normal(ref.matchedText)} `);
      expect([phrase.en, ...phrase.aliases]).toContain(ref.matchedText);
      expect(topic!.id).toBe(`${ref.categoryId}-main`);
    }
  }
});

it('keeps minimum safe altitude distinct from MEA without changing its identity or sentence scope', () => {
  const phrase = phrases[104];
  expect(phrase).toMatchObject({ id: 'phrases-104', en: 'minimum safe altitude', cn: '最低安全高度', aliases: [] });
  expect(phrase.references.map(ref => ref.cardId)).toEqual([
    'sentence900-main-467', 'sentence900-main-639', 'sentence900-main-582',
    'sentence900-main-597', 'sentence900-main-538',
  ]);
  expect(phrase.references.every(ref => ref.matchedText === phrase.en)).toBe(true);
  expect(trainingTopics.find(topic => topic.id === 'phrases')!.items[104]).toMatchObject({
    id: phrase.id, answer: phrase.en, prompt: phrase.cn,
  });
});

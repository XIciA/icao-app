import level3 from '../../../../../content/question-banks/banks/sentences900/topics/sentence900-3级-main.json';
import level4 from '../../../../../content/question-banks/banks/sentences900/topics/sentence900-4级-main.json';
import level5 from '../../../../../content/question-banks/banks/sentences900/topics/sentence900-5级-main.json';
import phrases from '../assets/emergency-phrases.json';
import previous from '../assets/phrases.json';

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

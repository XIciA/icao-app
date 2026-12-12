import Storage from '@/platform/storage';
import { clearTrainingProgress, readTrainingProgress, saveTrainingMark, readPhrasePosition, savePhrasePosition } from '../progress';
import { trainingTopics } from '../catalog';

jest.mock('@/platform/storage', () => {
  const values = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { values.set(key, value); }),
    removeItem: jest.fn(async (key: string) => { values.delete(key); }),
  } };
});

it('preserves both sequential marks, isolates accounts and clears only the requested account', async () => {
  await Promise.all([saveTrainingMark('student-a', 'frequency-0', true), saveTrainingMark('student-a', 'frequency-1', false)]);
  await saveTrainingMark('student-b', 'frequency-0', false);
  expect(await readTrainingProgress('student-a')).toMatchObject({ 'frequency-0': { understood: true }, 'frequency-1': { understood: false } });
  expect(await readTrainingProgress('student-b')).toMatchObject({ 'frequency-0': { understood: false } });
  await clearTrainingProgress('student-a');
  expect(await readTrainingProgress('student-a')).toEqual({});
  expect(Object.keys(await readTrainingProgress('student-b'))).toEqual(['frequency-0']);
});

it('keeps the previous answer when a write fails, and permits a later retry', async () => {
  await saveTrainingMark('student-c', 'runway-0', true);
  jest.mocked(Storage.setItem).mockRejectedValueOnce(new Error('disk_full'));
  await expect(saveTrainingMark('student-c', 'runway-0', false)).rejects.toThrow('disk_full');
  expect((await readTrainingProgress('student-c'))['runway-0'].understood).toBe(true);
  await saveTrainingMark('student-c', 'runway-0', false);
  expect((await readTrainingProgress('student-c'))['runway-0'].understood).toBe(false);
});

it('does not store unknown items or replace unreadable historical data with an empty state', async () => {
  await expect(saveTrainingMark('student-d', 'invented', true)).rejects.toThrow('unknown_training_item');
  await Storage.setItem('icao.training.v1.student-d', '{broken');
  await expect(readTrainingProgress('student-d')).rejects.toThrow();
  await expect(saveTrainingMark('student-d', 'frequency-0', true)).rejects.toThrow();
  expect(await Storage.getItem('icao.training.v1.student-d')).toBe('{broken');
});

it('uses exactly the supplied categories and materials, marking procedure data as demonstration content', () => {
  expect(trainingTopics.map(topic => [topic.id, topic.items.length])).toEqual([
    ['frequency', 10], ['runway', 6], ['distance', 6], ['procedure', 6], ['phrases', 225],
  ]);
  expect(trainingTopics.find(topic => topic.id === 'procedure')!.items.every(item => item.answer.startsWith('DEMO '))).toBe(true);
  expect(trainingTopics.flatMap(topic => topic.items).every(item => Boolean(item.answer) && Boolean(item.prompt || item.audioKey))).toBe(true);
});

it('restores phrase position and reveal state independently per account and clears them with training progress', async () => {
  const position = { id: 'phrases-55', revealed: true, expanded: false, listening: true };
  await savePhrasePosition('phrase-a', position);
  await saveTrainingMark('phrase-a', position.id, false);
  expect(await readPhrasePosition('phrase-a')).toEqual(position);
  expect(await readPhrasePosition('phrase-b')).toBeUndefined();
  await clearTrainingProgress('phrase-a');
  expect(await readPhrasePosition('phrase-a')).toBeUndefined();
});

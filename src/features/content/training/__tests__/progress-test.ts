import { makeRound, readSessions, saveSession } from '../sessions';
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
    ['frequency', 36], ['runway', 36], ['distance', 36], ['procedure', 36], ['phrases', 225],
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


it('splits the four listening topics into disjoint equal levels and preserves shuffled rounds', async () => {
  for (const topic of trainingTopics.slice(0, 4)) {
    const rounds = [0, 1, 2].map(level => makeRound(topic, {}, '顺序', level));
    expect(rounds.map(round => round.ids.length)).toEqual([12, 12, 12]);
    expect(rounds.flatMap(round => round.ids)).toEqual(topic.items.map(item => item.id));
    const shuffled = makeRound(topic, {}, '随机', 1);
    expect(new Set(shuffled.ids)).toEqual(new Set(rounds[1].ids));
    const saved = { ...shuffled, index: 4, answered: { [shuffled.ids[3]]: false } };
    await saveSession('a', topic.id, saved);
    expect((await readSessions('a'))[topic.id]).toEqual(saved);
    expect((await readSessions('b'))[topic.id]).toBeUndefined();
  }
  await clearTrainingProgress('a');
  expect(await readSessions('a')).toEqual({});
});

it('reviews only self-reported weak items across levels, and scopes the word list by theme', () => {
  const topic = trainingTopics[0];
  const marks = {
    'frequency-0': { updatedAt: '2026-12-16', understood: true },
    'frequency-18': { updatedAt: '2026-12-16', understood: false },
    'frequency-32': { updatedAt: '2026-12-16', understood: false },
  };
  expect(makeRound(topic, marks, '待巩固').ids).toEqual(['frequency-18', 'frequency-32']);
  expect(makeRound(topic, {}, '待巩固').ids).toEqual([]);
  const phrase = trainingTopics[4];
  const groups = new Set(phrase.items.flatMap(item => item.groups ?? []));
  expect(groups.size).toBe(8);
  const all = [...groups].flatMap(group => makeRound(phrase, {}, '顺序', 0, group).ids);
  expect(new Set(all).size).toBe(225);
  expect(all.length).toBe(234);
});

it('T01 keeps historical v1 ratings after new items are appended and survives a subsequent save', async () => {
  const old = { 'frequency-0': { updatedAt: '2025-01-01T00:00:00Z', understood: false } };
  await Storage.setItem('icao.training.v1.old', JSON.stringify({ schemaVersion: 1, marks: old }));
  expect(await readTrainingProgress('old')).toEqual(old);
  await saveTrainingMark('old', 'frequency-35', true);
  expect(await readTrainingProgress('old')).toMatchObject(old);
});

declare const __dirname: string;
it('T01-T04 binds all listening answers to individual bundled audio files, without duplicate or missing names', () => {
  const fs = jest.requireActual<{readFileSync: (path: string, encoding: string) => string; statSync: (path: string) => {size: number}}>('node:fs');
  const root = __dirname + '/..';
  const source = fs.readFileSync(root + '/audio-assets.ts', 'utf8');
  const listening = trainingTopics.filter(t => t.kind === 'listening').flatMap(t => t.items);
  expect(new Set(listening.map(i => i.audioKey)).size).toBe(144);
  for (const item of listening) {
    expect(item.audioKey).toBe(item.id);
    const filename = './assets/audio/' + item.id + '.m4a';
    expect(source).toContain("'" + item.id + "': require('" + filename + "')");
    expect(fs.statSync(root + '/' + filename).size).toBeGreaterThan(0);
  }
});

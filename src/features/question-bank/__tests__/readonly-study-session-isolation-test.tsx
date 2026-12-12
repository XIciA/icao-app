import { act, renderHook, waitFor } from '@testing-library/react-native';
import data from '../data/question-bank.json';
import { useStudySession } from '../hooks/useStudySession.native';
import type { LearningStore } from '../platform/learning-store.native';
import { recordingRepository } from '../recording/recording-repository';
import { readStudyDisplayPreferences, saveStudyDisplayPreferences } from '../platform/study-display-preferences';
import { finishStudyLogin, peekStudyLogin, retainStudyForLogin } from '../recording/login-continuation.native';
import type { QuestionBankDataset, QuestionBankStudyPackage } from '../types';
import type { RecordingAsset } from '../recording/types';

jest.mock('../recording/recording-repository', () => ({ recordingRepository: { cleanupSession: jest.fn(), discard: jest.fn(), retainSessionForLogin: jest.fn(), releaseSessionFromLogin: jest.fn() } }));
jest.mock('../recording/login-continuation.native', () => ({ finishStudyLogin: jest.fn(), peekStudyLogin: jest.fn(), retainStudyForLogin: jest.fn() }));
jest.mock('../platform/study-display-preferences', () => ({
  DEFAULT_STUDY_DISPLAY_PREFERENCES: { autoReveal: false, autoPlay: true },
  studyDisplayPreferenceOwner: () => 'teacher-local-preferences',
  readStudyDisplayPreferences: jest.fn(async () => ({ autoReveal: false, autoPlay: true })),
  saveStudyDisplayPreferences: jest.fn(async () => undefined),
}));

it('browses the student snapshot without reading or mutating the teacher workspace or recording files', async () => {
  const dataset = data[0] as QuestionBankDataset, category = dataset.categories[0];
  const topic = { ...category.topics[0], cards: category.topics[0].cards.slice(0, 2) };
  const first = topic.cards[0], second = topic.cards[1];
  const recording: RecordingAsset = { id: 'shared-recording', cardId: first.id, sessionId: 'student-session', createdAt: '2026-12-03T00:00:00Z', durationMillis: 2000, byteSize: 0, format: 'wav', mimeType: 'audio/wav', storageKind: 'web-blob', uri: 'https://test.invalid/shared.wav' };
  const studyPackage: QuestionBankStudyPackage = {
    id: 'shared-session', startedAt: '2026-12-03T00:00:00Z', progressMode: 'session-only',
    record: { bankId: dataset.id, bankTitle: dataset.title, categoryTitle: category.name, topicTitle: topic.name },
    items: topic.cards.map(card => ({ id: card.id, card, dataset, category, topic })),
    readOnlySnapshot: {
      states: {
        [first.id]: { visited: true, completed: true, recorded: true, selectedChoiceIndex: 1, note: '学生笔记', updatedAt: '2026-12-03T00:00:00Z' },
        [second.id]: { visited: false, completed: false, note: '', updatedAt: '2026-12-03T00:00:00Z' },
      },
      answers: { [first.id]: '学生回答' }, recordings: { [first.id]: recording },
      annotations: { version: 2, legacyImported: true, tagDefinitions: [], highlightDefinitions: [], entries: {} },
    },
  };
  const before = JSON.stringify(studyPackage);
  const store: LearningStore = { getCardState: jest.fn(), getTopicStates: jest.fn(async () => ({})), saveCardState: jest.fn(async () => undefined), getRecords: jest.fn(async () => []), addRecord: jest.fn(async () => undefined) };
  const hook = await renderHook(() => useStudySession({ studyPackage, store, loginResume: 'not-a-teacher-session' }));
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  expect(hook.result.current.readOnly).toBe(true);
  expect(hook.result.current.answerText).toBe('学生回答');
  expect(hook.result.current.recording).toEqual(recording);
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBe(1);
  expect(hook.result.current.revealed).toBe(true);
  expect(hook.result.current.autoPlay).toBe(false);
  await act(async () => {
    hook.result.current.chooseOption(0);
    hook.result.current.updateAnswer('不能覆盖学生回答');
    hook.result.current.persistCard(first.id, { note: '不能覆盖笔记' });
    hook.result.current.markCompleted(second.id);
    hook.result.current.markFeedback();
    hook.result.current.setToolMode('highlight');
    hook.result.current.clearRecording();
    await hook.result.current.recordAnswer({ ...recording, id: 'teacher-recording' });
  });
  expect(hook.result.current.answerText).toBe('学生回答');
  expect(hook.result.current.cardState?.selectedChoiceIndex).toBe(1);
  expect(hook.result.current.recording?.id).toBe('shared-recording');
  expect(hook.result.current.toolMode).toBeUndefined();
  await act(async () => { hook.result.current.goTo(1); });
  expect(hook.result.current.currentIndex).toBe(1);
  expect(hook.result.current.cardState?.visited).toBe(false);
  await act(async () => {
    hook.result.current.toggleAnswers();
    hook.result.current.revealCurrent(true);
    hook.result.current.retrySave();
    await hook.result.current.finish('complete');
    expect(await hook.result.current.prepareLogin()).toBe('');
  });
  await hook.unmount();
  expect(JSON.stringify(studyPackage)).toBe(before);
  for (const method of Object.values(store)) expect(method).not.toHaveBeenCalled();
  expect(recordingRepository.cleanupSession).not.toHaveBeenCalled();
  expect(recordingRepository.discard).not.toHaveBeenCalled();
  expect(readStudyDisplayPreferences).not.toHaveBeenCalled();
  expect(saveStudyDisplayPreferences).not.toHaveBeenCalled();
  expect(finishStudyLogin).not.toHaveBeenCalled();
  expect(peekStudyLogin).not.toHaveBeenCalled();
  expect(retainStudyForLogin).not.toHaveBeenCalled();
});

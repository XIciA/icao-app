import { VoiceActionQueue } from '../voice-action-queue';

it('serializes save before navigation and rejects an old question command', async () => {
  const queue = new VoiceActionQueue(); const calls: string[] = []; let key = 'q1'; let complete!: () => void;
  const save = queue.run(() => key === 'q1', async () => { calls.push('save-start'); await new Promise<void>(resolve => { complete = resolve; }); calls.push('save-done'); key = 'q2'; });
  const stale = queue.run(() => key === 'q1', async () => { calls.push('wrong-next'); });
  const staleExpectation = expect(stale).rejects.toThrow('voice_stale_action');
  await Promise.resolve(); await Promise.resolve();
  expect(calls).toEqual(['save-start']); complete(); await save; await staleExpectation;
  expect(calls).toEqual(['save-start', 'save-done']);
});

it('a failed operation does not poison later explicit retry', async () => {
  const queue = new VoiceActionQueue();
  await expect(queue.run(() => true, async () => { throw new Error('disk-full'); })).rejects.toThrow('disk-full');
  await expect(queue.run(() => true, async () => 'saved')).resolves.toBe('saved');
});

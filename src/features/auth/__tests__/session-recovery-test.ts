import { prepareSessionRecovery, registerSessionRecovery } from '../session-recovery';

it('waits for one local save before concurrent invalidations can remove the account', async () => {
  let finish!: (value: string) => void;
  const save = jest.fn(() => new Promise<string>(resolve => { finish = resolve; }));
  const unregister = registerSessionRecovery(save);
  const first = prepareSessionRecovery();
  const second = prepareSessionRecovery();
  expect(first).toBe(second);
  await Promise.resolve();
  expect(save).toHaveBeenCalledTimes(1);
  finish('/question-bank/sentences900/study/level/topic?loginResume=saved');
  await expect(first).resolves.toContain('loginResume=saved');
  unregister();
});
it('propagates local save failure and permits a later retry', async () => {
  const save = jest.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue('/saved');
  const unregister = registerSessionRecovery(save);
  await expect(prepareSessionRecovery()).rejects.toThrow('disk full');
  await expect(prepareSessionRecovery()).resolves.toBe('/saved');
  unregister();
});

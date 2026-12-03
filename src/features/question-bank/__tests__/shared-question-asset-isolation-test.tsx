import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QuestionBankAssetResolverContext, useQuestionBankAsset } from '../hooks/useQuestionBankAsset';
import { resolveQuestionBankAsset, resolveRemoteQuestionBankAsset } from '../platform/resource-service';

jest.mock('../platform/use-connectivity', () => ({ useConnectivity: () => 'online' }));
jest.mock('../platform/resource-service', () => ({
  resolveQuestionBankAsset: jest.fn(() => 'file:teacher-cached-audio'),
  resolveRemoteQuestionBankAsset: jest.fn(async () => 'https://test.invalid/teacher-current-version'),
}));

it('uses only the shared resource authority and never falls back to teacher cached or current content', async () => {
  const resolveShared = jest.fn<Promise<string | undefined>, [string]>().mockRejectedValueOnce(new Error('share_revoked'))
    .mockResolvedValue('https://test.invalid/shared-version');
  function Wrapper({ children }: { children: ReactNode }) { return <QuestionBankAssetResolverContext.Provider value={resolveShared}>{children}</QuestionBankAssetResolverContext.Provider>; }
  const hook = await renderHook(() => useQuestionBankAsset('/question.mp3'), { wrapper: Wrapper });
  await waitFor(() => expect(hook.result.current.unavailable).toBe(true));
  expect(hook.result.current.uri).toBeUndefined();
  expect(resolveQuestionBankAsset).not.toHaveBeenCalled();
  expect(resolveRemoteQuestionBankAsset).not.toHaveBeenCalled();
  await act(() => hook.result.current.retry());
  await waitFor(() => expect(hook.result.current.uri).toBe('https://test.invalid/shared-version'));
  expect(resolveShared).toHaveBeenCalledTimes(2);
  await hook.unmount();
});

it('discards a previous question resource response after navigation', async () => {
  let resolveOld!: (value: string) => void;
  const resolveShared = jest.fn((path: string) => path === '/old.mp3' ? new Promise<string>(resolve => { resolveOld = resolve; }) : Promise.resolve('https://test.invalid/current-shared-version'));
  function Wrapper({ children }: { children: ReactNode }) { return <QuestionBankAssetResolverContext.Provider value={resolveShared}>{children}</QuestionBankAssetResolverContext.Provider>; }
  const hook = await renderHook(({ path }: { path: string }) => useQuestionBankAsset(path), { initialProps: { path: '/old.mp3' }, wrapper: Wrapper });
  await hook.rerender({ path: '/new.mp3' });
  await waitFor(() => expect(hook.result.current.uri).toBe('https://test.invalid/current-shared-version'));
  await act(async () => resolveOld('https://test.invalid/stale-shared-version'));
  expect(hook.result.current.uri).toBe('https://test.invalid/current-shared-version');
  await hook.unmount();
});

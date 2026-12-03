import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { QuestionBankAssetResolverContext, type QuestionBankAssetResolver } from '../hooks/asset-resolver-context';
import { QuestionBankAssetResolverContext as webContext, useQuestionBankAsset } from '../hooks/useQuestionBankAsset.web';
import { QuestionBankAssetResolverContext as defaultContext } from '../hooks/useQuestionBankAsset.ts';
import { useQuestionBankAudioPreload } from '../hooks/useQuestionBankAudioPreload.web';
import { resolveQuestionBankAsset, resolveRemoteQuestionBankAsset } from '../platform/resource-service';

let mockProduction = true;
jest.mock('@/config/web-runtime', () => ({ isEdgeOneProductionWeb: () => mockProduction }));
jest.mock('../platform/use-connectivity', () => ({ useConnectivity: () => 'online' }));
jest.mock('../platform/resource-service', () => ({
  resolveQuestionBankAsset: jest.fn(() => 'https://teacher.test/cached.mp3'),
  resolveRemoteQuestionBankAsset: jest.fn(async () => 'https://teacher.test/current.mp3'),
}));
beforeEach(() => { jest.clearAllMocks(); mockProduction = true; });

it('exports one real provider identity on both platform hook paths', () => {
  expect(webContext).toBe(QuestionBankAssetResolverContext);
  expect(defaultContext).toBe(QuestionBankAssetResolverContext);
  expect(QuestionBankAssetResolverContext.Provider).toBeDefined();
});

it.each([true, false])('uses the real Web hook and snapshot provider with no teacher-resource fallback (production=%s)', async production => {
  mockProduction = production;
  const resolveShared = jest.fn<Promise<string | undefined>, [string]>().mockRejectedValueOnce(new Error('expired_share'))
    .mockResolvedValue('https://student.test/shared.mp3');
  function Wrapper({ children }: { children: ReactNode }) {
    return <QuestionBankAssetResolverContext.Provider value={resolveShared}>{children}</QuestionBankAssetResolverContext.Provider>;
  }
  const hook = await renderHook(() => useQuestionBankAsset('/shared.mp3'), { wrapper: Wrapper });
  await waitFor(() => expect(hook.result.current.unavailable).toBe(true));
  expect(hook.result.current.uri).toBeUndefined();
  await act(() => hook.result.current.retry());
  await waitFor(() => expect(hook.result.current.uri).toBe('https://student.test/shared.mp3'));
  expect(resolveShared).toHaveBeenCalledTimes(2);
  expect(resolveQuestionBankAsset).not.toHaveBeenCalled();
  expect(resolveRemoteQuestionBankAsset).not.toHaveBeenCalled();
});

it('binds the Web resource to the current card resolver and ignores a late response for the same path', async () => {
  let resolveOld!: (value: string) => void;
  const oldResolver = jest.fn(() => new Promise<string>(resolve => { resolveOld = resolve; }));
  const newResolver = jest.fn(async () => 'https://student.test/new-question.mp3');
  const hook = await renderHook(({ resolver }: { resolver: QuestionBankAssetResolver }) => useQuestionBankAsset('/same-path.mp3', resolver), { initialProps: { resolver: oldResolver } });
  await hook.rerender({ resolver: newResolver });
  await waitFor(() => expect(hook.result.current.uri).toBe('https://student.test/new-question.mp3'));
  await act(async () => resolveOld('https://student.test/old-question.mp3'));
  expect(hook.result.current.uri).toBe('https://student.test/new-question.mp3');
  expect(resolveQuestionBankAsset).not.toHaveBeenCalled();
  expect(resolveRemoteQuestionBankAsset).not.toHaveBeenCalled();
});

it('does not resolve viewer assets for the empty preload list supplied by shared study', async () => {
  await renderHook(() => useQuestionBankAudioPreload([], 0, false));
  expect(resolveQuestionBankAsset).not.toHaveBeenCalled();
  expect(resolveRemoteQuestionBankAsset).not.toHaveBeenCalled();
});

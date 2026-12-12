import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useQuestionBankAsset as useNativeAsset } from '../hooks/useQuestionBankAsset.ts';
import { useQuestionBankAsset as useWebAsset } from '../hooks/useQuestionBankAsset.web';

const mockRemote = jest.fn();
jest.mock('@/config/web-runtime', () => ({ isEdgeOneProductionWeb: () => true }));
jest.mock('../platform/use-connectivity', () => ({ useConnectivity: () => 'online' }));
jest.mock('../platform/resource-service', () => ({ resolveQuestionBankAsset: () => undefined, resolveRemoteQuestionBankAsset: (...args: unknown[]) => mockRemote(...args) }));
beforeEach(() => mockRemote.mockReset());

describe.each([['native', useNativeAsset], ['EdgeOne', useWebAsset]] as const)('%s asset recovery', (_platform, useAsset) => {
  it.each([
    [{ status: 503 }, 'retry'], [{ status: 429 }, 'retry'], [new TypeError('Failed to fetch'), 'retry'],
    [{ status: 401 }, 'login'], [{ status: 403, code: 'membership_required' }, 'membership'],
    [{ status: 403 }, 'none'], [{ status: 404 }, 'none'],
  ])('preserves a typed action and retries only through the shared authority (%j)', async (error, action) => {
    const resolver = jest.fn().mockRejectedValueOnce(error).mockResolvedValue('https://student.test/audio');
    const hook = await renderHook(() => useAsset('/same.mp3', resolver));
    await waitFor(() => expect(hook.result.current.failure?.action).toBe(action));
    expect(hook.result.current.uri).toBeUndefined();
    if (action === 'retry') {
      await act(() => hook.result.current.retry());
      await waitFor(() => expect(hook.result.current.uri).toBe('https://student.test/audio'));
    }
    expect(mockRemote).not.toHaveBeenCalled();
  });
  it('retains a working source during a transient refresh but clears it on lost permission', async () => {
    let rejectRefresh!: (error: unknown) => void;
    const resolver = jest.fn().mockResolvedValueOnce('https://student.test/audio')
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectRefresh = reject; }))
      .mockRejectedValueOnce({ status: 403 });
    const hook = await renderHook(() => useAsset('/same.mp3', resolver));
    await waitFor(() => expect(hook.result.current.uri).toBe('https://student.test/audio'));
    await act(() => hook.result.current.retry());
    expect(hook.result.current.uri).toBe('https://student.test/audio');
    expect(hook.result.current.resolving).toBe(false);
    await act(() => rejectRefresh({ status: 503 }));
    await waitFor(() => expect(hook.result.current.failure?.category).toBe('service'));
    expect(hook.result.current.uri).toBe('https://student.test/audio');
    await act(() => hook.result.current.retry());
    await waitFor(() => expect(hook.result.current.failure?.category).toBe('permission-denied'));
    expect(hook.result.current.uri).toBeUndefined();
  });
  it('does not expose the prior resolver resource when its same-path owner changes', async () => {
    const first = jest.fn().mockResolvedValue('https://student.test/first');
    const second = jest.fn().mockRejectedValue({ status: 503 });
    const hook = await renderHook(({ resolver }: { resolver: (path: string) => Promise<string | undefined> }) => useAsset('/same.mp3', resolver), { initialProps: { resolver: first } });
    await waitFor(() => expect(hook.result.current.uri).toBe('https://student.test/first'));
    await hook.rerender({ resolver: second });
    await waitFor(() => expect(hook.result.current.failure?.category).toBe('service'));
    expect(hook.result.current.uri).toBeUndefined();
  });
  it('never offers ordinary downloads for shared offline resources', async () => {
    const resolver = jest.fn().mockRejectedValue({ code: 'offline_resource_missing' });
    const hook = await renderHook(() => useAsset('/same.mp3', resolver));
    await waitFor(() => expect(hook.result.current.failure?.action).toBe('retry'));
    expect(mockRemote).not.toHaveBeenCalled();
  });
});

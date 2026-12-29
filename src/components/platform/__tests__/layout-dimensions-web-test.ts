import { act, renderHook } from '@testing-library/react-native';

import { useLayoutDimensions } from '../useLayoutDimensions.web';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 440, height: 790, fontScale: 1, scale: 3 }),
}));

it('tracks CSS width across page zoom and rotation even when RN reports the same width', async () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const root = { clientWidth: 586 };
  const events = new EventTarget();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: root } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events });
  try {
    const { result, unmount } = await renderHook(useLayoutDimensions);
    expect(result.current).toEqual({ width: 586, height: 790, fontScale: 1, scale: 3 });
    for (const width of [352, 844, 440, 0]) {
      root.clientWidth = width;
      await act(async () => { events.dispatchEvent(new Event('resize')); });
      expect(result.current.width).toBe(width || 440);
    }
    await unmount();
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

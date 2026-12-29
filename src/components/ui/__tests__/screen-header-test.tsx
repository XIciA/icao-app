import { act, render, within } from '@testing-library/react-native';
import { DeviceEventEmitter, Keyboard, Platform, Text } from 'react-native';
import { Screen } from '../Screen';
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native/Libraries/Components/Keyboard/KeyboardAvoidingView', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ behavior, children }: import('react-native').KeyboardAvoidingViewProps) =>
    <View testID={`keyboard-${behavior}`}>{children}</View> };
});

it('keeps navigation outside the independently scrolling content', async () => {
  const screen=await render(<Screen scroll header={<Text>固定导航</Text>} scrollProps={{testID:'page-scroll'}}><Text>滚动列表</Text></Screen>);
  expect(screen.getByText('固定导航')).toBeTruthy();
  const content=within(screen.getByTestId('page-scroll'));
  expect(content.getByText('滚动列表')).toBeTruthy();expect(content.queryByText('固定导航')).toBeNull();
});

it('keeps bottom controls above the Android edge-to-edge keyboard only on opted-in screens', async () => {
  const original = Platform.OS;
  const visible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
  try {
    Platform.OS = 'android';
    const screen = await render(<Screen keyboard><Text>搜索题目、词汇、热点</Text></Screen>);
    expect(screen.getByTestId('keyboard-undefined')).toBeTruthy();
    for (const showing of [true, false, true, false]) {
      visible.mockReturnValue(showing);
      await act(async () => {
        DeviceEventEmitter.emit(showing ? 'keyboardDidShow' : 'keyboardDidHide', {
          endCoordinates: { height: showing ? 300 : 0, screenY: showing ? 500 : 700 },
        });
      });
      expect(screen.getByTestId(showing ? 'keyboard-padding' : 'keyboard-undefined')).toBeTruthy();
    }
    await screen.rerender(<Screen><Text>发现</Text></Screen>);
    expect(screen.queryByTestId(/^keyboard-/)).toBeNull();
  } finally {
    visible.mockRestore();
    Platform.OS = original;
  }
});

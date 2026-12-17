import { act, fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { StudySettingsSheet } from '../components/StudySettingsSheet.native';

jest.mock('@/components/platform/AppModal', () => {
  const { View, Pressable } = jest.requireActual('react-native');
  return {
    AppModal: ({ visible, onShow, onDismiss, children }: {
      visible: boolean; onShow: () => void; onDismiss?: () => void; children: React.ReactNode;
    }) => <View>
      <Pressable accessibilityLabel="present" onPress={onShow} />
      <Pressable accessibilityLabel="dismiss" onPress={onDismiss} />
      {visible ? children : null}
    </View>,
  };
});
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const noop = () => undefined;
const onAction = jest.fn();
const tree = (visible: boolean) => <StudySettingsSheet visible={visible} onClose={noop} bankId="opi" canAsk
  onAction={onAction} memorize={false} onMemorizeChange={noop} autoPlay={false} onAutoPlayChange={noop}
  showTranslation={false} onTranslationChange={noop} />;
const settle = () => act(async () => { jest.advanceTimersByTime(300); });
const originalPlatform = Platform.OS;
beforeEach(() => { jest.useFakeTimers(); onAction.mockClear(); });
afterEach(() => { Platform.OS = originalPlatform; jest.useRealTimers(); });

it('forgets a pending tool when the sheet reopens mid-animation and waits for UIKit dismissal', async () => {
  Platform.OS = 'ios';
  const screen = await render(tree(true));
  await fireEvent.press(screen.getByLabelText('present'));
  await settle();
  await fireEvent.press(screen.getByText('打开随身听'));
  await screen.rerender(tree(false));
  expect(screen.getByText('更多操作', { includeHiddenElements: true })).toBeTruthy();
  await screen.rerender(tree(true));
  await settle();
  await fireEvent.press(screen.getByText('答疑'));
  await screen.rerender(tree(false));
  await settle();
  expect(onAction).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('dismiss'));
  await fireEvent.press(screen.getByLabelText('dismiss'));
  expect(onAction).toHaveBeenCalledTimes(1);
  expect(onAction).toHaveBeenCalledWith('ask');
});

it('reopens safely when requested during native dismissal without dispatching a stale selection', async () => {
  Platform.OS = 'ios';
  const screen = await render(tree(true));
  await fireEvent.press(screen.getByLabelText('present'));
  await settle();
  await fireEvent.press(screen.getByText('答疑'));
  await screen.rerender(tree(false));
  await settle();
  await screen.rerender(tree(true));
  expect(screen.queryByText('更多操作')).toBeNull();
  await fireEvent.press(screen.getByLabelText('dismiss'));
  expect(screen.getByText('更多操作')).toBeTruthy();
  expect(onAction).not.toHaveBeenCalled();
});

it('dispatches after the exit animation without a native onDismiss on Android', async () => {
  Platform.OS = 'android';
  const screen = await render(tree(true));
  await fireEvent.press(screen.getByLabelText('present'));
  await settle();
  await fireEvent.press(screen.getByText('纠错'));
  await screen.rerender(tree(false));
  await settle();
  expect(onAction).toHaveBeenCalledTimes(1);
  expect(onAction).toHaveBeenCalledWith('correct');
});

import { fireEvent, render } from '@testing-library/react-native';
import { SplashScreen } from '../splash-screen.native';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
jest.mock('@/components/navigation/TopBar', () => ({ TopBar: () => null }));
jest.mock('@/components/ui', () => {
  const { Button, Text, View } = jest.requireActual('react-native');
  return {
    AppText: Text, Screen: View,
    Button: ({ onPress, children }: { onPress: () => void; children: string }) => <Button title={children} onPress={onPress} />,
  };
});

it('offers public browsing, login and both legal documents on the shared welcome screen', async () => {
  const screen = await render(<SplashScreen />);
  expect(screen.getByTestId('welcome-brand-logo')).toBeTruthy();
  await fireEvent.press(screen.getByText('《用户协议》'));
  expect(mockRouter.push).toHaveBeenCalledWith('/legal/agreement');
  await fireEvent.press(screen.getByText('《隐私政策》'));
  expect(mockRouter.push).toHaveBeenCalledWith('/legal/privacy');
  await fireEvent.press(screen.getByText('先以游客身份逛逛'));
  expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)');
  await fireEvent.press(screen.getByText('登录 / 注册'));
  expect(mockRouter.replace).toHaveBeenCalledWith('/auth/login');
});

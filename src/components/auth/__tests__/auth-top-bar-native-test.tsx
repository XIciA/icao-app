import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { AuthTopBar } from '../auth-ui-native';

const mockRouter = { canGoBack: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
const originalOS = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
});
afterEach(() => { Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS }); });

it.each([true, false])('returns a Web auth subpage with navigation history %s', async hasHistory => {
  mockRouter.canGoBack.mockReturnValue(hasHistory);
  const view = await render(<AuthTopBar title="验证手机号" />);
  await fireEvent.press(view.getByLabelText('返回'));
  expect(mockRouter.back).toHaveBeenCalledTimes(hasHistory ? 1 : 0);
  if (hasHistory) expect(mockRouter.replace).not.toHaveBeenCalled();
  else expect(mockRouter.replace).toHaveBeenCalledWith('/auth/login');
});

it('preserves the explicit login or verification flow in preference to stack actions', async () => {
  const cancel = jest.fn();
  const view = await render(<AuthTopBar onBack={cancel} />);
  await fireEvent.press(view.getByLabelText('返回'));
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

import { render } from '@testing-library/react-native';
import TabLayout from '../(tabs)/_layout';

const mockNavigator = jest.fn((_props: unknown) => null);
jest.mock('@react-navigation/material-top-tabs', () => ({ createMaterialTopTabNavigator: () => ({ Navigator: mockNavigator }) }));
jest.mock('expo-router', () => ({ withLayoutContext: () => Object.assign((props: unknown) => mockNavigator(props), { Screen: () => null }) }));
jest.mock('@/components/navigation/FloatingTabBar', () => ({ FloatingTabBar: () => null }));

it('opens the question bank and keeps normal tab history and animations without a tutorial', async () => {
  await render(<TabLayout />);
  expect(mockNavigator).toHaveBeenCalledWith(expect.objectContaining({
    initialRouteName: 'index',
    backBehavior: 'history',
    screenOptions: expect.objectContaining({ animationEnabled: true, swipeEnabled: false, lazy: true }),
    children: [
      ['index', '题库'], ['tools', '工具'], ['discover', '发现'], ['profile', '我的'],
    ].map(([name, title]) => expect.objectContaining({ props: expect.objectContaining({ name, options: { title } }) })),
  }));
});

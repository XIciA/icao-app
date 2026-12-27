import { fireEvent, render } from '@testing-library/react-native';
import { Button } from '../Button.native';

it('presents a single usable action and blocks repeated presses during loading', async () => {
  const press = jest.fn();
  const action = (loading: boolean) => <Button testID="native-action" loading={loading} onPress={press}>生成 PDF</Button>;
  const screen = await render(action(false));
  await fireEvent.press(screen.getByRole('button', { name: '生成 PDF' }));
  expect(press).toHaveBeenCalledTimes(1);
  await screen.rerender(action(true));
  expect(screen.getByTestId('native-action')).toBeDisabled();
  await fireEvent.press(screen.getByTestId('native-action'));
  expect(press).toHaveBeenCalledTimes(1);
});

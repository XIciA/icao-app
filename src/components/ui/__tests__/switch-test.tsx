import { fireEvent, render } from '@testing-library/react-native';
import { Switch } from '../Switch';

it('exposes the supplied state to accessibility and leaves the value controlled by the parent', async () => {
  const onValueChange = jest.fn();
  const control = (value: boolean, disabled: boolean) =>
    <Switch accessibilityLabel="包含我的笔记" value={value} disabled={disabled} onValueChange={onValueChange} />;
  const screen = await render(control(false, false));
  await fireEvent(screen.getByRole('switch', { name: '包含我的笔记', checked: false }), 'valueChange', true);
  expect(onValueChange).toHaveBeenCalledWith(true);
  expect(screen.getByRole('switch', { checked: false })).toBeTruthy();
  await screen.rerender(control(true, true));
  expect(screen.getByRole('switch', { name: '包含我的笔记', checked: true })).toBeDisabled();
});

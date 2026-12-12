import { act, render, fireEvent } from '@testing-library/react-native';
import { PanResponder } from 'react-native';
import { PracticeRoundWidget } from '../practice/PracticeRoundWidget';

it('owns pointer gestures so dragging does not click through; a later tap uses the latest action', async () => {
  const create = jest.spyOn(PanResponder, 'create');
  const open = jest.fn(), next = jest.fn();
  const screen = await render(<PracticeRoundWidget width={390} height={844} done={0} total={1} onPress={open} />);
  const gestures = create.mock.calls[0][0];
  const event = {} as never;
  const drag = { dx: -250, dy: 180 } as never;
  expect(gestures.onStartShouldSetPanResponderCapture?.(event, {} as never)).toBe(true);
  await act(() => {
    gestures.onPanResponderGrant?.(event, {} as never);
    gestures.onPanResponderMove?.(event, drag);
    gestures.onPanResponderRelease?.(event, drag);
  });
  expect(open).not.toHaveBeenCalled();
  await screen.rerender(<PracticeRoundWidget width={390} height={844} done={1} total={2} onPress={next} />);
  await act(() => {
    gestures.onPanResponderGrant?.(event, {} as never);
    gestures.onPanResponderRelease?.(event, { dx: 0, dy: 0 } as never);
  });
  expect(next).toHaveBeenCalledTimes(1);
  await fireEvent(screen.getByLabelText('本轮记录，已练 1 题，共 2 题'), 'pressIn');
  await fireEvent.press(screen.getByLabelText('本轮记录，已练 1 题，共 2 题'));
  expect(next).toHaveBeenCalledTimes(2);
  create.mockRestore();
});

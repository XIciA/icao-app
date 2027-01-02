import { fireEvent, render } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { isWideLayout, resolveContentWidth } from '../adaptive-layout';
import { AppContentFrame } from '../AppContentFrame';
import { useAppViewportDimensions } from '../useAppViewportDimensions';
import { useLayoutDimensions } from '../useLayoutDimensions';

jest.mock('../useLayoutDimensions', () => ({ useLayoutDimensions: jest.fn() }));

function ActivePage() {
  const { width, height } = useAppViewportDimensions();
  const [card, setCard] = useState(1);
  return <Pressable onPress={() => setCard(card + 1)}>
    <Text>{[card, isWideLayout(width), width, height].join('/')}</Text>
  </Pressable>;
}

it('preserves the active card as iPad rotates and resizes to a compact window', async () => {
  const page = () => <AppContentFrame style={{ flex: 1 }}><ActivePage /></AppContentFrame>;
  const resize = (width: number, height: number) => {
    jest.mocked(useLayoutDimensions).mockReturnValue({ width, height, scale: 2, fontScale: 1 });
  };
  resize(834, 1194);
  const screen = await render(page());
  await fireEvent.press(screen.getByText('1/true/834/1194'));
  for (const [width, height] of [[1194, 834], [744, 1133], [507, 834], [320, 700], [1366, 1024]]) {
    resize(width, height);
    await screen.rerender(page());
    const frame = StyleSheet.flatten(screen.getByTestId('app-content-frame').props.style);
    const expected = width >= 1024 ? width * 0.88 : width;
    expect(frame.width ?? width).toBeCloseTo(expected);
    expect(screen.getByText([2, width >= 740, expected, height].join('/'))).toBeTruthy();
  }
});

it('retains compact widths, switches cards at the workbench breakpoint and caps wide content', () => {
  expect(isWideLayout(739)).toBe(false);
  expect(isWideLayout(740)).toBe(true);
  expect(resolveContentWidth(393)).toBe(393);
  expect(resolveContentWidth(1024)).toBeCloseTo(901.12);
  expect(resolveContentWidth(1920)).toBe(1280);
});

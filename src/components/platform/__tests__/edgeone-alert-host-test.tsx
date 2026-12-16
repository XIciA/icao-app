import { act, fireEvent, render } from '@testing-library/react-native';
import { Alert, Platform, StyleSheet } from 'react-native';
import type { ReactNode } from 'react';
import { colors } from '@/theme';

let mockWidth = 420;
const mockOnRequestClose: { current?: () => void } = {};

jest.mock('@/config/web-runtime', () => ({
  isEdgeOneProductionWeb: () => true,
}));

jest.mock('../AppModal', () => ({
  AppModal: ({ visible, onRequestClose, children }: { visible: boolean; onRequestClose?: () => void; children: ReactNode }) => {
    mockOnRequestClose.current = onRequestClose;
    return visible ? children : null;
  },
}));

describe('EdgeOneAlertHost', () => {
  const originalOS = Platform.OS;
  const originalAlert = Alert.alert;
  let EdgeOneAlertHost: typeof import('../EdgeOneAlertHost').EdgeOneAlertHost;
  let useWindowDimensionsSpy: jest.SpyInstance;

  beforeAll(() => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const rn = require('react-native');
    useWindowDimensionsSpy = jest.spyOn(rn, 'useWindowDimensions').mockImplementation(() => ({
      width: mockWidth,
      height: 844,
      scale: 2,
      fontScale: 1,
    }));
    ({ EdgeOneAlertHost } = require('../EdgeOneAlertHost'));
  });

  afterAll(() => {
    useWindowDimensionsSpy.mockRestore();
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    Alert.alert = originalAlert;
  });

  beforeEach(() => {
    mockWidth = 420;
    mockOnRequestClose.current = undefined;
  });

  it('renders 2 short buttons horizontally on wide screens and preserves destructive/cancel actions', async () => {
    const onCancel = jest.fn();
    const onDelete = jest.fn();
    const screen = await render(<EdgeOneAlertHost />);

    await act(async () => {
      Alert.alert('删除报告？', '删除后无法恢复。', [
        { text: '取消', style: 'cancel', onPress: onCancel },
        { text: '删除', style: 'destructive', onPress: onDelete },
      ]);
    });

    expect(screen.getByText('删除报告？')).toBeTruthy();
    expect(screen.getByText('删除后无法恢复。')).toBeTruthy();

    const cancelBtn = screen.getByRole('button', { name: '取消' });
    const deleteBtn = screen.getByRole('button', { name: '删除' });
    const actionsStyle = StyleSheet.flatten(cancelBtn.parent?.props.style);
    expect(actionsStyle?.flexDirection).toBe('row');

    const deleteStyle = StyleSheet.flatten(
      typeof deleteBtn.props.style === 'function' ? deleteBtn.props.style({ pressed: false }) : deleteBtn.props.style,
    );
    expect(deleteStyle?.backgroundColor).toBe(colors.destructive);

    await fireEvent.press(deleteBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByText('删除报告？')).toBeNull();
  });

  it('stacks long-label buttons vertically with cancel last and dismisses via cancel on requestClose', async () => {
    const onCancel = jest.fn();
    const onDelete = jest.fn();
    const screen = await render(<EdgeOneAlertHost />);

    await act(async () => {
      Alert.alert('删除整份报告？', undefined, [
        { text: '取消', style: 'cancel', onPress: onCancel },
        { text: '删除整份报告', style: 'destructive', onPress: onDelete },
      ]);
    });

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(screen.getByRole('button', { name: '删除整份报告' })).toBe(buttons[0]);
    expect(screen.getByRole('button', { name: '取消' })).toBe(buttons[1]);
    const actionsStyle = StyleSheet.flatten(buttons[0].parent?.props.style);
    expect(actionsStyle?.flexDirection).not.toBe('row');

    await act(async () => {
      mockOnRequestClose.current?.();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('stacks buttons vertically on narrow viewports (< 340) and for 3+ buttons', async () => {
    mockWidth = 320;
    const screen = await render(<EdgeOneAlertHost />);

    await act(async () => {
      Alert.alert('退出登录', '本地记录将清除。', [
        { text: '取消', style: 'cancel' },
        { text: '退出', style: 'destructive' },
      ]);
    });

    const narrowBtn = screen.getByRole('button', { name: '退出' });
    expect(StyleSheet.flatten(narrowBtn.parent?.props.style)?.flexDirection).not.toBe('row');
    await fireEvent.press(screen.getByRole('button', { name: '取消' }));

    mockWidth = 420;
    await screen.rerender(<EdgeOneAlertHost />);
    await act(async () => {
      Alert.alert('选择操作', undefined, [
        { text: '取消', style: 'cancel' },
        { text: '保留' },
        { text: '覆盖', style: 'destructive' },
      ]);
    });

    const threeBtns = screen.getAllByRole('button');
    expect(threeBtns).toHaveLength(3);
    expect(screen.getByRole('button', { name: '取消' })).toBe(threeBtns[2]);
    expect(StyleSheet.flatten(threeBtns[0].parent?.props.style)?.flexDirection).not.toBe('row');
    await fireEvent.press(screen.getByRole('button', { name: '取消' }));
  });
});

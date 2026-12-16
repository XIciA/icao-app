import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

import { DetailGroup, DetailRow } from '../DetailGroup';

describe('<DetailGroup /> and <DetailRow />', () => {
  it('renders borderless Grouped white surface with Apple inset hairline dividers and omits divider on last row', async () => {
    const onPress = jest.fn();
    const screen = await render(
      <DetailGroup title="额度与权益">
        <DetailRow label="本周 AI 额度" onPress={onPress}>
          剩余 82%
        </DetailRow>
        <DetailRow label="会员状态" last leading={<View testID="row-icon" />}>
          已开通
        </DetailRow>
      </DetailGroup>,
    );

    expect(screen.getByText('额度与权益')).toBeTruthy();
    expect(screen.getByText('剩余 82%')).toBeTruthy();

    const firstRow = screen.getByRole('button', { name: '本周 AI 额度' });
    const surfaceStyle = StyleSheet.flatten(firstRow.parent?.props.style);
    expect(surfaceStyle?.backgroundColor).toBe(colors.card);
    expect(surfaceStyle?.borderWidth).toBeUndefined();

    expect(screen.getAllByTestId('detail-row-divider')).toHaveLength(1);
    const plainDivider = StyleSheet.flatten(screen.getByTestId('detail-row-divider').props.style);
    expect(plainDivider?.left).toBe(16);
    expect(plainDivider?.right).toBe(0);

    await fireEvent.press(firstRow);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('insets divider past leading icon when leading is present and blocks disabled presses', async () => {
    const onPress = jest.fn();
    const screen = await render(
      <DetailGroup title="账号信息">
        <DetailRow disabled label="绑定手机" leading={<View testID="lead-icon" />} onPress={onPress}>
          138****0000
        </DetailRow>
      </DetailGroup>,
    );

    const row = screen.getByRole('button', { name: '绑定手机' });
    await fireEvent.press(row);
    expect(onPress).not.toHaveBeenCalled();

    const dividerStyle = StyleSheet.flatten(screen.getByTestId('detail-row-divider').props.style);
    expect(dividerStyle?.left).toBe(58);
    expect(dividerStyle?.right).toBe(0);
    expect(dividerStyle?.backgroundColor).toBe(colors.border);
  });
});

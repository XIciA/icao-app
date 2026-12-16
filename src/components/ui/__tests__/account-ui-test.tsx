import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Row, RowGroup, SectionLabel } from '@/components/account/account-ui';
import { Settings } from '@/components/ui/icons';
import { colors } from '@/theme';

describe('account-ui RowGroup and Row', () => {
  it('insets row hairline divider past Tier 2 leading icon (57px) or plain text (15px) and omits last divider', async () => {
    const onPress = jest.fn();
    const screen = await render(
      <>
        <SectionLabel title="通用设置" />
        <RowGroup>
          <Row icon={Settings} label="设置" onPress={onPress} value="已同步" />
          <Row label="纯文本行" />
          <Row isLast label="末尾行" />
        </RowGroup>
      </>,
    );

    expect(screen.getByText('通用设置')).toBeTruthy();
    expect(screen.getByText('已同步')).toBeTruthy();

    const dividers = screen.getAllByTestId('account-row-divider');
    expect(dividers).toHaveLength(2);

    const iconDivider = StyleSheet.flatten(dividers[0].props.style);
    expect(iconDivider?.left).toBe(57);
    expect(iconDivider?.right).toBe(0);
    expect(iconDivider?.height).toBe(StyleSheet.hairlineWidth);
    expect(iconDivider?.backgroundColor).toBe(colors.border);

    const plainDivider = StyleSheet.flatten(dividers[1].props.style);
    expect(plainDivider?.left).toBe(15);
    expect(plainDivider?.right).toBe(0);

    await fireEvent.press(screen.getByText('设置'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

import { render } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { AppContentFrame } from '../AppContentFrame';

jest.mock('react-native/Libraries/Utilities/Platform', () => ({
  ...jest.requireActual('react-native/Libraries/Utilities/Platform'), OS: 'web',
}));

jest.mock('../useLayoutDimensions', () => ({
  useLayoutDimensions: () => ({ width: 1920 }),
}));

describe('<AppContentFrame /> on web', () => {
  it('centers and limits page content without owning the page background', async () => {
    const screen = await render(
      <AppContentFrame style={{ flex: 1 }}>
        <Text>页面内容</Text>
      </AppContentFrame>,
    );

    const frame = screen.getByTestId('app-content-frame');
    expect(StyleSheet.flatten(frame?.props.style)).toMatchObject({
      alignSelf: 'center',
      flex: 1,
      width: 1280,
    });
  });
});

import { fireEvent, render } from '@testing-library/react-native';
import { ReaderFigure } from '../ui/ReaderFigure';

jest.mock('expo-image', () => ({ Image: (props: object) => {
  const { View } = jest.requireActual('react-native');
  return <View testID="image" {...props} />;
} }));
jest.mock('@/components/visual/artwork-sources', () => ({ artworkSources: {} }));
jest.mock('@/components/ui', () => ({ AppText: jest.requireActual('react-native').Text }));
jest.mock('@/components/ui/icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));
jest.mock('@/components/platform/AppModal', () => ({ AppModal: jest.requireActual('react-native').View }));

it('keeps very wide instrument diagrams at their source ratio and opens an isolated zoom view', async () => {
  const view = await render(<ReaderFigure source="file:///image.png" aspectRatio={6.59} isShort caption="仪表模式" />);
  expect(view.getByTestId('image').props.style.aspectRatio).toBe(6.59);
  await fireEvent.press(view.getByLabelText('查看大图，仪表模式'));
  const frame = view.getByTestId('reader-figure-viewport');
  await fireEvent(frame,'layout', { nativeEvent: { layout: { width: 310, height: 510 } } });
  expect(view.getAllByTestId('image')[1].props.style.height).toBeCloseTo(310 / 6.59);
  await fireEvent.press(view.getByLabelText('放大图片'));
  expect(view.getByText('200%')).toBeTruthy();
  await fireEvent.press(view.getByLabelText('还原图片大小'));
  expect(view.getByText('100%')).toBeTruthy();
  await fireEvent.press(view.getByLabelText('关闭图片预览'));
  expect(view.queryByTestId('reader-figure-viewport')).toBeNull();
  expect(view.getByText('仪表模式')).toBeTruthy();
});

it('lets a failed inline figure retry without leaving the page', async () => {
  const view = await render(<ReaderFigure source="file:///diagram.png" isShort={false} />);
  await fireEvent(view.getByTestId('image'), 'error');
  await fireEvent.press(view.getByText('图片未加载，点按重试'));
  await fireEvent(view.getByTestId('image'), 'load', { source: { width: 850, height: 100 } });
  expect(view.getByTestId('image').props.style.aspectRatio).toBe(8.5);
});

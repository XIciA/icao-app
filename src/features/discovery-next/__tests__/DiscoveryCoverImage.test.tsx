import { fireEvent, render } from '@testing-library/react-native';
import { DiscoveryCoverImage } from '../ui/DiscoveryCoverImage';

jest.mock('expo-image',()=>({Image:(props:object)=>{
  const {View}=jest.requireActual('react-native');
  return <View testID="cover-image" {...props}/>;
}}));
jest.mock('@/components/visual/artwork-sources',()=>({artworkSources:{}}));
jest.mock('@/components/ui',()=>({AppText:jest.requireActual('react-native').Text}));
jest.mock('@/components/ui/icons',()=>new Proxy({}, {get:()=>()=>null}));

it('leaves the existing placeholder in place until a cached or network image has loaded',async()=>{
  const screen=await render(<DiscoveryCoverImage source="https://example.org/primary" fallbackLabel="精听" durationPill="2:15"/>);
  expect(screen.getByText('精听')).toBeTruthy();
  expect(screen.getByTestId('cover-image').props.cachePolicy).toBe('memory-disk');
  await fireEvent(screen.getByTestId('cover-image'),'load');
  expect(screen.queryByText('精听')).toBeNull();
  expect(screen.getByText('2:15')).toBeTruthy();
});

it('uses the alternate cover once, keeps the placeholder on failure and resets on a new source',async()=>{
  const card=(uri:string)=><DiscoveryCoverImage source={{uri}} fallbackSource="file:///alternate.jpg" fallbackLabel="精读"/>;
  const screen=await render(card('https://example.org/one'));
  await fireEvent(screen.getByTestId('cover-image'),'error');
  expect(screen.getByTestId('cover-image').props.source.uri).toBe('file:///alternate.jpg');
  expect(screen.getByTestId('cover-image').props.cachePolicy).toBe('none');
  await fireEvent(screen.getByTestId('cover-image'),'error');
  expect(screen.queryByTestId('cover-image')).toBeNull();
  expect(screen.getByText('精读')).toBeTruthy();
  await screen.rerender(card('https://example.org/one'));
  expect(screen.queryByTestId('cover-image')).toBeNull();
  await screen.rerender(card('https://example.org/two'));
  expect(screen.getByTestId('cover-image').props.source.uri).toBe('https://example.org/two');
});

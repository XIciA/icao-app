import { fireEvent, render } from '@testing-library/react-native';

import { DiscoverHomeScreen } from '../DiscoverHomeScreen.native';

jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useFocusEffect:()=>undefined }));
const mockPush = jest.fn();
const mockLogin = jest.fn();
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ canAccessApp: false }) }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => mockLogin }));
jest.mock('@/features/auth/use-member-action', () => ({ useMemberAction: () => jest.fn() }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({}) }));
jest.mock('@/features/account/ProfileAvatar', () => ({ ProfileAvatar: () => null }));
jest.mock('@/features/editorial/use-editorial.native', () => ({ useResourceEditorial: () => ({ status: 'loading' }) }));
jest.mock('@/features/radio-player/RadioPlayerProvider', () => ({ useRadioPlayer: () => ({}) }));
jest.mock('@/features/search/use-discovery-content', () => ({ useDiscoveryBriefs: () => [] }));
jest.mock('@/features/vocabulary/progress-store.native', () => ({ useVocabularyState: () => ({}) }));
jest.mock('@/features/vocabulary/use-vocabulary-catalog', () => ({ useVocabularyCatalog: () => ({}) }));
jest.mock('@/platform/product-clicks.native', () => ({ trackProductClick: jest.fn() }));

it('opens the public course promotion from the Discover poster without entering teaching or login', async () => {
  const screen = await render(<DiscoverHomeScreen />);
  await fireEvent.press(screen.getByRole('button', { name: /^飞猪 ICAO/ }));
  expect(mockPush).toHaveBeenCalledWith('/content/courses');
  expect(mockLogin).not.toHaveBeenCalled();
});

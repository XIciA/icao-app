import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { ProfileHomeScreen } from '../ProfileHomeScreen.native';
jest.mock('@/features/native-commercial-testflight/CommerceRuntimeProvider', () => ({ useCommerceRuntime: () => ({phase:'ready', entitlement: {serverTime:'2026-10-22T00:00:00Z',membership:{active:true,expiresAt:'2026-11-14T00:00:00Z'}}}) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

let mockTeachingProfile: { role: 'student' | 'teacher'; status: 'approved' | 'pending' } | null = null;
jest.mock('@/features/learning-collaboration/client', () => ({ useTeachingDashboard: () => ({ dashboard: { profile: mockTeachingProfile } }) }));
const mockPush = jest.fn();
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ push: mockPush }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => (() => void) | undefined) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ accountReady: true, account: { accountId: 'account-a' },
  session: { user: { displayName: '飞行学员' } }, restoring: false }) }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({ displayName: '飞行学员', target: 'icao4-first' }) }));
jest.mock('@/features/account/ProfileAvatar', () => ({ ProfileAvatar: () => null }));
jest.mock('../ProfileLearningCard.native', () => ({ ProfileLearningCard: () => null }));
jest.mock('@/features/question-bank/platform/learning-store.native', () => ({
  readLearningProgressStats: async () => ({ learnedCards: 0, completedCards: 0 }),
}));
const originalPlatform = Platform.OS;
afterEach(() => { mockTeachingProfile = null; Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform }); jest.clearAllMocks(); });

it.each(['ios', 'android'])('shows exactly one membership entry on %s and navigates to the same account route', async (platform) => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
  const screen = await render(<ProfileHomeScreen />);
  expect(screen.getAllByText('会员购买')).toHaveLength(1);
  expect(screen.queryByText(/© 2026|蜀ICP备/)).toBeNull();
  expect(screen.queryByText('关于听你五个')).toBeNull();
  await fireEvent.press(screen.getByText('会员购买'));
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith('/account/membership');
});

it('does not expose Native payment in a web surface', async () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  const screen = await render(<ProfileHomeScreen />);
  expect(screen.queryByText('会员购买')).toBeNull();
  expect(screen.queryByText('下载管理')).toBeNull();
});

it('never exposes the removed reset entry even if the guide supports testing',async()=>{
 const bindings=jest.requireActual('@/features/usage-guide/GuideBindings') as typeof import('@/features/usage-guide/GuideBindings');
 const resetForTesting=jest.fn(async()=>true);
 const guide={event:jest.fn(),availability:jest.fn(),register:jest.fn(),modal:jest.fn(),surface:()=>null,offer:jest.fn(),exit:jest.fn(),start:jest.fn(async()=>undefined),suspend:jest.fn(),pause:jest.fn(),checkpoint:jest.fn(),ready:true,testingResetAvailable:true,resetForTesting};
 const spy=jest.spyOn(bindings,'useGuide').mockReturnValue(guide);
 try {
  const screen=await render(<ProfileHomeScreen/>);
  expect(screen.queryByRole('button',{name:'一键重置为新用户'})).toBeNull();
  expect(resetForTesting).not.toHaveBeenCalled();
  spy.mockReturnValue({...guide,testingResetAvailable:false});await screen.rerender(<ProfileHomeScreen/>);
  expect(screen.queryByRole('button',{name:'一键重置为新用户'})).toBeNull();
 } finally {spy.mockRestore();}
});

it('keeps application available while the course entry requires an approved teaching role', async () => {
  const screen = await render(<ProfileHomeScreen />);
  expect(screen.getByText('飞猪账号')).toBeTruthy();
  expect(screen.queryByText('飞猪课程')).toBeNull();
  await fireEvent.press(screen.getByText('飞猪账号'));
  expect(mockPush).toHaveBeenLastCalledWith('/teaching?view=account');
  mockTeachingProfile = { role: 'student', status: 'pending' };
  await screen.rerender(<ProfileHomeScreen />);
  expect(screen.queryByText('飞猪课程')).toBeNull();
  mockTeachingProfile = { role: 'student', status: 'approved' };
  await screen.rerender(<ProfileHomeScreen />);
  expect(screen.getByText('飞猪学员')).toBeTruthy();
  await fireEvent.press(screen.getByText('飞猪课程'));
  expect(mockPush).toHaveBeenLastCalledWith('/teaching?view=home');
});


it.each(['student', 'teacher'] as const)('exposes only %s course shortcuts and routes to their selected view', async role => {
  mockTeachingProfile = { role, status: 'approved' };
  const screen = await render(<ProfileHomeScreen/>);
  await fireEvent.press(screen.getByRole('button', { name: '查看课表' }));
  expect(mockPush).toHaveBeenLastCalledWith('/teaching?view=schedule');
  await fireEvent.press(screen.getByRole('button', { name: role === 'teacher' ? '作业管理' : '交作业' }));
  expect(mockPush).toHaveBeenLastCalledWith('/teaching?view=homework');
  if (role === 'teacher') {
    await fireEvent.press(screen.getByRole('button', { name: '填写课程单' }));
    expect(mockPush).toHaveBeenLastCalledWith('/teaching?view=lesson');
  } else expect(screen.queryByRole('button', { name: '填写课程单' })).toBeNull();
});

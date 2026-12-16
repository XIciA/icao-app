import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { TeachingTrainingBoundary } from '../TeachingTrainingBoundary';
let mockProfile: { role: string; status: string } | null = null;
let mockAccount: { accountId: string } | null = { accountId: 'student' };
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ dismissTo: jest.fn(), replace: jest.fn() }) }));
jest.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ account: mockAccount, restoring: false }) }));
jest.mock('../client', () => ({ useTeachingDashboard: () => ({ dashboard: { profile: mockProfile }, loading: false, refresh: jest.fn() }) }));
it.each(['student', 'teacher'])('allows approved %s', async role => {
  mockAccount = { accountId: role }; mockProfile = { role, status: 'approved' };
  const screen = await render(<TeachingTrainingBoundary><Text>练习内容</Text></TeachingTrainingBoundary>);
  expect(screen.getByText('练习内容')).toBeTruthy();
});
it.each([null, { role: 'student', status: 'approved', accessSuspended: true }, { role: 'student', status: 'pending' }, { role: 'teacher', status: 'rejected' }])('blocks an unapproved profile %j', async profile => {
  mockAccount = { accountId: 'ordinary' }; mockProfile = profile;
  const screen = await render(<TeachingTrainingBoundary><Text>练习内容</Text></TeachingTrainingBoundary>);
  expect(screen.queryByText('练习内容')).toBeNull();
  expect(screen.getByText('仅向飞猪教师和学员开放')).toBeTruthy();
});
it('does not expose training after logout with a stale approved profile', async () => {
  mockAccount = null; mockProfile = { role: 'teacher', status: 'approved' };
  const screen = await render(<TeachingTrainingBoundary><Text>练习内容</Text></TeachingTrainingBoundary>);
  expect(screen.queryByText('练习内容')).toBeNull();
});

it('accepts formatted teaching contacts but rejects separator-only placeholders', () => {
  const { isTeachingContact } = jest.requireActual('@icao/contracts/learning-collaboration');
  expect(isTeachingContact('+86 130-0000-0000')).toBe(true);
  for (const value of ['-------','1-----1','     ','123456','+1234567890123456']) expect(isTeachingContact(value)).toBe(false);
});

import Storage from '@/platform/storage';
import { readStudyDisplayPreferences, saveStudyDisplayPreferences, studyDisplayPreferenceOwner } from '../platform/study-display-preferences';
let mockAccount = 'student-a';
const mockValues = new Map<string, string>();
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => ({ status: 'active', accountId: mockAccount, environment: 'sandbox' }) }));
jest.mock('@/platform/storage', () => ({ __esModule: true, default: {
  getItem: jest.fn(async (key: string) => mockValues.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => { mockValues.set(key, value); }),
} }));
beforeEach(() => { mockAccount = 'student-a'; mockValues.clear(); jest.clearAllMocks(); });
it('remembers last settings for each account without crossing accounts', async () => {
  await saveStudyDisplayPreferences({ autoReveal: true, autoPlay: false });
  expect(await readStudyDisplayPreferences()).toEqual({ autoReveal: true, autoPlay: false });
  mockAccount = 'student-b';
  expect(await readStudyDisplayPreferences()).toEqual({ autoReveal: false, autoPlay: true });
  mockAccount = 'student-a';
  expect(await readStudyDisplayPreferences()).toEqual({ autoReveal: true, autoPlay: false });
});
it('serializes rapid toggles and rejects a delayed read after switching account', async () => {
  await Promise.all([
    saveStudyDisplayPreferences({ autoReveal: true, autoPlay: true }),
    saveStudyDisplayPreferences({ autoReveal: false, autoPlay: false }),
  ]);
  expect(await readStudyDisplayPreferences()).toEqual({ autoReveal: false, autoPlay: false });
  const owner = studyDisplayPreferenceOwner();
  jest.mocked(Storage.getItem).mockImplementationOnce(async () => { mockAccount = 'student-b'; return '{"autoReveal":true}'; });
  await expect(readStudyDisplayPreferences(owner)).rejects.toThrow('learning_owner_or_generation_changed');
  await expect(saveStudyDisplayPreferences({ autoReveal: true, autoPlay: true }, owner)).rejects.toThrow('learning_owner_or_generation_changed');
});

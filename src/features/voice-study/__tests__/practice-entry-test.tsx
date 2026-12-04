import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { PracticeScreen } from '../practice/PracticeScreen';
import { startVoiceSession, stopVoiceSession } from '../voice-session';
import { hasAiConsent, acceptAiConsent } from '@/features/ai/ai-client.native';
import * as api from '../practice/client';

jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'opening-question' }));
const mockRouter={back:jest.fn(),canGoBack:jest.fn(()=>false),replace:jest.fn()};
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
const mockOwner = { status: 'active', accountId: 'account', generation: 1 };
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({
  getNativeCommerceEnvironmentState: () => mockOwner, subscribeNativeCommerceEnvironment: () => () => {},
}));
jest.mock('@/features/learning-collaboration/client', () => ({ captureCollaborationOwner: () => () => undefined }));
jest.mock('@/features/learning-collaboration/SharedQuestionView', () => ({ SharedMaterial: () => null }));
jest.mock('../practice/PracticeRecorder', () => ({ PracticeRecorder: () => null }));
jest.mock('../practice/PracticeReportView', () => ({ PracticeReportView: () => null }));
jest.mock('../practice/PracticeSummary', () => ({ PracticeSummary: () => null }));
jest.mock('../practice/catalog', () => ({ examQuestions: jest.fn(), practiceScope: jest.fn() }));
jest.mock('../practice/PracticeChooser', () => ({ PracticeChooser: ({ onAdd }: { onAdd: (q: unknown[]) => Promise<void> }) => {
  const { Button } = jest.requireActual('@/components/ui');
  return <Button onPress={() => { void onAdd([{ id: 'selected', text: 'Selected question?', kind: 'practice', category: 'OPI' }]); }}>加入题目</Button>;
} }));
const mockVoice = { status: 'idle', muted: false, mode: 'practice', message: '', transcript: '', recording: false, messages: [], level: 0, phase: 'listening' };
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {}, voiceSnapshot: () => mockVoice,
  clearVoiceConversation: jest.fn(), prepareVoiceSessionAudio: jest.fn(async () => undefined),
  startVoiceSession: jest.fn(async () => undefined), stopVoiceSession: jest.fn(async () => true),
  toggleVoiceMute: jest.fn(), interruptVoiceResponse: jest.fn(), completeVoiceUtterance: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({ hasAiConsent: jest.fn(), acceptAiConsent: jest.fn(async () => undefined) }));
jest.mock('../practice/client', () => ({ listPracticeReports: jest.fn(async () => []), createPracticeReport: jest.fn(), savePracticeReport: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
beforeEach(() => {
  jest.clearAllMocks(); mockVoice.status = 'idle';
  jest.mocked(hasAiConsent).mockResolvedValue(true);
  jest.mocked(api.createPracticeReport).mockImplementation(async (level, mode, questions = []) => ({
    id: 'report', revision: 1, title: '口语对练', level, mode, questions, attempts: [], createdAt: '', updatedAt: '',
  }));
  jest.mocked(api.savePracticeReport).mockImplementation(async r => ({ ...r, revision: r.revision + 1 }));
});
async function ready() {
  const screen = await render(<PracticeScreen />);
  await waitFor(() => expect(screen.getByLabelText('开始对练').props.accessibilityState?.disabled).not.toBe(true));
  return screen;
}
it('starts with one microphone press after existing consent, without choosing a mode or opening records', async () => {
  const screen = await ready();
  expect(screen.queryByText('自由练习')).toBeNull();
  expect(screen.queryByLabelText('结束本轮')).toBeNull();
  expect(screen.queryByText(/本轮记录/)).toBeNull();
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('practice'));
  expect(screen.queryByText('同意并开始')).toBeNull();
  expect(acceptAiConsent).not.toHaveBeenCalled();
  expect(api.savePracticeReport).toHaveBeenCalledWith(expect.objectContaining({ currentId: 'opening-question' }));
});
it('still requests first-time consent before starting capture', async () => {
  jest.mocked(hasAiConsent).mockResolvedValue(false);
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  expect(acceptAiConsent).toHaveBeenCalledTimes(1);
});
it('selecting questions during a call leaves audio running and returns to the conversation', async () => {
  const screen = await ready();
  await fireEvent.press(screen.getByLabelText('开始对练'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledTimes(1));
  mockVoice.status = 'connected';
  await screen.rerender(<PracticeScreen />);
  const stopped = jest.mocked(stopVoiceSession).mock.calls.length;
  await fireEvent.press(screen.getByText('选题'));
  await fireEvent.press(screen.getByText('加入题目'));
  await waitFor(() => expect(screen.queryByText('加入题目')).toBeNull());
  expect(stopVoiceSession).toHaveBeenCalledTimes(stopped);
  expect(api.savePracticeReport).toHaveBeenLastCalledWith(expect.objectContaining({
    currentId: 'opening-question', questions: expect.arrayContaining([expect.objectContaining({ id: 'selected' })]),
  }));
  await fireEvent.press(screen.getByLabelText('结束本轮'));
  await waitFor(() => expect(screen.getByText('对练报告')).toBeTruthy());
  expect(screen.queryByText('选题')).toBeNull();
  expect(screen.queryByText(/本轮记录/)).toBeNull();
});

it('has a real fallback for direct-entry back, and hides unused image controls',async()=>{
 const screen=await ready();
 expect(screen.getByText('开始模考')).toBeTruthy();expect(screen.queryByLabelText('显示题目图片')).toBeNull();
 await fireEvent.press(screen.getByLabelText('返回'));
 await waitFor(()=>expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)'));
 expect(mockRouter.back).not.toHaveBeenCalled();
});
it('returns from the finished report to one-tap practice without a router back action',async()=>{
 const screen=await ready();await fireEvent.press(screen.getByLabelText('开始对练'));
 await waitFor(()=>expect(startVoiceSession).toHaveBeenCalled());
 mockVoice.status='connected';await screen.rerender(<PracticeScreen />);
 await fireEvent.press(screen.getByLabelText('结束本轮'));
 await waitFor(()=>expect(screen.getByText('对练报告')).toBeTruthy());
 await fireEvent.press(screen.getByLabelText('返回'));
 await waitFor(()=>expect(screen.getByText('AI 对练')).toBeTruthy());
 expect(mockRouter.back).not.toHaveBeenCalled();expect(mockRouter.replace).not.toHaveBeenCalled();
});

import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { VoiceStudyPanel } from '../VoiceStudyPanel';
import { prepareVoiceSessionAudio, startVoiceSession } from '../voice-session';
jest.mock('@/config/data-environment', () => ({ DATA_ENVIRONMENT: 'production' }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => ({ status: 'active', environment: 'production' }) }));
jest.mock('@/platform/api-client', () => ({ apiRequest: jest.fn(async () => ({ metered: true, pointsPerMinute: 20, version: 'voice-points-v1', ruleVersion: 'current' })) }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => ({ back: jest.fn() }) }));
const mockBank={status:'ready',data:{categories:[{id:'weather',name:'气象',topics:[{id:'thunder',name:'雷击'}]}]},retry:jest.fn()};
jest.mock('@/features/question-bank/hooks/useQuestionBank.native', () => ({ useQuestionBank: () => mockBank }));

const mockSnapshot = { status: 'idle', muted: false, mode: 'opi', message: '', transcript: '', recording: false, messages: [], level: 0, phase: 'listening' };
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {}, voiceSnapshot: () => mockSnapshot,
  prepareVoiceSessionAudio: jest.fn(async () => undefined), startVoiceSession: jest.fn(async () => undefined), stopVoiceSession: jest.fn(async () => true), toggleVoiceMute: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({ hasAiConsent: jest.fn(async () => true), acceptAiConsent: jest.fn(async () => undefined) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
beforeEach(() => jest.clearAllMocks());

it('opens the requested OPI consent once and never starts a microphone before consent', async () => {
  const screen = await render(<VoiceStudyPanel mode="opi" consentRequestKey="category/topic" />);
  await waitFor(() => expect(screen.getByText('同意并开始')).toBeTruthy());
  expect(prepareVoiceSessionAudio).not.toHaveBeenCalled(); expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('暂不开启'));
  await screen.rerender(<VoiceStudyPanel compact mode="opi" consentRequestKey="category/topic" />);
  expect(screen.queryByText('同意并开始')).toBeNull();
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('开始通话'));
  await waitFor(() => expect(screen.getByText(/实时对练 20 点／分钟/)).toBeTruthy());
  await fireEvent.press(screen.getByText('同意并开始'));
  await waitFor(() => expect(startVoiceSession).toHaveBeenCalledWith('opi', expect.objectContaining({ metered: true, pointsPerMinute: 20 })));
  expect(startVoiceSession).toHaveBeenCalledTimes(1);
  await screen.rerender(<VoiceStudyPanel mode="opi" consentRequestKey="category/topic" />);
  expect(screen.queryByText('同意并开始')).toBeNull();
});

it('does not auto-open consent for ordinary entry or another mode', async () => {
  const screen = await render(<VoiceStudyPanel mode="opi" />);
  expect(screen.queryByText('同意并开始')).toBeNull();
  await screen.rerender(<VoiceStudyPanel mode="free" consentRequestKey="category/topic" />);
  expect(screen.queryByText('同意并开始')).toBeNull(); expect(startVoiceSession).not.toHaveBeenCalled();
});

it('applies the selected category on dismiss, catches failures and retries the same selection',async()=>{
 const select=jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
 const screen=await render(<VoiceStudyPanel onSelectScenario={select}/>);
 await fireEvent.press(screen.getByLabelText('选择情景'));await fireEvent.press(screen.getByText('气象'));await fireEvent.press(screen.getByLabelText('关闭弹层'));
 await waitFor(()=>expect(select).toHaveBeenCalledWith('weather',undefined));expect(screen.getByText('重试切换情景')).toBeTruthy();
 await fireEvent.press(screen.getByText('重试切换情景'));await waitFor(()=>expect(select).toHaveBeenCalledTimes(2));await waitFor(()=>expect(screen.queryByText('重试切换情景')).toBeNull());
 expect(screen.getByText('气象')).toBeTruthy();
});
it('free selection resets its label and nested selection even without a component remount',async()=>{
 const select=jest.fn().mockResolvedValue(undefined);const screen=await render(<VoiceStudyPanel onSelectScenario={select}/>);
 await fireEvent.press(screen.getByLabelText('选择情景'));await fireEvent.press(screen.getByText('气象'));await fireEvent.press(screen.getByText('雷击'));await waitFor(()=>expect(select).toHaveBeenLastCalledWith('weather','thunder'));
 await fireEvent.press(screen.getByLabelText('选择情景'));await fireEvent.press(screen.getByText('自由对话'));await waitFor(()=>expect(select).toHaveBeenLastCalledWith(undefined,undefined));await waitFor(()=>expect(screen.getByText('自由对话')).toBeTruthy());
 expect(screen.queryByText('雷击')).toBeNull();
});

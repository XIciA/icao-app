import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { VoiceStudyPanel } from '../VoiceStudyPanel';
import { prepareVoiceSessionAudio, startVoiceSession, stopVoiceSession } from '../voice-session';
jest.mock('@/config/data-environment', () => ({ DATA_ENVIRONMENT: 'production' }));
jest.mock('@/features/native-commercial-testflight/commerce-environment.native', () => ({ getNativeCommerceEnvironmentState: () => ({ status: 'active', environment: 'production' }) }));
const mockPolicy = jest.fn(async (..._args: unknown[]) => ({ metered: true, pointsPerMinute: 20, version: 'voice-points-v1', ruleVersion: 'current' }));
jest.mock('@/platform/api-client', () => ({ apiRequest: (...args: unknown[]) => mockPolicy(...args) }));
let mockPathname = '/content/voice-study';
let mockSearchParams: Record<string, string | string[] | undefined> = {};
jest.mock('expo-router', () => ({
  useFocusEffect: jest.fn(),
  usePathname: () => mockPathname,
  useLocalSearchParams: () => mockSearchParams,
}));
const mockRouter = { back: jest.fn(), canGoBack: jest.fn(() => false), push: jest.fn(), replace: jest.fn() };
jest.mock('@/components/navigation/useAppRouter', () => ({ useAppRouter: () => mockRouter }));
const mockBank={status:'ready',data:{categories:[{id:'weather',name:'气象',topics:[{id:'thunder',name:'雷击'}]}]},retry:jest.fn()};
jest.mock('@/features/question-bank/hooks/useQuestionBank.native', () => ({ useQuestionBank: () => mockBank }));

const mockSnapshot = { status: 'idle', muted: false, mode: 'opi', message: '', transcript: '', recording: false, messages: [], level: 0, phase: 'listening', errorCause: undefined as unknown };
jest.mock('../voice-session', () => ({
  subscribeVoiceSession: () => () => {}, voiceSnapshot: () => mockSnapshot, conversationSnapshot: () => mockSnapshot,
  prepareVoiceSessionAudio: jest.fn(async () => undefined), startVoiceSession: jest.fn(async () => undefined), stopVoiceSession: jest.fn(async () => true), toggleVoiceMute: jest.fn(),
}));
jest.mock('@/features/ai/ai-client.native', () => ({ hasAiConsent: jest.fn(async () => true), acceptAiConsent: jest.fn(async () => undefined) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context/jest/mock').default, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
beforeEach(() => {
  jest.clearAllMocks();
  mockPathname = '/content/voice-study';
  mockSearchParams = {};
  mockSnapshot.status = 'idle';
  mockSnapshot.message = '';
  mockSnapshot.errorCause = undefined;
  mockPolicy.mockResolvedValue({ metered: true, pointsPerMinute: 20, version: 'voice-points-v1', ruleVersion: 'current' });
});

it.each(['free', 'opi'] as const)('uses a non-call fallback for direct %s links only after saving', async mode => {
  const view = await render(<VoiceStudyPanel mode={mode} />);
  jest.mocked(stopVoiceSession).mockResolvedValueOnce(false);
  await fireEvent.press(view.getByLabelText('返回'));
  expect(mockRouter.replace).not.toHaveBeenCalled();
  expect(mockRouter.back).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText('返回'));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(mode === 'opi'
    ? { pathname: '/question-bank/[bankId]', params: { bankId: 'opi' } } : '/(tabs)/discover'));
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it('resumes the actual voice route source once after a successful save', async () => {
  mockRouter.canGoBack.mockReturnValueOnce(true);
  const view = await render(<VoiceStudyPanel mode="opi" />);
  await fireEvent.press(view.getByLabelText('返回'));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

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

it('shows login, membership, and manual retry CTAs for billing policy failures in VoiceStudyPanel while omitting CTAs on ordinary 403', async () => {
  mockPolicy
    .mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('membership_required'), { status: 403, code: 'membership_required' }))
    .mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403, code: 'forbidden' }))
    .mockRejectedValueOnce(Object.assign(new Error('service_unavailable'), { status: 503, code: 'service_unavailable' }))
    .mockResolvedValueOnce({ metered: true, pointsPerMinute: 20, version: 'voice-points-v1', ruleVersion: 'current' });

  const s1 = await render(<VoiceStudyPanel mode="opi" consentRequestKey="k1" />);
  await waitFor(() => expect(s1.getByText('重新登录')).toBeTruthy());
  await fireEvent.press(s1.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
  });
  await s1.unmount();

  const s2 = await render(<VoiceStudyPanel mode="opi" consentRequestKey="k2" />);
  await waitFor(() => expect(s2.getByText('查看会员')).toBeTruthy());
  await fireEvent.press(s2.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');
  await s2.unmount();

  const s3 = await render(<VoiceStudyPanel mode="opi" consentRequestKey="k3" />);
  await waitFor(() => expect(s3.getByText('当前账号暂无法开启实时对练。')).toBeTruthy());
  expect(s3.queryByText('查看会员')).toBeNull();
  expect(s3.queryByText('重新登录')).toBeNull();
  expect(s3.queryByText('重试')).toBeNull();
  await s3.unmount();

  const s4 = await render(<VoiceStudyPanel mode="opi" consentRequestKey="k4" />);
  await waitFor(() => expect(s4.getByText('重试')).toBeTruthy());
  await fireEvent.press(s4.getByText('重试'));
  await waitFor(() => expect(s4.getByText(/实时对练 20 点／分钟/)).toBeTruthy());
  await s4.unmount();
});

it('shows session-level login, membership, and manual retry CTAs in VoiceStudyPanel status without flagging ordinary 403', async () => {
  mockSnapshot.status = 'error';
  mockSnapshot.message = '登录状态已失效，请重新登录后再试。';
  mockSnapshot.errorCause = Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' });
  const s1 = await render(<VoiceStudyPanel mode="free" />);
  expect(s1.getByText('重新登录')).toBeTruthy();
  await fireEvent.press(s1.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/content/voice-study', intent: 'feature' },
  });
  await s1.unmount();

  mockSnapshot.status = 'error';
  mockSnapshot.message = '实时对练仅限有效会员，请先开通或续费会员。';
  mockSnapshot.errorCause = Object.assign(new Error('voice_membership_required'), { status: 403, code: 'voice_membership_required' });
  const s2 = await render(<VoiceStudyPanel mode="free" />);
  expect(s2.getByText('查看会员')).toBeTruthy();
  await fireEvent.press(s2.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith('/account/membership?next=%2Fcontent%2Fvoice-study');
  await s2.unmount();

  mockSnapshot.status = 'error';
  mockSnapshot.message = '当前账号暂无法使用语音对练，请确认权限。';
  mockSnapshot.errorCause = Object.assign(new Error('forbidden'), { status: 403, code: 'forbidden' });
  const s3 = await render(<VoiceStudyPanel mode="free" />);
  expect(s3.queryByText('查看会员')).toBeNull();
  expect(s3.queryByText('重新登录')).toBeNull();
  expect(s3.queryByText('重试')).toBeNull();
  await s3.unmount();

  mockSnapshot.status = 'error';
  mockSnapshot.message = '语音服务暂时繁忙，请稍后重试。';
  mockSnapshot.errorCause = Object.assign(new Error('service_unavailable'), { status: 503, code: 'service_unavailable' });
  const s4 = await render(<VoiceStudyPanel mode="free" />);
  expect(startVoiceSession).not.toHaveBeenCalled();
  await fireEvent.press(s4.getByText('重试'));
  await waitFor(() => expect(s4.getByText('同意并开始')).toBeTruthy());
  expect(startVoiceSession).not.toHaveBeenCalled();
  await s4.unmount();
});

it('preserves caller pathname + query or safe recovery destination for OPI/question-bank calls', async () => {
  mockPathname = '/question-bank/opi/study/weather/thunder';
  mockSearchParams = { bankId: 'opi', categoryId: 'weather', topicId: 'thunder', cardId: 'card-7', voice: 'opi' };
  mockPolicy
    .mockRejectedValueOnce(Object.assign(new Error('unauthorized'), { status: 401, code: 'unauthorized' }))
    .mockRejectedValueOnce(Object.assign(new Error('voice_membership_required'), { status: 403, code: 'voice_membership_required' }));

  const s1 = await render(<VoiceStudyPanel mode="opi" consentRequestKey="opi-route-login" />);
  await waitFor(() => expect(s1.getByText('重新登录')).toBeTruthy());
  await fireEvent.press(s1.getByText('重新登录'));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/auth/[slug]',
    params: { slug: 'login', next: '/question-bank/opi/study/weather/thunder?cardId=card-7&voice=opi', intent: 'feature' },
  });
  await s1.unmount();

  const s2 = await render(<VoiceStudyPanel mode="opi" consentRequestKey="opi-route-member" />);
  await waitFor(() => expect(s2.getByText('查看会员')).toBeTruthy());
  await fireEvent.press(s2.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith(
    '/account/membership?next=%2Fquestion-bank%2Fopi%2Fstudy%2Fweather%2Fthunder%3FcardId%3Dcard-7%26voice%3Dopi',
  );
  await s2.unmount();

  mockPathname = '/';
  mockSearchParams = {};
  mockSnapshot.status = 'error';
  mockSnapshot.message = '实时对练仅限有效会员，请先开通或续费会员。';
  mockSnapshot.errorCause = Object.assign(new Error('voice_membership_required'), { status: 403, code: 'voice_membership_required' });
  const s3 = await render(
    <VoiceStudyPanel
      mode="opi"
      returnDestination="//evil.example/phish"
      fallbackDestination="/question-bank/opi/study/weather/lightning?cardId=one&voice=opi"
    />,
  );
  await fireEvent.press(s3.getByText('查看会员'));
  expect(mockRouter.push).toHaveBeenCalledWith(
    '/account/membership?next=%2Fquestion-bank%2Fopi%2Fstudy%2Fweather%2Flightning%3FcardId%3Done%26voice%3Dopi',
  );
  await s3.unmount();
});

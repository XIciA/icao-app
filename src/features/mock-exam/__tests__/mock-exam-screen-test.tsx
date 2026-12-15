import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { MockExamScreen } from '@/features/content/MockExamScreen';
import { buildMockExamSession, toQuestionBankStudyPackage } from '../build-session.native';
import { discardLegacyMockExamDraft } from '../legacy-draft-cleanup';

// Exercise the historical implementation explicitly, independently of the formal Web default.
jest.mock('@/config/web-runtime', () => {
  const previous = process.env.EXPO_PUBLIC_ICAO_WEB_RUNTIME;
  process.env.EXPO_PUBLIC_ICAO_WEB_RUNTIME = 'vercel-legacy';
  try {
    return jest.requireActual('@/config/web-runtime');
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_ICAO_WEB_RUNTIME;
    else process.env.EXPO_PUBLIC_ICAO_WEB_RUNTIME = previous;
  }
});


let mockBankId: string | undefined;
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, canGoBack: () => false }),
  useLocalSearchParams: () => ({ bankId: mockBankId }),
  usePathname: () => '/content/mock-exam',
}));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({ target: 'icao4-first' }) }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => jest.fn() }));

const { MockExamScreen: WebMockExamScreen } = jest.requireActual(
  '@/features/content/MockExamScreen.tsx',
) as { MockExamScreen: typeof MockExamScreen };

jest.mock('@/features/mock-exam/build-session.native', () => ({
  buildMockExamSession: jest.fn(async () => ({ id: 'session' })),
  toQuestionBankStudyPackage: jest.fn(() => ({ id: 'package' })),
}));
jest.mock('@/features/mock-exam/legacy-draft-cleanup', () => ({
  discardLegacyMockExamDraft: jest.fn(async () => undefined),
}));
jest.mock('@/features/question-bank/components/QuestionBankStudyScreen', () => {
  const { Pressable: MockPressable, Text: MockText } = jest.requireActual('react-native');
  return {
    QuestionBankStudyScreen: ({ onReturn, returnLabel }: { onReturn: () => void; returnLabel: string }) => (
      <MockPressable accessibilityLabel={returnLabel} onPress={onReturn}><MockText>共享题库学习页</MockText></MockPressable>
    ),
  };
});

describe('MockExamScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBankId = undefined;
  });

  it('keeps the selection page and hands the generated package to the shared study screen', async () => {
    const screen = await render(<MockExamScreen />);

    expect(screen.getAllByText('模拟练习')).toHaveLength(1);
    expect(screen.queryByText('PRACTICE SESSION')).toBeNull();
    expect(screen.queryByText(/模考/u)).toBeNull();
    expect(screen.getByText('选择考试类型')).toBeTruthy();
    expect(screen.getByText('包含考试板块')).toBeTruthy();
    expect(screen.getByText('4 / 4')).toBeTruthy();
    expect(screen.getByText('开始模拟')).toBeTruthy();
    expect(discardLegacyMockExamDraft).toHaveBeenCalledTimes(1);

    await act(async () => { await fireEvent.press(screen.getByText('开始模拟')); });
    await waitFor(() => expect(screen.getByText('共享题库学习页')).toBeTruthy());
    expect(buildMockExamSession).toHaveBeenCalledWith({
      examType: 'icao4-first',
      modules: ['listening', 'sentences900', 'radiotelephony', 'opi'],
    });
    expect(toQuestionBankStudyPackage).toHaveBeenCalledWith({ id: 'session' });

    await fireEvent.press(screen.getByLabelText('返回模拟练习'));
    await waitFor(() => expect(screen.getByText('开始模拟')).toBeTruthy());
    expect(screen.queryByText('共享题库学习页')).toBeNull();
  });

  it('presets a valid source bank, supports adding modules and opens filtered history', async () => {
    mockBankId = 'sentences900';
    const screen = await render(<MockExamScreen />);
    expect(screen.getByText('1 / 4')).toBeTruthy();
    expect(screen.getByLabelText('900 句').props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByLabelText('模拟历史'));
    expect(mockPush).toHaveBeenCalledWith('/learning-records?filter=mock_exam');
    await fireEvent.press(screen.getByLabelText('听力'));
    await fireEvent.press(screen.getByText('开始模拟'));
    await waitFor(() => expect(buildMockExamSession).toHaveBeenCalledWith({
      examType: 'icao4-first', modules: ['listening', 'sentences900'],
    }));
  });

  it('rejects incompatible source modules and resets the list when changing exam type', async () => {
    mockBankId = 'storytelling';
    const screen = await render(<MockExamScreen />);
    expect(screen.getByText('4 / 4')).toBeTruthy();
    expect(screen.queryByText('故事复诵')).toBeNull();
    await fireEvent.press(screen.getByText('5级复考'));
    expect(screen.getByText('3 / 3')).toBeTruthy();
    for (const label of ['陆空通话', '故事复诵', 'OPI']) await fireEvent.press(screen.getByLabelText(label));
    expect(screen.getByText('请至少选择 1 个板块')).toBeTruthy();
    expect(buildMockExamSession).not.toHaveBeenCalled();
  });

  it('shows deferred listening-score guidance only on the Vercel Web surface', async () => {
    const originalPlatform = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    try {
      const screen = await render(<WebMockExamScreen />);
      expect(screen.getByText('听力20题完成后统一显示50分制成绩、等级和逐题复盘；其他板块保持现有学习流程。')).toBeTruthy();
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    }
  });

  it('does not expose internal generation errors on the formal screen', async () => {
    jest.mocked(buildMockExamSession).mockRejectedValueOnce(
      new Error('https://private.example/mock-exam internal_failure'),
    );
    const screen = await render(<MockExamScreen />);

    await fireEvent.press(screen.getByText('开始模拟'));

    await waitFor(() => expect(screen.getByText('所选题库内容暂未加载完整，请重新生成；若持续失败，可通过帮助与反馈联系我们。尚未开始考试。')).toBeTruthy());
    expect(screen.queryByText(/private\.example|internal_failure/u)).toBeNull();
  });
});

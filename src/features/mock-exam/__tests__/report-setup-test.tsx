import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { getLearningReviewPricing, hasAiConsent } from '@/features/ai/ai-client.native';
import { MockExamScreen } from '@/features/content/MockExamScreen.native';
import { withContentRelease } from '@/features/question-bank/data/content-version.native';
import data from '@/features/question-bank/data/question-bank.json';
import { questionBankRepository } from '@/features/question-bank/data/repository.native';
import type { QuestionBankDataset, QuestionBankStudyPackage } from '@/features/question-bank/types';
import { buildMockExamSession } from '../build-session.native';

let mockPackage: QuestionBankStudyPackage | undefined;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({ bankId: 'sentences900' }),
  usePathname: () => '/content/mock-exam',
}));
jest.mock('@/features/ai/ai-client.native', () => ({ getLearningReviewPricing: jest.fn(), hasAiConsent: jest.fn() }));
jest.mock('@/features/account/profile-store.native', () => ({ useProfile: () => ({ target: 'icao4-first' }) }));
jest.mock('@/features/auth/use-login-entry', () => ({ useLoginEntry: () => jest.fn() }));
jest.mock('../legacy-draft-cleanup', () => ({ discardLegacyMockExamDraft: jest.fn() }));
jest.mock('@/features/question-bank/data/repository.native', () => ({ questionBankRepository: { getDataset: jest.fn() } }));
jest.mock('../build-session.native', () => {
  const actual = jest.requireActual('../build-session.native');
  return { ...actual, buildMockExamSession: jest.fn(actual.buildMockExamSession) };
});
jest.mock('@/features/question-bank/components/QuestionBankStudyScreen', () => ({
  QuestionBankStudyScreen: ({ studyPackage }: { studyPackage: QuestionBankStudyPackage }) => {
    mockPackage = studyPackage;
    return null;
  },
}));

const pricing = {
  accountId: 'pilot', environment: 'sandbox' as const, ruleVersion: 'test', available: 450,
  costs: { transcription: 5, transcription_grammar: 8, transcription_opi: 10, grammar_correction: 3, opi_refinement: 5 },
};
beforeEach(() => {
  mockPackage = undefined;
  jest.clearAllMocks();
  jest.mocked(getLearningReviewPricing).mockResolvedValue(pricing);
  jest.mocked(hasAiConsent).mockResolvedValue(true);
  jest.mocked(questionBankRepository.getDataset).mockImplementation(async (id) =>
    withContentRelease(data.find((bank) => bank.id === id) as QuestionBankDataset, {
      bankId: id, version: 1, checksum: 'a'.repeat(64),
    }));
});

it('opens with AI off and commits the quoted paper without redrawing after a scoring-only change', async () => {
  const screen = await render(<MockExamScreen />);
  expect(getLearningReviewPricing).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('OPI'));
  await fireEvent(screen.getByLabelText('交卷后生成 AI 评分报告'), 'valueChange', true);
  await waitFor(() => expect(screen.getByText('预计最多 110 点 · 可用 450 点')).toBeTruthy());
  await fireEvent.press(screen.getByLabelText('OPI评分'));
  expect(screen.getByText('预计最多 60 点 · 可用 450 点')).toBeTruthy();
  const quoted = await jest.mocked(buildMockExamSession).mock.results[0].value;
  await fireEvent.press(screen.getByText('开始模拟'));
  await waitFor(() => expect(mockPackage?.id).toEqual(quoted.id));
  expect(buildMockExamSession).toHaveBeenCalledTimes(1);
  expect(mockPackage?.items).toHaveLength(17);
  expect(mockPackage?.mockReportQuote?.questions).toHaveLength(12);
});

it('keeps the current offer after an older request returns and allows an ordinary exam without points', async () => {
  let finish!: (value: typeof pricing) => void;
  jest.mocked(getLearningReviewPricing).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  jest.mocked(getLearningReviewPricing).mockResolvedValueOnce({ ...pricing, available: 1 });
  const screen = await render(<MockExamScreen />);
  await fireEvent(screen.getByLabelText('交卷后生成 AI 评分报告'), 'valueChange', true);
  await fireEvent.press(screen.getByLabelText('听力'));
  await waitFor(() => expect(screen.getByText('预计最多 60 点 · 可用 1 点')).toBeTruthy());
  await act(async () => finish(pricing));
  expect(screen.getByText('预计最多 60 点 · 可用 1 点')).toBeTruthy();
  await fireEvent.press(screen.getByText('开始模拟'));
  expect(mockPackage).toBeUndefined();
  await fireEvent.press(screen.getByLabelText('900 句评分'));
  await fireEvent.press(screen.getByText('开始模拟'));
  await waitFor(() => expect(mockPackage?.id).toBeTruthy());
  expect(mockPackage?.mockReportQuote).toBeUndefined();
});

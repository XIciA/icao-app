import { render } from '@testing-library/react-native';
import type { LearningReview, LearningReviewBlock } from '@icao/contracts/learning-ai';
import { FeedbackReviewContent, LearningReviewView } from '../components/LearningAnalysisView';
import { StudyHistoryPersonalContent } from '../components/StudyHistoryPersonalContent.native';

const display: LearningReview = {
  version: 1, status: 'completed', basis: 'audio', answerText: 'China Southern 5151',
  blocks: [
    { kind: 'quote', title: '原句', text: 'China Southern 5131', fallback: '原句为 China Southern 5131' },
    { kind: 'correction', title: '错词 1', before: '5151', after: '5131', text: '呼号第三位应为 3。', fallback: '5151 应为 5131' },
    { kind: 'list', title: '下次注意', items: ['逐位复诵', '再核对第三位'], fallback: '逐位复诵，再核对第三位' },
    { kind: 'note', text: '再听一遍呼号。', fallback: '再听一遍呼号。' },
  ],
};

it('keeps the spoken answer outside the review and presents ordered feedback shared by history and the study card', async () => {
  const screen = await render(<StudyHistoryPersonalContent definitions={[]} answer={display.answerText} feedback={{
    questionId: 'q', transcript: display.answerText, rawTranscript: 'China Southern five one five one',
    display, polishedText: 'A previous version of this answer.',
  }} />);
  expect(screen.getAllByText(display.answerText)).toHaveLength(1);
  expect(screen.getByLabelText('AI 辅助生成')).toBeTruthy();
  expect(screen.queryByText(/基于文字|本次转写|分析时的回答|题目依据|官方考试|仅供参考|previous version|five one/)).toBeNull();
  expect(screen.getAllByText(/^(原句|错词 1|下次注意)$/).map(node => node.props.children)).toEqual(['原句', '错词 1', '下次注意']);
  expect(screen.getByText('China Southern 5131')).toBeTruthy();
  expect(screen.getByText('5151 → 5131')).toBeTruthy();
  expect(screen.getByText('呼号第三位应为 3。')).toBeTruthy();
  expect(screen.getByText('• 再核对第三位')).toBeTruthy();
  expect(screen.getByText('再听一遍呼号。')).toBeTruthy();
});

it('separates the assessed answer from a newer edit in history', async () => {
  const screen = await render(<StudyHistoryPersonalContent definitions={[]} answer="New answer." feedback={{
    questionId: 'q', transcript: 'New answer.', display: { ...display, basis: 'text' },
  }} />);
  expect(screen.getByText('New answer.')).toBeTruthy();
  expect(screen.getByText('此前回答的 AI 反馈')).toBeTruthy();
  expect(screen.getByText(display.answerText)).toBeTruthy();
  expect(screen.getByText('基于文字')).toBeTruthy();
});

it('uses only fallback text for new block types or versions, without rendering internal fields', async () => {
  const block = { kind: 'future', fallback: '这里需要报告呼号。', text: 'Untrusted details', html: '<script />' } as unknown as LearningReviewBlock;
  const screen = await render(<LearningReviewView display={{ ...display, blocks: [block] }} />);
  expect(screen.queryByText(/Untrusted|script/)).toBeNull();
  expect(screen.getByText(block.fallback)).toBeTruthy();
  await screen.rerender(<LearningReviewView display={{ ...display, version: 2 } as unknown as LearningReview} />);
  expect(screen.queryByText('5151 → 5131')).toBeNull();
  expect(screen.getByText('5151 应为 5131')).toBeTruthy();
});

it('never marks unclear or malformed results as correct', async () => {
  const screen = await render(<LearningReviewView display={{ ...display, status: 'unclear', blocks: [display.blocks[1]] }} />);
  expect(screen.getByText('没听清这次回答，请重新录音。')).toBeTruthy();
  expect(screen.queryByText(/5151|未发现明显问题/)).toBeNull();
  await screen.rerender(<LearningReviewView display={{ ...display, blocks: [null] } as unknown as LearningReview} />);
  expect(screen.getByText('暂时无法显示点评。')).toBeTruthy();
  await screen.rerender(<LearningReviewView display={{ ...display, blocks: [] }} />);
  expect(screen.getByText('未发现明显问题。')).toBeTruthy();
});

it.each(['atc', 'story'] as const)('keeps each recorded %s finding without technical labels', async module => {
  const screen = await render(<FeedbackReviewContent answer="We turn right." result={{ analysis: {
    module,
    grammarErrors: [{ before: 'turn', after: 'turned', reasonZh: '描述过去的动作。' }],
    missingInformation: [{ sourceQuote: 'Report minimum fuel', reasonZh: '漏报最低燃油。' }],
    incorrectInformation: [{ sourceQuote: 'left', answerQuote: 'right', reasonZh: '转弯方向相反。' }],
    extraInformation: [{ answerQuote: 'Cleared', reasonZh: '题目没有这项许可。' }],
  } }} />);
  for (const label of ['语法错误', 'turn → turned', '信息缺失', '漏报最低燃油。', '信息错误', 'right → left', '信息多余', '题目没有这项许可。']) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  expect(screen.queryByText(/题目依据|未发现明显问题|证据|不代表/)).toBeNull();
});

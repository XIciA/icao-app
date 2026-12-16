import { render, fireEvent } from '@testing-library/react-native';
import { PracticeReportView } from '../practice/PracticeReportView';
import { PracticeSummary } from '../practice/PracticeSummary';
import type { PracticeReport, PracticeDimensions } from '@icao/contracts/voice-practice';
import { practiceDimensions } from '@icao/contracts/voice-practice';
jest.mock('@/features/learning-collaboration/MediaAttachment',()=>({MediaAttachment:()=>{ const { Text } = jest.requireActual('react-native'); return <Text>MEDIA_ATTACHMENT</Text>; }}));
const dimensions=Object.fromEntries(practiceDimensions.map(k=>[k,{description:`${k}证据`,suggestion:`${k}建议`,evidence:k==='pronunciation'?'insufficient':'observed'}])) as PracticeDimensions;
const now=new Date().toISOString();
const report:PracticeReport={id:'r',revision:1,level:'icao4',mode:'free',title:'练习',createdAt:now,updatedAt:now,endedAt:now,questions:[{id:'q',text:'Why fly?',category:'OPI',kind:'practice'}],attempts:[{id:'a',questionId:'q',mediaId:'m',transcript:'My original answer.',createdAt:now,analysis:{version:3,dimensions,content:'',language:'',organization:'',corrected:'',polished:'My improved answer.'}}],overall:{overview:'整轮共同表现',dimensions,attemptIds:['a']}};
it('keeps original answers inside collapsed records, shows all six comments directly, and separates the improved answer',async()=>{
 const screen=await render(<PracticeReportView report={report} analyzing={[]} onAnalyze={jest.fn()} onChoose={jest.fn()} onRemove={jest.fn()} onRetry={jest.fn()} />);
 expect(screen.queryByText('My original answer.')).toBeNull();
 await fireEvent.press(screen.getByText('Why fly?'));
 expect(screen.getByText('My original answer.')).toBeTruthy();expect(screen.getByText('我的回答')).toBeTruthy();expect(screen.getByText('本题点评')).toBeTruthy();
 for(const label of ['发音','结构','词汇','流利度','理解能力','应对能力','表达提升'])expect(screen.getByText(label)).toBeTruthy();
 expect(screen.queryByText('纠错后')).toBeNull();expect(screen.queryByText('查看本次建议')).toBeNull();expect(screen.getByText('暂无法判断')).toBeTruthy();
 expect(screen.queryByText(/证据不足|pronunciation证据/)).toBeNull();expect(screen.getByText('pronunciation建议')).toBeTruthy();
});
it('uses the actual aggregate without repeating individual answers at the top',async()=>{
 const screen=await render(<PracticeSummary report={report} analyzing={[]} summarizing={false} onSummarize={jest.fn()} />);
 expect(screen.getByText('整轮共同表现')).toBeTruthy();expect(screen.queryByText('My original answer.')).toBeNull();expect(screen.queryByText('表达回顾')).toBeNull();
});

it('offers an explicit update for an old report without silently replacing its content',async()=>{
 const update=jest.fn();
 const screen=await render(<PracticeSummary report={report} analyzing={[]} summarizing={false} onSummarize={update} />);
 expect(screen.getByText('整轮共同表现')).toBeTruthy();expect(update).not.toHaveBeenCalled();
 await fireEvent.press(screen.getByText('更新本轮总评'));expect(update).toHaveBeenCalledTimes(1);
});

it('hides all mutation controls in readOnly mode while preserving transcript, dimensions, and expand/collapse', async () => {
  const legacyReport: PracticeReport = {
    id: 'r-ro',
    revision: 1,
    level: 'icao4',
    mode: 'free',
    title: '练习',
    createdAt: now,
    updatedAt: now,
    questions: [
      { id: 'q1', text: 'Question with v3?', category: 'OPI', kind: 'practice' },
      { id: 'q2', text: 'Question unanalyzed?', category: 'OPI', kind: 'practice' },
      { id: 'q3', text: 'Question unanswered?', category: 'OPI', kind: 'practice' },
    ],
    attempts: [
      {
        id: 'a1',
        questionId: 'q1',
        mediaId: 'm1',
        transcript: 'V3 transcript.',
        createdAt: now,
        analysis: { version: 3, content: 'c', language: 'l', organization: 'o', corrected: '', polished: 'Polished 1' },
      },
      {
        id: 'a2',
        questionId: 'q2',
        mediaId: 'm2',
        transcript: 'Unanalyzed transcript.',
        createdAt: now,
      },
    ],
  };
  const summaryScreen = await render(<PracticeSummary report={legacyReport} analyzing={[]} summarizing={false} readOnly />);
  expect(summaryScreen.getByText('暂无总评')).toBeTruthy();
  expect(summaryScreen.queryByText('生成本轮总评')).toBeNull();
  expect(summaryScreen.queryByText('更新本轮总评')).toBeNull();

  const summaryWithOverall = await render(<PracticeSummary report={report} analyzing={[]} summarizing={false} readOnly />);
  expect(summaryWithOverall.getByText('整轮共同表现')).toBeTruthy();
  expect(summaryWithOverall.queryByText('更新本轮总评')).toBeNull();

  const reportScreen = await render(<PracticeReportView report={legacyReport} analyzing={[]} readOnly />);
  expect(reportScreen.queryByLabelText('移除题目 Question with v3?')).toBeNull();
  await fireEvent.press(reportScreen.getByText('Question with v3?'));
  expect(reportScreen.getByText('V3 transcript.')).toBeTruthy();
  expect(reportScreen.getByText('MEDIA_ATTACHMENT')).toBeTruthy();
  expect(reportScreen.queryByText('生成六项点评')).toBeNull();
  expect(reportScreen.queryByText('更新本题点评')).toBeNull();
  expect(reportScreen.queryByText('练习这道题')).toBeNull();
  expect(reportScreen.queryByText('再答一次')).toBeNull();

  await fireEvent.press(reportScreen.getByText('Question unanalyzed?'));
  expect(reportScreen.getByText('Unanalyzed transcript.')).toBeTruthy();
  expect(reportScreen.queryByText('生成本次点评')).toBeNull();

  await fireEvent.press(reportScreen.getByText('Question unanswered?'));
  expect(reportScreen.getByText('尚未回答')).toBeTruthy();
  expect(reportScreen.queryByText('录音作答')).toBeNull();
});

it('disables audio playback in readOnly mode when a live call is active', async () => {
  const screen = await render(<PracticeReportView report={report} analyzing={[]} readOnly disableAudioPlayback />);
  await fireEvent.press(screen.getByText('Why fly?'));
  expect(screen.queryByText('MEDIA_ATTACHMENT')).toBeNull();
  expect(screen.getByText('通话进行中，结束通话后可回放历史录音。')).toBeTruthy();
});

it('switches directly from the live queue, keeps details separate and never exposes a future exam prompt', async () => {
  const choose = jest.fn();
  const remove = jest.fn();
  const live: PracticeReport = { ...report, endedAt: undefined, currentId: 'q2', questions: [
    ...report.questions,
    { id: 'old', kind: 'practice', text: 'Removed prompt', category: 'Hidden', removed: true },
    { id: 'q2', kind: 'practice', text: 'Current prompt', category: 'Weather' },
    { id: 'q3', kind: 'practice', text: 'Future prompt', category: 'Weather' },
  ] };
  const queue = (value: PracticeReport) => <PracticeReportView queue report={value} analyzing={[]} onChoose={choose} onRemove={remove} />;
  const screen = await render(queue(live));
  expect(screen.queryByText(/Removed prompt/)).toBeNull();
  for (const state of ['已完成', '进行中', '待开始']) expect(screen.getByText(state)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('第 3 题详情'));
  expect(screen.getByText('尚未回答')).toBeTruthy();
  expect(choose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('3. Future prompt'));
  expect(choose).toHaveBeenCalledWith('q3');
  await screen.rerender(queue({ ...live, mode: 'exam' }));
  expect(screen.queryByText(/Future prompt/)).toBeNull();
  expect(screen.queryByText('移出题单')).toBeNull();
  expect(screen.queryByLabelText(/切换到第/)).toBeNull();
  expect(screen.getByText('3. 待作答')).toBeTruthy();
  expect(remove).not.toHaveBeenCalled();
});

it('keeps discussion in the complete record only and out of the pending count', async () => {
  const mixed: PracticeReport = { ...report, questions: [
    ...report.questions,
    { id: 'topic', kind: 'practice', text: 'What is wind shear?', category: 'Weather' },
    { id: 'discussion', kind: 'discussion', text: 'Can you explain?', category: 'Weather' },
  ] };
  const screen = await render(<PracticeReportView report={mixed} analyzing={[]} readOnly />);
  expect(screen.getByText('全部题目 (3)')).toBeTruthy();
  expect(screen.getByText('Can you explain?')).toBeTruthy();
  expect(screen.getAllByText('待练')).toHaveLength(1);
  await fireEvent.press(screen.getByText('待练题目 (1)'));
  expect(screen.getByText('What is wind shear?')).toBeTruthy();
  expect(screen.queryByText('Can you explain?')).toBeNull();
  expect(screen.queryByText('Why fly?')).toBeNull();
});

it('identifies text-based reviews and avoids empty improvement sections', async () => {
  const original = report.attempts[0];
  const current: PracticeReport = {
    ...report, overall: { ...report.overall!, version: 4 },
    attempts: [{ ...original, analysis: { ...original.analysis!, version: 4, polished: '' } }],
  };
  const screen = await render(<PracticeReportView report={current} analyzing={[]} />);
  await fireEvent.press(screen.getByText('Why fly?'));
  expect(screen.getByText('基于文字')).toBeTruthy();
  expect(screen.queryByText('表达提升')).toBeNull();
  expect(screen.queryByText('更新本题点评')).toBeNull();
  await screen.rerender(<PracticeSummary report={current} analyzing={[]} summarizing={false} />);
  expect(screen.getByText('基于文字')).toBeTruthy();
  expect(screen.queryByText('更新本轮总评')).toBeNull();
});

it('does not turn days between visits into practice minutes, or mislabel audio coaching as text', async () => {
  const old = { ...report, createdAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-06T00:00:00Z' };
  const summary = await render(<PracticeSummary report={old} analyzing={[]} summarizing={false} readOnly />);
  expect(summary.queryByText(/7200 分/)).toBeNull();
  expect(summary.queryByText('通话时长')).toBeNull();
  await summary.rerender(<PracticeSummary report={{ ...old, duration: { kind: 'answers', millis: 12500 } }} analyzing={[]} summarizing={false} readOnly />);
  expect(summary.getByText('作答时长')).toBeTruthy();
  expect(summary.getByText('0 分 13 秒')).toBeTruthy();
  await summary.rerender(<PracticeSummary report={{ ...old, duration: { kind: 'call', millis: 91000 },
    overall: { ...old.overall!, version: 5, basis: 'audio' } }} analyzing={[]} summarizing={false} readOnly />);
  expect(summary.getByText('通话时长')).toBeTruthy();
  expect(summary.getByText('1 分 31 秒')).toBeTruthy();
  expect(summary.queryByText('基于文字')).toBeNull();
});

import { render, fireEvent } from '@testing-library/react-native';
import { PracticeReportView } from '../practice/PracticeReportView';
import { PracticeSummary } from '../practice/PracticeSummary';
import type { PracticeReport, PracticeDimensions } from '@icao/contracts/voice-practice';
import { practiceDimensions } from '@icao/contracts/voice-practice';
jest.mock('@/features/learning-collaboration/MediaAttachment',()=>({MediaAttachment:()=>null}));
const dimensions=Object.fromEntries(practiceDimensions.map(k=>[k,{description:`${k}证据`,suggestion:`${k}建议`,evidence:k==='pronunciation'?'insufficient':'observed'}])) as PracticeDimensions;
const now=new Date().toISOString();
const report:PracticeReport={id:'r',revision:1,level:'icao4',mode:'free',title:'练习',createdAt:now,updatedAt:now,endedAt:now,questions:[{id:'q',text:'Why fly?',category:'OPI',kind:'practice'}],attempts:[{id:'a',questionId:'q',mediaId:'m',transcript:'My original answer.',createdAt:now,analysis:{version:3,dimensions,content:'',language:'',organization:'',corrected:'',polished:'My improved answer.'}}],overall:{overview:'整轮共同表现',dimensions,attemptIds:['a']}};
it('keeps original answers inside collapsed records, shows all six comments directly, and separates the improved answer',async()=>{
 const screen=await render(<PracticeReportView report={report} analyzing={[]} onAnalyze={jest.fn()} onChoose={jest.fn()} onRemove={jest.fn()} onRetry={jest.fn()} />);
 expect(screen.queryByText('My original answer.')).toBeNull();
 await fireEvent.press(screen.getByText('Why fly?'));
 expect(screen.getByText('My original answer.')).toBeTruthy();expect(screen.getByText('我的回答')).toBeTruthy();expect(screen.getByText('本题点评')).toBeTruthy();
 for(const label of ['发音','结构','词汇','流利度','理解能力','应对能力','表达提升'])expect(screen.getByText(label)).toBeTruthy();
 expect(screen.queryByText('纠错后')).toBeNull();expect(screen.queryByText('查看本次建议')).toBeNull();expect(screen.getByText('证据不足')).toBeTruthy();
});
it('uses the actual aggregate without repeating individual answers at the top',async()=>{
 const screen=await render(<PracticeSummary report={report} analyzing={[]} summarizing={false} onSummarize={jest.fn()} />);
 expect(screen.getByText('整轮共同表现')).toBeTruthy();expect(screen.queryByText('My original answer.')).toBeNull();expect(screen.queryByText('表达回顾')).toBeNull();
});

it('offers an explicit update for an old report without silently replacing its content',async()=>{
 const update=jest.fn();
 const screen=await render(<PracticeSummary report={report} analyzing={[]} summarizing={false} onSummarize={update} />);
 expect(screen.getByText('整轮共同表现')).toBeTruthy();expect(update).not.toHaveBeenCalled();
 await fireEvent.press(screen.getByText('更新为文字初评'));expect(update).toHaveBeenCalledTimes(1);
});

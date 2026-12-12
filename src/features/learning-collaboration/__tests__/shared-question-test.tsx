import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { HighlightedBlocks, SharedQuestionView } from '../SharedQuestionView';
import { contentFingerprint } from '@/features/question-bank/annotations/text';
jest.mock('../MediaAttachment',()=>({MediaAttachment:()=>null}));
jest.mock('@/features/question-bank/components/StudyAudioPlayer',()=>({StudyAudioPlayer:()=>null}));
jest.mock('../client',()=>({collaborationRequest:jest.fn()}));
jest.mock('@/features/question-bank/platform/remote-resource-service.native',()=>({resolveSignedQuestionBankAsset:jest.fn(),clientVisibleSignedResourceUrl:(v:string)=>v}));
test('community includes every highlightable region in compact choice/transcript/reference order even without highlights',async()=>{
 const screen=await render(<HighlightedBlocks question={{choices:['First option','Second option','Third option','Fourth option'],audioText:'Complete audio transcript',referenceText:'Reference answer'}} highlights={[]} aggregate />);
 for(const value of ['A','B','C','D','First option','Second option','Third option','Fourth option','音频原文','Complete audio transcript','参考答案','Reference answer']) expect(screen.getByText(value)).toBeTruthy();
 const labels=screen.getAllByText(/^(A|B|C|D|音频原文|参考答案)$/).map(node=>node.props.children);expect(labels).toEqual(['A','B','C','D','音频原文','参考答案']);
});
test('only matching text version is interactive; tapping displays each color count without assigning a shared label meaning',async()=>{
 const text='Cabin altitude';const screen=await render(<HighlightedBlocks question={{audioText:text}} highlights={[
 {blockId:'question',wordIndex:0,quote:'Cabin',contentFingerprint:contentFingerprint(text),color:'green',count:4},
 {blockId:'question',wordIndex:0,quote:'Cabin',contentFingerprint:contentFingerprint(text),color:'blue',count:2},
 {blockId:'question',wordIndex:1,quote:'altitude',contentFingerprint:'old-version',color:'red',count:90},
 ]} aggregate />);
 await fireEvent.press(screen.getByText('Cabin'));expect(screen.getByText('绿色')).toBeTruthy();expect(screen.getByText('4 人')).toBeTruthy();expect(screen.getByText('蓝色')).toBeTruthy();expect(screen.getByText('2 人')).toBeTruthy();expect(screen.queryByText('90 人')).toBeNull();
 await fireEvent.press(screen.getByLabelText('关闭统计'));expect(screen.queryByText('4 人')).toBeNull();
});

test('teacher snapshot retains reference translation and correct choice even before the student answers', async () => {
 const screen = await render(<SharedQuestionView question={{ bankId:'listening',categoryId:'category',topicId:'topic',cardId:'card',title:'Shared listening question',audioText:'Full transcript',referenceText:'Correct explanation',referenceTextZh:'完整参考译文',choices:['First','Second'],correctChoiceIndex:1,tags:[],highlights:[],note:'Student note',recordingIds:[],updatedAt:'2026-12-01T01:00:00Z' }}/>);
 expect(screen.getByText('完整参考译文')).toBeTruthy();
 expect(screen.getByText('尚未作答 · 正确答案 B')).toBeTruthy();
 expect(screen.getByText('Student note')).toBeTruthy();
});

test('connected community words retain separate statistics and clean accessible names',async()=>{
 const text='Maintaining FL310.';
 const screen=await render(<HighlightedBlocks question={{audioText:text}} highlights={[
  {blockId:'question',wordIndex:0,quote:'Maintaining',contentFingerprint:contentFingerprint(text),color:'green',count:3},
  {blockId:'question',wordIndex:1,quote:'FL310.',contentFingerprint:contentFingerprint(text),color:'green',count:2},
 ]} aggregate />);
 await fireEvent.press(screen.getByLabelText('Maintaining，查看高亮人数'));
 expect(screen.getByText('3 人')).toBeTruthy();
 await fireEvent.press(screen.getByLabelText('关闭统计'));
 await fireEvent.press(screen.getByLabelText('FL310.，查看高亮人数'));
 expect(screen.getByText('2 人')).toBeTruthy();
 expect(screen.queryByText('3 人')).toBeNull();
});

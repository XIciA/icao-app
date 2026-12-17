import { render, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { VocabularyWordListView } from '../components/VocabularyLibraryViews';
import { createEmptyVocabularyState } from '../persistence';
import { releaseFixture } from '../test-support/live-fixture';

jest.mock('../speech',()=>({speakVocabularyWithFeedback:jest.fn(async()=>true)}));
const book=releaseFixture().dataset.books[0];
const state={...createEmptyVocabularyState(),words:{
  [book.words[0].id]:{status:'vague' as const,favorite:true,updatedAt:'2026-11-29T00:00:00.000Z'},
  [book.words[1].id]:{status:'forgot' as const,favorite:true,updatedAt:'2026-11-29T00:00:00.000Z'},
  [book.words[2].id]:{status:'known' as const,favorite:false,updatedAt:'2026-11-29T00:00:00.000Z'},
}};
it('lets students combine labels, retain favorite-only when clearing familiarity, and start exactly that scope',async()=>{
 const onStart=jest.fn();const screen=await render(<SafeAreaProvider initialMetrics={{frame:{height:812,width:390,x:0,y:0},insets:{top:47,bottom:34,left:0,right:0}}}><VocabularyWordListView book={book} state={state} onBack={jest.fn()} onStart={onStart} onToggleFavorite={jest.fn()}/></SafeAreaProvider>);
 await fireEvent.press(screen.getByLabelText('筛选模糊'));await fireEvent.press(screen.getByLabelText('筛选忘记'));await fireEvent.press(screen.getByLabelText('筛选收藏'));
 expect(screen.getByRole('checkbox', { name: '筛选模糊', checked: true })).toBeTruthy();expect(screen.getByLabelText('筛选忘记').props.accessibilityState.checked).toBe(true);
 await fireEvent.press(screen.getByText('学习当前 2 词'));expect(onStart.mock.calls[0][0].map((word:{id:string})=>word.id)).toEqual(book.words.slice(0,2).map(word=>word.id));
 await fireEvent.press(screen.getByLabelText('筛选全部'));expect(screen.getByLabelText('筛选收藏').props.accessibilityState.checked).toBe(true);expect(screen.getByText('学习当前 2 词')).toBeTruthy();
 await fireEvent.press(screen.getByLabelText(`展开${book.words[0].word}`));expect(screen.getByText(book.words[0].learningContent!.examples[0].text)).toBeTruthy();
});

it('shows and plays the sourced original sentence, without exposing the legacy supplemental sentence',async()=>{
 const {VocabularyLearningDetails}=jest.requireActual('../components/VocabularyLearningDetails') as typeof import('../components/VocabularyLearningDetails');
 const word=book.words.find(item=>item.learningContent?.examples.length===2)!;
 expect(word).toBeDefined();
 const screen=await render(<VocabularyLearningDetails word={word}/>);
 expect(screen.queryByText(word.example)).toBeNull();
 expect(screen.queryByText('补充例句')).toBeNull();
 expect(screen.getByText('原文例句')).toBeTruthy();
 await fireEvent.press(screen.getByLabelText('播放原文例句'));
 expect(jest.requireMock('../speech').speakVocabularyWithFeedback).toHaveBeenLastCalledWith(word.learningContent!.examples[0].text);
 expect(screen.getByText(word.learningContent!.examples[0].text)).toBeTruthy();
});

it('does not invent a fallback when a cached word has no sourced original example',async()=>{
 const {VocabularyLearningDetails}=jest.requireActual('../components/VocabularyLearningDetails') as typeof import('../components/VocabularyLearningDetails');
 const word={...book.words[0],learningContent:undefined};
 const screen=await render(<VocabularyLearningDetails word={word}/>);
 expect(screen.queryByText(word.example)).toBeNull();
 expect(screen.queryByLabelText('播放原文例句')).toBeNull();
});

it('shows example counts and only the supplied word family attribution and part of speech', async () => {
 const {VocabularyLearningDetails} = jest.requireActual('../components/VocabularyLearningDetails') as typeof import('../components/VocabularyLearningDetails');
 const base = book.words.find(item=>item.learningContent?.examples.length===2)!;
 const source = {kind:'dictionary' as const,label:'审校来源'};
 const word = {...base,learningContent:{...base.learningContent!,derivatives:[
   {wordId:'family',word:'acceleration',meaning:'加速度',partOfSpeech:'n.',source},
 ]}};
 const screen = await render(<VocabularyLearningDetails word={word}/>);
 expect(screen.getByText('审校来源')).toBeTruthy();
 expect(screen.getByText(/acceleration n\./)).toBeTruthy();
 expect(screen.getByText('1 条')).toBeTruthy(); // the other entry is not a sourced original
 expect(screen.queryByText(/Princeton WordNet/)).toBeNull();
});

it.each([
  ['accelerate', 'Accelerating, accelerated, then accelerate. No acceleration.', ['Accelerating', 'accelerated', 'accelerate']],
  ['advise', 'Keep us advised. Advice is welcome.', ['advised']],
  ['incursion', 'Incursions can occur. Incursive is another word.', ['Incursions']],
  ['air traffic controller', 'Air traffic controllers use radios.', ['Air traffic controllers']],
  ['first officer / co-pilot / copilot', 'The co-pilot and first officer.', ['co-pilot', 'first officer']],
  ['defer', 'The inspection was deferred.', ['deferred']],
  ['criterion', 'Review the criteria.', ['criteria']],
  ['lose', 'We lost contact. Losing signal.', ['lost', 'Losing']],
  ['CAT', 'A cat is not CAT or CAT2.', ['CAT']],
  ['V1', 'V10 and V1 are different.', ['V1']],
  ['precision', 'A non-precision approach.', []],
  ['ice', 'Icing and de-ice are different.', []],
  ['fix', 'The leak was fixed.', []],
  ['inadvertent', 'The door opened inadvertently.', []],
] as [string, string, string[]][])('highlights only complete, supported forms of %s without changing the audio text', async (term, text, highlighted) => {
  const { VocabularyLearningDetails } = jest.requireActual('../components/VocabularyLearningDetails') as typeof import('../components/VocabularyLearningDetails');
  const base = book.words.find(item => item.learningContent?.examples.length === 2)!;
  const example = { ...base.learningContent!.examples[0], text };
  const word = { ...base, word: term, learningContent: { ...base.learningContent!, examples: [example] } };
  const screen = await render(<VocabularyLearningDetails word={word} examplesOnly />);
  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryAllByTestId('vocabulary-example-highlight').map(node => node.props.children)).toEqual(highlighted);
  await fireEvent.press(screen.getByLabelText('播放原文例句'));
  expect(jest.requireMock('../speech').speakVocabularyWithFeedback).toHaveBeenLastCalledWith(text);
});

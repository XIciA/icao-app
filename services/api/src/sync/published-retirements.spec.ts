import { expect, it, describe } from 'vitest';
import { mergeOfflineAnnotations } from '@icao/contracts/annotation-management';
import { identity, pruneAnnotations, pruneRecord, prunePayload, PublishedRetirements } from './published-retirements';

const bankId='radiotelephony', cardId='radiotelephony-fzy-152304';
const ids=new Set([identity(bankId,cardId)]);
const updatedAt='2026-12-28T00:00:00.000Z';
const gone={bankId,cardId,updatedAt,tagIds:['good'],highlights:['a'],note:'remove'};
const keep={...gone,cardId:'radiotelephony-fzy-152595',note:'keep'};
const other={...gone,bankId:'listening'};
const doc={tagDefinitions:[{id:'good'}],offlineMerge:true,entries:{gone,keep,other},recoveredNotes:[{...gone,id:'gone'},{...keep,id:'keep'}]};
const item=(id:string)=>({id,dataset:{id:bankId},card:{id,correctChoiceIndex:1},sectionId:'a'});
const states = {[cardId]:{selectedChoiceIndex:0},[keep.cardId]:{visited:true,completed:true,selectedChoiceIndex:1}};
const answers = {[cardId]:'old',[keep.cardId]:'good'};
describe('published card retirements',()=>{
  it('removes only exact bank / card matches and ignores replays, even after an older offline edit',()=>{
    const cleaned=pruneAnnotations(doc,ids);
    expect(cleaned).toMatchObject({tagDefinitions:doc.tagDefinitions,deletedEntries:{gone:{at:updatedAt,base:updatedAt}}});
    expect(cleaned.entries).toEqual({keep,other});
    expect(cleaned.recoveredNotes).toEqual([{...keep,id:'keep'}]);
    expect(pruneAnnotations(cleaned,ids)).toBe(cleaned);
    const incoming={...doc,entries:{...doc.entries,gone:{...gone,updatedAt:'2026-12-29T00:00:00.000Z'}}};
    const merged=pruneAnnotations(mergeOfflineAnnotations(cleaned,incoming),ids);
    expect(merged.entries).toEqual(cleaned.entries);
    expect(merged.recoveredNotes).toEqual(cleaned.recoveredNotes);
    expect(prunePayload('document',{documentKey:'annotations',document:doc},ids).document).toEqual(cleaned);
    const unrelated={documentKey:'vocabulary',document:doc};
    expect(prunePayload('document',unrelated,ids)).toBe(unrelated);
  });
  it.each(['studyReview','vercelStudyReview','vercelListeningReview'])('keeps the rest of a mixed %s',key=>{
    const review={items:[item(cardId),item(keep.cardId)],states,answers};
    const record={recordType:'mock_exam',mockExam:{sectionCounts:[{id:'a',total:2}]},[key]:review,studyFeedback:answers,
      sessionRecap:{annotatedCardIds:[cardId,keep.cardId],words:['test']}};
    const result=pruneRecord(record,ids);
    expect(result).toMatchObject({totalCount:1,completedCount:1,correctCount:1,answeredCount:1,
      sessionRecap:{annotatedCardIds:[keep.cardId],words:['test']},mockExam:{sectionCounts:[{id:'a',total:1}]}});
    expect(result[key]).toEqual({items:[item(keep.cardId)],states:{[keep.cardId]:states[keep.cardId]},answers:{[keep.cardId]:'good'}});
    expect(result.studyFeedback).toEqual({[keep.cardId]:'good'});
    expect(pruneRecord(result,ids)).toBe(result);
    expect(review.items).toHaveLength(2);
  });
  it('tombstones only fully retired sessions or matching individual results',()=>{
    const payload={record:{recordType:'session',sessionId:'s',studyReview:{items:[item(cardId)]}}};
    expect(prunePayload('learning_record',payload,ids)).toEqual({record:{recordType:'session',deleted:true,sessionId:'s'},deleted:true});
    expect(pruneRecord({recordType:'ai_result',sessionId:'a',...gone},ids)).toEqual({recordType:'ai_result',sessionId:'a',deleted:true});
    expect(pruneRecord(keep,ids)).toBe(keep);
    expect(prunePayload('card_state',gone,ids).state).toEqual({visited:false,completed:false,note:'',updatedAt});
    expect(prunePayload('card_state',other,ids)).toBe(other);
  });
  it('reads the release identity each time and invalidates the old set on publication',async()=>{
    const rows=[[{id:'1'}],[{bank:bankId,card:cardId}],[{id:'1'}],[{id:'2'}],[]];
    const reader=new PublishedRetirements();
    const tx={execute:async()=>rows.shift()} as never;
    expect((await reader.read(tx)).ids).toEqual(ids);
    expect((await reader.read(tx)).ids).toEqual(ids);
    expect((await reader.read(tx)).ids.size).toBe(0);
  });
});

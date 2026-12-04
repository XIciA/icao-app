import { describe, it, expect, vi } from 'vitest';
import { readPracticePcm, reviewPracticeAudio } from '../../src/ai/practice-audio-review';
import { practiceReportSchema, practiceReviewSchema } from '../../src/voice-study/practice.schemas';
import { AiService } from '../../src/ai/ai.service';
import type { AiOperationGrant } from '../../src/ai/ai.service';
import { practiceDimensions } from '@icao/contracts/voice-practice';
function wav(seconds=3, amplitude=1200) {
  const b=Buffer.alloc(44+32000*seconds);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
  for(let i=44;i<b.length;i+=2)b.writeInt16LE(amplitude,i);return b;
}
const feedback={description:'文字描述',suggestion:'建议',evidence:'observed' as const};
const dimensions=Object.fromEntries(practiceDimensions.map(k=>[k,{...feedback}]));
describe('original audio evidence boundary',()=>{
 it('reads full PCM samples, rejects broken data and overlong recordings instead of truncating',()=>{
  expect(readPracticePcm(wav())?.length).toBe(96000);
  expect(readPracticePcm(wav().subarray(0,100))).toBeUndefined();
  expect(readPracticePcm(wav(61))).toBeUndefined();
 });
 it('reports insufficient original sound for silence, short answers and unreadable audio',async()=>{
  for(const bytes of [wav(3,0),wav(1),Buffer.from('not audio')]){
   const r=await reviewPracticeAudio({bytes,mimeType:'audio/wav'},'Question?');
   expect(r.evidence.status).toBe('unavailable');expect(r.pronunciation.evidence).toBe('insufficient');expect(r.fluency.evidence).toBe('insufficient');
  }
 });
 it('never lets the text reviewer fabricate pronunciation or fluency when audio is unavailable',async()=>{
  const provider={textModel:()=> 'model',generateValidated:vi.fn(async()=>({data:{dimensions:structuredClone(dimensions),polished:'',improvementNote:'请回答问题'},meta:{}}))};
  const ai=new AiService({} as never,provider as never,{} as never);
  (ai as unknown as {run:(v:{action:()=>unknown})=>unknown}).run=async v=>(await v.action() as {data:unknown}).data;
  const r=await ai.practiceReview('u','r',{question:'Why?',answer:'Hello'},{} as AiOperationGrant,'op',async()=>{throw Error('missing')});
  expect(r.version).toBe(3);expect(r.dimensions?.pronunciation.evidence).toBe('insufficient');expect(r.dimensions?.fluency.evidence).toBe('insufficient');
  expect(r.dimensions?.structure.description).toBe('文字描述');expect(r.polished).toBe('');
 });
 it('requires all six dimensions and rejects invented score fields',()=>{
  expect(practiceReviewSchema.safeParse({dimensions,polished:'',improvementNote:''}).success).toBe(true);
  expect(practiceReviewSchema.safeParse({dimensions:{...dimensions,pronunciation:{...feedback,score:5}},polished:'',improvementNote:''}).success).toBe(false);
 });
 it('continues accepting legacy reports without replacing original answers',()=>{
  const id='12345678-1234-4123-8123-123456789012',now=new Date().toISOString();
  expect(practiceReportSchema.safeParse({id,revision:1,level:'icao4',mode:'free',title:'old',questions:[{id:'q',text:'Why?',category:'OPI',kind:'practice'}],attempts:[{id,questionId:'q',mediaId:id,transcript:'Hello',createdAt:now,analysis:{content:'old',language:'old',organization:'old',corrected:'Hello',polished:'Hello'}}],createdAt:now,updatedAt:now}).success).toBe(true);
 });
});

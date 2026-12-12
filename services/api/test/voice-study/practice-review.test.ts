import { describe, it, expect, vi } from 'vitest';
import { limitTranscriptFeedback } from '../../src/ai/practice-transcript-feedback';
import type { PracticeDimensions } from '@icao/contracts/voice-practice';
import { practiceReportSchema, practiceReviewSchema } from '../../src/voice-study/practice.schemas';
import { AiService } from '../../src/ai/ai.service';
import type { AiOperationGrant } from '../../src/ai/ai.service';
import { practiceDimensions } from '@icao/contracts/voice-practice';
const feedback={description:'文字描述',suggestion:'建议',evidence:'observed' as const};
const dimensions=Object.fromEntries(practiceDimensions.map(k=>[k,{...feedback}]));
describe('transcript-only feedback boundary',()=>{
 it('labels pronunciation and fluency as limited text evidence, while preserving other dimensions',async()=>{
  const provider={textModel:()=> 'model',generateValidated:vi.fn(async()=>({data:{dimensions:structuredClone(dimensions),polished:'A complete answer.',improvementNote:'建议'},meta:{}}))};
  const ai=new AiService({} as never,provider as never,{} as never);
  (ai as unknown as {run:(v:{action:()=>unknown})=>unknown}).run=async v=>(await v.action() as {data:unknown}).data;
  const r=await ai.practiceReview('u','r',{question:'Why?',answer:'I enjoy flying.'},{} as AiOperationGrant,'op');
  expect(r.version).toBe(4);expect(r.audioEvidence).toBeUndefined();
  expect(r.dimensions?.pronunciation).toMatchObject({evidence:'limited',description:'从转写看，文字描述'});
  expect(r.dimensions?.fluency.evidence).toBe('limited');expect(r.dimensions?.structure.evidence).toBe('observed');
 });
 it('does not create a positive judgment when there is no transcript',()=>{
  const value=structuredClone(dimensions) as PracticeDimensions;
  limitTranscriptFeedback(value,'   ');
  expect(value.pronunciation.evidence).toBe('insufficient');expect(value.fluency.description).toContain('没有可分析的转写');
 });
 it('retains explicit insufficiency for non-substantive answers',()=>{
  const value=structuredClone(dimensions) as PracticeDimensions;
  value.pronunciation.evidence='insufficient';value.fluency.evidence='insufficient';
  limitTranscriptFeedback(value,'Hello.');expect(value.pronunciation.evidence).toBe('insufficient');expect(value.fluency.evidence).toBe('insufficient');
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

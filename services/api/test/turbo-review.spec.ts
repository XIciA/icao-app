import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTurbo, hasSustainedInterference, recordingWav, TURBO_MODEL } from '../src/ai/turbo-provider';
import { billableReview, learningRequest, parseTurboReview, turboMaterials, type LearningRequest } from '../src/ai/turbo-review';
import { estimateCostMicrounits } from '../src/ai/usage-cost';

const source = {bankId:'sentences900' as const, categoryId:'c', topicId:'t', version:1, checksum:'a'.repeat(64)};
const questionId = 'sentence900-main-160';
const input = {source,questionId};
const topic = {cards:[{id:questionId, audioText:'Request takeoff distance available (TODA) from intersection E3.'}]};
const materials = turboMaterials(input,topic);
const result = {status:'complete',answer:'Request takeoff distance available from intersection Echo five.',issues:[
  {kind:'replace',sourceQuote:'E3',answerQuote:'Echo five',reasonZh:'应为三。'},
]};
const hasFfmpeg = spawnSync('ffmpeg',['-version']).status === 0;

describe('scoring materials and student feedback', () => {
  it('rejects an invented question, injected reference or unrelated mock text', () => {
    expect(()=>turboMaterials({...input,questionId:'unknown'},topic)).toThrow('ai_insufficient_material');
    expect(learningRequest.safeParse({...input,reference:'anything'}).success).toBe(false);
    expect(learningRequest.safeParse({...input,transcript:'test',mock:{sessionId:'a',itemId:'b',recordingId:'c'}}).success).toBe(false);
  });

  it('keeps the printed original while avoiding double reading an expansion and preserves the actual digit', () => {
    expect(materials.question).toBe('Request takeoff distance available from intersection E3.');
    expect(materials.system).toContain('不得用题目填补');
    expect(turboMaterials({...input,questionId:'different'}, {cards:[{id:'different',audioText:'Read the abbreviation (TODA).'}]}).question).toContain('(TODA)');
    const grade = parseTurboReview(result,input,materials);
    expect(grade.transcript).toBe(result.answer);
    expect(grade.review.display?.blocks).toMatchObject([
      {kind:'quote',text:topic.cards[0]!.audioText},{kind:'note',text:'缺失 0 · 多余 0 · 错词 1 · 语序 0'},
      {kind:'correction',before:'Echo five',after:'E3'},
    ]);
  });

  it('handles missing content with an empty answer quote without accepting invented details', () => {
    const missing = {kind:'missing',sourceQuote:'E3',answerQuote:'',reasonZh:'缺少交叉口编号。'};
    const grade = (issue:unknown) => parseTurboReview({...result,issues:[issue]},input,materials);
    expect(grade(missing).review.display?.blocks.at(-1)?.fallback).toContain('E3');
    for (const issue of [{...missing,sourceQuote:''},{...missing,sourceQuote:'A1'},
      {...missing,kind:'replace'},{...missing,kind:'offTopic'}, {...missing,reasonZh:'仅供参考'}]) {
      expect(()=>grade(issue)).toThrow();
    }
    expect(()=>parseTurboReview({...result,status:'unclear'},input,materials)).toThrow('no_speech_detected');
    expect(()=>parseTurboReview({...result,answer:'[unclear]'},input,materials)).toThrow('no_speech_detected');
  });

  it('uses edited text verbatim, never silently restores the recording or accepts edited model text', () => {
    const edited = {...input,transcript:'FL310.'};
    const raw = {status:'complete',answer:edited.transcript,issues:[]};
    expect(parseTurboReview(raw,edited,materials).review.display).toMatchObject({basis:'text',answerText:'FL310.'});
    expect(()=>parseTurboReview({...raw,answer:'FL350.'},edited,materials)).toThrow('answer_changed');
    expect(billableReview('sentences900',false)).toEqual(billableReview('sentences900',true));
  });

  it('uses past ATC turns only for scenarios and never includes future tasks or an unrelated story', () => {
    const q = {cards:[{id:'before',audioText:'Call sign ABC.'},{id:questionId,audioText:'Report fuel.',referenceText:'Minimum fuel.'},
      {id:'after',audioText:'Next task.'}]};
    const prompt = (bankId:LearningRequest['source']['bankId'],practiceKind?:string) =>
      JSON.parse(turboMaterials({source:{...source,bankId},questionId},{...q,practiceKind}).prompt);
    expect(prompt('radiotelephony')).toEqual({question:'Report fuel.',reference:'Minimum fuel.',context:'Call sign ABC.'});
    expect(prompt('radiotelephony','scoring-points')).not.toHaveProperty('context');
    expect(prompt('storytelling')).toEqual({question:'Report fuel.'});
  });

  it('anchors independent omissions to the task or an earlier ATC callsign, never to an invented quote', () => {
    const atc = {source:{...source,bankId:'radiotelephony' as const},questionId};
    const cards = [{id:'earlier',audioText:'Call sign QFA953.'},{id:questionId,audioText:'Report minimum fuel.'}];
    const context = turboMaterials(atc,{cards});
    const issues = ['QFA953','minimum fuel'].map(sourceQuote => ({kind:'missingInformation',sourceQuote,reasonZh:'遗漏本轮信息。'}));
    const answer = {status:'complete',answer:'Flight level three one zero.',issues};
    expect(parseTurboReview(answer,atc,context).review.display?.blocks).toHaveLength(2);
    expect(()=>parseTurboReview(answer,atc,turboMaterials(atc,{cards,practiceKind:'scoring-points'}))).toThrow('invalid_issue');
    const invalid = {...answer,issues:[{kind:'missingInformation',reasonZh:'未说明呼号和油量。'}]};
    expect(()=>parseTurboReview(invalid,atc,context)).toThrow('invalid_issue');
  });

  it.each([
    ['opi','offTopic'],
    ['radiotelephony','incorrectInformation'],
    ['storytelling','incorrectInformation'],
  ] as const)('requires both quotations during %s generation and verifies their origin', (bankId,kind) => {
    const request = {source:{...source,bankId},questionId};
    const task = turboMaterials(request,topic);
    const shapes = task.schema!.properties.issues.items.anyOf;
    const shape = shapes.find(item => item.properties.kind.enum.includes(kind));
    expect(shape?.required).toEqual(['kind','sourceQuote','answerQuote','reasonZh']);
    expect(shape?.additionalProperties).toBe(false);
    expect(shapes.some(item => item.properties.kind.enum.includes('imageMismatch'))).toBe(false);
    expect(task.schema!.required.includes('polishedText')).toBe(bankId==='opi');
    const issue = {kind,reasonZh:'回答未对应题目。'};
    const grade = (fields: object) => parseTurboReview({
      status:'complete',answer:'Bad weather.',polishedText:'Bad weather.',issues:[{...issue,...fields}],
    },request,task);
    expect(() => grade({})).toThrow('invalid_issue');
    expect(() => grade({answerQuote:'Bad weather'})).toThrow('invalid_issue');
    expect(() => grade({answerQuote:'Bad weather',sourceQuote:'Invented'})).toThrow('invalid_issue');
    expect(() => grade({answerQuote:'Sunshine',sourceQuote:'E3'})).toThrow('invalid_issue');
    expect(grade({answerQuote:'Bad weather',sourceQuote:'E3'}).review.display?.status).toBe('completed');
  });

  it('limits picture checks to picture questions and keeps the dedicated audio readback format', () => {
    const image = {id:'figure',kind:'image',image:'/question-bank-assets/images/opi/a.png'};
    const task = turboMaterials({source:{...source,bankId:'opi'},questionId},{cards:[image,...topic.cards]});
    expect(task.schema!.properties.issues.items.anyOf.map(s => s.properties.kind.enum[0])).toContain('imageMismatch');
    expect(materials.schema).toBeUndefined();
    expect(turboMaterials({...input,transcript:'test'},topic).schema!.required).not.toContain('polishedText');
  });

  it('allows picture feedback only with a question-bank image, never a client URL', () => {
    const opi = {source:{...source,bankId:'opi' as const},questionId};
    const image = {id:'figure',kind:'image',image:'/question-bank-assets/images/opi/a.png'};
    const picture = turboMaterials(opi, {cards:[image,...topic.cards]});
    expect(picture.images).toEqual([image.image]);
    const score = {status:'complete',answer:'It is snowing.',polishedText:'It is snowing.',issues:[
      {kind:'imageMismatch',answerQuote:'snowing',reasonZh:'画面中没有下雪。'},
    ]};
    expect(parseTurboReview(score,opi,picture).review.display?.blocks[0]?.title).toBe('与画面不符');
    expect(()=>parseTurboReview(score,opi,turboMaterials(opi,topic))).toThrow('invalid_issue');
    expect(()=>turboMaterials(opi,{cards:[{...image,image:'https://example.com/x'},...topic.cards]})).toThrow('ai_insufficient_material');
  });
});

describe('bounded audio transport', () => {
  afterEach(()=>{ vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it.skipIf(!hasFfmpeg).each(['m4a','webm','mp3','wav'])('decodes complete %s including end-of-file indices', async ext => {
    const dir = mkdtempSync(join(tmpdir(),'icao-audio-test-'));
    try {
      const path = join(dir,'tone.'+ext);
      execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=470:duration=12',path]);
      const wav = await recordingWav({mimeType:'audio/'+ext,bytes:readFileSync(path)});
      expect(hasSustainedInterference(wav)).toBe(false);
      expect(wav.toString('ascii',0,4)).toBe('RIFF');
      expect(wav.readUInt32LE(24)).toBe(16000);
      expect(wav.readUInt32LE(40)).toBe(wav.length-44);
      expect((wav.length-44)/32000).toBeCloseTo(12,0);
    } finally {
      rmSync(dir,{recursive:true,force:true});
    }
  });

  it.skipIf(!hasFfmpeg)('rejects malformed or silent input before sending it to the provider', async () => {
    const send = vi.fn();
    vi.stubGlobal('fetch',send);
    vi.stubEnv('ARK_API_KEY','local-test');
    const silence = execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','1','-f','wav','pipe:1']);
    // Finish the WAV sizes that ffmpeg cannot seek back to fill when writing a pipe.
    const offset = silence.indexOf('data') + 4;
    silence.writeUInt32LE(silence.length-8,4);
    silence.writeUInt32LE(silence.length-offset-4,offset);
    const grade = (bytes:Buffer) => generateTurbo({system:'s',prompt:'q',audio:{bytes,mimeType:'audio/wav'},validate:v=>v});
    await expect(grade(silence)).rejects.toThrow('no_speech_detected');
    await expect(grade(Buffer.from('x'))).rejects.toThrow('invalid_audio');
    expect(send).not.toHaveBeenCalled();
  });

  it.skipIf(!hasFfmpeg)('blocks a sustained burst masking a readback, but does not reject a short transient', async () => {
    const send = vi.fn();
    vi.stubGlobal('fetch',send);
    vi.stubEnv('ARK_API_KEY','local-test');
    const pcm = execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','anoisesrc=d=0.4:a=0.32:c=white:s=42:r=16000','-f','s16le','pipe:1']);
    const wav = Buffer.concat([Buffer.from('524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000','hex'),
      Buffer.alloc(32000),pcm,Buffer.alloc(32000)]);
    wav.writeUInt32LE(wav.length-8,4);
    wav.writeUInt32LE(wav.length-44,40);
    expect(hasSustainedInterference(wav.subarray(0,32044+3200))).toBe(false);
    await expect(generateTurbo({system:'s',prompt:'q',audio:{bytes:wav,mimeType:'audio/wav'},
      rejectInterference:true,validate:v=>v})).rejects.toThrow('no_speech_detected');
    expect(send).not.toHaveBeenCalled();
  });

  it('requests strict review output in one call without changing the generic provider format', async () => {
    vi.stubEnv('ARK_API_KEY','local-test');
    const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({
      choices:[{finish_reason:'stop',message:{content:'{}'}}],
    })));
    vi.stubGlobal('fetch',send);
    const task = turboMaterials({source:{...source,bankId:'storytelling'},questionId},topic);
    const request = {system:task.system,prompt:task.prompt,validate:(v:unknown)=>v};
    await generateTurbo({...request,reviewSchema:task.schema});
    expect(send).toHaveBeenCalledTimes(1);
    const format = (index:number) => JSON.parse(String(send.mock.calls[index]![1].body)).response_format;
    expect(format(0)).toEqual({type:'json_schema',json_schema:{name:'learning_review',strict:true,schema:task.schema}});
    await generateTurbo(request);
    expect(format(1)).toEqual({type:'json_object'});
  });

  it('accepts only a complete structured response and rejects a truncated result with no automatic second bill', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'{}'}}]})));
    vi.stubGlobal('fetch',send);
    vi.stubEnv('ARK_API_KEY','local-test');
    await expect(generateTurbo({system:'s',prompt:'q',validate:v=>v})).rejects.toThrow('ai_invalid_response');
    expect(send).toHaveBeenCalledTimes(1);
    expect(estimateCostMicrounits({model:TURBO_MODEL,status:'success',inputTokens:100,outputTokens:5,audioTokens:10})).toBe(795);
    expect(estimateCostMicrounits({model:TURBO_MODEL,status:'success',inputTokens:100,outputTokens:5})).toBeNull();
  });
});

import { PersistentCommerceBenefitsService } from '../src/commerce/persistent-commerce-benefits.service';
import {TeachingRecordsService} from '../src/learning-collaboration/teaching-records.service';
import {AdminAuditService} from '../src/admin/admin-audit.service';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { DatabaseService } from '../src/database/database.service';
import type { ApiConfig } from '../src/config';
import * as schema from '../src/database/schema';
import { ResourceService } from '../src/resource/resource.service';
import { AccountDeletionService } from '../src/account/account-deletion.service';
import { CollaborationService } from '../src/learning-collaboration/collaboration.service';
import { CollaborationMediaService } from '../src/learning-collaboration/media.service';
import { ANNOTATION_PALETTE } from '@icao/contracts/annotation-management';
const storageCalls=vi.hoisted(()=>({remove:vi.fn(async()=>({error:null}))}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({storage:{getBucket:async()=>({data:{public:false}}),from:()=>({upload:async()=>({error:null}),remove:storageCalls.remove,createSignedUrl:async(key:string,ttl:number)=>({data:{signedUrl:`https://test.invalid/${key}?ttl=${ttl}`}})})}})}));
const root = mkdtempSync(join(tmpdir(), 'icao-collaboration-test-'));
const data = join(root, 'data');
let started = false;

let client: ReturnType<typeof postgres>;
let database: ReturnType<typeof drizzle<typeof schema>>;
beforeAll(async () => {
  const port = await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') return reject(new Error('test_port_unavailable'));
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
  execFileSync('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale'], { stdio: 'ignore' });
  execFileSync('pg_ctl', ['-D', data, '-o', `-F -h 127.0.0.1 -k ${root} -p ${port}`, '-w', 'start'], { stdio: 'ignore' });
  started = true;

  client = postgres({ host: '127.0.0.1', port, username: 'postgres', database: 'postgres', max: 3, onnotice: () => undefined });
  await client.unsafe(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_admin;
    GRANT USAGE, CREATE ON SCHEMA public TO supabase_admin;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL);
    CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text NOT NULL,
      public boolean NOT NULL,file_size_limit bigint,allowed_mime_types text[]);
  `);
  const directory = join(process.cwd(), 'drizzle');
  for (const file of readdirSync(directory).filter((name) => /^00\d\d_.*\.sql$/u.test(name)).sort()) {
    await client.unsafe(readFileSync(join(directory, file), 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  database = drizzle(client, { schema });
}, 30_000);

afterAll(async () => {
  if (client) await client.end();
  if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  rmSync(root, { recursive: true, force: true });
});

const config={teachingAutoApprove:true,supabaseUrl:'https://test.invalid',supabasePublicUrl:'https://test.invalid',supabaseSecretKey:'test-only',accountIdentityHashSecret:'test-secret-32-characters-not-production'} as ApiConfig;
const records=()=>new TeachingRecordsService({db:database} as unknown as DatabaseService,new AdminAuditService({db:database} as unknown as DatabaseService));
const service=()=>new CollaborationService(records(),{db:database} as unknown as DatabaseService,config);
async function account(){return (await database.insert(schema.accounts).values({}).returning())[0]!.id;}
async function pair(){const s=service(),student=await account(),teacher=await account();await s.apply(student,{role:'student',name:'Student',phone:'12345678900'});await s.apply(teacher,{role:'teacher',name:'Teacher',phone:'12345678901'});await database.update(schema.teachingProfiles).set({status:'approved'}).where(sql`${schema.teachingProfiles.userId} in (${student},${teacher})`);await database.insert(schema.teachingLinks).values({studentId:student,teacherId:teacher});return {s,student,teacher};}
const banks=['listening','sentences900','radiotelephony','storytelling','opi'];
it('publishes a multi-student assignment atomically with independent submissions and protects batch retries',async()=>{
 const {s,student,teacher}=await pair(),second=await account(),outsider=await account();
 await database.insert(schema.teachingLinks).values({studentId:second,teacherId:teacher});
 const request={id:randomUUID(),studentIds:[student,second,student],title:'本周练习',tasks:['听力复习','口语复述']};
 const result=await s.homework(teacher,request);if(!('items' in result))throw new Error('expected batch');
 expect(result.items).toHaveLength(2);expect(new Set(result.items.map(item=>item.studentId))).toEqual(new Set([student,second]));
 expect(result.items[0]!.data.tasks![0]!.id).not.toBe(result.items[1]!.data.tasks![0]!.id);
 await expect(s.homework(teacher,request)).rejects.toThrow('作业已发布');
 expect((await s.dashboard(teacher)).items.filter(item=>item.kind==='homework')).toHaveLength(2);
 const failedId=randomUUID();await expect(s.homework(teacher,{...request,id:failedId,studentIds:[student,outsider]})).rejects.toThrow();
 expect(await database.select().from(schema.teachingItems).where(eq(schema.teachingItems.id,failedId))).toEqual([]);
 expect((await s.dashboard(teacher)).items.filter(item=>item.kind==='homework')).toHaveLength(2);
 await expect(s.homework(student,request)).rejects.toThrow();
});
it('keeps homework templates private to their teacher and copies content into assignments',async()=>{
 const {s,student,teacher}=await pair(),other=await pair();
 const original={id:randomUUID(),title:'复述练习',tasks:['听一遍音频','录音复述']};
 const template=await s.createHomeworkTemplate(teacher,original);
 expect(await s.createHomeworkTemplate(teacher,original)).toEqual(template);
 expect((await s.homeworkTemplates(teacher)).templates).toEqual([template]);
 expect((await s.homeworkTemplates(other.teacher)).templates).toEqual([]);
 await expect(s.homeworkTemplates(student)).rejects.toThrow();
 await expect(s.editHomeworkTemplate(other.teacher,template.id,{title:'篡改',tasks:['篡改']})).rejects.toThrow();
 await expect(s.deleteHomeworkTemplate(other.teacher,template.id)).rejects.toThrow();
 const item=await s.homework(teacher,{id:randomUUID(),studentId:student,title:template.title,tasks:template.tasks});
 await s.editHomeworkTemplate(teacher,template.id,{title:'新模板',tasks:['新任务']});
 const published=(await s.dashboard(student)).items.find(value=>value.id===item.id)!;
 expect(published.title).toBe(original.title);expect(published.data.tasks!.map(task=>task.text)).toEqual(original.tasks);
 await s.deleteHomeworkTemplate(teacher,template.id);expect((await s.homeworkTemplates(teacher)).templates).toEqual([]);
 expect((await s.dashboard(student)).items.some(value=>value.id===item.id)).toBe(true);
});
const dataset=(n=1)=>({categories:[{id:'category',topics:[{id:'topic',name:'Topic',cards:Array.from({length:n},(_,i)=>({id:`card-${i}`,kind:'text',audioText:`Original ${i}`,choices:['A','B'],correctChoiceIndex:1}))}]}]});
async function publish(){for(const bankId of banks)await database.insert(schema.questionBankReleases).values({bankId,version:1,checksum:'a'.repeat(64),active:true,payload:dataset(bankId==='listening'?105:1)}).onConflictDoNothing();}
it('always waits for manual review and keeps role stable under concurrent applications',async()=>{
 const uid=await account(),s=service();const body={role:'student',name:'S',phone:'12345678900'};
 const result=await Promise.all([s.apply(uid,body),s.apply(uid,body)]);expect(result[0]).toEqual(result[1]);expect(result[0]!.status).toBe('pending');
 await expect(s.apply(uid,{...body,role:'teacher'})).rejects.toThrow('此账号已申请其他身份');
 const prod=new CollaborationService(records(),{db:database} as unknown as DatabaseService,{...config,teachingAutoApprove:false});expect((await prod.apply(await account(),body)).status).toBe('pending');
});
it('captures immutable five-bank server snapshots, pages unseen cards, refreshes one question, protects IDOR and unlink',async()=>{
 await publish();const {s,student,teacher}=await pair();
 await expect(s.space(teacher,student,'listening')).rejects.toThrow('学生尚未开启');
 await database.insert(schema.userCardStates).values({userId:student,bankId:'listening',topicId:'topic',cardId:'card-0',state:{selectedChoiceIndex:1}});
 await database.insert(schema.userDocuments).values({userId:student,documentKey:'annotations',payload:{entries:{one:{bankId:'listening',cardId:'card-0',note:'old',tagIds:['green'],highlights:[]}},tagDefinitions:[{id:'green',color:'green',label:'重点'}]}});
 await s.sync(student,{teacherId:teacher});
 const page=await s.space(teacher,student,'listening');expect(page.total).toBe(105);expect(page.questions).toHaveLength(100);expect(page.nextOffset).toBe(100);expect(page.questions[0]).toMatchObject({note:'old',selectedChoiceIndex:1});
 expect((await s.space(teacher,student,'listening',100)).questions).toHaveLength(5);
 for(const bank of banks)expect((await s.space(teacher,student,bank)).total).toBeGreaterThan(0);
 await database.update(schema.userDocuments).set({payload:{entries:{one:{bankId:'listening',cardId:'card-0',note:'new'}}}}).where(eq(schema.userDocuments.userId,student));
 expect((await s.space(teacher,student,'listening')).questions[0]!.note).toBe('old');
 const q={...page.questions[0]!,note:'single update',updatedAt:new Date().toISOString()};
 const question=await s.createQuestion(student,{id:randomUUID(),teacherId:teacher,question:q,message:{id:randomUUID(),text:'Help'}});
 expect((await s.space(teacher,student,'listening')).questions[0]!.note).toBe('single update');
 const message={id:randomUUID(),text:'Reply'};await s.message(teacher,question.id,message);await s.message(teacher,question.id,message);
 const replied=(await s.dashboard(student)).items.find(x=>x.id===question.id)!;expect(replied.status).toBe('replied');expect(replied.data.messages).toHaveLength(2);
 await s.message(student,question.id,{id:randomUUID(),text:'Again',question:q});expect((await s.dashboard(teacher)).items[0]!.status).toBe('pending');
 const other=await pair();await expect(s.space(other.teacher,student)).rejects.toThrow();await expect(s.message(other.student,question.id,{id:randomUUID(),text:'attack'})).rejects.toThrow();
 await s.sync(student,{teacherId:teacher});expect((await s.space(teacher,student,'listening')).questions[0]!.note).toBe('new');
 await expect(s.createQuestion(student,{id:randomUUID(),teacherId:teacher,question:{...q,cardId:'__bank__'},message:{id:randomUUID(),text:'attack'}})).rejects.toThrow();
 await expect(s.unlink(student,teacher)).rejects.toThrow();await database.delete(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student));await expect(s.space(teacher,student)).rejects.toThrow();expect((await s.dashboard(teacher)).items).toHaveLength(0);
});
it('keeps lesson private notes and score teacher-only; rejects invalid and future lessons',async()=>{
 const {s,student,teacher}=await pair(),lesson={id:randomUUID(),studentId:student,date:'2026-01-02',start:'10:00',end:'11:00',number:1,score:4,comment:'Student feedback',note:'Internal'};
 await s.lesson(teacher,lesson);expect((await s.dashboard(teacher)).items[0]!.data.note).toBe('Internal');expect((await s.dashboard(student)).items[0]!.data).not.toHaveProperty('note');expect((await s.dashboard(student)).items[0]!.data).not.toHaveProperty('score');
 await expect(s.lesson(teacher,{...lesson,id:randomUUID(),date:'2026-02-31'})).rejects.toThrow();await expect(s.lesson(teacher,{...lesson,id:randomUUID(),date:'2099-01-01'})).rejects.toThrow();
});
it('withdraws anonymous community data immediately, keeps twelve colors and bulk only existing catalogue',async()=>{
 await publish();const {s,student}=await pair(),colors=Object.keys(ANNOTATION_PALETTE),definitions=colors.map(color=>({id:color,color,label:`private-${color}`}));
 await database.insert(schema.userDocuments).values({userId:student,documentKey:'annotations',payload:{tagDefinitions:definitions,highlightDefinitions:definitions,entries:{one:{bankId:'sentences900',cardId:'card-0',tagIds:colors,note:'Public note',answerText:'NEVER',recordingIds:['NEVER'],highlights:[{blockId:'question',wordIndex:0,colorId:'cyan',quote:'Original'}]}}}});
 let result=await s.community(student,'sentences900','card-0');expect(result.tags).toHaveLength(12);expect(JSON.stringify(result)).not.toContain(student);expect(JSON.stringify(result)).not.toContain('NEVER');expect(result.tags[0]?.labels?.[0]?.label).toMatch(/^private-/);
 await s.sharePreference(student,{bankId:'sentences900',cardId:'card-0',enabled:false});result=await s.community(student,'sentences900','card-0');expect(result.tags).toEqual([]);expect(result.notes).toEqual([]);
 await s.bulkPreference(student,{enabled:false});expect((await s.community(student,'listening','card-104')).enabled).toBe(false);expect((await s.community(student,'listening','future-card')).enabled).toBe(true);
 await s.sharePreference(student,{bankId:'sentences900',cardId:'card-0',enabled:true});expect((await s.community(student,'sentences900','card-0')).tags).toHaveLength(12);
});
it('applies account sharing to all current and future questions and denies community reads when off', async () => {
 const {s,student,teacher}=await pair();
 await database.insert(schema.userDocuments).values({userId:student,documentKey:'annotations',payload:{tagDefinitions:[{id:'red',color:'red',label:'待复习'}],entries:{one:{bankId:'listening',cardId:'global-test',tagIds:['red'],note:'global note'}}}});
 expect(await s.communitySetting(student)).toEqual({enabled:true});
 await s.sharePreference(student,{bankId:'listening',cardId:'global-test',enabled:false});
 expect((await s.community(teacher,'listening','global-test')).tags).toEqual([]);
 await s.setCommunitySetting(student,{enabled:true});
 expect((await s.community(teacher,'listening','global-test')).tags[0]?.labels).toEqual([{label:'待复习',count:1}]);
 await s.setCommunitySetting(student,{enabled:false});
 expect(await s.community(student,'listening','future-question')).toEqual({enabled:false,tags:[],highlights:[],notes:[]});
 expect((await s.community(teacher,'listening','global-test')).tags).toEqual([]);
 expect((await database.select().from(schema.userDocuments).where(eq(schema.userDocuments.userId,student))).length).toBe(1);
 await s.sharePreference(student,{bankId:'listening',cardId:'global-test',enabled:true});
 expect((await s.community(teacher,'listening','global-test')).tags).toEqual([]);
 await s.setCommunitySetting(student,{enabled:true});
 expect((await s.community(teacher,'listening','global-test')).tags[0]?.count).toBe(1);
});
it('serves only explicitly shared audio versions and refuses new signed URLs immediately after unlink',async()=>{
 const {s,student,teacher}=await pair(),id=randomUUID();
 await database.insert(schema.collaborationMedia).values({id,userId:student,objectKey:'immutable/test.wav',mimeType:'audio/wav',name:'test',byteSize:100,durationMillis:1000,bankId:'listening',cardId:'card-0'});
 const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);
 await expect(media.get(teacher,id)).rejects.toThrow('未共享');await s.sync(student,{teacherId:teacher});expect((await media.get(teacher,id)).url).toContain('ttl=60');
 const newId=randomUUID();await database.insert(schema.collaborationMedia).values({id:newId,userId:student,objectKey:'immutable/new.wav',mimeType:'audio/wav',name:'new',byteSize:100,durationMillis:1000,bankId:'listening',cardId:'card-0'});await expect(media.get(teacher,newId)).rejects.toThrow('未共享');
 await expect(s.unlink(student,teacher)).rejects.toThrow();await database.delete(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student));await expect(media.get(teacher,id)).rejects.toThrow('未共享');expect((await media.get(student,id)).id).toBe(id);
});
it('student follow-up without a client snapshot reads latest server state and updates only that question',async()=>{
 const {s,student,teacher}=await pair();await s.sync(student,{teacherId:teacher});const before=await s.space(teacher,student,'listening');const first=before.questions[0]!;
 const item=await s.createQuestion(student,{id:randomUUID(),teacherId:teacher,question:first,message:{id:randomUUID(),text:'Why'}});
 await database.insert(schema.userDocuments).values({userId:student,documentKey:'annotations',payload:{entries:{a:{bankId:'listening',cardId:first.cardId,note:'new followup'},b:{bankId:'listening',cardId:'card-1',note:'not shared'}}}});
 await s.message(student,item.id,{id:randomUUID(),text:'More'});const after=await s.space(teacher,student,'listening');expect(after.questions[0]!.note).toBe('new followup');expect(after.questions[1]!.note).toBe('');
});
it('concurrent manual sync and question update complete consistently without losing the latest requested state',async()=>{
 const {s,student,teacher}=await pair();await s.sync(student,{teacherId:teacher});const q=(await s.space(teacher,student,'listening')).questions[0]!;
 const outcomes=await Promise.all([s.sync(student,{teacherId:teacher}),s.createQuestion(student,{id:randomUUID(),teacherId:teacher,question:{...q,note:'new question'},message:{id:randomUUID(),text:'why'}})]);
 expect(outcomes).toHaveLength(2);const items=(await s.dashboard(teacher)).items;expect(items[0]!.data.question!.note).toBe('new question');
 const snapshot=(await s.space(teacher,student,'listening')).questions[0]!;expect(['','new question']).toContain(snapshot.note);
});
it('account deletion removes private audio using its durable cleanup job and clears teaching data despite soft account deletion',async()=>{
 const {s,student,teacher}=await pair();await s.sync(student,{teacherId:teacher});await s.homework(teacher,{id:randomUUID(),studentId:student,title:'Homework',tasks:['Do it']});await s.sharePreference(student,{bankId:'listening',cardId:'card-0',enabled:false});
 await database.insert(schema.collaborationMedia).values({id:randomUUID(),userId:student,objectKey:'owner/file.wav',mimeType:'audio/wav',name:'test',byteSize:100,durationMillis:1000});
 await database.update(schema.accounts).set({status:'deleting'}).where(eq(schema.accounts.id,student));
 const [job]=await database.insert(schema.accountDeletionJobs).values({accountId:student,idempotencyKey:randomUUID(),status:'pending',identityProvidersRevokedAt:new Date(),authUsersDeletedAt:new Date(),objectKeys:['learning-recordings://owner/file.wav']}).returning();
 const deletion=new AccountDeletionService(config,{} as never,{} as never,{revokeAccountBenefits:async()=>undefined} as never,{db:database} as unknown as DatabaseService,{removeObjects:vi.fn()} as never,{} as never);
 expect((await deletion.processJob(job!.id)).status).toBe('completed');expect(storageCalls.remove).toHaveBeenCalledWith(['owner/file.wav']);
 expect(await database.select().from(schema.teachingProfiles).where(eq(schema.teachingProfiles.userId,student))).toEqual([]);expect(await database.select().from(schema.teachingSnapshots).where(eq(schema.teachingSnapshots.studentId,student))).toEqual([]);expect(await database.select().from(schema.teachingItems).where(eq(schema.teachingItems.studentId,student))).toEqual([]);expect(await database.select().from(schema.collaborationMedia).where(eq(schema.collaborationMedia.userId,student))).toEqual([]);
});
it('audio upload retries are idempotent but UUID reuse across content or owners is rejected',async()=>{
 const {s,student}=await pair(),other=await pair();const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config),b=Buffer.alloc(364);b.write('RIFF');b.writeUInt32LE(356,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(320,40);
 const input={id:randomUUID(),name:'recording',durationMillis:200,dataGeneration:0,bankId:'listening',cardId:'card-0'};
 const [first,retry]=await Promise.all([media.upload(student,input,b,'audio/wav'),media.upload(student,input,b,'audio/wav')]);expect(first.id).toBe(retry.id);expect(await database.select().from(schema.collaborationMedia).where(eq(schema.collaborationMedia.id,input.id))).toHaveLength(1);
 const changed=Buffer.from(b);changed[100]=1;await expect(media.upload(student,input,changed,'audio/wav')).rejects.toThrow('此录音编号');await expect(media.upload(other.student,input,b,'audio/wav')).rejects.toThrow();
 await database.update(schema.accounts).set({learningDataGeneration:1}).where(eq(schema.accounts.id,student));await expect(media.upload(student,{...input,id:randomUUID()},b,'audio/wav')).rejects.toThrow('learning_data_generation_changed');
});
it('shared original media pins its content checksum, supports self/teacher and revokes access on unlink',async()=>{
 const {s,student,teacher}=await pair(),payload=dataset(),path='/question-bank-assets/storytelling/test.mp3';
 Object.assign(payload.categories[0]!.topics[0]!.cards[0]!,{audio:path});await database.update(schema.questionBankReleases).set({payload}).where(eq(schema.questionBankReleases.bankId,'storytelling'));
 await database.insert(schema.resourceObjects).values({objectKey:'old-object',module:'storytelling',sourcePath:path,checksum:'b'.repeat(64),sizeBytes:100,mimeType:'audio/mpeg'});
 const db={db:database} as unknown as DatabaseService,resource=new ResourceService(config,db,{} as never),media=new CollaborationMediaService(db,s,config,resource);
 await expect(media.resource(teacher,student,'storytelling','card-0',path)).rejects.toThrow();await s.sync(student,{teacherId:teacher});
 expect((await media.resource(teacher,student,'storytelling','card-0',path)).url).toContain('old-object');expect((await media.resource(student,student,'storytelling','card-0',path)).expiresIn).toBe(60);
 await database.update(schema.resourceObjects).set({status:'superseded'}).where(eq(schema.resourceObjects.objectKey,'old-object'));await database.insert(schema.resourceObjects).values({objectKey:'new-object',module:'storytelling',sourcePath:path,checksum:'c'.repeat(64),sizeBytes:100,mimeType:'audio/mpeg'});
 expect((await media.resource(teacher,student,'storytelling','card-0',path)).checksum).toBe('b'.repeat(64));await expect(media.resource(teacher,student,'storytelling','card-0','/secret.mp3')).rejects.toThrow();
 await expect(s.unlink(student,teacher)).rejects.toThrow();await database.delete(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student));await expect(media.resource(teacher,student,'storytelling','card-0',path)).rejects.toThrow();
});
it('durable media cleanup preserves pending work on storage failure and removes it only after success',async()=>{
 const {s}=await pair(),media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);await database.insert(schema.collaborationMediaCleanup).values({objectKey:'clear-pending.wav'});
 storageCalls.remove.mockRejectedValueOnce(new Error('temporary storage failure'));await expect(media.cleanupPending()).rejects.toThrow();expect(await database.select().from(schema.collaborationMediaCleanup)).toHaveLength(1);
 expect(await media.cleanupPending()).toBe(1);expect(await database.select().from(schema.collaborationMediaCleanup)).toHaveLength(0);
});

async function administrator(){return (await database.insert(schema.opsStaffAccounts).values({email:`${randomUUID()}@test.invalid`,role:'admin',passwordHash:'test',totpSecretCiphertext:'test',totpSecretIv:'test',totpSecretTag:'test',totpConfirmedAt:new Date()}).returning())[0]!.id;}
const dossierInput={course:'ICAO 4 初考基础班',enrolledAt:'2026-12-01',historicalLessons:3,graduated:false,examinations:[]};
it('requires manual review, supports rejection/resubmission, assigns one teacher and keeps an audit',async()=>{
 const s=service(),r=records(),adminId=await administrator(),student=await account(),teacher=await account();
 await s.apply(teacher,{role:'teacher',name:'教师',phone:'13800000000'});await s.apply(student,{role:'student',name:'学生',phone:'13800000001'});
 await expect(s.lesson(teacher,{id:randomUUID(),studentId:student,date:'2020-01-01',start:'10:00',end:'11:00',number:1,score:4,comment:'',note:''})).rejects.toThrow();
 await expect(r.review(student,{decision:'approved',reason:'欢迎开通',teacherId:teacher,dossier:dossierInput},adminId,randomUUID())).rejects.toThrow('已开通教师');
 for(const decision of ['approved','rejected']) {
  await expect(r.review(teacher,{decision,reason:'  '},adminId,randomUUID())).rejects.toThrow();
 }
 await r.review(teacher,{decision:'approved',reason:'欢迎开通'},adminId,randomUUID());
 expect((await s.dashboard(teacher)).profile?.reviewReply).toBe('欢迎开通');
 for(const field of ['course','enrolledAt']) await expect(r.review(student,{decision:'approved',reason:'欢迎',teacherId:teacher,dossier:{...dossierInput,[field]:''}},adminId,randomUUID())).rejects.toThrow('报名日期');
 await expect(r.review(student,{decision:'approved',reason:'欢迎',teacherId:teacher,dossier:{...dossierInput,course:'自定义课程'}},adminId,randomUUID())).rejects.toThrow('从列表选择');
 await r.review(student,{decision:'rejected',reason:'补资料'},adminId,randomUUID());expect((await s.dashboard(student)).profile?.rejectionReason).toBe('补资料');
 await s.apply(student,{role:'student',name:'学生已更正',phone:'13800000001',applicationNote:'已补齐'});expect((await s.dashboard(student)).profile?.status).toBe('pending');
 await r.review(student,{decision:'approved',reason:'欢迎开通',teacherId:teacher,dossier:dossierInput},adminId,randomUUID());
 const board=await s.dashboard(student);expect(board.profile?.reviewReply).toBe('欢迎开通');expect(board.relations).toHaveLength(1);expect(board.dossiers?.[0]).toMatchObject({historicalLessons:3,teacherId:teacher,course:'ICAO 4 初考基础班'});
 await expect(s.link(student,{code:'anything'})).rejects.toThrow();await expect(r.review(student,{decision:'approved',reason:'欢迎开通',teacherId:await account(),dossier:dossierInput},adminId,randomUUID())).rejects.toThrow('已审核通过');
 expect((await r.adminDashboard()).audit.some(a=>a.target===student)).toBe(true);
});
it('enforces dossier ownership and keeps internal followups and lesson history off student responses',async()=>{
 const {s,student,teacher}=await pair(),r=records(),unrelated=(await pair()).teacher;
 await r.updateLearning(teacher,student,{kind:'summary',text:'公开学情'});await r.updateLearning(teacher,student,{kind:'followup',text:'内部判断',visibility:'internal'});await r.updateLearning(teacher,student,{kind:'followup',text:'公开计划',visibility:'student'});
 await expect(r.updateLearning(student,student,{kind:'summary',text:'student write'})).rejects.toThrow();await expect(r.updateLearning(unrelated,student,{kind:'summary',text:'IDOR'})).rejects.toThrow();
 expect((await s.dashboard(student)).dossiers?.[0]?.followups.map(f=>f.text)).toEqual([]);expect((await s.dashboard(student)).dossiers?.[0]?.summaryHistory).toBeUndefined();
 const lesson={id:randomUUID(),studentId:student,date:'2020-01-01',start:'10:00',end:'11:00',number:1,score:1,comment:'公开评语',note:'内部旧备注'};await s.lesson(teacher,lesson);await r.editItem(teacher,lesson.id,{...lesson,score:4,note:'内部新备注'});
 const studentData=(await s.dashboard(student)).items.find(i=>i.id===lesson.id)!.data;expect(studentData).not.toHaveProperty('history');expect(studentData).not.toHaveProperty('score');expect(studentData).not.toHaveProperty('note');
 expect((await s.dashboard(teacher)).items.find(i=>i.id===lesson.id)?.data.history).toHaveLength(1);await expect(r.editItem(unrelated,lesson.id,lesson)).rejects.toThrow();
 await r.voidItem(lesson.id,await administrator(),'重复',randomUUID());expect((await s.dashboard(student)).dossiers?.[0]?.completedLessons).toBe(0);await expect(r.editItem(teacher,lesson.id,lesson)).rejects.toThrow('作废');
});
it('preserves homework submissions on edits and recomputes completion when a task is added',async()=>{
 const {s,student,teacher}=await pair(),r=records();const hw=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'作业',tasks:['任务一']});const task=hw.data.tasks![0]!,message={id:randomUUID(),text:'完成',mediaIds:[]};
 await s.submitTask(student,hw.id,task.id,message);await r.editItem(student,hw.id,{kind:'submission',taskId:task.id,message:{...message,text:'更正说明'}});
 await r.editItem(teacher,hw.id,{kind:'requirements',title:'修改要求',tasks:[{id:task.id,text:'任务一更新'},{id:randomUUID(),text:'新增任务'}]});
 const result=(await s.dashboard(student)).items.find(i=>i.id===hw.id)!;expect(result.status).toBe('pending');expect(result.data.tasks![0]!.submissions[0]!.text).toBe('更正说明');expect(result.data.history).toHaveLength(2);
 await expect(r.editItem(teacher,hw.id,{kind:'requirements',title:'删除',tasks:[{id:randomUUID(),text:'替换'}]})).rejects.toThrow('不能移除');
});
it('shares one question before whole-bank sync without exposing the rest of the workspace',async()=>{
 await publish();const {s,student,teacher}=await pair();const q={bankId:'listening',cardId:'card-0',topicId:'topic',categoryId:'category',title:'题目',audioText:'Original 0',recordingIds:[],tags:[],highlights:[],note:'',answerText:'',updatedAt:new Date().toISOString()};
 const item=await s.createQuestion(student,{id:randomUUID(),teacherId:teacher,question:q,message:{id:randomUUID(),text:'请解答',mediaIds:[]}});expect(item.status).toBe('pending');expect((await records().adminSharedSpace(student,0)).questions).toHaveLength(1);expect((await s.dashboard(teacher)).items.some(i=>i.id===item.id)).toBe(true);await expect(s.space(teacher,student,'listening')).rejects.toThrow('尚未开启');
});

it('serves the shared release directory and topic pages without live-content drift or cross-teacher access', async () => {
 await publish();
 const {s,student,teacher}=await pair();
 const [previous]=await database.select().from(schema.questionBankReleases).where(sql`${schema.questionBankReleases.bankId} = 'listening' and ${schema.questionBankReleases.active} = true`);
 const original={id:'listening',title:'听力',study:{interaction:'choices',tools:{choices:true},consoleTabs:['notes']},categories:[{id:'shared-category',name:'原分类',topics:[
  {id:'shared-topic',name:'原题组',cards:Array.from({length:103},(_,i)=>({id:`shared-${i}`,kind:'text',taskTitle:`第 ${i+1} 题`,audioText:`Shared original ${i}`,choices:['A','B'],choicesZh:['甲','乙'],audioDurationSeconds:15}))},
  {id:'another-topic',name:'另一题组',cards:[{id:'another-card',kind:'text',taskTitle:'另一题',audioText:'Other'}]},
 ]}]};
 try {
  await database.update(schema.questionBankReleases).set({payload:original}).where(eq(schema.questionBankReleases.id,previous!.id));
  await expect(s.catalog(teacher,student)).rejects.toThrow('尚未开启');
  await expect(s.catalog(student,student)).rejects.toThrow('开通对应');
  await database.insert(schema.userCardStates).values({userId:student,bankId:'listening',topicId:'shared-topic',cardId:'shared-0',state:{visited:true,completed:true,recorded:false}});
  await s.sync(student,{teacherId:teacher});
  const catalog=await s.catalog(teacher,student),bank=catalog.banks.find(b=>b.dataset.id==='listening')!;
  expect(bank.metadataComplete).toBe(true);
  expect(bank.dataset.study).toEqual(original.study);
  expect(bank.dataset.categories[0]).toMatchObject({name:'原分类',topics:[{id:'shared-topic',name:'原题组',cards:[]},{id:'another-topic',name:'另一题组',cards:[]}]});
  expect(bank.progress['shared-0']).toEqual({visited:true,completed:true,recorded:false});
  const first=await s.space(teacher,student,'listening',0,'shared-category','shared-topic');
  expect(first.total).toBe(103);expect(first.questions).toHaveLength(100);expect(first.nextOffset).toBe(100);
  expect((await s.space(teacher,student,'listening',100,'shared-category','shared-topic')).questions.map(q=>q.cardId)).toEqual(['shared-100','shared-101','shared-102']);
  expect(first.questions[0]).toMatchObject({sourceCard:{choicesZh:['甲','乙'],audioDurationSeconds:15},sourceLocation:{categoryName:'原分类',topicName:'原题组',cardIndex:0}});
  expect((await s.space(teacher,student,'listening',0,'shared-category','another-topic')).questions.map(q=>q.cardId)).toEqual(['another-card']);
  await expect(s.space(teacher,student,undefined,0,'shared-category')).rejects.toThrow();
  await expect(s.space(teacher,student,'listening',0,undefined,'shared-topic')).rejects.toThrow();
  const updated=structuredClone(original);updated.categories[0]!.name='后来分类';updated.categories[0]!.topics[0]!.cards[0]!.audioText='Later wording';
  await database.update(schema.questionBankReleases).set({payload:updated}).where(eq(schema.questionBankReleases.id,previous!.id));
  expect(await s.catalog(teacher,student)).toEqual(catalog);
  expect((await s.space(teacher,student,'listening',0,'shared-category','shared-topic')).questions[0]!.sourceCard?.audioText).toBe('Shared original 0');
  const asked=await s.createQuestion(student,{id:randomUUID(),teacherId:teacher,question:{...first.questions[0]!,sourceCard:{id:'forged',audio:'/unshared'},audioText:'Forged wording',note:'new note'},message:{id:randomUUID(),text:'请看这题'}});
  expect(asked.data.question).toMatchObject({audioText:'Later wording',sourceCard:{id:'shared-0',audioText:'Later wording'},note:'new note'});
  const other=await pair();await expect(s.catalog(other.teacher,student)).rejects.toThrow();
  await database.delete(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student));
  await expect(s.catalog(teacher,student)).rejects.toThrow();
 } finally {
  await database.update(schema.questionBankReleases).set({payload:previous!.payload}).where(eq(schema.questionBankReleases.id,previous!.id));
 }
});

it('orders old shared recording lists by capture time without revealing a newer private take', async () => {
 await publish();const {s,student,teacher}=await pair();
 const oldId=randomUUID(),newId=randomUUID(),privateId=randomUUID();
 const mediaRow=(id:string,at:string)=>({id,userId:student,objectKey:`${student}/${id}.wav`,mimeType:'audio/wav',name:'录音',byteSize:100,durationMillis:1000,bankId:'listening',cardId:'card-0',createdAt:new Date(at)});
 await database.insert(schema.collaborationMedia).values([mediaRow(oldId,'2026-12-01T00:00:00Z'),mediaRow(newId,'2026-12-02T00:00:00Z')]);
 await s.sync(student,{teacherId:teacher});
 const [row]=await database.select().from(schema.teachingSnapshots).where(sql`${schema.teachingSnapshots.studentId} = ${student} and ${schema.teachingSnapshots.bankId} = 'listening' and ${schema.teachingSnapshots.cardId} = '__bank__'`);
 const legacy=row!.data as {questions:{cardId:string;recordingIds:string[]}[]};legacy.questions.find(q=>q.cardId==='card-0')!.recordingIds=[oldId,newId];
 await database.update(schema.teachingSnapshots).set({data:legacy}).where(sql`${schema.teachingSnapshots.studentId} = ${student} and ${schema.teachingSnapshots.bankId} = 'listening' and ${schema.teachingSnapshots.cardId} = '__bank__'`);
 await database.insert(schema.collaborationMedia).values(mediaRow(privateId,'2026-12-03T00:00:00Z'));
 expect((await s.space(teacher,student,'listening')).questions.find(q=>q.cardId==='card-0')!.recordingIds).toEqual([newId,oldId]);
 const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);
 await expect(media.get(teacher,privateId)).rejects.toThrow('未共享');
 expect((await media.get(teacher,newId)).id).toBe(newId);
});

// Private voice reports share storage infrastructure, never teaching visibility.
import { VoicePracticeService } from '../src/voice-study/practice.service';
import { VoicePracticeController } from '../src/voice-study/practice.controller';
import type { AuthenticatedRequest } from '../src/auth/auth.types';
import type { ContentAccessService } from '../src/content-access/content-access.service';
import type { AiService } from '../src/ai/ai.service';
import type { PracticeReport } from '@icao/contracts/voice-practice';
const practice=()=>new VoicePracticeService({db:database} as unknown as DatabaseService,new CollaborationMediaService({db:database} as unknown as DatabaseService,service(),config),{} as AiService);
function reportSeed(mode:'list'|'exam'='list'):PracticeReport{const now=new Date().toISOString();return {id:randomUUID(),revision:0,level:'icao4',mode,title:'Test',createdAt:now,updatedAt:now,currentId:'q0',questions:Array.from({length:mode==='exam'?10:2},(_,i)=>({id:`q${i}`,text:`Original ${i}`,category:'Test',kind:'practice',source:mode==='exam'?{categoryId:'c',topicId:'t',cardId:`q${i}`}:undefined})),attempts:[]};}
async function voiceAttempt(uid:string,report:PracticeReport,index=0){const id=randomUUID();await database.insert(schema.collaborationMedia).values({id,userId:uid,objectKey:`voice/${id}.wav`,mimeType:'audio/wav',name:'answer',byteSize:100,durationMillis:1000,bankId:'voice-practice',cardId:report.id});return {id,mediaId:id,questionId:`q${index}`,transcript:'Original answer',createdAt:new Date().toISOString()};}
it('private practice reports reject other owners and teachers even after normal study sharing',async()=>{
 const {s,student,teacher}=await pair(),api=practice();const r=await api.save(student,reportSeed(),0),a=await voiceAttempt(student,r);await api.save(student,{...r,attempts:[a]},0);
 await expect(api.get(teacher,r.id)).rejects.toThrow();expect(await api.list(teacher)).toEqual([]);await s.sync(student,{teacherId:teacher});
 const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);await expect(media.get(teacher,a.id)).rejects.toThrow('私人对练录音');expect((await media.get(student,a.id)).id).toBe(a.id);
});
it('serializes report revisions, rejects edits to originals and preserves each attempt',async()=>{
 const uid=await account(),api=practice();let r=await api.save(uid,reportSeed(),0);const first=await voiceAttempt(uid,r);const stale=r;r=await api.save(uid,{...r,attempts:[first]},0);
 await expect(api.save(uid,stale,0)).rejects.toThrow('practice_report_changed');await expect(api.save(uid,{...r,attempts:[{...first,transcript:'replaced'}]},0)).rejects.toThrow('不能覆盖历次回答');
 const second=await voiceAttempt(uid,r);r=await api.save(uid,{...r,attempts:[...r.attempts,second]},0);expect(r.attempts.map(a=>a.id)).toEqual([first.id,second.id]);await expect(api.save(uid,{...r,attempts:[]},0)).rejects.toThrow();
});
it('deleting a report revokes its audio, queues physical cleanup and prevents stale resurrection',async()=>{
 const uid=await account(),api=practice();const r=await api.save(uid,reportSeed(),0),a=await voiceAttempt(uid,r);await api.remove(uid,r.id);
 await expect(api.get(uid,r.id)).rejects.toThrow();await expect(api.save(uid,{...r,revision:0},0)).rejects.toThrow();expect(await database.select().from(schema.collaborationMedia).where(eq(schema.collaborationMedia.id,a.id))).toEqual([]);expect(await database.select().from(schema.collaborationMediaCleanup).where(eq(schema.collaborationMediaCleanup.objectKey,`voice/${a.id}.wav`))).toHaveLength(1);
});
it('a completed practice report accepts a new recording and preserves its previous attempts',async()=>{
 const uid=await account(),api=practice(),media=new CollaborationMediaService({db:database} as unknown as DatabaseService,service(),config);
 let r=await api.save(uid,reportSeed(),0);const first=await voiceAttempt(uid,r);r=await api.save(uid,{...r,attempts:[first],endedAt:new Date().toISOString()},0);
 const b=Buffer.alloc(364);b.write('RIFF');b.writeUInt32LE(356,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(320,40);
 const id=randomUUID(),input={id,name:'reanswer',durationMillis:1000,dataGeneration:0,bankId:'voice-practice',cardId:r.id};
 expect((await media.uploadVoice(uid,input,b,'audio/wav')).id).toBe(id);
 const updated=await api.save(uid,{...r,attempts:[...r.attempts,{id,mediaId:id,questionId:'q0',transcript:'New answer',createdAt:new Date().toISOString()}]},0);
 expect(updated.attempts.map(a=>a.id)).toEqual([first.id,id]);expect(updated.endedAt).toBe(r.endedAt);
 await api.remove(uid,r.id);await expect(media.uploadVoice(uid,{...input,id:randomUUID()},b,'audio/wav')).rejects.toThrow('对练已删除');
});
it('exam deadline is server-owned, rejects skipped questions and preserves pre-deadline offline answers',async()=>{
 const uid=await account(),api=practice();let r=await api.save(uid,{...reportSeed('exam'),deadline:'2099-01-01T00:00:00.000Z'},0);expect(Date.parse(r.deadline!)-Date.now()).toBeLessThanOrEqual(900000);
 const wrong=await voiceAttempt(uid,r,1);await expect(api.save(uid,{...r,attempts:[wrong]},0)).rejects.toThrow('模考必须依次作答');
 const good=await voiceAttempt(uid,r,0);r={...r,createdAt:new Date(Date.now()-10000).toISOString(),deadline:new Date(Date.now()-1000).toISOString()};await database.update(schema.voicePracticeReports).set({data:r}).where(eq(schema.voicePracticeReports.id,r.id));
 await expect(api.save(uid,{...r,attempts:[good]},0)).rejects.toThrow('模考时间已结束');const next=await api.save(uid,{...r,attempts:[{...good,createdAt:new Date(Date.now()-2000).toISOString()}]},0);expect(next.endedAt).toBeTruthy();expect(next.attempts).toHaveLength(1);
});
it('a stale learning generation cannot create or alter a voice report',async()=>{const uid=await account(),api=practice();await database.update(schema.accounts).set({learningDataGeneration:2}).where(eq(schema.accounts.id,uid));await expect(api.save(uid,reportSeed(),0)).rejects.toThrow('learning_data_generation_changed');});
import { SyncService } from '../src/sync/sync.service';
import type { VocabularyLiveService } from '../src/vocabulary/vocabulary-live.service';
it('privacy resets remove report suggestions and then tombstone the report and its audio',async()=>{
 const uid=await account(),api=practice();let r=await api.save(uid,reportSeed(),0);const a=await voiceAttempt(uid,r);r=await api.save(uid,{...r,attempts:[a]},0);
 await database.update(schema.voicePracticeReports).set({data:{...r,overall:{overview:'private summary'},attempts:[{...a,analysis:{content:'private',language:'private',organization:'private',corrected:'private',polished:'private',consolidate:true}}]}}).where(eq(schema.voicePracticeReports.id,r.id));
 const sync=new SyncService({db:database} as unknown as DatabaseService,{} as VocabularyLiveService);
 await sync.deleteAllAiResults(uid,{confirmation:'删除全部AI结果',idempotencyKey:randomUUID()});expect((await api.get(uid,r.id)).overall).toBeUndefined();expect((await api.get(uid,r.id)).attempts[0]!.analysis).toBeUndefined();expect((await api.get(uid,r.id)).attempts[0]!.transcript).toBe(a.transcript);
 await sync.clearLearningData(uid,{confirmation:'清除学习数据',idempotencyKey:randomUUID()});await expect(api.get(uid,r.id)).rejects.toThrow();expect(await database.select().from(schema.collaborationMedia).where(eq(schema.collaborationMedia.id,a.id))).toEqual([]);await expect(api.save(uid,r,1)).rejects.toThrow();
});

it('reviews complete homework and reopens it on student changes without letting students review themselves',async()=>{
 const now=Date.now();const clock=vi.spyOn(Date,'now').mockReturnValue(now);
 try {
 const {s,student,teacher}=await pair(),r=records();
 const hw=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'批阅闭环',tasks:['任务一']});
 const task=hw.data.tasks![0]!,message={id:randomUUID(),text:'完成',mediaIds:[]};
 expect((await s.submitTask(student,hw.id,task.id,message)).status).toBe('submitted');
 await expect(s.message(student,hw.id,{id:randomUUID(),text:'自评'})).rejects.toThrow();
 const feedback={id:randomUUID(),text:'已阅',mediaIds:[]};
 expect((await s.message(teacher,hw.id,feedback)).status).toBe('completed');
 await r.editItem(student,hw.id,{kind:'submission',taskId:task.id,message:{...message,text:'更正'}});
 expect((await s.dashboard(teacher)).items.find(i=>i.id===hw.id)?.status).toBe('submitted');
 expect((await s.message(teacher,hw.id,{id:randomUUID(),text:'重新批阅'})).status).toBe('completed');
 expect((await s.submitTask(student,hw.id,task.id,{id:randomUUID(),text:'补交'})).status).toBe('submitted');
 await s.message(teacher,hw.id,{id:randomUUID(),text:'已看补交'});
 await r.editItem(teacher,hw.id,{kind:'requirements',title:hw.title,tasks:[{id:task.id,text:'更新要求'}]});
 expect((await s.dashboard(student)).items.find(i=>i.id===hw.id)?.status).toBe('submitted');
 } finally {clock.mockRestore();}
});

it('keeps unified learning private, records authors and before/after edits, and preserves legacy data',async()=>{
 const {s,student,teacher}=await pair(),r=records(),admin=await administrator();
 const old={...dossierInput,learningSummary:'旧学情',summaryHistory:[{text:'最早学情',by:teacher,at:'2026-01-01T00:00:00Z'}],followups:[{id:randomUUID(),text:'旧跟进',by:teacher,author:'旧老师',at:'2026-01-01T00:00:00Z',visibility:'student'}],examinations:[{id:randomUUID(),time:'原考试时间',status:'已出结果',result:'保留结果',note:'原备注'}]};
 await database.update(schema.teachingProfiles).set({dossier:old}).where(eq(schema.teachingProfiles.userId,student));
 await r.updateLearning(teacher,student,{kind:'summary',text:'教师更新',previous:'旧学情'});
 await r.updateLearning(teacher,student,{kind:'summary',text:'教师更新'});
 await expect(r.updateLearning(teacher,student,{kind:'summary',text:'覆盖',previous:'旧学情'})).rejects.toThrow('已被更新');
 await r.updateLearning(admin,student,{kind:'summary',text:'管理员更新',previous:'教师更新'},true);
 await r.updateLearning(teacher,student,{kind:'exam',time:'预计明年三月',passed:true});
 const own=(await s.dashboard(student)).dossiers![0]!;
 expect(own).toMatchObject({learningSummary:'',followups:[],examTime:'预计明年三月',examPassed:true});expect(own.learningHistory).toBeUndefined();expect(own.summaryHistory).toBeUndefined();expect(own.examinations).toEqual([]);
 await expect(r.updateLearning(student,student,{kind:'exam',time:'篡改',passed:false})).rejects.toThrow();
 const updated=(await s.dashboard(teacher)).dossiers![0]!;
 expect(updated.learningHistory).toHaveLength(2);expect(updated.learningHistory![0]).toMatchObject({before:'旧学情',after:'教师更新',by:teacher,author:'Teacher',role:'teacher'});
 expect(updated.learningHistory![1]).toMatchObject({before:'教师更新',after:'管理员更新',by:admin,role:'admin'});
 expect(updated.summaryHistory).toEqual(old.summaryHistory);expect(updated.followups).toEqual(old.followups);expect(updated.examinations).toEqual(old.examinations);
});
it('does not truncate old lessons when the recent dashboard exceeds 500 entries',async()=>{
 const {s,student,teacher}=await pair();
 await database.insert(schema.teachingItems).values(Array.from({length:505},(_,i)=>({id:randomUUID(),studentId:student,teacherId:teacher,kind:'lesson',status:'completed',title:`课时 ${i}`,data:{date:'2020-01-01',start:'10:00',end:'11:00'}})));
 expect((await s.dashboard(teacher)).items.filter(i=>i.kind==='lesson')).toHaveLength(505);
 expect((await s.dashboard(student)).dossiers![0]!.completedLessons).toBe(505);
});

it('summary is server-owned, persists across stale saves, and is invalidated only by new attempts',async()=>{
 const uid=await account(),api=practice();let r=await api.save(uid,reportSeed(),0);const first=await voiceAttempt(uid,r);r=await api.save(uid,{...r,attempts:[first],endedAt:new Date().toISOString()},0);
 const overall={overview:'server summary',dimensions:{},attemptIds:[first.id]} as NonNullable<PracticeReport['overall']>;
 await database.update(schema.voicePracticeReports).set({data:{...r,overall}}).where(eq(schema.voicePracticeReports.id,r.id));
 const retained=await api.save(uid,{...r,overall:{...overall,overview:'client forged'}},0);expect(retained.overall?.overview).toBe('server summary');
 const next=await voiceAttempt(uid,retained);const added=await api.save(uid,{...retained,attempts:[first,next]},0);expect(added.overall).toBeUndefined();
});
it('raw practice audio cannot be fetched by another owner or for another report',async()=>{
 const uid=await account(),other=await account(),api=practice(),media=new CollaborationMediaService({db:database} as unknown as DatabaseService,service(),config);
 const r=await api.save(uid,reportSeed(),0),a=await voiceAttempt(uid,r);
 await expect(media.readPracticeAudio(other,r.id,a.id)).rejects.toThrow('原始录音不存在');
 await expect(media.readPracticeAudio(uid,randomUUID(),a.id)).rejects.toThrow('原始录音不存在');
});

it('reuses concurrent analysis operations, allows released retries and new AI generations, and deletes replay copies',async()=>{
 const uid=await account(),api=practice(),r=await api.save(uid,reportSeed(),0);
 const operation=(key:string,generation=0)=>(api as unknown as {reviewOperation:(u:string,id:string,key:string,generation:number)=>Promise<string>}).reviewOperation(uid,r.id,key,generation);
 const [first,duplicate]=await Promise.all([operation('attempt:a'),operation('attempt:a')]);expect(first).toBe(duplicate);
 expect(await api.get(uid,r.id)).not.toHaveProperty('reviewOperations');
 await api.save(uid,r,0);expect(await operation('attempt:a')).toBe(first);
 const benefits=new PersistentCommerceBenefitsService();
 const reserve=(operationId:string)=>database.transaction(async tx=>{
  await benefits.grantFreeTrial(tx,{accountId:uid,externalEligibilityClaimed:true,grantedAt:new Date()});
  await benefits.reserveAiPoints(tx,{environment:'production',accountId:uid,operationId,capability:'opi_refinement',requestDigest:'test',reservedAt:new Date()});
 });
 await reserve(first);
 await database.transaction(tx=>benefits.releaseAiPoints(tx,{environment:'production',accountId:uid,operationId:first,failureCode:'test_failure',releasedAt:new Date()}));
 const retry=await operation('attempt:a');expect(retry).not.toBe(first);
 await reserve(retry);
 await database.transaction(tx=>benefits.settleAiPoints(tx,{environment:'production',accountId:uid,operationId:retry,result:{private:'analysis'},settledAt:new Date()}));
 await database.update(schema.accounts).set({aiResultGeneration:1}).where(eq(schema.accounts.id,uid));
 expect(await operation('attempt:a',1)).not.toBe(retry);
 await api.remove(uid,r.id);
 const [removed]=await database.select().from(schema.aiPointReservations).where(eq(schema.aiPointReservations.operationId,retry));expect(removed!.resultPayload).toBeNull();expect(removed!.resultDeletedAt).toBeTruthy();
});

it('counts only regular lessons and preserves typed lesson history and ignores retired homework deadlines',async()=>{
 const {s,student,teacher}=await pair(),r=records();
 const base={studentId:student,date:'2026-01-01',start:'10:00',end:'11:00',number:1,score:2,comment:'评语',note:'内部'};
 const regular=await s.lesson(teacher,{...base,id:randomUUID()});
 const observation=await s.lesson(teacher,{...base,id:randomUUID(),lessonType:'observation'});
 await s.lesson(teacher,{...base,id:randomUUID(),lessonType:'test'});
 expect((await s.dashboard(student)).dossiers?.[0]?.completedLessons).toBe(1);
 expect((await r.adminDashboard()).profiles.find(p=>p.userId===student)?.dossier?.completedLessons).toBe(1);
 await r.editItem(teacher,observation.id,{...base,id:observation.id,lessonType:'regular'});
 expect((await s.dashboard(student)).dossiers?.[0]?.completedLessons).toBe(2);
 expect((await s.dashboard(student)).items.find(i=>i.id===regular.id)?.data.score).toBeUndefined();
 const h=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'截止测试',tasks:['一项'],dueAt:'2026-12-10T12:00:00Z'});
 if('items' in h)throw new Error('single');expect(h.data.dueAt).toBeUndefined();
 await r.editItem(teacher,h.id,{kind:'requirements',title:h.title,tasks:h.data.tasks!.map(t=>({id:t.id,text:t.text})),dueAt:''});
 expect((await s.dashboard(student)).items.find(i=>i.id===h.id)?.data.dueAt).toBeUndefined();
 await expect(r.updateLearning(teacher,student,{kind:'exam',time:'2月',date:'2026-02-30',passed:false})).rejects.toThrow();
});
it('retains blank contact and an unassigned imported dossier, with one-time initial teacher assignment',async()=>{
 const student=await account(),teacher=await account(),other=await account(),admin=await administrator(),r=records(),s=service();
 await database.insert(schema.teachingProfiles).values([{userId:student,name:'张天禹',role:'student',status:'approved',phone:'',inviteCode:randomUUID(),dossier:{...dossierInput,learningSummary:'仅内部',alertsPausedUntil:'2027-01-01'}},{userId:teacher,name:'Teacher',role:'teacher',status:'approved',phone:'',inviteCode:randomUUID()},{userId:other,name:'Other',role:'teacher',status:'approved',phone:'',inviteCode:randomUUID()}]);
 const own=(await s.dashboard(student)).dossiers?.[0];expect(own?.phone).toBe('');expect(own?.learningSummary).toBe('');expect(own?.alertsPausedUntil).toBeUndefined();
 expect((await s.dashboard(other)).dossiers).toEqual([]);
 await r.updateDossier(student,{name:'张天禹',phone:'',teacherId:teacher,dossier:{...dossierInput,nameInitials:'ZTY',enrolledAt:'2026-07-18'}},admin,randomUUID());
 expect((await s.dashboard(student)).dossiers?.[0]?.studentNumber).toBe('ZTY20260718');
 await expect(r.updateDossier(student,{name:'张天禹',phone:'',teacherId:other,dossier:dossierInput},admin,randomUUID())).rejects.toThrow('不可更换');
});
it('persists administrator alert settings with stale-update protection and audit',async()=>{
 const r=records(),admin=await administrator(),initial=await r.alerts();
 await r.saveAlertRules({rules:{...initial.rules,exam:{enabled:true,days:7}},revision:initial.revision},admin,randomUUID());
 const updated=await r.alerts();expect(updated.rules.exam.days).toBe(7);expect(updated.revision).toBe(initial.revision+1);
 await expect(r.saveAlertRules({rules:initial.rules,revision:initial.revision},admin,randomUUID())).rejects.toThrow('规则已更新');
 expect((await r.adminDashboard()).audit.some(a=>a.action==='teaching.alert_rules')).toBe(true);
});

it('accumulates only the owner’s practice call segments and derives legacy answer duration without mutating history', async () => {
 const uid = await account(), other = await account(), api = practice();
 const report = await api.save(uid, { ...reportSeed(), duration: { kind: 'call', millis: 999999 } }, 0);
 expect(report.duration).toBeUndefined();
 await api.assertOpen(uid, report.id);
 await expect(api.assertOpen(other, report.id)).rejects.toThrow();
 await api.recordDuration(other, report.id, 999999);
 await Promise.all([api.recordDuration(uid, report.id, 22000), api.recordDuration(uid, report.id, 3000)]);
 const ended = await api.save(uid, { ...report, endedAt: new Date().toISOString() }, 0);
 expect(ended.duration).toEqual({ kind: 'call', millis: 25000 });
 await expect(api.assertOpen(uid, report.id)).rejects.toThrow();
 const legacy = await api.save(uid, reportSeed(), 0);
 const first = await voiceAttempt(uid, legacy);
 await voiceAttempt(uid, legacy);
 await api.save(uid, { ...legacy, attempts: [first], endedAt: new Date().toISOString() }, 0);
 const historical = await api.get(uid, legacy.id);
 expect(historical.duration).toEqual({ kind: 'answers', millis: 1000 });
 expect((await api.list(uid)).find(r => r.id === legacy.id)?.duration).toEqual(historical.duration);
 const [stored] = await database.select().from(schema.voicePracticeReports).where(eq(schema.voicePracticeReports.id, legacy.id));
 expect(stored!.data).not.toHaveProperty('duration');
});

it.each(['ai-learning-privacy-v4', 'ai-learning-privacy-v5'])('binds both practice POSTs to the requesting client with an account grant of %s', async (policyVersion) => {
 const uid=await account();
 const dimensions=Object.fromEntries(['pronunciation','structure','vocabulary','fluency','comprehension','interactions'].map(key=>[key,{description:'表达基本连贯。',suggestion:'保持完整表达。',evidence:'limited'}]));
 const analysis={version:5,audioEvidence:{status:'reviewed'},dimensions,content:'',language:'',organization:'',corrected:'Answer',polished:'Answer'};
 const legacy = policyVersion === 'ai-learning-privacy-v4';
 const version = legacy ? 4 : 5;
 const ai={admitOperation:vi.fn(async()=>({policyVersion})),practiceReview:vi.fn(async()=>({...analysis,version})),practiceOverall:vi.fn(async()=>({version,overview:'本轮总评',dimensions,attemptIds:[]}))};
 const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,service(),config);
 const read=vi.spyOn(media,'readPracticeAudio').mockResolvedValue({bytes:Buffer.from('audio'),mimeType:'audio/wav'});
 const api=new VoicePracticeService({db:database} as unknown as DatabaseService,media,ai as unknown as AiService);
 let r=await api.save(uid,reportSeed(),0);const a=await voiceAttempt(uid,r);r=await api.save(uid,{...r,attempts:[a],endedAt:new Date().toISOString()},0);
 await database.update(schema.voicePracticeReports).set({data:{...r,attempts:[{...a,analysis:{...analysis,version:3}}],overall:{overview:'旧听音结论',dimensions,attemptIds:[a.id]}}}).where(eq(schema.voicePracticeReports.id,r.id));
 const controller = new VoicePracticeController(api, {
   assertEnvironmentAuthorized: vi.fn(async () => undefined),
 } as unknown as ContentAccessService, media);
 const request = { id: randomUUID(), user: { id: uid }, auth: { sessionId: randomUUID() } } as unknown as AuthenticatedRequest;
 const v5 = { policyVersion: 'ai-learning-privacy-v5' };
 const matching = legacy ? undefined : v5;
 const other = legacy ? v5 : undefined;
 const analyze = (body?: unknown) => controller.analyze(request, r.id, a.id, 'production', body);
 const summarize = (body?: unknown) => controller.summarize(request, r.id, 'production', body);
 await expect(analyze({ policyVersion: 'unknown' })).rejects.toMatchObject({ status: 400 });
 await expect(analyze(other)).rejects.toMatchObject({ status: 428 });
 expect(read).not.toHaveBeenCalled();
 expect(ai.practiceReview).not.toHaveBeenCalled();
 await analyze(matching);
 const updated = await api.get(uid, r.id);
 expect(updated.attempts[0]!.analysis?.version).toBe(version);
 expect(updated.overall).toBeUndefined();
 expect(ai.practiceReview).toHaveBeenCalledWith(uid, request.id, expect.objectContaining(
   legacy ? { answer: a.transcript } : { audio: expect.any(Object) }
 ), { policyVersion }, expect.any(String));
 if (!legacy) expect(read).toHaveBeenCalledWith(uid, r.id, a.mediaId);
 await analyze(other);
 expect(ai.practiceReview).toHaveBeenCalledTimes(1);
 expect(read).toHaveBeenCalledTimes(legacy ? 0 : 1);
 await expect(summarize({ policyVersion: null })).rejects.toMatchObject({ status: 400 });
 await expect(summarize(other)).rejects.toMatchObject({ status: 428 });
 expect(ai.practiceOverall).not.toHaveBeenCalled();
 await summarize(matching);
 expect((await api.get(uid,r.id)).overall?.version).toBe(version);
 await summarize(other);
 expect(ai.practiceOverall).toHaveBeenCalledTimes(1);
 expect(ai.admitOperation).toHaveBeenCalledTimes(4);
});

it('creates direct text/voice questions without a bank snapshot and protects teacher/media ownership',async()=>{
 const {s,student,teacher}=await pair();
 const id=randomUUID(),request={id,teacherId:teacher,message:{id:randomUUID(),text:'如何制定复习计划？每天一小时。',mediaIds:[]}};
 const question=await s.createQuestion(student,request);
 expect(question.title).toBe('如何制定复习计划');expect(question.data.question).toBeUndefined();expect(question.unread).toBe(false);
 expect(await s.createQuestion(student,request)).toEqual(question);
 expect((await s.dashboard(teacher)).items.find(i=>i.id===id)?.unread).toBe(true);
 expect(await database.select().from(schema.teachingSnapshots).where(eq(schema.teachingSnapshots.studentId,student))).toEqual([]);
 await expect(s.createQuestion(teacher,request)).rejects.toThrow();
 await expect(s.createQuestion(student,{...request,id:randomUUID(),teacherId:(await pair()).teacher})).rejects.toThrow();
 await expect(s.createQuestion(student,{...request,id:randomUUID(),message:{id:randomUUID(),text:'',mediaIds:[]}})).rejects.toThrow();
 await expect(s.createQuestion(student,{...request,id:randomUUID(),message:{id:randomUUID(),text:'',mediaIds:[randomUUID()]}})).rejects.toThrow();
 await s.message(teacher,id,{id:randomUUID(),text:'先复习听力。',mediaIds:[]});
 const followup=await s.message(student,id,{id:randomUUID(),text:'每天多久？',mediaIds:[]});
 expect(followup.status).toBe('pending');expect(followup.data.question).toBeUndefined();
 const mediaId=randomUUID();await database.insert(schema.collaborationMedia).values({id:mediaId,userId:student,objectKey:'immutable/direct-question.wav',mimeType:'audio/wav',name:'语音提问',byteSize:100,durationMillis:1000});
 const voice=await s.createQuestion(student,{id:randomUUID(),teacherId:teacher,message:{id:randomUUID(),text:'',mediaIds:[mediaId]}});
 expect(voice.title).toBe('语音提问');expect(voice.data.messages![0]!.mediaIds).toEqual([mediaId]);expect(voice.data.question).toBeUndefined();
});
it('keeps unread revision per recipient, does not clear newer replies, and leaves business status and order intact',async()=>{
 const {s,student,teacher}=await pair(),other=await pair();
 const q=await s.createQuestion(student,{id:randomUUID(),teacherId:teacher,message:{id:randomUUID(),text:'复习建议',mediaIds:[]}});
 const item=async(uid:string)=>(await s.dashboard(uid)).items.find(i=>i.id===q.id)!;
 expect((await item(teacher)).unreadVersion).toBe(1);
 await expect(s.markRead(other.teacher,q.id,{version:1})).rejects.toThrow();
 await expect(s.markRead(teacher,q.id,{version:999})).rejects.toThrow();
 await s.message(student,q.id,{id:randomUUID(),text:'再补充一下',mediaIds:[]});
 await s.markRead(teacher,q.id,{version:1});expect((await item(teacher)).unread).toBe(true);
 const before=await item(teacher);await s.markRead(teacher,q.id,{version:2});const after=await item(teacher);
 expect(after.unread).toBe(false);expect(after.updatedAt).toBe(before.updatedAt);expect(after.status).toBe('pending');
 expect(after.data.history).toEqual(before.data.history);expect(after.data).not.toHaveProperty('attention');
 const replyId=randomUUID();await s.message(teacher,q.id,{id:replyId,text:'老师回复',mediaIds:[]});
 expect((await item(student)).unread).toBe(true);expect((await item(teacher)).unread).toBe(false);
 await s.markRead(student,q.id,{version:1});
 await records().editItem(teacher,q.id,{kind:'message',message:{id:replyId,text:'修订建议',mediaIds:[]}});
 expect((await item(student)).unread).toBe(true);expect((await item(student)).unreadVersion).toBe(2);
 await records().editItem(teacher,q.id,{kind:'message',message:{id:replyId,text:'修订建议',mediaIds:[]}});
 expect((await item(student)).unreadVersion).toBe(2);
 await expect(records().editItem(student,q.id,{kind:'message',message:{id:replyId,text:'冒充老师',mediaIds:[]}})).rejects.toThrow();
});
it('notifies new homework, partial submissions, edits and feedback without a deadline or self-notifications',async()=>{
 const {s,student,teacher}=await pair();
 const result=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'作业',tasks:['一','二'],dueAt:'2020-01-01T00:00:00Z'});if('items' in result)throw new Error('single');
 const id=result.id,item=async(uid:string)=>(await s.dashboard(uid)).items.find(i=>i.id===id)!;
 expect((await item(student)).unread).toBe(true);expect(result.data.dueAt).toBeUndefined();expect(result.unread).toBe(false);
 await s.markRead(student,id,{version:1});
 const submission={id:randomUUID(),text:'第一条',mediaIds:[]};await s.submitTask(student,id,result.data.tasks![0]!.id,submission);
 expect((await item(teacher)).unread).toBe(true);expect((await item(teacher)).status).toBe('pending');
 await s.markRead(teacher,id,{version:1});await s.submitTask(student,id,result.data.tasks![0]!.id,submission);
 expect((await item(teacher)).unread).toBe(false);
 await records().editItem(student,id,{kind:'submission',taskId:result.data.tasks![0]!.id,message:{...submission,text:'修改第一条'}});
 expect((await item(teacher)).unread).toBe(true);
 await s.message(teacher,id,{id:randomUUID(),text:'收到',mediaIds:[]});expect((await item(student)).unread).toBe(true);
 const old=await database.select().from(schema.teachingItems).where(eq(schema.teachingItems.id,id));
 expect(old[0]!.data).not.toHaveProperty('dueAt');
});
it('retains historical items without marking them new, and includes unread work beyond the recent page',async()=>{
 const {s,student,teacher}=await pair();
 const old={id:randomUUID(),studentId:student,teacherId:teacher,kind:'question',status:'pending',title:'历史问题',data:{messages:[]},updatedAt:new Date('2000-01-01T00:00:00Z')};
 await database.insert(schema.teachingItems).values(old);
 expect((await s.dashboard(teacher)).items.find(i=>i.id===old.id)?.unread).toBe(false);
 await s.message(student,old.id,{id:randomUUID(),text:'新追问',mediaIds:[]});
 await database.update(schema.teachingItems).set({updatedAt:new Date('2000-01-01T00:00:00Z')}).where(eq(schema.teachingItems.id,old.id));
 await database.insert(schema.teachingItems).values(Array.from({length:501},()=>({...old,id:randomUUID(),updatedAt:new Date()})));
 expect((await s.dashboard(teacher)).items.find(i=>i.id===old.id)?.unread).toBe(true);
});

it('keeps testing provenance in admin profiles without exposing it in student or teacher dossiers',async()=>{
 const {s,student,teacher}=await pair(),r=records();
 const [before]=await database.select().from(schema.teachingProfiles).where(eq(schema.teachingProfiles.userId,student));
 const testing={virtualStudent:true,enrollmentSupplementedAt:'2026-12-06',originalStudentNumber:'L待补日期'};
 await database.update(schema.teachingProfiles).set({dossier:{...before!.dossier as object,testing}}).where(eq(schema.teachingProfiles.userId,student));
 expect((await r.adminDashboard()).profiles.find(p=>p.userId===student)?.testing).toEqual(testing);
 for(const uid of [student,teacher]){
  const view=await s.dashboard(uid);
  expect(JSON.stringify(view.dossiers)).not.toContain('enrollmentSupplementedAt');
  expect(view.dossiers?.find(d=>d.studentId===student)?.studentId).toBe(student);
 }
 expect((await database.select().from(schema.teachingProfiles).where(eq(schema.teachingProfiles.userId,student)))[0]!.inviteCode).toBe(before!.inviteCode);
});

it('suspends and restores teaching access from admin without deleting learning history or allowing self-reactivation',async()=>{
 const {s,student,teacher}=await pair(),r=records(),adminId=await administrator();
 const homework=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'保留的作业',tasks:['练习']});
 const before=await database.select().from(schema.teachingItems).where(eq(schema.teachingItems.id,homework.id));
 const links=await database.select().from(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student));
 await r.setAccess(student,{enabled:false,reason:'暂停教学服务'},adminId,randomUUID());
 expect((await s.dashboard(student)).profile).toMatchObject({status:'rejected',accessSuspended:true});
 await expect(s.profile(student,'student')).rejects.toThrow();
 await expect(s.apply(student,{role:'student',name:'Student',phone:'12345678900'})).rejects.toThrow('管理员恢复');
 expect(await database.select().from(schema.teachingItems).where(eq(schema.teachingItems.id,homework.id))).toEqual(before);
 expect(await database.select().from(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student))).toEqual(links);
 await r.setAccess(student,{enabled:true,reason:'恢复教学服务'},adminId,randomUUID());
 expect((await s.dashboard(student)).profile).toMatchObject({status:'approved',accessSuspended:false});
 expect((await s.dashboard(student)).items.some(i=>i.id===homework.id)).toBe(true);
 const pending=await account();await s.apply(pending,{role:'student',name:'Pending',phone:'12345678900'});
 await expect(r.setAccess(pending,{enabled:true,reason:'绕过审核'},adminId,randomUUID())).rejects.toThrow('申请审核');
 const audit=await database.select().from(schema.opsAuditEvents).where(eq(schema.opsAuditEvents.targetId,student));
 expect(audit.filter(row=>row.action==='teaching.access')).toHaveLength(2);
});

it('T06 merges independent marks, rejects stale generations and invalid or cross-account uploads',async()=>{
  const {s,student,teacher}=await pair();
  const mark=(understood:boolean,offset:number)=>({understood,updatedAt:new Date(Date.now()+offset).toISOString()});
  const original=mark(true,-2000);
  const input={accountId:student,dataGeneration:0,marks:{'frequency-0':original}};
  await s.syncTraining(student,input);
  const merged=await s.syncTraining(student,{...input,marks:{'frequency-0':mark(false,-6000),'phrases-224':mark(false,-1000)}});
  expect(merged.marks).toEqual({'frequency-0':original,'phrases-224':expect.objectContaining({understood:false})});
  await expect(s.syncTraining(teacher,input)).rejects.toThrow();
  await expect(s.syncTraining(student,{...input,marks:{'runway-36':mark(false,0)}})).rejects.toThrow();
  await expect(s.syncTraining(student,{...input,marks:{'runway-1':mark(false,120000)}})).rejects.toThrow();
  const sync=new SyncService({db:database} as unknown as DatabaseService,{} as VocabularyLiveService);
  await expect(sync.push(student,{mutations:[{
    mutationId:randomUUID(),kind:'document',payload:{documentKey:'teaching-training-v1',document:{},version:2,updatedAt:new Date().toISOString()},
  }]})).rejects.toThrow('reserved_document_key');
  await sync.clearLearningData(student,{confirmation:'清除学习数据',idempotencyKey:randomUUID()});
  await expect(s.syncTraining(student,input)).rejects.toThrow();
  expect((await s.syncTraining(student,{...input,dataGeneration:1,marks:{}})).marks).toEqual({});
});

it('T07 keeps legacy consent inert and marks private without a sharing API',async()=>{
  const {s,student,teacher}=await pair();
  const marks={'frequency-1':{understood:false,updatedAt:new Date().toISOString()}};
  await database.insert(schema.userDocuments).values({userId:student,documentKey:'teaching-training-v1',
    payload:{marks,consent:{teacherId:teacher,linkedAt:new Date().toISOString()}}});
  expect(s).not.toHaveProperty('trainingSharing');
  expect(s).not.toHaveProperty('setTrainingSharing');
  expect(await s.syncTraining(student,{accountId:student,dataGeneration:0,marks:{}})).toEqual({marks,refresh:false});
  expect(JSON.stringify(await s.dashboard(teacher))).not.toContain('frequency-1');
});

it('T08 rejects new linked tasks, keeps legacy homework readable and accepts manual work',async()=>{
  const {s,teacher,student}=await pair();
  const input={id:randomUUID(),studentId:student,title:'专项练习',tasks:['两道跑道听辨']};
  const training={topicId:'runway',count:1};
  await expect(s.homework(teacher,{...input,trainings:[training]})).rejects.toThrow();
  const hw=await s.homework(teacher,{...input,trainings:[null]});
  const task=hw.data.tasks![0]!;
  expect(task).not.toHaveProperty('training');
  await database.update(schema.teachingItems).set({data:{...hw.data,tasks:[{...task,training}]}}).where(eq(schema.teachingItems.id,hw.id));
  await s.syncTraining(student,{accountId:student,dataGeneration:0,marks:{'runway-0':{understood:true,updatedAt:new Date().toISOString()}}});
  for (const viewer of [student,teacher]) {
    const row=(await s.dashboard(viewer)).items.find(i=>i.id===hw.id)!;
    expect(row.data.tasks).toEqual([task]);
    expect(row.status).toBe('pending');
  }
  const id=randomUUID();
  await s.submitTask(student,hw.id,task.id,{id,text:'手动作答'});
  await records().editItem(student,hw.id,{kind:'submission',taskId:task.id,message:{id,text:'补充说明'}});
  const updated=(await s.dashboard(teacher)).items.find(i=>i.id===hw.id)!;
  expect(updated.data.tasks![0]!.submissions[0]!.text).toBe('补充说明');
  expect(updated.data.history?.at(-1)?.data.tasks).toMatchObject([{id:task.id,submissions:[{text:'手动作答'}]}]);
  expect(updated.data.history?.at(-1)?.data.tasks).not.toHaveProperty('0.training');
});

it('F07 limits the student to their own exam, keeps failed results and does not graduate a passing student', async () => {
  const { s, student, teacher } = await pair(), r = records(), other = await pair(), admin = await administrator();
  const exam = {kind:'exam-status', choice:'scheduled', date:'2025-03-01', passDate:'', revision:''};
  for (const patch of [{ date:'' }, {date:'2025-02-29'}, { graduated:true }, { historicalLessons:5 }, { learningSummary:'X' }, { choice:'passed',passDate:'2025-02-28' }]) {
    await expect(r.updateLearning(student,student,{...exam,...patch})).rejects.toThrow();
  }
  for (const actor of [other.student,other.teacher]) await expect(r.updateLearning(actor,student,exam)).rejects.toThrow();
  await r.updateLearning(student,student,exam);
  const read = async (id: string) => (await s.dashboard(id)).dossiers![0]!;
  const scheduled = await read(teacher);
  expect(scheduled.examDate).toBe(exam.date);
  await expect(r.updateLearning(teacher,student,exam)).rejects.toThrow('考试信息已更新');
  await r.updateLearning(teacher,student,{...exam, choice:'failed', revision:scheduled.examRevision});
  const failed = await read(student);
  expect(failed).toMatchObject({examDate:'',examTime:'',examPassed:false,examResults:[{date:exam.date,result:'未通过'}]});
  const passed = {...exam,choice:'passed',revision:failed.examRevision,date:'2025-05-01',passDate:'2025-05-02'};
  await r.updateLearning(admin,student,passed,true);
  const latest = await read(student);
  expect(latest).toMatchObject({examPassed:true,graduated:false,passDate:'2025-05-02',examDate:'2025-05-01'});
  await r.updateLearning(student,student,{...passed,revision:latest.examRevision});
  expect((await read(teacher)).examResults).toHaveLength(2);
  await database.update(schema.teachingProfiles).set({status:'rejected'}).where(eq(schema.teachingProfiles.userId,student));
  await expect(r.updateLearning(student,student,{...exam,revision:(await read(teacher)).examRevision})).rejects.toThrow();
});

it('F01 F02 legacy phone formats and role retries remain stable while invalid contact edits fail',async()=>{
 const r=records(),s=service(),student=await account(),admin=await administrator();
 const body={role:'student',name:'A',phone:'+86 138-0000-0000'};
 for (const phone of ['','       ','--------','+86 123','abcdefg']) {
   await expect(s.apply(student,{...body,phone})).rejects.toThrow();
 }
 await expect(s.apply(student,{...body,name:' '})).rejects.toThrow();
 const both=await Promise.all([s.apply(student,body),s.apply(student,body)]);
 expect(both.map(p=>p.status)).toEqual(['pending','pending']);
 expect(both[0].applicationNote).toBe('');
 expect((await s.dashboard(student)).profile?.phone).toBe(body.phone);
 await expect(r.review(student,{decision:'rejected',reason:'请核对电话',phone:'-------'},admin,randomUUID())).rejects.toThrow();
 const {teacher}=await pair();
 await expect(r.updateDossier(teacher,{name:'Teacher',phone:'---   --'},admin,randomUUID())).rejects.toThrow();
});

it('F05 F11 F12 F14 blocks new teaching attachment URLs during suspension and restores only linked recipients',async()=>{
 const r=records(),{s,student,teacher}=await pair(),other=await pair(),admin=await administrator();
 const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);
 const upload=async(uid:string)=>media.upload(uid,{id:randomUUID(),name:'homework.txt',durationMillis:0,dataGeneration:0},Buffer.from('exercise'),'text/plain');
 const file=await upload(student),reply=await upload(teacher);
 const hw=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'书面',tasks:['练习']});
 const task=hw.data.tasks![0]!;
 const message={id:randomUUID(),mediaIds:[file.id]};
 await expect(media.get(teacher,file.id)).rejects.toThrow();
 await s.submitTask(student,hw.id,task.id,message);
 await s.message(teacher,hw.id,{id:randomUUID(),mediaIds:[reply.id]});
 await expect(media.get(other.teacher,file.id)).rejects.toThrow();
 for(const [viewer,id] of [[teacher,file.id],[student,reply.id]] as const){
   expect((await media.get(viewer,id)).id).toBe(id);
   await r.setAccess(viewer,{enabled:false,reason:'暂停'},admin,randomUUID());
   expect((await s.dashboard(viewer)).items).toEqual([]);
   await expect(media.get(viewer,id)).rejects.toThrow();
   await expect(upload(viewer)).rejects.toThrow();
   await r.setAccess(viewer,{enabled:true,reason:'恢复'},admin,randomUUID());
   expect((await media.get(viewer,id)).url).toContain('ttl=60');
 }
 await database.delete(schema.teachingLinks).where(eq(schema.teachingLinks.studentId,student));
 await expect(media.get(teacher,file.id)).rejects.toThrow();
 await expect(media.get(student,reply.id)).rejects.toThrow();
});

it('F11 F13 excludes private practice recordings from teaching homework and questions',async()=>{
 const {s,teacher,student}=await pair();
 const practiceAudio=await voiceAttempt(student,reportSeed());
 const hw=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'练习',tasks:['一']});
 const message={id:randomUUID(),mediaIds:[practiceAudio.id]};
 await expect(s.submitTask(student,hw.id,hw.data.tasks![0]!.id,message)).rejects.toThrow();
 await expect(s.createQuestion(student,{id:randomUUID(),teacherId:teacher,message})).rejects.toThrow();
 expect(JSON.stringify(await s.dashboard(teacher))).not.toContain(practiceAudio.id);
});

it('F05 F16 legacy suspended flag alone locks dashboards and editing without losing archived data',async()=>{
 const {s,teacher,student}=await pair(),r=records(),admin=await administrator();
 const hw=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'练习',tasks:['一']});
 await database.update(schema.teachingProfiles).set({dossier:{accessSuspended:true}}).where(eq(schema.teachingProfiles.userId,teacher));
 expect((await s.dashboard(teacher)).items).toEqual([]);
 await expect(s.message(teacher,hw.id,{id:randomUUID(),text:'收到'})).rejects.toThrow();
 await expect(r.editItem(teacher,hw.id,{kind:'requirements',title:'修订',tasks:[{id:hw.data.tasks![0]!.id,text:'一'}]})).rejects.toThrow();
 await r.setAccess(teacher,{enabled:true,reason:'恢复'},admin,randomUUID());
 expect((await s.dashboard(teacher)).items[0]?.id).toBe(hw.id);
});

it('F02 F03 F04 F08 F09 F16 retains legacy course and isolates same-name students, year boundary lessons and historical counts',async()=>{
 const {s,student,teacher}=await pair(),other=await account(),r=records(),admin=await administrator();
 const legacy={...dossierInput,course:'icao4',historicalLessons:15};
 await database.update(schema.teachingProfiles).set({dossier:legacy}).where(eq(schema.teachingProfiles.userId,student));
 const edit=(graduated:boolean,course=legacy.course)=>r.updateDossier(student,{name:'Student',phone:'12345678900',dossier:{...legacy,course,graduated}},admin,randomUUID());
 await edit(false);
 await expect(edit(false,'随意改名')).rejects.toThrow('从列表选择');
 await s.apply(other,{role:'student',name:'Student',phone:'12345678902'});
 await r.review(other,{decision:'approved',reason:'欢迎',teacherId:teacher,dossier:dossierInput},admin,randomUUID());
 expect(new Set((await s.dashboard(teacher)).dossiers?.filter(d=>d.name==='Student').map(d=>d.studentId))).toEqual(new Set([student,other]));
 const base={id:randomUUID(),studentId:student,date:'2025-12-31',start:'23:45',end:'00:15',number:1,score:4.5};
 for(const patch of [{score:-0.1},{score:5.1},{start:'24:00'},{date:'2025-02-29'},{end:base.start}]) await expect(s.lesson(teacher,{...base,...patch})).rejects.toThrow();
 const first=await s.lesson(teacher,base);
 expect(first.data.score).toBe(4.5);
 await expect(s.lesson(teacher,base)).rejects.toThrow('课程单已提交');
 await edit(false,dossierInput.course);
 await s.lesson(teacher,{...base,id:randomUUID(),start:'12:00',end:'13:00',number:2});
 expect((await s.dashboard(other)).items).toEqual([]);
 const read=async()=>(await s.dashboard(student)).dossiers![0]!;
 expect(await read()).toMatchObject({completedLessons:2,historicalLessons:15,course:dossierInput.course,graduated:false});
 await r.voidItem(first.id,admin,'重复',randomUUID());
 await edit(true,dossierInput.course);
 expect(await read()).toMatchObject({completedLessons:1,historicalLessons:15,graduated:true});
 await edit(false,dossierInput.course);
 expect(await read()).toMatchObject({completedLessons:1,historicalLessons:15,graduated:false});
});

it('F06 F07 serializes concurrent staff changes and refuses stale free-text exam writes after structured rescheduling',async()=>{
 const {s,student,teacher}=await pair(),admin=await administrator(),r=records();
 const updates=await Promise.allSettled([teacher,admin].map((actor,i)=>r.updateLearning(actor,student,{kind:'summary',previous:'',text:'内部信息'+i},i===1)));
 expect(updates.map(u=>u.status).sort()).toEqual(['fulfilled','rejected']);
 expect((await s.dashboard(teacher)).dossiers?.[0]?.learningHistory).toHaveLength(1);
 expect(JSON.stringify(await s.dashboard(student))).not.toContain('内部信息');
 const old={kind:'exam',time:'待定',passed:false};
 await r.updateLearning(teacher,student,old);
 const read=async()=>(await s.dashboard(student)).dossiers![0]!;
 expect((await read()).examTime).toBe(old.time);
 const exam={kind:'exam-status',choice:'scheduled',date:'2025-03-01',passDate:'',revision:''};
 await r.updateLearning(student,student,exam);
 await r.updateLearning(student,student,{...exam,date:'2025-03-02',revision:(await read()).examRevision});
 await expect(r.updateLearning(teacher,student,old)).rejects.toThrow('请更新客户端');
 expect((await read()).examDate).toBe('2025-03-02');
});

it('F10 F11 F12 T08 keeps multi-task homework retry-safe and requires a new review after supplemental work',async()=>{
 const {s,student,teacher}=await pair(),other=await pair(),r=records();
 const input={id:randomUUID(),studentId:student,title:'混合任务',tasks:['笔记','专项']};
 await expect(s.homework(teacher,{...input,tasks:Array<string>(31).fill('任务')})).rejects.toThrow();
 const hw=await s.homework(teacher,{...input,trainings:[null,null]});
 const task=hw.data.tasks![0]!;
 const audio=async(userId:string)=>{
  const id=randomUUID();
  await database.insert(schema.collaborationMedia).values({id,userId,objectKey:randomUUID(),mimeType:'audio/wav',name:'sample.wav',byteSize:100,durationMillis:1000});
  return id;
 };
 const [one,two,reply,foreign]=await Promise.all([audio(student),audio(student),audio(teacher),audio(other.student)]);
 const submit=(text:string,mediaIds:string[],id=randomUUID())=>s.submitTask(student,hw.id,task.id,{id,text,mediaIds});
 await expect(submit('  ',[])).rejects.toThrow();
 await expect(submit('内容',[foreign])).rejects.toThrow();
 await expect(submit('内容',Array<string>(11).fill(one))).rejects.toThrow();
 const key=randomUUID();
 const commits=await Promise.all([submit('笔记',[one,two],key),submit('笔记',[one,two],key)]);
 for(const item of commits){
   expect(item.status).toBe('pending');
   expect(item.data.tasks![0]!.submissions).toHaveLength(1);
 }
 await s.submitTask(student,hw.id,hw.data.tasks![1]!.id,{id:randomUUID(),text:'已完成'});
 const view=async(uid:string)=>(await s.dashboard(uid)).items.find(i=>i.id===hw.id)!;
 expect((await view(teacher)).status).toBe('submitted');
 const feedback={id:randomUUID(),text:'',mediaIds:[reply]};
 expect((await s.message(teacher,hw.id,feedback)).status).toBe('completed');
 expect((await submit('补交',[])).status).toBe('submitted');
 await r.editItem(teacher,hw.id,{kind:'feedback',message:{...feedback,text:'修订旧评语'}});
 const updated=await view(student);
 expect(updated.status).toBe('submitted');
 expect(updated.data.messages?.[0]).toMatchObject({text:'修订旧评语',mediaIds:[reply]});
 expect(updated.data.tasks![0]!.submissions).toHaveLength(2);
 expect((await s.message(teacher,hw.id,{id:randomUUID(),text:'再次批阅'})).status).toBe('completed');
});

it('F02 F03 returns the selected course for every package without private pricing or allowance fields', async()=>{
 const {teachingCourseNames}=await import('@icao/contracts/learning-collaboration');
 const {s,teacher}=await pair(),admin=await administrator(),r=records();
 expect(new Set(teachingCourseNames).size).toBe(9);
 for(const course of teachingCourseNames){
  const student=await account();
  await s.apply(student,{role:'student',name:'测试',phone:'12345678901'});
  await r.review(student,{decision:'approved',reason:'开通',teacherId:teacher,dossier:{...dossierInput,course,historicalLessonsPending:true}},admin,randomUUID());
  const dashboard=await s.dashboard(student);
  expect(dashboard.dossiers?.[0]).toMatchObject({course,historicalLessonsPending:true,enrolledAt:dossierInput.enrolledAt});
  expect(JSON.stringify(dashboard)).not.toMatch(/"(price|allowance|lessonLimit|package|mockTests|coursePrice)"|元\/|无限课时/);
 }
});

it('T06 T07 concurrent marks survive across devices independently of teacher suspension',async()=>{
 const {s,teacher,student}=await pair(),r=records(),admin=await administrator();
 const base={accountId:student,dataGeneration:0};
 const newer={understood:true,updatedAt:new Date(Date.now()-10).toISOString()};
 const older={understood:false,updatedAt:new Date(Date.now()-1000).toISOString()};
 await Promise.all([
  s.syncTraining(student,{...base,marks:{'frequency-0':older,'distance-2':older}}),
  s.syncTraining(student,{...base,marks:{'frequency-0':newer,'runway-2':newer}}),
 ]);
 expect((await s.syncTraining(student,{...base,marks:{}})).marks).toEqual({'frequency-0':newer,'distance-2':older,'runway-2':newer});
 await r.setAccess(teacher,{enabled:false,reason:'暂停教学'},admin,randomUUID());
 expect((await s.syncTraining(student,{...base,marks:{}})).marks['frequency-0']).toEqual(newer);
 await r.setAccess(teacher,{enabled:true,reason:'恢复教学'},admin,randomUUID());
});

it('F12 simultaneous teacher feedback and personal training writes stay independent',async()=>{
 const {s,student,teacher}=await pair();
 const work=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'作业',tasks:['一条']});
 await Promise.all([
   s.syncTraining(student,{accountId:student,dataGeneration:0,marks:{'distance-1':{understood:true,updatedAt:new Date().toISOString()}}}),
   s.message(teacher,work.id,{id:randomUUID(),text:'收到'})
 ]);
 const latest=(await s.dashboard(teacher)).items.find(i=>i.id===work.id)!;
 expect(latest.data.tasks![0]!.submissions).toEqual([]);
 expect(latest.data.messages).toHaveLength(1);
 expect(latest.status).toBe('pending');
});

it('F14 refuses access to retained whole-bank recordings once whole-bank sharing is off',async()=>{
 await publish();
 const {s,student,teacher}=await pair(),id=randomUUID();
 const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);
 await database.insert(schema.collaborationMedia).values({id,userId:student,objectKey:randomUUID(),mimeType:'audio/wav',name:'sample.wav',byteSize:100,durationMillis:1000,bankId:'listening',cardId:'card-0'});
 await s.sync(student,{teacherId:teacher});
 expect((await media.get(teacher,id)).id).toBe(id);
 await database.update(schema.teachingLinks).set({sharedAt:null}).where(eq(schema.teachingLinks.studentId,student));
 await expect(media.get(teacher,id)).rejects.toThrow('未共享');
 await expect(s.space(teacher,student,'listening')).rejects.toThrow('尚未开启');
 expect((await media.get(student,id)).id).toBe(id);
});

it('preserves lesson fields across 2.1.0 edits and never signs retired or foreign classroom images', async () => {
  const {s,student,teacher}=await pair(), other=await pair();
  const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);
  const base={id:randomUUID(),studentId:student,date:'2026-01-01',start:'14:00',end:'15:00',number:1,comment:'回顾',note:'内部'};
  const saveFile=async(uid:string,mimeType:string)=>{
    const id=randomUUID();
    await database.insert(schema.collaborationMedia).values({id,userId:uid,objectKey:'notes/'+id,mimeType,name:'课堂笔记',byteSize:200,durationMillis:0});
    return id;
  };
  const photo=await saveFile(teacher,'image/jpeg'), another=await saveFile(teacher,'image/png');
  const bad=[await saveFile(student,'image/png'),await saveFile(teacher,'application/pdf'),randomUUID()];
  for(const lessonImageIds of [...bad.map(id=>[id]),[photo,photo],Array.from({length:10},()=>randomUUID())]){
    await expect(s.lesson(teacher,{...base,lessonImageIds})).rejects.toThrow();
  }
  await expect(s.lesson(teacher,{...base,attitude:'未知'})).rejects.toThrow();
  await s.lesson(teacher,{...base,score:null,attitude:'优',effect:'良',lessonImageIds:[photo,another]});
  const read=async (uid:string)=>(await s.dashboard(uid)).items.find(i=>i.id===base.id)!.data;
  expect(await read(teacher)).not.toHaveProperty('score');
  expect(await read(student)).toMatchObject({comment:'回顾',lessonImageIds:[photo,another]});
  for (const key of ['attitude','effect','note','history','score']) expect(await read(student)).not.toHaveProperty(key);
  expect((await media.get(student,photo)).id).toBe(photo);
  await database.insert(schema.teachingLinks).values({studentId:other.student,teacherId:teacher});
  await expect(media.get(other.student,photo)).rejects.toThrow('未共享');
  const r=records();
  await r.editItem(teacher,base.id,{...base,score:0});
  expect(await read(teacher)).toMatchObject({score:0,attitude:'优',effect:'良',lessonImageIds:[photo,another]});
  await expect(r.editItem(teacher,base.id,{...base,lessonImageIds:[bad[0]]})).rejects.toThrow();
  await r.editItem(teacher,base.id,{...base,score:null,attitude:null,effect:null,lessonImageIds:[]});
  const data=await read(teacher);
  expect(data.history?.at(-1)?.data.score).toBe(0);
  for (const key of ['score','attitude','effect']) expect(data).not.toHaveProperty(key);
  expect((await read(student)).lessonImageIds).toEqual([]);
  await expect(media.get(student,photo)).rejects.toThrow('未共享');
  const empty = await s.lesson(teacher,{...base,id:randomUUID(),number:2});
  expect(empty.data.score).toBeUndefined();
});

it('keeps revisions of photo homework and teacher corrections separate and readable only by participants',async()=>{
  const {s,teacher,student}=await pair(),other=await pair();
  const media=new CollaborationMediaService({db:database} as unknown as DatabaseService,s,config);
  const hw=await s.homework(teacher,{id:randomUUID(),studentId:student,title:'练习',tasks:['手写']});
  const taskId=hw.data.tasks![0]!.id;
  const upload=async(uid:string)=>(await media.upload(uid,{id:randomUUID(),name:'photo.jpg',durationMillis:0,dataGeneration:0},Buffer.from([255,216,255,224]),'image/jpeg')).id;
  const photos=[await upload(student),await upload(student)], marked=await upload(teacher);
  await s.submitTask(student,hw.id,taskId,{id:randomUUID(),mediaIds:photos});
  await expect(s.message(teacher,hw.id,{id:randomUUID(),mediaIds:photos})).rejects.toThrow();
  const correction={id:randomUUID(),mediaIds:[marked]};
  await s.message(teacher,hw.id,correction);
  await s.message(teacher,hw.id,correction);
  expect((await media.get(student,marked)).id).toBe(marked);
  await expect(media.get(other.student,marked)).rejects.toThrow();
  const revised=await s.submitTask(student,hw.id,taskId,{id:randomUUID(),text:'补交',mediaIds:[await upload(student)]});
  expect(revised.data.tasks![0]!.submissions.map(m=>m.mediaIds)[0]).toEqual(photos);
  expect(revised.data.tasks![0]!.submissions).toHaveLength(2);
  expect(revised.data.messages).toHaveLength(1);
  expect(revised.data.messages![0]!.mediaIds).toEqual([marked]);
});

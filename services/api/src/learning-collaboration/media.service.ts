import { ResourceService } from '../resource/resource.service';
import type { CollaborationQuestion } from '@icao/contracts/learning-collaboration';
import type { BankSnapshot } from './snapshot';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import { and, eq, or, sql, desc } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { API_CONFIG, type ApiConfig } from '../config';
import { accounts, collaborationMediaCleanup, collaborationMedia, teachingItems, teachingSnapshots, teachingLinks, voicePracticeReports } from '../database/schema';
import { CollaborationService } from './collaboration.service';
import { resolveAsrAudioFormat } from '../ai/asr-audio-storage.service';
const BUCKET='learning-recordings';
function hasWavSamples(bytes:Buffer){
 if(bytes.length<44||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE'||bytes.readUInt32LE(4)+8>bytes.length)return false;
 let format=false,samples=false;
 for(let at=12;at+8<=bytes.length;){const size=bytes.readUInt32LE(at+4),end=at+8+size;if(end>bytes.length)return false;
  const kind=bytes.toString('ascii',at,at+4);
  if(kind==='fmt '&&size>=16){const encoding=bytes.readUInt16LE(at+8),channels=bytes.readUInt16LE(at+10),rate=bytes.readUInt32LE(at+12),bits=bytes.readUInt16LE(at+22);format=[1,3,65534].includes(encoding)&&channels>=1&&channels<=2&&rate>=8000&&rate<=192000&&[8,16,24,32].includes(bits);}
  if(kind==='data'&&size>0)samples=true;at=end+(size%2);
 }return format&&samples;
}
function hasMp4Audio(bytes:Buffer){
 let ftyp=false,mdat=false,moov=false;
 for(let at=0;at+8<=bytes.length;){let size=bytes.readUInt32BE(at),header=8;if(size===1){if(at+16>bytes.length)return false;const large=bytes.readBigUInt64BE(at+8);if(large>BigInt(Number.MAX_SAFE_INTEGER))return false;size=Number(large);header=16;}if(size===0)size=bytes.length-at;if(size<header||at+size>bytes.length)return false;
  const type=bytes.toString('ascii',at+4,at+8);if(type==='ftyp')ftyp=true;if(type==='mdat'&&size>header)mdat=true;if(type==='moov'&&bytes.subarray(at+header,at+size).includes(Buffer.from('soun')))moov=true;at+=size;
 }return ftyp&&mdat&&moov;
}
export function validateCollaborationAudio(bytes:Buffer,mime:string){
  let format:ReturnType<typeof resolveAsrAudioFormat>;try{format=resolveAsrAudioFormat(mime);}catch{throw new BadRequestException('录音格式不支持');}
  const {contentType,extension}=format;
  if(bytes.length<64||bytes.length>32*1024*1024)throw new BadRequestException('录音文件无效');
  const valid=(contentType==='audio/wav'&&hasWavSamples(bytes))
    ||(['audio/mp4','audio/m4a'].includes(contentType)&&hasMp4Audio(bytes))
    ||(contentType==='audio/webm'&&bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))&&bytes.includes(Buffer.from('OpusHead')))
    ||(contentType==='audio/ogg'&&bytes.toString('ascii',0,4)==='OggS'&&(bytes.includes(Buffer.from('OpusHead'))||bytes.includes(Buffer.from('vorbis'))));
  if(!valid)throw new BadRequestException('录音文件无效');return {contentType,extension};
}
export function validateTeachingFile(bytes:Buffer,mime:string){
  if(!bytes.length||bytes.length>32*1024*1024)throw new BadRequestException('附件不能超过 32 MB');
  const types:Record<string,[string,(b:Buffer)=>boolean]>={
    'image/png':['png',b=>b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))],
    'image/jpeg':['jpg',b=>b[0]===255&&b[1]===216&&b[2]===255],
    'image/webp':['webp',b=>b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'],
    'application/pdf':['pdf',b=>b.toString('ascii',0,5)==='%PDF-'],
    'text/plain':['txt',b=>!b.includes(0)],
    'application/zip':['zip',b=>b[0]===80&&b[1]===75],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document':['docx',b=>b[0]===80&&b[1]===75],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['xlsx',b=>b[0]===80&&b[1]===75],
  };
  const t=types[mime];if(!t||!t[1](bytes))throw new BadRequestException('支持 JPG、PNG、WebP、PDF、TXT、DOCX、XLSX 和 ZIP 文件');
  return {contentType:mime,extension:t[0]};
}
@Injectable()
export class CollaborationMediaService implements OnModuleInit,OnModuleDestroy {
  private cleanupTimer?:ReturnType<typeof setInterval>;
  private activeUploads = 0;
  private readonly logger=new Logger(CollaborationMediaService.name);
  private readonly storage; private ready?:Promise<void>;
  constructor(private readonly database:DatabaseService,private readonly collaboration:CollaborationService,@Inject(API_CONFIG) private readonly config:ApiConfig,private readonly resources?:ResourceService){
    this.storage=createClient(config.supabaseUrl,config.supabaseSecretKey,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},global:{fetch:(url,init)=>fetch(url,{...init,signal:init?.signal?AbortSignal.any([init.signal,AbortSignal.timeout(10_000)]):AbortSignal.timeout(10_000)})}});
  }
  /** Admit before multipart buffering. Both media routes share this owner; never
   * queue full recordings or occupy all five DB connections with slow storage. */
  async withUploadSlot<T>(work: () => Promise<T>): Promise<T> {
    if (this.activeUploads >= 2) throw new ServiceUnavailableException('media_upload_busy');
    this.activeUploads++;
    try { return await work(); } finally { this.activeUploads--; }
  }
  onModuleInit(){const run=()=>{void this.cleanupPending().catch(()=>this.logger.warn('collaboration_media_cleanup_retry'));};run();this.cleanupTimer=setInterval(run,60000);this.cleanupTimer.unref();}
  onModuleDestroy(){if(this.cleanupTimer)clearInterval(this.cleanupTimer);}
  async cleanupPending(){
    return this.database.db.transaction(async tx=>{const rows=await tx.select().from(collaborationMediaCleanup).limit(100).for('update',{skipLocked:true});
      if(!rows.length)return 0;const result=await this.storage.storage.from(BUCKET).remove(rows.map(r=>r.objectKey));if(result.error)throw new Error('collaboration_media_cleanup_failed');
      for(const row of rows)await tx.delete(collaborationMediaCleanup).where(eq(collaborationMediaCleanup.objectKey,row.objectKey));return rows.length;
    });
  }
  async resource(uid:string,studentId:string,bankId:string,cardId:string,path:string){
    return this.database.db.transaction(async tx=>{
      const profile=await this.collaboration.profile(uid,undefined,tx);const self=uid===studentId;
      if(!self&&profile.role!=='teacher')throw new ForbiddenException();
      const links=await tx.select().from(teachingLinks).where(and(eq(teachingLinks.studentId,studentId),self?undefined:eq(teachingLinks.teacherId,uid))).for('update');
      if(!links.length)throw new ForbiddenException('未关联此学生');
      const rows=await tx.select().from(teachingSnapshots).where(and(eq(teachingSnapshots.studentId,studentId),self?undefined:eq(teachingSnapshots.teacherId,uid),eq(teachingSnapshots.bankId,bankId)));
      let question:CollaborationQuestion|undefined;
      for(const row of rows){if(!links.some(link=>link.teacherId===row.teacherId&&(row.cardId!=='__bank__'||link.sharedAt)))continue;
        if(row.cardId===cardId){question=row.data as CollaborationQuestion;break;}
        if(row.cardId==='__bank__')question=(row.data as BankSnapshot).questions.find(q=>q.cardId===cardId)??question;
      }
      const allowed=question?[question.audio,question.image,...question.materials?.map(m=>m.image)??[]]:[];
      const checksum=question?.resourceChecksums?.[path];
      if(!allowed.includes(path)||!checksum)throw new NotFoundException('未共享此题目资源');
      if(!this.resources)throw new ServiceUnavailableException('资源服务未就绪');
      return this.resources.resolveSharedSnapshot(path,checksum);
    });
  }
  private ensureBucket(){
    if(!this.ready)this.ready=(async()=>{const found=await this.storage.storage.getBucket(BUCKET);if(found.data){if(found.data.public)throw new ServiceUnavailableException('录音存储权限需要修正');return;}
      const result=await this.storage.storage.createBucket(BUCKET,{public:false,fileSizeLimit:32*1024*1024});
      if(result.error){const again=await this.storage.storage.getBucket(BUCKET);if(!again.data||again.data.public)throw new ServiceUnavailableException('录音存储尚未就绪');}
    })().catch(e=>{this.ready=undefined;throw e;});return this.ready;
  }
  async upload(uid:string,input:{id:string;name:string;durationMillis:number;dataGeneration:number;bankId?:string;cardId?:string},bytes:Buffer,mime:string){
    await this.collaboration.profile(uid);
    return this.storeUpload(uid,input,bytes,mime);
  }
  async uploadVoice(uid:string,input:{id:string;name:string;durationMillis:number;dataGeneration:number;bankId:string;cardId:string},bytes:Buffer,mime:string){
    if(input.durationMillis<=0||input.bankId!=='voice-practice')throw new BadRequestException();
    return this.storeUpload(uid,input,bytes,mime);
  }
  private async storeUpload(uid:string,input:{id:string;name:string;durationMillis:number;dataGeneration:number;bankId?:string;cardId?:string},bytes:Buffer,mime:string){
    const attachment=input.durationMillis===0;
    if(attachment&&(input.bankId||input.cardId))throw new BadRequestException('附件不能作为练习录音');
    const {contentType,extension}=attachment?validateTeachingFile(bytes,mime):validateCollaborationAudio(bytes,mime);
    if(!attachment&&(!Number.isFinite(input.durationMillis)||input.durationMillis<200||input.durationMillis>3600000))throw new BadRequestException('录音时长无效');
    const checksum=createHash('sha256').update(bytes).digest('hex');const objectKey=`${uid}/${input.dataGeneration}/${input.id}/${checksum}.${extension}`;
    const matches=(row:typeof collaborationMedia.$inferSelect)=>{if(row.userId!==uid)throw new ForbiddenException();if(row.objectKey!==objectKey||row.mimeType!==contentType||row.bankId!==(input.bankId??null)||row.cardId!==(input.cardId??null))throw new ConflictException('此录音编号已被使用，请重新录制');};
    return this.database.db.transaction(async tx=>{
    const [owner]=await tx.select({status:accounts.status,dataGeneration:accounts.learningDataGeneration}).from(accounts).where(eq(accounts.id,uid)).for('update');
    if(owner?.status!=='active')throw new ForbiddenException('账号不可用');
    if(input.dataGeneration!==owner.dataGeneration)throw new ConflictException('learning_data_generation_changed');
    if(input.bankId==='voice-practice'){
      const [report]=await tx.select().from(voicePracticeReports).where(and(eq(voicePracticeReports.id,input.cardId!),eq(voicePracticeReports.userId,uid))).for('update');
      // Completed practice reports accept new attempts; exam rules are enforced
      // when attaching the attempt. Deleted reports must never regain media.
      if(!report||report.deletedAt)throw new ConflictException('对练已删除');
    }
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.id}, 1))`);
    const [existing]=await tx.select().from(collaborationMedia).where(eq(collaborationMedia.id,input.id));
    if(existing){matches(existing);return this.describe(existing);}
    await this.ensureBucket();
    const result=await this.storage.storage.from(BUCKET).upload(objectKey,bytes,{contentType,upsert:false});
    if(result.error&&String(result.error.statusCode)!=='409')throw new ServiceUnavailableException('录音上传失败，请重试');
    const [saved]=await tx.insert(collaborationMedia).values({id:input.id,name:input.name,durationMillis:input.durationMillis,bankId:input.bankId,cardId:input.cardId,userId:uid,objectKey,mimeType:contentType,byteSize:bytes.length}).onConflictDoNothing().returning();
    const [row]=saved?[saved]:await tx.select().from(collaborationMedia).where(and(eq(collaborationMedia.id,input.id),eq(collaborationMedia.userId,uid)));
    if(!row)throw new ForbiddenException();matches(row);return this.describe(row);
    });
  }
  private async describe(row:typeof collaborationMedia.$inferSelect){
    const signed=await this.storage.storage.from(BUCKET).createSignedUrl(row.objectKey,60);
    if(signed.error||!signed.data)throw new ServiceUnavailableException('录音暂时无法播放');
    return {id:row.id,name:row.name,mimeType:row.mimeType,durationMillis:row.durationMillis,
      url:signed.data.signedUrl.replace(this.config.supabaseUrl.replace(/\/$/,''),this.config.supabasePublicUrl.replace(/\/$/,''))};
  }
  async readPracticeAudio(uid:string,reportId:string,id:string) {
    const [row]=await this.database.db.select().from(collaborationMedia).where(and(
      eq(collaborationMedia.id,id),eq(collaborationMedia.userId,uid),
      eq(collaborationMedia.bankId,'voice-practice'),eq(collaborationMedia.cardId,reportId)));
    if(!row)throw new NotFoundException('原始录音不存在');
    const result=await this.storage.storage.from(BUCKET).download(row.objectKey);
    if(result.error||!result.data)throw new ServiceUnavailableException('原始录音暂不可用');
    return {bytes:Buffer.from(await result.data.arrayBuffer()),mimeType:row.mimeType};
  }
  async get(uid:string,id:string){
    return this.database.db.transaction(async tx=>{
    const [row]=await tx.select().from(collaborationMedia).where(eq(collaborationMedia.id,id));if(!row)throw new NotFoundException();
    if(row.userId!==uid){
      if(row.bankId==='voice-practice')throw new ForbiddenException('私人对练录音');
      // Suspension keeps historical links and items. Re-check the recipient on
      // each new signed URL and serialize with access changes until signing ends.
      await this.collaboration.profile(uid,undefined,tx);
      const links=await tx.select().from(teachingLinks).where(or(and(eq(teachingLinks.studentId,row.userId),eq(teachingLinks.teacherId,uid)),and(eq(teachingLinks.studentId,uid),eq(teachingLinks.teacherId,row.userId)))).for('update');
      if(!links.length)throw new ForbiddenException('未共享此录音');
      // A relationship is necessary but not sufficient: only explicitly shared versions are readable.
      const [snapshot]=await tx.select({id:teachingSnapshots.cardId}).from(teachingSnapshots).innerJoin(teachingLinks,and(eq(teachingLinks.studentId,teachingSnapshots.studentId),eq(teachingLinks.teacherId,teachingSnapshots.teacherId)))
        .where(and(eq(teachingSnapshots.studentId,row.userId),eq(teachingSnapshots.teacherId,uid),sql`(${teachingSnapshots.cardId} <> '__bank__' OR ${teachingLinks.sharedAt} IS NOT NULL)`,sql`jsonb_path_exists(${teachingSnapshots.data}, '$.**.recordingIds[*] ? (@ == $id)', ${JSON.stringify({id})}::jsonb)`)).limit(1);
      const [message]=await tx.select({id:teachingItems.id}).from(teachingItems).innerJoin(teachingLinks,and(eq(teachingLinks.studentId,teachingItems.studentId),eq(teachingLinks.teacherId,teachingItems.teacherId)))
        .where(and(or(eq(teachingItems.studentId,uid),eq(teachingItems.teacherId,uid)),or(eq(teachingItems.studentId,row.userId),eq(teachingItems.teacherId,row.userId)),
          or(
            sql`jsonb_path_exists(${teachingItems.data}, '$.**.mediaIds[*] ? (@ == $id)', ${JSON.stringify({id})}::jsonb)`,
            // Historical revisions must not grant access to a withdrawn photo.
            and(eq(teachingItems.kind,'lesson'), eq(teachingItems.status,'completed'),
              eq(teachingItems.studentId,uid), eq(teachingItems.teacherId,row.userId),
              sql`${teachingItems.data}->'lessonImageIds' @> ${JSON.stringify([id])}::jsonb`),
          ))).limit(1);
      const [question]=await tx.select({id:teachingItems.id}).from(teachingItems).innerJoin(teachingLinks,and(eq(teachingLinks.studentId,teachingItems.studentId),eq(teachingLinks.teacherId,teachingItems.teacherId)))
        .where(and(eq(teachingItems.teacherId,uid),eq(teachingItems.studentId,row.userId),sql`${teachingItems.data}->'question'->'recordingIds' @> ${JSON.stringify([id])}::jsonb`)).limit(1);
      if(!snapshot&&!message&&!question)throw new ForbiddenException('未共享此录音');
    }
    return this.describe(row);
    });
  }
  async list(uid:string,bankId?:string,cardId?:string){
    const rows=await this.database.db.select().from(collaborationMedia).where(and(eq(collaborationMedia.userId,uid),bankId?eq(collaborationMedia.bankId,bankId):undefined,cardId?eq(collaborationMedia.cardId,cardId):undefined)).orderBy(desc(collaborationMedia.createdAt),desc(collaborationMedia.id));
    return rows.map(r=>({id:r.id,name:r.name,mimeType:r.mimeType,durationMillis:r.durationMillis,bankId:r.bankId,cardId:r.cardId,createdAt:r.createdAt.toISOString()}));
  }
}

/** Account deletion stores these namespaced keys in its existing durable cleanup job. */
export const COLLABORATION_OBJECT_PREFIX = 'learning-recordings://';
export async function removeCollaborationObjects(config:ApiConfig,keys:string[]){
  if(!keys.length)return;
  const client=createClient(config.supabaseUrl,config.supabaseSecretKey,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
  for(let start=0;start<keys.length;start+=100){const result=await client.storage.from(BUCKET).remove(keys.slice(start,start+100));if(result.error)throw new Error('collaboration_recording_cleanup_failed');}
}

import {Inject,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {eq,sql} from 'drizzle-orm';
import {DatabaseService} from '../database/database.service';
import {collaborationMedia,teachingItems,teachingSnapshots} from '../database/schema';
import {OPS_API_CONFIG,type OpsApiConfig} from '../config';
import {AdminAuditService} from './admin-audit.service';
@Injectable()
export class AdminTeachingMediaService{
 constructor(private readonly database:DatabaseService,@Inject(OPS_API_CONFIG)private readonly config:OpsApiConfig,private readonly audit:AdminAuditService){}
 async get(id:string,actor:string,requestId:string){
  const [row]=await this.database.db.select().from(collaborationMedia).where(eq(collaborationMedia.id,id));if(!row)throw new NotFoundException();
  const [item]=await this.database.db.select({id:teachingItems.id}).from(teachingItems).where(sql`jsonb_path_exists(${teachingItems.data}, '$.**.mediaIds[*] ? (@ == $id)', ${JSON.stringify({id})}::jsonb) or jsonb_path_exists(${teachingItems.data}, '$.**.recordingIds[*] ? (@ == $id)', ${JSON.stringify({id})}::jsonb)`).limit(1);
  const [snapshot]=await this.database.db.select({id:teachingSnapshots.cardId}).from(teachingSnapshots).where(sql`jsonb_path_exists(${teachingSnapshots.data}, '$.**.recordingIds[*] ? (@ == $id)', ${JSON.stringify({id})}::jsonb)`).limit(1);
  if(!item&&!snapshot)throw new NotFoundException('未提交或共享的私人录音不可访问');
  const base=this.config.opsFeedbackStorageUrl,token=this.config.opsFeedbackStorageReadToken;if(!base||!token)throw new ServiceUnavailableException('教学附件存储未配置');
  const response=await fetch(`${base.replace(/\/$/,'')}/object/sign/learning-recordings/${row.objectKey}`,{method:'POST',headers:{authorization:`Bearer ${token}`,apikey:token,'content-type':'application/json'},body:JSON.stringify({expiresIn:60}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new ServiceUnavailableException('附件暂时无法读取');const value=await response.json() as {signedURL:string};
  await this.audit.record({actorStaffId:actor,actorRole:'admin',action:'teaching.media.read',targetType:'teaching',targetId:id,reason:'查看已提交教学附件',requestId});
  return {id,name:row.name,mimeType:row.mimeType,durationMillis:row.durationMillis,url:`${base.replace(/\/$/,'')}${value.signedURL}`};
 }
}

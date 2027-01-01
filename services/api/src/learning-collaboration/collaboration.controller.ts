import { TeachingRecordsService } from './teaching-records.service';
import { BadRequestException, Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Multipart } from '@fastify/multipart';
import { z } from 'zod';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { CollaborationService } from './collaboration.service';
import { CollaborationMediaService } from './media.service';
import { bankSchema } from './collaboration.schemas';
const identifier=(s:string)=>{if(!z.string().uuid().safeParse(s).success)throw new BadRequestException();return s;};
@Controller('v1/learning-collaboration')
@UseGuards(RequireAuthGuard)
export class CollaborationController {
  constructor(private readonly records:TeachingRecordsService,private readonly service:CollaborationService,private readonly media:CollaborationMediaService){}
  private async result(req:AuthenticatedRequest,value:Promise<unknown>){return {requestId:req.id,data:await value};}
  @Get() @Header('Cache-Control','private, no-store')
  async dashboard(@Req() r:AuthenticatedRequest, @Query('lessonFields') lessonFields?: string) {
    const data = await this.service.dashboard(r.user!.id);
    if (lessonFields !== '2' && data.profile?.role === 'teacher') {
      // Installed 2.1.0 editors stringify missing numbers. Send a blank input,
      // never a fabricated grade. The stored record and newer clients stay typed.
      for (const item of data.items) {
        if (item.kind !== 'lesson') continue;
        if (item.data.score == null) Object.assign(item.data, { score: '' });
        for (const change of item.data.history ?? []) change.data.score ??= '—';
      }
    }
    return {requestId:r.id, data};
  }
  @Post('dossiers/:id/learning') learning(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return this.result(r,this.records.updateLearning(r.user!.id,identifier(id),b));}
  @Post('items/:id/read') read(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return this.result(r,this.service.markRead(r.user!.id,identifier(id),b));}
  @Post('items/:id/edit') edit(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return this.result(r,this.records.editItem(r.user!.id,identifier(id),b));}
  @Post('apply') apply(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.apply(r.user!.id,b));}
  @Post('link') link(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.link(r.user!.id,b));}
  @Post('unlink/:id') unlink(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.result(r,this.service.unlink(r.user!.id,identifier(id)));}
  @Post('training/sync')
  trainingSync(@Req() r:AuthenticatedRequest,@Body() body:unknown){return this.result(r,this.service.syncTraining(r.user!.id,body));}
  @Post('sync') sync(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.sync(r.user!.id,b));}
  @Get('space/:studentId') @Header('Cache-Control','private, no-store')
  space(@Req() r:AuthenticatedRequest,@Param('studentId') id:string,@Query('bankId') bankId?:string,@Query('offset') offset?:string,@Query('categoryId') categoryId?:string,@Query('topicId') topicId?:string){if(offset!==undefined&&!/^\d{1,9}$/.test(offset))throw new BadRequestException();return this.result(r,this.service.space(r.user!.id,identifier(id),bankId,Number(offset??0),categoryId,topicId));}
  @Get('space/:studentId/catalog') @Header('Cache-Control','private, no-store')
  catalog(@Req() r:AuthenticatedRequest,@Param('studentId') id:string){return this.result(r,this.service.catalog(r.user!.id,identifier(id)));}
  @Get('space/:studentId/resource') @Header('Cache-Control','private, no-store')
  resource(@Req() r:AuthenticatedRequest,@Param('studentId') id:string,@Query('bankId') bank:string,@Query('cardId') card:string,@Query('path') path:string){if(!bankSchema.safeParse(bank).success||!card||card.length>240||!path||path.length>2000)throw new BadRequestException();return this.result(r,this.media.resource(r.user!.id,identifier(id),bank,card,path));}
  @Post('questions') ask(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.createQuestion(r.user!.id,b));}
  @Post('items/:id/messages') reply(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return this.result(r,this.service.message(r.user!.id,identifier(id),b));}
  @Post('lessons') lesson(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.lesson(r.user!.id,b));}
  @Post('homework') homework(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.homework(r.user!.id,b));}
  @Get('homework-templates') @Header('Cache-Control','private, no-store')
  templates(@Req() r:AuthenticatedRequest){return this.result(r,this.service.homeworkTemplates(r.user!.id));}
  @Post('homework-templates') createTemplate(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.createHomeworkTemplate(r.user!.id,b));}
  @Patch('homework-templates/:id') editTemplate(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return this.result(r,this.service.editHomeworkTemplate(r.user!.id,identifier(id),b));}
  @Delete('homework-templates/:id') deleteTemplate(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.result(r,this.service.deleteHomeworkTemplate(r.user!.id,identifier(id)));}
  @Post('homework/:id/tasks/:taskId') submit(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Param('taskId') taskId:string,@Body() b:unknown){return this.result(r,this.service.submitTask(r.user!.id,identifier(id),identifier(taskId),b));}
  @Get('community') @Header('Cache-Control','private, no-store')
  community(@Req() r:AuthenticatedRequest,@Query('bankId') bank:string,@Query('cardId') card:string){if(!card||card.length>240)throw new BadRequestException();return this.result(r,this.service.community(r.user!.id,bank,card));}
  @Get('community/setting') @Header('Cache-Control','private, no-store')
  setting(@Req() r:AuthenticatedRequest){return this.result(r,this.service.communitySetting(r.user!.id));}
  @Post('community/setting')
  setSetting(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.setCommunitySetting(r.user!.id,b));}
  @Post('community/preference') preference(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.sharePreference(r.user!.id,b));}
  @Post('community/bulk') bulk(@Req() r:AuthenticatedRequest,@Body() b:unknown){return this.result(r,this.service.bulkPreference(r.user!.id,b));}
  @Get('media') @Header('Cache-Control','private, no-store')
  listMedia(@Req() r:AuthenticatedRequest,@Query('bankId') bank?:string,@Query('cardId') card?:string){return this.result(r,this.media.list(r.user!.id,bank,card));}
  @Get('media/:id') @Header('Cache-Control','private, no-store')
  getMedia(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.result(r,this.media.get(r.user!.id,identifier(id)));}
  @Post('media')
  async upload(@Req() r:AuthenticatedRequest&{isMultipart():boolean;parts(options:object):AsyncIterableIterator<Multipart>}){
    if(!r.isMultipart())throw new BadRequestException();
    return this.media.withUploadSlot(async () => {
    let bytes:Buffer|undefined,mime='',payload:unknown;
    for await (const p of r.parts({limits:{files:1,fileSize:32*1024*1024,fields:1,fieldSize:4096,parts:2}})){
      if(p.type==='file'){if(p.fieldname!=='audio')throw new BadRequestException();bytes=await p.toBuffer();mime=p.mimetype;}
      else if(p.fieldname==='payload'&&typeof p.value==='string'){try{payload=JSON.parse(p.value);}catch{throw new BadRequestException();}}
      else throw new BadRequestException();
    }
    const parsed=z.object({id:z.string().uuid(),name:z.string().min(1).max(200),durationMillis:z.number().int().nonnegative(),dataGeneration:z.number().int().nonnegative(),bankId:bankSchema.optional(),cardId:z.string().max(240).optional()}).strict().safeParse(payload);
    if(!bytes||!parsed.success)throw new BadRequestException('录音资料不完整');
    return this.result(r,this.media.upload(r.user!.id,parsed.data,bytes,mime));
    });
  }
}

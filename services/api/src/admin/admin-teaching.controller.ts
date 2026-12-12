import {AdminTeachingMediaService} from './admin-teaching-media.service';
import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { TeachingRecordsService, parseTeaching } from '../learning-collaboration/teaching-records.service';
import { RequireAdminAuthGuard } from './admin-auth.guard';
import { AdminRoleGuard, OpsRoles } from './admin-role.guard';
import type { OpsAuthenticatedRequest } from './admin.types';
@Controller('v1/admin/teaching')
@UseGuards(RequireAdminAuthGuard,AdminRoleGuard)
@OpsRoles('admin')
export class AdminTeachingController {
 constructor(private readonly records:TeachingRecordsService,private readonly media:AdminTeachingMediaService){}
 @Get('alerts') async alerts(@Req() r:OpsAuthenticatedRequest){return {requestId:r.id,data:await this.records.alerts()};}
 @Post('alerts/rules') async alertRules(@Req() r:OpsAuthenticatedRequest,@Body() b:unknown){return {requestId:r.id,data:await this.records.saveAlertRules(b,r.opsStaff!.id,r.id)};}
 @Get('media/:id') async attachment(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string){return {requestId:r.id,data:await this.media.get(parseTeaching(z.string().uuid(),id),r.opsStaff!.id,r.id)};}
 @Get() async dashboard(@Req() r:OpsAuthenticatedRequest){return {requestId:r.id,data:await this.records.adminDashboard()};}
 @Get(':id/shared-space') async shared(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string,@Query('offset') offset?:string){const n=parseTeaching(z.coerce.number().int().min(0).max(100000),offset??0);return {requestId:r.id,data:await this.records.adminSharedSpace(parseTeaching(z.string().uuid(),id),n)};}
 @Post(':id/review') async review(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return {requestId:r.id,data:await this.records.review(parseTeaching(z.string().uuid(),id),b,r.opsStaff!.id,r.id)};}
 @Post(':id/access') async access(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return {requestId:r.id,data:await this.records.setAccess(parseTeaching(z.string().uuid(),id),b,r.opsStaff!.id,r.id)};}
 @Post(':id/dossier') async dossier(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return {requestId:r.id,data:await this.records.updateDossier(parseTeaching(z.string().uuid(),id),b,r.opsStaff!.id,r.id)};}
 @Post(':id/learning') async learning(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){return {requestId:r.id,data:await this.records.updateLearning(r.opsStaff!.id,parseTeaching(z.string().uuid(),id),b,true,r.id)};}
 @Post('items/:id/void') async void(@Req() r:OpsAuthenticatedRequest,@Param('id') id:string,@Body() b:unknown){const v=parseTeaching(z.object({reason:z.string().trim().min(1).max(2000)}).strict(),b);return {requestId:r.id,data:await this.records.voidItem(parseTeaching(z.string().uuid(),id),r.opsStaff!.id,v.reason,r.id)};}
}

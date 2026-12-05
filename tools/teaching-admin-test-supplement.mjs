// Explicit, one-time maintenance for the user's isolated teaching test dataset.
// Dry-run by default. It never creates/deletes identities, links or teaching records.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
const require=createRequire(new URL('../services/api/package.json',import.meta.url));
const postgres=require('postgres');
const dir=path.join(os.homedir(),'.config/icao-private/teaching-workbench');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
const state=read('state.json'),original=read('state-before-real-import.json'),imported=read('student-import-progress-20261205.json'),demo=read('alert-demo-20261205.json');
const importedIds=new Set(Object.values(imported.actors).map(a=>a.accountId));
const virtualIds=new Set([...original.actors.map(a=>a.authUserId),...Object.values(demo.actors).map(a=>a.accountId)]);
const remote="import json\ne=json.load(open('/opt/icao/testing/compose.json'))['services']['api']['environment']\nassert e['ICAO_DATA_ENVIRONMENT']=='testing'\nprint(e['DATABASE_URL'])";
const dbUrl=new URL(execFileSync('ssh',['-i',path.join(os.homedir(),'.ssh/icao_app_codex'),'-o','BatchMode=yes','root@47.108.90.19','python3 -'],{input:remote,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim());
if(dbUrl.pathname!=='/icao_testing')throw new Error('not_testing_database');
dbUrl.hostname='127.0.0.1';dbUrl.port='15439'; // Existing workbench's isolated test tunnel.
const db=postgres(dbUrl.toString(),{max:1,prepare:false});
const digest=x=>createHash('sha256').update(JSON.stringify(x,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))):value)).digest('hex');
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
try{
 const [identity]=await db`select current_database() as name`;if(identity.name!=='icao_testing')throw new Error('wrong_database');
 const session=await(await fetch('http://127.0.0.1:8301/__test/admin-session',{headers:{'x-icao-workbench':'1'}})).json();
 const response=await fetch('http://127.0.0.1:8301/v1/admin/teaching',{headers:{authorization:`Bearer ${session.accessToken}`}});if(!response.ok)throw new Error('admin_snapshot_unavailable');
 const snapshot=(await response.json()).data;
 const profiles=await db`select * from teaching_profiles order by user_id`;
 const items=await db`select * from teaching_items order by id`,links=await db`select * from teaching_links order by student_id,teacher_id`;
 const plans=profiles.filter(p=>p.role==='student').map(p=>{
  const dossier=structuredClone(p.dossier),virtual=virtualIds.has(p.user_id)&&!importedIds.has(p.user_id);
  let name=p.name;
  if(virtual){dossier.testing={...dossier.testing,virtualStudent:true};if(name==='测试学生·作业逾期')name='测试学生·作业提醒';}
  if(!dossier.enrolledAt){dossier.testing={...dossier.testing,enrollmentSupplementedAt:date,originalStudentNumber:snapshot.profiles.find(x=>x.userId===p.user_id)?.dossier?.studentNumber||dossier.studentNumber||undefined};dossier.enrolledAt=date;}
  return {before:p,name,dossier};
 }).filter(x=>x.name!==x.before.name||digest(x.dossier)!==digest(x.before.dossier));
 console.log(JSON.stringify({mode:process.argv.includes('--apply')?'apply':'dry-run',date,profiles:profiles.length,records:items.length,actors:state.actors.length,changedProfiles:plans.length,virtualStudents:plans.filter(x=>x.dossier.testing?.virtualStudent).length,dateSupplements:plans.filter(x=>!x.before.dossier.enrolledAt).length}));
 if(!process.argv.includes('--apply'))process.exitCode=0;
 else{
  const backup=path.join(dir,`admin-polish-backup-${Date.now()}.json`);fs.writeFileSync(backup,JSON.stringify({profiles,items,links,actors:state.actors.map(a=>({id:a.id,authUserId:a.authUserId,port:a.port})),date}),{mode:0o600});
  await db.begin(async tx=>{
   for(const plan of plans){
    const [current]=await tx`select * from teaching_profiles where user_id=${plan.before.user_id} for update`;
    if(digest(current)!==digest(plan.before))throw new Error('profile_changed_during_supplement');
    await tx`update teaching_profiles set name=${plan.name},dossier=${tx.json(plan.dossier)} where user_id=${plan.before.user_id}`;
    await tx`insert into ops_audit_events(request_id,actor_staff_id,actor_role,action,target_type,target_id,reason,before_state,after_state) values(${randomUUID()},${state.adminId},'admin','teaching.test_supplement','teaching',${plan.before.user_id},'用户确认：测试补录缺失报名日期、虚拟学号展示为零；保留账号和历史',${tx.json(plan.before)},${tx.json({...plan.before,name:plan.name,dossier:plan.dossier})})`;
   }
   if(digest(await tx`select * from teaching_items order by id`)!==digest(items)||digest(await tx`select * from teaching_links order by student_id,teacher_id`)!==digest(links))throw new Error('teaching_records_changed');
   const after=await tx`select * from teaching_profiles order by user_id`;
   if(after.length!==profiles.length)throw new Error('profile_count_changed');
   for(const p of after){const before=profiles.find(x=>x.user_id===p.user_id);const plan=plans.find(x=>x.before.user_id===p.user_id);if(digest(p)!==digest(plan?{...before,name:plan.name,dossier:plan.dossier}:before))throw new Error('unexpected_profile_change');}
  });
  console.log(JSON.stringify({saved:plans.length,accountsPreserved:true,recordsUnchanged:true,linksUnchanged:true,backup}));
 }
}finally{await db.end();}

import {describe,it,expect} from 'vitest';
import {computeTeachingAlerts,teachingAlertRulesSchema} from '../src/learning-collaboration/teaching-alerts';
import {defaultTeachingAlertRules,type TeachingAdminDashboard,type TeachingDossier,type TeachingItem} from '@icao/contracts/learning-collaboration';
const now=new Date('2026-12-05T04:00:00Z');
const dossier:TeachingDossier={studentId:'student',name:'Student',phone:'',studentNumber:'S20261201',course:'ICAO4',enrolledAt:'2026-12-01',historicalLessons:12,completedLessons:0,graduated:false,learningSummary:'',examinations:[],followups:[]};
const data=(d:Partial<TeachingDossier>={},items:TeachingItem[]=[]):TeachingAdminDashboard=>({profiles:[{userId:'student',name:'Student',phone:'',role:'student',status:'approved',inviteCode:'',createdAt:now.toISOString(),dossier:{...dossier,...d}}],items,audit:[]});
const lesson=(id:string,date:string,score:number,lessonType:'regular'|'observation'|'test'='regular'):TeachingItem=>({id,kind:'lesson',title:'课',status:'completed',studentId:'student',teacherId:'teacher',createdAt:now.toISOString(),updatedAt:now.toISOString(),data:{date,start:'10:00',end:'11:00',score,lessonType}});
describe('admin teaching alerts',()=>{
 it('uses exact exam dates and inclusive future boundaries in Beijing time, never free text or passed results',()=>{
  expect(computeTeachingAlerts(data({examDate:'2026-12-15'}),defaultTeachingAlertRules,now).map(a=>a.kind)).toEqual(['exam']);
  for(const d of [{examTime:'12月'},{examDate:'2026-12-04'},{examDate:'2026-12-16'},{examDate:'2026-12-15',examPassed:true}])expect(computeTeachingAlerts(data(d),defaultTeachingAlertRules,now)).toEqual([]);
 });
 it('orders scores by class date, filters types, requires a complete sample and strict below threshold',()=>{
  const items=[lesson('a','2026-12-03',2),lesson('b','2026-12-02',2),lesson('c','2026-12-01',2,'test'),lesson('d','2026-11-29',5)];
  expect(computeTeachingAlerts(data({},items),defaultTeachingAlertRules,now).find(a=>a.kind==='score')?.itemIds).toEqual(['a','b','c']);
  const rules={...defaultTeachingAlertRules,score:{...defaultTeachingAlertRules.score,lessonTypes:['regular'] as const}};
  expect(computeTeachingAlerts(data({},items),{...rules,score:{...rules.score,lessonTypes:['regular']}},now).some(a=>a.kind==='score')).toBe(false);
  expect(computeTeachingAlerts(data({},items.slice(0,2)),defaultTeachingAlertRules,now).some(a=>a.kind==='score')).toBe(false);
 });
 it('does not infer inactivity from imported hours and excludes void lessons, graduated or paused students',()=>{
  expect(computeTeachingAlerts(data(),defaultTeachingAlertRules,now)).toEqual([]);
  const items=[lesson('a','2026-11-30',5)];
  expect(computeTeachingAlerts(data({},items),defaultTeachingAlertRules,now)[0]?.kind).toBe('inactivity');
  for(const d of [{graduated:true},{alertsPausedUntil:'2026-12-05'}])expect(computeTeachingAlerts(data(d,items),defaultTeachingAlertRules,now)).toEqual([]);
  expect(computeTeachingAlerts(data({},[{...items[0]!,status:'void'}]),defaultTeachingAlertRules,now)).toEqual([]);
 });
 it('ignores all legacy homework deadlines and strips the retired alert rule',()=>{
  const homework:TeachingItem={...lesson('h','2026-12-01',2),kind:'homework',status:'pending',data:{dueAt:'2026-12-04T04:00:00Z',tasks:[{id:'task',text:'任务',submissions:[]}]}};
  expect(computeTeachingAlerts(data({},[homework]),defaultTeachingAlertRules,now).map(a=>a.kind)).toEqual([]);
  expect(teachingAlertRulesSchema.parse({...defaultTeachingAlertRules,homework:{enabled:true,days:0}})).toEqual(defaultTeachingAlertRules);
  expect(computeTeachingAlerts(data({},[{...homework,data:{tasks:homework.data.tasks}}]),defaultTeachingAlertRules,now)).toEqual([]);
  homework.data.tasks![0]!.submissions=[{id:'m',by:'student',role:'student',text:'已交',mediaIds:[],createdAt:now.toISOString()}];
  expect(computeTeachingAlerts(data({},[homework]),defaultTeachingAlertRules,now)).toEqual([]);
 });
 it('validates configurable rule bounds and disabled rules',()=>{
  expect(teachingAlertRulesSchema.safeParse({...defaultTeachingAlertRules,score:{...defaultTeachingAlertRules.score,count:0}}).success).toBe(false);
  expect(teachingAlertRulesSchema.safeParse({...defaultTeachingAlertRules,score:{...defaultTeachingAlertRules.score,lessonTypes:[]}}).success).toBe(false);
  expect(computeTeachingAlerts(data({examDate:'2026-12-10'}),{...defaultTeachingAlertRules,exam:{enabled:false,days:10}},now)).toEqual([]);
 });
});

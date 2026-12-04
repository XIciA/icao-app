import { z } from 'zod';
import { teachingHomeworkStatus, type TeachingAdminDashboard, type TeachingAlert, type TeachingAlertRules } from '@icao/contracts/learning-collaboration';
const days=z.number().int().min(0).max(3650);
export const teachingAlertRulesSchema=z.object({
 exam:z.object({enabled:z.boolean(),days}).strict(),
 score:z.object({enabled:z.boolean(),count:z.number().int().min(1).max(100),below:z.number().min(0).max(5),lessonTypes:z.array(z.enum(['regular','observation','test'])).min(1).max(3)}).strict(),
 homework:z.object({enabled:z.boolean(),days}).strict(),
 inactivity:z.object({enabled:z.boolean(),days:z.number().int().min(1).max(3650)}).strict(),
}).strict();
const dayMs=86400000;
function dayNumber(date:string){return Date.parse(date+'T00:00:00Z')/dayMs;}
export function computeTeachingAlerts(data:Pick<TeachingAdminDashboard,'profiles'|'items'>,rules:TeachingAlertRules,now=new Date()):TeachingAlert[]{
 const today=new Date(now.getTime()+8*3600000).toISOString().slice(0,10),alerts:TeachingAlert[]=[];
 for(const p of data.profiles){
  const d=p.dossier;
  if(p.role!=='student'||p.status!=='approved'||!d||d.graduated||(d.alertsPausedUntil&&d.alertsPausedUntil>=today))continue;
  const add=(kind:TeachingAlert['kind'],reason:string,itemIds:string[]=[])=>alerts.push({id:`${p.userId}:${kind}`,kind,studentId:p.userId,studentName:p.name,teacherId:d.teacherId,teacherName:d.teacherName,reason,itemIds});
  if(rules.exam.enabled&&!d.examPassed&&d.examDate){const left=dayNumber(d.examDate)-dayNumber(today);if(left>=0&&left<=rules.exam.days)add('exam',left===0?'今天考试':`距考试 ${left} 天（${d.examDate}）`);}
  const lessons=data.items.filter(i=>i.studentId===p.userId&&i.kind==='lesson'&&i.status==='completed'&&i.data.date&&i.data.date<=today)
   .sort((a,b)=>`${b.data.date} ${b.data.start??''}`.localeCompare(`${a.data.date} ${a.data.start??''}`));
  if(rules.score.enabled){const sample=lessons.filter(i=>rules.score.lessonTypes.includes(i.data.lessonType??'regular')&&typeof i.data.score==='number').slice(0,rules.score.count);
   if(sample.length===rules.score.count){const avg=sample.reduce((n,i)=>n+i.data.score!,0)/sample.length;if(avg<rules.score.below)add('score',`最近 ${sample.length} 次平均 ${avg.toFixed(2)} 分，低于 ${rules.score.below} 分`,sample.map(i=>i.id));}}
  if(rules.homework.enabled){const overdue=data.items.filter(i=>i.studentId===p.userId&&i.kind==='homework'&&teachingHomeworkStatus(i)==='pending'&&i.data.dueAt&&now.getTime()>Date.parse(i.data.dueAt)+rules.homework.days*dayMs);
   if(overdue.length)add('homework',`${overdue.length} 份作业超过截止时间${rules.homework.days?` ${rules.homework.days} 天`:''}仍未交齐`,overdue.map(i=>i.id));}
  if(rules.inactivity.enabled&&lessons[0]?.data.date){const elapsed=dayNumber(today)-dayNumber(lessons[0].data.date);if(elapsed>=rules.inactivity.days)add('inactivity',`${elapsed} 天未上课（最近 ${lessons[0].data.date}）`,[lessons[0].id]);}
 }
 return alerts;
}

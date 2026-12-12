import './teaching.css';
import {TeachingAlerts} from './TeachingAlerts';
import { useEffect, useState } from 'react';
import { teachingTimeLabel, teachingLessonTypes, teachingLearningHistory } from '@icao/contracts/learning-collaboration';
import type { TeachingDossier, CollaborationQuestion, TeachingAdminDashboard, TeachingAdminProfile, TeachingItem } from '@icao/contracts/learning-collaboration';
import { opsApi } from './api';
const emptyDossier = {supervisorName:'',course:'',enrolledAt:'',historicalLessons:0,graduated:false,examinations:[]};
type DetailTab = '档案'|'课程'|'作业'|'答疑'|'学习空间';
const navigation=['学生监控','预警工作台','课程记录','作业与答疑','申请与人员','操作记录'];
const statusLabel=(p:TeachingAdminProfile)=>p.accessSuspended?'已停用':p.status==='pending'?'待审核':p.status==='rejected'?'未通过':p.role==='teacher'?'已开通':p.dossier?.graduated?'已结课':'在读';
const studentNumber=(p:TeachingAdminProfile)=>p.testing?.virtualStudent?'00000000':p.testing?.originalStudentNumber||p.dossier?.studentNumber||'未填写';
function Person({name,role}:{name:string;role:TeachingAdminProfile['role']}){return <span className={`teaching-person role-${role}`}><span className="teaching-avatar" aria-hidden="true">{name.replace(/^测试学生[·・]?/,'').slice(0,1)}</span><strong>{name}</strong></span>;}
function TeacherTag({name}:{name?:string}){return name?<span className="teacher-tag role-teacher">{name}</span>:<span className="teaching-meta">待分配</span>;}
export function TeachingPage(){
 const [data,setData]=useState<TeachingAdminDashboard>();const [selected,setSelected]=useState<string>();const [query,setQuery]=useState('');const [filter,setFilter]=useState('全部');const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [tab,setTab]=useState('学生监控');const [teacherFilter,setTeacherFilter]=useState('');const [calendarDate,setCalendarDate]=useState('');const [recordKind,setRecordKind]=useState('homework');const [course,setCourse]=useState('');const [alertCount,setAlertCount]=useState<number>();
 async function refresh(){try{setData(await opsApi<TeachingAdminDashboard>('/v1/admin/teaching'));setError('');try{const alerts=await opsApi<{alerts:{studentId:string}[]}>('/v1/admin/teaching/alerts');setAlertCount(new Set(alerts.alerts.map(a=>a.studentId)).size);}catch{setAlertCount(undefined);}}catch(e){setError(e instanceof Error?e.message:'读取失败');}}
 useEffect(()=>{void refresh();},[]);
 async function mutate(path:string,body:unknown){setBusy(true);try{await opsApi(`/v1/admin/teaching${path}`,{method:'POST',body:JSON.stringify(body)});await refresh();}catch(e){setError(e instanceof Error?e.message:'操作失败');throw e;}finally{setBusy(false);}}
 function navigate(next:string){setTab(next);setSelected(undefined);setFilter('全部');setQuery('');setTeacherFilter('');setCourse('');setCalendarDate('');}
 const profile=data?.profiles.find(p=>p.userId===selected);
 const visible=data?.profiles.filter(p=>(tab!=='学生监控'||p.role==='student')&&(!query||[p.name,p.phone,studentNumber(p)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))&&(!teacherFilter||p.dossier?.teacherId===teacherFilter||p.userId===teacherFilter)&&(!course||p.dossier?.course===course)&&(filter==='全部'||(filter==='在读'?p.role==='student'&&p.status==='approved'&&!p.dossier?.graduated:filter==='已结课'?p.dossier?.graduated:filter==='教师'?p.role==='teacher':p.status===filter)));
 const records=data?.items.filter(i=>(tab==='课程记录'?i.kind==='lesson'&&(!calendarDate||i.data.date===calendarDate):i.kind===recordKind)&&(!teacherFilter||i.teacherId===teacherFilter)&&(!query||data.profiles.find(p=>p.userId===i.studentId)?.name.includes(query)||i.title.includes(query)))??[];
 return <section className="panel teaching-page"><header><div><h1>飞猪教学工作台</h1><p className="teaching-meta">学生、课程与教学跟进</p></div><button disabled={busy} onClick={()=>void refresh()}>刷新</button></header><nav className="actions teaching-nav" aria-label="教学管理">{navigation.map(t=><button key={t} onClick={()=>navigate(t)} aria-pressed={tab===t}>{t}</button>)}</nav>{error?<p role="alert" className="notice error">{error}</p>:null}
 {!data?<p>正在读取教学资料…</p>:profile?<ProfileView key={profile.userId} profile={profile} data={data} busy={busy} mutate={mutate} onBack={()=>setSelected(undefined)} onStudent={setSelected}/>:tab==='预警工作台'?<TeachingAlerts data={data} onStudent={setSelected}/>:tab==='操作记录'?<div className="teaching-table-scroll"><table><thead><tr><th>时间</th><th>操作</th><th>对象</th><th>管理员</th></tr></thead><tbody>{data.audit.map(a=><tr key={a.id}><td><time className="teaching-meta">{teachingTimeLabel(a.at)}</time></td><td>{auditLabel(a.action)}<p className="teaching-meta">{a.reason}</p><details><summary>变更内容</summary><AuditValue value={a.before}/><hr/><AuditValue value={a.after}/></details></td><td>{data.profiles.find(p=>p.userId===a.target)?.name??a.target}</td><td>{a.actor}</td></tr>)}</tbody></table></div>:<>
 {tab==='学生监控'?<div className="teaching-stats">{[{label:'在读学生',tone:'role-student',value:data.profiles.filter(p=>p.role==='student'&&p.status==='approved'&&!p.dossier?.graduated).length,action:()=>setFilter('在读')},{label:'授课教师',tone:'role-teacher',value:data.profiles.filter(p=>p.role==='teacher'&&p.status==='approved').length,action:()=>{navigate('申请与人员');setFilter('教师');}},{label:'需要关注',tone:'role-warning',value:alertCount??'—',action:()=>navigate('预警工作台')},{label:'待审核申请',tone:'role-neutral',value:data.profiles.filter(p=>p.status==='pending').length,action:()=>{navigate('申请与人员');setFilter('pending');}}].map(x=><button key={x.label} className={x.tone} onClick={x.action}><span>{x.label}</span><strong>{x.value}</strong></button>)}</div>:null}
 <div className="actions teaching-filters"><input aria-label="搜索学生或教师" placeholder="搜索姓名、手机号、学号" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="授课教师筛选" value={teacherFilter} onChange={e=>setTeacherFilter(e.target.value)}><option value="">全部教师</option>{data.profiles.filter(p=>p.role==='teacher'&&p.status==='approved').map(p=><option key={p.userId} value={p.userId}>{p.name}</option>)}</select>{tab==='学生监控'?<select aria-label="课程筛选" value={course} onChange={e=>setCourse(e.target.value)}><option value="">全部课程</option>{[...new Set(data.profiles.map(p=>p.dossier?.course).filter(Boolean))].map(c=><option key={c} value={c}>{c}</option>)}</select>:null}</div>
 {tab==='申请与人员'||tab==='学生监控'?<><div className="actions">{(tab==='学生监控'?[['全部','全部学生'],['在读','在读'],['已结课','已结课'],['pending','待审核']]:[['全部','全部人员'],['pending','待审核'],['approved','已开通'],['rejected','未通过'],['教师','教师']]).map(([value,label])=><button key={value} onClick={()=>setFilter(value!)} aria-pressed={filter===value}>{label}</button>)}<span className="teaching-meta">{visible?.length??0} 人</span></div><div className="teaching-table-scroll"><table className="teaching-students"><thead><tr><th>学生 / 人员</th><th>课程与教师</th><th>学习情况</th><th>最新跟进</th><th>状态</th><th>操作</th></tr></thead><tbody>{visible?.map(p=><tr key={p.userId}><td><Person name={p.name} role={p.role}/><p className="teaching-meta">{p.role==='student'?studentNumber(p):'授课教师'}</p>{p.testing?.virtualStudent?<span className="teaching-badge">测试学生</span>:null}</td><td><p>{p.dossier?.course|| (p.role==='teacher'?'—':'课程待补')}</p>{p.role==='student'?<TeacherTag name={p.dossier?.teacherName}/>:<span className="teaching-meta">{data.profiles.filter(s=>s.dossier?.teacherId===p.userId).length} 位学生</span>}</td><td>{p.dossier?<><strong>{p.dossier.historicalLessons+p.dossier.completedLessons} 课时</strong><p className="teaching-meta">近 10 次课均分 {averageScore(data.items,p.userId)}</p><p className="teaching-meta">{p.dossier.examTime||'考试时间未定'}{p.dossier.examPassed?' · 已通过':''}</p></>:'—'}</td><td><p className="teaching-clamp">{p.dossier?.learningSummary||'暂无跟进'}</p>{p.dossier&&teachingLearningHistory(p.dossier)[0]?<time className="teaching-meta">{teachingTimeLabel(teachingLearningHistory(p.dossier)[0]!.at)}</time>:null}</td><td><span className={`teaching-badge ${p.status==='pending'?'warning':p.status==='approved'&&!p.dossier?.graduated?'success':''}`}>{statusLabel(p)}</span></td><td><button onClick={()=>setSelected(p.userId)}>{p.status==='pending'?'审核申请':'查看档案'}</button></td></tr>)}</tbody></table></div>{!visible?.length?<p className="teaching-empty">暂无符合条件的资料</p>:null}</>:<>{tab==='课程记录'?<details className="teaching-calendar"><summary>按日历查看课程</summary><AdminCalendar items={data.items.filter(i=>i.kind==='lesson'&&i.status==='completed'&&(!teacherFilter||i.teacherId===teacherFilter)&&(!query||data.profiles.find(p=>p.userId===i.studentId)?.name.includes(query)))} date={calendarDate} onDate={setCalendarDate}/></details>:<div className="actions">{[['homework','作业'],['question','答疑']].map(([kind,label])=><button key={kind} aria-pressed={recordKind===kind} onClick={()=>setRecordKind(kind!)}>{label}</button>)}</div>}<h2>{tab==='课程记录'?'上课记录':recordKind==='homework'?'作业记录':'答疑记录'} <span className="teaching-meta">{records.length} 条</span></h2><Records items={records} data={data} mutate={mutate}/></>}</>}
 </section>;
}
function ProfileView({profile:p,data,busy,mutate,onBack,onStudent}:{profile:TeachingAdminProfile;data:TeachingAdminDashboard;busy:boolean;mutate:Mutate;onBack:()=>void;onStudent:(id:string)=>void}){
 const [tab,setTab]=useState<DetailTab>('档案'),[editing,setEditing]=useState(false);const d=p.dossier;
 const records=data.items.filter(i=>i.studentId===p.userId||i.teacherId===p.userId);
 const run=async(path:string,body:unknown)=>{try{await mutate(path,body);return true;}catch{return false;}};
 const fields: [string,string][]=[['学号',studentNumber(p)],['联系手机号',p.phone||'未填写'],['课程',d?.course||'待补'],['报名日期',d?.enrolledAt||'未填写'],['授课教师',d?.teacherName||'待分配'],['监管教师',d?.supervisorName||'未填写']];
 if(p.status!=='approved'&&!p.accessSuspended) return <><button onClick={onBack}>← 返回列表</button><ApplicationReview key={`${p.userId}:${p.status}`} profile={p} data={data} busy={busy} mutate={mutate}/></>;
 return <><div className="actions"><button onClick={onBack}>← 返回列表</button></div><div className="teaching-profile-heading"><Person name={p.name} role={p.role}/><span className="teaching-badge">{statusLabel(p)}</span><button disabled={busy} onClick={()=>{const reason=window.prompt(p.accessSuspended?'填写恢复教学权限的原因':'填写停用教学权限的原因；账号、学习记录和录音会保留');if(reason?.trim())void run(`/${p.userId}/access`,{enabled:!!p.accessSuspended,reason:reason.trim()});}}>{p.accessSuspended?'恢复教学权限':'停用教学权限'}</button>{p.testing?.virtualStudent?<span className="teaching-badge">测试学生</span>:null}</div><nav className="actions" aria-label="档案栏目">{(['档案','课程','作业','答疑',...(p.role==='student'?['学习空间']:[])] as DetailTab[]).map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setEditing(false);}}>{t}</button>)}</nav>
 {tab==='档案'?<>{editing?<><button onClick={()=>setEditing(false)}>返回资料</button><ProfileEditor profile={p} data={data} busy={busy} mutate={mutate}/></>:<section className="teaching-sheet"><div className="teaching-section-heading"><h2>基本信息</h2><button onClick={()=>setEditing(true)}>编辑资料</button></div><dl className="teaching-facts">{(p.role==='student'?fields:[['姓名',p.name],['联系手机号',p.phone||'未填写']]).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}{label==='报名日期'&&p.testing?.enrollmentSupplementedAt?<span className="teaching-badge">测试补录</span>:null}</dd></div>)}</dl>{d?<LearningEditor dossier={d} busy={busy} run={run}/>:<><h2>所教学生</h2><div className="actions">{data.profiles.filter(s=>s.dossier?.teacherId===p.userId).map(s=><button key={s.userId} onClick={()=>onStudent(s.userId)}>{s.name}</button>)}</div></>}</section>}</>:tab==='学习空间'?<SharedSpace id={p.userId}/>:<Records items={records.filter(i=>i.kind===(tab==='课程'?'lesson':tab==='作业'?'homework':'question'))} data={data} mutate={mutate}/>}</>;
}
type Mutate=(path:string,body:unknown)=>Promise<void>;
function ApplicationReview({profile, data, busy, mutate}: {
  profile: TeachingAdminProfile;
  data: TeachingAdminDashboard;
  busy: boolean;
  mutate: Mutate;
}) {
  const [decision, setDecision] = useState<'approved' | 'rejected'>('approved');
  const [course, setCourse] = useState(profile.dossier?.course ?? '');
  const [date, setDate] = useState(profile.dossier?.enrolledAt ?? '');
  const [teacherId, setTeacherId] = useState(profile.dossier?.teacherId ?? '');
  const [reply, setReply] = useState('');
  const teachers = data.profiles.filter(person => person.role === 'teacher' && person.status === 'approved');
  const teacher = teachers.find(person => person.userId === teacherId);
  const needsEnrollment = decision === 'approved' && profile.role === 'student';
  const enrollmentReady = !needsEnrollment || Boolean(course.trim() && date && teacher);
  const fields = [
    ['姓名', profile.name], ['联系手机号', profile.phone], ['申请备注', profile.applicationNote || '无'],
    ['提交时间', teachingTimeLabel(profile.createdAt)],
  ];
  const pastReply = profile.reviewReply || profile.rejectionReason;

  function submit() {
    if (busy || !reply.trim() || !enrollmentReady) return;
    const enrollment = needsEnrollment
      ? {teacherId, dossier: {...emptyDossier, course: course.trim(), enrolledAt: date}}
      : {};
    void mutate(`/${profile.userId}/review`, {decision, reason: reply.trim(), ...enrollment}).catch(() => {});
  }

  return (
    <section className="form-stack">
      <h2>申请审核 · {profile.role === 'student' ? '学员' : '教师'}</h2>
      <dl className="teaching-facts">
        {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {pastReply ? <p>上次审核回复：{pastReply}</p> : null}
      {profile.status === 'rejected' ? <p>等待申请人修改并重新提交。</p> : <>
        <label>审核结果
          <select value={decision} disabled={busy} onChange={event => {
            setDecision(event.target.value === 'approved' ? 'approved' : 'rejected');
            setReply('');
          }}>
            <option value="approved">同意开通</option>
            <option value="rejected">不同意开通</option>
          </select>
        </label>
        {needsEnrollment ? <>
          <label>报名日期（必填）<input type="date" required value={date} onChange={event => setDate(event.target.value)} /></label>
          <label>课程等级／班型（必填）<input required maxLength={160} value={course} onChange={event => setCourse(event.target.value)} /></label>
          <label>授课教师（必填）
            <select required value={teacherId} onChange={event => setTeacherId(event.target.value)}>
              <option value="">请选择教师</option>
              {teachers.map(person => <option key={person.userId} value={person.userId}>{person.name}</option>)}
            </select>
          </label>
        </> : null}
        <label>给申请人的回复（必填）<textarea required maxLength={2000} value={reply} onChange={event => setReply(event.target.value)} /></label>
        <div className="actions">
          {decision === 'approved' ? <button disabled={busy || !enrollmentReady} onClick={() => setReply(needsEnrollment
            ? `你的飞猪学员身份已开通，课程为${course.trim()}，授课教师为${teacher?.name}，可进入“我的课程”开始学习。`
            : '你的飞猪教师身份已开通，可进入“我的教学”查看学生并开展教学。')}>生成开通回复</button> : null}
          <button className="primary" disabled={busy || !reply.trim() || !enrollmentReady} onClick={submit}>
            {busy ? '正在提交' : '提交审核结果'}
          </button>
        </div>
      </>}
    </section>
  );
}
function ProfileEditor({profile:p,data,busy,mutate}:{profile:TeachingAdminProfile;data:TeachingAdminDashboard;busy:boolean;mutate:Mutate}){
 const [name,setName]=useState(p.name);const [phone,setPhone]=useState(p.phone);const [teacher,setTeacher]=useState(p.dossier?.teacherId??'');const [d,setD]=useState(()=>{const x=p.dossier??emptyDossier;return {historicalLessonsPending:'historicalLessonsPending' in x?x.historicalLessonsPending:false,nameInitials:('nameInitials' in x?x.nameInitials:'')||'',alertsPausedUntil:('alertsPausedUntil' in x?x.alertsPausedUntil:'')||'',supervisorName:'supervisorName' in x?x.supervisorName??'':'',course:x.course,enrolledAt:x.enrolledAt,historicalLessons:x.historicalLessons,graduated:x.graduated,examinations:x.examinations};});const [saved,setSaved]=useState('');
 const run=async(path:string,body:unknown)=>{try{await mutate(path,body);setSaved('已保存');return true;}catch{setSaved('未保存，请查看提示');return false;}};
 return <div className="form-stack"><h2>{p.name} · {p.role==='student'?'学员':'教师'}</h2><p>申请备注：{p.applicationNote||'无'}</p>{p.rejectionReason?<p>未通过原因：{p.rejectionReason}</p>:null}<label>姓名<input value={name} onChange={e=>setName(e.target.value)}/></label><label>教学联系手机号<input value={phone} onChange={e=>setPhone(e.target.value)}/></label>
 {p.role==='student'?<><label>姓名缩写（用于学号）<input value={d.nameInitials} pattern="[A-Za-z]+" onChange={e=>setD({...d,nameInitials:e.target.value.toUpperCase()})}/></label><p>学号：{studentNumber(p)}</p><label>授课教师<select disabled={p.status==='approved'&&Boolean(p.dossier?.teacherId)} value={teacher} onChange={e=>setTeacher(e.target.value)}><option value="">请选择教师</option>{data.profiles.filter(t=>t.role==='teacher'&&t.status==='approved').map(t=><option key={t.userId} value={t.userId}>{t.name}</option>)}</select></label><label>监管教师<input value={d.supervisorName} onChange={e=>setD({...d,supervisorName:e.target.value})}/></label><label>课程等级／班型<input value={d.course} onChange={e=>setD({...d,course:e.target.value})}/></label><label>报名日期<input type="date" value={d.enrolledAt} onChange={e=>setD({...d,enrolledAt:e.target.value})}/></label><label>历史已上课时<input type="number" min="0" value={d.historicalLessonsPending?'':d.historicalLessons} placeholder="待补" onChange={e=>setD({...d,historicalLessons:Number(e.target.value),historicalLessonsPending:e.target.value===''})}/></label><label>暂停预警至（选填）<input type="date" value={d.alertsPausedUntil} onChange={e=>setD({...d,alertsPausedUntil:e.target.value})}/></label><label><input type="checkbox" checked={d.graduated} onChange={e=>setD({...d,graduated:e.target.checked})}/>已结课（保留历史资料）</label></>:null}
 {p.role==='student'?<><button disabled={busy} onClick={()=>void run(`/${p.userId}/dossier`,{name,phone,...(!p.dossier?.teacherId&&teacher?{teacherId:teacher}:{}),dossier:{...d,nameInitials:d.nameInitials||undefined}})}>保存基本信息</button>
 {p.dossier ? <LearningEditor dossier={p.dossier} busy={busy} run={run}/> : null}</>:<button disabled={busy} onClick={()=>void run(`/${p.userId}/dossier`,{name,phone})}>保存教师资料</button>}<p role="status">{saved}</p></div>;
}
function LearningEditor({dossier:d,busy,run}:{dossier:TeachingDossier;busy:boolean;run:(path:string,body:unknown)=>Promise<boolean>}){
 const [examEditing,setExamEditing]=useState(false),[time,setTime]=useState(''),[passed,setPassed]=useState(false),[examDate,setExamDate]=useState('');
 const [editing,setEditing]=useState(false),[summary,setSummary]=useState(''),[previous,setPrevious]=useState('');
 const history=teachingLearningHistory(d), examTime=d.examTime??d.examinations.at(-1)?.time??'';
 return <><h3>学习情况</h3><p>已上 {d.historicalLessons+d.completedLessons} 课时</p>
 {examEditing?<><label>考试时间<input maxLength={160} value={time} onChange={e=>setTime(e.target.value)}/></label><label>明确考试日期（选填）<input type="date" value={examDate} onChange={e=>setExamDate(e.target.value)}/></label><div className="actions">{[false,true].map(v=><button key={String(v)} aria-pressed={passed===v} className={passed===v?(v?'exam-passed':'exam-pending'):undefined} disabled={busy} onClick={()=>setPassed(v)}>{v?'已通过':'未通过'}</button>)}</div><div className="actions"><button disabled={busy} onClick={()=>void run(`/${d.studentId}/learning`,{kind:'exam',time,date:examDate,passed}).then(ok=>{if(ok)setExamEditing(false);})}>保存考试信息</button><button disabled={busy} onClick={()=>setExamEditing(false)}>取消</button></div></>:<><p>考试时间：{examTime||'未填写'}{d.examDate?` · 明确日期 ${d.examDate}`:''} <span className={d.examPassed?'exam-passed':'exam-pending'}>{d.examPassed?'已通过':'未通过'}</span></p><button onClick={()=>{setTime(examTime);setExamDate(d.examDate??'');setPassed(d.examPassed??false);setExamEditing(true);}}>编辑考试信息</button></>}
 {d.examinations.length?<details><summary>历史考试资料</summary>{d.examinations.map(e=><article key={e.id}><p>{e.time} · {e.status}</p><p>{e.result}</p><p>{e.note}</p></article>)}</details>:null}
 <h3>学情状态跟进</h3>
 {editing?<><label>学情状态跟进<textarea value={summary} maxLength={20000} onChange={e=>setSummary(e.target.value)}/></label><div className="actions"><button disabled={busy} onClick={()=>void run(`/${d.studentId}/learning`,{kind:'summary',text:summary,previous}).then(ok=>{if(ok)setEditing(false);})}>保存学情</button><button disabled={busy} onClick={()=>setEditing(false)}>取消</button></div></>:<>{d.learningSummary?<p className="teaching-followup">{d.learningSummary}</p>:<p className="teaching-meta">暂无学情记录</p>}<button onClick={()=>{setSummary(d.learningSummary);setPrevious(d.learningSummary);setEditing(true);}}>编辑学情</button></>}
 {history.length?<details><summary>修改历史（{history.length}）</summary>{history.length?history.map(h=><article key={h.id} style={h.color?{borderLeft:`3px solid ${h.color}`,paddingLeft:12}:undefined}><strong>{h.label}</strong><p className="teaching-meta">{h.author} · {teachingTimeLabel(h.at)}</p>{h.before!==undefined?<><p className="teaching-meta">修改前</p><p style={{whiteSpace:'pre-wrap'}}>{h.before}</p><p className="teaching-meta">修改后</p></>:null}<p style={{whiteSpace:'pre-wrap'}}>{h.text||'已清空'}</p></article>):<p>暂无修改记录</p>}</details>:null}
 </>;
}
function Records({items,data,mutate}:{items:TeachingItem[];data:TeachingAdminDashboard;mutate:Mutate}){
 const sorted=[...items].sort((a,b)=>String(b.kind==='lesson'?`${b.data.date}T${b.data.start}`:b.updatedAt).localeCompare(String(a.kind==='lesson'?`${a.data.date}T${a.data.start}`:a.updatedAt)));
 return <div className="teaching-records">{!items.length?<p className="teaching-empty">暂无记录</p>:sorted.map(i=>{const status=i.status==='void'?'已作废':i.kind==='lesson'?'已上课':i.kind==='question'?(i.status==='completed'?'已完成':'待回答'):i.status==='completed'?'已完成':i.status==='submitted'?'待批阅':'待提交';return <details key={i.id}><summary><span className="teaching-record-heading"><strong>{i.title}</strong><span className={`teaching-badge ${status==='已完成'?'success':status==='待批阅'||status==='待回答'?'warning':''}`}>{status}</span></span><span className="teaching-record-meta"><span>{data.profiles.find(p=>p.userId===i.studentId)?.name} · {data.profiles.find(p=>p.userId===i.teacherId)?.name}{i.kind==='lesson'?` · ${teachingLessonTypes[i.data.lessonType??'regular']}`:''}</span><time>{i.kind==='lesson'?`${i.data.date} ${i.data.start}—${i.data.end}`:teachingTimeLabel(i.updatedAt)}</time></span></summary><RecordDetails item={i} data={data}/>{i.kind!=='question'&&i.status!=='void'?<button className="teaching-void" onClick={()=>{const reason=window.prompt('请填写作废原因；记录和修改历史将保留。');if(reason?.trim())void mutate(`/items/${i.id}/void`,{reason}).catch(()=>{});}}>作废记录</button>:null}</details>;})}</div>;
}

function RecordDetails({item:i,data}:{item:TeachingItem;data:TeachingAdminDashboard}){
 const name=(id:string)=>data.profiles.find(p=>p.userId===id)?.name??'管理员';
 const message=(m:NonNullable<TeachingItem['data']['messages']>[number])=><article key={m.id}><p className="teaching-meta">{name(m.by)} · {teachingTimeLabel(m.createdAt)}</p><p style={{whiteSpace:'pre-wrap'}}>{m.text}</p>{m.mediaIds.map(id=><Attachment key={id} id={id}/>)}</article>;
 return <div className="form-stack"><p>教师：{name(i.teacherId)} · 学员：{name(i.studentId)}</p>{i.kind==='lesson'?<><p>{teachingLessonTypes[i.data.lessonType??'regular']} · {i.data.date} {i.data.start}—{i.data.end} · 第 {i.data.number} 课时</p><p>综合评分：{i.data.score} / 5</p><p>公开评语：{i.data.comment||'无'}</p><p>备注（学生不可见）：{i.data.note||'无'}</p></>:null}{i.data.tasks?.map((t,n)=><section key={t.id}><h3>任务 {n+1} · {t.submissions.length?'已提交':'未提交'}</h3><p>{t.text}</p>{t.submissions.map(message)}</section>)}{i.data.question?<><h3>提问题目</h3><p>{i.data.question.audioText}</p><p>{i.data.question.note}</p>{i.data.question.recordingIds.map(id=><Attachment key={id} id={id}/>)}</>:null}{i.data.messages?.map(message)}{i.data.history?.length?<details><summary>修改记录（{i.data.history.length}）</summary>{[...i.data.history??[]].reverse().map((h,n)=><div key={n}><p className="teaching-meta">{name(h.by)} · {teachingTimeLabel(h.at)}</p><RecordDetails item={{...i,data:h.data as TeachingItem['data']}} data={data}/></div>)}</details>:null}</div>;
}
function Attachment({id}:{id:string}){
 const [media,setMedia]=useState<{name:string;mimeType:string;url:string}>(),[error,setError]=useState('');
 return <div><button onClick={()=>void opsApi<{name:string;mimeType:string;url:string}>(`/v1/admin/teaching/media/${id}`).then(setMedia).catch(()=>setError('附件读取失败，请重试'))}>加载教学附件</button>{error?<p>{error}</p>:null}{media?<><p>{media.name}</p>{media.mimeType.startsWith('audio/')?<audio controls src={media.url}/>:media.mimeType.startsWith('image/')?<img src={media.url} alt={media.name} style={{maxWidth:400,maxHeight:400}}/>:<a href={media.url} target="_blank" rel="noreferrer">打开文件</a>}</>:null}</div>;
}

function averageScore(items:TeachingItem[],id:string){const values=items.filter(i=>i.studentId===id&&i.kind==='lesson'&&i.status==='completed').sort((a,b)=>String(b.data.date).localeCompare(String(a.data.date))).slice(0,10).map(i=>i.data.score).filter((n):n is number=>typeof n==='number');return values.length?(values.reduce((a,b)=>a+b,0)/values.length).toFixed(1):'暂无';}

function AdminCalendar({items,date,onDate}:{items:TeachingItem[];date:string;onDate:(d:string)=>void}){
 const [month,setMonth]=useState(()=>new Date().toISOString().slice(0,7));const first=new Date(month+'-01T12:00:00'),count=new Date(first.getFullYear(),first.getMonth()+1,0).getDate(),offset=(first.getDay()+6)%7;
 return <section style={{maxWidth:720,margin:'16px 0'}}><div className="actions"><label>课程月份<input type="month" value={month} onChange={e=>{if(e.target.value){setMonth(e.target.value);onDate('');}}}/></label><button onClick={()=>onDate('')}>显示所有日期</button></div><div style={{display:'grid',gridTemplateColumns:'repeat(7,1fr)',gap:6}}>{['一','二','三','四','五','六','日'].map(d=><span key={d} style={{textAlign:'center'}}>{d}</span>)}{Array.from({length:offset},(_,i)=><span key={'empty'+i}/>)}{Array.from({length:count},(_,i)=>{const day=month+'-'+String(i+1).padStart(2,'0'),n=items.filter(v=>v.data.date===day).length;return <button key={day} aria-pressed={date===day} onClick={()=>onDate(day)} style={{minHeight:64,background:date===day?'#dbeafe':undefined}}>{i+1}<br/>{n?n+' 节':''}</button>;})}</div></section>;
}

const auditLabel=(s:string)=>({'teaching.test_supplement':'测试资料补录','teaching.alert_rules':'预警规则','teaching.access':'教学权限调整','teaching.review':'申请审核','teaching.dossier':'档案修改','teaching.learning':'学情与跟进','teaching.void':'记录作废','teaching.media.read':'查看教学附件'}[s]??s);
function AuditValue({value}:{value:unknown}){
 const labels:Record<string,string>={accessSuspended:'教学权限暂停',testing:'测试资料来源',virtualStudent:'虚拟测试学生',enrollmentSupplementedAt:'测试补录日期',originalStudentNumber:'原学号',name:'姓名',phone:'联系电话',status:'状态',role:'身份',applicationNote:'申请备注',rejectionReason:'未通过原因',dossier:'学生档案',course:'课程班型',enrolledAt:'报名日期',historicalLessons:'历史课时',graduated:'结课状态',learningSummary:'学情状态跟进',examTime:'考试时间',examPassed:'考试通过',learningHistory:'学情修改历史',before:'修改前',after:'修改后',examinations:'考试记录',followups:'跟进记录',text:'内容',visibility:'可见范围',author:'填写人',at:'时间',time:'考试时间',result:'考试结果',note:'备注',data:'业务记录',date:'日期',start:'开始',end:'结束',score:'评分',comment:'公开评语',number:'课次',title:'标题',reason:'原因'};
 if(value==null)return <p>无</p>;
 if(typeof value!=='object')return <span>{String(value)}</span>;
 if(Array.isArray(value))return <div>{value.map((v,i)=><AuditValue key={i} value={v}/>)}</div>;
 return <div>{Object.entries(value).filter(([k])=>k in labels).map(([k,v])=><div key={k} style={{marginLeft:12}}><strong>{labels[k]}：</strong><AuditValue value={v}/></div>)}</div>;
}
function SharedSpace({id}:{id:string}){
 const [questions,setQuestions]=useState<CollaborationQuestion[]>([]),[loaded,setLoaded]=useState(false),[next,setNext]=useState<number|null>(0),[error,setError]=useState('');
 async function load(){try{const v=await opsApi<{questions:CollaborationQuestion[];nextOffset:number|null}>(`/v1/admin/teaching/${id}/shared-space?offset=${next??0}`);setQuestions(q=>[...q,...v.questions]);setNext(v.nextOffset);setLoaded(true);setError('');}catch{setError('共享资料暂时无法读取');}}
 return <details><summary>学生主动共享的学习资料与录音</summary><p>仅显示学生已共享或随提问提交的题目版本。</p>{!loaded||next!==null?<button onClick={()=>void load()}>{loaded?'加载更多':'读取共享资料'}</button>:null}{error?<p>{error}</p>:null}{loaded&&!questions.length?<p>尚无已共享资料</p>:null}{questions.map(q=><details key={q.bankId+'/'+q.cardId}><summary>{q.title} · {q.bankId}</summary><p>{q.audioText}</p><p>作答：{q.answerText||'无文字作答'}</p><p>笔记：{q.note||'无'}</p>{q.recordingIds.map(id=><Attachment key={id} id={id}/>)}</details>)}</details>;
}

import { useEffect, useId, useState } from 'react';
import type { OpsMembershipChange, OpsMembershipStatus, LocalOpsGrantPreview as OpsEntitlementGrantPreview } from '@icao/contracts/commerce-rules';
import { opsApi } from './api';
type Account = { accountId:string;phone:string;status:string };
type Balance = {membership: OpsMembershipStatus;total:number;available:number;allowance:{membershipExpiresAt:string|null;resetAt:string|null;bonus?:{available:number;expiresAt:string|null}};history:Array<{applied_at:string;membership_days:number;ai_points:number;reason:string}>};
const time=(value:string|null|undefined)=>value?new Date(value).toLocaleString('zh-CN'):'无';
const errors:Record<string,string>={ops_update_required:'管理服务版本过旧，请更新后台后重试。',allowance_already_full:'当前额度已满，无需补充。',ops_entitlement_preview_stale:'用户权益已变化，请重新查询后预览。',allowance_request_in_progress:'用户正在使用 AI，请稍后刷新再操作。',invalid_ops_entitlement_preview:'请核对数值；原因至少填写3个字符。',ops_preview_invalid_or_expired:'预览已过期，请重新核对。'};
function duration(ms:number){
  const minutes=Math.floor(ms/60000);
  return Math.floor(minutes/1440)+' 天 '+Math.floor(minutes%1440/60)+' 小时 '+minutes%60+' 分 '+Math.floor(ms/1000)%60+' 秒';
}
const voucherReasonShortcuts = [
  {
    label: '首次用券 · 31 天',
    reason: '第一次使用 50 元代金券，抵扣 50 元，已支付 18 元，开通 31 天会员。',
  },
  {
    label: '首次用券 · 7 天',
    reason: '第一次使用 50 元代金券，抵扣 28 元，开通 7 天会员，代金券余额 22 元。',
  },
  {
    label: '二次用券 → 7 天',
    reason: '第二次使用50 元代金券，剩余 22 元，已支付 6 元，开通 7 天会员。',
  },
  {
    label: '二次用券 → 31 天',
    reason: '第二次使用50 元代金券，剩余 22 元，已支付 46 元，开通 31 天会员。',
  },
];
export function UserEntitlementEditor({selected, selectedEnvironment, onChanged}:{selected:Account;selectedEnvironment:string;onChanged:()=>void}){
  const reasonId = useId();
  const [account,setAccount]=useState<Account>(),[balance,setBalance]=useState<Balance>();
  const environment=selectedEnvironment;
  const [editing,setEditing]=useState(false),[pauseReason,setPauseReason]=useState('');
  const membership=balance?.membership;
  const paused=!!membership?.pausedAt;
  const actionName=paused?'恢复':'暂停';
  const remaining=membership?.remainingMs??0;
  async function changeMembership(){
    if(!account||!membership||!balance||!['production','sandbox'].includes(environment))return;
    const body:OpsMembershipChange={
      revision:membership.revision, environment: environment==='sandbox'?'sandbox':'production',
      reason:pauseReason.trim(),action:paused?'resume':'pause',confirmation:paused?'确认恢复':'确认暂停',
    };
    await opsApi('/v1/admin/users/'+account.accountId+'/membership',{method:'POST',body:JSON.stringify(body)});
    onChanged();
    await load(account);
    setNotice('已'+actionName+'会员权益，操作已记录。');
  }
  useEffect(()=>{void run(()=>load(selected));},[selected.accountId,selectedEnvironment]);
  const [days,setDays]=useState('7'),[points,setPoints]=useState('100'),[mode,setMode]=useState('gift'),[reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState<OpsEntitlementGrantPreview>();
  async function run(work:()=>Promise<void>){if(busy)return;setBusy(true);setError('');setNotice('');try{await work();}catch(e){const code=e instanceof Error?e.message:'';setError(errors[code]??'操作未完成，请检查连接或重新查询后重试。');}finally{setBusy(false);}}
  async function load(a:Account, env=environment){setEditing(false);setPauseReason('');setAccount(a);setBalance(undefined);setPreview(undefined);const result=await opsApi<Balance>(`/v1/admin/reports/accounts/${a.accountId}?environment=${env}`);
    if(!result.membership)throw new Error('ops_update_required');
    setBalance(result);}
  async function prepare(kind:'member'|'quota'){
    if(!account||!balance)return;
    const input={accountId:account.accountId,environment,membershipDays:kind==='member'?Number(days):0,aiPoints:kind==='quota'&&mode==='gift'?Number(points):0,aiMode:kind==='quota'?mode:'gift',reason};
    setPreview(await opsApi<OpsEntitlementGrantPreview>('/v1/admin/review-entitlements/preview',{method:'POST',body:JSON.stringify(input)}));
  }
  return <section className="rights-editor">
    {error?<p role="alert" className="notice error">{error} <button disabled={busy} onClick={()=>void run(()=>load(selected))}>刷新权益</button></p>:null}
    {notice?<p role="status" className="notice success">{notice}</p>:null}
    {account&&balance&&membership?<><div className="rights-summary">
      <article className="rules-group"><div className="rules-heading"><h2>会员权益</h2>
        <span className={'state-pill '+(paused?'hold':membership.active?'ok':'')}>{paused?'已暂停':membership.active?'有效会员':membership.expiresAt?'已到期':'普通用户'}</span></div>
        {membership.sources.length>0&&<p>权益来源　{membership.sources.join('、')}</p>}
        <p>{paused?'冻结时长':'剩余时长'}　<strong>{duration(remaining)}</strong></p>
        {paused?<><p>暂停时间　{time(membership.pausedAt)}</p><p>原因　{membership.reason}</p></>:<p>会员到期　{time(balance.allowance.membershipExpiresAt)}</p>}
        {(paused||membership.active)&&!editing&&<button className={paused?'primary':'pause-action'} disabled={busy||!!preview}
          onClick={()=>{setEditing(true);setNotice('');setPauseReason('')}}>{actionName}权益</button>}
      </article>
      <article className="rules-group"><div className="rules-heading"><h2>AI 额度</h2><button disabled={busy} onClick={()=>void run(()=>load(account))}>刷新权益</button></div>
        <p>{balance.allowance.resetAt?'周期额度':'基础额度'}　<strong>{balance.available} / {balance.total}</strong>　重置时间　{time(balance.allowance.resetAt)}</p>
        <p>额外赠送　{balance.allowance.bonus?.available??0} 单位　最早到期　{time(balance.allowance.bonus?.expiresAt)}</p>
      </article>
    </div>
    {editing&&<div className="rules-group pause-confirm" role="region" aria-label={actionName+'会员权益'}>
      <h2>{actionName}会员权益</h2>
      <p>{account.phone} · {account.accountId} · {environment==='production'?'正式权益':'测试权益'}</p>
      <p>{paused?(remaining?'恢复后继续计时。预计到期时间 '+time(new Date(Date.now()+remaining).toISOString())+'，以确认时为准。':'已无可恢复时长，解除暂停后仍为非会员。'):
        '立即停止在线会员服务及会员周额度，按确认时刻冻结剩余时长，手动恢复后继续计时。不会删除学习记录，已签发的离线凭证可能仍可用。'}</p>
      <label>操作原因（至少 3 个字符）<textarea rows={2} maxLength={500} disabled={busy} value={pauseReason} onChange={e=>setPauseReason(e.target.value)}/></label>
      <div className="rules-actions"><button disabled={busy} onClick={()=>setEditing(false)}>取消</button>
      <button className="primary" disabled={busy||pauseReason.trim().length<3} onClick={()=>void run(changeMembership)}>{busy?'正在保存…':'确认'+actionName}</button></div>
    </div>}
    <fieldset disabled={busy||!!preview||editing} className="rules-fields">
        <div className="entitlement-reason">
          <label htmlFor={reasonId}>操作原因（至少3个字符）</label>
          <div className="entitlement-reason-shortcuts" role="group" aria-label="代金券快捷备注">
            {voucherReasonShortcuts.map(shortcut => (
              <button type="button" key={shortcut.label} onClick={() => setReason(shortcut.reason)}>
                {shortcut.label}
              </button>
            ))}
          </div>
          <textarea
            id={reasonId}
            aria-describedby={`${reasonId}-help`}
            rows={2}
            value={reason}
            minLength={3}
            maxLength={500}
            onChange={event => setReason(event.target.value)}
          />
          <p id={`${reasonId}-help`} className="muted">
            其他开通情况，请详细写明谁为谁开通会员，以及开通的具体原因。
            <br />
            示例：王老师为李同学开通 7 天会员，用于本期课程试听。
          </p>
        </div>
        <div className="rules-group"><h2>赠送会员</h2><label>赠送天数<input type="number" min={1} max={366} value={days} onChange={e=>setDays(e.target.value)}/></label><p>{[7,31,93].map(v=><button type="button" key={v} onClick={()=>setDays(String(v))}>{v}天</button>)}</p><p className="muted">{paused?'赠送天数加入冻结时长，保持暂停。':'有效会员顺延，免费或已到期用户从授予时起算。'}不重复重置已有周额度。</p><button className="primary" disabled={reason.trim().length<3} onClick={()=>void run(()=>prepare('member'))}>核对赠送会员</button></div>
        <div className="rules-group"><h2>补充 AI 额度</h2><label>方式<select value={mode} onChange={e=>setMode(e.target.value)}><option value="gift">额外增加（30天有效）</option><option value="refill">补满当前周期额度</option></select></label>{mode==='gift'?<label>增加单位<input type="number" min={1} max={100000} value={points} onChange={e=>setPoints(e.target.value)}/></label>:<p>预计补充 {balance.total-balance.available} 单位；不改变额度上限或重置时间。</p>}<button className="primary" disabled={reason.trim().length<3} onClick={()=>void run(()=>prepare('quota'))}>核对补充额度</button></div>
      </fieldset>
      {preview?<div className="notice confirm-panel" role="region" aria-label="确认权益变更"><h2>确认本次变更</h2><p>用户：{account.accountId} · {environment==='production'?'正式权益':'测试权益'}</p><p>赠送会员：{preview.change.membershipDays}天 · {preview.frozenMsAfter!=null?'继续暂停，冻结时长 '+duration(preview.frozenMsAfter):'操作后到期：'+time(preview.after.membership.expiresAt)}</p><p>补充额度：{preview.change.aiPoints}单位 · {preview.change.aiMode==='refill'?'沿用当前周期':'新增额度30天有效'}</p><p>原因：{reason}</p><button disabled={busy} className="primary" onClick={()=>void run(async()=>{await opsApi(`/v1/admin/review-entitlements/${preview.previewId}/execute`,{method:'POST',body:JSON.stringify({confirmation:'确认发放',confirmationToken:preview.confirmationToken})});setPreview(undefined);await load(account);onChanged();setNotice(preview.frozenMsAfter!=null?'已完成，赠送时长已冻结，会员仍为暂停状态。':'已完成，服务器权益已生效。用户端获取最新权益后更新显示。');})}>{busy?'正在保存…':'确认执行'}</button> <button disabled={busy} onClick={()=>setPreview(undefined)}>返回修改</button></div>:null}
      <h2>赠送与补充记录</h2><div className="rules-table-scroll"><table className="rules-table"><thead><tr><th>时间</th><th>赠送天数</th><th>补充单位</th><th>原因</th></tr></thead><tbody>{balance.history.map((r,i)=><tr key={i}><td>{time(r.applied_at)}</td><td>{r.membership_days}</td><td>{r.ai_points}</td><td>{r.reason}</td></tr>)}</tbody></table>{!balance.history.length?<p>暂无操作记录。</p>:null}</div>
    </>:<p className="muted">{busy?'正在读取权益…':''}</p>}
  </section>;
}

import { useEffect, useRef, useState } from 'react';
import { opsApi } from './api';
import { UserEntitlementEditor } from './EntitlementsPage';
import { OperationsTable } from './OperationsTable';
type User={display_name:string|null;account_id:string;phone:string|null;status:string;created_at:string;membership_expires_at:string|null;paused:boolean;member_active:boolean;latest_order:string|null;available:number|null;total:number|null;remaining_percent:number|null;bonus_available:number};
type Listing={rows:User[];total:number;page:number;limit:number;updatedAt:string};
type Detail={orders:Array<{id:string;external_order_id:string;channel:string;product_key:string;status:string;purchased_at:string}>;usage:Array<{capability:string;calls:number;units:number;cost_microunits:number|null;unpriced:number}>;feedback:Array<{ticket_number:string;category:string;description:string;created_at:string}>};
const time=(v:string|null)=>v?new Date(v).toLocaleString('zh-CN'):'—';
function UserDrawer({user,environment,onClose,onChanged}:{user:User;environment:string;onClose:()=>void;onChanged:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);const [tab,setTab]=useState('rights'),[detail,setDetail]=useState<Detail>(),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 useEffect(()=>{let active=true;void opsApi<Detail>(`/v1/admin/users/${user.account_id}/detail?environment=${environment}`).then(d=>{if(active)setDetail(d);}).catch(()=>{if(active)setError('详情加载失败，请关闭后重试。');});return()=>{active=false;};},[user.account_id,environment,refresh]);
 return <dialog ref={ref} className="user-drawer" onCancel={e=>{e.preventDefault();onClose();}} aria-label="用户详情"><div className="rules-heading"><div><h2>{user.display_name||user.phone||'未设置用户名'}</h2><p>{user.phone||'未绑定手机号'}</p><p className="mono">{user.account_id}</p><p className="muted">注册于 {time(user.created_at)} · {environment==='production'?'正式权益':'测试权益'}</p></div><button onClick={onClose}>关闭</button></div>
 <nav className="detail-tabs">{[['rights','权益设置'],['orders','购买订单'],['usage','AI 用量'],['feedback','用户反馈'],['audit','操作记录']].map(([k,v])=><button key={k} className={tab===k?'selected':''} onClick={()=>setTab(k!)}>{v}</button>)}</nav>
 {error?<p role="alert">{error}</p>:null}
 {tab==='rights'?(user.status==='active'?<UserEntitlementEditor key={`${user.account_id}:${environment}`} selected={{accountId:user.account_id,phone:user.phone||'未绑定',status:user.status}} selectedEnvironment={environment} onChanged={()=>{setRefresh(v=>v+1);onChanged();}}/>:<p>该账户已注销、合并或正在处理，不能修改权益。</p>):null}
 {tab==='audit'?<OperationsTable account={user.account_id} environment={environment} refresh={refresh}/>:null}
 {!detail&&['orders','usage','feedback'].includes(tab)?<p>正在载入…</p>:null}
 {detail&&tab==='orders'?<><p className="muted">最近100笔订单；赠送会员不计为购买订单。</p><table className="rules-table"><thead><tr><th>订单号 / 内部ID</th><th>产品 / 渠道</th><th>状态</th><th>购买时间</th></tr></thead><tbody>{detail.orders.map(o=><tr key={o.id}><td className="mono">{o.external_order_id}<br/>{o.id}</td><td>{o.product_key}<br/>{o.channel}</td><td>{o.status}</td><td>{time(o.purchased_at)}</td></tr>)}</tbody></table>{!detail.orders.length?<p>暂无订单。</p>:null}</>:null}
 {detail&&tab==='usage'?<><p className="muted">该用户全部 AI 调用汇总（用量日志未区分权益环境）。费用为估算。</p><table className="rules-table"><thead><tr><th>功能</th><th>调用次数</th><th>消耗单位</th><th>可估算费用</th><th>待确认调用</th></tr></thead><tbody>{detail.usage.map(u=><tr key={u.capability}><td>{({transcribe:'语音转写',grammar_review:'语法纠错',polish:'表达润色'} as Record<string,string>)[u.capability]??u.capability}</td><td>{u.calls}</td><td>{u.units}</td><td>{u.cost_microunits==null?'待确认':`¥${(Number(u.cost_microunits)/1e6).toFixed(4)}`}</td><td>{u.unpriced}</td></tr>)}</tbody></table>{!detail.usage.length?<p>暂无 AI 调用。</p>:null}</>:null}
 {detail&&tab==='feedback'?<>{detail.feedback.map(f=><article className="rules-group" key={f.ticket_number}><h3>{f.ticket_number} · {f.category}</h3><p>{time(f.created_at)}</p><p>{f.description}</p></article>)}{!detail.feedback.length?<p>暂无反馈。</p>:null}</>:null}
 </dialog>;
}
export function EntitlementsPage({initialQuery = ''}: {initialQuery?:string} = {}){
 const [query,setQuery]=useState(initialQuery),[submitted,setSubmitted]=useState(initialQuery),[environment,setEnvironment]=useState('production'),[membership,setMembership]=useState('all'),[sort,setSort]=useState('newest'),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[listing,setListing]=useState<Listing>(),[error,setError]=useState(''),[selected,setSelected]=useState<User>(),[audit,setAudit]=useState(false);
 useEffect(()=>{let active=true;setListing(undefined);setError('');const q=new URLSearchParams({query:submitted,environment,membership,sort,page:String(page)});void opsApi<Listing>(`/v1/admin/users?${q}`).then(d=>{if(active)setListing(d);}).catch(()=>{if(active)setError('用户列表加载失败，请重试。');});return()=>{active=false;};},[submitted,environment,membership,sort,page,refresh]);
 function exportPage(){
  if(!listing)return;
  const cells=[['用户名','手机号','用户ID','账户状态','注册时间','会员状态','会员到期','基础可用','基础总额','额外赠送','最近订单号'],...listing.rows.map(u=>[u.display_name??'',u.phone??'',u.account_id,u.status,u.created_at,u.paused?'已暂停':u.member_active?'有效会员':u.membership_expires_at?'已到期':'普通用户',u.paused?'':u.membership_expires_at??'',u.available??'',u.total??'',u.bonus_available,u.latest_order??''])];
  const csv=cells.map(row=>row.map(value=>{const text=String(value);return '"'+(/^[=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';}).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='用户列表-第'+page+'页.csv';a.click();URL.revokeObjectURL(url);
 }
 return <section><div className="rules-heading"><div><h1>用户权益</h1><p className="muted">查看所有已注册账户，点击用户管理权益与查看详情。</p></div><button onClick={()=>setAudit(v=>!v)}>{audit?'返回用户列表':'操作记录'}</button></div>
 {audit?<OperationsTable refresh={refresh}/>:<><form className="report-filters" onSubmit={e=>{e.preventDefault();setPage(1);setSubmitted(query);setRefresh(v=>v+1);}}><label>用户名／手机号／用户ID／订单号<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="留空查看全部用户"/></label><label>权益环境<select value={environment} onChange={e=>{setEnvironment(e.target.value);setPage(1);}}><option value="production">正式权益</option><option value="sandbox">TestFlight 测试权益</option></select></label><label>会员状态<select value={membership} onChange={e=>{setMembership(e.target.value);setPage(1);}}><option value="all">全部</option><option value="active">会员有效</option><option value="paused">已暂停</option><option value="expired">会员到期</option><option value="none">普通用户</option></select></label><label>注册时间排序<select value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="newest">最新注册优先</option><option value="oldest">最早注册优先</option></select></label><button className="primary">查询</button><button type="button" onClick={()=>setRefresh(v=>v+1)}>刷新</button><button type="button" disabled={!listing?.rows.length} onClick={exportPage}>导出当前页</button></form>
 {error?<p role="alert" className="notice error">{error}</p>:!listing?<p>正在读取用户…</p>:<><p className="muted">共 {listing.total} 个账户 · 更新于 {time(listing.updatedAt)}</p><div className="rules-table-scroll"><table className="rules-table users-table"><thead><tr><th>用户 / 手机号</th><th>账户 / 注册时间</th><th>会员 / 到期时间</th><th>基础 AI 额度 / 额外赠送</th><th>最近订单号</th><th>操作</th></tr></thead>
 <tbody>{listing.rows.map(u=><tr key={u.account_id}>
   <td><strong>{u.display_name||'未设置'}</strong><small>{u.phone||'未绑定'}</small><details><summary>用户 ID</summary><span className="mono">{u.account_id}</span></details></td>
   <td>{({active:'正常',deleted:'已注销',deleting:'注销中',merged:'已合并',merging:'合并中'} as Record<string,string>)[u.status]??u.status}<small>{time(u.created_at)}</small></td>
   <td><span className={'state-pill '+(u.paused?'hold':u.member_active?'ok':'')}>{u.paused?'已暂停':u.member_active?'有效会员':u.membership_expires_at?'已到期':'普通用户'}</span>
   <small>{u.paused?'剩余时长已冻结':time(u.membership_expires_at)}</small></td>
   <td>{u.available==null?'—':`${u.available} / ${u.total}（${u.remaining_percent?.toFixed(1)}%）`}<small>额外赠送　{u.bonus_available}</small></td>
   <td className="mono">{u.latest_order||'无订单'}</td><td><button className="quiet-action" onClick={()=>setSelected(u)}>查看详情</button></td>
 </tr>)}</tbody></table></div>{!listing.rows.length?<p>没有符合条件的用户。</p>:null}<div className="rules-actions"><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一页</button><span>第 {page} / {Math.max(1,Math.ceil(listing.total/listing.limit))} 页</span><button disabled={page*listing.limit>=listing.total} onClick={()=>setPage(p=>p+1)}>下一页</button></div></>}
 {selected?<UserDrawer user={selected} environment={environment} onClose={()=>setSelected(undefined)} onChanged={()=>setRefresh(v=>v+1)}/>:null}</>}
 </section>;
}

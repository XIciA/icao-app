import { useEffect, useRef, useState } from 'react';
import type { OperationsChannel, OperationsData, OperationsOrder, OperationsSummary } from '@icao/contracts';
import { opsApi } from './api';
import './operations-data.css';

const channels: Record<OperationsChannel, string> = { apple: '苹果付费', android: '安卓付费', wechat_web: '微信扫码付费', voucher: '班主任优惠券付费', other: '其他／渠道待核对' };
const states: Record<string,string> = { verified: '支付成功', refunded: '已退款', revoked: '权益已撤销', recorded: '备注已收款', review: '待核对' };
const day = (value = new Date()) => new Date(value.getTime() + 8 * 3600000).toISOString().slice(0,10);
const daysAgo = (n: number) => day(new Date(Date.now() - n * 86400000));
const time = (value: string) => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
const money = (amount: number, currency: string) => `${currency === 'CNY' ? '¥' : currency + ' '}${(amount/1000).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:3})}`;
const amounts = (value: OperationsSummary, field: 'paid'|'refunded' = 'paid') => value.amounts.length ? value.amounts.map(v => money(v[field],v.currency)).join(' / ') : value.pending ? '待核对' : '¥0.00';
function exportCsv(name: string, cells: Array<Array<string|number|null>>) {
  const csv = cells.map(row => row.map(value => { const text = String(value ?? ''); return '"' + (/^[\s]*[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"'; }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], {type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a'); a.href = url; a.download = name + '.csv'; a.click(); URL.revokeObjectURL(url);
}
function Metric({label,value,detail}: {label:string;value:string|number;detail?:string}) {
  return <article className="metric"><span>{label}</span><strong>{value}</strong>{detail && <small className="muted">{detail}</small>}</article>;
}
function Trend({title,rows,bars=false}: {title:string;rows:Array<{date:string;value:number|null}>;bars?:boolean}) {
  const max = Math.max(1,...rows.map(row=>row.value??0));
  const x = (i:number) => 42 + (rows.length <= 1 ? 250 : i * 500/(rows.length-1));
  const y = (value:number) => 174-value/max*140;
  const segments: string[] = []; let current = '';
  rows.forEach((row,i)=>{ if(row.value===null) { if(current)segments.push(current);current=''; } else current += `${current?' L':'M'}${x(i)},${y(row.value)}`; });
  if(current)segments.push(current);
  return <article className="operations-chart"><h3>{title}</h3><svg viewBox="0 0 590 215" role="img" aria-label={`${title}，逐日准确值见下方每日明细表`}>
    {[0,0.5,1].map(r=><g key={r}><line x1="42" x2="550" y1={y(max*r)} y2={y(max*r)} stroke="#e6e4df"/><text x="34" y={y(max*r)+4} textAnchor="end">{Number((max*r).toFixed(1))}</text></g>)}
    {bars ? rows.map((row,i)=>row.value===null?null:<rect key={row.date} x={x(i)-Math.min(12,200/rows.length)} y={y(row.value)} width={Math.min(24,400/rows.length)} height={174-y(row.value)} rx="2" fill="#1f5ed9"><title>{row.date}：{row.value}</title></rect>) : <>{segments.map((path,i)=><path key={i} d={path} fill="none" stroke="#1f5ed9" strokeWidth="2.5"/>)}{rows.map((row,i)=>row.value===null?null:<circle key={row.date} cx={x(i)} cy={y(row.value)} r="3" fill="#1f5ed9"><title>{row.date}：{row.value}</title></circle>)}</>}
    <text x="42" y="200">{rows[0]?.date}</text><text x="550" y="200" textAnchor="end">{rows.at(-1)?.date}</text>
  </svg>{rows.every(row=>row.value===null)&&<p className="muted">此时间段暂无可用记录。</p>}</article>;
}
function OrderDetail({order,onClose,onUser}: {order:OperationsOrder;onClose:()=>void;onUser:(id:string)=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>dialog?.close();},[]);
  return <dialog ref={ref} className="operations-dialog" aria-label="付费记录详情" onCancel={e=>{e.preventDefault();onClose();}}><div className="rules-heading"><h2>付费记录详情</h2><button onClick={onClose}>关闭</button></div><dl>
    <dt>渠道</dt><dd>{channels[order.channel]}</dd><dt>状态</dt><dd>{states[order.status]??order.status}</dd>
    <dt>用户</dt><dd><button className="link-button" onClick={()=>onUser(order.accountId)}>{order.displayName||order.accountId}</button></dd>
    <dt>订单号／开通记录号</dt><dd className="mono">{order.reference}</dd><dt>商品</dt><dd>{order.product}</dd>
    <dt>{order.channel==='voucher'?'开通时间':'支付时间'}（北京时间）</dt><dd>{time(order.paidAt)}</dd>
    <dt>实付金额</dt><dd>{order.amount===null||!order.currency?'待核对':money(order.amount,order.currency)}</dd>
    <dt>统计依据</dt><dd>{order.basis}</dd>{order.reason&&<><dt>原始操作备注</dt><dd className="operations-reason">{order.reason}</dd></>}
  </dl></dialog>;
}
export function OperationsDataPage({onUser}: {onUser:(id:string)=>void}) {
  const [from,setFrom]=useState(daysAgo(29)),[to,setTo]=useState(day()),[range,setRange]=useState({from:daysAgo(29),to:day()}),[refresh,setRefresh]=useState(0);
  const [data,setData]=useState<OperationsData>(),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [channel,setChannel]=useState<OperationsChannel|'all'>('all'),[page,setPage]=useState(1),[selected,setSelected]=useState<OperationsOrder>();
  const [dailyOpen,setDailyOpen]=useState(false),[chartMode,setChartMode]=useState<'orders'|'paid'>('orders');
  useEffect(()=>{let active=true;setLoading(true);setError('');setData(undefined);setPage(1);setSelected(undefined);
    void opsApi<OperationsData>(`/v1/admin/operations?${new URLSearchParams(range)}`).then(result=>{if(active)setData(result);}).catch(cause=>{if(active)setError(cause instanceof Error&&cause.message==='invalid_operations_filter'?'请选择不超过366天、且不晚于今天的有效日期。':'运营数据读取失败，请重试；暂不显示未核实的数字。');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};
  },[range,refresh]);
  const summary = data && (channel==='all'?data.summary:data.channels.find(row=>row.channel===channel)!.summary);
  const orders = data?.orders.filter(row=>channel==='all'||row.channel===channel)??[];
  const trend = data?.daily.map(row=>{const selectedOrders=orders.filter(order=>day(new Date(order.paidAt))===row.date&&!order.review&&(order.amount===null||order.amount>0));return {date:row.date,value:chartMode==='orders'?selectedOrders.length:selectedOrders.reduce((sum,o)=>sum+(o.currency==='CNY'?(o.amount??0):0),0)/1000};})??[];
  function preset(days:number){const value={from:daysAgo(days-1),to:day()};setFrom(value.from);setTo(value.to);setRange(value);}
  function exportOrders(){exportCsv(`付费记录-${range.from}-${range.to}`, [['时间（北京时间）','用户','用户ID','商品','渠道','实付金额','币种','状态','订单号或开通记录号','统计依据','原始备注'],...orders.map(o=>[time(o.paidAt),o.displayName,o.accountId,o.product,channels[o.channel],o.amount===null?'待核对':o.amount/1000,o.currency,states[o.status]??o.status,o.reference,o.basis,o.reason])]);}
  return <section className="operations-data"><div className="rules-heading"><div><h1>运营数据</h1><p className="muted">正式数据 · 北京时间{data?` · 更新于 ${time(data.updatedAt)}`:''}</p></div><button disabled={loading} onClick={()=>setRefresh(v=>v+1)}>{loading?'正在读取…':'刷新'}</button></div>
    <form className="report-filters" onSubmit={e=>{e.preventDefault();setRange({from,to});}}><div className="operations-presets"><button type="button" onClick={()=>preset(7)}>近 7 天</button><button type="button" onClick={()=>preset(30)}>近 30 天</button></div><label>开始日期<input aria-label="开始日期" type="date" required value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label>结束日期<input aria-label="结束日期" type="date" required value={to} min={from} max={day()} onChange={e=>setTo(e.target.value)}/></label><button className="primary" disabled={loading}>查询</button></form>
    {error&&<p className="notice error" role="alert">{error}</p>}{loading&&<p role="status">正在加载用户与付费记录…</p>}
    {data&&summary&&<><h2>今日概况</h2><div className="metric-grid operations-metrics">
      <Metric label="累计注册用户" value={data.users.total} detail={`含已注销账号；当前正常账号 ${data.users.activeAccounts} 人`}/><Metric label="今日新增用户" value={data.users.todayNew}/><Metric label="今日日活 · 已记录行为" value={data.users.todayActive??'暂无数据'}/>
      <Metric label="今日付费订单" value={data.today.orders}/><Metric label="今日付费人数" value={data.today.payers}/><Metric label="今日支付金额" value={amounts(data.today)} detail={data.today.pending?`${data.today.pending} 条金额待核对`:'未扣退款及渠道费用'}/>
    </div><h2>用户增长与活跃</h2><p className="muted">日活按已上报的产品操作去重，同一账号每天计一人；不含仅打开、游客及未上报的离线使用。{data.activitySince?`记录始于 ${data.activitySince}，首日及此前显示暂无数据。`:'暂无行为记录。'} 用户统计沿用账号库，未标记的内部账号无法自动排除。</p>
    <div className="operations-charts"><Trend title="每日新增用户" bars rows={data.daily.map(row=>({date:row.date,value:row.newUsers}))}/><Trend title="每日活跃用户 · 已记录行为" rows={data.daily.map(row=>({date:row.date,value:row.activeUsers}))}/></div>
    <div className="rules-actions"><button onClick={()=>setDailyOpen(v=>!v)}>{dailyOpen?'收起每日明细':'查看每日明细'}</button><button onClick={()=>exportCsv(`用户每日明细-${range.from}-${range.to}`,[['日期（北京时间）','新增用户','日活（已记录行为）'],...data.daily.map(row=>[row.date,row.newUsers,row.activeUsers??'暂无数据'])])}>导出每日明细</button></div>
    {dailyOpen&&<div className="rules-table-scroll"><table className="rules-table"><thead><tr><th>日期</th><th>新增用户</th><th>日活 · 已记录行为</th></tr></thead><tbody>{[...data.daily].reverse().map(row=><tr key={row.date}><td>{row.date}</td><td>{row.newUsers}</td><td>{row.activeUsers??'暂无数据'}</td></tr>)}</tbody></table></div>}
    <h2>付费订单</h2><p className="muted">{data.from} 至 {data.to} · 正式支付与备注收款；沙盒、赠送、纯抵扣免费开通不计入。退款保留在原成交日，退款金额为该批订单的当前累计退款。</p>
    <div className="operations-channel-grid">{data.channels.filter(c=>['apple','android','voucher'].includes(c.channel)||c.summary.orders||c.summary.pending).map(c=><button className={channel===c.channel?'selected':''} key={c.channel} onClick={()=>{setChannel(c.channel);setPage(1);}}><span>{channels[c.channel]}</span><strong>{amounts(c.summary)}</strong><small>{c.summary.orders} 笔 · {c.summary.payers} 人{c.summary.pending?` · ${c.summary.pending} 条待核对`:''}</small></button>)}</div>
    <div className="report-filters"><label>付费渠道<select value={channel} onChange={e=>{setChannel(e.target.value as typeof channel);setPage(1);}}><option value="all">全部渠道</option>{Object.entries(channels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button onClick={exportOrders}>导出所选渠道全部记录</button></div>
    <div className="metric-grid"><Metric label="支付成功订单" value={summary.orders}/><Metric label="付费人数" value={summary.payers}/><Metric label="支付金额" value={amounts(summary)} detail="按币种汇总；未扣渠道费用"/><Metric label="该批订单退款金额" value={amounts(summary,'refunded')} detail="班主任线下退款需人工核对"/></div>
    {summary.pending>0&&<p className="notice">有 {summary.pending} 条金额或收款待核对，未确认金额不计入支付金额；优惠券待核对记录也不计入付费笔数和人数。</p>}
    <p className="muted">班主任优惠券以原始备注明确的实付金额统计，按开通时间归属；不代表微信账单已对账。微信扫码单独列示，不混入安卓支付。</p>
    <div className="rules-actions"><button onClick={()=>setChartMode('orders')} aria-pressed={chartMode==='orders'}>每日订单数量</button><button onClick={()=>setChartMode('paid')} aria-pressed={chartMode==='paid'}>每日人民币支付金额</button></div><Trend title={chartMode==='orders'?'每日付费订单':'每日人民币支付金额（元）'} bars rows={trend}/>
    <div className="rules-table-scroll"><table className="rules-table"><thead><tr><th>支付／开通时间</th><th>用户</th><th>商品／渠道</th><th>实付金额</th><th>状态</th><th>详情</th></tr></thead><tbody>{orders.slice((page-1)*20,page*20).map(order=><tr key={order.id}><td>{time(order.paidAt)}</td><td><button className="link-button" onClick={()=>onUser(order.accountId)}>{order.displayName||order.accountId}</button></td><td>{order.product}<br/><span className="muted">{channels[order.channel]}</span></td><td>{order.amount===null||!order.currency?'待核对':money(order.amount,order.currency)}</td><td>{states[order.status]??order.status}</td><td><button onClick={()=>setSelected(order)}>查看详情</button></td></tr>)}</tbody></table>{!orders.length&&<p className="muted">该时间段没有符合条件的付费记录。</p>}</div>
    <div className="rules-actions"><button disabled={page===1} onClick={()=>setPage(v=>v-1)}>上一页</button><span>第 {page} / {Math.max(1,Math.ceil(orders.length/20))} 页 · {orders.length} 条</span><button disabled={page*20>=orders.length} onClick={()=>setPage(v=>v+1)}>下一页</button></div>
    {selected&&<OrderDetail order={selected} onClose={()=>setSelected(undefined)} onUser={onUser}/>}</>}
  </section>;
}

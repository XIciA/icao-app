import { useMemo, useRef, useState } from 'react';
import { opsApi } from './api';
import './word-coverage.css';

type Match = {
  word: string; status: 'missing'|'incomplete'|'review'; reason: string; count: number;
  occurrences: {source:string; id:string; version:string; location:string; raw:string; context:string}[];
};
type Check = {
  checkedAt:string;dictionaryVersion:string;draftsIncluded:boolean;
  sources: {id:string;title:string;status:'ok'|'empty'|'error'|'partial';version?:string;texts:number;tokens:number;note?:string}[];
  items:Match[];examplesTruncated?:boolean;omittedOccurrences?:number;
};
const labels = {missing:'缺词',incomplete:'词条不完整',review:'待判断'};
const sourceStatus = {ok:'已检查',partial:'部分完成',empty:'无可查文本',error:'读取失败'};
const instruction='请按 docs/workstreams/app-experience-and-discovery/word-lookup-maintenance.md 处理我附上的检查结果。复核当前内容和词典版本，区分缺词、词条不完整、查找故障和待判断项。对可确认且现有工具支持的词条制作可审查批次并校验，列出未解决的问题及原因。只处理本次清单，不改学习词书、个人收藏或正式环境。';
export function WordCoverage(){
  const [report,setReport]=useState<Check>();
  const [running,setRunning]=useState(false);
  const [notice,setNotice]=useState('');
  const [filter,setFilter]=useState('');
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(50);
  const lock=useRef(false);
  const run=async()=>{
    if(lock.current)return;
    setRunning(true);lock.current=true;setNotice('');
    try{
      const result=await opsApi<Check>('/v1/admin/vocabulary/lookup-check',{method:'POST',body:'{}'});
      if(!Array.isArray(result.sources)||!Array.isArray(result.items))throw new Error('invalid_report');
      if(report){
        const previous=new Set(report.items.map(i=>i.word));
        const current=new Set(result.items.map(i=>i.word));
        const unmatched=[...previous].filter(word=>!current.has(word)).length;
        setNotice('与上次相比，本次未检出 '+unmatched+' 个原有问题词，新增 '+[...current].filter(w=>!previous.has(w)).length+' 个。请同时核对来源范围。');
      }
      setReport(result);setFilter('');setQuery('');setLimit(50);
    }catch{setNotice('本次检查未能完成，请稍后重试。'+(report?'下方保留上次检查结果。':''));}
    finally{lock.current=false;setRunning(false);}
  };
  const shown=useMemo(()=>report?.items.filter(i=>(!filter||i.status===filter)&&(!query||i.word.toLowerCase().includes(query.trim().toLowerCase())))??[],[filter,query,report]);
  const exportFile=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({instruction,...report},null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='查词检查-'+report!.checkedAt.slice(0,10)+'.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  const copy=async()=>{
    try{await navigator.clipboard.writeText(instruction+'\n'+JSON.stringify({...report,items:shown}));setNotice('已复制当前筛选的 '+shown.length+' 个词及检查范围，可交给 Codex 复核。');}
    catch{setNotice('复制未成功，请下载检查清单。');}
  };
  return <section className="va-check" aria-busy={running}>
    <div className="va-row"><div><h2>全局查词检查</h2><p>核对已发布的题库、热点和发现内容。只读检查，不改词典、收藏或发布状态。</p></div>
      <button className="primary" onClick={run} disabled={running}>{running?'正在核对…':report?'重新检查':'开始检查'}</button>
    </div>
    {notice&&<p className="notice" role="status">{notice}</p>}
    {report&&<>
      <p>检查于 {new Date(report.checkedAt).toLocaleString()} · 词典 {report.dictionaryVersion} · {report.draftsIncluded?'包含草稿':'不含草稿'}</p>
      <div className="va-grid">{report.sources.map(s=><div key={s.id}>
        <strong>{s.title}</strong> <span className={'state-pill '+(s.status==='ok'?'ok':'hold')}>{sourceStatus[s.status]}</span>
        <p>{s.texts} 条文本 · {s.tokens} 个词次</p>{s.note&&<small>{s.note}</small>}
      </div>)}</div>
      {report.sources.some(s=>s.status!=='ok')&&<p className="notice">有来源未完整检查。下列统计仅反映已处理的文本。</p>}
      {!!report.omittedOccurrences&&<p className="notice">达到明细上限，另有 {report.omittedOccurrences} 次未列入清单。</p>}
      {report.examplesTruncated&&<p className="notice">重复出现的词会合并统计。页面和下载清单只保留部分例句与出处。</p>}
      <div className="va-row"><h2>待复核 · {report.items.length} 词</h2>
        <button onClick={exportFile}>下载检查清单</button><button disabled={!shown.length} onClick={copy}>复制给 Codex · {shown.length}</button>
      </div>
      <div className="va-row"><input aria-label="搜索问题词" placeholder="搜索问题词" value={query} onChange={e=>{setQuery(e.target.value);setLimit(50);}}/>
        <select aria-label="复核类别" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(50);}}><option value="">全部类型</option>
          {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label} · {report.items.filter(i=>i.status===key).length}</option>)}
        </select>
      </div>
      {shown.slice(0,limit).map(i=><details key={i.word+'-'+i.status}>
        <summary><strong>{i.word}</strong>　{labels[i.status]} · {i.count} 次　{i.reason}</summary>
        {i.occurrences.slice(0,6).map((o,n)=><p key={n}>{o.source} · {o.id} · {o.location}　{o.context}</p>)}
        {i.occurrences.length>6&&<small>已展示前 6 处，更多出处见导出清单。</small>}
      </details>)}
      {!shown.length&&<p>本次范围内没有符合条件的词条。</p>}
      {shown.length>limit&&<button onClick={()=>setLimit(n=>n+50)}>再看 50 个</button>}
    </>}
  </section>;
}

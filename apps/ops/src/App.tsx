import { TeachingPage } from './TeachingPage';
import { OperationsDataPage } from './OperationsDataPage';
import appBrandLogo from '../../../assets/images/icon-native.png';
import { DiscoveryManager } from './DiscoveryManager';
import { VocabularyPage } from './VocabularyPage';
import { ContentOrdersPage } from './ContentOrdersPage';
import { ReportsPage } from './ReportsPage';
import { EntitlementsPage } from './UsersPage';
import type { OpsStaffSession } from '@icao/contracts';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { clearSession, opsApi, readSession, writeSession, OPS_SESSION_EXPIRED } from './api';
import { FeedbackPage } from './FeedbackPage';
import { AiRulesPage } from './AiRulesPage';
import { StabilityPage } from './StabilityPage';

function ErrorNotice({ error }: { error?: string }) {
  return error ? <p className="notice error" role="alert">请求未完成：{error}</p> : null;
}

function Login({ onLogin }: { onLogin: (session: OpsStaffSession) => void }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const form = new FormData(event.currentTarget);
    try {
      const session = await opsApi<OpsStaffSession>('/v1/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: form.get('email'),
          password: form.get('password'),
          deviceName: navigator.userAgent.slice(0, 100),
        }),
      }, false);
      writeSession(session);
      onLogin(session);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }
  return <main className="login-shell">
    <section className="login-card">
      <img className="brand-mark" src={appBrandLogo} alt="听你五个" />
      <h1>运营后台</h1>
      <p className="muted">仅限获授权的公司工作人员。所有查询与变更都会记录审计。</p>
      <form onSubmit={submit} className="form-stack">
        <label>账号<input name="email" type="email" autoComplete="username" required /></label>
        <label>密码<input name="password" type="password" autoComplete="current-password" minLength={12} required /></label>
        <ErrorNotice error={error} />
        <button className="primary" disabled={busy}>{busy ? '正在校验…' : '安全登录'}</button>
      </form>
    </section>
  </main>;
}

export type AiRulesPageProps = { onDirtyChange: (dirty: boolean) => void };
export function App({ renderAiRules }: { renderAiRules?: (props: AiRulesPageProps) => ReactNode } = {}) {
  const teachingTestWorkspace=location.hostname==='127.0.0.1'&&location.port==='8301';
  const [session, setSession] = useState(readSession());
  const [local, setLocal] = useState(false);
  const [connecting, setConnecting] = useState(location.port === '4173');
  useEffect(() => { if (location.port !== '4173') return; void opsApi<{staff: OpsStaffSession['staff']}>('/local/session', {}, false).then(({staff}) => { setSession({staff} as OpsStaffSession); setLocal(true); }).catch(() => {}).finally(()=>setConnecting(false)); }, []);
  useEffect(()=>{if(location.hostname!=='127.0.0.1'||location.port!=='8301')return;void fetch('/__test/admin-session',{headers:{'x-icao-workbench':'1'},cache:'no-store'}).then(r=>{if(!r.ok)throw new Error();return r.json();}).then(value=>{writeSession(value);setSession(value);setPage('teaching');}).catch(()=>{});},[]);
  const [page, setPage] = useState<'stability' | 'discovery' | 'vocabulary' | 'content' | 'feedback' | 'ai' | 'usage' | 'clicks' | 'entitlements' | 'operations' | 'teaching'>('feedback');
  const [userQuery, setUserQuery] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const expired = () => { setSession(undefined); setDirty(false); setError(undefined); };
    window.addEventListener(OPS_SESSION_EXPIRED, expired);
    return () => window.removeEventListener(OPS_SESSION_EXPIRED, expired);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const leave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [dirty]);
  function mayLeave() { return !dirty || window.confirm('有尚未保存的修改，确定放弃吗？'); }
  function changePage(next: typeof page) {
    if (next === page || !mayLeave()) return;
    setDirty(false); document.documentElement.scrollTop=0; setPage(next); setError(undefined);
  }
  async function logout() {
    if (!mayLeave()) return;
    try {
      await opsApi('/v1/admin/auth/logout', { method: 'POST' });
      clearSession(); setSession(undefined); setDirty(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '退出失败，请重试'); }
  }
  if (!session && location.port === '4173') return <main className="login-shell"><section className="login-card"><h1>听你五个 · 管理后台</h1><p>{connecting ? '正在连接真实服务器…' : '连接暂不可用，请重新打开桌面的后台入口。'}</p><button onClick={()=>location.reload()}>重新连接</button></section></main>;
  if (!session) return <Login onLogin={setSession} />;
  const groups = [
    ['用户与教学', [['entitlements','用户权益'],['teaching','飞猪教学'],['feedback','用户反馈']]],
    ['内容管理', [['discovery','发现页管理'],['content','资源发布'],['vocabulary','词库管理']]],
    ['数据与质量', [['operations','运营数据'],['clicks','点击统计'],['stability','稳定性看板'],['usage','用量与费用']]],
  ] as const;
  const visible = (key: typeof page) => session.staff.role==='admin' || !['teaching','operations','stability','vocabulary','discovery','ai'].includes(key);
  return <main className="ops-shell">
    <header className="ops-header">
      <div className="ops-brand"><img src={appBrandLogo} alt="" />听你五个<span>管理后台</span></div>
      <nav aria-label="管理功能" className="ops-tabs">
        {groups.map(([title,items])=>items.some(([key])=>visible(key))&&<div key={title}>
          <small>{title}</small>
          {items.map(([key,label])=>visible(key)&&<button key={key} className={page===key?'active':''}
            aria-current={page===key?'page':undefined} onClick={()=>changePage(key)}>{label}</button>)}
        </div>)}
      </nav>
      <select className="ops-picker" aria-label="管理功能" value={page} onChange={e=>changePage(e.target.value as typeof page)}>
        {groups.map(([title,items])=><optgroup key={title} label={title}>{items.map(([key,label])=>
          visible(key)&&<option key={key} value={key}>{label}</option>)}</optgroup>)}
      </select>
      <div className="ops-session"><span>{teachingTestWorkspace?"独立测试数据":local ? "本地连接 · 正式数据" : session.staff.email}</span>{!local && !teachingTestWorkspace && <button className="link-button" onClick={() => void logout()}>退出</button>}</div>
    </header>
    <div className="ops-content"><ErrorNotice error={error} />
      {page === 'teaching' && session.staff.role === 'admin' ? <TeachingPage /> : page === 'operations' && session.staff.role === 'admin' ? <OperationsDataPage onUser={id=>{setUserQuery(id);changePage('entitlements');}} /> : page === 'vocabulary' && session.staff.role === 'admin' ? <VocabularyPage actorId={session.staff.id} onDirtyChange={setDirty}/> : page === 'stability' ? <StabilityPage onUsage={() => changePage('usage')} /> : page === 'discovery' && session.staff.role === 'admin' ? <DiscoveryManager onDirtyChange={setDirty}/> : page === 'content' ? <ContentOrdersPage admin={session.staff.role==='admin'} /> : page === 'feedback' ? <FeedbackPage /> : page === 'usage' || page === 'clicks' ? <>{page==='usage'&&session.staff.role==='admin'&&<button onClick={()=>changePage('ai')}>调整用量规则</button>}<ReportsPage key={page} kind={page} /></> : page === 'entitlements' ? <EntitlementsPage initialQuery={userQuery} /> : session.staff.role !== 'admin'
        ? <p className="notice">当前账号没有调整 AI 额度的权限。</p>
        : renderAiRules?.({ onDirtyChange: setDirty }) ?? <AiRulesPage onDirtyChange={setDirty} />}
    </div>
  </main>;
}

// Only imported by integration.mjs in the disposable socket-only Postgres fixture.
// No preview routes, credentials or SMS substitutes are part of the deployed build.
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { randomUUID } from 'node:crypto';
export async function localPreview({ app, root, ids, accounts, token, origin }) {
  for (const n of ['13800000001', '13800000002']) {
    const code =
      'RY5-' + randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase().match(/.{4}/g).join('-');
    await root`insert into gift.coupons(account,code,issued,channel,days) values(${accounts.get(n)},${code},'2026-12-25 12:00+08','moment',${n.endsWith('1') ? 20 : 10})`;
  }
  // Keep the entire registration demonstration offline. Only synthetic numbers accepted.
  app.post('/preview/register', async (r, res) => {
    const { phone, pin } = r.body;
    if (!/^1380000[0-9]{4}$/.test(phone) || pin !== token) return res.code(400).send({ error: 'invalid' });
    const id = randomUUID(),
      uid = randomUUID();
    if (!ids.has('+86' + phone)) {
      await root.begin(async (tx) => {
        await tx`insert into auth.users(id,phone) values(${uid},${'86' + phone})`;
        await tx`insert into public.accounts(id,created_at) values(${id},now())`;
        await tx`insert into public.account_identities(auth_user_id,account_id,created_at) values(${uid},${id},now())`;
      });
      ids.set('+86' + phone, uid);
    }
    return { ok: true };
  });
  app.get('/preview/register', async (_r, res) =>
    res.type('text/html; charset=utf-8')
      .send(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>本地注册演示</title>
  <body style="background:#fff7ee;color:#5d2018;font:16px/1.6 system-ui;margin:10vh auto;width:min(88%,380px)">
  <h2>听你五个 · 模拟注册</h2><p>仅供本机体验，不发短信。测试号码以 1380000 开头，后四位可自选。</p>
  <form id="demo"><label>测试手机号<input name="phone" value="13800000010" required pattern="1380000[0-9]{4}"></label><label>测试验证码<input name="pin" required placeholder="${token}"></label><button>验证码登录 / 注册</button></form><p id="msg" role="status"></p><a href="/">返回活动页</a>
  <style>input,button{display:block;box-sizing:border-box;width:100%;padding:14px;border-radius:12px;margin:6px 0 18px;font:inherit;border:1px solid #dec6b9}button{background:#af2320;color:white}</style><script src="/preview.js"></script></body></html>`),
  );
  app.get('/preview.js', async (_r, res) =>
    res.type('text/javascript').send(`
    const form=document.querySelector('#demo');
    if(form)form.onsubmit=async e=>{
      e.preventDefault();
      const payload=Object.fromEntries(new FormData(form));
      const result=await fetch('/preview/register',{method:'POST',headers:{'X-Gift':'1','Content-Type':'application/json'},body:JSON.stringify(payload)});
      document.querySelector('#msg').textContent=result.ok?'注册完成。回到原活动页，用同一手机号领取。':'请检查测试号码和验证码。';
      if(result.ok)form.hidden=true;
    };
    const login=document.getElementById('access');
    if(login && !document.documentElement.hasAttribute("data-session")){
      document.getElementById('mail').value='gift';
      document.getElementById('pwd').value='preview-only';
      login.requestSubmit(login.querySelector('button'));
    }
    const study=document.getElementById('study');
    if(study)study.addEventListener('click',e=>{
      e.preventDefault();
      document.getElementById('pass-note').textContent='本机演示已完成，正式页面将在此进入学习。';
    });
    const sheet=document.getElementById('sheet-body');
    if(sheet)new MutationObserver(()=>{
      const mobile=document.getElementById('mobile');
      if(!mobile||sheet.querySelector('.demo-note'))return;
      const note=document.createElement('p');note.className='demo-note sheet-note';
      note.textContent='本机测试 13800000001 · 验证码 ${token}';
      sheet.prepend(note);
    }).observe(sheet,{childList:true});
  `),
  );
  app.addHook('onSend', async (r, res, data) => {
    if (r.method !== 'GET' || !Buffer.isBuffer(data)) return data;
    if (r.url === '/admin.js' && !r.headers.cookie?.includes('gift-admin='))
      return data.toString().replace('report(true);', '');
    if (r.url === '/app.js')
      return data
        .toString()
        .replaceAll('https://readyoufife.com/auth/login', '/preview/register')
        .replaceAll('https://readyoufife.com/download', '/preview/register')
        .replace('请使用最新收到的验证码。', '本地测试验证码 ' + token + '，不会发送短信。');
    if (!['/', '/christmas', '/admin', '/admin/'].includes(r.url.split('?')[0])) return data;
    return data
      .toString()
      .replace(
        '<html lang="zh-CN">',
        r.headers.cookie?.includes('gift-admin=')
          ? '<html lang="zh-CN" data-session>'
          : '<html lang="zh-CN">',
      )
      .replace('https://readyoufife.com/', '/')
      .replace('</body>', '<script src="/preview.js"></script></body>')
      .replace('使用 Gift 账号或原管理员邮箱登录', '本地测试数据 · 不影响实际会员')
      .replace('当前活动', '本机演示 · 当前活动');
  });
  await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' });
}

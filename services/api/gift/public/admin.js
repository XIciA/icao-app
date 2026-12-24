'use strict';
const $ = (id) => document.getElementById(id);
const posterNames = {
  internal: '内部推广',
  official: '公众号',
  moment: '朋友圈',
  xhs: '小红书',
  douyin: '抖音',
  other: '其他备用',
  invite: '用户自行宣传',
};
const sources = {
  ...posterNames,
  group: '微信群',
  academy: '课程',
  bilibili: 'B站',
  direct: '直接访问',
};
const names = { soon: '预热中', claim: '领券与助力中', redeem: '兑换中', ended: '活动结束' };
const when = (s) =>
  s ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—';
function el(tag, content, cls) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const part of [content].flat()) n.append(part ?? '—');
  return n;
}
for (const [k, v] of Object.entries(sources)) $('channel').add(new Option(v, k));
function table(id, labels, rows) {
  const t = el(
    'table',
    el(
      'thead',
      el(
        'tr',
        labels.map((label) => el('th', label)),
      ),
    ),
  );
  t.append(
    el(
      'tbody',
      rows.map((row) =>
        el(
          'tr',
          row.map((value) => el('td', value)),
        ),
      ),
    ),
  );
  $(id).replaceChildren(rows.length ? t : el('p', '暂无记录'));
}
let page = 0,
  selected,
  seq = 0;
function signedOut() {
  seq++;
  selected = null;
  page = 0;
  $('workspace').hidden = $('user').hidden = true;
  $('login').hidden = false;
  $('detail').close();
  for (const id of ['email', 'list', 'info', 'audit', 'daily', 'metrics', 'sources']) $(id).replaceChildren();
  $('search').reset();
  $('change').reset();
  $('access').reset();
}
async function api(path, body = {}) {
  const r = await fetch('/api/admin/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Gift': '1' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) signedOut();
    throw Error(
      path === 'login' && r.status < 429
        ? '请核对账号、密码和登录权限。使用管理员邮箱时，请检查动态口令。'
        : r.status === 409
          ? '请核对手机号、兑换日期和最新状态，刷新后重试。'
          : r.status === 429
            ? '操作频繁，请稍后重试。'
            : r.status === 401 || r.status === 403
              ? '请重新登录管理员账号。'
              : '服务暂时不可用，请稍后重试。',
    );
  }
  return r.json();
}
function error(e) {
  $($('detail').open ? 'err' : 'notice').textContent = e.message;
}
function button(label, fn) {
  const b = el('button', label);
  b.onclick = fn;
  return b;
}
async function show(row, phase) {
  selected = row;
  $('err').textContent = '';
  $('change').reset();
  $('audit').replaceChildren();
  $('detail').querySelector('details').open = false;
  $('info').replaceChildren(
    el('b', [(row.name || '学员') + '　' + (row.phone || '账号不可用')]),
    el('code', row.code),
    el('h2', row.days + ' 天　' + (row.redeemed ? '已核销' : '未核销')),
    el('p', '推广来源　' + (sources[row.channel] || '直接访问')),
    el('p', '注册时间　' + when(row.registered)),
    el('p', '领取时间　' + when(row.issued)),
    el('p', row.redeemed ? '核销于 ' + when(row.redeemed) + ' · ' + row.operator : '2027 年全年可核销'),
    el('hr', ''),
    el('p', '此处只更新券状态。请另到会员后台开通或调整。'),
  );
  $('change').hidden = phase !== 'redeem' || !row.phone;
  $('reason').value = row.redeemed ? '' : '已核对本人账号与券码';
  $('confirm').textContent = row.redeemed ? '确认撤销核销' : '确认核销 ' + row.days + ' 天';
  $('detail').showModal();
  try {
    const history = await api('history', { code: row.code });
    if (row === selected)
      $('audit').replaceChildren(
        ...history.map((h) =>
          el('p', [
            when(h.at),
            el('br', ''),
            h.actor + ' · ' + (h.action === 'redeem' ? '核销' : '撤销') + ' ' + h.days + ' 天',
            el('br', ''),
            h.reason,
          ]),
        ),
        history.length ? '' : '暂无操作记录',
      );
  } catch (e) {
    error(e);
  }
}
async function report(initial = false) {
  const ticket = ++seq;
  $('notice').textContent = '';
  try {
    const data = await api('report', {
      search: $('q').value,
      filter: $('filter').value,
      channel: $('channel').value,
      page,
    });
    if (ticket !== seq) return;
    const { phase, rows, totals: t, breakdown, daily } = data;
    $('login').hidden = true;
    $('user').hidden = $('workspace').hidden = false;
    $('email').textContent = data.email;
    $('phase').textContent = names[phase];
    const total = rows[0]?.matches || 0;
    if (!total && page > 0) {
      page = 0;
      return report();
    }
    $('count').textContent = '共 ' + total + ' 张 · 第 ' + (page + 1) + ' 页';
    $('prev').disabled = !page;
    $('next').disabled = total <= (page + 1) * 30;
    table(
      'list',
      ['学员 / 手机号', '天数', '状态', '操作', '券码', '领取时间', '核销时间', '来源'],
      rows.map((r) => [
        [el('strong', r.name || '学员'), r.phone],
        el('b', r.days + ' 天'),
        el('span', r.redeemed ? '已核销' : '未核销', r.redeemed ? 'ok' : 'pending'),
        button(phase === 'redeem' && !r.redeemed ? '去核销' : '详情', () => show(r, phase)),
        el('code', r.code),
        when(r.issued),
        when(r.redeemed),
        sources[r.channel],
      ]),
    );
    const sum = (k) => breakdown.reduce((a, b) => a + Number(b[k] || 0), 0);
    const cards = {
      独立访客: sum('views'),
      网页注册点击: sum('web'),
      下载页点击: sum('downloads'),
      可归因新增: sum('linked'),
      全站新增: t.registered,
      领券人数: t.coupons,
      助力成功: t.invited,
      '领满 30 天': t.maxed,
      未核销: t.coupons - t.used,
      已核销: t.used,
    };
    $('metrics').replaceChildren(
      ...Object.entries(cards).map(([k, v]) => el('article', [el('small', k), el('b', String(v))])),
    );
    const peak = Math.max(1, ...daily.map((d) => d.visits));
    table(
      'daily',
      ['日期', '新增访客', '下载点击', '领券', '助力', '核销'],
      daily.map((d) => {
        const bar = el('span', '', 'stripe');
        bar.style.width = (d.visits / peak) * 100 + '%';
        return [d.day, [d.visits, bar], d.downloads, d.claims, d.referrals, d.used];
      }),
    );
    table(
      'sources',
      ['来源', '宣传海报', '活动链接', '访客', '网页注册点击', '下载点击', '可归因新增', '领券'],
      Object.entries(sources).map(([key, v]) => {
        const b = breakdown.find((s) => s.channel === key) || {};
        const link = 'https://gift.readyoufife.com/' + (key === 'direct' ? '' : '?from=' + key);
        const poster = el('a', '下载海报');
        poster.href = '/poster-' + key + '.jpg';
        poster.download = '听你五个-圣诞礼物-' + v + '.jpg';
        poster.setAttribute('aria-label', '下载' + v + '海报');
        return [
          v,
          Object.hasOwn(posterNames, key) ? poster : '—',
          button('复制链接', async (e) => {
            const btn = e.currentTarget;
            try {
              await navigator.clipboard.writeText(link);
              btn.textContent = '已复制';
            } catch {
              $('notice').textContent = link;
            }
          }),
          b.views || 0,
          b.web || 0,
          b.downloads || 0,
          b.linked || 0,
          b.claims || 0,
        ];
      }),
    );
  } catch (e) {
    if (!initial || !$('workspace').hidden || !e.message.includes('登录')) error(e);
  }
}
function updateLoginFields() {
  const emailLogin = $('mail').value.includes('@');
  $('factor-row').hidden = !emailLogin;
  if (!emailLogin) $('factor').value = '';
}
$('mail').addEventListener('input', updateLoginFields);
$('mail').addEventListener('change', updateLoginFields);
$('access').addEventListener('reset', () => {
  $('factor-row').hidden = true;
});
window.addEventListener('pageshow', updateLoginFields);
$('access').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const totpCode = $('factor').value.trim();
    const name = $('mail').value.trim().toLowerCase();
    const password = $('pwd').value;
    await api(
      'login',
      name.includes('@')
        ? { email: name, password, ...(totpCode ? { totpCode } : {}) }
        : { username: name, password },
    );
    $('access').reset();
    await report();
  } catch (e) {
    error(e);
  } finally {
    btn.disabled = false;
  }
};
$('change').onsubmit = async (e) => {
  e.preventDefault();
  const row = selected;
  $('confirm').disabled = true;
  try {
    await api('change', {
      code: row.code,
      revision: row.revision,
      action: row.redeemed ? 'undo' : 'redeem',
      reason: $('reason').value,
      last4: $('last').value,
    });
    $('detail').close();
    await report();
    $('notice').textContent = row.redeemed
      ? '已撤销核销，请核对原会员后台。'
      : '已核销，请在原会员后台为该学员开通 ' + row.days + ' 天。';
  } catch (e) {
    error(e);
  } finally {
    $('confirm').disabled = false;
  }
};
$('logout').onclick = async () => {
  try {
    await api('logout');
    signedOut();
  } catch (e) {
    error(e);
  }
};
$('close').onclick = () => $('detail').close();
$('search').onsubmit = (e) => {
  e.preventDefault();
  page = 0;
  report();
};
$('prev').onclick = () => {
  page--;
  report();
};
$('next').onclick = () => {
  page++;
  report();
};
$('refresh').onclick = () => report();
for (const btn of document.querySelectorAll('[data-panel]'))
  btn.onclick = () => {
    for (const n of document.querySelectorAll('[data-panel]')) {
      n.setAttribute('aria-selected', String(n === btn));
      $(n.dataset.panel).hidden = n !== btn;
    }
    report();
  };
report(true);

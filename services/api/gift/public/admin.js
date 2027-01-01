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
const names = { soon: '预热中', claim: '领券中', redeem: '兑换中', ended: '活动结束' };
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
          row.map((value) => el('td', value, value === '—' ? 'empty' : '')),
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
  for (const id of [
    'email',
    'list',
    'info',
    'audit',
    'daily',
    'metrics',
    'sources',
    'events',
    'queue',
    'context',
    'compare',
    'overlap',
    'count',
    'phase',
  ])
    $(id).replaceChildren();
  $('search').reset();
  $('change').reset();
  $('access').reset();
}
async function api(path, body = {}) {
  const r = await fetch('/api/admin/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Gift': '1', 'X-Gift-Campaign': $('campaign').value },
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
const states = {
  unused: '待兑换',
  scheduled: '已预约',
  processing: '开通中',
  used: '已到账',
  failed: '开通异常',
  void: '已作废',
  expired: '已过期',
};
const actions = {
  redeem: '立即开通',
  schedule: '预约开通',
  cancel: '取消预约',
  adjust: '调整天数',
  void: '作废会员券',
  restore: '恢复会员券',
  retry: '重试开通',
  review: '提交纠错',
  resolve: '标记已处理',
  credit: '会员到账',
  extend: '追加到账',
  invite: '好友助力',
  failed: '开通异常',
  undo: '撤销',
  request: '提交兑换',
};
const actorName = (actor) =>
  ({ gift: '班主任', self: '学员自助', system: '系统', invite: '好友助力' })[actor] || actor;
const dateCN = (value) => new Date(+new Date(value) + 28800000).toISOString().slice(0, 10);
let lastTime = 0;
function explain() {
  const action = $('operation').value;
  const row = selected;
  const days = Number($('new-days').value);
  $('date-field').hidden = $('when').disabled = action !== 'schedule';
  $('when').required = action === 'schedule';
  $('days-field').hidden = $('new-days').disabled = action !== 'adjust';
  const start = action === 'schedule' ? Date.parse($('when').value + 'T00:00:00+08:00') : lastTime;
  const duration = action === 'adjust' ? days : row.days;
  const estimate = row.paused
    ? '会员已暂停，新增时长将在恢复后计时。'
    : Number.isFinite(start)
      ? '预计到期 ' +
        when(Math.max(start, Date.parse(row.expires) || 0) + (duration - row.credited) * 86400000) +
        '。'
      : '请选择开通日期。';
  $('explain').textContent =
    {
      redeem: '将向本账号发放 ' + row.days + ' 天会员。' + estimate,
      schedule: '将在预约日零点自动发放。' + estimate,
      cancel: '取消预约后恢复为待兑换，保留原券。',
      adjust: row.credited
        ? '将立即追加 ' + (days - row.credited) + ' 天。' + estimate
        : '仅调整券面天数，保留已有助力记录和预约。',
      void: '将取消未执行的预约并停止兑换。已到账的会员无法作废。',
      restore: '恢复为待兑换，原预约不会自动恢复。',
      retry: '按原记录重试，仅发放未到账的天数。',
      review: '登记纠错原因，保留已发放权益，避免重复开通。',
      resolve: '确认已完成核对。此操作只关闭纠错记录，不改变会员时长。',
    }[action] || '';
  $('confirm').textContent = '确认' + (actions[action] || '操作');
  $('confirm').disabled =
    !action || (action === 'schedule' && row.due_at && dateCN(row.due_at) === $('when').value);
}
for (const id of ['operation', 'when', 'new-days']) $(id).onchange = explain;

async function show(row, phase) {
  selected = row;
  $('err').textContent = '';
  $('change').reset();
  $('audit').replaceChildren();
  $('detail').querySelector('details').open = false;
  const active = Date.parse(row.expires) > lastTime;
  $('info').replaceChildren(
    el('b', [(row.name || '学员') + '　' + (row.phone || '账号不可用')]),
    el('code', row.code),
    el('h2', row.days + ' 天 · ' + states[row.state] + (row.review ? ' · 待纠错' : '')),
    el('p', '实际会员　' + (row.paused ? '已暂停' : active ? '有效至 ' + when(row.expires) : '当前未生效')),
    el('p', '本券到账　' + row.credited + ' 天' + (row.operator ? ' · ' + actorName(row.operator) : '')),
    el(
      'p',
      '领券时间　' +
        when(row.issued) +
        ' · ' +
        (row.campaign === 'newyear' ? labels.newyear : sources[row.channel] || '直接访问'),
    ),
    el('p', '注册时间　' + when(row.registered)),
  );
  const add = (text, cls) => $('info').append(el('p', text, cls));
  if (row.redeemed) add('首次到账　' + when(row.redeemed));
  if (row.due_at) add('计划开通　' + when(row.due_at) + ' · ' + actorName(row.requested_by));
  if (row.problem)
    add(
      (row.problem === 'account' ? '请核对账号状态' : '发放暂未成功') + ' · 重试时间 ' + when(row.retry_at),
      'issue',
    );
  const choices = [];
  if (phase === 'claim' || phase === 'redeem') {
    if (['unused', 'scheduled'].includes(row.state)) {
      choices.push('redeem');
      if (dateCN(lastTime) < '2027-12-31') choices.push('schedule');
      if (row.state === 'scheduled') choices.push('cancel');
      if (row.days !== 7) choices.push('adjust');
      choices.push('void');
    } else if (row.state === 'void') choices.push('restore');
    else if (row.state === 'used' && row.days !== 7 && row.credited < 30) choices.push('adjust');
  }
  if (row.state === 'failed') choices.push('retry');
  if (row.credited) choices.push(row.review ? 'resolve' : 'review');
  $('operation').replaceChildren(
    new Option('请选择操作', ''),
    ...choices.map((a) => new Option(a === 'schedule' && row.due_at ? '修改预约' : actions[a], a)),
  );
  $('when').min = dateCN(lastTime + 86400000);
  $('when').value = row.state === 'scheduled' ? dateCN(row.due_at) : $('when').min;
  $('new-days').replaceChildren(
    ...[10, 20, 30].filter((n) => n !== row.days && n >= row.credited).map((n) => new Option(n + ' 天', n)),
  );
  $('change').hidden = !choices.length || !row.phone;
  explain();
  $('detail').showModal();
  $('detail').scrollTop = 0;
  try {
    const history = await api('history', { code: row.code });
    if (row === selected)
      $('audit').replaceChildren(
        ...history.map((h) =>
          el('p', [
            when(h.at) + ' · ' + actorName(h.actor),
            el('br', ''),
            (h.action === 'redeem' ? '申请开通' : actions[h.action]) +
              ' · ' +
              h.days +
              ' 天 · ' +
              h.reason +
              (h.action === 'schedule' ? ' · ' + dateCN(h.due_at) : ''),
          ]),
        ),
        history.length ? '' : '暂无操作记录',
      );
  } catch (e) {
    error(e);
  }
}
const labels = { newyear: '2027 元旦', christmas: '2026 圣诞' };
const format = (n) => n.toLocaleString('zh-CN');
const rate = (n, total) => (total ? ((100 * n) / total).toFixed(1) + '%' : '—');
let panel = 'stats';
async function switchPanel(target) {
  panel = target;
  for (const btn of document.querySelectorAll('[data-panel]')) {
    btn.setAttribute('aria-selected', String(btn.dataset.panel === target));
    $(btn.dataset.panel).hidden = btn.dataset.panel !== target;
  }
  // Remove sensitive rows when leaving management.
  for (const id of [
    'list',
    'events',
    'audit',
    'info',
    'count',
    'sources',
    'metrics',
    'daily',
    'queue',
    'context',
    'compare',
    'overlap',
  ])
    $(id).replaceChildren();
  $('comparison').hidden = true;
  $('phase').textContent = '更新中…';
  await report();
}
function openScope(key, target = 'stats', filter = 'all', search = '') {
  $('campaign').value = key;
  page = 0;
  $('search').reset();
  $('filter').value = filter;
  $('q').value = search;
  return switchPanel(target);
}
function renderStats({ totals: t, comparison, daily }) {
  const cards = [
    ['独立访客', t.views, '领券转化率 ' + rate(t.linked_visitors, t.views)],
    ['领券人数', t.people, '领取 ' + format(t.coupons) + ' 张'],
    ['到账人数', t.recipients, '到账 ' + format(t.used) + ' 张 · ' + rate(t.used, t.coupons)],
    ['实际到账天数', t.credited, t.campaign === 'newyear' ? '每张 7 天' : '含追加到账'],
  ];
  $('metrics').replaceChildren(
    ...cards.map(([name, value, description]) =>
      el('article', [el('small', name), el('b', format(value)), el('small', description)]),
    ),
  );
  $('comparison').hidden = !comparison.length;
  if (comparison.length) {
    table(
      'compare',
      ['活动', '独立访客', '领券人数', '领券转化率', '到账人数', '到账率', '到账天数', '可归因新增'],
      comparison.map((r) => [
        button(labels[r.campaign], () => openScope(r.campaign)),
        r.views,
        r.people,
        rate(r.linked_visitors, r.views),
        r.recipients,
        rate(r.used, r.coupons),
        r.credited,
        r.linked,
      ]),
    );
    $('overlap').textContent =
      '两场都领券的有 ' +
      format(t.coupons - t.people) +
      ' 人。总览的人数和访客跨活动去重，券张数和到账天数累计。';
  }
  const status = [
    ['failed', t.failed],
    ['review', t.reviews],
    ['scheduled', t.scheduled],
    ['processing', t.processing],
    ['unused', t.unused],
    ['used', t.completed],
    ['void', t.voided],
    ['expired', t.expired],
  ];
  $('queue').replaceChildren(
    ...status.map(([key, n]) => {
      const b = button([states[key] || '待纠错', el('b', format(n))], () =>
        openScope(t.campaign, 'coupons', key),
      );
      if (n && ['failed', 'review'].includes(key)) b.className = 'alert';
      if (n && key === 'scheduled') b.className = 'booked';
      return b;
    }),
  );
  const christmas = t.campaign === 'christmas';
  const contextual = {
    可归因新增: t.linked,
    全站新增: t.registered,
    网页注册点击: t.web,
    下载页点击: t.downloads,
    ...(christmas ? { 助力成功: t.invited, '领满 30 天': t.maxed } : {}),
  };
  $('context').replaceChildren(
    ...Object.entries(contextual).map(([k, v]) => el('span', [k, el('b', format(v))])),
  );
  const peak = Math.max(1, ...daily.map((d) => d.visits));
  table(
    'daily',
    [
      '日期',
      '首次访客',
      '领券张数',
      '到账张数',
      '到账天数',
      '网页注册点击',
      '下载点击',
      ...(christmas ? ['助力'] : []),
    ],
    daily.map((d) => {
      const bar = el('span', '', 'stripe');
      bar.style.width = (d.visits / peak) * 100 + '%';
      return [
        d.day,
        [d.visits, bar],
        d.claims,
        d.used,
        d.credited,
        d.web,
        d.downloads,
        ...(christmas ? [d.referrals] : []),
      ];
    }),
  );
}
async function copyLink(e, link) {
  const btn = e.currentTarget;
  try {
    await navigator.clipboard.writeText(link);
    btn.textContent = '已复制';
  } catch {
    $('notice').textContent = link;
  }
}
$('url').textContent = location.origin + '/';
$('copy').onclick = (e) => copyLink(e, location.origin + '/');
function renderLegacy(breakdown) {
  table(
    'sources',
    ['来源', '宣传海报', '活动链接', '访客', '网页注册点击', '下载点击', '可归因新增', '领券'],
    Object.entries(sources).map(([key, v]) => {
      const b = breakdown.find((s) => s.channel === key) || {};
      const link = location.origin + '/christmas' + (key === 'direct' ? '' : '?from=' + key);
      const poster = el('a', '下载海报');
      poster.href = '/poster-' + key + '.jpg';
      poster.download = '听你五个-圣诞礼物-' + v + '.jpg';
      poster.setAttribute('aria-label', '下载' + v + '海报');
      return [
        v,
        Object.hasOwn(posterNames, key) ? poster : '—',
        button('复制链接', (e) => copyLink(e, link)),
        b.views || 0,
        b.web || 0,
        b.downloads || 0,
        b.linked || 0,
        b.claims || 0,
      ];
    }),
  );
}
async function report(initial = false) {
  const ticket = ++seq;
  const scope = $('campaign').value;
  const legacy = scope === 'christmas';
  const all = scope === 'all';
  $('notice').textContent = '';
  $('promotion').hidden = all;
  $('promotion').parentElement.classList.toggle('compact', all);
  $('promotion').textContent = legacy ? '推广渠道' : '活动海报';
  $('poster').hidden = scope !== 'newyear';
  $('legacy-posters').hidden = !legacy;
  $('channel').hidden = !legacy;
  $('search').classList.toggle('simple', !legacy);
  try {
    const data = await api('report', {
      panel,
      search: panel === 'coupons' ? $('q').value : '',
      filter: panel === 'coupons' ? $('filter').value : 'all',
      channel: legacy && panel === 'coupons' ? $('channel').value : 'all',
      page,
    });
    if (ticket !== seq) return;
    const { phase, rows } = data;
    lastTime = data.now;
    $('login').hidden = true;
    $('user').hidden = $('workspace').hidden = false;
    $('email').textContent = data.email;
    $('phase').textContent =
      (all ? '两场合计' : names[phase]) +
      ' · ' +
      new Date(data.now).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Shanghai',
        hourCycle: 'h23',
      }) +
      ' 更新';
    if (panel === 'stats') return renderStats(data);
    if (panel === 'channels') return legacy ? renderLegacy(data.breakdown) : undefined;
    if (panel === 'activity')
      return table(
        'events',
        [...(all ? ['活动'] : []), '时间', '操作人', '操作', '券码', '券面', '备注'],
        data.events.map((h) => [
          ...(all ? [labels[h.campaign]] : []),
          when(h.at),
          actorName(h.actor),
          h.action === 'redeem' ? '申请开通' : actions[h.action],
          el('code', h.code),
          h.days + ' 天',
          h.reason,
        ]),
      );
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
      [
        '学员 / 手机号',
        '天数',
        '状态',
        '操作',
        '券码',
        '领取时间',
        '预约 / 到账时间',
        ...(legacy ? ['来源'] : []),
      ],
      rows.map((r) => [
        [el('strong', (all ? labels[r.campaign] + ' · ' : '') + (r.name || '学员')), r.phone],
        el('b', r.days + ' 天'),
        el(
          'span',
          (r.review ? '待纠错 · ' : '') + states[r.state],
          r.review || r.problem ? 'issue' : r.state === 'used' ? 'ok' : 'pending',
        ),
        all
          ? button('进入活动', () => openScope(r.campaign, 'coupons', 'all', r.code))
          : button('管理', () => show(r, phase)),
        el('code', r.code),
        when(r.issued),
        when(r.due_at || r.redeemed),
        ...(legacy ? [sources[r.channel]] : []),
      ]),
    );
  } catch (e) {
    if (ticket !== seq && !$('workspace').hidden) return;
    $('phase').textContent = '更新失败，请刷新';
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
    await openScope('newyear');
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
    const action = $('operation').value;
    const result = await api('change', {
      code: row.code,
      intent: 'membership',
      revision: row.revision,
      action,
      reason: $('reason').value,
      last4: $('last').value,
      ...(action === 'schedule' ? { date: $('when').value } : {}),
      ...(action === 'adjust' ? { days: Number($('new-days').value) } : {}),
    });
    $('detail').close();
    await report();
    $('notice').textContent =
      actions[action] + ' · ' + states[result.state] + ' · 本券已到账 ' + result.credited + ' 天';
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
$('campaign').onchange = () => openScope($('campaign').value);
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
  btn.onclick = () => switchPanel(btn.dataset.panel);
report(true);
setInterval(() => {
  if (!document.hidden && !$('workspace').hidden && !$('detail').open && !$('q').matches(':focus'))
    void report();
}, 15000);

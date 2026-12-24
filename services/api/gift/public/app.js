(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const OFFICIAL_DOWNLOAD_URL = 'https://readyoufife.com/download';
  const DAYS_LADDER = [10, 20, 30];
  const CONTACT = '17367473982',
    SHARE = 'https://gift.readyoufife.com/?from=invite';
  const source = new URLSearchParams(location.search).get('from')?.slice(0, 25) || 'direct';
  const store = {};
  try {
    Object.assign(store, JSON.parse(sessionStorage.getItem('gift-navigation') || '{}'));
  } catch {
    /* Optional browser feature. */
  }
  let acc = null,
    phase = 'soon',
    unpacked = false,
    codeExpanded = false,
    toastTimer,
    smsTimer,
    cooldownInterval;
  function saveStore() {
    try {
      sessionStorage.setItem(
        'gift-navigation',
        JSON.stringify({ unpacked: !!store.unpacked, returnedFromDownload: !!store.returnedFromDownload }),
      );
    } catch {
      /* Optional browser feature. */
    }
  }
  const getCurrentAccount = () => acc,
    getCurrentDays = () => acc?.days || 10;
  function drawQR(c, x, y, width) {
    const q = qrcodegen.QrCode.encodeText(SHARE, qrcodegen.QrCode.Ecc.MEDIUM);
    const scale = Math.floor(width / (q.size + 8)),
      inset = Math.floor((width - q.size * scale) / 2);
    c.fillStyle = '#122042';
    for (let i = 0; i < q.size; i++)
      for (let j = 0; j < q.size; j++)
        if (q.getModule(i, j)) c.fillRect(x + inset + i * scale, y + inset + j * scale, scale, scale);
  }
  async function api(path, body = {}) {
    const r = await fetch('/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Gift': '1' },
      body: JSON.stringify(body),
      keepalive: ['download', 'web'].includes(path),
    });
    const data = await r.json();
    if (!r.ok) {
      if (r.status === 401) {
        acc = null;
        render();
      }
      throw Object.assign(
        Error(
          {
            slow: '操作较频繁，请稍后重试。刚注册请等 60 秒再获取验证码。',
            invalid_phone_otp: '验证码有误或已过期，请重新确认。',
            ineligible: '该号码暂不能助力。请使用未助力过的好友注册手机号。',
            closed: '当前不在办理时间内，请刷新页面。',
            login: '请重新验证领券手机号。',
            no_coupon: '该账号没有领取记录，请核对手机号。',
          }[data.error] || '暂时无法完成，请稍后重试。',
        ),
        { wait: data.retryIn },
      );
    }
    return data;
  }
  function update(data) {
    version++;
    const upgraded = data.pass && (!acc || data.pass.days > acc.days);
    phase = data.phase;
    store.phase = phase === 'redeem' ? '2027' : '2026';
    acc = data.pass;
    unpacked = phase === 'redeem' || (['claim', 'soon'].includes(phase) && Boolean(acc || store.unpacked));
    if (acc) {
      store.returnedFromDownload = false;
      store.unpacked = true;
      saveStore();
    }
    document.body.classList.add('loaded');
    render();
    if (upgraded && !REDUCED_MOTION) {
      $('bp-days').animate(
        [
          { transform: 'translateY(7px)', opacity: 0.3 },
          { transform: 'translateY(0)', opacity: 1 },
        ],
        { duration: 520 },
      );
      for (let i = 0; i < 20; i++) {
        const star = document.createElement('span');
        star.className = 'spark';
        star.textContent = '✦';
        const rect = $('bp-days').getBoundingClientRect();
        star.style.left = rect.left + rect.width / 2 + 'px';
        star.style.top = rect.top + rect.height / 2 + 'px';
        document.body.append(star);
        star.animate(
          [
            { transform: 'scale(.1)' },
            { opacity: 1, offset: 0.35 },
            {
              transform:
                'translate(' +
                Math.cos(i * 2.4) * (70 + i * 6) +
                'px,' +
                Math.sin(i * 2.4) * (70 + i * 6) +
                'px) scale(.5)',
              opacity: 0,
            },
          ],
          { duration: 800 + i * 15 },
        ).onfinish = () => star.remove();
      }
    }
  }
  const snowCanvas = $('snow-canvas');
  const sctx = snowCanvas.getContext('2d');
  let sw = 0,
    sh = 0;
  const flakes = [];

  function initSnow() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    sw = window.innerWidth;
    sh = window.innerHeight;
    snowCanvas.width = Math.floor(sw * dpr);
    snowCanvas.height = Math.floor(sh * dpr);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    flakes.length = 0;
    const count = sw < 600 ? 24 : 40;
    for (let i = 0; i < count; i++) {
      flakes.push({
        x: Math.random() * sw,
        y: Math.random() * sh,
        r: 0.8 + Math.random() * 1.8,
        vy: 0.24 + Math.random() * 0.52,
        vx: -0.14 + Math.random() * 0.28,
        p: Math.random() * Math.PI * 2,
        a: 0.2 + Math.random() * 0.44,
      });
    }
  }

  function tickSnow(t) {
    sctx.clearRect(0, 0, sw, sh);
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy;
      f.x += f.vx + Math.sin(t * 0.0008 + f.p) * 0.2;
      if (f.y > sh + 6) {
        f.y = -6;
        f.x = Math.random() * sw;
      }
      if (f.x > sw + 6) f.x = -6;
      if (f.x < -6) f.x = sw + 6;
      sctx.beginPath();
      sctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      sctx.fillStyle = `rgba(240, 246, 255, ${f.a.toFixed(2)})`;
      sctx.fill();
    }
    requestAnimationFrame(tickSnow);
  }

  initSnow();
  window.addEventListener('resize', initSnow);
  if (!REDUCED_MOTION) requestAnimationFrame(tickSnow);

  function toast(msg) {
    clearTimeout(toastTimer);
    const el = $('toast');
    ($('sheet').open ? $('sheet') : document.body).append(el);
    el.textContent = msg;
    el.classList.add('is-show');
    toastTimer = setTimeout(() => el.classList.remove('is-show'), 2700);
  }

  function closeModalTimers() {
    clearInterval(smsTimer);
    clearInterval(cooldownInterval);
  }

  function showSheet(title, html) {
    closeModalTimers();
    $('sheet-title').textContent = title;
    $('sheet-body').innerHTML = html;
    if (!$('sheet').open) $('sheet').showModal();
  }

  $('sheet-close').addEventListener('click', () => {
    closeModalTimers();
    $('sheet').close();
  });

  $('sheet').addEventListener('click', (e) => {
    if (e.target === $('sheet')) {
      const r = e.target.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        closeModalTimers();
        e.target.close();
      }
    }
  });

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) {
      closeModalTimers();
      $('sheet').close();
    }
  });

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* clipboard permission denied */
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ($('sheet').open ? $('sheet') : document.body).append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      /* clipboard permission denied */
    }
    ta.remove();
    return ok;
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function render() {
    const acc = getCurrentAccount();
    const isClaimed = Boolean(acc);
    const is2027 = store.phase === '2027';
    const invites = acc ? acc.friends.length : 0;
    const days = acc?.days ?? 10;
    const isMax = isClaimed && invites >= 2;
    const returned = !isClaimed && !is2027 && store.returnedFromDownload;

    document.body.classList.toggle('is-unpacked', unpacked);
    document.body.classList.toggle('has-pass', isClaimed);
    document.body.classList.toggle('lookup', is2027 && !isClaimed);
    $('btn-find-top').hidden = isClaimed;

    // Header
    $('date-pill').textContent = is2027 ? '2027 兑换期' : '12.25 — 12.31';
    if (is2027) {
      $('hero-title').textContent = isClaimed ? '你的 2026 圣诞会员券' : '找回我的 2026 圣诞会员券';
      $('hero-sub').textContent = '领券与升级已结束，2027 年全年凭券码兑换';
      $('hero-promise').textContent = '2027 年全年可联系班主任兑换';
    } else {
      $('hero-title').textContent = '免费领 10 天 ICAO 会员券';
      $('hero-sub').textContent = '好友助力，最高可领 30 天';
      $('hero-promise').textContent = '2027 年全年可兑换';
    }

    $('btn-find-top').hidden = isClaimed || phase !== 'claim';
    $('btn-unpack').textContent = '拆开礼物';
    if (phase === 'ended') {
      $('hero-title').textContent = '圣诞活动已结束';
      $('hero-promise').textContent = '感谢参与，祝你一路顺风';
      $('hero-sub').textContent = '';
      $('view-envelope').hidden = true;
      $('view-pass').hidden = true;
      return;
    }
    if (phase === 'redeem') $('hero-sub').textContent = '请在 2027 年 12 月 31 日前兑换';

    $('view-envelope').hidden = unpacked;
    $('view-pass').hidden = !unpacked;
    $('view-envelope').classList.remove('is-opening');

    if (!unpacked) return;
    if (!is2027) $('hero-title').textContent = isClaimed ? '我的圣诞登机牌' : '圣诞礼物已送达';

    // Boarding Pass Header (never repeat days/dates)
    $('bp-header').classList.toggle('bp-header--max', isMax);
    $('bp-pending-chip').hidden = isClaimed;
    $('bp-account-btn').hidden = !isClaimed;
    if (isClaimed) {
      $('bp-account-btn').textContent = acc.phone + ' ▾';
    } else {
      $('bp-pending-chip').textContent = is2027 ? '待查券' : '待领取';
    }

    // Upper Ticket Body (single clean days + single redemption window)
    document.querySelector('.bp-body')?.toggleAttribute('hidden', is2027 && !isClaimed);
    $('bp-days').textContent = days;
    $('bp-kicker').textContent = 'ICAO 会员券';
    $('bp-window').textContent = is2027 ? '2027 兑换期进行中' : '2027 年全年可兑换';

    // 10 -> 20 -> 30 Flight Route (ONLY after claiming)
    $('route-box').hidden = !isClaimed;
    if (isClaimed) {
      const promptMap = ['再获 1 次助力，多得 10 天', '再获 1 次助力，领满 30 天', '已领满 30 天'];
      $('route-prompt').textContent = is2027 ? '2027 年凭券码联系班主任一次核销' : promptMap[Math.min(invites, 2)];

      const fillPct = (Math.min(invites, 2) / 2) * 66.8;
      $('route-fill').style.width = fillPct + '%';

      const track = $('route-track');
      track.querySelectorAll('.stop').forEach((el) => el.remove());
      const subLabels = ['基础券', '邀 1 人', '邀 2 人'];
      DAYS_LADDER.forEach((d, idx) => {
        const el = document.createElement('div');
        const isDone = idx < invites;
        const isNow = idx === invites;
        el.className =
          'stop' + (isDone ? ' is-done' : '') + (isNow ? ' is-now' : '') + (isNow && idx === 2 ? ' is-max' : '');
        let icon = '<span style="width:6px;height:6px;border-radius:50%;background:currentColor"></span>';
        if (isDone) {
          icon =
            '<svg class="ic" style="width:12px;height:12px" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"/></svg>';
        } else if (isNow) {
          icon =
            '<svg viewBox="0 0 24 24" style="width:12px;height:12px;fill:currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" transform="rotate(90 12 12)"/></svg>';
        }
        el.innerHTML = `<div class="stop-dot">${icon}</div><b>${d} 天</b><small>${subLabels[idx]}</small>`;
        track.append(el);
      });
    }

    // Banners
    $('return-banner').hidden = !returned;
    $('phase-2027-banner').hidden = !(isClaimed && is2027);

    // Pending actions (2026 dual entry vs 2027 lookup)
    $('actions-pending').hidden = isClaimed;
    $('pending-dual-2026').hidden = is2027;
    $('pending-hint-2026').hidden = is2027;
    $('btn-claim-2027').hidden = !is2027;
    $('btn-claim').textContent = returned ? '注册好了，去领取' : '已注册 · 立即领取';

    $('btn-claim').disabled = phase === 'soon';
    if (phase === 'soon') {
      $('btn-claim').textContent = '12 月 25 日开领';
      $('hero-promise').textContent = '12 月 25 日开领，2027 年全年可兑换';
      $('return-banner').hidden = true;
    }
    // Claimed collapsible code & invite history
    $('claimed-meta-block').hidden = !isClaimed;
    if (isClaimed) {
      $('code-val').textContent = acc.code;
      $('code-drawer').hidden = !codeExpanded;
      $('btn-toggle-code').textContent = codeExpanded ? '收起专属券码 ▴' : '查看专属券码 ▾';
      $('btn-toggle-code').setAttribute('aria-expanded', String(codeExpanded));
      $('btn-history').textContent = `助力记录 (${invites}/2) ›`;
    }

    // Claimed action blocks
    $('actions-upgrade').hidden = !(isClaimed && !isMax && !is2027);
    $('actions-max').hidden = !(isClaimed && isMax && !is2027);
    $('actions-2027').hidden = !(isClaimed && is2027);

    // Contextual footer links
    $('foot-claimed').hidden = !isClaimed;
    $('btn-save-pass').hidden = isMax && !is2027;
    $('btn-redeem').hidden = is2027;
    if (acc?.redeemed) {
      $('phase-2027-banner').textContent =
        '已核销 · ' +
        new Date(acc.redeemed).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) +
        '，会员开通进度请联系班主任。';
      $('btn-redeem-2027').textContent = '联系班主任';
      $('route-prompt').textContent = '已核销';
      $('btn-save-pass').hidden = true;
    } else {
      $('phase-2027-banner').textContent = '联系班主任，凭券码一次兑换。';
      $('btn-redeem-2027').textContent = '联系班主任兑换';
    }
  }

  function unpackEnvelope() {
    if (unpacked) return;
    store.unpacked = true;
    saveStore();
    if (REDUCED_MOTION) {
      unpacked = true;
      render();
      return;
    }
    const env = $('view-envelope');
    if (env.classList.contains('is-opening')) return;
    env.classList.add('is-opening');
    setTimeout(() => {
      unpacked = true;
      render();
    }, 1080);
  }

  $('envelope-trigger').addEventListener('click', unpackEnvelope);
  $('btn-unpack').addEventListener('click', unpackEnvelope);
  $('btn-toggle-code').addEventListener('click', () => {
    codeExpanded = !codeExpanded;
    render();
  });
  const signupLink = '<button type="button" class="signup" data-reg>还没注册？去注册 →</button>';
  function openRegGuideModal() {
    showSheet(
      '注册听你五个',
      `
    <div class="gift-gap">
      <p class="sheet-desc">选一种方式，用手机号和验证码登录，即可注册。</p>
      <a class="btn-primary btn-link-base" id="web" href="https://readyoufife.com/auth/login" target="_blank" rel="noopener noreferrer">网页注册 · 无需下载</a>
      <a class="btn-secondary btn-link-base" id="download" href="${OFFICIAL_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer">下载 App 注册</a>
      <p class="sheet-desc">${phase === 'soon' ? '12 月 25 日起，' : ''}回到本页，用同一手机号领券。</p>
      <details><summary>不确定怎么注册？</summary><p class="how">网页直接选「验证码登录」。App 打开「我的」→「登录 / 注册」，用手机号登录。微信里无法下载时，可直接选网页注册。</p></details>
      ${phase === 'claim' ? '<button class="signup" id="back-claim">已经注册，去领券 →</button>' : ''}
    </div>`,
    );
    for (const id of ['web', 'download'])
      $(id).onclick = () => {
        store.unpacked = true;
        store.returnedFromDownload = true;
        saveStore();
        if (phase === 'claim') unpacked = true;
        $('sheet').close();
        render();
        api(id, { source }).catch(() => {});
      };
    if ($('back-claim')) $('back-claim').onclick = openSelfVerifyModal;
  }
  $('register').onclick = openRegGuideModal;
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-reg]')) openRegGuideModal();
  });
  const numberField = (
    label,
  ) => `<div class="field"><div class="field-top"><label for="mobile">${label}</label></div>
 <div class="input-box"><span class="input-prefix">+86</span><input id="mobile" type="tel" inputmode="numeric" autocomplete="${label === '手机号' ? 'tel-national' : 'off'}" maxlength="11" pattern="1[3-9][0-9]{9}" required placeholder="请输入 11 位手机号"></div></div>`;
  let sent;
  function openSelfVerifyModal() {
    const find = phase === 'redeem';
    if (phase === 'soon') return openRegGuideModal();
    showSheet(
      find ? '找回会员券' : '验证手机号',
      `
    <p class="sheet-desc">请使用${find ? '领券时' : '在网页或 App 注册听你五个时'}的手机号。</p>
    <form id="verify">${numberField('手机号')}
      <div class="field"><div class="field-top"><label for="pin">短信验证码</label></div>
      <div class="input-box"><input id="pin" autocomplete="one-time-code" pattern="[0-9]{6}" inputmode="numeric" maxlength="6" required placeholder="请输入 6 位验证码"><button type="button" class="code-send-btn" id="send">获取验证码</button></div></div>
      <div class="form-err" id="warn" role="status"></div>
      <button class="btn-primary" id="verify-submit">${find ? '验证并查券' : '验证并领取'}</button>
    </form>
    ${find ? '' : signupLink}`,
    );
    const mobile = $('mobile'),
      pin = $('pin'),
      send = $('send'),
      warn = $('warn'),
      submit = $('verify-submit');
    if (sent) mobile.value = sent.phone;
    function tick() {
      const remain = sent?.phone === mobile.value ? Math.ceil((sent.until - Date.now()) / 1000) : 0;
      send.disabled = remain > 0;
      send.textContent = remain > 0 ? remain + ' 秒' : '获取验证码';
    }
    tick();
    smsTimer = setInterval(tick, 1000);
    mobile.oninput = () => {
      pin.value = '';
      warn.textContent = '';
      tick();
    };
    send.onclick = async () => {
      if (!mobile.reportValidity()) return;
      clearInterval(smsTimer);
      send.disabled = true;
      send.textContent = '发送中';
      const phone = mobile.value;
      try {
        const r = await api('send', { phone });
        sent = { phone, id: r.id, until: Date.now() + r.wait * 1000 };
        warn.style.color = 'var(--ink-muted)';
        warn.textContent = '请使用最新短信验证码。';
        pin.focus();
      } catch (e) {
        if (e.wait) {
          sent = { phone, until: Date.now() + e.wait * 1000 };
          warn.style.color = 'var(--ink-muted)';
          warn.textContent = '刚获取过验证码，请等倒计时结束再获取。';
        } else {
          warn.style.color = 'var(--err)';
          warn.textContent = e.message;
        }
      }
      if (send.isConnected) {
        tick();
        smsTimer = setInterval(tick, 1000);
      }
    };
    $('verify').onsubmit = async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        if (!sent?.id || sent.phone !== mobile.value) throw Error('请先获取验证码。');
        const data = await api('verify', { id: sent.id, phone: mobile.value, token: pin.value });
        sent = null;
        codeExpanded = false;
        $('sheet').close();
        update(data);
        toast(find ? '已找回会员券' : '已领取，券码已为你保存');
      } catch (e) {
        warn.style.color = 'var(--err)';
        warn.textContent = e.message;
      } finally {
        submit.disabled = false;
      }
    };
  }
  $('sheet').onclose = closeModalTimers;
  for (const id of ['btn-claim', 'btn-claim-2027', 'btn-find-top']) $(id).onclick = openSelfVerifyModal;
  $('bp-account-btn').onclick = () => {
    showSheet(
      '切换账号',
      '<p class="sheet-desc">退出后可用原手机号找回会员券。</p><button id="logout" class="btn-primary">退出当前账号</button>',
    );
    $('logout').onclick = async () => {
      try {
        await api('logout');
        sent = null;
        codeExpanded = false;
        $('sheet').close();
        update({ phase, pass: null });
      } catch {
        toast('退出失败，请重试');
      }
    };
  };
  function openFriendVerifyModal() {
    showSheet(
      '好友助力',
      `<p class="sheet-desc">新老用户都能助力，每人仅限一次。</p>
  <form id="assist">${numberField('好友注册手机号')}
    <p class="form-err" id="warn" role="alert"></p>
    <button class="btn-primary" id="check">核验并加 10 天</button></form>`,
    );
    $('assist').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('check'),
        warn = $('warn');
      btn.disabled = true;
      try {
        const data = await api('invite', { phone: $('mobile').value });
        $('sheet').close();
        update(data);
        toast('已升级至 ' + data.pass.days + ' 天，券码不变');
      } catch (e) {
        warn.style.color = 'var(--err)';
        warn.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    };
  }
  $('btn-verify-friend').onclick = openFriendVerifyModal;
  function enableLongPress(canvas) {
    if (!canvas.isConnected) return;
    const img = new Image();
    img.src = canvas.toDataURL('image/png');
    img.alt = canvas.id === 'poster-canvas' ? '长按保存邀请海报' : '长按保存个人登机牌';
    canvas.hidden = true;
    canvas.after(img);
  }
  function drawSharePoster(targetCanvas) {
    const W = 720,
      H = 1280;
    targetCanvas.width = W;
    targetCanvas.height = H;
    const c = targetCanvas.getContext('2d');

    const grad = c.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#0d173a');
    grad.addColorStop(0.65, '#132356');
    grad.addColorStop(1, '#08112b');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);

    const dl = $('btn-dl-poster');
    dl.disabled = true;
    const img = new Image();
    img.onload = () => {
      c.drawImage(img, 0, 0, W, H);
      paintPosterOverlay(c, W, H);
      enableLongPress(targetCanvas);
      dl.disabled = false;
    };
    img.onerror = () => {
      paintPosterOverlay(c, W, H);
      enableLongPress(targetCanvas);
      dl.disabled = false;
    };
    img.src = 'bg-mobile.jpg';
  }

  function paintPosterOverlay(c, W, H) {
    const topScrim = c.createLinearGradient(0, 0, 0, 270);
    topScrim.addColorStop(0, 'rgba(9,18,46,0.72)');
    topScrim.addColorStop(1, 'rgba(9,18,46,0)');
    c.fillStyle = topScrim;
    c.fillRect(0, 0, W, 270);

    const botScrim = c.createLinearGradient(0, H - 360, 0, H);
    botScrim.addColorStop(0, 'rgba(9,18,46,0)');
    botScrim.addColorStop(0.52, 'rgba(9,18,46,0.88)');
    botScrim.addColorStop(1, 'rgba(9,18,46,0.97)');
    c.fillStyle = botScrim;
    c.fillRect(0, H - 360, W, 360);

    c.textAlign = 'center';
    c.fillStyle = '#e6c37e';
    c.font = '500 26px -apple-system, "PingFang SC", sans-serif';
    c.fillText('听你五个 · 圣诞礼物', W / 2, 84);

    c.fillStyle = '#ffffff';
    c.font = '600 48px "Songti SC", Georgia, serif';
    c.fillText('免费领 10 天 ICAO 会员券', W / 2, 148);

    c.fillStyle = '#ffe9ba';
    c.font = '500 25px -apple-system, "PingFang SC", sans-serif';
    c.fillText('2027 年全年可兑换', W / 2, 196);

    // Bottom activity info + activity-page QR (ZERO personal voucher code!)
    c.textAlign = 'left';
    c.fillStyle = '#f5d999';
    c.font = '600 28px "SF Mono", Menlo, monospace';
    c.fillText('12.25 — 12.31', 60, H - 190);

    c.fillStyle = '#ffffff';
    c.font = '600 32px -apple-system, "PingFang SC", sans-serif';
    c.fillText('扫码进入圣诞活动页', 60, H - 138);

    c.fillStyle = 'rgba(240, 244, 255, 0.74)';
    c.font = '400 20px -apple-system, "PingFang SC", sans-serif';
    c.fillText('好友助力，最高可领 30 天', 60, H - 94);

    const qx = W - 216,
      qy = H - 236,
      qs = 156;
    c.fillStyle = '#fffdf8';
    roundRect(c, qx, qy, qs, qs, 16);
    c.fill();
    drawQR(c, qx, qy, qs);
  }

  function openInviteModal() {
    const acc = getCurrentAccount();
    const isMaxed = Boolean(acc && acc.friends.length >= 2);
    const canVerifyMore = Boolean(acc && acc.friends.length < 2 && store.phase === '2026');
    const previewUrl = SHARE;

    const shareCopy = isMaxed
      ? `听你五个送 10 天 ICAO 会员券，2027 年全年可兑换。\n12 月 25 日至 31 日领取：${previewUrl}`
      : `听你五个送 10 天 ICAO 会员券，明年备考再用。新老用户都能领，网页就能注册。把注册手机号私发给我，还能帮我加 10 天。\n12 月 25 日至 31 日领取：${previewUrl}`;

    showSheet(
      isMaxed ? '送好友一份圣诞礼物' : '邀请好友',
      `
      <p class="sheet-desc" style="margin-bottom:10px"><strong>${isMaxed ? '把圣诞活动海报或链接发给同事，Ta 也能免费领 10 天会员券' : '发给好友，再填写好友的注册手机号。新老用户都能助力。'}</strong></p>
      <div class="poster-preview-wrap"><canvas id="poster-canvas"></canvas></div>
      <div class="action-pair" style="margin-bottom:8px">
        <button type="button" class="btn-secondary" id="btn-copy-invite">${isMaxed ? '复制活动链接' : '复制邀请链接'}</button>
        <button type="button" class="btn-primary" id="btn-dl-poster">保存邀请海报</button>
      </div>
      ${canVerifyMore ? '<button type="button" class="btn-ghost-dark" id="btn-invite-to-verify" style="margin-bottom:6px">填写好友手机号</button>' : ''}
      <p class="sheet-note">也可长按保存海报，不含个人券码。</p>
    `,
    );

    const pc = $('poster-canvas');
    drawSharePoster(pc);

    $('btn-copy-invite').addEventListener('click', async () => {
      if (await copyText(shareCopy)) {
        toast('已复制文案与活动链接');
      } else {
        toast('复制失败，请检查剪贴板权限');
      }
    });

    $('btn-dl-poster').addEventListener('click', () => {
      try {
        const a = document.createElement('a');
        a.download = 'ReadYou5-Christmas-Invite-2026.png';
        a.href = pc.toDataURL('image/png');
        a.click();
        toast('邀请海报已生成，也可长按保存');
      } catch {
        toast('当前环境不支持直接下载，请长按海报保存');
      }
    });

    if (canVerifyMore) {
      $('btn-invite-to-verify').addEventListener('click', () => openFriendVerifyModal());
    }
  }

  $('btn-invite').addEventListener('click', openInviteModal);
  $('btn-share-max').addEventListener('click', openInviteModal);

  function renderPersonalPassCanvas(c) {
    const acc = getCurrentAccount();
    if (!acc) return;
    const days = getCurrentDays();
    const isMax = acc.friends.length >= 2;

    const W = 1080,
      H = 680;
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');

    g.fillStyle = '#0d173a';
    g.fillRect(0, 0, W, H);

    const px = 46,
      py = 44,
      pw = W - 92,
      ph = H - 88;
    g.fillStyle = '#fdfaf3';
    roundRect(g, px, py, pw, ph, 28);
    g.fill();

    // Header band
    g.save();
    roundRect(g, px, py, pw, ph, 28);
    g.clip();
    const hg = g.createLinearGradient(px, py, px + pw, py);
    if (isMax) {
      hg.addColorStop(0, '#7c1321');
      hg.addColorStop(1, '#b62435');
    } else {
      hg.addColorStop(0, '#132556');
      hg.addColorStop(1, '#1654b8');
    }
    g.fillStyle = hg;
    g.fillRect(px, py, pw, 92);
    g.restore();

    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = '600 30px -apple-system, "PingFang SC", sans-serif';
    g.fillText('听你五个 · Read You 5', px + 40, py + 58);

    g.textAlign = 'right';
    g.fillStyle = '#fce8bc';
    g.font = '500 22px -apple-system, "PingFang SC", sans-serif';
    g.fillText('圣诞会员券 · 个人留存凭证', px + pw - 40, py + 56);

    // Days + Redemption Window & Tutor Placeholder Contact
    g.textAlign = 'left';
    g.fillStyle = '#5a6782';
    g.font = '500 23px -apple-system, "PingFang SC", sans-serif';
    g.fillText('ICAO 英语备考会员券', px + 40, py + 150);

    g.fillStyle = '#122042';
    g.font = '700 112px "Songti SC", Georgia, serif';
    g.fillText(`${days}`, px + 38, py + 270);

    const numW = g.measureText(`${days}`).width;
    g.font = '600 36px -apple-system, "PingFang SC", sans-serif';
    g.fillText('天', px + 54 + numW, py + 264);

    g.textAlign = 'right';
    g.fillStyle = '#122042';
    g.font = '600 24px -apple-system, "PingFang SC", sans-serif';
    g.fillText('兑换期：2027 年 1 月 1 日 — 12 月 31 日', px + pw - 40, py + 196);

    g.fillStyle = '#5a6782';
    g.font = '400 22px -apple-system, "PingFang SC", sans-serif';
    g.fillText(`班主任微信：${CONTACT}`, px + pw - 40, py + 240);

    g.fillStyle = '#6f7c96';
    g.font = '400 20px -apple-system, "PingFang SC", sans-serif';
    g.fillText('核销时将核对券码与本人领券账号归属，按最终面值一次开通', px + pw - 40, py + 280);

    // Dashed perforation + notches
    const perfY = py + 340;
    g.strokeStyle = 'rgba(18, 32, 66, 0.22)';
    g.lineWidth = 2;
    g.setLineDash([10, 8]);
    g.beginPath();
    g.moveTo(px + 24, perfY);
    g.lineTo(px + pw - 24, perfY);
    g.stroke();
    g.setLineDash([]);

    g.fillStyle = '#0d173a';
    g.beginPath();
    g.arc(px, perfY, 18, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(px + pw, perfY, 18, 0, Math.PI * 2);
    g.fill();

    // Stub code & clear personal-only note
    g.textAlign = 'left';
    g.fillStyle = '#5a6782';
    g.font = '500 22px -apple-system, "PingFang SC", sans-serif';
    g.fillText('专属券码（升级不变 · 仅供本人留存，对外分享请用邀请海报）', px + 40, perfY + 54);

    g.fillStyle = '#122042';
    g.font = '700 48px "SF Mono", Menlo, monospace';
    g.fillText(acc.code, px + 40, perfY + 118, pw - 340);

    g.fillStyle = '#6f7c96';
    g.font = '400 20px -apple-system, "PingFang SC", sans-serif';
    g.fillText('2026.12.25—31 仅领券升级，不提前消耗天数 · 升级后可重新保存', px + 40, perfY + 174);

    // Subtle decorative barcode
    let bx = px + pw - 252;
    g.fillStyle = '#122042';
    const bars = [4, 2, 6, 3, 2, 5, 2, 4, 7, 2, 3, 5, 2, 4, 2, 6, 3, 2, 5, 3, 4, 2, 6, 3, 2, 4];
    bars.forEach((w, idx) => {
      if (idx % 2 === 0) g.fillRect(bx, perfY + 74, w * 2.1, 78);
      bx += w * 2.3;
    });
  }

  function saveBoardingPassPNG() {
    const acc = getCurrentAccount();
    if (!acc) return;
    const days = getCurrentDays();

    showSheet(
      '保存个人登机牌',
      `
      <p class="sheet-desc">请私下保存，兑换时向班主任出示。</p>
      <div class="poster-preview-wrap"><canvas id="personal-pass-canvas" style="width:100%;border-radius:12px"></canvas></div>
      <div class="action-pair">
        <button type="button" class="btn-secondary" id="btn-sheet-copy-code">复制券码</button>
        <button type="button" class="btn-primary" id="btn-dl-pass">下载图片</button>
      </div>
      <p class="sheet-note">仅供本人留存，对外邀友请使用「邀请好友」海报。升级后旧图券码仍有效。</p>
    `,
    );

    const pc = $('personal-pass-canvas');
    renderPersonalPassCanvas(pc);
    enableLongPress(pc);

    $('btn-sheet-copy-code').addEventListener('click', async () => {
      if (await copyText(acc.code)) toast('专属券码已复制');
    });

    $('btn-dl-pass').addEventListener('click', () => {
      try {
        const a = document.createElement('a');
        a.download = `ReadYou5-PersonalPass-${days}Days-${acc.code}.png`;
        a.href = pc.toDataURL('image/png');
        a.click();
        toast(`已下载 ${days} 天个人登机牌`);
      } catch {
        toast('当前环境不支持直接下载，请长按图片保存');
      }
    });
  }

  $('btn-save-pass').addEventListener('click', saveBoardingPassPNG);
  $('btn-save-max').addEventListener('click', saveBoardingPassPNG);

  $('btn-copy-code').addEventListener('click', async () => {
    const acc = getCurrentAccount();
    if (!acc) return;
    if (await copyText(acc.code)) {
      toast('专属券码已复制，请妥善私存');
    } else {
      showSheet(
        '我的专属券码',
        `
        <div class="inset-card"><strong style="font-family:var(--font-mono);font-size:1.1rem">${acc.code}</strong></div>
        <button type="button" class="btn-primary" data-close>知道了</button>
      `,
      );
    }
  });

  $('btn-history').addEventListener('click', () => {
    const acc = getCurrentAccount();
    if (!acc) return;
    const rows = acc.friends
      .map(
        (p, i) => `
      <div class="inset-row">
        <span>${p.masked}</span>
        <strong>${DAYS_LADDER[i]} 天 → ${DAYS_LADDER[i + 1]} 天</strong>
      </div>
    `,
      )
      .join('');

    showSheet(
      '助力记录',
      `
      <div class="inset-card">
        ${rows || '<div style="color:var(--ink-muted)">暂无成功核验的好友。每获得 1 次助力，原券增加 10 天。</div>'}
      </div>
      <p class="sheet-desc">已成功核验 <strong>${acc.friends.length} / 2</strong> 位（仅显示脱敏手机号），当前券面 <strong>${getCurrentDays()} 天</strong>。</p>
      <button type="button" class="btn-primary" data-close>返回登机牌</button>
    `,
    );
  });

  $('btn-rules').onclick = () =>
    showSheet(
      '活动规则',
      `
  <div class="how"><strong>领券 · 2026 年 12 月 25 至 31 日</strong>新老用户验证注册手机号，每人领一张 10 天 ICAO 会员券。${phase === 'soon' || phase === 'claim' ? signupLink : ''}</div>
  <div class="how"><strong>助力 · 每人加 10 天，最高 30 天</strong>填入好友注册手机号即可。新老用户都能助力，全场仅一次，先核验成功者获得。不能给自己助力，不影响本人领券。</div>
  <div class="how"><strong>兑换 · 2027 年全年</strong>凭券码联系班主任，一次开通最终天数。原手机号可查券。以上均为北京时间。</div>
  <button class="btn-primary" data-close>我知道了</button>`,
    );
  $('btn-redeem').onclick = $('btn-redeem-2027').onclick = () => {
    showSheet(
      '联系班主任',
      `<div class="gift-gap"><p class="sheet-desc">2027 年全年，向班主任出示券码，核对领券账号后一次开通。</p><b>班主任微信 ${CONTACT}</b><button class="btn-primary" id="copy">复制微信号</button></div>`,
    );
    $('copy').onclick = async () => {
      $('copy').textContent = (await copyText(CONTACT)) ? '已复制' : '请长按微信号复制';
    };
  };
  let version = 0;
  async function refresh() {
    const n = ++version;
    try {
      const data = await api('status', { source });
      if (n !== version) return;
      if (data.phase !== phase || Boolean(acc) !== Boolean(data.pass)) $('sheet').close();
      update(data);
    } catch {
      if (!document.body.classList.contains('loaded')) {
        showSheet('暂时无法加载', '<button id="retry" class="btn-primary">重新加载</button>');
        $('retry').onclick = () => location.reload();
      }
    }
  }
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  setInterval(() => {
    if (!document.hidden && phase === 'soon') refresh();
  }, 60000);
})();

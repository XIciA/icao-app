(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const ny = document.documentElement.classList.contains('ny');
  // Keep native text available until the poster lettering has decoded.
  const lettering = $('poster-type');
  if (lettering) {
    const showLettering = () => {
      if (lettering.naturalWidth) lettering.parentElement.classList.add('type-ready');
    };
    lettering.addEventListener('load', showLettering);
    showLettering();
  }
  const navigationKey = ny ? 'gift-newyear-navigation' : 'gift-navigation';
  const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const OFFICIAL_DOWNLOAD_URL = 'https://readyoufife.com/download';
  const DAYS_LADDER = [10, 20, 30];
  const CONTACT = '17367473982',
    SHARE = 'https://gift.readyoufife.com/?from=invite';
  const source = new URLSearchParams(location.search).get('from')?.slice(0, 25) || 'direct';
  const store = {};
  try {
    Object.assign(store, JSON.parse(sessionStorage.getItem(navigationKey) || '{}'));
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
        navigationKey,
        JSON.stringify({ unpacked: !!store.unpacked, returnedFromDownload: !!store.returnedFromDownload }),
      );
    } catch {
      /* Optional browser feature. */
    }
  }
  const getCurrentAccount = () => acc,
    getCurrentDays = () => acc?.days || (ny ? 7 : 10);
  async function api(path, body = {}) {
    const r = await fetch('/api/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Gift': '1',
        'X-Gift-Campaign': ny ? 'newyear' : 'christmas',
      },
      body: JSON.stringify(body),
      signal: path === 'status' ? window.AbortSignal?.timeout?.(10000) : undefined,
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
            stale: '会员券已更新，请重新确认。',
            invalid_date: '请选择明天至 2027 年 12 月 31 日之间的日期。',
            slow: '操作频繁，请稍后再试。',
            invalid_phone_otp: '验证码有误或已过期，请重新确认。',
            ineligible: '未能助力，请换一位好友的注册手机号。',
            closed: '当前操作已结束，请刷新查看。',
            login: '请重新验证领券手机号。',
            no_coupon: '该账号没有领取记录，请核对手机号。',
          }[data.error] || '暂时无法完成，请稍后再试。',
        ),
        { wait: data.retryIn },
      );
    }
    return data;
  }
  function update(data) {
    version++;
    const upgraded = data.pass && data.phase === 'claim' && (acc ? data.pass.days > acc.days : unpacked);
    phase = data.phase;
    acc = data.pass;
    unpacked = phase === 'redeem' || (['claim', 'soon'].includes(phase) && Boolean(acc || store.unpacked));
    if (acc) {
      store.returnedFromDownload = false;
      store.unpacked = true;
      saveStore();
    }
    $('load-error').hidden = true;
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
      const rect = $('bp-days').getBoundingClientRect();
      for (let i = 0; i < 10; i++) {
        const star = document.createElement('span');
        star.className = 'spark';
        star.textContent = '✦';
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
        a: 0.19 + Math.random() * 0.32,
      });
    }
  }

  let snowTime = 0;
  function tickSnow(t) {
    requestAnimationFrame(tickSnow);
    if (opening || $('sheet').open || t - snowTime < 32) return;
    snowTime = t;
    sctx.clearRect(0, 0, sw, sh);
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy * 1.6;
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
  }

  if (!ny) {
    initSnow();
    window.addEventListener('resize', initSnow);
  } else if (!REDUCED_MOTION && !navigator.connection?.saveData) {
    const lantern = document.querySelector('.lantern-scene video');
    const syncPlayback = () => {
      if (document.hidden) lantern.pause();
      else lantern.play().catch(() => {}); // Keep the still in low-power mode.
    };
    lantern.muted = true;
    lantern.src = '/lantern-loop.mp4';
    document.addEventListener('visibilitychange', syncPlayback);
    syncPlayback();
  }

  // Use the native media channel for streaming and mobile playback. Keep the
  // user's intent separate from what a particular browser permits right now.
  const musicButton = $('music-toggle');
  const music = document.createElement('audio');
  const muteKey = ny ? 'gift-newyear-muted' : 'gift-muted';
  const musicName = ny ? '新年音乐' : '圣诞音乐';
  let quiet = false;
  try {
    quiet = window.localStorage.getItem(muteKey) === 'yes';
  } catch {
    // Storage may be disabled inside an in-app browser.
  }
  let requested = ny && !quiet;
  let musicRequest = 0;
  music.loop = true;
  music.preload = 'none';
  music.setAttribute('playsinline', '');
  music.setAttribute('webkit-playsinline', '');
  music.src = ny ? '/newyear.mp3' : '/snowflight.mp3';
  music.hidden = true;
  document.body.append(music);

  function musicState(playing, loading = false) {
    musicButton.setAttribute('aria-pressed', String(playing));
    musicButton.setAttribute('aria-busy', String(loading));
    musicButton.classList.toggle('waiting-for-tap', requested && !playing && !loading);
    musicButton.title = (playing || loading ? '暂停' : '播放') + musicName;
    musicButton.setAttribute('aria-label', musicButton.title);
  }
  function pauseMusic() {
    musicRequest++;
    music.pause();
    musicState(false);
  }
  async function playMusic(manual = false) {
    if (quiet || document.hidden || phase === 'ended') return;
    requested = true;
    if (!music.paused && !music.error) return;
    const request = ++musicRequest;
    musicState(false, true);
    try {
      if (music.error) music.load();
      // Call play synchronously inside the gesture, before any asynchronous work.
      await music.play();
    } catch (error) {
      if (request !== musicRequest) return;
      musicState(false);
      if (manual && error.name !== 'AbortError') toast('音乐暂时无法播放，请再点一次。');
    }
  }
  music.addEventListener('playing', () => {
    if (!requested || document.hidden || phase === 'ended') pauseMusic();
    else musicState(true);
  });
  music.addEventListener('pause', () => {
    if (music.paused) musicState(false);
  });
  music.addEventListener('error', () => musicState(false));
  musicButton.onclick = () => {
    quiet = !music.paused && !music.error;
    requested = !quiet;
    try {
      window.localStorage.setItem(muteKey, quiet ? 'yes' : 'no');
    } catch {
      // Retain the choice in this page.
    }
    if (quiet) pauseMusic();
    else playMusic(true);
  };
  function resumeMusic() {
    if (requested && music.paused) playMusic();
  }
  function resumeOnGesture(event) {
    if (musicButton.contains(event.target)) return;
    resumeMusic();
  }
  if (ny) {
    document.addEventListener('WeixinJSBridgeReady', resumeMusic);
    document.addEventListener('touchend', resumeOnGesture, { capture: true, passive: true });
    document.addEventListener('click', resumeOnGesture, true);
    document.addEventListener('keydown', resumeOnGesture, true);
    resumeMusic();
  }
  window.addEventListener('pagehide', pauseMusic);
  window.addEventListener('pageshow', resumeMusic);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseMusic();
    else resumeMusic();
  });
  if (!ny && !REDUCED_MOTION) requestAnimationFrame(tickSnow);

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
    clearTimeout(toastTimer);
    $('toast').classList.remove('is-show');
    $('sheet-title').textContent = title;
    $('sheet-body').innerHTML = html;
    const sheet = $('sheet');
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    $('sheet-title').focus({ preventScroll: true });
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

  const cnDate = (value) => new Date(+new Date(value) + 28800000).toISOString().slice(0, 10);
  const cnStamp = (value) =>
    new Date(+new Date(value) + 28800000).toISOString().slice(0, 16).replace('T', ' ');
  const expiryLabel = (ticket) => {
    if (ticket?.state === 'scheduled') return ['预约开通', cnDate(ticket.due_at)];
    if (ticket?.state === 'used')
      return ticket.paused
        ? ['时长已到账', '暂停计时']
        : ticket.expires
          ? [Date.parse(ticket.expires) > ticket.now ? '会员到期' : '会员已到期', cnDate(ticket.expires)]
          : ['本券状态', '已到账'];
    if (ticket?.state === 'failed' || ticket?.state === 'processing')
      return ['自动处理', ticket.credited ? '加时中' : '开通中'];
    if (ticket?.state === 'void') return ['券状态', '已作废'];
    return ['兑换截止', '2027-12-31'];
  };

  function exchange(immediate = false) {
    const ticket = acc;
    if (!ticket || !['scheduled', 'unused'].includes(ticket.state)) return;
    const booked = ticket.state === 'scheduled';
    const opened = Date.now();
    const tomorrow = cnDate(ticket.now + 86400000);
    const canBook = tomorrow <= '2027-12-31';
    const later = booked && !immediate && canBook;
    showSheet(
      booked && !immediate ? '管理预约' : '兑换会员',
      `
      <div class="inset-card">
        <div class="inset-row">开通账号<b>${ticket.phone}</b></div>
        <div class="inset-row">ICAO 会员<b>${ticket.days} 天</b></div>
        ${ticket.paused ? '<div class="inset-row">原有会员<b>暂停计时中</b></div>' : Date.parse(ticket.expires) > ticket.now ? '<div class="inset-row">当前到期时间<b>' + cnStamp(ticket.expires) + '</b></div>' : ''}
      </div>
      <form id="exchange-form">
        <div class="timing" role="radiogroup" aria-label="开通方式" ${canBook ? '' : 'hidden'}>
          <label><input type="radio" name="start" value="now" ${later ? '' : 'checked'}><span>立即开通</span></label>
          <label><input type="radio" name="start" id="later" value="later" ${later ? 'checked' : ''}><span>预约开通</span></label>
        </div>
        <input type="date" id="start-day" aria-label="开通日期（北京时间）" min="${tomorrow}" max="2027-12-31" value="${booked ? cnDate(ticket.due_at) : tomorrow}">
        <div id="estimate" aria-live="polite"><span id="timing-note"></span><div id="expiry-row" class="inset-row">预计到期<b id="expiry-time"></b></div></div>
        <p id="issue" class="form-err" role="alert"></p>
        <button id="confirm-exchange" class="btn-primary" type="submit"></button>
        ${booked && !immediate ? '<button type="button" id="cancel-booking" class="btn-ghost-dark">取消预约</button>' : ''}
      </form>
      <p class="sheet-note">均为北京时间。${!ny && phase === 'claim' && ticket.days < 30 && ticket.friends.length < 2 ? '兑换后仍可助力加时。' : '会员时长仅限本人使用。'}</p>`,
    );
    const form = $('exchange-form'),
      day = $('start-day'),
      choice = $('later'),
      confirm = $('confirm-exchange'),
      issue = $('issue');
    function estimate() {
      const schedule = choice.checked;
      day.hidden = day.disabled = !schedule;
      day.required = schedule;
      confirm.textContent = schedule ? (booked ? '确认修改' : '确认预约') : '确认开通';
      confirm.disabled = Boolean(schedule && booked && day.value === cnDate(ticket.due_at));
      issue.textContent = '';
      const when = schedule ? Date.parse(day.value + 'T00:00:00+08:00') : ticket.now + Date.now() - opened;
      const start = Math.max(when, Date.parse(ticket.expires) || 0);
      $('expiry-row').hidden = ticket.paused || !Number.isFinite(start);
      $('expiry-time').textContent = $('expiry-row').hidden ? '' : cnStamp(start + ticket.days * 86400000);
      $('timing-note').textContent = !Number.isFinite(start)
        ? '请选择开通日期。'
        : (schedule ? '预约日零点自动发放。' : booked ? '确认后将提前开通，原预约自动取消。' : '') +
          (ticket.paused
            ? '新增时长将存入暂停中的会员，恢复后继续计时。'
            : start > when
              ? '已有会员时长将自动顺延。'
              : '');
    }
    estimate();
    form.oninput = estimate;
    let busy = false;
    async function send(action) {
      if (busy) return;
      busy = true;
      const data = { ticket: ticket.code, revision: ticket.revision, action };
      if (action === 'schedule') data.date = day.value;
      for (const item of form.elements) item.disabled = true;
      try {
        const result = await api('redeem', data);
        if (form.isConnected) $('sheet').close();
        update(result);
        toast(
          {
            used: result.pass.paused ? '时长已到账，会员仍暂停计时' : '会员已开通',
            scheduled: '预约成功，到期自动开通',
            unused: '已取消预约，会员券仍可用',
            failed: '暂未到账，系统将自动重试',
          }[result.pass.state] || '正在开通，请稍候',
        );
      } catch (error) {
        await refresh();
        if (!form.isConnected) return;
        if (!acc || acc.code !== ticket.code || acc.revision !== ticket.revision) {
          $('sheet').close();
          toast('会员券已更新，请查看最新状态');
          return;
        }
        busy = false;
        for (const item of form.elements) item.disabled = false;
        estimate();
        issue.textContent = error.message;
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      void send(choice.checked ? 'schedule' : 'redeem');
    };
    if ($('cancel-booking'))
      $('cancel-booking').onclick = () => {
        showSheet(
          '取消预约？',
          '<p class="sheet-desc">取消后保留会员券，你可以重新选择开通日期。</p><button class="btn-primary" id="keep-ticket">确认取消预约</button><button class="btn-ghost-dark" data-close>保留预约</button>',
        );
        $('keep-ticket').onclick = async () => {
          const button = $('keep-ticket');
          button.disabled = true;
          try {
            const result = await api('redeem', {
              ticket: ticket.code,
              revision: ticket.revision,
              action: 'cancel',
            });
            $('sheet').close();
            update(result);
            toast('预约已取消，会员券仍可用');
          } catch (e) {
            $('sheet').close();
            await refresh();
            toast(e.message);
          }
        };
      };
  }
  $('exchange').onclick = () => exchange();
  $('advance').onclick = () => exchange(true);
  $('receipt').onclick = () => {
    if (!acc) return;
    const ticket = acc;
    showSheet(
      '兑换记录',
      `<div class="inset-card">
       <div class="inset-row">会员账号<b>${ticket.phone}</b></div>
       ${ticket.records.map((r) => '<div class="inset-row"><span>' + cnStamp(r.at) + '</span><b>' + { credit: '开通', extend: '追加', schedule: '预约', cancel: '取消预约' }[r.action] + ' · ' + r.days + ' 天</b></div>').join('')}
       ${ticket.state === 'scheduled' ? '<div class="inset-row">开通日期<b>' + cnDate(ticket.due_at) + '</b></div>' : ''}
       ${ticket.credited && ticket.expires && !ticket.paused ? '<div class="inset-row">会员到期<b>' + cnStamp(ticket.expires) + '</b></div>' : ''}
       ${ticket.credited ? '<div class="inset-row">已到账<b>' + ticket.credited + ' 天</b></div>' : ''}
      </div><p class="sheet-note">仅展示本张券的预约与到账记录，时间均为北京时间。</p><button class="btn-primary" data-close>返回${ny ? '会员券' : '登机牌'}</button>`,
    );
  };

  function render() {
    const acc = getCurrentAccount();
    const isClaimed = Boolean(acc);
    const lookup = phase === 'redeem';
    const invites = acc ? acc.friends.length : 0;
    const days = acc?.days ?? (ny ? 7 : 10);
    const isMax = !ny && isClaimed && (days >= 30 || invites >= 2);
    const returned = !isClaimed && !lookup && store.returnedFromDownload;

    document.body.classList.toggle('is-unpacked', unpacked);
    document.body.classList.toggle('has-pass', isClaimed);
    document.body.classList.toggle('lookup', lookup && !isClaimed);
    document.body.classList.toggle('preheat', phase === 'soon');
    musicButton.hidden = phase === 'ended';
    if (phase === 'ended') {
      requested = false;
      pauseMusic();
      if (lettering) lettering.parentElement.classList.remove('type-ready');
      $('hero-title').textContent = ny ? '元旦活动已结束' : '圣诞活动已结束';
      $('hero-sub').textContent = '感谢参与，祝你一路顺风';
      $('date-pill').textContent = '';
      $('view-envelope').hidden = $('view-pass').hidden = true;
      return;
    }
    $('view-envelope').hidden = unpacked && !opening;
    $('view-pass').hidden = !unpacked;
    if (!unpacked) return;
    $('lookup-note').hidden = !lookup || isClaimed;
    $('opens-at').hidden = phase !== 'soon';
    $('register').className = phase === 'soon' ? 'btn-primary' : 'btn-secondary';
    $('register').textContent = '新用户注册';
    $('pending-hint-2026').firstElementChild.textContent =
      phase === 'soon' ? '已注册用户，开领后可直接验证领券' : '网页即可注册，无需下载 App';
    $('bp-header').classList.toggle('bp-header--max', isMax);
    $('bp-pending-chip').hidden = isClaimed;
    $('bp-account-btn').hidden = !isClaimed;
    if (isClaimed) {
      $('bp-account-btn').textContent = acc.phone + ' ▾';
    } else {
      $('bp-pending-chip').textContent = lookup ? '待查券' : '待领取';
    }

    // Upper Ticket Body (single clean days + single redemption window)
    document.querySelector('.bp-body')?.toggleAttribute('hidden', lookup && !isClaimed);
    $('bp-days').textContent = days;
    $('bp-kicker').textContent = 'ICAO 会员券';
    const [label, value] = expiryLabel(acc);
    $('window-label').textContent = label;
    $('window-date').textContent = value;
    // 10 -> 20 -> 30 Flight Route (ONLY after claiming)
    $('route-box').hidden = ny || !isClaimed || lookup || codeExpanded || acc.state === 'void';
    if (isClaimed && !ny) {
      const promptMap = ['每位好友助力加 10 天', '再获 1 次助力，领满 30 天', '已领满 30 天'];
      $('route-prompt').textContent = isMax && days < 30 ? '助力次数已用完' : promptMap[days / 10 - 1];

      const fillPct = ((days / 10 - 1) / 2) * 66.8;
      $('route-fill').style.width = fillPct + '%';

      const track = $('route-track');
      track.querySelectorAll('.stop').forEach((el) => el.remove());

      DAYS_LADDER.forEach((d, idx) => {
        const el = document.createElement('div');
        const isDone = d < days;
        const isNow = d === days;
        el.className =
          'stop' +
          (isDone ? ' is-done' : '') +
          (isNow ? ' is-now' : '') +
          (isNow && idx === 2 ? ' is-max' : '');
        let icon = '<span style="width:6px;height:6px;border-radius:50%;background:currentColor"></span>';
        if (isDone) {
          icon =
            '<svg class="ic" style="width:12px;height:12px" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"/></svg>';
        } else if (isNow) {
          icon =
            '<svg viewBox="0 0 24 24" style="width:12px;height:12px;fill:currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" transform="rotate(90 12 12)"/></svg>';
        }
        el.innerHTML = `<div class="stop-dot">${icon}</div><b>${d} 天</b>`;
        track.append(el);
      });
    }

    // Banners
    $('return-banner').hidden = !returned;

    // Pending actions (claim or lookup)
    $('actions-pending').hidden = isClaimed;
    $('pending-dual-2026').hidden = lookup;
    $('pending-hint-2026').hidden = lookup;
    $('btn-claim-2027').hidden = !lookup;
    $('btn-claim').textContent = returned ? '验证手机号领券' : '已注册，领券或查券';

    $('btn-claim').hidden = phase === 'soon';
    $('btn-claim').disabled = phase === 'soon';

    // Claimed collapsible code & invite history
    $('claimed-meta-block').hidden = !isClaimed;
    if (isClaimed) {
      $('code-val').textContent = acc.code;
      $('code-drawer').hidden = !codeExpanded;
      $('btn-toggle-code').textContent = codeExpanded ? '收起券码 ↑' : '查看券码 ↓';
      $('btn-toggle-code').setAttribute('aria-expanded', String(codeExpanded));
      if (!ny) $('btn-history').textContent = `助力记录（${invites}/2）`;
    }

    $('ticket-actions').hidden = $('foot-claimed').hidden = !isClaimed;
    $('pass-note').hidden = true;
    if (!acc) return;
    const state = acc.state;
    const disabled = state === 'void' || state === 'expired';
    const booked = state === 'scheduled';
    const used = state === 'used';
    $('exchange').hidden = state !== 'unused' && !booked;
    $('exchange').textContent = booked ? '修改开通日期' : '立即兑换会员';
    $('advance').hidden = !booked;
    $('study').hidden = !used;
    $('actions-upgrade').hidden = ny || disabled || isMax || lookup;
    $('btn-share-max').hidden = ny || !isMax || disabled || lookup;
    $('btn-save-pass').hidden = disabled;
    $('receipt').hidden = !acc.records.length;
    $('btn-history').hidden = ny || disabled;
    const message = {
      void: '会员券已作废。如有疑问，请点下方「帮助」。',
      expired: '会员券已过期。',
      scheduled: '已预约，开通日零点自动到账。',
      failed: '暂未到账，系统会自动重试。需要协助请点「帮助」。',
      processing: '正在发放会员时长，请稍候。',
      used: acc.paused ? '时长已到账，会员仍暂停计时。' : '本券已到账 ' + acc.credited + ' 天',
    }[state];
    $('pass-note').hidden = !message;
    $('pass-note').textContent = message || '';
  }

  // The live ticket travels from inside the pocket into its final layout.
  // Measure both layouts once. Keep all moving layers on transform and opacity.
  let opening = false;
  async function unpackEnvelope() {
    if (unpacked || opening || phase === 'ended') return;
    if (!ny && !requested) playMusic();
    const envelope = $('view-envelope');
    const mail = $('envelope-trigger');
    const pass = $('view-pass');
    const stage = document.querySelector('.stage-col');
    const hero = document.querySelector('.hero-head');
    const art = document.querySelector(ny ? '.mobile-art-window' : '.scene-mobile-wrap');
    const active = envelope.contains(document.activeElement);
    const first = envelope.getBoundingClientRect();
    const box = mail.getBoundingClientRect();
    const oldArt = art.getBoundingClientRect();
    const oldTitle = hero.getBoundingClientRect();
    unpacked = store.unpacked = true;
    saveStore();
    render();
    const focusTicket = () => {
      if (active && !$('sheet').open) pass.focus({ preventScroll: true });
    };
    if (REDUCED_MOTION || !pass.animate || !box.width) {
      focusTicket();
      return;
    }

    opening = true;
    const last = pass.getBoundingClientRect();
    const col = stage.getBoundingClientRect();
    const newArt = art.getBoundingClientRect();
    const inPocket = (box.width * 0.88) / last.width;
    const x = box.left + box.width / 2 - last.left - last.width / 2;
    const y = box.top + box.height * 0.06 - last.top;
    const layers = [];
    const move = (element, frames, duration, delay = 0, easing = 'cubic-bezier(.22,.72,.3,1)') => {
      const animation = element.animate(frames, { duration, delay, easing, fill: 'both' });
      layers.push(animation);
    };
    const piece = (name) => mail.querySelector('.mail-' + name);
    try {
      document.body.classList.add('opening');
      envelope.classList.add('departing');
      envelope.hidden = false;
      envelope.inert = pass.inert = true;
      Object.assign(envelope.style, {
        left: first.left - last.left + 'px',
        top: first.top - last.top + 'px',
        width: first.width + 'px',
      });
      Object.assign(hero.style, {
        display: 'block',
        position: 'absolute',
        margin: '0',
        width: oldTitle.width + 'px',
        left: oldTitle.left - col.left + 'px',
        top: oldTitle.top - col.top + 'px',
      });
      move(hero, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-9px)' }], 210, 55);
      if (!ny && oldArt.height && newArt.height) {
        move(
          art,
          [
            {
              transform:
                'translateY(' +
                (oldArt.top + oldArt.height / 2 - newArt.top - newArt.height / 2) +
                'px) scale(' +
                oldArt.height / newArt.height +
                ')',
            },
            { transform: 'none' },
          ],
          640,
          210,
        );
      }
      move(piece('hint'), [{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px)' }], 165);
      move(
        piece('stamp'),
        [
          { transform: 'scale(1)', opacity: 1 },
          { transform: 'scale(.94)', opacity: 1, offset: 0.23 },
          { transform: 'translateY(-9%) scale(1.13)', opacity: 1, offset: 0.62 },
          { transform: 'translateY(-33%) scale(1.16)', opacity: 0 },
        ],
        205,
        0,
        'ease-in-out',
      );
      // Two faces meet edge-on; their paint order stays fixed in WebKit.
      move(
        piece('lid'),
        [
          { transform: 'perspective(800px) rotateX(0deg)', opacity: 1 },
          { transform: 'perspective(800px) rotateX(90deg)', opacity: 0.99 },
        ],
        165,
        115,
        'cubic-bezier(.38,0,.76,.55)',
      );
      move(
        piece('lining'),
        [
          { transform: 'perspective(800px) rotateX(90deg)', opacity: 1 },
          { transform: 'perspective(800px) rotateX(176deg)', opacity: 1 },
        ],
        162,
        280,
        'cubic-bezier(.24,.56,.52,1)',
      );
      for (const name of ['back', 'pocket'])
        move(
          piece(name),
          [
            { transform: 'none', opacity: 1 },
            { transform: 'translateY(89%)', opacity: 1, offset: 0.59 },
            { transform: 'translateY(154%)', opacity: 0 },
          ],
          355,
          403,
          'cubic-bezier(.32,0,.54,1)',
        );
      const card = (dy, scale) => 'translate(' + x + 'px,' + dy + 'px) scale(' + scale + ')';
      // Keep the lower edge inside the pocket until the front has slid clear.
      const cover = Math.max(0, last.height - (box.height * 0.82) / inPocket);
      move(
        pass,
        [{ clipPath: 'inset(0 0 ' + cover + 'px 0 round 14px)' }, { clipPath: 'inset(0 0 0 0 round 14px)' }],
        242,
        456,
        'cubic-bezier(.3,0,.65,1)',
      );
      move(
        pass,
        [
          { transform: card(y, inPocket), easing: 'cubic-bezier(.32,0,.67,.83)' },
          {
            transform: card(y - box.height * 0.27, inPocket * 1.02),
            offset: 0.42,
            easing: 'cubic-bezier(.27,.46,.18,1)',
          },
          { transform: 'none' },
        ],
        635,
        317,
        'linear',
      );
      for (const item of pass.querySelectorAll('.bp-header > *'))
        move(item, [{ opacity: 0 }, { opacity: 1 }], 150, 405);
      for (const selector of ['.bp-body', '.bp-stub', '.bp-perf']) {
        move(
          pass.querySelector(selector),
          [{ opacity: 0 }, { opacity: 1 }],
          205,
          selector === '.bp-body' ? 518 : 608,
        );
      }
      const settle = () => layers.forEach((a) => a.finish());
      const originalWidth = window.innerWidth;
      const onResize = () => {
        if (window.innerWidth !== originalWidth) settle();
      };
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', settle, { once: true });
      try {
        await Promise.all(layers.map((a) => a.finished));
      } finally {
        window.removeEventListener('orientationchange', settle);
        window.removeEventListener('resize', onResize);
      }
    } catch {
      // An interrupted animation leaves the same usable ticket.
    } finally {
      layers.forEach((a) => a.cancel());
      document.body.classList.remove('opening');
      envelope.classList.remove('departing');
      envelope.hidden = true;
      envelope.inert = pass.inert = false;
      hero.removeAttribute('style');
      envelope.removeAttribute('style');
      opening = false;
      focusTicket();
    }
  }

  $('envelope-trigger').addEventListener('click', unpackEnvelope);
  $('btn-toggle-code').addEventListener('click', () => {
    codeExpanded = !codeExpanded;
    render();
  });
  const signupLink = '<button type="button" class="signup" data-reg>还没注册？去注册</button>';
  function openRegGuideModal() {
    showSheet(
      '注册听你五个',
      `
    <div class="gift-gap">
      <p class="sheet-desc">首次用手机号和验证码登录，即可完成注册。</p>
      <a class="btn-primary btn-link-base" id="web" href="https://readyoufife.com/auth/login" target="_blank" rel="noopener noreferrer">网页注册，无需下载</a>
      <a class="btn-secondary btn-link-base" id="download" href="${OFFICIAL_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer">下载 App 后注册</a>
      <p class="sheet-desc">${phase === 'soon' ? (ny ? '1 月 1 日起，' : '12 月 24 日起，') : ''}回到本页，用同一手机号领券。</p>
      <details><summary>查看注册步骤</summary><p class="how">网页选择「验证码登录」。<br>App 打开「我的」，点「登录 / 注册」。<br>微信中无法下载时，可直接选择网页注册。</p></details>
      ${phase === 'claim' ? '<button class="signup" id="back-claim">已经注册，去领券 →</button>' : ''}
    </div>`,
    );
    for (const id of ['web', 'download'])
      $(id).onclick = () => {
        store.unpacked = true;
        store.returnedFromDownload = true;
        saveStore();
        unpacked = true;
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
    <p class="sheet-desc">${find ? '请输入领券时使用的手机号。' : '用注册手机号领券或找回原券。'}</p>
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
    pin.oninput = () => {
      warn.textContent = '';
    };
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
      mobile.readOnly = true;
      try {
        const r = await api('send', { phone });
        sent = { phone, id: r.id, until: Date.now() + r.wait * 1000 };
        if (send.isConnected && $('sheet').open) {
          warn.style.color = 'var(--ink-muted)';
          warn.textContent = '请使用最新收到的验证码。';
          pin.focus();
        }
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
      mobile.readOnly = false;
      if (send.isConnected && $('sheet').open) {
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
        toast(find ? '已找回会员券' : '会员券已保存');
      } catch (e) {
        warn.style.color = 'var(--err)';
        warn.textContent = e.message;
      } finally {
        submit.disabled = false;
      }
    };
  }
  $('sheet').onclose = closeModalTimers;
  for (const id of ['btn-claim', 'btn-claim-2027']) $(id).onclick = openSelfVerifyModal;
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
      `<p class="sheet-desc">每人只能助力一次，好友无需收码。</p>
  <form id="assist">${numberField('好友注册手机号')}
    <p class="form-err" id="warn" role="alert"></p>
    <button class="btn-primary" id="check">验证并加 10 天</button></form>`,
    );
    const field = $('mobile');
    const message = $('warn');
    field.oninput = () => {
      message.textContent = '';
    };
    $('assist').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('check');
      const phone = field.value;
      field.readOnly = true;
      btn.disabled = true;
      try {
        const data = await api('invite', { phone });
        codeExpanded = false;
        $('sheet').close();
        update(data);
        toast('已加至 ' + data.pass.days + ' 天，券码不变');
      } catch (e) {
        message.textContent = e.message;
      } finally {
        field.readOnly = false;
        btn.disabled = false;
      }
    };
  }
  $('btn-verify-friend').onclick = openFriendVerifyModal;
  function prepareImage(canvas, link) {
    if (!canvas.isConnected) return;
    const img = new Image();
    try {
      img.src = canvas.toDataURL('image/png');
      link.href = img.src;
      link.removeAttribute('aria-disabled');
    } catch {
      $('image-hint').textContent = '图片暂时无法保存，请使用截图。';
      return;
    }
    img.alt = '长按保存个人会员券';
    canvas.hidden = true;
    canvas.after(img);
  }
  // Feedback stays in the sheet so it never covers an action or a private code.
  function connectImageActions(downloadId, name, copyId, value, copied) {
    const hint = $('image-hint');
    const fallback = $('copy-fallback');
    $(copyId).onclick = async () => {
      const ok = await copyText(value);
      if (!hint.isConnected) return;
      if (fallback) {
        fallback.hidden = ok;
        if (!ok) {
          fallback.value = value;
          fallback.focus();
          fallback.select();
        }
      }
      hint.textContent = ok
        ? copied
        : fallback
          ? '请长按下方文字复制。'
          : '请返回会员券，展开券码后长按复制。';
    };
    // A real link keeps the tap within the dialog and preserves the browser's save menu.
    const link = $(downloadId);
    link.download = name;
    link.onclick = (event) => {
      if (!link.hasAttribute('href')) {
        event.preventDefault();
        return;
      }
      if (/MicroMessenger/i.test(navigator.userAgent)) {
        event.preventDefault();
        hint.textContent = '请长按上方图片，选择「保存图片」。';
      } else {
        hint.textContent = window.matchMedia('(pointer: fine)').matches
          ? '如未下载，可右键点击上方图片另存。'
          : '如未自动保存，请长按上方图片保存。';
        if (!('download' in link)) event.preventDefault();
      }
    };
  }

  function openInviteModal() {
    const ticket = getCurrentAccount();
    if (!ticket || phase !== 'claim') return;
    const maxed = ny || ticket.days === 30 || ticket.friends.length >= 2;
    const shareCopy =
      (maxed
        ? '听你五个送你 10 天 ICAO 会员券，新老用户都能领。'
        : '一起领 10 天 ICAO 会员券。新老用户都能参加，网页就能注册。把注册手机号私发给我，就能帮我加 10 天，不用发验证码。') +
      '\n领取截至 12 月 31 日 24 点，即日起可自助兑换，最晚开通日为 2027 年 12 月 31 日。\n' +
      SHARE;
    const instructions = maxed
      ? '<div class="invite-step"><b>送好友 10 天会员</b><p>好友扫码或打开链接，即可验证领券。</p></div>'
      : `<div class="invite-step"><b>发给好友</b><p>分享海报或链接。新老用户都能助力。</p></div>
         <div class="invite-step"><b>为自己加时</b><p>填写好友注册手机号，核验成功加 10 天。</p></div>`;
    showSheet(
      maxed ? '分享活动' : '邀请好友',
      `<div class="share-preview">
        <div class="invite-image"><img id="invite-poster" src="/poster-invite.jpg" alt="听你五个圣诞礼物，扫码领 10 天会员券，最高 30 天"></div>
        <div class="invite-steps">${instructions}</div>
      </div>
      <div class="action-pair">
        <button type="button" class="btn-secondary" id="btn-copy-invite">复制文案和链接</button>
        <a class="btn-primary btn-link-base" href="/poster-invite.jpg" id="btn-dl-poster">保存海报</a>
      </div>
      <p class="sheet-note" id="image-hint" role="status">海报不含个人券码，${window.matchMedia('(pointer: fine)').matches ? '可放心转发' : '可长按保存'}。</p>
      <textarea readonly hidden id="copy-fallback" aria-label="活动文案和链接"></textarea>
      ${maxed ? '' : '<button type="button" class="btn-ghost-dark" id="btn-invite-to-verify">填写好友手机号 →</button>'}`,
    );
    $('invite-poster').onerror = () => {
      $('image-hint').textContent = '海报加载失败，请复制活动链接分享。';
    };
    connectImageActions(
      'btn-dl-poster',
      '听你五个-圣诞礼物-用户自行宣传.jpg',
      'btn-copy-invite',
      shareCopy,
      '文案和活动链接已复制，可发给好友。',
    );
    if (!maxed) $('btn-invite-to-verify').onclick = openFriendVerifyModal;
  }

  function renderPersonalPassCanvas(c) {
    const ticket = getCurrentAccount();
    if (!ticket) return;
    const maxed = ny || ticket.days === 30 || ticket.friends.length >= 2;
    const W = 1080,
      H = 734;
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const ink = ny ? '#532323' : '#14274a',
      muted = ny ? '#805448' : '#51627d',
      gold = '#ffe3a6';
    function text(value, x, y, size, opts = {}) {
      const {
        weight = 500,
        align = 'left',
        color = ink,
        font = '"PingFang SC", "Microsoft YaHei", sans-serif',
        width,
      } = opts;
      g.fillStyle = color;
      g.font = weight + ' ' + size + 'px ' + font;
      g.textAlign = align;
      if (width) g.fillText(value, x, y, width);
      else g.fillText(value, x, y);
    }
    const paper = g.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, '#fff');
    paper.addColorStop(0.54, ny ? '#fffaee' : '#f3f7ff');
    paper.addColorStop(1, '#fff8e9');
    const band = g.createLinearGradient(0, 0, W, 120);
    band.addColorStop(0, maxed ? '#681828' : '#112554');
    band.addColorStop(1, maxed ? '#982635' : '#26569d');
    g.fillStyle = ny ? '#681018' : '#091632';
    g.fillRect(0, 0, W, H);
    g.save();
    roundRect(g, 18, 18, W - 36, H - 36, 42);
    g.clip();
    g.fillStyle = paper;
    g.fillRect(0, 0, W, H);
    g.fillStyle = band;
    g.fillRect(0, 0, W, 138);
    g.restore();
    g.strokeStyle = '#e4cf9b';
    g.lineWidth = 2;
    g.stroke();
    text(ny ? '听你五个 · 元旦会员券' : '听你五个 · 圣诞登机牌', 70, 93, 42, { weight: 600, color: '#fff' });
    text('仅限本人', W - 70, 92, 36, { align: 'right', color: gold });
    text('ICAO 会员券', 70, 222, 39, { color: muted });
    text(String(ticket.days), 62, 365, 154, { font: '"Times New Roman", Georgia, serif' });
    text('天', 78 + g.measureText(String(ticket.days)).width, 360, 54, { weight: 600 });
    text(expiryLabel(ticket)[0], W - 70, 235, 37, { align: 'right', color: muted });
    text(expiryLabel(ticket)[1], W - 70, 311, 52, { align: 'right', weight: 600 });
    // Echo the flight path on the live pass, without encoding any account data.
    g.save();
    g.strokeStyle = '#b18a54';
    g.lineWidth = 3;
    g.setLineDash([6, 10]);
    g.beginPath();
    g.moveTo(389, 313);
    g.quadraticCurveTo(517, 207, 667, 287);
    g.stroke();
    g.restore();
    g.save();
    g.translate(481, 229);
    g.rotate(-0.11);
    g.scale(2.55, 2.55);
    g.fillStyle = '#a47839';
    g.fill(new window.Path2D('M3 11h7L3 2l3-1 12 10h9q6 3 0 5h-9L6 26l-3-1 7-9H3l-5 4h-2l2-7-2-6h2z'));
    g.restore();
    g.save();
    g.setLineDash([11, 10]);
    g.strokeStyle = '#acb6c6';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(68, 420);
    g.lineTo(W - 68, 420);
    g.stroke();
    g.restore();
    for (const x of [18, W - 18]) {
      g.fillStyle = ny ? '#681018' : '#091632';
      g.beginPath();
      g.arc(x, 420, 24, 0, Math.PI * 2);
      g.fill();
    }
    text('个人券码', 70, 504, 37, { color: muted });
    text(ticket.code, 68, 584, 63, {
      weight: 600,
      font: '"SFMono-Regular", Menlo, Consolas, monospace',
      width: W - 136,
    });
    text('自助兑换 · 查看权益', 70, 668, 36, { color: muted });
    text(ny ? 'gift.readyoufife.com' : 'gift.readyoufife.com/christmas', W - 70, 668, ny ? 39 : 34, {
      align: 'right',
      weight: 600,
    });
  }

  function saveBoardingPassPNG() {
    const ticket = getCurrentAccount();
    if (!ticket) return;
    showSheet(
      ny ? '保存会员券' : '保存登机牌',
      `<p class="sheet-desc">个人会员券含券码，请勿转发。</p>
       <div class="pass-image"><canvas id="personal-pass-canvas"></canvas></div>
       <div class="action-pair">
         <button type="button" class="btn-secondary" id="btn-sheet-copy-code">复制券码</button>
         <a class="btn-primary btn-link-base" aria-disabled="true" id="btn-dl-pass">保存图片</a>
       </div>
       <p class="sheet-note" id="image-hint" role="status">${!ny && ticket.days < 30 && phase === 'claim' ? '加时后券码不变，可重新保存图片。' : '使用原手机号回到活动页查看最新状态。'}</p>`,
    );
    const pc = $('personal-pass-canvas');
    renderPersonalPassCanvas(pc);
    prepareImage(pc, $('btn-dl-pass'));
    connectImageActions(
      'btn-dl-pass',
      'ReadYou5-Pass-' + ticket.days + 'Days.png',
      'btn-sheet-copy-code',
      ticket.code,
      '券码已复制，请勿转发。',
    );
  }

  if (!ny) {
    $('btn-invite').addEventListener('click', openInviteModal);
    $('btn-share-max').addEventListener('click', openInviteModal);
  }
  $('btn-save-pass').addEventListener('click', saveBoardingPassPNG);

  $('btn-copy-code').addEventListener('click', async () => {
    const acc = getCurrentAccount();
    if (!acc) return;
    if (await copyText(acc.code)) {
      toast('券码已复制，请勿转发');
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
        <strong>第 ${i + 1} 次 · +10 天</strong>
      </div>
    `,
      )
      .join('');

    if (!rows) {
      showSheet(
        '助力记录',
        phase === 'claim'
          ? '<p class="sheet-desc">还没有助力记录。邀请好友，每人可帮你加 10 天。</p><button type="button" class="btn-primary" id="history-invite">邀请好友</button>'
          : '<p class="sheet-desc">活动期间未收到好友助力。</p><button type="button" class="btn-primary" data-close>返回登机牌</button>',
      );
      if ($('history-invite')) $('history-invite').onclick = openInviteModal;
      return;
    }
    showSheet(
      '助力记录',
      `
      <div class="inset-card">
        ${rows}
      </div>
      <p class="sheet-desc">已获 <strong>${acc.friends.length}</strong> 次助力，当前共 <strong>${getCurrentDays()} 天</strong>。</p>
      <button type="button" class="btn-primary" data-close>返回登机牌</button>
    `,
    );
  });

  if (ny)
    $('history-events').onclick = () =>
      showSheet(
        '历史活动',
        `
    <a class="past-card" href="/christmas"><span>2026 圣诞登机牌</span><small>2026.12.24 — 12.31</small>
    <span>领取已结束 · 查券与兑换 ›</span></a>`,
      );
  $('btn-rules').onclick = () => {
    if (ny) {
      showSheet(
        '元旦活动规则',
        `<section class="rule">
        <h3>领取 · 2027 年 1 月 1 日至 7 日</h3>
        <p>${phase === 'redeem' || phase === 'ended' ? '领取已结束。' : ''}新老用户均可凭注册手机号免费领取一张 <b>7 天 ICAO 会员券</b>，每个账号限领一次。</p>
        <h3>开通与预约</h3>
        <p>领券后可立即开通或预约开通。已有会员按原到期日顺延，暂停中的会员恢复后继续计时。</p>
        <h3>查询与兑换</h3>
        <p>用原手机号查券，最晚可于 2027 年 12 月 31 日开通。圣诞券和原预约不受影响，可在「历史活动」中查看。</p>
        <small>以上均为北京时间。</small></section>
        <button type="button" class="btn-primary" data-close>我知道了</button>`,
      );
      return;
    }
    if (phase === 'ended' || phase === 'redeem') {
      const note =
        phase === 'ended'
          ? '本次活动已结束。领券和助力于 2026 年 12 月 31 日截止，兑换于 2027 年 12 月 31 日截止。'
          : '领券和助力已结束。用领券手机号查券，可立即开通或预约日期。兑换截止至 2027 年 12 月 31 日 24 时。';
      showSheet(
        '活动规则',
        `<section class="rule"><p>${note}</p><small>以上均为北京时间。</small></section>
         <button type="button" class="btn-primary" data-close>我知道了</button>`,
      );
      return;
    }
    const icon = (path) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    const canRegister = !acc && ['claim', 'soon'].includes(phase);
    showSheet(
      '活动规则',
      `
      <section class="rule">
        <h3>${icon('M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v3m0 3v2m0 3v3')}领券</h3>
        <p><b>2026 年 12 月 24 日至 31 日</b>（北京时间）</p>
        <p>新老用户验证手机号，每人领一张 <b>10 天</b> ICAO 会员券。</p>
        ${canRegister ? signupLink : ''}
      </section>
      <section class="rule">
        <h3>${icon('M4 18 20 6m-9 0h9v9M4 8V4m-2 2h4')}好友助力</h3>
        <p>填写好友的注册手机号，每人<b>加 10 天</b>，最高 <b>30 天</b>。</p>
        <small>每个账号只能为他人助力一次，以首次核验成功为准，不影响自己领券。</small>
      </section>
      <section class="rule">
        <h3>${icon('M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5')}兑换</h3>
        <p>领券后可立即开通，或预约至 <b>2027 年 12 月 31 日</b>。已有会员自动顺延。<br>活动期内，兑换后仍可助力加时。</p>
      </section>
      <div class="rule-actions">
        <button class="btn-primary" data-close>我知道了</button>
      </div>`,
    );
  };
  $('help').onclick = () => {
    showSheet(
      '需要帮助？',
      `<div class="gift-gap"><p class="sheet-desc">在会员券上即可兑换或管理预约。如需协助，请联系班主任，无需提供短信验证码。</p><div class="inset-card inset-row">班主任微信 <b>${CONTACT}</b></div><button class="btn-primary" id="copy">复制微信号</button></div>`,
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
      if (
        acc &&
        data.pass &&
        phase === data.phase &&
        acc.code === data.pass.code &&
        acc.revision === data.pass.revision &&
        acc.state === data.pass.state &&
        acc.paused === data.pass.paused &&
        acc.expires === data.pass.expires &&
        cnDate(acc.now) === cnDate(data.pass.now) &&
        Date.parse(acc.expires) > acc.now === Date.parse(acc.expires) > data.pass.now
      ) {
        acc.now = data.pass.now;
        return;
      }
      update(data);
    } catch {
      if (n === version && !document.body.classList.contains('loaded')) {
        $('load-error').hidden = false;
        $('retry').disabled = false;
        $('retry').textContent = '重新加载';
      }
    }
  }
  $('retry').onclick = () => {
    $('retry').disabled = true;
    $('retry').textContent = '加载中…';
    refresh();
  };
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  setInterval(() => {
    if (!document.hidden && !$('sheet').open && (phase === 'soon' || phase === 'claim' || acc)) refresh();
  }, 15000);
})();

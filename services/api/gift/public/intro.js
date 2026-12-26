(() => {
  'use strict';
  const dialog = document.getElementById('intro');
  if (!dialog?.showModal) return;
  const open = document.querySelector('.intro-open');
  const nav = dialog.querySelector('.intro-nav');
  const back = dialog.querySelector('.intro-back');
  const close = dialog.querySelector('.intro-close');
  const detail = dialog.querySelector('.intro-detail');
  const next = dialog.querySelector('.intro-next');
  const status = dialog.querySelector('.intro-status');
  const retry = dialog.querySelector('.intro-retry');
  const { history } = window;
  const wide = window.matchMedia('(min-width: 960px)');
  const topics = [
    {
      key: 'bank', title: '题库练习', height: 8964,
      description: '五类题库，支持 AI 评分、长按查词和共学',
      alt: '听力、900 句、陆空通话、故事复诵和 OPI。按目标选题，录下回答看 AI 逐词对照，在原题里查词、打标签、高亮、记笔记，查看共学标注。',
    },
    {
      key: 'review', title: '学习回顾', height: 4617, color: '#1476dd',
      description: '从练习记录和个人标注找回原题',
      alt: '回看答题卡、题量和用时，从标签、高亮和笔记回到原题，在星标词本复习生词。',
      icon: 'M3 11a9 9 0 1 1 2 7M3 5v6h5M12 7v5l4 2',
    },
    {
      key: 'words', title: '航空单词学习', height: 5913, color: '#078c7a',
      description: '结合例句、搭配和派生词记单词',
      alt: '测词汇水平，按备考目标选词书。听发音、回想词义，结合题库例句理解搭配和派生词，部分词条提供构词讲解。',
      icon: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    },
    {
      key: 'opi', title: 'OPI 热点与资源分享', height: 3483, color: '#df721b',
      description: '按考点看话题，读文章，练回答',
      alt: '按考点追踪 OPI 热点，练习同一话题的不同问法，阅读冬季运行等备考文章。',
      icon: 'M6 4h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-8l-5 4v-4a4 4 0 0 1-3-4V8a4 4 0 0 1 4-4ZM7 9h10M7 13h6',
    },
    {
      key: 'tools', title: 'ICAO 备考工具箱', height: 9342, color: '#6256d4',
      description: 'AI 对练、随身听、模拟考试等六项工具',
      alt: '自选话题进行 AI 口语对练，随身听支持调速和间隔，模拟考试支持计时与 AI 评分。全局搜索题目和文章，手机端离线下载，900 句可带标注导出 PDF。',
      icon: 'M2 10v4M6 6v12M10 2v20M14 8v8M18 4v16M22 10v4',
    },
    {
      key: 'course', title: '飞猪 ICAO 课程', height: 10206, color: '#2970c5',
      description: '看课表、交作业，跟进老师的反馈',
      alt: '从发现了解课程，从我的进入教学和学习。师生查看课表、评语、专项训练、作业和答疑，学生可主动开启学习记录同步。',
      icon: 'M1 9l11-5 11 5-11 5L1 9Zm4 2v6q7 5 14 0v-6M2 10v7',
    },
  ];
  const cover = new Image();
  cover.alt = '';
  cover.onerror = () => { cover.parentElement.hidden = true; };
  const buttons = topics.map((topic, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'intro-item';
    button.innerHTML = (i ? `<span class="intro-icon" style="--tint:${topic.color}"><svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="${topic.icon}"/></svg></span>` : '') +
      `<span class="intro-copy"><b>${topic.title}</b><small>${topic.description}</small></span><span class="intro-arrow" aria-hidden="true">›</span>`;
    if (!i) {
      const box = document.createElement('span');
      box.className = 'intro-cover';
      box.append(cover);
      button.append(box);
    }
    button.onclick = () => select(i);
    nav.append(button);
    return button;
  });

  let selected = 0;
  let poster;
  function load() {
    const topic = topics[selected];
    poster?.remove();
    poster = new Image(1080, topic.height);
    poster.className = 'intro-poster';
    poster.alt = topic.alt;
    poster.hidden = true;
    detail.setAttribute('aria-label', topic.title);
    retry.hidden = next.hidden = true;
    status.textContent = '正在加载' + topic.title + '…';
    poster.onload = function () {
      if (this !== poster) return;
      status.textContent = '';
      this.hidden = next.hidden = false;
    };
    poster.onerror = function () {
      if (this !== poster) return;
      status.textContent = topic.title + ' · ' + topic.alt;
      retry.hidden = next.hidden = false;
    };
    detail.insertBefore(poster, next);
    next.textContent = selected < topics.length - 1 ? '下一主题 · ' + topics[selected + 1].title + ' ›' : '返回功能总览';
    poster.src = '/intro-' + topic.key + '.webp';
    detail.scrollTop = 0;
  }
  retry.onclick = load;

  // Keep the activity mounted. Only the menu and its detail view add history entries.
  function render() {
    const index = history.state?.giftIntro;
    if (!Number.isInteger(index) || index < -1 || index >= topics.length) {
      if (dialog.open) dialog.close();
      document.documentElement.classList.remove('intro-active');
      return;
    }
    const menu = index === -1;
    dialog.dataset.view = menu ? 'menu' : 'detail';
    back.textContent = menu || wide.matches ? '‹ 返回活动' : '‹ 功能总览';
    close.hidden = menu || wide.matches;
    if (!dialog.open) {
      document.documentElement.classList.add('intro-active');
      dialog.showModal();
      nav.scrollTop = 0;
    }
    if (!wide.matches && !cover.src) cover.src = '/intro-bank.webp';
    const showDetail = !menu || wide.matches;
    buttons.forEach((button, i) => {
      if (showDetail && i === (menu ? 0 : index)) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    if (showDetail) {
      selected = menu ? 0 : index;
      load();
      if (wide.matches) buttons[selected].scrollIntoView({ block: 'nearest' });
      detail.focus({ preventScroll: true });
    } else {
      buttons[selected].focus({ preventScroll: true });
    }
  }
  function select(i) {
    if (history.state.giftIntro === -1) history.pushState({ giftIntro: i }, '');
    else history.replaceState({ ...history.state, giftIntro: i }, '');
    render();
  }
  function exit() {
    history.go(history.state.giftIntro === -1 ? -1 : -2);
  }
  open.onclick = () => {
    if (document.body.classList.contains('opening')) return;
    selected = 0;
    history.pushState({ giftIntro: -1 }, '');
    render();
  };
  back.onclick = () => wide.matches ? exit() : history.back();
  close.onclick = exit;
  dialog.oncancel = (e) => { e.preventDefault(); back.click(); };
  next.onclick = () => {
    if (selected < topics.length - 1) select(selected + 1);
    else history.back();
  };
  window.addEventListener('popstate', render);
  wide.addEventListener('change', () => { if (dialog.open) render(); });
  open.hidden = false;
  if (history.state?.giftIntro != null) render();
})();

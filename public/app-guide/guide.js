(() => {
  'use strict';

  const TOPICS = [
    {
      key: 'bank',
      tab: '题库',
      title: 'ICAO 题库练习',
      lead: '选题、作答、看反馈，把难点记在原题里。',
      rows: [
        { heading: '五类题库，按需练习', caption: '听力、900 句、陆空通话、故事复诵和 OPI。', crops: [{ id: 'bank-0', dark: false }], tall: false, veryTall: false },
        { heading: '按备考目标选题', caption: '选择等级和考试类型，切换精选或最全题库。', crops: [{ id: 'bank-1', dark: false }], tall: false, veryTall: false },
        { heading: '录下回答，让 AI 逐词对照', caption: '练习 900 句时，录下复述，再点「AI 评分」。', crops: [{ id: 'bank-2', dark: false }], tall: false, veryTall: false },
        { heading: '在原题里长按查词', caption: '长按生词，看航空释义、听发音，还能点星标收藏。', crops: [{ id: 'bank-3', dark: false }], tall: false, veryTall: false },
        { heading: '用个人标注记下难点', caption: '给整题打标签，高亮关键词，随题写笔记。', crops: [{ id: 'bank-4', dark: false }], tall: false, veryTall: false },
        { heading: '在共学里看大家的标注', caption: '同一道题，看标签分布、高亮词句和匿名笔记。', crops: [{ id: 'bank-5', dark: false }], tall: true, veryTall: true },
      ],
    },
    {
      key: 'review',
      tab: '回顾',
      title: '学习回顾',
      lead: '练习记录和个人标注，帮你找回复习重点。',
      rows: [
        { heading: '练完一轮，回看难点', caption: '找回刚标过的题、查过的词和本次答题卡。', crops: [{ id: 'review-0', dark: false }], tall: false, veryTall: false },
        { heading: '打开记录，回到练过的题', caption: '在「我的」查看练习题量和用时。', crops: [{ id: 'review-1', dark: false }], tall: false, veryTall: false },
        { heading: '标过的重点，集中复习', caption: '打开「我的标注」，按标签、高亮或笔记找原题。', crops: [{ id: 'review-2', dark: false }], tall: false, veryTall: false },
        { heading: '收藏的生词，放在一起记', caption: '题库查词和单词学习，共用一个星标词本。', crops: [{ id: 'review-3', dark: false }], tall: false, veryTall: false },
      ],
    },
    {
      key: 'words',
      tab: '单词',
      title: '航空单词学习',
      lead: '从词义到搭配，在陆空通话里学单词。',
      rows: [
        { heading: '先测一测词汇水平', caption: '每题 10 秒，题目难度随作答情况调整。', crops: [{ id: 'words-0', dark: false }], tall: false, veryTall: false },
        { heading: '按备考目标选择词书', caption: '从考前预习到 ICAO 5，按自己的节奏学。', crops: [{ id: 'words-1', dark: false }], tall: false, veryTall: false },
        { heading: '先听发音，再回想词义', caption: '按熟悉程度，选「忘记」「模糊」或「认识」。', crops: [{ id: 'words-2', dark: false }], tall: false, veryTall: false },
        { heading: '读原句，学搭配和同根词', caption: '结合题库例句，理解词组搭配和派生词。', crops: [{ id: 'words-3', dark: false }], tall: false, veryTall: false },
        { heading: '拆开单词，看懂构词', caption: '部分词条提供构词讲解，帮你理解词义。', crops: [{ id: 'words-4', dark: false }], tall: false, veryTall: false },
      ],
    },
    {
      key: 'opi',
      tab: 'OPI',
      title: 'OPI 热点与资源分享',
      lead: '先看考点话题，再读备考文章，理清回答思路。',
      rows: [
        { heading: '按考点追踪 OPI 热点', caption: '浏览不同日期的话题，找到关联的题库练习。', crops: [{ id: 'opi-0', dark: false }], tall: false, veryTall: false },
        { heading: '同一话题，练不同问法', caption: '从解释概念到描述事件，逐题组织回答。', crops: [{ id: 'opi-1', dark: false }], tall: false, veryTall: false },
        { heading: '资源分享，拆解冬季运行话题', caption: '从备考文章里梳理知识点，准备自己的回答。', crops: [{ id: 'opi-2', dark: false }], tall: false, veryTall: false },
      ],
    },
    {
      key: 'tools',
      tab: '工具',
      title: 'ICAO 备考工具箱',
      lead: '练听说、做模考，随时查找和整理资料。',
      rows: [
        {
          heading: 'AI 口语对练',
          caption: '自选话题开口练，AI 考官根据回答继续追问。',
          crops: [
            { id: 'tools-0a', dark: true },
            { id: 'tools-0b', dark: true },
          ],
          tall: true,
          veryTall: false,
        },
        { heading: '随身听', caption: '设置语速和播放间隔，边听边跟读。', crops: [{ id: 'tools-1', dark: false }], tall: false, veryTall: false },
        { heading: '模拟考试', caption: '整套或单项计时作答，可选 AI 评分报告。', crops: [{ id: 'tools-2', dark: false }], tall: false, veryTall: false },
        { heading: '全局搜索', caption: '输入关键词，找题目、单词、OPI 热点和文章。', crops: [{ id: 'tools-3', dark: false }], tall: false, veryTall: false },
        { heading: '离线下载', caption: '在手机端打开「下载管理」，提前保存题库和单词。', crops: [{ id: 'tools-4', dark: false }], tall: false, veryTall: false },
        { heading: '900 句导出', caption: '按等级或场景导出 PDF，保留高亮、标签和笔记。', crops: [{ id: 'tools-5', dark: false }], tall: true, veryTall: false },
      ],
    },
    {
      key: 'course',
      tab: '飞猪',
      title: '飞猪 ICAO 课程',
      lead: '从上课到答疑，师生一起跟进备考进度。',
      rows: [
        { heading: '打开「发现」，了解课程', caption: '在飞猪 ICAO 课程卡片上点「了解更多」。', crops: [{ id: 'course-0', dark: false }], tall: false, veryTall: false },
        { heading: '老师看待办，学生看任务', caption: '从「我的」进入飞猪 ICAO，查看各自的任务。', crops: [{ id: 'course-1', dark: false }], tall: true, veryTall: false },
        { heading: '打开课表，按日期查课', caption: '在课程日历查看已上课时，老师还可按学生筛选。', crops: [{ id: 'course-2', dark: false }], tall: false, veryTall: false },
        { heading: '点开一节课，查看课后评语', caption: '老师记录课堂表现，学生明确下一步练习重点。', crops: [{ id: 'course-3', dark: false }], tall: false, veryTall: false },
        { heading: '听辨与词组，分项训练', caption: '从频率、跑道到紧急情况词组，选薄弱项练习。', crops: [{ id: 'course-4', dark: false }], tall: true, veryTall: false },
        { heading: '提交作业，查看批改反馈', caption: '老师用模板布置任务，学生可交文字、录音或附件。', crops: [{ id: 'course-5', dark: false }], tall: false, veryTall: false },
        { heading: '课后有疑问，直接问老师', caption: '用文字或语音提问，收到回复后还能继续追问。', crops: [{ id: 'course-6', dark: false }], tall: false, veryTall: false },
        { heading: '开启同步，共享学习记录', caption: '学生主动开启后，老师可查看同步的记录和录音。', crops: [{ id: 'course-7', dark: false }], tall: false, veryTall: false },
        { heading: '翻开档案，跟进备考进度', caption: '师生都能更新考试信息，老师还可单独记录学情。', crops: [{ id: 'course-8', dark: false }], tall: false, veryTall: false },
      ],
    },
  ];

  const backBtn = document.getElementById('guide-back');
  const topbarStep = document.getElementById('topbar-step');
  const topPrev = document.getElementById('top-prev');
  const topNext = document.getElementById('top-next');
  const sidebarNav = document.getElementById('sidebar-nav');
  const sidebarDots = document.getElementById('sidebar-dots');
  const mobileDock = document.getElementById('mobile-dock');
  const stage = document.getElementById('guide-stage');
  const topicStep = document.getElementById('topic-step');
  const topicCount = document.getElementById('topic-count');
  const topicTitle = document.getElementById('topic-title');
  const topicLead = document.getElementById('topic-lead');
  const statusWrap = document.getElementById('stage-status-wrap');
  const statusText = document.getElementById('stage-status');
  const retryBtn = document.getElementById('stage-retry');
  const scenesEl = document.getElementById('guide-scenes');
  const stageDots = document.getElementById('stage-dots');
  const prevBtn = document.getElementById('btn-prev');
  const prevTitle = document.getElementById('prev-title');
  const nextBtn = document.getElementById('btn-next');
  const nextKicker = document.getElementById('next-kicker');
  const nextTitle = document.getElementById('next-title');

  if (!scenesEl || !sidebarNav || !mobileDock) return;

  // Optional return button: visible when opened from app/browser history, referrer, or opener.
  function setupReturnButton() {
    if (!backBtn) return;
    const params = new URLSearchParams(window.location.search);
    const hasBackParam = params.has('back') || params.has('from');
    const navApi = window.navigation;
    const prevNavIndex = (navApi && navApi.currentEntry ? navApi.currentEntry.index : 0) - 1;
    const prevNavEntry = navApi && typeof navApi.entries === 'function' && prevNavIndex >= 0
      ? navApi.entries()[prevNavIndex]
      : null;
    const prevNavUrl = prevNavEntry && typeof prevNavEntry.url === 'string' ? prevNavEntry.url : '';
    const hasRealNavPrev = Boolean(prevNavUrl && prevNavUrl !== 'about:blank');
    const hasReferrer = Boolean(document.referrer);
    const hasOpener = Boolean(window.opener);
    const hasBrowserHistory = window.history.length > 1;
    let sameOriginReferrer = false;
    if (hasReferrer) {
      try {
        sameOriginReferrer = new URL(document.referrer, window.location.href).origin === window.location.origin;
      } catch {
        sameOriginReferrer = false;
      }
    }

    const canReturn = hasRealNavPrev || hasReferrer || hasOpener || hasBackParam;
    if (!canReturn) {
      backBtn.hidden = true;
      return;
    }

    backBtn.hidden = false;
    backBtn.addEventListener('click', () => {
      if (hasRealNavPrev || (hasBrowserHistory && (hasReferrer || !hasOpener))) {
        window.history.back();
        return;
      }
      if (hasOpener) {
        window.close();
        if (hasBrowserHistory) window.history.back();
        return;
      }
      if (sameOriginReferrer && document.referrer) {
        window.location.replace(document.referrer);
        return;
      }
      if (hasBrowserHistory) {
        window.history.back();
      }
    });
  }

  const imageCache = new Map();
  let current = 0;
  let activeRequestId = 0;
  let touchStart = null;

  function posterUrl(key) {
    return './intro-' + key + '.webp';
  }

  function loadPoster(key) {
    const cached = imageCache.get(key);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      return Promise.resolve(cached);
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.addEventListener('load', () => {
        imageCache.set(key, img);
        resolve(img);
      }, { once: true });
      img.addEventListener('error', () => {
        reject(new Error('load-failed'));
      }, { once: true });
      img.src = posterUrl(key);
    });
  }

  function prefetchNeighbor(index) {
    const nextTopic = TOPICS[index + 1];
    if (!nextTopic || imageCache.has(nextTopic.key)) return;
    loadPoster(nextTopic.key).catch(() => {});
  }

  function buildSceneFigure(image, row, rowIndex, totalRows) {
    const card = document.createElement('figure');
    card.className = 'scene-card';
    if (row.tall) card.classList.add('scene-card--tall');
    if (row.veryTall) card.classList.add('scene-card--very-tall');

    const copy = document.createElement('figcaption');
    copy.className = 'scene-copy';

    const idx = document.createElement('span');
    idx.className = 'scene-index';
    idx.textContent = String(rowIndex + 1).padStart(2, '0') + ' / ' + String(totalRows).padStart(2, '0');

    const heading = document.createElement('h2');
    heading.className = 'scene-heading';
    heading.textContent = row.heading;

    const caption = document.createElement('p');
    caption.className = 'scene-caption';
    const phrases = row.caption.match(/[^、，。]+[、，。]?/g) || [row.caption];
    for (const phrase of phrases) {
      const span = document.createElement('span');
      span.className = 'phrase';
      span.textContent = phrase;
      caption.append(span);
    }

    copy.append(idx, heading, caption);

    const media = document.createElement('div');
    media.className = 'scene-media';

    for (const crop of row.crops) {
      const frame = document.createElement('div');
      frame.className = 'intro-shot crop-' + crop.id;
      if (crop.dark) frame.classList.add('intro-shot--dark');

      const shot = image.cloneNode(false);
      shot.alt = '';

      frame.append(shot);
      media.append(frame);
    }

    card.append(copy, media);
    return card;
  }

  // Build navigation controls
  const sidebarButtons = TOPICS.map((topic, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sidebar-item';
    btn.setAttribute('aria-label', '第 ' + (index + 1) + ' 章：' + topic.title);

    const num = document.createElement('span');
    num.className = 'sidebar-item-num';
    num.textContent = String(index + 1).padStart(2, '0');

    const label = document.createElement('span');
    label.className = 'sidebar-item-title';
    label.textContent = topic.title;

    const count = document.createElement('span');
    count.className = 'sidebar-item-count';
    count.textContent = topic.rows.length + ' 项';

    btn.append(num, label, count);
    btn.addEventListener('click', () => selectTopic(index, { scrollTop: true, syncHash: true }));
    sidebarNav.append(btn);
    return btn;
  });

  const dockButtons = TOPICS.map((topic, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dock-tab';
    btn.textContent = topic.tab;
    btn.setAttribute('aria-label', topic.title);
    btn.addEventListener('click', () => selectTopic(index, { scrollTop: true, syncHash: true }));
    mobileDock.append(btn);
    return btn;
  });

  function createDotGroup(container) {
    if (!container) return [];
    return TOPICS.map((topic, index) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'dot-btn';
      dot.setAttribute('aria-label', '第 ' + (index + 1) + ' 章：' + topic.title);
      dot.addEventListener('click', () => selectTopic(index, { scrollTop: true, syncHash: true }));
      container.append(dot);
      return dot;
    });
  }

  const sidebarDotButtons = createDotGroup(sidebarDots);
  const stageDotButtons = createDotGroup(stageDots);

  function syncNavState(index) {
    const topic = TOPICS[index];
    const total = TOPICS.length;

    if (topbarStep) topbarStep.textContent = (index + 1) + ' / ' + total;
    if (topicStep) topicStep.textContent = '第 ' + (index + 1) + ' / ' + total + ' 章';
    if (topicCount) topicCount.textContent = '共 ' + topic.rows.length + ' 项';
    if (topicTitle) topicTitle.textContent = topic.title;
    if (topicLead) topicLead.textContent = topic.lead;
    document.title = topic.title + ' · 听你五个使用指南';

    for (const group of [sidebarButtons, dockButtons, sidebarDotButtons, stageDotButtons]) {
      group.forEach((btn, i) => {
        if (i === index) btn.setAttribute('aria-current', 'true');
        else btn.removeAttribute('aria-current');
      });
    }

    if (topPrev) topPrev.disabled = index <= 0;
    if (topNext) topNext.disabled = index >= total - 1;

    const prevTopic = TOPICS[index - 1];
    const nextTopic = TOPICS[index + 1];

    if (prevBtn && prevTitle) {
      if (prevTopic) {
        prevBtn.hidden = false;
        prevTitle.textContent = prevTopic.title;
      } else {
        prevBtn.hidden = true;
      }
    }

    if (nextBtn && nextKicker && nextTitle) {
      nextBtn.classList.toggle('pager-btn--solo', !prevTopic);
      if (nextTopic) {
        nextKicker.textContent = '下一模块';
        nextTitle.textContent = nextTopic.title;
      } else {
        nextKicker.textContent = '回到第一章';
        nextTitle.textContent = TOPICS[0].title;
      }
    }
  }

  function playEnterAnimation(direction) {
    scenesEl.classList.remove('is-entering', 'is-entering-next', 'is-entering-prev');
    void scenesEl.offsetWidth;
    if (direction > 0) scenesEl.classList.add('is-entering-next');
    else if (direction < 0) scenesEl.classList.add('is-entering-prev');
    else scenesEl.classList.add('is-entering');
  }

  function selectTopic(index, options) {
    if (index < 0 || index >= TOPICS.length) return;
    const opts = options || {};
    const prevIndex = current;
    const direction = opts.initial ? 0 : Math.sign(index - prevIndex);
    current = index;
    const topic = TOPICS[index];
    const requestId = ++activeRequestId;

    syncNavState(index);

    if (opts.syncHash) {
      try {
        window.history.replaceState(window.history.state, '', '#' + topic.key);
      } catch {
        // Ignore history restrictions in opaque origins
      }
    }

    if (opts.scrollTop) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    const cached = imageCache.get(topic.key);

    if (cached && cached.complete && cached.naturalWidth > 0) {
      if (statusWrap) statusWrap.hidden = true;
      if (retryBtn) retryBtn.hidden = true;
      const nodes = topic.rows.map((row, rowIndex) =>
        buildSceneFigure(cached, row, rowIndex, topic.rows.length)
      );
      scenesEl.replaceChildren(...nodes);
      if (!opts.initial) playEnterAnimation(direction);
      prefetchNeighbor(index);
      return;
    }

    scenesEl.replaceChildren();
    if (statusWrap) statusWrap.hidden = false;
    if (statusText) statusText.textContent = '正在加载「' + topic.title + '」…';
    if (retryBtn) retryBtn.hidden = true;

    loadPoster(topic.key)
      .then((image) => {
        if (requestId !== activeRequestId) return;
        if (statusWrap) statusWrap.hidden = true;
        const nodes = topic.rows.map((row, rowIndex) =>
          buildSceneFigure(image, row, rowIndex, topic.rows.length)
        );
        scenesEl.replaceChildren(...nodes);
        if (!opts.initial) playEnterAnimation(direction);
        prefetchNeighbor(index);
      })
      .catch(() => {
        if (requestId !== activeRequestId) return;
        if (statusWrap) statusWrap.hidden = false;
        if (statusText) statusText.textContent = '图片暂时无法显示，请重试。';
        if (retryBtn) retryBtn.hidden = false;
      });
  }

  function indexFromHash() {
    const raw = window.location.hash.replace(/^#/, '').trim().toLowerCase();
    if (!raw) return 0;
    const found = TOPICS.findIndex((topic) => topic.key === raw);
    return found >= 0 ? found : 0;
  }

  if (topPrev) {
    topPrev.addEventListener('click', () => {
      if (current > 0) selectTopic(current - 1, { scrollTop: true, syncHash: true });
    });
  }

  if (topNext) {
    topNext.addEventListener('click', () => {
      if (current + 1 < TOPICS.length) selectTopic(current + 1, { scrollTop: true, syncHash: true });
    });
  }

  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      if (current > 0) selectTopic(current - 1, { scrollTop: true, syncHash: true });
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      const target = current + 1 < TOPICS.length ? current + 1 : 0;
      selectTopic(target, { scrollTop: true, syncHash: true });
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      selectTopic(current, { scrollTop: false, syncHash: false });
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (event.key === 'ArrowLeft') {
      if (current > 0) {
        event.preventDefault();
        selectTopic(current - 1, { scrollTop: true, syncHash: true });
      }
    } else if (event.key === 'ArrowRight') {
      if (current + 1 < TOPICS.length) {
        event.preventDefault();
        selectTopic(current + 1, { scrollTop: true, syncHash: true });
      }
    } else if (event.key === 'Home') {
      if (current !== 0) {
        event.preventDefault();
        selectTopic(0, { scrollTop: true, syncHash: true });
      }
    } else if (event.key === 'End') {
      if (current !== TOPICS.length - 1) {
        event.preventDefault();
        selectTopic(TOPICS.length - 1, { scrollTop: true, syncHash: true });
      }
    }
  });

  if (stage) {
    stage.addEventListener('touchstart', (event) => {
      touchStart = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });

    stage.addEventListener('touchcancel', () => {
      touchStart = null;
    });

    stage.addEventListener('touchend', (event) => {
      if (!touchStart || !event.changedTouches.length) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - touchStart.clientX;
      const dy = end.clientY - touchStart.clientY;
      touchStart = null;
      if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) {
        const target = current + (dx < 0 ? 1 : -1);
        if (target >= 0 && target < TOPICS.length) {
          selectTopic(target, { scrollTop: true, syncHash: true });
        }
      }
    }, { passive: true });
  }

  window.addEventListener('hashchange', () => {
    const nextIdx = indexFromHash();
    if (nextIdx !== current) {
      selectTopic(nextIdx, { scrollTop: true, syncHash: false });
    }
  });

  setupReturnButton();
  selectTopic(indexFromHash(), { initial: true, scrollTop: false, syncHash: false });
})();

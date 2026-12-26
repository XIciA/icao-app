(() => {
  'use strict';
  const dialog = document.querySelector('#intro');
  if (!dialog?.showModal) return;
  const { history } = window;
  const open = document.querySelector('.intro-open');
  const title = dialog.querySelector('#intro-title');
  const nav = dialog.querySelector('.intro-nav');
  const detail = dialog.querySelector('.intro-detail');
  const scenes = dialog.querySelector('.intro-scenes');
  const next = dialog.querySelector('.intro-next');
  const status = dialog.querySelector('.intro-status');
  const retry = dialog.querySelector('.intro-retry');

  // Each row locates one illustration on the approved 1120-unit poster.
  // The optional final pair is a second crop's vertical offset and height.
  // Keep captions as reflowable text and share one image resource per topic.
  const topics = [
    {
      key: 'bank', tab: '题库', title: 'ICAO 题库练习',
      rows: [
        ['五类题库，按需练习', '听力、900 句、陆空通话、故事复诵和 OPI。', 610, 826],
        ['按备考目标选题', '选择等级和考试类型，切换精选或最全题库。', 1700, 723],
        ['录下回答，让 AI 逐词对照', '练习 900 句时，录下复述，再点「AI 评分」。', 2687, 1259],
        ['在原题里长按查词', '长按生词，看航空释义、听发音，还能点星标收藏。', 4210, 968],
        ['用个人标注记下难点', '给整题打标签，高亮关键词，随题写笔记。', 5442, 1116],
        ['在共学里看大家的标注', '同一道题，看标签分布、高亮词句和匿名笔记。', 6822, 2375],
      ],
    },
    {
      key: 'review', tab: '回顾', title: '学习回顾',
      rows: [
        ['练完一轮，回看难点', '找回刚标过的题、查过的词和本次答题卡。', 610, 625],
        ['打开记录，回到练过的题', '在「我的」查看练习题量和用时。', 1499, 794],
        ['标过的重点，集中复习', '打开「我的标注」，按标签、高亮或笔记找原题。', 2557, 1068],
        ['收藏的生词，放在一起记', '题库查词和单词学习，共用一个星标词本。', 3889, 786],
      ],
    },
    {
      key: 'words', tab: '单词', title: '航空单词学习',
      rows: [
        ['先测一测词汇水平', '每题 10 秒，题目难度随作答情况调整。', 610, 693],
        ['按备考目标选择词书', '从考前预习到 ICAO 5，按自己的节奏学。', 1567, 872],
        ['先听发音，再回想词义', '按熟悉程度，选「忘记」「模糊」或「认识」。', 2703, 618],
        ['读原句，学搭配和同根词', '结合题库例句，理解词组搭配和派生词。', 3585, 1314],
        ['拆开单词，看懂构词', '部分词条提供构词讲解，帮你理解词义。', 5163, 867],
      ],
    },
    {
      key: 'opi', tab: 'OPI', title: 'OPI 热点与资源分享',
      rows: [
        ['按考点追踪 OPI 热点', '浏览不同日期的话题，找到关联的题库练习。', 610, 1052],
        ['同一话题，练不同问法', '从解释概念到描述事件，逐题组织回答。', 1926, 564],
        ['资源分享，拆解冬季运行话题', '从备考文章里梳理知识点，准备自己的回答。', 2754, 751],
      ],
    },
    {
      key: 'tools', tab: '工具', title: 'ICAO 备考工具箱',
      rows: [
        ['AI 口语对练', '自选话题开口练，AI 考官根据回答继续追问。', 624, 768, 805, 933],
        ['随身听', '设置语速和播放间隔，边听边跟读。', 2640, 1040],
        ['模拟考试', '整套或单项计时作答，可选 AI 评分报告。', 3944, 1238],
        ['全局搜索', '输入关键词，找题目、单词、OPI 热点和文章。', 5446, 1059],
        ['离线下载', '在手机端打开「下载管理」，提前保存题库和单词。', 6769, 1050],
        ['900 句导出', '按等级或场景导出 PDF，保留高亮、标签和笔记。', 8083, 1496],
      ],
    },
    {
      key: 'course', tab: '飞猪', title: '飞猪 ICAO 课程',
      rows: [
        ['打开「发现」，了解课程', '在飞猪 ICAO 课程卡片上点「了解更多」。', 610, 487],
        ['老师看待办，学生看任务', '从「我的」进入飞猪 ICAO，查看各自的任务。', 1334, 1352],
        ['打开课表，按日期查课', '在课程日历查看已上课时，老师还可按学生筛选。', 2923, 1227],
        ['点开一节课，查看课后评语', '老师记录课堂表现，学生明确下一步练习重点。', 4388, 661],
        ['听辨与词组，分项训练', '从频率、跑道到紧急情况词组，选薄弱项练习。', 5285, 1520],
        ['提交作业，查看批改反馈', '老师用模板布置任务，学生可交文字、录音或附件。', 7043, 1063],
        ['课后有疑问，直接问老师', '用文字或语音提问，收到回复后还能继续追问。', 8343, 642],
        ['开启同步，共享学习记录', '学生主动开启后，老师可查看同步的记录和录音。', 9222, 438],
        ['翻开档案，跟进备考进度', '师生都能更新考试信息，老师还可单独记录学情。', 9897, 572],
      ],
    },
  ];

  function figure(image, [heading, caption, top, height, lowerTop, lowerHeight]) {
    const block = document.createElement('figure');
    const text = document.createElement('figcaption');
    const label = document.createElement('h3');
    label.textContent = heading;
    const copy = document.createElement('p');
    for (const phrase of caption.match(/[^、，。]+[、，。]?/g)) {
      const span = document.createElement('span');
      span.textContent = phrase;
      span.style.display = 'inline-block';
      copy.append(span);
    }
    text.append(label, copy);
    block.append(text);
    if (lowerTop) {
      block.append(crop(image, top, height, 956), crop(image, top + lowerTop, lowerHeight, 956));
    } else {
      block.append(crop(image, top, height, 1020));
    }
    return block;
  }

  function crop(image, top, height, width) {
    const frame = document.createElement('div');
    frame.className = 'intro-shot';
    if (width === 956) frame.classList.add('intro-shot-dark');
    const shot = image.cloneNode();
    shot.alt = '';

    frame.style.aspectRatio = width + ' / ' + height;
    shot.style.width = (1120 / width * 100) + '%';
    shot.style.left = ((width - 1120) / (2 * width) * 100) + '%';
    shot.style.top = (-top / height * 100) + '%';
    frame.append(shot);
    return frame;
  }

  const buttons = topics.map(({ tab, title }, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = tab;
    button.setAttribute('aria-label', title);
    button.onclick = () => select(index);
    nav.append(button);
    return button;
  });
  let current = 0;
  let pending;
  let touch;
  function select(index) {
    if (!topics[index]) return;
    current = index;
    const topic = topics[index];
    title.textContent = topic.title;
    buttons.forEach((button, i) => {
      if (index === i) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    scenes.replaceChildren();
    detail.scrollTop = 0;
    retry.hidden = next.hidden = true;
    status.textContent = '正在加载' + topic.title + '…';
    const image = new Image();
    pending = image;
    image.onload = () => {
      if (pending !== image) return;
      status.textContent = '';
      scenes.replaceChildren(...topic.rows.map(row => figure(image, row)));
      next.textContent = topics[index + 1] ? topics[index + 1].title + '  ›' : '返回圣诞活动';
      next.hidden = false;
    };
    image.onerror = () => {
      if (pending !== image) return;
      status.textContent = '图片暂时无法显示，请重试。';
      retry.hidden = false;
    };
    image.src = '/intro-' + topic.key + '.webp';
    if (!nav.contains(document.activeElement)) detail.focus({ preventScroll: true });
  }

  function render() {
    if (history.state?.giftBook === true) {
      if (dialog.open) return;
      document.documentElement.classList.add('intro-active');
      dialog.showModal();
      select(0);
    } else if (dialog.open) {
      pending = touch = null;
      document.documentElement.classList.remove('intro-active');
      dialog.close();
      scenes.replaceChildren();
      open.focus({ preventScroll: true });
    }
  }
  function exit() {
    if (dialog.open && history.state?.giftBook) history.back();
  }
  open.onclick = () => {
    if (document.body.classList.contains('opening') || dialog.open) return;
    history.pushState({ ...history.state, giftBook: true }, '');
    render();
  };
  dialog.querySelector('.intro-close').onclick = exit;
  dialog.oncancel = event => { event.preventDefault(); exit(); };
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) exit();
  };
  next.onclick = () => current + 1 < topics.length ? select(current + 1) : exit();
  retry.onclick = () => select(current);
  dialog.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    select(current + (event.key === 'ArrowLeft' ? -1 : 1));
    if (nav.contains(document.activeElement)) buttons[current].focus();
  };
  detail.addEventListener('touchstart', event => {
    touch = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  detail.addEventListener('touchcancel', () => { touch = null; });
  detail.addEventListener('touchend', event => {
    if (!touch) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - touch.clientX;
    const dy = end.clientY - touch.clientY;
    touch = null;
    if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) select(current + (dx < 0 ? 1 : -1));
  }, { passive: true });
  window.addEventListener('popstate', render);
  open.hidden = false;
  render();
})();

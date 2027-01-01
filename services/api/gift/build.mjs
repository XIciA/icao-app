import fs from 'node:fs';
import ts from 'typescript';
const target = 'dist/gift-build/gift/public';
fs.cpSync('gift/public', target, { recursive: true });
const qr = fs
  .readFileSync('../../src/vendor/qrcodegen.ts', 'utf8')
  .replaceAll('export namespace qrcodegen', 'namespace qrcodegen');
fs.writeFileSync(
  target + '/qr.js',
  ts.transpileModule(qr, { compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.None } })
    .outputText,
);

// Both campaigns use the same account, coupon and redemption controls.
let landing = fs.readFileSync('gift/public/index.html', 'utf8');
function slot(key, markup) {
  const start = '<!-- ' + key + ' -->',
    end = '<!-- /' + key + ' -->';
  const a = landing.indexOf(start),
    b = landing.indexOf(end);
  if (a < 0 || b < a) throw Error('Missing gift template section ' + key);
  landing = landing.slice(0, a) + markup + landing.slice(b + end.length);
}
slot(
  'scene',
  '<div class="ny-sky" aria-hidden="true"><div class="lantern-scene"><video poster="/lantern.webp" muted loop playsinline disablepictureinpicture preload="none"></video></div></div>',
);
slot('icon', '');
slot(
  'hero',
  `
 <div class="hero-head">
   <h1 class="hero-title" id="hero-title">二〇二七，送你七天</h1>
   <div class="hero-sub"><span class="date-pill" id="date-pill">2027.1.1 - 2027.1.7 领券</span> <span id="hero-sub">· 全年可兑</span></div>
   <img id="poster-type" src="/newyear-title.png" alt="" fetchpriority="high" width="1440" height="372">
 </div>
 <div class="mobile-art-window" aria-hidden="true"></div>`,
);
slot(
  'envelope',
  `
 <span class="mail-back"><span class="mail-lining"></span></span>
 <span class="mail-pocket">
   <svg class="route-gold" viewBox="0 0 240 128" fill="none" aria-hidden="true">
    <path d="M-10 116 Q85 105 156 44 T256 0 M-10 125 Q90 110 159 47 T256 5" stroke="currentColor" stroke-width=".6"/>
    <path d="M-6 90 Q92 104 157 37" stroke="currentColor" stroke-dasharray="2 5"/>
    <path transform="translate(155 27) rotate(-36)" fill="currentColor" d="M0 7h6L1 0h3l10 7h6q4 2 0 4h-6L4 18H1l5-7H0l-4 3h-2l2-5-2-5h2z"/>
   </svg>
 </span>
 <span class="mail-lid"><span>HAPPY NEW YEAR</span></span>
 <span class="mail-stamp">开</span>
 <span class="mail-hint">点击拆开红包</span>`,
);
landing = landing
  .replace('<html lang="zh-CN">', '<html lang="zh-CN" class="ny">')
  .replace('</head>', '<link rel="stylesheet" href="/newyear.css"></head>')
  .replace('content="#0d183c"', 'content="#570e18"')
  .replaceAll('圣诞登机牌', '元旦会员券')
  .replaceAll('圣诞会员登机牌', '元旦会员券')
  .replaceAll('圣诞音乐', '新年音乐')
  .replaceAll('圣诞礼物', '新年红包')
  .replace('点击信封', '点击')
  .replace('id="bp-days">10', 'id="bp-days">7')
  .replace('12 月 24 日 16:44', '1 月 1 日 00:00')
  .replace('保存登机牌', '保存会员券')
  .replace(
    '<a href="/">返回元旦活动 ›</a>',
    '<p>听你五个，祝你新年快乐！</p><button type="button" id="history-events" aria-haspopup="dialog">历史活动 ›</button>',
  );
fs.writeFileSync(target + '/newyear.html', landing);

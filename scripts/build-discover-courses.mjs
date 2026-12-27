import '../apps/ops/scripts/build-activity.mjs';
// The marketing site is a pre-rendered Next export. Adapt both the first paint
// and its interactive renderer before Expo serves them. Never edit public/promo.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', 'public');
const promo = join(root, 'promo');
const source = await readFile(join(promo, 'index.html'), 'utf8');
const chunks = [...source.matchAll(/<script src="(\/promo\/legacy\/static\/chunks\/[^"]+\.js)" async=""><\/script>/gu)];
const scripts = await Promise.all(chunks.map(async ([tag, path]) => ({
  tag, code: await readFile(join(root, path), 'utf8'),
})));
const pricing = scripts.filter(({ code }) => code.includes('data-course-plan'));
assert.equal(pricing.length, 1, 'Expected the original course renderer');
const [{ tag, code }] = pricing;

// Fail the build if a future site export changes either price template.
const card = /\(0,s\.jsx\)\("span",\{className:"[^"]+",children:e\.price\}\),/gu;
const detail = /\(0,s\.jsxs\)\("span",\{className:"[^"]+",children:\[e\.price," 元"\]\}\),/gu;
for (const pattern of [card, detail]) assert.equal(code.match(pattern)?.length, 1);
const hours = 'font-serif text-lg font-semibold text-foreground';
const renderer = code
  .replace(/"?price"?:"[0-9]+",/gu, '')
  .replace(card, '')
  .replace(detail, '')
  .replace('Courses & Pricing', 'Courses')
  .replace('className:"text-sm font-medium text-muted-foreground",children:e.unit}',
    `className:"${hours}",children:e.unit.replace("元 / ","")}`);
assert.doesNotMatch(renderer, /\.price|price"?:|children:e\.unit\}|Courses & Pricing/u);
assert.ok(!renderer.includes('</script>'));

// EdgeOne serves the SPA fallback at Vercel's analytics URL. Keep the
// exported layout but omit that optional component in the in-app catalog.
const layouts = scripts.filter(({ code }) => code.includes('/_vercel/insights/'));
assert.equal(layouts.length, 1, 'Expected the marketing analytics layout');
const [layout] = layouts;
const analyticsExport = 'Analytics:()=>f}';
assert.equal(layout.code.split(analyticsExport).length, 2);
const localLayout = layout.code.replace(analyticsExport, 'Analytics:()=>()=>null}');
assert.ok(!localLayout.includes('</script>'));

const initialPrice = /<span class="[^"]+">\d+<\/span><span class="[^"]+">元 \/ ([^<]+)<\/span>/gu;
const count = source.match(/data-course-plan=/gu)?.length;
assert.ok(count && source.match(initialPrice)?.length === count);
const html = source
  .replace(initialPrice, `<span class="${hours}">$1</span>`)
  .replace('Courses &amp; Pricing', 'Courses')
  .replaceAll('课程定价', '课程安排')
  .replace(layout.tag, () => `<script>${localLayout}</script>`)
  .replace(tag, () => `<script>${renderer}</script>`)
  .replace('</body>', '<script src="/discover-back.js" defer></script></body>');

assert.doesNotMatch(html, /<span[^>]*>元|Courses &amp; Pricing|课程定价/u);
if (!process.argv.includes('--check')) await writeFile(join(root, 'discover-courses.html'), html);
console.log('Discover course preview verified (hours only).');

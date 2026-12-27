// One-time launch layout. Do not replay it over editorial changes in the admin console.
import {copyFile, readFile, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const seed=resolve(process.argv[2]||join(repo,'.generated/discovery-seed/seed.json'));
const dir=dirname(seed);
const {sections}=JSON.parse(await readFile(seed,'utf8'));
if(sections.map(s=>s.kind).join(',')!=='video,listen,read') throw Error('unexpected seed structure');
if(sections[0].items.map(i=>i.id).join()!=='scene-900-102,scene-900-272') throw Error('unapproved video selection');
if(sections[1].items.find(i=>i.id==='atc-potomac-5342')?.hidden!==true) throw Error('hold 09 for manual review');
if(sections.map(s=>s.items.filter(i=>!i.hidden).length).join()!=='2,9,10')throw Error('expected 2 videos, 9 verified recordings and 10 articles');
for(const file of ['promo-feizhu.webp','promo-guide.webp']){
  await copyFile(join(repo,'assets/illustrations',file),join(dir,file));
}
const result={sections:[
  {id:'promo', title:'推荐', kind:'promo', items:[
    {id:'christmas',kind:'promo',title:'你的圣诞登机牌',subtitle:'圣诞礼物',cover:'holiday.webp',href:'https://gift.readyoufife.com/'},
    {id:'courses',kind:'promo',title:'飞猪 ICAO · 系统备考课程',subtitle:'飞猪 ICAO',cover:'promo-feizhu.webp',href:'/content/courses'},
    {id:'guide',kind:'promo',title:'3 分钟上手「听你五个」',subtitle:'使用指南',cover:'promo-guide.webp',href:'https://readyoufife.com/app-guide/index.html'},
  ]},
  {id:'opi',title:'OPI 热点',kind:'opi',source:'hotspots',items:[]},
  ...sections,
  {id:'resources',title:'备考经验分享',kind:'article',source:'resources',items:[]},
]};
await writeFile(join(dir,'launch.json'),JSON.stringify(result),{mode:0o600});

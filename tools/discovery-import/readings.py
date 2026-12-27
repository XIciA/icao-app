"""Assemble curated source text, paragraph translations, diagrams and local narration."""
from dataclasses import dataclass
from hashlib import sha256
import json
import re

import voice


@dataclass(frozen=True)
class Selection:
    key: str
    issue: str
    author_lines: tuple
    title: str
    intro: str


# Publication months checked against the original issues, not PDF export dates.
CHOICES = {
    'a-focus-on-the-landing-flare': Selection('flare', '2020.09', (250,256,262,268),
        '着陆拉平，为什么时机很重要？', '从两次着陆看拉平时机、推力变化和飞机弹跳之间的关系。'),
    'management-of-overspeed-events-in-cruise': Selection('overspeed', '2019.06', (177,181),
        '巡航中，飞机为什么会超速？', '风向和风速的变化如何影响空速？从飞行数据看机组应对超速的不同方式。'),
    'flying-a-go-around-managing-energy': Selection('go-around', '2014.01', (158,162),
        '复飞中的能量管理', '一次覆盖近五十万次进近的调查，揭示了飞行员在复飞时如何选择推力。'),
    'introduction-to-the-soft-go-around-function': Selection('soft-go-around', '2017.01', (163,167,171),
        '什么是柔和复飞？', '复飞时的纵向加速度为何容易引起错觉？了解空客柔和复飞功能的设计思路。'),
    'avoiding-fuel-spills-on-a320-family-aircraft': Selection('fuel-spills', '2020.03', (124,130,136),
        'A320 系列飞机如何预防燃油溢漏？', '明明有油箱防满溢保护，为什么仍会出现燃油外溢？从中央油箱的燃油传输方式说起。'),
    'preventing-fan-cowl-door-loss': Selection('fan-cowl', '2019.04', (239,245,251,257),
        '预防发动机风扇包皮门脱落', '锁扣、标记和检查程序有哪些变化？看看维护人员与飞行机组怎样共同发现风险。'),
}

# Translate repeated print callout strips into headings. Do not omit technical diagrams.
STRIPS = {
    ('fuel-spills',39): 'NOTE',
    ('overspeed',157): 'INFORMATION',
    ('fan-cowl',57): 'INFORMATION',
    ('fan-cowl',59): '',
    ('fan-cowl',135): 'BEST PRACTICE',
    ('fan-cowl',137): '',
}

# Anchor a figure beside its relevant paragraph, not under the next heading.
# Two bilingual paragraphs split at a sentence boundary to show paired figures.
ANCHORS = {
    'flare': {43:41, 101:99, 164:159, 178:176, 212:210, 218:216},
    'overspeed': {99:97, 121:119, 131:127, 151:149, 159:161},
    'go-around': {49:45, 83:87, 104:108, 122:118, 124:120, 126:'120b'},
    'soft-go-around': {43:41, 66:64, 72:70, 98:96, 106:104, 116:114, 129:127, 145:143},
    'fuel-spills': {45:35, 59:57, 69:67, 77:75, 85:83, 93:91, 99:97},
    'fan-cowl': {47:45, 53:51, 77:75, 85:83, 107:105, 120:113, 129:124, 143:139,
                 163:161, 175:173, 183:'181b', 185:181, 195:193, 205:203, 209:215},
}
CAPTIONS = {
    ('go-around',122): '图 4a · 复飞程序仍然可用',
    ('go-around',124): '图 4b · 飞行计划页',
    ('go-around',126): '图 4c · 中止进近时复飞程序仍可使用，但 FMS 可能已“丢失”目的地。',
    ('fan-cowl',183): '维修计划文件、维修手册任务号与供应商服务通告对照表',
}


def image_path(root, line):
    m=re.fullmatch(r'!\[[^\]]*\]\((assets/[^()]+)\)',line)
    if not m:
        raise ValueError(f'Invalid image source: {line}')
    dest=(root/m[1]).resolve(strict=True)
    if not dest.is_relative_to((root/'assets').resolve()):
        raise ValueError('asset escapes the Flight Ops source')
    return dest


def assemble(package,slug,choice):
    args=package.args
    english=args.articles/(slug+'.md')
    translated=english.with_suffix('.json')
    raw=voice.number_lines(english)
    data=json.loads(translated.read_text())
    blocks=data['blocks']
    meta={raw[n].partition(': ')[0]:json.loads(raw[n].partition(': ')[2]) for n in (2,3)}
    title_line=next(n for n,s in raw.items() if n>10 and s==meta['title'])
    end=next(n for n,s in raw.items() if s=='CONTRIBUTORS')
    cover_line=title_line-2
    wanted=[n for n in range(cover_line,end) if n!=title_line and raw[n] not in ('','---')]
    actual=[b['line'] for b in blocks]
    if actual!=wanted:
        raise ValueError(f'{slug}: translation lines missing, duplicated or out of order: {set(wanted)^set(actual)}')
    if any(b['kind'] not in ('p','image','caption','h') or not b['zh'].strip() for b in blocks):
        raise ValueError(f'{slug} incomplete translation')
    # Verify numbered source lines remain identical to the local publication.
    source=(args.flight_ops/(slug+'.md')).read_text().splitlines()
    if [s.strip() for s in source] != list(raw.values()):
        raise ValueError(f'{slug}: source text changed')
    credits=' · '.join(('Airbus Safety First',choice.issue,
                        ', '.join(raw[n] for n in choice.author_lines),'© Airbus S.A.S.'))
    key='airbus-'+choice.key
    cover=package.asset(image_path(args.flight_ops,raw[cover_line]),'covers',key)
    zh={b['line']:b['zh'].strip() for b in blocks}
    lines=[]
    heading=[]
    placements={}
    for index,block in enumerate(blocks):
        n,kind=block['line'],block['kind']
        if n==cover_line:
            continue
        if kind=='image':
            if (choice.key,n) in STRIPS:
                note=STRIPS[choice.key,n]
                if note:
                    heading.append(note)
                continue
            pic=package.figure(image_path(args.flight_ops,raw[n]),f'{key}-{n}')
            caption=zh[n]
            if index+1<len(blocks) and blocks[index+1]['kind']=='caption':
                caption=zh[blocks[index+1]['line']]
            target=ANCHORS[choice.key][n]
            if target in placements:
                raise ValueError(f'{slug}: conflicting figures at {target}')
            pic['caption']=CAPTIONS.get((choice.key,n),caption.removeprefix('配图：'))
            placements[target]=pic
            continue
        if kind=='caption':
            continue
        if kind=='h':
            heading.append(voice.clean(raw[n]))
            continue
        if choice.key=='go-around' and n==29:
            continue
        text=raw[n]
        translation=zh[n]
        if choice.key=='go-around' and n==28:
            text+=' '+raw[29]
            translation+=zh[29]
        parts=voice.sentences(text)
        if not parts:
            raise ValueError(f'{slug}: no playable text on line {n}')
        # The supplied translation belongs to the entire paragraph. Attaching it
        # to the group's first sentence avoids falsely assigning words to audio.
        rows=[dict(en=part,group=n) for part in parts]
        rows[0]['zh']=translation
        if heading:
            rows[0]['heading']=' · '.join(heading)
            heading=[]
        if (choice.key,n) in {('go-around',120),('fan-cowl',181)}:
            first,separator,second=translation.partition('。')
            if len(parts)!=2 or not second:
                raise ValueError(f'{slug}: paired caption translation no longer aligns')
            rows[0]['zh']=first+separator
            rows[1].update(group=f'{n}b',zh=second)
        lines.extend(rows)
    if heading:
        raise ValueError(f'{slug}: orphan heading/figure')
    for row in lines:
        if row['group'] in placements:
            row.update(placements.pop(row['group']))
    if placements:
        raise ValueError(f'{slug} orphan diagrams')
    package.sources[key]=dict(source=meta['source'],issue=choice.issue,authors=data['authors'],
                              credits=credits,paragraphs=len({r['group'] for r in lines}),
                              sentenceCount=len(lines),sourceFile=english.name,
                              markdownSha256=sha256(english.read_bytes()).hexdigest(),
                              translationSha256=sha256(translated.read_bytes()).hexdigest(),
                              diagrams=sum('image' in row for row in lines))
    return dict(id=key,kind='read',title=choice.title,subtitle=meta['title'],intro=choice.intro,
                source=credits,cover=cover,lines=lines)


def create(package):
    cache=package.root/'.cache'
    cache.mkdir(parents=True,exist_ok=True)
    render=None
    for slug,choice in CHOICES.items():
        item=assemble(package,slug,choice)
        key=item['id']
        print('narrating', key, flush=True)
        for index,row in enumerate(item['lines'],1):
            dest=voice.chunk_path(cache,row['en'])
            if not dest.is_file():
                if render is None:
                    render=voice.renderer(package.args.models)
                print(key,index,len(item['lines']),row['en'][:35],flush=True)
                render(row['en'],dest)
        audio=package.root/'media'/(key+'.m4a')
        elapsed=voice.encode(item['lines'],audio,cache)
        item.update(package.media(audio,key,elapsed))
        yield item

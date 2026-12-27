"""Pack approved local assets into the discovery contract. Never publishes anything."""
import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

import voice

ROOT = Path(__file__).resolve().parents[2]
ATC = [
    ('concord-n117ts', 'sentences-scene-basic'),
    ('burbank-n72ex', 'sentences-scene-weather'),
    ('syracuse-aal550', 'story-pilot'),
    ('dallas-swa1220', 'demo:potomacstraight'),
    ('beverly-n2496x', 'story-atc'),
    ('midway-dal1328', 'atc-special'),
    ('jandakot-vhtfr', 'sentences-scene-radar'),
    ('laguardia-jza646', 'sentences-scene-emergency'),
    ('potomac-5342', 'sentences-scene-approach'),
    ('sfo-aca781', 'atc-aca'),
]
SECTION = [
    ('scene-900', '900 句场景演绎', 'video'),
    ('atc-listening', '陆空通话精听', 'listen'),
    ('aviation-reading', '航空英语精读', 'read'),
]


def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(path, data):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False)+'\n', encoding='utf-8')
    tmp.replace(path)


def embedded_json(path, marker):
    # Read the existing reviewed data as JSON. Never execute a JS file.
    _, found, body = path.read_text(encoding='utf-8').partition(marker)
    if not found:
        raise ValueError(f'{path.name}: no JSON after {marker}')
    return json.JSONDecoder().raw_decode(body.lstrip())[0]


def fingerprint(path):
    digest = sha256()
    with path.open('rb') as handle:
        for data in iter(lambda:handle.read(1048576), b''):
            digest.update(data)
    return digest.hexdigest()


def probe(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-print_format', 'json',
        '-show_entries', 'stream=codec_type,codec_name,width,height,duration:format=duration', str(path)])
    return json.loads(out)


def require(ok, message):
    if not ok:
        raise ValueError(message)


class Package:
    def __init__(self, args):
        self.args = args
        self.root = args.output.absolute()
        self.site = args.demo.resolve()/'site'
        self.sources = {}
        self.quality = {}
        for folder in ('media','covers','figures'):
            (self.root/folder).mkdir(parents=True, exist_ok=True)

    def asset(self, file, folder, name):
        file = file.resolve(strict=True)
        require(file.stat().st_size > 0, f'empty input for {name}')
        require(file.suffix.lower() in ('.jpg','.jpeg','.webp','.png','.m4a','.mp4'),f'asset type {file}')
        require(re.fullmatch('[a-z0-9-]+', name), name)
        path = self.root/folder/(name+file.suffix.lower())
        if path.is_symlink() and path.resolve()!=file:
            path.unlink()
        if not path.is_symlink() and not path.exists():
            path.symlink_to(file)
        require(path.resolve()==file, f'conflicting file {path}')
        return path.relative_to(self.root).as_posix()

    def figure(self, path, name):
        pic = self.asset(path, 'figures', name)
        size = probe(path)['streams'][0]
        return {'image':pic, 'imageAspectRatio':round(size['width']/size['height'], 6)}

    def media(self, file, name, expected):
        key = self.asset(file, 'media', name)
        info = probe(file)
        kinds = {s['codec_type']:s['codec_name'] for s in info['streams']}
        require(kinds.get('audio')=='aac', f'{name} no AAC track')
        if file.suffix=='.mp4':
            require(kinds.get('video')=='h264', f'{name} no H.264 track')
        duration=float(info['format']['duration'])
        require(abs(duration-expected) < .12, f'{name} duration mismatch {duration} vs {expected}')
        # AAC duration fields may differ from the decoded timeline by one frame.
        return {'media':key, 'duration':duration}

    def videos(self):
        base = self.args.videos
        episode_data=(base/'工作台数据.js').read_text().split(',',2)[2].lstrip()
        episodes=json.JSONDecoder().raw_decode(episode_data)[0]
        approved = load(base/'验收状态.json')['marks']
        for n in (102,272):
            episode = next(e for e in episodes if e['n']==n)
            approved_file = next(v for v in episode['v'] if v['final'] and v['src']==f'全集/影片/{n}.mp4')
            file = base/'影片'/f'{n}.mp4'
            digest = fingerprint(file)
            require(approved_file['id']==digest and approved.get(f'{n}:{digest}',{}).get('status')=='已通过',
                    f'episode {n} is not the approved file')
            key = f'scene-900-{n}'
            self.sources[key] = {'episode':n, 'version':approved_file['t'], 'sha256':digest}
            yield dict(id=key, kind='video', title=episode['title'], subtitle=f"第 {n} 句 · {episode['g']}",
                       intro=episode['en'], cover=self.asset(file.with_suffix('.jpg'),'covers',key),
                       **self.media(file, key, approved_file['d']))

    def conversations(self):
        base = self.args.atc
        final=(base/'审听清单.json').is_file()
        if final:
            verification=load(base/'verification.json')
        else:
            csv_path=base/'二审质量表.csv'
            reviews={r['排名']:r for r in csv.DictReader(csv_path.read_text(encoding='utf-8-sig').splitlines())}
            require(self.args.preview,'Final ATC review is missing. Use --preview for the earlier edition.')
        for n,(slug,banner) in enumerate(ATC,1):
            rank=f'{n:02d}'
            folder=base/rank
            meta=load(folder/'metadata.json')
            captions=load(folder/'captions.json')
            require(n==meta['rank'] and len(captions)==meta['captionCount'],f'{rank} completeness')
            key='atc-'+slug
            source=load(folder/'source.json')
            audio_sha=fingerprint(folder/'audio.m4a')
            self.sources[key]={'rank':rank, 'source':source['url'], 'label':meta['status'],
                               'captionsSha256':fingerprint(folder/'captions.json'),'audioSha256':audio_sha}
            if final:
                checks=verification[rank]
                require(checks['audioSha256']==audio_sha and checks['captionCount']==len(captions),
                        f'{rank} received files do not match review')
                self.quality[key]=dict(status=meta['status'],review=meta['review'],
                                         audio=source['audioProcessing'],details=checks)
            else:
                self.quality[key]={field:reviews[rank][field] for field in ('二审意见','剩余风险','音乐与片头声','处理')}
            self.quality[key].update(flagged=meta.get('flagged'), approved=meta.get('readyForRelease', False))
            cover=(self.site/'assets'/(banner[5:]+'.webp') if banner.startswith('demo:') else
                   ROOT/'assets/illustrations'/(banner+'.webp'))
            lines=[]
            for row in captions:
                label=row['speakerLabel'].replace('发话人待核','其他通话').replace('呼号待核','呼号不清')
                role=row['speaker'] if row['speaker'] in {'atc','crew'} else 'other'
                require(row['english'] and row['chinese'],f'{rank} missing translation')
                lines.append(dict(en=row['english'].strip(),zh=row['chinese'].strip(),who=label,role=role,
                                  start=row['startMs']/1000,end=row['endMs']/1000))
            yield dict(id=key, kind='listen', title=meta['title'], subtitle=meta['subtitle'],
                       intro=meta['intro'],cover=self.asset(cover,'covers',key),lines=lines,
                       **({'hidden':True} if final and meta['readyForRelease'] is not True else {}),
                       **self.media(folder/'audio.m4a',key+'-reviewed' if final else key,meta['durationMs']/1000))

    def existing(self):
        fuel=embedded_json(self.site/'data.js','window.DATA=')['fuel']
        fuel.update(key='fuel',subtitle='A320 系列飞机的燃油监控',
                    cardSummary='怎样交叉核对油量指示和发动机耗油数据，发现异常？')
        fuel['credits'] = fuel['credits'].replace('July 2015','2015.07')+' · © Airbus S.A.S.'
        catalog=embedded_json(self.site/'catalog.js','d.reads = ')
        repairs=load(self.root/'pronunciation.json') if self.args.pronunciation_repairs else {}
        for article in [fuel]+[next(a for a in catalog if a['key']==k) for k in ('tidy','refuel','checkflight')]:
            key='airbus-'+article['key']
            self.sources[key]={'source':article['source'],'credits':article['credits']}
            lines=article['lines']
            for n,line in enumerate(lines):
                if 'image' in line:
                    line.update(self.figure(self.site/line['image'],f'{key}-{n}'))
            if article['key']=='checkflight':
                slug='functional-check-flights-1-4-special-flights-requiring-special-treatment'
                chart=next((self.args.flight_ops/'assets'/slug).glob('002-*.png'))
                lines[-1].update(self.figure(chart,'airbus-checkflight-2'),
                                 caption='EASA REGULATION ON MAINTENANCE CHECK FLIGHTS AT A GLANCE · (fig.1) Summary of Functional Check Flights regulations')
            track=self.media(self.site/article['audio'],key,lines[-1]['end'])
            if key in repairs:
                entry=repairs[key]
                require(fingerprint(self.root/track['media'])==entry['originalSha256'], key+' old master changed')
                revised=self.root/'media'/(key+'-pronunciation.m4a')
                require(fingerprint(revised)==entry['newSha256'], key+' revised master changed')
                track=self.media(revised,key+'-pronunciation',lines[-1]['end'])
                self.sources[key]['reviewedAudio']=entry
            yield dict(id=key, kind='read', title=article['subtitle'],subtitle=article['title'],
                       intro=article['cardSummary'], source=article['credits'], lines=lines,
                       cover=self.asset(self.site/article['cover'],'covers',key),
                       **track)

    def check(self,item):
        key=item['id']
        lines=item.get('lines',[])
        if item['kind']!='video':
            require(lines, f'no lines {key}')
        prev=0
        for n,l in enumerate(lines):
            require(l['en'] and prev <= l['start'] < l['end'] <= item['duration']+.01,
                    f'{key} #{n+1} incomplete or overlapping line {l}')
            prev=l['end']
        if item['kind']=='listen':
            require('source' not in item and not re.search('youtube|vasaviation|https?://',json.dumps(item),re.I),
                    f'public metadata in {key}')
        if item['kind']=='read':
            require('Airbus Safety First' in item['source'],f'{key} missing attribution')
            for group in set(l['group'] for l in lines):
                require(any(l.get('zh') for l in lines if l['group']==group),f'{key} missing group {group}')
            if lines[-1]['end']>item['duration']:
                lines[-1]['end']=item['duration']
        print(key,item['duration'],len(lines),flush=True)

    def build(self):
        videos=list(self.videos())
        atc=list(self.conversations())
        readings=list(self.existing())
        if not self.args.preview:
            from readings import create
            readings.extend(create(self))
        sections=[]
        for (name,title,kind),items in zip(SECTION,(videos,atc,readings)):
            for item in items:
                self.check(item)
            sections.append(dict(id=name,title=title,kind=kind,items=items))
        if self.args.mobile:
            import mobile
            mobile.select(self.root,sections)
        write_json(self.root/'internal-sources.json',self.sources)
        write_json(self.root/'review.json',self.quality)
        write_json(self.root/('preview.json' if self.args.preview else 'seed.json'),dict(sections=sections))


def parse():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--atc',type=Path,required=True,help='reviewed folder with 01–10 and 二审质量表.csv')
    parser.add_argument('--videos',type=Path,required=True,help='approved 全集 folder')
    parser.add_argument('--demo',type=Path,required=True,help='existing discovery-demo folder')
    parser.add_argument('--flight-ops',type=Path,required=True,help='original Safety First Flight Ops folder')
    parser.add_argument('--articles',type=Path,default=ROOT/'.generated/coordination/readings')
    parser.add_argument('--output',type=Path,default=ROOT/'.generated/discovery-seed')
    parser.add_argument('--models',type=Path,default=voice.DEFAULT_MODELS)
    parser.add_argument('--mobile',action='store_true',help='select lightweight video and cover derivatives')
    parser.add_argument('--pronunciation-repairs',action='store_true',help='select verified local revoicings')
    parser.add_argument('--preview',action='store_true',help='16-item test fixture, never publish this')
    return parser.parse_args()


if __name__=='__main__':
    Package(parse()).build()

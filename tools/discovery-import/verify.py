"""Independent verification of public JSON and every referenced media asset."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import re
import subprocess

import numpy as np

from seed import fingerprint, load, probe, require, write_json, SECTION

RATE=16000
ROW_FIELDS={'en','zh','group','start','end','image','caption','imageAspectRatio','heading','role','who'}
ITEM_FIELDS={'id','kind','title','subtitle','source','media','cover','intro','lines','duration','hidden'}


def decode(file, is_video):
    # Decode the entire multiplexed stream, not just headers. Only mono audio
    # is buffered, keeping peak memory independent of the video's dimensions.
    decoder=['ffmpeg','-nostdin','-v','error','-xerror','-threads','1','-i',str(file)]
    if is_video:
        decoder+=['-map','0:v:0','-f','null','-']
    decoder+=['-map','0:a:0','-ac','1','-ar',str(RATE),'-f','s16le','pipe:1']
    return np.frombuffer(subprocess.check_output(decoder),dtype='<i2')


def db(x):
    return round(20*math.log10(max(x,1e-6)),1)


def analyze(file,item):
    samples=decode(file,item['kind']=='video')
    duration=len(samples)/RATE
    require(abs(duration-item['duration'])<.12, f'decode duration mismatch {file.name}: {duration}')
    # RMS envelope at 25 ms, without holding a large floating-point copy.
    frame=RATE//40
    chunks=samples[:len(samples)//frame*frame].reshape((-1,frame))
    env=np.sqrt(np.einsum('ij,ij->i',chunks,chunks,dtype=np.float64)/frame)/32768
    peak=max(int(samples.max()),-int(samples.min()))
    active=np.flatnonzero(env>max(.0005,np.percentile(env,95)*.035))
    require(len(active)>0, f'silent track {file.name}')
    result=dict(decodedSeconds=round(duration,3),peakDb=db(peak/32768),p95Db=db(np.percentile(env,95)),
                activeStart=round(active[0]/40,3),activeEnd=round((active[-1]+1)/40,3),
                clippedSamples=int(np.count_nonzero(samples>=32767)+np.count_nonzero(samples<=-32768)),
                lineCount=len(item.get('lines',[])),warnings=[])
    prev=0
    for ix,line in enumerate(item.get('lines',[]),1):
        require(0<=prev<=line['start']<line['end']<=item['duration']+.001, f'{file} #{ix}: timing')
        require(not set(line)-ROW_FIELDS and line.get('en','').strip(), f'{file} #{ix} row fields')
        if item['kind']=='listen':
            require(line['zh'] and line['who'] and line['role'] in ('atc','crew','other'),f'{file} #{ix} speaker')
        if item['kind']=='read':
            require(abs(line['start']-prev)<.05, f'{file} #{ix} noncontinuous read')
        prev=line['end']
        part=env[int(line['start']*40):math.ceil(line['end']*40)]
        warn=''
        peak=db(part.max()) if len(part) else -120
        if peak < -65:
            warn='silent'
        elif peak < -42:
            warn='quiet'
        elif item['kind']=='read':
            words=len(line['en'].split())
            length=line['end']-line['start']
            if words>5 and (words/length>4.9 or words/length<.84):
                warn='speech rate'
        if warn:
            result['warnings'].append(dict(line=ix,issue=warn,peakFrameDb=peak,start=line['start']))
    if item['kind']=='read':
        require(abs(prev-item['duration'])<.1, f'{file} missing end of narration')
    return result


def inspect(data,path):
    folder=path.parent
    preview=path.name=='preview.json'
    content=json.dumps(data, ensure_ascii=False).lower()
    require(not re.search(r'/users/|file://|vasaviation|youtube\.com|\.\.\/|[\u200b\ufffd]',content),
            'forbidden metadata, path or character')
    sections=data['sections']
    require(len(sections)==3,'three learning sections expected')
    paths={}
    checks={}
    images=set()
    for section,(sid,title,kind),size in zip(sections,SECTION,(2,10,4 if preview else 10)):
        require((section['id'],section['title'],section['kind'])==(sid,title,kind),sid)
        require(len(section['items'])==size, sid+' wrong count')
        for item in section['items']:
            key=item['id']
            require(re.fullmatch(r'[a-z0-9-]{1,64}',key) and key not in checks,key+' duplicate/invalid')
            require(item['kind']==kind and item['title'] and item['subtitle'] and not set(item)-ITEM_FIELDS,
                    key+' missing or private field')
            lines=item.get('lines',[])
            if kind=='read':
                require('Airbus Safety First' in item['source'],key+' missing credits')
                translated=Counter(row['group'] for row in lines if row.get('zh','').strip())
                require(translated and set(translated)=={row['group'] for row in lines},key+' paragraph translation')
            elif kind=='listen':
                require('source' not in item and lines,key+' attribution or lines')
            covers=[item['cover']]+[line['image'] for line in lines if line.get('image')]
            for rel in covers+[item['media']]:
                require(re.fullmatch(r'(covers|figures|media)/[a-z0-9-]+\.(m4a|mp4|png|jpg|jpeg|webp)',rel),rel)
                resource=folder/rel
                require(resource.is_file() and resource.stat().st_size>0, str(resource))
                paths[rel]=dict(sha256=fingerprint(resource),size=resource.stat().st_size)
                if rel in covers:
                    sizeinfo=probe(resource)['streams'][0]
                    h,w=sizeinfo['height'],sizeinfo['width']
                    require(h>0 and w>0,key+' unreadable image')
                    for line in lines:
                        if line.get('image')==rel:
                            require(abs(line['imageAspectRatio']-w/h)<.0001,rel+' aspect ratio')
                    paths[rel].update(width=w,height=h)
                    images.add(rel)
            checks[key]=analyze(folder/item['media'],item)
            print(key,len(lines),'warnings',checks[key]['warnings'][:4],flush=True)
    bytes_total=sum(p['size'] for p in paths.values())
    summary=dict(items=len(checks),images=len(images),assetBytes=bytes_total,assets=len(paths),
                 cues=sum(x['lineCount'] for x in checks.values()),warningCount=sum(len(x['warnings']) for x in checks.values()))
    print(summary)
    return dict(summary=summary,contentSha256=fingerprint(path),tracks=checks,assets=paths)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('catalog',type=Path)
    path=parser.parse_args().catalog
    report=inspect(load(path),path)
    write_json(path.with_suffix('.verification.json'),report)
    if any(w['issue']=='silent' for tr in report['tracks'].values() for w in tr['warnings']):
        raise SystemExit('Silent cue detected. Check verification report before import.')

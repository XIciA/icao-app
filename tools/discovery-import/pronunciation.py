"""Revoice only the specified old sentences, keeping sample-accurate cue boundaries."""
import argparse
from hashlib import sha256
from pathlib import Path
import re
import subprocess

import numpy as np
import soundfile as sf

from seed import ROOT, fingerprint, load, write_json, require
import voice

REPAIR = {
    'airbus-fuel': (1,4,8,11,33,41,54,70,82,110,112,119,122),
    'airbus-tidy': (3,),
    'airbus-refuel': (6,7,8,9,10),
}
RATE=voice.RATE
PCM=['-f','s16le','-ac','1','-ar',str(RATE)]
FF=['ffmpeg','-nostdin','-threads','1','-v','error']


def normalize(text):
    for old,new in [
            ('L TK PUMP 1 + 2 LO PR','left tank pump one and two low pressure'),
            ('• ',''), ('A300B','A300 B'), ('AMP ', 'A- M P '), ('MP FUEL', 'M P FUEL'),
            ('1 200 kg','twelve hundred kilograms'),('1500 ft','fifteen hundred feet'),
            ('A320-28-1214','A320 dash two eight dash one two one four'),
            ('A320-28-1202','A320 dash two eight dash one two zero two')]:
        text=text.replace(old,new)
    return text


def loudness(pcm):
    proc=subprocess.run([*FF,'-v','info',*PCM,'-i','pipe:0','-af','ebur128','-f','null','-'],
                        input=pcm.tobytes(),stderr=subprocess.PIPE,check=True)
    return float(re.findall(r'I:\s*(-?[0-9.]+) LUFS',proc.stderr.decode())[-1])


def active(pcm):
    above=np.flatnonzero((pcm>54)|(pcm<-54))
    if not len(above):
        raise ValueError('empty source sentence')
    return pcm[max(0,above[0]-960):above[-1]+1200]


def sentence(source,text,cache,synth):
    spoken=normalize(text)
    reference=active(source)
    # Explicitly re-render at the native tempo when possible. Keep an entire
    # sentence together and never squeeze a long passage into the old timing.
    speed=1.
    for _ in range(3):
        digest=sha256((voice.narrate(spoken)+f'@{speed:.3f}').encode()).hexdigest()
        path=cache/('fix-'+digest+'.flac')
        if not path.is_file():
            synth(spoken,path,speed)
        pcm,rate=sf.read(path,dtype='int16')
        require(rate==RATE,'unexpected speech rate')
        body=active(pcm)
        ratio=len(body)/len(reference)
        if .975<=ratio<=1.025 and len(body)<len(source)-1200:
            break
        next_speed=max(.85,min(1.16,round(speed*ratio,3)))
        if next_speed==speed:
            break
        speed=next_speed
    if not .915<=ratio<=1.085 or len(body)>=len(source)-1200:
        return source, {'keptOriginal':True,'ratio':round(ratio,3)}
    result=np.zeros_like(source)
    start=min(1000,(len(source)-len(body))//3)
    result[start:start+len(body)]=body
    reference_lufs=loudness(source)
    start_lufs=loudness(result)
    gain_db=reference_lufs-start_lufs
    gain=min(10**(gain_db/20),30800/max(-int(result.min()),int(result.max())))
    adjusted=np.rint(result.astype('float64')*gain).astype('<i2')
    new_lufs=loudness(adjusted)
    if abs(reference_lufs-new_lufs)>1.0:
        return source,{'keptOriginal':True,'reason':'loudness mismatch','drift':new_lufs-reference_lufs}
    return adjusted,dict(durationSamples=len(source),referenceLUFS=reference_lufs,newLUFS=new_lufs,
                         adjustedTempo=speed,voiceLengthRatio=round(ratio,3))


def patch_track(root,item,demo,cache,synth):
    key=item['id']
    original=root/'media'/(key+'.m4a')
    target=root/'media'/(key+'-pronunciation.m4a')
    temporary=target.with_suffix('.part.m4a')
    replacements={}
    input_file=demo/'prep/fuel.wav' if key=='airbus-fuel' else original
    decoder=[*FF,'-i',str(input_file),*PCM,'pipe:1']
    encoder=[*FF,'-y',*PCM,'-i','pipe:0','-c:a','aac','-b:a','128k','-movflags','+faststart',str(temporary)]
    # Pass only the current sentence through memory. No temporary source copies.
    with subprocess.Popen(decoder,stdout=subprocess.PIPE) as src, subprocess.Popen(encoder,stdin=subprocess.PIPE) as dst:
        position=0
        for n,row in enumerate(item['lines'],1):
            start,end=int(round(row['start']*RATE)),int(round(row['end']*RATE))
            require(start==position, f'{key} inconsistent cue {n}')
            data=src.stdout.read(2*(end-start))
            require(len(data)==2*(end-start), f'{key} cue {n} underflow')
            if n in REPAIR[key]:
                print(key,n,'repair', flush=True)
                revised,summary=sentence(np.frombuffer(data,dtype='<i2'),row['en'],cache,synth)
                require(revised.nbytes==len(data),'boundary mismatch')
                data=revised.tobytes()
                replacements[str(n)]=summary
                print(key,n,summary,flush=True)
            dst.stdin.write(data)
            position=end
        dst.stdin.close()
        tail=src.stdout.read()
        require(len(tail)<=2*RATE*.12 and src.wait()==0 and dst.wait()==0, 'audio pipeline')
    temporary.replace(target)
    return dict(file=target.relative_to(root).as_posix(),originalSha256=fingerprint(original),
                newSha256=fingerprint(target),changes=replacements)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--demo',type=Path,required=True)
    parser.add_argument('--output',type=Path,default=ROOT/'.generated/discovery-seed')
    parser.add_argument('--models',type=Path,default=voice.DEFAULT_MODELS)
    args=parser.parse_args()
    root=args.output
    cache=root/'.cache'
    cache.mkdir(exist_ok=True,parents=True)
    readings=load(root/'preview.json')['sections'][2]['items']
    engine=None
    def synth(text,path,speed):
        nonlocal engine
        if engine is None:
            engine=voice.renderer(args.models)
        engine(text,path,speed=speed)
    report={}
    for item in readings:
        if item['id'] in REPAIR:
            report[item['id']]=patch_track(root,item,args.demo,cache,synth)
    write_json(root/'pronunciation.json',report)


if __name__=='__main__':
    main()

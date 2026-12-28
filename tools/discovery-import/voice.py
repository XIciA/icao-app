"""Render approved, line-numbered Safety First readings using existing local Kokoro assets.

Only the speech input is normalized. Store lossless chunks in a disposable
cache, then concatenate through a single AAC encoder to avoid join artefacts.
"""
from hashlib import sha256
import os
from pathlib import Path
import re
import subprocess

DEFAULT_MODELS = Path.home()/'Desktop/AI视频/小飞猪试映/制作/音轨'
VOICE = 'af_heart'
RATE = 24000
MODELS = {
    '220': 'two twenty', '300': 'three hundred', '310': 'three ten',
    '318': 'three eighteen', '319': 'three nineteen', '320': 'three twenty',
    '321': 'three twenty one', '330': 'three thirty', '340': 'three forty',
    '350': 'three fifty', '380': 'three eighty',
}
TERMS = {
    # In this US voice, standalone "eff" spells E F F and "ay" sounds like "eye".
    'ATIS': 'eigh tiss', 'ACARS': 'eigh cars', 'VMCA': 'V M C eigh',
    'FCOM': 'ef com', 'ECAM': 'E cam', 'TOGA': 'toga', 'NACA': 'Naca',
    'CLB': 'climb', 'THR': 'thrust', 'HDG': 'heading', 'TRK': 'track',
    'LOC': 'localizer', 'APP': 'approach', 'APPR': 'approach', 'CONF': 'configuration',
    'CTR': 'center', 'TK': 'tank', 'IDLE': 'idle', 'NLG': 'nose landing gear',
    'VAPP': 'V approach', 'LO': 'low', 'LVL': 'level', 'XFR': 'transfer',
    'SEL': 'select', 'MAN': 'manual', 'ENG1': 'engine one', 'SELector': 'selector',
    'AUTO': 'auto', 'NAC': 'nacelle', 'CLSD': 'closed',
    'Vapp': 'V approach', 'LTS': 'lights', 'HI': 'high', 'DEST': 'destination',
    'NAV': 'nav', 'PRIMs': 'prims', 'FMGCs': 'F M G Cs', 'FMGECs':'F M G E Cs',
    'FLX': 'flex', 'FADEC': 'fay deck', 'PIR': 'P I R', 'TR':'T R',
}
for word in 'FCU FMA FMS SRS SGA SOP FCTM AP ATC PF PM PFD ILS HDG FD GA RA AAL AGL HSP AP APU CL GPS HUD FAA QRH SI AMM CFM AD IDG ISI FH ROLS SB VSB PW RR IAE CCOM TSM MCT OEI SD AFS FPL RIL'.split():
    TERMS.setdefault(word, ' '.join('A-' if c=='A' else c for c in word))
for word in 'SOP AD SB VSB'.split():
    TERMS[word+'s'] = TERMS[word]+'s'
TERM_RE = re.compile(r'\b('+'|'.join(TERMS)+r')\b')

def clean(text):
    text = re.sub(r'\[([^\]]+)\]\([^\)]+\)', r'\1', text)
    text = re.sub(r'^[+*]\s+', '', text.strip()).replace('**', '').replace('*','')
    return re.sub(r'\s+([.,;:])', r'\1', ' '.join(text.split())).strip()

SPEECH_ONLY = [
    ('A340-500/600','A340 dash five hundred or six hundred'),
    ('A300-600','A300 dash six hundred'), ('A330-300','A330 dash three hundred'),
    ('A320-28-1216','A320 dash two eight dash one two one six'),
    ('runway threshold ①','runway threshold, at point one'), ('A/THR','autothrust'), ('G/S', 'glide slope'), ('F-PLN','flight plan'),
    ('and/or','and or'), ('09-MAR-20','March ninth, twenty twenty'),
    ('FUEL L(R)', 'fuel left or right'), ('FUEL MODE SELector','fuel mode selector'), ('FUEL MODE SEL', 'fuel mode selector'),
    ('SELector', 'selector'), ('L XFR','left transfer'), ('R XFR','right transfer'),
    ('NAC-71', 'N A- C 71'), ('V2500', 'V twenty five hundred'),
    ('LEAP-1A', 'leap one A-'), ('PW1100G', 'P W eleven hundred G'),
    ('PW1100','P W eleven hundred'), ('CFM56-5A/5B','C F M fifty six, five A- or five B'),
    ('CFM56','C F M fifty six'), ('SA71M15018054', 'S A- 71 M 1 5 0 1 8 0 5 4'),
    ('RA32071', 'R A- 3 2 0 7 1'), ('ENG 1', 'engine one'),
    ('tech-nique','technique'), ('air-craft','aircraft'), ('al-ways','always'),
    ('per-formed','performed'), ('V MAX','V max'), ('V MO','V M O'),
    ('M MO','M M O'), ('ft/min','feet per minute'), ('ft/mn','feet per minute'),
    ('~', 'approximately '), ('±',' plus or minus '),
]


def narrate(text):
    text = clean(text)
    text = re.sub(r'\(\s*fig\.\s*\d+\s*\)', '', text, flags=re.I)
    # Keep the aircraft variant separate from the service bulletin number.
    text=re.sub(r'(?<=\d) 71-(\d{4})\b',lambda m:', seven one dash '+' '.join(m.group(1)),text)
    text=text.replace('ISI 71.00.00062','ISI seven one dot zero zero dot zero zero zero six two')
    for old,new in SPEECH_ONLY:
        text=text.replace(old,new)
    text=re.sub(r'^([1-9])\. ',r'\1, ',text)
    text=re.sub(r'(?<=\s)-(?=\d)','minus ',text)
    text=re.sub(r'(?<=\d)(ceo|neo)\b', lambda m: ' C E O' if m.group()=='ceo' else ' neo', text)
    text = re.sub(r'\bV\s+MAX\b','V max',text)
    text = re.sub(r'\b([MV])\s*MO\b',r'\1 M O',text)
    text = re.sub(r'\bA(220|300|310|318|319|320|321|330|340|350|380)(?=[^0-9]|$)',
                  lambda m:'A- '+MODELS[m.group(1)], text)
    text = re.sub(r'(\d)\s(?=\d{3}\b)',r'\1',text)
    text = re.sub(r'(\d)\s*(kt[s]?|ft|kg|lb[s]?|km|nm|m)\b',
                  lambda m: m.group(1)+' '+{'kt':'knots','kts':'knots','ft':'feet','kg':'kilograms','lb':'pounds','lbs':'pounds','km':'kilometers','nm':'nautical miles','m':'meters'}[m.group(2)],text)
    for a,b in [('°',' degrees '),(' +',' plus '),('A/C','aircraft'),('/',' or '),('…','.'),('–',' — '),('&',' and ')]:
        text=text.replace(a,b)
    for i,n in enumerate('①②③④⑤⑥⑦⑧⑨⑩',1):
        text=text.replace(n,str(i)+',' if text.startswith(n) else str(i))
    return ' '.join(TERM_RE.sub(lambda m:TERMS[m.group(1)],text).split()).strip()

def number_lines(path):
    result = {}
    for expected,line in enumerate(path.read_text().splitlines(),1):
        n, _, body=line.partition(' ')
        if int(n)!=expected: raise ValueError(f'{path} line {expected}: number mismatch')
        result[expected]=body.strip()
    return result

def sentences(paragraph):
    # Keep decimal points and references like (fig.1) attached to their clause.
    return [x for x in re.split(r'(?<!^[1-9]\.)(?<=[!?….])\s+(?=[“"A-Z0-9])',clean(paragraph)) if narrate(x)]

def chunk_path(voice_dir, text):
    key = sha256((VOICE + ':en-us:1.0:' + narrate(text)).encode()).hexdigest()
    return voice_dir / (key+'.flac')

def speech_parts(text):
    if len(text) <= 290:
        yield text
        return
    best = max(text.rfind(c,110,281) for c in [', ', ': ', '; '])
    if best<0: best = text.rfind(' ',110,281)
    pos = best+1 if best>0 else 275
    yield text[:pos]
    yield from speech_parts(text[pos:].lstrip())

def renderer(models):
    os.environ['OMP_NUM_THREADS']='2'
    import numpy as np
    import soundfile as sf
    import onnxruntime as rt
    from kokoro_onnx import Kokoro
    options = rt.SessionOptions()
    options.intra_op_num_threads=3
    options.inter_op_num_threads=1
    session=rt.InferenceSession(str(models/'kokoro.onnx'),sess_options=options,providers=['CPUExecutionProvider'])
    engine=Kokoro.from_session(session,str(models/'voices-v1.0.bin'))
    def render(text,output,speed=1.0):
        pieces=[np.zeros(1200)]
        for sentence in speech_parts(narrate(text)):
            y,rate=engine.create(sentence,voice=VOICE,speed=speed,lang='en-us')
            active = np.flatnonzero(np.abs(y)>.002)
            if rate != RATE or not len(active) or not np.isfinite(y).all(): raise ValueError(text)
            pieces += [y[max(0,active[0]-1200):active[-1]+1600],np.zeros(3600)]
        pcm=np.concatenate(pieces)
        tmp=output.with_suffix('.tmp')
        sf.write(tmp,pcm,RATE,format='FLAC',subtype='PCM_16')
        tmp.replace(output)
    return render

def encode(lines,output,cache):
    import soundfile as sf
    tmp=output.with_suffix('.part.m4a')
    command=['ffmpeg','-nostdin','-loglevel','error','-y','-f','s16le','-ac','1','-ar',str(RATE),'-i','-',
             '-c:a','aac','-b:a','96k','-movflags','+faststart',str(tmp)]
    pos=0
    with subprocess.Popen(command,stdin=subprocess.PIPE) as ff:
        for i,line in enumerate(lines):
            data,rate = sf.read(chunk_path(cache,line['en']),dtype='int16')
            if rate!=RATE or data.ndim!=1 or not len(data):
                raise ValueError('Unexpected cached audio format')
            line['start']=round(pos/RATE,6)
            pause=4800 if i+1==len(lines) or lines[i+1]['group']!=line['group'] else 0
            ff.stdin.write(data.astype('<i2').tobytes())
            ff.stdin.write(bytes(2*pause))
            pos+=len(data)+pause
            line['end']=round(pos/RATE,6)
        ff.stdin.close()
        if ff.wait()!=0: raise RuntimeError(command)
    tmp.replace(output)
    return pos/RATE

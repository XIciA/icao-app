"""Create mobile derivatives. Never overwrite, relink or transcode the masters."""
import argparse
from pathlib import Path
import subprocess

from seed import ROOT, fingerprint, load, probe, require, write_json

FF=['ffmpeg','-v','error','-nostdin','-threads','1','-filter_threads','1']


def convert_cover(source,dest):
    original=probe(source)['streams'][0]
    width=min(960,original['width'])
    cmd=['cwebp','-quiet',str(source),'-resize',str(width),'0','-m','5','-metadata','none','-o',str(dest)]
    subprocess.run([*cmd,'-q','85'],check=True)
    if dest.stat().st_size>127000:
        subprocess.run([*cmd,'-size','112000','-pass','4'],check=True)
    image=probe(dest)['streams'][0]
    require(image['width']==width and 0<dest.stat().st_size<=130000, str(source))
    return dict(width=image['width'],height=image['height'])


def audio_hash(path):
    return subprocess.check_output([*FF,'-i',str(path),'-map','0:a:0','-c','copy',
                                     '-f','hash','-hash','sha256','-']).decode().strip()


def video_metadata(file):
    import json
    result=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0',
                                     '-show_entries','stream=width,height,nb_frames,r_frame_rate,duration,bit_rate',
                                     '-print_format','json',str(file)])
    return json.loads(result)['streams'][0]


def convert_video(source,dest):
    subprocess.run([*FF,'-i',str(source),'-map','0:v:0','-map','0:a:0','-c:a','copy',
                    '-c:v','h264_videotoolbox','-allow_sw','0','-realtime','0','-profile:v','high',
                    '-b:v','1600k','-maxrate','2200k','-bufsize','3300k','-pix_fmt','yuv420p',
                    '-colorspace','bt709','-g','60','-map_metadata','-1','-movflags','+faststart','-y',str(dest)],
                   check=True)
    sourceinfo=video_metadata(source)
    destinfo=video_metadata(dest)
    for field in ('nb_frames','duration','width','height','r_frame_rate'):
        require(sourceinfo[field]==destinfo[field],f'changed {field} in {source}')
    audio=audio_hash(dest)
    require(audio_hash(source)==audio,'changed audio')
    require(dest.stat().st_size<source.stat().st_size,'mobile larger than master')
    return {**destinfo,'aac':audio,'originalBitrate':sourceinfo['bit_rate']}


def build(root,source):
    video=source.suffix=='.mp4'
    dest=source.with_name(source.stem+'-mobile'+('.mp4' if video else '.webp'))
    tmp=dest.with_suffix('.part'+dest.suffix)
    require(not tmp.is_symlink() and not dest.is_symlink(),'output cannot overwrite a link')
    before=fingerprint(source)
    stats=convert_video(source,tmp) if video else convert_cover(source,tmp)
    require(before==fingerprint(source),'master modified')
    tmp.replace(dest)
    print(source.name,source.stat().st_size,'->',dest.stat().st_size,flush=True)
    return dict(originalSha256=before,originalBytes=source.stat().st_size,
                asset=dest.relative_to(root).as_posix(),sha256=fingerprint(dest),size=dest.stat().st_size,**stats)


def select(root,sections):
    report=load(root/'mobile.json')
    for section in sections:
        for item in section['items']:
            for field in ('cover','media'):
                name=item[field]
                info=report.get(name)
                if not info:
                    require(field=='cover' and (root/name).stat().st_size<=130000 or
                            field=='media' and item['kind']!='video','mobile asset missing: '+name)
                    continue
                require(info['originalSha256']==fingerprint(root/name), 'source changed: '+name)
                target=info['asset']
                require(target.startswith(name.rsplit('.',1)[0]+'-mobile.') and '/' not in target.split('/',1)[1],
                        'unexpected mobile path')
                require(fingerprint(root/target)==info['sha256'], 'derivative changed: '+target)
                item[field]=target


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=ROOT/'.generated/discovery-seed')
    root=parser.parse_args().output
    files=sorted((root/'covers').glob('*'))
    covers=[p for p in files if p.is_symlink()]
    require(len(covers)==22, 'build all masters before transcoding')
    originals=[root/'media'/f'scene-900-{n}.mp4' for n in (102,272)]
    originals.extend(p for p in covers if p.stat().st_size>130000)
    results={path.relative_to(root).as_posix():build(root,path) for path in originals}
    write_json(root/'mobile.json',results)

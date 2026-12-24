"""Change only the two existing global SMS caps. Idempotent on timer replay."""
from datetime import datetime, timezone, timedelta
from pathlib import Path
import subprocess
import json
import os
import re
import sys
import time

zone = timezone(timedelta(hours=8))
baseline, campaign = ('200','2000'), ('1000','6000')
keys = ('SMS_SEND_DAILY_LIMIT','SMS_SEND_MONTHLY_LIMIT')
def target(now):
    return campaign if datetime(2026,12,25,tzinfo=zone)<=now<datetime(2027,1,1,tzinfo=zone) else baseline

def run(*cmd):
    return subprocess.check_output(cmd,text=True).strip()

def inspect():
    obj = json.loads(run('docker','inspect','icao-api'))[0]
    env = dict(line.split('=',1) for line in obj['Config']['Env'])
    return obj, env

def verify(values):
    for i in range(40):
        obj, env = inspect()
        if obj['State']['Health']['Status']=='healthy' and tuple(env[k] for k in keys)==values:
            return
        time.sleep(2)
    raise RuntimeError('SMS quota or health mismatch')

def sync():
    os.chdir('/opt/icao/runtime/api')
    os.umask(0o077)
    path=Path('.env')
    original=path.read_text()
    obj, env=inspect()
    desired=target(datetime.now(zone))
    current=tuple(env[k] for k in keys)
    cfg=json.loads(run('docker','compose','config','--format','json'))['services']['api']
    assert current in (baseline,campaign)
    assert all(env.get(k)==v for k,v in cfg['environment'].items())
    if current==desired:
        print('SMS limits verified',*current)
        return
    assert obj['Image']==run('docker','image','inspect','--format','{{.Id}}',cfg['image'])
    assert obj['State']['Health']['Status']=='healthy'
    updated=original
    for k,v,w in zip(keys,current,desired):
        updated,n=re.subn('^'+k+'='+v+'$',k+'='+w,updated,flags=re.M)
        assert n==1
    cmd=['docker','compose','up','-d','--no-deps','--force-recreate','--no-build','--pull','never','api']
    def apply(body,expected):
        tmp=Path('.env.gift-new')
        tmp.write_text(body)
        os.replace(tmp,path)
        run(*cmd)
        verify(expected)
    try:
        apply(updated,desired)
    except Exception:
        apply(original,current)
        raise
    print('SMS limits changed',*desired)

if __name__=='__main__':
    if '--self-test' in sys.argv:
        for s,v in [('2026-12-24T15:59:59',baseline),('2026-12-24T16:00:00',campaign),('2026-12-31T15:59:59',campaign),('2026-12-31T16:00:00',baseline)]:
            assert target(datetime.fromisoformat(s+'+00:00'))==v
        print('PASS quota dates')
    else:
        sync()

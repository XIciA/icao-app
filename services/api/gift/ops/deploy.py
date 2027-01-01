"""Deploy only Gift. Membership is written through the rehearsed grant function."""
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time
import urllib.parse
import urllib.request

os.umask(0o077)
release = Path.cwd()
assert re.fullmatch(r'/opt/icao/(testing|production)/gift/releases/[a-f0-9]{40}', str(release))
home = release.parents[1]
mode = home.parent.name
prod = mode == 'production'
db = 'supabase-db' if prod else 'icao-testing-db'
database = 'postgres' if prod else 'icao_testing'
prefix = 'icao-' if prod else 'icao-testing-'
name = prefix + 'gift'
port = '4186' if prod else '4187'
network = 'supabase_default' if prod else 'icao-testing'
image = Path('image-id').read_text().strip()
assert (release/'compiled/gift/server.js').is_file()
activation = Path('services/api/gift/002-activation.sql')
if prod:
    assert (home/'verified-backup').read_text().strip() == os.path.realpath('/opt/icao/backup/latest')
    assert (home/'rehearsed-activation').read_bytes() == activation.read_bytes()

def run(*args, data=None):
    return subprocess.run(args, input=data, text=True, check=True, stdout=subprocess.PIPE).stdout.strip()

def sql(query):
    return run('docker','exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database,data=query)

api = json.loads(run('docker','inspect',prefix+'api'))[0]
env = dict(s.split('=',1) for s in api['Config']['Env'])
assert api['Image'] == image
u = urllib.parse.urlsplit(env['DATABASE_URL'])
assert u.path == '/'+database and u.hostname=='db'
keys = ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','ACCOUNT_IDENTITY_HASH_SECRET']
assert all(env[k] and '\n' not in env[k] for k in keys)
config = home/'runtime.env'
if not config.exists():
    assert sql("select count(*) from pg_roles where rolname='icao_gift'")=='0'
if os.environ.get('GIFT_UNCHANGED_SCHEMA') == '1':
    # A presentation-only release must not reapply DDL on the live coupon tables.
    if not config.is_file() or not (home/'current').is_symlink():
        raise RuntimeError('existing Gift installation required')
    for script in (Path('services/api/gift/001-gift.sql'), activation):
        if (home/'current'/script).read_bytes() != script.read_bytes():
            raise RuntimeError('Gift migration differs from the current release')
else:
    if sql("select to_regclass('gift.coupons') is null") == 't':
        sql(Path('services/api/gift/001-gift.sql').read_text())
    sql(activation.read_text())
assert sql("""select has_function_privilege('icao_gift','gift.fulfil(uuid,text)','EXECUTE')
    and not has_function_privilege('anon','gift.fulfil(uuid,text)','EXECUTE')
    and not has_function_privilege('authenticated','gift.fulfil(uuid,text)','EXECUTE')
    and not has_column_privilege('icao_gift','gift.coupons','credited','UPDATE')
    and not has_table_privilege('icao_gift','gift.credits','INSERT,UPDATE,DELETE')""")=='t'
assert sql("""select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p') and relname not in ('phone_otp_intents','sms_delivery_attempts')
             and has_table_privilege('icao_gift',oid,'INSERT,UPDATE,DELETE')""")=='0'
# The hosted postgres role cannot SET ROLE to the isolated runtime principal.
assert sql("select has_table_privilege('icao_gift','gift.members','SELECT') and exists(select 1 from gift.members)") == 't'
if not config.exists():
    pwd=secrets.token_hex(32)
    run('docker','exec','-i',db,'psql','-X','-U','postgres','-d',database,'-v','ON_ERROR_STOP=1','-c',r'\password icao_gift',data=pwd+'\n'+pwd+'\n')
    with config.open('x') as out:
        for k in keys:
            print(k+'='+env[k],file=out)
        print('GIFT_MODE='+mode,'GIFT_SECRET='+secrets.token_hex(36),
              f'DATABASE_URL=postgresql://icao_gift:{pwd}@db:{u.port or 5432}/{database}',sep='\n',file=out)
    sql("alter role icao_gift login connection limit 15")
assert config.stat().st_mode & 0o077 == 0
old = None
if name in run('docker','ps','-a','--format','{{.Names}}').splitlines():
    old=name+'-previous-'+str(int(time.time()))
    run('docker','rename',name,old)
    run('docker','stop',old)
try:
    run('docker','run','-d','--name',name,'--network',network,'-p','127.0.0.1:'+port+':4186',
        '--env-file',str(config),'-e','GIFT_RELEASE='+release.name,
        '--user','node','--restart','unless-stopped','--read-only','--cap-drop','ALL',
        '--security-opt','no-new-privileges:true','--memory','384m','--pids-limit','120',
        '--tmpfs','/tmp:size=8m,noexec,nosuid','--entrypoint','node',
        '--health-cmd',"""node -e "fetch('http://127.0.0.1:4186/health').then(r=>process.exit(r.ok?0:1))" """,
        '--health-interval','20s','-v',str(release/'compiled')+':/app/services/api/dist/gift-build:ro',
        '-v',str(release/'compiled/contracts')+':/app/packages/contracts/src:ro',image,
        '/app/services/api/dist/gift-build/gift/server.js')
    if not prod:
        # The database bridge is internal-only. Keep the published port bound to loopback.
        run('docker','network','connect','icao-testing-egress',name)
    run('docker','exec','-w','/app/services/api',name,'node','-e',"""
        const db = require('postgres')(process.env.DATABASE_URL, {max: 1, connect_timeout: 5});
        db`select current_user as role, exists(select 1 from gift.members) as populated, (select count(*) from gift.monitor left join gift.balance using(account)) as pass_count`
          .then(([row]) => { if (row.role !== 'icao_gift' || !row.populated) process.exitCode = 1; })
          .catch(() => { process.exitCode = 1; })
          .finally(() => db.end());
    """)
    for i in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:'+port+'/health',timeout=3) as response:
                if json.load(response)['release']==release.name:
                    break
        except OSError:
            pass
        time.sleep(1)
    else:
        raise RuntimeError('health check failed')
except Exception:
    subprocess.run(['docker','rm','-f',name],check=False)
    if old:
        run('docker','rename',old,name)
        run('docker','start',name)
    raise
(home/'current.tmp').symlink_to(release)
os.replace(home/'current.tmp',home/'current')
print(mode,release.name,'healthy')

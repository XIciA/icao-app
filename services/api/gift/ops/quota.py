"""Synchronize the existing global SMS limits only. Keep phone-level protection unchanged."""
from datetime import datetime, timezone, timedelta
from pathlib import Path
import subprocess
import json
import os
import re
import sys
import time

zone = timezone(timedelta(hours=8))
baseline, campaign = ('200', '2000', '30'), ('1000', '6000', '100')
api_keys = ('SMS_SEND_DAILY_LIMIT', 'SMS_SEND_MONTHLY_LIMIT')
auth_keys = ('GOTRUE_RATE_LIMIT_SMS_SENT',)


def target(now):
    return campaign if datetime(2026, 12, 24, 16, 44, tzinfo=zone) <= now < datetime(2027, 1, 1, tzinfo=zone) else baseline


def run(*cmd):
    return subprocess.check_output(cmd, text=True).strip()


def inspect(name):
    obj = json.loads(run('docker', 'inspect', name))[0]
    return obj, dict(line.split('=', 1) for line in obj['Config']['Env'])


def patch(text, keys, current, desired):
    for key, old, new in zip(keys, current, desired):
        pattern = ('^' + key + '=' + old + '$' if keys == api_keys
                   else r'^[ \t]+' + key + r':[ \t]*"' + old + '"$')
        text, n = re.subn(pattern, lambda match: match.group().replace(old, new), text, flags=re.M)
        if n != 1:
            raise RuntimeError('unexpected configuration: ' + key)
    return text


def sync_service(name, service, path, keys, limits):
    obj, env = inspect(name)
    labels = obj['Config']['Labels']
    os.chdir(labels['com.docker.compose.project.working_dir'])
    assert Path.cwd().resolve() == path.parent.resolve() and not path.is_symlink()
    cmd = ['docker', 'compose', '-p', labels['com.docker.compose.project']]
    for f in labels['com.docker.compose.project.config_files'].split(','):
        cmd.extend(['-f', f])
    cfg = json.loads(run(*cmd, 'config', '--format', 'json'))['services'][service]
    current = tuple(env[k] for k in keys)
    normal, elevated, desired = (values[limits] for values in (baseline, campaign, target(datetime.now(zone))))
    assert current in (normal, elevated)
    assert all(env.get(k) == v for k, v in cfg['environment'].items())
    assert obj['Image'] == run('docker', 'image', 'inspect', '--format', '{{.Id}}', cfg['image'])
    assert obj['State']['Health']['Status'] == 'healthy'
    original = path.read_text()
    updated = patch(original, keys, current, desired)
    if current == desired:
        print(name, 'limits verified', *current)
        return
    mode = path.stat().st_mode & 0o777
    def apply(body, expected):
        tmp = path.with_suffix('.gift-preparing')
        with tmp.open('x') as stream:
            stream.write(body)
        tmp.chmod(mode)
        os.replace(tmp, path)
        run(*cmd, 'up', '-d', '--no-deps', '--force-recreate', '--no-build', '--pull', 'never', service)
        for _ in range(40):
            new, values = inspect(name)
            if new['State']['Health']['Status'] == 'healthy' and tuple(values[k] for k in keys) == expected:
                return
            time.sleep(2)
        raise RuntimeError('SMS quota or health mismatch')
    try:
        apply(updated, desired)
    except Exception:
        apply(original, current)
        raise
    print(name, 'limits changed', *desired)


if __name__ == '__main__':
    if '--self-test' in sys.argv:
        for s, v in [('2026-12-24T08:43:59', baseline), ('2026-12-24T08:44:00', campaign),
                     ('2026-12-31T15:59:59', campaign), ('2026-12-31T16:00:00', baseline)]:
            assert target(datetime.fromisoformat(s+'+00:00')) == v
        for text, keys, limits in [('SMS_SEND_DAILY_LIMIT=200\nSMS_SEND_MONTHLY_LIMIT=2000\nSMS_PHONE_DAILY_LIMIT=10\n', api_keys, slice(0, 2)),
                                   ('      GOTRUE_RATE_LIMIT_SMS_SENT: "30"\n', auth_keys, slice(2, 3))]:
            changed = patch(text, keys, baseline[limits], campaign[limits])
            assert changed != text and patch(changed, keys, campaign[limits], baseline[limits]) == text
        print('PASS quota boundaries and reversible edits')
    else:
        os.umask(0o077)
        sync_service('icao-api', 'api', Path('/opt/icao/runtime/api/.env'), api_keys, slice(0, 2))
        sync_service('supabase-auth', 'auth', Path('/opt/icao/runtime/supabase/docker-compose.aliyun-sms.yml'), auth_keys, slice(2, 3))

#!/usr/bin/env python3
"""Back up only the independent testing database; retain the last two owned dumps."""
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

ROOT = Path('/opt/icao/testing')

def main():
    os.umask(0o077)
    lock = open('/run/lock/icao-testing-backup.lock', 'w')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    database = json.loads(subprocess.check_output(['docker', 'inspect', 'icao-testing-db']))[0]
    assert database['State']['Running'] and database['Config']['Labels']['com.docker.compose.project'] == 'icao-testing'
    assert set(database['NetworkSettings']['Networks']) == {'icao-testing'}
    assert shutil.disk_usage(ROOT).free >= 6 * 1024**3, 'testing_backup_insufficient_disk'
    folder = ROOT / 'backups'
    folder.mkdir(mode=0o700, exist_ok=True)
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    target = folder / ('testing-db-' + stamp + '.dump')
    temporary = target.with_suffix('.partial')
    assert not target.exists() and not temporary.exists()
    try:
        with temporary.open('xb') as output:
            process = subprocess.Popen(['docker', 'exec', 'icao-testing-db', 'pg_dump', '-U', 'supabase_admin', '-d', 'icao_testing', '-Fc', '--lock-wait-timeout=5s'], stdout=output, stderr=subprocess.DEVNULL)
            deadline = time.monotonic() + 1800
            while process.poll() is None:
                if shutil.disk_usage(ROOT).free < 4 * 1024**3 or time.monotonic() > deadline:
                    process.terminate()
                    try:
                        process.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        process.kill(); process.wait()
                    raise RuntimeError('testing_backup_resource_limit')
                time.sleep(2)
            assert process.returncode == 0 and temporary.stat().st_size > 0, 'testing_backup_failed'
        # Verify the archive catalogue before marking it as a valid backup.
        with temporary.open('rb') as source:
            subprocess.run(['docker', 'exec', '-i', 'icao-testing-db', 'pg_restore', '--list'], stdin=source, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        digest = hashlib.sha256()
        with temporary.open('rb') as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b''):
                digest.update(chunk)
        temporary.rename(target)
        target.with_suffix('.dump.sha256').write_text(digest.hexdigest() + '  ' + target.name + '\n')
        for old in sorted(folder.glob('testing-db-????????T??????Z.dump'))[:-2]:
            if not old.is_symlink():
                old.unlink(); old.with_suffix('.dump.sha256').unlink(missing_ok=True)
        print(json.dumps({'environment': 'testing', 'at': stamp, 'bytes': target.stat().st_size, 'sha256': digest.hexdigest()}))
    finally:
        temporary.unlink(missing_ok=True)

if __name__ == '__main__':
    main()

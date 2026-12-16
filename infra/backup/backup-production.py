#!/usr/bin/env python3
"""One verified local production recovery set, with a persistent 20-day deadline."""
import datetime as dt
import fcntl
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time

ROOT = Path('/opt/icao/backup')
PERIOD = 20 * 86400
TOOLS = Path(__file__).resolve().parent


class ArchiveChanged(RuntimeError):
    """The live source differed while tar was reading or comparing it."""


def run(args, **kwargs):
    result = subprocess.run(args, stderr=subprocess.PIPE, **kwargs)
    if result.returncode:
        # Private configuration/passwords must never appear in routine logs.
        if args[0] == 'tar' and result.returncode == 1 and ('-cf' in args or '--compare' in args):
            raise ArchiveChanged('tar source changed during ' + ('compare' if '--compare' in args else 'creation'))
        raise RuntimeError(f'{args[0]} failed with exit status {result.returncode}')
    return result


def create_archive(target, options, compare=None):
    # Rebuild only the private staged file. A changing source must never
    # publish a partial archive or turn a failed comparison into success.
    for attempt in range(1, 5):
        try:
            run(['tar', *options])
            if compare:
                run(['tar', *compare], stdout=subprocess.DEVNULL)
            break
        except ArchiveChanged as error:
            print(f'backup: {target.name} attempt {attempt}: {error}', file=sys.stderr, flush=True)
            if attempt == 4:
                raise
            time.sleep(2 * attempt)
    run(['tar', '-tf', str(target)], stdout=subprocess.DEVNULL)
    checksum(target)


def output(args):
    return run(args, stdout=subprocess.PIPE, text=True).stdout.strip()


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(8 * 1024**2), b''):
            h.update(block)
    return h.hexdigest()


def checksum(path):
    Path(str(path) + '.sha256').write_text(f'{digest(path)}  {path.name}\n')


def atomic_json(path, data):
    temp = path.with_name(path.name + '.next')
    temp.write_text(json.dumps(data, indent=2) + '\n')
    temp.replace(path)


def due_at(manifest):
    return manifest['completed_epoch'] + PERIOD


def schedule(epoch):
    when = dt.datetime.fromtimestamp(epoch, dt.timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')
    folder = Path('/etc/systemd/system/icao-postgres-backup.timer.d')
    folder.mkdir(exist_ok=True)
    temp = folder / '.20-day-schedule.next'
    temp.write_text('[Timer]\nOnCalendar=\nOnCalendar=' + when + '\n')
    temp.chmod(0o644)
    temp.replace(folder / '20-day-schedule.conf')
    run(['systemctl', 'daemon-reload'])
    run(['systemctl', 'restart', 'icao-postgres-backup.timer'], stdout=subprocess.DEVNULL)


def containers():
    ids = output(['docker', 'ps', '-aq']).split()
    return json.loads(output(['docker', 'inspect', *ids]))


def latest_manifest():
    link = ROOT / 'latest'
    if not link.exists():
        if link.is_symlink():
            raise RuntimeError('Broken backup/latest pointer; preserve recovery candidates')
        return None
    if not link.is_symlink() or link.resolve().parent != ROOT.resolve():
        raise RuntimeError('Unexpected backup/latest target')
    manifest = json.loads((link / 'manifest.json').read_text())
    if manifest.get('format') != 1 or not manifest.get('restore_verified'):
        raise RuntimeError('Existing recovery set lacks verification')
    return manifest


def publish(stage):
    previous = (ROOT / 'latest').resolve() if (ROOT / 'latest').exists() else None
    if previous and (previous.parent != ROOT.resolve() or not previous.name.startswith('snapshot-')):
        raise RuntimeError('Unmanaged previous backup')
    final = ROOT / stage.name.removeprefix('.partial-')
    stage.rename(final)
    link = ROOT / '.latest.next'
    link.unlink(missing_ok=True)
    link.symlink_to(final.name)
    link.replace(ROOT / 'latest')
    directory_fd = os.open(ROOT, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory_fd)
    finally:
        os.close(directory_fd)
    if previous and previous != final:
        shutil.rmtree(previous)
    return final


def discard_abandoned_candidates():
    # Only after acquiring the common backup lock: recover safely from SIGKILL/reboot.
    active = (ROOT / 'latest').resolve() if (ROOT / 'latest').exists() else None
    for path in ROOT.iterdir():
        if not re.fullmatch(r'(?:\.partial-)?snapshot-[0-9]{8}T[0-9]{6}Z-[0-9]+', path.name):
            continue
        if path == active:
            continue
        if active is None and (path / 'manifest.json').exists():
            raise RuntimeError('Unpublished verified candidate requires recovery; not deleted')
        if path.is_symlink() or not path.is_dir() or path.stat().st_uid != 0:
            raise RuntimeError('Unexpected abandoned backup candidate')
        shutil.rmtree(path)


def publish_compatibility(database, legacy=Path('/opt/icao/backups/postgres')):
    # Keep the real root-only directory required by migration security guards.
    # Hard links are a compatibility view of the same bytes, not a second backup.
    legacy.mkdir(mode=0o700, parents=True, exist_ok=True)
    if legacy.is_symlink():
        raise RuntimeError('Legacy database directory must not be a symlink')
    names = {p.name for p in database.iterdir() if p.is_file()}
    for name in sorted(names):
        temp = legacy / ('.' + name + '.next')
        temp.unlink(missing_ok=True)
        os.link(database / name, temp)
        temp.replace(legacy / name)
    for old in legacy.glob('icao-*.dump*'):
        if old.name not in names:
            if old.is_symlink() or not old.is_file():
                raise RuntimeError('Unexpected old compatibility entry')
            old.unlink()


def validate_maintenance_plan(value, now=None):
    if not isinstance(value, dict) or value.get('format') != 1:
        raise RuntimeError('Invalid backup maintenance plan')
    source = value.get('source_sha', '')
    created = value.get('drain_completed_epoch')
    planned = value.get('containers')
    now = time.time() if now is None else now
    if not isinstance(source, str) or not re.fullmatch(r'[a-f0-9]{40}', source):
        raise RuntimeError('Invalid maintenance source identity')
    if type(created) is not int or not 0 <= now - created <= 900:
        raise RuntimeError('Backup maintenance plan is not fresh')
    # This exception belongs only to the API migration drain, never database,
    # storage, Ops or arbitrary stopped containers.
    if not isinstance(planned, list) or len(planned) != 1:
        raise RuntimeError('Invalid planned backup container list')
    item = planned[0]
    if (not isinstance(item, dict) or item.get('name') != '/icao-api'
            or not isinstance(item.get('image'), str)
            or not re.fullmatch(r'sha256:[a-f0-9]{64}', item['image'])
            or type(item.get('exit_code')) is not int or item['exit_code'] not in (0, 143)
            or item.get('oom_killed') is not False):
        raise RuntimeError('Invalid planned API drain evidence')
    return value


def load_maintenance_plan():
    location = os.environ.get('ICAO_BACKUP_MAINTENANCE_PLAN')
    if not location:
        return None
    match = re.fullmatch(r'/opt/icao/runtime/production-migrations/cutovers/cutover-([a-f0-9]{12})-[a-f0-9]{12}/backup-maintenance.json', location)
    if not match:
        raise RuntimeError('Backup maintenance plan escaped its protected path')
    path = Path(location)
    for directory in [path.parent.parent, path.parent]:
        info = directory.stat()
        if directory.is_symlink() or not directory.is_dir() or info.st_uid != 0 or info.st_mode & 0o777 != 0o700:
            raise RuntimeError('Unsafe backup maintenance plan directory')
    if path.is_symlink() or not path.is_file():
        raise RuntimeError('Unsafe backup maintenance plan file')
    with path.open() as stream:
        info = os.fstat(stream.fileno())
        if info.st_uid != 0 or info.st_mode & 0o777 != 0o600:
            raise RuntimeError('Unsafe backup maintenance plan permissions')
        value = validate_maintenance_plan(json.load(stream))
    if value['source_sha'][:12] != match[1]:
        raise RuntimeError('Backup maintenance plan source/path mismatch')
    return value


def validate_production_containers(production, maintenance=None):
    if not any(c['Name'] == '/supabase-db' for c in production):
        raise RuntimeError('Production database container is missing')
    planned = {c['name']: c for c in maintenance['containers']} if maintenance else {}
    found = set()
    for container in production:
        expected = planned.get(container['Name'])
        state = container['State']
        if expected:
            found.add(container['Name'])
            if (container['Image'] != expected['image'] or state.get('Running') is not False
                    or state.get('Status') != 'exited' or state.get('ExitCode') != expected['exit_code']
                    or state.get('OOMKilled') is not False):
                raise RuntimeError('Planned API drain state changed during backup')
        elif not state['Running']:
            raise RuntimeError('Production containers are not all running')
    if found != set(planned):
        raise RuntimeError('Planned API container is missing')


def require_space(phase, additional_bytes):
    required = additional_bytes + 5 * 1024**3
    available = shutil.disk_usage(ROOT).free
    if available < required:
        raise RuntimeError(f'Insufficient space for {phase}: require {required} bytes, available {available}; old backup retained')


def backup():
    os.umask(0o077)
    if os.geteuid() != 0:
        raise RuntimeError('Run on the production host as root')
    ROOT.mkdir(mode=0o700, exist_ok=True)
    if ROOT.is_symlink():
        raise RuntimeError('Backup root must be a real directory')
    lock = open('/run/lock/icao-postgres-backup.lock', 'w')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    previous = latest_manifest()
    discard_abandoned_candidates()
    if os.environ.get('ICAO_BACKUP_SCHEDULED') == '1' and previous and time.time() < due_at(previous):
        schedule(due_at(previous))
        print('/opt/icao/backups/postgres/' + previous['database_dump'])
        return
    production = [c for c in containers() if not c['Name'].startswith('/icao-testing-')]
    maintenance = load_maintenance_plan()
    validate_production_containers(production, maintenance)
    db_bytes = int(output(['docker', 'exec', 'supabase-db', 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-Atc',
                          "select sum(pg_database_size(oid)) from pg_database where datname in ('postgres', '_supabase')"]))
    storage = Path('/opt/icao/runtime/supabase/volumes/storage')
    storage_bytes = int(output(['du', '-sb', str(storage)]).split()[0])
    # Temporary restore databases are removed before file archives are created.
    # Recheck actual remaining space before each allocation, retaining the old
    # verified generation until every new archive and restore check succeeds.
    require_space('dump', db_bytes)
    name = 'snapshot-' + time.strftime('%Y%m%dT%H%M%SZ', time.gmtime()) + f'-{os.getpid()}'
    stage = ROOT / ('.partial-' + name)
    stage.mkdir(mode=0o700)
    try:
        shutil.copyfile(TOOLS / 'RESTORE.md', stage / 'RESTORE.md')
        print('backup: database snapshot', file=sys.stderr, flush=True)
        database = stage / 'database'
        database.mkdir()
        dump_name = 'icao-' + name.removeprefix('snapshot-') + '.dump'
        dump = database / dump_name
        for dbname, path in [('postgres', dump), ('_supabase', database / '_supabase.dump')]:
            with path.open('wb') as f:
                run(['docker', 'exec', 'supabase-db', 'pg_dump', '-U', 'supabase_admin', '-d', dbname, '-Fc', '-Z1'], stdout=f)
            if not path.stat().st_size:
                raise RuntimeError('Empty database archive')
            with path.open('rb') as f:
                run(['docker', 'exec', '-i', 'supabase-db', 'pg_restore', '--list'], stdin=f, stdout=subprocess.DEVNULL)
            checksum(path)
        with (database / 'roles.sql').open('wb') as f:
            run(['docker', 'exec', 'supabase-db', 'pg_dumpall', '-U', 'supabase_admin', '--roles-only'], stdout=f)
        require_space('restore', db_bytes)
        print('backup: isolated restore verification', file=sys.stderr, flush=True)
        env = os.environ.copy()
        env.pop('POSTGRES_PASSWORD', None)
        env.pop('PGPASSWORD', None)
        env['ICAO_RESTORE_DATABASE_BYTES'] = str(db_bytes)
        env['EXPECT_USER_DATA'] = '1'
        env['RESTORE_SCOPE'] = 'main'
        env['ICAO_RESTORE_EVIDENCE_FILE'] = str(stage / 'main-restore-isolation.json')
        with (stage / 'restore-verification.log').open('w') as log:
            run(['/bin/sh', str(TOOLS / 'restore-isolated.sh'), str(dump)], stdout=log, env=env)
        env['EXPECT_USER_DATA'] = '0'
        env['RESTORE_SCOPE'] = 'internal'
        env['ICAO_RESTORE_EVIDENCE_FILE'] = str(stage / 'internal-restore-isolation.json')
        with (stage / 'internal-restore-verification.log').open('w') as log:
            run(['/bin/sh', str(TOOLS / 'restore-isolated.sh'), str(database / '_supabase.dump')], stdout=log, env=env)
        atomic_json(stage / 'internal-database-verification.json', {
            'isolated_restore_verified': True, 'independent_postmaster': True,
        })
        require_space('archive', storage_bytes + 2 * 1024**3)
        atomic_json(stage / 'containers.private.json', production)
        includes = {'opt/icao/runtime', 'opt/icao/content-releases'}
        for c in production:
            for mount in c['Mounts']:
                source = Path(mount['Source'])
                if not str(source).startswith('/opt/icao/runtime/') and source.exists():
                    includes.add(str(source).lstrip('/'))
            for source in (c['Config'].get('Labels') or {}).get('com.docker.compose.project.config_files', '').split(','):
                if source and not source.startswith('/opt/icao/runtime/'):
                    includes.add(source.lstrip('/'))
        includes.update(str(p).lstrip('/') for p in Path('/etc/systemd/system').glob('icao*'))
        if Path('/etc/docker/daemon.json').exists():
            includes.add('etc/docker/daemon.json')
        excludes = ['opt/icao/runtime/supabase/volumes/db/data', 'opt/icao/runtime/supabase/volumes/storage',
                    'opt/icao/runtime/releases', 'opt/icao/runtime/backups', 'opt/icao/runtime/content-staging',
                    'opt/icao/runtime/production-migrations/cutovers', 'opt/icao/runtime/production-migrations/uploads',
                    'opt/icao/runtime/backup-tools/uploads', 'opt/icao/runtime/backup-tools/rollbacks', '*/.git', '*/node_modules']
        print('backup: configuration and storage archives', file=sys.stderr, flush=True)
        archive = stage / 'configuration-and-files.tar'
        create_archive(archive, [
            '--dereference', '--xattrs', '--acls', '--numeric-owner', '-cf', str(archive),
            *['--exclude=' + x for x in excludes], '-C', '/', *sorted(includes),
        ])
        storage_archive = stage / 'storage.tar'
        create_archive(storage_archive, [
            '--xattrs', '--acls', '--numeric-owner', '-cf', str(storage_archive), '-C', str(storage), '.',
        ], compare=['--xattrs', '--acls', '--compare', '-f', str(storage_archive), '-C', str(storage)])
        run(['python3', str(TOOLS / 'verify-storage-archive.py'), str(dump), str(storage_archive)], stdout=subprocess.DEVNULL)
        require_space('publish', 0)
        final_production = [c for c in containers() if not c['Name'].startswith('/icao-testing-')]
        validate_production_containers(final_production, maintenance)
        current = {c['Name']: c['Image'] for c in final_production}
        if current != {c['Name']: c['Image'] for c in production}:
            raise RuntimeError('Production changed during backup; candidate not published')
        images = []
        for image_id in sorted({c['Image'] for c in production}):
            tag = 'icao-backup:' + image_id.split(':')[1][:24]
            run(['docker', 'tag', image_id, tag])
            images.append({'id': image_id, 'tag': tag})
        print('backup: final checksums and publication', file=sys.stderr, flush=True)
        manifest = {'format': 1, 'completed_epoch': time.time(), 'database_dump': dump_name,
                    'restore_verified': True, 'period_seconds': PERIOD, 'images': images,
                    'maintenance_plan': maintenance,
                    'files': {str(p.relative_to(stage)): {'bytes': p.stat().st_size, 'sha256': digest(p)}
                              for p in stage.rglob('*') if p.is_file()}}
        atomic_json(stage / 'manifest.json', manifest)
        run(['sync', '-f', str(stage)])
        final = publish(stage)
        publish_compatibility(final / 'database')
        if previous:
            current_tags = {im['tag'] for im in images}
            for im in previous['images']:
                if im['tag'] not in current_tags:
                    run(['docker', 'image', 'rm', im['tag']], stdout=subprocess.DEVNULL)
        schedule(due_at(manifest))
        print('/opt/icao/backups/postgres/' + dump_name)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


if __name__ == '__main__':
    for sig in [signal.SIGTERM, signal.SIGINT, signal.SIGHUP]:
        signal.signal(sig, lambda *_: sys.exit(1))
    try:
        backup()
    except Exception as error:
        print(f'Production backup failed: {error}', file=sys.stderr)
        sys.exit(1)

#!/usr/bin/env python3
"""Private, resource-bounded PostgreSQL failure domain for recovery verification.

Only read-only source image/locale metadata is queried. Restore and SQL checks
use no production credentials, data directory, network or postmaster. Callers
retain their complete restore and preservation assertions.
"""
import getopt
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time

IMAGE = 'sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00'
BASE = Path('/opt/icao/maintenance/isolated-postgres')
PG_MEMORY = 3 * 1024**3
CLIENT_MEMORY = 512 * 1024**2
WATCH_MEMORY = 128 * 1024**2
RESERVE = 5 * 1024**3
DEFAULT_STATEMENT_TIMEOUT_MS = 20 * 60 * 1000
ISOLATION_LIFETIME_SECONDS = 3 * 60 * 60
WATCHDOG_CLEANUP_GRACE_SECONDS = 100
PG_FAST_STOP_SECONDS = 45
REMOVE_TIMEOUT_SECONDS = 15
LABEL = 'com.icao.isolated-postgres'
DIAGNOSTIC_DIR = None
DIAGNOSTIC_LIMIT = 64 * 1024
# Explicit contract for this release host, verified via findmnt/lsblk. Refuse an
# unknown filesystem/device instead of applying ineffective I/O limits elsewhere.
IO_DEVICE = '/dev/vda'
IO_MAJOR_MINOR = '252:0'
FILESYSTEM_MAJOR_MINOR = (252, 3)
IO_LIMITS = {'rbps': 32 * 1024**2, 'wbps': 24 * 1024**2, 'riops': 800, 'wiops': 400}


SOURCE_LOCALE = {'encoding': 'UTF8', 'collate': 'en_US.UTF-8', 'ctype': 'en_US.UTF-8',
                 'provider': 'i', 'locale': 'en-US', 'version': '153.121', 'rules': ''}
LOCALE_SQL = "json_build_object('encoding',pg_encoding_to_char(encoding),'collate',datcollate,'ctype',datctype,'provider',datlocprovider,'locale',datlocale,'version',datcollversion,'rules',coalesce(daticurules,''))"


def source_contract():
    if output(['docker', 'inspect', '--format', '{{.Image}}', 'supabase-db']) != IMAGE:
        raise RuntimeError('isolated_postgres_production_image_changed')
    bootstrap_identity = output(['docker', 'exec', 'supabase-db', 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
                                 '-U', 'supabase_admin', '-d', 'postgres', '-c',
                                 "SELECT rolname || '|' || rolsuper::text FROM pg_roles WHERE oid=10"])
    if bootstrap_identity != 'supabase_admin|true':
        raise RuntimeError('isolated_postgres_production_bootstrap_changed')
    rows = json.loads(output(['docker', 'exec', 'supabase-db', 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
                              '-U', 'supabase_admin', '-d', 'postgres', '-c',
                              "SELECT json_object_agg(datname," + LOCALE_SQL + ") FROM pg_database WHERE datname IN ('postgres','_supabase')"]))
    if rows != {'postgres': SOURCE_LOCALE, '_supabase': SOURCE_LOCALE}:
        raise RuntimeError('isolated_postgres_production_locale_changed')
    return rows


def host_contract():
    controllers = Path('/sys/fs/cgroup/cgroup.controllers').read_text().split()
    if not {'memory', 'io', 'cpu'}.issubset(controllers):
        raise RuntimeError('isolated_postgres_cgroup_v2_required')
    filesystem = BASE.stat().st_dev
    disk = Path(IO_DEVICE).stat()
    parent = Path('/sys/dev/block/252:3').resolve(strict=True).parent.name
    if ((os.major(filesystem), os.minor(filesystem)) != FILESYSTEM_MAJOR_MINOR
            or not stat.S_ISBLK(disk.st_mode) or f'{os.major(disk.st_rdev)}:{os.minor(disk.st_rdev)}' != IO_MAJOR_MINOR
            or parent != 'vda'):
        raise RuntimeError('isolated_postgres_io_device_mismatch')


def io_options():
    flags = {'rbps': '--device-read-bps', 'wbps': '--device-write-bps',
             'riops': '--device-read-iops', 'wiops': '--device-write-iops'}
    return [part for key, value in IO_LIMITS.items() for part in (flags[key], f'{IO_DEVICE}:{value}')]


def verify_resources(value):
    usage = resource_evidence(value)
    if usage.get('cgroupMetricsUnavailable'):
        raise RuntimeError('isolated_postgres_cgroup_metrics_required')
    io = dict(token.split('=', 1) for row in usage['io.max'].splitlines()
              if row.split()[0] == IO_MAJOR_MINOR for token in row.split()[1:])
    if (usage['memory.max'] != str(PG_MEMORY) or usage['memory.swap.max'] != '0'
            or any(io.get(key) != str(limit) for key, limit in IO_LIMITS.items())):
        raise RuntimeError('isolated_postgres_kernel_limits_not_applied')
    quota, period = usage['cpu.max'].split()
    if quota != period:
        raise RuntimeError('isolated_postgres_cpu_limit_not_applied')
    return usage



def diagnostic(source, label):
    if DIAGNOSTIC_DIR is None:
        return None
    files = sorted(DIAGNOSTIC_DIR.glob('diagnostic-*.log'), key=lambda p: p.stat().st_mtime)
    for old in files[:-7]: old.unlink()
    source.seek(0, os.SEEK_END)
    source.seek(max(0, source.tell() - DIAGNOSTIC_LIMIT))
    path = DIAGNOSTIC_DIR / ('diagnostic-' + label + '-' + secrets.token_hex(4) + '.log')
    with path.open('xb') as target:
        target.write(source.read(DIAGNOSTIC_LIMIT))
    path.chmod(0o600)
    return path


def command(args, **kwargs):
    # Spool errors to a private anonymous file so large restore diagnostics cannot
    # grow Python's heap. Persist only a bounded tail, never SQL/passwords to stdout.
    with tempfile.TemporaryFile(dir=DIAGNOSTIC_DIR) as stderr:
        try:
            result = subprocess.run(args, stderr=stderr, **kwargs)
        except subprocess.TimeoutExpired:
            path = diagnostic(stderr, 'command-timeout')
            location = f' private_diagnostic={path}' if path else ''
            raise RuntimeError(f'isolation command timed out: {args[0]}{location}') from None
        if result.returncode:
            path = diagnostic(stderr, 'command')
            location = f' private_diagnostic={path}' if path else ''
            raise RuntimeError(f'isolation command failed: {args[0]} exit={result.returncode}{location}')
    return result


def capture_database_log(value):
    with tempfile.TemporaryFile(dir=DIAGNOSTIC_DIR) as log:
        subprocess.run(['docker', 'logs', '--tail', '100', value['name']],
                       stdout=log, stderr=subprocess.STDOUT, timeout=15)
        return diagnostic(log, 'postgres')


def output(args):
    return command(args, stdout=subprocess.PIPE, text=True).stdout.strip()


def atomic(path, value):
    temp = path.with_suffix('.next')
    temp.write_text(json.dumps(value, indent=2) + '\n')
    temp.chmod(0o600)
    temp.replace(path)


def owner_identity(pid):
    # /proc stat comm may contain spaces/parentheses. starttime defeats PID reuse.
    try:
        fields = Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()
        return None if fields[0] == 'Z' else fields[19]
    except FileNotFoundError:
        return None


def available_memory():
    values = dict(line.split(':', 1) for line in Path('/proc/meminfo').read_text().splitlines())
    return int(values['MemAvailable'].split()[0]) * 1024


def capacity(path, data_bytes=0, starting=False):
    if shutil.disk_usage(path).free < data_bytes + RESERVE:
        raise RuntimeError('isolated_postgres_disk_reserve')
    required = RESERVE + (PG_MEMORY + CLIENT_MEMORY + WATCH_MEMORY if starting else 0)
    if available_memory() < required:
        raise RuntimeError('isolated_postgres_memory_reserve')


def load(path, *, allow_clean_history=False):
    path = Path(path)
    if path.name != 'state.json' or path.parent.parent != BASE or not re.fullmatch(r'[a-f0-9]{32}', path.parent.name):
        raise RuntimeError('isolated_postgres_state_path')
    for p in (BASE, path.parent):
        st = p.lstat()
        if p.is_symlink() or not p.is_dir() or st.st_uid != 0 or st.st_mode & 0o077:
            raise RuntimeError('isolated_postgres_private_directory')
    st = path.lstat()
    if path.is_symlink() or not path.is_file() or st.st_uid != 0 or st.st_mode & 0o077:
        raise RuntimeError('isolated_postgres_private_state')
    value = json.loads(path.read_text())
    if value['run_id'] != path.parent.name or not re.fullmatch(r'sha256:[a-f0-9]{64}', value.get('image', '')):
        raise RuntimeError('isolated_postgres_state_identity')
    historical_clean = allow_clean_history and value.get('cleaned') is True and value.get('cleanup_verified') is True
    if value['image'] != IMAGE and not historical_clean:
        raise RuntimeError('isolated_postgres_state_identity')
    return value


def inspect_owned(value):
    ids = output(['docker', 'ps', '-aq', '--filter', f'label={LABEL}={value["run_id"]}']).split()
    if not ids:
        return []
    items = json.loads(output(['docker', 'inspect', *ids]))
    for item in items:
        labels = item['Config'].get('Labels') or {}
        name = item['Name'].lstrip('/')
        if labels.get(LABEL) != value['run_id'] or not name.startswith(value['name']):
            raise RuntimeError('isolated_postgres_container_identity')
        if name == value['name'] and (item['Image'] != IMAGE or item['HostConfig']['NetworkMode'] != 'none'):
            raise RuntimeError('isolated_postgres_database_identity')
    return items


def unit_status(unit):
    result = output(['systemctl', 'show', unit, '--property=LoadState', '--property=ActiveState',
                     '--property=ControlGroup', '--property=MainPID'])
    return dict(line.split('=', 1) for line in result.splitlines() if '=' in line)


def stop_watchdog(value):
    unit = value.get('watchdog_unit')
    if not unit: return 'not_started'
    if unit != 'icao-isolated-watch-' + value['run_id'] + '.service':
        raise RuntimeError('isolated_watchdog_identity_invalid')
    if os.environ.get('ICAO_ISOLATION_WATCH_RUN') == value['run_id']:
        return 'self_exit_after_cleanup'
    state = unit_status(unit)
    if state.get('LoadState') != 'not-found':
        command(['systemctl', 'stop', unit], stdout=subprocess.DEVNULL)
        state = unit_status(unit)
    if state.get('LoadState') != 'not-found' and state.get('ActiveState') != 'inactive':
        raise RuntimeError('isolated_watchdog_still_active')
    return 'inactive_verified'


def start_watchdog(path, state):
    unit = 'icao-isolated-watch-' + state['run_id'] + '.service'
    state['watchdog_unit'] = unit
    state['watchdog_memory_bytes'] = WATCH_MEMORY
    state['watchdog_deadline_epoch'] = state['deadline']
    state['watchdog_runtime_max_seconds'] = ISOLATION_LIFETIME_SECONDS + WATCHDOG_CLEANUP_GRACE_SECONDS
    atomic(path, state)
    log = path.parent / 'watchdog.log'
    # A new session is not a new systemd cgroup. This distinct transient service
    # survives the backup/SSH parent unit's control-group termination.
    command(['systemd-run', '--quiet', '--collect', '--unit=' + unit,
             '--property=Type=exec', '--property=User=root', '--property=UMask=0077',
             '--property=MemoryMax=' + str(WATCH_MEMORY), '--property=MemorySwapMax=0',
             '--property=CPUQuota=10%', '--property=TasksMax=32',
             '--property=RuntimeMaxSec=' + str(state['watchdog_runtime_max_seconds']), '--property=TimeoutStopSec=30',
             '--property=Restart=on-failure', '--property=RestartSec=2',
             '--property=KillMode=control-group', '--property=OOMPolicy=stop',
             '--property=StandardOutput=append:' + str(log), '--property=StandardError=append:' + str(log),
             '--setenv=ICAO_ISOLATION_WATCH_RUN=' + state['run_id'],
             sys.executable, str(Path(__file__).resolve()), 'watch', str(path)], stdout=subprocess.DEVNULL)
    actual = unit_status(unit)
    group = actual.get('ControlGroup', '')
    owner_rows = Path(f'/proc/{state["owner_pid"]}/cgroup').read_text().splitlines()
    owner_group = next(line.split(':', 2)[2] for line in owner_rows if line.startswith('0::'))
    if (actual.get('ActiveState') != 'active' or not actual.get('MainPID', '').isdigit()
            or actual['MainPID'] == '0' or group != '/system.slice/' + unit
            or group == owner_group or (owner_group != '/' and group.startswith(owner_group.rstrip('/') + '/'))):
        raise RuntimeError('isolated_watchdog_cgroup_not_independent')
    state['watchdog_cgroup_verified'] = group
    state['owner_cgroup_at_start'] = owner_group
    state['watchdog_pid'] = int(actual['MainPID'])
    atomic(path, state)


def remove_owned(value, item, reason):
    """Normal PG completion uses fast shutdown before an ordinary removal.

    Docker rm -f can time out waiting for the exit event of the throttled PG
    container. SIGINT lets the postmaster reap children and checkpoint first.
    Emergency cleanup still force-removes exact owned running containers.
    """
    is_database = item['Name'].lstrip('/') == value['name']
    if reason == 'normal' and is_database and item['State'].get('Running'):
        command(['docker', 'stop', '--signal', 'SIGINT', '--timeout', str(PG_FAST_STOP_SECONDS), item['Id']],
                stdout=subprocess.DEVNULL, timeout=PG_FAST_STOP_SECONDS + 10)
        matching = [current for current in inspect_owned(value) if current['Id'] == item['Id']]
        if len(matching) != 1 or matching[0]['State'].get('Running') is not False:
            raise RuntimeError('isolated_postgres_shutdown_not_verified')
        item = matching[0]
    # Do not ask Docker to kill an already-exited container again.
    force = ['-f'] if item['State'].get('Running') else []
    command(['docker', 'rm', *force, item['Id']], stdout=subprocess.DEVNULL, timeout=REMOVE_TIMEOUT_SECONDS)
    return {'name': item['Name'], 'image': item['Image'],
            'oomKilled': item['State'].get('OOMKilled', False), 'exitCode': item['State'].get('ExitCode')}


def stop(path, reason='normal'):
    path = Path(path)
    value = load(path)
    with (path.parent / 'cleanup.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        value = load(path)
        if value.get('cleaned'):
            return value
        phase = 'inspect'
        try:
            items = inspect_owned(value)
            usage = resource_evidence(value)
            # Persist the first attempt before Docker can fail or the owner exit.
            # A later watchdog cleanup must not erase its cause or OOM evidence.
            value.setdefault('cleanup_requested_reason', reason)
            value.setdefault('cleanup_started_at', time.time())
            value.setdefault('cleanup_initial_resources', usage)
            initial_states = [{'name': item['Name'], 'image': item['Image'],
                               'oomKilled': item['State'].get('OOMKilled', False),
                               'exitCode': item['State'].get('ExitCode')} for item in items]
            value.setdefault('cleanup_initial_states', initial_states)
            atomic(path, value)
            if any(item['Name'].lstrip('/') == value['name'] for item in items):
                try:
                    capture_database_log(value)
                except (OSError, subprocess.TimeoutExpired):
                    value['database_log_capture_failed'] = True
            states = list(value.get('completed_clients', []))
            # Clients first; exact owned PG only. No production name/prefix sweep.
            for item in sorted(items, key=lambda item: item['Name'].lstrip('/') == value['name']):
                phase = 'stop_database' if item['Name'].lstrip('/') == value['name'] else 'remove_client'
                states.append(remove_owned(value, item, reason))
            phase = 'verify_containers_removed'
            if inspect_owned(value):
                raise RuntimeError('isolated_postgres_cleanup_not_empty')
            phase = 'remove_private_files'
            for name in ('pgdata', 'roles.sql', 'hosts'):
                target = path.parent / name
                if target.is_symlink():
                    raise RuntimeError('isolated_postgres_cleanup_symlink')
                if target.is_dir():
                    shutil.rmtree(target)
                else:
                    target.unlink(missing_ok=True)
            phase = 'stop_watchdog'
            watchdog_cleanup = stop_watchdog(value)
            all_states = states + value['cleanup_initial_states']
            value.update(watchdog_cleanup=watchdog_cleanup, cleaned=True, cleanup_reason=reason, stopped_at=time.time(),
                         container_exit_states=states, resources_observed=usage, cleanup_verified=True,
                         oom_killed=any(item['oomKilled'] for item in all_states) or memory_oom(usage)
                                    or memory_oom(value['cleanup_initial_resources']),
                         database_shutdown_unclean=any(item['name'].lstrip('/') == value['name']
                                                       and item['exitCode'] != 0 for item in states))
            atomic(path, value)
            return value
        except Exception as error:
            value.setdefault('cleanup_first_failure', {'at': time.time(), 'reason': reason,
                             'phase': phase, 'errorType': type(error).__name__, 'error': str(error)})
            value['cleanup_verified'] = False
            atomic(path, value)
            raise


def psql_reads_stdin(args):
    # PostgreSQL 17 psql options: consume option operands before deciding where
    # SQL comes from. getopt also handles clusters such as -Atc and -qf-.
    value_options = ['command', 'dbname', 'file', 'set', 'variable', 'log-file', 'output',
                     'field-separator', 'pset', 'record-separator', 'table-attr', 'host', 'port', 'username']
    flag_options = ['list', 'version', 'help', 'no-psqlrc', 'single-transaction', 'echo-all',
                    'echo-errors', 'echo-queries', 'echo-hidden', 'no-readline', 'quiet', 'single-step',
                    'single-line', 'no-align', 'csv', 'html', 'tuples-only', 'expanded',
                    'field-separator-zero', 'record-separator-zero', 'no-password', 'password']
    try:
        options, _ = getopt.gnu_getopt(args, 'aAbc:d:eEf:F:h:HlL:no:p:P:qR:sStT:U:v:VwWxXz01?',
                                      [name + '=' for name in value_options] + flag_options)
    except getopt.GetoptError:
        # Invalid/new option shapes must never expose the SSH control stream;
        # psql still reports its own argument error (or help/version output).
        return False
    commands = [value for option, value in options if option in ('-c', '--command')]
    files = [value for option, value in options if option in ('-f', '--file')]
    exiting = any(option in ('-l', '--list', '-V', '--version', '-?', '--help') for option, _ in options)
    return not exiting and ('-' in files or (not commands and not files))


def pg(path, args, **kwargs):
    value = load(path)
    if value.get('cleaned'):
        raise RuntimeError('isolated_postgres_already_stopped')
    # Do not depend on the service image's default socket or PGHOST environment.
    if not args or args[0] not in ('psql', 'createdb'):
        raise RuntimeError('isolated_postgres_sql_command_invalid')
    # docker exec -i eagerly drains its stdin, even when createdb or psql -c
    # never reads it. Under SSH sh -s that stdin is the remaining release script.
    # Keep the stream only for explicit input, psql's default SQL input, or -f -
    # (including the fingerprint call that combines -c SET with -f -).
    explicit_input = kwargs.get('stdin') not in (None, subprocess.DEVNULL) or kwargs.get('input') is not None
    reads_stdin = explicit_input or (args[0] == 'psql' and psql_reads_stdin(args[1:]))
    if not reads_stdin:
        kwargs['stdin'] = subprocess.DEVNULL
    interactive = ['-i'] if reads_stdin else []
    return command(['docker', 'exec', *interactive, value['name'], args[0], '-h', '127.0.0.1', '-p', '5432', *args[1:]], **kwargs)


def roles_for_bootstrap(original):
    # PG17 GRANTED BY treats OID 10 specially. A differently named bootstrap
    # cannot faithfully replay source grants merely by creating a SUPERUSER.
    # Replace exactly one redundant CREATE with an assertion; every ALTER/hash,
    # role configuration and original membership/grantor remains byte-for-byte.
    statement = b'CREATE ROLE supabase_admin;'
    lines = original.splitlines(keepends=True)
    matches = [index for index, line in enumerate(lines) if line.rstrip(b'\r\n') == statement]
    if len(matches) != 1:
        raise RuntimeError('isolated_postgres_bootstrap_create_not_unique')
    assertion = b"DO $icao_bootstrap$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper) THEN RAISE EXCEPTION 'isolated_bootstrap_identity_mismatch'; END IF; END $icao_bootstrap$;"
    index = matches[0]
    ending = lines[index][len(statement):]
    lines[index] = assertion + ending
    return b''.join(lines)


def start_locked(roles, database, owner_pid, data_bytes, database_owner='postgres'):
    global DIAGNOSTIC_DIR
    if (os.geteuid() != 0 or not re.fullmatch(r'icao_(restore|rehearsal)_[a-z0-9_]+', database)
            or database_owner not in ('postgres', 'supabase_admin')):
        raise RuntimeError('isolated_postgres_start_identity')
    roles = Path(roles).resolve(strict=True)
    if not roles.is_file() or roles.stat().st_mode & 0o077 or roles.stat().st_uid != 0:
        raise RuntimeError('isolated_postgres_roles_permissions')
    BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
    if BASE.is_symlink() or BASE.stat().st_mode & 0o077:
        raise RuntimeError('isolated_postgres_base_permissions')
    host_contract()
    source_metadata = source_contract()
    capacity(BASE, data_bytes, starting=True)
    owner_start = owner_identity(owner_pid)
    if not owner_start:
        raise RuntimeError('isolated_postgres_owner_missing')
    if output(['docker', 'image', 'inspect', '--format', '{{.Id}}', IMAGE]) != IMAGE:
        raise RuntimeError('isolated_postgres_image_mismatch')
    token = secrets.token_hex(16)
    folder = BASE / token; folder.mkdir(mode=0o700)
    path = folder / 'state.json'
    DIAGNOSTIC_DIR = folder
    name = 'icao-isolated-pg-' + token
    bootstrap = 'supabase_admin'
    original_roles = roles.read_bytes()
    restored_roles = roles_for_bootstrap(original_roles)
    started_at = time.time()
    state = {'format': 1, 'run_id': token, 'name': name, 'image': IMAGE, 'database': database,
             'backup_dir': str(roles.parent), 'bootstrap': bootstrap, 'database_owner': database_owner, 'owner_pid': owner_pid, 'owner_start': owner_start,
             'started_at': started_at, 'deadline': started_at + ISOLATION_LIFETIME_SECONDS,
             'lifetime_seconds': ISOLATION_LIFETIME_SECONDS, 'default_statement_timeout_ms': DEFAULT_STATEMENT_TIMEOUT_MS,
             'source_locale_verified': source_metadata,
             'pg_memory_bytes': PG_MEMORY, 'client_memory_bytes': CLIENT_MEMORY,
             'swap_allowed_bytes': 0, 'cpu_limit': 1, 'temp_file_limit_kib': 1048576,
             'preload_libraries': ['pg_cron', 'pg_net'], 'pg_net_worker_database': 'postgres', 'pg_net_batch_size': 0,
             'host_reserve_bytes': RESERVE, 'io_device': IO_DEVICE, 'io_limits': IO_LIMITS, 'network': 'none', 'ports_published': False,
             'cleaned': False, 'ready': False, 'roles_sha256': hashlib.sha256(original_roles).hexdigest(),
             'roles_replay_sha256': hashlib.sha256(restored_roles).hexdigest(),
             'bootstrap_create_replacements': 1, 'bootstrap_oid': 10}
    atomic(path, state)
    try:
        (folder / 'roles.sql').write_bytes(restored_roles); (folder / 'roles.sql').chmod(0o600)
        (folder / 'hosts').write_text('127.0.0.1 localhost db\n'); (folder / 'hosts').chmod(0o644)
        # Find the immutable image's postgres UID without invoking its service entrypoint.
        identity = output(['docker', 'run', '--rm', '--network', 'none', '--memory', str(CLIENT_MEMORY),
                           '--memory-swap', str(CLIENT_MEMORY), '--cpus', '1', '--entrypoint', 'id', IMAGE, '-u', 'postgres'])
        if not identity.isdigit():
            raise RuntimeError('isolated_postgres_uid_invalid')
        uid = int(identity)
        group = output(['docker', 'run', '--rm', '--network', 'none', '--memory', str(CLIENT_MEMORY),
                        '--memory-swap', str(CLIENT_MEMORY), '--cpus', '1', '--entrypoint', 'id', IMAGE, '-g', 'postgres'])
        if not group.isdigit(): raise RuntimeError('isolated_postgres_gid_invalid')
        gid = int(group)
        data = folder / 'pgdata'; data.mkdir(mode=0o700); os.chown(data, uid, gid)
        launch = f'initdb -D /pgdata -U "$1" --encoding=UTF8 --locale=en_US.UTF-8 --locale-provider=icu --icu-locale=en-US --auth-local=trust --auth-host=trust >/dev/null && exec postgres -D /pgdata -h 127.0.0.1 -p 5432 -c shared_preload_libraries=pg_cron,pg_net -c pg_net.database_name=postgres -c pg_net.batch_size=0 -c cron.database_name="$2" -c cron.launch_active_jobs=off -c shared_buffers=128MB -c work_mem=8MB -c maintenance_work_mem=128MB -c max_connections=12 -c max_parallel_workers=0 -c temp_file_limit=1048576 -c statement_timeout={DEFAULT_STATEMENT_TIMEOUT_MS} -c lock_timeout=10000 -c log_statement=none -c log_min_error_statement=panic'
        command(['docker', 'run', '-d', '--name', name, '--label', f'{LABEL}={token}', '--network', 'none',
                 '--memory', str(PG_MEMORY), '--memory-swap', str(PG_MEMORY), '--cpus', '1', '--pids-limit', '128', *io_options(),
                 '--log-driver', 'local', '--log-opt', 'max-size=2m', '--log-opt', 'max-file=2',
                 '--security-opt', 'no-new-privileges', '--cap-drop', 'ALL', '--user', f'{uid}:{gid}',
                 '-v', f'{data}:/pgdata', '-v', f'{roles.parent}:/backup:ro', '--entrypoint', '/bin/sh', IMAGE,
                 '-ec', launch, 'isolated-init', bootstrap, database], stdout=subprocess.DEVNULL)
        actual = inspect_owned(state)
        database_container = next(item for item in actual if item['Name'].lstrip('/') == name)
        host = database_container['HostConfig']
        if (host['Memory'] != PG_MEMORY or host['MemorySwap'] != PG_MEMORY
                or host['NanoCpus'] != 1000000000 or host.get('PortBindings')):
            raise RuntimeError('isolated_postgres_limits_not_applied')
        state['container_id'] = database_container['Id']
        state['container_pid'] = database_container['State']['Pid']
        atomic(path, state)
        state['kernel_limits_verified'] = verify_resources(state)
        atomic(path, state)
        # Fail closed if the independently managed supervisor cannot start.
        start_watchdog(path, state)
        for _ in range(90):
            result = subprocess.run(['docker', 'exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', bootstrap],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if result.returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('isolated_postgres_start_timeout')
        with (folder / 'roles.sql').open('rb') as source:
            pg(path, ['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', bootstrap, '-d', 'postgres'], stdin=source,
               stdout=subprocess.DEVNULL)
        pg(path, ['createdb', '-U', bootstrap, '--owner=' + database_owner, '--template=template0',
                  '--encoding=UTF8', '--lc-collate=en_US.UTF-8', '--lc-ctype=en_US.UTF-8',
                  '--locale-provider=icu', '--icu-locale=en-US', database], stdout=subprocess.DEVNULL)
        actual_locale = pg(path, ['psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', bootstrap, '-d', database,
                                 '-c', 'SELECT ' + LOCALE_SQL + ' FROM pg_database WHERE datname=current_database()'],
                           stdout=subprocess.PIPE, text=True).stdout.strip()
        if json.loads(actual_locale) != SOURCE_LOCALE:
            raise RuntimeError('isolated_postgres_restored_locale_mismatch')
        with (folder / 'cleanup.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            state = load(path)
            if state.get('cleaned'): raise RuntimeError('isolated_postgres_start_aborted')
            state.update(ready=True, roles_restored=True, ready_at=time.time())
            atomic(path, state)
        return path
    except BaseException:
        stop(path, 'start_failed')
        raise


def start(roles, database, owner_pid, data_bytes, database_owner='postgres'):
    if os.geteuid() != 0 or data_bytes <= 0 or database_owner not in ('postgres', 'supabase_admin'):
        raise RuntimeError('isolated_postgres_root_or_size_required')
    BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
    if BASE.is_symlink() or BASE.stat().st_uid != 0 or BASE.stat().st_mode & 0o077:
        raise RuntimeError('isolated_postgres_base_permissions')
    with (BASE / 'start.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for path in BASE.glob('*/state.json'):
            value = load(path, allow_clean_history=True)
            if value.get('cleaned') is True:
                if value.get('cleanup_verified') is True: continue
                raise RuntimeError('isolated_postgres_previous_cleanup_unverified')
            if owner_identity(value['owner_pid']) == value['owner_start']:
                raise RuntimeError('another_isolated_postgres_active')
            # Exact private state and labels, never a production DB/name prefix sweep.
            stop(path, 'orphan_owner_exited')
        return start_locked(roles, database, owner_pid, data_bytes, database_owner)


def memory_oom(usage):
    events = dict(line.split() for line in usage.get('memory.events', '').splitlines())
    return int(events.get('oom', 0)) > 0 or int(events.get('oom_kill', 0)) > 0


def resource_evidence(value):
    result = {}
    try:
        rows = Path(f'/proc/{value["container_pid"]}/cgroup').read_text().splitlines()
        group = next(row.split(':', 2)[2] for row in rows if row.startswith('0::'))
        path = Path('/sys/fs/cgroup') / group.lstrip('/')
        if '..' in path.parts: raise RuntimeError('invalid_cgroup_path')
        for field in ('memory.peak', 'memory.current', 'memory.max', 'memory.swap.current', 'memory.swap.max', 'memory.events', 'io.max', 'cpu.max'):
            source = path / field
            if source.is_file(): result[field] = source.read_text().strip()
            elif field not in ('memory.peak',): result['cgroupMetricsUnavailable'] = True
    except (FileNotFoundError, KeyError, StopIteration):
        result['cgroupMetricsUnavailable'] = True
    return result


def watch(path):
    while True:
        value = load(path)
        if value.get('cleaned'):
            return
        reason = None
        if owner_identity(value['owner_pid']) != value['owner_start']:
            reason = 'owner_exited'
        elif time.time() > value['deadline']:
            reason = 'lifetime_exceeded'
        else:
            try:
                capacity(BASE)
            except RuntimeError as error:
                reason = str(error)
        if reason:
            stop(path, reason)
            return
        time.sleep(2)


def client(path, image, args):
    value = load(path)
    if value.get('cleaned') or not value.get('ready'):
        raise RuntimeError('isolated_postgres_not_ready')
    # Callers may pass only ordinary env/mount options before the fixed image.
    options = []
    while args and args[0] in ('-e', '-v', '--env-file'):
        flag = args.pop(0)
        if not args: raise RuntimeError('isolated_client_option_missing')
        options += [flag, args.pop(0)]
    if not args or args.pop(0) != '--' or not args:
        raise RuntimeError('isolated_client_command_missing')
    name = value['name'] + '-client-' + secrets.token_hex(4)
    launch = ['docker', 'create', '--name', name, '--label', f'{LABEL}={value["run_id"]}',
             '--network', f'container:{value["name"]}', '--memory', str(CLIENT_MEMORY),
             '--memory-swap', str(CLIENT_MEMORY), '--cpus', '1', '--pids-limit', '64', *io_options(),
             '--security-opt', 'no-new-privileges', '--cap-drop', 'ALL',
             '-v', f'{Path(path).parent / "hosts"}:/etc/hosts:ro', *options, image, *args]
    try:
        # Serialize creation with stop's final inventory. After releasing this
        # lock, stop may remove the created container; start then fails closed.
        with (Path(path).parent / 'cleanup.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            current = load(path)
            if current.get('cleaned') or not current.get('ready'):
                raise RuntimeError('isolated_postgres_not_ready')
            command(launch, stdout=subprocess.DEVNULL)
        command(['docker', 'start', '-a', name])
    finally:
        # Keep exited clients until their OOM/exit status is captured. --rm loses
        # that evidence and can turn an OOM in a child into an unexplained exit.
        with (Path(path).parent / 'cleanup.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            current = load(path)
            matching = [item for item in inspect_owned(current) if item['Name'].lstrip('/') == name]
            for item in matching:
                current.setdefault('completed_clients', []).append({
                    'name': item['Name'], 'image': item['Image'],
                    'oomKilled': item['State'].get('OOMKilled', False), 'exitCode': item['State'].get('ExitCode')})
                if current.get('cleaned'):
                    # Defensive handling of a surviving exact client: never keep
                    # the earlier cleanup success claim while a container exists.
                    current['cleanup_verified'] = False
                atomic(Path(path), current)
                command(['docker', 'rm', '-f', item['Id']], stdout=subprocess.DEVNULL)
                if current.get('cleaned'):
                    if inspect_owned(current): raise RuntimeError('isolated_postgres_cleanup_not_empty')
                    current['cleanup_verified'] = True
                    current['oom_killed'] = current.get('oom_killed', False) or item['State'].get('OOMKilled', False)
                    atomic(Path(path), current)


def restore(path, archive_name):
    value = load(path)
    archive = Path(archive_name).resolve(strict=True)
    if str(archive.parent) != value['backup_dir'] or not archive.is_file():
        raise RuntimeError('isolated_restore_archive_identity')
    command(['docker', 'exec', '--user', '0', value['name'], 'pg_restore',
             '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', value['database'],
             '--jobs=2', '--exit-on-error', '/backup/' + archive.name])


def main():
    global DIAGNOSTIC_DIR
    os.umask(0o077)
    args = sys.argv[1:]
    mode = args.pop(0)
    if mode in ('stop', 'pg', 'restore', 'client', 'watch'):
        load(args[0])
        DIAGNOSTIC_DIR = Path(args[0]).parent
    if mode == 'start':
        parser = argparse.ArgumentParser()
        parser.add_argument('--roles', required=True); parser.add_argument('--database', required=True)
        parser.add_argument('--database-owner', choices=('postgres', 'supabase_admin'), default='postgres')
        parser.add_argument('--owner-pid', required=True, type=int); parser.add_argument('--data-bytes', required=True, type=int)
        a = parser.parse_args(args)
        print(start(a.roles, a.database, a.owner_pid, a.data_bytes, a.database_owner))
    elif mode == 'stop':
        value = stop(args[0])
        print(json.dumps(value))
        if (value.get('cleanup_reason') != 'normal' or value.get('cleanup_verified') is not True or value.get('oom_killed')
                or value.get('cleanup_first_failure') or value.get('database_shutdown_unclean')
                or value.get('resources_observed', {}).get('cgroupMetricsUnavailable')):
            raise RuntimeError('isolated_postgres_aborted_or_oom')
    elif mode == 'pg':
        pg(args[0], args[1:])
    elif mode == 'restore':
        restore(args[0], args[1])
    elif mode == 'client':
        client(args[0], args[1], args[2:])
    elif mode == 'watch':
        watch(args[0])
    else:
        raise RuntimeError('isolated_postgres_unknown_mode')


if __name__ == '__main__':
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, lambda *_: sys.exit(1))
    try:
        main()
    except Exception as error:
        print(f'Isolated PostgreSQL failed: {error}', file=sys.stderr)
        sys.exit(1)

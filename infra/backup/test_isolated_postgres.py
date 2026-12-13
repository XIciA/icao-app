"""Exercise the real isolation helper's Docker/process contracts without a daemon."""
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('isolation', Path(__file__).with_name('isolated-postgres.py'))
isolation = importlib.util.module_from_spec(spec); spec.loader.exec_module(isolation)
real_stop_watchdog = isolation.stop_watchdog
real_load = isolation.load


class IsolationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name).resolve(); self.base.chmod(0o700)
        self.folder = self.base / ('a' * 32); self.folder.mkdir(mode=0o700)
        self.path = self.folder / 'state.json'
        self.state = {'run_id': 'a' * 32, 'name': 'icao-isolated-pg-' + 'a' * 32,
                      'image': isolation.IMAGE, 'database': 'icao_restore_fixture',
                      'backup_dir': str(self.base), 'owner_pid': 123, 'owner_start': '42',
                      'deadline': 200, 'ready': True, 'cleaned': False}
        isolation.atomic(self.path, self.state)
        self.patches = [patch.object(isolation, 'BASE', self.base),
                        patch.object(isolation, 'load', side_effect=lambda p, **_: json.loads(Path(p).read_text())),
                        patch.object(isolation, 'DIAGNOSTIC_DIR', self.folder),
                        patch.object(isolation, 'capture_database_log'),
                        patch.object(isolation, 'stop_watchdog', return_value='inactive_verified')]
        for p in self.patches: p.start(); self.addCleanup(p.stop)

    def item(self, client=False, oom=False):
        name = self.state['name'] + ('-client-abcd' if client else '')
        return {'Name': '/' + name, 'Id': 'clientid' if client else 'pgid', 'Image': isolation.IMAGE,
                'State': {'Running': not oom, 'OOMKilled': oom, 'ExitCode': 137 if oom else 0, 'Pid': 456},
                'Config': {'Labels': {isolation.LABEL: self.state['run_id']}},
                'HostConfig': {'NetworkMode': 'container:' + self.state['name'] if client else 'none',
                               'Memory': isolation.PG_MEMORY, 'MemorySwap': isolation.PG_MEMORY,
                               'NanoCpus': 1000000000, 'PortBindings': {}}}

    def test_only_verified_clean_history_can_use_a_previous_immutable_image(self):
        original_lstat = Path.lstat
        def root_owned(path):
            value = original_lstat(path)
            return SimpleNamespace(st_uid=0, st_mode=value.st_mode)
        history = {**self.state, 'image': 'sha256:'+'b'*64, 'cleaned': True, 'cleanup_verified': True}
        with patch.object(Path, 'lstat', root_owned):
            isolation.atomic(self.path, history)
            self.assertEqual(real_load(self.path, allow_clean_history=True), history)
            with self.assertRaisesRegex(RuntimeError, 'state_identity'): real_load(self.path)
            for change in [{'cleaned':False}, {'cleanup_verified':False}, {'image':'not-an-image'}, {'run_id':'c'*32}]:
                with self.subTest(change=change):
                    isolation.atomic(self.path, {**history, **change})
                    with self.assertRaisesRegex(RuntimeError, 'state_identity'): real_load(self.path, allow_clean_history=True)

    def test_only_the_existing_main_and_internal_database_owners_are_allowed(self):
        with patch.object(isolation.os, 'geteuid', return_value=0), patch.object(isolation, 'command') as command:
            with self.assertRaisesRegex(RuntimeError, 'start_identity'):
                isolation.start_locked('/private/roles.sql', 'icao_restore_fixture', 123, 100, 'unexpected_owner')
        command.assert_not_called()

    def test_capacity_reserves_host_ram_and_disk_before_starting(self):
        for free, memory, error in [(4, 12, 'disk'), (12, 8, 'memory')]:
            with self.subTest(error=error), patch.object(isolation.shutil, 'disk_usage', return_value=SimpleNamespace(free=free*1024**3)), patch.object(isolation, 'available_memory', return_value=memory*1024**3):
                with self.assertRaisesRegex(RuntimeError, error): isolation.capacity(self.base, 0, starting=True)
        with patch.object(isolation.shutil, 'disk_usage', return_value=SimpleNamespace(free=12*1024**3)), patch.object(isolation, 'available_memory', return_value=9*1024**3):
            isolation.capacity(self.base, 6*1024**3, starting=True)

    def test_full_restore_uses_regular_archive_two_workers_and_no_acl_or_owner_bypass(self):
        archive = self.base / 'full.dump'; archive.write_bytes(b'custom dump')
        with patch.object(isolation, 'command') as command:
            isolation.restore(self.path, archive)
        args = command.call_args.args[0]
        self.assertEqual(args[:5], ['docker', 'exec', '--user', '0', self.state['name']])
        self.assertIn('--jobs=2', args); self.assertIn('--exit-on-error', args)
        self.assertEqual(args[-1], '/backup/full.dump')
        for forbidden in ('--no-owner', '--no-acl', '--schema', '--table', '--data-only'):
            self.assertFalse(any(a.startswith(forbidden) for a in args))
        foreign = self.folder / 'other.dump'; foreign.write_bytes(b'x')
        with self.assertRaisesRegex(RuntimeError, 'archive_identity'): isolation.restore(self.path, foreign)

    def test_client_has_private_namespace_hosts_and_hard_limits_and_preserves_oom(self):
        item = self.item(client=True, oom=True)
        with patch.object(isolation.secrets, 'token_hex', return_value='abcd'), patch.object(isolation, 'inspect_owned', return_value=[item]), patch.object(isolation, 'command') as command:
            isolation.client(self.path, 'api-image', ['--env-file', '/private/db.env', '--', 'node', 'migrate.mjs'])
        args = command.call_args_list[0].args[0]
        self.assertNotIn('--rm', args)
        self.assertEqual(args[args.index('--network')+1], 'container:' + self.state['name'])
        self.assertEqual(args[args.index('--memory')+1], str(isolation.CLIENT_MEMORY))
        self.assertEqual(args[args.index('--memory-swap')+1], str(isolation.CLIENT_MEMORY))
        self.assertIn(str(self.folder/'hosts') + ':/etc/hosts:ro', args)
        self.assertNotIn('--publish', args); self.assertNotIn('--privileged', args)
        self.assertTrue(json.loads(self.path.read_text())['completed_clients'][0]['oomKilled'])
        self.assertEqual(command.call_args_list[-1].args[0], ['docker', 'rm', '-f', 'clientid'])

    def test_client_failure_still_captures_exit_and_removes_its_container(self):
        item = self.item(client=True)
        def command(args, **kwargs):
            if args[1] == 'start': raise RuntimeError('exit=17')
        with patch.object(isolation.secrets, 'token_hex', return_value='abcd'), patch.object(isolation, 'inspect_owned', return_value=[item]), patch.object(isolation, 'command', side_effect=command) as calls:
            with self.assertRaisesRegex(RuntimeError, 'exit=17'): isolation.client(self.path, 'api-image', ['--', 'node', 'migrate.mjs'])
        self.assertEqual(calls.call_args.args[0], ['docker', 'rm', '-f', 'clientid'])
        self.assertEqual(len(json.loads(self.path.read_text())['completed_clients']), 1)

    def test_a_stop_between_initial_read_and_create_cannot_leave_a_late_container(self):
        values = [self.state, {**self.state, 'cleaned': True}, {**self.state, 'cleaned': True}]
        with patch.object(isolation, 'load', side_effect=values), patch.object(isolation, 'inspect_owned', return_value=[]), patch.object(isolation, 'command') as command:
            with self.assertRaisesRegex(RuntimeError, 'not_ready'):
                isolation.client(self.path, 'api-image', ['--', 'node', 'migrate.mjs'])
        command.assert_not_called()

    def test_stop_removes_only_owned_clients_then_cluster_and_records_pg_child_oom(self):
        (self.folder/'pgdata').mkdir(); (self.folder/'pgdata'/'data').write_bytes(b'data')
        untouched = self.base/'production-data'; untouched.write_bytes(b'unchanged')
        with patch.object(isolation, 'inspect_owned', side_effect=[[self.item(), self.item(client=True)], []]), patch.object(isolation, 'command') as command, patch.object(isolation, 'resource_evidence', return_value={'memory.events': 'oom 1\noom_kill 1\n'}):
            result = isolation.stop(self.path, 'owner_exited')
        self.assertEqual([c.args[0][-1] for c in command.call_args_list], ['clientid', 'pgid'])
        self.assertTrue(result['cleaned']); self.assertTrue(result['oom_killed'])
        self.assertEqual(result['cleanup_reason'], 'owner_exited')
        self.assertFalse((self.folder/'pgdata').exists()); self.assertEqual(untouched.read_bytes(), b'unchanged')
        with patch.object(isolation, 'inspect_owned') as inspect:
            self.assertEqual(isolation.stop(self.path), result)
            inspect.assert_not_called()

    def test_cleanup_refuses_to_claim_success_if_removal_fails(self):
        with patch.object(isolation, 'inspect_owned', return_value=[self.item()]), patch.object(isolation, 'resource_evidence', return_value={}), patch.object(isolation, 'command', side_effect=RuntimeError('docker failed')):
            with self.assertRaisesRegex(RuntimeError, 'docker failed'): isolation.stop(self.path)
        self.assertFalse(json.loads(self.path.read_text())['cleaned'])

    def test_normal_pg_completion_fast_stops_then_verifies_exit_before_nonforced_removal(self):
        running = self.item()
        exited = self.item(); exited['State']['Running'] = False
        with patch.object(isolation, 'inspect_owned', side_effect=[[running], [exited], []]), patch.object(isolation, 'resource_evidence', return_value={'memory.events':'oom 0\noom_kill 0\n'}), patch.object(isolation, 'command') as calls:
            result = isolation.stop(self.path)
        self.assertEqual([c.args[0] for c in calls.call_args_list], [
            ['docker', 'stop', '--signal', 'SIGINT', '--timeout', '45', 'pgid'], ['docker', 'rm', 'pgid']])
        self.assertEqual([c.kwargs['timeout'] for c in calls.call_args_list], [55, 15])
        self.assertTrue(result['cleanup_verified'])
        self.assertFalse(result['database_shutdown_unclean'])
        self.assertEqual(result['container_exit_states'][0]['exitCode'], 0)
        self.assertNotIn('cleanup_first_failure', result)

    def test_already_exited_pg_is_removed_without_another_signal(self):
        exited = self.item(); exited['State']['Running'] = False
        with patch.object(isolation, 'inspect_owned', side_effect=[[exited], []]), patch.object(isolation, 'resource_evidence', return_value={}), patch.object(isolation, 'command') as calls:
            isolation.stop(self.path)
        calls.assert_called_once_with(['docker', 'rm', 'pgid'], stdout=subprocess.DEVNULL, timeout=15)

    def test_successful_stop_command_does_not_prove_the_container_exited(self):
        (self.folder/'pgdata').mkdir()
        with patch.object(isolation, 'inspect_owned', return_value=[self.item()]), patch.object(isolation, 'resource_evidence', return_value={}), patch.object(isolation, 'command') as calls:
            with self.assertRaisesRegex(RuntimeError, 'shutdown_not_verified'):
                isolation.stop(self.path)
        self.assertEqual(calls.call_count, 1)
        value = json.loads(self.path.read_text())
        self.assertFalse(value['cleaned']); self.assertFalse(value['cleanup_verified'])
        self.assertTrue((self.folder/'pgdata').exists())
        self.assertEqual(value['cleanup_first_failure']['phase'], 'stop_database')

    def test_watchdog_success_preserves_initial_normal_cleanup_failure_and_oom_evidence(self):
        exited = self.item(); exited['State']['Running'] = False
        usage = {'memory.events': 'oom 1\noom_kill 1\n'}
        failure = 'could not kill container: did not receive an exit event'
        with patch.object(isolation, 'inspect_owned', return_value=[exited]), patch.object(isolation, 'resource_evidence', return_value=usage), patch.object(isolation, 'command', side_effect=RuntimeError(failure)):
            with self.assertRaisesRegex(RuntimeError, 'exit event'): isolation.stop(self.path)
        first = json.loads(self.path.read_text())['cleanup_first_failure']
        with patch.object(isolation, 'inspect_owned', side_effect=[[exited], []]), patch.object(isolation, 'resource_evidence', return_value={'cgroupMetricsUnavailable': True}), patch.object(isolation, 'command'):
            result = isolation.stop(self.path, 'owner_exited')
        self.assertTrue(result['cleaned']); self.assertTrue(result['cleanup_verified'])
        self.assertEqual(result['cleanup_reason'], 'owner_exited')
        self.assertEqual(result['cleanup_requested_reason'], 'normal')
        self.assertEqual(result['cleanup_first_failure'], first)
        self.assertEqual(first['error'], failure)
        self.assertEqual(result['cleanup_initial_resources'], usage)
        self.assertTrue(result['oom_killed'])

    def test_kill_fallback_exit_is_not_reported_as_normal_pg_shutdown(self):
        exited = self.item(); exited['State'].update(Running=False, ExitCode=137)
        with patch.object(isolation, 'inspect_owned', side_effect=[[self.item()], [exited], []]), patch.object(isolation, 'resource_evidence', return_value={}), patch.object(isolation, 'command'):
            result = isolation.stop(self.path)
        self.assertTrue(result['cleanup_verified']); self.assertTrue(result['database_shutdown_unclean'])
        with patch.object(isolation.sys, 'argv', ['helper', 'stop', str(self.path)]), patch('builtins.print'):
            with self.assertRaisesRegex(RuntimeError, 'aborted_or_oom'): isolation.main()

    def test_prior_cleanup_failure_cannot_become_a_successful_normal_cli_result(self):
        value = {**self.state, 'cleaned': True, 'cleanup_reason': 'normal', 'cleanup_verified': True,
                 'oom_killed': False, 'resources_observed': {}, 'cleanup_first_failure': {'reason':'normal','error':'docker failed'}}
        with patch.object(isolation.sys, 'argv', ['helper', 'stop', str(self.path)]), patch.object(isolation, 'stop', return_value=value), patch('builtins.print'):
            with self.assertRaisesRegex(RuntimeError, 'aborted_or_oom'): isolation.main()

    def test_command_timeout_keeps_sensitive_arguments_out_of_reported_error(self):
        with self.assertRaisesRegex(RuntimeError, 'command timed out:') as failure:
            isolation.command([sys.executable, '-c', "import time;time.sleep(3)", 'sensitive-role-fixture'], timeout=0.1)
        self.assertNotIn('sensitive-role-fixture', str(failure.exception))
        self.assertIn('private_diagnostic=', str(failure.exception))

    def test_watchdog_cancels_on_owner_reuse_timeout_or_reserve_failure(self):
        for owner, now, capacity_error, reason in [('newpid', 100, None, 'owner_exited'), ('42', 201, None, 'lifetime_exceeded'), ('42', 100, RuntimeError('isolated_postgres_disk_reserve'), 'isolated_postgres_disk_reserve')]:
            with self.subTest(reason=reason), patch.object(isolation, 'owner_identity', return_value=owner), patch.object(isolation.time, 'time', return_value=now), patch.object(isolation, 'capacity', side_effect=capacity_error), patch.object(isolation, 'stop') as stop:
                isolation.watch(self.path)
                stop.assert_called_once_with(self.path, reason)

    def test_watchdog_is_a_distinct_bounded_systemd_unit_not_only_a_new_session(self):
        unit = 'icao-isolated-watch-' + self.state['run_id'] + '.service'
        status = {'ActiveState': 'active', 'ControlGroup': '/system.slice/'+unit, 'MainPID': '456'}
        original_read = Path.read_text
        def read(path, *args, **kwargs):
            if str(path) == '/proc/123/cgroup': return '0::/system.slice/icao-postgres-backup.service\n'
            return original_read(path, *args, **kwargs)
        with patch.object(isolation, 'command') as command, patch.object(isolation, 'unit_status', return_value=status), patch.object(Path, 'read_text', read):
            isolation.start_watchdog(self.path, dict(self.state))
        args = command.call_args.args[0]
        self.assertEqual(args[0], 'systemd-run')
        for option in ['--property=Type=exec', '--property=MemorySwapMax=0', '--property=RuntimeMaxSec=10900', '--property=Restart=on-failure', '--property=KillMode=control-group']:
            self.assertIn(option, args)
        self.assertEqual(json.loads(self.path.read_text())['watchdog_cgroup_verified'], status['ControlGroup'])
        bad = {**status, 'ControlGroup': '/system.slice/icao-postgres-backup.service/child'}
        with patch.object(isolation, 'command'), patch.object(isolation, 'unit_status', return_value=bad), patch.object(Path, 'read_text', read):
            with self.assertRaisesRegex(RuntimeError, 'cgroup_not_independent'):
                isolation.start_watchdog(self.path, dict(self.state))

    def test_watchdog_launch_failure_is_not_reported_as_supervised(self):
        with patch.object(isolation, 'command', side_effect=RuntimeError('systemd unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'systemd unavailable'):
                isolation.start_watchdog(self.path, dict(self.state))
        self.assertNotIn('watchdog_cgroup_verified', json.loads(self.path.read_text()))

    def test_owner_cleanup_stops_watchdog_but_the_watchdog_finishes_its_own_cleanup(self):
        value = {**self.state, 'watchdog_unit': 'icao-isolated-watch-' + self.state['run_id'] + '.service'}
        with patch.dict(isolation.os.environ, {'ICAO_ISOLATION_WATCH_RUN': value['run_id']}), patch.object(isolation, 'unit_status') as status:
            self.assertEqual(real_stop_watchdog(value), 'self_exit_after_cleanup'); status.assert_not_called()
        with patch.dict(isolation.os.environ, {'ICAO_ISOLATION_WATCH_RUN': ''}), patch.object(isolation, 'unit_status', side_effect=[{'LoadState':'loaded','ActiveState':'active'}, {'LoadState':'not-found','ActiveState':'inactive'}]), patch.object(isolation, 'command') as command:
            self.assertEqual(real_stop_watchdog(value), 'inactive_verified')
            command.assert_called_once_with(['systemctl', 'stop', value['watchdog_unit']], stdout=subprocess.DEVNULL)

    def test_source_image_and_icu_locale_drift_fail_before_creating_a_cluster(self):
        with patch.object(isolation, 'output', return_value='sha256:other'):
            with self.assertRaisesRegex(RuntimeError, 'production_image_changed'): isolation.source_contract()
        with patch.object(isolation, 'output', side_effect=[isolation.IMAGE, 'supabase_admin|true', json.dumps({'postgres': isolation.SOURCE_LOCALE})]):
            with self.assertRaisesRegex(RuntimeError, 'production_locale_changed'): isolation.source_contract()
        metadata = {'postgres': isolation.SOURCE_LOCALE, '_supabase': isolation.SOURCE_LOCALE}
        with patch.object(isolation, 'output', side_effect=[isolation.IMAGE, 'supabase_admin|true', json.dumps(metadata)]):
            self.assertEqual(isolation.source_contract(), metadata)

    def test_kernel_memory_swap_cpu_and_io_limits_are_verified_not_only_requested(self):
        usage = {'memory.max': str(isolation.PG_MEMORY), 'memory.swap.max': '0', 'cpu.max': '100000 100000',
                 'io.max': '252:0 ' + ' '.join(f'{key}={value}' for key,value in isolation.IO_LIMITS.items())}
        with patch.object(isolation, 'resource_evidence', return_value=usage):
            self.assertEqual(isolation.verify_resources(self.state), usage)
        for field, value in [('memory.swap.max', 'max'), ('memory.max', 'max'), ('cpu.max', 'max 100000'), ('io.max', '252:0 rbps=max'), ('cgroupMetricsUnavailable', True)]:
            with self.subTest(field=field), patch.object(isolation, 'resource_evidence', return_value={**usage, field: value}):
                with self.assertRaises(RuntimeError): isolation.verify_resources(self.state)

    def test_inspection_never_adopts_production_or_an_unlabelled_container(self):
        for field, value in [('Name', '/supabase-db'), ('Image', 'different-image')]:
            item = self.item(); item[field] = value
            with patch.object(isolation, 'output', side_effect=['pgid', json.dumps([item])]):
                with self.assertRaisesRegex(RuntimeError, 'identity'): isolation.inspect_owned(self.state)
        item = self.item(); item['Config']['Labels'] = {}
        with patch.object(isolation, 'output', side_effect=['pgid', json.dumps([item])]):
            with self.assertRaisesRegex(RuntimeError, 'identity'): isolation.inspect_owned(self.state)

    def test_role_replay_changes_exactly_the_one_bootstrap_create_and_refuses_ambiguity(self):
        original = b'CREATE ROLE supabase_admin;\nALTER ROLE supabase_admin SUPERUSER PASSWORD fixture;\nGRANT anon TO postgres WITH ADMIN TRUE GRANTED BY supabase_admin;\n'
        replay = isolation.roles_for_bootstrap(original)
        self.assertTrue(replay.endswith(original.split(b'\n', 1)[1]))
        self.assertIn(b'oid=10', replay)
        for invalid in (b'CREATE ROLE postgres;\n', original + b'CREATE ROLE supabase_admin;\n'):
            with self.assertRaisesRegex(RuntimeError, 'not_unique'): isolation.roles_for_bootstrap(invalid)

    def test_stop_cli_rejects_a_cleaned_state_without_verified_cleanup(self):
        value = {**self.state, 'cleaned': True, 'cleanup_reason': 'normal', 'cleanup_verified': False,
                 'oom_killed': False, 'resources_observed': {}}
        with patch.object(isolation.sys, 'argv', ['helper', 'stop', str(self.path)]), patch.object(isolation, 'stop', return_value=value), patch('builtins.print'):
            with self.assertRaisesRegex(RuntimeError, 'aborted_or_oom'): isolation.main()

    def test_private_failure_diagnostics_are_bounded_and_do_not_enter_exception_text(self):
        with self.assertRaisesRegex(RuntimeError, 'private_diagnostic=') as failure:
            isolation.command([sys.executable, '-c', "import sys;sys.stderr.write('sensitive-role-hash' * 10000);sys.exit(7)"])
        self.assertNotIn('sensitive-role-hash', str(failure.exception))
        logs = list(self.folder.glob('diagnostic-*.log'))
        self.assertEqual(len(logs), 1)
        self.assertEqual(logs[0].stat().st_size, isolation.DIAGNOSTIC_LIMIT)
        self.assertEqual(logs[0].stat().st_mode & 0o777, 0o600)

    def test_database_launch_preserves_source_bootstrap_and_replays_all_other_role_statements(self):
        roles = self.base/'roles.sql'; roles.write_text('CREATE ROLE supabase_admin;\nALTER ROLE supabase_admin SUPERUSER;\nCREATE ROLE postgres;\n'); roles.chmod(0o600)
        calls = []
        def command(args, **kwargs):
            calls.append(args)
            if 'psql' in args and 'stdin' in kwargs:
                self.assertEqual(kwargs['stdin'].read(), isolation.roles_for_bootstrap(roles.read_bytes()))
            if args[:3] == ['docker', 'image', 'inspect']: value = isolation.IMAGE
            elif '--entrypoint' in args and args[args.index('--entrypoint')+1] == 'id': value = '100'
            elif 'psql' in args and '-c' in args: value = json.dumps(isolation.SOURCE_LOCALE)
            else: value = ''
            return SimpleNamespace(stdout=value, returncode=0)
        # Actual private-file root checks are tested by the deployment integration;
        # macOS unit fixtures are owned by the unprivileged test process.
        original_stat = Path.stat
        def stat(path, *args, **kwargs):
            value = original_stat(path, *args, **kwargs)
            if path == roles: return SimpleNamespace(st_uid=0, st_mode=value.st_mode)
            return value
        item = self.item(); item['Name'] = '/icao-isolated-pg-' + 'b'*32
        with patch.object(Path, 'stat', stat), patch.object(isolation.os, 'geteuid', return_value=0), patch.object(isolation.os, 'chown'), patch.object(isolation, 'capacity'), patch.object(isolation, 'host_contract'), patch.object(isolation, 'source_contract', return_value={}), patch.object(isolation, 'verify_resources', return_value={}), patch.object(isolation, 'owner_identity', return_value='42'), patch.object(isolation.secrets, 'token_hex', return_value='b'*32), patch.object(isolation, 'inspect_owned', return_value=[item]), patch.object(isolation, 'command', side_effect=command), patch.object(isolation, 'start_watchdog'), patch.object(isolation.subprocess, 'run', return_value=SimpleNamespace(returncode=0)):
            state = isolation.start_locked(roles, 'icao_restore_fixture', 123, 12345)
        launch = next(c for c in calls if c[:3] == ['docker', 'run', '-d'])
        self.assertEqual(launch[launch.index('--network')+1], 'none')
        self.assertEqual(launch[launch.index('--memory')+1], str(isolation.PG_MEMORY))
        self.assertEqual(launch[launch.index('--memory-swap')+1], str(isolation.PG_MEMORY))
        self.assertEqual(launch[launch.index('--cpus')+1], '1')
        self.assertNotIn('--publish', launch); self.assertNotIn('--privileged', launch)
        self.assertIn('max-file=2', launch); self.assertIn('max-size=2m', launch)
        script = launch[launch.index('-ec')+1]
        for setting in ['initdb', 'shared_preload_libraries=pg_cron,pg_net', 'pg_net.database_name=postgres', 'pg_net.batch_size=0', 'cron.launch_active_jobs=off', 'temp_file_limit=1048576', 'log_min_error_statement=panic']:
            self.assertIn(setting, script)
        self.assertEqual((state.parent/'hosts').read_text(), '127.0.0.1 localhost db\n')
        self.assertTrue(json.loads(state.read_text())['roles_restored'])
        metadata = json.loads(state.read_text())
        self.assertEqual(metadata['lifetime_seconds'], 10800)
        self.assertEqual(metadata['deadline'] - metadata['started_at'], 10800)
        self.assertEqual(metadata['default_statement_timeout_ms'], 1200000)
        self.assertIn('statement_timeout=1200000', script)


if __name__ == '__main__': unittest.main()

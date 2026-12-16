import builtins
import copy
from contextlib import ExitStack
import importlib.util
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('backup', Path(__file__).with_name('backup-production.py'))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class ArchiveRetryTests(unittest.TestCase):
    def run_tar(self, codes):
        self.commands = []

        def invoke(args, **kwargs):
            self.commands.append(args[1])
            return SimpleNamespace(returncode=next(codes))

        with patch.object(backup.subprocess, 'run', side_effect=invoke), patch.object(backup.time, 'sleep'), \
                patch.object(backup, 'checksum') as self.checksum:
            backup.create_archive(Path('storage.tar'), ['-cf', 'storage.tar', '.'], ['--compare', '-f', 'storage.tar'])

    def test_changes_require_fresh_archive_and_successful_comparison(self):
        self.run_tar(iter([1, 0, 1, 0, 0, 0]))
        self.assertEqual(self.commands, ['-cf', '-cf', '--compare', '-cf', '--compare', '-tf'])
        self.checksum.assert_called_once_with(Path('storage.tar'))

    def test_persistent_change_and_fatal_errors_never_pass(self):
        for codes in ([1, 1, 1, 1], [2], [0, 2], [0, 0, 1]):
            with self.assertRaises(RuntimeError):
                self.run_tar(iter(codes))
            self.assertEqual(len(self.commands), len(codes))
            self.checksum.assert_not_called()


class BackupLifecycleTests(unittest.TestCase):
    def test_twenty_days_crosses_month_boundary(self):
        import datetime as dt
        start = dt.datetime(2026, 12, 21, tzinfo=dt.timezone.utc).timestamp()
        self.assertEqual(dt.datetime.fromtimestamp(backup.due_at({'completed_epoch': start}), dt.timezone.utc),
                         dt.datetime(2027, 1, 10, tzinfo=dt.timezone.utc))

    def test_success_keeps_only_new_generation(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup, 'ROOT', Path(folder)):
            root = Path(folder)
            old = root / 'snapshot-old'; old.mkdir(); (old / 'data').write_text('old')
            (root / 'latest').symlink_to(old.name)
            stage = root / '.partial-snapshot-new'; stage.mkdir(); (stage / 'data').write_text('new')
            backup.publish(stage)
            self.assertEqual((root / 'latest' / 'data').read_text(), 'new')
            self.assertFalse(old.exists())

    def test_publish_failure_retains_previous_backup(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup, 'ROOT', Path(folder)):
            root = Path(folder)
            old = root / 'snapshot-old'; old.mkdir(); (old / 'data').write_text('old')
            (root / 'latest').symlink_to(old.name)
            stage = root / '.partial-snapshot-new'; stage.mkdir()
            with patch.object(Path, 'replace', side_effect=OSError('simulated atomic switch failure')):
                with self.assertRaises(OSError): backup.publish(stage)
            self.assertEqual((root / 'latest' / 'data').read_text(), 'old')

    def test_unmanaged_previous_target_is_not_deleted(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup, 'ROOT', Path(folder)):
            root = Path(folder)
            old = root / 'business-data'; old.mkdir()
            (root / 'latest').symlink_to(old.name)
            stage = root / '.partial-snapshot-new'; stage.mkdir()
            with self.assertRaises(RuntimeError): backup.publish(stage)
            self.assertTrue(old.exists())
            self.assertTrue(stage.exists())

    def test_compatibility_reuses_bytes_and_removes_only_old_dump(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder); database = root / 'database'; database.mkdir()
            legacy = root / 'legacy'; legacy.mkdir()
            (database / 'icao-new.dump').write_text('new')
            (legacy / 'icao-old.dump').write_text('old')
            (legacy / 'unrelated').write_text('keep')
            backup.publish_compatibility(database, legacy)
            self.assertEqual((database / 'icao-new.dump').stat().st_ino, (legacy / 'icao-new.dump').stat().st_ino)
            self.assertFalse((legacy / 'icao-old.dump').exists())
            self.assertEqual((legacy / 'unrelated').read_text(), 'keep')

    def test_unverified_existing_backup_blocks_replacement(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(backup, 'ROOT', Path(folder)):
            root = Path(folder)
            old = root / 'snapshot-old'; old.mkdir()
            backup.atomic_json(old / 'manifest.json', {'format': 1, 'restore_verified': False})
            (root / 'latest').symlink_to(old.name)
            with self.assertRaises(RuntimeError): backup.latest_manifest()


class BackupCapacityTests(unittest.TestCase):
    def run_backup(self, free_gib, maintenance=None, restart_before_publish=False, commands=None, restore_failure=None):
        root = Path(self.folder.name).resolve()
        old = root / 'snapshot-20261201T000000Z-1'; old.mkdir()
        (old / 'data').write_text('only verified backup')
        backup.atomic_json(old / 'manifest.json', {
            'format': 1, 'restore_verified': True, 'completed_epoch': 1, 'images': [],
        })
        (root / 'latest').symlink_to(old.name)
        production = [{'Name': '/supabase-db', 'Image': 'sha256:' + 'a' * 64,
                       'State': {'Running': True}, 'Mounts': [], 'Config': {'Labels': {}}}]
        if maintenance:
            production.append({'Name': '/icao-api', 'Image': maintenance['containers'][0]['image'],
                               'State': {'Running': False, 'Status': 'exited', 'ExitCode': 143, 'OOMKilled': False},
                               'Mounts': [], 'Config': {'Labels': {}}})
        final_production = copy.deepcopy(production)
        if restart_before_publish:
            final_production[-1]['State']['Running'] = True
        events = []
        database_exists = False
        original_open = builtins.open

        def open_file(path, *args, **kwargs):
            handle = original_open(root / 'backup.lock' if path == '/run/lock/icao-postgres-backup.lock' else path, *args, **kwargs)
            if path == '/run/lock/icao-postgres-backup.lock': stack.callback(handle.close)
            return handle

        def output(args):
            if args[0] == 'du': return str(6 * 1024**3) + ' storage'
            if 'psql' in args: return str(10 * 1024**3)
            if 'printenv' in args: return 'test-only-placeholder'
            return ''

        def run(args, **kwargs):
            nonlocal database_exists
            if commands is not None:
                commands.append(list(args))
            if 'pg_dump' in args or 'pg_dumpall' in args:
                kwargs['stdout'].write(b'fake archive')
            if any(str(arg).endswith('restore-isolated.sh') for arg in args):
                self.assertFalse(any(root.glob('.partial-*/storage.tar')))
                self.assertNotIn('POSTGRES_PASSWORD', kwargs['env'])
                self.assertEqual(kwargs['env']['ICAO_RESTORE_DATABASE_BYTES'], str(10 * 1024**3))
                scope = kwargs['env']['RESTORE_SCOPE']
                evidence = Path(kwargs['env']['ICAO_RESTORE_EVIDENCE_FILE'])
                self.assertEqual(evidence.name, scope + '-restore-isolation.json')
                self.assertTrue(evidence.parent.name.startswith('.partial-'))
                self.assertEqual(evidence.parent.parent, root)
                backup.atomic_json(evidence, {'cleaned': True, 'scope': scope})
                if scope == restore_failure:
                    raise RuntimeError('isolated restore failed: ' + scope)
                events.append('restore-' + scope + '-completed-and-dropped')
            if 'createdb' in args:
                database_exists = True
                events.append('create-internal')
            if 'dropdb' in args:
                database_exists = False
                events.append('drop-internal')
            if args[0] == 'tar' and '-cf' in args:
                self.assertFalse(database_exists)
                self.assertIn('restore-internal-completed-and-dropped', events)
                archive = Path(args[args.index('-cf') + 1])
                archive.write_bytes(b'fake tar')
                events.append(archive.name)
            return SimpleNamespace(returncode=0)

        with ExitStack() as stack:
            stack.enter_context(patch.object(backup, 'ROOT', root))
            stack.enter_context(patch.object(backup.os, 'geteuid', return_value=0))
            stack.enter_context(patch.object(backup.os, 'umask'))
            stack.enter_context(patch.object(backup.fcntl, 'flock'))
            stack.enter_context(patch.object(builtins, 'open', side_effect=open_file))
            stack.enter_context(patch.object(backup, 'containers', side_effect=[production, final_production]))
            stack.enter_context(patch.object(backup, 'load_maintenance_plan', return_value=maintenance))
            stack.enter_context(patch.object(backup, 'output', side_effect=output))
            stack.enter_context(patch.object(backup, 'run', side_effect=run))
            stack.enter_context(patch.object(backup, 'schedule'))
            stack.enter_context(patch.object(backup, 'publish_compatibility'))
            space = stack.enter_context(patch.object(backup.shutil, 'disk_usage', side_effect=[SimpleNamespace(free=gib * 1024**3) for gib in free_gib]))
            try:
                backup.backup()
            except RuntimeError:
                self.assertTrue(old.exists())
                self.assertEqual((root / 'latest').resolve(), old)
                self.assertEqual((root / 'latest' / 'data').read_text(), 'only verified backup')
                self.assertEqual(list(root.glob('.partial-*')), [])
                raise
        return events, space.call_count

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def test_restore_is_dropped_before_archiving_and_every_phase_rechecks_free_space(self):
        events, checks = self.run_backup([18, 16, 14, 6])
        self.assertEqual(events, ['restore-main-completed-and-dropped', 'restore-internal-completed-and-dropped',
                                  'configuration-and-files.tar', 'storage.tar'])
        self.assertEqual(checks, 4)

    def test_both_complete_database_dumps_use_fast_gzip_and_keep_archive_validation(self):
        commands = []
        self.run_backup([18, 16, 14, 6], commands=commands)
        self.assertEqual([args for args in commands if 'pg_dump' in args], [
            ['docker', 'exec', 'supabase-db', 'pg_dump', '-U', 'supabase_admin', '-d', database, '-Fc', '-Z1']
            for database in ['postgres', '_supabase']
        ])
        self.assertEqual(sum('pg_restore' in args and '--list' in args for args in commands), 2)
        self.assertIn(['docker', 'exec', 'supabase-db', 'pg_dumpall', '-U', 'supabase_admin', '--roles-only'], commands)
        self.assertTrue(any(str(arg).endswith('verify-storage-archive.py') for args in commands for arg in args))
        latest = Path(self.folder.name) / 'latest'
        manifest = backup.json.loads((latest / 'manifest.json').read_text())
        self.assertTrue(manifest['restore_verified'])
        for scope in ['main', 'internal']:
            relative = scope + '-restore-isolation.json'
            evidence = latest / relative
            self.assertEqual(manifest['files'][relative]['sha256'], backup.digest(evidence))
            self.assertEqual(manifest['files'][relative]['bytes'], evidence.stat().st_size)
        for path in (latest / 'database').glob('*.dump'):
            self.assertEqual(Path(str(path) + '.sha256').read_text(), f'{backup.digest(path)}  {path.name}\n')

    def test_main_restore_failure_preserves_the_previous_complete_recovery_set(self):
        commands = []
        with self.assertRaisesRegex(RuntimeError, 'isolated restore failed: main'):
            self.run_backup([18, 16], commands=commands, restore_failure='main')
        self.assertFalse(any(args[0] == 'tar' for args in commands))

    def test_internal_restore_failure_also_prevents_publication_and_preserves_old_data(self):
        commands = []
        with self.assertRaisesRegex(RuntimeError, 'isolated restore failed: internal'):
            self.run_backup([18, 16], commands=commands, restore_failure='internal')
        self.assertEqual(sum(any(str(arg).endswith('restore-isolated.sh') for arg in args) for args in commands), 2)
        self.assertFalse(any('createdb' in args or 'dropdb' in args for args in commands))
        self.assertFalse(any(args[0] == 'tar' for args in commands))

    def test_completed_dumps_cannot_bypass_restore_capacity_or_replace_previous_backup(self):
        commands = []
        # A larger compressed archive can fit the initial budget but leave too
        # little space for an isolated restore plus the five-GiB reserve.
        with self.assertRaisesRegex(RuntimeError, 'space for restore'):
            self.run_backup([18, 14], commands=commands)
        self.assertEqual(sum('pg_dump' in args for args in commands), 2)
        self.assertFalse(any(str(arg).endswith('restore-isolated.sh') for args in commands for arg in args))
        self.assertFalse(any('createdb' in args for args in commands))
        self.assertFalse(any(args[0] == 'tar' for args in commands))

    def test_insufficient_dump_capacity_retains_previous_backup(self):
        with self.assertRaisesRegex(RuntimeError, 'space for dump'):
            self.run_backup([14])

    def test_insufficient_restore_capacity_removes_candidate_not_previous_backup(self):
        with self.assertRaisesRegex(RuntimeError, 'space for restore'):
            self.run_backup([18, 14])

    def test_insufficient_archive_capacity_retains_previous_backup(self):
        with self.assertRaisesRegex(RuntimeError, 'space for archive'):
            self.run_backup([18, 16, 12])

    def test_missing_headroom_before_publication_retains_previous_backup(self):
        with self.assertRaisesRegex(RuntimeError, 'space for publish'):
            self.run_backup([18, 16, 14, 4])

    def test_planned_api_drain_runs_all_verifications_before_publishing(self):
        events, checks = self.run_backup([18, 16, 14, 6], maintenance=maintenance_fixture())
        self.assertEqual(checks, 4)
        self.assertIn('restore-main-completed-and-dropped', events)
        manifest = backup.json.loads((Path(self.folder.name) / 'latest' / 'manifest.json').read_text())
        self.assertEqual(manifest['maintenance_plan']['containers'][0]['name'], '/icao-api')

    def test_api_restarting_during_backup_retains_previous_verified_generation(self):
        with self.assertRaisesRegex(RuntimeError, 'drain state changed'):
            self.run_backup([18, 16, 14, 6], maintenance=maintenance_fixture(), restart_before_publish=True)


def maintenance_fixture():
    return {'format': 1, 'source_sha': 'a' * 40, 'drain_completed_epoch': 1000,
            'containers': [{'name': '/icao-api', 'image': 'sha256:' + 'b' * 64,
                            'exit_code': 143, 'oom_killed': False}]}


class MaintenanceDrainTests(unittest.TestCase):
    def setUp(self):
        self.plan = maintenance_fixture()
        self.production = [
            {'Name': '/supabase-db', 'Image': 'sha256:' + 'a' * 64, 'State': {'Running': True}},
            {'Name': '/icao-api', 'Image': 'sha256:' + 'b' * 64,
             'State': {'Running': False, 'Status': 'exited', 'ExitCode': 143, 'OOMKilled': False}},
        ]

    def test_ordinary_backup_still_rejects_stopped_api(self):
        with self.assertRaisesRegex(RuntimeError, 'not all running'):
            backup.validate_production_containers(self.production)

    def test_fresh_exact_plan_allows_only_the_gracefully_drained_api(self):
        plan = backup.validate_maintenance_plan(self.plan, now=1001)
        backup.validate_production_containers(self.production, plan)

    def test_unplanned_stopped_service_is_not_exempted(self):
        self.production.append({'Name': '/icao-ops-api', 'State': {'Running': False}})
        with self.assertRaisesRegex(RuntimeError, 'not all running'):
            backup.validate_production_containers(self.production, self.plan)

    def test_changed_drain_state_or_image_is_rejected(self):
        for state in [{'Running': True}, {'Status': 'created'}, {'ExitCode': 137}, {'OOMKilled': True}]:
            with self.subTest(state=state):
                containers = copy.deepcopy(self.production)
                containers[1]['State'].update(state)
                with self.assertRaisesRegex(RuntimeError, 'drain state changed'):
                    backup.validate_production_containers(containers, self.plan)
        self.production[1]['Image'] = 'sha256:' + 'c' * 64
        with self.assertRaisesRegex(RuntimeError, 'drain state changed'):
            backup.validate_production_containers(self.production, self.plan)

    def test_missing_planned_container_is_not_treated_as_drained(self):
        with self.assertRaisesRegex(RuntimeError, 'API container is missing'):
            backup.validate_production_containers(self.production[:1], self.plan)

    def test_plan_cannot_exempt_database_or_use_forced_kill_evidence(self):
        for mutation in [{'name': '/supabase-db'}, {'exit_code': 137}, {'oom_killed': True}, {'image': 'latest'}]:
            with self.subTest(mutation=mutation):
                plan = copy.deepcopy(self.plan); plan['containers'][0].update(mutation)
                with self.assertRaises(RuntimeError): backup.validate_maintenance_plan(plan, now=1001)

    def test_stale_future_or_duplicate_plan_is_rejected(self):
        for now in [999, 1901]:
            with self.assertRaisesRegex(RuntimeError, 'not fresh'):
                backup.validate_maintenance_plan(self.plan, now=now)
        self.plan['containers'].append(copy.deepcopy(self.plan['containers'][0]))
        with self.assertRaisesRegex(RuntimeError, 'container list'):
            backup.validate_maintenance_plan(self.plan, now=1001)

    def test_external_plan_path_is_rejected_before_reading_it(self):
        with patch.dict(backup.os.environ, {'ICAO_BACKUP_MAINTENANCE_PLAN': '/tmp/untrusted.json'}):
            with self.assertRaisesRegex(RuntimeError, 'protected path'):
                backup.load_maintenance_plan()


if __name__ == '__main__': unittest.main()

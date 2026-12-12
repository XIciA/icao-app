import builtins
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
    def run_backup(self, free_gib):
        root = Path(self.folder.name).resolve()
        old = root / 'snapshot-20261201T000000Z-1'; old.mkdir()
        (old / 'data').write_text('only verified backup')
        backup.atomic_json(old / 'manifest.json', {
            'format': 1, 'restore_verified': True, 'completed_epoch': 1, 'images': [],
        })
        (root / 'latest').symlink_to(old.name)
        production = [{'Name': '/supabase-db', 'Image': 'sha256:' + 'a' * 64,
                       'State': {'Running': True}, 'Mounts': [], 'Config': {'Labels': {}}}]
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
            if 'pg_dump' in args or 'pg_dumpall' in args:
                kwargs['stdout'].write(b'fake archive')
            if any(str(arg).endswith('restore-isolated.sh') for arg in args):
                self.assertFalse(any(root.glob('.partial-*/storage.tar')))
                events.append('restore-postgres-completed-and-dropped')
            if 'createdb' in args:
                database_exists = True
                events.append('create-internal')
            if 'dropdb' in args:
                database_exists = False
                events.append('drop-internal')
            if args[0] == 'tar' and '-cf' in args:
                self.assertFalse(database_exists)
                self.assertIn('drop-internal', events)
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
            stack.enter_context(patch.object(backup, 'containers', return_value=production))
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
        self.assertEqual(events, ['restore-postgres-completed-and-dropped', 'create-internal',
                                  'drop-internal', 'configuration-and-files.tar', 'storage.tar'])
        self.assertEqual(checks, 4)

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


if __name__ == '__main__': unittest.main()

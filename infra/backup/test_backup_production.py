import importlib.util
from pathlib import Path
import tempfile
import unittest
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


if __name__ == '__main__': unittest.main()

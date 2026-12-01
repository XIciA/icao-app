import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('verified_backup', Path(__file__).with_name('verified-backup.py'))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class VerifiedBackupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'backup'
        self.snapshot = self.root / 'snapshot-20261201T093811Z-123'
        (self.snapshot / 'database').mkdir(parents=True)
        (self.root / 'latest').symlink_to(self.snapshot.name)
        self.compatibility = Path(self.temp.name) / 'compatibility'
        self.compatibility.mkdir()
        self.name = 'icao-20261201T093811Z-123.dump'
        self.dump = self.snapshot / 'database' / self.name
        self.dump.write_bytes(b'verified-dump')
        self.dump.chmod(0o600)
        os.link(self.dump, self.compatibility / self.name)
        self.manifest = {'restore_verified': True, 'completed_epoch': 1000,
                         'database_dump': self.name, 'files': {'database/' + self.name: {
                             'bytes': self.dump.stat().st_size,
                             'sha256': hashlib.sha256(self.dump.read_bytes()).hexdigest()}}}
        self.save()

    def save(self):
        path = self.snapshot / 'manifest.json'
        path.write_text(json.dumps(self.manifest))
        path.chmod(0o600)

    def check(self):
        return backup.verified_backup(self.root, self.compatibility, now=2000, owner=os.getuid())

    def test_reuses_one_hardlinked_dump_without_writes(self):
        before = self.dump.stat().st_mtime_ns
        self.assertEqual(self.check(), self.compatibility / self.name)
        self.assertEqual(self.dump.stat().st_mtime_ns, before)
        self.assertEqual(len(list(self.root.glob('snapshot-*'))), 1)

    def test_rejects_expired_unverified_and_future_evidence(self):
        for key, value in [('completed_epoch', -2000000), ('completed_epoch', 3000), ('restore_verified', False)]:
            original = self.manifest[key]
            self.manifest[key] = value
            self.save()
            with self.assertRaises(ValueError): self.check()
            self.manifest[key] = original

    def test_rejects_changed_dump_and_replacement_copy(self):
        self.dump.write_bytes(b'broken')
        with self.assertRaises(ValueError): self.check()
        self.dump.write_bytes(b'verified-dump')
        path = self.compatibility / self.name
        path.unlink()
        path.write_bytes(self.dump.read_bytes())
        path.chmod(0o600)
        with self.assertRaises(ValueError): self.check()

    def test_rejects_world_readable_files_and_path_escape(self):
        self.dump.chmod(0o644)
        with self.assertRaises(ValueError): self.check()
        self.dump.chmod(0o600)
        (self.root / 'latest').unlink()
        (self.root / 'latest').symlink_to(self.root.parent)
        with self.assertRaises(ValueError): self.check()


if __name__ == '__main__': unittest.main()

"""Execute the actual shell restore flow with a fake isolated-cluster boundary."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class ParallelRestoreContractTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory(); self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.bin = self.root / 'bin'; self.bin.mkdir()
        self.dump = self.root / 'backup.dump'; self.dump.write_bytes(b'isolated archive fixture')
        digest = hashlib.sha256(self.dump.read_bytes()).hexdigest()
        Path(str(self.dump) + '.sha256').write_text(f'{digest}  {self.dump.name}\n')
        self.log = self.root / 'commands.jsonl'
        fake = self.bin / 'fake'
        fake.write_text(f'#!{sys.executable}\n' + r'''
import hashlib, json, os, pathlib, sys
name = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
with open(os.environ['RESTORE_TEST_LOG'], 'a') as log:
    log.write(json.dumps([name, args]) + '\n')
if name == 'python3':
    assert args[0].endswith('isolated-postgres.py')
    mode = args[1]
    failure = os.environ.get('RESTORE_TEST_FAILURE')
    if mode == 'start':
        assert '--owner-pid' in args and '--data-bytes' in args and '--roles' in args
        if failure == 'start': raise SystemExit(11)
        print('/private/run/state.json')
    elif mode == 'restore':
        assert args[2] == '/private/run/state.json'
        assert pathlib.Path(args[3]).is_file()
        if failure == 'restore': raise SystemExit(12)
    elif mode == 'pg':
        assert args[2] == '/private/run/state.json' and args[3] == 'psql'
        print(0 if failure == 'validation' and 'auth.users' in args[-1] else 9)
    elif mode == 'stop':
        print(json.dumps({'cleaned': True, 'oomKilled': failure == 'cleanup'}))
        if failure == 'cleanup': raise SystemExit(13)
    else: raise AssertionError(mode)
elif name == 'sha256sum':
    assert args[0] == '-c'
    for line in pathlib.Path(args[1]).read_text().splitlines():
        expected, filename = line.split('  ', 1)
        assert hashlib.sha256(pathlib.Path(filename).read_bytes()).hexdigest() == expected
elif name != 'flock': raise AssertionError(name)
''')
        fake.chmod(0o700)
        for command in ['python3', 'flock', 'sha256sum']:
            (self.bin / command).symlink_to(fake)
        self.env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ.get('PATH', ''),
                    'RESTORE_TEST_LOG': str(self.log), 'EXPECT_USER_DATA': '1',
                    'ICAO_RESTORE_DATABASE_BYTES': '123456', 'RESTORE_LOCK_FILE': str(self.root / 'lock'),
                    'RESTORE_TEST_FAILURE': ''}

    def calls(self):
        return [args for name, args in map(json.loads, self.log.read_text().splitlines()) if name == 'python3']

    def restore(self, failure='', scope='main'):
        return subprocess.run(['/bin/sh', str(ROOT / 'infra/backup/restore-isolated.sh'), str(self.dump)],
                              env={**self.env, 'RESTORE_TEST_FAILURE': failure, 'RESTORE_SCOPE': scope}, text=True, capture_output=True)

    def test_complete_restore_keeps_original_business_assertions_and_cleans_before_success(self):
        result = self.restore()
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = self.calls()
        self.assertEqual(calls[0][1], 'start'); self.assertEqual(calls[1][1], 'restore')
        self.assertEqual(calls[0][calls[0].index('--database-owner')+1], 'postgres')
        self.assertEqual(calls[-1][1], 'stop')
        for table in ['user_card_states', 'learning_records', 'user_documents', 'sync_changes', 'auth.users', 'drizzle.__drizzle_migrations']:
            self.assertTrue(any(c[1] == 'pg' and table in c[-1] for c in calls), table)
        self.assertIn('isolated_user_data_ok', result.stdout)
        self.assertIn('isolated_restore_ok scope=main independent_postmaster=1', result.stdout)

    def test_internal_restore_uses_same_full_restore_and_cleanup_without_main_table_assumptions(self):
        result = self.restore(scope='internal')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([c[1] for c in self.calls()], ['start', 'restore', 'stop'])
        start = self.calls()[0]
        self.assertEqual(start[start.index('--database-owner')+1], 'supabase_admin')
        self.assertIn('isolated_restore_ok scope=internal', result.stdout)

    def test_restore_or_assertion_or_cleanup_failure_never_claims_success(self):
        for failure in ['restore', 'validation', 'cleanup']:
            with self.subTest(failure=failure):
                self.log.unlink(missing_ok=True)
                result = self.restore(failure)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(self.calls()[-1][1], 'stop')
                self.assertNotIn('isolated_restore_ok', result.stdout)
                self.assertTrue(Path(str(self.dump)+'.isolation.json').is_file())

    def test_failed_start_cannot_invent_a_cleanup_target(self):
        result = self.restore('start')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual([c[1] for c in self.calls()], ['start'])
        self.assertNotIn('isolated_restore_ok', result.stdout)

    def test_rehearsal_uses_same_full_restore_failure_boundary(self):
        source = (ROOT / 'scripts/rehearse-production-migrations.sh').read_text()
        start = source.index('stage=restore_backup\n')
        end = source.index('stage=restored_database_contract\n', start)
        script = 'set -eu\nbackup=$RESTORE_TEST_DUMP\nisolation_state=/private/run/state.json\nisolation_helper=/fixture/isolated-postgres.py\n' + source[start:end]
        for failure in ['', 'restore']:
            result = subprocess.run(['/bin/sh', '-c', script], env={**self.env, 'RESTORE_TEST_DUMP': str(self.dump), 'RESTORE_TEST_FAILURE': failure}, text=True, capture_output=True)
            self.assertEqual(result.returncode == 0, not failure, result.stderr)


if __name__ == '__main__': unittest.main()

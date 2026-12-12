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
        self.state_dir = self.root / 'private-run'; self.state_dir.mkdir(mode=0o700)
        self.evidence = self.state_dir / 'restore-evidence.json'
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
        print(os.environ['RESTORE_TEST_STATE'])
    elif mode == 'restore':
        assert args[2] == os.environ['RESTORE_TEST_STATE']
        assert pathlib.Path(args[3]).is_file()
        if failure == 'restore': raise SystemExit(12)
    elif mode == 'pg':
        assert args[2] == os.environ['RESTORE_TEST_STATE'] and args[3] == 'psql'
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
                    'RESTORE_TEST_STATE': str(self.state_dir / 'state.json'),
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
        self.assertTrue(self.evidence.is_file())
        self.assertEqual(self.evidence.stat().st_mode & 0o777, 0o600)
        self.assertFalse(Path(str(self.dump) + '.isolation.json').exists())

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
                self.assertTrue(self.evidence.is_file())

    def test_published_backup_bytes_and_inventory_are_unchanged_by_default(self):
        published = self.root / 'published'; published.mkdir()
        for source in [self.dump, Path(str(self.dump) + '.sha256')]:
            source.rename(published / source.name)
        self.dump = published / self.dump.name
        (published / 'manifest.json').write_text('{"restore_verified":true}')
        before = {p.name: p.read_bytes() for p in published.iterdir()}
        self.assertEqual(self.restore().returncode, 0)
        self.assertEqual({p.name: p.read_bytes() for p in published.iterdir()}, before)
        self.assertTrue(self.evidence.is_file())

    def test_explicit_evidence_copy_is_private_and_cleanup_precedes_copy_failure(self):
        destination = self.root / 'candidate-evidence.json'
        self.env['ICAO_RESTORE_EVIDENCE_FILE'] = str(destination)
        self.assertEqual(self.restore().returncode, 0)
        self.assertEqual(destination.read_bytes(), self.evidence.read_bytes())
        self.assertEqual(destination.stat().st_mode & 0o777, 0o600)
        self.env['ICAO_RESTORE_EVIDENCE_FILE'] = str(self.root / 'missing-parent' / 'evidence.json')
        result = self.restore()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.calls()[-1][1], 'stop')
        self.assertNotIn('isolated_restore_ok', result.stdout)

    def test_failed_start_cannot_invent_a_cleanup_target(self):
        result = self.restore('start')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual([c[1] for c in self.calls()], ['start'])
        self.assertNotIn('isolated_restore_ok', result.stdout)

    def test_rehearsal_uses_same_full_restore_failure_boundary(self):
        source = (ROOT / 'scripts/rehearse-production-migrations.sh').read_text()
        start = source.index('stage=restore_backup\n')
        end = source.index('stage=restored_database_contract\n', start)
        script = 'set -eu\nbackup=$RESTORE_TEST_DUMP\nisolation_state=$RESTORE_TEST_STATE\nisolation_helper=/fixture/isolated-postgres.py\n' + source[start:end]
        for failure in ['', 'restore']:
            result = subprocess.run(['/bin/sh', '-c', script], env={**self.env, 'RESTORE_TEST_DUMP': str(self.dump), 'RESTORE_TEST_FAILURE': failure}, text=True, capture_output=True)
            self.assertEqual(result.returncode == 0, not failure, result.stderr)

    def test_only_two_fingerprint_connections_receive_the_bounded_batch_budget(self):
        source = (ROOT / 'scripts/rehearse-production-migrations.sh').read_text()
        functions = source[source.index('query_scalar() {'):source.index('stage=pre_plan\n')]
        self.assertEqual(source.count('run_sql_file "$fingerprint_'), 2)
        script = 'set -eu\ndatabase_name=icao_rehearsal_fixture\napply_0042=false\napply_0045=false\napply_0050=false\n'
        script += 'isolated_pg() { python3 /fixture/isolated-postgres.py pg "$RESTORE_TEST_STATE" "$@"; }\n'
        script += functions + '\nrun_sql_file "$RESTORE_TEST_DUMP"\nrun_sql_file "$RESTORE_TEST_DUMP"\nquery_scalar "SELECT 1"\n'
        result = subprocess.run(['/bin/sh', '-c', script], env={**self.env, 'RESTORE_TEST_DUMP': str(self.dump)}, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = self.calls()
        self.assertEqual(len(calls), 3)
        for call in calls[:2]:
            self.assertEqual(call[call.index('-c')+1], 'SET statement_timeout = 2700000')
            self.assertEqual(call[-2:], ['-f', '-'])
        self.assertEqual(calls[2][calls[2].index('-c')+1], 'SELECT 1')
        self.assertNotIn('statement_timeout', ' '.join(calls[2]))


if __name__ == '__main__': unittest.main()

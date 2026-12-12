"""Execute the real restore wrappers against process stubs, without a database."""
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
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.bin = self.root / 'bin'; self.bin.mkdir()
        self.dump = self.root / 'backup.dump'; self.dump.write_bytes(b'isolated archive fixture')
        digest = hashlib.sha256(self.dump.read_bytes()).hexdigest()
        Path(str(self.dump) + '.sha256').write_text(f'{digest}  {self.dump.name}\n')
        self.log = self.root / 'commands.jsonl'
        fake = self.bin / 'fake'
        fake.write_text(f'#!{sys.executable}\n' + r'''
import hashlib, json, os, pathlib, subprocess, sys
name = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
with open(os.environ['RESTORE_TEST_LOG'], 'a') as log:
    log.write(json.dumps([name, args]) + '\n')
if name == 'docker':
    assert args[0] == 'run' and '--rm' in args
    assert any(arg.endswith(':/backup.dump:ro') for arg in args)
    child_env = os.environ.copy()
    for index, arg in enumerate(args):
        if arg == '-e':
            key, separator, value = args[index + 1].partition('=')
            if separator: child_env[key] = value
    index = args.index('sh')
    raise SystemExit(subprocess.run(args[index:], env=child_env).returncode)
if name == 'pg_restore':
    raise SystemExit(12 if os.environ.get('RESTORE_TEST_FAILURE') == 'restore' else 0)
if name == 'psql':
    empty_auth = os.environ.get('RESTORE_TEST_FAILURE') == 'validation' and 'auth.users' in args[-1]
    print(0 if empty_auth else 9)
if name == 'dropdb' and os.environ.get('RESTORE_TEST_FAILURE') == 'cleanup':
    raise SystemExit(13)
if name == 'sha256sum':
    assert args[0] == '-c'
    for line in pathlib.Path(args[1]).read_text().splitlines():
        expected, filename = line.split('  ', 1)
        assert hashlib.sha256(pathlib.Path(filename).read_bytes()).hexdigest() == expected
''')
        fake.chmod(0o700)
        for command in ['docker', 'pg_restore', 'createdb', 'dropdb', 'psql', 'flock', 'sha256sum']:
            (self.bin / command).symlink_to(fake)
        self.env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ.get('PATH', ''),
                    'RESTORE_TEST_LOG': str(self.log), 'POSTGRES_PASSWORD': 'test-placeholder',
                    'EXPECT_USER_DATA': '1', 'RESTORE_LOCK_FILE': str(self.root / 'lock'),
                    'RESTORE_TEST_FAILURE': '', 'RESTORE_JOBS': '999'}

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()]

    def restore(self, failure=''):
        return subprocess.run(['/bin/sh', str(ROOT / 'infra/backup/restore-isolated.sh'), str(self.dump)],
                              env={**self.env, 'RESTORE_TEST_FAILURE': failure}, text=True, capture_output=True)

    def assert_complete_bounded_restore(self, prefix):
        calls = self.calls()
        commands = [args for name, args in calls if name == 'pg_restore']
        self.assertEqual(len(commands), 1)
        args = commands[0]
        self.assertIn('--jobs=2', args)
        self.assertIn('--exit-on-error', args)
        self.assertEqual(args[-1], '/backup.dump')
        self.assertTrue(args[args.index('-d') + 1].startswith(prefix))
        for flag in ['--schema', '--table', '--section', '--data-only', '--schema-only', '--no-owner']:
            self.assertFalse(any(arg.startswith(flag) for arg in args))
        return calls

    def test_full_backup_restore_uses_two_workers_and_keeps_all_verification_and_cleanup(self):
        result = self.restore()
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = self.assert_complete_bounded_restore('icao_restore_')
        queries = [args[-1] for name, args in calls if name == 'psql']
        for table in ['user_card_states', 'learning_records', 'user_documents', 'sync_changes',
                      'auth.users', 'drizzle.__drizzle_migrations']:
            self.assertTrue(any(table in query for query in queries), table)
        self.assertEqual(calls[-1][0], 'dropdb')
        self.assertIn('--force', calls[-1][1])
        self.assertIn('isolated_user_data_ok', result.stdout)
        self.assertIn('isolated_restore_ok', result.stdout)

    def test_parallel_restore_failure_still_drops_the_temporary_database(self):
        result = self.restore('restore')
        self.assertNotEqual(result.returncode, 0)
        calls = self.assert_complete_bounded_restore('icao_restore_')
        self.assertEqual(calls[-1][0], 'dropdb')
        self.assertFalse(any(name == 'psql' for name, _ in calls))
        self.assertNotIn('isolated_restore_ok', result.stdout)

    def test_failed_business_verification_cannot_be_published_as_success(self):
        result = self.restore('validation')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.calls()[-1][0], 'dropdb')
        self.assertNotIn('isolated_restore_ok', result.stdout)

    def test_cleanup_failure_remains_a_failed_restore(self):
        result = self.restore('cleanup')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.calls()[-1][0], 'dropdb')

    def test_rehearsal_restores_the_same_complete_archive_with_two_workers(self):
        source = (ROOT / 'scripts/rehearse-production-migrations.sh').read_text()
        start = source.index('stage=restore_backup\n')
        end = source.index('stage=restored_database_contract\n', start)
        block = source[start:end]
        script = 'set -eu\nbackup=$RESTORE_TEST_DUMP\ndatabase_name=icao_rehearsal_fixture\n' + block
        result = subprocess.run(['/bin/sh', '-c', script],
                                env={**self.env, 'RESTORE_TEST_DUMP': str(self.dump)}, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_complete_bounded_restore('icao_rehearsal_')
        result = subprocess.run(['/bin/sh', '-c', script],
                                env={**self.env, 'RESTORE_TEST_DUMP': str(self.dump), 'RESTORE_TEST_FAILURE': 'restore'},
                                text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)


if __name__ == '__main__': unittest.main()

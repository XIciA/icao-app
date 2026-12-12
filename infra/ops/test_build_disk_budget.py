import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('build_disk_budget', Path(__file__).with_name('build-disk-budget.py'))
disk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(disk)
GIB = disk.GIB
ROOT = Path(__file__).resolve().parents[2]


class BuildDiskBudgetTests(unittest.TestCase):
    def plan(self, api=2210000000, web=91000000, source=40000000):
        result = disk.budget(source, api, web)
        result['filesystems'] = ['/opt/icao/source', '/var/lib/docker']
        return result

    def space(self, source, docker=None):
        amounts = {'/opt/icao/source': source,
                   '/var/lib/docker': source if docker is None else docker}
        return lambda path: SimpleNamespace(f_bavail=amounts[path], f_frsize=1)

    def test_reused_backup_has_no_database_copy_allowance(self):
        plan = self.plan()
        available = 21922439168
        historical_requirement = 10052999462 * 2 + 4 * GIB
        self.assertLess(available, historical_requirement)
        result = disk.check_space(plan, 'before-api', self.space(available))
        self.assertEqual(result['requiredBytes'], 20 * GIB)
        self.assertEqual(plan['runtimeReserveBytes'], 4 * GIB)
        self.assertNotIn('databaseBytes', plan)

    def test_first_install_and_tiny_web_final_image_keep_cold_builder_budget(self):
        for api, web in [(0, 0), (2210000000, 91000000)]:
            plan = self.plan(api=api, web=web)
            self.assertEqual(plan['apiBuildAllowanceBytes'], 8 * GIB)
            self.assertEqual(plan['webBuildAllowanceBytes'], 8 * GIB)

    def test_larger_images_and_source_increase_budget(self):
        plan = self.plan(api=6 * GIB, web=7 * GIB, source=GIB)
        self.assertEqual(plan['apiBuildAllowanceBytes'], 14 * GIB)
        self.assertEqual(plan['webBuildAllowanceBytes'], 16 * GIB)
        self.assertEqual(plan['requirements']['before-api'], 34 * GIB)
        self.assertGreater(self.plan(source=5 * GIB)['requirements']['before-api'], 20 * GIB)

    def test_small_web_final_does_not_hide_larger_node_dependency_baseline(self):
        plan = self.plan(api=6 * GIB, web=1, source=GIB)
        self.assertEqual(plan['webBuildAllowanceBytes'], 14 * GIB)

    def test_each_phase_reserves_remaining_work_and_runtime(self):
        plan = self.plan()
        for stage, expected in [('before-api', 20 * GIB), ('before-web', 12 * GIB),
                                ('before-switch', 4 * GIB)]:
            with self.subTest(stage=stage):
                self.assertEqual(disk.check_space(plan, stage, self.space(expected))['requiredBytes'], expected)
                with self.assertRaisesRegex(ValueError, 'insufficient Ops disk'):
                    disk.check_space(plan, stage, self.space(expected - 1))

    def test_separate_docker_filesystem_is_checked_not_just_source(self):
        plan = self.plan()
        with self.assertRaisesRegex(ValueError, 'insufficient Ops disk'):
            disk.check_space(plan, 'before-api', self.space(100 * GIB, 19 * GIB))
        with self.assertRaisesRegex(ValueError, 'insufficient Ops disk'):
            disk.check_space(plan, 'before-api', self.space(19 * GIB, 100 * GIB))

    def test_invalid_or_lowered_evidence_fails_closed(self):
        for key, value in [('sourceBytes', -1), ('apiImageBytes', True),
                           ('webImageBytes', '1'), ('runtimeReserveBytes', 0),
                           ('requirements', {'before-api': 1}), ('filesystems', ['/opt/icao'])]:
            with self.subTest(key=key):
                plan = self.plan()
                plan[key] = value
                with self.assertRaises(ValueError):
                    disk.check_space(plan, 'before-api', self.space(100 * GIB))

    def test_unavailable_filesystem_and_image_metadata_fail_closed(self):
        with self.assertRaises(OSError):
            disk.check_space(self.plan(), 'before-api', lambda _: (_ for _ in ()).throw(OSError('missing')))
        with patch.object(disk, 'docker_output', side_effect=subprocess.CalledProcessError(1, ['docker'])):
            with self.assertRaises(subprocess.CalledProcessError):
                disk.image_size('sha256:missing')
        self.assertEqual(disk.image_size(''), 0)

    def test_source_measurement_uses_logical_size_without_following_symlinks(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / 'source'
            root.mkdir()
            sparse = root / 'sparse'
            with sparse.open('wb') as f:
                f.truncate(5 * GIB)
            (root / 'link').symlink_to('/unrelated/no-read')
            self.assertEqual(disk.source_size(root), 5 * GIB + len('/unrelated/no-read'))
            with self.assertRaises(ValueError):
                disk.source_size(root / 'link')

    def test_cli_builds_and_checks_read_only_metadata_with_real_process(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / 'source'
            source.mkdir()
            (source / 'file').write_bytes(b'input')
            docker = root / 'docker'
            docker.write_text('#!/bin/sh\ncase "$1" in\n image) echo 2210000000;;\n info) printf "%s\\n" "$FAKE_DOCKER_ROOT";;\n *) exit 99;;\nesac\n')
            docker.chmod(0o700)
            env = dict(os.environ, PATH=str(root) + os.pathsep + os.environ['PATH'], FAKE_DOCKER_ROOT=temp)
            result = subprocess.run([sys.executable, str(Path(disk.__file__)), 'plan', str(source), 'api-id', 'web-id'], env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            plan = json.loads(result.stdout)
            self.assertEqual(plan['filesystems'], [str(source.resolve()), temp])
            self.assertEqual(plan['baselineImages'], {'api': 'api-id', 'web': 'web-id'})
            self.assertEqual(plan['requirements']['before-api'], 20 * GIB)
            # A tampered plan cannot lower the production reserve through CLI.
            plan['runtimeReserveBytes'] = 0
            path = root / 'plan.json'
            path.write_text(json.dumps(plan))
            result = subprocess.run([sys.executable, str(Path(disk.__file__)), 'check', str(path), 'before-switch'], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('differs from the current policy', result.stderr)

    def test_real_shell_stops_before_each_build_when_that_stage_lacks_space(self):
        deployment = (ROOT / 'scripts/deploy-ops-release.sh').read_text()
        block = deployment[deployment.index('api_baseline_image='):]
        block = block[:block.index('\ndocker run --rm')]
        for insufficient, expected_builds in [('before-api', 0), ('before-web', 1), ('none', 2)]:
            with self.subTest(insufficient=insufficient), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                source = root / 'source'
                helper_dir = source / 'infra/ops'
                helper_dir.mkdir(parents=True)
                (helper_dir / 'build-disk-budget.py').write_text(Path(disk.__file__).read_text())
                bin_dir = root / 'bin'
                bin_dir.mkdir()
                # Execute the actual helper with only filesystem availability mocked.
                # Docker has no daemon: this fixture records attempted build stages.
                wrapper = bin_dir / 'python3'
                wrapper.write_text('#!' + sys.executable + '\n'
                    'import os,sys,runpy,types\n'
                    'if sys.argv[1] == "-c":\n'
                    ' code=sys.argv[2]; sys.argv=["-c"]+sys.argv[3:]; exec(code)\n'
                    'else:\n'
                    ' sys.argv=sys.argv[1:]\n'
                    ' amount=1 if sys.argv[-1] == os.environ["INSUFFICIENT_STAGE"] else 30*1024**3\n'
                    ' os.statvfs=lambda path: types.SimpleNamespace(f_bavail=amount,f_frsize=1)\n'
                    ' runpy.run_path(sys.argv[0],run_name="__main__")\n')
                wrapper.chmod(0o700)
                docker = bin_dir / 'docker'
                docker.write_text('#!/bin/sh\ncase "$1" in\n'
                    ' info) echo /var/lib/docker;;\n'
                    ' build) echo build >> "$BUILD_LOG";;\n'
                    ' *) exit 99;;\nesac\n')
                docker.chmod(0o700)
                log = root / 'build.log'
                env = dict(os.environ, PATH=str(bin_dir) + os.pathsep + os.environ['PATH'],
                           INSUFFICIENT_STAGE=insufficient, BUILD_LOG=str(log),
                           api_exists='0', release_dir=str(root), source_dir=str(source),
                           release_id='test', build_npm_registry='https://example.invalid',
                           candidate_api='candidate-api', candidate_web='candidate-web')
                result = subprocess.run(['/bin/sh', '-eu'], input=block, env=env, capture_output=True, text=True)
                self.assertEqual(len(log.read_text().splitlines()) if log.exists() else 0, expected_builds, result.stderr)
                self.assertEqual(result.returncode == 0, insufficient == 'none', result.stderr)
                if insufficient != 'none':
                    self.assertIn('insufficient Ops disk', result.stderr)

    def test_release_checks_each_real_build_and_preserves_backup_and_failure_cleanup(self):
        source = (ROOT / 'scripts/deploy-ops-release.sh').read_text()
        self.assertNotIn('production_database_bytes * 2', source)
        api = source.index('-f "$source_dir/infra/ops/Dockerfile.api"')
        web = source.index('-f "$source_dir/infra/ops/Dockerfile"')
        self.assertLess(source.index('check "$disk_plan" before-api'), api)
        self.assertLess(api, source.index('check "$disk_plan" before-web'))
        self.assertLess(source.index('check "$disk_plan" before-web'), web)
        self.assertLess(web, source.index('check "$disk_plan" before-switch'))
        self.assertLess(source.index('check "$disk_plan" before-switch'), source.index('rollback_armed=1'))
        for preserved in ['flock -sn 7', 'verified-backup.py', 'rm -f "$upload" "$checksum"',
                          'trap finish EXIT', 'reuse-single-verified-within-20-days']:
            self.assertIn(preserved, source)
        self.assertNotIn('docker system prune', source)


if __name__ == '__main__':
    unittest.main()

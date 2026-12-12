#!/usr/bin/env python3
"""Capacity estimate for Ops-only builds; existing verified backups are reused.

The cold-build allowances are deliberately conservative estimates, not measured
peak bounds. Account for retained layers plus writable/commit materialization;
recheck both source and Docker filesystems between stages. Never prune to pass.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

GIB = 1024 ** 3
COLD_STAGE_FLOOR = 4 * GIB
RUNTIME_RESERVE = 4 * GIB


def positive_bytes(value, name, allow_zero=False):
    if type(value) is not int or value < (0 if allow_zero else 1):
        raise ValueError(f'invalid {name}')
    return value


def budget(source_bytes, api_image_bytes, web_image_bytes):
    positive_bytes(source_bytes, 'source bytes')
    positive_bytes(api_image_bytes, 'API image bytes', allow_zero=True)
    positive_bytes(web_image_bytes, 'web image bytes', allow_zero=True)
    # The API image includes Node and the dependency workspace. The final Caddy
    # web image does not: do not mistake its small size for the web builder peak.
    api_working_set = max(COLD_STAGE_FLOOR, api_image_bytes + source_bytes)
    web_working_set = max(COLD_STAGE_FLOOR, api_image_bytes + source_bytes,
                          web_image_bytes + source_bytes)
    api_build = 2 * api_working_set
    web_build = 2 * web_working_set
    return {
        'policy': 'ops-only-build-estimate-v1',
        'sourceBytes': source_bytes,
        'apiImageBytes': api_image_bytes,
        'webImageBytes': web_image_bytes,
        'coldStageFloorBytes': COLD_STAGE_FLOOR,
        'materializationFactor': 2,
        'apiBuildAllowanceBytes': api_build,
        'webBuildAllowanceBytes': web_build,
        'runtimeReserveBytes': RUNTIME_RESERVE,
        'requirements': {
            'before-api': api_build + web_build + RUNTIME_RESERVE,
            # The API candidate and its layers are already reflected in df.
            'before-web': web_build + RUNTIME_RESERVE,
            'before-switch': RUNTIME_RESERVE,
        },
    }


def source_size(source):
    root = Path(source)
    if not root.is_dir() or root.is_symlink():
        raise ValueError('source must be a real directory')
    total = 0
    def fail(error):
        raise error
    for directory, dirs, files in os.walk(root, followlinks=False, onerror=fail):
        for name in dirs + files:
            # Logical length also covers sparse files; do not follow symlinks.
            total += (Path(directory) / name).lstat().st_size
    return positive_bytes(total, 'source bytes')


def docker_output(*args):
    return subprocess.run(['docker', *args], check=True, capture_output=True,
                          text=True, timeout=15).stdout.strip()


def image_size(image):
    if not image:
        return 0  # First deployment still reserves both full cold-stage floors.
    return positive_bytes(int(docker_output('image', 'inspect', '--format',
                                          '{{.Size}}', image)), 'image bytes')


def check_space(plan, stage, statvfs=os.statvfs):
    expected = budget(plan['sourceBytes'], plan['apiImageBytes'], plan['webImageBytes'])
    if any(plan.get(key) != value for key, value in expected.items()):
        raise ValueError('disk budget evidence differs from the current policy')
    required = expected['requirements'][stage]
    paths = plan['filesystems']
    if not isinstance(paths, list) or len(paths) != 2 or any(
            not isinstance(path, str) or not os.path.isabs(path) for path in paths):
        raise ValueError('source and Docker filesystem evidence is required')
    available = []
    for path in paths:
        stat = statvfs(path)
        available.append(positive_bytes(stat.f_bavail * stat.f_frsize,
                                        'available bytes', allow_zero=True))
    result = {'stage': stage, 'availableBytes': min(available),
              'requiredBytes': required,
              'filesystems': [{'path': path, 'availableBytes': size}
                              for path, size in zip(paths, available)]}
    if result['availableBytes'] < required:
        raise ValueError('insufficient Ops disk headroom: ' + json.dumps(result))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    make = sub.add_parser('plan')
    make.add_argument('source')
    make.add_argument('api_image')
    make.add_argument('web_image')
    check = sub.add_parser('check')
    check.add_argument('plan')
    check.add_argument('stage', choices=('before-api', 'before-web', 'before-switch'))
    args = parser.parse_args()
    if args.command == 'plan':
        result = budget(source_size(args.source), image_size(args.api_image),
                        image_size(args.web_image))
        docker_root = docker_output('info', '--format', '{{.DockerRootDir}}')
        if not os.path.isabs(docker_root):
            raise ValueError('Docker data-root is missing or invalid')
        result['filesystems'] = [str(Path(args.source).resolve()), docker_root]
        result['baselineImages'] = {'api': args.api_image, 'web': args.web_image}
    else:
        result = check_space(json.loads(Path(args.plan).read_text()), args.stage)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
        print(f'Ops disk check failed: {error}', file=sys.stderr)
        sys.exit(1)

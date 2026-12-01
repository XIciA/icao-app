#!/usr/bin/env python3
"""Reuse the canonical verified recovery set for Ops-only, migration-free releases."""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import stat
import sys
import time


def private_regular(path, owner):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != owner or info.st_mode & 0o077:
        raise ValueError('Backup file ownership or permissions invalid')


def verified_backup(root=Path('/opt/icao/backup'), compatibility=Path('/opt/icao/backups/postgres'), *, now=None, owner=0):
    now = time.time() if now is None else now
    root = root.resolve(strict=True)
    latest = (root / 'latest').resolve(strict=True)
    if latest.parent != root or not re.fullmatch(r'snapshot-\d{8}T\d{6}Z-\d+', latest.name):
        raise ValueError('Backup target is outside the canonical snapshot directory')
    private_regular(latest / 'manifest.json', owner)
    manifest = json.loads((latest / 'manifest.json').read_text())
    completed = manifest.get('completed_epoch')
    if (not isinstance(completed, (int, float)) or not math.isfinite(completed)
            or completed > now + 300 or now - completed > 20 * 86400
            or manifest.get('restore_verified') is not True):
        raise ValueError('No current verified backup; use the unified backup service separately')
    name = manifest.get('database_dump', '')
    if not re.fullmatch(r'icao-\d{8}T\d{6}Z-\d+\.dump', name):
        raise ValueError('Invalid backup dump name')
    dump = latest / 'database' / name
    compatible = compatibility / name
    private_regular(dump, owner)
    private_regular(compatible, owner)
    expected = manifest.get('files', {}).get('database/' + name, {})
    if not os.path.samefile(dump, compatible) or dump.stat().st_size != expected.get('bytes'):
        raise ValueError('Backup compatibility path is not the canonical file')
    digest = hashlib.sha256()
    with dump.open('rb') as source:
        for chunk in iter(lambda: source.read(8 * 1024 * 1024), b''):
            digest.update(chunk)
    if digest.hexdigest() != expected.get('sha256'):
        raise ValueError('Backup dump checksum mismatch')
    return compatible


if __name__ == '__main__':
    try:
        print(verified_backup())
    except (OSError, ValueError, KeyError, TypeError):
        print('Existing verified backup unavailable or invalid; no backup was created or deleted.', file=sys.stderr)
        sys.exit(1)

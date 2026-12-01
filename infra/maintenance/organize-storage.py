#!/usr/bin/env python3
"""Atomically organize existing directories while preserving deployment path aliases."""
import ctypes
import json
import os
from pathlib import Path
import sys
import tempfile


def move_with_alias(old, new):
    if old.is_symlink() and old.resolve() == new.resolve() and new.is_dir():
        return 'already-organized'
    if not old.is_dir() or old.is_symlink() or new.exists() or new.is_symlink():
        raise RuntimeError(f'Unexpected directory state: {old} -> {new}')
    new.parent.mkdir(mode=0o750, parents=True, exist_ok=True)
    original = old.stat()
    if original.st_dev != new.parent.stat().st_dev:
        raise RuntimeError('Cross-filesystem move is not supported')
    # RENAME_EXCHANGE atomically swaps a directory and its future compatibility
    # symlink: old remains resolvable and all running mount inodes stay unchanged.
    new.symlink_to(new)
    libc = ctypes.CDLL(None, use_errno=True)
    result = libc.renameat2(-100, os.fsencode(old), -100, os.fsencode(new), 2)
    if result:
        new.unlink()
        raise OSError(ctypes.get_errno(), 'Atomic directory exchange failed')
    assert old.is_symlink() and old.resolve() == new.resolve()
    assert new.stat().st_ino == original.st_ino
    return 'organized'


def self_test():
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary); old = root / 'old'; old.mkdir()
        (old / 'file').write_text('unchanged')
        new = root / 'production' / 'runtime'
        inode = (old / 'file').stat().st_ino
        assert move_with_alias(old, new) == 'organized'
        assert (old / 'file').stat().st_ino == inode
        assert (new / 'file').read_text() == 'unchanged'
        assert move_with_alias(old, new) == 'already-organized'
        conflicting = root / 'existing'; conflicting.mkdir()
        try:
            move_with_alias(new, conflicting)
        except RuntimeError:
            pass
        else:
            raise AssertionError('Conflicting destination must not be overwritten')
    print('atomic-layout-self-test: passed')


def main():
    if sys.argv[1:] == ['--self-test']:
        self_test(); return
    if sys.argv[1:] != ['--apply']:
        raise SystemExit('Usage: organize-storage.py --self-test | --apply')
    if os.geteuid() != 0:
        raise SystemExit('Run as root on the ICAO host')
    root = Path('/opt/icao')
    manifest = json.loads((root / 'backup/latest/manifest.json').read_text())
    if not manifest.get('restore_verified'):
        raise SystemExit('Verified complete backup is required')
    mappings = [('runtime', 'production/runtime'), ('releases', 'production/releases'),
                ('content-releases', 'production/content-releases'), ('staging', 'maintenance/staging'),
                ('uploads', 'maintenance/uploads'), ('tmp', 'maintenance/tmp')]
    results = []
    for source, destination in mappings:
        results.append({'source': source, 'destination': destination,
                        'status': move_with_alias(root / source, root / destination)})
    target = root / 'maintenance/evidence/20261201-directory-layout.json'
    target.write_text(json.dumps(results, indent=2) + '\n')
    print(json.dumps(results))


if __name__ == '__main__': main()

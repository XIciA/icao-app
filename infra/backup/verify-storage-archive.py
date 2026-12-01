#!/usr/bin/env python3
"""Verify every Storage reference in the database dump exists in the file archive."""
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile


def decode_copy(value):
    if value == r'\N':
        return None
    escapes = {'b': '\b', 'f': '\f', 'n': '\n', 'r': '\r', 't': '\t', 'v': '\v', '\\': '\\'}
    return re.sub(r'\\([0-7]{1,3}|.)', lambda m: chr(int(m[1], 8)) if m[1][0] in '01234567' else escapes.get(m[1], m[1]), value)


def object_rows(lines):
    columns = None
    for raw in lines:
        line = raw.rstrip('\n')
        if line.startswith('COPY storage.objects (') and line.endswith(' FROM stdin;'):
            columns = line.split('(', 1)[1].split(')', 1)[0].split(', ')
            continue
        if columns is not None:
            if line == r'\.':
                return
            values = [decode_copy(v) for v in line.split('\t')]
            if len(values) != len(columns):
                raise RuntimeError('Invalid storage COPY row')
            yield dict(zip(columns, values))
    if columns is None:
        raise RuntimeError('Storage objects were not found in the dump')
    raise RuntimeError('Incomplete storage COPY stream')


def verify(dump, archive):
    members = {}
    with tarfile.open(archive, 'r:') as tar:
        for member in tar:
            if member.isfile():
                members[member.name.removeprefix('./')] = member.size
    count = 0
    with dump.open('rb') as source:
        process = subprocess.Popen(['docker', 'exec', '-i', 'supabase-db', 'pg_restore', '--data-only', '--schema=storage', '--table=objects', '--file=-'],
                                   stdin=source, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        try:
            for row in object_rows(process.stdout):
                if any(not row.get(k) for k in ('bucket_id', 'name', 'version')):
                    raise RuntimeError('Storage object lacks a stable file identity')
                path = '/'.join(['stub', 'stub', row['bucket_id'], row['name'], row['version']])
                size = int(json.loads(row['metadata'])['size'])
                if members.get(path) != size:
                    raise RuntimeError(f'Storage archive reference mismatch at object {count + 1}')
                count += 1
            process.stdout.close()
            if process.wait() != 0:
                raise RuntimeError('Could not extract Storage reference table')
        finally:
            if process.poll() is None:
                process.terminate(); process.wait()
    if not count:
        raise RuntimeError('Storage reference table was empty')
    evidence = {'database_referenced_files_verified': count, 'archive_regular_files': len(members)}
    (archive.parent / 'storage-verification.json').write_text(json.dumps(evidence, indent=2) + '\n')
    print(json.dumps(evidence))


if __name__ == '__main__':
    verify(Path(sys.argv[1]), Path(sys.argv[2]))

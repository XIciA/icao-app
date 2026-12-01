#!/bin/sh
# Compatibility entry point used by deployment and migration scripts.
set -eu
tool_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec python3 "$tool_dir/backup-production.py"

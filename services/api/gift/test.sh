#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node_modules/.bin/tsc -p gift/tsconfig.test.json
node gift/build.mjs
export PGHOST="$(mktemp -d /tmp/gift-pg.XXXXXXXX)"
export PGPORT=54812 PGUSER=postgres
initdb -D "$PGHOST/data" -U postgres --no-locale -E UTF8 -A trust >/dev/null
pg_ctl -D "$PGHOST/data" -l "$PGHOST/log" -o "-k $PGHOST -p $PGPORT -c listen_addresses=''" -w start
trap 'pg_ctl -D "$PGHOST/data" -m fast -w stop; rm -rf "$PGHOST"' EXIT
node gift/integration.mjs "$@"

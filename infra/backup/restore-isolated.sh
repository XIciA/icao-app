#!/bin/sh
set -eu
umask 077
[ "$#" = 1 ] || { echo 'usage: restore-isolated.sh <backup.dump>' >&2; exit 2; }
backup=$1
test -f "$backup" && test ! -L "$backup"
backup_dir=$(CDPATH= cd -- "$(dirname "$backup")" && pwd)
backup=$backup_dir/$(basename "$backup")
backup_name=$(basename "$backup")
helper=$(CDPATH= cd -- "$(dirname "$0")" && pwd)/isolated-postgres.py
lock_file=${RESTORE_LOCK_FILE:-/run/lock/icao-postgres-restore.lock}
exec 9>"$lock_file"
flock -n 9 || { echo 'another isolated PostgreSQL restore is already running' >&2; exit 1; }
(cd "$backup_dir" && sha256sum -c "$backup_name.sha256")
database_name=icao_restore_$(date -u +%Y%m%d%H%M%S)_$$
state=
verified=0
cleanup() {
  result=$?
  trap - EXIT HUP INT TERM
  if [ -n "$state" ]; then
    # Existing published backups are immutable. Keep standalone verification
    # evidence in this run's private directory; new backup candidates opt in
    # to copying it into their partial generation before manifest creation.
    evidence_file=${state%/*}/restore-evidence.json
    if ! python3 "$helper" stop "$state" > "$evidence_file"; then result=1; fi
    if [ -n "${ICAO_RESTORE_EVIDENCE_FILE:-}" ] && [ "$ICAO_RESTORE_EVIDENCE_FILE" != "$evidence_file" ]; then
      if ! cp "$evidence_file" "$ICAO_RESTORE_EVIDENCE_FILE"; then result=1; fi
    fi
  fi
  if [ "$result" = 0 ] && [ "$verified" = 1 ]; then
    printf 'isolated_restore_ok scope=%s independent_postmaster=1\n' "${RESTORE_SCOPE:-main}"
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# Data-size evidence is supplied by the backup owner; standalone verification
# obtains only the existing production DB size, never creates a live temp DB.
data_bytes=${ICAO_RESTORE_DATABASE_BYTES:-}
if [ -z "$data_bytes" ]; then
  data_bytes=$(docker exec supabase-db psql -X -qAt -v ON_ERROR_STOP=1 -U supabase_admin -d postgres \
    -c "select sum(pg_database_size(oid)) from pg_database where datname in ('postgres', '_supabase')")
fi
case "$data_bytes" in ''|*[!0-9]*) exit 1 ;; esac
case "${RESTORE_SCOPE:-main}" in
  main) database_owner=postgres ;;
  internal) database_owner=supabase_admin ;;
  *) echo 'invalid restore scope' >&2; exit 1 ;;
esac
state=$(python3 "$helper" start --roles "$backup_dir/roles.sql" --database "$database_name" \
  --owner-pid "$$" --data-bytes "$data_bytes" --database-owner "$database_owner")
python3 "$helper" restore "$state" "$backup"
scalar() {
  python3 "$helper" pg "$state" psql -X -qAt -v ON_ERROR_STOP=1 -U supabase_admin -d "$database_name" -c "$1"
}
case "${RESTORE_SCOPE:-main}" in
  main)
    public_tables=$(scalar "select count(*) from information_schema.tables where table_schema = 'public'")
    auth_tables=$(scalar "select count(*) from information_schema.tables where table_schema = 'auth'")
    test "$public_tables" -ge 8
    test "$auth_tables" -gt 0
    if [ "${EXPECT_USER_DATA:-0}" = 1 ]; then
      card_states=$(scalar 'select count(*) from public.user_card_states')
      learning_records=$(scalar 'select count(*) from public.learning_records')
      documents=$(scalar 'select count(*) from public.user_documents')
      changes=$(scalar 'select count(*) from public.sync_changes')
      auth_users=$(scalar 'select count(*) from auth.users')
      migrations=$(scalar 'select count(*) from drizzle.__drizzle_migrations')
      business_rows=$((card_states + learning_records + documents + changes))
      test "$business_rows" -gt 0
      test "$auth_users" -gt 0
      test "$migrations" -gt 0
      printf 'isolated_user_data_ok business_rows=%s card_states=%s learning_records=%s documents=%s changes=%s auth_users=%s migrations=%s\n' \
        "$business_rows" "$card_states" "$learning_records" "$documents" "$changes" "$auth_users" "$migrations"
    fi
    ;;
  internal) : ;; # Complete restore --exit-on-error is the existing internal DB contract.
  *) echo 'invalid restore scope' >&2; exit 1 ;;
esac
verified=1

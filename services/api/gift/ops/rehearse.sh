#!/bin/bash
# Restore only dependent tables from the protected server snapshot into a socket-only, disposable cluster.
set -euo pipefail
dump=$(realpath "$1")
[[ "$dump" =~ ^/opt/icao/backup/\.?([a-z-]+)snapshot-[0-9TZ-]+/database/icao-[0-9TZ-]+\.dump$ || "$dump" =~ ^/opt/icao/backup/snapshot-[0-9TZ-]+/database/icao-[0-9TZ-]+\.dump$ ]]
test -s "$dump"
image=$(docker inspect --format '{{.Image}}' supabase-db)
docker run --name "icao-testing-gift-rehearsal-$$" --rm --network none --memory=768m --cpus=1.0 \
  --tmpfs /scratch:size=650m,exec --entrypoint /bin/bash \
  -v "$PWD/services/api/gift/002-activation.sql:/activation.sql:ro" \
  -v "$PWD/services/api/gift/ops/verify-grant.sql:/verify.sql:ro" \
  -v "$dump:/input.dump:ro" -v "$PWD/services/api/gift/001-gift.sql:/gift.sql:ro" "$image" -ec '
  set -eo pipefail
  chown postgres /scratch
  runner() { gosu postgres "$@"; }
  runner initdb -D /scratch/db --encoding=UTF8 --locale=C -A trust >/dev/null
  runner pg_ctl -D /scratch/db -l /scratch/log -o "-k /scratch -c listen_addresses= -c shared_buffers=32MB" -w start
  export PGHOST=/scratch PGUSER=postgres PGDATABASE=postgres
  psql -X -q -v ON_ERROR_STOP=1 -c "create role anon;create role authenticated;create schema auth;create schema gift"
  pg_restore --no-owner --no-privileges --section=pre-data -d postgres --exit-on-error \
    -t ops_staff_accounts -t ops_staff_sessions -t ops_audit_events -t ops_audit_events_sequence_seq \
    -t ops_change_previews -t ops_entitlement_adjustments -t membership_entitlement_segments \
    -t users -t accounts -t account_identities -t user_documents -t phone_otp_intents -t phone_otp_intents_dispatch_sequence_seq -t sms_delivery_attempts /input.dump
  pg_restore --no-owner --no-privileges --section=data -d postgres --exit-on-error \
    -t ops_staff_accounts -t ops_staff_sessions -t ops_audit_events -t ops_audit_events_sequence_seq \
    -t ops_change_previews -t ops_entitlement_adjustments -t membership_entitlement_segments \
    -t users -t accounts -t account_identities -t user_documents -t phone_otp_intents -t sms_delivery_attempts /input.dump
  # A table filter does not include the separate bigserial DEFAULT entry.
  pg_restore -l /input.dump | grep -E " (DEFAULT public ops_audit_events sequence|SEQUENCE SET public ops_audit_events_sequence_seq) " > /scratch/audit.list
  test "$(wc -l < /scratch/audit.list)" -eq 2
  pg_restore --no-owner --no-privileges --exit-on-error -d postgres -L /scratch/audit.list /input.dump
  # Restore the actual pre-migration keys, issuer, reservations and credit ledger.
  # --no-privileges omits the HTTP role grants, recreated by 001 and narrowed by 002.
  pg_restore --no-owner --no-privileges -n gift -d postgres --exit-on-error /input.dump
  psql -X -q -v ON_ERROR_STOP=1 -f /gift.sql
  for i in 1 2;do psql -X -q -v ON_ERROR_STOP=1 -f /activation.sql;done
  psql -X -q -v ON_ERROR_STOP=1 -f /verify.sql
  psql -X -q -v ON_ERROR_STOP=1 -c "set role icao_gift;select count(*) as eligible,count(distinct phone) as distinct_phones from gift.members;select count(*) from gift.coupons;"
  runner pg_ctl -D /scratch/db -m fast -w stop
'

#!/bin/sh
# Run on the host. The worker uses the API container's own database and never
# reads credentials on the host. The stamp is written only after a complete pass.
set -eu
umask 077
case "${1:-}" in
  production) container=icao-api ;;
  testing) container=icao-testing-api ;;
  *) exit 2 ;;
esac
state=/var/lib/icao-retirement/$1
install -d -m 700 "$state"
exec 9>"$state/lock"
flock -n 9 || exit 0
previous=
if test -f "$state/completed"; then previous=$(cat "$state/completed"); fi
result=$(docker exec -e RECONCILED_FINGERPRINT="$previous" "$container" node /app/services/api/dist/src/sync/reconcile-retirements.js --apply)
next=$(printf '%s' "$result" | python3 -c '
import json,re,sys
r=json.load(sys.stdin)
assert r["apply"] and re.fullmatch("[a-f0-9]{64}",r["fingerprint"])
print(r["fingerprint"])')
if test "$next" != "$previous"; then
  printf '%s\n' "$next" > "$state/completed.new"
  mv "$state/completed.new" "$state/completed"
  printf '%s\n' "$result"
fi

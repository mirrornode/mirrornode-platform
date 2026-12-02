#!/usr/bin/env bash
set -euo pipefail

database="${PGDATABASE:-}"
host="${PGHOST:-127.0.0.1}"
if [[ "$database" != "mirrornode_test" ]]; then
  echo "Refusing to run unless PGDATABASE=mirrornode_test" >&2
  exit 2
fi
if [[ "$host" != "localhost" && "$host" != "127.0.0.1" && "$host" != "postgres" ]]; then
  echo "Refusing to run unless PostgreSQL is local or the isolated CI service" >&2
  exit 2
fi

psql_args=(-X -v ON_ERROR_STOP=1)
for role in anon authenticated service_role; do
  exists="$(psql "${psql_args[@]}" -qAt -c "SELECT 1 FROM pg_roles WHERE rolname = '$role'")"
  if [[ "$exists" != "1" ]]; then
    psql "${psql_args[@]}" -c "CREATE ROLE $role NOLOGIN"
  fi
done

psql "${psql_args[@]}" -f supabase/migrations/20261202120000_add_osiris_atomic_pilot_capacity.sql

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
barrier="$tmp_dir/start"
pids=()

for i in $(seq 1 10); do
  reservation_id="$(printf '00000000-0000-4000-8000-%012d' "$i")"
  (
    while [[ ! -e "$barrier" ]]; do sleep 0.01; done
    psql "${psql_args[@]}" -qAt -c "SET ROLE service_role; SELECT outcome FROM public.reserve_osiris_pilot_slot_v1('$reservation_id', clock_timestamp() + interval '32 minutes')" > "$tmp_dir/out-$i"
  ) &
  pids+=("$!")
done

touch "$barrier"
failed=0
for pid in "${pids[@]}"; do
  if ! wait "$pid"; then failed=1; fi
done
if [[ "$failed" -ne 0 ]]; then
  echo "One or more concurrent reservation calls failed" >&2
  exit 1
fi

outcomes="$(cat "$tmp_dir"/out-*)"
reserved="$(printf '%s\n' "$outcomes" | awk '$0 == "RESERVED" { count++ } END { print count + 0 }')"
full="$(printf '%s\n' "$outcomes" | awk '$0 == "FULL" { count++ } END { print count + 0 }')"
unexpected="$(printf '%s\n' "$outcomes" | awk 'NF && $0 != "RESERVED" && $0 != "FULL" { print }')"
active="$(psql "${psql_args[@]}" -qAt -c "SELECT count(*) FROM public.osiris_pilot_reservations WHERE status IN ('reserved', 'paid')")"

if [[ "$reserved" -ne 5 || "$full" -ne 5 || "$active" -ne 5 || -n "$unexpected" ]]; then
  printf 'Expected 5 RESERVED, 5 FULL, and 5 active rows; got RESERVED=%s FULL=%s active=%s unexpected=%s\n' "$reserved" "$full" "$active" "$unexpected" >&2
  exit 1
fi

psql "${psql_args[@]}" -c "DELETE FROM public.osiris_pilot_reservations"
reservation_id="00000000-0000-4000-8000-00000000f001"
expiry_results="$(
  psql "${psql_args[@]}" -qAt <<SQL
SET ROLE service_role;
SELECT outcome FROM public.reserve_osiris_pilot_slot_v1('$reservation_id', clock_timestamp() + interval '32 minutes');
SELECT outcome FROM public.attach_osiris_pilot_session_v1('$reservation_id', 'cs_test_expiry');
SELECT outcome FROM public.release_osiris_pilot_slot_v1('$reservation_id', 'cs_test_expiry');
SELECT outcome FROM public.release_osiris_pilot_slot_v1('$reservation_id', 'cs_test_expiry');
SQL
)"
expected_expiry_results=$'RESERVED\nATTACHED\nRELEASED\nRELEASED'
if [[ "$expiry_results" != "$expected_expiry_results" ]]; then
  printf 'Expected idempotent expiry outcomes, got:\n%s\n' "$expiry_results" >&2
  exit 1
fi

echo "PASS: ten concurrent reservations produced exactly five holds; expiry release is idempotent."

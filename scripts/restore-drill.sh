#!/usr/bin/env bash
# A restore drill (IR959): dumps a database, restores the dump into a new one beside it, stops at the first error, and
# compares the schema and every table's row count. A schema change can break a restore without breaking the app (a
# check or an index that finds its function only by the search path), so the E2E run ends with it, on the data its
# tests left. Nothing may write to the database meanwhile. The copy is dropped again.
#
#   scripts/restore-drill.sh CONTAINER [DATABASE]   CONTAINER is the running PostgreSQL's; the database is "ac" by default
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: restore-drill.sh CONTAINER [DATABASE]" >&2
  exit 2
fi

docker exec -i "$1" bash -s -- "${2:-ac}" <<'DRILL'
set -euo pipefail
db=$1
copy=${db}_restore_drill
work=$(mktemp -d)
trap 'dropdb -U postgres --if-exists --force "$copy"; rm -rf "$work"' EXIT

pg_dump -U postgres -Fc -f "$work/dump" "$db"
dropdb -U postgres --if-exists --force "$copy"
createdb -U postgres "$copy"
pg_restore -U postgres --exit-on-error -d "$copy" "$work/dump"

for name in "$db" "$copy"; do
  # pg_dump's \restrict lines hold a new random key each time
  pg_dump -U postgres --schema-only "$name" | grep -vE '^\\(un)?restrict ' >"$work/$name.sql"
  psql -U postgres -XAt -F ' ' -v ON_ERROR_STOP=1 -d "$name" -c "
    SELECT n.nspname || '.' || c.relname,
      (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM ONLY %I.%I', n.nspname, c.relname),
        false, true, '')))[1]::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1" >"$work/$name.rows"
done
diff -u "$work/$db.sql" "$work/$copy.sql"
diff -u "$work/$db.rows" "$work/$copy.rows"
awk -v db="$db" '{n += $2} END {printf "%s restores from its dump: %d tables, %d rows, the same schema\n", db, NR, n}' "$work/$db.rows"
DRILL

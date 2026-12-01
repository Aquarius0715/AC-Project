#!/usr/bin/env bash
# Moves a compose project's PostgreSQL 18 data to PostgreSQL 19 (IR886): the volume <project>_pgdata18 is read by a
# PostgreSQL 18 server of its own, dumped by PostgreSQL 19's pg_dumpall over that server's socket (the newer tool reads
# the older server, as PostgreSQL's upgrade notes ask), and restored into a new volume <project>_pgdata19, which the
# stack's postgres service then uses. Every table's row count is compared between both servers before the new volume
# is kept. The old volume is left as it was, so the tag before can still start on it; remove it by hand once the new
# data is trusted (docker volume rm <project>_pgdata18).
#
#   scripts/pg-upgrade.sh PROJECT IMAGE   IMAGE is the PostgreSQL 19 image of compose.yaml's postgres service
#
# Nothing is done when the new volume is there already or the old one is not (a stack started fresh on 19). The stack
# must be stopped: a container that still uses the old volume makes it refuse. deploy/test/deploy.sh runs it at the
# first deployment of a tag on 19; on a development machine:
#
#   docker compose --env-file .env.local stop
#   bash scripts/pg-upgrade.sh ac-project "$(docker compose config --images | grep '^postgres:')"
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: pg-upgrade.sh PROJECT IMAGE" >&2
  exit 2
fi
PROJECT=$1
NEW_IMAGE=$2
# the image compose.yaml named before 19 (IR441); its server reads the old volume
OLD_IMAGE=postgres:18@sha256:e3d24f6906d0760bf4da0dae872415391ededefad23fd471c47dc53b0ddf3c42
OLD_VOLUME=${PROJECT}_pgdata18
NEW_VOLUME=${PROJECT}_pgdata19
OLD=${PROJECT}-pg-upgrade-18
NEW=${PROJECT}-pg-upgrade-19
SOCKET=${PROJECT}_pg-upgrade-socket # the old server's socket directory, which the dump reads through

log() { printf '%s pg-upgrade: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
has_volume() { docker volume inspect "$1" >/dev/null 2>&1; }

if has_volume "$NEW_VOLUME"; then
  log "$NEW_VOLUME is there already: nothing to move"
  exit 0
fi
if ! has_volume "$OLD_VOLUME"; then
  log "no $OLD_VOLUME: nothing to move"
  exit 0
fi
if [ -n "$(docker ps -q --filter "volume=$OLD_VOLUME")" ]; then
  log "a container still uses $OLD_VOLUME: stop the stack first"
  exit 1
fi

KEEP=0
WORK=$(mktemp -d)
cleanup() {
  docker rm -f "$OLD" "$NEW" >/dev/null 2>&1 || true
  docker volume rm "$SOCKET" >/dev/null 2>&1 || true
  if [ "$KEEP" != 1 ]; then
    docker volume rm "$NEW_VOLUME" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

# waits until the server in the container $1 takes connections; with $2 = new, after the entrypoint set up the new data
# directory (it serves it first from a temporary server, which it stops once its scripts ran)
ready() {
  local i
  for i in $(seq 1 120); do
    if [ "$(docker inspect -f '{{.State.Running}}' "$1")" != true ]; then
      docker logs "$1" >&2 || true
      log "$1 stopped"
      return 1
    fi
    if { [ "$2" != new ] || docker logs "$1" 2>&1 | grep -q 'PostgreSQL init process complete'; } &&
      docker exec "$1" pg_isready -q -U postgres; then
      return 0
    fi
    sleep 1
  done
  log "$1 did not take connections in $i s"
  return 1
}

# the row count of every table of every database, one line per table, from the server in the container $1
counts() {
  local db
  for db in $(docker exec "$1" psql -U postgres -X -At -d postgres \
    -c "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate ORDER BY datname"); do
    docker exec "$1" psql -U postgres -X -At -F ' ' -d "$db" -v ON_ERROR_STOP=1 -c "
      SELECT '$db', n.nspname || '.' || c.relname,
        (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM ONLY %I.%I', n.nspname, c.relname),
          false, true, '')))[1]::text
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
      ORDER BY 2"
  done
}

log "starting PostgreSQL 18 on $OLD_VOLUME"
docker volume create "$SOCKET" >/dev/null
docker run -d --name "$OLD" --network none -e POSTGRES_PASSWORD=unused \
  -v "$OLD_VOLUME:/var/lib/postgresql" -v "$SOCKET:/var/run/postgresql" "$OLD_IMAGE" >/dev/null
ready "$OLD" old

log "starting PostgreSQL 19 on a new $NEW_VOLUME"
docker volume create "$NEW_VOLUME" >/dev/null
# the password is replaced by the old cluster's when its roles are restored
docker run -d --name "$NEW" --network none -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  -v "$NEW_VOLUME:/var/lib/postgresql" "$NEW_IMAGE" >/dev/null
ready "$NEW" new

log "dumping with PostgreSQL 19's pg_dumpall and restoring"
# the old server trusts its own socket (the image's pg_hba.conf); the new one is reached the same way, inside it
docker run --rm --network none -v "$SOCKET:/var/run/postgresql" "$NEW_IMAGE" pg_dumpall -U postgres >"$WORK/dump.sql"
docker exec -i "$NEW" psql -U postgres -X -q -d postgres <"$WORK/dump.sql" >/dev/null 2>"$WORK/restore.err"
# the one error a restore into an initialised cluster has: its bootstrap role exists already
# (psql names the input line first: psql:<stdin>:N: ERROR: ...)
if grep -v -e 'ERROR:  role "postgres" already exists$' -e '^$' "$WORK/restore.err" | grep -q .; then
  cat "$WORK/restore.err" >&2
  log "the restore reported errors"
  exit 1
fi

log "comparing the row counts"
counts "$OLD" >"$WORK/old.txt"
counts "$NEW" >"$WORK/new.txt"
if ! diff -u "$WORK/old.txt" "$WORK/new.txt" >&2; then
  log "the row counts differ"
  exit 1
fi
log "$(wc -l <"$WORK/old.txt" | tr -d ' ') tables, $(awk '{n += $3} END {print n + 0}' "$WORK/old.txt") rows: the same"

log "planner statistics"
docker exec "$NEW" vacuumdb -U postgres --all --analyze-only --quiet

docker stop "$NEW" "$OLD" >/dev/null
KEEP=1
log "done: the stack's postgres uses $NEW_VOLUME; $OLD_VOLUME is kept until you remove it"

#!/usr/bin/env bash
# The upgrade test (IR981): the newest deployed version, with the demo's data, is upgraded to the checked-out commit by
# the same deploy.sh as the shared test environment, while people use the apps (service/web/e2e/specs/upgrade). Then:
# - people were never refused and did not have to sign in again;
# - no table lost a row;
# - the upgraded version serves the old data.
# It starts the compose project ac-test on this machine: run it on a machine that is thrown away
# (.github/workflows/upgrade.yml), never on the lab server.
#   bash deploy/test/upgrade-test.sh FOLDER
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$1
here=$PWD
if [ -e "$HOME/ac-test" ] || [ -n "$(docker ps -aq --filter label=com.docker.compose.project=ac-test)" ]; then
  echo "this machine has the shared test environment: not here" >&2
  exit 2
fi
mkdir -p "$work/root"
export AC_TEST_ROOT=$work/root AC_TEST_ENV=$work/env AC_TEST_REPO=$work/repo

result() { # test, exit status, what was seen
  if [ "$2" = 0 ]; then outcome=Passed; else outcome=Failed status=1; fi
  printf 'Deployment\t%s\t%s\t%s\n' "$1" "$outcome" "$3" | tee -a "$work/results.tsv"
}
status=0

secret() { openssl rand -hex 24; }
cat >"$AC_TEST_ENV" <<EOF
PUBLISH_ADDR=127.0.0.1
CUSTOMER_WEB_PORT=3200
PARTNER_WEB_PORT=3201
TECHNICIAN_WEB_PORT=3202
ADMIN_WEB_PORT=3203
PORTAL_WEB_PORT=3204
KEYCLOAK_PORT=8281
MAILPIT_PORT=8225
CUSTOMER_WEB_URL=http://localhost:3200
PARTNER_WEB_URL=http://localhost:3201
TECHNICIAN_WEB_URL=http://localhost:3202
ADMIN_WEB_URL=http://localhost:3203
PORTAL_WEB_URL=http://localhost:3204
KEYCLOAK_URL=http://localhost:8281
KEYCLOAK_REALM_FILE=$AC_TEST_ROOT/realm-ac.json
KEYCLOAK_UID=$(id -u)
KEYCLOAK_ADMIN_PASSWORD=$(secret)
AC_WEB_CLIENT_SECRET=$(secret)
AC_ADMIN_WEB_CLIENT_SECRET=$(secret)
IDP_ADMIN_CLIENT_SECRET=$(secret)
SESSION_SECRET=$(secret)
INTERNAL_API_TOKEN=$(secret)
VALKEY_PASSWORD=$(secret)
MQTT_DEVICE_SIM_KEY=$(secret)
MQTT_IOT_BRIDGE_KEY=$(secret)
REAL_MQTT_URL=
EOF

# the two versions, as tags of a clone of its own: both with the old version's data settings, but the whole demo's data
# instead of the accounts alone, so the new migrations meet rows in every table
old=$(git tag --list 'test*' --sort=-v:refname | head -n 1)
new=$(git rev-parse HEAD)
live=deploy/test/compose.live.yaml
git clone --quiet "$here" "$AC_TEST_REPO"
version() { # tag, commit
  git -C "$AC_TEST_REPO" checkout --quiet --detach "$2"
  git -C "$AC_TEST_REPO" show "$old:$live" | sed 's/SEED_ACCOUNTS_ONLY: "1"/SEED_ACCOUNTS_ONLY: "0"/' >"$AC_TEST_REPO/$live"
  git -C "$AC_TEST_REPO" -c user.name=upgrade-test -c user.email=upgrade-test@localhost commit --quiet --allow-empty -am "$1"
  git -C "$AC_TEST_REPO" tag "$1"
}
version test0.0.1r1 "$old"
version test0.0.1r2 "$new"

sql() {
  docker exec "$(docker ps -q --filter label=com.docker.compose.project=ac-test --filter label=com.docker.compose.service=postgres)" \
    psql -U postgres -d ac -v ON_ERROR_STOP=1 -tAF ' ' -c "$1"
}

# every table's rows, but for those the platform clears by itself. The readings the housekeeping deletes when they are
# old (monitoring.measurements after 35 days, IR1023; energy.ref_power_samples after a year and energy.power_hours after
# seven, IR1008) count only from a cut-off, in their partitions as well: the seed's readings age out by the real clock,
# and the new version's first sweep deletes them. The cut-off is set once, two hours ahead, so a reading that ages out
# between the two counts is in neither of them.
cutoff=$(date -u -d '+2 hours' '+%Y-%m-%d %H:%M:%S+00')
rows() {
  sql "select t.schemaname || '.' || t.relname,
      (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %I.%I %s', t.schemaname, t.relname,
        coalesce(k.kept, '')), false, true, '')))[1]::text
      from pg_stat_user_tables t
      left join (values
        ('monitoring.measurements', 'where observed_at >= timestamptz ''$cutoff'' - interval ''35 days'''),
        ('energy.ref_power_samples', 'where observed_at >= timestamptz ''$cutoff'' - interval ''365 days'''),
        ('energy.power_hours', 'where hour >= timestamptz ''$cutoff'' - interval ''2555 days''')
      ) k(root, kept) on to_regclass(k.root) = pg_partition_root(t.relid)
      where t.relname not in ('outbox', 'processed_events', 'event_failures', 'idempotency_keys', 'demo_clock') order by 1"
}

echo "== the version before: $old"
bash deploy/test/deploy.sh deploy test0.0.1r1
# the demo's accounts end in the demo's time, and this stack runs on the real clock
sql "update identity.memberships set valid_until = valid_from + interval '20 years' where valid_until is not null"
rows >"$work/before.txt"

echo "== people start to work"
done_file=$here/service/web/e2e/.upgrade-done
docker run --rm --network host --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp/home -e CI=1 \
  -e E2E_CUSTOMER_URL=http://localhost:3200 -e E2E_PARTNER_URL=http://localhost:3201 \
  -e E2E_TECHNICIAN_URL=http://localhost:3202 -e E2E_ADMIN_URL=http://localhost:3203 \
  -e E2E_UPGRADE=1 -v "$here:/work" -w /work/service/web "$PLAYWRIGHT_IMAGE" \
  bash -c 'mkdir -p /tmp/home && npm ci --silent && npm run e2e -- --project=upgrade --reporter=github,list' >"$work/people.log" 2>&1 &
people=$!
for _ in $(seq 1 120); do
  [ ! -e "$done_file.ready" ] || break
  kill -0 "$people" 2>/dev/null || { cat "$work/people.log"; exit 1; }
  sleep 5
done

echo "== the upgrade to ${new:0:8}"
rc=0
bash deploy/test/deploy.sh deploy test0.0.1r2 || rc=$?
result "the new version is deployed on the data of the one before" "$rc" "$old to ${new:0:8}"
sleep 30
touch "$done_file"
rc=0
wait "$people" || rc=$?
cat "$work/people.log"
result "people keep working during the upgrade, and stay signed in" "$rc" "$(grep -oE '[0-9]+ answers, [0-9]+ wrong' "$work/people.log" | head -n 1)"

echo "== the data"
rows >"$work/after.txt"
rc=0
awk 'NR == FNR { before[$1] = $2; next } { after[$1] = $2 }
  END { for (t in before) { all += before[t]; if (after[t] + 0 < before[t] + 0) { print "Failed: " t " had " before[t] " rows, now " after[t] + 0; lost = 1 } }
    print all " rows in " length(before) " tables before the upgrade, " (lost ? "some lost" : "none lost"); exit lost }' "$work/before.txt" "$work/after.txt" >"$work/rows.txt" || rc=$?
cat "$work/rows.txt"
result "no table loses a row" "$rc" "$(tail -n 1 "$work/rows.txt")"
exit "$status"

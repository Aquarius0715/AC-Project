#!/usr/bin/env bash
# The fault tests (IR979): on the throwaway stack of the load tests (deploy/load/run.sh, the compose project ac-load), each
# part is killed while people use the API, stays down for 25 seconds and is started again. Then:
# - every call ended, with an answer or an error, within 35 seconds (the k6 scenario fault);
# - once the part is back, everything works again without another restart (the scenarios smoke and iot-smoke, no error);
# - every maintenance request the API confirmed is still there, and reached the other services through the events;
# - no event was given up.
# The results are one line per test in $LOAD_OUT/results.tsv: part, test, Passed or Failed, and what was seen. A failed test
# does not stop the ones after it; the exit status says whether one failed. The stack stays up: run it on a machine that is
# thrown away (.github/workflows/fault.yml), never beside a stack that people use.
#   bash deploy/load/fault.sh [PART...]
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 2

PARTS=("$@")
[ "${#PARTS[@]}" -gt 0 ] || PARTS=(postgres valkey keycloak mosquitto gateway identity-api equipment-api maintenance-api billing-api energy-api iot-bridge worker-notification)
DOWN_SECONDS=25
READY_SECONDS=180
PROJECTED_SECONDS=900 # a failed event is tried again after 1, 2, 4 and 8 minutes

LOAD_OUT=$(mkdir -p "${LOAD_OUT:-load-out}" && cd "${LOAD_OUT:-load-out}" && pwd) || exit 2
export LOAD_OUT KEEP_STACK=1
report=$LOAD_OUT/results.tsv
: >"$report"
failed=0

result() { # part, test, exit status of the check, what was seen
  local outcome=Passed
  [ "$3" -eq 0 ] || { outcome=Failed; failed=1; }
  printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$outcome" "$4" | tee -a "$report"
}

container() { docker ps -aq --filter "label=com.docker.compose.project=ac-load" --filter "label=com.docker.compose.service=$1" | head -n 1; }

sql() { docker exec "$(container postgres)" psql -U postgres -d ac_load -tAc "$1"; }

# the container runs, and is healthy when it has a health check, within READY_SECONDS
ready() {
  local deadline=$((SECONDS + READY_SECONDS)) state
  while [ "$SECONDS" -lt "$deadline" ]; do
    state=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$1")
    case $state in "running " | "running healthy") return 0 ;; esac
    sleep 2
  done
  return 1
}

run() { # scenario, log
  REUSE_STACK=1 sh deploy/load/run.sh "$1" >"$LOAD_OUT/$2.log" 2>&1
}

echo "== the stack, and a first run with nothing stopped"
sh deploy/load/run.sh iot-smoke >"$LOAD_OUT/start.log" 2>&1
status=$?
result "all parts" "everything works before the first fault" "$status" "exit status $status"
[ "$status" -eq 0 ] || { tail -n 60 "$LOAD_OUT/start.log"; exit 1; }

for part in "${PARTS[@]}"; do
  id=$(container "$part")
  if [ -z "$id" ]; then
    result "$part" "the part runs" 1 "no container"
    continue
  fi
  echo "== $part: killed while in use, back after $DOWN_SECONDS s"
  run fault "fault-$part" &
  users=$!
  sleep 25 # k6 starts, and people work
  docker kill "$id" >/dev/null
  sleep "$DOWN_SECONDS"
  docker start "$id" >/dev/null
  ready "$id"
  result "$part" "starts again" $? "$(docker inspect --format '{{.State.Status}}' "$id")"
  wait "$users"
  status=$?
  grep -o 'confirmed job [0-9a-f-]*' "$LOAD_OUT/fault-$part.log" | cut -d' ' -f3 | sort -u >"$LOAD_OUT/jobs-$part.txt"
  confirmed=$(wc -l <"$LOAD_OUT/jobs-$part.txt" | tr -d ' ')
  result "$part" "every call ends within 35 s" "$status" "$confirmed maintenance requests confirmed"

  scenario=smoke
  case $part in mosquitto | iot-bridge | equipment-api | postgres) scenario=iot-smoke ;; esac
  run "$scenario" "after-$part"
  status=$?
  result "$part" "everything works again ($scenario)" "$status" "exit status $status"
  [ "$status" -eq 0 ] || tail -n 25 "$LOAD_OUT/after-$part.log"
done

echo "== what the API confirmed is still there"
for part in "${PARTS[@]}"; do
  [ -s "$LOAD_OUT/jobs-$part.txt" ] || { result "$part" "confirmed requests are kept" 1 "none was confirmed"; continue; }
  ids=$(sed "s/.*/'&'/" "$LOAD_OUT/jobs-$part.txt" | paste -sd, -)
  all=$(wc -l <"$LOAD_OUT/jobs-$part.txt" | tr -d ' ')
  kept=$(sql "select count(*) from maintenance.jobs where id in ($ids)")
  result "$part" "confirmed requests are kept" "$((all - kept))" "$kept of $all"
  deadline=$((SECONDS + PROJECTED_SECONDS))
  while known=$(sql "select count(*) from notify.ref_jobs where id in ($ids)"); [ "$known" != "$all" ] && [ "$SECONDS" -lt "$deadline" ]; do sleep 10; done
  result "$part" "confirmed requests reach the other services" "$((all - known))" "$known of $all"
done
dead=$(sql "select count(*) from platform.event_failures where dead_at is not null")
result "all parts" "no event was given up" "${dead:-1}" "$dead events"

if [ "$failed" -ne 0 ]; then
  docker ps -a --filter "label=com.docker.compose.project=ac-load" --format '{{.Names}} {{.Status}}'
  for service in $(docker ps -a --filter "label=com.docker.compose.project=ac-load" --format '{{.Names}}'); do
    echo "---- $service"; docker logs --tail 300 "$service" 2>&1
  done >"$LOAD_OUT/compose-logs.txt"
fi
exit "$failed"

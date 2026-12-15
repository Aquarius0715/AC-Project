#!/usr/bin/env bash
# Deploys a shared environment (DEC-93, DEC-94): the test environment on the lab server, or staging on the VPS (DEC-114,
# IR1050). AC_ENV names it (test by default, or staging); it is the compose project ac-AC_ENV, kept in ~/ac-AC_ENV, and
# its tags are AC_ENV<major>.<minor>.<patch>r<n>. Such a tag runs the workflow .github/workflows/deploy-test.yml on that
# server's self-hosted runner (label ac-AC_ENV): it checks the tag out, waits until the tag's commit is on main and its
# CI passed (deploy/test/ci_gate.py), and runs "AC_ENV=… deploy.sh deploy TAG" from that checkout, so the build and
# deploy logs show on the Actions tab. Below, ac-test stands for either.
#
# A deployment builds the tag's images one at a time, with the tag as the image tag (the images of the last KEEP
# deployed tags stay; untagged images go and the build cache is trimmed to CACHE_LIMIT); staging pulls them instead,
# built on GitHub by the workflow and pushed to GitHub Container Registry (IR1051). It then starts the compose
# project ac-test: compose.yaml with deploy/test/compose.test.yaml and deploy/test/compose.live.yaml on top and the
# server's environment file ~/ac-test/env (deploy/test/setup.sh writes it). The data are the fixture's accounts and
# the real devices at customer-a, on the real clock (DEC-96). They stay from one deployment to the next: a new
# migration is applied to them by the stack's migrate service (ALTERs, IR785), and the data is built again from the
# seed only when a migration the deployed tag had was edited or removed, or compose.live.yaml changed. A deployment
# that fails brings back the tag before it (a migration it applied stays: they only add).
#
# PostgreSQL 19 (IR886): the first deployment of a tag whose postgres service keeps its data in pgdata19 stops the
# stack and moves the data of pgdata18 into it with scripts/pg-upgrade.sh (dump and restore, row counts compared), then
# starts the whole stack. pgdata18 stays as it was: when the deployment fails, the tag before starts on it again and the
# new volume goes, so the next deployment moves the data again.
#
# Without downtime (DEC-111, IR855): after a tag with deploy/test/compose.rolling.yaml, a deployment starts the
# services that are not replaced one by one (the stores, Keycloak, migrate, the workers, the IoT bridge), then replaces
# the API services and the apps one container at a time in ROLLING's order: the new container starts next to the old
# one, the old one stops once the new one is healthy, and the apps' ports stay open on web-edge. The whole stack
# restarts instead when the data is built again from the seed, when a new migration says it breaks the code before it
# (-- migrate:breaking), and at the first deployment with the file.
#
#   deploy.sh deploy TAG   deploys the tag (the workflow; by hand, from a checkout that has the tag)
#   deploy.sh boot         after a reboot: the realm and the broker logins again, the stack, then the API services
#                          once Keycloak answers, as they load its token keys at start (IR419); the unit ac-test-boot
#                          runs it
#   deploy.sh status       the deployed tag, the last failures and the containers, and whether the broker reads this
#                          environment's logins
#   deploy.sh reset        the data again from the seed, on the deployed tag
#   deploy.sh compose ARGS docker compose ARGS with this environment's files and settings, on the deployed tag: the way
#                          to recreate or restart containers by hand (never a plain docker compose; IR1063), e.g.
#                          deploy.sh compose up -d iot-bridge; it holds the deployment lock while it runs, so follow
#                          logs with docker logs -f
#   deploy.sh publish TAG  builds the tag's images and pushes them to the registry (staging's images, on GitHub; IR1051)
#
# The tree is AC_TEST_REPO (the workflow's checkout), else the one the last deployment used. Everything runs inside
# main, which bash reads whole before it starts. The steps check their own results (|| return 1): bash ignores set -e
# inside a function called as a condition.
set -euo pipefail

ENVIRONMENT=${AC_ENV:-test}
case $ENVIRONMENT in
test | staging) ;;
*)
  echo "deploy.sh: AC_ENV is test or staging, not $ENVIRONMENT" >&2
  exit 2
  ;;
esac
ROOT=${AC_TEST_ROOT:-$HOME/ac-$ENVIRONMENT}
SETTINGS=${AC_TEST_ENV:-$ROOT/env} # the workflow passes the Environment's file (IR733); the boot unit and by hand: the server's
STATE=$ROOT/state
REPO=${AC_TEST_REPO:-$(cat "$STATE/repo" 2>/dev/null || echo "$ROOT/repo")}
PROJECT=ac-$ENVIRONMENT
# Keycloak runs as this user, who alone reads the realm it writes (0600: it holds the secrets, IR945)
KEYCLOAK_UID=$(id -u)
KEEP=3
# the build cache BuildKit may keep after a deployment (IR725): unbounded, it filled the lab server's disk with the
# nightly E2E builds; 20 GB keeps the layers of the next builds warm
CACHE_LIMIT=20GB
API_SERVICES=(gateway identity-api equipment-api maintenance-api billing-api energy-api)
MIGRATIONS=service/api/internal/migrations
LIVE=deploy/test/compose.live.yaml # this environment's data (DEC-96); a tag before it has none
LEFT_OUT=mock-fleet                # the profile compose.live.yaml moves the mock fleet's services to
MULTIHOST=deploy/test/compose.multihost.yaml # more than one address (IR651); a tag before it has none
STRIPE=stripe                      # the profile of the Stripe CLI, which forwards test-mode webhooks to the gateway
ROLLING_FILE=deploy/test/compose.rolling.yaml # replacing one container at a time (IR855); a tag before it has none
HTTPS_FILE=deploy/test/compose.https.yaml # https host names behind Cloudflare (staging, IR1052)
BROKER_LINK=deploy/test/compose.broker-link.yaml # the real broker through Cloudflare (staging, IR1052)
DEVICE_BROKER=deploy/test/compose.device-broker.yaml # the real nodes' own broker on the VPS (staging, IR1060)
EDGE=$ROOT/web-edge                # web-edge's nginx configuration, outside the checkout (its path changes with the runner)
# the stack's broker logins (docker/mosquitto/passwd.sh), outside the checkout: the tree is a runner's workspace, and a
# CI job checking it out again put the committed file back, which the broker read at its next start and then refused
# the bridge (2026-11-24)
BROKER_LOGINS=$ROOT/mosquitto
# replaced one container at a time, in this order: the domain services before the gateway that calls them, the gateway
# before the apps; the apps are behind web-edge
ROLLING=(identity-api equipment-api maintenance-api billing-api energy-api gateway
  customer-web-api partner-web-api technician-web-api admin-web-api portal-web)
WEB_APPS=(customer-web-api partner-web-api technician-web-api admin-web-api portal-web)
# the services web-edge sends requests to: the apps, and the gateway for the iOS apps (/v1/ only, DEC-112)
EDGE_SERVICES=("${WEB_APPS[@]}" gateway)
BREAKING_MARKER='-- migrate:breaking' # a migration the code before it cannot run on (internal/migrate, IR855)
PG_FROM=${PROJECT}_pgdata18 # the PostgreSQL 18 data, and the volume of 19 that scripts/pg-upgrade.sh fills (IR886)
PG_TO=pgdata19
PG_MOVED=0
REGISTRY=ghcr.io/aquarius0715 # staging's images (IR1051): the workflow pushes them, the VPS pulls them

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

on_actions() { [ "${GITHUB_ACTIONS:-}" = true ]; }

state() { cat "$STATE/$1" 2>/dev/null || true; }

# one value of the environment file, without its quotes; the file is never sourced (the broker password is the
# person's own and may hold any character)
setting() { sed -n "s/^$1=//p" "$SETTINGS" | tail -n 1 | sed -e "s/^'\(.*\)'$/\1/" -e 's/^"\(.*\)"$/\1/'; }

# the issuers the APIs accept when Keycloak answers on several addresses: the tokens of a sign-in name the address it
# started on, so Keycloak's own URL and the same URL on each host of PUBLIC_HOSTS (IR651)
issuers() {
  local url list host
  url=$(setting KEYCLOAK_URL)
  list="$url/realms/ac"
  for host in $(setting PUBLIC_HOSTS | tr ',' ' '); do
    list+=",$(printf '%s' "$url" | sed -E "s#^(https?://)[^:/]+#\1$host#")/realms/ac"
  done
  printf '%s' "$list"
}

# Stripe test mode (DEC-68, IR828): on when the environment file sets STRIPE_SECRET_KEY. The lab server is not reachable
# from the internet, so Stripe's events come through the Stripe CLI of the stripe profile, which forwards them to the
# gateway; the billing service then talks to api.stripe.com, and the customer app's Pay opens Stripe Checkout, unless
# the file sets STRIPE_API_BASE or PAYMENT_PROVIDER itself.
stripe_on() { [ -n "$(setting STRIPE_SECRET_KEY)" ]; }

# a key without its webhook secret would take payments nothing confirms: billing refuses to start, so say why first
stripe_settings() {
  if stripe_on && [ -z "$(setting STRIPE_WEBHOOK_SECRET)" ]; then
    log "STRIPE_SECRET_KEY is set without STRIPE_WEBHOOK_SECRET: take it from the Stripe CLI (listen --print-secret)"
    return 1
  fi
}

# compose for the tag $1, on the tree, with this environment's data on the real clock. When the environment file lists
# PUBLIC_HOSTS the stack answers on each of those addresses (IR651): Keycloak takes its host from the request behind an
# nginx that checks it, and the APIs accept the tokens of a sign-in on any of those addresses.
compose() {
  local tag=$1 files=(-f "$REPO/compose.yaml" -f "$REPO/deploy/test/compose.test.yaml")
  local env=(IMAGE_TAG="$tag" DEMO_CLOCK_START=now WEB_EDGE_DIR="$EDGE" MOSQUITTO_PASSWD_DIR="$BROKER_LOGINS"
    KEYCLOAK_UID="$KEYCLOAK_UID")
  local profiles=(--profile full --profile iot)
  shift
  if stripe_on; then
    profiles+=(--profile "$STRIPE")
    [ -n "$(setting STRIPE_API_BASE)" ] || env+=(STRIPE_API_BASE=https://api.stripe.com)
    [ -n "$(setting PAYMENT_PROVIDER)" ] || env+=(PAYMENT_PROVIDER=stripe)
  fi
  if [ -f "$REPO/$LIVE" ]; then
    files+=(-f "$REPO/$LIVE")
  fi
  if [ -n "$(setting PUBLIC_HOSTS)" ] && [ -f "$REPO/$MULTIHOST" ]; then
    files+=(-f "$REPO/$MULTIHOST")
    env+=(API_OIDC_ISSUER="$(issuers)")
  fi
  if [ -f "$REPO/$ROLLING_FILE" ]; then
    files+=(-f "$REPO/$ROLLING_FILE")
  fi
  if [[ "$(setting KEYCLOAK_URL)" == https://* ]] && [ -f "$REPO/$HTTPS_FILE" ]; then
    files+=(-f "$REPO/$HTTPS_FILE")
  fi
  # the nodes connect to staging's own broker (IR1060), with the certificates of device-certs.sh, which runs as this
  # user to read them; else, with its service token only, the lab's broker through Cloudflare: setup.sh lets the token
  # come later, and the bridge waits for its broker meanwhile
  if [ -n "$(setting DEVICE_BROKER_HOST)" ] && [ -f "$REPO/$DEVICE_BROKER" ]; then
    files+=(-f "$REPO/$DEVICE_BROKER")
    env+=(DEVICE_BROKER_DIR="$ROOT/device-ca/broker" DEVICE_BROKER_USER="$(id -u):$(id -g)")
  elif [ -n "$(setting REAL_MQTT_ACCESS_HOST)" ] && [ -n "$(setting REAL_MQTT_ACCESS_ID)" ] && [ -f "$REPO/$BROKER_LINK" ]; then
    files+=(-f "$REPO/$BROKER_LINK")
  fi
  env "${env[@]}" docker compose -p "$PROJECT" --progress plain --env-file "$SETTINGS" \
    "${files[@]}" "${profiles[@]}" "$@"
}

checkout() { git -C "$REPO" checkout --quiet --force --detach "refs/tags/$1"; }

# a step of the deployment: a group of its own on the Actions tab, and the step a failure names
STEP=
step() {
  end_step
  STEP=$1
  if on_actions; then
    echo "::group::$1"
  else
    log "$1"
  fi
}
end_step() {
  if [ -n "$STEP" ] && on_actions; then
    echo "::endgroup::"
  fi
}

# the portal's address (IR791): the environment file's, or, in a file from before the portal, the customer app's host
# on PORTAL_WEB_PORT (3204 by default, as compose.test.yaml and compose.rolling.yaml publish it; IR857)
portal_url() {
  local url port
  url=$(setting PORTAL_WEB_URL)
  if [ -z "$url" ]; then
    port=$(setting PORTAL_WEB_PORT)
    url=$(setting CUSTOMER_WEB_URL | sed -E "s#^(https?://[^:/]+)(:[0-9]+)?#\1:${port:-3204}#")
  fi
  printf '%s' "$url"
}

# the HTTP status of the address $1 people open, whose port on this server is $2. An https address is Cloudflare's
# (staging, IR1052), behind Access, which would answer for the app: it is asked on its port here instead, with the host
# and the scheme the tunnel passes on.
probe() {
  local url=$1 port=$2 rest host path=/ address
  case $url in
  https://*)
    rest=${url#https://} host=${url#https://}
    host=${host%%/*}
    [[ "$rest" != */* ]] || path=/${rest#*/}
    address=$(setting PUBLISH_ADDR)
    [ -n "$address" ] && [ "$address" != 0.0.0.0 ] || address=127.0.0.1
    curl -s -o /dev/null --max-time 10 -w '%{http_code}' -H "Host: $host" -H 'X-Forwarded-Proto: https' \
      "http://$address:$port$path"
    ;;
  *) curl -s -o /dev/null --max-time 10 -w '%{http_code}' "$url" ;;
  esac
}

# a port of the environment file, or compose's default
port_of() {
  local value
  value=$(setting "$1")
  printf '%s' "${value:-$2}"
}

# the apps and the identity provider answer on the addresses people open, within $1 seconds
ready() {
  local deadline=$((SECONDS + $1)) entry url port
  for entry in "$(setting KEYCLOAK_URL)/realms/ac/.well-known/openid-configuration $(port_of KEYCLOAK_PORT 8081)" \
    "$(setting CUSTOMER_WEB_URL)/login $(port_of CUSTOMER_WEB_PORT 3000)" \
    "$(setting PARTNER_WEB_URL)/login $(port_of PARTNER_WEB_PORT 3001)" \
    "$(setting TECHNICIAN_WEB_URL)/login $(port_of TECHNICIAN_WEB_PORT 3002)" \
    "$(setting ADMIN_WEB_URL)/login $(port_of ADMIN_WEB_PORT 3003)" "$(portal_url) $(port_of PORTAL_WEB_PORT 3204)"; do
    url=${entry% *} port=${entry##* }
    # /login of an app answers 307 to the identity provider (IR790): up is any answer below 400
    until code=$(probe "$url" "$port") && [ "$code" -ge 200 ] && [ "$code" -lt 400 ]; do
      if [ "$SECONDS" -ge "$deadline" ]; then
        log "not ready: $url"
        return 1
      fi
      sleep 5
    done
    log "ready: $url"
  done
}

# the services of the tag $1 that build an image, one line "service image" per image
built_images() {
  compose "$1" config --format json | python3 -c '
import json, sys
seen = set()
for name, service in sorted(json.load(sys.stdin)["services"].items()):
    image = service.get("image")
    if "build" in service and image not in seen:
        seen.add(image)
        print(name, image)
'
}

# where staging's images come from: GitHub Container Registry, unless the environment file names IMAGE_REGISTRY
registry() {
  local value
  value=$(setting IMAGE_REGISTRY)
  printf '%s' "${value:-$REGISTRY}"
}

# the images of the tag $1: staging pulls them (fetch), the test environment builds them (build_here)
build() {
  if [ "$ENVIRONMENT" = staging ]; then
    fetch "$1"
  else
    build_here "$1"
  fi
}

# builds the images of the tag $1 here, one at a time: the server serves other projects too, and the four Next.js builds
# at once need several GB
build_here() {
  local tag=$1 list line lines total i=0
  list=$(built_images "$tag") || return 1
  mapfile -t lines <<<"$list"
  total=${#lines[@]}
  for line in "${lines[@]}"; do
    i=$((i + 1))
    step "building the images ($i/$total): ${line%% *}"
    compose "$tag" build "${line%% *}" || return 1
  done
}

# pulls the images of the tag $1 from the registry (IR1051): the staging VPS is too small to build them (3 GB), so the
# workflow builds them on GitHub with "deploy.sh publish" and pushes them there. Each keeps its local name only, as a
# build here leaves it, so prune finds it; an image that is here already is not pulled again (a reset, a deployment of
# the same tag again).
fetch() {
  local tag=$1 list line lines image remote total i=0
  list=$(built_images "$tag") || return 1
  mapfile -t lines <<<"$list"
  total=${#lines[@]}
  for line in "${lines[@]}"; do
    i=$((i + 1))
    image=${line#* } remote="$(registry)/${line#* }"
    step "pulling the images ($i/$total): ${line%% *}"
    if docker image inspect "$image" >/dev/null 2>&1; then
      log "$image is here already"
      continue
    fi
    retry docker pull "$remote" || return 1
    docker tag "$remote" "$image" || return 1
    docker image rm "$remote" >/dev/null || return 1 # the name only: the local name keeps the image
  done
}

# builds the images of the tag $1 and pushes them to the registry, for staging to pull (IR1051); the workflow runs it on
# a GitHub-hosted runner, signed in to the registry, with an environment file that holds only what compose requires
publish() {
  local tag=$1 list line lines remote
  checkout "$tag" || return 1
  build_here "$tag" || return 1
  list=$(built_images "$tag") || return 1
  mapfile -t lines <<<"$list"
  for line in "${lines[@]}"; do
    remote="$(registry)/${line#* }"
    step "pushing $remote"
    docker tag "${line#* }" "$remote" || return 1
    retry docker push "$remote" || return 1
  done
  end_step
}

# runs "$@" up to four times, 10, 20 and 30 seconds apart. GitHub Container Registry refuses the first push of an image
# it has no package for yet ("denied"), once the layers are up and the package is made (IR1053), and staging's VPS
# loses a TLS handshake to a registry now and then (IR1054); the same push or pull goes through a moment later.
retry() {
  local tries
  for tries in 1 2 3 4; do
    "$@" && return 0
    [[ $tries == 4 ]] || sleep $((tries * 10))
  done
  return 1
}

# the directories outside the checkout that compose mounts (the broker logins, web-edge's configuration), written into
# the server's environment file as well, so that a docker compose run by hand with that file mounts the same ones
# instead of the tree's committed broker logins (IR1063). The file the workflow writes from a secret (IR733) is the
# job's own and stays as it is.
pin_settings() {
  local key value
  [ "$SETTINGS" = "$ROOT/env" ] || return 0
  for key in MOSQUITTO_PASSWD_DIR WEB_EDGE_DIR; do
    case $key in
    MOSQUITTO_PASSWD_DIR) value=$BROKER_LOGINS ;;
    *) value=$EDGE ;;
    esac
    [ "$(setting "$key")" != "$value" ] || continue
    (umask 077 && { grep -v "^$key=" "$SETTINGS" || true; } >"$SETTINGS.new") || return 1
    printf '%s=%s\n' "$key" "$value" >>"$SETTINGS.new" || return 1
    mv -f "$SETTINGS.new" "$SETTINGS" || return 1
  done
}

# the realm with this environment's URLs and client secrets, and the stack's own broker logins in BROKER_LOGINS (a tag
# before it writes them into the tree, where its compose.yaml mounts them from). LOGINS_CHANGED is 1 when the logins
# were written again: the running broker read the file before (broker_logins).
LOGINS_CHANGED=0
prepare() {
  local keys result=0 before
  pin_settings || return 1
  python3 "$REPO/deploy/test/realm.py" "$REPO/docker/keycloak/realm-ac.json" "$ROOT/realm-ac.json" "$SETTINGS" ||
    return 1
  before=$(cat "$BROKER_LOGINS/passwd" 2>/dev/null || true)
  keys=$(mktemp) || return 1
  grep -E '^MQTT_(DEVICE_SIM|IOT_BRIDGE)_KEY=' "$SETTINGS" >"$keys" &&
    ENV_FILE=$keys MOSQUITTO_PASSWD_DIR=$BROKER_LOGINS sh "$REPO/docker/mosquitto/passwd.sh" >/dev/null || result=1
  rm -f "$keys"
  if [ "$(cat "$BROKER_LOGINS/passwd" 2>/dev/null || true)" != "$before" ]; then
    LOGINS_CHANGED=1
  fi
  return "$result"
}

# the broker restarts when prepare wrote its logins again: it reads them only at its start, and Docker started it at
# the boot before this script, or a deployment found it running; the bridge and the simulated modules connect again
broker_logins() {
  local tag=$1
  [ "$LOGINS_CHANGED" = 1 ] || return 0
  [ -n "$(containers mosquitto)" ] || return 0
  log "the broker logins changed: restarting the broker"
  compose "$tag" restart mosquitto || return 1
  LOGINS_CHANGED=0
}

# removes the containers of the services this environment leaves out (the mock fleet's, and the Stripe CLI when Stripe
# is off): compose keeps a container whose service left the active profiles, even when it removes orphans
leave_out() {
  local tag=$1 all active service out=()
  all=$(compose "$tag" --profile "$LEFT_OUT" --profile "$STRIPE" config --services) || return 1
  active=$(compose "$tag" config --services) || return 1
  for service in $all; do
    grep -qxF "$service" <<<"$active" || out+=("$service")
  done
  if [ "${#out[@]}" -gt 0 ]; then
    compose "$tag" rm --stop --force "${out[@]}" || return 1
  fi
}

# whether the tag $1 keeps its data in PostgreSQL 19's volume while only 18's has data (IR886)
pg_moves() {
  docker volume inspect "$PG_FROM" >/dev/null 2>&1 || return 1
  ! docker volume inspect "${PROJECT}_$PG_TO" >/dev/null 2>&1 || return 1
  compose "$1" config --volumes | grep -qxF "$PG_TO"
}

# checks out the tag $1, builds and starts it; $2 is 1 when the data is built again from the seed, $3 is 1 when the
# services are replaced one container at a time
deploy() {
  local tag=$1 fresh=$2 rolling=${3:-0}
  step "checking out $tag"
  stripe_settings || return 1
  checkout "$tag" || return 1
  step "writing the realm and the broker logins"
  prepare || return 1
  build "$tag" || return 1
  step "pulling the images that are not built here"
  retry compose "$tag" pull --ignore-buildable --policy missing --quiet || return 1
  step "removing the services this environment leaves out"
  leave_out "$tag" || return 1
  if [ "$fresh" != 1 ] && pg_moves "$tag"; then
    step "moving the data to PostgreSQL 19 (the whole stack stops)"
    compose "$tag" stop || return 1
    PG_MOVED=1
    bash "$REPO/scripts/pg-upgrade.sh" "$PROJECT" "$(compose "$tag" config --images | grep '^postgres:')" || return 1
    rolling=0
  fi
  if [ "$fresh" = 1 ]; then
    step "removing the data"
    compose "$tag" down --volumes --remove-orphans || return 1
  fi
  start "$tag" "$rolling" || return 1
  broker_logins "$tag" || return 1
  step "waiting for the apps and Keycloak"
  ready 900 || return 1
  end_step
  STEP=
}

# Keycloak's data volume belongs to the user Keycloak runs as (KEYCLOAK_UID, IR945): a volume the image's own user
# (1000) filled before is handed over once, in group 0 as the image's files are
keycloak_data() {
  local tag=$1
  [ "$KEYCLOAK_UID" != 1000 ] || return 0
  # but for import, where the realm file is mounted read-only (IR981); the image has no find
  # shellcheck disable=SC2016 # the container's shell expands it
  compose "$tag" run --rm --no-deps --user 0 --entrypoint sh keycloak -c '
    chown "$1:0" /opt/keycloak/data || exit 1
    for entry in /opt/keycloak/data/*; do
      case $entry in */import | */"*") continue ;; esac
      chown -R "$1:0" "$entry" || exit 1
    done' sh "$KEYCLOAK_UID"
}

# The session store keeps the sessions when a deployment replaces it (IR1038): the running Valkey saves them, and one
# from before its volume hands the saved file over to the volume, which the new container reads at its start. Before
# IR1038 a new Valkey image signed everybody out.
valkey_data() {
  local tag=$1 old volume image password
  old=$(docker ps -q --no-trunc --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=valkey" | head -n 1)
  [ -n "$old" ] || return 0
  password=$(setting VALKEY_PASSWORD)
  docker exec "$old" valkey-cli --no-auth-warning -a "${password:-local-valkey-only}" SAVE >/dev/null || return 1
  volume="${PROJECT}_valkey-data"
  [ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$old")" != "$volume" ] || return 0
  compose "$tag" config --volumes | grep -qxF valkey-data || return 0
  image=$(docker inspect -f '{{.Config.Image}}' "$old") || return 1
  docker volume create --label "com.docker.compose.project=$PROJECT" --label com.docker.compose.volume=valkey-data \
    "$volume" >/dev/null || return 1
  docker cp "$old:/data/dump.rdb" - | docker run --rm -i --user 0 --network none --entrypoint sh -v "$volume:/data" \
    "$image" -c 'tar -x -C /data && chown 999:999 /data/dump.rdb' || return 1
  log "the sessions are handed over to the volume $volume"
}

# starts the tag $1 from its checkout: the whole stack at once, or, when $2 is 1, the services that are not replaced
# and then each of ROLLING one container at a time (IR855)
start() {
  local tag=$1 rolling=$2 others
  edge_files "$tag" || return 1
  keycloak_data "$tag" || return 1
  valkey_data "$tag" || return 1
  if [ "$rolling" != 1 ]; then
    step "starting the stack"
    compose "$tag" up -d --remove-orphans || return 1
    edge_reload || return 1
    return 0
  fi
  others=$(compose "$tag" config --services | grep -vxF -f <(printf '%s\n' "${ROLLING[@]}")) || return 1
  step "starting the services that are not replaced one by one (the stores, migrate, the workers)"
  # --no-deps: the replaced services stay as they are; the started ones still wait for each other (migrate first)
  # shellcheck disable=SC2086 # one word per service
  compose "$tag" up -d --remove-orphans --no-deps $others || return 1
  edge_reload || return 1
  local service
  for service in "${ROLLING[@]}"; do
    step "replacing $service"
    roll "$tag" "$service" || return 1
  done
}

# the containers of the service $1, by ID
containers() {
  docker ps -aq --no-trunc --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=$1"
}

# whether the service $1 is behind web-edge (an app, or the gateway)
is_app() { grep -qxF -e "$1" <<<"$(printf '%s\n' "${EDGE_SERVICES[@]}")"; }

# web-edge's configuration for the tag $1: its nginx file, and the upstreams by service name. A tag without
# compose.rolling.yaml has no web-edge.
edge_files() {
  [ -f "$REPO/$ROLLING_FILE" ] || return 0
  install -d -m 755 "$EDGE" || return 1
  install -m 644 "$REPO/deploy/test/web-edge.conf" "$EDGE/edge.conf" || return 1
  upstreams
}

# writes the upstreams: each app by its service name, which Docker's DNS gives every container of; with $1 and the
# container IDs $2, the app $1 by those containers alone (the old ones while the new one starts, then the new one while
# the old ones stop), so no request reaches a container that is not ready or about to stop
upstreams() {
  local app id servers port
  for app in "${EDGE_SERVICES[@]}"; do
    port=3000
    [ "$app" = gateway ] && port=8080
    servers="server $app:$port resolve; "
    if [ "$app" = "${1:-}" ]; then
      servers=
      for id in $2; do
        servers+="server $(docker inspect -f '{{.Name}}' "$id" | sed 's#^/##'):$port resolve; "
      done
    fi
    printf 'upstream %s-pool { zone %s-pool 64k; %s}\n' "$app" "$app" "$servers"
  done >"$EDGE/00-upstreams.conf.new" || return 1
  mv "$EDGE/00-upstreams.conf.new" "$EDGE/00-upstreams.conf"
}

# web-edge reads its configuration again; the requests in flight finish on the old worker processes, which this waits
# for (up to a minute), so that the containers they reach may stop. Nothing to do without web-edge.
edge_reload() {
  local id deadline=$((SECONDS + 60))
  id=$(containers web-edge | head -n 1)
  [ -n "$id" ] || return 0
  docker exec "$id" nginx -t -q || return 1
  docker exec "$id" nginx -s reload || return 1
  sleep 1
  # grep reads all of ps (no -q): under pipefail an early exit would fail ps on SIGPIPE
  while docker exec "$id" ps | grep -F 'worker process is shutting down' >/dev/null; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      log "web-edge: old worker processes still serve after a minute; going on"
      return 0
    fi
    sleep 1
  done
}

# whether every container of $1 (IDs, one per line) is healthy within $2 seconds
healthy() {
  local deadline=$((SECONDS + $2)) id state
  for id in $1; do
    until state=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id") &&
      { [ "$state" = healthy ] || [ "$state" = running ]; }; do
      if [ "$state" = unhealthy ] || [ "$state" = exited ] || [ "$SECONDS" -ge "$deadline" ]; then
        log "not healthy ($state): $(docker inspect -f '{{.Name}}' "$id")"
        docker logs --tail 40 "$id" 2>&1 || true
        return 1
      fi
      sleep 2
    done
  done
}

# replaces the containers of the service $1 for the tag $2 one at a time: the new container starts next to the old
# ones, and they stop when it is healthy (a Go service finishes its requests in flight; an app's are sent to the new
# container first). A service whose containers already run this configuration is left alone (the way back to a tag
# that did not change it); a new container that is not healthy is removed and the old ones keep serving.
roll() {
  local tag=$1 service=$2 want old new count
  want=$(compose "$tag" config --hash "$service" | awk '{ print $2 }') || return 1
  old=$(containers "$service")
  if [ -n "$old" ] && [ "$(xargs docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' <<<"$old" |
    sort -u)" = "$want" ]; then
    log "$service: already this configuration"
    return 0
  fi
  count=$(grep -c . <<<"$old")
  if [ -n "$old" ] && is_app "$service"; then
    { upstreams "$service" "$old" && edge_reload; } || return 1
  fi
  compose "$tag" up -d --no-deps --no-recreate --scale "$service=$((count + 1))" "$service" || return 1
  new=$(containers "$service" | grep -vxF -f <(printf '%s\n' "$old"))
  if [ -z "$new" ] || ! healthy "$new" 300; then
    log "$service: the new container is not healthy; the old one keeps serving"
    [ -z "$new" ] || xargs docker rm -f <<<"$new" >/dev/null
    is_app "$service" && upstreams && edge_reload
    return 1
  fi
  if [ -n "$old" ]; then
    if is_app "$service"; then
      { upstreams "$service" "$new" && edge_reload; } || return 1
    fi
    { xargs docker stop -t 30 <<<"$old" >/dev/null && xargs docker rm <<<"$old" >/dev/null; } || return 1
  fi
  if is_app "$service"; then
    { upstreams && edge_reload; } || return 1
  fi
  log "$service: replaced by $(docker inspect -f '{{.Name}}' "$new" | sed 's#^/##')"
}

# whether the tag $2 can follow the deployed tag $1 one container at a time: $1 has compose.rolling.yaml (web-edge holds
# the ports) and no migration $2 adds says it breaks the code before it
rolls_after() {
  local path
  [ -n "$1" ] && git -C "$REPO" rev-parse --quiet --verify "refs/tags/$1:$ROLLING_FILE" >/dev/null || return 1
  while read -r path; do
    case $path in *.sql) ;; *) continue ;; esac
    git -C "$REPO" rev-parse --quiet --verify "refs/tags/$1:$path" >/dev/null && continue
    if grep -qF -e "$BREAKING_MARKER" <<<"$(git -C "$REPO" show "refs/tags/$2:$path")"; then
      log "$path says it breaks the code before it: the whole stack restarts"
      return 1
    fi
  done < <(git -C "$REPO" ls-tree -r --name-only "refs/tags/$2" -- "$MIGRATIONS")
  return 0
}

# keeps the images of the last KEEP deployed tags, for a quick way back; then removes the untagged images (the
# replaced builds) and trims the build cache to CACHE_LIMIT (IR725). The host's untagged images that no container uses
# and the build cache go; tagged images, of this project or another, and every volume stay. A clean-up that fails
# does not fail the deployment
prune() {
  local keep image
  printf '%s\n' "$1" >>"$STATE/history"
  keep=$(tail -n "$KEEP" "$STATE/history")
  for image in $(docker image ls --format '{{.Repository}}:{{.Tag}}'); do
    case $image in
    ac-*:"$ENVIRONMENT"[0-9]*) grep -qxF "${image##*:}" <<<"$keep" || docker image rm "$image" >/dev/null 2>&1 || true ;;
    esac
  done
  docker image prune -f >/dev/null 2>&1 || true
  docker builder prune -f --max-used-space "$CACHE_LIMIT" >/dev/null 2>&1 || true
}

# this environment's data settings at the tag $1 (compose.live.yaml)
data_of() {
  git -C "$REPO" rev-parse --quiet --verify "refs/tags/$1:$LIVE" || echo none
}

# whether every migration of the tag $1 is, byte for byte, in the tag $2: a new migration is applied to the data, but a
# migration that was applied and then edited or removed cannot be, so the data must be built again (IR785)
migrations_kept() {
  local blob path
  while read -r _ _ blob path; do
    case $path in *.sql) ;; *) continue ;; esac # the Go file next to them is no migration
    [ "$(git -C "$REPO" rev-parse --quiet --verify "refs/tags/$2:$path" || true)" = "$blob" ] || return 1
  done < <(git -C "$REPO" ls-tree -r "refs/tags/$1" -- "$MIGRATIONS")
  return 0
}

# deploys the tag $1: from the seed again when what the data are built from changed since the deployed tag; back to
# that tag when it fails. A deployment that works leaves the tree and this script for the boot unit.
release() {
  local tag=$1 data fresh=0 previous rolling=0 back=0
  if ! git -C "$REPO" rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then
    log "$tag is not a tag of $REPO"
    return 1
  fi
  data=$(data_of "$tag") || return 1
  previous=$(state deployed)
  # state data holds the data settings; a record from before IR785 has the migrations' hash on the line before
  if [ -n "$previous" ] && { [ "$(state data | tail -n 1)" != "$data" ] || ! migrations_kept "$previous" "$tag"; }; then
    fresh=1
    log "$tag: a migration of $previous was changed, or the data settings changed; the data is built again from the seed"
  fi
  if [ "$fresh" = 0 ] && rolls_after "$previous" "$tag"; then
    rolling=1
  fi
  log "deploying $tag ($(git -C "$REPO" rev-parse --short "refs/tags/$tag^{commit}")) after ${previous:-nothing}$(
    [ "$rolling" = 1 ] && printf ', one container at a time' || printf ', the whole stack')"
  if deploy "$tag" "$fresh" "$rolling"; then # each step returns its own failure
    printf '%s\n' "$tag" >"$STATE/deployed"
    printf '%s\n' "$data" >"$STATE/data"
    rm -f "$STATE/schema" # the migrations alone, the record before DEC-96
    printf '%s\n' "$REPO" >"$STATE/repo"
    install -m 700 "$REPO/deploy/test/deploy.sh" "$ROOT/deploy.sh"
    prune "$tag"
    log "$tag is live: $(setting CUSTOMER_WEB_URL)"
    return 0
  fi
  end_step
  printf '%s\n' "$tag" >>"$STATE/failures"
  if on_actions; then
    echo "::error::$tag failed while $STEP${previous:+; back to $previous}"
  fi
  log "$tag failed while $STEP"
  if [ -n "$previous" ]; then
    # one container at a time again when the failed tag ran with web-edge and the tag before it has it too
    [ -f "$REPO/$ROLLING_FILE" ] && git -C "$REPO" rev-parse --quiet --verify "refs/tags/$previous:$ROLLING_FILE" \
      >/dev/null && [ "$PG_MOVED" = 0 ] && back=1
    log "back to $previous"
    { checkout "$previous" && prepare && start "$previous" "$back" && broker_logins "$previous"; } ||
      log "$previous did not start again"
    if [ "$PG_MOVED" = 1 ] && docker volume inspect "${PROJECT}_$PG_TO" >/dev/null 2>&1; then
      # the tag before runs on PostgreSQL 18's data; the next deployment moves the data again, with what it wrote
      if docker volume rm "${PROJECT}_$PG_TO" >/dev/null; then
        log "removed ${PROJECT}_$PG_TO"
      else
        log "${PROJECT}_$PG_TO is still there: remove it by hand before the next deployment"
      fi
    fi
    end_step
  fi
  return 1
}

# after a reboot: the realm and the broker logins from the environment file (the tree may have been checked out again
# since the deployment), the stack again, then the API services once Keycloak answers
boot() {
  local deployed
  deployed=$(state deployed)
  if [ -z "$deployed" ]; then
    return 0
  fi
  log "after the boot: starting $deployed"
  checkout "$deployed" || return 1
  prepare || return 1
  edge_files "$deployed" || return 1
  compose "$deployed" up -d --remove-orphans || return 1
  broker_logins "$deployed" || return 1
  ready 900 || return 1
  compose "$deployed" restart "${API_SERVICES[@]}" || return 1
}

status() {
  echo "deployed: $(state deployed) (since $(stat -c %y "$STATE/deployed" 2>/dev/null || echo never)), from $REPO"
  if [ -s "$STATE/failures" ]; then
    echo "failed: $(tail -n 5 "$STATE/failures" | tr '\n' ' ')"
  fi
  if [ -n "$(state deployed)" ]; then
    compose "$(state deployed)" ps --format 'table {{.Service}}\t{{.Status}}'
    broker_mount_checked || true
  fi
}

# the broker reads the logins of BROKER_LOGINS: a broker that docker compose started without this script reads the
# committed file of the tree, which has none of this environment's keys, and refuses the IoT bridge, which then takes
# no reading of the real devices either (IR1063)
broker_mount_checked() {
  local id source
  id=$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" \
    --filter label=com.docker.compose.service=mosquitto)
  [ -n "$id" ] || return 0
  source=$(docker inspect "$id" \
    --format '{{range .Mounts}}{{if eq .Destination "/mosquitto/config/passwd"}}{{.Source}}{{end}}{{end}}')
  if [ "$source" != "$BROKER_LOGINS/passwd" ]; then
    echo "the broker reads ${source:-no password file}, not $BROKER_LOGINS/passwd: it was started without deploy.sh" \
      "and refuses the IoT bridge; run deploy.sh boot" >&2
    return 1
  fi
}

# docker compose with this environment's files and settings, on the deployed tag (the tree may have been checked out
# again since the deployment): the one way to start, stop or recreate its containers by hand. A plain docker compose
# misses the settings deploy.sh adds (IMAGE_TAG, MOSQUITTO_PASSWD_DIR, …) and the files on top of compose.yaml.
compose_by_hand() {
  local deployed
  deployed=$(state deployed)
  if [ -z "$deployed" ]; then
    echo "nothing is deployed yet" >&2
    return 1
  fi
  # a CI job of the runner may be using the tree: it is checked out only when it is not on the tag already
  if [ "$(git -C "$REPO" rev-parse HEAD)" != "$(git -C "$REPO" rev-parse "refs/tags/$deployed^{commit}")" ]; then
    checkout "$deployed" || return 1
  fi
  prepare || return 1
  edge_files "$deployed" || return 1
  compose "$deployed" "$@" || return 1
  broker_logins "$deployed"
}

main() {
  install -d -m 700 "$STATE"
  exec 9>"$STATE/lock"
  if ! flock -w 7200 9; then # one deployment at a time; the boot unit waits for one in progress
    log "another deployment held the lock for two hours"
    return 1
  fi
  case "${1:-}" in
  deploy)
    if [ -z "${2:-}" ]; then
      echo "usage: deploy.sh deploy TAG" >&2
      return 2
    fi
    git -C "$REPO" fetch --quiet --force --tags origin 2>/dev/null || true # the workflow's checkout has them already
    release "$2"
    ;;
  publish)
    if [ -z "${2:-}" ]; then
      echo "usage: deploy.sh publish TAG" >&2
      return 2
    fi
    publish "$2"
    ;;
  boot) boot ;;
  status) status ;;
  compose)
    shift
    compose_by_hand "$@"
    ;;
  reset)
    if [ -z "$(state deployed)" ]; then
      echo "nothing is deployed yet" >&2
      return 1
    fi
    log "$(state deployed): the data again from the seed"
    deploy "$(state deployed)" 1
    ;;
  *)
    echo "usage: deploy.sh deploy TAG | publish TAG | boot | status | reset | compose ARGS…" >&2
    return 2
    ;;
  esac
}

main "$@"
exit

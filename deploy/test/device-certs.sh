#!/usr/bin/env bash
# Staging's device broker (IR1060): its device CA, the broker's certificate and each node's. Run on the VPS, from a
# checkout of the repository, as the user who owns staging (deploy/test/staging.md §5, docs/02-design/device-firmware.md
# §9). Everything stays in ~/ac-staging/device-ca (this user only): the CA's key never leaves it.
#
#   device-certs.sh init mqtt.<domain>   the CA, the broker's certificate for that host name and the bridge's login;
#                                        it points the environment file at the device broker (a deployment applies it)
#   device-certs.sh issue NODE           a node's certificate and key, as nodes/NODE/device_tls.h for its firmware
#   device-certs.sh revoke NODE          the node can no longer connect (the broker restarts with the new list)
#   device-certs.sh list                 the certificates and their state
#
# The broker's certificate is valid 5 years, a node's 5 years, the CA 10 years, and the list of revoked certificates
# 10 years: the broker refuses every node once that list has expired, so it is written again at each revoke.
set -euo pipefail

ENVIRONMENT=${AC_ENV:-staging}
ROOT=${AC_TEST_ROOT:-$HOME/ac-$ENVIRONMENT}
SETTINGS=$ROOT/env
DIR=$ROOT/device-ca
CA=$DIR/ca         # the CA's key and its register: never mounted anywhere
BROKER=$DIR/broker # what the broker reads (compose.device-broker.yaml mounts it)
NODES=$DIR/nodes   # each node's key and certificate, and the header for its firmware
REPO=$(cd "$(dirname "$0")/../.." && pwd)
BRIDGE_USER=iot-bridge
DAYS=1825

fail() {
  echo "device-certs: $*" >&2
  exit 1
}

usage() {
  sed -n '7,11p' "$0" | sed 's/^# *//' >&2
  exit 2
}

command -v openssl >/dev/null || fail "openssl is needed"
umask 077

# the register of openssl ca: every certificate this CA signed, and which are revoked
config() {
  cat <<EOF
[ca]
default_ca = device_ca
[device_ca]
dir = $CA
database = \$dir/index.txt
serial = \$dir/serial
crlnumber = \$dir/crlnumber
new_certs_dir = \$dir/issued
certificate = \$dir/ca.crt
private_key = \$dir/ca.key
default_md = sha256
default_days = $DAYS
default_crl_days = 3650
policy = by_name
unique_subject = yes
copy_extensions = none
[by_name]
commonName = supplied
[node]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = clientAuth
[broker]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = DNS:\${ENV::DEVICE_BROKER_HOST}
EOF
}

# openssl ca, quiet unless it fails
ca() {
  local err
  if ! err=$(openssl ca -config "$CA/openssl.cnf" -batch "$@" 2>&1); then
    printf '%s\n' "$err" >&2
    return 1
  fi
}

# the list of revoked certificates, where the broker reads it
crl() {
  ca -gencrl -out "$BROKER/crl.pem.new" || fail "could not write the list of revoked certificates"
  mv -f "$BROKER/crl.pem.new" "$BROKER/crl.pem"
}

# a key and a certificate of the CA for the name $1, with the extensions $2, into $3.key and $3.crt
sign() {
  local name=$1 kind=$2 out=$3
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$out.key" 2>/dev/null
  openssl req -new -key "$out.key" -subj "/CN=$name" -out "$out.csr"
  ca -extensions "$kind" -notext -in "$out.csr" -out "$out.crt" || fail "the CA did not sign $name (is it issued already?)"
  rm -f "$out.csr"
}

# the valid certificate of the name $1 in the register (V), its serial
valid_serial() { awk -F'\t' -v cn="/CN=$1" '$1 == "V" && $6 == cn { print $4 }' "$CA/index.txt"; }

# one line of the environment file, replaced or added; the file is never sourced
set_setting() {
  local key=$1 value=$2
  { grep -v "^$key=" "$SETTINGS" || true; } >"$SETTINGS.new"
  printf '%s=%s\n' "$key" "$value" >>"$SETTINGS.new"
  mv -f "$SETTINGS.new" "$SETTINGS"
}

# the broker restarts when it runs: it reads its certificates and the revoked ones at its start
restart_broker() {
  local id
  id=$(docker ps -q --filter "label=com.docker.compose.project=ac-$ENVIRONMENT" \
    --filter label=com.docker.compose.service=device-broker 2>/dev/null || true)
  if [ -n "$id" ]; then
    docker restart "$id" >/dev/null && echo "restarted the device broker"
  fi
}

init() {
  local host=${1:-}
  case $host in
  "" | *[!a-z0-9.-]* | .* | *.) fail "the broker's host name, such as mqtt.example.com, is needed" ;;
  esac
  [ -f "$SETTINGS" ] || fail "no $SETTINGS: run deploy/test/setup.sh staging first"
  command -v docker >/dev/null || fail "docker is needed (for the bridge's password)"
  install -d -m 700 "$DIR" "$CA" "$CA/issued" "$BROKER" "$NODES"
  export DEVICE_BROKER_HOST=$host
  if [ ! -f "$CA/ca.key" ]; then
    openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$CA/ca.key" 2>/dev/null
    openssl req -x509 -new -key "$CA/ca.key" -subj "/CN=AC $ENVIRONMENT device CA" -days 3650 \
      -addext "basicConstraints=critical,CA:true" -addext "keyUsage=critical,keyCertSign,cRLSign" -out "$CA/ca.crt"
    : >"$CA/index.txt"
    echo 01 >"$CA/serial"
    echo 01 >"$CA/crlnumber"
    echo "made the device CA"
  fi
  config >"$CA/openssl.cnf"
  cp "$CA/ca.crt" "$BROKER/ca.crt"
  # the broker's certificate for this host name; one for another name is revoked first
  # (a host name has a dot, a node's name none)
  local serial
  while read -r serial; do
    ca -revoke "$CA/issued/$serial.pem" || fail "could not revoke the broker's old certificate"
  done < <(awk -F'\t' -v cn="/CN=$host" '$1 == "V" && $6 ~ /\./ && $6 != cn { print $4 }' "$CA/index.txt")
  if [ -z "$(valid_serial "$host")" ]; then
    sign "$host" broker "$CA/broker"
    mv -f "$CA/broker.key" "$BROKER/server.key"
    mv -f "$CA/broker.crt" "$BROKER/server.crt"
    echo "made the broker's certificate for $host"
  fi
  crl
  # the bridge's login on the broker's inside listener, and the environment file pointed at it
  local password image
  password=$(openssl rand -hex 24)
  image=$(sed -n 's/^ *image: *\(eclipse-mosquitto:[^ ]*\).*/\1/p' "$REPO/compose.yaml")
  [ -n "$image" ] || fail "no eclipse-mosquitto image in compose.yaml"
  rm -f "$BROKER/passwd"
  BRIDGE_PASSWORD=$password docker run --rm --user "$(id -u):$(id -g)" --entrypoint sh -e BRIDGE_PASSWORD \
    -v "$BROKER:/work" "$image" -c 'mosquitto_passwd -c -b /work/passwd "$0" "$BRIDGE_PASSWORD"' "$BRIDGE_USER" >/dev/null ||
    fail "could not write the bridge's password"
  chmod 600 "$BROKER/passwd"
  set_setting DEVICE_BROKER_HOST "$host"
  set_setting REAL_MQTT_URL tcp://device-broker:1883
  set_setting REAL_MQTT_USER "$BRIDGE_USER"
  set_setting REAL_MQTT_PASSWORD "$password"
  echo "pointed $SETTINGS at the device broker (DEVICE_BROKER_HOST=$host)"
  restart_broker
  cat <<EOF

Next (deploy/test/staging.md §5): open TCP 8883 in Biznet Gio's firewall, add the DNS record $host -> this VPS's
address (DNS only, not proxied), deploy staging, and issue each node's certificate:
  bash deploy/test/device-certs.sh issue node_1
EOF
}

issue() {
  local node=${1:-} host
  [[ $node =~ ^[a-z0-9][a-z0-9_-]{0,31}$ ]] || fail "a node's name is lower-case letters, digits, _ and -, such as node_1"
  [ "$node" != "$BRIDGE_USER" ] || fail "$BRIDGE_USER is the bridge's login"
  [ -f "$CA/openssl.cnf" ] || fail "run init first"
  host=$(sed -n 's/^DEVICE_BROKER_HOST=//p' "$SETTINGS" | tail -n 1)
  [ -n "$host" ] || fail "no DEVICE_BROKER_HOST in $SETTINGS: run init first"
  [ -z "$(valid_serial "$node")" ] || fail "$node has a valid certificate: revoke it first to issue a new one"
  export DEVICE_BROKER_HOST=$host
  install -d -m 700 "$NODES/$node"
  sign "$node" node "$NODES/$node/$node"
  {
    echo "// $node's login to the $ENVIRONMENT device broker (deploy/test/device-certs.sh, IR1060). SECRET: it holds the"
    echo "// node's private key. Copy it to service/device/device_tls.h (git-ignored), flash the node, then delete the copy."
    echo "#define DEVICE_TLS_NODE_ID \"$node\""
    echo "#define DEVICE_TLS_SERVER \"$host\""
    echo "#define DEVICE_TLS_PORT 8883"
    printf 'static const char DEVICE_TLS_CA[] = R"PEM(%s\n)PEM";\n' "$(cat "$CA/ca.crt")"
    printf 'static const char DEVICE_TLS_CERT[] = R"PEM(%s\n)PEM";\n' "$(cat "$NODES/$node/$node.crt")"
    printf 'static const char DEVICE_TLS_KEY[] = R"PEM(%s\n)PEM";\n' "$(cat "$NODES/$node/$node.key")"
  } >"$NODES/$node/device_tls.h"
  echo "issued $node: $NODES/$node/device_tls.h"
  echo "On your computer: scp <vps>:$NODES/$node/device_tls.h service/device/device_tls.h"
}

revoke() {
  local node=${1:-} serial
  [ -n "$node" ] || usage
  [ -f "$CA/openssl.cnf" ] || fail "run init first"
  serial=$(valid_serial "$node")
  [ -n "$serial" ] || fail "$node has no valid certificate"
  export DEVICE_BROKER_HOST=unused # the configuration names it; revoking does not use it
  ca -revoke "$CA/issued/$serial.pem" || fail "could not revoke $node"
  crl
  rm -f "$NODES/$node/device_tls.h" "$NODES/$node/$node.key"
  echo "revoked $node"
  restart_broker
}

list() {
  [ -f "$CA/index.txt" ] || fail "run init first"
  awk -F'\t' '{ state = $1 == "V" ? "valid" : $1 == "R" ? "revoked" : "expired"
    print substr($6, 5), state, "until 20" substr($2, 1, 2) "-" substr($2, 3, 2) "-" substr($2, 5, 2) }' "$CA/index.txt"
}

case ${1:-} in
init) init "${2:-}" ;;
issue) issue "${2:-}" ;;
revoke) revoke "${2:-}" ;;
list) list ;;
*) usage ;;
esac

#!/bin/sh
# Test of the broker's settings (IR963) on a broker of its own, with compose.yaml's service: it takes TLS clients with a
# login only, and each client reads and publishes the topics of its own work only (acl). Needs Docker:
#   sh docker/mosquitto/broker.test.sh
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
image=$(sed -n 's/^ *image: *\(eclipse-mosquitto:[^ ]*\).*/\1/p' "$root/compose.yaml")
printf 'services:\n  mosquitto: { ports: !reset [] }\n' >"$work/ports.yaml"
broker() {
  MOSQUITTO_PASSWD_DIR=$work MQTT_DEVICE_SIM_KEY=unused MQTT_IOT_BRIDGE_KEY=unused docker compose -p ac-mqtt-test \
    --env-file /dev/null -f "$root/compose.yaml" -f "$work/ports.yaml" --profile infra "$@"
}
trap 'broker down -v >/dev/null 2>&1; rm -rf "$work"' EXIT

# the two tools of the stack, and two devices that log in by their own IDs
docker run --rm --user "$(id -u):$(id -g)" --entrypoint sh -v "$work:/work" "$image" -c '
  touch /work/passwd
  for user in iot-bridge device-sim dev-1 dev-2; do mosquitto_passwd -b /work/passwd "$user" "key-$user"; done
  chmod 644 /work/passwd' 2>/dev/null
broker up -d --wait mosquitto >/dev/null 2>&1 || { broker logs mosquitto; exit 1; }

client() { broker exec -T mosquitto "$@"; }
failures=0
check() { # check <what> <expected> <got>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: $3, not $2"; failures=$((failures + 1)); fi
}

# passes <publisher> <subscriber> <topic>: whether a message of the one reaches the other
passes() {
  # the message is retained, so the subscriber may come after it; the empty one takes it away again
  client mosquitto_pub --cafile /mosquitto/tls/server.crt -h localhost -p 8883 -u "$1" -P "key-$1" -t "$3" -m hello -q 1 -r || true
  got=$(client mosquitto_sub --cafile /mosquitto/tls/server.crt -h localhost -p 8883 -u "$2" -P "key-$2" -t "$3" -q 1 -C 1 -W 2 2>/dev/null || true)
  client mosquitto_pub --cafile /mosquitto/tls/server.crt -h localhost -p 8883 -u "$1" -P "key-$1" -t "$3" -n -q 1 -r || true
  if [ "$got" = hello ]; then echo passes; else echo refused; fi
}
check "a device's telemetry reaches the bridge" passes "$(passes dev-1 iot-bridge t/a/d/dev-1/telemetry)"
check "a device's answer reaches the bridge" passes "$(passes dev-1 iot-bridge t/a/d/dev-1/cmd/ack)"
check "a command reaches its device" passes "$(passes iot-bridge dev-1 t/a/d/dev-1/cmd)"
check "a command reaches the simulated modules" passes "$(passes iot-bridge device-sim t/a/d/dev-1/cmd)"
check "the simulated modules' telemetry reaches the bridge" passes "$(passes device-sim iot-bridge t/a/d/dev-1/telemetry)"
check "the simulated modules read back their kept state" passes "$(passes device-sim device-sim t/a/d/dev-1/sim/kept)"
check "a device publishes no other device's telemetry" refused "$(passes dev-2 iot-bridge t/a/d/dev-1/telemetry)"
check "a device answers no other device's command" refused "$(passes dev-2 iot-bridge t/a/d/dev-1/cmd/ack)"
check "a device reads no other device's commands" refused "$(passes iot-bridge dev-2 t/a/d/dev-1/cmd)"
check "a device sends no command to another" refused "$(passes dev-2 dev-1 t/a/d/dev-1/cmd)"
check "a device reads no telemetry" refused "$(passes dev-1 dev-2 t/a/d/dev-1/telemetry)"
check "the bridge publishes no telemetry" refused "$(passes iot-bridge iot-bridge t/a/d/dev-1/telemetry)"
check "a topic outside the devices' is nobody's" refused "$(passes device-sim iot-bridge anything/else)"

# connects <arguments of mosquitto_pub>
connects() { if client mosquitto_pub -h localhost -p 8883 -t t/a/d/dev-1/telemetry -m x "$@" >/dev/null 2>&1; then echo connects; else echo refused; fi; }
check "a client with its login over TLS" connects "$(connects --cafile /mosquitto/tls/server.crt -u dev-1 -P key-dev-1)"
check "a client without a login" refused "$(connects --cafile /mosquitto/tls/server.crt)"
check "a client with a wrong password" refused "$(connects --cafile /mosquitto/tls/server.crt -u dev-1 -P wrong)"
check "a client without TLS" refused "$(connects -u dev-1 -P key-dev-1)"
check "the port without TLS" refused "$(connects -p 1883 -u dev-1 -P key-dev-1)"
check "TLS 1.1" refused "$(connects --cafile /mosquitto/tls/server.crt --tls-version tlsv1.1 -u dev-1 -P key-dev-1)"
check "a certificate that the client does not trust" refused "$(connects --capath /etc/ssl/certs -u dev-1 -P key-dev-1)"

[ "$failures" = 0 ] || { echo "$failures failed"; exit 1; }
echo "the broker's settings hold"

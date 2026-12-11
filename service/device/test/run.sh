#!/bin/sh
# Builds and runs the tests of the ESP32 program on a computer (IR980), after `pio pkg install -d service/device`, which
# brings ArduinoJson. In 32 bits, as on the ESP32: a JSON document's size depends on it.
#   sh service/device/test/run.sh OUTPUT_FOLDER
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=$1
mkdir -p "$out"
for header in Arduino WiFi WiFiClientSecure PubSubClient IRremoteESP8266 IRsend ir_Daikin PZEM004Tv30 Wire Adafruit_Sensor Adafruit_BME680 DFRobot_AirQualitySensor Preferences; do
  echo '#include "fakes.h"' >"$out/$header.h"
done
mkdir -p "$out/lwip"
echo '#include "fakes.h"' >"$out/lwip/dns.h"
g++ -m32 -std=c++17 -g -fsanitize=address,undefined -fno-sanitize-recover=all -DARDUINOJSON_ENABLE_ARDUINO_STRING=1 \
  -I "$out" -I "$here" -I "$here/../.pio/libdeps/esp32/ArduinoJson/src" "$here/commands_test.cpp" -o "$out/commands_test"
status=0
"$out/commands_test" >"$out/results.tsv" || status=$? # target, test, result, what was seen
cat "$out/results.tsv"
exit "$status"

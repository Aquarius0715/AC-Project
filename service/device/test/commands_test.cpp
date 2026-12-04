// What the ESP32 program does with the platform's commands and while the broker is away, against its specification
// (docs/02-design/device-firmware.md). main.cpp runs on a computer with the stand-ins of fakes.h; run.sh builds it.
#include "fakes.h"
#include <ArduinoJson.h>
#include "../main.cpp"
#include <iostream>

namespace {
int failures = 0;

void check(const std::string &test, const std::string &got, const std::string &want) {
  const bool ok = got == want;
  if (!ok) failures++;
  std::cout << "ESP32 program\t" << test << '\t' << (ok ? "Passed\t" : "Failed\tgot " + got + ", expected " + want) << '\n';
}

std::string last(const char *topic, const char *key) {
  for (auto m = fake::sent.rbegin(); m != fake::sent.rend(); ++m) {
    if (m->topic != topic) continue;
    DynamicJsonDocument doc(2048);
    if (deserializeJson(doc, m->text.c_str())) return "no JSON";
    return doc[key].isNull() ? "null" : doc[key].as<std::string>();
  }
  return "nothing sent";
}

/** Sends the command, `after` ms after the one before; returns the result the node answers. */
std::string command(std::string text, unsigned long after = 5000) {
  fake::now += after;
  fake::sent.clear();
  fake::frames.clear();
  mqttCallback(topic_cmd, reinterpret_cast<byte *>(&text[0]), static_cast<unsigned int>(text.size()));
  return last(topic_result, "result");
}

std::string frame() {
  if (fake::frames.size() != 1) return std::to_string(fake::frames.size()) + " frames";
  const auto &f = fake::frames[0];
  return f.on ? "on " + std::to_string(f.temp) + " " + getModeString(static_cast<uint8_t>(f.mode)).c_str() + " " + getFanString(static_cast<uint8_t>(f.fan)).c_str() : "off";
}

/** The settings the node tells the platform when it connects again. */
std::string settings() {
  fake::sent.clear();
  connectMQTT();
  return last(topic_state, "power") + " " + last(topic_state, "temp") + " " + last(topic_state, "mode") + " " + last(topic_state, "fan");
}
}  // namespace

int main() {
  setup();
  connectMQTT();

  check("DEV-20 a heartbeat at the connection", last(topic_status, "online"), "true");
  check("DEV-11 the settings at the first boot", settings(), "OFF 24 cool auto");
  check("DEV-01 power on is sent", command(R"({"commandId":"a1","power":"ON"})"), "sent");
  check("DEV-01 one infrared frame goes out", frame(), "on 24 cool auto");
  check("DEV-05 the result names the command", last(topic_result, "commandId"), "a1");
  check("DEV-10 the new settings are published", last(topic_state, "power"), "ON");
  command(R"({"temp":26})");
  check("DEV-04 the temperature alone changes", frame(), "on 26 cool auto");
  command(R"({"mode":"dry","fan":"low"})");
  check("DEV-03 the mode and the fan level change", frame(), "on 26 dry low");
  for (const char *bad : {R"({"temp":15})", R"({"temp":31})", R"({"mode":"heat"})", R"({"fan":"max"})", R"({"power":"on"})"}) {
    check(std::string("DEV-05 ") + bad + " is invalid", command(bad), "invalid");
    check(std::string("DEV-05 ") + bad + " sends no infrared", frame(), "0 frames");
  }
  command(R"({"power":"OFF","temp":99})");
  check("DEV-10 an invalid command changes no setting", settings(), "ON 26 dry low");
  command("ON");
  check("DEV-06 a second command within a second is invalid", command(R"({"power":"OFF"})", 500), "invalid");
  check("DEV-06 a second command within a second sends no infrared", frame(), "0 frames");
  check("DEV-10 a command that came too soon changes no setting", settings(), "ON 26 dry low");
  check("DEV-04 the plain text ' off ' works", command(" off "), "sent");
  check("DEV-04 the plain text ' off ' switches off", frame(), "off");
  command("COOL24");
  check("DEV-04 the plain text COOL24 works", frame(), "on 24 cool auto");
  check("DEV-05 an unknown text is unsupported", command("HEAT"), "unsupported");
  check("DEV-05 broken JSON is unsupported", command(R"({"power":)"), "unsupported");
  check("DEV-05 a JSON list is unsupported", command("[1]"), "unsupported");
  check("DEV-05 an empty command is unsupported", command(""), "unsupported");

  fake::brokerUp = false;
  for (int i = 0; i < 60; i++) { fake::now += sensorInterval; loop(); }
  check("DEV-43 60 readings while the broker is away: 50 are kept", std::to_string(offlineBuffer.size()), "50");
  fake::sent.clear();
  fake::brokerUp = true;
  fake::now += maxReconnectDelay + 1;
  loop();
  size_t readings = 0;
  for (const auto &m : fake::sent) readings += m.topic == topic_sensor ? 1 : 0;
  check("DEV-41 the kept readings and the new one are sent after the connection", std::to_string(readings), "51");
  check("DEV-30 a reading has the temperature", last(topic_sensor, "temp"), "25.6");
  check("DEV-31 a sensor that is absent is left out", last(topic_sensor, "pm25") + " " + last(topic_sensor, "power"), "null null");

  return failures == 0 ? 0 : 1;
}

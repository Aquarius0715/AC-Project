// Stand-ins for the ESP32's own functions and libraries, so that main.cpp runs on a computer (commands_test.cpp, IR980).
// They record what the program sends: the MQTT messages and the infrared frames. Time stands still until a test moves it.
#pragma once
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <ctime>
#include <string>
#include <type_traits>
#include <vector>

using std::isnan;
using byte = uint8_t;
using boolean = bool;

class String {
 public:
  String(const char *s = "") : text_(s ? s : "") {}
  explicit String(char c) : text_(1, c) {}
  template <typename T, typename std::enable_if<std::is_integral<T>::value, int>::type = 0>
  explicit String(T n) : text_(std::to_string(n)) {}
  explicit String(double n, int decimals = 2) {
    char out[48];
    snprintf(out, sizeof(out), "%.*f", decimals, n);
    text_ = out;
  }
  String &operator=(const char *s) { text_ = s ? s : ""; return *this; }
  String &operator+=(const String &s) { text_ += s.text_; return *this; }
  String &operator+=(const char *s) { text_ += s; return *this; }
  String &operator+=(char c) { text_ += c; return *this; }
  bool concat(const char *s) { text_ += s; return true; }
  bool concat(char c) { text_ += c; return true; }
  bool operator==(const char *s) const { return text_ == s; }
  bool operator==(const String &s) const { return text_ == s.text_; }
  bool operator!=(const char *s) const { return text_ != s; }
  const char *c_str() const { return text_.c_str(); }
  size_t length() const { return text_.size(); }
  bool isEmpty() const { return text_.empty(); }
  void trim() {
    const auto from = text_.find_first_not_of(" \t\r\n");
    text_ = from == std::string::npos ? "" : text_.substr(from, text_.find_last_not_of(" \t\r\n") - from + 1);
  }
  void toUpperCase() {
    for (char &c : text_) c = static_cast<char>(toupper(static_cast<unsigned char>(c)));
  }

 private:
  std::string text_;
};
inline String operator+(String a, const String &b) { a += b; return a; }

namespace fake {
struct Message { std::string topic, text; bool retained; };
struct Frame { bool on; int mode, temp, fan; };
inline unsigned long now = 10000;
inline bool brokerUp = true;
inline std::vector<Message> sent;
inline std::vector<Frame> frames;
}  // namespace fake

inline unsigned long millis() { return fake::now; }
inline void delay(unsigned long) {}
inline void configTime(long, int, const char *) {}
inline bool getLocalTime(struct tm *t) { *t = {}; t->tm_year = 126; t->tm_mday = 1; return true; }

struct FakeSerial {
  void begin(int) {}
  void println(const String &) {}
  template <typename... T> void printf(const char *, T...) {}
};
inline FakeSerial Serial, Serial2;

struct FakeWire { void begin(int, int) {} };
inline FakeWire Wire;

constexpr int WIFI_STA = 1;
struct Address { String toString() const { return "192.0.2.50"; } };
struct FakeWiFi {
  Address localIP() const { return {}; }
  int RSSI() const { return -52; }
  void mode(int) {}
  void begin(const char *, const char *) {}
};
inline FakeWiFi WiFi;
struct WiFiClient {};
struct WiFiClientSecure : WiFiClient { // staging's broker (IR1061), when a device_tls.h is in the tree
  void setCACert(const char *) {}
  void setCertificate(const char *) {}
  void setPrivateKey(const char *) {}
  void setHandshakeTimeout(unsigned long) {}
};
// lwIP's resolver list (lwip/dns.h), which the node sets to public resolvers before a TLS connection (IR1062)
struct ip_addr_t { uint8_t a, b, c, d; };
#define IP_ADDR4(ip, a1, a2, a3, a4) (*(ip) = ip_addr_t{a1, a2, a3, a4})
namespace fake { inline ip_addr_t dns[2]; }
inline void dns_setserver(uint8_t index, const ip_addr_t *server) { fake::dns[index] = *server; }

class PubSubClient {
 public:
  explicit PubSubClient(WiFiClient &) {}
  bool publish(const char *topic, const char *text, bool retained = false) {
    if (!up_) return false;
    fake::sent.push_back({topic, text, retained});
    return true;
  }
  bool connect(const char *, const char *, const char *, const char *, int, bool, const char *) { return up_ = fake::brokerUp; }
  bool connected() { return up_ = up_ && fake::brokerUp; }
  bool subscribe(const char *) { return true; }
  bool loop() { return true; }
  void setServer(const char *, int) {}
  void setCallback(void (*)(char *, byte *, unsigned int)) {}
  void setBufferSize(int) {}

 private:
  bool up_ = false;
};

constexpr uint8_t kDaikinAuto = 0, kDaikinDry = 2, kDaikinCool = 3, kDaikinFan = 6, kDaikinFanAuto = 10;
class IRDaikinESP {
 public:
  explicit IRDaikinESP(uint16_t) {}
  void begin() {}
  void on() { next_.on = true; }
  void off() { next_.on = false; }
  void setMode(int v) { next_.mode = v; }
  void setTemp(int v) { next_.temp = v; }
  void setFan(int v) { next_.fan = v; }
  void send() { fake::frames.push_back(next_); }

 private:
  fake::Frame next_{};
};

struct PZEM004Tv30 {
  PZEM004Tv30(FakeSerial &, int, int) {}
  float voltage() { return NAN; }
  float current() { return NAN; }
  float power() { return NAN; }
  float energy() { return NAN; }
};

constexpr int BME680_OS_8X = 0, BME680_OS_2X = 0, BME680_OS_4X = 0, BME680_FILTER_SIZE_3 = 0;
struct Adafruit_BME680 {
  float temperature = 25.6F, humidity = 43.8F, pressure = 100800;
  uint32_t gas_resistance = 423837;
  bool begin() { return true; }
  bool performReading() { return true; }
  float readAltitude(double) { return 43.9F; }
  void setTemperatureOversampling(int) {}
  void setHumidityOversampling(int) {}
  void setPressureOversampling(int) {}
  void setIIRFilterSize(int) {}
  void setGasHeater(int, int) {}
};

constexpr int PARTICLE_PM2_5_ATMOSPHERE = 0;
struct DFRobot_AirQualitySensor {
  DFRobot_AirQualitySensor(FakeWire *, int) {}
  bool begin() { return false; }
  uint16_t gainParticleConcentration_ugm3(int) { return 0; }
};

struct Preferences {
  void begin(const char *, bool) {}
  bool getBool(const char *, bool d) { return d; }
  uint8_t getUChar(const char *, uint8_t d) { return d; }
  void putBool(const char *, bool) {}
  void putUChar(const char *, uint8_t) {}
};

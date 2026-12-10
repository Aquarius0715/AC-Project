// A node's secrets (IR1061): copy this file to secrets.h (git-ignored) and fill it in; never commit secrets.h.
// NODE_ID is the node's MQTT name (smarthome/ac/<NODE_ID>/…). With device_tls.h (staging's broker), the certificate's
// name and broker are used instead of NODE_ID and the MQTT_ lines (config.h).
#define NODE_ID "node_1"

#define WIFI_SSID "your-wifi"
#define WIFI_PASS "your-wifi-password"

// the lab broker (plain MQTT, local network only)
#define MQTT_SERVER "192.0.2.10"
#define MQTT_PORT 1883
#define MQTT_USER "your-broker-user"
#define MQTT_PASS "your-broker-password"

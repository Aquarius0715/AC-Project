// The node's settings (IR1061). Its secrets are not in the repository, which is public:
// - secrets.h (git-ignored, copied from secrets.example.h): the node's name, its Wi-Fi, and the lab broker's login;
// - device_tls.h (git-ignored, written on staging's VPS by deploy/test/device-certs.sh issue NODE): staging's broker
//   over mutual TLS. With it the node connects there, under the name of its certificate.
// docs/02-design/device-firmware.md §9 has the steps.
#ifndef CONFIG_H
#define CONFIG_H

#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h" // placeholders: the program builds without a node's secrets (CI), and joins nothing
#endif

#if __has_include("device_tls.h")
#include "device_tls.h"
#define MQTT_TLS 1
#undef NODE_ID
#define NODE_ID DEVICE_TLS_NODE_ID // the broker takes the certificate's name as the login and allows that node's topics
#undef MQTT_SERVER
#define MQTT_SERVER DEVICE_TLS_SERVER
#undef MQTT_PORT
#define MQTT_PORT DEVICE_TLS_PORT
#undef MQTT_USER
#define MQTT_USER nullptr // the certificate is the login
#undef MQTT_PASS
#define MQTT_PASS nullptr
#endif

#endif

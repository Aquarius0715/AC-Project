# IoT AC Retrofit System Testing Check Sheet

* **Prototype Name:** IoT AC Retrofit System
* **Test Date:** December 2, 2026
* **Location / Room:** Pradita Research Center Laboratory
* **AC Unit:** Daikin FTC25NV14 Single-Split AC (1 PK Capacity)
* **Firmware Version / Tester:** v1.0 / Astria Febrian Anggraini

## 1. Data Acquisition & Sensor Telemetry (ESP32 Node)

| No | Component | Parameter | Pass Criteria | Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| A1 | **BME680** | Read temperature, humidity, pressure, gas, & altitude | Data displays validly in JSON `.../sensors` without *NaN* | Read in `.../sensors`: `temp: 29.1°C`, `humidity: 47.3%`, `pressure: 1008.2 hPa`, `gas: 236917` | **Pass** |
| A2 | **PM2.5 Sensor** | Read particle concentration (`0x19`) | `pm25` field reads reasonably and is not stuck at 0/max | Read in `.../sensors`: `pm25: 1 µg/m³` | **Pass** |
| A3 | **PZEM-004T** | Read `voltage`, `current`, `power`, `energy` | Values match both when AC is off (*standby*) and turned on | Standby: `2 W`; AC ON: `220 V`, `3.2 A`, `650 W`, `0.65 kWh` | **Pass** |
| A4 | **NTP & Interval** | Check `timestamp` & data transmission interval | Format `YYYY-MM-DDTHH:MM:SS+07:00` is accurate (not `"N/A"`), published every 5 seconds | `2026-12-02T16:12:33+07:00`, `2026-12-02T16:12:38+07:00`, `2026-12-02T16:12:43+07:00` | **Pass** |

## 2. Daikin IR Control, Validation & State Persistence (ESP32 Node)

| No | Feature | Parameter | Pass Criteria | Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| B1 | **JSON Command** | Send valid payload (`power`, `temp` 16–30, `mode`, `fan`) to `.../command` | AC responds via IR; `.../command/result` replies `"result":"sent"` with matching `commandId` | AC responded to IR signal; `.../command/result` replied with `"sent"` and matching `commandId` | **Pass** |
| B2 | **Plain Text Command** | Send strings `"ON"`, `"OFF"`, and `"COOL24"` | AC executes the command & `.../command/result` replies `"sent"` | Commands `"ON"`, `"OFF"`, `"COOL24"` executed by AC; replied `"sent"` | **Pass** |
| B3 | **Input Validation** | Send `temp: 35` / `mode: "turbo"` (invalid) & random string `"HALO"` | IR is not sent; result replies `"invalid"` (JSON) and `"unsupported"` (plain text) | Invalid input returned `"invalid"`, random string returned `"unsupported"`, IR not sent | **Pass** |
| B4 | **Rate Limiting** | Send 2 consecutive commands within `< 1 second` | 2nd command is rejected (`"result":"invalid"`) and IR is not transmitted twice | 2nd command within `< 1s` rejected with `"invalid"` status | **Pass** |
| B5 | **NVS State & Retained** | Change AC state, then power-cycle (reboot) the ESP32 | After boot, the last state (`power`, `temp`, `mode`, `fan`) is automatically restored from `acPrefs` and published *retained* to `.../state` | After reboot, last state (`29.1°C`, mode `3`) restored automatically and published *retained* to `.../state` | **Pass** |

## 3. Connection Reliability, Heartbeat & Offline Buffering (ESP32 Node)

| No | Component | Parameter | Pass Criteria | Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| C1 | **Heartbeat (DEV-20)** | Monitor `.../status` topic upon connection & after 60 seconds | *Retained* payload contains `online:true`, `fw:"0.4.0"`, `ip`, `rssi`, `uptime_s`, & `parts` status (`ir`, `bme680`, `pm25`, `pzem`) | Heartbeat received every 60s: `{"online":true,"fw":"0.4.0","ip":"10.100.1.89","rssi":-49,"uptime_s":1754,"parts":{"ir":false,"bme680":true,"pm25":true,"pzem":false}}` | **Pass** |
| C2 | **Last Will (DEV-21)** | Unplug ESP32 power abruptly | Broker automatically publishes `{"online":false}` (*retained*) to `.../status` | Upon power loss, broker automatically published `{"online":false}` (*retained*) | **Pass** |
| C3 | **Exponential Backoff** | Temporarily shut down MQTT broker, observe Serial Monitor | Reconnect delay increases progressively (`1s -> 2s -> ... max 30s`) and resets to `1s` upon reconnection | Reconnect delay increased progressively (`1s–30s`) and returned to normal once broker was active | **Pass** |
| C4 | **Offline Buffer** | Disconnect MQTT for 1 minute, then reconnect | Sensor data is stored in `offlineBuffer` (max 50 items) and flushed sequentially (FIFO) to `.../sensors` upon reconnection | Data packets stored in `offlineBuffer` and flushed sequentially (FIFO) upon reconnection | **Pass** |

## 4. Voice Node (ESP32-S3) & End-to-End Integration

| No | Feature | Parameter | Pass Criteria | Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D1 | **Wake Word & LED** | Say *"Okay Jess"* from normal room distance | Detected (`avg_prob >= 0.10`), LED transitions `Off -> Yellow (250ms) -> White` | *"Okay Jess"* detected (score `[...]`), LED transition `Off -> Yellow -> White` matched | **Pass** |
| D2 | **VAD & Streaming** | Speak AC command then stay silent `> 1.5s` (or speak `> 8s`) | PCM audio streams via WebSocket, then automatically sends `{"event":"STOP_STREAM"}` and LED turns `Green` | Audio streamed via WS, `STOP_STREAM` sent automatically after `1.5s` silence, LED turned `Green` | **Pass** |
| D3 | **Timeout & Reset** | Shut down *voice-to-intent server* while waiting for response | After `15 seconds` (`SERVER_TIMEOUT_MS`), node automatically resets to standby (LED off) without hanging | Automatically reset to standby after `15s` without server response | **Pass** |
| D4 | **Voice End-to-End** | Say *"Okay Jess, turn on the AC to 24 degrees"* | Server replies via WS (LED `Green 500ms -> Off`), MQTT `.../command` sent, AC turns on at `24°C`, and Web App state updates | Voice command set AC to `24°C` and Web App state synchronized accordingly | **Pass** |
| D5 | **Web App End-to-End** | Change temperature/mode from Web App | Command sent to MQTT -> ESP32 executes IR -> `.../state` & `.../command/result` updated on Web App UI | Control from Web App successfully adjusted AC and updated UI via `.../state` | **Pass** |
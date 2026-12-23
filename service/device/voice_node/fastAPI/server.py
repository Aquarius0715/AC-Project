import asyncio
import io
import json
import logging
import os
import re
import threading
import time
import urllib.request
import uuid
import wave
from datetime import datetime, timezone
from typing import Any, Dict, Literal, Optional

import paho.mqtt.client as mqtt
import requests
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

def env_bool(name: str, default: bool = False) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in ("1", "true", "yes", "on")

HOST = os.getenv("HOST", "0.0.0.0")
PORT = int(os.getenv("PORT", "5000"))

SAMPLE_RATE = 16000
CHANNELS = 1
SAMPLE_WIDTH = 2  # 16-bit PCM

WHISPER_URL = os.getenv("WHISPER_URL", "http://localhost:8000/v1/audio/transcriptions")
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "Systran/faster-whisper-base")
WHISPER_TIMEOUT = int(os.getenv("WHISPER_TIMEOUT", "30"))
WHISPER_PROMPT = (
    "Perintah kontrol AC Daikin Bahasa Indonesia: nyalakan AC, matikan AC, "
    "atur suhu AC 24 derajat, naikkan suhu, turunkan suhu, mode cool, dry, fan, auto, "
    "kipas low, mid, high, cek suhu ruangan."
)

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11435")
OLLAMA_PREFERRED_MODEL = os.getenv("OLLAMA_PREFERRED_MODEL", "qwen3.5:9b")
OLLAMA_TIMEOUT = int(os.getenv("OLLAMA_TIMEOUT", "45"))

WEB_HISTORY_WEBHOOK_URL = os.getenv("WEB_HISTORY_WEBHOOK_URL", "http://127.0.0.1:3200/api/command-history")
WEB_HISTORY_API_KEY = os.getenv("WEB_HISTORY_API_KEY", "")

MQTT_HOST = os.getenv("MQTT_HOST", "127.0.0.1")
MQTT_PORT = int(os.getenv("MQTT_PORT", "1883"))
MQTT_USER = os.getenv("MQTT_USER", "")
MQTT_PASS = os.getenv("MQTT_PASS", "")
MQTT_CA_CERT = os.getenv("MQTT_CA_CERT", "")
MQTT_CLIENT_CERT = os.getenv("MQTT_CLIENT_CERT", "")
MQTT_CLIENT_KEY = os.getenv("MQTT_CLIENT_KEY", "")
MQTT_TLS_INSECURE = env_bool("MQTT_TLS_INSECURE", False)

DEFAULT_NODE_ID = os.getenv("DEFAULT_NODE_ID", "node_1")

SAVE_DEBUG_WAV = env_bool("SAVE_DEBUG_WAV", False)
DEBUG_WAV_PATH = os.getenv("DEBUG_WAV_PATH", "last_command.wav")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("AC_VOICE_SERVER")

app = FastAPI(title="Daikin AC Voice Server")

def resolve_ollama_model(preferred_model: str) -> Optional[str]:
    try:
        req = urllib.request.Request(f"{OLLAMA_BASE_URL}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=3.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            models = [m.get("name", "") for m in data.get("models", [])]
            if not models:
                return None
            if preferred_model in models:
                return preferred_model
            for model in models:
                if "qwen" in model.lower():
                    return model
            return models[0]
    except Exception as e:
        logger.warning(f"Ollama tidak terdeteksi: {e}")
        return None


ACTIVE_OLLAMA_MODEL = resolve_ollama_model(OLLAMA_PREFERRED_MODEL)
if ACTIVE_OLLAMA_MODEL:
    logger.info(f"Ollama aktif menggunakan model: {ACTIVE_OLLAMA_MODEL}")
else:
    logger.warning("Ollama tidak tersedia. Menggunakan fallback parser lokal.")

class ACVoiceCommand(BaseModel):
    is_ac_related: bool = True
    is_status_query: bool = False
    node_id: Literal["node_1", "node_2"] = "node_1"
    power: Optional[Literal["ON", "OFF"]] = None
    temp: Optional[int] = Field(default=None, ge=16, le=30)
    temp_delta: Optional[int] = Field(default=None, ge=-10, le=10)
    mode: Optional[Literal["cool", "dry", "fan", "auto"]] = None
    fan: Optional[Literal["auto", "low", "mid", "high"]] = None
    reply: str = "Perintah AC diproses."


SYSTEM_PROMPT = """Kamu adalah asisten kontrol khusus unit AC Daikin berbahasa Indonesia.
Ekstrak transkrip perintah suara menjadi objek JSON murni dengan field berikut:
- "is_ac_related": boolean (true jika terkait AC atau suhu ruangan, false jika tidak relevan)
- "is_status_query": boolean (true jika hanya menanyakan status AC atau suhu ruangan)
- "node_id": "node_1" (default/kamar) atau "node_2" (ruang tamu)
- "power": "ON" | "OFF" | null (isi "ON" jika mengatur suhu/mode/fan tanpa meminta mematikan)
- "temp": integer 16..30 atau null (suhu absolut)
- "temp_delta": integer atau null (perubahan relatif, misal -2 untuk turunkan 2 derajat)
- "mode": "cool" | "dry" | "fan" | "auto" | null
- "fan": "auto" | "low" | "mid" | "high" | null
- "reply": kalimat konfirmasi singkat dalam Bahasa Indonesia

Catatan ASR: kata 'aset', 'ase', 'asik', atau 'aci' dalam konteks menyalakan/mematikan/suhu berarti 'AC'.
Kembalikan HANYA JSON valid."""

pending_voice_logs: Dict[str, Dict[str, Any]] = {}
pending_lock = threading.Lock()


def build_action_label(payload: Dict[str, Any]) -> str:
    labels = []
    if "power" in payload and len(payload) == 2:
        return "Turn on the power" if payload["power"] == "ON" else "Turn off the power"

    if payload.get("power") == "OFF":
        return "Turn off the power"
    if payload.get("power") == "ON":
        labels.append("Turn on the power")
    if "temp" in payload:
        labels.append(f"Set the temperature to {payload['temp']}°C")
    if "mode" in payload:
        labels.append(f"Set the mode to {payload['mode'].capitalize()}")
    if "fan" in payload:
        fan_map = {"auto": "Auto", "low": "Low", "mid": "Medium", "high": "Strong"}
        labels.append(f"Set the air volume to {fan_map.get(payload['fan'], payload['fan'])}")

    return " · ".join(labels) if labels else "Control AC"


def send_history_to_webapp(log_entry: Dict[str, Any]) -> None:
    if not WEB_HISTORY_WEBHOOK_URL:
        return

    headers = {"Content-Type": "application/json"}
    if WEB_HISTORY_API_KEY:
        headers["Authorization"] = f"Bearer {WEB_HISTORY_API_KEY}"

    try:
        resp = requests.post(
            WEB_HISTORY_WEBHOOK_URL,
            json=log_entry,
            headers=headers,
            timeout=5,
        )
        resp.raise_for_status()
        logger.info(f"[WEB HISTORY SENT] {log_entry['commandId']} -> {log_entry['status']}")
    except Exception as e:
        logger.error(f"[WEB HISTORY ERROR] Gagal kirim log {log_entry['commandId']}: {e}")

cache_lock = threading.Lock()
ac_states: Dict[str, Dict[str, Any]] = {}
ac_sensors: Dict[str, Dict[str, Any]] = {}


def on_mqtt_connect(client, userdata, flags, reason_code, properties=None):
    logger.info(f"[MQTT] Terhubung ke broker {MQTT_HOST}:{MQTT_PORT}")
    client.subscribe("smarthome/ac/+/state")
    client.subscribe("smarthome/ac/+/sensors")
    client.subscribe("smarthome/ac/+/command/result")


def on_mqtt_message(client, userdata, msg):
    try:
        parts = msg.topic.split("/")
        if len(parts) == 4:
            node_id, subtopic = parts[2], parts[3]
            data = json.loads(msg.payload.decode("utf-8"))
            with cache_lock:
                if subtopic == "state":
                    ac_states[node_id] = data
                elif subtopic == "sensors":
                    ac_sensors[node_id] = data

        elif len(parts) == 5 and parts[3] == "command" and parts[4] == "result":
            res_data = json.loads(msg.payload.decode("utf-8"))
            cmd_id = res_data.get("commandId")
            device_result = res_data.get("result", "unknown")

            with pending_lock:
                entry = pending_voice_logs.pop(cmd_id, None)

            if entry:
                entry["status"] = "accepted" if device_result == "sent" else "rejected"
                entry["deviceResult"] = device_result
                entry["executedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                logger.info(f"[DEVICE ACK] {cmd_id} -> {device_result}")
                threading.Thread(target=send_history_to_webapp, args=(entry,), daemon=True).start()
    except Exception as e:
        logger.debug(f"[MQTT Parse Ignored] {msg.topic}: {e}")


if hasattr(mqtt, "CallbackAPIVersion"):
    mqtt_client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="voice-ac-server")
else:
    mqtt_client = mqtt.Client(client_id="voice-ac-server")

if MQTT_USER:
    mqtt_client.username_pw_set(MQTT_USER, MQTT_PASS)

if MQTT_CA_CERT:
    certfile = MQTT_CLIENT_CERT or None
    keyfile = MQTT_CLIENT_KEY or None
    mqtt_client.tls_set(ca_certs=MQTT_CA_CERT, certfile=certfile, keyfile=keyfile)
    if MQTT_TLS_INSECURE:
        mqtt_client.tls_insecure_set(True)

mqtt_client.on_connect = on_mqtt_connect
mqtt_client.on_message = on_mqtt_message

try:
    mqtt_client.connect_async(MQTT_HOST, MQTT_PORT, keepalive=60)
    mqtt_client.loop_start()
except Exception as e:
    logger.warning(f"[MQTT] Gagal inisialisasi koneksi awal: {e}")


def publish_ac_command(cmd: ACVoiceCommand, transcript: str = "") -> Dict[str, Any]:
    node_id = cmd.node_id or DEFAULT_NODE_ID
    with cache_lock:
        current_state = dict(ac_states.get(node_id, {"power": "OFF", "temp": 24, "mode": "cool", "fan": "auto"}))
        sensor = dict(ac_sensors.get(node_id, {}))

    if cmd.is_status_query:
        room_temp = sensor.get("temp")
        humidity = sensor.get("humidity")
        power_str = "menyala" if current_state.get("power") == "ON" else "mati"
        set_temp = current_state.get("temp", 24)

        info = f"AC saat ini {power_str} di setelan {set_temp} derajat"
        if room_temp is not None:
            info += f", suhu ruangan {room_temp} derajat"
        if humidity is not None:
            info += f" dengan kelembapan {humidity} persen"
        return {"published": False, "topic": None, "payload": None, "reply": info + "."}

    payload: Dict[str, Any] = {
        "commandId": f"voice-{uuid.uuid4().hex[:8]}",
    }

    if cmd.power is not None:
        payload["power"] = cmd.power

    target_temp: Optional[int] = None
    if cmd.temp is not None:
        target_temp = max(16, min(30, cmd.temp))
    elif cmd.temp_delta is not None:
        base_temp = int(current_state.get("temp", 24))
        target_temp = max(16, min(30, base_temp + cmd.temp_delta))

    if target_temp is not None:
        payload["temp"] = target_temp
        if "power" not in payload:
            payload["power"] = "ON"

    if cmd.mode is not None:
        payload["mode"] = cmd.mode
    if cmd.fan is not None:
        payload["fan"] = cmd.fan

    if len(payload) <= 1:
        return {"published": False, "topic": None, "payload": None, "reply": cmd.reply}

    topic = f"smarthome/ac/{node_id}/command"
    payload_str = json.dumps(payload)
    published = False

    if mqtt_client.is_connected():
        cmd_id = payload["commandId"]
        with pending_lock:
            pending_voice_logs[cmd_id] = {
                "commandId": cmd_id,
                "unitId": node_id,
                "source": "voice",
                "actor": "Voice Assistant",
                "actionLabel": build_action_label(payload),
                "transcript": transcript,
                "commandPayload": payload,
            }
        info = mqtt_client.publish(topic, payload_str, qos=1)
        published = info.rc == mqtt.MQTT_ERR_SUCCESS
        logger.info(f"[MQTT PUBLISH] {topic} -> {payload_str} (ok={published})")
    else:
        logger.error(f"[MQTT DISCONNECTED] Gagal kirim ke {topic}: {payload_str}")

    reply_text = cmd.reply
    if not published:
        reply_text = "Koneksi MQTT sedang terputus, perintah belum terkirim."
    elif cmd.temp_delta is not None and target_temp is not None:
        reply_text = f"Suhu AC diatur ke {target_temp} derajat."

    return {"published": published, "topic": topic, "payload": payload, "reply": reply_text}

def transcribe_pcm(pcm_bytes: bytes) -> str:
    if len(pcm_bytes) < 3200:
        return ""

    if SAVE_DEBUG_WAV:
        try:
            with wave.open(DEBUG_WAV_PATH, "wb") as wf:
                wf.setnchannels(CHANNELS)
                wf.setsampwidth(SAMPLE_WIDTH)
                wf.setframerate(SAMPLE_RATE)
                wf.writeframes(pcm_bytes)
        except Exception as e:
            logger.warning(f"Gagal menyimpan WAV: {e}")

    wav_buf = io.BytesIO()
    with wave.open(wav_buf, "wb") as wf:
        wf.setnchannels(CHANNELS)
        wf.setsampwidth(SAMPLE_WIDTH)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm_bytes)
    wav_buf.seek(0)

    try:
        resp = requests.post(
            WHISPER_URL,
            files={"file": ("command.wav", wav_buf, "audio/wav")},
            data={
                "model": WHISPER_MODEL,
                "language": "id",
                "prompt": WHISPER_PROMPT,
            },
            timeout=WHISPER_TIMEOUT,
        )
        resp.raise_for_status()
        return resp.json().get("text", "").strip()
    except Exception as e:
        logger.error(f"[WHISPER ERROR] {e}")
        return ""


def fallback_ac_parser(transcript: str) -> ACVoiceCommand:
    t = transcript.lower()
    node_id: Literal["node_1", "node_2"] = "node_2" if "tamu" in t else "node_1"

    if any(w in t for w in ["ac", "aset", "ase", "suhu", "derajat", "dingin"]):
        temp_match = re.search(r"\b(1[6-9]|2[0-9]|30)\b", t)
        if temp_match:
            temp = int(temp_match.group(1))
            return ACVoiceCommand(
                is_ac_related=True,
                node_id=node_id,
                power="ON",
                temp=temp,
                reply=f"Suhu AC diatur ke {temp} derajat.",
            )
        if any(w in t for w in ["mati", "off", "tutup"]):
            return ACVoiceCommand(
                is_ac_related=True,
                node_id=node_id,
                power="OFF",
                reply="AC dimatikan.",
            )
        if any(w in t for w in ["nyala", "hidup", "on", "buka"]):
            return ACVoiceCommand(
                is_ac_related=True,
                node_id=node_id,
                power="ON",
                reply="AC dinyalakan.",
            )
        if any(w in t for w in ["turun", "dingin", "kecil"]):
            return ACVoiceCommand(
                is_ac_related=True,
                node_id=node_id,
                temp_delta=-2,
                reply="Suhu AC diturunkan.",
            )
        if any(w in t for w in ["naik", "panas", "hangat"]):
            return ACVoiceCommand(
                is_ac_related=True,
                node_id=node_id,
                temp_delta=2,
                reply="Suhu AC dinaikkan.",
            )

    return ACVoiceCommand(is_ac_related=False, reply="Maaf, perintah AC belum dikenali.")


def parse_ac_intent(transcript: str) -> ACVoiceCommand:
    if not transcript:
        return ACVoiceCommand(is_ac_related=False, reply="Suara tidak terdengar jelas.")

    if not ACTIVE_OLLAMA_MODEL:
        return fallback_ac_parser(transcript)

    payload = {
        "model": ACTIVE_OLLAMA_MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f'Perintah suara: "{transcript}"'},
        ],
        "format": "json",
        "think": False,
        "stream": False,
        "options": {"temperature": 0.1, "num_ctx": 2048, "num_predict": 120},
    }

    try:
        resp = requests.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json=payload,
            timeout=OLLAMA_TIMEOUT,
        )
        resp.raise_for_status()
        raw_content = resp.json().get("message", {}).get("content", "{}")
        return ACVoiceCommand.model_validate_json(raw_content)
    except Exception as e:
        logger.warning(f"[OLLAMA ERROR] {e}. Menggunakan fallback parser.")
        return fallback_ac_parser(transcript)

@app.websocket("/ws/audio")
async def websocket_audio_endpoint(websocket: WebSocket):
    await websocket.accept()
    client_ip = websocket.client.host if websocket.client else "unknown"
    logger.info(f"[WS CONNECTED] ESP32 terhubung dari {client_ip}")

    audio_buffer = bytearray()

    try:
        while True:
            message = await websocket.receive()

            if message["type"] == "websocket.disconnect":
                break

            if "bytes" in message and message["bytes"] is not None:
                audio_buffer.extend(message["bytes"])

            elif "text" in message and message["text"] is not None:
                raw_text = message["text"].strip()
                try:
                    event_data = json.loads(raw_text)
                except json.JSONDecodeError:
                    event_data = {"event": raw_text}

                if event_data.get("event") == "STOP_STREAM":
                    t0 = time.perf_counter()
                    duration_sec = len(audio_buffer) / (SAMPLE_RATE * SAMPLE_WIDTH)
                    logger.info(f"[STOP_STREAM] {len(audio_buffer)} bytes ({duration_sec:.2f} detik)")

                    if duration_sec < 0.3:
                        response_payload = {
                            "status": "ignored",
                            "transcript": "",
                            "reply": "Audio terlalu singkat.",
                        }
                    else:
                        pcm_snapshot = bytes(audio_buffer)
                        transcript = await asyncio.to_thread(transcribe_pcm, pcm_snapshot)
                        logger.info(f"[STT] Transkrip: '{transcript}'")

                        parsed_cmd = await asyncio.to_thread(parse_ac_intent, transcript)
                        logger.info(f"[PYDANTIC] {parsed_cmd.model_dump_json()}")

                        if parsed_cmd.is_ac_related:
                            exec_res = publish_ac_command(parsed_cmd, transcript)
                            response_payload = {
                                "status": "ok" if exec_res["published"] else "mqtt_error",
                                "transcript": transcript,
                                "latency_ms": round((time.perf_counter() - t0) * 1000),
                                "mqtt_topic": exec_res["topic"],
                                "mqtt_payload": exec_res["payload"],
                                "reply": exec_res["reply"],
                            }
                        else:
                            response_payload = {
                                "status": "ignored",
                                "transcript": transcript,
                                "latency_ms": round((time.perf_counter() - t0) * 1000),
                                "reply": parsed_cmd.reply,
                            }

                    logger.info(f"[RESPONSE] {json.dumps(response_payload, ensure_ascii=False)}")
                    await websocket.send_text(json.dumps(response_payload, ensure_ascii=False))
                    audio_buffer.clear()

    except WebSocketDisconnect:
        logger.info(f"[WS DISCONNECTED] ESP32 {client_ip} memutus koneksi.")
    except Exception as e:
        logger.error(f"[WS ERROR] {e}")


if __name__ == "__main__":
    logger.info("Starting AC-Only Smart Home Voice Server...")
    logger.info(
        f"Whisper: {WHISPER_URL} | Ollama: {OLLAMA_BASE_URL} "
        f"({ACTIVE_OLLAMA_MODEL}) | MQTT: {MQTT_HOST}:{MQTT_PORT}"
    )
    uvicorn.run(app, host=HOST, port=PORT)
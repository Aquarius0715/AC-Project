# Orchestrator (Okay Jess / AC Voice Server)

FastAPI WebSocket (`/ws/audio`) + MQTT bridge yang menerima audio PCM dari ESP32-S3, mengirim ke Whisper (STT) dan Ollama (NLU), lalu menerbitkan perintah kontrol AC ke broker MQTT.

## Setup

```bash
cp .env.example .env
pip install -e .
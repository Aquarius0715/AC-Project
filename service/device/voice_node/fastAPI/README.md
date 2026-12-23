# Orchestrator (Okay Jess / AC Voice Server)

A FastAPI WebSocket (`/ws/audio`) + MQTT bridge that receives PCM audio from an ESP32-S3, sends it to Whisper (STT) and Ollama (NLU), and subsequently publishes air conditioner control commands to an MQTT broker.

## Setup

```bash
cp .env.example .env
pip install -e .
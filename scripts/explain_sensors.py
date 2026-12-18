#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["paho-mqtt==2.1.0"]
# ///
"""What the AC nodes' raw readings say, in plain words, written by a language model (a trial, not a part of the platform).

  uv run scripts/explain_sensors.py                       # listen for 2 minutes, then explain
  uv run scripts/explain_sensors.py --minutes 10 --save readings.jsonl
  uv run scripts/explain_sensors.py --file readings.jsonl --ask "部屋は冷えていますか"
  uv run scripts/explain_sensors.py --file readings.jsonl --show-prompt   # what the model would be sent; nothing is sent

It only listens to the broker and never publishes. Settings come from the environment or the git-ignored .env.local:
REAL_MQTT_URL, REAL_MQTT_USER, REAL_MQTT_PASSWORD (the nodes' broker), LLM_BASE_URL (an OpenAI-compatible API, ending in
/v1) and LLM_MODEL.

The model gets the raw rows and, beside them, the figures it would otherwise have to work out itself (lowest, highest, mean,
change, gaps): a language model reads well and calculates badly. Numbers of its answer that are not in what it was given are
listed under the answer.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlparse

ENV_FILE = Path(__file__).resolve().parent.parent / ".env.local"
PREFIX = "smarthome/ac/"
KINDS = ("sensors", "state", "status", "command/result")
MAX_ROWS = 150  # rows of raw readings per node in the prompt; more are averaged into equal steps of time
GAP_SECONDS = 15  # a node sends every 5 s: three missed readings in a row are a gap

# field: (name and unit, decimals, what the model must know about it) — docs/02-design/device-firmware.md §5.2
FIELDS = {
    "temp": ("室温 ℃", 1, "センサー基板の位置の気温。エアコンの設定温度や吹き出し温度ではない"),
    "humidity": ("相対湿度 %", 1, ""),
    "pressure": ("気圧 hPa", 1, "天候と標高で変わる。エアコンの動作とは関係しない"),
    "gas": ("ガス抵抗 Ω", 0, "BME680の生の抵抗値。空気中の揮発性ガスが増えると下がる。絶対値に良否の基準はなく、同じ機器の中での変化だけに意味がある"),
    "approx_altitude": ("推定標高 m", 1, "気圧から計算しただけの値。機器が動いたわけではない"),
    "pm25": ("PM2.5 µg/m³", 0, ""),
    "voltage": ("電圧 V", 1, ""),
    "current": ("電流 A", 3, ""),
    "power": ("消費電力 W", 1, "電力計が付いた機器だけが送る"),
    "energy": ("積算電力量 kWh", 3, "電力計の累計"),
}
# the words a node may report (§3.2, §3.4): anything else stays out of the prompt
WORDS = {"power": {"ON", "OFF"}, "mode": {"cool", "dry", "fan", "auto"}, "fan": {"auto", "low", "mid", "high"},
         "result": {"sent", "invalid", "unsupported"}}

SYSTEM = """あなたは空調の監視データを、機械に詳しくない人に説明する担当者です。
エアコンに付けた小型機器（ノード）が送ってきた生データを読み、それが何を表しているかを日本語で説明してください。

守ること:
- 渡されたデータだけを根拠にする。数値は「集計」か「生データ」にあるものをそのまま使い、自分で計算しない。
- データから言えることと推測を分ける。推測には「〜の可能性があります」と書き、根拠を添える。
- 「設定」はノードがエアコンに最後に送った赤外線の内容で、エアコンが実際に従ったかは確認できていない。
- 届いていない項目は「測っていない」と扱い、0とはみなさない。
- 良否の基準が渡されていない項目（ガス抵抗、気圧など）は、値だけから良い・悪い・正常と判断しない。
- センサーの誤差ほどの小さな揺れを、意味のある変化として扱わない。
- 異常が見当たらなければ、そう書く。無理に問題を探さない。

次の見出しで、全体を400字程度にまとめる。専門用語と項目名（tempなど）は普通の言葉に直す。
## ひとことで
## 今の状態
## この間の変化
## 気になる点
## このデータでは分からないこと"""


def settings() -> dict[str, str]:
    out: dict[str, str] = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            key, eq, value = line.strip().partition("=")
            if eq and not key.startswith("#"): out[key.strip()] = value.strip().strip("\"'")
    return out | dict(os.environ)


def need(env: dict[str, str], key: str) -> str:
    if not env.get(key): sys.exit(f"{key} is not set (environment or {ENV_FILE.name})")
    return env[key]


def listen(env: dict[str, str], seconds: float) -> list[dict]:
    """The messages the nodes send within the time, as {at, topic, retain, payload}."""
    import paho.mqtt.client as mqtt  # here, so that --file needs no package

    url = urlparse(need(env, "REAL_MQTT_URL"))
    messages: list[dict] = []
    refused: list[str] = []
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.username_pw_set(need(env, "REAL_MQTT_USER"), need(env, "REAL_MQTT_PASSWORD"))

    def connected(c, _data, _flags, reason, _props):
        if reason.is_failure: refused.append(str(reason))
        else: c.subscribe([(f"{PREFIX}+/{kind}", 0) for kind in KINDS])

    def received(_c, _data, m):
        messages.append({"at": time.time(), "topic": m.topic, "retain": m.retain, "payload": m.payload.decode("utf-8", "replace")})

    client.on_connect, client.on_message = connected, received
    try:
        client.connect(url.hostname or "", url.port or 1883)
    except OSError as err:
        sys.exit(f"the broker does not answer: {err}")
    client.loop_start()
    end = time.monotonic() + seconds
    while time.monotonic() < end and not refused: time.sleep(0.2)
    client.disconnect()
    client.loop_stop()
    if refused: sys.exit(f"the broker refused the connection: {refused[0]}")
    return messages


def number(value: object) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def when(body: dict, received: float) -> dt.datetime:
    """The node's own time of a reading; the time it arrived when the node's clock is not set ("N/A")."""
    try:
        at = dt.datetime.fromisoformat(str(body.get("timestamp")))
    except ValueError:
        at = None
    return at if at and at.tzinfo else dt.datetime.fromtimestamp(received).astimezone()


def by_node(messages: list[dict]) -> dict[str, dict]:
    """Per node: rows [(time, {field: value})], the events, and the last heartbeat. Only known fields and words are kept."""
    nodes: dict[str, dict] = defaultdict(lambda: {"rows": [], "events": [], "status": None})
    for m in messages:
        node, _, kind = m["topic"].removeprefix(PREFIX).partition("/")
        if kind not in KINDS or not re.fullmatch(r"[A-Za-z0-9_-]+", node): continue
        try:
            body = json.loads(m["payload"])
        except ValueError:
            continue
        if not isinstance(body, dict): continue
        if kind == "sensors":
            values = {f: v for f in FIELDS if (v := number(body.get(f))) is not None}
            if values: nodes[node]["rows"].append((when(body, m["at"]), values))
        elif kind == "status":
            nodes[node]["status"] = body
        else:
            kept = {k: body[k] for k, words in WORDS.items() if isinstance(body.get(k), str) and body[k] in words}
            if kind == "state" and (temp := number(body.get("temp"))) is not None: kept["temp"] = int(temp)
            at = dt.datetime.fromtimestamp(m["at"]).astimezone()
            if kept: nodes[node]["events"].append((at, kind, kept, bool(m.get("retain"))))
    for node in nodes.values(): node["rows"].sort(key=lambda row: row[0])
    return dict(sorted(nodes.items()))


def show(field: str, value: float) -> str:
    return f"{value:.{FIELDS[field][1]}f}"


def thin(rows: list) -> tuple[list, int]:
    """At most MAX_ROWS rows: all of them, or the means of equal steps of time (and the step in seconds, 0 = raw)."""
    if len(rows) <= MAX_ROWS: return rows, 0
    start = rows[0][0]
    step = int((rows[-1][0] - start).total_seconds() // MAX_ROWS) + 1
    buckets: dict[int, list] = defaultdict(list)
    for at, values in rows: buckets[int((at - start).total_seconds() // step)].append(values)
    return [(start + dt.timedelta(seconds=i * step),
             {f: statistics.fmean(got) for f in FIELDS if (got := [v[f] for v in many if f in v])})
            for i, many in sorted(buckets.items())], step


def describe(name: str, node: dict) -> str:
    """One node as text: what it measures, the figures worked out here, its settings, then the rows."""
    rows, out = node["rows"], [f"# ノード {name}"]
    status = node["status"]
    if status:
        online = status.get("online") is True
        rssi, uptime = number(status.get("rssi")), number(status.get("uptime_s"))
        out.append("通信: " + ("接続中" if online else "切断") + (f"、電波強度 {rssi:.0f} dBm" if rssi is not None else "")
                   + (f"、ノード自体の連続稼働 {uptime / 3600:.1f} 時間" if uptime is not None else ""))
    for at, kind, kept, retained in node["events"]:
        # the broker hands a new listener the last settings at once: the time they arrive says nothing about when they were made
        label = "操作の結果" if kind == "command/result" else "設定"
        moment = "以前からの値。いつ設定したかは不明" if retained else f"{at:%H:%M:%S} に届いた"
        out.append(f"{label}（{moment}）: " + json.dumps(kept, ensure_ascii=False))
    if not rows: return "\n".join([*out, "測定値: 期間中に1件も届いていない"])

    fields = [f for f in FIELDS if any(f in values for _, values in rows)]
    gaps = [(a, b) for (a, _), (b, _) in zip(rows, rows[1:]) if (b - a).total_seconds() > GAP_SECONDS]
    out += [f"期間: {rows[0][0]:%Y-%m-%d %H:%M:%S} 〜 {rows[-1][0]:%H:%M:%S}（{(rows[-1][0] - rows[0][0]).total_seconds() / 60:.1f} 分、{len(rows)} 件）",
            "途切れ: " + ("、".join(f"{a:%H:%M:%S}〜{b:%H:%M:%S}" for a, b in gaps) or "なし"),
            "測っていない項目: " + ("、".join(FIELDS[f][0] for f in FIELDS if f not in fields) or "なし"),
            "", "## 集計（計算済み）", "変化 = 最後の1/5の平均 − 最初の1/5の平均（積算電力量は 最後 − 最初 = 期間中に使った量）", "項目,最初,最後,最小,最大,平均,変化"]
    for f in fields:
        got = [values[f] for _, values in rows if f in values]
        fifth = max(1, len(got) // 5)
        # a counter's change is what it counted; a reading's is taken from means, so that one noisy row does not decide it
        change = got[-1] - got[0] if f == "energy" else statistics.fmean(got[-fifth:]) - statistics.fmean(got[:fifth])
        figures = [got[0], got[-1], min(got), max(got), statistics.fmean(got)]
        out.append(",".join([FIELDS[f][0], *(show(f, v) for v in figures), f"{change:+.{FIELDS[f][1]}f}"]))
    out += ["", "## 項目の意味", *(f"- {FIELDS[f][0]}: {FIELDS[f][2]}" for f in fields if FIELDS[f][2])]
    kept, step = thin(rows)
    out += ["", "## 生データ" + (f"（{step} 秒ごとの平均）" if step else ""), "時刻," + ",".join(FIELDS[f][0] for f in fields)]
    out += [f"{at:%H:%M:%S}," + ",".join(show(f, values[f]) if f in values else "" for f in fields) for at, values in kept]
    return "\n".join(out)


def ask(env: dict[str, str], prompt: str, think: bool) -> tuple[str, dict]:
    body = {"model": need(env, "LLM_MODEL"), "temperature": 0.2, "max_tokens": 8000 if think else 1500,
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
            "chat_template_kwargs": {"enable_thinking": think}}
    request = urllib.request.Request(need(env, "LLM_BASE_URL").rstrip("/") + "/chat/completions", json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=300) as response: reply = json.load(response)
    except urllib.error.HTTPError as err:
        sys.exit(f"the model's server answered {err.code}: {err.read(500).decode('utf-8', 'replace')}")
    except (OSError, ValueError) as err:
        sys.exit(f"no answer from the model's server: {err}")
    choice = reply["choices"][0]
    text = (choice["message"].get("content") or "").strip()
    if choice.get("finish_reason") != "stop" or not text:
        sys.exit(f"the answer is not complete (finish_reason {choice.get('finish_reason')}):\n{text}")
    return text, reply.get("usage") or {}


def unknown_numbers(answer: str, given: str) -> list[str]:
    """The numbers of the answer that were not in the prompt, rounded or not (193,777, 19.4万 and 19万5000 are read as numbers)."""
    pattern = r"\d[\d,]*(?:\.\d+)?"
    known = {float(n.replace(",", "")) for part in re.split(r",(?!\d{3}(?!\d))", given) for n in re.findall(pattern, part)
             if n.replace(",", "")}
    known |= {float(n) for n in re.findall(r"\d+(?:\.\d+)?", given)}
    out: list[str] = []
    for m in re.finditer(rf"({pattern})(?:万(\d{{1,4}})?)?", answer):
        text, head, rest = m.group(), m.group(1).replace(",", ""), m.group(2)
        if rest: value, digits = float(head) * 10_000 + int(rest), len(rest.rstrip("0")) - len(rest)  # 19万5000: to the thousand
        elif text.endswith("万"): value, digits = float(head) * 10_000, len(head.partition(".")[2]) - 4
        else: value, digits = float(head), len(head.partition(".")[2])
        if not any(abs(round(k, digits) - value) < 1e-6 for k in known) and text not in out: out.append(text)
    return out


def main() -> None:
    args = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    args.add_argument("--minutes", type=float, default=2, help="how long to listen (default 2)")
    args.add_argument("--file", type=Path, help="explain the messages of this file (from --save) instead of listening")
    args.add_argument("--save", type=Path, help="keep the raw messages heard, one JSON object a line")
    args.add_argument("--ask", help="a question to answer from the data, instead of the general explanation")
    args.add_argument("--think", action="store_true", help="let the model reason first (slower)")
    args.add_argument("--show-prompt", action="store_true", help="print what the model would be sent, and stop")
    opt = args.parse_args()
    env = settings()
    if opt.file:
        messages = [json.loads(line) for line in opt.file.read_text(encoding="utf-8").splitlines() if line.strip()]
    else:
        need(env, "LLM_BASE_URL"), need(env, "LLM_MODEL")  # before the wait, not after it
        print(f"listening for {opt.minutes:g} min …", file=sys.stderr)
        messages = listen(env, opt.minutes * 60)
    if opt.save:
        opt.save.write_text("".join(json.dumps(m, ensure_ascii=False) + "\n" for m in messages), encoding="utf-8")
    nodes = by_node(messages)
    if not any(node["rows"] for node in nodes.values()): sys.exit("no sensor readings: nothing to explain")

    data = "\n\n".join(describe(name, node) for name, node in nodes.items())
    task = f"次の質問に、見出しを使わず3文以内で答えてください: {opt.ask}" if opt.ask else "このデータを説明してください。"
    prompt = f"{data}\n\n---\n{task}"
    if opt.show_prompt:
        print(prompt)
        return
    started = time.monotonic()
    answer, usage = ask(env, prompt, opt.think)
    print(answer)
    if odd := unknown_numbers(answer, prompt): print("\n[確認] 渡したデータにない数値: " + "、".join(odd))
    print(f"\n({need(env, 'LLM_MODEL')}, {time.monotonic() - started:.1f} s, {usage.get('prompt_tokens')} + "
          f"{usage.get('completion_tokens')} tokens)", file=sys.stderr)


if __name__ == "__main__":
    main()

"""Natural voice: turns text into speech with Kokoro, a free open voice model that runs on this computer.

Two ways in:
  - Home Assistant, over the Wyoming protocol (port 10210), next to Piper.
  - The family app open on this same computer, over http://localhost:10211/speak.
Nothing leaves the computer. The model (about 350 MB) is downloaded once into /data and checked.
"""
import asyncio
import hashlib
import io
import json
import os
import re
import threading
import time
import urllib.request
import wave
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from kokoro_onnx import Kokoro
from wyoming.audio import AudioChunk, AudioStart, AudioStop
from wyoming.event import Event
from wyoming.info import Attribution, Describe, Info, TtsProgram, TtsVoice
from wyoming.server import AsyncEventHandler, AsyncServer
from wyoming.tts import Synthesize

DATA = os.environ.get("DATA_DIR", "/data")
DEFAULT_VOICE = os.environ.get("NATURAL_VOICE") or "bf_emma"
SPEED = float(os.environ.get("NATURAL_VOICE_SPEED") or "1.0")
ORIGINS = {o for o in os.environ.get("APP_ORIGINS", "https://smart-calho.vercel.app").split(",") if o}
BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
FILES = {
    "kokoro-v1.0.onnx": "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
VOICES = {
    "bf_emma": "Emma (British)", "bf_isabella": "Isabella (British)", "bf_alice": "Alice (British)", "bf_lily": "Lily (British)",
    "bm_george": "George (British)", "bm_fable": "Fable (British)", "bm_lewis": "Lewis (British)", "bm_daniel": "Daniel (British)",
    "af_heart": "Heart (American)", "af_bella": "Bella (American)", "am_michael": "Michael (American)",
}
WIDTH, CHANNELS = 2, 1


def log(msg: str) -> None:
    print(f"[natural-voice] {msg}", flush=True)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fetch_model() -> None:
    os.makedirs(DATA, exist_ok=True)
    for name, digest in FILES.items():
        path = os.path.join(DATA, name)
        if os.path.exists(path) and sha256(path) == digest:
            continue
        for attempt in range(20):
            try:
                log(f"downloading {name}")
                urllib.request.urlretrieve(f"{BASE}/{name}", path + ".part")
                if sha256(path + ".part") != digest:
                    raise ValueError("the download doesn't match the expected file")
                os.replace(path + ".part", path)
                break
            except Exception as e:
                log(f"download failed ({e}); trying again in 15 s")
                time.sleep(15)
        else:
            raise SystemExit(f"Couldn't download {name}")


def tidy(text: str) -> str:
    """Say symbols the way people do."""
    text = re.sub(r"\s*&\s*", " and ", text)
    text = re.sub(r"\b(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b", lambda m: f"{m[1]}{' ' + m[2] if m[2] and m[2] != '00' else ''} {m[3][0].upper()} M", text, flags=re.I)
    return re.sub(r"[*_#`]+", "", text).strip()


def sentences(text: str) -> list[str]:
    """Short pieces, so the first words are heard quickly."""
    return [s for s in re.split(r"(?<=[.!?:])\s+", tidy(text)) if re.search(r"\w", s)]


class Speaker:
    def __init__(self) -> None:
        self.model = Kokoro(os.path.join(DATA, "kokoro-v1.0.onnx"), os.path.join(DATA, "voices-v1.0.bin"))
        self.lock = threading.Lock()
        self.rate = 24000

    def pcm(self, sentence: str, voice: str | None) -> bytes:
        v = voice if voice in VOICES else DEFAULT_VOICE
        with self.lock:
            audio, self.rate = self.model.create(sentence, voice=v, speed=SPEED, lang="en-gb" if v[0] == "b" else "en-us")
        gap = np.zeros(int(self.rate * 0.12), dtype=np.float32)
        return (np.clip(np.concatenate([audio, gap]), -1, 1) * 32767).astype("<i2").tobytes()

    def wav(self, text: str, voice: str | None) -> bytes:
        body = b"".join(self.pcm(s, voice) for s in sentences(text))
        out = io.BytesIO()
        with wave.open(out, "wb") as w:
            w.setnchannels(CHANNELS); w.setsampwidth(WIDTH); w.setframerate(self.rate)
            w.writeframes(body)
        return out.getvalue()


def info() -> Info:
    by = Attribution(name="hexgrad", url="https://huggingface.co/hexgrad/Kokoro-82M")
    return Info(tts=[TtsProgram(
        name="kokoro", description="Natural voice", attribution=by, installed=True, version="1.0",
        voices=[TtsVoice(name=k, description=d, attribution=by, installed=True, version="1.0", languages=["en_GB" if k[0] == "b" else "en_US"]) for k, d in VOICES.items()],
    )])


class Handler(AsyncEventHandler):
    def __init__(self, speaker: Speaker, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.speaker = speaker

    async def handle_event(self, event: Event) -> bool:
        if Describe.is_type(event.type):
            await self.write_event(info().event())
        elif Synthesize.is_type(event.type):
            req = Synthesize.from_event(event)
            await self.write_event(AudioStart(rate=self.speaker.rate, width=WIDTH, channels=CHANNELS).event())
            for s in sentences(req.text):
                data = await asyncio.to_thread(self.speaker.pcm, s, req.voice.name if req.voice else None)
                for i in range(0, len(data), 8192):
                    await self.write_event(AudioChunk(audio=data[i:i + 8192], rate=self.speaker.rate, width=WIDTH, channels=CHANNELS).event())
            await self.write_event(AudioStop().event())
        return True


def web(speaker: Speaker) -> type[BaseHTTPRequestHandler]:
    class Web(BaseHTTPRequestHandler):
        def head(self, status: int, kind: str = "text/plain", length: int = 0) -> None:
            self.send_response(status)
            origin = self.headers.get("Origin", "")
            if origin in ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Headers", "content-type")
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.send_header("Vary", "Origin")
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(length))
            self.end_headers()

        def do_OPTIONS(self) -> None:
            self.head(204)

        def do_POST(self) -> None:
            try:
                if self.path != "/speak" or self.headers.get("Origin", "") not in ORIGINS:
                    return self.head(403)
                size = int(self.headers.get("Content-Length") or 0)
                if size > 8000:
                    return self.head(413)
                req = json.loads(self.rfile.read(size))
                audio = speaker.wav(str(req["text"])[:800], req.get("voice"))
            except Exception as e:
                log(f"couldn't speak: {e}")
                return self.head(400)
            self.head(200, "audio/wav", len(audio))
            self.wfile.write(audio)

        def log_message(self, *_: object) -> None:
            pass

    return Web


async def main() -> None:
    fetch_model()
    speaker = Speaker()
    speaker.pcm("Ready.", None)  # warm up, so the first answer isn't slow
    threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", 10211), web(speaker)).serve_forever, daemon=True).start()
    log(f"ready with {VOICES.get(DEFAULT_VOICE, DEFAULT_VOICE)}")
    await AsyncServer.from_uri("tcp://0.0.0.0:10210").run(partial(Handler, speaker))


if __name__ == "__main__":
    asyncio.run(main())

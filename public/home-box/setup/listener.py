"""Wake word for the family app open on this same computer.

The app sends microphone sound to ws://localhost:10212. This waits for the wake word, records the command until
the person stops talking, turns it into text with Whisper and sends the text back. The app then does the rest.
Sound is only ever held in memory for a few seconds; nothing is saved and no sound leaves this computer.

App → here:  raw sound, 16 kHz 16-bit mono
Here → app:  {"type": "ready" | "wake" | "text" | "nothing" | "error", ...}
"""
import asyncio
import json
import os
import re
from collections import deque

import websockets
from pysilero_vad import SileroVoiceActivityDetector
from wyoming.asr import Transcribe, Transcript
from wyoming.audio import AudioChunk, AudioStart, AudioStop
from wyoming.client import AsyncClient
from wyoming.info import Describe, Info
from wyoming.wake import Detect, Detection

RATE, WIDTH, CHANNELS = 16000, 2, 1
BYTES_PER_S = RATE * WIDTH
FORMAT = {"rate": RATE, "width": WIDTH, "channels": CHANNELS}
WAKE_URI = os.environ.get("WAKE_URI", "tcp://openwakeword:10400")
WHISPER_URI = os.environ.get("WHISPER_URI", "tcp://whisper:10300")
WAKE_WORD = os.environ.get("WAKE_WORD") or "hey_jarvis"
ORIGINS = [o for o in os.environ.get("APP_ORIGINS", "https://smart-calho.vercel.app").split(",") if o]
PORT = int(os.environ.get("PORT", "10212"))

BEFORE = 0.4        # sound kept from just before the wake word was noticed, so a command said in one breath isn't cut
SILENCE = 0.9       # this much quiet means the person has finished
NO_SPEECH = 5.0     # nothing said after the wake word
LONGEST = 12.0
SPEECH = 0.5        # how sure the voice detector must be


def log(msg: str) -> None:
    print(f"[listener] {msg}", flush=True)


def strip_wake_word(text: str) -> str:
    """'Hey Jarvis, what's on tomorrow?' → "what's on tomorrow?" (the end of the wake word can be in the recording)."""
    last = WAKE_WORD.split("_")[-1]
    return re.sub(rf"^\W*(?:(?:hey|hay|hi|okay|ok)\W+)?{re.escape(last)}(?:'?s)?\b\W*", "", text.strip(), flags=re.I).strip()


# Whisper invents these when it is given noise or silence.
NOISE = re.compile(r"^\W*(?:thank you(?: for watching| very much)?|thanks for watching|you|bye|\[.*\]|\(.*\))?\W*$", re.I)


async def wake_model() -> str:
    async with AsyncClient.from_uri(WAKE_URI) as c:
        await c.write_event(Describe().event())
        while event := await asyncio.wait_for(c.read_event(), 10):
            if Info.is_type(event.type):
                names = [m.name for p in Info.from_event(event).wake for m in p.models]
                name = next((n for n in names if n.startswith(WAKE_WORD)), None)
                if not name:
                    raise RuntimeError(f"no wake word called {WAKE_WORD}; there is {', '.join(names)}")
                return name
    raise RuntimeError("the wake word engine didn't answer")


async def transcribe(sound: bytes) -> str:
    async with AsyncClient.from_uri(WHISPER_URI) as c:
        await c.write_event(Transcribe(language="en").event())
        await c.write_event(AudioStart(**FORMAT).event())
        for i in range(0, len(sound), 8192):
            await c.write_event(AudioChunk(audio=sound[i:i + 8192], **FORMAT).event())
        await c.write_event(AudioStop().event())
        while event := await asyncio.wait_for(c.read_event(), 30):
            if Transcript.is_type(event.type):
                return Transcript.from_event(event).text.strip()
    return ""


class Session:
    def __init__(self, ws) -> None:
        self.ws = ws
        self.sound: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=200)
        self.vad = SileroVoiceActivityDetector()

    async def tell(self, kind: str, **more: object) -> None:
        await self.ws.send(json.dumps({"type": kind, **more}))

    async def receive(self) -> None:
        """Runs for the whole connection; None marks the end."""
        try:
            async for msg in self.ws:
                if isinstance(msg, bytes) and msg and len(msg) % 2 == 0:
                    if self.sound.full():
                        self.sound.get_nowait()  # too slow: drop the oldest rather than fall behind
                    self.sound.put_nowait(msg)
        except websockets.ConnectionClosed:
            pass
        finally:
            if self.sound.full():
                self.sound.get_nowait()
            self.sound.put_nowait(None)

    async def next(self, timeout: float | None = None) -> bytes:
        chunk = await asyncio.wait_for(self.sound.get(), timeout)
        if chunk is None:
            raise EOFError
        return chunk

    async def wait_for_wake_word(self, model: str) -> bytes:
        """Returns the last moment of sound, which may hold the start of the command."""
        recent: deque[bytes] = deque()
        held = 0
        async with AsyncClient.from_uri(WAKE_URI) as c:
            await c.write_event(Detect(names=[model]).event())
            await c.write_event(AudioStart(**FORMAT).event())

            async def heard() -> None:
                while event := await c.read_event():
                    if Detection.is_type(event.type):
                        return
                raise ConnectionError("the wake word engine stopped")

            listening = asyncio.create_task(heard())
            try:
                while not listening.done():
                    chunk = await self.next()
                    recent.append(chunk)
                    held += len(chunk)
                    while held - len(recent[0]) > BEFORE * BYTES_PER_S:
                        held -= len(recent.popleft())
                    await c.write_event(AudioChunk(audio=chunk, **FORMAT).event())
                listening.result()
            finally:
                listening.cancel()
        return b"".join(recent)

    async def record_command(self, start: bytes) -> bytes:
        """Until they stop talking. Empty if nothing was said."""
        self.vad.reset()
        sound, pending = bytearray(start), bytearray()
        size = self.vad.chunk_bytes()
        spoken = quiet = total = 0.0
        while total < LONGEST:
            chunk = await self.next(NO_SPEECH)
            sound += chunk
            pending += chunk
            while len(pending) >= size:
                step = size / BYTES_PER_S
                talking = self.vad.process_chunk(bytes(pending[:size])) >= SPEECH
                del pending[:size]
                total += step
                if talking:
                    spoken += step
                    quiet = 0.0
                else:
                    quiet += step
            if spoken >= 0.25 and quiet >= SILENCE:
                break
            if spoken < 0.25 and total >= NO_SPEECH:
                return b""
        return bytes(sound)

    async def run(self) -> None:
        receiving = asyncio.create_task(self.receive())
        try:
            model = await wake_model()
            await self.tell("ready", word=WAKE_WORD.replace("_", " "))
            while True:
                start = await self.wait_for_wake_word(model)
                await self.tell("wake")
                try:
                    command = await self.record_command(start)
                except asyncio.TimeoutError:
                    command = b""
                text = strip_wake_word(await transcribe(command)) if command else ""
                if NOISE.match(text):
                    await self.tell("nothing")
                else:
                    await self.tell("text", text=text)
        except (EOFError, websockets.ConnectionClosed):
            pass
        except Exception as e:
            log(f"stopped: {e}")
            try:
                await self.tell("error", message=str(e))
            except websockets.ConnectionClosed:
                pass
        finally:
            receiving.cancel()


async def main() -> None:
    async def serve(ws) -> None:
        await Session(ws).run()

    # Only the family app may connect: a page from any other site is refused.
    async with websockets.serve(serve, "0.0.0.0", PORT, origins=ORIGINS, max_size=64 * 1024, ping_interval=20):
        log(f"ready; say \"{WAKE_WORD.replace('_', ' ')}\"")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())

/**
 * Wake word on the computer that runs the Home Box: microphone → Home Box (ws://localhost) → text of the command.
 * The browser can't pass a USB microphone to Docker on a Mac, but it can send it the sound.
 */
const LISTENER_URL = 'ws://localhost:10212'
const FLAG = 'fsc_wake_word'
const CHANGED = 'fsc-wake-word'

export const wakeWordOn = () => { try { return localStorage.getItem(FLAG) === 'on' } catch { return false } }
export function setWakeWord(on: boolean) {
  try { if (on) localStorage.setItem(FLAG, 'on'); else localStorage.removeItem(FLAG) } catch { /* ignore */ }
  window.dispatchEvent(new Event(CHANGED))
}
export function onWakeWordChange(fn: () => void) { window.addEventListener(CHANGED, fn); return () => window.removeEventListener(CHANGED, fn) }

// Nothing is sent while the app is answering or the mic button is open, so it never hears itself.
let pauses = 0
export function pauseWakeWord(): () => void {
  pauses++
  let done = false
  return () => { if (!done) { done = true; pauses-- } }
}

export type WakeState = 'starting' | 'listening' | 'tap' | 'blocked' | 'no-mic' | 'no-box'
export interface WakeEvents { state: (s: WakeState) => void; wake: () => void; text: (t: string) => void; nothing: () => void }

const WORKLET = `registerProcessor('fsc-mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Int16Array(1280); this.n = 0 }
  process(inputs) {
    const ch = inputs[0][0]
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.out[this.n++] = Math.max(-1, Math.min(1, ch[i])) * 32767
      if (this.n === this.out.length) { this.port.postMessage(this.out.slice().buffer); this.n = 0 }
    }
    return true
  }
})`

/** Listens until the returned function is called, reconnecting by itself. Stopping lets go of the microphone. */
export function startWakeWord(on: WakeEvents): () => void {
  let stopped = false
  let ws: WebSocket | null = null
  let ready = false
  let stream: MediaStream | null = null
  let ctx: AudioContext | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  const tapped = () => { void ctx?.resume() }

  const report = () => {
    if (stopped) return
    if (ctx && ctx.state !== 'running') on.state('tap')
    else on.state(ready ? 'listening' : 'no-box')
  }

  function connect() {
    if (stopped) return
    ready = false
    const s = new WebSocket(LISTENER_URL)
    s.binaryType = 'arraybuffer'
    ws = s
    s.onmessage = (e) => {
      if (stopped || ws !== s) return
      const m = JSON.parse(e.data as string) as { type: string; text?: string }
      if (m.type === 'ready') { ready = true; report() }
      else if (m.type === 'wake') on.wake()
      else if (m.type === 'text' && m.text) on.text(m.text)
      else if (m.type === 'nothing') on.nothing()
    }
    s.onclose = () => { if (stopped || ws !== s) return; ready = false; report(); on.nothing(); retry = setTimeout(connect, 5000) }
  }

  async function begin() {
    on.state('starting')
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch (e) {
      if (stopped) return
      const blocked = (e as DOMException).name === 'NotAllowedError'
      on.state(blocked ? 'blocked' : 'no-mic')
      if (!blocked) retry = setTimeout(() => void begin(), 10000) // perhaps it gets plugged in
      return
    }
    if (stopped) { stream.getTracks().forEach((t) => t.stop()); return }
    // Unplugged: start again when it is back
    stream.getAudioTracks()[0].onended = () => { if (stopped) return; close(); on.nothing(); void begin() }
    ctx = new AudioContext({ sampleRate: 16000 })
    ctx.onstatechange = report
    const code = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    try { await ctx.audioWorklet.addModule(code) } finally { URL.revokeObjectURL(code) }
    if (stopped) { close(); return }
    const node = new AudioWorkletNode(ctx, 'fsc-mic', { numberOfOutputs: 0 })
    node.port.onmessage = (e) => {
      if (pauses === 0 && ready && ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 100_000) ws.send(e.data as ArrayBuffer)
    }
    ctx.createMediaStreamSource(stream).connect(node)
    window.addEventListener('pointerdown', tapped) // browsers may hold sound back until the first touch
    void ctx.resume()
    connect()
  }

  function close() {
    clearTimeout(retry)
    window.removeEventListener('pointerdown', tapped)
    const s = ws; ws = null; ready = false
    s?.close()
    stream?.getTracks().forEach((t) => { t.onended = null; t.stop() }); stream = null
    if (ctx) { ctx.onstatechange = null; void ctx.close().catch(() => undefined); ctx = null }
  }

  void begin().catch(() => { if (!stopped) on.state('no-mic') })
  return () => { stopped = true; close() }
}

/** A soft two-note sound, so you know it heard you without looking. */
export function chime() {
  try {
    const c = new AudioContext()
    ;[660, 880].forEach((hz, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.09
      o.frequency.value = hz
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16)
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.17)
    })
    setTimeout(() => void c.close(), 600)
  } catch { /* no sound */ }
}

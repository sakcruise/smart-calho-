/**
 * Reading answers out loud. On the computer that runs the Home Box, answers can use its natural voice (Kokoro);
 * everywhere else the best voice the device has.
 */
import { cacheGet, cacheSet } from '../../lib/cache'
import { getSetting, setSetting } from '../../lib/settings'

const NATURAL_URL = 'http://localhost:10211/speak'
const FLAG = 'fsc_natural_voice'

export const naturalVoiceOn = () => { try { return localStorage.getItem(FLAG) === 'on' } catch { return false } }
export function setNaturalVoice(on: boolean) { try { if (on) localStorage.setItem(FLAG, 'on'); else localStorage.removeItem(FLAG) } catch { /* ignore */ } }

/** The family's chosen natural voice; one choice for every screen. */
export const NATURAL_VOICES = [
  { id: 'bf_emma', name: 'Emma' }, { id: 'af_heart', name: 'Heart' }, { id: 'bf_isabella', name: 'Isabella' },
  { id: 'bm_george', name: 'George' }, { id: 'bm_fable', name: 'Fable' },
]
const VOICE_SETTING = 'natural_voice'
export const familyVoice = () => cacheGet<string>(`setting:${VOICE_SETTING}`) ?? 'bf_emma'
export const refreshFamilyVoice = () => getSetting<string>(VOICE_SETTING, 'bf_emma')
export async function setFamilyVoice(id: string) { cacheSet(`setting:${VOICE_SETTING}`, id); await setSetting(VOICE_SETTING, id) }

let playing: HTMLAudioElement | null = null
let turn = 0

export function stopSpeaking() {
  turn++
  playing?.pause(); playing = null
  try { window.speechSynthesis?.cancel() } catch { /* ignore */ }
}

// Apple's joke voices claim to be British English and sort first, so "the first en-GB voice" often picked one.
const JOKE = /eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley/i
function score(v: SpeechSynthesisVoice): number {
  const lang = v.lang.replace('_', '-')
  if (!lang.startsWith('en') || JOKE.test(v.name)) return -1
  return (lang === 'en-GB' ? 10 : 0) + (/natural|neural|premium|siri/i.test(v.name) ? 8 : /enhanced|online/i.test(v.name) ? 6 : /google/i.test(v.name) ? 4 : 0) + (/female|kate|serena|sonia|libby|stephanie|martha/i.test(v.name) ? 1 : 0)
}
export function bestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  return voices.filter((v) => score(v) >= 0).sort((a, b) => score(b) - score(a))[0] ?? null
}
// Some browsers only list voices after being asked once.
try { window.speechSynthesis?.getVoices() } catch { /* ignore */ }

/** Resolves when it has finished talking. */
function speakWithDevice(text: string): Promise<void> {
  return new Promise((resolve) => { try {
    const synth = window.speechSynthesis
    if (!synth) { resolve(); return }
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'en-GB'
    const voice = bestVoice(synth.getVoices())
    if (voice) u.voice = voice
    u.onend = () => resolve(); u.onerror = () => resolve()
    setTimeout(resolve, 2000 + text.length * 120) // some browsers never say they finished
    synth.speak(u)
  } catch { resolve() } })
}

async function fetchSpeech(text: string): Promise<string> {
  const r = await fetch(NATURAL_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice: familyVoice() }), signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`voice ${r.status}`)
  return URL.createObjectURL(await r.blob())
}

function play(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const a = new Audio(url)
    playing = a
    const end = () => { URL.revokeObjectURL(url); resolve() }
    a.onended = end; a.onpause = end; a.onerror = () => reject(new Error('audio'))
    a.play().catch(reject)
  })
}

/** Sentence by sentence, fetching the next one while the current one plays, so it starts quickly. */
async function speakNaturally(text: string, mine: number) {
  const parts = text.split(/(?<=[.!?])\s+/).filter((s) => /\w/.test(s))
  let next: Promise<string> | null = parts.length ? fetchSpeech(parts[0]) : null
  for (let i = 0; i < parts.length; i++) {
    let url: string
    try { url = await next! } catch {
      if (mine === turn) await speakWithDevice(parts.slice(i).join(' ')) // Home Box stopped: finish with the device's voice
      return
    }
    next = i + 1 < parts.length ? fetchSpeech(parts[i + 1]) : null
    next?.catch(() => undefined)
    if (mine !== turn) { URL.revokeObjectURL(url); return }
    await play(url)
    if (mine !== turn) return
  }
}

/** Says it, and resolves when it has finished (or was stopped). */
export async function speak(text: string): Promise<void> {
  stopSpeaking()
  if (naturalVoiceOn()) await speakNaturally(text, turn).catch(() => undefined)
  else await speakWithDevice(text)
}

/** Try the Home Box voice on this computer; keeps it on only if it worked. */
export async function tryNaturalVoice(): Promise<boolean> {
  stopSpeaking()
  try {
    const url = await fetchSpeech("Hello! This is how I'll sound from now on.")
    setNaturalVoice(true)
    void play(url).catch(() => undefined)
    return true
  } catch { setNaturalVoice(false); return false }
}

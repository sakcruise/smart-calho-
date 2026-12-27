import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff } from 'lucide-react'
import { askFamily } from './ask'
import { speak, stopSpeaking } from './speak'
import { chime, onWakeWordChange, pauseWakeWord, startWakeWord, wakeWordOn, type WakeState } from './wake'

const HINT: Record<WakeState, string> = {
  starting: 'Starting…', listening: 'Say "Hey Jarvis"', tap: 'Touch the screen to start listening',
  blocked: 'Microphone blocked in the browser', 'no-mic': 'No microphone found', 'no-box': 'Home Box not answering',
}

/** "Hey Jarvis" on this screen: a listening light with mute, and a bubble with what was heard and the answer. */
export function WakeWord({ quiet }: { quiet: boolean }) {
  const [on, setOn] = useState(wakeWordOn)
  useEffect(() => onWakeWordChange(() => setOn(wakeWordOn())), [])
  return on ? <Listener quiet={quiet} /> : null
}

function Listener({ quiet }: { quiet: boolean }) {
  const [muted, setMuted] = useState(false)
  const [state, setState] = useState<WakeState>('starting')
  const [talk, setTalk] = useState<{ phase: 'listening' | 'thinking' | 'answered'; heard?: string; answer?: string; ok?: boolean } | null>(null)
  const hide = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const off = muted || quiet

  useEffect(() => {
    if (off) return
    let gone = false
    const stop = startWakeWord({
      state: setState,
      wake: () => { clearTimeout(hide.current); stopSpeaking(); chime(); setTalk({ phase: 'listening' }) },
      nothing: () => setTalk((t) => (t?.phase === 'listening' ? null : t)),
      text: (heard) => {
        setTalk({ phase: 'thinking', heard })
        const resume = pauseWakeWord()
        void (async () => {
          try {
            const a = await askFamily(heard)
            if (gone) return
            setTalk({ phase: 'answered', heard, answer: a.text, ok: a.ok })
            await speak(a.text)
          } finally {
            resume()
            if (!gone) hide.current = setTimeout(() => setTalk(null), 6000)
          }
        })()
      },
    })
    return () => { gone = true; stop(); clearTimeout(hide.current); setTalk(null) }
  }, [off])

  const good = !off && state === 'listening'
  const label = quiet ? 'Not listening: quiet hours' : muted ? 'Microphone off' : HINT[state]
  return (
    <>
      <button type="button" disabled={quiet} onClick={() => { setMuted((m) => !m); stopSpeaking() }} aria-pressed={!off}
        aria-label={`${label}. ${muted ? 'Turn the microphone on' : 'Turn the microphone off'}`}
        className="fixed bottom-[6.75rem] right-24 z-30 flex max-w-[calc(100vw-8rem)] items-center gap-2 rounded-full border-2 border-line bg-white py-2 pl-3 pr-4 text-sm font-extrabold text-ink-2 shadow-lg lg:bottom-[9.75rem] lg:right-[8.25rem] lg:text-base">
        <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-full ${good ? 'bg-green-600' : off ? 'bg-faint' : 'bg-amber'}`} />
        {off ? <MicOff aria-hidden="true" size={18} className="shrink-0" /> : <Mic aria-hidden="true" size={18} className="shrink-0" />}
        <span className="truncate">{label}</span>
      </button>
      {talk && (
        <div role="status" aria-live="polite" data-keep onClick={() => { stopSpeaking(); if (talk.phase === 'answered') setTalk(null) }}
          className="fixed inset-x-4 bottom-44 z-50 mx-auto flex max-w-2xl items-start gap-4 rounded-[28px] bg-ink p-5 text-cream shadow-2xl lg:bottom-60 lg:p-6">
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ink ${talk.phase === 'answered' && !talk.ok ? 'bg-white/80' : 'bg-amber'} ${talk.phase === 'answered' ? '' : 'animate-pulse'}`}><Mic aria-hidden="true" /></span>
          <div className="flex min-w-0 flex-col gap-1">
            {talk.heard && <span className="text-base font-bold text-line lg:text-lg">"{talk.heard}"</span>}
            <span className="text-xl font-black lg:text-2xl">{talk.phase === 'listening' ? "I'm listening…" : talk.phase === 'thinking' ? 'One moment…' : talk.answer}</span>
          </div>
        </div>
      )}
    </>
  )
}

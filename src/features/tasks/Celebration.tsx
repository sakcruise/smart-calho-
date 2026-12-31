import { useEffect, useMemo } from 'react'
import { isMuted } from '../../lib/sound'
import { sayCheer } from './cheers'

const COLOURS = ['#F2A51A', '#8B6CE6', '#3E8EE0', '#2BB3A0', '#F26B5B', '#2E9E63']

export interface CelebrationInfo {
  key: number
  colour: string
  title: string
  subtitle: string
  /** A bigger moment: dancing star, more confetti, stays longer, tap to close. */
  big?: boolean
  /** Said out loud when it appears. */
  say?: string
}

const DANCES = ['fsc-jump .7s ease-in-out infinite', 'fsc-sway .9s ease-in-out infinite', 'fsc-twirl 1.6s ease-in-out infinite']

/** A happy star that dances. */
function DancingStar({ colour, size, dance }: { colour: string; size: string; dance: string }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" className={`fsc-dance ${size}`} style={{ animation: dance }}>
      <path d="M60 8 L74 42 L111 45 L83 69 L92 105 L60 86 L28 105 L37 69 L9 45 L46 42 Z" fill="#F2A51A" stroke={colour} strokeWidth="6" strokeLinejoin="round" />
      <circle cx="49" cy="56" r="5" fill="#1D1F24" /><circle cx="71" cy="56" r="5" fill="#1D1F24" />
      <path d="M46 67 Q60 84 74 67 Z" fill="#1D1F24" />
      <circle cx="40" cy="66" r="4.5" fill="#F26B5B" opacity=".6" /><circle cx="80" cy="66" r="4.5" fill="#F26B5B" opacity=".6" />
    </svg>
  )
}

/** Confetti burst plus a message, gone after ~2 s (5.5 s for a big moment). Respects reduced motion. */
export function Celebration({ info, onDone, confettiOnly = false }: { info: CelebrationInfo; onDone: () => void; confettiOnly?: boolean }) {
  const lasts = info.big ? 5500 : confettiOnly ? 1600 : 2200
  useEffect(() => {
    const id = setTimeout(onDone, lasts)
    return () => clearTimeout(id)
  }, [info.key, onDone, lasts])
  useEffect(() => { if (info.say) return sayCheer(info.say) }, [info.key, info.say])
  const dance = useMemo(() => DANCES[Math.floor(Math.random() * DANCES.length)], [info.key])

  const pieces = useMemo(() => Array.from({ length: info.big ? 110 : 48 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2 + Math.random() * 0.3
    const dist = 260 + Math.random() * 280
    return {
      dx: Math.cos(angle) * dist,
      dy: Math.sin(angle) * dist - 120,
      rot: Math.random() * 720 - 360,
      colour: COLOURS[i % COLOURS.length],
      w: 10 + Math.random() * 10,
      h: 14 + Math.random() * 14,
      delay: info.big ? Math.floor(i / 48) * 0.7 + Math.random() * 0.15 : Math.random() * 0.08,
    }
  }), [info.key, info.big])

  return (
    <div data-keep onClick={info.big ? onDone : undefined} className={`fixed inset-0 z-[60] flex items-center justify-center ${info.big ? 'bg-ink/40' : 'pointer-events-none'}`} aria-live="polite">
      <style>{`
        @keyframes fsc-burst { 0% { transform: translate(0,0) rotate(0); opacity: 1 } 100% { transform: translate(var(--dx), var(--dy)) rotate(var(--rot)); opacity: 0 } }
        @keyframes fsc-pop { 0% { transform: scale(.6); opacity: 0 } 18% { transform: scale(1.08); opacity: 1 } 30% { transform: scale(1) } 85% { opacity: 1 } 100% { opacity: 0 } }
        @media (prefers-reduced-motion: reduce) { .fsc-piece { display: none } .fsc-dance { animation: none !important } }
        @keyframes fsc-stay { 0% { transform: scale(.6); opacity: 0 } 6% { transform: scale(1.08); opacity: 1 } 10% { transform: scale(1) } 95% { opacity: 1 } 100% { opacity: 0 } }
        @keyframes fsc-jump { 0%,100% { transform: translateY(0) scale(1.06,.94) } 50% { transform: translateY(-22%) scale(.97,1.04) } }
        @keyframes fsc-sway { 0%,100% { transform: rotate(-16deg) } 50% { transform: rotate(16deg) } }
        @keyframes fsc-twirl { 0% { transform: rotate(0) } 50% { transform: rotate(360deg) scale(1.12) } 100% { transform: rotate(360deg) } }
      `}</style>
      {pieces.map((p, i) => (
        <span key={i} className="fsc-piece absolute left-1/2 top-1/2 rounded-sm"
          style={{
            width: p.w, height: p.h, background: p.colour,
            ['--dx' as string]: `${p.dx}px`, ['--dy' as string]: `${p.dy}px`, ['--rot' as string]: `${p.rot}deg`,
            animation: `fsc-burst 1.2s cubic-bezier(.15,.7,.3,1) ${p.delay}s forwards`,
          }} />
      ))}
      {!confettiOnly && <div className="mx-4 flex flex-col items-center gap-2 rounded-[36px] bg-white px-8 py-8 text-center shadow-2xl lg:px-14 lg:py-10"
        style={{ animation: `${info.big ? 'fsc-stay' : 'fsc-pop'} ${lasts}ms ease-out forwards`, borderTop: `12px solid ${info.colour}` }}>
        {(info.big || info.say) && <DancingStar colour={info.colour} dance={dance} size={info.big ? 'h-32 w-32 lg:h-48 lg:w-48' : 'h-20 w-20 lg:h-24 lg:w-24'} />}
        <span className={`max-w-[16em] text-balance font-black leading-tight ${info.big ? 'text-4xl lg:text-6xl' : 'text-3xl lg:text-5xl'}`}>{info.title}</span>
        <span className="text-xl font-extrabold text-muted lg:text-2xl">{info.subtitle}</span>
      </div>}
    </div>
  )
}

/** A rising three-note "ta-da"; silent until the screen has been touched once. */
export function cheer() {
  if (isMuted()) return
  try {
    const ctx = new AudioContext()
    ;[523.25, 659.25, 783.99].forEach((f, i) => {
      const at = ctx.currentTime + i * 0.11
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.type = 'triangle'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.22, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.45)
      o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.5)
    })
  } catch { /* no audio available */ }
}

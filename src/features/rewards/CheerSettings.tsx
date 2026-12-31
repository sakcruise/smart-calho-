import { useEffect, useState } from 'react'
import type { FamilyMember } from '../../lib/types'
import { getSetting, setSetting } from '../../lib/settings'
import { speak } from '../voice/speak'
import { cheerFor, type CheerLevel, type Moment } from '../tasks/cheers'

const LEVELS: { id: CheerLevel; label: string }[] = [
  { id: 'all', label: 'Every task' }, { id: 'big', label: 'Finished lists and goals' }, { id: 'off', label: 'Not out loud' },
]
const SAMPLES: Moment[] = ['tick', 'morning', 'afternoon', 'evening', 'day']

/** Parents: how often the app cheers a child on out loud. */
export function CheerSettings({ members }: { members: FamilyMember[] }) {
  const kids = members.filter((m) => m.role === 'kid')
  const [level, setLevel] = useState<CheerLevel>('all')
  const [heard, setHeard] = useState('')
  useEffect(() => { void getSetting<CheerLevel>('cheers', 'all').then(setLevel) }, [])
  if (!kids.length) return null

  function sample() {
    const text = cheerFor(SAMPLES[Math.floor(Math.random() * SAMPLES.length)], kids[Math.floor(Math.random() * kids.length)].name)
    setHeard(text)
    void speak(text)
  }
  return (
    <section className="flex flex-col gap-3 rounded-[24px] bg-white p-5">
      <h2 className="text-xl font-black lg:text-2xl">Cheer them on</h2>
      <p className="font-bold text-muted">A cheerful message with the child's name, different each time. When should it be said out loud?</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Say cheers out loud">
        {LEVELS.map((l) => (
          <button key={l.id} type="button" aria-pressed={level === l.id} onClick={() => { setLevel(l.id); void setSetting('cheers', l.id) }}
            className={`rounded-full border-2 px-4 py-2.5 font-extrabold ${level === l.id ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink-2'}`}>{l.label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={sample} className="rounded-full bg-amber px-5 py-2.5 font-extrabold">Hear one</button>
        <span className="min-w-0 font-bold text-ink-2" aria-live="polite">{heard && `"${heard}"`}</span>
      </div>
      <p className="text-sm font-bold text-muted">Silent in quiet hours, and on any screen where the speaker button on Tasks is off.</p>
    </section>
  )
}

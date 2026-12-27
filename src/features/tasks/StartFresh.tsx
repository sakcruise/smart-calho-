import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { supabase } from '../../lib/supabase'

/** Parents: clear every tick and streak so all tasks begin again today. Can be undone for a day. */
export function StartFresh({ day, onDone }: { day: string; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [clearStars, setClearStars] = useState(false)
  const [doneAt, setDoneAt] = useState<string | null>(null)
  const [undoing, setUndoing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => { void supabase?.rpc('last_task_reset').then(({ data }) => setDoneAt(typeof data === 'string' ? data : null)) }, [])

  async function go(what: 'reset' | 'undo') {
    if (!supabase || busy) return
    setBusy(true); setFailed(false)
    const { data, error } = what === 'reset'
      ? await supabase.rpc('reset_tasks', { p_day: day, p_clear_stars: clearStars })
      : await supabase.rpc('undo_reset_tasks')
    setBusy(false)
    if (error) { setFailed(true); return }
    setDoneAt(what === 'reset' ? (data as string) : null)
    setOpen(false); setUndoing(false); onDone()
  }

  const choice = (on: boolean) => `flex flex-col rounded-2xl border-2 px-4 py-3 text-left ${on ? 'border-ink bg-white' : 'border-line bg-white/50'}`
  return (
    <>
      <button type="button" onClick={() => { setFailed(false); setClearStars(false); setOpen(true) }}
        className="flex items-center gap-2 rounded-full border-2 border-line bg-white px-4 py-2 font-extrabold text-ink-2"><RotateCcw aria-hidden="true" size={18} />Start fresh from today</button>
      {doneAt && (
        <button type="button" onClick={() => { setFailed(false); setUndoing(true) }} className="rounded-full px-2 py-2 font-extrabold text-muted underline underline-offset-4">
          Undo the reset from {new Date(doneAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
        </button>
      )}
      {(open || undoing) && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-6" onClick={() => { setOpen(false); setUndoing(false) }}>
          <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-xl flex-col gap-4 overflow-auto rounded-t-[28px] bg-cream p-6 pb-[max(24px,env(safe-area-inset-bottom))] sm:rounded-[32px] lg:p-8">
            <h2 className="text-2xl font-black lg:text-3xl">{undoing ? 'Undo the reset?' : 'Start all tasks fresh from today?'}</h2>
            {undoing ? (
              <p className="text-lg font-bold text-muted">Ticks, streaks and stars go back to how they were just before the reset. Anything ticked or given since then is lost.</p>
            ) : (
              <>
                <p className="text-lg font-bold text-muted">Your tasks stay as they are. Every tick so far is cleared, today's too, and streaks begin again from today for the whole family.</p>
                <div role="radiogroup" aria-label="Stars" className="grid gap-2 sm:grid-cols-2">
                  <button type="button" role="radio" aria-checked={!clearStars} onClick={() => setClearStars(false)} className={choice(!clearStars)}>
                    <span className="text-lg font-extrabold">Keep the stars</span><span className="text-sm font-bold text-muted">Only stars from today's ticks go, so they can be earned again.</span>
                  </button>
                  <button type="button" role="radio" aria-checked={clearStars} onClick={() => setClearStars(true)} className={choice(clearStars)}>
                    <span className="text-lg font-extrabold">Stars back to 0</span><span className="text-sm font-bold text-muted">For everyone. Goals and surprises stay.</span>
                  </button>
                </div>
                <p className="text-sm font-bold text-muted">You can undo this for 24 hours.</p>
              </>
            )}
            {failed && <p role="alert" className="font-extrabold text-red-700">That didn't work, and nothing was changed. Check the internet and try again.</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={busy} onClick={() => void go(undoing ? 'undo' : 'reset')} className="rounded-full bg-ink px-6 py-3 text-lg font-extrabold text-white disabled:opacity-50">{busy ? 'One moment…' : undoing ? 'Undo the reset' : 'Start fresh'}</button>
              <button type="button" onClick={() => { setOpen(false); setUndoing(false) }} className="rounded-full border-2 border-line bg-white px-6 py-3 text-lg font-extrabold text-ink-2">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

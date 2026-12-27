import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { setSetting } from '../../lib/settings'
import { todayKey, type Task } from '../../lib/types'
import { holidayOn, type Holidays } from './schedule'

const nice = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

/** Parents → Tasks: the family's school holidays. Term-time tasks hide themselves on these dates. */
export function SchoolHolidays({ holidays, tasks, onSaved }: { holidays: Holidays; tasks: Task[]; onSaved: (h: Holidays) => void }) {
  const [form, setForm] = useState<{ name: string; start: string; end: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const today = todayKey()
  const now = holidayOn(today, holidays)
  const current = holidays.ranges.filter((r) => r.end >= today).sort((a, b) => a.start.localeCompare(b.start))
  const looksSchool = tasks.filter((t) => t.active && !t.on_date && (t.season ?? 'always') === 'always' && /school|homework|\bpe kit\b|spelling/i.test(t.title))

  async function store(h: Holidays) {
    setBusy(true)
    await setSetting('school_holidays', h)
    setBusy(false)
    onSaved(h)
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!form || !form.start || form.end < form.start) return
    // Past holidays stay for a while so finished streaks are still counted correctly.
    await store({ ...holidays, ranges: [...holidays.ranges, { ...form, name: form.name.trim() || 'School holidays' }] })
    setForm(null)
  }

  async function makeTerm() {
    if (!supabase) return
    setBusy(true)
    await supabase.from('tasks').update({ season: 'term' }).in('id', looksSchool.map((t) => t.id))
    setBusy(false)
  }

  const input = 'h-14 w-full min-w-0 rounded-2xl border-2 border-line bg-cream px-3 text-lg font-bold'
  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-white p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h3 className="text-xl font-black">School holidays</h3>
          <p className="font-bold text-muted">{now ? `Today is a holiday (${now}). Term-time tasks are hidden.` : 'Term-time tasks hide themselves on these dates, and streaks carry on.'}</p>
        </div>
        {!form && <button type="button" onClick={() => setForm({ name: '', start: '', end: '' })} className="rounded-full bg-amber px-5 py-2.5 font-extrabold">+ Add holiday</button>}
      </div>

      {looksSchool.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-cream p-4">
          <p className="min-w-0 flex-1 basis-60 font-bold text-ink-2">These look like school tasks: {[...new Set(looksSchool.map((t) => t.title))].join(', ')}.</p>
          <button type="button" disabled={busy} onClick={() => void makeTerm()} className="rounded-full border-2 border-line bg-white px-4 py-2 font-extrabold text-ink-2 disabled:opacity-50">Show in term time only</button>
        </div>
      )}

      {current.length > 0 && (
        <ul className="flex flex-col gap-2">
          {current.map((r) => (
            <li key={`${r.start}${r.end}${r.name}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border-2 border-line px-4 py-3">
              <span className="text-lg font-extrabold">{r.name}</span>
              <span className="min-w-0 flex-1 font-bold text-muted">{nice(r.start)}{r.end !== r.start ? ` to ${nice(r.end)}` : ''}</span>
              <button type="button" disabled={busy} aria-label={`Remove ${r.name}`} onClick={() => void store({ ...holidays, ranges: holidays.ranges.filter((x) => x !== r) })} className="px-2 py-1 font-extrabold text-red-700">Remove</button>
            </li>
          ))}
        </ul>
      )}

      {form && (
        <form data-keep onSubmit={(e) => void add(e)} className="grid gap-3 sm:grid-cols-3">
          <label className="flex min-w-0 flex-col gap-1.5"><span className="text-sm font-extrabold text-muted">Name</span>
            <input id="hol-name" autoFocus value={form.name} placeholder="e.g. Christmas holidays" onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} /></label>
          <label className="flex min-w-0 flex-col gap-1.5"><span className="text-sm font-extrabold text-muted">First day off</span>
            <input id="hol-start" type="date" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value, end: form.end && form.end >= e.target.value ? form.end : e.target.value })} className={input} /></label>
          <label className="flex min-w-0 flex-col gap-1.5"><span className="text-sm font-extrabold text-muted">Last day off</span>
            <input id="hol-end" type="date" required min={form.start} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className={input} /></label>
          <div className="flex gap-2 sm:col-span-3">
            <button type="submit" disabled={busy || !form.start || form.end < form.start} className="rounded-full bg-ink px-6 py-3 font-extrabold text-white disabled:opacity-40">Add holiday</button>
            <button type="button" onClick={() => setForm(null)} className="rounded-full border-2 border-line bg-white px-5 py-3 font-extrabold text-ink-2">Cancel</button>
          </div>
        </form>
      )}

      <label className="flex items-center gap-3 font-extrabold">
        <input type="checkbox" checked={holidays.bank} disabled={busy} onChange={(e) => void store({ ...holidays, bank: e.target.checked })} className="h-6 w-6 shrink-0 accent-amber-600" />
        Bank holidays in England and Wales count too
      </label>
    </section>
  )
}

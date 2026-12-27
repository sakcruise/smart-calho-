import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { FamilyMember, Task } from '../../lib/types'
import { Avatar } from '../../components/Avatar'
import { StartFresh } from './StartFresh'
import { TaskIcon } from './icons'
import { starterRows } from './starter'
import { SchoolHolidays } from './SchoolHolidays'
import { shiftKey, weekday } from './schedule'
import { blank, DAYS, dayName, draftOf, TaskForm, WINDOWS, type Draft } from './TaskForm'
import { useTasks } from './useTasks'

/** Parent tools for the task board: approval queue, task list and the add/edit form. */
export function TaskEditor({ members }: { members: FamilyMember[] }) {
  const board = useTasks()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const today = board.day

  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? '?'
  const taskTitle = (id: string) => board.tasks.find((t) => t.id === id)?.title ?? 'A task'

  async function addStarters() {
    if (!supabase) return
    setBusy(true)
    await supabase.from('tasks').insert(starterRows(members))
    setBusy(false)
  }

  const shown = board.tasks.filter((t) => !t.on_date || t.on_date >= today) // finished one-offs drop off the list
  const thisWeek = [0, 1, 2, 3, 4, 5, 6].map((i) => shiftKey(shiftKey(today, -((weekday(today) + 6) % 7)), i))
  const whenLabel = (t: Task) => t.on_date ? `Only ${dayName(t.on_date)}`
    : daysLabel(t.days_of_week) + (t.season === 'term' ? ' · term time' : t.season === 'holidays' ? ' · holidays' : '') + (thisWeek.some((k) => t.overrides?.[k]) ? ' · changed this week' : '')
  const whoLabel = (t: Task) => t.all_members ? 'Everyone' : t.assignee_ids.map(memberName).join(', ') || 'Nobody'
  const daysLabel = (d: number[]) => d.length === 7 ? 'Every day' : d.join() === '1,2,3,4,5' ? 'Weekdays' : d.join() === '0,6' ? 'Weekends' : d.map((i) => DAYS[i]).join(' ')

  return (
    <div className="flex flex-col gap-8">
      {board.pending.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-2xl font-black lg:text-3xl">Waiting for you · {board.pending.length}</h2>
          {board.pending.map((c) => {
            const m = members.find((x) => x.id === c.member_id)
            return (
              <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-white p-4 lg:gap-4 lg:p-5">
                {m && <Avatar name={m.name} colour={m.colour} size={48} />}
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-lg font-extrabold lg:text-xl">{m?.name ?? 'Someone'} says: {taskTitle(c.task_id)}</span>
                  <span className="text-sm font-bold text-muted lg:text-base">{c.date === board.day ? 'Today' : c.date} · {new Date(c.completed_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div className="flex w-full gap-2 sm:w-auto">
                  <button type="button" onClick={() => void board.approve(c, null)} className="flex-1 rounded-full bg-green-700 px-5 py-3 font-extrabold text-white sm:flex-none">Approve</button>
                  <button type="button" onClick={() => void board.reject(c)} className="flex-1 rounded-full border-2 border-line bg-white px-5 py-3 font-extrabold text-ink-2 sm:flex-none">Not yet</button>
                </div>
              </div>
            )
          })}
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-black lg:text-3xl">Tasks & routines</h2>
          <div className="flex flex-wrap gap-2">
            {board.tasks.length === 0 && (
              <button type="button" disabled={busy} onClick={() => void addStarters()} className="rounded-full border-2 border-amber bg-white px-5 py-3 font-extrabold disabled:opacity-50">Add starter routines</button>
            )}
            <button type="button" onClick={() => setDraft(blank())} className="rounded-full bg-amber px-5 py-3 font-extrabold">+ New task</button>
          </div>
        </div>
        {board.tasks.length === 0 && (
          <p className="rounded-3xl border-2 border-dashed border-line p-5 font-bold text-muted">
            No tasks yet. "Add starter routines" creates morning, after-school and bedtime tasks for each child, sized to their age. Edit or delete any of them afterwards.
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((t) => (
            <button key={t.id} type="button" onClick={() => setDraft(draftOf(t))} className="flex items-center gap-4 rounded-3xl bg-white p-4 text-left">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-sand text-ink-2"><TaskIcon name={t.icon} size={30} /></span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-lg font-extrabold">{t.title}</span>
                <span className="truncate text-sm font-bold text-muted">
                  {whoLabel(t)} · {WINDOWS.find((w) => w.id === t.time_window)?.label} · {whenLabel(t)}
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-amber-deep">{t.stars ? `★ ${t.stars}` : ''}{t.needs_approval ? ' · check' : ''}</span>
            </button>
          ))}
        </div>
        {board.tasks.length > 0 && <SchoolHolidays holidays={board.holidays} tasks={board.tasks} onSaved={board.setHolidays} />}
        {board.tasks.length > 0 && <div className="flex flex-wrap items-center gap-3"><StartFresh day={today} onDone={() => void board.reload()} /></div>}
      </section>

      {draft && <TaskForm start={draft} members={members} today={today} holidays={board.holidays} taskCount={board.tasks.length} onClose={() => setDraft(null)} />}
    </div>
  )
}

import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { FamilyMember, Task, TaskCompletion } from '../../lib/types'
import { TaskIcon } from './icons'
import { approvalFor, copy, move, othersOn, postpone, takeOff, type Change, type Scope, type Who } from './changes'
import { isOn, shiftKey, type Holidays } from './schedule'
import { WINDOWS } from './TaskForm'

export interface Held { raw: Task; shown: Task; from: Who; fromName: string }

/** Everything a parent can do to one task. After a drag, only the part about handing it over. */
export function TaskActions({ held, to: preset, dropped, members, day, holidays, completion, onRun, onTick, onUntick, onApprove, onEdit, onDelete, onClose }: {
  held: Held
  to: Who | null
  dropped: boolean
  members: FamilyMember[]
  day: string
  holidays: Holidays
  completion: TaskCompletion | undefined
  onRun: (c: Change, message: string) => void
  onTick: (by: FamilyMember) => void
  onUntick: () => void
  onApprove: () => void
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const { raw, shown, from, fromName } = held
  const [to, setTo] = useState<Who | null>(preset)
  const [scope, setScope] = useState<Scope>(raw.on_date ? 'always' : 'today')
  const [confirm, setConfirm] = useState(false)
  const people = members.filter((m) => m.role !== 'guest')
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? '?'
  const toName = to ? (to.all ? 'Everyone' : to.ids.map(name).join(' & ')) : ''
  const others = othersOn(shown, from)
  const has = (m: FamilyMember) => !shown.all_members && shown.assignee_ids.includes(m.id)
  const forWhen = raw.on_date ? '' : scope === 'today' ? ' for today' : ' from now on'
  const more = to ? approvalFor(to, members) : {}
  // A swap for one day keeps the task as it is; only a new or lasting one can also ask for a check
  const moveMore = scope === 'today' && !raw.on_date && !to?.all && others.length === 0 ? {} : more
  const tomorrow = shiftKey(day, 1)
  const alsoTomorrow = !raw.on_date && isOn(raw, tomorrow, holidays)
  const personal = from.ids.length === 1 && members.find((m) => m.id === from.ids[0])?.role === 'kid'
  const by = completion && members.find((m) => m.id === completion.member_id)
  const doers = personal ? members.filter((m) => from.ids.includes(m.id)) : shown.all_members ? people : members.filter((m) => from.ids.includes(m.id))

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50 sm:items-center sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={raw.title} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col gap-5 overflow-auto rounded-t-[28px] bg-cream p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:rounded-[32px] lg:p-8">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-ink-2"><TaskIcon name={raw.icon} size={30} /></span>
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="text-2xl font-black leading-tight lg:text-3xl">{raw.title}</h2>
            <span className="font-bold text-muted">{fromName}{raw.on_date ? ' · just this once' : ''}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-ink-2"><X /></button>
        </div>

        {!raw.on_date && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="For how long">
            {(['today', 'always'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}
                className={`rounded-2xl border-2 px-3 py-3 text-lg font-extrabold ${scope === s ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink-2'}`}>{s === 'today' ? 'Just today' : 'From now on'}</button>
            ))}
          </div>
        )}

        <Part title="Give it to">
          {people.filter((m) => !from.ids.includes(m.id) || from.all).map((m) => {
            const on = !!to && !to.all && to.ids.includes(m.id)
            return (
              <button key={m.id} type="button" aria-pressed={on} disabled={has(m)} onClick={() => setTo({ ids: [m.id], all: false })}
                style={on ? { background: m.colour, borderColor: m.colour } : undefined}
                className={`rounded-full border-2 px-5 py-2.5 text-lg font-extrabold disabled:opacity-45 ${on ? 'text-white' : 'border-line bg-white text-ink-2'}`}>{m.name}{has(m) ? ' has it' : ''}</button>
            )
          })}
          {!from.all && (
            <button type="button" aria-pressed={!!to?.all} onClick={() => setTo({ ids: [], all: true })}
              className={`rounded-full border-2 px-5 py-2.5 text-lg font-extrabold ${to?.all ? 'border-green-700 bg-green-700 text-white' : 'border-line bg-white text-ink-2'}`}>Everyone</button>
          )}
          {to && (
            <div className="grid basis-full grid-cols-2 gap-2 pt-1">
              <button type="button" onClick={() => onRun(move(raw, shown, from, to, scope, day, moveMore), `${raw.title} moved to ${toName}${forWhen}`)}
                className="rounded-2xl bg-amber px-3 py-3.5 text-lg font-extrabold">Move to {toName}</button>
              <button type="button" onClick={() => onRun(copy(raw, to, scope, day, more), `${raw.title} copied to ${toName}${forWhen}`)}
                className="rounded-2xl border-2 border-amber bg-white px-3 py-3.5 text-lg font-extrabold">Copy to {toName}</button>
            </div>
          )}
        </Part>

        {!dropped && (
          <>
            {(scope === 'always' || !completion) && (
              <Part title="Time of day">
                {WINDOWS.map((w) => (
                  <button key={w.id} type="button" aria-pressed={raw.time_window === w.id} disabled={raw.time_window === w.id}
                    onClick={() => onRun(move(raw, shown, from, from, scope, day, { time_window: w.id }), `${raw.title} moved to ${w.label.toLowerCase()}${forWhen}`)}
                    className={`rounded-full border-2 px-4 py-2 font-extrabold ${raw.time_window === w.id ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink-2'}`}>{w.label}</button>
                ))}
              </Part>
            )}

            <Part title={completion ? (completion.status === 'done' ? `Done by ${by?.name ?? 'someone'}` : `${by?.name ?? 'Someone'} says it's done`) : 'Today'}>
              {completion ? (
                <>
                  {completion.status === 'awaiting_approval' && <Plain onClick={onApprove}>Approve</Plain>}
                  <Plain onClick={onUntick}>Untick</Plain>
                  {!personal && doers.filter((m) => m.id !== completion.member_id).map((m) => <Plain key={m.id} onClick={() => onTick(m)}>It was {m.name}</Plain>)}
                </>
              ) : (
                <>
                  {doers.map((m) => <Plain key={m.id} onClick={() => onTick(m)}>{doers.length === 1 ? 'Mark as done' : `${m.name} did it`}</Plain>)}
                  <Plain onClick={() => onRun(takeOff(raw, shown, from, 'today', day), `${raw.title} skipped today`)}>Skip today</Plain>
                  {!alsoTomorrow && <Plain onClick={() => onRun(postpone(raw, shown, from, day), `${raw.title} moved to tomorrow`)}>Do it tomorrow instead</Plain>}
                </>
              )}
            </Part>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-sand pt-4">
              {confirm ? (
                <div className="flex flex-wrap items-center gap-2">
                  {others.length > 0 && !raw.on_date && (
                    <button type="button" onClick={() => onRun(takeOff(raw, shown, from, 'always', day), `${raw.title} taken off this list`)}
                      className="rounded-full border-2 border-red-700 bg-white px-5 py-3 font-extrabold text-red-700">Only from {from.ids.map(name).join(' & ')}</button>
                  )}
                  <button type="button" onClick={onDelete} className="rounded-full bg-red-700 px-5 py-3 font-extrabold text-white">{others.length ? 'Delete for all of them' : 'Yes, delete for good'}</button>
                  <span className="basis-full text-sm font-bold text-muted">Stars already earned are kept. A delete can't be undone.</span>
                </div>
              ) : <button type="button" onClick={() => setConfirm(true)} className="rounded-full px-2 py-3 font-extrabold text-red-700">Delete task</button>}
              <button type="button" onClick={onEdit} className="rounded-full border-2 border-line bg-white px-5 py-3 font-extrabold text-ink-2">Days, stars and more</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-extrabold text-muted">{title}</span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}
const Plain = ({ onClick, children }: { onClick: () => void; children: ReactNode }) =>
  <button type="button" onClick={onClick} className="rounded-full border-2 border-line bg-white px-4 py-2.5 font-extrabold text-ink-2">{children}</button>

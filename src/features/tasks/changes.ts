import { supabase } from '../../lib/supabase'
import type { FamilyMember, Task } from '../../lib/types'
import { shiftKey, weekday, type DayChange } from './schedule'

/**
 * Quick changes from the task board: hand over, copy, skip, postpone, reorder. Each is worked out as a list of
 * edits and new rows, so it can be undone in one go. "today" changes only touch this one date.
 */
export type Scope = 'today' | 'always'
/** Whose list: some people, or the shared "Everyone" list. */
export interface Who { ids: string[]; all: boolean }
type NewTask = Omit<Task, 'id' | 'created_at'>
export interface Change { edits: { task: Task; patch: Partial<Task> }[]; adds: NewTask[] }

const asNew = (t: Task): NewTask => {
  const { id: _id, created_at: _made, household_id: _hh, ...rest } = t as Task & { household_id?: string }
  return rest
}
const withDay = (t: Task, day: string, c: DayChange) => ({ ...(t.overrides ?? {}), [day]: c })
/** Forget swaps to other people from this day on; days switched on or off stay. */
function withoutSwaps(t: Task, day: string) {
  return Object.fromEntries(Object.entries(t.overrides ?? {}).flatMap(([k, c]) => (k < day || !c.who ? [[k, c]] : c.on === undefined ? [] : [[k, { on: c.on }]])))
}
const once = (t: Task, day: string, who: Who, more: Partial<Task> = {}): NewTask => ({
  ...asNew(t), assignee_ids: who.all ? [] : who.ids, all_members: who.all, season: 'always', on_date: day, days_of_week: [weekday(day)], overrides: {}, ...more,
})
const copyOf = (t: Task, day: string, who: Who, more: Partial<Task> = {}): NewTask => ({
  ...asNew(t), assignee_ids: who.all ? [] : who.ids, all_members: who.all, overrides: withoutSwaps(t, day), ...more,
})

/** Who else has it, once it comes off this list. `shown` is the task as it stands today, with any swap applied. */
export const othersOn = (shown: Task, from: Who) => (shown.all_members ? [] : shown.assignee_ids.filter((id) => !from.ids.includes(id)))

/** Off this list, for one day or for good. Never leaves a task with nobody: for good, that is a delete. */
export function takeOff(raw: Task, shown: Task, from: Who, scope: Scope, day: string): Change {
  const rest = othersOn(shown, from)
  if (scope === 'today') return { edits: [{ task: raw, patch: { overrides: withDay(raw, day, rest.length ? { ...raw.overrides?.[day], who: rest } : { on: false }) } }], adds: [] }
  if (!rest.length) throw new Error('nobody left')
  return { edits: [{ task: raw, patch: { assignee_ids: rest, overrides: withoutSwaps(raw, day) } }], adds: [] }
}

/** Move to other people, or another time of day when `more` has one. */
export function move(raw: Task, shown: Task, from: Who, to: Who, scope: Scope, day: string, more: Partial<Task> = {}): Change {
  const alone = othersOn(shown, from).length === 0
  if (scope === 'today' && !raw.on_date) {
    if (alone && !to.all && !Object.keys(more).length) return { edits: [{ task: raw, patch: { overrides: withDay(raw, day, { ...raw.overrides?.[day], who: to.ids }) } }], adds: [] }
    return { edits: takeOff(raw, shown, from, 'today', day).edits, adds: [once(raw, day, to, more)] }
  }
  if (!alone) return { edits: takeOff(raw, shown, from, 'always', day).edits, adds: [copyOf(raw, day, to, more)] }
  const samePeople = to.all === shown.all_members && to.ids.join() === shown.assignee_ids.join()
  return { edits: [{ task: raw, patch: {
    ...more, assignee_ids: to.all ? [] : to.ids, all_members: to.all, overrides: withoutSwaps(raw, day),
    // Counts as new for its new owner, so days before today don't break their streak
    ...(samePeople ? {} : { created_at: new Date().toISOString() }),
  } }], adds: [] }
}

export const copy = (raw: Task, to: Who, scope: Scope, day: string, more: Partial<Task> = {}): Change =>
  ({ edits: [], adds: [scope === 'today' || raw.on_date ? once(raw, day, to, more) : copyOf(raw, day, to, more)] })

export function postpone(raw: Task, shown: Task, from: Who, day: string): Change {
  return { edits: takeOff(raw, shown, from, 'today', day).edits, adds: [once(raw, shiftKey(day, 1), from)] }
}

export function putBack(raw: Task, day: string): Change {
  const { [day]: _gone, ...rest } = raw.overrides ?? {}
  return { edits: [{ task: raw, patch: { overrides: rest } }], adds: [] }
}

export function reorder(tasks: Task[], id: string, target: string, after: boolean): Change {
  const moved = tasks.find((t) => t.id === id)
  const list = tasks.filter((t) => t.id !== id)
  const at = list.findIndex((t) => t.id === target)
  if (!moved || at < 0) return { edits: [], adds: [] }
  list.splice(at + (after ? 1 : 0), 0, moved)
  return { edits: list.flatMap((t, i) => (t.sort_order === i ? [] : [{ task: t, patch: { sort_order: i } }])), adds: [] }
}

/** Little ones who read by icons need a grown-up to check. */
export const approvalFor = (to: Who, members: FamilyMember[]): Partial<Task> =>
  members.some((m) => to.ids.includes(m.id) && m.role === 'kid' && m.reading_level === 'icons') ? { needs_approval: true } : {}

/** Saves it and returns how to undo it. If any part fails, what was saved is put back. */
export async function apply(change: Change): Promise<() => Promise<void>> {
  const client = supabase
  if (!client) throw new Error('offline')
  const saved: Change['edits'] = []
  let added: string[] = []
  const undo = async () => {
    if (added.length) await client.from('tasks').delete().in('id', added)
    await Promise.all(saved.map(({ task, patch }) => client.from('tasks')
      .update(Object.fromEntries(Object.keys(patch).map((k) => [k, task[k as keyof Task] ?? (k === 'overrides' ? {} : null)]))).eq('id', task.id)))
  }
  try {
    if (change.adds.length) {
      const { data, error } = await client.from('tasks').insert(change.adds).select('id')
      if (error) throw error
      added = (data as { id: string }[]).map((r) => r.id)
    }
    await Promise.all(change.edits.map(async (e) => {
      const { error } = await client.from('tasks').update(e.patch).eq('id', e.task.id)
      if (error) throw error
      saved.push(e)
    }))
  } catch (e) { await undo(); throw e }
  return undo
}

import { useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type MouseEvent } from 'react'
import { Check, Clock3, Flame, Gift, Pencil, Plus, Star, Users, Volume2, VolumeX } from 'lucide-react'
import { isMuted, setMuted } from '../../lib/sound'
import { useRewards } from '../rewards/useRewards'
import { RewardArt } from '../rewards/RewardArt'
import { KidStars } from '../rewards/KidStars'
import { SurpriseReveal } from '../rewards/SurpriseReveal'
import type { FamilyMember, Task, TaskCompletion } from '../../lib/types'
import { Avatar } from '../../components/Avatar'
import { TaskIcon } from './icons'
import { holidayOn, isOn, usuallyOn } from './schedule'
import { apply, move, putBack, reorder, takeOff, type Change, type Who } from './changes'
import { StartFresh } from './StartFresh'
import { TaskActions, type Held } from './TaskActions'
import { blank, draftOf, TaskForm, type Draft } from './TaskForm'
import { useDragTask, type DropSpot } from './useDragTask'
import { Celebration, cheer, type CelebrationInfo } from './Celebration'
import { cheerFor, streakToCheer, type CheerLevel, type Moment } from './cheers'
import { getSetting } from '../../lib/settings'
import { stopSpeaking } from '../voice/speak'
import { ROUTINES, assigneesOf, currentRoutine, inRoutine, useTasks, type Routine } from './useTasks'

type Picker =
  | { kind: 'who'; task: Task; choices: FamilyMember[] }
  | { kind: 'undo'; task: Task; completion: TaskCompletion; by: FamilyMember | undefined }

const TINTS: Record<string, string> = {}
function tint(hex: string) {
  if (TINTS[hex]) return TINTS[hex]
  const n = parseInt(hex.slice(1), 16)
  const mix = (c: number) => Math.round(c + (255 - c) * 0.85)
  TINTS[hex] = `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`
  return TINTS[hex]
}

export function TaskBoard({ members, onGoToParents, unlocked, requireParent, quiet = false }: { quiet?: boolean; members: FamilyMember[]; onGoToParents: () => void; unlocked: boolean; requireParent: (fn: () => void) => void }) {
  const [changing, setChanging] = useState(false) // parents can move, add and correct
  const [yesterday, setYesterday] = useState(false)
  const board = useTasks(yesterday)
  const editing = changing && !yesterday
  const [routine, setRoutine] = useState<Routine>(currentRoutine)
  const [picker, setPicker] = useState<Picker | null>(null)
  // Celebrations wait their turn. A quick one gives way to the next; a big one is never cut short by a small one.
  const [party, setParty] = useState<CelebrationInfo[]>([])
  const clearCelebration = useCallback(() => setParty((q) => q.slice(1)), [])
  const celebrate = useCallback((c: CelebrationInfo) => setParty((q) => (c.big ? [...q.filter((x) => x.big), c] : q.some((x) => x.big) ? q : [c])), [])
  const [cheers, setCheers] = useState<CheerLevel>('all')
  useEffect(() => { void getSetting<CheerLevel>('cheers', 'all').then(setCheers) }, [])
  const rewards = useRewards(members)
  const [starsFor, setStarsFor] = useState<FamilyMember | null>(null)
  const [opening, setOpening] = useState<{ member: FamilyMember; rewardId: string } | null>(null)
  const [muted, setMutedState] = useState(isMuted)
  useEffect(() => {
    const on = () => { setMutedState(isMuted()); if (isMuted()) stopSpeaking() }
    window.addEventListener('fsc-mute', on)
    return () => window.removeEventListener('fsc-mute', on)
  }, [])

  const kids = members.filter((m) => m.role === 'kid')
  const parents = members.filter((m) => m.role === 'parent')
  const scheduled = board.todays.filter((t) => inRoutine(t, routine))
  const shared = scheduled.filter((t) => t.all_members)
  const parentTasks = scheduled.filter((t) => !t.all_members && t.assignee_ids.some((id) => parents.some((p) => p.id === id)))
  const tasksFor = (m: FamilyMember) => scheduled.filter((t) => !t.all_members && t.assignee_ids.includes(m.id))

  const counts = useMemo(() => Object.fromEntries(ROUTINES.map((r) => [r.id, board.todays.filter((t) => inRoutine(t, r.id)).length])), [board.todays])

  // ---- cheering children on ----
  const latest = useRef(board); latest.current = board
  const justTicked = useRef(new Map<string, number>()) // quick taps can outrun the board's own copy
  const lastTick = useRef<Record<string, number>>({})
  const spoken = (moment: Moment) => !quiet && (cheers === 'all' || (cheers === 'big' && moment !== 'tick' && moment !== 'almost'))

  /** What this tick means for the child: just a tick, one to go, the whole list, or the whole day. */
  function momentOf(kid: FamilyMember): Moment {
    const b = latest.current
    const mine = b.todays.filter((t) => !t.all_members && t.assignee_ids.includes(kid.id))
    const open = (ts: Task[]) => ts.filter((t) => !b.completionFor(t.id, kid.id) && Date.now() - (justTicked.current.get(`${t.id}:${kid.id}`) ?? 0) > 5000).length
    const list = mine.filter((t) => inRoutine(t, routine))
    if (mine.length > 1 && open(mine) === 0) return routine === 'evening' ? 'evening' : 'day'
    if (list.length > 1 && open(list) === 0) return routine
    if (list.length > 2 && open(list) === 1) return 'almost'
    return 'tick'
  }

  function cheerOn(kid: FamilyMember, moment: Moment, subtitle: string, more: { n?: number; goal?: string } = {}) {
    const title = cheerFor(moment, kid.name, more)
    celebrate({ key: Date.now() + Math.random(), colour: kid.colour, title, subtitle, big: moment !== 'tick' && moment !== 'almost', say: spoken(moment) ? title : undefined })
  }

  // Goals, presents and streaks come from the stars, a moment after the tick. Only the screen that was tapped cheers.
  const before = useRef<Record<string, { goal: boolean; presents: number; streak: number }>>({})
  useEffect(() => {
    for (const kid of kids) {
      const s = rewards.byMember[kid.id]
      if (!s) continue
      const was = before.current[kid.id]
      before.current[kid.id] = { goal: s.goalReady, presents: s.unopened.length, streak: s.streak }
      if (!was || Date.now() - (lastTick.current[kid.id] ?? 0) > 10000) continue
      if (s.streak > was.streak && streakToCheer(s.streak)) cheerOn(kid, 'streak', `${s.streak} days in a row`, { n: s.streak })
      if (s.unopened.length > was.presents) cheerOn(kid, 'present', 'Tap the present on your list')
      if (s.goalReady && !was.goal) cheerOn(kid, 'goal', `${s.balance} ★`, { goal: s.goal?.name })
    }
  }, [rewards.byMember])

  async function doComplete(task: Task, member: FamilyMember, from?: DOMRect) {
    setPicker(null)
    const status = await board.complete(task, member, yesterday)
    if (yesterday) return
    if (!status) return
    cheer()
    if (status === 'done' && task.stars > 0 && from) flyStar(from, member.id, member.colour)
    if (member.role === 'kid') {
      justTicked.current.set(`${task.id}:${member.id}`, Date.now())
      lastTick.current[member.id] = Date.now()
      const stars = status === 'awaiting_approval' ? 'a grown-up will check it' : task.stars > 0 ? `+${task.stars} ★` : 'done'
      cheerOn(member, momentOf(member), `${task.title} · ${stars}`)
      return
    }
    celebrate({
      key: Date.now(),
      colour: member.colour,
      title: status === 'done' ? (task.stars > 0 ? `+${task.stars} ★` : 'Done!') : 'Well done!',
      subtitle: status === 'done' ? `${member.name} · ${task.title}` : `${member.name} · a grown-up will check it`,
    })
  }

  function tapPersonal(task: Task, member: FamilyMember, e?: MouseEvent) {
    const c = board.completionFor(task.id, member.id)
    if (c) setPicker({ kind: 'undo', task, completion: c, by: member })
    else if (yesterday) void board.complete(task, member, true)
    else void doComplete(task, member, (e?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect())
  }

  function tapShared(task: Task, choices: FamilyMember[], e?: MouseEvent) {
    const c = board.sharedCompletion(task.id)
    if (c) setPicker({ kind: 'undo', task, completion: c, by: members.find((m) => m.id === c.member_id) })
    else if (choices.length === 1) void doComplete(task, choices[0], (e?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect())
    else setPicker({ kind: 'who', task, choices })
  }

  // ---- changing the board (parents) ----
  const [actions, setActions] = useState<{ held: Held; to: Who | null; dropped: boolean } | null>(null)
  const [form, setForm] = useState<Draft | null>(null)
  const [adjust, setAdjust] = useState<{ kid: FamilyMember; mode: 'stars' | 'dayoff' } | null>(null)
  const [toast, setToast] = useState<{ text: string; undo?: () => Promise<void> } | null>(null)
  const boardRef = useRef<HTMLDivElement | null>(null)

  function finish() { setChanging(false); setYesterday(false); setActions(null); setForm(null); setAdjust(null) }
  useEffect(() => { if (!unlocked) finish() }, [unlocked])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 10000)
    return () => clearTimeout(id)
  }, [toast])

  /** Save a change, offer an undo, and recount bonuses: skipping the last open task can complete a routine. */
  async function run(change: Change, text: string) {
    setActions(null); setAdjust(null)
    if (!change.edits.length && !change.adds.length) return
    const touched = new Set([...change.edits.flatMap((e) => [...e.task.assignee_ids, ...(e.patch.assignee_ids ?? [])]), ...change.adds.flatMap((a) => a.assignee_ids)])
    const recount = () => { for (const k of kids) if (touched.has(k.id)) void board.recount(k.id, board.day) }
    try {
      const undo = await apply(change)
      void board.reload()
      recount()
      setToast({ text, undo: async () => { await undo(); void board.reload(); recount() } })
    } catch { setToast({ text: "That didn't save. Check the internet and try again." }) }
  }

  const hold = (shown: Task, from: Who, fromName: string): Held => ({ raw: board.tasks.find((t) => t.id === shown.id) ?? shown, shown, from, fromName })

  const zoneOf = (w: Who) => (w.all ? 'all' : parents.some((p) => w.ids.includes(p.id)) ? 'parents' : w.ids[0])

  function dropOn(held: Held, spot: DropSpot) {
    const [kind, id] = spot.zone.split(':')
    if (kind === 'time') {
      const r = ROUTINES.find((x) => x.id === id)!
      if (held.raw.time_window !== r.id) void run(move(held.raw, held.shown, held.from, held.from, 'always', board.day, { time_window: r.id }), `${held.raw.title} moved to ${r.label.toLowerCase()} from now on`)
      return
    }
    if (id === zoneOf(held.from)) {
      if (spot.tile && spot.tile !== held.raw.id) void run(reorder(board.tasks, held.raw.id, spot.tile, spot.after), 'Order changed')
      return
    }
    const to: Who | null = id === 'all' ? { ids: [], all: true } : id === 'parents' ? (parents.length === 1 ? { ids: [parents[0].id], all: false } : null) : { ids: [id], all: false }
    if (to && !to.all && held.shown.assignee_ids.includes(to.ids[0])) { setToast({ text: `${members.find((m) => m.id === to.ids[0])?.name} already has this` }); return }
    setActions({ held, to, dropped: true })
  }
  const drag = useDragTask<Held>(boardRef, dropOn)
  const lit = (zone: string) => drag.over?.zone === zone

  /** While changing, a tile opens its menu or is dragged; otherwise it ticks. */
  function tileProps(held: Held, onTap: (e: MouseEvent) => void) {
    if (!editing) return { onTap }
    const spot = drag.over?.tile === held.raw.id && drag.dragging && drag.dragging.raw.id !== held.raw.id && zoneOf(drag.dragging.from) === zoneOf(held.from)
    return {
      onTap: () => { if (!drag.justDragged()) setActions({ held, to: null, dropped: false }) },
      edit: {
        'data-tile': held.raw.id, onPointerDown: (e) => drag.down(held, e), onContextMenu: (e) => e.preventDefault(), onDragStart: (e) => e.preventDefault(),
        style: { opacity: drag.dragging?.raw.id === held.raw.id ? 0.35 : 1, outline: spot ? '4px solid #1F2128' : undefined, outlineOffset: 3 },
      } as EditProps,
    }
  }

  const skipped = editing ? board.tasks.filter((t) => usuallyOn(t, board.day, board.holidays) && !isOn(t, board.day, board.holidays)) : []
  const whose = (t: Task) => (t.all_members ? 'Everyone' : t.assignee_ids.map((id) => members.find((m) => m.id === id)?.name ?? '?').join(' & '))
  const add = (who: Who) => setForm(blank({ assignee_ids: who.ids, all_members: who.all, time_window: routine, on_date: board.day, needs_approval: kids.some((k) => who.ids.includes(k.id) && k.reading_level === 'icons') }))

  const columnCount = kids.length + (parentTasks.length || parents.length ? 1 : 0) + (shared.length || editing ? 1 : 0)
  const holiday = holidayOn(board.day, board.holidays)
  const empty = board.tasks.length === 0

  return (
    <div ref={boardRef} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-4 lg:gap-4 lg:px-14 lg:py-6">
        <h1 className="min-w-0 flex-1 text-3xl font-black lg:flex-none lg:text-5xl">{ROUTINES.find((r) => r.id === routine)?.label}{holiday && <span className="ml-3 inline-block rounded-full bg-amber px-3 py-1 align-middle text-sm font-extrabold lg:px-5 lg:py-2 lg:text-xl">{holiday}</span>}</h1>
        <div className="contents lg:flex lg:items-center lg:gap-3">
        <div className="order-last flex w-full gap-2 lg:order-none lg:w-auto lg:gap-3" role="tablist" aria-label="Routine">
          {ROUTINES.map((r) => (
            <button key={r.id} type="button" role="tab" data-drop={editing ? `time:${r.id}` : undefined} style={lit(`time:${r.id}`) ? { background: '#F2A51A', color: '#1F2128' } : undefined} aria-selected={routine === r.id} onClick={() => setRoutine(r.id)}
              className={`flex-1 whitespace-nowrap rounded-full px-2 py-2.5 text-[15px] font-extrabold lg:flex-none lg:px-7 lg:py-3.5 lg:text-2xl ${routine === r.id ? 'bg-ink text-white' : 'border-2 border-line bg-white text-ink-2'}`}>
              {r.label}{counts[r.id] ? <span className="ml-2 opacity-60">{counts[r.id]}</span> : null}
            </button>
          ))}
        </div>
          <button type="button" onClick={() => (changing ? finish() : requireParent(() => setChanging(true)))} aria-pressed={changing} aria-label={changing ? 'Finish changing tasks' : 'Change tasks'}
            className={`flex shrink-0 items-center gap-2 rounded-full border-2 p-2.5 font-extrabold lg:px-6 lg:py-3 lg:text-xl ${changing ? 'border-amber bg-amber text-ink' : 'border-line bg-white text-ink-2'}`}>
            {changing ? <Check aria-hidden="true" className="h-5 w-5 lg:h-7 lg:w-7" /> : <Pencil aria-hidden="true" className="h-5 w-5 lg:h-7 lg:w-7" />}
            <span className="hidden lg:inline">{changing ? 'Finish' : 'Change'}</span>
          </button>
          <button type="button" onClick={() => setMuted(!muted)} aria-label={muted ? 'Turn sounds on' : 'Turn sounds off'} aria-pressed={muted}
            className="shrink-0 rounded-full border-2 border-line bg-white p-2.5 text-ink-2 lg:p-3.5">
            {muted ? <VolumeX aria-hidden="true" className="h-5 w-5 lg:h-7 lg:w-7" /> : <Volume2 aria-hidden="true" className="h-5 w-5 lg:h-7 lg:w-7" />}
          </button>
        </div>
      </div>

      {changing && !empty && (
        <div className="mx-4 mb-4 flex shrink-0 flex-col gap-2 rounded-[22px] bg-white p-3 lg:mx-14 lg:p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1.5" role="group" aria-label="Which day">
              {[false, true].map((y) => (
                <button key={String(y)} type="button" aria-pressed={yesterday === y} onClick={() => setYesterday(y)}
                  className={`rounded-full px-4 py-2 font-extrabold ${yesterday === y ? 'bg-ink text-white' : 'bg-sand text-ink-2'}`}>{y ? 'Yesterday' : 'Today'}</button>
              ))}
            </div>
            <p className="min-w-0 flex-1 basis-60 font-bold text-ink-2">{yesterday ? 'Tap a task to tick or untick it for yesterday. Stars and streaks are put right too.' : 'Tap a task to change it, or drag it to another person or time. On a touch screen, hold it first.'}</p>
            {editing && <StartFresh day={board.day} onDone={() => void board.reload()} />}
          </div>
          {skipped.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold text-muted">Skipped today</span>
              {skipped.map((t) => (
                <button key={t.id} type="button" onClick={() => void run(putBack(t, board.day), `${t.title} is back on today`)}
                  className="rounded-full border-2 border-line px-3 py-1.5 text-sm font-extrabold text-ink-2">{t.title} · {whose(t)} <span className="text-green-700">Put back</span></button>
              ))}
            </div>
          )}
        </div>
      )}

      {empty ? (
        <div className="mx-4 mb-6 flex flex-1 p-6 lg:mx-14 lg:mb-8 flex-col items-center justify-center gap-4 rounded-[32px] border-2 border-dashed border-line text-center">
          <p className="text-2xl font-black lg:text-3xl">No tasks yet</p>
          <p className="max-w-xl text-lg lg:text-xl font-bold text-muted">Parents can add routines for each child, or add a starter set in one tap.</p>
          <button type="button" onClick={onGoToParents} className="mt-2 rounded-full bg-amber px-8 py-4 text-2xl font-extrabold">Set up tasks</button>
        </div>
      ) : (
        <div className="fsc-board grid min-h-0 flex-1 grid-cols-1 gap-4 px-4 pb-6 lg:gap-5 lg:px-14" style={{ ['--cols' as string]: Math.max(columnCount, 1) }}>
          <style>{`@media (min-width: 1024px) { .fsc-board { grid-template-columns: repeat(var(--cols), minmax(0, 1fr)) } }`}</style>
          {kids.map((kid) => {
            const list = tasksFor(kid)
            const done = list.filter((t) => board.completionFor(t.id, kid.id)).length
            const icons = kid.reading_level === 'icons'
            const info = rewards.byMember[kid.id]
            return (
              <Column key={kid.id} zone={editing ? `list:${kid.id}` : undefined} lit={lit(`list:${kid.id}`)} colour={kid.colour}
                tools={editing && <><Tool onClick={() => add({ ids: [kid.id], all: false })}><Plus aria-hidden="true" size={18} />Add</Tool><Tool onClick={() => setAdjust({ kid, mode: 'stars' })}>± Stars</Tool><Tool onClick={() => setAdjust({ kid, mode: 'dayoff' })}>Day off</Tool></>} head={<Avatar name={kid.name} colour={kid.colour} size={64} />}
                name={kid.name} sub={`${done} of ${list.length} done`} stars={info?.balance ?? 0} starTarget={kid.id}
                streak={info?.streak ?? 0} onStars={() => setStarsFor(kid)}
                footer={info && <KidFooter info={info} colour={kid.colour} onOpen={(rewardId) => setOpening({ member: kid, rewardId })} onStars={() => setStarsFor(kid)} />}>
                <div className={`grid gap-3 ${list.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {list.map((t) => {
                    const c = board.completionFor(t.id, kid.id)
                    return (
                      <Tile key={t.id} task={t} colour={kid.colour} state={c ? c.status : 'todo'} big={icons}
                        {...tileProps(hold(t, { ids: [kid.id], all: false }, `${kid.name}'s list`), (e) => tapPersonal(t, kid, e))} />
                    )
                  })}
                  {list.length === 0 && <Nothing />}
                </div>
              </Column>
            )
          })}

          {(parentTasks.length > 0 || parents.length > 0) && (
            <Column zone={editing ? 'list:parents' : undefined} lit={lit('list:parents')} tools={editing && <Tool onClick={() => add({ ids: parents.map((p) => p.id), all: false })}><Plus aria-hidden="true" size={18} />Add</Tool>} colour={parents[0]?.colour ?? '#F26B5B'} name={parents.map((p) => p.name).join(' & ') || 'Parents'}
              head={<div className="flex">{parents.map((p, i) => (
                <span key={p.id} style={{ marginLeft: i ? -14 : 0 }} className="rounded-full ring-4 ring-white"><Avatar name={p.name} colour={p.colour} size={60} /></span>
              ))}</div>}
              sub={`${parentTasks.filter((t) => assigneesOf(t, parents).every((p) => board.completionFor(t.id, p.id)) || board.sharedCompletion(t.id)).length} of ${parentTasks.length} done`}>
              <div className="flex flex-col gap-3">
                {parentTasks.map((t) => {
                  const who = parents.filter((p) => t.assignee_ids.includes(p.id))
                  const c = board.sharedCompletion(t.id)
                  return (
                    <Row key={t.id} task={t} colour={who.length === 1 ? who[0].colour : '#7F838C'} done={!!c}
                      tag={c ? `Done · ${members.find((m) => m.id === c.member_id)?.name ?? ''}` : who.length === 1 ? who[0].name : 'Either'}
                      {...tileProps(hold(t, { ids: who.map((p) => p.id), all: false }, who.length === 1 ? `${who[0].name}'s list` : `Either ${who.map((p) => p.name).join(' or ')}`), (e) => tapShared(t, who, e))} />
                  )
                })}
                {parentTasks.length === 0 && <Nothing />}
              </div>
            </Column>
          )}

          {(shared.length > 0 || editing) && (
            <Column zone={editing ? 'list:all' : undefined} lit={lit('list:all')} tools={editing && <Tool onClick={() => add({ ids: [], all: true })}><Plus aria-hidden="true" size={18} />Add</Tool>} colour="#2E9E63" name="Everyone" sub="Anyone can tick these"
              head={<span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#2E9E63] text-white"><Users size={32} aria-hidden="true" /></span>}>
              <div className="flex flex-col gap-3">
                {shared.map((t) => {
                  const c = board.sharedCompletion(t.id)
                  return (
                    <Row key={t.id} task={t} colour="#2E9E63" done={!!c}
                      tag={c ? `Done · ${members.find((m) => m.id === c.member_id)?.name ?? ''}` : t.stars ? `★ ${t.stars}` : ''}
                      {...tileProps(hold(t, { ids: [], all: true }, 'Everyone'), (e) => tapShared(t, members.filter((m) => m.role !== 'guest'), e))} />
                  )
                })}
                {shared.length === 0 && <Nothing />}
              </div>
            </Column>
          )}
        </div>
      )}

      {picker && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50 p-6" onClick={() => setPicker(null)}>
          <div role="dialog" aria-modal="true" className="flex max-h-full max-w-3xl flex-col gap-5 overflow-auto rounded-[28px] bg-cream p-6 lg:gap-6 lg:rounded-[36px] lg:p-10" onClick={(e) => e.stopPropagation()}>
            {picker.kind === 'who' ? (
              <>
                <h2 className="text-2xl font-black lg:text-4xl">Who did “{picker.task.title}”?</h2>
                <div className="flex flex-wrap gap-3 lg:gap-4">
                  {picker.choices.map((m) => (
                    <button key={m.id} type="button" onClick={() => void doComplete(picker.task, m)}
                      className="flex min-w-28 flex-col items-center gap-2 rounded-[24px] bg-white px-4 py-4 lg:min-w-40 lg:gap-3 lg:px-6 lg:py-6">
                      <Avatar name={m.name} colour={m.colour} size={88} />
                      <span className="text-lg font-extrabold lg:text-2xl">{m.name}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <h2 className="text-2xl font-black lg:text-4xl">Untick “{picker.task.title}”?</h2>
                <p className="text-lg font-bold text-muted lg:text-xl">
                  {picker.by ? `${picker.by.name} ticked this.` : 'This was ticked.'}{' '}
                  {picker.completion.status === 'done' && picker.task.stars ? `The ${picker.task.stars} ★ will be taken back.` : ''}
                </p>
                <div className="flex gap-3">
                  <button type="button" onClick={() => { void board.undo(picker.completion); setPicker(null) }}
                    className="rounded-full bg-ink px-6 py-3 text-lg font-extrabold text-white lg:px-8 lg:py-4 lg:text-2xl">Untick</button>
                  <button type="button" onClick={() => setPicker(null)}
                    className="rounded-full border-2 border-line bg-white px-6 py-3 text-lg font-extrabold text-ink-2 lg:px-8 lg:py-4 lg:text-2xl">Keep it</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {drag.dragging && (
        <div ref={drag.ghost} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-[60] flex items-center gap-3 rounded-[22px] bg-ink px-5 py-3 text-xl font-extrabold text-white shadow-2xl" style={{ transform: 'translate(-999px, 0)' }}>
          <TaskIcon name={drag.dragging.raw.icon} size={32} />{drag.dragging.raw.title}
        </div>
      )}
      {actions && (() => {
        const { held } = actions
        const c = held.from.all || held.from.ids.some((id) => parents.some((p) => p.id === id)) ? board.sharedCompletion(held.raw.id) : board.completionFor(held.raw.id, held.from.ids[0])
        return (
          <TaskActions held={held} to={actions.to} dropped={actions.dropped} members={members} day={board.day} holidays={board.holidays} completion={c}
            onRun={(change, text) => void run(change, text)}
            onTick={(m) => { setActions(null); void (async () => { if (c) await board.undo(c); await board.complete(held.shown, m, true) })() }}
            onUntick={() => { setActions(null); if (c) void board.undo(c) }}
            onApprove={() => { setActions(null); if (c) void board.approve(c, null) }}
            onEdit={() => { setActions(null); setForm(draftOf(held.raw)) }}
            onDelete={() => { setActions(null); void board.remove(held.raw.id) }}
            onClose={() => setActions(null)} />
        )
      })()}
      {form && <TaskForm start={form} members={members} today={board.day} holidays={board.holidays} taskCount={board.tasks.length} onClose={() => { setForm(null); void board.reload() }} />}
      {adjust?.mode === 'stars' && <StarsPanel kid={adjust.kid} balance={rewards.byMember[adjust.kid.id]?.balance ?? 0} onClose={() => setAdjust(null)}
        onGive={(n, why) => { void rewards.adjust(adjust.kid.id, n, why); setAdjust(null); setToast({ text: `${adjust.kid.name}: ${n > 0 ? '+' : '−'}${Math.abs(n)} ★` }) }} />}
      {adjust?.mode === 'dayoff' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50 p-6" onClick={() => setAdjust(null)}>
          <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="flex max-w-xl flex-col gap-5 rounded-[28px] bg-cream p-6 lg:p-10">
            <h2 className="text-2xl font-black lg:text-4xl">Day off for {adjust.kid.name}?</h2>
            <p className="text-lg font-bold text-muted">Everything still to do on {adjust.kid.name}'s list is skipped today, from morning to bedtime. It won't break a streak, and tomorrow is back to normal.</p>
            <div className="flex gap-3">
              <button type="button" className="rounded-full bg-ink px-6 py-3 text-lg font-extrabold text-white" onClick={() => {
                const from: Who = { ids: [adjust.kid.id], all: false }
                const open = board.todays.filter((t) => !t.all_members && t.assignee_ids.includes(adjust.kid.id) && !board.completionFor(t.id, adjust.kid.id))
                void run({ adds: [], edits: open.flatMap((t) => takeOff(hold(t, from, '').raw, t, from, 'today', board.day).edits) }, `${adjust.kid.name} has the day off`)
              }}>Give the day off</button>
              <button type="button" onClick={() => setAdjust(null)} className="rounded-full border-2 border-line bg-white px-6 py-3 text-lg font-extrabold text-ink-2">Cancel</button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="fixed inset-x-4 bottom-28 z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-4 rounded-full bg-ink py-3 pl-6 pr-3 text-lg font-extrabold text-cream shadow-2xl lg:bottom-36 lg:text-xl">
          <span className="min-w-0 py-1">{toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { const u = toast.undo!; setToast(null); void u() }} className="shrink-0 rounded-full bg-amber px-5 py-2 text-ink">Undo</button>}
        </div>
      )}

      {party[0] && <Celebration key={party[0].key} info={party[0]} onDone={clearCelebration} />}

      {starsFor && rewards.byMember[starsFor.id] && (
        <KidStars member={starsFor} info={rewards.byMember[starsFor.id]} onClose={() => setStarsFor(null)}
          onOpenSurprise={(rewardId) => { setOpening({ member: starsFor, rewardId }); setStarsFor(null) }} />
      )}
      {opening && (() => {
        const r = rewards.rewards.find((x) => x.id === opening.rewardId)
        return r ? (
          <SurpriseReveal reward={r} colour={opening.member.colour} name={opening.member.name}
            onOpened={() => void rewards.openSurprise(r)} onClose={() => setOpening(null)} />
        ) : null
      })()}
    </div>
  )
}

type EditProps = HTMLAttributes<HTMLButtonElement> & { 'data-tile': string }

const Tool = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) =>
  <button type="button" onClick={onClick} className="flex items-center gap-1 rounded-full bg-white px-3.5 py-2 font-extrabold text-ink-2 lg:px-4 lg:text-lg">{children}</button>

function StarsPanel({ kid, balance, onGive, onClose }: { kid: FamilyMember; balance: number; onGive: (n: number, why: string) => void; onClose: () => void }) {
  const [why, setWhy] = useState('')
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="flex w-full max-w-xl flex-col gap-5 rounded-[28px] bg-cream p-6 lg:p-8">
        <h2 className="text-2xl font-black lg:text-3xl">{kid.name} has {balance} ★</h2>
        <input id="stars-why" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? (they'll see this)" className="rounded-2xl border-2 border-line bg-white px-4 py-3 text-lg font-bold" />
        <div className="grid grid-cols-5 gap-2">
          {[-5, -1, 1, 2, 5].map((n) => (
            <button key={n} type="button" disabled={balance + n < 0} onClick={() => onGive(n, why)}
              className={`rounded-2xl py-3.5 text-xl font-black disabled:opacity-35 ${n > 0 ? 'bg-amber' : 'border-2 border-line bg-white text-ink-2'}`}>{n > 0 ? '+' : '−'}{Math.abs(n)}</button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="self-end rounded-full border-2 border-line bg-white px-5 py-3 font-extrabold text-ink-2">Cancel</button>
      </div>
    </div>
  )
}

function Column({ zone, lit, tools, colour, head, name, sub, stars, starTarget, streak, onStars, footer, children }: {
  colour: string; head: React.ReactNode; name: string; sub: string; stars?: number; starTarget?: string
  streak?: number; onStars?: () => void; footer?: React.ReactNode; children: React.ReactNode
  zone?: string; lit?: boolean; tools?: React.ReactNode
}) {
  return (
    <section data-drop={zone} style={{ background: tint(colour), boxShadow: lit ? `0 0 0 5px ${colour}` : undefined }} className="flex min-w-0 flex-col gap-3 rounded-[28px] p-4 lg:min-h-0 lg:gap-4 lg:rounded-[32px] lg:p-6">
      <div className="flex items-center gap-4">
        {head}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-2xl font-black lg:text-3xl">{name}</span>
          <span className="flex items-center gap-2 text-base font-bold text-muted lg:text-lg">
            {sub}
            {streak ? <span className="flex items-center gap-0.5 text-orange-600"><Flame aria-hidden="true" size={18} />{streak}</span> : null}
          </span>
        </div>
        {stars !== undefined && (
          <button type="button" onClick={onStars} data-star-target={starTarget} aria-label={`${name}: ${stars} stars. Open star jar`}
            className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xl font-black lg:px-4 lg:py-2 lg:text-2xl">
            <Star aria-hidden="true" size={26} fill="#F2A51A" stroke="#F2A51A" />{stars}
          </button>
        )}
      </div>
      {tools && <div className="flex flex-wrap gap-2">{tools}</div>}
      <div className={`lg:min-h-0 lg:flex-1 lg:overflow-auto ${tools ? 'lg:-m-2 lg:p-2' : ''}`}>{children}</div>
      {footer}
    </section>
  )
}

function Tile({ task, colour, state, big, onTap, edit }: { edit?: EditProps; task: Task; colour: string; state: 'todo' | 'done' | 'awaiting_approval'; big: boolean; onTap: (e: MouseEvent) => void }) {
  const done = state === 'done'
  const waiting = state === 'awaiting_approval'
  const label = big ? task.title.split(' ').slice(0, 2).join(' ') : task.title
  return (
    <button type="button" {...edit} onClick={onTap} aria-pressed={done || waiting}
      aria-label={`${task.title}${done ? ', done' : waiting ? ', waiting for a grown-up' : ''}`}
      style={done ? { background: colour, borderColor: colour, ...edit?.style } : waiting ? { borderColor: colour, borderStyle: 'dashed', ...edit?.style } : { borderColor: colour, ...edit?.style }}
      className={`${edit ? 'cursor-grab select-none [-webkit-touch-callout:none] ' : ''}flex min-h-32 flex-col items-center justify-center gap-2 rounded-[22px] border-[3px] bg-white px-3 py-3 lg:min-h-40 lg:gap-2.5 lg:rounded-[26px] lg:py-4 text-center transition active:scale-95 ${done ? 'text-white' : 'text-ink'}`}>
      {done ? (
        <svg aria-hidden="true" width={big ? 84 : 60} height={big ? 84 : 60} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>
      ) : waiting ? (
        <Clock3 aria-hidden="true" size={big ? 72 : 52} style={{ color: colour }} strokeWidth={2.2} />
      ) : (
        <span style={{ color: colour }}><TaskIcon name={task.icon} size={big ? 72 : 52} /></span>
      )}
      <span className={`font-extrabold leading-tight ${big ? 'text-xl lg:text-2xl' : 'text-lg lg:text-[22px]'} ${done ? 'line-through decoration-2' : ''}`}>{label}</span>
      {waiting ? (
        <span className="text-base font-extrabold" style={{ color: colour }}>Waiting for a grown-up</span>
      ) : !done && !big && task.stars > 0 ? (
        <span className="text-base font-extrabold" style={{ color: colour }}>★ {task.stars}</span>
      ) : null}
    </button>
  )
}

function Row({ task, colour, done, tag, onTap, edit }: { edit?: EditProps; task: Task; colour: string; done: boolean; tag: string; onTap: (e: MouseEvent) => void }) {
  return (
    <button type="button" {...edit} data-wide onClick={onTap} aria-pressed={done}
      style={{ borderColor: colour, background: done ? colour : '#FFFFFF', ...edit?.style }}
      className={`${edit ? 'cursor-grab select-none [-webkit-touch-callout:none] ' : ''}flex min-h-20 items-center gap-3 rounded-[22px] border-[3px] px-4 text-left lg:min-h-24 lg:gap-4 lg:rounded-[24px] lg:px-5 transition active:scale-[0.98] ${done ? 'text-white' : 'text-ink'}`}>
      <span style={{ color: done ? '#FFFFFF' : colour }}><TaskIcon name={task.icon} size={44} /></span>
      <span className={`min-w-0 flex-1 text-lg font-extrabold lg:text-[22px] ${done ? 'line-through decoration-2' : ''}`}>{task.title}</span>
      <span className={`shrink-0 text-base font-extrabold ${done ? 'text-white' : ''}`} style={done ? undefined : { color: colour }}>{tag}</span>
    </button>
  )
}

function Nothing() {
  return <p className="col-span-2 py-2 text-lg font-bold text-faint lg:py-4 lg:text-xl">Nothing for this routine.</p>
}

/** Goal progress and any present waiting, at the foot of a child's column. */
function KidFooter({ info, colour, onOpen, onStars }: {
  info: import('../rewards/useRewards').MemberStars; colour: string; onOpen: (rewardId: string) => void; onStars: () => void
}) {
  const goal = info.goal
  return (
    <div className="flex flex-col gap-2">
      {info.unopened[0] && (
        <button type="button" onClick={() => onOpen(info.unopened[0].id)} style={{ background: colour }}
          className="fsc-wiggle flex items-center justify-center gap-3 rounded-[20px] px-4 py-3 text-lg font-black text-white lg:text-xl">
          <style>{`@keyframes fsc-wig { 0%,90%,100% { transform: rotate(0) } 93% { transform: rotate(-3deg) } 97% { transform: rotate(3deg) } } .fsc-wiggle { animation: fsc-wig 2.4s ease-in-out infinite } @media (prefers-reduced-motion: reduce) { .fsc-wiggle { animation: none } }`}</style>
          <Gift aria-hidden="true" size={30} />A present for you! Tap to open
        </button>
      )}
      {goal ? (
        <button type="button" onClick={onStars} className="flex items-center gap-3 rounded-[20px] bg-white p-3 text-left">
          <RewardArt icon={goal.icon} imagePath={goal.image_path} size={44} colour={colour} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="truncate text-base font-extrabold lg:text-lg">
              {info.goalReady ? `${goal.name} — you did it!` : `${goal.name} · ${Math.min(info.balance, goal.star_target)} of ${goal.star_target}`}
            </span>
            <div className="h-3 rounded-full bg-sand">
              <div className="h-full rounded-full bg-amber transition-all" style={{ width: `${Math.min(100, (info.balance / goal.star_target) * 100)}%` }} />
            </div>
          </div>
        </button>
      ) : info.nextSurpriseAt !== null ? (
        <div className="flex items-center gap-3 rounded-[20px] bg-white p-3 text-base font-extrabold text-muted">
          <Gift aria-hidden="true" size={28} style={{ color: colour }} />A surprise in {info.nextSurpriseAt - info.lifetime} stars
        </div>
      ) : null}
    </div>
  )
}

/** A star that flies from the ticked tile into the child's star counter. */
function flyStar(from: DOMRect, memberId: string, colour: string) {
  const target = document.querySelector(`[data-star-target="${memberId}"]`)
  if (!target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const to = target.getBoundingClientRect()
  const el = document.createElement('div')
  el.innerHTML = `<svg width="56" height="56" viewBox="0 0 24 24"><path d="M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z" fill="#F2A51A" stroke="${colour}" stroke-width="1.2"/></svg>`
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', zIndex: '70', pointerEvents: 'none' })
  document.body.appendChild(el)
  const sx = from.left + from.width / 2 - 28, sy = from.top + from.height / 2 - 28
  const ex = to.left + to.width / 2 - 28, ey = to.top + to.height / 2 - 28
  const anim = el.animate([
    { transform: `translate(${sx}px, ${sy}px) scale(.6)`, opacity: 0 },
    { transform: `translate(${sx}px, ${sy - 60}px) scale(1.3)`, opacity: 1, offset: 0.25 },
    { transform: `translate(${ex}px, ${ey}px) scale(.5)`, opacity: 1 },
  ], { duration: 900, easing: 'cubic-bezier(.5,0,.3,1)' })
  anim.onfinish = () => {
    el.remove()
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 300 })
  }
}

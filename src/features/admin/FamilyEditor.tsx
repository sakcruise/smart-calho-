import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { MEMBER_COLOURS, ageFromBirthdate, defaultReadingLevel, type FamilyMember, type Role } from '../../lib/types'
import { Avatar } from '../../components/Avatar'

interface Draft { id?: string; name: string; role: Role; birthdate: string; colour: string }

const blank = (n: number): Draft => ({ name: '', role: 'kid', birthdate: '', colour: MEMBER_COLOURS[n % MEMBER_COLOURS.length] })

/** Parents → Family: add, edit and remove members after first setup. */
export function FamilyEditor({ members }: { members: FamilyMember[] }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const draftAge = draft ? ageFromBirthdate(draft.birthdate || null) : null
  const parents = members.filter((m) => m.role === 'parent').length

  function edit(m: FamilyMember) {
    setError(null)
    setDraft({ id: m.id, name: m.name, role: m.role, birthdate: m.birthdate ?? '', colour: m.colour })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !draft || !draft.name.trim()) return
    const existing = members.find((m) => m.id === draft.id)
    if (existing?.role === 'parent' && draft.role !== 'parent' && parents < 2) { setError('Keep at least one parent in the family.'); return }
    setBusy(true); setError(null)
    const age = ageFromBirthdate(draft.birthdate || null)
    // Parents share one PIN: a new parent takes the PIN of an existing parent.
    const parentPin = members.find((m) => m.role === 'parent' && m.pin_hash)?.pin_hash ?? null
    const row = {
      name: draft.name.trim(),
      role: draft.role,
      colour: draft.colour,
      birthdate: draft.birthdate || null,
      reading_level: existing && existing.birthdate === (draft.birthdate || null) ? existing.reading_level : defaultReadingLevel(age),
      pin_hash: draft.role === 'parent' ? (existing?.pin_hash ?? parentPin) : null,
    }
    const { error: err } = existing
      ? await supabase.from('family_members').update(row).eq('id', existing.id)
      : await supabase.from('family_members').insert({ ...row, sort_order: members.length })
    setBusy(false)
    if (err) { setError(err.message); return }
    setDraft(null)
  }

  async function remove(m: FamilyMember) {
    if (!supabase) return
    if (m.role === 'parent' && parents < 2) { setError('Keep at least one parent in the family.'); return }
    if (!window.confirm(`Remove ${m.name} from the family?`)) return
    setBusy(true); setError(null)
    const { error: err } = await supabase.from('family_members').delete().eq('id', m.id)
    setBusy(false)
    if (err) {
      setError(err.code === '23503' ? `${m.name} has stars, tasks or photos saved, so they can't be removed yet.` : err.message)
      return
    }
    setDraft(null)
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-black lg:text-3xl">Family</h2>
        <button type="button" onClick={() => { setError(null); setDraft(blank(members.length)) }}
          className="rounded-full bg-amber px-5 py-2.5 font-extrabold text-ink">+ Add child or parent</button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {members.map((m) => {
          const age = ageFromBirthdate(m.birthdate)
          return (
            <button type="button" key={m.id} onClick={() => edit(m)}
              className={`flex items-center gap-4 rounded-3xl bg-white p-4 text-left ${draft?.id === m.id ? 'ring-[3px] ring-amber' : ''}`}>
              <Avatar name={m.name} colour={m.colour} size={52} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-xl font-extrabold">{m.name}</span>
                <span className="text-sm font-bold text-muted">
                  {m.role === 'parent' ? 'Parent' : m.role === 'guest' ? 'Guest' : `Child${age !== null ? `, ${age}` : ''} · ${m.reading_level === 'icons' ? 'icon tiles' : 'reads text'}`}
                </span>
              </div>
              <span className="text-sm font-extrabold text-muted">Edit</span>
            </button>
          )
        })}
      </div>

      {error && !draft && <p className="rounded-2xl bg-red-50 px-4 py-3 font-bold text-red-800">{error}</p>}

      {draft && (
        <form data-keep onSubmit={save} className="flex max-w-2xl flex-col gap-4 rounded-3xl border-[3px] border-amber bg-white p-6">
          <h3 className="text-xl font-extrabold">{draft.id ? `Edit ${members.find((m) => m.id === draft.id)?.name ?? ''}` : 'New member'}</h3>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-extrabold text-muted">Name</span>
            <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="rounded-2xl border-2 border-line bg-cream px-4 py-3 text-xl font-bold" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-extrabold text-muted">Role</span>
              <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}
                className="h-14 w-full min-w-0 rounded-2xl border-2 border-line bg-cream px-3 text-lg font-bold">
                <option value="kid">Child</option>
                <option value="parent">Parent</option>
                <option value="guest">Guest</option>
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-sm font-extrabold text-muted">Date of birth</span>
              <input type="date" value={draft.birthdate} onChange={(e) => setDraft({ ...draft, birthdate: e.target.value })}
                className="h-14 w-full min-w-0 rounded-2xl border-2 border-line bg-cream px-3 text-lg font-bold" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {MEMBER_COLOURS.map((c) => (
              <button key={c} type="button" aria-label={c} onClick={() => setDraft({ ...draft, colour: c })}
                style={{ background: c, borderColor: draft.colour === c ? '#1D1F24' : 'transparent' }}
                className="h-11 w-11 rounded-full border-4" />
            ))}
          </div>
          {draft.role === 'kid' && draftAge !== null && (
            <p className="rounded-2xl bg-sky-100 px-4 py-3 font-bold text-sky-900">
              Age {draftAge}: {draftAge < 7 ? 'big icon tiles; finished tasks go to a parent to approve.' : 'tiles show text and star values.'}
            </p>
          )}
          {error && <p className="rounded-2xl bg-red-50 px-4 py-3 font-bold text-red-800">{error}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy || !draft.name.trim()}
              className="rounded-full bg-ink px-7 py-3 text-lg font-extrabold text-white disabled:opacity-40">{busy ? 'Saving…' : draft.id ? 'Save' : `Add ${draft.name.trim() || 'member'}`}</button>
            <button type="button" onClick={() => { setDraft(null); setError(null) }}
              className="rounded-full border-2 border-line bg-white px-6 py-3 text-lg font-extrabold text-ink-2">Cancel</button>
            {draft.id && (
              <button type="button" disabled={busy} onClick={() => { const m = members.find((x) => x.id === draft.id); if (m) void remove(m) }}
                className="ml-auto rounded-full px-5 py-3 font-extrabold text-red-700">Remove</button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

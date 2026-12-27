import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { Shell } from './SignIn'

/** Shown after opening the "reset your password" email: choose a new account password. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    if (password !== again) { setError('The two passwords are different.'); return }
    setBusy(true); setError(null)
    const { error: err } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (err) { setError(err.message); return }
    onDone()
  }

  const input = 'rounded-2xl border-2 border-line bg-cream px-4 py-3 text-lg font-bold'
  return (
    <Shell title="Choose a new password">
      <form data-keep onSubmit={save} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-extrabold text-muted">New password (8 characters or more)</span>
          <input id="new-password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-extrabold text-muted">Repeat it</span>
          <input id="new-password-2" type="password" required minLength={8} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={input} />
        </label>
        {error && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 font-bold text-red-800">{error}</p>}
        <button type="submit" disabled={busy} className="mt-2 rounded-full bg-amber px-6 py-4 text-lg font-extrabold text-ink disabled:opacity-60">{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </Shell>
  )
}

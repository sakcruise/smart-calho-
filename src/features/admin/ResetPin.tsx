import { useEffect, useState, type FormEvent } from 'react'
import { checkClient, sendPasswordReset, supabase } from '../../lib/supabase'
import { hashPin } from '../../lib/pin'
import type { FamilyMember } from '../../lib/types'
import { Shell } from './SignIn'

/**
 * Forgot PIN: a parent proves who they are with their account password, then sets a new PIN.
 * The wall stays signed in all day, so its own session is not enough; the password is asked every time.
 */
export function ResetPin({ parents, onDone, onCancel }: { parents: FamilyMember[]; onDone: () => void; onCancel: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void supabase?.auth.getSession().then(({ data }) => setEmail((v) => v || (data.session?.user.email ?? '')))
  }, [])

  async function save(e: FormEvent) {
    e.preventDefault()
    setNotice(null)
    if (pin.length < 4) { setError('The PIN needs 4 to 6 digits.'); return }
    if (pin !== pin2) { setError('The two PINs are different.'); return }
    const check = checkClient()
    if (!check) return
    setBusy(true); setError(null)
    const problem = await change(check)
    // End the throwaway sign-in only; other screens and phones stay signed in.
    await check.auth.signOut({ scope: 'local' })
    setBusy(false)
    if (problem) { setError(problem); return }
    onDone()
  }

  async function change(check: NonNullable<ReturnType<typeof checkClient>>): Promise<string | null> {
    const { error: signInErr } = await check.auth.signInWithPassword({ email: email.trim(), password })
    if (signInErr) return signInErr.code === 'invalid_credentials' ? "That email or password isn't right." : signInErr.message
    // The account must belong to the family on this screen, not to another one.
    const { data: mine, error: readErr } = await check.from('family_members').select('id').eq('role', 'parent')
    if (readErr) return readErr.message
    const ids = (mine ?? []).map((m) => m.id as string)
    if (!ids.some((id) => parents.some((p) => p.id === id))) return "That account isn't part of this family."
    const { data: saved, error: saveErr } = await check.from('family_members').update({ pin_hash: await hashPin(pin) }).in('id', ids).select('id')
    if (saveErr) return saveErr.message
    return saved?.length ? null : 'The new PIN could not be saved. Please try again.'
  }

  async function forgotPassword() {
    if (!email.trim()) { setError('Type your email first.'); return }
    setBusy(true); setError(null); setNotice(null)
    const err = await sendPasswordReset(email)
    setBusy(false)
    if (err) setError(err)
    else setNotice(`If ${email.trim()} has an account, a link is on its way. Choose a new password there, then come back here and use it.`)
  }

  const input = 'w-full rounded-2xl border-2 border-line bg-cream px-4 py-3 text-lg font-bold'
  const digits = (v: string) => v.replace(/\D/g, '')
  return (
    <Shell title="Forgot PIN">
      <form data-keep onSubmit={save} className="flex flex-col gap-4">
        <p className="font-bold text-muted">Enter your account password, the one you use to sign in to this app, then choose a new PIN (4 to 6 digits) for all parents.</p>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-extrabold text-muted">Email</span>
          <input id="reset-email" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-extrabold text-muted">Account password</span>
          <input id="reset-password" type="password" required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        </label>
        <button type="button" disabled={busy} onClick={() => void forgotPassword()} className="self-start font-extrabold text-ink-2 underline underline-offset-4">Forgot the password too?</button>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-extrabold text-muted">New PIN</span>
            <input id="reset-pin" type="password" inputMode="numeric" required maxLength={6} autoComplete="off" value={pin} onChange={(e) => setPin(digits(e.target.value))} className={input} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-extrabold text-muted">Repeat PIN</span>
            <input id="reset-pin-2" type="password" inputMode="numeric" required maxLength={6} autoComplete="off" value={pin2} onChange={(e) => setPin2(digits(e.target.value))} className={input} />
          </label>
        </div>
        {error && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 font-bold text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-2xl bg-sand px-4 py-3 font-bold text-ink-2">{notice}</p>}
        <button type="submit" disabled={busy} className="mt-2 rounded-full bg-amber px-6 py-4 text-lg font-extrabold text-ink disabled:opacity-60">{busy ? 'One moment…' : 'Save new PIN'}</button>
        <button type="button" onClick={onCancel} className="font-bold text-muted underline-offset-4 hover:underline">Back</button>
      </form>
    </Shell>
  )
}

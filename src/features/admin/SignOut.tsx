import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

/**
 * Sign out of this screen only; other phones and the wall stay signed in.
 * Reachable without the PIN, so it says who is signed in and asks before doing it.
 */
export function SignOut({ dark = false }: { dark?: boolean }) {
  const [email, setEmail] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => { void supabase?.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? '')) }, [])

  async function go() {
    if (!supabase) return
    setBusy(true); setError(false)
    const { error: err } = await supabase.auth.signOut({ scope: 'local' })
    setBusy(false)
    if (err) setError(true)
  }

  const soft = dark ? 'text-line' : 'text-muted'
  const outline = dark ? 'border-white/30 text-cream' : 'border-line bg-white text-ink-2'
  if (!asking) {
    return (
      <div className={`flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm font-bold ${soft}`}>
        {email && <span className="min-w-0 break-all">Signed in as {email}</span>}
        <button type="button" onClick={() => setAsking(true)} className={`rounded-full border-2 px-4 py-2 font-extrabold ${outline}`}>Sign out</button>
      </div>
    )
  }
  return (
    <div role="group" aria-label="Sign out" ref={(el) => el?.scrollIntoView({ block: 'nearest' })} className="flex max-w-sm flex-col items-center gap-3 text-center">
      <p className={`font-bold ${soft}`}>Sign out of this screen? You'll need the account email and password to get back in. Other phones and screens stay signed in.</p>
      {error && <p role="alert" className={`font-extrabold ${dark ? 'text-amber' : 'text-red-700'}`}>Couldn't sign out. Check the internet and try again.</p>}
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" disabled={busy} onClick={() => void go()} className="rounded-full bg-amber px-5 py-2.5 font-extrabold text-ink disabled:opacity-50">{busy ? 'Signing out…' : 'Yes, sign out'}</button>
        <button type="button" onClick={() => { setAsking(false); setError(false) }} className={`rounded-full border-2 px-5 py-2.5 font-extrabold ${outline}`}>Stay signed in</button>
      </div>
    </div>
  )
}

import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// Read before createClient runs, because the client clears these from the address once it has used them.
const hash = new URLSearchParams(window.location.hash.slice(1))
/** The page was opened from a "reset your password" email. */
export const openedFromResetEmail = hash.get('type') === 'recovery' && hash.has('access_token')
/** The page was opened from an email link that has expired or was already used. */
export const emailLinkFailed = hash.has('error_code') || hash.has('error')

/** Null until VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in .env.local. */
export const supabase = url && key ? createClient(url, key) : null

/** A separate, throwaway sign-in: checks a password without touching this screen's own session. */
export const checkClient = () => url && key
  ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'fsc-password-check' } })
  : null

/** Email a link for choosing a new account password. */
export async function sendPasswordReset(email: string): Promise<string | null> {
  if (!supabase) return 'Not connected.'
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
  if (!error) return null
  return error.status === 429 ? 'Too many emails just now. Please wait a while and try again.' : `The email could not be sent: ${error.message}`
}

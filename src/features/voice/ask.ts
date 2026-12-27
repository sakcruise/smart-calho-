import { supabase } from '../../lib/supabase'
import { refreshFamilyVoice } from './speak'
import { quietVoiceBubble } from './VoiceBubble'

export interface Answer { text: string; ok: boolean }

/** Do what was said on the family's data, and get the sentence to say back. */
export async function askFamily(text: string): Promise<Answer> {
  if (!supabase) return { text: "The app isn't connected.", ok: false }
  quietVoiceBubble()
  void refreshFamilyVoice().catch(() => undefined) // in case it was changed on another screen
  const { data, error } = await supabase.functions.invoke('voice', { body: { text } })
  let speech = (data as { speech?: string } | null)?.speech
  if (!speech && error) {
    try { speech = (await (error as { context?: Response }).context?.json())?.speech } catch { /* ignore */ }
  }
  return { text: speech ?? "Sorry, I couldn't reach the family app. Check the internet and try again.", ok: !error }
}

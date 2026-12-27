import { supabase } from '../../lib/supabase'
import type { FamilyMember } from '../../lib/types'
import { FamilyEditor } from './FamilyEditor'
import { TaskEditor } from '../tasks/TaskEditor'
import { RewardsAdmin } from '../rewards/RewardsAdmin'
import { CalendarConnections } from '../calendar/CalendarConnections'
import { PhotosAdmin } from './PhotosAdmin'
import { ScreenSettings } from './ScreenSettings'
import { SystemHealth } from './SystemHealth'
import { Notifications } from './Notifications'
import { VoiceSettings } from '../voice/VoiceSettings'

/** Parent area: approvals and tasks, rewards, calendar connections, then the family. */
export function Parents({ members, familyName, onSettingsChanged }: { members: FamilyMember[]; familyName: string; onSettingsChanged: () => void }) {
  return (
    <div className="flex flex-col gap-8 p-4 lg:gap-10 lg:p-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-black lg:text-4xl">{familyName || 'Your family'}</h1>
        <button type="button" onClick={() => void supabase?.auth.signOut()}
          className="rounded-full border-2 border-line bg-white px-4 py-2 text-sm font-extrabold text-ink-2 lg:px-5 lg:py-2.5 lg:text-base">Sign out of this screen</button>
      </div>

      <FamilyEditor members={members} />

      <TaskEditor members={members} />

      <Notifications members={members} />

      <VoiceSettings />

      <RewardsAdmin members={members} />


      <CalendarConnections members={members} />

      <PhotosAdmin />

      <ScreenSettings onSaved={onSettingsChanged} />

      <SystemHealth />
    </div>
  )
}

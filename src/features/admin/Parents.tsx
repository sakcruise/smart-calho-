import { useState, type ReactNode } from 'react'
import { Bell, CalendarDays, ChevronLeft, ChevronRight, Gift, Images, ListChecks, Mic, Monitor, ShieldCheck, Users, type LucideIcon } from 'lucide-react'
import { SignOut } from './SignOut'
import type { FamilyMember } from '../../lib/types'
import { FamilyEditor } from './FamilyEditor'
import { InviteParent } from './InviteParent'
import { TaskEditor } from '../tasks/TaskEditor'
import { useTasks } from '../tasks/useTasks'
import { CheerSettings } from '../rewards/CheerSettings'
import { RewardsAdmin } from '../rewards/RewardsAdmin'
import { CalendarConnections } from '../calendar/CalendarConnections'
import { PhotosAdmin } from './PhotosAdmin'
import { ScreenSettings } from './ScreenSettings'
import { SystemHealth } from './SystemHealth'
import { Notifications } from './Notifications'
import { VoiceSettings } from '../voice/VoiceSettings'

interface Section { id: string; label: string; hint: string; Icon: LucideIcon; show: () => ReactNode }

/** Parent area: a menu of sections. Phones show the menu, then the chosen section; the wall shows both side by side. */
export function Parents({ members, familyName, onSettingsChanged }: { members: FamilyMember[]; familyName: string; onSettingsChanged: () => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const waiting = useTasks().pending.length
  const sections: Section[] = [
    { id: 'tasks', label: 'Tasks', hint: 'Routines, holidays', Icon: ListChecks, show: () => <TaskEditor members={members} /> },
    { id: 'rewards', label: 'Stars & rewards', hint: 'Goals and surprise gifts', Icon: Gift, show: () => <><RewardsAdmin members={members} /><CheerSettings members={members} /></> },
    { id: 'family', label: 'Family', hint: 'Add people, invite a parent', Icon: Users, show: () => <><FamilyEditor members={members} /><InviteParent /></> },
    { id: 'calendars', label: 'Calendars', hint: 'Google, Outlook, iCloud', Icon: CalendarDays, show: () => <CalendarConnections members={members} /> },
    { id: 'photos', label: 'Photos', hint: 'Pictures that roll on the wall', Icon: Images, show: () => <PhotosAdmin /> },
    { id: 'voice', label: 'Voice & Home Box', hint: 'Voice, doorbell, smart home', Icon: Mic, show: () => <VoiceSettings /> },
    { id: 'phone', label: 'Notifications', hint: 'Reminders on this phone', Icon: Bell, show: () => <Notifications members={members} /> },
    { id: 'screen', label: 'Wall screen', hint: 'Night mode, weather town', Icon: Monitor, show: () => <ScreenSettings onSaved={onSettingsChanged} /> },
    { id: 'health', label: 'System health', hint: 'Screens, backups, problems', Icon: ShieldCheck, show: () => <SystemHealth /> },
  ]
  const chosen = sections.find((s) => s.id === open)
  // On the wall there is room for both, so something is always open.
  const shown = chosen ?? sections[0]

  return (
    <div className="flex min-h-full flex-col lg:h-full lg:min-h-0 lg:flex-row">
      <div className={`${chosen ? 'hidden lg:flex' : 'flex'} flex-col gap-5 p-4 lg:w-[380px] lg:shrink-0 lg:overflow-auto lg:border-r-2 lg:border-line lg:p-6`}>
        <h1 className="text-3xl font-black lg:text-4xl">{familyName || 'Your family'}</h1>
        <nav aria-label="Parents" className="flex flex-col gap-2.5">
          {sections.map((s) => (
            <button key={s.id} type="button" onClick={() => setOpen(s.id)} aria-current={shown.id === s.id ? 'true' : undefined}
              className={`flex items-center gap-4 rounded-2xl bg-white px-4 py-3.5 text-left lg:py-3 ${shown.id === s.id ? 'lg:bg-ink lg:text-white' : ''}`}>
              <s.Icon aria-hidden="true" size={26} className="shrink-0" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-lg font-extrabold leading-tight">{s.label}</span>
                <span className={`truncate text-sm font-bold text-muted ${shown.id === s.id ? 'lg:text-white/70' : ''}`}>{s.hint}</span>
              </span>
              {s.id === 'tasks' && waiting > 0 && <span className="shrink-0 rounded-full bg-amber px-2.5 py-1 text-sm font-extrabold text-ink">{waiting} to check</span>}
              <ChevronRight aria-hidden="true" size={20} className="shrink-0 opacity-40" />
            </button>
          ))}
        </nav>
        <SignOut />
      </div>

      <div key={shown.id} className={`${chosen ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 flex-col gap-6 p-4 lg:overflow-auto lg:p-10`}>
        <button type="button" onClick={() => setOpen(null)} className="flex items-center gap-1 self-start rounded-full border-2 border-line bg-white py-2 pl-2.5 pr-4 font-extrabold text-ink-2 lg:hidden">
          <ChevronLeft aria-hidden="true" size={20} />All settings
        </button>
        {shown.show()}
      </div>
    </div>
  )
}

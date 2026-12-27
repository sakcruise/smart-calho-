// Which tasks are on for a date: weekdays, term time or holidays, one-off dates and single-date changes.
// Copied as is to supabase/functions/voice/schedule.ts so voice follows the same rules. Keep the two the same.

export type Season = 'always' | 'term' | 'holidays'
export interface DayChange { on?: boolean; who?: string[] }
export interface Schedulable {
  active: boolean
  days_of_week: number[]
  assignee_ids: string[]
  all_members: boolean
  season?: Season
  on_date?: string | null
  overrides?: Record<string, DayChange> | null
}
export interface HolidayRange { name: string; start: string; end: string }
/** Saved under the setting "school_holidays". bank: count England and Wales bank holidays as days off. */
export interface Holidays { ranges: HolidayRange[]; bank: boolean }
export const NO_HOLIDAYS: Holidays = { ranges: [], bank: true }

const utc = (key: string) => new Date(`${key}T12:00:00Z`)
export const weekday = (key: string) => utc(key).getUTCDay()
export function shiftKey(key: string, days: number): string {
  const d = utc(key); d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function easterSunday(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`
}

const bankCache: Record<number, Record<string, string>> = {}
/** England and Wales bank holidays for a year, with the Monday or Tuesday given when one falls on a weekend. */
export function bankHolidays(y: number): Record<string, string> {
  if (bankCache[y]) return bankCache[y]
  const out: Record<string, string> = {}
  const add = (key: string, name: string) => {
    out[key] = name
    if (weekday(key) !== 0 && weekday(key) !== 6) return
    let k = key
    do k = shiftKey(k, 1); while (weekday(k) === 0 || weekday(k) === 6 || out[k])
    out[k] = `${name} (day off)`
  }
  const monday = (from: string) => { let k = from; while (weekday(k) !== 1) k = shiftKey(k, 1); return k }
  const easter = easterSunday(y)
  add(`${y}-01-01`, "New Year's Day")
  out[shiftKey(easter, -2)] = 'Good Friday'
  out[shiftKey(easter, 1)] = 'Easter Monday'
  out[monday(`${y}-05-01`)] = 'May bank holiday'
  out[monday(`${y}-05-25`)] = 'Spring bank holiday'
  out[monday(`${y}-08-25`)] = 'Summer bank holiday'
  // When Christmas is on a Sunday, Monday is Boxing Day itself and Christmas gets the Tuesday.
  if (weekday(`${y}-12-25`) === 0) out[`${y}-12-26`] = 'Boxing Day'
  add(`${y}-12-25`, 'Christmas Day')
  if (!out[`${y}-12-26`]) add(`${y}-12-26`, 'Boxing Day')
  return (bankCache[y] = out)
}

/** The name of the holiday on this date, or null on a normal day. */
export function holidayOn(key: string, h: Holidays): string | null {
  const range = h.ranges.find((r) => key >= r.start && key <= r.end)
  if (range) return range.name
  return h.bank ? bankHolidays(Number(key.slice(0, 4)))[key] ?? null : null
}

/** On by its usual rules, before any change for this one date. */
export function usuallyOn(t: Schedulable, key: string, h: Holidays): boolean {
  if (!t.active) return false
  if (t.on_date) return t.on_date === key
  if (!t.days_of_week.includes(weekday(key))) return false
  const season = t.season ?? 'always'
  return season === 'always' || (season === 'holidays') === (holidayOn(key, h) !== null)
}

export function isOn(t: Schedulable, key: string, h: Holidays): boolean {
  if (!t.active) return false
  return t.overrides?.[key]?.on ?? usuallyOn(t, key, h)
}

/** Tasks on a date, with anyone swapped in for that date already in place. */
export function tasksOn<T extends Schedulable>(tasks: T[], key: string, h: Holidays): T[] {
  return tasks.filter((t) => isOn(t, key, h)).map((t) => {
    const who = t.overrides?.[key]?.who
    return who?.length ? { ...t, assignee_ids: who, all_members: false } : t
  })
}

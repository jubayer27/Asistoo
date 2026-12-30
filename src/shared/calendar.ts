import { addDays, fromDay, toDay } from './dates'
import type { Repeat } from './types'
import type { CardRef } from './crm'

export type Rsvp = 'accepted' | 'declined' | 'tentative' | 'needsAction'
export interface Guest { email: string; name: string; status: Rsvp }
export interface Calendar { id: string; accountId: string | null; name: string; color: string; writable: boolean; shown: boolean; isDefault: boolean }
export interface CalendarAccount { id: string; email: string; state: 'ok' | 'syncing' | 'error' | 'signin'; error: string; lastSync: string | null }
export interface CalendarSetup { calendars: Calendar[]; accounts: CalendarAccount[]; hasClient: boolean; connecting: boolean }

/** One event, or one date of a repeating event. `start` and `end` are UTC times, or days when allDay is set; an all-day end is the day after. */
export interface CalEvent {
  id: string; calendarId: string; title: string; start: string; end: string; allDay: boolean
  repeat: Repeat; repeatUntil: string | null; repeats: boolean
  location: string; about: string; videoUrl: string; busy: boolean; myStatus: Rsvp | null
  guests: Guest[]; people: { id: string; name: string }[]; color: string; editable: boolean; google: boolean
  /** Class, shift and so on, when it belongs to the weekly schedule. */
  slot: string
}
export interface EventInput {
  id?: string; scope?: 'one' | 'all'; calendarId: string; title: string; start: string; end: string; allDay: boolean; repeat: Repeat; repeatUntil: string | null
  location: string; about: string; busy: boolean; guests: string[]; personIds: string[]; meet: boolean; notify: boolean
}
export interface Brief { id: string; name: string; organisation: string; about: string; email: string; phone: string; cards: (CardRef & { missing: string[] })[]; lastLog: { at: string; text: string } | null }
export interface MeetingDetail { event: CalEvent; notes: string; people: Brief[]; earlier: { id: string; title: string; start: string; notes: string }[] }

export interface Hours { days: ([string, string] | null)[]; buffer: number; notice: number; remind: number }
export const DEFAULT_HOURS: Hours = { days: [null, ['09:00', '17:00'], ['09:00', '17:00'], ['09:00', '17:00'], ['09:00', '17:00'], ['09:00', '17:00'], null], buffer: 15, notice: 4, remind: 10 }
export interface FreeDay { day: string; slots: string[] }

/** A local day and clock time as a moment. */
export const at = (day: string, time: string) => { const d = fromDay(day), [h, m] = time.split(':').map(Number) as [number, number]; d.setHours(h, m, 0, 0); return d }

/** The days on which a repeating event happens between two days, both included. */
export function repeatDays(first: string, repeat: Repeat, until: string | null, from: string, to: string): string[] {
  const out: string[] = [], start = fromDay(first), last = until && until < to ? until : to
  if (repeat === 'none') return first >= from && first <= last ? [first] : []
  for (let i = 0; i < 20_000; i++) {
    const day = repeat === 'monthly'
      ? toDay(new Date(start.getFullYear(), start.getMonth() + i, Math.min(start.getDate(), new Date(start.getFullYear(), start.getMonth() + i + 1, 0).getDate())))
      : addDays(first, repeat === 'weekly' ? i * 7 : i)
    if (day > last) break
    if (day < from || (repeat === 'weekdays' && [0, 6].includes(fromDay(day).getDay()))) continue
    out.push(day)
  }
  return out
}

/** Every time a meeting of this length fits inside working hours and clear of what is already planned. */
export function findSlots(busy: { start: number; end: number }[], hours: Hours, o: { minutes: number; from: string; days: number; now: number }): FreeDay[] {
  const out: FreeDay[] = [], length = o.minutes * 60_000, gap = hours.buffer * 60_000, earliest = o.now + hours.notice * 3_600_000
  for (let i = 0; i < o.days; i++) {
    const day = addDays(o.from, i), open = hours.days[fromDay(day).getDay()]
    if (!open) continue
    const close = at(day, open[1]).getTime(), slots: string[] = []
    for (let t = at(day, open[0]).getTime(); t + length <= close; t += 30 * 60_000)
      if (t >= earliest && !busy.some((b) => t < b.end + gap && t + length > b.start - gap)) slots.push(new Date(t).toISOString())
    if (slots.length) out.push({ day, slots })
  }
  return out
}
/** A few times spread through the day, which are easier to answer than a full list. */
export function spread(slots: string[], most = 4): string[] {
  if (slots.length <= most) return slots
  return [...new Set(Array.from({ length: most }, (_, i) => slots[Math.round((i * (slots.length - 1)) / (most - 1))]!))]
}

/** Falls back to UTC on a computer that does not know its time zone. */
export const myZone = () => { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; return isZone(z) ? z : 'UTC' }
export const isZone = (z: string) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return !!z } catch { return false } }
/** "Asia/Kuala_Lumpur" becomes "Kuala Lumpur time (GMT+8)". */
export const zoneName = (z: string, when: Date) => `${z.split('/').at(-1)!.replaceAll('_', ' ')} time (${new Intl.DateTimeFormat('en', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(when).find((p) => p.type === 'timeZoneName')!.value})`
const range = (a: Date, b: Date, z: string) => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit' }); return `${f.format(a)} to ${f.format(b)}` }
const dateIn = (d: Date, z: string) => new Intl.DateTimeFormat('en-GB', { timeZone: z, weekday: 'long', day: 'numeric', month: 'long' }).format(d)

/** Text that offers times to someone, in their own time zone as well when it differs. */
export function offerText(slots: string[], minutes: number, theirs: string, mine = myZone()): string {
  const first = new Date(slots[0]!), both = isZone(theirs) && theirs !== mine
  const lines = [...slots].sort().map((s) => {
    const a = new Date(s), b = new Date(a.getTime() + minutes * 60_000)
    if (!both) return `- ${dateIn(a, mine)}, ${range(a, b, mine)}`
    const other = dateIn(a, mine) === dateIn(a, theirs) ? '' : `${dateIn(a, mine)}, `
    return `- ${dateIn(a, theirs)}, ${range(a, b, theirs)} (${other}${range(a, b, mine)} for me)`
  })
  return `${slots.length > 1 ? 'Would any of these times suit you?' : 'Would this time suit you?'}\n\n${lines.join('\n')}\n\nTimes are in ${zoneName(both ? theirs : mine, first)}.`
}
export const whenText = (e: Pick<CalEvent, 'start' | 'end' | 'allDay'>, zone = myZone()) => {
  if (e.allDay) { const last = addDays(e.end, -1), f = (d: string) => dateIn(new Date(`${d}T12:00:00Z`), 'UTC'); return last > e.start ? `${f(e.start)} to ${f(last)}` : f(e.start) }
  const a = new Date(e.start), b = new Date(e.end)
  return `${dateIn(a, zone)}, ${dateIn(a, zone) === dateIn(b, zone) ? range(a, b, zone) : `${range(a, a, zone).slice(0, 5)} to ${dateIn(b, zone)}, ${range(b, b, zone).slice(0, 5)}`}`
}

/** Finds a video call link, wherever the organiser put it. */
export const findVideo = (...texts: string[]) => texts.join(' ').match(/https:\/\/(?:meet\.google\.com|[\w.-]*zoom\.us|teams\.microsoft\.com|teams\.live\.com|[\w.-]*webex\.com|whereby\.com)\/[^\s<>"')\]]+/i)?.[0] ?? ''

// Invitations by email (iCalendar, RFC 5545)
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
const quote = (s: string) => `"${s.replace(/["\r\n]/g, '')}"`
const stamp = (iso: string) => iso.replace(/[-:]|\.\d+/g, '')
/** Lines may be at most 75 bytes, and a character must not be cut in half. */
function fold(line: string): string {
  const out: string[] = []
  let part = '', size = 0
  for (const c of line) {
    const n = new TextEncoder().encode(c).length
    if (size + n > 73) { out.push(part); part = ''; size = 0 }
    part += c; size += n
  }
  return [...out, part].join('\r\n ')
}
export function buildIcs(e: { uid: string; title: string; start: string; end: string; allDay: boolean; location: string; about: string; guests: string[]; sequence: number }, from: { name: string; email: string }, method: 'REQUEST' | 'CANCEL', now = new Date()): string {
  const day = (d: string) => d.replaceAll('-', '')
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Asistoo//Calendar//EN', 'CALSCALE:GREGORIAN', `METHOD:${method}`, 'BEGIN:VEVENT',
    `UID:${e.uid}`, `DTSTAMP:${stamp(now.toISOString())}`, `SEQUENCE:${e.sequence}`,
    e.allDay ? `DTSTART;VALUE=DATE:${day(e.start)}` : `DTSTART:${stamp(e.start)}`, e.allDay ? `DTEND;VALUE=DATE:${day(e.end)}` : `DTEND:${stamp(e.end)}`,
    `SUMMARY:${esc(e.title)}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []), ...(e.about ? [`DESCRIPTION:${esc(e.about)}`] : []),
    `ORGANIZER;CN=${quote(from.name || from.email)}:mailto:${from.email}`,
    ...e.guests.map((g) => `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${g}`),
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR'
  ].map(fold).join('\r\n') + '\r\n'
}

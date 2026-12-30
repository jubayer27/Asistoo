import { z } from 'zod'
import { at, repeatDays, type CalEvent, type EventInput } from '@shared/calendar'
import { addDays, fromDay, toDay, toTime } from '@shared/dates'
import { firstDate, SLOT_KINDS, type Slot, type SlotInput, type SlotKind } from '@shared/schedule'
import type { Db } from '../db/open'
import type { CalendarStore } from './calendar-store'

type Row = Record<string, any>
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Check the time'), id = z.string().min(1).max(100)
const kinds = Object.keys(SLOT_KINDS) as [SlotKind, ...SlotKind[]]
export const slotInput = z.strictObject({
  title: z.string().trim().min(1, 'Give it a name').max(120), kind: z.enum(kinds), days: z.array(z.number().int().min(0).max(6)).min(1, 'Choose a day').max(7), from: clock, to: clock,
  place: z.string().trim().max(200), start: day.nullable(), until: day.nullable()
}).refine((s) => s.from !== s.to, 'The end must be after the start')
/** The dates that were taken out, so that they can be put back. */
export type Off = [string, string[]][]

/** The weekly schedule. Each entry is an event that repeats every week on this computer, so reminders, free time and the calendar know it. */
export class Schedule {
  constructor(private db: Db, private cal: CalendarStore, private now: () => Date = () => new Date()) {}
  private rows(): Row[] { return this.db.prepare("SELECT * FROM events WHERE slot <> '' AND repeat = 'weekly' AND deleted_at IS NULL AND (repeat_until IS NULL OR repeat_until >= ?)").all(toDay(this.now())) as Row[] }
  private slot(r: Row): Slot { const s = new Date(r.start); return { id: r.id, title: r.title, kind: r.slot, day: s.getDay(), from: toTime(s), to: toTime(new Date(r.end)), place: r.location, until: r.repeat_until } }
  /** In the order of a week that starts on Monday. */
  list(): Slot[] { return this.rows().map((r) => this.slot(r)).sort((a, b) => (a.day + 6) % 7 - (b.day + 6) % 7 || a.from.localeCompare(b.from) || a.title.localeCompare(b.title)) }
  /** What happens on one day, without what was cancelled and with what was moved there. */
  on(d: string): CalEvent[] { return this.cal.list(d, d).filter((e) => e.slot && !e.allDay && toDay(new Date(e.start)) === d) }
  private put(s: Omit<SlotInput, 'days'>, weekday: number, eventId: string, from: string) {
    const d = firstDate(weekday, from), over = s.to <= s.from, old = this.db.prepare('SELECT about FROM events WHERE id = ?').get(eventId) as Row | undefined
    if (s.until && s.until < d) throw new Error('The last day is before the first one')
    const e: EventInput = { calendarId: 'local', title: s.title, start: at(d, s.from).toISOString(), end: at(over ? addDays(d, 1) : d, s.to).toISOString(), allDay: false, repeat: 'weekly', repeatUntil: s.until, location: s.place, about: old?.about ?? '', busy: s.kind !== 'work', guests: [], personIds: old ? (this.db.prepare("SELECT to_id AS id FROM links WHERE from_kind = 'event' AND from_id = ? AND to_kind = 'person'").all(eventId) as Row[]).map((x) => x.id) : [], meet: false, notify: false }
    this.cal.putLocal(e, eventId, null)
    // Normal working hours do not stand in the way of meetings.
    this.db.prepare('UPDATE events SET slot = ? WHERE id = ?').run(s.kind, eventId)
  }
  /** Adds an entry for each day. What is there already is not added twice. */
  add(raw: SlotInput): string[] {
    const s = slotInput.parse(raw), have = this.list(), ids: string[] = []
    this.db.transaction(() => {
      this.db.prepare("UPDATE calendars SET shown = 1 WHERE id = 'local'").run()
      for (const d of new Set(s.days)) { if (have.some((x) => x.day === d && x.from === s.from && x.title.toLowerCase() === s.title.toLowerCase())) continue; const n = this.cal.newId(); this.put(s, d, n, s.start && s.start > toDay(this.now()) ? s.start : toDay(this.now())); ids.push(n) }
    })()
    return ids
  }
  save(raw: Slot) {
    const { id: eid, day: weekday, ...x } = raw, s = slotInput.parse({ ...x, days: [weekday], start: null }), old = this.row(eid), same = new Date(old.start).getDay() === weekday
    // On the same weekday the dates that were cancelled stay cancelled.
    this.db.transaction(() => { this.put(s, weekday, eid, same ? toDay(new Date(old.start)) : toDay(this.now())); if (!same) this.db.prepare("UPDATE events SET skips = '[]' WHERE id = ?").run(eid) })()
  }
  /** From the form: one entry, which may now also be on other days. */
  change(eid: string, raw: SlotInput): string[] {
    const s = slotInput.parse(raw), was = this.get(eid).day, main = s.days.includes(was) ? was : s.days[0]!, { days, start: _, ...x } = s
    return this.db.transaction(() => { this.save({ id: eid, day: main, ...x }); const rest = days.filter((d) => d !== main); return rest.length ? this.add({ ...s, days: rest }) : [] })()
  }
  private row(eid: string): Row { const r = this.db.prepare("SELECT * FROM events WHERE id = ? AND slot <> '' AND deleted_at IS NULL").get(id.parse(eid)) as Row | undefined; if (!r) throw new Error('That is no longer in your schedule'); return r }
  get(eid: string): Slot { return this.slot(this.row(eid)) }
  remove(eid: string) { this.row(eid); this.cal.remove(eid) }
  restore(eid: string) { this.cal.restore(id.parse(eid), 'all') }
  /** Days without classes, such as a holiday: the dates are taken out, and the schedule goes on after them. */
  off(from: string, to: string, only?: string[]): Off {
    day.parse(from); day.parse(to)
    if (to < from) throw new Error('The last day is before the first one')
    if (to > addDays(from, 366)) throw new Error('That is longer than a year')
    const out: Off = []
    this.db.transaction(() => {
      for (const r of this.rows()) {
        if (only && !only.includes(r.id)) continue
        const skips = JSON.parse(r.skips) as string[], l = repeatDays(toDay(new Date(r.start)), 'weekly', r.repeat_until, from, to).filter((d) => !skips.includes(d))
        if (!l.length) continue
        this.db.prepare('UPDATE events SET skips = ? WHERE id = ?').run(JSON.stringify([...skips, ...l]), r.id); out.push([r.id, l])
      }
    })()
    return out
  }
  back(off: Off) {
    this.db.transaction(() => { for (const [eid, l] of off) { const r = this.db.prepare('SELECT skips FROM events WHERE id = ?').get(eid) as Row | undefined; if (r) this.db.prepare('UPDATE events SET skips = ? WHERE id = ?').run(JSON.stringify((JSON.parse(r.skips) as string[]).filter((d) => !l.includes(d))), eid) } })()
  }
  /** Dates in the next months on which everything of a day was taken out. */
  daysOff(): string[] {
    const today = toDay(this.now()), n = new Map<string, number>(), gone = new Map<string, number>(), l = this.rows()
    for (const r of l) { const skips = new Set(JSON.parse(r.skips) as string[]); for (const d of repeatDays(toDay(new Date(r.start)), 'weekly', r.repeat_until, today, addDays(today, 180))) { n.set(d, (n.get(d) ?? 0) + 1); if (skips.has(d)) gone.set(d, (gone.get(d) ?? 0) + 1) } }
    return [...gone].filter(([d, x]) => n.get(d) === x).map(([d]) => d).sort()
  }
  /** Everything of one day comes back. */
  open(d: string) { this.back(this.rows().filter((r) => new Date(r.start).getDay() === fromDay(day.parse(d)).getDay()).map((r) => [r.id, [d]])) }
}

import { z } from 'zod'
import { addDays, toDay, toTime } from '@shared/dates'
import type { DayData, DayPatch, DayTimes } from '@shared/learning'
import type { Task } from '@shared/types'
import type { Db } from '../db/open'
import type { CalendarStore } from './calendar-store'
import type { Learning } from './learning'
import type { Store } from './store'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable()
const patchShape = z.strictObject({ focus: z.array(z.string().min(1).max(64)).max(3, 'Choose at most 3').optional(), note: z.string().max(20_000).optional(), planned: z.literal(true).optional(), reviewed: z.literal(true).optional() })
interface Plan { focus: string[]; note: string; planned_at: string | null; reviewed_at: string | null }
const NONE: Plan = { focus: [], note: '', planned_at: null, reviewed_at: null }

/** Morning plan and evening review. */
export class Day {
  constructor(private db: Db, private store: Store, private cal: CalendarStore, private learning: Learning, private now: () => Date = () => new Date()) {}

  private plan(d: string): Plan {
    const r = this.db.prepare('SELECT * FROM day_plans WHERE day = ?').get(d) as (Omit<Plan, 'focus'> & { focus: string }) | undefined
    return r ? { ...r, focus: JSON.parse(r.focus) } : NONE
  }
  focus(d = toDay(this.now())): Task[] { return this.plan(d).focus.flatMap((t) => this.store.getTask(t) ?? []) }
  state() { const p = this.plan(toDay(this.now())); return { planned: !!p.planned_at, reviewed: !!p.reviewed_at } }
  get(): DayData {
    const today = toDay(this.now()), next = addDays(today, 1), p = this.plan(today), focus = this.focus(today), open = this.store.listTasks('open')
    const last = this.db.prepare(`SELECT day, note FROM day_plans WHERE day < ? AND note != '' ORDER BY day DESC LIMIT 1`).get(today) as { day: string; note: string } | undefined
    return {
      day: today, planned: !!p.planned_at, reviewed: !!p.reviewed_at, focus, note: p.note, lastNote: last ? { day: last.day, text: last.note } : null,
      unfinished: open.filter((t) => (t.dueDate && t.dueDate <= today) || (p.focus.includes(t.id) && !t.dueDate)), done: this.store.todayData().doneToday.length,
      tomorrow: this.cal.list(next, next).filter((e) => e.myStatus !== 'declined'), tomorrowTasks: open.filter((t) => t.dueDate === next), tomorrowFocus: this.focus(next).map((t) => t.id), studied: this.learning.studiedOn(today)
    }
  }
  save(d: string, raw: DayPatch) {
    const p = patchShape.parse(raw), old = this.plan(day.parse(d)), at = this.now().toISOString()
    this.db.prepare('INSERT INTO day_plans (day, focus, note, planned_at, reviewed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET focus = excluded.focus, note = excluded.note, planned_at = excluded.planned_at, reviewed_at = excluded.reviewed_at')
      .run(d, JSON.stringify(p.focus ?? old.focus), p.note ?? old.note, p.planned ? at : old.planned_at, p.reviewed ? at : old.reviewed_at)
  }

  private setting(key: string) { return (this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value }
  private put(key: string, value: string) { this.db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value').run(key, value) }
  times(): DayTimes { const v = this.setting('day_times'); return v ? JSON.parse(v) : { morning: '08:30', evening: '18:00' } }
  /** Only what is given changes, so that two quick changes cannot undo each other. */
  setTimes(raw: Partial<DayTimes>) { this.put('day_times', JSON.stringify({ ...this.times(), ...z.strictObject({ morning: time, evening: time }).partial().parse(raw) })) }
  /** Says once a day when it is time to plan or review, up to four hours late if the app was closed. */
  takeNotice(): 'morning' | 'evening' | null {
    const now = this.now(), today = toDay(now), clock = minutes(toTime(now)), t = this.times(), p = this.plan(today)
    for (const which of ['evening', 'morning'] as const) {
      const at = t[which]
      if (!at || clock < minutes(at) || clock >= minutes(at) + 240 || this.setting(`told_${which}`) === today || (which === 'morning' ? p.planned_at || p.reviewed_at : p.reviewed_at)) continue
      this.put(`told_${which}`, today)
      return which
    }
    return null
  }
  /** When the briefing is read aloud by itself. Off until it is asked for. */
  briefingAt(): string | null { return this.setting('briefing_at') || null }
  setBriefingAt(raw: string | null) { this.put('briefing_at', time.parse(raw) ?? '') }
  /** Due from its time on for three hours, so that it waits for somebody who is not there yet. */
  briefingDue(): boolean { const now = this.now(), at = this.briefingAt(), clock = minutes(toTime(now)); return !!at && clock >= minutes(at) && clock < minutes(at) + 180 && this.setting('told_briefing') !== toDay(now) }
  briefingTold() { this.put('told_briefing', toDay(this.now())) }
  exportAll() { return { days: (this.db.prepare(`SELECT day, note FROM day_plans WHERE note != '' ORDER BY day`).all()) } }
}
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))

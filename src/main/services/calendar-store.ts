import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { at, DEFAULT_HOURS, findSlots, findVideo, repeatDays, type Brief, type CalEvent, type Calendar, type EventInput, type FreeDay, type Guest, type Hours, type MeetingDetail, type Rsvp } from '@shared/calendar'
import { addDays, dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import type { Repeat, SearchHit } from '@shared/types'
import type { Db } from '../db/open'
import type { GoogleEvent } from './google'
import { LIVE_CARDS } from './store'

type Row = Record<string, any>
const id = z.string().min(1).max(1500)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const eventInput = z.strictObject({
  id: id.optional(), scope: z.enum(['one', 'all']).optional(), calendarId: id, title: z.string().trim().min(1, 'Give the event a name').max(500),
  start: z.string(), end: z.string(), allDay: z.boolean(), repeat: z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']), repeatUntil: day.nullable(),
  location: z.string().trim().max(1000), about: z.string().max(8000), busy: z.boolean(), guests: z.array(z.email('Check the guest email addresses').transform((e) => e.toLowerCase())).max(100),
  personIds: z.array(id).max(50), meet: z.boolean(), notify: z.boolean()
}).superRefine((e, c) => {
  const ok = e.allDay ? day.safeParse(e.start).success && day.safeParse(e.end).success : [e.start, e.end].every((x) => z.iso.datetime().safeParse(x).success)
  if (!ok) c.addIssue({ code: 'custom', message: 'Check the date and time' })
  else if (e.end <= e.start) c.addIssue({ code: 'custom', message: 'The end must be after the start' })
  if (e.repeat !== 'none' && e.repeatUntil && e.repeatUntil < (e.allDay ? e.start : toDay(new Date(e.start)))) c.addIssue({ code: 'custom', message: 'The repeat ends before the event starts' })
})
const hoursInput = z.strictObject({
  days: z.array(z.tuple([clock, clock]).refine(([a, b]) => a < b, 'The end of the day must be after the start').nullable()).length(7),
  buffer: z.number().int().min(0).max(120), notice: z.number().int().min(0).max(168), remind: z.number().int().min(0).max(120)
})
const LOCAL = 'local'
/** A date of a repeating event kept on this computer is written as "event@day". */
const split = (occ: string): [string, string | null] => { const m = occ.match(/^([0-9a-f-]{36})@(\d{4}-\d{2}-\d{2})$/); return m ? [m[1]!, m[2]!] : [occ, null] }

export class CalendarStore {
  constructor(private db: Db, private now: () => Date = () => new Date()) {
    this.run(`INSERT OR IGNORE INTO calendars (id, name, color, writable, shown, is_default) VALUES ('${LOCAL}', 'On this computer', '#0b6258', 1, 1, 1)`)
  }
  private all(sql: string, ...args: unknown[]) { return this.db.prepare(sql).all(...args) as Row[] }
  private one(sql: string, ...args: unknown[]) { return this.db.prepare(sql).get(...args) as Row | undefined }
  private run(sql: string, ...args: unknown[]) { return this.db.prepare(sql).run(...args) }
  private tx<T>(fn: () => T): T { return this.db.transaction(fn)() }
  private setting(key: string): string | null { return this.one('SELECT value FROM settings WHERE key = ?', key)?.value ?? null }
  private setSetting(key: string, value: string) { this.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', key, value) }

  // Accounts and calendars
  client(): Buffer | null { const v = this.setting('google_client'); return v ? Buffer.from(v, 'base64') : null }
  setClient(sealed: Buffer) { this.setSetting('google_client', sealed.toString('base64')) }
  accounts(): { id: string; email: string; secret: Buffer | null; lastSync: string | null }[] { return this.all('SELECT * FROM calendar_accounts ORDER BY created_at').map((r) => ({ id: r.id, email: r.id, secret: r.secret, lastSync: r.last_sync })) }
  saveAccount(email: string, secret: Buffer) { this.run('INSERT INTO calendar_accounts (id, secret, created_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET secret = excluded.secret', email, secret, this.now().toISOString()) }
  removeAccount(accountId: string) {
    this.tx(() => {
      this.run('DELETE FROM calendar_accounts WHERE id = ?', id.parse(accountId))
      if (!this.one('SELECT 1 FROM calendars WHERE is_default = 1')) this.run('UPDATE calendars SET is_default = 1 WHERE id = ?', LOCAL)
    })
  }
  synced(accountId: string) { this.run('UPDATE calendar_accounts SET last_sync = ? WHERE id = ?', this.now().toISOString(), accountId) }
  calendars(): Calendar[] {
    return this.all('SELECT * FROM calendars ORDER BY account_id IS NOT NULL, account_id, is_primary DESC, name COLLATE NOCASE').map((r) => ({ id: r.id, accountId: r.account_id, name: r.name, color: r.color, writable: !!r.writable, shown: !!r.shown, isDefault: !!r.is_default }))
  }
  remote(calendarId: string): { accountId: string; remoteId: string } | null {
    const r = this.one('SELECT account_id, remote_id FROM calendars WHERE id = ?', id.parse(calendarId))
    if (!r) throw new Error('That calendar is no longer here')
    return r.account_id ? { accountId: r.account_id, remoteId: r.remote_id } : null
  }
  shown(accountId: string): { id: string; remoteId: string }[] { return this.all('SELECT id, remote_id FROM calendars WHERE account_id = ? AND shown = 1', accountId).map((r) => ({ id: r.id, remoteId: r.remote_id })) }
  setCalendar(calendarId: string, raw: { shown?: boolean; isDefault?: boolean }) {
    const p = z.strictObject({ shown: z.boolean().optional(), isDefault: z.literal(true).optional() }).parse(raw)
    this.tx(() => {
      if (p.shown !== undefined) this.run('UPDATE calendars SET shown = ? WHERE id = ?', +p.shown, calendarId)
      if (p.isDefault) { this.run('UPDATE calendars SET is_default = 0'); this.run('UPDATE calendars SET is_default = 1, shown = 1 WHERE id = ? AND writable = 1', calendarId) }
      if (!this.one('SELECT 1 FROM calendars WHERE is_default = 1')) throw new Error('Choose a calendar you can change')
    })
  }
  /** Keeps the list of Google calendars in step. The first connected account's main calendar becomes the one new events go to. */
  putCalendars(accountId: string, list: { id: string; summary: string; color: string; writable: boolean; primary: boolean; selected: boolean }[]) {
    this.tx(() => {
      const firstTime = !this.one('SELECT 1 FROM calendars WHERE account_id = ?', accountId), onlyLocal = !this.one('SELECT 1 FROM calendars WHERE account_id IS NOT NULL')
      for (const c of list) this.run(`INSERT INTO calendars (id, account_id, remote_id, name, color, writable, shown, is_default, is_primary) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
        ON CONFLICT DO UPDATE SET name = excluded.name, color = excluded.color, writable = excluded.writable`, `${accountId}/${c.id}`, accountId, c.id, c.summary, c.color, +c.writable, +(firstTime ? c.primary || c.selected : false), +c.primary)
      this.run('DELETE FROM calendars WHERE account_id = ? AND remote_id NOT IN (SELECT value FROM json_each(?))', accountId, JSON.stringify(list.map((c) => c.id)))
      const main = list.find((c) => c.primary && c.writable)
      if (onlyLocal && main) { this.run('UPDATE calendars SET is_default = 0'); this.run('UPDATE calendars SET is_default = 1 WHERE id = ?', `${accountId}/${main.id}`) }
      if (!this.one('SELECT 1 FROM calendars WHERE is_default = 1')) this.run('UPDATE calendars SET is_default = 1 WHERE id = ?', LOCAL)
    })
  }

  // Google events
  putGoogle(calendarId: string, items: GoogleEvent[], stamp: number, window?: { from: string; to: string }): string[] {
    return this.tx(() => {
      const ids: string[] = []
      for (const g of items) {
        const eid = `g:${calendarId}:${g.id}`
        if (g.status === 'cancelled') { this.run('UPDATE events SET deleted_at = ? WHERE id = ?', this.now().toISOString(), eid); continue }
        if (g.eventType === 'workingLocation' || !(g.start?.date ?? g.start?.dateTime)) continue
        ids.push(eid)
        // A change made here while this list was being fetched is newer than the list.
        if ((this.one('SELECT synced_at FROM events WHERE id = ?', eid)?.synced_at ?? 0) > stamp) continue
        const allDay = !!g.start!.date, moment = (x: { date?: string | null; dateTime?: string | null }) => allDay ? x.date! : new Date(x.dateTime!).toISOString()
        const self = g.attendees?.find((a) => a.self), video = g.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ?? g.hangoutLink ?? ''
        const row: Row = {
          id: eid, calendar_id: calendarId, remote_id: g.id, series_id: g.recurringEventId ? `g:${calendarId}:${g.recurringEventId}` : null, ical_uid: g.iCalUID ?? '',
          title: g.summary || 'No title', start: moment(g.start!), end: moment(g.end ?? g.start!), all_day: +allDay, location: g.location ?? '', about: plain(g.description ?? ''),
          video_url: /^https:\/\//.test(video) ? video : findVideo(g.location ?? '', g.description ?? ''), busy: +(g.transparency !== 'transparent'), my_status: self?.responseStatus ?? null,
          guests: JSON.stringify((g.attendees ?? []).filter((a) => !a.resource)), editable: +(g.organizer?.self !== false || !!g.guestsCanModify), etag: g.etag ?? '', synced_at: Math.max(stamp, 1)
        }
        const keys = Object.keys(row)
        this.db.prepare(`INSERT INTO events (${keys.join()}) VALUES (${keys.map((k) => `@${k}`).join()}) ON CONFLICT DO UPDATE SET ${keys.slice(1).map((k) => `${k} = excluded.${k}`).join()}, deleted_at = NULL`).run(row)
      }
      if (window) this.run(`UPDATE events SET deleted_at = ? WHERE calendar_id = ? AND deleted_at IS NULL AND synced_at <= ? AND end > ? AND start < ? AND id NOT IN (SELECT value FROM json_each(?))`,
        this.now().toISOString(), calendarId, stamp, window.from, window.to, JSON.stringify(ids))
      return ids
    })
  }
  google(occ: string): { calendarId: string; remoteId: string; seriesId: string | null; etag: string; guests: Row[]; row: Row } | null {
    const r = this.one('SELECT * FROM events WHERE id = ? AND remote_id IS NOT NULL', id.parse(occ))
    return r ? { calendarId: r.calendar_id, remoteId: r.remote_id, seriesId: r.series_id ? r.series_id.slice(`g:${r.calendar_id}:`.length) : null, etag: r.etag, guests: JSON.parse(r.guests), row: r } : null
  }
  /** Google gives every date of a repeating event a new id when its time changes. This moves the notes over and returns the new id of one date. */
  follow(calendarId: string, seriesId: string, move: number, occ: string): string | null {
    const series = `g:${calendarId}:${seriesId}`
    const now = (old: string): string | null => {
      const r = this.one('SELECT * FROM events WHERE id = ?', old)
      if (!r || !r.deleted_at) return r?.id ?? null
      const start = new Date(Date.parse(r.start) + move).toISOString()
      return this.one('SELECT id FROM events WHERE series_id = ? AND deleted_at IS NULL AND start = ?', series, r.all_day ? start.slice(0, 10) : start)?.id ?? null
    }
    for (const n of this.all('SELECT n.event_id AS id FROM event_notes n JOIN events e ON e.id = n.event_id WHERE e.series_id = ? AND e.deleted_at IS NOT NULL', series)) {
      const to = now(n.id)
      if (to) this.run('UPDATE OR IGNORE event_notes SET event_id = ? WHERE event_id = ?', to, n.id)
    }
    return now(occ)
  }
  setPeople(occ: string, personIds: string[]) {
    const r = this.row(occ), key = r.series_id ?? r.id
    this.tx(() => {
      this.run(`DELETE FROM links WHERE from_kind = 'event' AND from_id = ?`, key)
      for (const p of new Set(personIds)) this.run(`INSERT INTO links SELECT 'event', ?, 'person', id FROM people WHERE id = ?`, key, p)
    })
  }

  // Events on this computer
  row(occ: string): Row {
    const r = this.one('SELECT * FROM events WHERE id = ? AND deleted_at IS NULL', split(id.parse(occ))[0])
    if (!r) throw new Error('That event is no longer here')
    return r
  }
  newId() { return randomUUID() }
  putLocal(e: EventInput, eventId: string, invitedBy: string | null): string {
    const stamp = this.now().toISOString(), old = this.one('SELECT * FROM events WHERE id = ?', eventId)
    const status = new Map((JSON.parse(old?.guests ?? '[]') as Row[]).map((g) => [g.email, g]))
    const guests = JSON.stringify(e.guests.map((email) => status.get(email) ?? { email, responseStatus: 'needsAction' }))
    if (old) this.run('UPDATE events SET title = ?, start = ?, end = ?, all_day = ?, repeat = ?, repeat_until = ?, location = ?, about = ?, video_url = ?, busy = ?, guests = ?, sequence = sequence + 1, invited_by = coalesce(?, invited_by) WHERE id = ?',
      e.title, e.start, e.end, +e.allDay, e.repeat, e.repeat === 'none' ? null : e.repeatUntil, e.location, e.about, findVideo(e.location, e.about), +e.busy, guests, invitedBy, eventId)
    else this.run('INSERT INTO events (id, calendar_id, title, start, end, all_day, repeat, repeat_until, location, about, video_url, busy, guests, invited_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      eventId, LOCAL, e.title, e.start, e.end, +e.allDay, e.repeat, e.repeat === 'none' ? null : e.repeatUntil, e.location, e.about, findVideo(e.location, e.about), +e.busy, guests, invitedBy, stamp)
    this.setPeople(eventId, e.personIds)
    const first = repeatDays(e.allDay ? e.start : toDay(new Date(e.start)), e.repeat, null, '0000-01-01', addDays(toDay(new Date(e.start)), 40))[0]
    if (old && old.repeat === 'none' && e.repeat !== 'none') this.run('UPDATE OR REPLACE event_notes SET event_id = ? WHERE event_id = ?', `${eventId}@${first}`, eventId)
    return e.repeat === 'none' ? eventId : `${eventId}@${first}`
  }
  /** Changes a whole repeating event from one of its dates, moving every date by the same amount. */
  putSeries(e: EventInput, occ: string): string {
    if (e.repeat === 'none') return this.tx(() => {
      // It stops repeating, so only the date being edited stays, with its notes.
      const only = split(occ)[0]
      this.run('UPDATE OR REPLACE event_notes SET event_id = ? WHERE event_id = ?', only, occ)
      return this.putLocal(e, only, null)
    })
    const r = this.row(occ), [eventId, on] = split(occ)
    const firstDay = r.all_day ? r.start : toDay(new Date(r.start)), newDay = e.allDay ? e.start : toDay(new Date(e.start)), shift = (d: string) => addDays(d, days(on ?? firstDay, newDay))
    const start = e.allDay ? shift(firstDay) : at(shift(firstDay), toTime(new Date(e.start))).toISOString()
    const end = e.allDay ? addDays(start, days(e.start, e.end)) : new Date(new Date(start).getTime() + Date.parse(e.end) - Date.parse(e.start)).toISOString()
    return this.tx(() => {
      this.putLocal({ ...e, start, end }, eventId, null)
      if (newDay !== (on ?? firstDay)) {
        // Notes and removed dates belong to the date they were made on, so they move along.
        this.run('UPDATE events SET skips = ? WHERE id = ?', JSON.stringify((JSON.parse(r.skips) as string[]).map(shift)), eventId)
        const notes = this.all('SELECT * FROM event_notes WHERE event_id LIKE ?', `${eventId}@%`)
        this.run('DELETE FROM event_notes WHERE event_id LIKE ?', `${eventId}@%`)
        for (const n of notes) this.run('INSERT OR REPLACE INTO event_notes VALUES (?, ?, ?)', `${eventId}@${shift(split(n.event_id)[1]!)}`, n.body, n.updated_at)
      }
      return `${eventId}@${newDay}`
    })
  }
  /** Takes one date out of a repeating event and gives it a life of its own. */
  detach(e: EventInput, occ: string): string {
    return this.tx(() => {
      const fresh = this.putLocal({ ...e, repeat: 'none', repeatUntil: null }, randomUUID(), null)
      this.run('UPDATE events SET slot = ? WHERE id = ?', this.row(occ).slot, fresh)
      this.skip(occ)
      this.run('UPDATE OR REPLACE event_notes SET event_id = ? WHERE event_id = ?', fresh, occ)
      return fresh
    })
  }
  skip(occ: string) { const [eventId, on] = split(occ), r = this.row(occ); if (on) this.run('UPDATE events SET skips = ? WHERE id = ?', JSON.stringify([...new Set([...JSON.parse(r.skips), on])]), eventId) }
  unskip(occ: string) { const [eventId, on] = split(occ), r = this.row(occ); this.run('UPDATE events SET skips = ? WHERE id = ?', JSON.stringify((JSON.parse(r.skips) as string[]).filter((d) => d !== on)), eventId) }
  remove(occ: string) { this.run('UPDATE events SET deleted_at = ? WHERE id = ?', this.now().toISOString(), split(id.parse(occ))[0]) }
  restore(occ: string, scope: 'one' | 'all') { if (scope === 'one' && split(occ)[1]) this.unskip(occ); else this.run('UPDATE events SET deleted_at = NULL WHERE id = ? AND remote_id IS NULL', split(id.parse(occ))[0]) }

  // Reading
  private toEvents(rows: Row[], from: string, to: string): CalEvent[] {
    const byEmail = new Map(this.all(`SELECT id, name, lower(email) AS email FROM people WHERE email <> '' AND deleted_at IS NULL`).map((p) => [p.email, { id: p.id as string, name: p.name as string }]))
    const linked = new Map<string, { id: string; name: string }[]>()
    for (const l of this.all(`SELECT l.from_id, p.id, p.name FROM links l JOIN people p ON p.id = l.to_id AND p.deleted_at IS NULL WHERE l.from_kind = 'event' AND l.to_kind = 'person'`))
      linked.set(l.from_id, [...(linked.get(l.from_id) ?? []), { id: l.id, name: l.name }])
    return rows.flatMap((r) => {
      const raw = JSON.parse(r.guests) as Row[], people = new Map((linked.get(r.series_id ?? r.id) ?? []).map((p) => [p.id, p]))
      for (const g of raw) { const p = byEmail.get(String(g.email).toLowerCase()); if (p) people.set(p.id, p) }
      const event: CalEvent = {
        id: r.id, calendarId: r.calendar_id, title: r.title, start: r.start, end: r.end, allDay: !!r.all_day, repeat: r.repeat as Repeat, repeatUntil: r.repeat_until, repeats: r.repeat !== 'none' || !!r.series_id,
        location: r.location, about: r.about, videoUrl: r.video_url, busy: !!r.busy, myStatus: r.my_status as Rsvp | null, color: r.color, editable: !!r.editable && !!r.writable, google: !!r.remote_id, slot: r.slot,
        guests: raw.filter((g) => !g.self).map((g): Guest => ({ email: g.email, name: byEmail.get(String(g.email).toLowerCase())?.name ?? g.displayName ?? g.email, status: g.responseStatus ?? 'needsAction' })), people: [...people.values()]
      }
      if (r.repeat === 'none') return [event]
      const first = r.all_day ? r.start : toDay(new Date(r.start)), length = r.all_day ? days(r.start, r.end) : Date.parse(r.end) - Date.parse(r.start), skips = new Set(JSON.parse(r.skips) as string[])
      return repeatDays(first, r.repeat, r.repeat_until, addDays(from, r.all_day ? -length : -Math.ceil(length / 86_400_000)), to).filter((d) => !skips.has(d)).map((d) => {
        // The clock time stays the same even when summer time starts or ends in between.
        const start = r.all_day ? d : at(d, toTime(new Date(r.start))).toISOString()
        return { ...event, id: `${r.id}@${d}`, start, end: r.all_day ? addDays(d, length) : new Date(Date.parse(start) + length).toISOString() }
      })
    })
  }
  private select(where: string, args: Row = {}): Row[] {
    return this.db.prepare(`SELECT e.*, c.color, c.writable FROM events e JOIN calendars c ON c.id = e.calendar_id WHERE e.deleted_at IS NULL AND ${where}`).all(args) as Row[]
  }
  /** Events that touch the days from `from` up to and including `to`, in order. */
  list(from: string, to: string): CalEvent[] {
    day.parse(from); day.parse(to)
    const a = at(from, '00:00').toISOString(), b = at(addDays(to, 1), '00:00').toISOString(), seen = new Set<string>()
    const rows = this.select(`c.shown = 1 AND (e.repeat <> 'none' OR (e.all_day = 1 AND e.start <= @to AND e.end > @from) OR (e.all_day = 0 AND e.start < @b AND (e.end > @a OR e.start >= @a)))`, { from, to, a, b })
      // The same meeting can be in two connected accounts.
      .filter((r) => { const k = r.ical_uid && `${r.ical_uid} ${r.start}`; return !k || (!seen.has(k) && !!seen.add(k)) })
    return this.toEvents(rows, from, to).filter((e) => e.allDay ? e.start <= to && e.end > from : e.start < b && (e.end > a || e.start >= a))
      .sort((x, y) => Number(y.allDay) - Number(x.allDay) || x.start.localeCompare(y.start) || x.title.localeCompare(y.title))
  }
  get(occ: string): CalEvent | null {
    const [eventId, on] = split(id.parse(occ)), rows = this.select('e.id = @id', { id: eventId })
    if (!rows[0]) return null
    return this.toEvents(rows, on ?? toDay(this.now()), on ?? addDays(toDay(this.now()), 400)).find((e) => !on || e.id === occ) ?? null
  }
  detail(occ: string): MeetingDetail | null {
    const event = this.get(occ)
    if (!event) return null
    const people = event.people.map((p): Brief => {
      const r = this.one('SELECT * FROM people WHERE id = ?', p.id)!
      const cards = this.all(`SELECT c.id, c.pipeline_id, l.name AS pipeline_name, s.name AS stage_name, s.kind FROM (${LIVE_CARDS}) c JOIN pipelines l ON l.id = c.pipeline_id JOIN stages s ON s.id = c.stage_id WHERE c.person_id = ? ORDER BY s.kind <> 'open'`, p.id)
      const log = this.one(`SELECT g.at, g.text FROM card_log g JOIN (${LIVE_CARDS}) c ON c.id = g.card_id WHERE c.person_id = ? AND g.kind <> 'stage' ORDER BY g.at DESC LIMIT 1`, p.id)
      return {
        id: p.id, name: r.name, organisation: r.organisation, about: r.about, email: r.email, phone: r.phone, lastLog: log ? { at: log.at, text: log.text } : null,
        cards: cards.map((c) => ({ id: c.id, pipelineId: c.pipeline_id, pipelineName: c.pipeline_name, stageName: c.stage_name, kind: c.kind, missing: this.all('SELECT name FROM card_checks WHERE card_id = ? AND done = 0 ORDER BY position', c.id).map((k) => k.name) }))
      }
    })
    const before = new Map(event.people.flatMap((p) => this.forPerson(p.id)).filter((e) => e.id !== occ && e.start < event.start).map((e) => [e.id, e]))
    return {
      event, people, notes: this.notes(occ),
      earlier: [...before.values()].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 5).map((e) => ({ id: e.id, title: e.title, start: e.start, notes: this.notes(e.id) }))
    }
  }
  private notes(occ: string): string { return this.one('SELECT body FROM event_notes WHERE event_id = ?', occ)?.body ?? '' }
  saveNotes(occ: string, body: string) {
    this.row(occ)
    this.run('INSERT INTO event_notes VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at', occ, z.string().max(200_000).parse(body), this.now().toISOString())
  }
  /** Meetings with one person, from a year ago to half a year ahead, soonest first. */
  forPerson(personId: string): CalEvent[] {
    const today = toDay(this.now()), email = this.one('SELECT lower(email) AS e FROM people WHERE id = ?', id.parse(personId))?.e ?? ''
    const rows = this.select(`(coalesce(e.series_id, e.id) IN (SELECT from_id FROM links WHERE from_kind = 'event' AND to_kind = 'person' AND to_id = @p) OR (@email <> '' AND instr(lower(e.guests), '"' || @email || '"') > 0)) AND c.shown = 1`, { p: personId, email })
    const from = addDays(today, -365), to = addDays(today, 180)
    return this.toEvents(rows, from, to).filter((e) => e.start >= from && e.start <= to).sort((a, b) => a.start.localeCompare(b.start))
  }
  search(raw: string): SearchHit[] {
    const words = z.string().max(200).parse(raw).trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const now = this.now(), today = toDay(now), near = new Map<string, Row>()
    const args = Object.fromEntries(words.map((w, i) => [`w${i}`, `%${w.replace(/[\\%_]/g, '\\$&')}%`]))
    for (const r of this.select(`c.shown = 1 AND ${words.map((_, i) => `lower(e.title || ' ' || e.location || ' ' || e.guests || ' ' || coalesce((SELECT group_concat(body, ' ') FROM event_notes n WHERE n.event_id = e.id OR n.event_id LIKE e.id || '@%'), '')) LIKE @w${i} ESCAPE '\\'`).join(' AND ')}`, args)) {
      const key = r.series_id ?? r.id, far = (x: Row) => Math.abs(Date.parse(x.start) - now.getTime()), was = near.get(key)
      if (!was || far(r) < far(was)) near.set(key, r) // one line for a repeating event, at its nearest date
    }
    return [...near.values()].slice(0, 5).flatMap((r) => {
      const e = this.get(r.id)
      return e ? [{ kind: 'event' as const, id: e.id, title: e.title, snippet: [dayLabel(e.allDay ? e.start : toDay(new Date(e.start)), today), e.allDay ? '' : timeLabel(toTime(new Date(e.start)))].filter(Boolean).join(' '), done: false }] : []
    })
  }

  // Free time
  hours(): Hours { const v = this.setting('hours'); return v ? { ...DEFAULT_HOURS, ...(JSON.parse(v) as Hours) } : DEFAULT_HOURS }
  setHours(raw: Hours) { this.setSetting('hours', JSON.stringify(hoursInput.parse(raw))) }
  private taken(from: string, to: string) { return this.list(from, to).filter((e) => e.busy && e.myStatus !== 'declined') }
  free(raw: { minutes: number; from: string; days: number }): FreeDay[] {
    const o = z.strictObject({ minutes: z.number().int().min(5).max(480), from: day, days: z.number().int().min(1).max(60) }).parse(raw)
    const busy = this.taken(addDays(o.from, -1), addDays(o.from, o.days)).map((e) => e.allDay ? { start: at(e.start, '00:00').getTime(), end: at(e.end, '00:00').getTime() } : { start: Date.parse(e.start), end: Date.parse(e.end) })
    return findSlots(busy, this.hours(), { ...o, now: this.now().getTime() })
  }
  conflicts(start: string, end: string, except: string | null): string[] {
    const a = new Date(z.iso.datetime().parse(start)), b = new Date(z.iso.datetime().parse(end)), own = except && split(except)[0]
    return b <= a ? [] : this.taken(toDay(a), toDay(b)).filter((e) => !e.allDay && split(e.id)[0] !== own && Date.parse(e.start) < b.getTime() && Date.parse(e.end) > a.getTime()).map((e) => e.title)
  }
  /** Meetings that start within the reminder time and have not been announced. */
  private told = new Set<string>()
  takeReminders(): CalEvent[] {
    const now = this.now().getTime(), ahead = this.hours().remind * 60_000
    if (!ahead) return []
    const due = this.list(toDay(this.now()), toDay(new Date(now + ahead))).filter((e) => { const s = Date.parse(e.start); return !e.allDay && e.myStatus !== 'declined' && s > now && s - ahead <= now && !this.told.has(e.id + e.start) })
    for (const e of due) this.told.add(e.id + e.start)
    return due
  }

  // Housekeeping
  purge(days = 30) {
    this.run('DELETE FROM events WHERE deleted_at < ?', new Date(this.now().getTime() - days * 86_400_000).toISOString())
  }
  exportAll() { return { events: this.select('1').map(({ etag: _, synced_at: __, color: ___, writable: ____, ...r }) => r), meetingNotes: this.all('SELECT * FROM event_notes') } }
  addSample() {
    if (this.one('SELECT 1 FROM events WHERE is_sample = 1')) return
    const today = toDay(this.now()), who = (n: string) => this.all('SELECT id FROM people WHERE name = ? AND is_sample = 1', n).map((r) => r.id as string)
    const add = (title: string, d: number, from: string, to: string, x: Partial<EventInput> = {}) => {
      const e = this.newId()
      this.putLocal({ calendarId: LOCAL, title, start: at(addDays(today, d), from).toISOString(), end: at(addDays(today, d), to).toISOString(), allDay: false, repeat: 'none', repeatUntil: null, location: '', about: '', busy: true, guests: [], personIds: [], meet: false, notify: false, ...x }, e, null)
      this.run('UPDATE events SET is_sample = 1 WHERE id = ?', e)
    }
    add('Plan the week', 0, '09:00', '09:30', { repeat: 'weekly' })
    add('Call with Nadia about her application', 1, '15:00', '15:30', { personIds: who('Nadia Sample'), about: 'Go through the missing documents and the deadline.' })
    add('Film the weekly video', 2, '10:00', '12:00')
  }
  removeSample() { this.run('DELETE FROM events WHERE is_sample = 1') }
}
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
/** Google lets people write descriptions with simple HTML. Only the text is kept. */
const plain = (s: string) => (/<\w+[^>]*>/.test(s) ? s.replace(/<(br|\/p|\/li)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : s).trim()

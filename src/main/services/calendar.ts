import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { buildIcs, myZone, whenText, type CalendarAccount, type CalendarSetup, type EventInput, type Rsvp } from '@shared/calendar'
import { addDays, toDay } from '@shared/dates'
import type { Repeat } from '@shared/types'
import { eventInput, type CalendarStore } from './calendar-store'
import { GOOGLE, GoogleCalendar, readClient, signIn, SignInNeeded, type GoogleClient, type GoogleUrls } from './google'
import type { Mail } from './mail'
import type { SecretBox } from './vault'

const RULE: Record<Exclude<Repeat, 'none'>, string> = { daily: 'FREQ=DAILY', weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY' }
const rule = (e: EventInput) => {
  if (e.repeat === 'none') return []
  // Google counts the end of a timed repeat in UTC, so the last day is closed at its local midnight.
  const until = e.repeatUntil && (e.allDay ? e.repeatUntil.replaceAll('-', '') : new Date(new Date(`${addDays(e.repeatUntil, 1)}T00:00`).getTime() - 1000).toISOString().replace(/[-:]|\.\d+/g, ''))
  return [`RRULE:${RULE[e.repeat]}${until ? `;UNTIL=${until}` : ''}`]
}
const when = (allDay: boolean, v: string) => allDay ? { date: v, dateTime: null, timeZone: null } : { dateTime: v, timeZone: myZone(), date: null }

/** Keeps Google calendars in step and carries out what the user asks. Guests only hear about a change when the user chose to tell them. */
export class CalendarService {
  private status = new Map<string, { state: CalendarAccount['state']; error: string }>()
  private sessions = new Map<string, GoogleCalendar>()
  private busy = new Map<string, Promise<void>>()
  private signing: AbortController | null = null
  private stopped = false
  constructor(private store: CalendarStore, private box: SecretBox, private mail: Mail, private on: { changed(): void; open(url: string): Promise<void> }, private urls: GoogleUrls = GOOGLE) {}
  stop() { this.stopped = true; this.signing?.abort() }

  private client(): GoogleClient | null { try { const c = this.store.client(); return c && (JSON.parse(this.box.open(c)) as GoogleClient) } catch { return null } }
  setup(): CalendarSetup {
    return {
      calendars: this.store.calendars(), hasClient: !!this.client(), connecting: !!this.signing,
      accounts: this.store.accounts().map((a) => ({ id: a.id, email: a.email, lastSync: a.lastSync, ...(this.status.get(a.id) ?? { state: 'ok' as const, error: '' }) }))
    }
  }
  useClient(text: string) { this.store.setClient(this.box.seal(JSON.stringify(readClient(text)))); this.sessions.clear() }
  async connect() {
    const client = this.client()
    if (!client) throw new Error('Add the client file from Google Cloud first')
    this.signing?.abort()
    const mine = (this.signing = new AbortController())
    this.on.changed()
    try {
      const t = await signIn(client, this.urls, this.on.open, AbortSignal.any([mine.signal, AbortSignal.timeout(300_000)]))
      const google = new GoogleCalendar(client, t.refresh, this.urls), list = await google.calendars(), email = list.find((c) => c.primary)?.id
      if (this.stopped) return
      if (!email) throw new Error('This Google account has no calendar')
      this.store.saveAccount(email, this.box.seal(t.refresh))
      this.sessions.set(email, google)
      this.status.delete(email)
      this.putCalendars(email, list)
      void this.sync(email)
    } finally { if (this.signing === mine) this.signing = null; if (!this.stopped) this.on.changed() }
  }
  cancelConnect() { this.signing?.abort() }
  async disconnect(accountId: string) {
    let google: GoogleCalendar | undefined
    try { google = this.session(accountId) } catch { /* nothing to cancel at Google */ }
    this.store.removeAccount(accountId)
    this.sessions.delete(accountId); this.status.delete(accountId)
    await google?.revoke().catch(() => {})
  }
  private session(accountId: string): GoogleCalendar {
    const open = this.sessions.get(accountId)
    if (open) return open
    const client = this.client(), secret = this.store.accounts().find((a) => a.id === accountId)?.secret
    let refresh = ''
    // A backup restored on another computer cannot open the saved sign-in.
    try { if (secret) refresh = this.box.open(secret) } catch { /* asked for again below */ }
    if (!client || !refresh) throw new SignInNeeded('Connect this Google account again.')
    const google = new GoogleCalendar(client, refresh, this.urls)
    this.sessions.set(accountId, google)
    return google
  }
  private async use<T>(accountId: string, work: (g: GoogleCalendar) => Promise<T>): Promise<T> {
    try { return await work(this.session(accountId)) } catch (e) {
      if (e instanceof SignInNeeded) { this.sessions.delete(accountId); this.status.set(accountId, { state: 'signin', error: e.message }) }
      throw e
    }
  }
  private putCalendars(accountId: string, list: Awaited<ReturnType<GoogleCalendar['calendars']>>) {
    this.store.putCalendars(accountId, list.map((c) => ({ id: c.id, summary: c.summaryOverride ?? c.summary, color: /^#[0-9a-f]{6}$/i.test(c.backgroundColor ?? '') ? c.backgroundColor! : '#4a7fb5', writable: ['owner', 'writer'].includes(c.accessRole), primary: !!c.primary, selected: !!c.selected })))
  }

  syncAll() { for (const a of this.setup().accounts) if (a.state !== 'signin') void this.sync(a.id) }
  sync(accountId: string): Promise<void> {
    const running = this.busy.get(accountId)
    if (running) return running
    const job = this.doSync(accountId).finally(() => { this.busy.delete(accountId); if (!this.stopped) this.on.changed() })
    this.busy.set(accountId, job)
    return job
  }
  private async doSync(accountId: string) {
    this.status.set(accountId, { state: 'syncing', error: '' })
    try {
      await this.use(accountId, async (g) => {
        const list = await g.calendars()
        if (this.stopped) return
        this.putCalendars(accountId, list)
        const today = toDay(new Date()), from = new Date(`${addDays(today, -60)}T00:00`).toISOString(), to = new Date(`${addDays(today, 365)}T00:00`).toISOString()
        for (const c of this.store.shown(accountId)) {
          const asked = Date.now(), items = await g.events(c.remoteId, from, to)
          if (this.stopped) return
          this.store.putGoogle(c.id, items, asked, { from, to })
        }
        this.store.synced(accountId)
      })
      this.status.set(accountId, { state: 'ok', error: '' })
    } catch (e) { if (!this.stopped && this.status.get(accountId)?.state !== 'signin') this.status.set(accountId, { state: 'error', error: (e as Error).message }) }
  }
  setCalendar(calendarId: string, patch: { shown?: boolean; isDefault?: boolean }) {
    this.store.setCalendar(calendarId, patch)
    const remote = this.store.remote(calendarId)
    if (patch.shown && remote) void (this.busy.get(remote.accountId) ?? Promise.resolve()).then(() => this.sync(remote.accountId))
  }

  /** Saves a new or changed event and returns its id. */
  async save(raw: EventInput): Promise<string> {
    const e = eventInput.parse(raw) as EventInput
    e.guests = [...new Set(e.guests)]
    const calendarId = e.id ? this.store.row(e.id).calendar_id as string : e.calendarId, remote = this.store.remote(calendarId)
    return remote ? this.saveGoogle(e, calendarId, remote) : this.saveLocal(e)
  }
  private async saveGoogle(e: EventInput, calendarId: string, remote: { accountId: string; remoteId: string }): Promise<string> {
    const old = e.id ? this.store.google(e.id) : null, all = !!old?.seriesId && e.scope === 'all'
    const known = new Map((old?.guests ?? []).map((g) => [String(g.email).toLowerCase(), g])), own = (old?.guests ?? []).filter((g) => g.self && !e.guests.includes(g.email))
    const body: Record<string, unknown> = { summary: e.title, location: e.location, transparency: e.busy ? 'opaque' : 'transparent', attendees: [...own, ...e.guests.map((email) => known.get(email) ?? { email })] }
    // Formatting written in Google is only replaced when the text was really changed.
    if (!old || e.about !== old.row.about) body.description = e.about
    if (e.meet && !old?.row.video_url) body.conferenceData = { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } }
    return this.use(remote.accountId, async (g) => {
      let result
      if (!old) result = await g.create(remote.remoteId, { ...body, start: when(e.allDay, e.start), end: when(e.allDay, e.end), ...(e.repeat !== 'none' && { recurrence: rule(e) }) }, e.notify)
      else if (all) {
        const main = await g.event(remote.remoteId, old.seriesId!), move = Date.parse(e.start) - Date.parse(old.row.start), length = Date.parse(e.end) - Date.parse(e.start)
        if (move || length !== Date.parse(old.row.end) - Date.parse(old.row.start) || e.allDay !== !!old.row.all_day) {
          if (e.allDay !== !!main.start?.date) throw new Error('To change a repeating event to or from all day, delete it and make a new one')
          const s = new Date(Date.parse((main.start?.date ?? main.start?.dateTime)!) + move), show = (d: Date) => e.allDay ? d.toISOString().slice(0, 10) : d.toISOString()
          const zone = main.start?.timeZone ?? myZone(), put = (d: Date) => ({ ...when(e.allDay, show(d)), ...(!e.allDay && { timeZone: zone }) })
          Object.assign(body, { start: put(s), end: put(new Date(s.getTime() + length)) })
        }
        await g.change(remote.remoteId, old.seriesId!, body, e.notify)
      } else result = await g.change(remote.remoteId, old.remoteId, { ...body, start: when(e.allDay, e.start), end: when(e.allDay, e.end) }, e.notify, old.etag || undefined)
      if (result && e.repeat === 'none' || result && old) {
        const [saved] = this.store.putGoogle(calendarId, [result!], Date.now())
        if (saved) this.store.setPeople(saved, e.personIds)
        return saved ?? ''
      }
      // Google works out the dates of a repeating event, so they are read back.
      await this.busy.get(remote.accountId)
      await this.sync(remote.accountId)
      if (old) {
        const id = this.store.follow(calendarId, old.seriesId!, Date.parse(e.start) - Date.parse(old.row.start), e.id!)
        if (id) this.store.setPeople(id, e.personIds)
        return id ?? ''
      }
      const day = e.allDay ? e.start : toDay(new Date(e.start)), first = this.store.list(day, addDays(day, 40)).find((x) => x.id.startsWith(`g:${calendarId}:${result!.id}_`))
      if (first) this.store.setPeople(first.id, e.personIds)
      return first?.id ?? ''
    }).catch((x) => { if (/changed somewhere else/.test((x as Error).message)) void this.sync(remote.accountId); throw x })
  }
  private async saveLocal(e: EventInput): Promise<string> {
    if (e.repeat !== 'none' && e.notify && e.guests.length) throw new Error('To invite guests to a repeating event, use a Google calendar. You can also save it without inviting them.')
    if (e.id && this.store.get(e.id)?.repeats) return e.scope === 'all' ? this.store.putSeries(e, e.id) : this.store.detach(e, e.id)
    const eventId = e.id ?? this.store.newId(), old = e.id ? this.store.row(e.id) : null
    let from: string | null = old?.invited_by ?? null
    if (e.notify && e.guests.length) {
      from = this.mail.sender(from)
      // The invitation goes first. If it cannot be sent, nothing is saved and the form stays open.
      const sequence = old ? old.sequence + 1 : 0
      await this.invite(from, e, eventId, sequence, 'REQUEST', e.guests)
      const gone = old ? (JSON.parse(old.guests) as { email: string }[]).map((g) => g.email).filter((g) => !e.guests.includes(g)) : []
      if (gone.length) await this.invite(from, e, eventId, sequence, 'CANCEL', gone)
    }
    return this.store.putLocal(e, eventId, from)
  }
  private invite(accountId: string, e: Pick<EventInput, 'title' | 'start' | 'end' | 'allDay' | 'location' | 'about'>, uid: string, sequence: number, method: 'REQUEST' | 'CANCEL', guests: string[]) {
    const text = [method === 'CANCEL' ? 'This meeting has been cancelled.' : 'You are invited to a meeting.', `${e.title}\n${whenText(e)}${e.allDay ? '' : ` (${myZone().replaceAll('_', ' ')})`}`, e.location && `Where: ${e.location}`, e.about].filter(Boolean).join('\n\n')
    return this.mail.sendInvite(accountId, { to: guests, subject: `${method === 'CANCEL' ? 'Cancelled' : sequence ? 'Updated invitation' : 'Invitation'}: ${e.title}`, text, method, ics: (from) => buildIcs({ ...e, uid: `${uid}@asistoo`, guests, sequence }, from, method) })
  }
  async remove(occ: string, scope: 'one' | 'all', notify: boolean) {
    z.enum(['one', 'all']).parse(scope)
    const google = this.store.google(occ)
    if (google) {
      const remote = this.store.remote(google.calendarId)!
      await this.use(remote.accountId, (g) => g.remove(remote.remoteId, scope === 'all' && google.seriesId ? google.seriesId : google.remoteId, notify))
      this.store.remove(occ)
      if (scope === 'all' && google.seriesId) { await this.busy.get(remote.accountId); await this.sync(remote.accountId) }
      return
    }
    const r = this.store.row(occ), guests = (JSON.parse(r.guests) as { email: string }[]).map((g) => g.email)
    if (notify && guests.length && r.invited_by && r.repeat === 'none') await this.invite(this.mail.sender(r.invited_by), { title: r.title, start: r.start, end: r.end, allDay: !!r.all_day, location: r.location, about: '' }, r.id, r.sequence + 1, 'CANCEL', guests)
    if (scope === 'one' && r.repeat !== 'none') this.store.skip(occ)
    else this.store.remove(occ)
  }
  /** Answers an invitation from someone else. */
  async respond(occ: string, raw: Rsvp) {
    const answer = z.enum(['accepted', 'declined', 'tentative']).parse(raw), old = this.store.google(occ)
    if (!old?.guests.some((g) => g.self)) throw new Error('There is no invitation to answer')
    const remote = this.store.remote(old.calendarId)!
    const r = await this.use(remote.accountId, (g) => g.change(remote.remoteId, old.remoteId, { attendees: old.guests.map((x) => x.self ? { ...x, responseStatus: answer } : x) }, true))
    this.store.putGoogle(old.calendarId, [r], Date.now())
  }
}

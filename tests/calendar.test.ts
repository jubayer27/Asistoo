import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { at, buildIcs, DEFAULT_HOURS, findSlots, findVideo, offerText, repeatDays, spread, type EventInput } from '@shared/calendar'
import { addDays, fromDay, toDay, toTime } from '@shared/dates'
import { openApp, type Db } from '../src/main/db/open'
import type { Ai } from '../src/main/services/ai'
import { CalendarService } from '../src/main/services/calendar'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Crm } from '../src/main/services/crm'
import { readClient } from '../src/main/services/google'
import { Mail } from '../src/main/services/mail'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
// @ts-expect-error plain JavaScript helper
import { CLIENT, OWNER, startGoogle } from './google-server.mjs'
// @ts-expect-error plain JavaScript helper
import { ME, PASSWORD, startServers } from './mail-servers.mjs'

const today = toDay(new Date()), on = (n: number, t: string) => at(addDays(today, n), t).toISOString()
const event = (x: Partial<EventInput> = {}): EventInput => ({ calendarId: 'local', title: 'Call', start: on(2, '10:00'), end: on(2, '10:30'), allDay: false, repeat: 'none', repeatUntil: null, location: '', about: '', busy: true, guests: [], personIds: [], meet: false, notify: false, ...x })

describe('time', () => {
  it('works out repeating days', () => {
    expect(repeatDays('2026-12-18', 'weekdays', null, '2026-12-18', '2026-12-23')).toEqual(['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23'])
    expect(repeatDays('2027-01-31', 'monthly', null, '2027-02-01', '2027-03-31')).toEqual(['2027-02-28', '2027-03-31'])
    expect(repeatDays('2026-12-01', 'weekly', '2026-12-10', '2026-12-01', '2027-12-01')).toEqual(['2026-12-01', '2026-12-08'])
  })
  it('finds free time around meetings, with a gap and notice', () => {
    const t = (d: string, c: string) => at(d, c).getTime(), clocks = (s: string[]) => s.map((x) => toTime(new Date(x)))
    const hours = { ...DEFAULT_HOURS, days: DEFAULT_HOURS.days.map((d) => d && (['09:00', '12:00'] as [string, string])) }
    const free = findSlots([{ start: t('2026-12-21', '10:00'), end: t('2026-12-21', '10:30') }], hours, { minutes: 30, from: '2026-12-18', days: 4, now: t('2026-12-18', '06:30') })
    expect(free.map((f) => f.day)).toEqual(['2026-12-18', '2026-12-21']) // no weekend
    expect(clocks(free[0]!.slots)).toEqual(['10:30', '11:00', '11:30']) // four hours notice
    expect(clocks(free[1]!.slots)).toEqual(['09:00', '11:00', '11:30']) // 15 minutes either side
    expect(spread(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual(['a', 'c', 'e', 'g'])
  })
  it('writes times in both time zones', () => {
    const text = offerText(['2026-12-22T02:00:00.000Z'], 30, 'America/New_York', 'Asia/Kuala_Lumpur')
    expect(text).toContain('- Monday 21 December, 21:00 to 21:30 (Tuesday 22 December, 10:00 to 10:30 for me)')
    expect(text).toContain('New York time (GMT-5)')
  })
  it('writes valid invitations', () => {
    const ics = buildIcs({ uid: 'u', title: 'Fees, visa; "next"', start: '2026-12-22T02:00:00.000Z', end: '2026-12-22T02:30:00.000Z', allDay: false, location: '', about: 'ভিসা '.repeat(30) + '\nBEGIN:VEVENT', guests: ['a@x.com'], sequence: 2 }, { name: 'S\r\nX:1', email: 's@x.com' }, 'REQUEST')
    expect(ics).toContain('DTSTART:20261222T020000Z'); expect(ics).toContain(String.raw`SUMMARY:Fees\, visa\; "next"`); expect(ics).toContain('SEQUENCE:2')
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true)
    expect(ics.replace(/\r\n /g, '').split('\r\n').filter((l) => l === 'BEGIN:VEVENT' || l.startsWith('X:'))).toHaveLength(1)
    expect(findVideo('', 'Join: https://us02web.zoom.us/j/123?pwd=a.')).toContain('zoom.us/j/123'); expect(findVideo('http://evil.com/zoom.us/j')).toBe('')
  })
})

describe('calendar', () => {
  let dir: string, db: Db, crm: Crm, store: CalendarStore, cal: CalendarService, mail: Mail, google: any, nadia: string
  const box = { available: () => true, seal: (t: string) => Buffer.from(t).reverse(), open: (b: Buffer) => Buffer.from(b).reverse().toString() }
  const times = (from = 0, to = 30) => store.list(addDays(today, from), addDays(today, to)).map((e) => [e.title, e.allDay ? e.start : `${toDay(new Date(e.start))} ${toTime(new Date(e.start))}`])
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 6) })
    const main = new Store(db); crm = new Crm(db, main); store = new CalendarStore(db); google = await startGoogle()
    mail = new Mail(new MailStore(db), box, { status: async () => ({ model: null }) } as unknown as Ai, { changed() {}, arrived() {} })
    cal = new CalendarService(store, box, mail, { changed() {}, open: async (u) => { await fetch(u) } }, { auth: `${google.url}/auth`, token: `${google.url}/token`, revoke: `${google.url}/revoke`, api: google.url })
    crm.createCard({ pipelineId: crm.createPipeline('students'), person: { name: 'Nadia Khan', email: 'nadia@example.com' } }); nadia = crm.listPeople()[0]!.id
  })
  afterEach(async () => { cal.stop(); mail.stop(); await new Promise((r) => setTimeout(r, 30)); db.close(); await google.stop(); rmSync(dir, { recursive: true, force: true }) })
  const connect = async () => { cal.useClient(JSON.stringify(CLIENT)); await cal.connect(); await cal.sync(OWNER) }

  it('edits one date or every date of a repeating event', async () => {
    const id = await cal.save(event({ repeat: 'weekly', personIds: [nadia] }))
    store.saveNotes(id.replace(/@.*/, `@${addDays(today, 9)}`), 'second')
    expect(times()).toEqual([2, 9, 16, 23, 30].map((n) => ['Call', `${addDays(today, n)} 10:00`]))
    const second = store.list(today, addDays(today, 30))[1]!
    const alone = await cal.save(event({ id: second.id, scope: 'one', title: 'Moved', start: on(10, '15:00'), end: on(10, '16:00'), personIds: [nadia] }))
    expect(store.detail(alone)!.notes).toBe('second')
    expect(times(0, 16)).toEqual([['Call', `${addDays(today, 2)} 10:00`], ['Moved', `${addDays(today, 10)} 15:00`], ['Call', `${addDays(today, 16)} 10:00`]])
    const third = store.list(addDays(today, 16), addDays(today, 16))[0]!
    store.saveNotes(third.id, 'third')
    const after = await cal.save(event({ id: third.id, scope: 'all', repeat: 'weekly', start: on(17, '11:00'), end: on(17, '12:00') }))
    expect(times(0, 17)).toEqual([['Call', `${addDays(today, 3)} 11:00`], ['Moved', `${addDays(today, 10)} 15:00`], ['Call', `${addDays(today, 17)} 11:00`]])
    expect(store.detail(after)!.notes).toBe('third')
    await cal.remove(after, 'one', false); expect(times(17, 17)).toEqual([]); store.restore(after, 'one'); expect(times(17, 17)).toHaveLength(1)
    await cal.remove(after, 'all', false); expect(times()).toHaveLength(1); store.restore(after, 'all'); expect(times(17, 17)).toHaveLength(1)
  })
  it('prepares a meeting and keeps its notes', async () => {
    const first = await cal.save(event({ start: on(-3, '10:00'), end: on(-3, '11:00'), title: 'First call', personIds: [nadia] })); store.saveNotes(first, 'Wants a January intake')
    const d = store.detail(await cal.save(event({ guests: ['Nadia@example.com'] })))!
    expect(d.people[0]).toMatchObject({ name: 'Nadia Khan', cards: [{ stageName: 'Enquiry' }] }); expect(d.people[0]!.cards[0]!.missing).toContain('Passport')
    expect(d.earlier).toMatchObject([{ title: 'First call', notes: 'Wants a January intake' }])
    expect(store.search('january')[0]).toMatchObject({ kind: 'event', title: 'First call' })
    expect(store.forPerson(nadia)).toHaveLength(2)
    crm.deletePerson(nadia); expect(store.detail(first)!.people).toEqual([])
  })
  it('refuses mistakes', async () => {
    await expect(cal.save(event({ end: on(1, '10:00') }))).rejects.toThrow(/end must be after/)
    await expect(cal.save(event({ guests: ['nope'] }))).rejects.toThrow(/guest email/)
    await expect(cal.save(event({ guests: ['a@x.com'], notify: true }))).rejects.toThrow(/Connect your email/)
    expect(times()).toEqual([])
    await cal.save(event()); expect(store.conflicts(on(2, '10:15'), on(2, '11:00'), null)).toEqual(['Call']); expect(store.conflicts(on(2, '10:30'), on(2, '11:00'), null)).toEqual([])
    expect(() => readClient('{"web":{}}')).toThrow(/Desktop app/)
  })
  it('announces a meeting once', async () => {
    const s = new Date(Date.now() + 5 * 60_000); await cal.save(event({ start: s.toISOString(), end: new Date(s.getTime() + 60_000).toISOString() }))
    expect(store.takeReminders()).toHaveLength(1); expect(store.takeReminders()).toHaveLength(0)
  })
  it('invites, updates and cancels by email', async () => {
    const servers = await startServers()
    await mail.connect({ email: ME, name: 'Sam', password: PASSWORD, imapHost: '127.0.0.1', imapPort: servers.imapPort, smtpHost: '127.0.0.1', smtpPort: servers.smtpPort })
    const id = await cal.save(event({ guests: ['a@x.com', 'b@x.com'], notify: true })), sent = (i: number) => ({ to: servers.outbox[i].to, ics: servers.outbox[i].mail.attachments[0].content.toString() })
    expect(sent(0).to).toEqual(['a@x.com', 'b@x.com']); expect(sent(0).ics).toContain('METHOD:REQUEST'); expect(servers.outbox[0].mail.subject).toBe('Invitation: Call')
    await cal.save(event({ id, guests: ['a@x.com'], notify: true, start: on(3, '10:00'), end: on(3, '11:00') }))
    expect(sent(1).ics).toContain('SEQUENCE:1'); expect(sent(2)).toMatchObject({ to: ['b@x.com'] }); expect(sent(2).ics).toContain('METHOD:CANCEL')
    expect(sent(0).ics.match(/UID:.*/)[0]).toBe(sent(1).ics.match(/UID:.*/)[0])
    await cal.remove(id, 'one', true); expect(sent(3).ics).toContain('STATUS:CANCELLED'); expect(times()).toEqual([])
    await servers.stop()
  })

  it('signs in and reads Google events', async () => {
    google.put({ id: 'a', summary: 'Standup', start: { dateTime: on(1, '09:00') }, end: { dateTime: on(1, '09:15') }, recurrence: ['RRULE:FREQ=DAILY'] })
    google.put({ id: 'b', summary: 'Trip', start: { date: addDays(today, 3) }, end: { date: addDays(today, 5) }, transparency: 'transparent' })
    await connect()
    expect(cal.setup()).toMatchObject({ accounts: [{ email: OWNER, state: 'ok' }], calendars: [{ id: 'local', isDefault: false }, { name: OWNER, isDefault: true, shown: true }, { name: 'Holidays', shown: false, writable: false }] })
    expect(times(1, 3)).toEqual([['Trip', addDays(today, 3)], ...[1, 2, 3].map((n) => ['Standup', `${addDays(today, n)} 09:00`])])
    expect(store.accounts()[0]!.secret!.toString()).not.toContain('refresh-secret')
    const s = store.list(addDays(today, 1), addDays(today, 1))[0]!; store.saveNotes(s.id, 'kept'); store.setPeople(s.id, [nadia])
    expect(store.list(addDays(today, 2), addDays(today, 2))[0]!.people[0]!.name).toBe('Nadia Khan') // the person belongs to the whole series
    google.events.delete('b'); await cal.sync(OWNER); expect(times(3, 3)).toHaveLength(1); expect(store.detail(s.id)!.notes).toBe('kept')
    google.revoked = true; (cal as any).sessions.clear(); await cal.sync(OWNER); expect(cal.setup().accounts[0]!.state).toBe('signin'); expect(times(3, 3)).toHaveLength(1)
  })
  it('refuses a sign-in that lacks a permission', async () => {
    google.scope = google.scope.split(' ')[0]
    await expect(connect()).rejects.toThrow(/both calendar permissions/); expect(store.accounts()).toEqual([])
  })
  it('creates, changes and deletes in Google', async () => {
    await connect(); const calendarId = store.calendars().find((c) => c.isDefault)!.id
    const id = await cal.save(event({ calendarId, guests: ['nadia@example.com'], meet: true, notify: true }))
    expect(google.log[0]).toMatchObject({ method: 'POST', notify: 'all', body: { summary: 'Call', attendees: [{ email: 'nadia@example.com' }] } })
    expect(store.get(id)).toMatchObject({ videoUrl: 'https://meet.google.com/abc-defg-hij', people: [{ name: 'Nadia Khan' }] })
    const remote = [...google.events.keys()][0] as string
    google.events.get(remote).attendees[0].responseStatus = 'accepted'; await cal.sync(OWNER)
    await cal.save(event({ id, calendarId, title: 'Renamed', guests: ['nadia@example.com', 'x@x.com'] }))
    expect(google.log.at(-1)).toMatchObject({ notify: 'none', body: { attendees: [{ email: 'nadia@example.com', responseStatus: 'accepted' }, { email: 'x@x.com' }] } })
    google.put({ ...google.events.get(remote), summary: 'Changed on the phone' })
    await expect(cal.save(event({ id, calendarId, title: 'Mine' }))).rejects.toThrow(/changed somewhere else/)
    await cal.sync(OWNER); expect(store.get(id)!.title).toBe('Changed on the phone')
    await cal.remove(id, 'one', true); await cal.sync(OWNER); expect(times()).toEqual([])
  })
  it('handles repeating events in Google', async () => {
    await connect(); const calendarId = store.calendars().find((c) => c.isDefault)!.id
    const id = await cal.save(event({ calendarId, repeat: 'weekly', repeatUntil: addDays(today, 20), personIds: [nadia] }))
    expect(google.log[0].body.recurrence[0]).toMatch(/^RRULE:FREQ=WEEKLY;UNTIL=\d{8}T\d{6}Z$/)
    expect(id).toBeTruthy(); expect(times()).toHaveLength(3)
    const list = store.list(today, addDays(today, 30)); expect(list[2]!.people).toHaveLength(1)
    await cal.save(event({ id: list[1]!.id, calendarId, scope: 'one', title: 'Only this', start: on(9, '12:00'), end: on(9, '13:00') }))
    expect(times(9, 9)).toEqual([['Only this', `${addDays(today, 9)} 12:00`]])
    store.saveNotes(list[2]!.id, 'kept')
    const moved = await cal.save(event({ id: list[2]!.id, calendarId, scope: 'all', title: 'All', start: on(16, '11:00'), end: on(16, '12:00'), personIds: [nadia] }))
    expect(store.detail(moved)).toMatchObject({ notes: 'kept', people: [{ name: 'Nadia Khan' }] })
    expect(times(2, 2)).toEqual([['All', `${addDays(today, 2)} 11:00`]])
  })
  it('answers an invitation and explains problems', async () => {
    google.put({ id: 'i', summary: 'Invite', start: { dateTime: on(1, '09:00') }, end: { dateTime: on(1, '10:00') }, organizer: { email: 'boss@x.com', self: false }, attendees: [{ email: 'boss@x.com', responseStatus: 'accepted' }, { email: OWNER, self: true, responseStatus: 'needsAction' }] })
    await connect(); const e = store.list(today, addDays(today, 3))[0]!
    expect(e).toMatchObject({ myStatus: 'needsAction', editable: false, guests: [{ email: 'boss@x.com' }] })
    await cal.respond(e.id, 'declined'); expect(store.get(e.id)!.myStatus).toBe('declined')
    expect(store.free({ minutes: 480, from: addDays(today, 1), days: 1 }).length).toBe([0, 6].includes(fromDay(addDays(today, 1)).getDay()) ? 0 : 1) // a declined meeting leaves the time free
    google.fail = { code: 403, reason: 'accessNotConfigured' }; await cal.sync(OWNER); expect(cal.setup().accounts[0]).toMatchObject({ state: 'error', error: expect.stringContaining('API is off') })
    google.fail = null; await cal.disconnect(OWNER); expect(google.revoked).toBe(true); expect(times()).toEqual([]); expect(store.calendars()).toMatchObject([{ id: 'local', isDefault: true }])
  })
})

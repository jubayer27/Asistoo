import { isSchedule, readSlots, saySlot } from '@shared/schedule'
import { smooth } from '@shared/spoken'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SpacePlan } from '@shared/spaces'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { Spaces } from '../src/main/services/spaces'
import { Schedule } from '../src/main/services/schedule'
import { Store } from '../src/main/services/store'
import { Web } from '../src/main/services/web'

const clock = () => now
let sch: Schedule, now: Date, dir: string, db: Db, store: Store, s: Spaces, learning: Learning, a: Assistant, designs: SpacePlan[], wishes: string[], opened: string[]
const ai: any = { prepare: async () => {}, chat: async () => { throw new Error('Ollama is not running on this computer') }, related: async () => false, pick: async () => [], designSpace: async (w: string) => { wishes.push(w); const d = designs.shift(); if (!d) throw new Error('Ollama is not running on this computer'); return d } }
beforeEach(() => {
  now = new Date(2026, 11, 17, 7, 0)
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); designs = []; wishes = []; opened = []
  store = new Store(db, clock); s = new Spaces(db, store, clock); learning = new Learning(db, clock)
  const crm = new Crm(db, store, clock), calStore = new CalendarStore(db, clock), mailStore = new MailStore(db, clock), content = new Content(db, new Web(), ai, () => {}, clock), computer: any = { canControl: true, apps: () => [{ name: 'Books', path: '/Books.app' }], files: async () => [], open: async (p: string) => { opened.push(p) }, openUrl: async (u: string) => { opened.push(u) } }
  const p: Parts = { store, crm, mailStore, calStore, learning, spaces: s, schedule: (sch = new Schedule(db, calStore, clock)), content, ai, computer, agent: new Agent(db, { store, crm, mailStore, calStore, content, today: () => p.today() }, clock), calendar: { setup: () => ({ calendars: [] }) }, mail: {}, search: (q: string) => store.search(q), today: () => ({ focus: [], attention: [], posts: [] }) } as unknown as Parts
  a = new Assistant(db, p, () => {}, clock, async () => {})
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const ask = async (t: string) => { const r = await a.ask(t); return { text: r.message.text, go: r.go as any, acts: r.message.acts } }
const read = (t: string) => readSlots(smooth(t), new Date(2026, 11, 17)).slots.map((x) => saySlot(x, (c) => c)), WEEK = 'On Monday I have physics from 9 to 11 in room B12 and maths from 2 to 4, on Tuesday chemistry lab from 10 to 1, on Thursday algebra at 9 and office hours from 3 to 5'

describe('a week as people say it', () => {
  it.each([
    ['I teach physics every Monday and Wednesday from 9 to 10:30 in room B12', ['Physics on Monday and Wednesday from 09:00 to 10:30 in room B12']],
    ['my classes are maths on Monday at 9 and physics on Tuesday at 2', ['Maths on Monday from 09:00 to 10:00', 'Physics on Tuesday from 14:00 to 15:00']],
    ['I have a chemistry class every Tuesday at eleven for two hours', ['Chemistry on Tuesday from 11:00 to 13:00']],
    ['my shifts are Monday 7 to 3, Wednesday 3 to 11 and Friday 10 pm to 6 am', ['Shift on Monday from 07:00 to 15:00', 'Shift on Wednesday from 15:00 to 23:00', 'Shift on Friday from 22:00 to 06:00']],
    ['I work night shifts on Friday and Saturday from 10 to 6', ['Night shift on Friday and Saturday from 22:00 to 06:00']],
    ['I teach CSE 101 on Sundays and Tuesdays at half past nine and CSE 205 on Mondays from two to three thirty in lecture hall 3', ['CSE 101 on Tuesday and Sunday from 09:30 to 10:30', 'CSE 205 on Monday from 14:00 to 15:30 in lecture hall 3']],
    ['I teach database systems Monday 9 to 10 Wednesday 11 to 12', ['Database systems on Monday from 09:00 to 10:00', 'Database systems on Wednesday from 11:00 to 12:00']],
    ['I teach research and development on Fridays from ten to noon', ['Research and development on Friday from 10:00 to 12:00']],
    ['my timetable is Monday 9-11 maths, 11-1 physics; Tuesday 10-12 biology', ['Maths on Monday from 09:00 to 11:00', 'Physics on Monday from 11:00 to 13:00', 'Biology on Tuesday from 10:00 to 12:00']],
    ['okay so on Mondays I teach algebra from 9 to 10 and then geometry from 10:15 to 11:15 in room 5', ['Algebra on Monday from 09:00 to 10:00', 'Geometry on Monday from 10:15 to 11:15 in room 5']],
    ['I work every Saturday from 10 to 6 at the city hospital', ['Work on Saturday from 10:00 to 18:00 in the city hospital']],
    ["my week looks like this: Mondays I'm with the physics group from nine till eleven, and Tuesdays the chemistry people at two for an hour", ['Physics group on Monday from 09:00 to 11:00', 'Chemistry people on Tuesday from 14:00 to 15:00']],
    ['my evening class is every Wednesday from 6 to 9', ['Class on Wednesday from 18:00 to 21:00']]
  ])('%s', (t, l) => { expect(read(t)).toEqual(l); expect(isSchedule(smooth(t))).toBe(true) })
  it('knows how long it goes on', () => { expect(readSlots('physics class every Monday at 8:30 am until the end of May', new Date(2026, 11, 17)).slots[0]).toMatchObject({ from: '08:30', until: '2027-05-31' }); expect(readSlots('I teach maths on Fridays from 10 to 12 for 12 weeks', new Date(2026, 11, 17)).slots[0]!.until).toBe('2027-03-10') })
  it('leaves other requests alone', () => {
    for (const t of ['I work from Monday to Friday 9 to 5', 'I have a class at 9 tomorrow', 'remind me every Monday at 9 about my class', 'I have a meeting every Monday at 9', 'my class was great today', 'create a page for my classes with a weekly schedule', 'my schedule is full', 'open my schedule']) expect(isSchedule(t), t).toBe(false)
    const wrong = readFileSync('tests/requests.txt', 'utf8').split('\n').filter((l) => l.includes(' => ') && !/=> schedule/.test(l)).map((l) => l.split(' => ')[0]!).filter((t) => isSchedule(smooth(t)))
    expect(wrong).toEqual([])
  })
})

describe('talking about it', () => {
  it('asks for the week, adds all of it, and goes on listening', async () => {
    expect((await ask('add my weekly schedule')).text).toMatch(/^Gladly/); const r = await ask(WEEK); expect(r.go).toEqual({ page: 'schedule' }); expect(sch.list().map((x) => x.title)).toEqual(['Physics', 'Maths', 'Chemistry lab', 'Algebra', 'Office hours'])
    await ask('and on Friday biology from 11 to 12'); expect(sch.list()).toHaveLength(6); expect((await ask('I teach maths on Monday from 2 to 4')).text).toMatch(/already in your schedule/); expect(sch.list()).toHaveLength(6)
  })
  it('asks for a missing time, and takes nothing else for the answer', async () => {
    expect((await ask('I teach biology every Friday')).text).toBe('At what time is Biology on Friday?'); await ask('from 11 to half past twelve'); expect(sch.list()[0]).toMatchObject({ title: 'Biology', day: 5, from: '11:00', to: '12:30' })
    await ask('I teach history every Friday'); await ask('add a task to call the dentist at 9'); expect(sch.list()).toHaveLength(1)
  })
  it('answers questions about it', async () => {
    expect((await ask('what classes do I have today')).text).toMatch(/still empty/); await ask(WEEK)
    expect((await ask('what classes do I have today')).text).toBe('You have one class today: Algebra from 9:00 AM to 10:00 AM.'); expect((await ask('how many classes do I have on Monday')).text).toBe('You have two classes on Monday: Physics from 9:00 AM to 11:00 AM in room B12 and Maths from 2:00 PM to 4:00 PM. You are free from 11:00 AM to 2:00 PM.')
    expect((await ask('when do I teach maths')).text).toBe('Maths is on Monday from 2:00 PM to 4:00 PM.'); expect((await ask('when am I done today')).text).toMatch(/5:00 PM, with Office hours/); expect((await ask('do I have any classes tomorrow')).text).toMatch(/^You have no classes tomorrow\. The next one is Physics, on Monday/)
    now = new Date(2026, 11, 17, 8, 20); expect((await ask('when is my next class')).text).toBe('Your next class is Algebra, today at 9:00 AM. That is in 40 minutes.')
  })
  it('takes days out and puts them back', async () => {
    await ask(WEEK); await ask('no classes next week'); expect(sch.on('2026-12-21')).toEqual([]); expect(sch.on('2026-12-28')).toHaveLength(2); expect(sch.daysOff()).toEqual(['2026-12-21', '2026-12-22', '2026-12-24'])
    await ask('undo'); expect(sch.on('2026-12-21')).toHaveLength(2); await ask('cancel my physics class on Monday'); expect(sch.on('2026-12-21').map((x) => x.title)).toEqual(['Maths']); await ask('undo'); await ask('I am on leave from 5 to 12 January'); expect(sch.on('2027-01-07')).toEqual([]); expect(sch.on('2027-01-14')).toHaveLength(2)
    expect((await ask('my lecture tomorrow is off')).text).toMatch(/Nothing in your schedule is planned tomorrow/); expect(sch.on('2026-12-21')).toHaveLength(2)
    expect((await ask('I am sick today')).acts[0]).toMatchObject({ state: 'waiting' }); await ask('no'); expect(sch.on('2026-12-17')).toHaveLength(2)
  })
  it('moves one date or every week, changes the room, and asks before removing', async () => {
    await ask(WEEK); await ask('move my physics class on Monday to 4 pm'); expect(sch.on('2026-12-21').map((x) => x.title)).toEqual(['Maths', 'Physics']); expect(sch.on('2026-12-28')[0]!.title).toBe('Physics'); await ask('undo'); expect(sch.on('2026-12-21')[0]!.title).toBe('Physics')
    await ask('move maths to 1 pm every week'); expect(sch.list()[1]).toMatchObject({ title: 'Maths', from: '13:00', to: '15:00' }); await ask('physics is in room D4 now'); expect(sch.list()[0]!.place).toBe('Room D4')
    await ask('delete the maths class'); expect(sch.list()).toHaveLength(5); await ask('yes'); expect(sch.list()).toHaveLength(4); await ask('undo'); expect(sch.list()).toHaveLength(5)
  })
  it('is told first in the morning, and nothing is said twice', async () => {
    await ask(WEEK); let t = (await ask('brief me')).text; expect(t).toMatch(/You have two things in your schedule today: Algebra from 9:00 AM to 10:00 AM and Office hours/); expect(t.match(/Algebra/g)).toHaveLength(1)
    now = new Date(2026, 11, 18, 7, 0); t = (await ask('brief me')).text; expect(t).toMatch(/No classes today\. The next one is Physics, on Monday at 9:00 AM/)
    now = new Date(2026, 11, 21, 7, 0); await ask('no classes today'); t = (await ask('brief me')).text; expect(t).toMatch(/You took today off, so there are no classes/)
  })
})

describe('what is kept', () => {
  const s1 = { title: 'Physics', kind: 'class' as const, days: [1, 3], from: '09:00', to: '10:30', place: 'Room 1', start: null, until: null }
  it('is a normal event every week, which can be cancelled and edited one by one', () => {
    const [a] = sch.add(s1); expect(sch.on('2026-12-21')[0]).toMatchObject({ slot: 'class', location: 'Room 1', editable: true, google: false }); sch.off('2026-12-21', '2026-12-21')
    expect(sch.change(a!, { ...s1, days: [1, 5], to: '11:00' })).toHaveLength(1); expect(sch.list().map((x) => [x.day, x.to])).toEqual([[1, '11:00'], [3, '10:30'], [5, '11:00']]); expect(sch.on('2026-12-21')).toEqual([])
    sch.open('2026-12-21'); expect(sch.on('2026-12-21')).toHaveLength(1); sch.remove(a!); expect(sch.list()).toHaveLength(2); sch.restore(a!); expect(sch.list()).toHaveLength(3)
  })
  it('ends on its last day, crosses midnight, and refuses what cannot be', () => {
    sch.add({ ...s1, until: '2026-12-23' }); expect(sch.on('2026-12-23')).toHaveLength(1); expect(sch.on('2026-12-30')).toEqual([])
    sch.add({ ...s1, title: 'Night', kind: 'shift', days: [5], from: '22:00', to: '06:00' }); const n = sch.on('2026-12-18')[0]!; expect(Date.parse(n.end) - Date.parse(n.start)).toBe(8 * 3_600_000); expect(sch.on('2026-12-19')).toEqual([])
    expect(() => sch.add({ ...s1, days: [] })).toThrow('Choose a day'); expect(() => sch.add({ ...s1, to: '09:00' })).toThrow(); expect(() => sch.off('2026-12-20', '2026-12-10')).toThrow('before the first')
  })
})

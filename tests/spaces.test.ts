import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clear, newSpace, settle, wished, type SpacePlan } from '@shared/spaces'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { Spaces } from '../src/main/services/spaces'
import { Store } from '../src/main/services/store'
import { Web } from '../src/main/services/web'

// A Thursday
const now = new Date(2026, 11, 17, 10, 0), clock = () => now
let dir: string, db: Db, store: Store, s: Spaces, learning: Learning, a: Assistant, designs: SpacePlan[], wishes: string[], opened: string[]
const ai: any = { prepare: async () => {}, chat: async () => { throw new Error('Ollama is not running on this computer') }, related: async () => false, pick: async () => [], designSpace: async (w: string) => { wishes.push(w); const d = designs.shift(); if (!d) throw new Error('Ollama is not running on this computer'); return d } }
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); designs = []; wishes = []; opened = []
  store = new Store(db, clock); s = new Spaces(db, store, clock); learning = new Learning(db, clock)
  const crm = new Crm(db, store, clock), calStore = new CalendarStore(db, clock), mailStore = new MailStore(db, clock), content = new Content(db, new Web(), ai, () => {}, clock), computer: any = { canControl: true, apps: () => [{ name: 'Books', path: '/Books.app' }], files: async () => [], open: async (p: string) => { opened.push(p) }, openUrl: async (u: string) => { opened.push(u) } }
  const p: Parts = { store, crm, mailStore, calStore, learning, spaces: s, content, ai, computer, agent: new Agent(db, { store, crm, mailStore, calStore, content, today: () => p.today() }, clock), calendar: { setup: () => ({ calendars: [] }) }, mail: {}, search: (q: string) => store.search(q), today: () => ({ focus: [], attention: [], posts: [] }) } as unknown as Parts
  a = new Assistant(db, p, () => {}, clock, async () => {})
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const ask = async (t: string) => { const r = await a.ask(t); return { text: r.message.text, go: r.go as any, acts: r.message.acts } }, page = (name?: string) => s.get((name ? s.list().find((x) => x.name === name) : s.list().at(-1))!.id)!, kinds = () => page().parts.map((p) => p.kind), part = (k: string) => page().parts.find((p) => p.kind === k)!, names = (k: string) => part(k).groups.map((g) => g.name)

describe('a wish', () => {
  it.each(['I want my course like in three different folder, a calendar, some more features', 'create a course tracking platform', 'make me a page to track my gym workouts', 'Okay, suppose create a tracker for my expenses with columns date, amount and paid', 'I want an interface inside the app where I can manage my homework', 'organize my university work in 4 folders with a calendar', 'create a dashboard for my YouTube channel', 'Can you build me some kind of place where I keep track of my rental flats', 'আমার পড়াশোনার জন্য একটা পেজ বানাও, তিনটা ফোল্ডার থাকবে'])('is one: %s', (x) => expect(newSpace(x)).toBeTruthy())
  it.each(['create a web page about cats', 'make a note that the page is broken', 'I want an app to edit photos', 'make a folder called taxes', 'create a pipeline for clients', 'create a task to build a dashboard', 'make a to-do list', 'open my courses page', 'create a project called rescue drone', 'create a facebook page', 'I need an app to track my flight', 'create a page for my trip and remind me to call the bank', 'make a table reservation for tomorrow', 'add a reminder to call the bank and add it to the calendar', 'move my files into three folders and open the calendar'])('is not one: %s', (x) => expect(newSpace(x)).toBeNull())
  it('keeps exactly what was said', () => {
    const w = 'create a course tracker with folders for maths, physics and chemistry, a calendar and a to-do list', p = settle(w, null)
    expect(p.parts.map((x) => x.kind).sort()).toEqual(['calendar', 'folders', 'tasks']); expect(p.parts.find((x) => x.kind === 'folders')!.names).toEqual(['Maths', 'Physics', 'Chemistry'])
    expect(wished('a tracker with columns date, amount and paid').columns).toEqual(['Date', 'Amount', 'Paid']); expect(settle('a board with stages new, contacted and closed', null).parts.find((x) => x.kind === 'board')!.names).toEqual(['New', 'Contacted', 'Closed'])
  })
  it('does not let the AI invent folders, goals or parts nobody asked for', () => {
    const wild: SpacePlan = { name: 'Flats', parts: [{ kind: 'folders', name: 'Folders', names: ['A', 'B', 'C', 'D', 'E'] }, { kind: 'progress', name: 'Goal', names: [], goal: 12000, unit: 'dollars' }, { kind: 'table', name: 'Rent', names: ['Flat', 'Rent'] }, { kind: 'habit', name: 'Yoga', names: ['Yoga'] }] }
    const p = settle('a tracker for my rental flats with two folders, a calendar and a table', wild)
    expect(p.parts.map((x) => x.kind).sort()).toEqual(['calendar', 'folders', 'table']); expect(p.parts.find((x) => x.kind === 'folders')!.names).toHaveLength(2)
    expect(settle('a page for my flats', wild).parts.find((x) => x.kind === 'progress')).toMatchObject({ goal: 100, unit: '%' })
    expect(clear('a page for my courses')).toBe(true); expect(clear('a page for my flats')).toBe(false)
  })
})

describe('a page by talking', () => {
  it('builds what the user described, and takes it back', async () => {
    const r = await ask('I want my course like in three different folder, a calendar, some more features')
    expect(page().name).toBe('My courses'); expect(kinds()).toEqual(['folders', 'tasks', 'calendar', 'table']); expect(names('folders')).toEqual(['Lectures', 'Assignments', 'Exams']); expect(r.go).toEqual({ space: page().id }); expect(r.text).toMatch(/Your page "My courses" is ready, with three folders \(Lectures, Assignments and Exams\), your deadlines, a calendar and a table for grades/); expect(wishes).toEqual([])
    await ask('undo'); expect(s.list()).toEqual([])
  })
  it('asks what the courses are called, and understands the answer', async () => {
    expect((await ask('create a page for my three courses with a calendar and my grades')).text).toMatch(/What are the 3 courses called\?$/); await ask('Maths, physics and chemistry'); expect(names('folders')).toEqual(['Maths', 'Physics', 'Chemistry']); await ask('undo'); expect(names('folders')).toEqual(['Course 1', 'Course 2', 'Course 3'])
    // The question is over once something else was said.
    await ask('what time is it'); await ask('Milk, bread and eggs'); expect(names('folders')).toEqual(['Course 1', 'Course 2', 'Course 3'])
  })
  it('uses the courses that are already here', async () => { for (const n of ['Databases', 'Networks']) learning.save({ name: n }); await ask('create a page for my two courses with a calendar'); expect(names('folders')).toEqual(['Databases', 'Networks']) })
  it('asks what a page is for', async () => { expect((await ask('create a new page')).text).toMatch(/What is the page for/); expect(s.list()).toEqual([]); await ask('my gym training'); expect(page().parts.length).toBeGreaterThan(1); expect(kinds()).toContain('habit') })
  it('lets the AI choose for a subject it does not know, and works without it', async () => {
    designs = [{ name: 'Garden', parts: [{ kind: 'notes', name: 'Care', names: [] }, { kind: 'calendar', name: 'Watering', names: [] }] }]; await ask('create a page for the plants in my garden'); expect(wishes).toHaveLength(1); expect(kinds()).toEqual(['calendar', 'notes'])
    await ask('create a page for my flats with a table and two folders'); expect(kinds().sort()).toEqual(['folders', 'table'])
  })
  it('puts things on it, with real reminders', async () => {
    await ask('create a course tracker with folders for maths, physics and chemistry, a calendar and a to-do list')
    expect((await ask('add chapter 3 to the physics folder')).text).toMatch(/Chapter 3/); expect(part('folders').items[0]).toMatchObject({ title: 'Chapter 3', groupId: part('folders').groups[1]!.id, taskId: null })
    await ask('add an essay on Friday at 5pm to my courses page'); const e = part('tasks').items[0]!; expect(e).toMatchObject({ day: '2026-12-18', time: '17:00' }); expect(store.getTask(e.taskId!)).toMatchObject({ dueDate: '2026-12-18', dueTime: '17:00', title: 'Essay (My courses)' })
    expect((await ask("what's in the physics folder")).text).toMatch(/Chapter 3/); expect((await ask('how is my courses page going')).text).toMatch(/2 entries.*Next: Essay, tomorrow at 5/)
    store.setTaskDone(e.taskId!, true); expect(part('tasks').items[0]!.doneAt).toBeTruthy()
    await ask('mark chapter 3 as done'); expect(part('folders').items[0]!.doneAt).toBeTruthy()
  })
  it('changes the page itself', async () => {
    await ask('create a course tracker with folders for maths and physics and a calendar')
    await ask('add a folder called Biology to my courses page'); expect(names('folders')).toEqual(['Maths', 'Physics', 'Biology']); await ask('rename the first folder to Algebra'); expect(names('folders')[0]).toBe('Algebra')
    await ask('add a table for my grades to this page'); expect(kinds()).toEqual(['folders', 'calendar', 'table']); expect(names('table')).toEqual(['Course', 'Work', 'Grade', 'Weight']); await ask('add 85 for algebra to grades'); const t = part('table'); expect(t.items[0]).toMatchObject({ title: 'Algebra' }); expect(t.items[0]!.values[t.groups[2]!.id]).toBe('85')
    await ask('remove the calendar from my courses page'); expect(kinds()).toEqual(['folders', 'table']); await ask('undo'); expect(kinds()).toEqual(['folders', 'calendar', 'table'])
    await ask('rename my courses page to University'); expect(page().name).toBe('University'); expect((await ask('open my university page')).go).toEqual({ space: page().id }); expect(opened).toEqual([])
  })
  it('never loses a day', async () => {
    designs = [{ name: 'Flats', parts: [{ kind: 'table', name: 'Flats', names: ['Flat', 'Tenant', 'Rent'] }, { kind: 'notes', name: 'Notes', names: [] }] }]; await ask('build me some kind of place where I keep track of my rental flats')
    expect((await ask('Put the rent for flat 2 on that page for the first of January')).text).toMatch(/Added a to-do list to Rental flats with "Rent for flat 2", 1 Jan|Jan 1/i); await ask('Put the rent for flat 3 on that page for 5 January at 9'); expect(part('tasks').items.map((x) => [x.title, x.day, x.time])).toEqual([['Rent for flat 2', '2027-01-01', null], ['Rent for flat 3', '2027-01-05', '09:00']])
    await ask('add flat 7 to flats'); expect((await ask("what's on my rental flats page")).text).toMatch(/2 entries.*Flats has one row/); await ask('my rental flats page needs a list of the tenants'); expect(page().parts.map((p) => [p.kind, p.name]).slice(-1)).toEqual([['tasks', 'Tenants']])
  })
  it('does two things in one breath, and knows a page that is there', async () => {
    const r = await ask('Create a page for my trip to Istanbul and remind me tomorrow at 9 to call the bank'); expect(page().name).toBe('Trip to Istanbul'); expect(store.listTasks('open').map((t) => [t.title, t.dueDate, t.dueTime])).toEqual([['Call the bank', '2026-12-18', '09:00']]); expect(r.acts).toHaveLength(2)
    await ask('I would also like a board on my trip page'); expect(s.list()).toHaveLength(1); expect(kinds()).toContain('board'); await ask('my trip page also needs a table for the budget'); expect(page().parts.filter((p) => p.kind === 'table')).toHaveLength(2)
  })
  it('asks before something with content goes away', async () => {
    await ask('create a course tracker with folders for maths and physics and a calendar'); await ask('add chapter 1 on Friday to the maths folder'); const id = part('folders').items[0]!.taskId!
    expect((await ask('delete the maths folder')).acts[0]!.state).toBe('waiting'); expect(names('folders')).toEqual(['Maths', 'Physics']); await ask('yes'); expect(names('folders')).toEqual(['Physics']); expect(store.listTasks('open').some((t) => t.id === id)).toBe(false)
    await ask('undo'); expect(names('folders')).toEqual(['Maths', 'Physics']); expect(store.listTasks('open').some((t) => t.id === id)).toBe(true)
    expect((await ask('delete my courses page')).acts[0]!.state).toBe('waiting'); await ask('yes'); expect(s.list()).toEqual([]); expect(store.listTasks('open')).toEqual([]); await ask('undo'); expect(store.listTasks('open')).toHaveLength(1)
  })
  it('moves cards, counts and ticks', async () => {
    await ask('create a page for the books I read'); await ask('add Dune to my reading page'); await ask('add Dune to want to read'); const b = () => part('board')
    await ask('move Dune to finished'); expect(b().items.find((x) => x.groupId === b().groups[2]!.id)?.doneAt).toBeTruthy()
    await ask('add 3 books to books this year'); expect(part('progress').have).toBe(3); await ask('set books this year to 5'); expect(part('progress').have).toBe(5)
    await ask('create a habit tracker with prayer, reading and sleep'); expect(part('habit').items.map((x) => x.title)).toEqual(['Prayer', 'Reading', 'Sleep']); await ask('I did my prayer today'); expect(part('habit').items[0]!.values).toEqual({ '2026-12-17': '1' })
  })
  it('leaves other requests alone', async () => {
    await ask('create a course tracker with folders for maths and physics and a calendar'); const before = JSON.stringify(page())
    await ask('add a task to call the bank on Friday'); await ask('remind me to buy milk'); await ask('add milk to my shopping list'); expect(JSON.stringify(page())).toBe(before); expect(store.listTasks('open').some((t) => /call the bank/i.test(t.title))).toBe(true)
    await ask('open Books'); expect(opened).toEqual(['/Books.app'])
  })
})

describe('everything else people say', () => {
  it('is never taken for a page, whatever pages there are', () => {
    for (const w of ['my courses with folders, a calendar, a table and tasks', 'the books I read', 'my gym training', 'my trip to Istanbul', 'my clients', 'my savings', 'my job applications']) s.build(settle(w, null))
    const l = readFileSync(join(__dirname, 'requests.txt'), 'utf8').split('\n').filter((x) => x && !x.startsWith('#')).map((x) => x.split(' => ') as [string, string]).filter(([, means]) => !means.includes('space')), pages = (a as any).pages
    expect(l.length).toBeGreaterThan(300); expect(l.map(([said]) => { const c = pages.read(said); return c ? `${said} => ${JSON.stringify(c)}` : '' }).filter(Boolean).join("\n")).toBe("")
  })
})

describe('what is kept', () => {
  it('comes to an app that is already in use without touching what is there', () => {
    const t = store.createTask({ title: 'Old task' }).id; for (const x of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE '%space%'").all() as { name: string }[]) db.exec(`DROP TRIGGER ${x.name}`)
    db.exec('ALTER TABLE events DROP COLUMN slot; DROP TABLE space_items; DROP TABLE space_parts; DROP TABLE spaces'); db.pragma(`user_version = ${(db.pragma('user_version', { simple: true }) as number) - 2}`); db.close(); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); store = new Store(db, clock); s = new Spaces(db, store, clock)
    expect(store.getTask(t)!.title).toBe('Old task'); s.build({ name: 'Trip', parts: [{ kind: 'notes', name: 'Notes', names: [] }] }); expect(s.list()).toHaveLength(1)
  })
  it('finds things, forgets what is gone, and never leaves tasks behind', () => {
    const id = s.build({ name: 'Trip', parts: [{ kind: 'folders', name: 'Papers', names: ['Tickets'] }, { kind: 'calendar', name: 'Calendar', names: [] }] }), f = s.get(id)!.parts[0]!, i = s.saveItem({ partId: f.id, title: 'Boarding pass', body: 'gate twelve' })
    expect(store.search('twelve')[0]).toMatchObject({ kind: 'space', id: i }); expect(s.get(i)).toMatchObject({ id, focus: i })
    s.saveItem({ id: i, day: '2026-12-20' }); const task = s.get(id)!.parts[0]!.items[0]!.taskId!; expect(store.search('boarding').map((x) => x.kind)).toEqual(['task'])
    store.deleteTask(task); expect(s.get(id)!.parts[0]!.items[0]).toMatchObject({ day: null, taskId: null }); s.saveItem({ id: i, day: '2026-12-21' }); expect(s.list()[0]!.open).toBe(1)
    s.saveItem({ id: i, day: null }); expect(store.listTasks('open')).toEqual([]); s.removePart(f.id); expect(store.search('twelve')).toEqual([]); s.restorePart(f.id); s.removeItem(i); expect(s.get(id)!.parts[0]!.items).toEqual([])
  })
  it('refuses what cannot be right', () => {
    const id = s.build({ name: 'Trip', parts: [{ kind: 'folders', name: 'Papers', names: ['Tickets'] }] }), f = s.get(id)!.parts[0]!
    expect(() => s.saveItem({ partId: f.id, title: '' })).toThrow(); expect(() => s.saveItem({ partId: f.id, title: 'x', url: 'javascript:alert(1)' })).toThrow(/https/); expect(() => s.saveGroup({ partId: f.id, name: 'tickets' })).toThrow(/already/); expect(() => s.saveGroup({ partId: f.id, id: f.groups[0]!.id, gone: true })).toThrow(/at least one/); expect(() => s.savePart({ spaceId: id, kind: 'script' })).toThrow()
    s.build({ name: 'Trip', parts: [] }); expect(s.list().map((x) => x.name)).toEqual(['Trip', 'Trip 2'])
  })
})

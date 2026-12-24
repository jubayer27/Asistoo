import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { quick } from '@shared/assistant'
import { spread, standing, weightIn } from '@shared/study'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Files } from '../src/main/services/files'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
import { Study } from '../src/main/services/study'
import { Web } from '../src/main/services/web'

// A Thursday
const now = new Date(2026, 11, 17, 10, 0), clock = () => now
let dir: string, db: Db, store: Store, learning: Learning, work: Study, files: Files, p: Parts, a: Assistant, asked: string[], planned: string[]
const ai: any = {
  chat: async () => ({ content: 'What is a table?', calls: [] }), studySteps: async () => { if (!planned.length) throw new Error('no AI'); return planned },
  questions: async (t: string) => { asked.push(t); return [{ front: 'What is a key?', back: 'It names a row.' }, { front: 'What is an index?', back: 'It makes reading faster.' }] }, studyNotes: async (t: string) => { asked.push(t); return 'About keys.\n- A key names a row.' }
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); asked = []; planned = []
  store = new Store(db, clock); learning = new Learning(db, clock); work = new Study(db, store, clock); files = new Files(db, async () => [], dir, clock, false)
  const crm = new Crm(db, store, clock), cal = new CalendarStore(db, clock), mailStore = new MailStore(db, clock), content = new Content(db, new Web(), ai, () => {}, clock)
  const computer: any = { canControl: true, apps: () => [], files: async (_: string, q: string) => (/chapter/.test(q) ? [join(dir, 'chapter 3.txt')] : []), read: async () => 'A key names a row of a table. An index makes reading faster and writing slower than before.' }
  p = { store, crm, mailStore, calStore: cal, learning, study: work, content, ai, computer, files, agent: new Agent(db, { store, crm, mailStore, calStore: cal, content, today: () => p.today() }, clock), calendar: { setup: () => ({ calendars: [] }) }, mail: {}, search: () => [], today: () => ({ focus: [], planned: false, reviewed: false, posts: [], ready: [], news: [], learning: { due: 0, studying: null, topics: 0 } }) } as unknown as Parts
  a = new Assistant(db, p, () => {}, clock, async () => {})
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const ask = async (t: string) => (await a.ask(t)).message.text

describe('what is meant', () => {
  it.each([
    ['Add an assignment database essay due Friday 5pm', { do: 'add', kind: 'assignment', text: 'database essay due Friday 5pm' }], ['I have a maths exam on Friday at 10', { do: 'add', kind: 'exam', course: 'maths' }], ['Add an exam called Databases final on 12 January', { do: 'add', kind: 'exam' }], ['I have homework for physics due tomorrow', { do: 'add', kind: 'assignment' }],
    ['What homework do I have?', { do: 'due', kind: 'assignment' }], ['What assignments are due this week?', { do: 'due', kind: 'assignment', when: 'this week' }], ['Show my exams', { do: 'due', kind: 'exam' }], ['When is my maths exam?', { do: 'when', name: 'maths exam' }], ['When is the database essay due?', { do: 'when', name: 'database essay' }],
    ['I submitted the database essay', { do: 'done' }], ['I handed in my physics homework', { do: 'done' }], ['I got 78 in the database exam', { do: 'grade', grade: 78, of: 100 }], ['I got 34 out of 40 for the maths quiz', { do: 'grade', grade: 34, of: 40 }],
    ['What grade do I need in databases?', { do: 'standing', course: 'databases' }], ["What's my average in maths?", { do: 'standing', course: 'maths' }], ['I want 80 percent in databases', { do: 'target', grade: 80 }],
    ['Break the database essay into steps', { do: 'steps', name: 'database essay' }], ['Plan my revision for the maths exam', { do: 'steps', name: 'maths exam' }], ['Make flashcards from chapter 3.pdf', { do: 'cards', from: 'chapter 3.pdf' }], ['Make practice questions from my notes for databases', { do: 'cards', from: 'notes', course: 'databases' }], ['Write study notes from lecture 4.pdf', { do: 'notes', from: 'lecture 4.pdf' }]
  ] as [string, object][])('%s', (t, args) => expect(quick(t, now)).toMatchObject({ tool: 'study', args }))
  it.each(['I have a meeting with Nadia about the exam on Friday', 'I have a blood test on Friday', 'Remind me to book the exam on Friday', 'I got 40 dollars from Rahim', 'When is my next meeting?', 'Add a task: send the exam list to Nadia', 'I have finished', 'What is due this week?', 'I have no exam on Friday', 'Add a course called Databases', 'Nadia has an IELTS exam on Friday', 'Rahim got 78 in the exam'])('leaves alone: %s', (t) => expect((quick(t, now) as any)?.tool).not.toBe('study'))
  it('reads how much something counts', () => { expect(weightIn('Database essay due Friday, worth 20 percent of the grade')).toEqual({ rest: 'Database essay due Friday', weight: 20 }); expect(weightIn('Essay (30%)')).toEqual({ rest: 'Essay', weight: 30 }); expect(weightIn('Essay')).toEqual({ rest: 'Essay', weight: null }) })
})

describe('marks and days', () => {
  it('says what is still needed', () => {
    expect(standing([{ weight: 40, grade: 70 }, { weight: 60, grade: null }], 80)).toMatchObject({ average: 70, graded: 40, need: expect.closeTo(86.67, 1) })
    expect(standing([{ weight: 50, grade: 40 }], 80).need).toBe(120); expect(standing([{ weight: 90, grade: 100 }], 80).need).toBe(0); expect(standing([{ weight: 100, grade: 60 }], 80).need).toBe(null)
    expect(standing([{ weight: null, grade: 60 }, { weight: null, grade: 80 }], 90)).toEqual({ average: 70, graded: 0, need: null }); expect(standing([], 90)).toEqual({ average: null, graded: 0, need: 90 })
  })
  it('spreads steps up to the day before', () => {
    expect(spread(['a', 'b', 'c'], '2026-12-17', '2026-12-24').map((x) => x.dueDate)).toEqual(['2026-12-19', '2026-12-21', '2026-12-23'])
    expect(spread(['a', 'b'], '2026-12-17', '2026-12-18').map((x) => x.dueDate)).toEqual(['2026-12-17', '2026-12-17']); expect(spread(['a'], '2026-12-17', '2026-12-10')[0]!.dueDate).toBe('2026-12-17'); expect(spread(['a'], '2026-12-17', null)[0]!.dueDate).toBe(null)
  })
})

describe('assignments', () => {
  it('have a task that stays the same thing', () => {
    const t = learning.save({ name: 'Databases' }), w = work.save({ topicId: t, title: 'Essay', dueDate: '2026-12-20', dueTime: '17:00', weight: 30 }), task = work.get(w)!.taskId!
    expect(store.getTask(task)).toMatchObject({ title: 'Essay (Databases)', dueDate: '2026-12-20', dueTime: '17:00' })
    work.save({ id: w, title: 'Long essay', dueDate: '2026-12-22' }); expect(store.getTask(task)).toMatchObject({ title: 'Long essay (Databases)', dueDate: '2026-12-22', dueTime: '17:00' })
    store.updateTask(task, { dueDate: '2026-12-23' }); expect(work.get(w)!.dueDate).toBe('2026-12-23')
    store.setTaskDone(task, true); expect(work.get(w)!.doneAt).toBeTruthy(); work.save({ id: w, done: false }); expect(store.getTask(task)!.completedAt).toBe(null)
    work.save({ id: w, grade: 80 }); expect(work.get(w)).toMatchObject({ grade: 80, doneAt: expect.any(String) }); expect(() => work.save({ id: w, grade: 101 })).toThrow('0 to 100')
    const steps = work.addSteps(w, [{ title: 'Read', dueDate: '2026-12-18' }]); expect(work.get(w)!.steps).toMatchObject([{ title: 'Read (Long essay)', done: false }])
    work.save({ id: w, done: false }); expect(store.getTask(steps[0]!)!.completedAt).toBe(null); store.setTaskDone(task, true); expect(store.getTask(steps[0]!)!.completedAt).toBeTruthy(); store.setTaskDone(task, false); expect(store.getTask(steps[0]!)!.completedAt).toBe(null)
    work.remove(w); expect(store.getTask(steps[0]!)).toBe(null); expect(work.list()).toEqual([]); work.restore(w); expect(work.get(w)!.steps).toHaveLength(1)
  })
  it('go and come back with their course', () => {
    const t = learning.save({ name: 'Databases', target: 80 }), w = work.save({ topicId: t, title: 'Essay', dueDate: '2026-12-20' }), task = work.get(w)!.taskId!
    learning.remove(t); expect(store.getTask(task)).toBe(null); expect(work.list()).toEqual([]); learning.restore(t); expect(store.getTask(task)).toBeTruthy(); expect(learning.get(t)!.target).toBe(80)
    learning.save({ id: t, target: null }); expect(learning.get(t)!.target).toBe(null)
  })
  it('keeps the day of a question that is practised early', () => {
    const t = learning.save({ name: 'Databases' }), c = learning.saveCard({ topicId: t, front: 'a', back: 'b' }), due = learning.get(t)!.recall[0]!.due
    expect(learning.queue()).toEqual([]); expect(learning.queue(t)).toHaveLength(1); learning.grade(c, 'good'); expect(learning.get(t)!.recall[0]!.due).toBe(due); learning.grade(c, 'again'); expect(learning.queue()).toHaveLength(1)
  })
})

describe('by voice', () => {
  it('adds an exam with its course, and takes it back', async () => {
    expect(await ask('I have a maths exam on Friday at 10')).toContain('exam "Maths exam"')
    expect(learning.home().topics[0]!.name).toBe('Maths'); expect(work.list()[0]).toMatchObject({ kind: 'exam', title: 'Maths exam', dueDate: '2026-12-18', dueTime: '10:00' })
    expect(await ask('When is my maths exam?')).toMatch(/tomorrow at 10:00/); expect(await ask('What exams do I have?')).toContain('Maths exam')
  })
  it('undoes', async () => { await ask('I have a maths exam on Friday at 10'); await ask('undo'); expect(work.list()).toEqual([]); expect(store.listTasks('open')).toEqual([]) })
  it('asks for the course when that is not clear', async () => {
    expect(await ask('Add an assignment essay due Friday')).toContain('Add a course first'); learning.save({ name: 'Databases' }); learning.save({ name: 'Physics' })
    expect(await ask('Add an assignment essay due Friday')).toContain('For which course'); expect(await ask('Add an assignment essay for Physics due 5 January 5pm worth 20 percent')).toContain('Added')
    expect(work.list()[0]).toMatchObject({ topic: 'Physics', title: 'Essay', dueDate: '2027-01-05', dueTime: '17:00', weight: 20 })
  })
  it('keeps marks and says what is needed', async () => {
    const t = learning.save({ name: 'Databases' }); work.save({ topicId: t, title: 'Essay', weight: 40, dueDate: '2026-12-18' }); work.save({ topicId: t, kind: 'exam', title: 'Final', weight: 60, dueDate: '2027-01-10' })
    expect(await ask('I got 28 out of 40 for the essay')).toContain('average in Databases is 70%, with 40% of the course marked'); expect(await ask('I want 80 percent in databases')).toContain('you need 86.7%')
    await ask('undo'); expect(learning.get(t)!.target).toBe(null); expect(await ask('What assignments are due this week?')).toContain('no open assignment')
    expect(await ask('What exams do I have?')).toContain('Final')
  })
  it('breaks work into steps, also without an AI', async () => {
    const t = learning.save({ name: 'Databases' }), w = work.save({ topicId: t, title: 'Essay', dueDate: '2026-12-24' })
    expect(await ask('Break the essay into steps')).toContain('6 steps'); expect(work.get(w)!.steps).toHaveLength(6); expect(work.get(w)!.steps.every((s) => s.dueDate! < '2026-12-24')).toBe(true)
    expect(await ask('Break the essay into steps')).toContain('already has steps'); await ask('I submitted the essay'); expect(work.get(w)!.doneAt).toBeTruthy()
  })
  it('makes questions from notes and asks them', async () => {
    const t = learning.save({ name: 'Databases', notes: 'A key names a row of a table. An index makes reading faster.' })
    expect(await ask('Make flashcards from my notes')).toContain('Made 2 practice questions'); expect(asked[0]).toContain('A key names')
    expect(await ask('Quiz me on databases')).toContain('What is a key?'); expect(await ask('It names a row')).toContain('Did you know it?'); expect(await ask('no')).toContain('What is an index?')
    await ask('hm'); expect(await ask('yes')).toContain('What is a key?'); await ask('hm'); expect(await ask('yes')).toContain('all of them')
    expect(await ask('Quiz me on history')).not.toContain('key'); expect(learning.get(t)!.recall).toHaveLength(2)
  })
  it('writes study notes from a file', async () => {
    mkdirSync(join(dir, 'Documents')); writeFileSync(join(dir, 'Documents', 'chapter 3.txt'), 'x'); learning.save({ name: 'Databases' })
    expect(await ask('Write study notes from chapter 3.txt')).toContain('Wrote study notes'); expect(store.listNotes()[0]).toMatchObject({ title: 'Study notes: chapter 3', tags: ['databases'] })
  })
})

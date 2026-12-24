import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toDay } from '@shared/dates'
import { comfort, mood, natural, pace, personal } from '@shared/warmth'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import { Ai } from '../src/main/services/ai'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Habits } from '../src/main/services/habits'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
import { Web } from '../src/main/services/web'

// Every name here is invented.
let dir: string, db: Db, p: Parts & { habits: Habits }, a: Assistant, now: Date, did: string[], related: string, real: boolean
const open = () => {
  const clock = () => now, store = new Store(db, clock), crm = new Crm(db, store, clock), mailStore = new MailStore(db, clock), calStore = new CalendarStore(db, clock), habits = new Habits(db, { store, crm, mailStore, calStore }, clock), log = async (s: string) => { did.push(s) }
  const ai = (real ? new Ai(() => 'auto') : { prepare: async () => {}, chat: async () => { throw new Error('Ollama is not running on this computer') }, related: async () => related, pick: async () => [] }) as unknown as Parts['ai']
  const content = new Content(db, new Web(), ai, () => {}, clock), calendar = { setup: () => ({ calendars: calStore.calendars() }), save: async (e: any) => calStore.putLocal(e, calStore.newId(), null), remove: async (id: string) => calStore.remove(id) } as unknown as Parts['calendar']
  const computer = { canControl: true, apps: () => [{ name: 'Calculator', path: '/a/Calculator.app' }, { name: 'Safari', path: '/a/Safari.app' }], open: (x: string) => log(`open ${x}`), openUrl: (x: string) => log(`url ${x}`), volume: async () => ({ level: 1, muted: false }) } as unknown as Parts['computer']
  const today = () => ({ attention: [], focus: [], doneToday: store.listTasks('done').filter((t) => t.completedAt && toDay(new Date(t.completedAt)) === toDay(now)), isEmpty: false }) as unknown as ReturnType<Parts['today']>, agent = new Agent(db, { store, crm, mailStore, calStore, content, today, habits }, clock)
  p = { habits, agent, store, crm, mailStore, calStore, calendar, learning: new Learning(db, clock), content, ai, computer, mail: {} as Parts['mail'], search: (q) => store.search(q), today }
  a = new Assistant(db, p, () => {}, clock, async () => {}); a.called = 'Maya'
  mailStore.setSetting('style', 'human')
}
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); now = new Date(2026, 11, 14, 9, 0); did = []; related = ''; real = false; open() })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const say = async (t: string, minutes = 1) => { now = new Date(now.getTime() + minutes * 60_000); return (await a.ask(t)).message }
const tasks = () => p.store.listTasks('open').map((t) => t.title), waits = (m: { acts: { state: string }[] }) => m.acts.filter((x) => x.state === 'waiting').length

describe('talking like a person', () => {
  it('opens the calendar and offers to plan the tasks of today', async () => {
    for (const t of ['Call the school', 'Write the report']) p.store.createTask({ title: t, dueDate: toDay(now) })
    const m = await say('open my calendar'); expect(m.text).not.toMatch(/^Opened/); expect(m.text).toMatch(/calendar.*You have 2 tasks for today\. Shall I put them into a plan for you\?$/i); expect(m.acts[1]).toMatchObject({ state: 'waiting', idea: true })
    expect((await say('yes')).text).toMatch(/Planned your day: .*(?:good plan|do this)/); expect(p.agent.blocks().length).toBe(2)
    // Not the same question again.
    expect((await say('open my calendar')).text).not.toMatch(/Shall I/)
  })
  it('searches at once and has an idea for a better search', async () => {
    related = 'cheap camera for YouTube beginners'; const m = await say('search Google for best camera'); expect(did[0]).toMatch(/google.*camera/); expect(m.text).toMatch(/You could also try "cheap camera for YouTube beginners"\. Shall I search for that too\?$/)
    await say('yes'); expect(did[1]).toMatch(/beginners/)
  })
  it('takes a no lightly, and stops asking when it is never wanted', async () => {
    let asked = 0
    for (let i = 0; i < 6; i++) { const m = await say(`add a task to buy thing ${i}`, 60); if (/Shall I put it down for tomorrow/.test(m.text)) { asked++; expect((await say('no')).text).toMatch(/No problem|leave it|no worries/) } }
    expect(asked).toBe(3)
  })
  it('praises what was done, with what comes next', async () => {
    for (const t of ['Call the school', 'Write the report', 'Pay the rent', 'Buy ink']) p.store.createTask({ title: t, dueDate: toDay(now) })
    const m = await say('mark call the school as done'); expect(m.text).toMatch(/"Call the school"/); expect(m.text).toMatch(/Next would be ".+"\. Do you want to start on it now\?$/)
    await say('mark pay the rent as done'); expect((await say('mark buy ink as done')).text).toMatch(/That's 3 today/)
  })
  it('keeps quick controls short, and results as they are', async () => { expect((await say('set the volume to 30')).text).not.toMatch(/Got it|Sure/); expect(natural('weather', 'In Dhaka it is 28 degrees', 0)).toBeNull(); expect(natural('timer', 'The stopwatch stopped at 1 minute', 0)).toBeNull() })
  it('never drops or changes a fact', () => { for (let n = 0; n < 6; n++) for (const [tool, t, must] of [['add_task', 'Added the task "Call Rahim", tomorrow at 4:00 PM', ['Call Rahim', 'tomorrow at 4:00 PM']], ['add_event', 'Added to the calendar: "Team meeting", Friday at 3:00 PM for 30 minutes', ['Team meeting', 'Friday at 3:00 PM', '30 minutes']], ['move_person', 'Moved Nadia Khan from Enquiry to Offer', ['Nadia Khan', 'Enquiry', 'Offer']]] as const) for (const w of must) expect(natural(tool, t, n)).toContain(w) })
  it('gives no ideas in focus time, or when hints are off', async () => { p.habits.setFocus(new Date(2026, 11, 14, 12).toISOString()); expect(waits(await say('add a task to buy ink'))).toBe(0); p.habits.setFocus(''); p.mailStore.setSetting('hints', 'off'); expect(waits(await say('add a task to buy paper'))).toBe(0) })
  it('leaves the other characters as they were', async () => { p.mailStore.setSetting('style', 'plain'); expect((await say('add a task to buy ink')).text).toBe('Added the task "Buy ink".') })
  it('undoes what was done, not the idea', async () => { await say('add a task to buy ink'); await say('undo'); expect(tasks()).toEqual([]) })
})
describe('feelings', () => {
  it.each([['motivate me', 'motivate'], ['Give me some motivation', 'motivate'], ["I'm so tired", 'tired'], ['I feel overwhelmed', 'stress'], ['I am sad', 'sad'], ['I had a really bad day', 'sad'], ['I passed!', 'happy'], ['good night Maya', 'night'], ['you are great', 'praise'], ['are you a real person?', 'self'], ['what is your name?', 'name'], ["I'm good, thanks", 'fine'], ['I want to die', 'crisis'],
    ['I am worried about the visa of my student', null], ['I am sad because my video got no views', null], ['good morning', null], ['great, add a task', null], ['I am starting on the report', null], ['open the happy folder', null], ['call the tired man', null]])('%s', (s, want) => expect(mood(s)).toBe(want))
  it('encourages with what is true', async () => {
    const t = p.store.createTask({ title: 'Call the school', dueDate: toDay(now) }); p.store.createTask({ title: 'Write the report', dueDate: toDay(now) }); p.store.setTaskDone(t.id, true)
    const m = await say('motivate me'); expect(m.text).toMatch(/You've already finished "Call the school" today/); expect(m.text).toMatch(/start with "Write the report"/)
    for (let n = 0; n < 4; n++) expect(comfort('motivate', { name: '', me: 'Maya', done: [], left: 0, first: '', goal: null, late: 0 }, n).text).not.toMatch(/already/)
  })
  it.each([['My father is in hospital', 'hard'], ["I am worried about Nadia's visa interview tomorrow", 'hard'], ['I got the scholarship I wanted so much!', 'glad'], ['আমি আজকে খুব ক্লান্ত', 'hard'], ['remind me to call the hospital', null], ['add a task: my father is in hospital', null], ['is my father in hospital?', null], ['My accountant is Farhana', null], ['I spoke with Nadia, she failed the test and I have to call her on Friday', null]])('news: %s', (s, want) => expect(personal(s)).toBe(want))
  it('listens first, also without the AI', async () => { const m = await say('My father is in hospital'); expect(m.text).toMatch(/really sorry/); expect(p.agent.memories()).toEqual([]) })
  it('says "your", not "the user\'s"', () => expect(natural('remember', "I will remember: The user's fee is 50 dollars and the user is in Dhaka", 0)).toMatch(/your fee is 50 dollars and you are in Dhaka/))
  it('takes somebody in need seriously', async () => { for (const s of ['human', 'plain']) { p.mailStore.setSetting('style', s); const t = (await say('I want to kill myself')).text; expect(t).toMatch(/emergency number/); expect(t).toMatch(/findahelpline/) } })
  it('knows its name and is honest about what it is', async () => { expect((await say('who are you?')).text).toMatch(/I'm Maya/); expect((await say('are you human?')).text).toMatch(/I'm an AI/); expect((await say('Thanks, Maya!')).text).toMatch(/Anytime|welcome|Happy to help|Of course/) })
  it('says sad things slower', () => { expect(pace("I'm sorry to hear that.")).toBeLessThan(1); expect(pace('Nice work!')).toBeGreaterThan(1); expect(pace('You have two tasks.')).toBe(1) })
})
it.skipIf(!process.env.TALK)('talks with the real AI', async () => {
  real = true; open(); p.store.createTask({ title: 'Write the script for the video', dueDate: toDay(now) })
  for (const t of ["I am worried about Nadia's visa interview tomorrow", 'I am sad because my video got only 20 views', 'I got the scholarship I wanted so much!', 'My father is in hospital', 'আমি আজকে খুব ক্লান্ত', 'Do you think I can finish university and run a business at the same time?', 'tell me a joke', 'search Google for best microphone for youtube', 'open my calendar']) { const s = Date.now(), m = await say(t); appendFileSync(process.env.TALK!, `${((Date.now() - s) / 1000).toFixed(1)}s ${t}\n   => ${m.text}\n`) }
}, 120_000)

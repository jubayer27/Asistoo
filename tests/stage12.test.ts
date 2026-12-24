import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toDay } from '@shared/dates'
import { lengthOf } from '@shared/habits'
import { asks, pieces, points } from '@shared/plan'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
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
let dir: string, db: Db, p: Parts & { habits: Habits }, a: Assistant, now: Date, did: string[], ask: string[], answer: string, facts: number[]
const open = () => {
  const clock = () => now, store = new Store(db, clock), crm = new Crm(db, store, clock), mailStore = new MailStore(db, clock), calStore = new CalendarStore(db, clock), habits = new Habits(db, { store, crm, mailStore, calStore }, clock), log = async (s: string) => { did.push(s) }
  const ai = { prepare: async () => {}, chat: async (m: { content: string }[]) => { ask.push(m.at(-1)!.content); if (!answer) throw new Error('Ollama is not running on this computer'); return { role: 'assistant', content: answer } }, see: async (q: string, _i: string, w: string) => { ask.push(`${q}|${w}`); return 'The app has no connection to its server.' }, pick: async () => facts, guide: async () => [{ what: 'Choose the stand', how: 'Near the door is best.' }, { what: 'Print the brochures', how: '' }, { what: 'Pack the banner', how: '' }] } as unknown as Parts['ai']
  const content = new Content(db, new Web(), ai, () => {}, clock), calendar = { setup: () => ({ calendars: calStore.calendars() }), save: async (e: any) => calStore.putLocal(e, calStore.newId(), null), remove: async (id: string) => calStore.remove(id) } as unknown as Parts['calendar']
  const computer = { canControl: true, apps: () => [{ name: 'Spotify', path: '/a/Spotify.app' }, { name: 'WhatsApp', path: '/a/WhatsApp.app' }], open: (x: string) => log(`open ${x}`), openUrl: (x: string) => log(`url ${x}`), look: async () => { did.push('look'); return { image: 'x', words: [{ text: 'Error 1009', x: 0.5, y: 0.5 }, { text: 'Export file', x: 0.9, y: 0.05 }] } } } as unknown as Parts['computer']
  const today = () => ({ attention: [], focus: [], doneToday: [], isEmpty: false }) as unknown as ReturnType<Parts['today']>, agent = new Agent(db, { store, crm, mailStore, calStore, content, today, habits }, clock)
  p = { habits, agent, store, crm, mailStore, calStore, calendar, learning: new Learning(db, clock), content, ai, computer, mail: {} as Parts['mail'], search: (q) => store.search(q), today }
  a = new Assistant(db, p, () => {}, clock, async () => {})
}
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); now = new Date(2026, 11, 14, 8, 0); did = []; ask = []; answer = ''; facts = []; open() })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const say = async (t: string, minutes = 1) => { now = new Date(now.getTime() + minutes * 60_000); return (await a.ask(t)).message }
const at = (day: number, h: number, m = 0) => { now = new Date(2026, 11, day, h, m) }
const tasks = () => p.store.listTasks('open').map((t) => t.title)
const meeting = (title: string, day: number, h: number, minutes = 60, personIds: string[] = []) => p.calStore.putLocal({ calendarId: p.calStore.calendars()[0]!.id, title, start: new Date(2026, 11, day, h).toISOString(), end: new Date(2026, 11, day, h, minutes).toISOString(), allDay: false, repeat: 'none', repeatUntil: null, location: '', about: '', busy: true, guests: [], personIds, meet: false, notify: false }, p.calStore.newId(), null)
const person = (name: string, line: string) => p.crm.createCard({ pipelineId: line, person: { name } })

describe('learning how the user works', () => {
  /** Two weeks in which everything takes longer than one would guess, and the hard work gets done from ten to twelve. */
  const TRUE: Record<string, number> = { Call: 35, Write: 80, Send: 10 }, names = ['Call the school', 'Write the report', 'Send the list', 'Write the post', 'Call the bank', 'Write the plan']
  const live = (day: number) => {
    at(day, 9); const ids = names.map((n) => p.store.createTask({ title: `${n} ${day}`, dueDate: toDay(now) }).id), plan = p.agent.plan(), today = toDay(now)
    p.agent.save(today, plan.blocks)
    let clock = 9 * 60, off = 0, done = 0
    for (const b of plan.blocks) { const start = Math.max(clock, Number(b.start.slice(0, 2)) * 60 + Number(b.start.slice(3))), took = TRUE[b.title.split(' ')[0]!]!, end = start + took; if (end > 15 * 60) break; at(day, 0, end); p.store.setTaskDone(b.taskId!, true); off += Math.abs(end - (Number(b.end.slice(0, 2)) * 60 + Number(b.end.slice(3)))); clock = end; done++ }
    const planned = plan.blocks.length
    for (const id of ids) if (p.store.getTask(id)?.completedAt === null) p.store.deleteTask(id)
    return { miss: off / Math.max(1, done), kept: done / planned }
  }
  it('makes day plans that come closer to what really happens after two weeks', () => {
    const days = [14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 28, 29], r = days.map((d) => { const x = live(d); at(d, 23); p.habits.observe(); return x })
    const part = (l: typeof r, k: 'miss' | 'kept') => l.reduce((n, x) => n + x[k], 0) / l.length
    process.stderr.write(['Minutes beside the plan:', part(r.slice(0, 3), 'miss').toFixed(0), '->', part(r.slice(-3), 'miss').toFixed(0), '| kept:', part(r.slice(0, 3), 'kept').toFixed(2), '->', part(r.slice(-3), 'kept').toFixed(2)].join(' ') + '\n')
    expect(part(r.slice(-3), 'miss')).toBeLessThan(part(r.slice(0, 3), 'miss') * 0.6); expect(part(r.slice(-3), 'kept')).toBeGreaterThanOrEqual(part(r.slice(0, 3), 'kept'))
    expect(lengthOf('Call Nadia', p.habits.work()).minutes).toBeGreaterThanOrEqual(30)
    at(30, 9); expect(p.habits.seen().map((x) => x.key)).toContain('long:call'); p.habits.setSeen('long:call', false); expect(p.habits.minutes('Call Nadia')).toBe(15)
    p.habits.setOn(false); expect(p.habits.work()).toEqual([]); p.habits.observe(); expect(p.habits.work()).toEqual([])
  })
  it('measures a task that was started by saying so', async () => {
    p.store.createTask({ title: 'Check the visa form' }); expect((await say('I am starting on the visa form')).text).toMatch(/Started "Check the visa form"/)
    await say('done with the visa form', 42); p.habits.observe(); expect(p.habits.work()).toMatchObject([{ title: 'Check the visa form', minutes: 42 }])
  })
  it('knows what usually follows, offers it, and says what is coming', async () => {
    const line = p.crm.createPipeline('students'), l = p.crm.listPipelines()[0]!, offer = l.stages.find((s) => /offer/i.test(s.name)) ?? l.stages[1]!
    for (const [i, n] of ['Rahim Uddin', 'Nadia Khan', 'Omar Faruk'].entries()) { at(14 + i, 10); const c = person(n, line); p.crm.moveCard(c, offer.id); at(14 + i, 10, 20); p.store.createTask({ title: `Send ${n.split(' ')[0]} the visa list`, dueDate: toDay(now), cardId: c }); p.store.createTask({ title: `Book a call with ${n}`, cardId: c }) }
    at(18, 9); const c = person('Lina Das', line)
    const m = await say(`move Lina to ${offer.name}`)
    expect(m.text).toMatch(/You usually do more.*visa list/); await say('yes'); expect(p.store.tasksForCard(c).map((t) => t.title).sort()).toEqual(['Book a call with Lina Das', 'Send Lina Das the visa list'])
    const other = person('Mina Roy', line); p.crm.moveCard(other, offer.id); expect(p.agent.offers().find((o) => o.key.startsWith(`flow:${other}`))?.why).toMatch(/For [34] of [45] people/)
    p.crm.saveField({ pipelineId: l.id, name: 'Passport expiry', type: 'date', options: [], onCard: false, remind: '' }); const f = p.crm.listPipelines()[0]!.fields.find((x) => x.name === 'Passport expiry')!
    p.crm.setValue(other, f.id, '2027-01-20'); expect(p.agent.offers().some((o) => o.key.startsWith(`expires:${other}`))).toBe(true)
  })
  it('speaks up rarely, never at a bad time, and learns what is not wanted', () => {
    const o = (key: string, score: number) => ({ key, score, text: key, why: '', button: '', go: null, act: null }), l = [o('expires:1', 92), o('reply:1', 80), o('reply:2', 79), o('silent:1', 76), o('next:1', 75)]
    at(14, 7); expect(p.habits.hint(l)).toBeNull(); at(14, 22); expect(p.habits.hint(l)).toBeNull()
    at(14, 10); meeting('Call', 14, 10); expect(p.habits.hint(l)).toBeNull()
    at(14, 12); p.habits.setFocus(new Date(2026, 11, 14, 13).toISOString()); expect(p.habits.hint(l)).toBeNull()
    const told = [13, 13, 14, 15, 16, 17].map((h) => { at(14, h, 5); return p.habits.hint(l)?.key }); expect(told.filter(Boolean)).toEqual(['expires:1', 'reply:1', 'reply:2'])
    for (let i = 0; i < 3; i++) p.habits.record(`reply:${i}`, 'dismissed'); expect(p.habits.weigh(l).map((x) => x.key)).toEqual(['expires:1', 'silent:1', 'next:1'])
    for (let i = 0; i < 3; i++) p.habits.record(`next:${i}`, 'used'); expect(p.habits.weigh(l).find((x) => x.key === 'next:1')!.score).toBe(83)
    p.mailStore.setSetting('hints', 'off'); at(15, 10); expect(p.habits.hint(l)).toBeNull()
  })
  it('gives more of the hints that are used and fewer of the others', () => {
    // A made-up user who finds two kinds useful and waves three others away.
    const useful = ['expires', 'reply'], kinds = ['expires', 'reply', 'silent', 'next', 'slip'], r: boolean[][] = []
    for (let d = 0; d < 14; d++) { const day: boolean[] = []; for (let h = 9; h < 18; h++) { at(14 + d, h, 5); const x = p.habits.hint(p.habits.weigh(kinds.map((k, i) => ({ key: `${k}:${d}`, score: 84 - i, text: k, why: '', button: '', go: null, act: null }))).sort((a, b) => b.score - a.score)); if (!x) continue; const good = useful.includes(x.key.split(':')[0]!); p.habits.record(x.key, good ? 'used' : 'dismissed'); day.push(good) } r.push(day) }
    const share = (l: boolean[][]) => l.flat().filter(Boolean).length / Math.max(1, l.flat().length); process.stderr.write(['Hints used:', share(r.slice(0, 4)).toFixed(2), '->', share(r.slice(-7)).toFixed(2), r.map((x) => x.length).join(' ')].join(' ') + '\n')
    expect(r.every((x) => x.length <= 3)).toBe(true); expect(r.slice(-7).flat().length).toBeGreaterThan(5); expect(share(r.slice(-7))).toBeGreaterThan(0.5); expect(share(r)).toBeGreaterThan(0.5)
  })
  it('sets focus time by voice', async () => { expect((await say('focus time for an hour')).text).toMatch(/until 9:01 AM/i); expect(p.habits.focusUntil()).not.toBe(''); await say('end focus time'); expect(p.habits.focusUntil()).toBe(''); expect((await say('leave me alone until 4 pm')).text).toMatch(/4:00 PM/) })
})
describe('leading through a preparation', () => {
  it('prepares a meeting, stops, goes on after a restart and keeps the answers', async () => {
    const line = p.crm.createPipeline('students'), c = p.crm.getCard(person('Karim Sample', line))!; meeting('Partner meeting', 16, 14, 60, [c.person.id])
    const first = (await say('help me prepare the partner meeting')).text; expect(first).toMatch(/5 steps|6 steps/); expect(first).toMatch(/Karim Sample/)
    expect((await say('done')).text).toMatch(/What do you want to have reached/); expect((await say('done')).text).toMatch(/Tell me in a few words/)
    expect((await say('An agreed commission of 12 percent')).text).toMatch(/Noted\. Third/); expect((await say('stop')).text).toMatch(/stop at step 3/)
    open(); expect((await say('where did we stop', 500)).text).toMatch(/We stopped at step 3 of .*Partner meeting/)
    expect((await say("what's left")).text).toMatch(/steps are left/); await say('Commission and the next intake'); await say('skip'); expect((await say('later')).text).toMatch(/Added the task "Get the papers/)
    const end = (await say('done')).text; expect(end).toMatch(/prepared, except for one step.*in a note/); expect(p.store.getNote(p.store.listNotes()[0]!.id)!.body).toMatch(/12 percent/)
  })
  it('asks the AI for other steps, and remembers them for the next time', async () => {
    expect((await say('guide me through the education fair')).text).toMatch(/3 steps.*Choose the stand/); expect((await say('how')).text).toMatch(/Near the door/); await say('done'); await say('skip it'); await say('done')
    expect((await say('help me prepare the education fair')).text).toMatch(/2 steps.*left out what you skipped/)
  })
})
describe('seeing the screen', () => {
  it('looks only when asked, finds a button and explains an error', async () => {
    expect((await say('where is the export button')).text).toMatch(/"Export file" is at the top right/); expect((await say('explain this error')).text).toMatch(/no connection/); expect(did).toEqual(['look', 'look']); expect(ask.at(-1)).toMatch(/Error 1009/)
    const r = db.prepare("SELECT outside FROM assistant_messages WHERE role = 'assistant' ORDER BY rowid DESC LIMIT 1").get() as { outside: number }; expect(r.outside).toBe(1)
  })
})
describe('several things and old facts', () => {
  it.each([
    ['Start a timer for 20 minutes, open Spotify, and add buying coffee to my tasks', 3], ['buy milk and call Rahim', 0], ['I need to book a hall, also tell me what is on my calendar tomorrow and after that open the calculator', 3],
    ['Whenever a student arrives, add a task and open WhatsApp', 0], ['remind me to buy ink and paper', 0], ['Add a task to print it and send it to Nadia', 0]
  ])('%s', (s, n) => expect(pieces(s)).toHaveLength(n))
  it('knows questions and words that point back', () => { expect(asks('tell me how many')).toBe(true); expect(points('ask him for it')).toBe(true); expect(points('note that the lift is broken')).toBe(false) })
  it('does what is clear, also without the AI, and says what is left', async () => {
    const m = await say('Open Spotify, add a task to buy coffee, and write something funny for my team'); expect(did).toEqual(['open /a/Spotify.app']); expect(tasks()).toEqual(['Buy coffee']); expect(m.text).toMatch(/For the rest I need the local AI.*funny/)
  })
  it('never drops a part without a word', async () => { const m = await say('Open Photoshop, open WhatsApp and add buying coffee to my tasks for tonight'); expect(m.text).toMatch(/Photoshop/); expect(did).toEqual(['open /a/WhatsApp.app']); expect(tasks()).toEqual(['Buying coffee']) })
  it('compares the result with the request once', async () => { answer = 'Fine.'; await say('Plan something nice for her, then write a poem about it and after that draft a speech for him'); expect(ask.at(-1)).toMatch(/Check your work.*\n1\. /) })
  it('tells the AI the old fact that fits', async () => {
    p.agent.remember('My passport is in the blue folder'); for (let i = 0; i < 70; i++) { now = new Date(now.getTime() + 1000); p.agent.remember(`Room ${i} of the building has a window to the garden and is used by the other team`) }
    answer = 'In the blue folder.'; await say('আমার পাসপোর্ট কোথায়?'); expect(ask[0]).toMatch(/blue folder/)
    ask = []; facts = [71]; answer = 'I could not find that.'; await say('Where is my travel document?'); expect(ask.at(-1)).toMatch(/Answer only from this.*blue folder/s)
  })
  it('moves somebody on without the AI', async () => { const l = p.crm.createPipeline('students'); person('Nadia Khan', l); expect((await say('Nadia should go to the next stage')).text).toMatch(/Moved Nadia Khan from Enquiry to Counselling/) })
  it('counts people without the AI', async () => {
    const l = p.crm.createPipeline('students'), line = p.crm.listPipelines()[0]!, c = p.crm.createCard({ pipelineId: l, person: { name: 'Nadia Khan', about: 'From Nepal' } }); person('Omar Faruk', l); p.crm.moveCard(c, line.stages.find((s) => s.name === 'Visa')!.id)
    expect((await say('how many people are in my contacts and who is from Nepal?')).text).toBe('You have 2 people: Nadia Khan, Omar Faruk. You have 1 person with "Nepal" in their details: Nadia Khan.')
    expect((await say('how many students are in the visa stage')).text).toBe('You have 1 student in the stage Visa: Nadia Khan.'); expect((await say('who is from Japan')).text).toMatch(/You have no people/); expect(ask).toEqual([])
  })
  it('finds a task by another form of the word', async () => { p.store.createTask({ title: 'Pay the rent' }); await say('mark paying the rent as done'); expect(tasks()).toEqual([]) })
})
describe('looking over its own work', () => {
  it('keeps corrections as tests and reports them when they would go wrong again', async () => {
    p.crm.createPipeline('students'); for (const n of ['Rahim Uddin', 'Rahima Khan']) person(n, p.crm.listPipelines()[0]!.id)
    await say('remind me to call Raheem tomorrow'); const r = await say('wrong person, I meant Rahima'); expect(r.text).toMatch(/Rahima Khan/)
    expect(a.review.test()).toEqual([]); await say('remind me to call Raheem on friday'); expect(tasks().filter((t) => /Rahima Khan/.test(t))).toHaveLength(2)
    db.prepare('DELETE FROM lessons').run(); expect(a.review.test()).toEqual(['remind me to call Raheem tomorrow']); expect(a.review.look()[0]!.key).toMatch(/^again:/)
  })
  it('asks about facts that are kept twice or may be over', () => {
    p.agent.remember('The partner fair is on 10 December 2026'); p.agent.remember('My accountant is Farhana Akter'); p.agent.remember('Farhana Akter is my accountant now'); at(20, 9)
    const l = a.review.look(); expect(l.map((c) => c.key.split(':')[0]).sort()).toEqual(['old', 'twin']); a.review.answer(l.find((c) => c.key.startsWith('old'))!.key, true); a.review.answer(l.find((c) => c.key.startsWith('twin'))!.key, false)
    expect(p.agent.memories()).toHaveLength(2); expect(a.review.look()).toEqual([])
  })
  it('gives an honest weekly report', async () => {
    const stat = db.prepare('INSERT INTO day_stats VALUES (?, ?, ?, ?, ?)'); stat.run('2026-12-03', 20, 4, 2, 0); stat.run('2026-12-12', 30, 1, 1, 3)
    expect((await say('what got better this week')).text).toMatch(/better than the week before: 7 instead of 30 percent.*skills 3 times/s)
  })
})

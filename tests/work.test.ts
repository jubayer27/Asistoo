import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Day } from '../src/main/services/day'
import { Learning } from '../src/main/services/learning'
import type { Incoming } from '../src/main/services/mail-client'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
import { Web } from '../src/main/services/web'
import { dateIn, startOf } from '@shared/work'

// Every name and address here is invented.
let dir: string, db: Db, p: Parts, a: Assistant, did: string[], sent: { to: string; body: string; threadId: string | null }[], now: Date, off: boolean, account: string, paper = '', files: string[] = []
const letter = (id: string, from: string, subject: string, text: string): Incoming => ({ uid: Number(id), messageId: `<${id}@x.example>`, refs: [], threadKey: null, from: { name: from, email: `${from.split(' ')[0]!.toLowerCase()}@x.example` }, replyTo: '', to: ['me@x.example'], cc: [], subject, date: new Date(now.getTime() - Number(id) * 3_600_000), text, seen: false, auto: false, invite: false, files: [] })
const open = () => {
  const clock = () => now, store = new Store(db, clock), crm = new Crm(db, store, clock), mailStore = new MailStore(db, clock), calStore = new CalendarStore(db, clock), learning = new Learning(db, clock), no = () => { if (off) throw new Error('Ollama is not running on this computer') }
  const ai = {
    chat: async () => { throw new Error('Ollama is not running on this computer') }, followUp: async (x: { name: string; wish: string }) => { no(); return `Hi ${x.name.split(' ')[0]}, how is it going? ${x.wish.slice(-60)}`.trim() },
    afterCall: async () => { no(); return { tasks: [{ title: 'Send Nadia the fee list', when: 'on friday' }, { title: 'Check the visa', when: 'on monday' }], received: ['Passport', 'References'], stage: 'Counselling' } },
    document: async () => ({ summary: 'An offer letter for Nadia Rahman from Example University', dates: [{ what: 'Accept the offer', date: '15 January 2027' }, { what: 'Pay the first instalment', date: '03/02/2027' }, { what: 'Invented', date: '9 May 2027' }, { what: 'Attend the open day', date: '1 December 2026' }] }),
    ideas: async () => [{ title: 'Five costs nobody mentions', angle: 'Money' }, { title: 'A day in Kuala Lumpur', angle: 'Life' }], write: async (what: string) => (what === 'titles' ? ['First title', 'Second title'] : [`The ${what} text.`])
  } as unknown as Parts['ai']
  const content = new Content(db, new Web(), ai, () => {}, clock), log = async (s: string) => { did.push(s) }
  const calendar = { setup: () => ({ calendars: calStore.calendars() }), save: async (e: any) => calStore.putLocal(e, calStore.newId(), null), remove: async (id: string) => calStore.remove(id) } as unknown as Parts['calendar']
  const computer = { canControl: true, apps: () => [{ name: 'Safari', path: '/a/Safari.app' }, { name: 'WhatsApp', path: '/a/WhatsApp.app' }, { name: 'Recorder', path: '/a/Recorder.app' }, { name: 'Notion', path: '/a/Notion.app' }], open: (x: string) => log(`open ${x}`), openUrl: (x: string) => log(`url ${x}`), quit: (x: string) => log(`quit ${x}`), volume: async (c: unknown) => { did.push(`volume ${c}`); return { level: 40, muted: false } }, files: async (w: string, n: string) => (w === 'last' ? files.slice(0, 1) : files.filter((f) => f.toLowerCase().includes(n.toLowerCase()))), read: async () => paper } as unknown as Parts['computer']
  const mail = { draft: async (_t: string, wish: string) => { no(); return /Change: /.test(wish) ? `Hello,\n\n${wish.match(/Change: (.+)/)![1]}` : `Hello,\n\n${wish}` }, send: async (d: any) => { sent.push(d); if (d.threadId) { mailStore.deleteDraft(d.threadId); mailStore.setHandled(d.threadId, true) } }, sender: () => account, archive: async (t: string) => { mailStore.markArchived(t) } } as unknown as Parts['mail']
  const day = new Day(db, store, calStore, learning, clock), agent = new Agent(db, { store, crm, mailStore, calStore, content, today: () => p.today() }, clock)
  p = { day, agent, store, crm, mailStore, calStore, calendar, learning, content, ai, computer, mail, search: (q) => [...store.search(q), ...calStore.search(q)], today: () => ({ attention: [], focus: [], doneToday: store.todayData().doneToday, isEmpty: false }) as unknown as ReturnType<Parts['today']> }
  a = new Assistant(db, p, () => {}, clock, async () => {})
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); did = []; sent = []; off = false; now = new Date(2026, 11, 17, 10, 0); files = []; paper = ''
  open()
  account = p.mailStore.addAccount({ email: 'me@x.example', name: 'Sam Sample', imapHost: 'a', imapPort: 1, smtpHost: 'b', smtpPort: 2 }, Buffer.from('x'))
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
/** Says something a minute later and gives the answer. */
const say = async (t: string, minutes = 1) => { now = new Date(now.getTime() + minutes * 60_000); return (await a.ask(t)).message }
const talk = async (t: string, minutes = 1) => (await say(t, minutes)).text
const students = () => { const id = p.crm.createPipeline('students'); return p.crm.listPipelines().find((x) => x.id === id)! }
const add = (name: string, more: object = {}) => { const l = p.crm.listPipelines()[0] ?? students(); return p.crm.createCard({ pipelineId: l.id, person: { name, ...more } }) }
const tasks = () => p.store.listTasks('open').map((t) => [t.title, t.dueDate, t.dueTime])

describe('emails by voice', () => {
  beforeEach(() => { p.mailStore.add(account, 'inbox', letter('1', 'Nadia Rahman', 'Meeting', 'Can we meet on Tuesday?'), false); p.mailStore.add(account, 'inbox', letter('2', 'Omar Faruk', 'Fees', 'What are the fees?'), false) })
  it('signs only once, also when the AI signs too', async () => {
    p.mail.draft = async () => 'Hi Nadia,\n\nTuesday is fine.\n\nBest,\n\nSam Sample'
    await talk('go through my emails'); await talk('Reply yes, Tuesday works'); await talk('send it')
    expect(sent[0]!.body).toBe('Hi Nadia,\n\nTuesday is fine.\n\nBest regards,\nSam Sample')
  })
  it('reads one after the other, and sends only after "send it"', async () => {
    expect(await talk('go through my emails')).toMatch(/1 of 2\. Nadia Rahman writes about Meeting.*Can we meet on Tuesday/)
    expect(await talk('Reply yes, Tuesday works')).toMatch(/To Nadia Rahman, nadia@x\.example:\n\nHello,\n\nyes, Tuesday works\n\nSay "send it"/)
    expect(await talk('yes')).toMatch(/Say "send it"/); expect(sent).toEqual([])
    expect(await talk('say at 3 in the afternoon')).toContain('3 in the afternoon'); expect(sent).toEqual([])
    expect(await talk('send it')).toMatch(/^Sent\. 2 of 2\. Omar Faruk writes about Fees/)
    expect(sent).toHaveLength(1); expect(sent[0]).toMatchObject({ to: 'nadia@x.example' }); expect(sent[0]!.body).toContain('3 in the afternoon')
    expect(await talk('later')).toBe('Those were all your emails.')
    expect(await talk('send it')).toMatch(/no message ready/); expect(sent).toHaveLength(1)
  })
  it('reads again what was changed on the screen in between', async () => {
    await talk('reply to Nadia that Tuesday works'); const t = p.mailStore.list({ box: 'reply' }).find((x) => x.name === 'Nadia Rahman')!
    p.mailStore.prepareReply(t.id, 'Something else entirely')
    expect(await talk('send it')).toMatch(/changed in between.*Something else entirely/s); expect(sent).toEqual([])
    expect(await talk('yes, send it')).toBe('Sent to Nadia Rahman.'); expect(sent[0]!.body).toMatch(/^Something else entirely/)
  })
  it('does not send what still has a gap', async () => { await talk('go through my emails'); await talk('reply exactly: The fee is [check: the amount]'); expect(await talk('send it')).toMatch(/missing/); expect(sent).toEqual([]) })
  it('marks as done, makes a task, stops, and does other things in between', async () => {
    await talk('go through my emails')
    expect(await talk('remind me to buy milk tomorrow')).toMatch(/Buy milk/i); expect(sent).toEqual([])
    expect(await talk('task for Friday')).toMatch(/Reply to Nadia.*2 of 2/s); expect(tasks()).toContainEqual(['Reply to Nadia Rahman about Meeting', '2026-12-18', null])
    expect(await talk('done')).toMatch(/Marked as done.*all your emails/s)
    expect(await talk('undo')).toMatch(/^Undone/); expect(p.mailStore.list({ box: 'reply' })).toHaveLength(2)
  })
  it('works without the AI, with the own words', async () => { off = true; await talk('read my emails'); expect(await talk('tell her that Tuesday is fine')).toMatch(/Hi Nadia,\n\nTuesday is fine\./) })
  it('stops', async () => { await talk('go through my emails'); expect(await talk('stop')).toMatch(/2 emails are left/); expect(a.work.active()).toBe(null) })
})
describe('follow-ups', () => {
  it('goes from one person to the next with a message ready', async () => {
    add('Nadia Rahman', { phone: '+601112345678' }); now = new Date(now.getTime() + 60_000); add('Omar Faruk', { email: 'omar@x.example' }); add('Lina Chowdhury')
    expect(await talk('do my follow-ups')).toMatch(/1 of 3\. Nadia Rahman, in Enquiry since today\. Still missing: Passport/)
    expect(await talk('WhatsApp')).toMatch(/opened WhatsApp with this message to Nadia/); expect(did.at(-1)).toMatch(/^url https:\/\/wa\.me\/601112345678\?text=Hi%20Nadia/)
    const r = await say('sent'); expect(r.text).toMatch(/2 of 3\. Omar Faruk/); expect(tasks()).toContainEqual(['Check if Nadia Rahman has answered', '2026-12-20', null])
    expect(await talk('email')).toMatch(/To Omar Faruk, omar@x\.example/); expect(sent).toEqual([])
    expect(await talk('send it')).toMatch(/^Sent\. 3 of 3\. Lina/); expect(sent[0]).toMatchObject({ to: 'omar@x.example', threadId: null })
    expect(await talk('call her tomorrow')).toMatch(/Call Lina Chowdhury.*That was everybody/s)
    expect(await talk('do my follow-ups')).toMatch(/Everybody .* next step/)
  })
})
describe('after a call', () => {
  it('writes it down, adds the tasks, ticks what arrived and asks before a stage that was not named', async () => {
    const id = add('Nadia Rahman')
    const r = await say('I spoke with Nadia, she sent the passport and I have to send the fee list on Friday')
    const c = p.crm.getCard(id)!
    expect(c.log[0]).toMatchObject({ kind: 'call' }); expect(c.log[0]!.text).toContain('She sent the passport')
    expect(tasks()).toContainEqual(['Send Nadia the fee list', '2026-12-18', null]); expect(tasks()).toContainEqual(['Check the visa', null, null])
    expect(c.checks.map((x) => [x.name, x.done])).toEqual([['Passport', true], ['Academic transcripts', false], ['English test result', false], ['Personal statement', false], ['References', false], ['Financial documents', false]])
    expect(c.stageId).toBe(p.crm.listPipelines()[0]!.stages[0]!.id); expect(r.text).toMatch(/Shall I do this\? Move Nadia Rahman from Enquiry to Counselling/)
    await talk('yes'); expect(p.crm.getCard(id)!.stageId).toBe(p.crm.listPipelines()[0]!.stages[1]!.id)
  })
  it('asks when nothing was told yet, and keeps the words without the AI', async () => { const id = add('Nadia Rahman'); off = true; expect(await talk('I had a call with Nadia')).toBe('What did you agree with Nadia Rahman?'); expect(await talk('She comes on Monday')).toMatch(/only wrote it down/); expect(p.crm.getCard(id)!.log[0]!.text).toBe('She comes on Monday') })
})
describe('content in one conversation', () => {
  it('goes from a subject to a planned post', async () => {
    expect(await talk('video ideas about studying in Malaysia')).toMatch(/One: Five costs.*Two: A day/s)
    expect(await talk('the second one')).toMatch(/A day in Kuala Lumpur/); const id = p.content.list()[0]!.id
    expect(await talk('titles')).toMatch(/One: First title/); await talk('number two'); expect(p.content.detail(id)!.title).toBe('Second title')
    expect(await talk('write the script')).toMatch(/script text.*saved/s); expect(p.content.detail(id)!.script).toBe('The script text.')
    expect(await talk('a LinkedIn post')).toMatch(/When should it go out/); expect(await talk('on LinkedIn next Monday at 9am')).toMatch(/Planned it for LinkedIn/)
    expect(p.content.detail(id)!.out).toMatchObject([{ platform: 'LinkedIn', text: 'The post text.', day: '2026-12-21', time: '09:00' }])
    await talk('undo'); expect(p.content.detail(id)!.out[0]!.day).toBe(null)
  })
})
describe('documents', () => {
  it('suggests only dates that stand in the document, and does nothing before a yes', async () => {
    add('Nadia Rahman'); files = ['/d/offer.pdf']; paper = 'Dear Nadia Rahman, please accept this offer by 15 January 2027. The first payment is due on 03/02/2027. Open day: 1 December 2026.'
    const r = await say('read my last download')
    expect(r.text).toMatch(/Accept the offer/); expect(r.text).not.toMatch(/Invented/); expect(r.text).toMatch(/Already over: Attend the open day/); expect(r.text).toMatch(/Check this date.*Pay the first instalment, 2027-02-03/)
    expect(r.acts.every((x) => x.state === 'waiting')).toBe(true); expect(tasks()).toEqual([])
    await talk('yes'); expect(tasks()).toContainEqual(['Accept the offer (Nadia Rahman)', '2027-01-15', null]); expect(p.store.listTasks('open').every((t) => t.card?.name === 'Nadia Rahman')).toBe(true)
  })
  it('says when there is nothing to read', async () => { files = ['/d/x.pdf']; expect(await talk('read my last download')).toMatch(/could not find any text/) })
  it.each([['15 January 2027', '2027-01-15', true], ['January 15, 2027', '2027-01-15', true], ['2027-01-15', '2027-01-15', true], ['25/01/2027', '2027-01-25', true], ['03/02/2027', '2027-02-03', false], ['1/25/2027', '2027-01-25', true], ['5 March', '2027-03-05', false], ['31 February 2027', null, false], ['soon', null, false]])('reads %s', (t, day, sure) => { const d = dateIn(t as string, new Date(2026, 11, 17)); expect(d?.day ?? null).toBe(day); if (d) expect(d.sure).toBe(sure) })
})
describe('the evening', () => {
  it('looks back, moves what is open, asks one thing and keeps the note', async () => {
    const t = p.store.createTask({ title: 'Pay the rent', dueDate: '2026-12-17' }); p.store.setTaskDone(p.store.createTask({ title: 'Call the bank', dueDate: '2026-12-17' }).id, true)
    expect(await talk('evening review')).toMatch(/You finished one task today: Call the bank\. "Pay the rent" is still open\. Shall I move it to tomorrow/)
    expect(await talk('yes')).toMatch(/Moved "Pay the rent" to tomorrow.*remember about today/s); expect(p.store.getTask(t.id)!.dueDate).toBe('2026-12-18')
    expect(await talk('the new form works well')).toMatch(/Noted\. Tomorrow you have one task/i); expect(p.day!.get()).toMatchObject({ note: 'The new form works well', reviewed: true })
  })
})
describe('what starts a round', () => {
  it('leaves other sentences alone', () => { for (const s of ['what emails do I have', 'open my emails', 'remind me to do my follow-ups', 'I have an idea for a video about food', 'I called the bank', 'read the news', 'plan my day', 'review the contract tomorrow']) expect(startOf(s), s).toBe(null) })
})

describe('corrections that stay', () => {
  const again = () => { db.close(); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); open() }
  it('puts a day right without learning that Thursday means Friday', async () => {
    await talk('remind me to call the bank on Saturday at 4pm'); expect(await talk('No, I meant Friday')).toMatch(/Call the bank/); expect(tasks()).toEqual([['Call the bank', '2026-12-18', '16:00']]); expect(a.learner.lessons()).toEqual([])
  })
  it('learns what a loose time means, also after a restart', async () => {
    await talk('remind me to clean the desk next week'); const first = tasks()[0]![1]!
    expect(await talk('wrong day, I meant 23 December')).toMatch(/I will remember/); expect(tasks()).toEqual([['Clean the desk', '2026-12-23', null]]); expect(first).not.toBe('2026-12-23')
    again(); await talk('remind me to water the plants next week'); expect(tasks()).toContainEqual(['Water the plants', '2026-12-23', null])
  })
  it('learns which person a name means', async () => {
    students(); add('Rahim Uddin', { phone: '+601112345671' }); add('Rahima Khatun', { phone: '+601112345672' })
    await say('add a note to Rahim'); await a.ask('x').catch(() => null)
    const r = await (a as any).host().act('log_contact', { person: 'Rahim', kind: 'note', text: 'sent the form' }); expect(r.act.text).toContain('Rahim Uddin')
    const mid = (a as any).add('user', 'write for Rahim that the form was sent') && (a as any).add('assistant', r.act.text, { acts: [r.act] })
    expect(mid).toBeTruthy(); expect(await talk('wrong person, I meant Rahima')).toMatch(/Rahima Khatun.*I will remember/s)
    again(); const s = await (a as any).host().act('log_contact', { person: 'rahim', kind: 'note', text: 'again' }); expect(s.act.text).toContain('Rahima Khatun')
  })
  it('learns another action for the same words, and nearly the same', async () => {
    await talk('open Recorder'); expect(await talk('that was wrong')).toMatch(/day, the person, or the whole action/); expect(await talk('the action')).toMatch(/What should I do/); expect(await talk('open Safari')).toMatch(/I will remember: when you say "open recorder"/)
    again(); await talk('please open recorder'); expect(did.at(-1)).toBe('open /a/Safari.app')
    expect(await talk('forget that lesson')).toMatch(/Forgotten/); await talk('open Recorder'); expect(did.at(-1)).toBe('open /a/Recorder.app')
  })
  it('renames an exact app only when it happens again', async () => {
    await talk('open Recorder'); await talk('no, I meant Notion'); expect(did.at(-1)).toBe('open /a/Notion.app'); await talk('open Recorder'); expect(did.at(-1)).toBe('open /a/Recorder.app')
    await talk('no, I meant Notion'); await talk('open Recorder'); expect(did.at(-1)).toBe('open /a/Notion.app')
  })
  it('asks once after an undo, and accepts that there was no reason', async () => {
    await talk('remind me to call the bank tomorrow'); expect(await talk('undo')).toMatch(/Was it the wrong day/); expect(await talk('changed my mind')).toBe('OK.')
    await talk('remind me to call the bank tomorrow'); await talk('undo'); expect(await talk('the day')).toMatch(/Which day/); expect(await talk('Monday')).toMatch(/Call the bank/); expect(tasks()).toEqual([['Call the bank', '2026-12-21', null]])
    await talk('undo'); expect(await talk('open Safari')).toMatch(/Opened Safari/)
  })
})
describe('skills', () => {
  it('learns five steps with two blanks by voice and runs them with new values after a restart', async () => {
    students()
    expect(await talk('When I say new student name from country, create a contact, add a passport task for tomorrow, remind me to call the student on Monday at 4pm, open WhatsApp and then set the volume to 30')).toMatch(/Learned\. When you say "new student".*1\. Create a contact.*5\. /s)
    db.close(); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); open()
    const r = await say('new student Farah Islam from Nepal')
    expect(r.acts.filter((x) => x.state === 'done')).toHaveLength(5); const c = p.crm.listPeople().find((x) => x.name === 'Farah Islam')!
    expect(c.cards).toHaveLength(1); expect(p.crm.getCard(c.cards[0]!.id)!.log.some((x) => x.text === 'Country: Nepal')).toBe(true); expect(Object.values(p.crm.getCard(c.cards[0]!.id)!.values)).toEqual([])
    expect(tasks()).toContainEqual(['Passport for Farah Islam', '2026-12-18', null]); expect(tasks()).toContainEqual(['Call Farah Islam', '2026-12-21', '16:00']); expect(did).toEqual(['open /a/WhatsApp.app', 'volume 30'])
    expect(await talk('new student')).toBe('What is the name?'); expect(await talk('Lina Chowdhury')).toBe('What is the country?'); expect(await talk('from Bangladesh')).toMatch(/Added Lina Chowdhury to Students, from Bangladesh/)
    await talk('undo'); expect(p.crm.listPeople().some((x) => x.name === 'Lina Chowdhury')).toBe(false)
  })
  it('learns by being shown, with the name as a blank', async () => {
    students(); await talk('watch me'); await talk('create a contact called Nadia Rahman from Nepal'); await talk('remind me to check the passport of Nadia Rahman tomorrow')
    expect(await talk('save that as a skill')).toBe('That is 2 steps. What shall I call it?'); expect(await talk('welcome')).toMatch(/Learned/)
    expect(a.learner.skills()[0]).toMatchObject({ from: 'shown', steps: ['create a contact called {name} from {country}', 'remind me to check the passport of {name} tomorrow'] })
    expect(await talk('welcome Omar Faruk from Oman')).toMatch(/Omar Faruk.*Omar Faruk/s)
  })
  it('notices the same steps the third time and takes no for an answer', async () => {
    const round = async () => { await say('open Safari', 60 * 20); return await talk('set the volume to 30') }
    expect(await round()).not.toMatch(/skill/); expect(await round()).not.toMatch(/skill/); expect(await round()).toMatch(/three times now\. Shall I make a skill/)
    expect(await talk('no')).toMatch(/not ask about that again/); expect(await round()).not.toMatch(/skill/)
  })
  it('can be read, changed, switched off and deleted by voice', async () => {
    await talk('when I say start work, open Safari and set the volume to 30'); expect(await talk('what does the start work skill do')).toMatch(/1\. Open Safari\n2\. Set the volume to 30/)
    await talk('add a step to start work: open Notes'); expect(a.learner.skills()[0]!.steps).toHaveLength(3); await talk('change step two of start work to set the volume to 50'); await talk('remove the last step from start work')
    expect(a.learner.skills()[0]!.steps).toEqual(['open Safari', 'set the volume to 50']); await talk('undo'); expect(a.learner.skills()[0]!.steps).toHaveLength(3)
    await talk('turn off the start work skill'); did = []; await talk('start work').catch(() => ''); expect(did).toEqual([]); expect(await talk('turn on the start work skill')).toMatch(/Turned on/); expect(await talk('start work')).toMatch(/Safari/); expect(did[0]).toBe('open /a/Safari.app')
    await talk('delete the skill start work'); expect(a.learner.skills()).toEqual([])
  })
  it('never sends anything from inside a skill', async () => { await talk('when I say test run, open Safari and send it'); await talk('test run'); expect(sent).toEqual([]) })
})

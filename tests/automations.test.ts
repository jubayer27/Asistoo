import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ANYONE, blankRule, describe as sentence, readyMade, type Do, type Only, type RuleInput, type When } from '@shared/automations'
import { addDays, toDay } from '@shared/dates'
import { openApp, type Db } from '../src/main/db/open'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { Automations, type RuleParts } from '../src/main/services/automations'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import type { Incoming } from '../src/main/services/mail-client'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
import { Web } from '../src/main/services/web'

const DAY = 86_400_000
let dir: string, db: Db, p: RuleParts, r: Automations, now: Date, ai: boolean, writes: () => Promise<string>, shown: string[], account: string, uid = 0
const clock = () => new Date(now)
const pass = (days: number, minutes = 0) => { now = new Date(now.getTime() + days * DAY + minutes * 60_000) }
const when = (w: Partial<When>): When => ({ kind: 'arrived', days: 3, pipelineId: null, stageId: null, fieldId: null, ...w })
const rule = (w: Partial<When>, steps: Do[], only: Partial<Only> = {}): RuleInput => ({ name: 'Test', when: when(w), only: { ...ANYONE, ...only }, steps })
const TASK: Do = { do: 'task', text: 'Call {name} about {about}', inDays: 1 }, DRAFT: Do = { do: 'draft', wish: 'Be brief', templateId: null }
const mail = (from: string, subject: string, text = 'Hello there', more: Partial<Incoming> = {}) => {
  const mine = from === 'me@example.com'
  p.mailStore.add(account, mine ? 'sent' : 'inbox', { uid: ++uid, messageId: `<${uid}@x>`, refs: [], threadKey: null, from: { name: from.split('@')[0]!, email: from }, replyTo: '', to: [mine ? 'sara@example.com' : 'me@example.com'], cc: [], subject, date: clock(), text, seen: false, auto: false, files: [], ...more } as Incoming, false)
  return db.prepare('SELECT thread_id AS id FROM emails WHERE message_id = ?').get(`<${uid}@x>`) as { id: string }
}
const tasks = () => p.store.listTasks('open').map((t) => t.title)
const stage = (pid: string, name: string) => p.crm.listPipelines().find((x) => x.id === pid)!.stages.find((s) => s.name === name)!.id
const person = (pid: string, name: string, email = '') => p.crm.createCard({ pipelineId: pid, person: { name, email } })

beforeEach(() => {
  now = new Date(2026, 11, 17, 10, 0); ai = true; shown = []; writes = async () => 'Dear Sara, just checking in.'
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) })
  const store = new Store(db, clock), crm = new Crm(db, store, clock), mailStore = new MailStore(db, clock), calStore = new CalendarStore(db, clock), content = new Content(db, new Web(), {} as never, () => {}, clock)
  const assistant = new Assistant(db, { store, crm, mailStore, calStore, content } as unknown as Parts, () => {}, clock)
  p = { store, crm, mailStore, calStore, content, assistant, mail: { draft: () => writes() }, aiReady: async () => ai, notify: (t) => { shown.push(t) } }
  r = new Automations(db, p, () => {}, clock)
  account = mailStore.addAccount({ email: 'me@example.com', name: 'Me', imapHost: 'a', imapPort: 1, smtpHost: 'b', smtpPort: 2 }, Buffer.from('x'))
  pass(0, 1)
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

describe('what starts a rule', () => {
  it('only acts on what happens after it was made, and once for each item', async () => {
    const pid = p.crm.createPipeline('students'); person(pid, 'Old'); pass(0, 1)
    r.save(rule({ kind: 'stage', pipelineId: pid, stageId: stage(pid, 'Enquiry') }, [TASK]))
    pass(0, 1); await r.work()
    expect(tasks()).toEqual([])
    person(pid, 'New'); await r.work(); await r.work()
    expect(tasks()).toEqual(['Call New about Enquiry'])
    expect(p.store.listTasks('open')[0]).toMatchObject({ dueDate: '2026-12-18', card: { name: 'New' } })
  })
  it('can also act on what matches already', async () => {
    const pid = p.crm.createPipeline('students'); person(pid, 'Old'); pass(0, 1)
    const x = rule({ kind: 'stage', pipelineId: pid, stageId: stage(pid, 'Enquiry') }, [TASK])
    expect(r.preview(x)).toEqual({ count: 1, names: ['Old'] })
    r.save(x, true); await r.work()
    expect(tasks()).toEqual(['Call Old about Enquiry'])
  })
  it('notices that someone has not replied, also without a reminder, but not after Done', async () => {
    const pid = p.crm.createPipeline('students'); person(pid, 'Sara', 'sara@example.com')
    r.save(rule({ kind: 'waiting', days: 3 }, [DRAFT], { from: 'known' }))
    const a = mail('me@example.com', 'Your documents'), b = mail('me@example.com', 'Closed')
    p.mailStore.setHandled(b.id, true)
    pass(2); await r.work(); expect(r.home().activity).toHaveLength(0)
    pass(1, 1); await r.work()
    expect(p.mailStore.thread(a.id)!.draft).toMatchObject({ body: 'Dear Sara, just checking in.\n\nBest regards,\nMe', to: 'sara@example.com' })
    expect(p.mailStore.thread(b.id)!.draft).toBeNull()
    expect(r.ready()).toMatchObject([{ threadId: a.id, name: 'Sara', by: 'Test' }])
  })
  it('matches email by sender, label and words, including a label that is added later', async () => {
    const label = p.mailStore.labels().find((l) => l.name === 'Meeting')!.id
    r.save(rule({}, [TASK], { labelId: label, words: 'visa, offer' }))
    pass(0, 1); const a = mail('sara@example.com', 'My VISA question'); mail('tom@example.com', 'Lunch')
    await r.work(); expect(tasks()).toEqual([])
    p.mailStore.setAiLabel(a.id, label, ''); await r.work()
    expect(tasks()).toEqual(['Call sara about My VISA question'])
  })
  it('leaves newsletters alone', async () => {
    r.save(rule({}, [TASK])); pass(0, 1); mail('shop@example.com', 'Sale', 'Buy', { auto: true }); await r.work()
    expect(tasks()).toEqual([])
  })
  it('counts a logged WhatsApp message or an email as contact, and waits while a next step is planned', async () => {
    const pid = p.crm.createPipeline('students'); r.save(rule({ kind: 'quiet', days: 7, pipelineId: pid }, [{ do: 'task', text: 'Message {name}', inDays: 0 }]))
    pass(0, 1); const a = person(pid, 'Ana'); person(pid, 'Sara', 'sara@example.com'); const c = person(pid, 'Planned'); person(pid, 'Silent')
    pass(5); p.crm.addLog(a, 'whatsapp', 'Sent the list'); mail('sara@example.com', 'Hi'); p.store.createTask({ title: 'Meet', dueDate: addDays(toDay(now), 10), cardId: c })
    pass(3); await r.work()
    expect(tasks().sort()).toEqual(['Meet', 'Message Silent'])
    pass(5); await r.work()
    expect(tasks().sort()).toEqual(['Meet', 'Message Ana', 'Message Sara', 'Message Silent'])
  })
  it('acts some days before a date, not after it', async () => {
    const pid = p.crm.createPipeline('clients'), f = p.crm.listPipelines()[0]!.fields.find((x) => x.name === 'Delivery date')!.id
    r.save(rule({ kind: 'date', days: 14, pipelineId: pid, fieldId: f }, [TASK])); pass(0, 1)
    const a = person(pid, 'Far'), b = person(pid, 'Past'); p.crm.setValue(a, f, '2027-01-10'); p.crm.setValue(b, f, '2026-12-01')
    await r.work(); expect(tasks()).toEqual([])
    now = new Date(2026, 11, 27, 9); await r.work()
    expect(tasks()).toEqual(['Call Far about Delivery date'])
  })
  it('acts when a meeting with people ends and when a post goes out', async () => {
    r.save(rule({ kind: 'met' }, [{ do: 'task', text: 'Write up {about}', inDays: 0 }])); r.save(rule({ kind: 'published' }, [{ do: 'task', text: 'Comments on {about}', inDays: 1 }]))
    const pid = p.crm.createPipeline('students'), who = p.crm.getCard(person(pid, 'Sara'))!.person.id, at = (m: number) => new Date(now.getTime() + m * 60_000).toISOString()
    const e = { calendarId: 'local', title: 'Call with Sara', start: at(10), end: at(40), allDay: false, repeat: 'none' as const, repeatUntil: null, location: '', about: '', busy: true, guests: [], personIds: [who], meet: false, notify: false }
    p.calStore.putLocal({ ...e, calendarId: p.calStore.calendars()[0]!.id }, p.calStore.newId(), null); p.calStore.putLocal({ ...e, title: 'Gym', personIds: [], calendarId: p.calStore.calendars()[0]!.id }, p.calStore.newId(), null)
    await r.work(); expect(tasks()).toEqual([])
    pass(0, 41)
    const item = p.content.save({ title: 'My video' }); p.content.savePost({ itemId: item, platform: 'YouTube', day: toDay(now) }); p.content.publish(p.content.due()[0]!.id, true)
    await r.work()
    expect(tasks().sort()).toEqual(['Comments on My video', 'Write up Call with Sara'])
  })
})

describe('what a rule does', () => {
  it('adds a website enquiry to the pipeline with its details, and undo removes it again', async () => {
    const pid = p.crm.createPipeline('students'); r.save(rule({}, [{ do: 'card', pipelineId: pid }, TASK], { from: 'form' })); pass(0, 1)
    mail('form@website.com', 'New enquiry', 'Name: Nadia Khan\nEmail: nadia@example.com\nPhone: +44 7700 900123\nPreferred country: UK\nMessage: I want to study')
    await r.work()
    const [c] = p.crm.listCards(pid)
    expect(c!.person).toMatchObject({ name: 'Nadia Khan', email: 'nadia@example.com', phone: '+44 7700 900123', source: 'Website' })
    expect(Object.values(c!.values)).toContain('UK')
    expect(p.store.listTasks('open')[0]!.card?.id).toBe(c!.id)
    const [a] = r.home().activity
    expect(a).toMatchObject({ by: 'Test', texts: ['Added Nadia Khan to Students', 'Added the task "Call Nadia Khan about New enquiry"'], canUndo: true })
    await r.undo(a!.id)
    expect([p.crm.listCards(pid), p.crm.listPeople(), tasks(), r.home().activity[0]!.state]).toEqual([[], [], [], 'undone'])
  })
  it('never adds the same person twice', async () => {
    const pid = p.crm.createPipeline('students'); person(pid, 'Sara', 'sara@example.com'); r.save(rule({}, [{ do: 'card', pipelineId: pid }])); pass(0, 1)
    mail('sara@example.com', 'One'); mail('sara@example.com', 'Two'); mail('new@example.com', 'Three'); mail('new@example.com', 'Four'); await r.work()
    expect(p.crm.listCards(pid).map((c) => c.person.name).sort()).toEqual(['Sara', 'new'])
  })
  it('does not let two rules send a card back and forth', async () => {
    const pid = p.crm.createPipeline('students'), a = stage(pid, 'Enquiry'), b = stage(pid, 'Documents')
    r.save(rule({ kind: 'stage', pipelineId: pid, stageId: a }, [{ do: 'stage', stageId: b }])); r.save(rule({ kind: 'stage', pipelineId: pid, stageId: b }, [{ do: 'stage', stageId: a }]))
    pass(0, 1); const c = person(pid, 'Sara'); for (let i = 0; i < 4; i++) { pass(0, 1); await r.work() }
    expect(p.crm.getCard(c)!.stageId).toBe(b)
    expect(r.home().activity).toHaveLength(1)
  })
  it('undo leaves what the user has changed since', async () => {
    const pid = p.crm.createPipeline('students'), c0 = person(pid, 'Sara', 'sara@example.com'); r.save(rule({}, [DRAFT, { do: 'stage', stageId: stage(pid, 'Documents') }, { do: 'label', labelId: p.mailStore.labels()[0]!.id }])); pass(0, 1)
    const t = mail('sara@example.com', 'Files'); await r.work()
    expect(r.home().activity[0]!.texts).toHaveLength(3)
    p.mailStore.saveDraft({ ...p.mailStore.thread(t.id)!.draft!, body: 'My own words' }); pass(0, 1); p.crm.moveCard(c0, stage(pid, 'Visa'))
    expect(await r.undo(r.home().activity[0]!.id)).toMatch(/Sara has moved again.*reply, so it was kept/)
    expect([p.mailStore.thread(t.id)!.draft?.body, p.crm.getCard(c0)!.stageId]).toEqual(['My own words', stage(pid, 'Visa')])
  })
  it('fills a template without the AI, and never replaces a reply the user has started', async () => {
    ai = false; p.mailStore.saveTemplate({ name: 'Hi', body: 'Hello {first name}, from {my name}' })
    r.save(rule({}, [{ ...DRAFT, templateId: p.mailStore.templates()[0]!.id } as Do])); pass(0, 1)
    const a = mail('sara@example.com', 'One'), b = mail('tom@example.com', 'Two')
    p.mailStore.saveDraft({ accountId: account, threadId: b.id, to: 'tom@example.com', cc: '', subject: 'Re: Two', body: 'Mine', remindDays: null }); await r.work()
    expect([p.mailStore.thread(a.id)!.draft!.body, p.mailStore.thread(b.id)!.draft!.body]).toEqual(['Hello sara, from Me\n\nBest regards,\nMe', 'Mine'])
  })
  it('waits for the local AI instead of doing half the work', async () => {
    ai = false; r.save(rule({}, [TASK, DRAFT])); pass(0, 1); mail('sara@example.com', 'Hi'); await r.work()
    expect([tasks(), r.rules()[0]!.problem]).toEqual([[], expect.stringMatching(/Waiting for the local AI/)])
    ai = true; await r.work()
    expect([tasks(), r.rules()[0]!.problem]).toEqual([['Call sara about Hi'], ''])
  })
  it('stops trying after three failures and says so', async () => {
    writes = async () => { throw new Error('It broke') }; r.save(rule({}, [DRAFT])); pass(0, 1); mail('sara@example.com', 'Hi')
    for (let i = 0; i < 5; i++) await r.work()
    expect(r.home().activity).toMatchObject([{ state: 'failed', texts: ['Could not prepare a reply. It broke'], canUndo: false }])
  })
  it('drops a reply when a new message arrives while it is being written, or the rule is stopped', async () => {
    const rid = r.save(rule({}, [DRAFT])); pass(0, 1); const t = mail('sara@example.com', 'Hi')
    writes = async () => { pass(0, 1); mail('sara@example.com', 'Re: Hi', 'Wait', { refs: ['<' + (uid) + '@x>'] }); writes = async () => 'Second'; return 'First' }
    await r.work(); await r.work()
    expect(p.mailStore.thread(t.id)!.draft!.body).toMatch(/^Second/)
    r.setOn(rid, false); pass(0, 1); mail('tom@example.com', 'Later'); await r.work(); expect(r.home().activity).toHaveLength(1)
    r.setOn(rid, true); pass(0, 1); await r.work(); expect(r.home().activity).toHaveLength(1)
  })
  it('shows notifications with the name as plain text', async () => {
    r.save(rule({}, [{ do: 'notify', text: 'Mail from {name}: {about}' }])); pass(0, 1); mail('sara@example.com', 'Costs $& more'); await r.work()
    expect(shown).toEqual(['Mail from sara: Costs $& more'])
  })
})

describe('making rules', () => {
  it('refuses what cannot work', () => {
    const pid = p.crm.createPipeline('students'), other = p.crm.createPipeline('clients')
    expect(() => r.save({ ...rule({}, [TASK]), name: ' ' })).toThrow('Give the rule a name')
    expect(() => r.save(rule({}, []))).toThrow('at least one step')
    expect(() => r.save(rule({ kind: 'met' }, [DRAFT]))).toThrow('does not fit')
    expect(() => r.save(rule({ kind: 'stuck', pipelineId: null }, [TASK]))).toThrow('Choose a pipeline')
    expect(() => r.save(rule({ kind: 'stage', pipelineId: pid, stageId: stage(pid, 'Visa') }, [{ do: 'stage', stageId: stage(other, 'Lead') }]))).toThrow('same pipeline')
    expect(() => r.save(rule({}, [DRAFT, DRAFT]))).toThrow('once')
  })
  it('stops and explains when something it needs is deleted', async () => {
    const pid = p.crm.createPipeline('students'), s = stage(pid, 'Documents'); r.save(rule({ kind: 'stage', pipelineId: pid, stageId: s }, [TASK])); p.crm.deleteStage(s, null)
    await r.work(); expect(r.rules()[0]!.problem).toMatch(/old one was deleted/)
  })
  it('offers ready-made rules that can be saved as they are', () => {
    expect(readyMade([]).length).toBeGreaterThan(3)
    p.crm.createPipeline('applications')
    const list = readyMade(p.crm.listPipelines()), names = { pipelines: p.crm.listPipelines(), labels: p.mailStore.labels(), templates: [] }
    expect(list).toHaveLength(7)
    for (const x of list) { r.save(x); expect(sentence(x, names)).not.toMatch(/deleted|undefined/) }
    expect(sentence(list[0]!, names)).toBe('When someone in People has not replied to my email for 3 days, prepare a reply.')
    r.save({ ...blankRule(), name: 'Blank' })
    expect(r.exportAll().rules).toHaveLength(8)
  })
})

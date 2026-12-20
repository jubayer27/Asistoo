import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanValue, parseDate, type Pipeline } from '@shared/crm'
import { parseCsv, toCsv } from '@shared/csv'
import { parseEnquiry, phoneKey, whatsappNumber } from '@shared/enquiry'
import { migrate, MIGRATIONS } from '../src/main/db/migrations'
import { openApp, openEncrypted, type Db } from '../src/main/db/open'
import { Crm } from '../src/main/services/crm'
import { Store } from '../src/main/services/store'

const key = { raw: Buffer.alloc(32, 3) }
let NOW = new Date(2026, 11, 17, 10, 30)
let dir: string, db: Db, store: Store, crm: Crm
const now = () => NOW
beforeEach(() => { NOW = new Date(2026, 11, 17, 10, 30); dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), key); store = new Store(db, now); crm = new Crm(db, store, now) })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const make = (t = 'students'): Pipeline => { const id = crm.createPipeline(t); return crm.listPipelines().find((p) => p.id === id)! }
const again = (p: Pipeline) => crm.listPipelines().find((x) => x.id === p.id)!
const stage = (p: Pipeline, n: string) => p.stages.find((s) => s.name === n)!
const field = (p: Pipeline, n: string) => p.fields.find((f) => f.name === n)!

it('upgrades stage 1 data without losing anything', () => {
  const old = openEncrypted(join(dir, 'old.db'), key)
  old.exec(MIGRATIONS[0]!); old.pragma('user_version=1')
  old.exec(`INSERT INTO tasks (id, title, created_at, updated_at) VALUES ('t', 'Old task', '2026-12-01', '2026-12-01');
    INSERT INTO notes (id, title, created_at, updated_at) VALUES ('n', 'Old note', '2026-12-01', '2026-12-01'); INSERT INTO links VALUES ('task', 't', 'note', 'n')`)
  migrate(old)
  const s = new Store(old, now)
  expect(s.getTask('t')).toMatchObject({ title: 'Old task', noteId: 'n', card: null })
  expect(s.search('old')).toHaveLength(2)
  expect(new Crm(old, s, now).listPipelines()).toEqual([])
  old.close()
})

describe('pasted enquiries', () => {
  const fields = [{ id: 'f1', name: 'Preferred country' }, { id: 'f2', name: 'Intake' }]
  it('reads a WhatsApp chat', () => {
    const e = parseEnquiry('[17/12/26, 10:30:05 AM] Rahim Uddin: Hello, I want to apply\n[17/12/26, 10:31:00 AM] Rahim Uddin: My email is rahim@example.com', fields)
    expect(e.person).toEqual({ name: 'Rahim Uddin', source: 'WhatsApp', email: 'rahim@example.com', phone: '' })
    expect(e.message).toBe('Hello, I want to apply\nMy email is rahim@example.com')
    expect(parseEnquiry('17/12/2026, 10:30 - +880 1712-345678: Hi', fields).person).toMatchObject({ phone: '+880 1712-345678', name: '' })
  })
  it('reads a website form, including custom fields', () => {
    const e = parseEnquiry('Full Name: Jane Doe\nE-mail: jane@example.com\nPhone: 01712 345678\nPreferred Country: Canada\nIntake: Sep 2027\nMessage: Call after 10:30', fields)
    expect(e.person).toMatchObject({ name: 'Jane Doe', email: 'jane@example.com', phone: '01712 345678' })
    expect(e.values).toEqual({ f1: 'Canada', f2: 'Sep 2027' })
  })
  it('reads plain text and does not invent details', () => {
    expect(parseEnquiry('Hi, my name is Maya Roy. Reach me on ০১৭১২৩৪৫৬৭৮', fields).person).toMatchObject({ name: 'Maya Roy', phone: '01712345678' })
    expect(parseEnquiry('I am interested in the 2026-2027 intake, born 12/05/2001, see https://example.com', fields)).toMatchObject({ person: { name: '', email: '', phone: '' }, values: {} })
  })
  it('compares and dials numbers', () => {
    expect(phoneKey('+880 1712-345678')).toBe(phoneKey('01712345678'))
    expect(whatsappNumber('01712345678', '880')).toBe('8801712345678')
    expect(whatsappNumber('+44 7700 900101', '880')).toBe('447700900101')
    expect(whatsappNumber('01712345678', '')).toBeNull()
  })
})

describe('values', () => {
  it('fits each type', () => {
    expect(cleanValue({ type: 'number', options: [] }, '1,200.50')).toBe('1200.50')
    expect(cleanValue({ type: 'number', options: [] }, 'lots')).toBeNull()
    expect(cleanValue({ type: 'url', options: [] }, 'example.com/a')).toBe('https://example.com/a')
    expect(cleanValue({ type: 'url', options: [] }, 'javascript:alert(1)')).toBeNull()
    expect(parseDate('05/04/2026', 'dmy')).toBe('2026-04-05'); expect(parseDate('05/04/2026', 'mdy')).toBe('2026-05-04')
    expect(parseDate('2026-04-05', 'dmy')).toBe('2026-04-05'); expect(parseDate('31/02/2026', 'dmy')).toBeNull()
  })
})

describe('pipelines', () => {
  it('can be reshaped, keeping cards safe', () => {
    let p = make()
    const card = crm.createCard({ pipelineId: p.id, stageId: stage(p, 'Visa').id, person: { name: 'A' } })
    crm.saveStage({ pipelineId: p.id, name: 'Deposit paid', kind: 'open', limitDays: 3 })
    p = again(p)
    expect(p.stages.map((s) => s.name)).toEqual(['Enquiry', 'Counselling', 'Documents', 'Applied', 'Offer', 'Visa', 'Deposit paid', 'Enrolled', 'Not proceeding'])
    crm.reorder('stages', [...p.stages].reverse().map((s) => s.id))
    expect(again(p).stages[0]!.name).toBe('Not proceeding')
    expect(() => crm.deleteStage(stage(p, 'Visa').id, null)).toThrow(/where/)
    crm.deleteStage(stage(p, 'Visa').id, stage(p, 'Offer').id)
    expect(crm.getCard(card)).toMatchObject({ stageId: stage(p, 'Offer').id, canUndoMove: false })
  })
  it('always keeps one stage in progress', () => {
    const p = make('blank')
    crm.deleteStage(stage(p, 'To do').id, null)
    expect(() => crm.deleteStage(stage(p, 'In progress').id, stage(p, 'Done').id)).toThrow(/at least one/)
    expect(() => crm.saveStage({ ...stage(p, 'In progress'), kind: 'won' })).toThrow(/at least one/)
  })
  it('refuses a field change that would lose values', () => {
    const p = make(), f = field(p, 'Budget'), c = crm.createCard({ pipelineId: p.id, person: { name: 'A' }, values: { [f.id]: 'about 10k' } })
    expect(() => crm.saveField({ ...f, type: 'number' })).toThrow(/1 saved value does not fit/)
    crm.setValue(c, f.id, '10,000'); crm.saveField({ ...f, type: 'number' })
    expect(crm.getCard(c)!.values[f.id]).toBe('10000')
    expect(() => crm.setValue(c, f.id, 'ten')).toThrow(/does not fit/)
    crm.deleteField(f.id); expect(crm.getCard(c)!.values).toEqual({})
  })
  it('deletes and restores, then purges for good', () => {
    const p = make(); crm.createCard({ pipelineId: p.id, person: { name: 'Zed' } })
    crm.deletePipeline(p.id); expect(store.search('zed').map((h) => h.kind)).toEqual(['person'])
    crm.restorePipeline(p.id); expect(store.search('zed').map((h) => h.kind)).toEqual(['card'])
    crm.deletePipeline(p.id); NOW = new Date(2027, 2, 1); store.purgeTrash()
    expect(db.prepare('SELECT count(*) n FROM cards').get()).toEqual({ n: 0 })
  })
})

describe('cards', () => {
  it('moves, records history and undoes exactly', () => {
    const p = make(), c = crm.createCard({ pipelineId: p.id, person: { name: 'A' }, message: 'hello', messageKind: 'whatsapp' })
    const before = crm.getCard(c)!
    NOW = new Date(2026, 11, 20)
    crm.moveCard(c, stage(p, 'Applied').id)
    expect(crm.getCard(c)!.log[0]!.text).toBe('Enquiry → Applied')
    crm.undoMove(c); expect(crm.getCard(c)).toEqual(before)
    crm.undoMove(c); expect(crm.getCard(c)).toEqual(before)
    const other = make('partners')
    expect(() => crm.moveCard(c, other.stages[0]!.id)).toThrow(/another pipeline/)
  })
  it('links one person to several applications, and tasks to a card', () => {
    const p = make(), a = make('applications'), c = crm.createCard({ pipelineId: p.id, person: { name: 'Rahim', phone: '+8801712345678' } }), who = crm.getCard(c)!.person.id
    crm.createCard({ pipelineId: a.id, personId: who }); crm.createCard({ pipelineId: a.id, personId: who })
    expect(crm.getCard(c)!.others).toHaveLength(2)
    expect(crm.matchPeople({ phone: '01712-345678' })[0]!.cards).toHaveLength(3)
    const t = store.createTask({ title: 'Call', cardId: c, dueDate: '2026-12-17', repeat: 'daily' })
    expect(t.card).toEqual({ id: c, name: 'Rahim' }); expect(crm.listCards(p.id)[0]!.next!.title).toBe('Call')
    store.setTaskDone(t.id, true); expect(store.tasksForCard(c).map((x) => !!x.completedAt)).toEqual([false, true])
    crm.deletePerson(who); expect(crm.listCards(p.id)).toEqual([]); expect(store.getTask(t.id)!.card).toBeNull()
    crm.restorePerson(who); expect(crm.listCards(p.id)).toHaveLength(1)
  })
  it('is found by contact, field and history text', () => {
    const p = make(), c = crm.createCard({ pipelineId: p.id, person: { name: 'Rahim', email: 'r@example.com' }, values: { [field(p, 'Intake').id]: 'September' } })
    crm.addLog(c, 'call', 'Prefers evenings')
    for (const q of ['rahim', 'r@example', 'septem', 'evenings']) expect(store.search(q).map((h) => h.id)).toEqual([c])
    crm.savePerson(crm.getCard(c)!.person.id, { name: 'Karim' }); expect(store.search('karim')).toHaveLength(1); expect(store.search('rahim')).toHaveLength(0)
  })
})

describe('today', () => {
  it('shows deadlines and stuck cards, and stays quiet when handled', () => {
    const a = make('applications'), d = field(a, 'Application deadline')
    const late = crm.createCard({ pipelineId: a.id, person: { name: 'Late' }, values: { [d.id]: '2026-12-16' } })
    crm.createCard({ pipelineId: a.id, stageId: stage(a, 'Submitted').id, person: { name: 'Sent' }, values: { [d.id]: '2026-12-16' } })
    crm.createCard({ pipelineId: a.id, person: { name: 'Far' }, values: { [d.id]: '2027-03-01' } })
    const seen = () => crm.attention().items.map((i) => [i.card!.name, i.reason])
    expect(seen()).toEqual([['Late', '1 day late']])
    expect(crm.attention().noNext).toEqual([{ pipelineId: a.id, name: 'Applications', count: 3 }])
    NOW = new Date(2026, 11, 24)
    expect(seen()).toEqual([['Late', '8 days late'], ['Far', '7 days waiting']])
    const far = crm.listCards(a.id).find((c) => c.person.name === 'Far')!
    store.createTask({ title: 'x', cardId: far.id }); crm.moveCard(late, stage(a, 'Rejected or withdrawn').id)
    expect(seen()).toEqual([])
  })
})

describe('spreadsheets', () => {
  it('reads awkward files', () => {
    expect(parseCsv('﻿a;b\r\n"x;1";"say ""hi""\nthere"\r\n\r\n')).toEqual([['a', 'b'], ['x;1', 'say "hi"\nthere']])
    expect(toCsv([['=1+1', '+880 17', '-5', 'a,b']])).toBe(`﻿'=1+1,+880 17,-5,"a,b"\r\n`)
  })
  it('imports once, keeps what does not fit, and exports', () => {
    const a = make('applications'), uni = field(a, 'University').id, due = field(a, 'Application deadline').id
    const rows = [['Rahim', 'bad-email', '01712345678', 'submitted', 'Leeds', '05/04/2027'], ['Rahim U', '', '+8801712345678', 'Nowhere', 'York', 'soon'], ['', '', '', '', 'X', '']]
    const plan = { pipelineId: a.id, columns: ['name', 'email', 'phone', 'stage', uni, due], dates: 'dmy' as const }
    expect(crm.importRows(rows, plan)).toEqual({ added: 2, skipped: 0, unnamed: 1, problems: 2 })
    expect(crm.importRows(rows, plan)).toEqual({ added: 0, skipped: 2, unnamed: 1, problems: 0 })
    expect(crm.listPeople()).toHaveLength(1)
    const cards = crm.listCards(a.id), leeds = cards.find((c) => c.values[uni] === 'Leeds')!, york = cards.find((c) => c.values[uni] === 'York')!
    expect(leeds.values[due]).toBe('2027-04-05'); expect(leeds.stageId).toBe(stage(a, 'Submitted').id)
    expect(crm.getCard(york.id)!.log.some((l) => l.text.includes('Stage: Nowhere\nApplication deadline: soon'))).toBe(true)
    expect(parseCsv(crm.exportRows(a.id))).toHaveLength(3)
  })
})

it('removes sample data but keeps what the user built on it', () => {
  store.addSample(); crm.addSample()
  const [s, , b] = crm.listPipelines()
  crm.createCard({ pipelineId: s!.id, person: { name: 'Real' } })
  crm.createCard({ pipelineId: s!.id, personId: crm.listCards(b!.id)[0]!.person.id })
  crm.removeSample(); store.removeSample()
  expect(crm.listPipelines().map((p) => [p.name, p.cards])).toEqual([['Students', 2]])
  expect(store.counts()).toEqual({ tasks: 0, notes: 0, people: 2, hasSample: false })
  expect(db.pragma('foreign_key_check')).toEqual([])
})

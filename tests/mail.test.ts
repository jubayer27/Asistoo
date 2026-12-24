import { migrate } from '../src/main/db/migrations'
import { keep, readDue } from '../src/main/services/mail-tasks'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseEnquiry } from '@shared/enquiry'
import { fillTemplate, findGaps, splitAddresses, splitQuoted, unsigned } from '@shared/mail'
import { openApp, type Db } from '../src/main/db/open'
import type { Ai } from '../src/main/services/ai'
import { Crm } from '../src/main/services/crm'
import { Mail } from '../src/main/services/mail'
import { MailStore } from '../src/main/services/mail-store'
import { Store } from '../src/main/services/store'
// @ts-expect-error plain JavaScript helper
import { eml, ME, PASSWORD, startServers } from './mail-servers.mjs'

describe('message text', () => {
  it('separates quoted replies', () => {
    expect(splitQuoted('Yes please\n\nOn Mon, 1 Dec 2026 at 10:00, Sam <s@x.com>\nwrote:\n> Shall we?')).toEqual(['Yes please', 'On Mon, 1 Dec 2026 at 10:00, Sam <s@x.com>\nwrote:\n> Shall we?'])
    expect(splitQuoted('On Monday I wrote: hello\nthanks')[1]).toBe('')
    expect(splitQuoted('> only a quote')[0]).toBe('> only a quote')
  })
  it('finds gaps, fills templates and reads addresses', () => {
    expect(findGaps('The fee is [check: fee] today')).toEqual(['[check: fee]'])
    expect(fillTemplate('Hi {first name}, {my name}', 'Nadia Khan', 'Sam')).toBe('Hi Nadia, Sam')
    expect(splitAddresses('A B <a@x.com>, b@x.com; ')).toEqual(['a@x.com', 'b@x.com'])
  })
  it('tells website forms from signatures', () => {
    expect(parseEnquiry('Your name:\nJane Doe\n\nEmail :\njane@x.com\n\nMessage:\nHello', [])).toMatchObject({ form: true, person: { name: 'Jane Doe', email: 'jane@x.com' } })
    expect(parseEnquiry('From: Jane Doe <jane@x.com>\nSubject: Fees', [])).toMatchObject({ form: true, person: { name: 'Jane Doe', email: 'jane@x.com' } })
    expect(parseEnquiry('See you\nPhone: 07700 900100\nEmail: a@x.com', []).form).toBe(false)
  })
})

describe('with a mail server', () => {
  let dir: string, db: Db, store: Store, crm: Crm, ms: MailStore, mail: Mail, server: any, arrived: string[]
  const box = { available: () => true, seal: (t: string) => Buffer.from(t).reverse(), open: (b: Buffer) => Buffer.from(b).reverse().toString() }
  const asked: string[] = []
  const ai = { status: async () => ({ running: true, models: ['m'], model: 'm', setting: 'auto' }), sort: async (t: string, labels: any[]) => { asked.push(t); return { labelId: labels.find((l) => l.name === 'B2B partners')!.id, summary: 'Wants to partner' } } } as unknown as Ai
  const login = () => ({ email: ME, name: 'Sam', password: PASSWORD, imapHost: '127.0.0.1', imapPort: server.imapPort, smtpHost: '127.0.0.1', smtpPort: server.smtpPort })
  const sync = async () => { await mail.sync(ms.accounts()[0]!.id); await mail.after }
  const find = (s: string) => ms.list({ box: 'all' }).find((t) => t.subject.includes(s))!
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 5) }); arrived = []; asked.length = 0
    store = new Store(db); crm = new Crm(db, store); ms = new MailStore(db); server = await startServers()
    mail = new Mail(ms, box, ai, { changed() {}, arrived: (ids) => arrived.push(...ids) }, undefined, undefined, true)
    const students = crm.createPipeline('students'); crm.createPipeline('partners')
    crm.createCard({ pipelineId: students, person: { name: 'Nadia Khan', email: 'Nadia@example.com' } })
    crm.createCard({ pipelineId: students, person: { name: 'Li', email: 'li@example.com' } })
    await mail.connect(login()); await sync()
  })
  afterEach(async () => { mail.stop(); await new Promise((r) => setTimeout(r, 30)); db.close(); await server.stop(); rmSync(dir, { recursive: true, force: true }) })

  it('reads, sorts and ranks mail', async () => {
    const labels = new Map(ms.labels().map((l) => [l.id, l.name])), t = (s: string) => { const x = find(s); return [x.name, x.state, labels.get(x.labelId ?? '') ?? null] }
    expect(t('transcript')).toEqual(['Nadia Khan', 'reply', 'Students'])
    expect(t('contact form')[0]).toBe('Tania Akter'); expect(find('contact form')).toMatchObject({ isForm: true, email: 'tania@example.com', state: 'reply' })
    expect(t('Partnership')).toEqual(['Agency', 'reply', 'B2B partners'])
    expect(t('Big sale')).toEqual(['News', 'none', 'Newsletters'])
    expect(find('Old question')).toBeUndefined() // only the last days are fetched
    expect(t('Your offer')).toEqual(['Li', 'waiting', null])
    expect(asked.some((a) => a.includes('Everything must go'))).toBe(false)
    expect(ms.attention().items.map((i) => [i.email!.name, i.reason]).sort()).toEqual([['Agency', 'Unanswered 1 day'], ['Li', 'No reply for 5 days'], ['Nadia Khan', 'Unanswered 2 days'], ['Tania Akter', 'New enquiry']])
    expect(arrived).toEqual([]) // the first download is not news
    expect(store.search('commission').map((h) => h.kind)).toEqual(['email'])
    const n = ms.counts(); await sync(); expect(ms.counts()).toEqual(n); expect(ms.list({ box: 'all' })).toHaveLength(5)
  })
  it('rejects a wrong password and stores the right one sealed', async () => {
    await expect(mail.connect({ ...login(), password: 'wrong' })).rejects.toThrow(/did not accept/)
    expect(ms.accounts()).toHaveLength(1); expect(ms.accounts()[0]!.secret!.toString()).not.toContain(PASSWORD)
    expect(JSON.stringify(mail.accounts())).not.toContain('secret')
  })
  it('sends a reply in the same conversation and waits for the answer', async () => {
    const t = find('transcript'), d = ms.thread(t.id)!, file = join(dir, 'guide.txt'); writeFileSync(file, 'guide')
    ms.saveDraft({ accountId: t.accountId, threadId: t.id, to: 'x', cc: '', subject: 's', body: 'b', remindDays: 3 })
    await mail.send({ accountId: t.accountId, threadId: t.id, ...d.reply, body: 'It is 12 January.', remindDays: 3 }, [{ name: 'guide.txt', path: file }])
    const { mail: out, to } = server.outbox[0]
    expect(to).toEqual(['nadia@example.com']); expect(out.inReplyTo).toBe('<n1>'); expect(out.subject).toBe('Re: My transcript')
    expect(out.text).toContain('> Hello, here is my transcript'); expect(out.attachments[0].filename).toBe('guide.txt')
    expect(ms.thread(t.id)).toMatchObject({ state: 'waiting', draft: null, count: 2 })
    await sync(); await sync(); expect(ms.thread(t.id)).toMatchObject({ count: 2 }); expect(ms.thread(t.id)!.messages).toHaveLength(2)
    server.deliver(eml({ from: 'Nadia Sample <nadia@example.com>', subject: 'Re: My transcript', id: 'n2', refs: out.messageId.slice(1, -1), text: 'Thank you!' })); await sync()
    expect(ms.thread(t.id)).toMatchObject({ state: 'reply', count: 3 }); expect(arrived).toEqual([t.id])
    ms.setHandled(t.id, true); expect(ms.thread(t.id)!.state).toBe('none')
  })
  it('keeps the draft when sending fails', async () => {
    const t = find('transcript'), m = { accountId: t.accountId, threadId: t.id, cc: '', subject: 's', body: 'b', remindDays: null }
    ms.saveDraft({ ...m, to: 'nadia@example.com' })
    await expect(mail.send({ ...m, to: 'not an address' }, [])).rejects.toThrow(/To address/)
    ms.addAccount({ ...login(), smtpPort: 1 }, box.seal(PASSWORD))
    await expect(mail.send({ ...m, to: 'nadia@example.com' }, [])).rejects.toThrow(/Not sent.*draft is kept/)
    expect(ms.thread(t.id)!.draft!.body).toBe('b'); expect(server.outbox).toHaveLength(0)
  })
  it('reads, archives and brings back on the server', async () => {
    const t = find('transcript')
    expect(t.unread).toBe(true); await mail.open(t.id); await sync(); expect(find('transcript').unread).toBe(false)
    const out = join(dir, 'f.pdf'), m = ms.thread(t.id)!.messages[0]!
    expect(m.files).toMatchObject([{ name: 'transcript.pdf' }])
    await mail.download(m.id, m.files[0]!.part, async () => out); expect(readFileSync(out, 'utf8')).toBe('%PDF-test')
    await mail.archive(t.id); await sync(); expect(ms.thread(t.id)).toMatchObject({ inInbox: false, count: 1, state: 'none' })
    await mail.unarchive(t.id); expect(ms.thread(t.id)).toMatchObject({ inInbox: true, count: 1 })
  })
  it('notices mail archived somewhere else and remembers label choices', async () => {
    const p = find('Partnership'), personal = ms.labels().find((l) => l.name === 'Personal')!.id
    ms.setLabel(p.id, personal)
    server.deliver(eml({ from: 'Agency <hello@agency.example>', subject: 'Another matter', id: 'a2', text: 'Hi' }))
    server.imap.folders?.INBOX; await sync()
    expect(find('Another matter').labelId).toBe(personal)
    ms.reconcile(p.accountId, 'inbox', new Set(), new Map(), '2000-01-01'); expect(ms.list({ box: 'inbox' })).toEqual([])
  })
  it('removes an account with all its mail', () => {
    ms.removeAccount(ms.accounts()[0]!.id)
    for (const t of ['threads', 'emails', 'drafts']) expect(db.prepare(`SELECT count(*) n FROM ${t}`).get()).toEqual({ n: 0 })
    expect(store.search('commission')).toEqual([])
  })
})

describe('tasks and notes from email', () => {
  const now = () => new Date(2026, 11, 21, 9)
  const open = () => { const db = new (openApp(join(mkdtempSync(join(tmpdir(), 'asistoo-')), 'a.db'), { raw: Buffer.alloc(32, 5) }).constructor as any)(':memory:') as Db; migrate(db); return db }
  const letter = (uid: number, days: number, x: object = {}) => ({ uid, messageId: `<${uid}@x>`, refs: [], threadKey: `t${uid}`, from: { name: 'Ana', email: 'ana@example.com' }, replyTo: '', to: [ME], cc: [], subject: `Letter ${uid}`, date: new Date(now().getTime() - days * 864e5), text: 'Please send the signed contract by 23 December. The fee is RM 500.', seen: false, auto: false, invite: false, files: [], ...x })
  const begin = () => { const db = open(), store = new Store(db, now), mailStore = new MailStore(db, now), acc = mailStore.addAccount({ email: ME, name: 'Sam', imapHost: 'x', imapPort: 1, smtpHost: 'x', smtpPort: 1 }, Buffer.from('x')); return { db, store, mailStore, acc, now } }
  it('keeps five days, and what still matters', () => {
    const p = begin(), { mailStore: m, store, db } = p
    for (const [u, d] of [[1, 1], [2, 5], [3, 9], [4, 20], [5, 20]] as const) m.add(p.acc, 'inbox', letter(u, d) as any, false)
    m.add(p.acc, 'sent', letter(6, 12, { from: { name: 'Sam', email: ME }, to: ['li@example.com'] }) as any, false); m.add(p.acc, 'sent', letter(7, 40, { from: { name: 'Sam', email: ME }, to: ['li@example.com'] }) as any, false)
    const tid = (s: string) => m.list({ box: 'all' }).find((t) => t.subject === s)!.id
    keep(p, tid('Letter 4'), { todo: 'Send the signed contract', due: '', note: '' }, 'Please send the signed contract'); m.saveDraft({ accountId: p.acc, threadId: tid('Letter 5'), to: 'x', cc: '', subject: 's', body: 'b', remindDays: null })
    while (m.dropSome(1)); expect(m.list({ box: 'all' }).map((t) => t.subject).sort()).toEqual(['Letter 1', 'Letter 2', 'Letter 4', 'Letter 5', 'Letter 6'])
    store.setTaskDone(store.listTasks('open')[0]!.id, true); while (m.dropSome(1)); expect(m.list({ box: 'all' }).some((t) => t.subject === 'Letter 4')).toBe(false)
    m.setDays(30); expect(m.since()).toBe('2026-11-21'); expect(() => m.setDays(0)).toThrow(/at least 1/); db.close()
  })
  it('writes down what an email asks for, once, and nothing that it does not say', () => {
    const p = begin(), { mailStore: m, store, db } = p, text = letter(1, 0).text; m.add(p.acc, 'inbox', letter(1, 0) as any, false)
    const [u] = m.unsorted(5), f = { todo: 'Send the signed contract to Ana', due: '2026-12-23', note: 'The fee is RM 500' }; expect(u!.look).toBe(true)
    keep(p, u!.id, f, text); expect(store.listTasks('open')).toMatchObject([{ title: 'Send the signed contract to Ana', dueDate: '2026-12-23', details: 'From an email by Ana: Letter 1' }])
    const notes = () => store.listNotes().map((n) => store.getNote(n.id)!.body); expect(notes()).toEqual([expect.stringContaining('RM 500')])
    keep(p, u!.id, f, text); expect([store.listTasks('open').length, notes().length]).toEqual([1, 1])
    keep(p, u!.id, { todo: '', due: '', note: 'The new fee is RM 650' }, 'The new fee is RM 650'); expect(notes()[0]).toMatch(/RM 500[^]*RM 650/)
    store.setTaskDone(store.listTasks('open')[0]!.id, true)
    for (const todo of ['Reply to Ana', 'none', '', 'Buy seventeen elephants tomorrow']) keep(p, u!.id, { todo, due: '', note: 'nothing' }, text); expect(store.listTasks('open')).toEqual([])
    m.setAiLabel(u!.id, m.labels()[0]!.id, 's'); m.noted(u!.id, u!.at); expect(m.unsorted(5)).toEqual([])
    m.add(p.acc, 'inbox', letter(2, -0.01, { threadKey: 't1' }) as any, false); expect(m.unsorted(5).map((x) => x.look)).toEqual([true]); m.setSetting('mail_tasks', 'off'); expect(m.unsorted(5)).toEqual([]); db.close()
  })
  it('only takes a day that fits the email', () => { expect([['2026-12-23', 'by 23 December'], ['2026-12-22', 'tomorrow'], ['2026-12-20', 'by 20 December'], ['2026-12-30', 'soon'], ['2026-02-31', '31'], ['x', ''], ['2024-12-23', 'Send it by 23 December, please'], ['', 'It is due tomorrow. Thanks'], ['', 'book the room before Friday.'], ['', 'by the 5th of January 2027'], ['', 'by Monday. Or before 3 January']].map(([d, t]) => readDue(d!, t!, '2026-12-21'))).toEqual(['2026-12-23', '2026-12-22', null, null, null, null, '2026-12-23', '2026-12-22', '2026-12-25', '2027-01-05', null]) })
})

describe('the end of an email', () => {
  const sign = 'Best regards,\nSam Sample'
  it.each([['Hi Emma,\n\nMonday is fine.\n\nBest,\n\nSam Sample', 'Hi Emma,\n\nMonday is fine.'], ['Monday is fine.\n\nBest,\nSam', 'Monday is fine.'], ['Monday is fine.\n\nKind regards,', 'Monday is fine.'], ['Monday is fine.\n\nThanks,\nSam', 'Monday is fine.'], ['Monday is fine.\n\nWarm regards,\n[Your name]', 'Monday is fine.'], ['ঠিক আছে।\n\nধন্যবাদ,\nSam', 'ঠিক আছে।']])('has the name only once: %j', (t, want) => expect(unsigned(t, sign)).toBe(want))
  it.each(['Monday is fine.', 'Could you send it?\n\nThank you', 'We need three things:\nthe passport\nthe photo', 'Please ask Sam', 'Best,\nSam', 'Emma wrote this.\n\nBest,\nEmma'])('leaves what the user wants to say: %j', (t) => expect(unsigned(t, sign)).toBe(t))
  it('keeps the greeting when the signature has none, or there is no signature', () => { expect(unsigned('Fine.\n\nBest,\nSam', 'Sam Sample\nSample Studio')).toBe('Fine.\n\nBest,'); expect(unsigned('Fine.\n\nBest,\nSam', '')).toBe('Fine.\n\nBest,\nSam') })
})

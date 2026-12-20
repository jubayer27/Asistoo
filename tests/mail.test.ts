import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseEnquiry } from '@shared/enquiry'
import { fillTemplate, findGaps, splitAddresses, splitQuoted } from '@shared/mail'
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
  const sync = async () => { await mail.sync(ms.accounts()[0]!.id); for (let i = 0; i < 100 && (mail as any).sorting; i++) await new Promise((r) => setTimeout(r, 10)) }
  const find = (s: string) => ms.list({ box: 'all' }).find((t) => t.subject.includes(s))!
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 5) }); arrived = []; asked.length = 0
    store = new Store(db); crm = new Crm(db, store); ms = new MailStore(db); server = await startServers()
    mail = new Mail(ms, box, ai, { changed() {}, arrived: (ids) => arrived.push(...ids) })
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
    expect(t('Old question')[1]).toBe('none')
    expect(t('Your offer')).toEqual(['Li', 'waiting', null])
    expect(asked.some((a) => a.includes('Everything must go'))).toBe(false)
    expect(ms.attention().items.map((i) => [i.email!.name, i.reason]).sort()).toEqual([['Agency', 'Unanswered 1 day'], ['Li', 'No reply for 5 days'], ['Nadia Khan', 'Unanswered 2 days'], ['Tania Akter', 'New enquiry']])
    expect(arrived).toEqual([]) // the first download is not news
    expect(store.search('commission').map((h) => h.kind)).toEqual(['email'])
    const n = ms.counts(); await sync(); expect(ms.counts()).toEqual(n); expect(ms.list({ box: 'all' })).toHaveLength(6)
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

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { quick } from '@shared/assistant'
import { newsStep } from '@shared/daily'
import { startOf } from '@shared/work'
import { openApp, type Db } from '../src/main/db/open'
import { Agent } from '../src/main/services/agent'
import { Assistant, type Parts } from '../src/main/services/assistant'
import { CalendarStore } from '../src/main/services/calendar-store'
import { CalendarService } from '../src/main/services/calendar'
import { Content } from '../src/main/services/content'
import { Crm } from '../src/main/services/crm'
import { Learning } from '../src/main/services/learning'
import { MailStore } from '../src/main/services/mail-store'
import { News } from '../src/main/services/news'
import { Store } from '../src/main/services/store'
import { Web } from '../src/main/services/web'

let now = new Date(2026, 11, 17, 10, 0)
const clock = () => now
let dir: string, db: Db, p: Parts, a: Assistant, did: string[], cal: CalendarStore, news: News, mail: MailStore, account: string, uid = 0
const ai: any = { status: async () => ({ model: '' }), article: async () => 'Short summary.', chat: async () => { throw new Error('Ollama is not running on this computer') } }
const story = (title: string, hours: number, source: string, text = '') => { const id = title.toLowerCase().replace(/\W+/g, '-'); db.prepare('INSERT INTO news_items (id, source_id, source, title, url, key, text, published) VALUES (?, (SELECT id FROM news_sources WHERE name = ?), ?, ?, ?, ?, ?, ?)').run(id, source, source, title, `https://example.com/${id}`, id, text, new Date(now.getTime() - hours * 3_600_000).toISOString()); return id }
const letter = (name: string, subject: string, body: string, seen = false) => { const from = `${name.toLowerCase().split(' ')[0]}@example.com`; return mail.add(account, 'inbox', { messageId: `m${++uid}@x`, refs: [], from: { name, email: from }, to: ['me@example.org'], cc: [], replyTo: '', subject, date: new Date(now.getTime() - uid * 60_000), invite: false, threadKey: null, text: body, quoted: '', files: [], uid, seen, auto: false, isForm: false } as any, false) }
beforeEach(() => {
  now = new Date(2026, 11, 17, 10, 0); dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }); did = []; uid = 0
  const store = new Store(db, clock), crm = new Crm(db, store, clock); cal = new CalendarStore(db, clock); mail = new MailStore(db, clock)
  news = new News(db, new Web(), ai, () => {}, clock); news.sync = async () => {}
  const computer: any = { canControl: true, apps: () => [], openUrl: async (u: string) => { did.push(`url ${u}`) }, running: async () => ['Safari', 'Notes'], quit: async (x: string) => { if (x === 'Notes') throw new Error('no'); did.push(`quit ${x}`) } }
  p = { store, crm, mailStore: mail, calStore: cal, news, learning: new Learning(db, clock), content: new Content(db, new Web(), ai, () => {}, clock), ai, computer, agent: new Agent(db, { store, crm, mailStore: mail, calStore: cal, content: {} as any, today: () => p.today() }, clock), calendar: new CalendarService(cal, {} as any, {} as any, { changed: () => {}, open: async () => {} }), mail: {} as any, search: () => [], today: () => ({ attention: [], news: [], events: [] }) as any } as unknown as Parts
  a = new Assistant(db, p, () => {}, clock, async () => {})
  account = mail.addAccount({ email: 'me@example.org', name: 'Me', imapHost: 'x', imapPort: 1, smtpHost: 'x', smtpPort: 1 }, Buffer.from('x'))
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const ask = async (t: string) => (await a.ask(t)).message

describe('news by voice', () => {
  it('offers general news to somebody who has chosen none, and adds nothing without a yes', async () => {
    expect((await ask('give me the news')).text).toMatch(/not chosen any news yet.*BBC World/)
    expect(news.sources()).toHaveLength(0)
    await ask('yes')
    expect(news.sources().map((s) => s.name)).toContain('Al Jazeera')
  })
  it('reads headlines, then opens, explains or saves the one that is meant', async () => {
    news.addStarters(['https://feeds.bbci.co.uk/news/world/rss.xml'])
    for (let i = 1; i <= 7; i++) story(`Story number ${i} about place ${i}`, i, 'BBC World', 'Some words about it. '.repeat(20))
    const r = await ask('okay so give me the news')
    expect(r.text).toMatch(/^Here is the news\. First, from BBC World: Story/); expect(r.text.match(/from BBC World/g)).toHaveLength(5)
    expect((await ask('open the second one')).text).toMatch(/^Opened "Story|opened/i); expect(did[0]).toMatch(/^url https:\/\/example\.com\/story-number/)
    await ask('give me the news')
    expect((await ask('tell me more about the first one')).text).toMatch(/Short summary\.|Some words about it/)
    expect((await ask('save the first one')).text).toMatch(/for later/i)
    await ask('give me the news'); expect((await ask('more news')).text).toMatch(/Here is the news|no more news/)
  })
  it('finds the news about one subject', async () => {
    news.addStarters(['https://feeds.bbci.co.uk/news/world/rss.xml'])
    story('New drones for rescue teams', 1, 'BBC World'); story('Drones over the harbour', 2, 'BBC World'); story('Rain in the north', 1, 'BBC World')
    const t = (await ask('find me some news about drones')).text
    expect(t).toMatch(/The latest about drones/); expect(t).not.toMatch(/Rain/)
  })
  it.each([['open the second one', { do: 'open', n: 1 }], ['more about the first one', { do: 'more', n: 0 }], ['save number three', { do: 'save', n: 2 }], ['more news', { do: 'next' }], ['remind me to call the first student tomorrow', null], ['open safari', null]])('%s', (t, want) => expect(newsStep(t)).toEqual(want))
})
describe('email by voice', () => {
  it('says what is new and who waits', async () => {
    letter('Rahim Uddin', 'Visa form', 'Can you send me the form?'); letter('Nadia Khan', 'Fee', 'When is the fee due?')
    const t = (await ask('do I have any new emails')).text
    expect(t).toMatch(/two unread emails/i); expect(t).toMatch(/Rahim Uddin about Visa form/)
  })
  it.each([['hey can you check my emails', 'mail', ''], ['read the latest email', 'mail', 'latest'], ['any emails from Rahim', 'mail', 'from Rahim'], ["reply to Rahim's email and tell him yes, that works", 'mail', 'Rahim'], ['reply to the first email saying I will call tomorrow', 'mail', 'the first email']])('%s', (t, round, about) => expect(startOf(t)).toMatchObject({ round, about }))
  it.each(['any emails from today', 'give me the news', 'fix a meeting with Rahim tomorrow at 3', 'any news from the calendar'])('%s is something else', (t) => expect(startOf(t)?.about ?? '').toBe(''))
  it('reads the newest one, also from somebody', async () => {
    letter('Nadia Khan', 'Fee', 'When is the fee due?'); letter('Rahim Uddin', 'Visa form', 'Can you send me the form?')
    expect((await ask('read the latest email')).text).toMatch(/Nadia Khan writes about Fee/)
    await ask('stop')
    expect((await ask('any emails from Rahim')).text).toMatch(/Rahim Uddin writes about Visa form/)
  })
})
describe('meetings by voice', () => {
  const list = () => cal.list('2026-12-17', '2026-12-31').map((e) => e.title)
  it('adds one at once, and asks only for what is missing', async () => {
    await ask('fix a meeting with Rahim tomorrow at 3'); expect(list()).toEqual(['Meeting with Rahim'])
    expect((await ask('set up a call with Nadia')).text).toBe('When is it?')
    expect((await ask('tomorrow')).text).toBe('At what time?')
    expect((await ask('at 5')).text).toMatch(/Nadia/); const e = cal.list('2026-12-18', '2026-12-18').find((x) => /Nadia/.test(x.title))!
    expect(new Date(e.start).getHours()).toBe(17)
  })
  it('cancels after a yes, and brings it back', async () => {
    await ask('fix a meeting with Rahim tomorrow at 3'); await ask('fix a meeting with Rahim on Monday at 3')
    expect((await ask('cancel the meeting with Rahim tomorrow')).acts[0]!.state).toBe('waiting'); expect(list()).toHaveLength(2)
    await ask('yes'); expect(cal.list('2026-12-18', '2026-12-18')).toHaveLength(0); expect(list()).toHaveLength(1)
    await ask('undo'); expect(list()).toHaveLength(2)
  })
})
describe('the computer', () => {
  it('puts what is to do with the tasks, not in a plain list', async () => { await ask('add buy milk to my to do list'); expect(p.store.listTasks('open').map((t) => t.title)).toEqual(['Buy milk']) })
  it('asks before it quits everything, and says what stayed open', async () => {
    expect((await ask('quit all apps')).text).toMatch(/Safari, Notes/); expect(did).toEqual([])
    expect((await ask('yes')).text).toMatch(/Still open: Notes/); expect(did).toEqual(['quit Safari'])
  })
  it('is honest about Bluetooth', async () => { expect((await ask('turn off bluetooth')).text).toMatch(process.platform === 'linux' ? /cannot switch Bluetooth/ : /not allowed to switch Bluetooth/) })
  it('leaves out the filler words', () => expect(quick('um, okay so, open Safari please', now)).toMatchObject({ tool: 'open', args: { what: 'Safari' } }))
})

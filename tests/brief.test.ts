import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addDays, toDay } from '@shared/dates'
import { nextRecall } from '@shared/learning'
import { HN, mentions, pageKey, rank, sameStory } from '@shared/news'
import { openApp, type Db } from '../src/main/db/open'
import type { Ai } from '../src/main/services/ai'
import { CalendarStore } from '../src/main/services/calendar-store'
import { Day } from '../src/main/services/day'
import { Learning } from '../src/main/services/learning'
import { News } from '../src/main/services/news'
import { Store } from '../src/main/services/store'
import { isPrivate, plain, readArticle, readFeed, Web } from '../src/main/services/web'
// @ts-expect-error plain JavaScript helper
import { startNews } from './news-server.mjs'

let dir: string, db: Db
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) }) })
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })

describe('ranking', () => {
  const now = new Date(), item = (title: string, x = {}) => ({ title, text: '', published: new Date(now.getTime() - 36e5).toISOString(), points: 0, also: [], sourceId: 's', ...x })
  it('recognises the same page and the same story', () => {
    expect(pageKey('https://www.Site.com/a/?utm_source=x&b=2&a=1')).toBe(pageKey('http://site.com/a?a=1&b=2'))
    expect(pageKey('https://site.com/a?id=1')).not.toBe(pageKey('https://site.com/a?id=2'))
    expect(sameStory('Google launches new Gemini model for phones', 'Google launches Gemini model for phones')).toBe(true)
    expect(sameStory('Electron 45.1 released with new security fixes', 'Electron 45.2 released with new security fixes')).toBe(false)
    expect(sameStory('v1', 'v1')).toBe(false)
  })
  it('matches whole words, in any language', () => {
    expect(mentions('He said so', 'AI')).toBe(false)
    expect(mentions('New AI tools', 'ai')).toBe(true)
    expect(mentions('Student visas', 'visa')).toBe(true)
    expect(mentions('Learn C++ today', 'c++')).toBe(true)
    expect(mentions('ঢাকায় নতুন প্রযুক্তি মেলা', 'প্রযুক্তি')).toBe(true)
  })
  it('puts interests first, leaves out muted words and spreads sources', () => {
    const out = rank([item('Phones are popular', { points: 900 }), item('Scholarship news', { sourceId: 'b' }), item('Crypto scholarship')], { interests: ['scholarship'], muted: ['crypto'] }, {}, now)
    expect(out.map((i) => i.title)).toEqual(['Scholarship news', 'Phones are popular'])
    expect(out[0]!.why).toEqual(['scholarship'])
    const many = rank([item('One'), item('Two'), item('Three'), item('Other', { sourceId: 'b', published: new Date(now.getTime() - 5 * 36e5).toISOString() })], { interests: [], muted: [] }, {}, now)
    expect(many.findIndex((i) => i.title === 'Other')).toBe(1)
    expect(many).toHaveLength(4)
  })
})

describe('web reader', () => {
  let site: Awaited<ReturnType<typeof startNews>>
  beforeEach(async () => { site = await startNews() })
  afterEach(() => site.stop())
  it('refuses addresses inside this computer or network', async () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1', '::ffff:7f00:1']) expect(isPrivate(ip), ip).toBe(true)
    for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) expect(isPrivate(ip), ip).toBe(false)
    const web = new Web()
    for (const u of [site.url, 'http://localhost:11434/', 'http://2130706433/', 'http://[::1]/', 'http://0/']) await expect(web.get(u), u).rejects.toThrow('not on the public internet')
    await expect(web.get('file:///etc/passwd')).rejects.toThrow('normal web addresses')
    expect(site.hits).toHaveLength(0)
  })
  it('follows redirects safely and limits size', async () => {
    const web = new Web(site.url)
    expect((await web.get(`${site.url}/go`)).url).toBe(`${site.url}/tech.xml`)
    await expect(web.get(`${site.url}/inward`)).rejects.toThrow('not on the public internet')
    await expect(web.get(`${site.url}/loop`)).rejects.toThrow('redirecting')
    await expect(web.get(`${site.url}/big`)).rejects.toThrow('too large')
  })
  it('reads feeds and articles', async () => {
    expect(plain('a<br>b &amp; c<script>x</script>')).toBe('a b & c')
    expect(readFeed('<html>hi</html>', site.url)).toBeNull()
    const web = new Web(site.url), feed = readFeed((await web.get(`${site.url}/tech.xml`)).text, `${site.url}/tech.xml`)!
    expect(feed.title).toBe('Tech Daily')
    expect(feed.items.map((i) => i.url.replace(site.url, ''))).toEqual(['/other/local', '/a/visa', '/a/phone', '/a/old'])
    expect(feed.items[1]).toMatchObject({ title: 'Scholarships & visas: what changes for students in 2027', text: 'New rules for student visas.' })
    const text = readArticle((await web.get(`${site.url}/a/x`)).text)
    expect(text).toContain('Paragraph 3')
    expect(text).not.toMatch(/Menu|Cookie|evil/)
  })
})

describe('news', () => {
  let site: Awaited<ReturnType<typeof startNews>>, news: News, asked: string[], model: string | null
  beforeEach(async () => {
    site = await startNews(); asked = []; model = null
    const ai = { status: async () => ({ model }), article: async (t: string, x: string) => { asked.push(x); return `Short: ${t}` } } as unknown as Ai
    news = new News(db, new Web(site.url), ai, () => {}, undefined, `${site.url}/hn`)
  })
  afterEach(async () => { news.stop(); await news.sync(); await site.stop() })
  const setup = async () => { await news.addSource(`${site.url}/tech.xml`); await news.addSource('news.ycombinator.com'); await news.sync(); await news.sync() }

  it('finds the feed of a site, joins duplicates and ranks by interest', async () => {
    news.setPrefs({ interests: ['visa', 'Visa'], muted: ['celebrity'], summaries: false })
    expect(news.prefs().interests).toHaveLength(1)
    await setup()
    expect(await news.addSource(`${site.url}/blog`)).toBe('A Blog')
    await news.sync()
    await expect(news.addSource(`${site.url}/plain`)).rejects.toThrow('No news feed')
    const top = news.list({ box: 'top' })
    expect(top[0]).toMatchObject({ title: 'Scholarships & visas: what changes for students in 2027', why: ['Visa'] })
    expect(top.filter((i) => i.title.startsWith('Small local'))).toHaveLength(1)
    expect(top.find((i) => i.title.startsWith('Small local'))!.also).toHaveLength(1)
    expect(top.map((i) => i.title).join()).not.toMatch(/celebrity|old story|Not a web/)
    expect(top.find((i) => i.title.startsWith('Ask HN'))).toMatchObject({ url: `${HN}item?id=2`, text: 'Tell us & why' })
    expect(top.find((i) => i.title.startsWith('How I plan'))!.url).toBe(`${site.url}/a/videos`)
  })
  it('keeps choices, checks cheaply and keeps old stories when a site fails', async () => {
    await setup()
    const [a, b] = news.list({ box: 'latest' })
    news.hide(a!.id, true); news.save(b!.id, true); news.read(b!.id)
    await news.sync(true)
    expect(site.hits.some((h: any) => h.headers['if-none-match'] === '"t1"')).toBe(true)
    expect(news.list({ box: 'latest' }).some((i) => i.id === a!.id)).toBe(false)
    expect(news.list({ box: 'saved' })).toMatchObject([{ id: b!.id, read: true }])
    expect(news.search(b!.title.split(' ')[0]!)).toHaveLength(1)
    site.broken = true
    await news.sync(true)
    expect(news.sources().every((s) => /refused/.test(s.error))).toBe(true)
    expect(news.list({ box: 'latest' }).length).toBeGreaterThan(0)
    for (const s of news.sources()) news.removeSource(s.id)
    expect(news.list({ box: 'latest' })).toHaveLength(0)
    expect(news.list({ box: 'saved' })).toMatchObject([{ id: b!.id, sourceId: null }])
  })
  it('summarises the article itself, and prepares the top stories once', async () => {
    model = 'm'
    await setup()
    for (let i = 0; i < 400 && news.brief(5).some((x) => !x.summary && x.url.includes('/a/')); i++) await new Promise((r) => setTimeout(r, 20))
    const done = news.brief(5).filter((i) => i.summary)
    expect(done.length).toBeGreaterThan(1)
    expect(asked[0]).toContain('Paragraph 1')
    const n = asked.length
    await news.sync(true)
    await new Promise((r) => setTimeout(r, 80))
    expect(asked.length).toBe(n)
  })
})

describe('learning', () => {
  let t = new Date(2026, 11, 17, 10), l: Learning
  beforeEach(() => { t = new Date(2026, 11, 17, 10); l = new Learning(db, () => t) })
  it('spaces questions further apart each time', () => {
    expect(nextRecall(0, 'good', '2026-12-17')).toEqual({ step: 1, due: '2026-12-18' })
    expect(nextRecall(2, 'good', '2026-12-17').due).toBe('2026-12-24')
    expect(nextRecall(2, 'easy', '2026-12-17').due).toBe('2027-01-02')
    expect(nextRecall(5, 'again', '2026-12-17')).toEqual({ step: 0, due: '2026-12-17' })
    expect(nextRecall(6, 'easy', '2026-12-17').step).toBe(6)
  })
  it('tracks progress, questions and study time', () => {
    const id = l.save({ name: 'Databases', weeklyMinutes: 60 }), r = l.addResource(id, { title: 'Guide', url: 'https://a.example/x' })
    expect(l.addResource(id, { title: 'Again', url: 'https://a.example/x' })).toBe(r)
    expect(() => l.addResource(id, { title: 'Bad', url: 'javascript:alert(1)' })).toThrow('full web address')
    l.setResource(r, true)
    const c = l.saveCard({ topicId: id, front: 'Q', back: 'A' })
    expect(l.queue()).toHaveLength(0)
    l.start(id)
    expect(() => l.start(id)).toThrow('running')
    l.log(id, { minutes: 25, note: 'Indexes' })
    expect(l.studying()).toBeNull()
    l.log(id, { minutes: 30, note: '', day: '2026-12-01' })
    expect(l.home().topics[0]).toMatchObject({ resources: 1, finished: 1, weekMinutes: 25, totalMinutes: 55, due: 0 })
    t = new Date(2026, 11, 18, 9)
    expect(l.queue().map((q) => q.id)).toEqual([c])
    l.save({ id, status: 'paused' })
    expect(l.home().due).toBe(0)
    l.save({ id, status: 'active' }); l.grade(c, 'good')
    expect(l.queue()).toHaveLength(0)
    expect(l.search('guide')).toMatchObject([{ kind: 'topic', id }])
    l.start(id); l.remove(id)
    expect(l.home()).toMatchObject({ topics: [], due: 0, studying: null })
    l.restore(id)
    expect(l.get(id)!.sessions).toHaveLength(2)
    l.addSample(); l.removeSample()
    expect(l.home().topics).toHaveLength(1)
  })
})

describe('day', () => {
  it('plans, reviews and says when, once a day', () => {
    let t = new Date(2026, 11, 17, 8, 0)
    const clock = () => t, store = new Store(db, clock), l = new Learning(db, clock), d = new Day(db, store, new CalendarStore(db, clock), l, clock), today = toDay(t), next = addDays(today, 1)
    expect(d.takeNotice()).toBeNull()
    t = new Date(2026, 11, 17, 9, 0)
    expect(d.takeNotice()).toBe('morning')
    expect(d.takeNotice()).toBeNull()
    const a = store.createTask({ title: 'A', dueDate: today }), b = store.createTask({ title: 'B' }), c = store.createTask({ title: 'C', dueDate: next })
    expect(() => d.save(today, { focus: ['1', '2', '3', '4'] })).toThrow('at most 3')
    d.save(today, { focus: [a.id, b.id], planned: true })
    store.setTaskDone(a.id, true)
    expect(d.get()).toMatchObject({ planned: true, reviewed: false, done: 1, unfinished: [{ id: b.id }], tomorrowTasks: [{ id: c.id }] })
    t = new Date(2026, 11, 17, 19, 0)
    expect(d.takeNotice()).toBe('evening')
    d.save(today, { note: 'Good day', reviewed: true }); d.save(next, { focus: [c.id] })
    expect(d.get().tomorrowFocus).toEqual([c.id])
    t = new Date(2026, 11, 18, 13, 0)
    expect(d.takeNotice()).toBeNull()
    expect(d.get()).toMatchObject({ focus: [{ id: c.id }], planned: false, lastNote: { day: today, text: 'Good day' } })
    d.setTimes({ morning: null, evening: '20:00' })
    t = new Date(2026, 11, 18, 9, 0)
    expect(d.takeNotice()).toBeNull()
    store.deleteTask(c.id)
    expect(d.focus()).toEqual([])
  })
})

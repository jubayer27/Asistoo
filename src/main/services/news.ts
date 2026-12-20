import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { fromDay, toDay } from '@shared/dates'
import { HN, pageKey, rank, sameStory, STARTERS, type NewsBox, type NewsItem, type NewsPrefs, type NewsSetup, type NewsSource } from '@shared/news'
import type { SearchHit } from '@shared/types'
import type { Db } from '../db/open'
import type { Ai } from './ai'
import { findFeeds, plain, readArticle, readFeed, type FeedItem, type Web } from './web'

type Row = Record<string, any>
type Found = FeedItem & { points?: number; comments?: number; commentsUrl?: string }
const id = z.string().min(1).max(64)
const terms = z.array(z.string().trim().min(1).max(60)).max(60)
const prefsShape = z.strictObject({ interests: terms, muted: terms, summaries: z.boolean() })
const DAY = 86_400_000
/** Stories older than this are dropped, unless the user saved them. */
const KEEP = 14 * DAY
const HN_API = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40'
const GITHUB = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/releases\.atom$/

export class News {
  private stopped = false
  private checking: Promise<void> | null = null
  constructor(private db: Db, private web: Web, private ai: Ai, private changed: () => void, private now: () => Date = () => new Date(), private hn = HN_API) {}

  stop() { this.stopped = true }
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }

  // Sources and interests
  prefs(): NewsPrefs {
    const r = this.rows(`SELECT value FROM settings WHERE key = 'news'`)[0]
    return r ? prefsShape.parse(JSON.parse(r.value)) : { interests: [], muted: [], summaries: true }
  }
  setPrefs(raw: NewsPrefs) {
    const p = prefsShape.parse(raw), once = (x: string[]) => [...new Map(x.map((t) => [t.toLowerCase(), t])).values()]
    this.run(`INSERT INTO settings VALUES ('news', ?) ON CONFLICT DO UPDATE SET value = excluded.value`, JSON.stringify({ ...p, interests: once(p.interests), muted: once(p.muted) }))
  }
  sources(): NewsSource[] {
    return this.rows(`SELECT s.*, (SELECT count(*) FROM news_items i WHERE i.source_id = s.id) AS n FROM news_sources s ORDER BY s.name COLLATE NOCASE`)
      .map((r) => ({ id: r.id, name: r.name, url: r.url, enabled: !!r.enabled, checkedAt: r.checked_at, error: r.error, count: r.n }))
  }
  setup(): NewsSetup { return { ...this.prefs(), sources: this.sources(), checking: !!this.checking } }
  private insert(name: string, url: string) {
    this.run('INSERT INTO news_sources (id, name, url, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (url) DO UPDATE SET enabled = 1', randomUUID(), name, url, this.now().toISOString())
  }
  addStarters(urls: string[]) {
    const want = z.array(z.string()).max(STARTERS.length).parse(urls)
    for (const s of STARTERS) if (want.includes(s.url)) this.insert(s.name, s.url)
    void this.sync()
  }
  /** Accepts any address and works out where its feed is. */
  async addSource(raw: string): Promise<string> {
    const text = z.string().trim().min(1, 'Enter a web address').max(2000).parse(raw)
    let url: URL
    try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d/.test(text) ? text : `https://${text}`) } catch { throw new Error('That is not a web address') }
    const host = url.hostname.replace(/^www\./, ''), repo = url.pathname.match(/^\/([\w.-]+)\/([\w.-]+)/)
    if (host === 'news.ycombinator.com') { this.insert('Hacker News', HN); void this.sync(); return 'Hacker News' }
    if (host === 'github.com' && repo && !url.pathname.endsWith('.atom')) url = new URL(`https://github.com/${repo[1]}/${repo[2]!.replace(/\.git$/, '')}/releases.atom`)
    if (/(^|\.)reddit\.com$/.test(host)) throw new Error('Reddit does not let apps read it this way. Try a blog, YouTube channel or GitHub project.')
    const page = await this.web.get(url.href)
    if (page.status >= 400) throw new Error(page.status === 404 ? 'That page does not exist' : `That site refused the request (${page.status})`)
    let feed = readFeed(page.text, page.url), at = page.url
    for (const next of feed ? [] : [...findFeeds(page.text, page.url).slice(0, 2), ...['/feed', '/rss.xml', '/atom.xml', '/index.xml'].map((p) => new URL(p, page.url).href)]) {
      const p = await this.web.get(next).catch(() => null)
      if (p && p.status < 400 && (feed = readFeed(p.text, p.url))) { at = p.url; break }
    }
    if (!feed) throw new Error('No news feed was found there. Try the address of the blog or its RSS link.')
    const gh = at.match(GITHUB), name = gh ? `${gh[2]} releases` : feed.title || host
    this.insert(name, at)
    void this.sync()
    return name
  }
  setSource(sid: string, raw: { name?: string; enabled?: boolean }) {
    const p = z.strictObject({ name: z.string().trim().min(1, 'A source needs a name').max(120).optional(), enabled: z.boolean().optional() }).parse(raw)
    if (p.name) { this.run('UPDATE news_sources SET name = ? WHERE id = ?', p.name, id.parse(sid)); this.run('UPDATE news_items SET source = ? WHERE source_id = ?', p.name, sid) }
    if (p.enabled !== undefined) this.run('UPDATE news_sources SET enabled = ? WHERE id = ?', +p.enabled, id.parse(sid))
  }
  /** Saved stories stay. */
  removeSource(sid: string) {
    this.db.transaction(() => {
      this.run('DELETE FROM news_items WHERE source_id = ? AND saved = 0', id.parse(sid))
      this.run('DELETE FROM news_sources WHERE id = ?', sid)
    })()
  }

  // Checking for news
  sync(force = false): Promise<void> {
    if (this.checking) return this.checking
    const before = new Date(this.now().getTime() - 55 * 60_000).toISOString()
    const due = this.rows(`SELECT * FROM news_sources WHERE enabled = 1 ${force ? '' : 'AND (checked_at IS NULL OR checked_at < ?)'}`, ...(force ? [] : [before]))
    if (!due.length || this.stopped) return Promise.resolve()
    this.checking = (async () => {
      const queue = [...due]
      await Promise.all(Array.from({ length: 4 }, async () => { for (let s = queue.shift(); s && !this.stopped; s = queue.shift()) await this.check(s) }))
      if (!this.stopped) this.purge()
    })().finally(() => { this.checking = null; if (!this.stopped) { this.changed(); void this.prepare() } })
    this.changed()
    return this.checking
  }
  private async check(s: Row) {
    let error = '', etag = s.etag, modified = s.modified
    try {
      const isHn = s.url === HN, r = await this.web.get(isHn ? this.hn : s.url, { ...(etag && { 'if-none-match': etag }), ...(modified && { 'if-modified-since': modified }) })
      if (this.stopped) return
      if (r.status !== 304) {
        if (r.status >= 400) throw new Error(r.status === 404 || r.status === 410 ? 'This feed no longer exists' : `The site refused the request (${r.status})`)
        const items = isHn ? readHn(r.text) : readFeed(r.text, r.url)?.items
        if (!items) throw new Error('This address no longer gives a news feed')
        this.store(s, items)
        etag = r.etag; modified = r.modified
      }
    } catch (e) { error = e instanceof SyntaxError ? 'This address no longer gives a news feed' : (e as Error).message }
    if (!this.stopped) this.run('UPDATE news_sources SET checked_at = ?, error = ?, etag = ?, modified = ? WHERE id = ?', this.now().toISOString(), error, etag, modified, s.id)
  }
  private store(s: Row, found: Found[]) {
    const now = this.now(), repo = (s.url as string).match(GITHUB)?.[2]
    this.db.transaction(() => {
      // The source may have been removed while it was being read.
      if (!this.rows('SELECT 1 FROM news_sources WHERE id = ?', s.id).length) return
      const recent = this.rows('SELECT id, key, title, source_id, also FROM news_items WHERE published > ?', new Date(now.getTime() - 4 * DAY).toISOString())
      const fresh = found.map((f) => ({ ...f, published: !f.published || Date.parse(f.published) > now.getTime() ? now.toISOString() : f.published }))
        .filter((f) => now.getTime() - Date.parse(f.published) < KEEP).sort((a, b) => b.published.localeCompare(a.published)).slice(0, 60)
      for (const f of fresh) {
        const key = pageKey(f.url), bare = f.title || f.text.slice(0, 100), title = repo && !bare.toLowerCase().includes(repo.toLowerCase()) ? `${repo} ${bare}` : bare
        const same = this.rows('SELECT id, source_id, also FROM news_items WHERE key = ?', key)[0]
        if (same) this.run('UPDATE news_items SET points = max(points, ?), comments = max(comments, ?), comments_url = CASE WHEN comments_url = \'\' THEN ? ELSE comments_url END, text = CASE WHEN text = \'\' THEN ? ELSE text END WHERE id = ?', f.points ?? 0, f.comments ?? 0, f.commentsUrl ?? '', f.text, same.id)
        const twin = same ?? recent.find((r) => r.source_id !== s.id && sameStory(r.title, title))
        if (twin) {
          const also = JSON.parse(twin.also) as string[]
          if (twin.source_id !== s.id && !also.includes(s.name)) { twin.also = JSON.stringify([...also, s.name]); this.run('UPDATE news_items SET also = ? WHERE id = ?', twin.also, twin.id) }
          continue
        }
        const row = { id: randomUUID(), key, title, source_id: s.id, also: '[]' }
        this.run('INSERT INTO news_items (id, source_id, source, key, title, url, text, published, points, comments, comments_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          row.id, s.id, s.name, key, title, f.url, f.text, f.published, f.points ?? 0, f.comments ?? 0, f.commentsUrl ?? '')
        recent.push(row)
      }
    })()
  }
  purge() { this.run('DELETE FROM news_items WHERE saved = 0 AND published < ?', new Date(this.now().getTime() - KEEP).toISOString()) }

  // Reading
  private item(r: Row): NewsItem {
    return { id: r.id, title: r.title, url: r.url, source: r.source, sourceId: r.source_id, also: JSON.parse(r.also), text: r.text, summary: r.summary, published: r.published, points: r.points, comments: r.comments, commentsUrl: r.comments_url, saved: !!r.saved, read: !!r.read, why: [] }
  }
  get(nid: string): NewsItem {
    const r = this.rows('SELECT * FROM news_items WHERE id = ?', id.parse(nid))[0]
    if (!r) throw new Error('That story is no longer here')
    return this.item(r)
  }
  list(raw: { box: NewsBox; sourceId?: string | null }): NewsItem[] {
    const { box, sourceId } = z.strictObject({ box: z.enum(['top', 'latest', 'saved']), sourceId: id.nullable().optional() }).parse(raw), now = this.now()
    const where = box === 'saved' ? 'i.saved = 1' : `i.hidden = 0 AND s.enabled = 1 AND i.published > '${new Date(now.getTime() - (box === 'top' ? 3 * DAY : KEEP)).toISOString()}'`
    const items = this.rows(`SELECT i.* FROM news_items i LEFT JOIN news_sources s ON s.id = i.source_id WHERE ${where} ${sourceId ? 'AND i.source_id = ?' : ''} ORDER BY ${box === 'saved' ? 'i.acted_at' : 'i.published'} DESC LIMIT 600`, ...(sourceId ? [sourceId] : [])).map((r) => this.item(r))
    if (box === 'saved') return items
    const prefs = this.prefs(), ranked = rank(items, prefs, this.liking(), now)
    return (box === 'top' ? ranked : ranked.sort((a, b) => b.published.localeCompare(a.published))).slice(0, box === 'top' ? 40 : 150)
  }
  /** Only earlier days count, so the list does not move while it is being read. */
  private liking(): Record<string, number> {
    return Object.fromEntries(this.rows('SELECT source_id, sum(saved * 2 + read) AS good, sum(hidden) AS bad, count(*) AS n FROM news_items WHERE acted_at < ? AND source_id IS NOT NULL GROUP BY source_id', fromDay(toDay(this.now())).toISOString())
      .map((r) => [r.source_id, Math.max(-1, Math.min(1, (r.good - r.bad) / (r.n + 4)))]))
  }
  brief(n = 4): NewsItem[] { return this.list({ box: 'top' }).filter((i) => !i.read && !i.saved).slice(0, n) }
  private act(nid: string, set: string, ...a: unknown[]) { this.get(nid); this.run(`UPDATE news_items SET ${set}, acted_at = ? WHERE id = ?`, ...a, this.now().toISOString(), nid) }
  /** Opening a saved story does not move it in the saved list. */
  read(nid: string) { if (this.get(nid).saved) this.run('UPDATE news_items SET read = 1 WHERE id = ?', nid); else this.act(nid, 'read = 1') }
  save(nid: string, on: boolean) { this.act(nid, 'saved = ?, hidden = 0', +z.boolean().parse(on)) }
  hide(nid: string, on: boolean) { this.act(nid, 'hidden = ?', +z.boolean().parse(on)) }

  /** Reads the article and writes a short summary with the local AI. */
  async summarise(nid: string) {
    const item = this.get(nid), page = await this.web.get(item.url).catch(() => null)
    const body = page && page.status < 400 && /html/i.test(page.type) ? readArticle(page.text) : ''
    const text = body.length > 500 ? body : item.text
    if (text.length < 200) throw new Error('This page cannot be read here. Open it instead.')
    const summary = await this.ai.article(item.title, text.slice(0, 9000))
    if (this.stopped) return
    if (!summary) throw new Error('The local AI gave no usable summary. Open the story instead.')
    this.run('UPDATE news_items SET summary = ? WHERE id = ?', summary, nid)
  }
  /** Has summaries of the top stories ready before they are needed. Each story is tried once. */
  private async prepare() {
    if (!this.prefs().summaries) return
    const todo = this.brief(5).filter((i) => !i.summary && !this.rows('SELECT tried FROM news_items WHERE id = ?', i.id)[0]?.tried)
    if (!todo.length || !(await this.ai.status()).model) return
    for (const i of todo) {
      if (this.stopped || this.checking) return
      this.run('UPDATE news_items SET tried = 1 WHERE id = ?', i.id)
      try { await this.summarise(i.id); if (!this.stopped) this.changed() } catch { /* the feed's own text is shown instead */ }
    }
  }

  search(raw: string): SearchHit[] {
    const words = z.string().max(200).parse(raw).trim().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return this.rows(`SELECT * FROM news_items WHERE saved = 1 AND ${words.map(() => `(title || ' ' || source || ' ' || summary) LIKE ? ESCAPE '\\'`).join(' AND ')} ORDER BY acted_at DESC LIMIT 5`, ...words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`))
      .map((r) => ({ kind: 'news' as const, id: r.id, title: r.title, snippet: r.source, done: false }))
  }
  exportAll() { return { news: { ...this.prefs(), sources: this.sources().map(({ name, url }) => ({ name, url })), saved: this.list({ box: 'saved' }).map(({ title, url, source, summary }) => ({ title, url, source, summary })) } } }
}

function readHn(json: string): Found[] {
  const { hits } = z.object({ hits: z.array(z.object({ objectID: z.string(), title: z.string(), url: z.string().nullish(), points: z.number().nullish(), num_comments: z.number().nullish(), created_at: z.string(), story_text: z.string().nullish() })) }).parse(JSON.parse(json))
  return hits.map((h) => {
    const talk = `${HN}item?id=${h.objectID}`, when = Date.parse(h.created_at)
    return { title: h.title, url: h.url && /^https?:\/\//.test(h.url) && URL.canParse(h.url) ? h.url : talk, text: plain(h.story_text ?? '').slice(0, 700), published: Number.isNaN(when) ? null : new Date(when).toISOString(), points: h.points ?? 0, comments: h.num_comments ?? 0, commentsUrl: talk }
  })
}

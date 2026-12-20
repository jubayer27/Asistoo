import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { DomUtils, parseDocument } from 'htmlparser2'
import { z } from 'zod'
import { FORMATS, PLATFORMS, videoId, type Channel, type ContentDetail, type ContentFile, type ContentInput, type ContentItem, type ContentPrefs, type ContentSetup, type ContentStage, type Post, type PostInput, type Snippet, type Video, type Writing } from '@shared/content'
import { addDays, toDay, toTime } from '@shared/dates'
import type { SearchHit } from '@shared/types'
import type { Db } from '../db/open'
import type { Ai } from './ai'
import { findFeeds, type Web } from './web'

type Row = Record<string, any>
const id = z.string().min(1).max(64), long = z.string().max(500_000)
const title = z.string().trim().min(1, 'Give it a title').max(300)
const link = z.string().trim().max(2000).refine((u) => !u || (URL.canParse(u) && /^https?:/.test(u)), 'Enter a full web address, starting with https://')
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable()
const count = z.number().int('Enter a whole number').min(0, 'Enter a number of 0 or more').max(1e12).nullable()
const itemShape = z.strictObject({
  id: id.optional(), title: title.optional(), stageId: id.optional(), format: z.string().trim().max(60).optional(), tags: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  hook: z.string().max(5000).optional(), notes: long.optional(), outline: long.optional(), script: long.optional(), sourceTitle: z.string().max(500).optional(), sourceUrl: link.optional()
})
const postShape = z.strictObject({ id: id.optional(), itemId: id.optional(), platform: z.string().trim().min(1, 'Choose where it goes out').max(60).optional(), text: z.string().max(100_000).optional(), day: day.optional(), time: time.optional(), url: link.optional(), views: count.optional(), likes: count.optional(), comments: count.optional() })
const prefsShape = z.strictObject({
  platforms: z.array(z.strictObject({ name: z.string().trim().min(1, 'Each place needs a name').max(60), url: link, limit: z.number().int().min(1).max(1_000_000).nullable() })).min(1, 'Keep at least one place').max(30),
  formats: z.array(z.string().trim().min(1).max(60)).min(1, 'Keep at least one format').max(30), voice: z.string().max(4000)
})
const COLUMNS = { title: 'title', stageId: 'stage_id', format: 'format', hook: 'hook', notes: 'notes', outline: 'outline', script: 'script', sourceTitle: 'source_title', sourceUrl: 'source_url' } as const
const POST = `SELECT p.*, i.title FROM content_posts p JOIN content_items i ON i.id = p.item_id AND i.deleted_at IS NULL`
const FEED = /^https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=[\w-]+$/

export class Content {
  private checking: Promise<void> | null = null
  private stopped = false
  /** feed: only for tests, the stand-in for YouTube. */
  constructor(private db: Db, private web: Web, private ai: Ai, private changed: () => void, private now: () => Date = () => new Date(), private feed: string | null = null) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }
  private stamp() { return this.now().toISOString() }
  private get<T>(key: string): T | null { const r = this.rows('SELECT value FROM settings WHERE key = ?', key)[0]; return r ? (JSON.parse(r.value) as T) : null }
  private set(key: string, v: unknown) { if (v === null) this.run('DELETE FROM settings WHERE key = ?', key); else this.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', key, JSON.stringify(v)) }

  // Setup
  prefs(): ContentPrefs { return this.get<ContentPrefs>('content') ?? { platforms: PLATFORMS, formats: FORMATS, voice: '' } }
  setPrefs(raw: ContentPrefs) {
    const p = prefsShape.parse(raw), names = p.platforms.map((x) => x.name.toLowerCase())
    if (new Set(names).size < names.length) throw new Error('Two places have the same name')
    this.set('content', { ...p, formats: [...new Set(p.formats)] })
  }
  stages(): ContentStage[] {
    return this.rows('SELECT s.*, (SELECT count(*) FROM content_items i WHERE i.stage_id = s.id AND i.deleted_at IS NULL) AS n FROM content_stages s ORDER BY position').map((r) => ({ id: r.id, name: r.name, done: !!r.done, count: r.n }))
  }
  setup(): ContentSetup { const c = this.get<Channel & { url: string }>('channel'); return { ...this.prefs(), stages: this.stages(), channel: c && { name: c.name, checkedAt: c.checkedAt, error: c.error }, checking: !!this.checking } }
  private both() { const s = this.stages(); if (!s.some((x) => x.done) || s.every((x) => x.done)) throw new Error('Keep at least one stage for work and one for finished content') }
  saveStage(raw: { id?: string; name: string; done: boolean }) {
    const s = z.strictObject({ id: id.optional(), name: z.string().trim().min(1, 'A stage needs a name').max(60), done: z.boolean() }).parse(raw)
    this.db.transaction(() => {
      if (s.id) this.run('UPDATE content_stages SET name = ?, done = ? WHERE id = ?', s.name, +s.done, s.id)
      else this.run('INSERT INTO content_stages VALUES (?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM content_stages))', randomUUID(), s.name, +s.done)
      this.both()
    })()
  }
  orderStages(raw: string[]) { const ids = z.array(id).max(100).parse(raw); this.db.transaction(() => ids.forEach((s, i) => this.run('UPDATE content_stages SET position = ? WHERE id = ?', i, s)))() }
  removeStage(sid: string, moveTo: string | null) {
    this.db.transaction(() => {
      const used = this.rows('SELECT count(*) AS n FROM content_items WHERE stage_id = ?', id.parse(sid))[0]!.n
      if (used) {
        // Deleted items can still be brought back, so they move as well.
        const to = moveTo ?? this.stages().find((s) => s.id !== sid)?.id
        if (!to || to === sid || !this.stages().some((s) => s.id === to)) throw new Error('Choose another stage for its content')
        if (!moveTo && this.stages().find((s) => s.id === sid)?.count) throw new Error('Choose another stage for its content')
        this.run('UPDATE content_items SET stage_id = ? WHERE stage_id = ?', to, sid)
      }
      this.run('DELETE FROM content_stages WHERE id = ?', sid)
      this.both()
    })()
  }

  // Content
  private item(r: Row): ContentItem {
    const out = this.rows('SELECT platform, day, time, published_at FROM content_posts WHERE item_id = ? ORDER BY day IS NULL, day, time', r.id), n = out.find((p) => !p.published_at && p.day)
    return { id: r.id, title: r.title, stageId: r.stage_id, format: r.format, tags: JSON.parse(r.tags), next: n ? { platform: n.platform, day: n.day, time: n.time } : null, posts: out.length, published: out.filter((p) => p.published_at).length, updatedAt: r.updated_at }
  }
  list(): ContentItem[] { return this.rows('SELECT * FROM content_items WHERE deleted_at IS NULL ORDER BY updated_at DESC').map((r) => this.item(r)) }
  private row(iid: string): Row { const r = this.rows('SELECT * FROM content_items WHERE id = ? AND deleted_at IS NULL', id.parse(iid))[0]; if (!r) throw new Error('That content no longer exists'); return r }
  detail(iid: string): ContentDetail | null {
    const r = this.rows('SELECT * FROM content_items WHERE id = ? AND deleted_at IS NULL', id.parse(iid))[0]
    return r ? { ...this.item(r), hook: r.hook, notes: r.notes, outline: r.outline, script: r.script, sourceTitle: r.source_title, sourceUrl: r.source_url, out: this.rows(`${POST} WHERE p.item_id = ? ORDER BY p.created_at`, iid).map((p) => this.post(p)), files: this.files(iid) } : null
  }
  save(raw: ContentInput, sample = false): string {
    const p = itemShape.parse(raw), at = this.stamp(), iid = p.id ?? randomUUID()
    if (p.stageId && !this.stages().some((s) => s.id === p.stageId)) throw new Error('That stage no longer exists')
    this.db.transaction(() => {
      if (p.id) this.row(p.id)
      else {
        const first = this.stages().find((s) => !s.done)!
        this.run('INSERT INTO content_items (id, title, stage_id, format, is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', iid, title.parse(p.title ?? ''), first.id, p.format ?? this.prefs().formats[0], +sample, at, at)
      }
      for (const [k, col] of Object.entries(COLUMNS)) { const v = p[k as keyof typeof COLUMNS]; if (v !== undefined) this.run(`UPDATE content_items SET ${col} = ? WHERE id = ?`, v, iid) }
      if (p.tags) this.run('UPDATE content_items SET tags = ? WHERE id = ?', JSON.stringify([...new Set(p.tags)]), iid)
      this.run('UPDATE content_items SET updated_at = ? WHERE id = ?', at, iid)
    })()
    return iid
  }
  remove(iid: string) { this.run('UPDATE content_items SET deleted_at = ? WHERE id = ?', this.stamp(), id.parse(iid)) }
  restore(iid: string) { this.run('UPDATE content_items SET deleted_at = NULL WHERE id = ?', id.parse(iid)) }

  // Where it goes out
  private post(r: Row): Post {
    const vid = videoId(r.url), v = vid ? this.rows('SELECT views, likes FROM videos WHERE id = ?', vid)[0] : undefined
    return { id: r.id, itemId: r.item_id, title: r.title, platform: r.platform, text: r.text, day: r.day, time: r.time, url: r.url, publishedAt: r.published_at, views: v?.views ?? r.views, likes: v?.likes ?? r.likes, comments: r.comments, live: !!v }
  }
  private postRow(pid: string): Row { const r = this.rows(`${POST} WHERE p.id = ?`, id.parse(pid))[0]; if (!r) throw new Error('That post no longer exists'); return r }
  savePost(raw: PostInput): string {
    const p = postShape.parse(raw), pid = p.id ?? randomUUID(), old = p.id ? this.postRow(p.id) : null
    const v = (k: 'platform' | 'text' | 'day' | 'time' | 'url' | 'views' | 'likes' | 'comments', none: unknown) => (p[k] !== undefined ? p[k] : old ? old[k] : none)
    if (!old) { this.row(p.itemId ?? ''); postShape.shape.platform.unwrap().parse(p.platform ?? '') }
    const d = v('day', null), t = d ? v('time', null) : null
    if (!old) this.run('INSERT INTO content_posts (id, item_id, platform, created_at) VALUES (?, ?, ?, ?)', pid, p.itemId, p.platform, this.stamp())
    const moved = !old || old.day !== d || old.time !== t
    this.run('UPDATE content_posts SET platform = ?, text = ?, day = ?, time = ?, url = ?, views = ?, likes = ?, comments = ?, reminded = CASE WHEN ? THEN 0 ELSE reminded END WHERE id = ?', v('platform', ''), v('text', ''), d, t, v('url', ''), v('views', null), v('likes', null), v('comments', null), +moved, pid)
    this.run('UPDATE content_items SET updated_at = ? WHERE id = ?', this.stamp(), old?.item_id ?? p.itemId)
    return pid
  }
  removePost(pid: string) { this.run('DELETE FROM content_posts WHERE id = ?', id.parse(pid)) }
  /** Marks a post as out, or not. When everything is out, the content moves to the finished stage. Returns the stage it came from. */
  publish(pid: string, on: boolean, backTo: string | null = null): string | null {
    const r = this.postRow(pid), item = this.row(r.item_id), stages = this.stages()
    return this.db.transaction(() => {
      this.run('UPDATE content_posts SET published_at = ?, day = coalesce(day, ?) WHERE id = ?', z.boolean().parse(on) ? this.stamp() : null, on ? toDay(this.now()) : null, pid)
      const left = this.rows('SELECT count(*) AS n FROM content_posts WHERE item_id = ? AND published_at IS NULL', r.item_id)[0]!.n
      const move = (to: string) => this.run('UPDATE content_items SET stage_id = ?, updated_at = ? WHERE id = ?', to, this.stamp(), r.item_id)
      if (!on) { if (backTo && stages.some((s) => s.id === backTo)) move(backTo); return null }
      if (left || stages.find((s) => s.id === item.stage_id)?.done) return null
      move(stages.find((s) => s.done)!.id)
      return item.stage_id as string
    })()
  }
  posts(from: string, to: string): Post[] { return this.rows(`${POST} WHERE p.day BETWEEN ? AND ? ORDER BY p.day, p.time IS NULL, p.time`, from, to).map((r) => this.post(r)) }
  results(): Post[] { return this.rows(`${POST} WHERE p.published_at IS NOT NULL ORDER BY p.day DESC, p.published_at DESC LIMIT 500`).map((r) => this.post(r)) }
  /** Planned for today or earlier, and not out yet. */
  due(): Post[] { return this.rows(`${POST} WHERE p.published_at IS NULL AND p.day <= ? ORDER BY p.day, p.time IS NULL, p.time`, toDay(this.now())).map((r) => this.post(r)) }
  takeReminders(): Post[] {
    const n = this.now(), list = this.rows(`${POST} WHERE p.published_at IS NULL AND p.reminded = 0 AND p.time IS NOT NULL AND p.day = ? AND p.time <= ?`, toDay(n), toTime(n))
    for (const r of list) this.run('UPDATE content_posts SET reminded = 1 WHERE id = ?', r.id)
    return list.map((r) => this.post(r))
  }

  // Files, links and lines worth using again
  files(iid?: string): ContentFile[] {
    return this.rows(`SELECT f.*, i.title AS item FROM content_files f JOIN content_items i ON i.id = f.item_id AND i.deleted_at IS NULL ${iid ? 'WHERE f.item_id = ?' : ''} ORDER BY f.created_at DESC LIMIT 1000`, ...(iid ? [iid] : []))
      .map((r) => ({ id: r.id, itemId: r.item_id, item: r.item, title: r.title, url: r.url, isFile: !!r.path, missing: !!r.path && !existsSync(r.path) }))
  }
  addLink(iid: string, raw: { title: string; url: string }) {
    const f = z.strictObject({ title: z.string().trim().max(400), url: link.refine(Boolean, 'Enter a web address') }).parse(raw)
    this.row(iid)
    this.run('INSERT INTO content_files (id, item_id, title, url, created_at) VALUES (?, ?, ?, ?, ?)', randomUUID(), iid, f.title || f.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), f.url, this.stamp())
  }
  addFiles(iid: string, paths: string[]) { this.row(iid); for (const p of paths) this.run('INSERT INTO content_files (id, item_id, title, path, created_at) VALUES (?, ?, ?, ?, ?)', randomUUID(), iid, basename(p), p, this.stamp()) }
  filePath(fid: string): string {
    const r = this.rows('SELECT path FROM content_files WHERE id = ?', id.parse(fid))[0]
    if (!r?.path || !existsSync(r.path)) throw new Error('That file was moved or deleted')
    return r.path
  }
  removeFile(fid: string) { this.run('DELETE FROM content_files WHERE id = ?', id.parse(fid)) }
  snippets(): Snippet[] { return this.rows('SELECT id, kind, text FROM snippets ORDER BY kind COLLATE NOCASE, created_at DESC') as Snippet[] }
  saveSnippet(raw: { id?: string; kind: string; text: string }): string {
    const s = z.strictObject({ id: id.optional(), kind: z.string().trim().min(1, 'Choose a kind').max(60), text: z.string().trim().min(1, 'Write something first').max(5000) }).parse(raw), sid = s.id ?? randomUUID()
    this.run('INSERT INTO snippets VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, text = excluded.text', sid, s.kind, s.text, this.stamp())
    return sid
  }
  removeSnippet(sid: string) { this.run('DELETE FROM snippets WHERE id = ?', id.parse(sid)) }

  // Writing help
  async brainstorm(about: string) { return this.ai.ideas(z.string().trim().min(1, 'Write a subject first').max(6000).parse(about), this.prefs().voice, this.list().slice(0, 30).map((i) => i.title)) }
  async write(iid: string, raw: { what: Writing; platform?: string; wish?: string }): Promise<string[]> {
    const p = z.strictObject({ what: z.enum(['titles', 'hooks', 'outline', 'script', 'post']), platform: z.string().max(60).optional(), wish: z.string().trim().max(1000).optional() }).parse(raw), c = this.detail(iid)
    if (!c) throw new Error('That content no longer exists')
    const part = (name: string, text: string, max: number) => (text.trim() ? `${name}:\n${text.trim().slice(0, max)}` : '')
    const { voice, platforms } = this.prefs()
    const facts = [part('Title', c.title, 300), part('Opening line', p.what === 'hooks' ? '' : c.hook, 1000), part('Notes', c.notes, 5000), part('About the source', c.sourceTitle && `${c.sourceTitle} (${c.sourceUrl})`, 800), part('Outline', p.what === 'outline' ? '' : c.outline, 4000), part('Script', p.what === 'script' || p.what === 'outline' ? '' : c.script, 9000)].filter(Boolean).join('\n\n')
    const out = await this.ai.write(p.what, { facts, voice, wish: p.wish ?? '', format: c.format.toLowerCase(), platform: p.platform ?? '', limit: platforms.find((x) => x.name === p.platform)?.limit ?? null })
    if (!out.length) throw new Error('The local AI gave no usable text. Try again, or add more notes first.')
    return out
  }

  // YouTube results. They come from the public feed of the channel, which needs no account or key.
  async setChannel(raw: string | null) {
    if (raw === null) {
      this.db.transaction(() => {
        // Keeps the last known numbers on the posts.
        for (const r of this.rows(`${POST} WHERE p.url != ''`)) { const p = this.post(r); if (p.live) this.run('UPDATE content_posts SET views = ?, likes = ? WHERE id = ?', p.views, p.likes, p.id) }
        this.run('DELETE FROM videos'); this.set('channel', null)
      })()
      return
    }
    const text = z.string().trim().min(1, 'Enter the address of your channel').max(500).parse(raw)
    let url = this.feed
    if (!url) {
      let at: URL
      try { at = new URL(/^https?:/i.test(text) ? text : /^@/.test(text) ? `https://www.youtube.com/${text}` : /youtube\.com/i.test(text) ? `https://${text}` : `https://www.youtube.com/@${text}`) } catch { throw new Error('That is not a channel address') }
      if (!/(^|\.)youtube\.com$/.test(at.hostname)) throw new Error('Enter a YouTube channel, such as youtube.com/@yourname')
      const direct = at.pathname.match(/^\/channel\/(UC[\w-]+)/)?.[1], page = direct ? null : await this.web.get(at.href)
      url = direct ? `https://www.youtube.com/feeds/videos.xml?channel_id=${direct}` : page!.status < 400 ? findFeeds(page!.text, page!.url).find((f) => FEED.test(f)) ?? null : null
      if (!url) throw new Error('No channel was found there. Open your channel in a browser and copy its address.')
    }
    const page = await this.web.get(url), feed = page.status < 400 ? readVideos(page.text) : null
    if (!feed) throw new Error('YouTube did not give the videos of that channel. Try again later.')
    this.run('DELETE FROM videos')
    this.set('channel', { name: feed.name, url, checkedAt: null, error: '' })
    this.store(feed.videos)
  }
  private store(videos: { id: string; title: string; published: string; views: number; likes: number }[]) {
    const c = this.get<object>('channel'), today = toDay(this.now())
    if (!c) return
    this.db.transaction(() => {
      for (const v of videos) {
        this.run('INSERT INTO videos VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET title = excluded.title, views = excluded.views, likes = excluded.likes', v.id, v.title, v.published, v.views, v.likes)
        this.run('INSERT INTO video_days VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET views = excluded.views', v.id, today, v.views)
      }
      this.run('DELETE FROM video_days WHERE day < ?', addDays(today, -60))
      this.set('channel', { ...c, checkedAt: this.stamp(), error: '' })
    })()
  }
  /** Checks the channel every three hours, or at once when asked. */
  sync(force = false): Promise<void> {
    const c = this.get<Channel & { url: string }>('channel')
    if (this.checking) return this.checking
    if (!c || this.stopped || (!force && c.checkedAt && Date.parse(c.checkedAt) > this.now().getTime() - 3 * 3_600_000)) return Promise.resolve()
    this.checking = (async () => {
      try {
        const page = await this.web.get(c.url), feed = page.status < 400 ? readVideos(page.text) : null
        if (this.stopped || this.get<{ url: string }>('channel')?.url !== c.url) return
        if (!feed) throw new Error('YouTube did not answer as expected')
        this.store(feed.videos)
      } catch (e) { if (!this.stopped && this.get<{ url: string }>('channel')?.url === c.url) this.set('channel', { ...c, checkedAt: this.stamp(), error: (e as Error).message }) }
    })().finally(() => { this.checking = null; if (!this.stopped) this.changed() })
    return this.checking
  }
  stop() { this.stopped = true }
  private byVideo() {
    const m = new Map<string, { id: string; title: string }>()
    for (const r of this.rows(`${POST} WHERE p.url != ''`)) { const v = videoId(r.url); if (v) m.set(v, { id: r.item_id, title: r.title }) }
    return m
  }
  videos(): Video[] {
    const posts = this.byVideo(), today = toDay(this.now())
    return this.rows('SELECT * FROM videos ORDER BY published DESC LIMIT 200').map((v) => {
      // Views gained in the last 7 days, or since the first of those days on which the app checked.
      const old = this.rows('SELECT day, views FROM video_days WHERE video_id = ? AND day < ? AND day >= ? ORDER BY day LIMIT 1', v.id, today, addDays(today, -7))[0]
      const fresh = toDay(new Date(v.published)) > addDays(today, -7)
      return { id: v.id, title: v.title, url: `https://www.youtube.com/watch?v=${v.id}`, published: v.published, views: v.views, likes: v.likes, week: fresh ? v.views : old ? Math.max(0, v.views - old.views) : null, item: posts.get(v.id) ?? null }
    })
  }
  /** Connects a video to the content with the same title, or adds it to the library. */
  addVideo(vid: string): string {
    const v = this.rows('SELECT * FROM videos WHERE id = ?', z.string().max(20).parse(vid))[0]
    if (!v) throw new Error('That video is no longer listed')
    const has = this.byVideo().get(v.id)
    if (has) return has.id
    const url = `https://www.youtube.com/watch?v=${v.id}`, same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    return this.db.transaction(() => {
      const item = this.rows('SELECT * FROM content_items WHERE deleted_at IS NULL').find((i) => same(i.title) === same(v.title))
      const iid = item?.id ?? this.save({ title: v.title }), open = this.rows(`SELECT id FROM content_posts WHERE item_id = ? AND platform = 'YouTube' AND url = ''`, iid)[0]
      const pid = open?.id ?? this.savePost({ itemId: iid, platform: 'YouTube' })
      this.savePost({ id: pid, url, day: toDay(new Date(v.published)), time: toTime(new Date(v.published)) })
      this.publish(pid, true)
      this.run('UPDATE content_posts SET published_at = ? WHERE id = ?', v.published, pid)
      return iid
    })()
  }

  search(raw: string): SearchHit[] {
    const list = z.string().max(200).parse(raw).trim().split(/\s+/).filter(Boolean)
    if (!list.length) return []
    const done = new Set(this.stages().filter((s) => s.done).map((s) => s.id))
    return this.rows(`SELECT i.*, s.name AS stage FROM content_items i JOIN content_stages s ON s.id = i.stage_id WHERE i.deleted_at IS NULL AND ${list.map(() => `(i.title || ' ' || i.tags || ' ' || i.hook || ' ' || i.notes || ' ' || i.outline || ' ' || i.script || ' ' || coalesce((SELECT group_concat(text, ' ') FROM content_posts p WHERE p.item_id = i.id), '')) LIKE ? ESCAPE '\\'`).join(' AND ')} ORDER BY i.updated_at DESC LIMIT 5`, ...list.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`))
      .map((r) => ({ kind: 'content' as const, id: r.id, title: r.title, snippet: [r.format, r.stage].filter(Boolean).join(', '), done: done.has(r.stage_id) }))
  }
  purge(days = 30) { this.run('DELETE FROM content_items WHERE deleted_at < ?', new Date(this.now().getTime() - days * 86_400_000).toISOString()) }
  exportAll() { return { content: { ...this.prefs(), stages: this.stages(), items: this.list().map((i) => this.detail(i.id)), snippets: this.snippets(), videos: this.videos() } } }
  addSample() {
    if (this.rows('SELECT 1 FROM content_items WHERE is_sample = 1').length) return
    const today = toDay(this.now()), stage = (s: string) => (this.stages().some((x) => x.id === s) ? { stageId: s } : {})
    this.db.transaction(() => {
      const a = this.save({ title: 'How I plan my whole week in one hour', ...stage('script'), tags: ['planning'], hook: 'If your week feels full but nothing important gets done, this is for you.', notes: 'Show the real calendar.\nThree steps: collect, choose three, block time.', outline: '- Opening: a full week with nothing finished\n- Collect everything in one list\n  - Show the list\n- Choose three things that matter\n- Block time for them\n- Ending: ask what they will block first' }, true)
      this.savePost({ itemId: a, platform: 'YouTube', day: addDays(today, 4), time: '18:00' })
      this.savePost({ itemId: a, platform: 'LinkedIn', day: today, text: 'A full calendar is not the same as a good week.\n\nEvery Sunday I spend one hour on three steps: collect everything, choose three things that matter, block time for them.' })
      this.save({ title: 'Five free tools I use as a student', format: 'Short', tags: ['tools'] }, true)
      this.save({ title: 'What nobody explains about student visas', ...stage('record'), notes: 'Check every rule on the official page before recording.' }, true)
    })()
  }
  removeSample() { this.run('DELETE FROM content_items WHERE is_sample = 1') }
}

/** The latest videos in a YouTube channel feed, with their public views and likes. */
export function readVideos(xml: string): { name: string; videos: { id: string; title: string; published: string; views: number; likes: number }[] } | null {
  const { getElementsByTagName: all, textContent } = DomUtils, root = all('feed', parseDocument(xml, { xmlMode: true }).children, true, 1)[0]
  if (!root) return null
  const text = (name: string, e: typeof root, deep = false) => textContent(all(name, e.children, deep, 1)).trim()
  const num = (s: string | undefined) => { const x = Number(s); return Number.isFinite(x) && x >= 0 ? Math.round(x) : 0 }
  return {
    name: text('title', root).slice(0, 200) || 'YouTube channel',
    videos: all('entry', root.children, false).flatMap((e) => {
      const vid = text('yt:videoId', e), when = Date.parse(text('published', e))
      if (!/^[\w-]{11}$/.test(vid) || Number.isNaN(when)) return []
      return [{ id: vid, title: text('title', e).slice(0, 300) || 'Untitled video', published: new Date(when).toISOString(), views: num(all('media:statistics', e.children, true, 1)[0]?.attribs.views), likes: num(all('media:starRating', e.children, true, 1)[0]?.attribs.count) }]
    })
  }
}

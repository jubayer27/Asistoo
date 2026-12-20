import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PLATFORMS, speaking, videoId } from '@shared/content'
import { toDay } from '@shared/dates'
import { openApp, type Db } from '../src/main/db/open'
import type { Ai } from '../src/main/services/ai'
import { Content, readVideos } from '../src/main/services/content'
import { Web } from '../src/main/services/web'
// @ts-expect-error plain JavaScript helper
import { startNews } from './news-server.mjs'

let dir: string, db: Db, c: Content, now: Date, asked: any[]
const ai = { ideas: async (...a: unknown[]) => { asked.push(a); return [{ title: 'New', angle: 'Why' }] }, write: async (what: string, p: object) => { asked.push({ what, ...p }); return what === 'titles' ? ['A', 'B'] : ['Text'] } } as unknown as Ai
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'asistoo-')); db = openApp(join(dir, 'a.db'), { raw: Buffer.alloc(32, 1) })
  now = new Date(2026, 11, 17, 10, 0); asked = []; c = new Content(db, new Web(), ai, () => {}, () => now)
})
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
const stage = (i: string) => c.detail(i)!.stageId

describe('content', () => {
  it('goes from idea to published posts', () => {
    const i = c.save({ title: ' Planning ', tags: ['a', 'a'] })
    expect(c.detail(i)).toMatchObject({ title: 'Planning', stageId: 'idea', format: 'Video', tags: ['a'], next: null })
    const yt = c.savePost({ itemId: i, platform: 'YouTube', day: '2026-12-20', time: '18:00' }), li = c.savePost({ itemId: i, platform: 'LinkedIn', day: '2026-12-18' })
    expect(c.list()[0]).toMatchObject({ posts: 2, published: 0, next: { platform: 'LinkedIn', day: '2026-12-18' } })
    c.save({ id: i, stageId: 'scheduled' })
    expect(c.publish(li, true)).toBe(null)
    expect(stage(i)).toBe('scheduled')
    expect(c.publish(yt, true)).toBe('scheduled')
    expect(stage(i)).toBe('published')
    expect(c.results()).toHaveLength(2)
    c.publish(yt, false, 'scheduled')
    expect(stage(i)).toBe('scheduled')
    expect(c.detail(i)!.out.find((p) => p.id === yt)!.publishedAt).toBe(null)
  })
  it('keeps other fields when one is changed, and refuses bad values', () => {
    const i = c.save({ title: 'T', script: 'Long script' }), p = c.savePost({ itemId: i, platform: 'LinkedIn', text: 'Hello', day: '2026-12-18', time: '09:00' })
    c.save({ id: i, hook: 'Hook' }); c.savePost({ id: p, likes: 4 })
    expect(c.detail(i)).toMatchObject({ script: 'Long script', hook: 'Hook', out: [{ text: 'Hello', likes: 4, time: '09:00' }] })
    c.savePost({ id: p, day: null })
    expect(c.detail(i)!.out[0]).toMatchObject({ day: null, time: null })
    expect(() => c.save({ title: ' ' })).toThrow('title')
    expect(() => c.save({ id: i, stageId: 'nope' })).toThrow('stage')
    expect(() => c.save({ id: i, sourceUrl: 'javascript:alert(1)' })).toThrow('web address')
    expect(() => c.savePost({ itemId: i })).toThrow('goes out')
    expect(() => c.savePost({ id: p, views: -1 })).toThrow('0 or more')
    expect(() => c.savePost({ itemId: 'missing', platform: 'X' })).toThrow('no longer exists')
  })
  it('has stages and places the user can change', () => {
    const i = c.save({ title: 'T' })
    c.saveStage({ name: 'Thumbnail', done: false })
    const s = c.stages().find((x) => x.name === 'Thumbnail')!
    c.save({ id: i, stageId: s.id })
    expect(() => c.removeStage(s.id, null)).toThrow('Choose another stage')
    c.removeStage(s.id, 'edit')
    expect(stage(i)).toBe('edit')
    expect(() => c.removeStage('published', null)).toThrow('Keep at least one')
    expect(c.stages().some((x) => x.done)).toBe(true)
    c.orderStages(['published', 'edit'])
    expect(c.stages()[0]!.id === 'published' || c.stages()[0]!.id === 'idea').toBe(true)
    c.remove(i); c.removeStage('edit', null); c.restore(i)
    expect(c.detail(i)).not.toBe(null)
    c.setPrefs({ platforms: [...PLATFORMS, { name: 'TikTok', url: 'https://www.tiktok.com/', limit: 2200 }], formats: ['Reel', 'Reel'], voice: 'Friendly' })
    expect(c.prefs().formats).toEqual(['Reel'])
    expect(c.prefs().platforms).toHaveLength(4)
    expect(() => c.setPrefs({ platforms: [PLATFORMS[0]!, { ...PLATFORMS[0]!, name: 'youtube' }], formats: ['V'], voice: '' })).toThrow('same name')
  })
  it('reminds once at the time, and again after a new time', () => {
    const i = c.save({ title: 'T' }), p = c.savePost({ itemId: i, platform: 'Facebook', day: '2026-12-17', time: '10:30' })
    expect(c.takeReminders()).toHaveLength(0)
    expect(c.due()).toHaveLength(1)
    now = new Date(2026, 11, 17, 10, 31)
    expect(c.takeReminders()).toHaveLength(1)
    c.savePost({ id: p, text: 'edited' })
    expect(c.takeReminders()).toHaveLength(0)
    c.savePost({ id: p, time: '10:20' })
    expect(c.takeReminders()).toHaveLength(1)
    c.remove(i)
    expect(c.due()).toHaveLength(0)
    expect(c.posts('2026-12-01', '2026-12-31')).toHaveLength(0)
  })
  it('keeps files, links and lines to use again', () => {
    const i = c.save({ title: 'T' }), f = join(dir, 'thumb.png')
    writeFileSync(f, 'x'); c.addFiles(i, [f]); c.addLink(i, { title: '', url: 'https://www.canva.com/x/' })
    expect(() => c.addLink(i, { title: 'x', url: 'file:///etc/passwd' })).toThrow()
    const [file] = c.files().filter((x) => x.isFile)
    expect(file).toMatchObject({ title: 'thumb.png', missing: false, url: '' })
    expect(JSON.stringify(c.files())).not.toContain(dir)
    expect(c.files().find((x) => !x.isFile)!.title).toBe('canva.com/x')
    rmSync(f)
    expect(c.files().find((x) => x.isFile)!.missing).toBe(true)
    expect(() => c.filePath(file!.id)).toThrow('moved or deleted')
    const s = c.saveSnippet({ kind: 'Hook', text: 'One' }); c.saveSnippet({ id: s, kind: 'Hook', text: 'Two' })
    expect(c.snippets()).toEqual([{ id: s, kind: 'Hook', text: 'Two' }])
  })
  it('finds content, and gives the AI only what it needs', async () => {
    c.setPrefs({ ...c.prefs(), voice: 'Simple English' })
    const i = c.save({ title: 'Visa rules', notes: 'Bank statement 100%', script: 'Hello there' })
    expect(c.search('statement 100%')).toMatchObject([{ kind: 'content', id: i, done: false }])
    expect(c.search('100_')).toHaveLength(0)
    expect(await c.write(i, { what: 'titles' })).toEqual(['A', 'B'])
    await c.write(i, { what: 'post', platform: 'LinkedIn', wish: 'Short' })
    expect(asked[1]).toMatchObject({ what: 'post', voice: 'Simple English', wish: 'Short', limit: 3000 })
    expect(asked[1].facts).toContain('Hello there')
    await c.write(i, { what: 'script' })
    expect(asked[2].facts).not.toContain('Hello there')
    await c.brainstorm('study abroad')
    expect(asked[3][2]).toEqual(['Visa rules'])
  })
  it('adds and removes sample content, and cleans up deleted content', () => {
    c.addSample(); c.addSample()
    expect(c.list()).toHaveLength(3)
    c.removeSample()
    expect(c.list()).toHaveLength(0)
    const i = c.save({ title: 'T' }); c.savePost({ itemId: i, platform: 'X' }); c.remove(i)
    now = new Date(2027, 1, 1); c.purge()
    expect(db.prepare('SELECT count(*) AS n FROM content_posts').get()).toEqual({ n: 0 })
  })
})

describe('YouTube results', () => {
  it('reads every kind of link', () => {
    for (const u of ['https://youtu.be/gDui2Yjezmo?t=3', 'https://www.youtube.com/watch?v=gDui2Yjezmo&x=1', 'https://youtube.com/shorts/gDui2Yjezmo', 'https://m.youtube.com/live/gDui2Yjezmo']) expect(videoId(u)).toBe('gDui2Yjezmo')
    expect(videoId('https://evil.com/watch?v=gDui2Yjezmo')).toBe(null)
    expect(videoId('')).toBe(null)
    expect(speaking(Array(300).fill('a').join(' '))).toBe('2 min')
    expect(readVideos('<html></html>')).toBe(null)
  })
  it('follows a channel, connects videos to content and counts the week', async () => {
    const site = await startNews()
    now = new Date()
    c = new Content(db, new Web(site.url), ai, () => {}, () => now, `${site.url}/channel.xml`)
    const i = c.save({ title: 'How I plan my whole week in one hour' }), p = c.savePost({ itemId: i, platform: 'YouTube', day: toDay(now) })
    await c.setChannel('@me')
    expect(c.setup().channel).toMatchObject({ name: 'My Channel', error: '' })
    expect(c.videos()).toMatchObject([{ id: 'AAAAAAAAAAA', views: 1200, week: 1200, item: null }, { id: 'BBBBBBBBBBB', title: 'Old & gold', week: null }])
    expect(c.addVideo('AAAAAAAAAAA')).toBe(i)
    expect(c.detail(i)).toMatchObject({ stageId: 'published', out: [{ id: p, views: 1200, likes: 80, live: true }] })
    expect(c.addVideo('AAAAAAAAAAA')).toBe(i)
    const made = c.addVideo('BBBBBBBBBBB')
    expect(c.detail(made)).toMatchObject({ title: 'Old & gold', stageId: 'published' })
    site.views = 1500
    await c.sync()
    expect(c.videos()[0]!.views).toBe(1200)
    now = new Date(now.getTime() + 6 * 864e5)
    await c.sync()
    expect(c.videos()[0]).toMatchObject({ views: 1500, week: 300 })
    site.broken = true
    await c.sync(true)
    expect(c.setup().channel!.error).toContain('YouTube')
    expect(c.videos()).toHaveLength(2)
    await c.setChannel(null)
    expect(c.detail(i)!.out[0]).toMatchObject({ views: 1500, live: false })
    expect(c.setup().channel).toBe(null)
    await site.stop()
  })
  it('accepts only YouTube addresses', async () => {
    await expect(c.setChannel('https://example.com/x')).rejects.toThrow('YouTube channel')
    await expect(c.setChannel('')).rejects.toThrow('address')
  })
})

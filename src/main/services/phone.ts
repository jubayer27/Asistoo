import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { z } from 'zod'
import { parseCapture } from '@shared/capture'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import type { PhoneState } from '@shared/more'
import { qr } from '@shared/qr'
import type { Db } from '../db/open'
import type { CalendarStore } from './calendar-store'
import type { Store } from './store'
import { PHONE_PAGE } from './phone-page'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
/** Only devices of the own network may knock. */
export const nearby = (ip = '') => /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) || ip === '::1'
const here = () => { const all = Object.entries(networkInterfaces()).sort(([a], [b]) => (a === 'en0' ? -1 : b === 'en0' ? 1 : a.localeCompare(b))); for (const [, l] of all) for (const x of l ?? []) if (x.family === 'IPv4' && !x.internal && nearby(x.address) && !x.address.startsWith('169.')) return x.address; return '' }
const CODE_LIFE = 5 * 60_000, PORT = 8497

/** A small page for the phone on the same Wi-Fi: today's tasks and meetings, and a box to add something. It is off until the user turns it on, and never shows emails or people. */
export class Phone {
  private server: Server | null = null
  private code: { secret: string; until: number } | null = null
  private problem = ''
  private bad: number[] = []
  constructor(private db: Db, private p: { store: Store; calStore: CalendarStore; get(k: string): string; set(k: string, v: string): void; changed(): void; address?(): string; port?: number }, private now: () => Date = () => new Date()) {}
  private rows() { return this.db.prepare('SELECT id, name, secret, last_at AS lastAt FROM phones ORDER BY created_at').all() as { id: string; name: string; secret: string; lastAt: string }[] }
  private get address() { return this.p.address?.() ?? here() }
  get port() { const a = this.server?.address(); return a && typeof a === 'object' ? a.port : 0 }
  state(): PhoneState {
    if (this.code && this.code.until < this.now().getTime()) this.code = null
    const address = this.address, url = this.code && `http://${address}:${this.port}/p#${this.code.secret}`
    return { on: !!this.server, address: this.server && address ? `http://${address}:${this.port}` : '', port: this.port, devices: this.rows().map(({ secret: _, ...d }) => d), code: url && this.server ? { url, cells: qr(url), until: new Date(this.code!.until).toISOString() } : null, problem: this.problem || (this.server && !address ? 'This computer is not in a Wi-Fi or other local network.' : '') }
  }
  async start(): Promise<void> {
    if (this.server) return
    this.problem = ''
    const s = createServer((q, r) => void this.answer(q, r).catch(() => { if (!r.headersSent) r.writeHead(500); r.end() }))
    s.requestTimeout = 10_000; s.headersTimeout = 8000; s.maxConnections = 40
    try { await new Promise<void>((ok, no) => { s.once('error', no); s.listen(this.p.port ?? PORT, this.p.address ? '127.0.0.1' : '0.0.0.0', () => { s.off('error', no); ok() }) }) } catch (e) { this.problem = (e as NodeJS.ErrnoException).code === 'EADDRINUSE' ? 'Another program uses the same connection. Close it and turn this on again.' : 'The page for the phone could not be started.'; this.p.changed(); throw new Error(this.problem) }
    s.on('error', () => {})
    this.server = s
  }
  /** After the start of the app. */
  async resume() { if (this.p.get('phone_page') === 'on') await this.start().catch(() => {}) }
  async setOn(on: boolean) { z.boolean().parse(on); if (on) await this.start(); else this.stop(); this.p.set('phone_page', on ? 'on' : ''); this.p.changed() }
  stop() { this.code = null; this.server?.close(); this.server?.closeAllConnections(); this.server = null }
  /** Shows a code that one phone can use once, for five minutes. */
  async pair() { await this.setOn(true); if (!this.address) throw new Error('This computer is not in a Wi-Fi or other local network'); this.code = { secret: randomBytes(16).toString('base64url'), until: this.now().getTime() + CODE_LIFE }; this.p.changed() }
  noPair() { this.code = null }
  forget(id: unknown) { this.db.prepare('DELETE FROM phones WHERE id = ?').run(z.string().min(1).max(64).parse(id)) }

  private who(q: IncomingMessage): string | null {
    const m = q.headers.cookie?.match(/(?:^|;\s*)asistoo=([\w-]{36})\.([\w-]{20,60})(?:;|$)/), r = m && this.rows().find((x) => x.id === m[1])
    if (!r || !same(hash(m![2]!), r.secret)) return null
    this.db.prepare('UPDATE phones SET last_at = ? WHERE id = ?').run(this.now().toISOString(), r.id)
    return r.id
  }
  private body(q: IncomingMessage): Promise<unknown> {
    return new Promise((ok, no) => { let s = ''; q.setEncoding('utf8'); q.on('data', (d: string) => { s += d; if (s.length > 8000) { no(new Error('too long')); q.destroy() } }); q.on('end', () => { try { ok(JSON.parse(s)) } catch (e) { no(e as Error) } }); q.on('error', no) })
  }
  private async answer(q: IncomingMessage, r: ServerResponse) {
    const send = (code: number, data: unknown, more: Record<string, string> = {}) => { r.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more }); r.end(JSON.stringify(data)) }
    const host = q.headers.host ?? '', path = (q.url ?? '/').split('?')[0]
    // A page on the internet must not reach this through a name that points here.
    if (!nearby(q.socket.remoteAddress) || !new RegExp(`^(?:\\d{1,3}\\.){3}\\d{1,3}:${this.port}$`).test(host) || !nearby(host.split(':')[0])) return send(403, { error: 'Not allowed' })
    const at = this.now().getTime()
    this.bad = this.bad.filter((t) => at - t < 60_000)
    if (this.bad.length >= 20) return send(429, { error: 'Too many tries. Wait a minute.' })
    if (q.method === 'GET' && (path === '/' || path === '/p')) {
      const nonce = randomBytes(12).toString('base64')
      r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'` })
      return void r.end(PHONE_PAGE.replaceAll('NONCE', nonce))
    }
    if (q.method === 'POST' && (q.headers.origin !== `http://${host}` || !/^application\/json/.test(q.headers['content-type'] ?? ''))) return send(403, { error: 'Not allowed' })
    if (q.method === 'POST' && path === '/pair') {
      const b = z.strictObject({ code: z.string().max(60), name: z.string().trim().max(40) }).safeParse(await this.body(q).catch(() => null)), c = this.code
      if (!b.success || !c || c.until < at || !same(hash(b.data.code), hash(c.secret))) { this.bad.push(at); return send(403, { error: 'This code is no longer valid. Show a new one on the computer.' }) }
      this.code = null
      const id = randomUUID(), secret = randomBytes(32).toString('base64url')
      this.db.prepare('INSERT INTO phones VALUES (?, ?, ?, ?, ?)').run(id, b.data.name || 'Phone', hash(secret), this.now().toISOString(), this.now().toISOString())
      this.p.changed()
      return send(200, { ok: true }, { 'set-cookie': `asistoo=${id}.${secret}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` })
    }
    if (!this.who(q)) { this.bad.push(at); return send(401, { error: 'Connect this phone first: on the computer, open Settings, Phone.' }) }
    if (q.method === 'GET' && path === '/data') return send(200, this.data())
    if (q.method !== 'POST') return send(404, { error: 'Not found' })
    try {
      const b = await this.body(q)
      if (path === '/add') {
        const { text, kind } = z.strictObject({ text: z.string().trim().min(1, 'Write something first').max(2000), kind: z.enum(['task', 'note']) }).parse(b)
        if (kind === 'note') { const [title, ...rest] = text.split('\n'); this.p.store.createNote({ title: title!.slice(0, 200), body: rest.join('\n').trim() }) } else this.p.store.createTask(parseCapture(text.replace(/\s+/g, ' '), this.now()))
      } else if (path === '/done') { const x = z.strictObject({ id: z.string().min(1).max(64), done: z.boolean() }).parse(b); this.p.store.setTaskDone(x.id, x.done) } else return send(404, { error: 'Not found' })
      this.p.changed()
      return send(200, this.data())
    } catch (e) { return send(400, { error: e instanceof z.ZodError ? e.issues[0]!.message : 'That did not work' }) }
  }
  private data() {
    const today = toDay(this.now()), open = this.p.store.listTasks('open'), line = (t: (typeof open)[number]) => ({ id: t.id, title: t.title, when: t.dueDate ? `${dayLabel(t.dueDate, today)}${t.dueTime ? `, ${timeLabel(t.dueTime)}` : ''}` : '', late: !!t.dueDate && (t.dueDate < today || (t.dueDate === today && !!t.dueTime && t.dueTime < toTime(this.now()))) })
    return {
      today: open.filter((t) => t.dueDate && t.dueDate <= today).map(line), next: open.filter((t) => t.dueDate && t.dueDate > today).slice(0, 12).map(line), some: open.filter((t) => !t.dueDate).slice(0, 20).map(line),
      events: this.p.calStore.list(today, today).filter((e) => e.myStatus !== 'declined').map((e) => ({ title: e.title, when: e.allDay ? 'All day' : timeLabel(toTime(new Date(e.start))) }))
    }
  }
}

/** A list in Apple's Reminders. iCloud brings it to the iPhone, also far away from this computer. */
export interface Remote { id: string; title: string; due: string; done: boolean }
export interface Reminders { allowed(ask: boolean): Promise<'yes' | 'no' | 'ask'>; list(): Promise<Remote[]>; save(l: { id?: string; title: string; due: string; done: boolean }[]): Promise<string[]>; remove(ids: string[]): Promise<void> }
interface Link { task_id: string; remote_id: string; title: string; due: string; gone: number }
export class PhoneTasks {
  private busy = false
  problem = ''
  constructor(private db: Db, private p: { store: Store; get(k: string): string; set(k: string, v: string): void; changed(): void }, private r: Reminders | null, private now: () => Date = () => new Date()) {}
  get able() { return !!this.r }
  get on() { return this.p.get('phone_tasks') === 'on' }
  async setOn(on: boolean) {
    if (z.boolean().parse(on)) {
      if (!this.r) throw new Error('Apple Reminders is only on a Mac')
      if ((await this.r.allowed(true)) === 'no') throw new Error('Allow Asistoo under Reminders in System Settings, Privacy & Security. Then turn this on again')
    }
    this.p.set('phone_tasks', on ? 'on' : ''); this.problem = ''
    if (on) void this.sync()
  }
  private links() { return this.db.prepare('SELECT * FROM phone_links').all() as Link[] }
  /** Brings both sides together. What was changed on one side wins. When both were changed, the phone does, because that was done on purpose. */
  async sync(): Promise<void> {
    if (!this.on || !this.r || this.busy) return
    this.busy = true
    try {
      const ok = await this.r.allowed(false)
      if (ok !== 'yes') { const was = this.problem; this.problem = ok === 'no' ? 'Allow Asistoo under Reminders in System Settings, Privacy & Security.' : ''; if (was !== this.problem) this.p.changed(); return }
      const remote = await this.r.list(), { store } = this.p, links = this.links(), today = toDay(this.now()), soon = toDay(new Date(this.now().getTime() + 14 * 86_400_000)), byId = new Map(remote.map((x) => [x.id, x]))
      const due = (t: { dueDate: string | null; dueTime: string | null }) => (t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : ''), put = this.db.prepare('INSERT INTO phone_links VALUES (?, ?, ?, ?, 0) ON CONFLICT DO UPDATE SET remote_id = excluded.remote_id, title = excluded.title, due = excluded.due'), cut = this.db.prepare('DELETE FROM phone_links WHERE task_id = ?')
      let own = false
      const save: { id?: string; title: string; due: string; done: boolean; task: string }[] = [], drop: string[] = []
      for (const l of links) {
        const t = store.getTask(l.task_id), x = byId.get(l.remote_id)
        if (!t) { if (x) drop.push(x.id); cut.run(l.task_id); continue }
        if (l.gone) continue
        // Removed on the phone: the task stays here, and is not sent again.
        if (!x) { if (t.completedAt) cut.run(l.task_id); else this.db.prepare('UPDATE phone_links SET gone = 1 WHERE task_id = ?').run(l.task_id); continue }
        if (x.done && !t.completedAt) { store.setTaskDone(t.id, true); cut.run(t.id); own = true; continue }
        if (t.completedAt) { if (!x.done) save.push({ id: x.id, title: t.title, due: due(t), done: true, task: t.id }); else cut.run(t.id); continue }
        if (x.title !== l.title || x.due !== l.due) { const [d, time] = x.due.split(' '); store.updateTask(t.id, { title: x.title || t.title, dueDate: d || null, dueTime: time ?? null }); put.run(t.id, x.id, x.title, x.due); own = true; continue }
        if (t.title !== l.title || due(t) !== l.due) save.push({ id: x.id, title: t.title, due: due(t), done: false, task: t.id })
      }
      const known = new Set(links.map((l) => l.remote_id)), sent = new Set(links.map((l) => l.task_id))
      for (const x of remote) if (!known.has(x.id) && !x.done && x.title) { const [d, time] = x.due.split(' '), t = store.createTask({ title: x.title.slice(0, 500), dueDate: d || null, dueTime: time ?? null }); put.run(t.id, x.id, x.title, x.due); sent.add(t.id); own = true }
      for (const t of store.listTasks('open').filter((x) => x.dueDate && x.dueDate <= soon && !sent.has(x.id) && !(x.dueDate < today && !x.dueTime)).slice(0, 60)) save.push({ title: t.title, due: due(t), done: false, task: t.id })
      if (drop.length) await this.r.remove(drop)
      if (save.length) { const ids = await this.r.save(save.map(({ task: _, ...x }) => x)); save.forEach((s, i) => { if (s.done) cut.run(s.task); else if (ids[i]) put.run(s.task, ids[i]!, s.title, s.due) }) }
      if (this.problem) { this.problem = ''; own = true }
      if (own) this.p.changed()
    } catch (e) { const was = this.problem; this.problem = (e as Error).message; if (was !== this.problem) this.p.changed() } finally { this.busy = false }
  }
}
/** Through the small native helper, which can reach Reminders without opening it. */
export const appleReminders = (f: { send(what: string, more?: Record<string, any>): Promise<Record<string, any>> }): Reminders => ({
  allowed: async (ask) => (await f.send('reminders-allowed', { ask })).answer as 'yes' | 'no' | 'ask',
  list: async () => (await f.send('reminders-list')).items as Remote[],
  save: async (items) => (await f.send('reminders-save', { items })).ids as string[],
  remove: async (ids) => { await f.send('reminders-remove', { ids }) }
})

import { chatModels, general, hasSecret, PROVIDERS, worthTrying, type CloudSent, type CloudState, type CloudUse } from '@shared/cloud'
import { z } from 'zod'
import type { Db } from '../db/open'
import type { SecretBox } from './vault'

export interface CloudMessage { role: 'system' | 'user' | 'assistant'; content: string }
interface Saved { on: boolean; provider: string; url: string; secret: string; setting: string; model: string; models: string[]; uses: Record<CloudUse, boolean>; speed: number | null }
interface Keep { get(key: string): string; set(key: string, value: string): void }
const NONE: Saved = { on: false, provider: '', url: '', secret: '', setting: 'auto', model: '', models: [], uses: { questions: true, web: true, writing: false }, speed: null }
const uses = z.strictObject({ questions: z.boolean(), web: z.boolean(), writing: z.boolean() })
const CONTACT = /[^\s@]+@[^\s@]+\.\w|\+?\d[\d\s().-]{8,}\d/

/** Everything that goes to an AI service on the internet goes through here. */
export class Cloud {
  /** After a failure the local AI is used for a while, so that nobody waits for the same failure again. */
  private restUntil = 0
  private problem = ''
  /** The last question and answer, so that "explain it more simply" works. Only what was sent before is sent again. */
  talk: { q: string; a: string; at: number } | null = null
  /** How many answers came from the cloud, so that the assistant can mark its own. */
  count = 0
  get model() { return this.saved().model }
  constructor(private db: Db, private keep: Keep, private box: SecretBox, private changed: () => void, private stand?: string, private clock: () => number = () => Date.now()) {}

  private saved(): Saved { try { return { ...NONE, ...(JSON.parse(this.keep.get('cloud') || '{}') as Partial<Saved>) } } catch { return NONE } }
  private save(x: Partial<Saved>) { this.keep.set('cloud', JSON.stringify({ ...this.saved(), ...x })) }
  private log(): CloudSent[] { try { return JSON.parse(this.keep.get('cloud_sent') || '[]') as CloudSent[] } catch { return [] } }
  private note(x: CloudSent) { this.keep.set('cloud_sent', JSON.stringify([{ ...x, text: x.text.replace(/\s+/g, ' ').slice(0, 120) }, ...this.log()].slice(0, 25))) }

  state(): CloudState {
    const s = this.saved(), p = PROVIDERS.find((x) => x.id === s.provider)
    return { on: s.on && !!s.secret, provider: s.secret ? s.provider : null, providerName: p?.id === 'other' ? new URL(s.url).hostname : p?.name ?? '', url: s.url, model: s.model || null, setting: s.setting, models: s.models, uses: s.uses, sent: this.log(), problem: this.problem, speed: s.speed }
  }
  isOn() { const s = this.saved(); return s.on && !!s.secret }
  connected() { return !!this.saved().secret }

  /** Names of people the user knows, and their own. Whoever is in the app stays in the app. */
  private names(): Set<string> {
    const out = new Set<string>(), add = (t: unknown) => { for (const w of String(t ?? '').toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) ?? []) out.add(w) }
    const all = (sql: string) => this.db.prepare(sql).all() as { a: string }[]
    for (const r of all('SELECT name AS a FROM people WHERE deleted_at IS NULL')) add(r.a)
    for (const r of all('SELECT name AS a FROM accounts UNION SELECT email FROM accounts')) add(r.a.split('@')[0])
    // Companies write too, and their names are everyday words. Only names that look like a person count.
    for (const r of all('SELECT DISTINCT from_name AS a FROM emails WHERE auto = 0')) if (/^\p{Lu}[\p{L}\p{M}.'-]+(?: \p{Lu}[\p{L}\p{M}.'-]*){1,3}$/u.test(r.a)) add(r.a)
    return out
  }
  /** Whole names of businesses, projects and areas. */
  private titles(): string[] {
    return (this.db.prepare("SELECT organisation AS a FROM people WHERE deleted_at IS NULL AND organisation <> '' UNION SELECT name FROM projects WHERE deleted_at IS NULL").all() as { a: string }[]).map((r) => r.a.toLowerCase().trim()).filter((x) => x.length > 2)
  }
  named(text: string): boolean {
    const low = text.toLowerCase(), names = this.names()
    // "Rahim's" is still Rahim.
    return (low.match(/[\p{L}\p{M}]{3,}/gu) ?? []).some((w) => names.has(w)) || this.titles().some((t) => new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(low))
  }
  /** Fixed rules, not a guess by an AI. subject is what the user asked or wrote. */
  may(use: CloudUse, subject: string): boolean {
    const s = this.saved()
    if (!s.on || !s.secret || !s.uses[use] || this.clock() < this.restUntil) return false
    if (use === 'questions' ? !general(subject) : use === 'web' ? hasSecret(subject) && CONTACT.test(subject) : CONTACT.test(subject)) return false
    return !this.named(subject)
  }

  /** Tries the key before it is kept, and finds the model that answers best. */
  async connect(raw: { provider: string; key: string; url?: string }): Promise<void> {
    const x = z.strictObject({ provider: z.string(), key: z.string().trim().min(8, 'Paste the whole key').max(400).regex(/^[\x21-\x7e]+$/, 'A key has no spaces. Copy it again.'), url: z.string().trim().max(300).optional() }).parse(raw), p = PROVIDERS.find((y) => y.id === x.provider)
    if (!p) throw new Error('Choose a service from the list')
    const url = p.id === 'other' ? address(x.url ?? '') : p.url
    if (!this.box.available()) throw new Error('This computer cannot store the key safely, so it was not saved')
    const all = await this.list(url, x.key), models = chatModels(all, p).slice(0, 300)
    if (!models.length) throw new Error(`${p.name} lists no model that can talk`)
    const { model, ms } = await this.fastest(url, x.key, models)
    this.save({ on: true, provider: p.id, url, secret: this.box.seal(x.key).toString('base64'), setting: 'auto', model, models: models.slice(0, 60).includes(model) ? models.slice(0, 60) : [model, ...models.slice(0, 59)], speed: ms })
    this.restUntil = 0; this.problem = ''; this.changed()
  }
  /** Asks a few good models the same question at the same time. */
  private async fastest(url: string, key: string, models: string[]): Promise<{ model: string; ms: number }> {
    const tried = await Promise.all(worthTrying(models).map(async (model) => {
      const from = Date.now()
      try { const text = await this.post(url, key, model, [{ role: 'user', content: 'In two short sentences: why is the sky blue?' }], { length: 120, limit: 25_000 }); return text.length > 20 ? { model, ms: Date.now() - from, error: null } : { model, ms: 0, error: new Error('The model gave an empty answer') } }
      catch (e) { return { model, ms: 0, error: e as Error } }
    }))
    const good = tried.filter((t) => !t.error), quick = good.find((t) => t.ms < 4000) ?? good.sort((a, b) => a.ms - b.ms)[0]
    if (quick) return quick
    throw tried.find((t) => t.error instanceof KeyError)?.error ?? tried[0]!.error!
  }
  async set(raw: { on?: boolean; uses?: Record<CloudUse, boolean>; model?: string }): Promise<void> {
    const x = z.strictObject({ on: z.boolean().optional(), uses: uses.optional(), model: z.string().max(200).optional() }).parse(raw), s = this.saved()
    if (x.on && !s.secret) throw new Error('Connect a cloud AI first, in Settings')
    if (x.on !== undefined) { this.save({ on: x.on }); this.restUntil = 0; this.talk = null }
    if (x.uses) this.save({ uses: x.uses })
    if (x.model !== undefined) {
      if (x.model !== 'auto' && !s.models.includes(x.model)) throw new Error('Choose a model from the list')
      const key = this.key(s), found = x.model === 'auto' ? await this.fastest(s.url, key, s.models) : await this.time(s.url, key, x.model)
      this.save({ setting: x.model, model: found.model, speed: found.ms }); this.restUntil = 0; this.problem = ''
    }
    this.changed()
  }
  private async time(url: string, key: string, model: string) { const from = Date.now(); await this.post(url, key, model, [{ role: 'user', content: 'In two short sentences: why is the sky blue?' }], { length: 120, limit: 40_000 }); return { model, ms: Date.now() - from } }
  /** Forgets the key and everything about the service. */
  forget() { this.keep.set('cloud', ''); this.keep.set('cloud_sent', ''); this.talk = null; this.problem = ''; this.changed() }
  clearSent() { this.keep.set('cloud_sent', ''); this.changed() }
  private key(s: Saved): string { try { return this.box.open(Buffer.from(s.secret, 'base64')) } catch { throw new KeyError('The saved key can no longer be read. Connect the cloud AI again.') } }

  /** One answer, or null when the local AI has to do it. Checks the rules again, so that no caller can forget them. */
  async ask(use: CloudUse, subject: string, messages: CloudMessage[], o: { length?: number; signal?: AbortSignal; onText?: (soFar: string) => void; follows?: boolean; quiet?: boolean } = {}): Promise<string | null> {
    if (o.follows ? !this.saved().uses[use] || !this.isOn() || this.clock() < this.restUntil || this.named(subject) || hasSecret(subject) : !this.may(use, subject)) return null
    const s = this.saved(), from = Date.now()
    try {
      const text = await this.post(s.url, this.key(s), s.model, messages, { length: o.length ?? 700, signal: o.signal, onText: o.onText, limit: 45_000 })
      if (!text) throw new Error('The cloud AI gave an empty answer')
      if (!o.quiet) this.count++
      this.problem = ''; this.note({ at: new Date(this.clock()).toISOString(), use, text: subject, model: s.model, ms: Date.now() - from, ok: true })
      return text
    } catch (e) {
      if (o.signal?.aborted) throw e
      this.problem = (e as Error).message; this.restUntil = this.clock() + (e instanceof KeyError ? 600_000 : 60_000)
      this.note({ at: new Date(this.clock()).toISOString(), use, text: subject, model: s.model, ms: Date.now() - from, ok: false }); this.changed()
      return null
    }
  }

  private async list(url: string, key: string): Promise<string[]> {
    const r = await this.fetch(`${url}/models`, { headers: { Authorization: `Bearer ${key}` } }, AbortSignal.timeout(15_000))
    if (!r.ok) throw await failure(r)
    const j = z.object({ data: z.array(z.object({ id: z.string().max(200) })).max(5000) }).safeParse(await r.json().catch(() => null))
    if (!j.success) throw new Error('This address does not answer like an AI service')
    return j.data.data.map((m) => m.id)
  }
  /** A key must never follow a redirect to another address. */
  private async fetch(url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    const to = this.stand ? url.replace(/^https?:\/\/[^/]+(?:\/openai|\/api)?\/v1/, `${this.stand}/v1`) : url
    try { return await fetch(to, { ...init, redirect: 'error', signal }) } catch (e) {
      if ((e as Error).name === 'TimeoutError') throw new Error('The cloud AI took too long to answer')
      if (signal.aborted) throw e
      throw new Error('The cloud AI could not be reached. Check the internet connection.')
    }
  }
  private async post(url: string, key: string, model: string, messages: CloudMessage[], o: { length: number; limit: number; signal?: AbortSignal; onText?: (soFar: string) => void }): Promise<string> {
    const limit = AbortSignal.timeout(o.limit), signal = o.signal ? AbortSignal.any([o.signal, limit]) : limit
    const send = (extra: object) => this.fetch(`${url}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify({ model, messages, stream: true, temperature: 0.2, max_tokens: o.length, ...extra }) }, signal)
    // Models that think aloud first are asked not to. Services that do not know this get the plain request.
    let r = await send(url.includes('nvidia') ? { chat_template_kwargs: { enable_thinking: false, thinking: false } } : {})
    if (r.status === 400 || r.status === 422) { await r.body?.cancel(); r = await send({}) }
    if (!r.ok || !r.body) throw await failure(r)
    const read = new TextDecoder(), clean = (t: string) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim()
    let rest = '', out = '', ended = false
    const line = (l: string) => {
      if (!l.startsWith('data:')) return
      const d = l.slice(5).trim()
      if (d === '[DONE]') { ended = true; return }
      const j = JSON.parse(d) as { error?: { message?: string }; choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[] }
      if (j.error) throw new Error('The cloud AI stopped with an error')
      const c = j.choices?.[0]
      if (c?.delta?.content) { out += c.delta.content; const t = clean(out); if (t) o.onText?.(t) }
      ended ||= !!c?.finish_reason
    }
    try { for await (const chunk of r.body) { const l = (rest + read.decode(chunk, { stream: true })).split(/\r?\n/); rest = l.pop()!; l.forEach(line) } line(rest) }
    catch (e) { if (limit.aborted) throw new Error('The cloud AI took too long to answer'); throw e instanceof SyntaxError ? new Error('The cloud AI sent an answer that cannot be read') : e }
    if (!ended) throw new Error('The cloud AI stopped in the middle of the answer')
    return clean(out)
  }
}
class KeyError extends Error {}
/** Only encrypted addresses, except for a server on this computer. */
function address(raw: string): string {
  const u = URL.canParse(raw) ? new URL(raw) : null
  if (!u || u.username || u.password || u.search || u.hash || !(u.protocol === 'https:' || (u.protocol === 'http:' && /^(?:localhost|127\.0\.0\.1)$/.test(u.hostname)))) throw new Error('Enter the address of the service, starting with https://')
  return `${u.origin}${u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '')}`
}
async function failure(r: Response): Promise<Error> {
  await r.body?.cancel().catch(() => {})
  if (r.status === 401 || r.status === 403) return new KeyError('The service did not accept this key')
  if (r.status === 402) return new KeyError('The free allowance of this service is used up')
  if (r.status === 429) return new Error('The free limit of the cloud AI is reached for now')
  return new Error(`The cloud AI is not available right now (${r.status})`)
}
/** The one thing in curly brackets, also when the model wrote something around it. */
export function readJson(text: string, need: string[]): string | null {
  const from = text.indexOf('{'), to = text.lastIndexOf('}')
  try { const s = text.slice(from, to + 1), j = JSON.parse(s) as object; return need.every((k) => k in j) ? s : null } catch { return null }
}

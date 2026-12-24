import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { punctuate } from '@shared/everyday'
import { hand, inDictation, kindOf, pickThing, type Hand, type Mode, type Thing } from '@shared/hands'

type Json = Record<string, any>
import type { Box } from '@shared/papers'
export interface Fingers { send(what: string, more?: Json): Promise<Json>; stop(): void }
const ALLOW = 'Allow Asistoo under Accessibility in System Settings, Privacy & Security. Then I can click and type for you'

/** Speaks with the small native helper. It starts when it is needed and ends after two quiet minutes. */
export class Helper implements Fingers {
  private p: ChildProcess | null = null
  private wait = new Map<number, { ok(v: Json): void; no(e: Error): void; t: ReturnType<typeof setTimeout> }>()
  private n = 0
  private idle: ReturnType<typeof setTimeout> | undefined
  constructor(private path: string) {}
  private start(): ChildProcess {
    if (this.p) return this.p
    const p = this.p = spawn(this.path, [], { stdio: ['pipe', 'pipe', 'ignore'] })
    const gone = () => { if (this.p === p) this.p = null; for (const [k, w] of this.wait) { clearTimeout(w.t); w.no(new Error('Controlling the computer stopped. Try again')); this.wait.delete(k) } }
    p.on('error', gone); p.on('exit', gone); p.stdin!.on('error', () => {})
    createInterface({ input: p.stdout! }).on('line', (l) => {
      let r: Json
      try { r = JSON.parse(l) } catch { return }
      const w = this.wait.get(r.id)
      if (!w) return
      this.wait.delete(r.id); clearTimeout(w.t)
      if (r.ok) w.ok(r); else w.no(new Error(r.problem === 'not trusted' ? ALLOW : r.problem || 'That did not work'))
    })
    return p
  }
  send(what: string, more: Json = {}): Promise<Json> {
    clearTimeout(this.idle); this.idle = setTimeout(() => this.stop(), 120_000); this.idle.unref?.()
    return new Promise((ok, no) => {
      const id = ++this.n, p = this.start()
      this.wait.set(id, { ok, no, t: setTimeout(() => { this.wait.delete(id); no(new Error('That app does not answer')); this.stop() }, 20_000) })
      p.stdin!.write(`${JSON.stringify({ ...more, id, do: what })}\n`)
    })
  }
  stop() { clearTimeout(this.idle); this.p?.stdin?.end(); this.p?.kill(); this.p = null }
}

export interface HandsHost {
  /** Draws numbers over the screen, or takes them away. Places are those of the screen. */
  numbers(l: { n: number; x: number; y: number }[] | null): void
  /** Our own small window never gets the keys that are meant for the app below it. */
  aside(): void
  /** The words on the screen as a picture shows them, for apps that describe nothing. Places are those of the screen. */
  words?(): Promise<{ text: string; x: number; y: number }[]>
  changed?(): void
  sleep?(ms: number): Promise<void>
}
/** Clicks, types and scrolls in the app in front, only when the user says so. */
export class Hands {
  mode: Mode = ''
  private shown: { l: Thing[]; how: string; at: number } | null = null
  private typed: number[] = []
  /** Voice typing began during voice control, so it goes back there. */
  private back = false
  private opened: { at: number; pid: number } | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  constructor(private f: Fingers, private host: HandsHost, private now: () => number = Date.now) {}
  private sleep(ms: number) { return this.host.sleep?.(ms) ?? new Promise<void>((r) => setTimeout(r, ms)) }
  async allowed(ask = false): Promise<boolean> { return !!(await this.f.send('trusted', { ask })).yes }
  setMode(m: Mode) { if (m === this.mode) return; this.mode = m; this.typed = []; if (!m) this.hide(); this.host.changed?.() }
  stop() { this.mode = ''; this.hide(); this.f.stop() }
  private hide() { clearTimeout(this.timer); if (this.shown) { this.shown = null; this.host.numbers(null) } }

  /** Called when an app is opened, because what follows is meant for that app. */
  async opening() { const r = await this.f.send('front').catch(() => null); this.opened = r && { at: this.now(), pid: r.pid } }
  private async settle() {
    const o = this.opened
    this.opened = null
    if (!o || this.now() - o.at > 6000) return
    for (let i = 0; i < 16; i++) { const r = await this.f.send('front'); if (r.pid !== o.pid) { await this.sleep(500); return } await this.sleep(200) }
  }

  /** What a sentence means here. Null when it is for somebody else. */
  read(said: string): Hand | null {
    if (this.mode === 'dictate') return inDictation(said) ?? { do: 'type', text: punctuate(said.trim()) }
    const h = hand(said, this.mode === 'stay' || !!this.shown)
    // A number alone only means something while numbers are shown.
    return h?.do === 'click' && !this.shown && /^\d+$/.test(h.what) && !/click|tap|press|hit|push|choose|select|pick/i.test(said) ? null : h
  }
  say(h: Hand): string {
    switch (h.do) {
      case 'click': return `${h.how === 'double' ? 'Double-click' : h.how === 'right' ? 'Right-click' : 'Click'} "${h.what}"`
      case 'here': return 'Click where the pointer is'
      case 'key': return `Press ${h.key.replaceAll('+', ' ')}`
      case 'scroll': return `Scroll ${h.how}`
      case 'type': return `Type "${h.text.length > 90 ? `${h.text.slice(0, 88)}…` : h.text}"`
      case 'numbers': return h.on ? 'Show numbers' : 'Hide the numbers'
      case 'take': return 'Delete the last words'
      case 'mode': return h.mode === 'stay' ? 'Keep listening' : h.mode ? 'Start voice typing' : 'Stop'
    }
  }
  /** Carries it out and tells what happened. */
  async do(h: Hand, raw = ''): Promise<string> {
    if (h.do === 'mode') {
      const was = this.mode, back = was === 'dictate' && this.back && !h.mode && /typing|dictat|writing|টাইপ|লেখা|ডিক্টেশন/i.test(raw)
      if (back) { this.back = false; this.setMode('stay'); return 'Voice typing is off. I still listen' }
      if (h.mode && !(await this.allowed(true))) throw new Error(ALLOW)
      this.back = h.mode === 'dictate' && (was === 'stay' || (was === 'dictate' && this.back))
      this.setMode(h.mode)
      return h.mode === 'stay' ? 'I keep listening. Just say what to do, without my name. Say "stop listening" to end' : h.mode ? 'I type what you say. Say "stop typing" to end' : was === 'dictate' ? 'Voice typing is off' : 'OK, I only listen for my name now'
    }
    if (h.do === 'numbers' && !h.on) { this.hide(); return 'The numbers are gone' }
    if (!(await this.allowed())) { await this.allowed(true); throw new Error(ALLOW) }
    this.host.aside()
    await this.settle()
    switch (h.do) {
      case 'key': this.hide(); this.typed = []; await this.f.send('key', { key: h.key, times: h.times }); return h.times > 1 ? `${h.say} ${h.times} times` : h.say
      case 'scroll': this.hide(); await this.f.send('scroll', { how: h.how, times: h.times }); return `Scrolled ${h.how}`
      case 'here': this.hide(); await this.f.send('click', { here: true, how: h.how }); return 'Clicked'
      case 'type': return this.type(h.text, h.enter)
      case 'take': {
        if (h.words < 0) { await this.f.send('key', { key: 'cmd+a', times: 1 }); await this.f.send('key', { key: 'delete', times: 1 }); this.typed = []; return 'Deleted everything. Say "press command z" to bring it back' }
        if (h.words) { await this.f.send('key', { key: 'alt+delete', times: h.words }); this.typed = []; return h.words === 1 ? 'Deleted the last word' : `Deleted ${h.words} words` }
        const n = this.typed.pop()
        if (!n) throw new Error('I have typed nothing here that I could delete')
        await this.f.send('key', { key: 'delete', times: n }); return 'Deleted that'
      }
      case 'numbers': { const l = this.near((await this.list()).items); if (!l.length) throw new Error('I see nothing to click here'); this.show(l, ''); return `Say a number from 1 to ${this.shown!.l.length}` }
      case 'click': return this.click(h.what, h.how, kindOf(raw))
    }
  }
  async type(text: string, enter = false): Promise<string> {
    const f = await this.f.send('field')
    // What is said is written down in the conversation, so a password is never spoken.
    if (f.secret) throw new Error('That is a password field. Please type that yourself')
    if (f.role && f.writes === false) throw new Error('Click into a text field first. Then I can type there')
    // Sentences that follow each other are separated like in any text.
    const out = this.mode === 'dictate' && this.typed.length && !/^[,.;:!?\n]/.test(text) ? ` ${text}` : text
    await this.f.send('type', { text: out })
    this.typed.push([...out].length); if (this.typed.length > 50) this.typed.shift()
    if (enter) { await this.f.send('key', { key: 'return', times: 1 }); this.typed = [] }
    return this.mode === 'dictate' ? text : `Typed "${text.length > 90 ? `${text.slice(0, 88)}…` : text}"${enter ? ' and pressed Enter' : ''}`
  }
  /** The app in front and where its window is. Null when that is not allowed. */
  async front(): Promise<{ app: string; window?: Box } | null> {
    if (!(await this.allowed().catch(() => false))) return null
    this.host.aside(); await this.sleep(150)
    const f = await this.f.send('field').catch(() => null)
    return f && { app: String(f.app ?? ''), ...(f.window && { window: f.window as Box }) }
  }
  /** The text that is selected in the app in front. */
  async selected(): Promise<string> {
    if (!(await this.allowed())) { await this.allowed(true); throw new Error(ALLOW) }
    this.host.aside()
    return String((await this.f.send('field')).selected ?? '')
  }
  private async list(menus = false) { return (await this.f.send('list', { menus })) as unknown as { app: string; items: Thing[] } }
  private near(l: Thing[]) { return l.filter((t, i) => t.w > 0 && !/^(?:Cell|Row)$/.test(t.role) && l.findIndex((o) => Math.abs(o.x - t.x) < 4 && Math.abs(o.y - t.y) < 4) === i).slice(0, 200) }
  private show(l: Thing[], how: string) {
    this.hide()
    this.shown = { l, how, at: this.now() }
    this.host.numbers(l.map((t, i) => ({ n: i + 1, x: t.x, y: t.y })))
    this.timer = setTimeout(() => this.hide(), 45_000); this.timer.unref?.()
  }
  private async press(t: Thing, how: string): Promise<string> { this.typed = []; await this.f.send('press', { i: t.i, how }); return `${how === 'double' ? 'Double-clicked' : how === 'right' ? 'Right-clicked' : /Text|Search|Combo/.test(t.role) ? 'In' : 'Clicked'} ${t.name ? `"${t.name.slice(0, 60)}"` : 'it'}` }
  private async click(what: string, how: string, kind: string): Promise<string> {
    const s = this.shown, n = /^\d+$/.test(what) ? Number(what) : 0
    if (n && s) { const t = s.l[n - 1]; if (!t) throw new Error(`There are only ${s.l.length} numbers`); this.hide(); return this.press(t, how || s.how) }
    this.hide()
    let l = await this.list(), hits = pickThing(what, l.items, kind)
    // The menus hold everything else that an app can do.
    if (!hits.length) { l = await this.list(true); hits = pickThing(what, l.items.filter((t) => t.role === 'MenuItem'), '').slice(0, 1) }
    if (hits.length === 1) return this.press(hits[0]!, how)
    if (hits.length) { const some = this.near(hits); if (some.length > 1) { this.show(some, how); return `There are ${some.length} of those. Which number` } return this.press(hits[0]!, how) }
    const seen = pickThing(what, ((await this.host.words?.().catch(() => [])) ?? []).map((w, i) => ({ i, role: 'Word', name: w.text, x: w.x, y: w.y, w: 1, h: 1 })))
    if (seen.length) { await this.f.send('click', { x: seen[0]!.x, y: seen[0]!.y, how }); return `Clicked "${seen[0]!.name.slice(0, 60)}"` }
    throw new Error(`I cannot see "${what}" in ${l.app || 'this app'}. Say "show numbers" to choose from everything here`)
  }
  /** A sentence during voice control. handled is false when it is an ordinary request. */
  async heard(said: string): Promise<{ handled: boolean; note: string; mode: Mode; failed?: boolean }> {
    const h = this.read(said)
    if (!h) return { handled: false, note: '', mode: this.mode }
    try { return { handled: true, note: await this.do(h, said), mode: this.mode } } catch (e) { return { handled: true, note: `${(e as Error).message}.`, mode: this.mode, failed: true } }
  }
}

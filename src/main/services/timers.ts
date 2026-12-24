import { randomUUID } from 'node:crypto'
import { sayLength } from '@shared/everyday'

export interface Timer { id: string; kind: 'timer' | 'alarm' | 'stopwatch'; name: string; /** When it rings, or when the stopwatch was started. */ at: number; seconds: number; /** Seconds that are left while it is paused. */ paused?: number }
/** Timers, alarms and stopwatches. The moment they end is kept, so they stay right after a restart. */
export class Timers {
  private wait: ReturnType<typeof setTimeout> | undefined
  constructor(private db: { get(key: string): string; set(key: string, v: string): void }, private ring: (t: Timer, late: boolean) => void, private changed: () => void, private now: () => number = Date.now) {}
  list(): Timer[] { const v = this.db.get('timers'); return v ? (JSON.parse(v) as Timer[]).sort((a, b) => a.at - b.at) : [] }
  private save(l: Timer[]) { this.db.set('timers', l.length ? JSON.stringify(l) : ''); this.plan(); this.changed() }
  /** Looks at what is due, and sleeps until the next one. */
  plan() {
    clearTimeout(this.wait)
    const now = this.now(), all = this.list(), due = all.filter((t) => t.kind !== 'stopwatch' && t.paused === undefined && t.at <= now)
    if (due.length) { this.db.set('timers', all.length > due.length ? JSON.stringify(all.filter((t) => !due.includes(t))) : ''); this.changed(); for (const t of due) this.ring(t, now - t.at > 60_000) }
    const next = this.list().find((t) => t.kind !== 'stopwatch' && t.paused === undefined)
    // Never sleeps long, because the clock and the computer's own sleep can change how long it takes.
    if (next) { this.wait = setTimeout(() => this.plan(), Math.max(0, Math.min(next.at - now, 20_000))); this.wait.unref?.() }
  }
  stop() { clearTimeout(this.wait) }
  start(kind: Timer['kind'], o: { seconds?: number; at?: number; name?: string }): Timer {
    const l = this.list(), now = this.now()
    if (l.length >= 30) throw new Error('There are already 30 timers. Cancel some first.')
    const t: Timer = { id: randomUUID(), kind, name: (o.name ?? '').trim().slice(0, 40), at: o.at ?? now + (kind === 'stopwatch' ? 0 : (o.seconds ?? 0) * 1000), seconds: o.seconds ?? 0 }
    this.save([...l, t])
    return t
  }
  remove(ids: string[]) { const l = this.list(); this.save(l.filter((t) => !ids.includes(t.id))); return l.filter((t) => ids.includes(t.id)) }
  put(l: Timer[]) { this.save([...this.list().filter((t) => !l.some((x) => x.id === t.id)), ...l]) }
  add(id: string, seconds: number) { this.save(this.list().map((t) => (t.id !== id ? t : t.paused !== undefined ? { ...t, paused: t.paused + seconds } : { ...t, at: t.at + seconds * 1000 }))) }
  pause(id: string) { this.save(this.list().map((t) => (t.id === id && t.paused === undefined ? { ...t, paused: this.left(t) } : t))) }
  resume(id: string) { this.save(this.list().map((t) => (t.id === id && t.paused !== undefined ? { ...t, at: this.now() + t.paused * 1000, paused: undefined } : t))) }
  left(t: Timer) { return t.paused ?? Math.max(0, Math.ceil((t.kind === 'stopwatch' ? this.now() - t.at : t.at - this.now()) / 1000)) }
  say(t: Timer) { return t.name ? `the ${t.name} timer` : t.kind === 'stopwatch' ? 'the stopwatch' : t.kind === 'alarm' ? 'the alarm' : `the ${sayLength(t.seconds)} timer` }
}

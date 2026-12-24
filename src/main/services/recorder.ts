import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { timeLabel, toDay, toTime } from '@shared/dates'
import type { RecordState } from '@shared/more'
import type { Db } from '../db/open'

export interface Minutes { summary: string; decisions: string[]; tasks: string[] }
export interface Finished { id: string; title: string; minutes: Minutes | null; noteId: string | null; eventId: string | null; words: number }
interface Host {
  write(pcm: ArrayBuffer): Promise<string>
  minutes(text: string): Promise<Minutes>
  /** A meeting that is in the calendar right now. */
  event(): { id: string; title: string } | null
  save(r: { title: string; body: string; eventId: string | null }): string | null
  /** Turns the microphone of the recording on or off. */
  listen(on: boolean): void
  done(f: Finished): void
  changed(): void
}
type Row = { id: string; title: string; event_id: string | null; started_at: string; ended_at: string | null; text: string; state: string }
const LIMIT = 4 * 3_600_000
const sentences = (t: string) => t.match(/[^.!?।]+[.!?।]*/g)?.map((x) => x.trim()).filter(Boolean) ?? []
const words = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean)
/** Through speakers, the microphone hears the others too. What they said already is left out of the user's own words. */
export function withoutEcho(mine: string, others: string): string {
  const said = new Set(words(others))
  return sentences(mine).filter((s) => { const w = words(s); return w.length < 3 || w.filter((x) => said.has(x)).length / w.length < 0.8 }).join(' ')
}
/** Writes down a meeting while it goes on. The sound itself is never stored: each piece is turned into words and forgotten. */
export class Recorder {
  private id: string | null = null
  private line: Promise<void> = Promise.resolve()
  private open = 0
  private heard: { who: string; text: string; at: number }[] = []
  private missed = 0
  private micOnly = false
  private limit: ReturnType<typeof setTimeout> | undefined
  constructor(private db: Db, private host: Host, private now: () => Date = () => new Date()) {
    // The app was closed during a meeting. What was written down is kept.
    this.db.prepare("UPDATE recordings SET state = 'open', ended_at = coalesce(ended_at, started_at) WHERE state IN ('on', 'writing')").run()
  }
  private row(id: string) { return this.db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as Row | undefined }
  get on() { return !!this.id }
  state(): RecordState { const r = this.id && this.row(this.id); return { on: !!r, title: r ? r.title : '', since: r ? r.started_at : '', writing: !r && this.open > 0, micOnly: this.micOnly } }
  last(): { title: string; text: string; noteId: string | null; eventId: string | null } | null { const r = this.db.prepare("SELECT * FROM recordings WHERE state IN ('ready', 'open') ORDER BY started_at DESC, rowid DESC LIMIT 1").get() as (Row & { note_id: string | null; result: string }) | undefined; return r ? { title: r.title, text: r.result || r.text, noteId: r.note_id, eventId: r.event_id } : null }
  start(raw = ''): string {
    if (this.id) throw new Error('I am already recording. Say "stop recording" to end it')
    const event = this.host.event(), at = this.now(), title = z.string().trim().max(200).parse(raw) || event?.title || `Meeting, ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} at ${timeLabel(toTime(at))}`
    this.id = randomUUID(); this.heard = []; this.missed = 0; this.micOnly = false
    this.db.prepare("INSERT INTO recordings (id, title, event_id, started_at, text, state) VALUES (?, ?, ?, ?, '', 'on')").run(this.id, title, event?.id ?? null, at.toISOString())
    this.limit = setTimeout(() => void this.stop().catch(() => {}), LIMIT); this.limit.unref?.()
    this.host.listen(true); this.host.changed()
    return title
  }
  heardOnly(mic: boolean) { if (this.micOnly !== mic) { this.micOnly = mic; this.host.changed() } }
  /** One piece of sound, up to half a minute. at: seconds since the beginning. */
  piece(who: unknown, pcm: unknown, seconds: unknown) {
    const id = this.id, name = z.enum(['me', 'others']).parse(who), sound = z.instanceof(ArrayBuffer).refine((b) => b.byteLength >= 3200 && b.byteLength <= 32_000 * 40 && b.byteLength % 2 === 0).parse(pcm), at = z.number().min(0).max(100_000).parse(seconds)
    if (!id) return
    this.open++
    this.line = this.line.then(async () => {
      let text = ''
      try { text = (await this.host.write(sound)).trim() } catch { this.missed++ } finally { this.open-- }
      if (!text) return
      if (name === 'me') text = withoutEcho(text, this.heard.filter((h) => h.who === 'others' && Math.abs(h.at - at) < 45).map((h) => h.text).join(' '))
      if (!text) return
      const before = this.heard.at(-1), row = this.row(id)
      this.heard.push({ who: name, text, at }); if (this.heard.length > 12) this.heard.shift()
      if (!row) return
      const min = `${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')}`
      this.db.prepare('UPDATE recordings SET text = ? WHERE id = ?').run(before?.who === name && row.text && at - before.at < 60 ? `${row.text} ${text}` : `${row.text}${row.text ? '\n' : ''}[${min}] ${name === 'me' ? 'Me' : 'Others'}: ${text}`, id)
    })
  }
  /** Ends it. The rest is written down and summed up afterwards. */
  async stop(): Promise<void> {
    const id = this.id
    if (!id) throw new Error('Nothing is being recorded')
    clearTimeout(this.limit)
    this.host.listen(false)
    this.db.prepare("UPDATE recordings SET ended_at = ?, state = 'writing' WHERE id = ?").run(this.now().toISOString(), id)
    // The last piece is still on its way from the microphone.
    this.host.changed(); await new Promise((r) => setTimeout(r, 400)); this.id = null; this.open++; this.host.changed()
    try { await this.line; await this.finish(id) } finally { this.open--; this.host.changed() }
  }
  private async finish(id: string) {
    const r = this.row(id)!, count = words(r.text.replace(/^\[[\d:]+\] (?:Me|Others): /gm, '')).length
    let m: Minutes | null = null
    if (count >= 25) m = await this.host.minutes(r.text).catch(() => null)
    const list = (h: string, l: string[]) => (l.length ? `${h}\n${l.map((x) => `- ${x}`).join('\n')}` : ''), body = [m?.summary && `Summary\n${m.summary}`, m && list('Decided', m.decisions), m && list('To do', m.tasks), this.missed ? `${this.missed} short ${this.missed === 1 ? 'part' : 'parts'} could not be written down.` : '', r.text && `What was said\n${r.text}`].filter(Boolean).join('\n\n')
    const note = r.text ? this.host.save({ title: r.title, body, eventId: r.event_id }) : null
    this.db.prepare("UPDATE recordings SET state = 'ready', note_id = ?, result = ?, text = '' WHERE id = ?").run(note, [m?.summary, m && list('Decided:', m.decisions), m && list('To do:', m.tasks)].filter(Boolean).join('\n') || cut(r.text), id)
    this.host.done({ id, title: r.title, minutes: m, noteId: note, eventId: r.event_id, words: count })
  }
  /** When the app is closed: only the words that are there are kept. */
  close() { clearTimeout(this.limit); if (this.id) this.db.prepare("UPDATE recordings SET ended_at = ?, state = 'open' WHERE id = ?").run(this.now().toISOString(), this.id); this.id = null }
  day() { return toDay(this.now()) }
}
const cut = (t: string) => (t.length > 1200 ? `${t.slice(0, 1200)}…` : t)

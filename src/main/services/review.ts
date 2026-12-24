import { z } from 'zod'
import { quick, readWhen, namedDay } from '@shared/assistant'
import { addDays, daysBetween, toDay } from '@shared/dates'
import type { Check, Week } from '@shared/habits'
import { overlap } from '@shared/recall'
import { plain, sameWords } from '@shared/skills'
import { dateIn } from '@shared/work'
import type { Db } from '../db/open'
import type { Parts } from './assistant'
import type { Learner } from './learner'

type Args = Record<string, unknown>
type Row = Record<string, any>
type Counted = 'asked' | 'fixed' | 'missed' | 'skills'
const quoted = (s: string) => `"${s.length > 90 ? `${s.slice(0, 88)}…` : s}"`
const SHORT_LIVED = /\b(?:this (?:week|month|year)|currently|at the moment|right now|for now|these days|until|temporar)/i

/** Looks over its own work once a day: what goes wrong again and again, what is kept twice, and what may be out of date. Nothing is changed without the user. */
export class Review {
  constructor(private db: Db, private p: Parts, private learner: Learner, private now: () => Date) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }
  private today() { return toDay(this.now()) }
  private list<T>(k: string): T[] { return JSON.parse(this.p.mailStore.setting(k, '') || '[]') as T[] }

  count(what: Counted) { this.run(`INSERT INTO day_stats (day, ${what}) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET ${what} = ${what} + 1`, this.today()) }

  // Every correction is also a test
  /** Keeps what a corrected request has to do from now on. */
  keep(said: string, tool: string, args: Args) {
    const { id: _a, cardId: _b, ...rest } = args, w = typeof rest.when === 'string' && rest.when ? readWhen(rest.when, this.now()) : null
    this.run('INSERT OR REPLACE INTO checks VALUES (?, ?, ?, ?, 1)', said.slice(0, 300), tool, JSON.stringify({ ...rest, ...(w && { when: { days: daysBetween(this.today(), w.day), weekday: new Date(`${w.day}T12:00`).getDay(), time: w.time } }) }), this.now().toISOString())
    this.run('DELETE FROM checks WHERE said NOT IN (SELECT said FROM checks ORDER BY at DESC LIMIT 100)')
  }
  forget(said: string) { this.run('DELETE FROM checks WHERE said = ?', said.slice(0, 300)) }
  /** What the same words would do now, without doing it. Null when only the AI can tell. */
  private would(said: string): { tool: string; args: Args } | null {
    const meant = this.learner.rewrite(said), c = quick(meant, this.now())
    return c && typeof c === 'object' ? { tool: c.tool, args: this.learner.fixSaid(this.learner.fix(c.args), meant) } : null
  }
  /** Runs all of them again. Returns the requests that would go wrong once more. */
  test(): string[] {
    const bad: string[] = []
    for (const r of this.rows('SELECT * FROM checks')) {
      const got = this.would(r.said), want = JSON.parse(r.args) as Args & { when?: { days: number; weekday: number; time: string | null } | string }
      if (!got) continue
      const day = namedDay(r.said) && /\b(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/i.test(r.said)
      const same = got.tool === r.tool && Object.entries(want).every(([k, v]) => {
        if (k !== 'when' || typeof v !== 'object' || !v) return typeof v !== 'string' || !['person', 'what', 'app', 'title', 'stage'].includes(k) || typeof got.args[k] !== 'string' || plain(got.args[k] as string) === plain(v) || plain(v).includes(plain(got.args[k] as string))
        const w = readWhen(String(got.args.when ?? ''), this.now()), x = v as { days: number; weekday: number; time: string | null }
        return !!w && w.time === x.time && (day ? new Date(`${w.day}T12:00`).getDay() === x.weekday : daysBetween(this.today(), w.day) === x.days)
      })
      this.run('UPDATE checks SET ok = ? WHERE said = ?', +same, r.said)
      if (!same) bad.push(r.said)
    }
    return bad
  }

  // Once a day
  due() { return this.p.mailStore.setting('reviewed_self') !== this.today() }
  /** Only looks, and puts what needs the user on a list. */
  look(): Check[] {
    this.p.mailStore.setSetting('reviewed_self', this.today())
    this.p.habits?.observe()
    const no = new Set(this.list<string>('review_no')), out: Check[] = [], add = (key: string, text: string, yes: string, not: string) => { if (!no.has(key) && out.length < 8) out.push({ key, text, yes, no: not }) }
    const mem = this.p.agent.memories(), lessons = this.learner.lessons().filter((l) => l.on)
    for (const [i, m] of mem.entries()) {
      const twin = mem.slice(i + 1).find((o) => overlap(m.text, o.text) >= 0.75 && m.text.replace(/\D/g, '') === o.text.replace(/\D/g, ''))
      if (twin) { add(`twin:${twin.id}`, `I know the same thing twice: ${quoted(m.text)} and ${quoted(twin.text)}.`, 'Keep one', 'Keep both'); continue }
      const d = dateIn(m.text, new Date(m.at)), age = daysBetween(toDay(new Date(m.at)), this.today())
      if (!/birthday|born|anniversary/i.test(m.text) && ((d?.day && d.day < this.today() && age > 1) || (SHORT_LIVED.test(m.text) && age > 45))) add(`old:${m.id}`, `Is this still true? ${quoted(m.text)}`, 'Forget it', 'Still true')
    }
    for (const [i, l] of lessons.entries()) { const other = lessons.slice(i + 1).find((o) => o.kind === l.kind && o.to !== l.to && (l.kind === 'request' ? sameWords(o.from, l.from) : plain(o.from) === plain(l.from))); if (other) add(`clash:${other.id}`, `Two of your corrections say different things. The newer one: ${quoted(l.text)}. The older one: ${quoted(other.text)}.`, 'Keep the newer', 'Keep both') }
    const missed = this.list<{ text: string; at: string }>('missed'), groups: { text: string; n: number }[] = []
    for (const m of missed) { const g = groups.find((x) => overlap(x.text, m.text) >= 0.6); if (g) g.n++; else groups.push({ text: m.text, n: 1 }) }
    for (const g of groups.filter((x) => x.n >= 3)) add(`missed:${plain(g.text).slice(0, 80)}`, `You asked for this ${g.n} times, and I could not do it: ${quoted(g.text)}. You can teach me with "when I say".`, 'OK', 'Do not show again')
    for (const s of this.test()) add(`again:${s.slice(0, 120)}`, `A mistake that you corrected would happen again: ${quoted(s)}. Correct it once more, then I learn it anew.`, 'OK', 'Do not show again')
    this.p.mailStore.setSetting('review_items', JSON.stringify(out))
    return out
  }
  checks(): Check[] { return this.list<Check>('review_items') }
  answer(key: string, yes: boolean) {
    const k = z.string().min(1).max(200).parse(key), item = this.checks().find((c) => c.key === k)
    if (!item) return
    const [kind, id] = [k.split(':')[0], k.slice(k.indexOf(':') + 1)]
    if (z.boolean().parse(yes)) { if (kind === 'twin' || kind === 'old') this.p.agent.forget(id); if (kind === 'clash') this.learner.deleteLesson(id); if (kind === 'again') this.forget(id) }
    this.p.mailStore.setSetting('review_no', JSON.stringify([...this.list<string>('review_no'), k].slice(-200)))
    this.p.mailStore.setSetting('review_items', JSON.stringify(this.checks().filter((c) => c.key !== k)))
  }

  // Once a week
  week(back = 0): Week {
    const to = addDays(this.today(), 1 - 7 * back), from = addDays(to, -7), r = this.rows('SELECT coalesce(sum(asked), 0) AS asked, coalesce(sum(fixed), 0) AS fixed, coalesce(sum(missed), 0) AS missed, coalesce(sum(skills), 0) AS skills FROM day_stats WHERE day >= ? AND day < ?', from, to)[0]!
    return { asked: r.asked, fixed: r.fixed, missed: r.missed, skills: r.skills, kept: this.p.habits?.kept(from, to) ?? null }
  }
  /** What got better and what did not, in plain words. Nothing is made to sound better than it is. */
  report(): string {
    const a = this.week(), b = this.week(1), times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`), rate = (x: number, w: Week) => (w.asked ? x / w.asked : 0), out: string[] = []
    if (!a.asked) return 'You have not asked me anything in the last seven days, so there is nothing to compare yet.'
    out.push(`In the last seven days you asked me for ${a.asked} ${a.asked === 1 ? 'thing' : 'things'}. You corrected me ${times(a.fixed).replace('0 times', 'not once')}, and ${a.missed ? `${a.missed} ${a.missed === 1 ? 'request was' : 'requests were'} too much for me` : 'nothing was too much for me'}.`)
    if (b.asked >= 5) { const x = rate(a.fixed + a.missed, a), y = rate(b.fixed + b.missed, b); out.push(Math.abs(x - y) < 0.02 ? 'That is about the same as the week before.' : x < y ? `That is better than the week before: ${Math.round(x * 100)} instead of ${Math.round(y * 100)} percent went wrong.` : `That is worse than the week before: ${Math.round(x * 100)} instead of ${Math.round(y * 100)} percent went wrong.`) }
    if (a.skills) out.push(`I used your skills ${times(a.skills)}.`)
    if (a.kept !== null) out.push(`You finished ${Math.round(a.kept * 100)} percent of what was planned${b.kept !== null ? `, and ${Math.round(b.kept * 100)} percent the week before` : ''}.`)
    const c = this.checks().length
    if (c) out.push(`${c === 1 ? 'One thing needs' : `${c} things need`} your decision on the page Learned.`)
    return out.join(' ')
  }
  /** True once a week, when there is something to tell. */
  takeWeek(): boolean {
    const last = this.p.mailStore.setting('week_told')
    if (!last) { this.p.mailStore.setSetting('week_told', this.today()); return false }
    if (daysBetween(last, this.today()) < 7 || this.week().asked < 10) return false
    this.p.mailStore.setSetting('week_told', this.today()); return true
  }
  purge() { this.run('DELETE FROM day_stats WHERE day < ?', addDays(this.today(), -120)) }
}

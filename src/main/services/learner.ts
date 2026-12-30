import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { named, quick, readWhen, saidTime, namedDay, type Command, type Go } from '@shared/assistant'
import { addDays, daysBetween } from '@shared/dates'
import { END, startOf } from '@shared/work'
import { blanks, fill, finish, fixing, isWhen, LOOSE, plain, reason, sameWords, skillTalk, splitSteps, started, teach, type Fix, type Learned, type Lesson, type Skill, type SkillTalk } from '@shared/skills'
import type { Db } from '../db/open'
import type { Parts, SavedAct } from './assistant'
import type { Host, Reply } from './work'

type Args = Record<string, unknown>
type Row = Record<string, any>
export interface LearnHost extends Host {
  /** One request in the user's own words, done like a spoken one. */
  carry(said: string): Promise<Reply>
  undo(message: string, index: number): Promise<void>
  nicknames(): Record<string, string>
  /** Everything that can be opened by name. */
  names(): string[]
}
const KEYS = ['person', 'app', 'what', 'stage', 'task', 'event', 'goal', 'place', 'name', 'to'], SKIP = new Set(['change_setting', 'change_list', 'settings_info', 'work', 'skill', 'lesson', 'make_automation', 'remember', 'forget', 'nickname', 'save_talk'])
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), quoted = (s: string) => `"${s.length > 90 ? `${s.slice(0, 88)}…` : s}"`, dot = (s: string) => `${s.trim().replace(/[.:,;\s]+$/, '')}.`
const both = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')
const line = z.string().trim().min(1, 'Write the step first').max(400, 'Keep a step under 400 characters')
const skillShape = z.strictObject({ id: z.string().max(64).optional(), say: z.string().trim().min(3, 'Give it a name of at least 3 letters').max(120), steps: z.array(line).min(1, 'Add at least one step').max(12, 'A skill can have up to 12 steps'), on: z.boolean().optional() })

/** Learns from what the user corrects, teaches, shows and repeats. Only the user's own words are ever learned, never text by others. */
export class Learner {
  private filling: { skill: Skill; values: Record<string, string>; ask: string; at: number } | null = null
  private naming: { steps: string[]; from: Skill['from']; at: number } | null = null
  private offer: { steps: string[]; key: string; at: number } | null = null
  private asked: { said: string; act: SavedAct; what: Fix['what']; at: number } | null = null
  constructor(private db: Db, private p: Parts, private host: LearnHost, private now: () => Date) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }
  private fresh(at: number, minutes = 5) { return this.now().getTime() - at < minutes * 60_000 }
  private setting(k: string, d = '') { return this.p.mailStore.setting(k, d) }

  // What is kept
  skills(): Skill[] { return this.rows('SELECT * FROM skills ORDER BY created_at, rowid').map((r) => ({ id: r.id, name: r.say.replace(/\s*\b(?:from|in|on|for|with|at|to|and)?\s*\{[^}]*\}/g, '').trim(), say: r.say, steps: JSON.parse(r.steps), on: !!r.is_on, from: r.source, at: r.created_at })) }
  lessons(): Lesson[] { return this.rows('SELECT * FROM lessons ORDER BY created_at DESC, rowid DESC').map((r) => ({ id: r.id, kind: r.kind, from: r.said_as, to: r.means, text: this.lessonText(r), said: r.said, on: !!r.is_on, waiting: !r.is_on && r.times < 2, at: r.created_at })) }
  private lessonText(r: Row) { return r.kind === 'time' ? `${quoted(r.said_as)} means ${this.timeText(r.means)}` : r.kind === 'name' ? `${quoted(r.said_as)} means ${r.means}` : `When you say ${quoted(r.said_as)}, you want: ${r.means}` }
  private timeText(m: string) { const { days, time } = JSON.parse(m) as { days: number; time: string | null }; return [days ? `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ${days > 0 ? 'later' : 'earlier'} than I thought` : '', time ? `at ${time}` : ''].filter(Boolean).join(', ') }
  learned(): Learned { return { skills: this.skills(), lessons: this.lessons(), names: Object.entries(this.host.nicknames()).map(([said, means]) => ({ said, means })) } }
  saveSkill(raw: { id?: string; say: string; steps: string[]; on?: boolean }, from: Skill['from'] = 'page'): { id: string; before: Skill | null } {
    const s = skillShape.parse(raw), say = plain(s.say), list = this.skills(), start = say.split('{')[0]!.trim()
    if (start.length < 3) throw new Error('Begin with the words you will say, and put the blanks after them')
    if (quick(start, this.now()) && typeof quick(start, this.now()) === 'string') throw new Error('Those words already mean something to me. Choose others.')
    if (s.steps.some((x) => started(x, [{ id: '', name: '', say, steps: s.steps, on: true, from, at: '' }]))) throw new Error('A skill cannot start itself')
    const before = list.find((x) => (s.id ? x.id === s.id : x.say.split('{')[0]!.trim() === start)) ?? null, sid = before?.id ?? randomUUID()
    if (s.id && list.some((x) => x.id !== s.id && x.say.split('{')[0]!.trim() === start)) throw new Error('Another skill starts with the same words')
    this.run('INSERT INTO skills (id, say, steps, is_on, source, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET say = excluded.say, steps = excluded.steps, is_on = excluded.is_on', sid, say, JSON.stringify(s.steps), +(s.on ?? true), from, this.now().toISOString())
    return { id: sid, before }
  }
  deleteSkill(sid: string) { this.run('DELETE FROM skills WHERE id = ?', z.string().max(64).parse(sid)) }
  restoreSkill(s: Skill) { this.run('INSERT OR REPLACE INTO skills (id, say, steps, is_on, source, created_at) VALUES (?, ?, ?, ?, ?, ?)', s.id, s.say, JSON.stringify(s.steps), +s.on, s.from, s.at) }
  deleteLesson(lid: string) { this.run('DELETE FROM lessons WHERE id = ?', z.string().max(64).parse(lid)) }
  setLesson(lid: string, on: boolean) { this.run('UPDATE lessons SET is_on = ?, times = max(times, 2) WHERE id = ?', +z.boolean().parse(on), z.string().max(64).parse(lid)) }
  /** For the AI, so that it understands the same things. */
  told(): string { const l = this.lessons().filter((x) => x.on).slice(0, 15).map((x) => x.text); return l.length ? `\nWhat the user corrected before: ${l.join('; ')}.` : '' }
  exportAll() { return { skills: this.skills().map(({ id: _, ...s }) => s), corrections: this.lessons().map(({ text, said, at }) => ({ text, said, at })) } }

  // Using what was learned
  /** A request that was corrected before is replaced by what was meant. */
  rewrite(said: string): string { return this.lessons().find((l) => l.on && l.kind === 'request' && sameWords(l.from, said))?.to ?? said }
  /** Names and loose times in an action, before it is checked. */
  fix(args: Args): Args {
    const l = this.lessons().filter((x) => x.on && x.kind !== 'request')
    if (!l.length) return args
    const out = { ...args }
    for (const x of l) {
      if (x.kind === 'name') { for (const k of KEYS) if (typeof out[k] === 'string' && plain(out[k] as string) === plain(x.from)) out[k] = x.to; if (typeof out.title === 'string' && this.p.crm.listPeople().some((y) => y.name === x.to) && !plain(out.title).includes(plain(x.to))) out.title = out.title.replace(new RegExp(`(?<![\\p{L}\\p{M}])${x.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'giu'), x.to) }
      else if (typeof out.when === 'string' && !/^\d{4}-/.test(out.when) && ` ${plain(out.when)} `.includes(` ${plain(x.from)} `)) out.when = this.moved(out.when, x.to)
    }
    return out
  }
  /** The same for a date that was already worked out from the words. */
  fixSaid(args: Args, said: string): Args {
    if (typeof args.when !== 'string' || !/^\d{4}-/.test(args.when)) return args
    const x = this.lessons().find((l) => l.on && l.kind === 'time' && ` ${plain(said)} `.includes(` ${plain(l.from)} `))
    return x ? { ...args, when: this.moved(args.when, x.to) } : args
  }
  private moved(when: string, to: string): string { const w = readWhen(when, this.now()), { days, time } = JSON.parse(to) as { days: number; time: string | null }; if (!w) return when; const t = time ?? w.time; return `${addDays(w.day, days)}${t ? ` ${t}` : ''}` }

  /** Says whether this belongs to something that is being learned, taught or corrected. */
  async take(said: string, c: Command | null, last: Row | undefined, rounds: boolean): Promise<Reply | null> {
    const acts = last?.role === 'assistant' ? (JSON.parse(last.acts) as SavedAct[]) : [], cmd = c && typeof c === 'object' ? c : null
    // An answer to a question of mine. "No classes next week" is a request of its own.
    const own = cmd?.tool === 'schedule', f = this.filling, n = this.naming, o = this.offer, a = this.asked
    this.filling = this.naming = this.offer = this.asked = null
    if (own) return null
    if (f && this.fresh(f.at)) {
      if (c === 'no' || END.test(said) || NOT.test(said)) return { text: 'OK, I left it.' }
      const v = said.trim().replace(/[.!?]+$/, '').replace(/^(?:it'?s|it is|the \w+ is|(?:his|her|their) \w+ is|from|called|named) /i, '')
      return this.start(f.skill, { ...f.values, [f.ask]: /name$/.test(f.ask) ? v.replace(/(^|[\s-])(\p{Ll})/gu, (_, x: string, y: string) => x + y.toUpperCase()) : v })
    }
    if (n && this.fresh(n.at)) {
      if (c === 'no' || END.test(said) || NOT.test(said)) return { text: 'OK, I did not save it.' }
      return this.keep(said.replace(/^(?:call it|name it|it'?s called|save it as|as) /i, '').replace(/[.!?"]+$|^"/g, ''), n.steps, n.from)
    }
    if (o && this.fresh(o.at)) {
      if (c === 'yes') { this.naming = { steps: o.steps, from: 'noticed', at: this.now().getTime() }; return { text: 'What shall I call it?' } }
      if (c === 'no' || NOT.test(said)) { this.p.mailStore.setSetting('skills_not', JSON.stringify([...this.refused(), o.key].slice(-40))); return { text: 'OK, I will not ask about that again.' } }
    }
    if (a && this.fresh(a.at)) { const r = await this.because(a, said, cmd); if (r) return r }
    // Taking something back in words
    const fix = fixing(said)
    if (fix && (fix.sure || !rounds) && !(rounds && !acts.some((x) => x.state === 'done' && x.tool !== 'work'))) { const r = await this.correct(fix, last, acts, cmd); if (r) return r }
    const talk = skillTalk(said)
    if (talk) { const r = this.talk(talk); if (r) return r }
    if (cmd?.tool !== 'nickname') { const t = teach(said, this.now()); if (t) return 'problem' in t ? { text: t.problem } : this.keep(t.say, t.steps, 'told') }
    const go = started(said, this.skills())
    return go && !(rounds && !Object.keys(go.values).length && said.split(/\s+/).length < 2) ? this.start(go.skill, go.values) : null
  }

  // Skills
  private read(s: { steps: string[] }) { return s.steps.map((x, i) => `${i + 1}. ${cap(x.replace(/ (?:called|named) \{name\}/i, ' with the name').replace(/\{name\}/g, 'them').replace(/\{([^}]+)\}/g, (_, b: string) => `the ${b}`))}`).join('\n') }
  private made(text: string, undo: SavedAct['undo'], tool = 'skill'): SavedAct { return { tool, args: {}, text, state: 'done', ref: null, undo } }
  private keep(say: string, steps: string[], from: Skill['from']): Reply {
    try {
      const { id, before } = this.saveSkill({ say, steps }, from), s = this.skills().find((x) => x.id === id)!, want = blanks(s)
      return { full: true, acts: [this.made(`${before ? 'Changed' : 'Learned'} the skill ${quoted(s.name)}`, before ? { do: 'restoreSkill', args: [before] } : { do: 'deleteSkill', args: [id] })], text: `${before ? 'I changed it' : 'Learned'}. When you say ${quoted(s.name)}, I do this:\n${this.read(s)}${want.length ? `\nI will ask for the ${both(want)}, or you say ${want.length > 1 ? 'them' : 'it'} right away.` : ''}` }
    } catch (e) { this.naming = { steps, from, at: this.now().getTime() }; return { text: `${e instanceof z.ZodError ? e.issues[0]!.message : (e as Error).message} What shall I call it?` } }
  }
  private find(say: string): Skill | string { const l = named(say, this.skills(), (x) => x.name); return l.length === 1 ? l[0]! : l.length ? `Which one do you mean: ${both(l.map((x) => x.name))}?` : `I have no skill called ${quoted(say)}.` }
  private talk(t: SkillTalk): Reply | null {
    const list = this.skills()
    if (t.do === 'list') { const l = this.lessons().filter((x) => x.on); return { go: { page: 'learned' }, text: [list.length ? `I have ${list.length === 1 ? 'one skill' : `${list.length} skills`}: ${both(list.map((s) => `${s.name}${s.on ? '' : ', which is off'}`))}.` : 'You have not taught me a skill yet. Say "when I say", then a name and what I should do.', l.length ? `From your corrections I know: ${l.slice(0, 5).map((x) => x.text).join('. ')}.` : ''].filter(Boolean).join(' ') } }
    if (t.do === 'show') return { go: { page: 'learned' }, text: 'Here is what I learned.' }
    if (t.do === 'watch') { this.p.mailStore.setSetting('watch_from', this.now().toISOString()); return { text: 'OK. Ask me for one step after the other, as you always do. At the end say "save that as a skill called" and its name.' } }
    if (t.do === 'save') return this.shown(t.name, t.last)
    if (t.do === 'unlearn') { const l = this.lessons(), x = t.about ? l.find((y) => plain(y.text).includes(plain(t.about))) : l[0]; if (!x) return { text: 'There is no such lesson.' }; const r = this.rows('SELECT * FROM lessons WHERE id = ?', x.id)[0]!; this.deleteLesson(x.id); return { text: `Forgotten: ${dot(x.text)}`, acts: [this.made(`Forgot the lesson: ${x.text}`, { do: 'restoreLesson', args: [r] }, 'lesson')] } }
    if (!('name' in t)) return null
    const s = this.find(t.name)
    if (typeof s === 'string') return ['tell', 'delete', 'on', 'off'].includes(t.do) && !list.length && t.do !== 'tell' ? null : t.do === 'tell' && !/skill/i.test(t.name) && !list.length ? null : { text: s }
    if (t.do === 'tell') return { full: true, text: `${cap(s.name)}${s.on ? '' : ', which is off at the moment,'} does this:\n${this.read(s)}` }
    const back = { do: 'restoreSkill', args: [s] }, put = (p: Partial<Skill>, text: string, more = ''): Reply => { try { this.saveSkill({ id: s.id, say: s.say, steps: s.steps, on: s.on, ...p }) } catch (e) { return { text: e instanceof z.ZodError ? e.issues[0]!.message : (e as Error).message } } return { text: `${dot(text)}${more}`, acts: [this.made(text, back)] } }
    const at = 'n' in t ? (t.n === -1 ? s.steps.length : t.n) - 1 : 0
    if ((t.do === 'drop' || t.do === 'change') && !s.steps[at]) return { text: `${cap(s.name)} has ${s.steps.length} steps.` }
    switch (t.do) {
      case 'on': case 'off': return put({ on: t.do === 'on' }, `Turned ${t.do} the skill ${quoted(s.name)}`)
      case 'delete': this.deleteSkill(s.id); return { text: `Deleted the skill ${quoted(s.name)}.`, acts: [this.made(`Deleted the skill ${quoted(s.name)}`, back)] }
      case 'rename': return put({ say: s.say.replace(s.say.split('{')[0]!.trim(), plain(t.to)) }, `Renamed ${quoted(s.name)} to ${quoted(t.to)}`)
      case 'add': return put({ steps: [...s.steps, ...finish(s.say, splitSteps(t.step), new Set(blanks(s)), this.now()).steps] }, `Added a step to ${quoted(s.name)}`, ` It now has ${s.steps.length + 1} steps.`)
      case 'drop': return s.steps.length === 1 ? { text: 'That is its only step. Say "delete the skill" to remove all of it.' } : put({ steps: s.steps.filter((_, i) => i !== at) }, `Removed step ${at + 1} from ${quoted(s.name)}`, ` It was: ${dot(s.steps[at]!)}`)
      case 'change': return put({ steps: s.steps.map((x, i) => (i === at ? finish(s.say, [t.step], new Set(blanks(s)), this.now()).steps[0]! : x)) }, `Changed step ${at + 1} of ${quoted(s.name)}`)
    }
  }
  private async start(s: Skill, values: Record<string, string>): Promise<Reply> {
    const ask = blanks(s).find((b) => !values[b])
    if (ask) { this.filling = { skill: s, values, ask, at: this.now().getTime() }; return { text: `What is the ${ask}?` } }
    const acts: SavedAct[] = [], texts: string[] = []
    let go: Go | null = null, outside = false
    for (const [i, step] of s.steps.entries()) {
      this.host.signal().throwIfAborted()
      this.host.doing(`${cap(s.name)}, step ${i + 1} of ${s.steps.length}`)
      const said = fill(step, values)
      try {
        const r = await this.host.carry(said)
        acts.push(...(r.acts ?? [])); go = r.go ?? go; outside ||= !!r.outside
        if (r.text && !r.acts?.length) texts.push(r.text)
        // A conversation, such as the emails, goes on from here.
        if (startOf(said)) break
      } catch (e) { if (this.host.signal().aborted && !acts.length) throw e; texts.push(`Step ${i + 1} did not work: ${dot(e instanceof z.ZodError ? e.issues[0]!.message : (e as Error).message)}`); if (this.host.signal().aborted) break }
    }
    this.ran()
    this.run('UPDATE skills SET used_at = ? WHERE id = ?', this.now().toISOString(), s.id)
    const wait = acts.filter((x) => x.state === 'waiting')
    return { acts, go, outside, text: [acts.filter((x) => x.state !== 'waiting').map((x) => dot(x.text)).join(' '), ...texts, wait.length ? `Shall I do this? ${wait.map((x) => x.text).join('. ')}` : ''].filter(Boolean).join('\n') }
  }

  // Learning by watching
  /** What the user asked for and what was done for it, oldest first. */
  private history(since: string): { said: string; tools: string[]; at: number }[] {
    const rows = this.rows('SELECT role, text, acts, at FROM (SELECT rowid AS n, * FROM assistant_messages WHERE at >= ? ORDER BY rowid DESC LIMIT 800) ORDER BY n', since), out: { said: string; tools: string[]; at: number }[] = []
    for (const [i, r] of rows.entries()) {
      const next = rows[i + 1]
      if (r.role !== 'user' || next?.role !== 'assistant') continue
      const done = (JSON.parse(next.acts) as SavedAct[]).filter((x) => x.state === 'done')
      // What was corrected counts as it was meant.
      if (fixing(r.text)?.value && done.length && out.length) { const before = out.at(-1)!; before.said = done.some((x) => x.tool === 'lesson') || !quick(fixing(r.text)!.value, this.now()) ? before.said : fixing(r.text)!.value; continue }
      if (done.length && !done.every((x) => SKIP.has(x.tool))) out.push({ said: r.text, tools: done.map((x) => x.tool), at: Date.parse(r.at) })
    }
    return out
  }
  private people() { return this.p.crm.listPeople().map((x) => x.name).sort((a, b) => b.length - a.length) }
  /** The names in the steps become blanks, so the skill also works for others. */
  private generic(steps: string[]): string[] {
    const names: string[] = [], text = steps.join('\n'), has = (n: string) => new RegExp(`(?<![\\p{L}\\p{M}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'giu')
    for (const n of this.people()) { const first = n.split(' ')[0]!, hit = has(n).test(text) || (first.length > 2 && has(first).test(text)); if (hit && !names.some((x) => x.split(' ')[0] === first)) names.push(n) }
    let out = steps
    names.sort((a, b) => text.toLowerCase().indexOf(a.split(' ')[0]!.toLowerCase()) - text.toLowerCase().indexOf(b.split(' ')[0]!.toLowerCase())).slice(0, 2).forEach((n, i) => { const b = i ? '{second name}' : '{name}'; out = out.map((s) => s.replace(has(n), b).replace(has(n.split(' ')[0]!), b)) })
    return out.map((s) => (/\b(?:contact|person|student|client|customer|partner|lead|agent)\b/i.test(s) ? s.replace(/\bfrom [\p{Lu}][\p{L} ]+?(?=$|,| with| to | in )/u, 'from {country}') : s))
  }
  private shown(say: string, last: number): Reply {
    const from = this.setting('watch_from'), watching = from && this.fresh(Date.parse(from), 60), all = this.history(watching ? from : new Date(this.now().getTime() - 30 * 60_000).toISOString())
    const steps = this.generic((last ? all.slice(-last) : all).slice(-12).map((x) => x.said.trim().replace(/[.!?]+$/, '')))
    if (!steps.length) return { text: 'I have not done anything for you in the last half hour. Do the steps with me first, then say it again.' }
    this.p.mailStore.setSetting('watch_from', '')
    if (!say) { this.naming = { steps, from: 'shown', at: this.now().getTime() }; return { text: `That is ${steps.length === 1 ? 'one step' : `${steps.length} steps`}. What shall I call it?` } }
    return this.keep(say, steps, 'shown')
  }
  private refused(): string[] { return JSON.parse(this.setting('skills_not') || '[]') as string[] }
  /** After the same steps for the third time, offers to make a skill of them. */
  notice(): string {
    const l = this.history(new Date(this.now().getTime() - 21 * 86_400_000).toISOString())
    if (l.length < 6) return ''
    const shape = (s: string) => plain(this.generic([s])[0]!.replace(/\b(?:today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/gi, 'day').replace(/\d[\d:.]*/g, '0')), keys = l.map((x) => `${x.tools.join('+')}:${shape(x.said)}`), mine = this.skills().map((s) => s.steps.map(shape).join('|'))
    for (let n = Math.min(5, Math.floor(l.length / 3)); n >= 2; n--) {
      const at = l.length - n, tail = keys.slice(at)
      if (new Set(tail).size < 2 || !this.near(l, at, n)) continue
      let times = 1
      for (let i = at - n; i >= 0;) { if (tail.every((k, j) => k === keys[i + j]) && this.near(l, i, n)) { times++; i -= n } else i-- }
      const key = tail.join('|')
      if (times < 3 || this.refused().includes(key) || mine.includes(l.slice(at).map((x) => shape(x.said)).join('|'))) continue
      const steps = this.generic(l.slice(at).map((x) => x.said.trim().replace(/[.!?]+$/, '')))
      this.offer = { steps, key, at: this.now().getTime() }
      return `You have done these ${n} steps ${times === 3 ? 'three' : times} times now. Shall I make a skill of them?`
    }
    return ''
  }
  private near(l: { at: number }[], i: number, n: number) { return l.slice(i + 1, i + n).every((x, j) => x.at - l[i + j]!.at < 10 * 60_000) }

  // Corrections
  /** The one optional question after something was undone. */
  why(message: Row, act: SavedAct): string {
    if (SKIP.has(act.tool) || /^(?:open|delete_|finish_|volume|music|computer|timer|screen)/.test(act.tool) || this.setting('why_rest') > this.now().toISOString()) return ''
    const said = this.before(message)
    if (!said) return ''
    this.asked = { said, act, what: '', at: this.now().getTime() }
    return ` Was it the wrong day, the wrong person, the wrong action, or did you change your mind?`
  }
  private before(message: Row): string { return this.rows("SELECT text FROM assistant_messages WHERE role = 'user' AND rowid < (SELECT rowid FROM assistant_messages WHERE id = ?) ORDER BY rowid DESC LIMIT 1", message.id)[0]?.text ?? '' }
  private async because(a: NonNullable<Learner['asked']>, said: string, cmd: Exclude<Command, string> | null): Promise<Reply | null> {
    const r = a.what ? { what: a.what, value: fixing(said)?.value || said.trim().replace(/[.!?]+$/, ''), sure: true } : reason(said)
    if (a.what && (NOT.test(said) || END.test(said))) return { text: 'OK.' }
    if (!r) return null
    if (r.what === 'mind') {
      // Somebody who never has a reason to tell is not asked for a while.
      const n = Number(this.setting('why_no', '0')) + 1
      this.p.mailStore.setSetting('why_no', String(n % 3)); if (n >= 3) this.p.mailStore.setSetting('why_rest', new Date(this.now().getTime() + 7 * 86_400_000).toISOString())
      return { text: 'OK.' }
    }
    this.p.mailStore.setSetting('why_no', '0')
    if (!r.value) { this.asked = { ...a, what: r.what || 'action', at: this.now().getTime() }; return { text: r.what === 'day' ? 'Which day or time did you mean?' : r.what === 'person' ? 'Which one did you mean?' : 'What should I do when you say that?' } }
    return this.mend(a.said, a.act, r, cmd)
  }
  private async correct(fix: Fix, last: Row | undefined, acts: SavedAct[], cmd: Exclude<Command, string> | null): Promise<Reply | null> {
    if (!last || last.role !== 'assistant' || !this.fresh(Date.parse(last.at), 10)) return null
    const done = acts.map((act, i) => ({ act, i })).filter((x) => x.act.state === 'done' && !['work', 'skill', 'lesson'].includes(x.act.tool) && (x.act.undo || /^(?:open|run_routine|search_web|write_whatsapp|timer)/.test(x.act.tool)))
    if (!done.length) return null
    // Of several things, the one the correction can be about.
    const when = !!fix.value && isWhen(fix.value) && !!readWhen(fix.value, this.now()), hit = [...done].reverse().find((x) => (fix.what === 'day' || when ? 'when' in x.act.args : fix.what === 'person' ? KEYS.some((k) => x.act.args[k]) : true)) ?? done.at(-1)!
    if (!fix.sure && !when && !(named(fix.value, this.p.crm.listPeople(), (x) => x.name).length === 1 && !cmd)) return null
    if (hit.act.undo) await this.host.undo(last.id, hit.i)
    const said = this.before(last)
    if (!fix.value) {
      if (fix.what === 'action' || fix.what) { this.asked = { said, act: hit.act, what: fix.what, at: this.now().getTime() }; return { text: `${hit.act.undo ? 'I took it back. ' : ''}${fix.what === 'day' ? 'Which day or time did you mean?' : fix.what === 'person' ? 'Which one did you mean?' : 'What should I do when you say that?'}` } }
      this.asked = { said, act: hit.act, what: '', at: this.now().getTime() }
      return { text: `${hit.act.undo ? 'I took it back. ' : ''}Was it the day, the person, or the whole action?` }
    }
    return this.mend(said, hit.act, fix, cmd)
  }
  /** Does it again in the way it was meant, and keeps what can be learned from it. */
  private async mend(said: string, act: SavedAct, fix: Fix, _cmd: Exclude<Command, string> | null): Promise<Reply> {
    const value = fix.value.replace(/^(?:the one (?:called|named|with|from) |to |for |on |at )/i, ''), { id: _id, cardId: _card, ...args } = act.args, now = this.now(), w = isWhen(value) && fix.what !== 'person' ? readWhen(value, now) : null
    const again = async (next: Args, learn: () => string): Promise<Reply> => {
      const r = await this.host.act(act.tool, next, { said: '' })
      if (typeof r === 'string') return { text: `I took it back. ${r}` }
      const note = learn(), l = this.kept
      if (note) this.learnt(said, r.act.tool, r.act.args)
      return { go: r.go, acts: [r.act, ...(note && l ? [this.made(note, { do: 'deleteLesson', args: [l] }, 'lesson')] : [])], text: [dot(r.act.text), note ? dot(note) : ''].filter(Boolean).join(' ') }
    }
    this.kept = ''
    if (w && 'when' in args) {
      const old = args.when ? readWhen(String(args.when), now) : null, day = namedDay(value) ? w.day : old?.day ?? w.day, time = saidTime(value.replace(/\b\d{1,2}(?:st|nd|rd|th)\b|\d{4}-\d\d-\d\d|\b\d{1,2} (?=[a-z]{3})/gi, '')) && w.time ? w.time : old?.time ?? null
      return again({ ...args, when: `${day}${time ? ` ${time}` : ''}` }, () => {
        const loose = said.match(LOOSE)?.[0]
        if (!loose || !old) return ''
        const days = daysBetween(old.day, day)
        return days || time !== old.time ? this.learn('time', loose, JSON.stringify({ days, time: time !== old.time ? time : null }), said, true) : ''
      })
    }
    const people = named(value, this.p.crm.listPeople(), (x) => x.name), command = quick(value, now), title = typeof args.title === 'string' ? 'title' : typeof args.text === 'string' ? 'text' : ''
    const key = KEYS.find((k) => typeof args[k] === 'string' && args[k])
    if (key && fix.what !== 'action' && !(command && typeof command === 'object' && fix.what !== 'person' && command.tool !== 'search')) {
      const to = key === 'person' && people.length === 1 ? people[0]!.name : key === 'person' ? cap(value) : value, wrong = String(args[key]), heard = this.heard(wrong, said)
      return again({ ...args, [key]: to }, () => (heard ? this.learn('name', heard, to, said, plain(heard) !== plain(wrong) || !this.exact(key, wrong)) : ''))
    }
    // "Call Rahim" as the title of a task: the name in it is replaced.
    if (title && people.length && fix.what !== 'action') {
      const t = String(args[title]), old = this.p.crm.listPeople().flatMap((x) => [x.name, x.name.split(' ')[0]!]).filter((n) => n.length > 2 && t.toLowerCase().includes(n.toLowerCase())).sort((a, b) => b.length - a.length)[0] ?? t.match(/\b(?:[Cc]all|[Ee]mail|[Mm]eet|[Mm]essage|with|to|for|[Aa]sk|[Vv]isit) ([A-Z]\p{L}+)/u)?.[1]
      if (old) { const i = t.toLowerCase().indexOf(old.toLowerCase()), to = people.length === 1 ? people[0]!.name : cap(value); return again({ ...args, [title]: t.slice(0, i) + to + t.slice(i + old.length) }, () => this.learn('name', old, to, said, !this.exact('person', old))) }
    }
    // Something else altogether
    const r = await this.host.carry(value), failed = !r.acts?.length || r.acts.some((x) => x.state === 'failed')
    if (failed) return { ...r, text: `${act.undo ? 'I took it back. ' : ''}${r.text}` }
    if (sameWords(said, value)) return r
    const note = this.learn('request', said, value, said, true)
    if (r.acts?.length === 1) this.learnt(said, r.acts[0]!.tool, r.acts[0]!.args)
    return { ...r, acts: [...r.acts!, this.made(note, { do: 'deleteLesson', args: [this.kept] }, 'lesson')], text: `${r.acts!.map((x) => dot(x.text)).join(' ')} ${dot(note)}` }
  }
  private kept = ''
  /** Set by the assistant: a correction also becomes a test. */
  learnt: (said: string, tool: string, args: Args) => void = () => {}
  ran: () => void = () => {}
  /** The words of the user that led to the wrong one: "Rahim" for Rahim Uddin. */
  private heard(wrong: string, said: string): string { const s = ` ${plain(said)} `; if (s.includes(` ${plain(wrong)} `)) return wrong; return plain(wrong).split(' ').filter((w) => s.includes(` ${w} `)).join(' ') }
  /** The user said exactly the name of something that exists. One slip of the tongue must not rename it. */
  private exact(key: string, say: string) { return key === 'person' ? this.p.crm.listPeople().some((x) => plain(x.name) === plain(say)) : key === 'app' || key === 'what' ? this.host.names().some((x) => plain(x) === plain(say)) : false }
  private learn(kind: Lesson['kind'], from: string, to: string, said: string, sure: boolean): string {
    const a = plain(from), old = this.rows('SELECT * FROM lessons WHERE kind = ? AND said_as = ?', kind, a)[0], times = old && old.means === to ? old.times + 1 : 1, on = sure || times >= 2
    if (a === plain(to)) return ''
    const lid = this.kept = old?.id ?? randomUUID()
    this.run('INSERT INTO lessons (id, kind, said_as, means, said, is_on, times, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET means = excluded.means, said = excluded.said, is_on = excluded.is_on, times = excluded.times, created_at = excluded.created_at', lid, kind, a, to, said.slice(0, 300), +on, times, this.now().toISOString())
    if (!on) return ''
    return `I will remember: ${this.lessonText({ kind, said_as: a, means: to }).replace(/^When/, 'when')}`
  }
  restoreLesson(r: Row) { this.run('INSERT OR REPLACE INTO lessons (id, kind, said_as, means, said, is_on, times, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', r.id, r.kind, r.said_as, r.means, r.said, r.is_on, r.times, r.created_at) }
}
const NOT = /^(?:never ?mind|cancel|forget it|leave it|nothing|no|no thanks?|not now)[.!]*$/i

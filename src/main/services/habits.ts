import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { guessMinutes, toMinutes } from '@shared/agent'
import { addDays, dayLabel, daysBetween, timeLabel, toDay, toTime } from '@shared/dates'
import { bestHours, fullDays, kindOf, lengthOf, LIVELY, manner, middle, roomFor, stepKey, type DayRecord, type Flow, type Seen, type Work } from '@shared/habits'
import type { Db } from '../db/open'
import type { Offer } from './agent'
import type { CalendarStore } from './calendar-store'
import type { Crm } from './crm'
import type { MailStore } from './mail-store'
import type { Store } from './store'

type Row = Record<string, any>
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), both = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')
const clock = (m: number) => timeLabel(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
const REST = 3

/** Learns from what is already in the app how the user works. Nothing is recorded outside of it, and it can be switched off. */
export class Habits {
  constructor(private db: Db, private p: { store: Store; crm: Crm; mailStore: MailStore; calStore: CalendarStore }, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }
  private today() { return toDay(this.now()) }
  private get(k: string, d = '') { return this.p.mailStore.setting(k, d) }
  private set(k: string, v: string) { this.p.mailStore.setSetting(k, v) }
  on() { return this.get('learn_habits', 'on') === 'on' }
  setOn(on: boolean) { this.set('learn_habits', on ? 'on' : 'off'); if (!on) for (const t of ['work_times', 'plan_days', 'work_starts']) this.run(`DELETE FROM ${t}`) }
  private off(): string[] { return JSON.parse(this.get('habits_off') || '[]') as string[] }
  private used(key: string) { return this.on() && !this.off().includes(key) }
  /** Switches one observation off, or on again. */
  setSeen(key: string, on: boolean) { const k = z.string().min(1).max(120).parse(key), l = this.off().filter((x) => x !== k); this.set('habits_off', JSON.stringify(z.boolean().parse(on) ? l : [...l, k].slice(-200))) }

  // How long things take
  start(taskId: string) { this.run('INSERT OR REPLACE INTO work_starts VALUES (?, ?)', taskId, this.now().toISOString()) }
  unstart(taskId: string) { this.run('DELETE FROM work_starts WHERE task_id = ?', taskId) }
  /** Looks at what was finished since the last time, and at the plans of past days. */
  observe() {
    if (!this.on()) return
    const today = this.today()
    const done = this.rows(`SELECT t.id, t.title, t.completed_at, s.at AS began FROM tasks t LEFT JOIN work_starts s ON s.task_id = t.id WHERE t.completed_at >= ? AND t.deleted_at IS NULL AND t.is_sample = 0 AND t.id NOT IN (SELECT task_id FROM work_times) ORDER BY t.completed_at`, new Date(this.now().getTime() - 60 * 86_400_000).toISOString())
    for (const t of done) {
      const end = new Date(t.completed_at), day = toDay(end), b = this.rows('SELECT start, end FROM day_blocks WHERE day = ? AND task_id = ?', day, t.id)[0]
      let from = t.began && toDay(new Date(t.began)) === day ? Date.parse(t.began) : NaN
      if (Number.isNaN(from) && b) {
        // Only when it was finished near its place in the plan, and not some time later that day.
        const open = new Date(`${day}T${b.start}`).getTime(), close = new Date(`${day}T${b.end}`).getTime()
        if (end.getTime() > open && end.getTime() <= close + Math.max(30 * 60_000, (close - open) * 1.5)) {
          const before = this.rows('SELECT max(completed_at) AS at FROM tasks WHERE completed_at < ? AND completed_at > ?', t.completed_at, new Date(open).toISOString())[0]?.at
          from = before ? Date.parse(before) : open
        }
      }
      const n = Math.round((end.getTime() - from) / 60_000)
      if (n >= 4 && n <= 300) this.run('INSERT OR REPLACE INTO work_times VALUES (?, ?, ?, ?, ?)', t.id, t.title, n, new Date(from).getHours(), day)
    }
    const days = this.rows('SELECT DISTINCT day FROM day_blocks WHERE day < ? AND day NOT IN (SELECT day FROM plan_days)', today)
    for (const { day } of days) {
      const blocks = this.rows('SELECT b.start, b.end, t.completed_at AS at FROM day_blocks b JOIN tasks t ON t.id = b.task_id WHERE b.day = ?', day), size = (b: Row) => toMinutes(b.end) - toMinutes(b.start)
      const planned = blocks.reduce((n, b) => n + size(b), 0), finished = blocks.filter((b) => b.at && toDay(new Date(b.at)) === day).reduce((n, b) => n + size(b), 0)
      if (planned) this.run('INSERT OR REPLACE INTO plan_days VALUES (?, ?, ?)', day, planned, finished)
    }
    this.run("DELETE FROM work_starts WHERE at < ?", new Date(this.now().getTime() - 2 * 86_400_000).toISOString())
  }
  work(): Work[] { return this.rows('SELECT title, minutes, hour, day FROM work_times ORDER BY day DESC, rowid DESC LIMIT 400') as Work[] }
  days(): DayRecord[] { return this.rows('SELECT * FROM plan_days ORDER BY day DESC LIMIT 40') as DayRecord[] }
  minutes(title: string): number { const r = this.on() ? lengthOf(title, this.work()) : null; return r?.from && this.used(`long:${kindOf(title)}`) ? r.minutes : guessMinutes(title) }
  best(): [number, number] | null { return this.used('best') ? bestHours(this.work()) : null }
  room(day: string): number | null { return this.used('room') ? roomFor(this.days(), new Date(`${day}T12:00`).getDay()) : null }
  /** How the user writes, for drafts. What is written in Settings always comes first. */
  manner(): string { return this.used('manner') ? manner(this.rows("SELECT text FROM emails WHERE mine = 1 ORDER BY date DESC LIMIT 40").map((r) => String(r.text).split(/\n(?:On .+ wrote:|>|-{2,})/)[0]!)) : '' }

  // What usually follows
  /** After which stage the user usually does the same things for a person. */
  flows(): Flow[] {
    const since = new Date(this.now().getTime() - 150 * 86_400_000).toISOString(), out: Flow[] = []
    const moves = this.rows(`SELECT l.card_id, l.text, l.at, p.name, c.pipeline_id FROM card_log l JOIN cards c ON c.id = l.card_id JOIN people p ON p.id = c.person_id WHERE l.kind = 'stage' AND l.at >= ? AND c.is_sample = 0 ORDER BY l.at`, since)
    const tasks = this.rows(`SELECT t.title, t.created_at, t.due_date, k.to_id AS card FROM tasks t LEFT JOIN links k ON k.from_kind = 'task' AND k.from_id = t.id AND k.to_kind = 'card' WHERE t.created_at >= ? AND t.deleted_at IS NULL`, since)
    for (const line of this.p.crm.listPipelines()) for (const stage of line.stages) {
      const into = new Map<string, Row>()
      for (const m of moves) if (m.pipeline_id === line.id && m.text.endsWith(`→ ${stage.name}`)) into.set(m.card_id, m)
      if (into.size < REST) continue
      const steps = new Map<string, { title: string[]; days: number[]; cards: Set<string> }>()
      for (const [card, m] of into) for (const t of tasks) {
        const first = m.name.split(' ')[0]!, named = new RegExp(`(?<![\\p{L}])(?:${[m.name, first].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'giu')
        const gap = Date.parse(t.created_at) - Date.parse(m.at)
        if (gap < 0 || gap > 3 * 86_400_000 || (t.card ? t.card !== card : !named.test(t.title))) continue
        named.lastIndex = 0
        const title = t.title.replace(named, '{name}').replace(/\{name\}(?:\s+\{name\})+/g, '{name}').replace(/[.!]+$/, ''), key = stepKey(title)
        if (!key) continue
        const s = steps.get(key) ?? { title: [], days: [], cards: new Set<string>() }
        s.title.push(title); s.cards.add(card); if (t.due_date) s.days.push(Math.max(0, daysBetween(toDay(new Date(m.at)), t.due_date))); steps.set(key, s)
      }
      const often = [...steps.values()].filter((s) => s.cards.size >= Math.max(REST, into.size * 0.6)).sort((a, b) => b.cards.size - a.cards.size).slice(0, 4)
      if (often.length) out.push({ key: `flow:${stage.id}`, stageId: stage.id, stage: stage.name, line: line.name, times: Math.min(...often.map((s) => s.cards.size)), of: into.size, steps: often.map((s) => ({ title: s.title.at(-1)!, days: s.days.length ? Math.round(middle(s.days)) : 1 })) })
    }
    return out
  }
  /** The usual next steps for a person who has just reached a stage, without those that are already there. */
  usual(cardId: string): { flow: Flow; name: string; tasks: { title: string; when: string }[] } | null {
    if (!this.on()) return null
    const c = this.p.crm.getCard(cardId), flow = c && this.flows().find((f) => f.stageId === c.stageId && this.used(f.key))
    if (!c || !flow) return null
    const have = this.p.store.tasksForCard(cardId).map((t) => stepKey(t.title.replace(c.person.name, '').replace(new RegExp(`\\b${c.person.name.split(' ')[0]!.replace(/[^\p{L}]/gu, '')}\\b`, 'iu'), '')))
    const tasks = flow.steps.filter((s) => !have.includes(stepKey(s.title))).map((s) => ({ title: s.title.replace(/\{name\}/g, c.person.name), when: addDays(this.today(), s.days) }))
    return tasks.length ? { flow, name: c.person.name, tasks } : null
  }

  // Thinking ahead
  /** Things the user may not have seen coming. */
  ahead(): Offer[] {
    const out: Offer[] = [], today = this.today(), now = this.now(), add = (key: string, score: number, text: string, why: string, button: string, o: Partial<Offer>) => out.push({ key, score, text, why, button, go: null, act: null, ...o })
    const day = (d: string) => dayLabel(d, today).replace(/^(Today|Tomorrow|Yesterday)$/, (x) => x.toLowerCase())
    let quiet = 0
    for (const l of this.p.crm.listPipelines()) {
      const ends = l.fields.filter((f) => f.type === 'date' && /expir|valid (?:until|till|to)|ends?\b|মেয়াদ/i.test(f.name)), starts = l.fields.filter((f) => f.type === 'date' && /intake|start|begin|departure|arrival|travel/i.test(f.name))
      for (const c of this.p.crm.listCards(l.id)) {
        if (l.stages.find((s) => s.id === c.stageId)?.kind !== 'open') continue
        const ref = { kind: 'card' as const, id: c.id, title: c.person.name }
        for (const e of ends) {
          const d = c.values[e.id], start = starts.map((s) => ({ n: s.name, d: c.values[s.id] })).find((s) => s.d && d && s.d > d && s.d > today)
          if (!d || !/^\d{4}-\d\d-\d\d$/.test(d)) continue
          const what = `${c.person.name}: ${e.name} ${day(d)}`
          if (start) add(`expires:${c.id}:${e.id}:${d}`, 92, `${what}, before the ${start.n.toLowerCase()}`, `The ${start.n.toLowerCase()} is ${day(start.d!)}`, 'Add a task', { act: { tool: 'add_task', args: { title: `Ask ${c.person.name} about: ${e.name}`, when: addDays(today, 1), cardId: c.id } } })
          else if (d >= today && daysBetween(today, d) <= 60) add(`expires:${c.id}:${e.id}:${d}`, 76, what, `That is in ${daysBetween(today, d)} days`, 'Open', { go: { ref } })
        }
        // Somebody who has a next step, but has heard nothing for a long time.
        const last = this.rows("SELECT max(at) AS at FROM card_log WHERE card_id = ? AND kind IN ('whatsapp', 'email', 'call', 'meeting')", c.id)[0]?.at, mail = c.person.email ? this.rows('SELECT max(e.date) AS at FROM emails e WHERE e.mine = 1 AND lower(e.to_list) LIKE ?', `%${c.person.email.toLowerCase()}%`)[0]?.at : null
        const newest = [last, mail].filter(Boolean).sort().at(-1) as string | undefined, n = newest ? daysBetween(toDay(new Date(newest)), today) : 0
        if (c.next && n >= 9 && quiet++ < 2) add(`silent:${c.id}`, 61 + Math.min(8, n - 9), `${c.person.name} has not heard from you in ${n} days`, `Next step: ${c.next.title}`, 'Write on WhatsApp', { go: { ref } })
        if (daysBetween(toDay(new Date(c.stageSince)), today) <= 3) {
          const u = this.usual(c.id)
          if (u) add(`flow:${c.id}:${u.flow.stageId}`, 83, `${c.person.name} is now at ${u.flow.stage}. The usual next steps?`, `For ${u.flow.times} of ${u.flow.of} people you did: ${both(u.flow.steps.map((s) => s.title.replace(/\s*\{name\}(?:'s)?/g, '').replace(/^\p{Lu}/u, (x) => x.toLowerCase())))}`, u.tasks.length > 1 ? `Add ${u.tasks.length} tasks` : 'Add the task', { act: { tool: 'add_tasks', args: { tasks: u.tasks, cardId: c.id } } })
        }
      }
    }
    for (const d of [today, addDays(today, 1)]) {
      const l = this.p.calStore.list(d, d).filter((e) => !e.allDay && e.busy !== false && e.myStatus !== 'declined' && Date.parse(e.end) > now.getTime()).sort((a, b) => a.start.localeCompare(b.start))
      let run = [l[0]].filter(Boolean)
      for (const e of l.slice(1)) { if ((Date.parse(e.start) - Date.parse(run.at(-1)!.end)) / 60_000 < 10) run.push(e); else if (run.length >= 3) break; else run = [e] }
      if (run.length >= 3) add(`row:${d}`, 75, `${run.length} appointments in a row ${day(d)} without a break`, `From ${timeLabel(toTime(new Date(run[0]!.start)))} to ${timeLabel(toTime(new Date(run.at(-1)!.end)))}`, 'Open the calendar', { go: { page: 'calendar' } })
    }
    return out
  }

  // What is used and what is not
  /** shown: in the list. told: said by itself. */
  record(key: string, how: 'told' | 'used' | 'dismissed') { this.run('INSERT INTO hints VALUES (?, ?, ?, ?, ?)', randomUUID(), key.slice(0, 200), key.split(':')[0], how, this.now().toISOString()) }
  /** Suggestions of a kind that is used come up, those that are always sent away rest for two weeks. What is urgent always stays. */
  weigh(list: Offer[]): Offer[] {
    if (!this.on()) return list
    const n = new Map<string, { used: number; away: number; last: string }>()
    for (const r of this.rows("SELECT kind, how, at FROM hints WHERE at >= ? AND how <> 'told' ORDER BY at", new Date(this.now().getTime() - 45 * 86_400_000).toISOString())) { const x = n.get(r.kind) ?? { used: 0, away: 0, last: '' }; if (r.how === 'used') x.used++; else { x.away++; x.last = r.at } n.set(r.kind, x) }
    return list.flatMap((o) => {
      const x = n.get(o.key.split(':')[0]!)
      if (!x || x.used + x.away < 3) return [o]
      if (!x.used && o.score < 90 && this.now().getTime() - Date.parse(x.last) < 14 * 86_400_000) return []
      return [{ ...o, score: Math.min(o.score >= 90 ? 99 : 89, Math.max(1, o.score + Math.round((8 * (x.used - x.away)) / (x.used + x.away)))) }]
    })
  }

  // Saying something by itself
  level() { return LIVELY.find((l) => l[0] === this.get('hints', 'normal')) ?? LIVELY[2]! }
  focusUntil(): string { const f = this.get('focus_until'); return f > this.now().toISOString() ? f : '' }
  setFocus(until: string) { this.set('focus_until', until) }
  /** The one thing worth saying now, or null. The caller makes sure that no film or call is on. */
  hint(list: Offer[]): Offer | null {
    const [, , most, least] = this.level(), now = this.now(), today = this.today(), own = this.p.calStore.hours().days[now.getDay()], m = now.getHours() * 60 + now.getMinutes()
    if (!most || this.focusUntil()) return null
    // Not at night, and on a working day not long before or after work.
    if (m < Math.max(480, own ? toMinutes(own[0]) : 600) || m > Math.min(1230, own ? toMinutes(own[1]) + 60 : 1200)) return null
    if (this.p.calStore.list(today, today).some((e) => !e.allDay && e.busy !== false && Date.parse(e.start) - 300_000 <= now.getTime() && Date.parse(e.end) > now.getTime())) return null
    const told = this.rows("SELECT key, at FROM hints WHERE how = 'told' AND at >= ? ORDER BY at DESC", new Date(now.getTime() - 7 * 86_400_000).toISOString()), day = told.filter((t) => toDay(new Date(t.at)) === today)
    if (day[0] && now.getTime() - Date.parse(day[0].at) < 60 * 60_000) return null
    const o = list.find((x) => x.score >= least && !told.some((t) => t.key === x.key) && !/^(?:review|plan|content)$/.test(x.key))
    if (!o || (day.length >= most && !(o.score >= 90 && day.length < most + 2))) return null
    this.record(o.key, 'told')
    return o
  }

  // For the page and for "what do you know about how I work"
  seen(): Seen[] {
    const off = this.off(), work = this.work(), out: Seen[] = [], add = (key: string, text: string, why: string) => out.push({ key, text, why, on: !off.includes(key) })
    const best = bestHours(work)
    if (best) add('best', `Your best time for harder work is ${clock(best[0])} to ${clock(best[1])}`, 'Day plans put such work there')
    for (const k of new Set(work.map((w) => kindOf(w.title)))) {
      const l = work.filter((w) => kindOf(w.title) === k), r = lengthOf(l[0]!.title, l), guess = middle(l.map((w) => guessMinutes(w.title)))
      if (l.length >= 3 && Math.abs(five(middle(l.map((w) => w.minutes))) - guess) >= 10) add(`long:${k}`, `Tasks that start with "${cap(k)}" take you about ${five(middle(l.map((w) => w.minutes)))} minutes`, `From ${l.length} times. I had guessed ${Math.round(guess)}${r.from ? '' : ''}`)
    }
    const days = this.days(), room = roomFor(days, -1), full = fullDays(days)
    if (room) add('room', `About ${room >= 60 ? `${Math.round(room / 30) / 2} hours` : `${room} minutes`} of planned work fit into your day`, `From ${days.length} planned days. Plans are kept to that`)
    if (full.length) add('full', `You plan too much on ${both(full.map((d) => `${d}s`))}`, 'Less than two thirds of it got done')
    for (const f of this.flows()) add(f.key, `After "${f.stage}" you usually do: ${both(f.steps.map((s) => s.title.replace(/\{name\}/g, 'them').replace(/^\p{Lu}/u, (x) => x.toLowerCase())))}`, `For ${f.times} of ${f.of} people in ${f.line}`)
    const how = manner(this.rows("SELECT text FROM emails WHERE mine = 1 ORDER BY date DESC LIMIT 40").map((r) => String(r.text).split(/\n(?:On .+ wrote:|>|-{2,})/)[0]!))
    if (how) add('manner', 'How you write emails', `${how}. Drafts follow that`)
    return out
  }
  /** How well the plans of the last days worked out, from 0 to 1. */
  kept(from: string, to: string): number | null { const l = this.days().filter((d) => d.day >= from && d.day < to), p = l.reduce((n, d) => n + d.planned, 0); return l.length >= 2 && p ? l.reduce((n, d) => n + d.done, 0) / p : null }
  purge() { this.run('DELETE FROM hints WHERE at < ?', new Date(this.now().getTime() - 90 * 86_400_000).toISOString()); this.run('DELETE FROM work_times WHERE day < ?', addDays(this.today(), -240)); this.run('DELETE FROM plan_days WHERE day < ?', addDays(this.today(), -240)) }
}
const five = (n: number) => Math.max(5, Math.round(n / 5) * 5)

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { fromMinutes, guessMinutes, layOut, toMinutes, type AgentHome, type Block, type Goal, type Memory, type Suggestion, type Todo } from '@shared/agent'
import { named } from '@shared/assistant'
import type { CalEvent } from '@shared/calendar'
import { addDays, dayLabel, daysBetween, timeLabel, toDay, toTime } from '@shared/dates'
import type { Task, TodayPage } from '@shared/types'
import type { Db } from '../db/open'
import type { CalendarStore } from './calendar-store'
import type { Content } from './content'
import type { Crm } from './crm'
import type { Habits } from './habits'
import type { MailStore } from './mail-store'
import type { Store } from './store'

type Row = Record<string, any>
const id = z.string().min(1).max(64), memoryText = z.string().trim().min(1, 'Say what to remember').max(500, 'Keep it under 500 characters')
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
/** A suggestion, with the action behind its button. The action never leaves this process. */
export type Offer = Suggestion & { act: { tool: string; args: Record<string, unknown> } | null; score: number }
export interface DayPlan { blocks: Omit<Block, 'missed'>[]; left: Task[] }
/** today and tomorrow in small letters, months and weekdays as they are. */
const rel = (d: string, today: string) => dayLabel(d, today).replace(/^(Today|Tomorrow|Yesterday)$/, (x) => x.toLowerCase())
const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s).replace(/[.!?]+$/, '')

/** What makes the assistant an agent: what it remembers, the plan for the day, goals, and what it suggests by itself. None of it needs the AI. */
export class Agent {
  constructor(private db: Db, private p: { store: Store; crm: Crm; mailStore: MailStore; calStore: CalendarStore; content: Content; today(): TodayPage; habits?: Habits }, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }
  private today() { return toDay(this.now()) }
  private setting(key: string) { return (this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value }
  private put(key: string, value: string) { this.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', key, value) }

  // Memory
  memories(): Memory[] { return this.rows('SELECT * FROM memories ORDER BY created_at DESC, rowid DESC').map((r) => ({ id: r.id, text: r.text, at: r.created_at })) }
  remember(raw: string): Memory {
    const text = memoryText.parse(raw), same = this.memories().find((m) => m.text.toLowerCase() === text.toLowerCase())
    if (same) return same
    if (this.memories().length >= 300) throw new Error('There are already 300 things to remember. Remove some first.')
    const m = { id: randomUUID(), text, at: this.now().toISOString() }
    this.run('INSERT INTO memories VALUES (?, ?, ?)', m.id, m.text, m.at)
    return m
  }
  editMemory(mid: string, raw: string) { this.run('UPDATE memories SET text = ? WHERE id = ?', memoryText.parse(raw), id.parse(mid)) }
  forget(mid: string) { this.run('DELETE FROM memories WHERE id = ?', id.parse(mid)) }
  findMemory(say: string): Memory[] {
    const all = this.memories(), exact = named(say, all, (m) => m.text)
    if (exact.length) return exact
    // "my passport number" should find "passport number is in the blue folder".
    const words = say.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 3 && !/^(that|about|what|have|with|from|your|told)$/.test(w))
    const hits = all.map((m) => ({ m, n: words.filter((w) => m.text.toLowerCase().includes(w)).length })).filter((x) => x.n && x.n >= words.length / 2), best = Math.max(0, ...hits.map((x) => x.n))
    return hits.filter((x) => x.n === best).map((x) => x.m)
  }

  // Goals
  goals(): Goal[] {
    return this.rows(`SELECT g.*, (SELECT count(*) FROM tasks t WHERE t.goal_id = g.id AND t.deleted_at IS NULL) AS total, (SELECT count(*) FROM tasks t WHERE t.goal_id = g.id AND t.deleted_at IS NULL AND t.completed_at IS NOT NULL) AS done,
      (SELECT title FROM tasks t WHERE t.goal_id = g.id AND t.deleted_at IS NULL AND t.completed_at IS NULL ORDER BY t.due_date IS NULL, t.due_date, t.created_at, t.rowid LIMIT 1) AS next FROM goals g WHERE g.done_at IS NULL ORDER BY g.deadline IS NULL, g.deadline, g.created_at`)
      .map((r) => ({ id: r.id, title: r.title, deadline: r.deadline, done: r.done, total: r.total, next: r.next }))
  }
  addGoal(title: string, deadline: string | null): string {
    const g = randomUUID()
    this.run('INSERT INTO goals VALUES (?, ?, ?, NULL, ?)', g, z.string().trim().min(1, 'What is the goal?').max(300).parse(title), day.nullable().parse(deadline), this.now().toISOString())
    return g
  }
  /** Also puts back a goal that was removed: its tasks still know it. */
  saveGoal(raw: { id?: string; title: string; deadline: string | null }) {
    const g = z.strictObject({ id: id.optional(), title: z.string().trim().min(1, 'What is the goal?').max(300), deadline: day.nullable() }).parse(raw)
    this.run('INSERT INTO goals VALUES (?, ?, ?, NULL, ?) ON CONFLICT DO UPDATE SET title = excluded.title, deadline = excluded.deadline', g.id ?? randomUUID(), g.title, g.deadline, this.now().toISOString())
  }
  finishGoal(gid: string, done: boolean) { this.run('UPDATE goals SET done_at = ? WHERE id = ?', z.boolean().parse(done) ? this.now().toISOString() : null, id.parse(gid)) }
  /** The tasks stay, they just belong to no goal any more. */
  removeGoal(gid: string) { this.run('DELETE FROM goals WHERE id = ?', id.parse(gid)) }
  /** Spreads steps evenly from today to the deadline. Without one there is a step every second day. */
  spread(count: number, deadline: string | null): string[] {
    const today = this.today(), late = this.now().getHours() >= 16, from = late && (!deadline || deadline > today) ? addDays(today, 1) : today, room = deadline ? Math.max(0, daysBetween(from, deadline)) : (count - 1) * 2
    return Array.from({ length: count }, (_, i) => addDays(from, count < 2 ? room : Math.floor((i * room) / (count - 1))))
  }

  // The plan for the day
  private hours(d: string): [number, number] {
    const own = this.p.calStore.hours().days[new Date(`${d}T12:00`).getDay()], clock = d === this.today() ? toMinutes(toTime(this.now())) : 0
    const [from, to] = own ? [toMinutes(own[0]), toMinutes(own[1])] : [600, 1080]
    // After work, or on a short rest of the day, the evening is used.
    return [Math.max(from, clock), clock > to - 30 ? Math.max(1320, Math.min(1439, clock + 60)) : to]
  }
  private events(d: string): CalEvent[] { return this.p.calStore.list(d, d).filter((e) => e.myStatus !== 'declined') }
  private minutes(title: string) { return this.p.habits?.minutes(title) ?? guessMinutes(title) }
  /** Puts what matters into the free time around the meetings. Nothing is saved here. */
  plan(d = this.today()): DayPlan {
    const today = this.today(), open = this.p.store.listTasks('open'), page = d === today ? this.p.today() : null, blocks = new Map<string, Omit<Block, 'missed'>>()
    const pick = new Map<string, Task>(), add = (l: Task[]) => { for (const t of l) if (!t.completedAt && !pick.has(t.id)) pick.set(t.id, t) }
    if (page) { add(page.focus); add(page.attention.flatMap((a) => (a.task && (a.task.dueDate ? a.task.dueDate <= today : true) ? [a.task] : []))) }
    add(open.filter((t) => (d === today ? !!t.dueDate && t.dueDate <= d : t.dueDate === d)))
    add(open.filter((t) => t.priority === 3 && !t.dueDate))
    const must = new Set(pick.keys()), over: Task[] = []
    // A light day has room for what is due soon.
    const sum = () => [...pick.values()].reduce((n, t) => n + (t.minutes ?? this.minutes(t.title)), 0)
    for (const t of open.filter((x) => x.dueDate && x.dueDate > d && x.dueDate <= addDays(d, 2) && !x.dueTime && x.repeat === 'none')) if (sum() < 150) add([t])
    const best = this.p.habits?.best() ?? null, room = this.p.habits?.room(d) ?? null
    // What can wait is left out when the day would hold more than usually gets done. Fixed times and important things always stay.
    if (room) for (const t of [...pick.values()].reverse()) if (sum() > room && t.priority < 3 && !(t.dueDate === d && t.dueTime) && pick.size > 3 && !page?.focus.some((f) => f.id === t.id)) { pick.delete(t.id); over.push(t) }
    const todos: Todo[] = [...pick.values()].slice(0, 14).map((t) => ({ id: t.id, minutes: t.minutes ?? this.minutes(t.title), at: t.dueDate === d ? t.dueTime : null })).map((t) => (best && !t.at && t.minutes >= 40 ? { ...t, best } : t))
    const mail = d === today ? this.p.mailStore.list({ box: 'reply' }) : []
    if (mail.length) todos.splice(Math.min(1, todos.length), 0, { id: 'email', minutes: Math.min(60, mail.length * 10 + 5) })
    const busy = this.events(d).filter((e) => !e.allDay).map((e): [number, number] => [toDay(new Date(e.start)) < d ? 0 : toMinutes(toTime(new Date(e.start))), toDay(new Date(e.end)) > d ? 1440 : toMinutes(toTime(new Date(e.end)))])
    const r = layOut(todos, busy, this.hours(d))
    for (const x of r.placed) blocks.set(x.id, { id: randomUUID(), start: fromMinutes(x.start), end: fromMinutes(x.end), kind: x.id === 'email' ? 'email' : 'task', taskId: x.id === 'email' ? null : x.id, title: x.id === 'email' ? `Answer ${mail.length === 1 ? `${mail[0]!.name}'s email` : `${mail.length} emails`}` : pick.get(x.id)!.title })
    return { blocks: [...blocks.values()], left: r.left.flatMap((x) => (must.has(x) ? pick.get(x)! : [])).concat(over.filter((t) => must.has(t.id))) }
  }
  savedBlocks(d = this.today()): Row[] { return this.rows('SELECT * FROM day_blocks WHERE day = ? ORDER BY start', day.parse(d)) }
  save(d: string, blocks: Omit<Block, 'missed'>[]) {
    this.db.transaction(() => {
      this.run('DELETE FROM day_blocks WHERE day = ?', day.parse(d))
      for (const b of blocks) this.run('INSERT INTO day_blocks (id, day, start, end, kind, task_id, title) VALUES (?, ?, ?, ?, ?, ?, ?)', b.id, d, b.start, b.end, b.kind, b.taskId, b.title)
    })()
  }
  /** Puts back an earlier plan exactly as it was. */
  restore(d: string, old: Row[]) {
    this.db.transaction(() => { this.run('DELETE FROM day_blocks WHERE day = ?', day.parse(d)); for (const b of old) this.run('INSERT INTO day_blocks VALUES (?, ?, ?, ?, ?, ?, ?, ?)', b.id, d, b.start, b.end, b.kind, b.task_id, b.title, b.told) })()
  }
  /** The plan as it stands: what is done or moved to another day is left out. */
  blocks(d = this.today()): Block[] {
    const clock = d === this.today() ? toTime(this.now()) : '00:00', mail = this.p.mailStore.list({ box: 'reply' }).length
    return this.savedBlocks(d).flatMap((b): Block[] => {
      const t = b.task_id ? this.p.store.getTask(b.task_id) : null
      if (b.kind === 'email' ? !mail : !t || t.completedAt || (t.dueDate && t.dueDate > addDays(d, 2))) return []
      return [{ id: b.id, start: b.start, end: b.end, kind: b.kind, taskId: b.task_id, title: t?.title ?? b.title, missed: b.end < clock }]
    })
  }
  removeBlock(bid: string) { this.run('DELETE FROM day_blocks WHERE id = ?', id.parse(bid)) }

  // Telling the user
  tells() { return this.setting('tell_blocks') !== 'off' }
  setTells(on: boolean) { this.put('tell_blocks', z.boolean().parse(on) ? 'on' : 'off') }
  /** Parts of the plan that start now. Each is returned once, and a task with its own reminder is left to that. */
  takeStarts(): Block[] {
    const clock = toMinutes(toTime(this.now())), told = new Set(this.savedBlocks().filter((b) => b.told).map((b) => b.id))
    const due = this.blocks().filter((b) => !told.has(b.id) && toMinutes(b.start) <= clock)
    for (const b of due) this.run('UPDATE day_blocks SET told = 1 WHERE id = ?', b.id)
    return this.tells() ? due.filter((b) => clock - toMinutes(b.start) < 10 && !(b.taskId && this.p.store.getTask(b.taskId)?.dueTime)) : []
  }
  /** Once a day, when the plan has clearly slipped. */
  takeSlip(): number {
    const clock = toMinutes(toTime(this.now())), n = this.blocks().filter((b) => b.missed && clock - toMinutes(b.end) >= 30).length
    if (n < 2 || !this.tells() || this.setting('told_slip') === this.today()) return 0
    this.put('told_slip', this.today())
    return n
  }

  // Suggestions
  hush(key: string, days = 1) {
    this.run('DELETE FROM hushed WHERE until <= ?', this.today())
    this.run('INSERT INTO hushed VALUES (?, ?) ON CONFLICT DO UPDATE SET until = excluded.until', z.string().min(1).max(200).parse(key), addDays(this.today(), z.number().int().min(1).max(60).parse(days)))
  }
  /** Looks over everything and says what is worth doing next, the most useful first. */
  offers(): Offer[] {
    const now = this.now(), today = this.today(), hour = now.getHours(), p = this.p, page = p.today(), out: Offer[] = []
    const add = (key: string, score: number, text: string, why: string, button: string, what: { act: NonNullable<Offer['act']> } | { go: NonNullable<Offer['go']> }) => out.push({ key, score, text, why, button, go: 'go' in what ? what.go : null, act: 'act' in what ? what.act : null })
    const act = (tool: string, args: Record<string, unknown> = {}) => ({ act: { tool, args } }), days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
    const open = p.store.listTasks('open'), blocks = this.blocks(), missed = blocks.filter((b) => b.missed).length, events = this.events(today).filter((e) => !e.allDay), soon = [...events, ...this.events(addDays(today, 1)).filter((e) => !e.allDay && e.id)]

    // Meetings
    for (const e of events) {
      const left = (Date.parse(e.start) - now.getTime()) / 60_000
      if (e.people.length && left > 0 && left <= 180) {
        const d = p.calStore.detail(e.id), missing = d?.people.flatMap((x) => x.cards.flatMap((c) => c.missing)) ?? [], last = d?.people.find((x) => x.lastLog)?.lastLog
        add(`prepare:${e.id}`, 95, `Get ready for ${short(e.title)}`, `Starts at ${timeLabel(toTime(new Date(e.start)))}${missing.length ? `. Still missing: ${missing.slice(0, 3).join(', ')}` : last ? `. Last contact: ${short(last.text, 80)}` : ''}`, 'See the brief', { go: { ref: { kind: 'event', id: e.id, title: e.title } } })
      }
      const ended = (now.getTime() - Date.parse(e.end)) / 60_000
      if (e.people.length && ended >= 0 && ended < 600 && !p.calStore.detail(e.id)?.notes.trim()) add(`notes:${e.id}`, 80, `Write down what was agreed in ${short(e.title)}`, 'It ended and has no notes yet', 'Add notes', { go: { ref: { kind: 'event', id: e.id, title: e.title } } })
    }
    const timed = soon.filter((e, i, l) => e.busy !== false && l.findIndex((x) => x.id === e.id) === i && Date.parse(e.end) > now.getTime()).sort((a, b) => a.start.localeCompare(b.start))
    for (let i = 1; i < timed.length; i++) { const a = timed[i - 1]!, b = timed[i]!; if (b.start < a.end) { add(`clash:${a.id}:${b.id}`, 90, `${short(a.title, 40)} and ${short(b.title, 40)} overlap`, `${dayLabel(toDay(new Date(b.start)), today)} at ${timeLabel(toTime(new Date(b.start)))}`, 'Open', { go: { ref: { kind: 'event', id: b.id, title: b.title } } }); break } }

    // The plan
    const due = open.filter((t) => t.dueDate && t.dueDate <= today), planned = this.savedBlocks().length > 0
    if (missed) add('replan', 88, 'Plan the rest of the day again', `${missed} planned ${missed === 1 ? 'task was' : 'tasks were'} not finished in time`, 'Plan again', act('plan_day'))
    else if (!planned && due.length + page.focus.length >= 2 && hour < 20) add('plan', 85, hour < 12 ? 'Plan your day' : 'Plan the rest of your day', `${due.length} ${due.length === 1 ? 'task is' : 'tasks are'} due or late`, 'Plan it', act('plan_day'))
    else if (planned) { const fresh = due.filter((t) => t.priority === 3 && !blocks.some((b) => b.taskId === t.id)); if (fresh.length) add('replan', 78, 'Plan the rest of the day again', `"${short(fresh[0]!.title)}" is not in the plan yet`, 'Plan again', act('plan_day')) }
    const old = due.filter((t) => t.repeat === 'none' && daysBetween(t.dueDate!, today) >= 5)
    if (old.length >= 3) add('old', 60, `Give ${old.length} old tasks a new date`, `The oldest is ${days(daysBetween(old[0]!.dueDate!, today))} late`, 'Move to tomorrow', act('move_tasks', { which: 'late', when: addDays(today, 1) }))
    else for (const t of old.slice(0, 1)) add(`old:${t.id}`, 58, `Is "${short(t.title)}" still needed?`, `It is ${days(daysBetween(t.dueDate!, today))} late`, 'Move to tomorrow', act('move_task', { task: t.title, id: t.id, when: addDays(today, 1) }))

    // People who wait for an answer, and people the user waits for
    const mails = p.mailStore.list({ box: 'reply' }).filter((t) => t.person || t.isForm).sort((a, b) => b.days - a.days)
    for (const t of mails.slice(0, 2)) if (!p.mailStore.thread(t.id)?.draft) add(`reply:${t.id}:${t.date}`, 70 + Math.min(12, t.days * 2), `Reply to ${short(t.name, 40)}`, `${short(t.subject)}${t.days > 0 ? `, waiting ${days(t.days)}` : ''}`, 'Draft a reply', act('draft_reply', { person: t.email, id: t.id, wish: '' }))
    for (const t of p.mailStore.list({ box: 'waiting' }).filter((x) => x.days >= 4).slice(0, 1)) if (!p.mailStore.thread(t.id)?.draft) add(`chase:${t.id}:${t.date}`, 55 + Math.min(10, t.days), `Follow up with ${short(t.name, 40)}`, `No answer for ${days(t.days)}: ${short(t.subject)}`, 'Draft a follow-up', act('draft_reply', { person: t.email, id: t.id, wish: 'A short and friendly follow-up, because they have not answered my last message yet.' }))
    const lines = p.crm.listPipelines(), idle = lines.flatMap((l) => p.crm.listCards(l.id).filter((c) => !c.next && l.stages.find((s) => s.id === c.stageId)?.kind === 'open').map((c) => ({ c, l }))).sort((a, b) => a.c.stageSince.localeCompare(b.c.stageSince))
    for (const { c, l } of idle.slice(0, 2)) add(`next:${c.id}`, 50 + Math.min(10, daysBetween(toDay(new Date(c.stageSince)), today)), `Follow up with ${short(c.person.name, 40)}`, `No next step. ${l.stages.find((s) => s.id === c.stageId)!.name} since ${rel(toDay(new Date(c.stageSince)), today)}`, 'Add for tomorrow', act('add_task', { title: `Follow up with ${c.person.name}`, when: addDays(today, 1), cardId: c.id }))

    // Goals and content
    for (const g of this.goals()) {
      if (g.total && g.done === g.total) add(`goal:${g.id}`, 65, `Is "${short(g.title)}" finished?`, 'All its steps are done', 'Mark as reached', act('finish_goal', { goal: g.title, id: g.id }))
      else if (!g.total) add(`goal:${g.id}`, 45, `Start on "${short(g.title)}"`, 'This goal has no steps yet', 'Open goals', { go: { page: 'tasks' } })
      else if (g.deadline && g.deadline < today) add(`goal:${g.id}`, 75, `"${short(g.title)}" has passed its deadline`, `${g.total - g.done} of ${g.total} steps are still open`, 'Open goals', { go: { page: 'tasks' } })
    }
    if (p.content.list().length && !p.content.posts(today, addDays(today, 7)).some((x) => !x.publishedAt)) add('content', 40, 'Plan your next post', 'Nothing is planned to go out in the next 7 days', 'Open content', { go: { page: 'content' } })
    if (hour >= 17 && !page.reviewed && !page.isEmpty) add('review', 62, 'Look back at your day', page.doneToday.length ? `You finished ${page.doneToday.length} ${page.doneToday.length === 1 ? 'task' : 'tasks'}` : 'It only takes a minute', 'Review', { go: { page: 'evening' } })

    const hidden = new Set(this.rows('SELECT key FROM hushed WHERE until > ?', today).map((r) => r.key))
    out.push(...(p.habits?.ahead() ?? []))
    const shown = out.filter((s) => !hidden.has(s.key))
    return (p.habits?.weigh(shown) ?? shown).sort((a, b) => b.score - a.score)
  }
  home(): AgentHome {
    this.p.habits?.observe()
    return { blocks: this.blocks(), suggestions: this.offers().slice(0, 12).map(({ key, text, why, button, go }) => ({ key, text, why, button, go })), goals: this.goals(), memories: this.memories(), tell: this.tells() }
  }
  purge() { this.run('DELETE FROM day_blocks WHERE day < ?', addDays(this.today(), -30)); this.run('DELETE FROM hushed WHERE until <= ?', this.today()) }
  exportAll() { return { memories: this.memories(), goals: this.rows('SELECT id, title, deadline, done_at AS doneAt, created_at AS createdAt FROM goals') } }
}

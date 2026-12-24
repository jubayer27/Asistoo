import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { spread, usualSteps, type PlannedStep, type Step, type Work, type WorkInput } from '@shared/study'
import type { Db } from '../db/open'
import type { Ai } from './ai'
import type { Store } from './store'

type Row = Record<string, any>
const id = z.string().min(1).max(64), day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(), percent = z.number().min(0, 'Enter 0 to 100').max(100, 'Enter 0 to 100').nullable()
const shape = z.strictObject({ id: id.optional(), topicId: id.optional(), kind: z.enum(['assignment', 'exam']).optional(), title: z.string().trim().min(1, 'Give it a title').max(300).optional(), brief: z.string().max(50_000).optional(), dueDate: day.optional(), dueTime: time.optional(), weight: percent.optional(), grade: percent.optional(), done: z.boolean().optional() })
const steps = z.array(z.strictObject({ title: z.string().trim().min(1).max(300), dueDate: day })).min(1).max(20)

/** Assignments and exams of a course. Each has a task, so reminders, the day plan and the phone know about it too. */
export class Study {
  constructor(private db: Db, private store: Store, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { this.db.prepare(sql).run(...a) }
  private stamp() { return this.now().toISOString() }

  /** Open ones first, the next deadline on top. */
  list(topicId?: string): Work[] {
    const all = this.rows(`SELECT w.*, t.name AS topic, k.id AS task, k.completed_at AS task_done, k.due_date AS task_due, k.due_time AS task_time FROM course_work w JOIN topics t ON t.id = w.topic_id AND t.deleted_at IS NULL LEFT JOIN tasks k ON k.id = w.task_id AND k.deleted_at IS NULL
      WHERE w.deleted_at IS NULL ${topicId ? 'AND w.topic_id = ?' : ''}`, ...(topicId ? [id.parse(topicId)] : []))
    const parts = this.rows(`SELECT s.work_id, k.id, k.title, k.due_date, k.completed_at FROM course_steps s JOIN tasks k ON k.id = s.task_id AND k.deleted_at IS NULL ORDER BY k.due_date IS NULL, k.due_date, s.rowid`)
    return all.map((r): Work => ({
      id: r.id, topicId: r.topic_id, topic: r.topic, kind: r.kind, title: r.title, brief: r.brief, weight: r.weight, grade: r.grade, taskId: r.task,
      // What the user changes in the task counts here too.
      dueDate: r.task ? r.task_due : r.due_date, dueTime: r.task ? r.task_time : r.due_time, doneAt: r.task ? r.task_done : r.done_at,
      steps: parts.filter((x) => x.work_id === r.id).map((x): Step => ({ id: x.id, title: x.title, dueDate: x.due_date, done: !!x.completed_at }))
    })).sort((a, b) => +!!a.doneAt - +!!b.doneAt || (a.doneAt ? b.doneAt!.localeCompare(a.doneAt) : `${a.dueDate ?? '9999'} ${a.dueTime ?? '24'}`.localeCompare(`${b.dueDate ?? '9999'} ${b.dueTime ?? '24'}`)))
  }
  get(raw: unknown): Work | null { const wid = id.parse(raw); return this.list().find((w) => w.id === wid) ?? null }
  private need(raw: unknown) { const w = this.get(raw); if (!w) throw new Error('That assignment no longer exists'); return w }
  save(raw: WorkInput, sample = false): string {
    const w = shape.parse(raw), at = this.stamp()
    return this.db.transaction(() => {
      if (!w.id) {
        const topic = this.rows('SELECT name FROM topics WHERE id = ? AND deleted_at IS NULL', w.topicId ?? '')[0], title = shape.shape.title.unwrap().parse(w.title ?? ''), wid = randomUUID(), kind = w.kind ?? 'assignment'
        if (!topic) throw new Error('Choose a course first')
        const task = this.store.createTask({ title: this.label({ kind, title, topic: topic.name }), dueDate: w.dueDate ?? null, dueTime: w.dueDate ? w.dueTime ?? null : null, priority: kind === 'exam' ? 2 : 0 }, sample)
        this.run('INSERT INTO course_work (id, topic_id, kind, title, brief, due_date, due_time, weight, grade, task_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', wid, w.topicId, kind, title, w.brief ?? '', task.dueDate, task.dueTime, w.weight ?? null, w.grade ?? null, task.id, at)
        if (w.done || (w.grade ?? null) !== null) this.finish(wid, true)
        return wid
      }
      const old = this.need(w.id), next = { ...old, ...Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)) } as Work
      if (!next.dueDate) next.dueTime = null
      if (w.topicId) { const t = this.rows('SELECT name FROM topics WHERE id = ? AND deleted_at IS NULL', w.topicId)[0]; if (!t) throw new Error('That course no longer exists'); next.topic = t.name }
      if (old.taskId) this.store.updateTask(old.taskId, { title: this.label(next), dueDate: next.dueDate, dueTime: next.dueTime })
      this.run('UPDATE course_work SET topic_id = ?, kind = ?, title = ?, brief = ?, due_date = ?, due_time = ?, weight = ?, grade = ? WHERE id = ?', next.topicId, next.kind, next.title, next.brief, next.dueDate, next.dueTime, next.weight, next.grade, w.id)
      // A mark says that it was handed in.
      if (w.done !== undefined || (w.grade ?? null) !== null) this.finish(w.id, w.done ?? true)
      return w.id
    })()
  }
  private label(w: { kind: string; title: string; topic: string }) { const t = w.kind === 'exam' && !/exam|test|quiz|mid-?term|final/i.test(w.title) ? `Exam: ${w.title}` : w.title; return t.toLowerCase().includes(w.topic.toLowerCase()) ? t : `${t} (${w.topic})` }
  private finish(wid: string, done: boolean) {
    const w = this.need(wid)
    if (w.taskId) this.store.setTaskDone(w.taskId, done)
    this.run('UPDATE course_work SET done_at = ? WHERE id = ?', done ? w.doneAt ?? this.stamp() : null, wid)
  }
  addSteps(wid: unknown, raw: unknown): string[] {
    const w = this.need(wid), l = steps.parse(raw)
    return this.db.transaction(() => l.map((s) => { const t = this.store.createTask({ title: `${s.title} (${w.title})`.slice(0, 480), dueDate: s.dueDate }); this.run('INSERT INTO course_steps (work_id, task_id) VALUES (?, ?)', w.id, t.id); return t.id }))()
  }
  remove(raw: unknown) { const w = this.need(raw); this.db.transaction(() => { for (const t of [w.taskId, ...w.steps.map((s) => s.id)]) if (t) this.store.deleteTask(t); this.run('UPDATE course_work SET deleted_at = ? WHERE id = ?', this.stamp(), w.id) })() }
  restore(raw: unknown) {
    const wid = id.parse(raw)
    this.db.transaction(() => { this.run('UPDATE course_work SET deleted_at = NULL WHERE id = ?', wid); for (const r of this.rows('SELECT task_id FROM course_work WHERE id = ? UNION SELECT task_id FROM course_steps WHERE work_id = ?', wid, wid)) if (r.task_id) this.store.restoreTask(r.task_id) })()
  }
  exportAll() { return { assignments: this.list().map(({ taskId: _, ...w }) => w) } }
  purge(days = 30) { this.run('DELETE FROM course_work WHERE deleted_at < ?', new Date(this.now().getTime() - days * 86_400_000).toISOString()) }
}

type Reader = { read(path: string): Promise<string> }
/** The text of something to learn from. */
export async function material(computer: Reader, path: string): Promise<string> {
  const t = (await computer.read(path)).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim()
  if (t.length < 60) throw new Error('I found almost no text in that file')
  return t
}
/** The steps to a deadline, from the local AI, or the usual ones when it is not there. */
export async function planned(ai: Ai, computer: Reader, w: Work, files: { path: string; missing: boolean }[], today: string): Promise<PlannedStep[]> {
  const said = [w.brief.trim()]
  for (const f of files.filter((x) => !x.missing).slice(0, 2)) said.push(await material(computer, f.path).catch(() => ''))
  const l = await ai.studySteps(w.kind, `${w.title} (${w.topic})`, said.filter(Boolean).join('\n\n').slice(0, 9000)).catch(() => [])
  return spread(l.length > 1 ? l : usualSteps(w.kind), today, w.dueDate)
}

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { addDays, dayLabel, daysBetween, nextDue, timeLabel, toDay, toTime } from '@shared/dates'
import type { Area, AttentionItem, Note, NoteInput, Repeat, SearchHit, Task, TaskFilter, TaskInput, TaskPatch, TodayData } from '@shared/types'
import type { Db } from '../db/open'

const id = z.string().min(1).max(64)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const taskShape = z.strictObject({
  title: z.string().trim().min(1, 'A task needs a title').max(500),
  details: z.string().max(100_000).optional(),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  dueDate: day.nullable().optional(),
  dueTime: time.nullable().optional(),
  repeat: z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']).optional(),
  areaId: id.nullable().optional(),
  minutes: z.number().int().min(5).max(600).nullable().optional()
})
const taskInput = taskShape.extend({ goalId: id.nullable().optional(), noteId: id.nullable().optional(), cardId: id.nullable().optional() })
const noteInput = z.strictObject({
  title: z.string().max(500).optional(),
  body: z.string().max(2_000_000).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  pinned: z.boolean().optional(),
  areaId: id.nullable().optional()
})
const areaInput = z.strictObject({ id: id.optional(), name: z.string().trim().min(1, 'An area needs a name').max(60), color: z.string().regex(/^#[0-9a-f]{6}$/i) })

type Row = Record<string, any>
/** Cards whose person and pipeline have not been deleted either. */
export const LIVE_CARDS = `SELECT c.*, p.name AS person_name FROM cards c JOIN people p ON p.id = c.person_id AND p.deleted_at IS NULL
  JOIN pipelines l ON l.id = c.pipeline_id AND l.deleted_at IS NULL WHERE c.deleted_at IS NULL`
const TASK_SELECT = `SELECT t.*, (SELECT l.to_id FROM links l JOIN notes n ON n.id = l.to_id AND n.deleted_at IS NULL
  WHERE l.from_kind = 'task' AND l.from_id = t.id AND l.to_kind = 'note' LIMIT 1) AS note_id, c.card_id, c.card_name, g.title AS goal_title
  FROM tasks t LEFT JOIN goals g ON g.id = t.goal_id LEFT JOIN (SELECT l.from_id AS task_id, v.id AS card_id, v.person_name AS card_name FROM links l JOIN (${LIVE_CARDS}) v ON v.id = l.to_id
    WHERE l.from_kind = 'task' AND l.to_kind = 'card') c ON c.task_id = t.id`
const ORDER = `ORDER BY t.due_date IS NULL, t.due_date, t.due_time IS NULL, t.due_time, t.priority DESC, t.created_at`

const toTask = (r: Row): Task => ({
  id: r.id, title: r.title, details: r.details, priority: r.priority, dueDate: r.due_date, dueTime: r.due_time, repeat: r.repeat,
  areaId: r.area_id, noteId: r.note_id ?? null, card: r.card_id ? { id: r.card_id, name: r.card_name } : null, minutes: r.minutes, goal: r.goal_title ? { id: r.goal_id, title: r.goal_title } : null, completedAt: r.completed_at, createdAt: r.created_at, updatedAt: r.updated_at
})
const toNote = (r: Row): Note => ({
  id: r.id, title: r.title, body: r.body, tags: JSON.parse(r.tags), pinned: !!r.pinned, areaId: r.area_id, createdAt: r.created_at, updatedAt: r.updated_at
})

export type Scored = AttentionItem & { score: number }

export class Store {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}

  private stamp() { return this.now().toISOString() }
  private today() { return toDay(this.now()) }

  // Tasks
  getTask(taskId: string): Task | null {
    const r = this.db.prepare(`${TASK_SELECT} WHERE t.id = ? AND t.deleted_at IS NULL`).get(id.parse(taskId)) as Row | undefined
    return r ? toTask(r) : null
  }
  private needTask(taskId: string) {
    const t = this.getTask(taskId)
    if (!t) throw new Error('That task no longer exists')
    return t
  }
  listTasks(filter: TaskFilter): Task[] {
    const sql = filter === 'done'
      ? `${TASK_SELECT} WHERE t.deleted_at IS NULL AND t.completed_at IS NOT NULL ORDER BY t.completed_at DESC LIMIT 500`
      : `${TASK_SELECT} WHERE t.deleted_at IS NULL AND t.completed_at IS NULL ${ORDER}`
    return (this.db.prepare(sql).all() as Row[]).map(toTask)
  }
  tasksForNote(noteId: string): Task[] {
    return (this.db.prepare(`${TASK_SELECT} JOIN links k ON k.from_kind = 'task' AND k.from_id = t.id AND k.to_kind = 'note' AND k.to_id = ?
      WHERE t.deleted_at IS NULL ORDER BY t.completed_at IS NOT NULL, t.created_at`).all(id.parse(noteId)) as Row[]).map(toTask)
  }
  tasksForCard(cardId: string): Task[] {
    return (this.db.prepare(`${TASK_SELECT} WHERE c.card_id = ? AND t.deleted_at IS NULL
      ORDER BY t.completed_at DESC NULLS FIRST, t.due_date IS NULL, t.due_date, t.due_time, t.created_at`).all(id.parse(cardId)) as Row[]).map(toTask)
  }
  createTask(raw: TaskInput, sample = false): Task {
    const t = taskInput.parse(raw)
    const dueDate = t.dueDate ?? (t.dueTime || (t.repeat && t.repeat !== 'none') ? this.today() : null)
    const taskId = randomUUID(), at = this.stamp()
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO tasks (id, title, details, priority, due_date, due_time, repeat, area_id, is_sample, created_at, updated_at, minutes, goal_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(taskId, t.title, t.details ?? '', t.priority ?? 0, dueDate, t.dueTime ?? null, t.repeat ?? 'none', t.areaId ?? null, +sample, at, at, t.minutes ?? null, t.goalId ?? null)
      if (t.noteId) this.db.prepare(`INSERT INTO links VALUES ('task', ?, 'note', ?)`).run(taskId, t.noteId)
      if (t.cardId) this.db.prepare(`INSERT INTO links VALUES ('task', ?, 'card', ?)`).run(taskId, t.cardId)
    })()
    return this.needTask(taskId)
  }
  updateTask(taskId: string, raw: TaskPatch): Task {
    const old = this.needTask(taskId)
    const next = { ...old, ...taskShape.partial().parse(raw) }
    // A time or a repeat means nothing without a date.
    if (!next.dueDate) {
      if (raw.dueDate === null) { next.dueTime = null; next.repeat = 'none' }
      else if (next.dueTime || next.repeat !== 'none') next.dueDate = this.today()
    }
    const moved = next.dueDate !== old.dueDate || next.dueTime !== old.dueTime
    this.db.prepare(`UPDATE tasks SET title = ?, details = ?, priority = ?, due_date = ?, due_time = ?, repeat = ?, area_id = ?, minutes = ?,
      reminded = CASE WHEN ? THEN 0 ELSE reminded END, updated_at = ? WHERE id = ?`)
      .run(next.title, next.details, next.priority, next.dueDate, next.dueTime, next.repeat, next.areaId, next.minutes ?? null, +moved, this.stamp(), taskId)
    return this.needTask(taskId)
  }
  setTaskDone(taskId: string, done: boolean): Task {
    const t = this.needTask(taskId)
    if (!!t.completedAt === z.boolean().parse(done)) return t
    this.db.transaction(() => {
      const sample = (this.db.prepare('SELECT is_sample FROM tasks WHERE id = ?').get(taskId) as Row).is_sample === 1
      if (done) {
        let nextId: string | null = null
        if (t.repeat !== 'none' && t.dueDate) {
          nextId = this.createTask({
            title: t.title, details: t.details, priority: t.priority, dueDate: nextDue(t.dueDate, t.repeat as Exclude<Repeat, 'none'>, this.today()),
            dueTime: t.dueTime, repeat: t.repeat, areaId: t.areaId, noteId: t.noteId, cardId: t.card?.id, minutes: t.minutes, goalId: t.goal?.id
          }, sample).id
        }
        this.db.prepare('UPDATE tasks SET completed_at = ?, next_id = ?, updated_at = ? WHERE id = ?').run(this.stamp(), nextId, this.stamp(), taskId)
      } else {
        // Reopening a repeat takes back the copy it made, unless that copy was already edited or done.
        this.db.prepare(`DELETE FROM tasks WHERE id = (SELECT next_id FROM tasks WHERE id = ?) AND completed_at IS NULL AND updated_at = created_at`).run(taskId)
        this.db.prepare('UPDATE tasks SET completed_at = NULL, next_id = NULL, updated_at = ? WHERE id = ?').run(this.stamp(), taskId)
      }
    })()
    return this.needTask(taskId)
  }
  deleteTask(taskId: string) { this.db.prepare('UPDATE tasks SET deleted_at = ? WHERE id = ?').run(this.stamp(), id.parse(taskId)) }
  restoreTask(taskId: string) { this.db.prepare('UPDATE tasks SET deleted_at = NULL WHERE id = ?').run(id.parse(taskId)) }

  /** Timed tasks whose moment has come. Each is returned once. */
  takeReminders(): Task[] {
    const n = this.now(), d = toDay(n)
    const rows = this.db.prepare(`${TASK_SELECT} WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND t.reminded = 0
      AND t.due_time IS NOT NULL AND (t.due_date < ? OR (t.due_date = ? AND t.due_time <= ?))`).all(d, d, toTime(n)) as Row[]
    const mark = this.db.prepare('UPDATE tasks SET reminded = 1 WHERE id = ?')
    for (const r of rows) mark.run(r.id)
    return rows.map(toTask)
  }

  // Notes
  getNote(noteId: string): Note | null {
    const r = this.db.prepare('SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL').get(id.parse(noteId)) as Row | undefined
    return r ? toNote(r) : null
  }
  listNotes(): Note[] {
    return (this.db.prepare('SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC').all() as Row[]).map(toNote)
  }
  createNote(raw: NoteInput, sample = false): Note {
    const n = noteInput.parse(raw), noteId = randomUUID(), at = this.stamp()
    this.db.prepare('INSERT INTO notes (id, title, body, tags, pinned, area_id, is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(noteId, n.title ?? '', n.body ?? '', JSON.stringify([...new Set(n.tags ?? [])]), +(n.pinned ?? false), n.areaId ?? null, +sample, at, at)
    return this.getNote(noteId)!
  }
  updateNote(noteId: string, raw: NoteInput): Note {
    const old = this.getNote(noteId)
    if (!old) throw new Error('That note no longer exists')
    const patch = noteInput.parse(raw), n = { ...old, ...patch }
    // Pinning or filing a note is not an edit, so it keeps its place in the list.
    const edited = patch.title !== undefined || patch.body !== undefined || patch.tags !== undefined
    this.db.prepare('UPDATE notes SET title = ?, body = ?, tags = ?, pinned = ?, area_id = ?, updated_at = ? WHERE id = ?')
      .run(n.title, n.body, JSON.stringify([...new Set(n.tags)]), +n.pinned, n.areaId, edited ? this.stamp() : old.updatedAt, noteId)
    return this.getNote(noteId)!
  }
  deleteNote(noteId: string) { this.db.prepare('UPDATE notes SET deleted_at = ? WHERE id = ?').run(this.stamp(), id.parse(noteId)) }
  restoreNote(noteId: string) { this.db.prepare('UPDATE notes SET deleted_at = NULL WHERE id = ?').run(id.parse(noteId)) }

  // Areas
  listAreas(): Area[] { return this.db.prepare('SELECT * FROM areas ORDER BY position, name').all() as Area[] }
  saveArea(raw: { id?: string; name: string; color: string }): Area {
    const a = areaInput.parse(raw)
    const areaId = a.id ?? randomUUID()
    if (a.id) this.db.prepare('UPDATE areas SET name = ?, color = ? WHERE id = ?').run(a.name, a.color, a.id)
    else this.db.prepare('INSERT INTO areas SELECT ?, ?, ?, coalesce(max(position), -1) + 1 FROM areas').run(areaId, a.name, a.color)
    return this.db.prepare('SELECT * FROM areas WHERE id = ?').get(areaId) as Area
  }
  deleteArea(areaId: string) { this.db.prepare('DELETE FROM areas WHERE id = ?').run(id.parse(areaId)) }

  // Today
  todayData(cards: { items: Scored[]; noNext: TodayData['noNext']; otherEmails?: number; agenda?: TodayData['agenda'] } = { items: [], noNext: [] }): TodayData {
    const today = this.today(), clock = toTime(this.now()), open = this.listTasks('open')
    const attention: Scored[] = [...cards.items]
    const upcoming: Task[] = []
    for (const task of open) {
      const add = (level: AttentionItem['level'], reason: string, score: number) => attention.push({ task, level, reason, score: score + task.priority * 10 })
      if (task.dueDate && task.dueDate < today) {
        const n = daysBetween(task.dueDate, today)
        add('late', n === 1 ? '1 day late' : `${n} days late`, 200 + Math.min(n, 9))
      } else if (task.dueDate === today) {
        if (task.dueTime && task.dueTime < clock) add('late', `Was due ${timeLabel(task.dueTime)}`, 200)
        else add('now', task.dueTime ? `Today ${timeLabel(task.dueTime)}` : 'Due today', task.dueTime ? 105 : 100)
      } else if (task.priority === 3 && (!task.dueDate || task.dueDate <= addDays(today, 3))) {
        add('soon', task.dueDate ? [dayLabel(task.dueDate, today), task.dueTime && timeLabel(task.dueTime)].filter(Boolean).join(' ') : 'High priority', 0)
      } else if (task.dueDate && task.dueDate <= addDays(today, 7)) upcoming.push(task)
    }
    attention.sort((a, b) => b.score - a.score || (a.task?.dueTime ?? '99').localeCompare(b.task?.dueTime ?? '99'))
    const doneToday = this.listTasks('done').filter((t) => toDay(new Date(t.completedAt!)) === today)
    const notes = this.listNotes()
    return {
      attention: attention.map(({ score: _, ...item }) => item as AttentionItem), upcoming, doneToday, noNext: cards.noNext, otherEmails: cards.otherEmails ?? 0, agenda: cards.agenda ?? [],
      recentNotes: [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4),
      isEmpty: !open.length && !doneToday.length && !notes.length && !this.counts().people && !cards.items.length && !cards.otherEmails && !cards.agenda?.length
    }
  }

  // Search
  search(raw: string): SearchHit[] {
    const words = z.string().max(200).parse(raw).trim().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    // The trigram index needs three characters; shorter words fall back to a plain scan.
    const long = words.filter((w) => [...w].length >= 3), short = words.filter((w) => [...w].length < 3)
    const where: string[] = [], args: string[] = []
    if (long.length) { where.push('search_index MATCH ?'); args.push(long.map((w) => `"${w.replaceAll('"', '""')}"`).join(' AND ')) }
    for (const w of short) {
      const like = `%${w.replace(/[\\%_]/g, '\\$&')}%`
      where.push(`(s.title LIKE ? ESCAPE '\\' OR s.body LIKE ? ESCAPE '\\')`)
      args.push(like, like)
    }
    const rows = this.db.prepare(`SELECT s.kind, s.ref, s.title, coalesce(n.body, t.details, s.body) AS text, t.completed_at, c.person_id
      FROM search_index s
      LEFT JOIN tasks t ON s.kind = 'task' AND t.id = s.ref AND t.deleted_at IS NULL
      LEFT JOIN notes n ON s.kind = 'note' AND n.id = s.ref AND n.deleted_at IS NULL
      LEFT JOIN (${LIVE_CARDS}) c ON s.kind = 'card' AND c.id = s.ref
      LEFT JOIN threads m ON s.kind = 'email' AND m.id = s.ref
      LEFT JOIN people p ON s.kind = 'person' AND p.id = s.ref AND p.deleted_at IS NULL
      LEFT JOIN (SELECT i.id FROM space_items i JOIN space_parts q ON q.id = i.part_id AND q.deleted_at IS NULL JOIN spaces o ON o.id = q.space_id AND o.deleted_at IS NULL LEFT JOIN tasks k ON k.id = i.task_id AND k.deleted_at IS NULL WHERE i.deleted_at IS NULL AND i.hid = 0 AND k.id IS NULL) sp ON s.kind = 'space' AND sp.id = s.ref
      WHERE ${where.join(' AND ')} AND (t.id IS NOT NULL OR n.id IS NOT NULL OR c.id IS NOT NULL OR p.id IS NOT NULL OR m.id IS NOT NULL OR sp.id IS NOT NULL)
      ORDER BY t.completed_at IS NOT NULL, ${long.length ? 'bm25(search_index, 0, 0, 8, 1)' : 's.rowid DESC'} LIMIT 40`).all(...args) as Row[]
    // A person who already shows up through a card is not listed twice.
    const shown = new Set(rows.map((r) => r.person_id).filter(Boolean))
    return rows.filter((r) => r.kind !== 'person' || !shown.has(r.ref)).map((r) => ({ kind: r.kind, id: r.ref, title: r.title || 'Untitled note', snippet: snippet(r.text, words), done: !!r.completed_at }))
  }

  // Housekeeping
  counts() {
    const n = (sql: string) => (this.db.prepare(sql).get() as { n: number }).n
    return {
      tasks: n('SELECT count(*) n FROM tasks WHERE deleted_at IS NULL'), notes: n('SELECT count(*) n FROM notes WHERE deleted_at IS NULL'),
      people: n('SELECT count(*) n FROM people WHERE deleted_at IS NULL'),
      hasSample: n('SELECT (SELECT count(*) FROM tasks WHERE is_sample = 1) + (SELECT count(*) FROM notes WHERE is_sample = 1) + (SELECT count(*) FROM people WHERE is_sample = 1) n') > 0
    }
  }
  purgeTrash(days = 30) {
    const cut = new Date(this.now().getTime() - days * 86_400_000).toISOString()
    for (const t of ['tasks', 'notes', 'cards', 'people', 'pipelines']) this.db.prepare(`DELETE FROM ${t} WHERE deleted_at < ?`).run(cut)
  }
  removeSample() {
    this.db.transaction(() => { for (const t of ['tasks', 'notes']) this.db.prepare(`DELETE FROM ${t} WHERE is_sample = 1`).run() })()
  }
  exportAll() {
    return { app: 'Asistoo', exportedAt: this.stamp(), areas: this.listAreas(), tasks: [...this.listTasks('open'), ...this.allDone()], notes: this.listNotes() }
  }
  private allDone() {
    return (this.db.prepare(`${TASK_SELECT} WHERE t.deleted_at IS NULL AND t.completed_at IS NOT NULL ORDER BY t.completed_at DESC`).all() as Row[]).map(toTask)
  }
  addSample() {
    if (this.counts().hasSample) return
    const t = this.today()
    this.db.transaction(() => {
      const area = (want: string) => this.listAreas().find((a) => a.id === want)?.id ?? null
      const plan = this.createNote({
        title: 'Video idea: how I plan my week', tags: ['video', 'idea'], areaId: area('content'), pinned: true,
        body: 'Hook: "I had five apps open just to plan one day."\n\n1. Show the messy version\n2. One list, sorted by what is late\n3. The evening review\n\nEnd with a question for the comments.'
      }, true)
      this.createNote({ title: 'Questions for a first student call', tags: ['students'], areaId: area('business'), body: 'Which country and intake?\nLast qualification and result?\nEnglish test taken or booked?\nWho is funding the studies?' }, true)
      this.createNote({ title: 'Learning: SQLite full-text search', tags: ['databases'], areaId: area('learning'), body: 'A trigram index finds parts of words.\nIt works for languages without spaces too.' }, true)
      const add = (x: TaskInput) => this.createTask(x, true)
      add({ title: 'Send document checklist to a new student', dueDate: addDays(t, -2), priority: 3, areaId: area('business'), details: 'Transcript, passport copy, English result, personal statement.' })
      add({ title: 'Reply to partner agency about commission terms', dueDate: t, priority: 2, areaId: area('business') })
      add({ title: 'Record the weekly planning video', dueDate: addDays(t, 1), priority: 3, areaId: area('content'), noteId: plan.id })
      add({ title: 'Read the morning tech news', dueDate: t, repeat: 'daily', areaId: area('learning') })
      add({ title: 'Draft a LinkedIn post about the project', dueDate: addDays(t, 3), areaId: area('content') })
      add({ title: 'Back up this app', dueDate: addDays(t, 5), repeat: 'weekly', areaId: area('personal') })
      add({ title: 'Tidy the downloads folder', areaId: area('personal') })
    })()
  }
}

function snippet(text: string, words: string[]): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim()
  const at = Math.max(0, ...words.map((w) => flat.toLowerCase().indexOf(w.toLowerCase())))
  const start = Math.max(0, at - 30)
  return (start ? '…' : '') + flat.slice(start, start + 110) + (flat.length > start + 110 ? '…' : '')
}

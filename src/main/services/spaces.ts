import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { columnType, KINDS_OF_PART, PARTS, type Group, type PartKind, type PlannedPart, type Space, type SpaceDetail, type SpaceItem, type SpaceItemInput, type SpacePart, type SpacePlan } from '@shared/spaces'
import type { Db } from '../db/open'
import type { Store } from './store'

type Row = Record<string, any>
const id = z.string().min(1).max(64), name = z.string().trim().min(1, 'Give it a name').max(80), day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable()
const kind = z.enum(KINDS_OF_PART as [PartKind, ...PartKind[]]), type = z.enum(['text', 'number', 'date', 'check'])
const url = z.string().trim().max(2000).refine((u) => !u || /^https?:\/\/[^\s]+$/i.test(u), 'Enter a web address that starts with https://')
const item = z.strictObject({ id: id.optional(), partId: id.optional(), groupId: z.string().max(64).optional(), title: z.string().trim().max(300).optional(), body: z.string().max(50_000).optional(), url: url.optional(), day: day.optional(), time: time.optional(), done: z.boolean().optional(), values: z.record(z.string().max(64), z.string().max(2000)).optional() })
const partShape = z.strictObject({ id: id.optional(), spaceId: id.optional(), kind: kind.optional(), name: name.optional(), text: z.string().max(100_000).optional(), goal: z.number().positive('Enter a goal above 0').max(1e9).optional(), have: z.number().min(0).max(1e9).optional(), unit: z.string().trim().max(20).optional() })
interface Setup { groups: (Group & { gone?: boolean })[]; text: string; goal: number; have: number; unit: string }
const EMPTY: Setup = { groups: [], text: '', goal: 10, have: 0, unit: '' }

/** Pages the user described. What has a day also has a task, so reminders, the day plan and the phone know about it. */
export class Spaces {
  constructor(private db: Db, private store: Store, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { this.db.prepare(sql).run(...a) }
  private stamp() { return this.now().toISOString() }
  private touch(sid: string) { this.run('UPDATE spaces SET updated_at = ? WHERE id = ?', this.stamp(), sid) }

  list(): Space[] {
    const open = new Map(this.rows(`SELECT p.space_id AS id, count(*) AS n FROM space_items i JOIN space_parts p ON p.id = i.part_id AND p.deleted_at IS NULL JOIN tasks t ON t.id = i.task_id AND t.deleted_at IS NULL AND t.completed_at IS NULL WHERE i.deleted_at IS NULL GROUP BY p.space_id`).map((r) => [r.id, r.n as number]))
    return this.rows('SELECT * FROM spaces WHERE deleted_at IS NULL ORDER BY created_at, rowid').map((r) => ({ id: r.id, name: r.name, about: r.about, open: open.get(r.id) ?? 0, lastAt: r.opened_at }))
  }
  /** The page that was looked at last. "Here" and "this page" mean that one. */
  last(): Space | null { return [...this.list()].sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0] ?? null }
  opened(raw: unknown) { this.run('UPDATE spaces SET opened_at = ? WHERE id = ?', this.stamp(), id.parse(raw)) }
  /** Also finds the page of one item. */
  get(raw: unknown): SpaceDetail | null {
    const any = id.parse(raw), owner = this.rows('SELECT p.space_id FROM space_items i JOIN space_parts p ON p.id = i.part_id WHERE i.id = ? AND i.deleted_at IS NULL', any)[0]?.space_id as string | undefined, s = this.list().find((x) => x.id === (owner ?? any))
    if (!s) return null
    const items = this.rows(`SELECT i.*, t.id AS task, t.completed_at AS t_done, t.due_date AS t_day, t.due_time AS t_time FROM space_items i JOIN space_parts p ON p.id = i.part_id LEFT JOIN tasks t ON t.id = i.task_id AND t.deleted_at IS NULL WHERE p.space_id = ? AND i.deleted_at IS NULL ORDER BY i.position, i.rowid`, s.id)
    return { ...s, focus: owner ? any : null, parts: this.rows('SELECT * FROM space_parts WHERE space_id = ? AND deleted_at IS NULL ORDER BY position, rowid', s.id).map((r): SpacePart => {
      const c = { ...EMPTY, ...JSON.parse(r.setup) as Partial<Setup> }, groups = c.groups.filter((g) => !g.gone).map(({ gone: _, ...g }) => g), first = groups[0]?.id ?? ''
      return { id: r.id, kind: r.kind, name: r.name, groups, text: c.text, goal: c.goal, have: c.have, unit: c.unit, items: items.filter((x) => x.part_id === r.id && !c.groups.some((g) => g.gone && g.id === x.group_id && r.kind !== 'table')).map((x): SpaceItem => ({
        id: x.id, partId: x.part_id, groupId: ['folders', 'board'].includes(r.kind) ? (groups.some((g) => g.id === x.group_id) ? x.group_id : first) : '', title: x.title, body: x.body, url: x.url, values: JSON.parse(x.vals), taskId: x.task ?? null,
        // What is changed in the task counts here too. When the task was deleted, so was its date.
        day: x.task_id ? x.t_day ?? null : x.day, time: x.task_id ? x.t_time ?? null : x.time, doneAt: x.task ? x.t_done : x.done_at
      })) }
    }) }
  }
  private need(raw: unknown) { const s = this.get(raw); if (!s) throw new Error('That page no longer exists'); return s }
  private row(raw: unknown) { const r = this.rows('SELECT * FROM space_parts WHERE id = ?', id.parse(raw))[0]; if (!r) throw new Error('That part no longer exists'); return { ...r, setup: { ...EMPTY, ...JSON.parse(r.setup) } } as { id: string; space_id: string; kind: PartKind; name: string; setup: Setup } }
  private keep(pid: string, setup: Setup) { this.run('UPDATE space_parts SET setup = ? WHERE id = ?', JSON.stringify(setup), pid) }

  build(plan: SpacePlan, about = ''): string {
    const sid = randomUUID(), at = this.stamp()
    this.db.transaction(() => {
      let n = name.parse(plan.name)
      for (let i = 2; this.list().some((x) => x.name.toLowerCase() === n.toLowerCase()); i++) n = `${plan.name} ${i}`
      this.run('INSERT INTO spaces (id, name, about, opened_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', sid, n, about.slice(0, 2000), at, at, at)
      for (const p of plan.parts) this.addPart(sid, p)
    })()
    return sid
  }
  addPart(sid: string, p: PlannedPart): string {
    this.need(sid); kind.parse(p.kind)
    const pid = randomUUID(), at = (this.rows('SELECT max(position) AS n FROM space_parts WHERE space_id = ?', sid)[0]?.n ?? 0) + 1, grouped = ['folders', 'board', 'table'].includes(p.kind)
    if (this.rows('SELECT count(*) AS n FROM space_parts WHERE space_id = ? AND deleted_at IS NULL', sid)[0]!.n >= 20) throw new Error('A page can have at most 20 parts')
    const setup: Setup = { ...EMPTY, goal: p.goal ?? 10, unit: p.unit ?? '', groups: grouped ? p.names.map((n) => ({ id: randomUUID(), name: name.parse(n), ...(p.kind === 'table' && { type: columnType(n) }) })) : [] }
    this.run('INSERT INTO space_parts (id, space_id, kind, name, setup, position) VALUES (?, ?, ?, ?, ?, ?)', pid, sid, p.kind, name.parse(p.name || PARTS[p.kind].name), JSON.stringify(setup), at)
    if (['tasks', 'habit'].includes(p.kind)) for (const n of p.names) this.saveItem({ partId: pid, title: n })
    this.touch(sid); return pid
  }
  save(raw: unknown) { const s = z.strictObject({ id, name }).parse(raw), x = this.need(s.id); if (this.list().some((y) => y.id !== x.id && y.name.toLowerCase() === s.name.toLowerCase())) throw new Error('There is already a page with that name'); this.run('UPDATE spaces SET name = ? WHERE id = ?', s.name, x.id); this.touch(x.id) }
  savePart(raw: unknown): string {
    const p = partShape.parse(raw)
    if (!p.id) { const k = kind.parse(p.kind); return this.addPart(id.parse(p.spaceId), { kind: k, name: p.name ?? PARTS[k].name, names: k === 'folders' ? ['New folder'] : k === 'board' ? ['To do', 'Doing', 'Done'] : k === 'table' ? ['Name', 'Date', 'Amount'] : [] }) }
    const r = this.row(p.id), setup = { ...r.setup }
    for (const k of ['text', 'goal', 'have', 'unit'] as const) if (p[k] !== undefined) (setup as Row)[k] = p[k]
    this.keep(r.id, setup); if (p.name !== undefined) this.run('UPDATE space_parts SET name = ? WHERE id = ?', p.name, r.id)
    this.touch(r.space_id); return r.id
  }
  movePart(raw: unknown, up: unknown) {
    const r = this.row(raw), l = this.need(r.space_id).parts.map((p) => p.id), i = l.indexOf(r.id), j = i + (z.boolean().parse(up) ? -1 : 1)
    if (i < 0 || j < 0 || j >= l.length) return
    ;[l[i], l[j]] = [l[j]!, l[i]!]
    this.db.transaction(() => l.forEach((x, n) => this.run('UPDATE space_parts SET position = ? WHERE id = ?', n + 1, x)))()
  }
  /** A folder, a step or a column. Without an id it is a new one. */
  saveGroup(raw: unknown): string {
    const g = z.strictObject({ partId: id, id: id.optional(), name: name.optional(), type: type.optional(), gone: z.boolean().optional() }).parse(raw), r = this.row(g.partId), l = r.setup.groups
    if (!['folders', 'board', 'table'].includes(r.kind)) throw new Error('This part has no folders or columns')
    const old = l.find((x) => x.id === g.id), live = l.filter((x) => !x.gone && x.id !== g.id)
    if (g.name !== undefined && live.some((x) => x.name.toLowerCase() === g.name!.toLowerCase())) throw new Error(`There is already one called "${g.name}"`)
    if (g.id && !old) throw new Error('That no longer exists')
    if (g.gone && !live.length) throw new Error('Keep at least one, or remove the whole part')
    if (!old && live.length >= 24) throw new Error('That is the most that fits here')
    const gid = old?.id ?? randomUUID(), next = { ...old, id: gid, name: g.name ?? old?.name ?? name.parse(''), ...(r.kind === 'table' && { type: g.type ?? old?.type ?? columnType(g.name ?? '') }), ...(g.gone !== undefined && { gone: g.gone }) }
    this.db.transaction(() => { this.keep(r.id, { ...r.setup, groups: old ? l.map((x) => (x.id === gid ? next : x)) : [...l, next] }); this.tidy(r.space_id) })()
    this.touch(r.space_id); return gid
  }
  /** Marks a day of something that is done every day. */
  tick(raw: unknown, on: unknown, yes: unknown) {
    const x = this.rows('SELECT * FROM space_items WHERE id = ?', id.parse(raw))[0], d = day.unwrap().parse(on)
    if (!x) throw new Error('That no longer exists')
    const v = JSON.parse(x.vals) as Record<string, string>
    if (z.boolean().parse(yes)) v[d] = '1'; else delete v[d]
    this.run('UPDATE space_items SET vals = ? WHERE id = ?', JSON.stringify(v), x.id)
  }
  saveItem(raw: SpaceItemInput): string {
    const w = item.parse(raw), old = w.id ? this.rows('SELECT * FROM space_items WHERE id = ? AND deleted_at IS NULL', w.id)[0] : undefined
    if (w.id && !old) throw new Error('That no longer exists')
    const part = this.row(w.partId ?? old?.part_id ?? ''), space = this.rows('SELECT name FROM spaces WHERE id = ?', part.space_id)[0]!, groups = part.setup.groups.filter((g) => !g.gone), iid = old?.id ?? randomUUID()
    if (part.kind === 'notes' || part.kind === 'progress') throw new Error('Nothing can be added to this part')
    return this.db.transaction(() => {
      const task = old?.task_id ? this.store.getTask(old.task_id) : null, was = old && { title: old.title as string, body: old.body as string, url: old.url as string, day: old.task_id ? task?.dueDate ?? null : old.day as string | null, time: old.task_id ? task?.dueTime ?? null : old.time as string | null, done: !!(task ? task.completedAt : old.done_at) }
      const title = w.title ?? was?.title ?? '', next = { title: title || (part.kind === 'table' ? '' : name.parse('')), body: w.body ?? was?.body ?? '', url: w.url ?? was?.url ?? '', day: w.day !== undefined ? w.day : was?.day ?? null, time: w.time !== undefined ? w.time : was?.time ?? null, done: w.done ?? was?.done ?? false }
      if (!next.day) next.time = null
      const gid = ['folders', 'board'].includes(part.kind) ? groups.find((g) => g.id === (w.groupId ?? old?.group_id))?.id ?? groups[0]?.id ?? '' : ''
      // The last step of a board means finished.
      if (part.kind === 'board' && w.groupId !== undefined && w.done === undefined && groups.length > 1) next.done = gid === groups.at(-1)!.id ? true : old && old.group_id === groups.at(-1)!.id ? false : next.done
      let tid = task?.id ?? null
      const label = next.title.toLowerCase().includes(space.name.toLowerCase()) ? next.title : `${next.title} (${space.name})`
      if (next.day && part.kind !== 'table' && part.kind !== 'habit') {
        if (!tid) tid = this.store.createTask({ title: label, dueDate: next.day, dueTime: next.time }).id
        else if (next.day !== was!.day || next.time !== was!.time || next.title !== was!.title) this.store.updateTask(tid, { title: label, dueDate: next.day, dueTime: next.time })
        if (next.done !== !!task?.completedAt) this.store.setTaskDone(tid, next.done)
      } else if (tid) { this.store.deleteTask(tid); tid = null }
      const v = JSON.stringify(w.values ? { ...(old ? JSON.parse(old.vals) : {}), ...w.values } : old ? JSON.parse(old.vals) : {}), done = next.done ? old?.done_at ?? this.stamp() : null
      if (old) this.run('UPDATE space_items SET part_id = ?, group_id = ?, title = ?, body = ?, url = ?, day = ?, time = ?, done_at = ?, vals = ?, task_id = ? WHERE id = ?', part.id, gid, next.title, next.body, next.url, next.day, next.time, done, v, tid, iid)
      else this.run('INSERT INTO space_items (id, part_id, group_id, title, body, url, day, time, done_at, vals, task_id, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', iid, part.id, gid, next.title, next.body, next.url, next.day, next.time, done, v, tid, (this.rows('SELECT max(position) AS n FROM space_items WHERE part_id = ?', part.id)[0]?.n ?? 0) + 1, this.stamp())
      this.touch(part.space_id); return iid
    })()
  }
  /** Whatever can no longer be seen has no tasks, and gets them back when it returns. */
  private tidy(sid: string) {
    const gone = !!this.rows('SELECT deleted_at FROM spaces WHERE id = ?', sid)[0]?.deleted_at
    for (const r of this.rows(`SELECT i.id, i.task_id, i.hid, i.group_id, i.deleted_at, p.deleted_at AS part_gone, p.kind, p.setup, t.deleted_at AS t_gone, t.completed_at AS t_done FROM space_items i JOIN space_parts p ON p.id = i.part_id JOIN tasks t ON t.id = i.task_id WHERE p.space_id = ?`, sid)) {
      const live = !gone && !r.deleted_at && !r.part_gone && !(r.kind !== 'table' && (JSON.parse(r.setup) as Setup).groups?.some((g) => g.gone && g.id === r.group_id))
      if (live && r.hid) { this.store.restoreTask(r.task_id); this.run('UPDATE space_items SET hid = 0 WHERE id = ?', r.id) }
      else if (!live && !r.hid && !r.t_gone) { this.store.deleteTask(r.task_id); this.run('UPDATE space_items SET hid = 1 WHERE id = ?', r.id) }
    }
  }
  private away(table: 'spaces' | 'space_parts' | 'space_items', raw: unknown, gone: boolean) {
    const x = id.parse(raw)
    this.db.transaction(() => {
      this.run(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`, gone ? this.stamp() : null, x)
      const sid = table === 'spaces' ? x : this.rows(table === 'space_parts' ? 'SELECT space_id AS s FROM space_parts WHERE id = ?' : 'SELECT p.space_id AS s FROM space_items i JOIN space_parts p ON p.id = i.part_id WHERE i.id = ?', x)[0]?.s
      if (sid) this.tidy(sid)
    })()
  }
  remove(raw: unknown) { this.away('spaces', raw, true) }
  restore(raw: unknown) { this.away('spaces', raw, false) }
  removePart(raw: unknown) { this.away('space_parts', raw, true) }
  restorePart(raw: unknown) { this.away('space_parts', raw, false) }
  removeItem(raw: unknown) { this.away('space_items', raw, true) }
  restoreItem(raw: unknown) { this.away('space_items', raw, false) }
  purge(days = 30) { const old = new Date(this.now().getTime() - days * 86_400_000).toISOString(); for (const t of ['space_items', 'space_parts', 'spaces']) this.run(`DELETE FROM ${t} WHERE deleted_at < ?`, old) }
  exportAll() { return { pages: this.list().map((s) => this.get(s.id)) } }
}

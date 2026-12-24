import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { LogKind, Part, Project, ProjectDetail } from '@shared/more'
import type { Db } from '../db/open'

const id = z.string().min(1).max(64), name = z.string().trim().min(1, 'Give it a name').max(200), long = z.string().max(20_000)
type Row = Record<string, any>
/** Something that is built over weeks: its parts, what was tried, and a report about it. */
export class Projects {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { this.db.prepare(sql).run(...a) }
  private stamp() { return this.now().toISOString() }
  private touch(pid: string) { this.run('UPDATE projects SET updated_at = ? WHERE id = ?', this.stamp(), pid) }
  /** The one that was worked on last comes first. */
  list(): Project[] {
    return this.rows(`SELECT p.*, (SELECT count(*) FROM project_parts x WHERE x.project_id = p.id) AS parts, (SELECT count(*) FROM project_parts x WHERE x.project_id = p.id AND x.have < x.need) AS missing, (SELECT count(*) FROM project_log l WHERE l.project_id = p.id AND l.kind = 'test') AS tests FROM projects p WHERE deleted_at IS NULL ORDER BY done_at IS NOT NULL, updated_at DESC`)
      .map((r) => ({ id: r.id, name: r.name, about: r.about, doneAt: r.done_at, parts: r.parts, missing: r.missing, tests: r.tests, lastAt: r.updated_at }))
  }
  get(raw: unknown): ProjectDetail | null {
    const pid = id.parse(raw), p = this.list().find((x) => x.id === pid)
    return p ? { ...p, list: this.rows('SELECT id, name, need, have, note FROM project_parts WHERE project_id = ? ORDER BY rowid', pid) as Part[], log: this.rows('SELECT id, at, kind, text FROM project_log WHERE project_id = ? ORDER BY at DESC, rowid DESC', pid) as ProjectDetail['log'] } : null
  }
  private need(raw: unknown) { const p = this.get(raw); if (!p) throw new Error('That project no longer exists'); return p }
  save(raw: unknown): string {
    const p = z.strictObject({ id: id.optional(), name: name.optional(), about: long.optional(), done: z.boolean().optional() }).parse(raw), pid = p.id ?? randomUUID(), at = this.stamp()
    if (!p.id) { if (this.list().some((x) => x.name.toLowerCase() === p.name?.toLowerCase())) throw new Error('There is already a project with that name'); this.run('INSERT INTO projects (id, name, about, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', pid, name.parse(p.name ?? ''), p.about ?? '', at, at); return pid }
    this.need(pid)
    if (p.name !== undefined) this.run('UPDATE projects SET name = ? WHERE id = ?', p.name, pid)
    if (p.about !== undefined) this.run('UPDATE projects SET about = ? WHERE id = ?', p.about, pid)
    if (p.done !== undefined) this.run('UPDATE projects SET done_at = ? WHERE id = ?', p.done ? at : null, pid)
    this.touch(pid); return pid
  }
  remove(raw: unknown) { this.run('UPDATE projects SET deleted_at = ? WHERE id = ?', this.stamp(), id.parse(raw)) }
  restore(raw: unknown) { this.run('UPDATE projects SET deleted_at = NULL WHERE id = ?', id.parse(raw)) }
  purge(days = 30) { this.run('DELETE FROM projects WHERE deleted_at < ?', new Date(this.now().getTime() - days * 86_400_000).toISOString()) }
  savePart(raw: unknown): string {
    const p = z.strictObject({ id: id.optional(), projectId: id, name: name.optional(), need: z.number().int().min(1).max(9999).optional(), have: z.number().int().min(0).max(9999).optional(), note: z.string().max(2000).optional() }).parse(raw)
    this.need(p.projectId)
    const pid = p.id ?? randomUUID()
    if (!p.id) this.run('INSERT INTO project_parts (id, project_id, name, need, have, note) VALUES (?, ?, ?, ?, ?, ?)', pid, p.projectId, name.parse(p.name ?? ''), p.need ?? 1, p.have ?? 0, p.note ?? '')
    else for (const k of ['name', 'need', 'have', 'note'] as const) if (p[k] !== undefined) this.run(`UPDATE project_parts SET ${k} = ? WHERE id = ? AND project_id = ?`, p[k], pid, p.projectId)
    this.touch(p.projectId); return pid
  }
  removePart(raw: unknown) { this.run('DELETE FROM project_parts WHERE id = ?', id.parse(raw)) }
  addLog(projectId: unknown, kind: unknown, text: unknown): string {
    const p = this.need(projectId), lid = randomUUID()
    this.run('INSERT INTO project_log (id, project_id, at, kind, text) VALUES (?, ?, ?, ?, ?)', lid, p.id, this.stamp(), z.enum(['test', 'problem', 'progress']).parse(kind) satisfies LogKind, z.string().trim().min(1, 'Write what happened').max(20_000).parse(text))
    this.touch(p.id); return lid
  }
  removeLog(raw: unknown) { this.run('DELETE FROM project_log WHERE id = ?', id.parse(raw)) }
  /** Everything that is known, in plain words. A report only uses this. */
  facts(p: ProjectDetail): string {
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), kind = { test: 'Test', problem: 'Problem', progress: 'Progress' }
    return [`Project: ${p.name}`, p.about && `About: ${p.about.slice(0, 4000)}`, p.list.length ? `Parts:\n${p.list.map((x) => `- ${x.need} × ${x.name}: ${x.have >= x.need ? 'here' : x.have ? `${x.have} here, ${x.need - x.have} missing` : 'missing'}${x.note ? `. ${x.note}` : ''}`).join('\n')}` : '', p.log.length ? `Log:\n${[...p.log].reverse().map((l) => `- ${day(l.at)}, ${kind[l.kind]}: ${l.text}`).join('\n')}` : ''].filter(Boolean).join('\n\n')
  }
  exportAll() { return this.list().map((p) => this.get(p.id)) }
}

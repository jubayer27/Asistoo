import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { addDays, toDay } from '@shared/dates'
import { nextRecall, type Grade, type LearningHome, type Recall, type Resource, type Studying, type Topic, type TopicDetail, type TopicInput } from '@shared/learning'
import type { SearchHit } from '@shared/types'
import type { Db } from '../db/open'

type Row = Record<string, any>
const id = z.string().min(1).max(64)
const topicShape = z.strictObject({
  id: id.optional(), name: z.string().trim().min(1, 'A topic needs a name').max(200).optional(), goal: z.string().max(1000).optional(), status: z.enum(['active', 'paused', 'done']).optional(),
  weeklyMinutes: z.number().int().min(0).max(6000).optional(), notes: z.string().max(2_000_000).optional(), target: z.number().min(0, 'Enter 0 to 100').max(100, 'Enter 0 to 100').nullable().optional()
})
const web = z.string().trim().max(2000).refine((u) => !u || (URL.canParse(u) && /^https?:/.test(u)), 'Enter a full web address, starting with https://')
const resourceShape = z.strictObject({ title: z.string().trim().min(1, 'Give it a title').max(400), url: web })
const cardShape = z.strictObject({ id: id.optional(), topicId: id, front: z.string().trim().min(1, 'Write the question').max(1000), back: z.string().trim().min(1, 'Write the answer').max(5000) })
const minutes = z.number().int().min(1, 'Enter at least 1 minute').max(1440, 'That is more than a day')
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const TOPIC = `SELECT t.*, (SELECT count(*) FROM resources r WHERE r.topic_id = t.id) AS n, (SELECT count(*) FROM resources r WHERE r.topic_id = t.id AND r.done_at IS NOT NULL) AS done,
  (SELECT coalesce(sum(minutes), 0) FROM study_sessions s WHERE s.topic_id = t.id AND s.day > @week) AS week, (SELECT coalesce(sum(minutes), 0) FROM study_sessions s WHERE s.topic_id = t.id) AS total,
  (SELECT count(*) FROM recall_cards c WHERE c.topic_id = t.id) AS cards, (SELECT count(*) FROM recall_cards c WHERE c.topic_id = t.id AND c.due <= @today AND t.status != 'paused') AS due
  FROM topics t WHERE t.deleted_at IS NULL`

export class Learning {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}
  private rows(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }
  private today() { return toDay(this.now()) }
  private stamp() { return this.now().toISOString() }
  private topics(extra = '', args: object = {}) { return this.rows(`${TOPIC} ${extra} ORDER BY t.status = 'done', t.status = 'paused', t.created_at`, { today: this.today(), week: addDays(this.today(), -7), ...args }) }
  private topic(r: Row): Topic {
    return { id: r.id, name: r.name, goal: r.goal, status: r.status, weeklyMinutes: r.weekly_minutes, resources: r.n, finished: r.done, weekMinutes: r.week, totalMinutes: r.total, due: r.due, cards: r.cards }
  }
  private recall(r: Row): Recall { return { id: r.id, topicId: r.topic_id, topic: r.topic, front: r.front, back: r.back, step: r.step, due: r.due } }

  home(): LearningHome {
    const topics = this.topics().map((r) => this.topic(r))
    return { topics, due: topics.reduce((n, t) => n + t.due, 0), studying: this.studying() }
  }
  get(tid: string): TopicDetail | null {
    const r = this.topics('AND t.id = @id', { id: id.parse(tid) })[0]
    if (!r) return null
    return {
      ...this.topic(r), notes: r.notes, target: r.target,
      list: this.rows('SELECT * FROM resources WHERE topic_id = ? ORDER BY done_at IS NOT NULL, created_at', tid).map((x): Resource => ({ id: x.id, title: x.title, url: x.url, done: !!x.done_at })),
      recall: this.rows('SELECT c.*, ? AS topic FROM recall_cards c WHERE topic_id = ? ORDER BY due, created_at', r.name, tid).map((x) => this.recall(x)),
      sessions: this.rows('SELECT id, day, minutes, note FROM study_sessions WHERE topic_id = ? ORDER BY day DESC, created_at DESC LIMIT 100', tid) as TopicDetail['sessions']
    }
  }
  save(raw: TopicInput, sample = false): string {
    const t = topicShape.parse(raw), at = this.stamp()
    if (!t.id) {
      const name = topicShape.shape.name.unwrap().parse(t.name ?? ''), tid = randomUUID()
      this.run('INSERT INTO topics (id, name, goal, notes, status, weekly_minutes, target, is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', tid, name, t.goal ?? '', t.notes ?? '', t.status ?? 'active', t.weeklyMinutes ?? 0, t.target ?? null, +sample, at, at)
      return tid
    }
    const old = this.rows('SELECT * FROM topics WHERE id = ? AND deleted_at IS NULL', t.id)[0]
    if (!old) throw new Error('That topic no longer exists')
    this.run('UPDATE topics SET name = ?, goal = ?, notes = ?, status = ?, weekly_minutes = ?, target = ?, updated_at = ? WHERE id = ?', t.name ?? old.name, t.goal ?? old.goal, t.notes ?? old.notes, t.status ?? old.status, t.weeklyMinutes ?? old.weekly_minutes, t.target === undefined ? old.target : t.target, at, t.id)
    return t.id
  }
  remove(tid: string) { if (this.studying()?.topicId === id.parse(tid)) this.clock(null); this.run('UPDATE topics SET deleted_at = ? WHERE id = ?', this.stamp(), tid) }
  restore(tid: string) { this.run('UPDATE topics SET deleted_at = NULL WHERE id = ?', id.parse(tid)) }
  private need(tid: string) { const t = this.topics('AND t.id = @id', { id: id.parse(tid) })[0]; if (!t) throw new Error('That topic no longer exists'); return t }

  addResource(topicId: string, raw: { title: string; url: string }): string {
    const r = resourceShape.parse(raw), rid = randomUUID()
    this.need(topicId)
    const same = r.url && this.rows('SELECT id FROM resources WHERE topic_id = ? AND url = ?', topicId, r.url)[0]
    if (same) return same.id
    this.run('INSERT INTO resources (id, topic_id, title, url, created_at) VALUES (?, ?, ?, ?, ?)', rid, topicId, r.title, r.url, this.stamp())
    return rid
  }
  setResource(rid: string, done: boolean) { this.run('UPDATE resources SET done_at = ? WHERE id = ?', z.boolean().parse(done) ? this.stamp() : null, id.parse(rid)) }
  removeResource(rid: string) { this.run('DELETE FROM resources WHERE id = ?', id.parse(rid)) }

  saveCard(raw: { id?: string; topicId: string; front: string; back: string }): string {
    const c = cardShape.parse(raw), cid = c.id ?? randomUUID()
    this.need(c.topicId)
    if (c.id) this.run('UPDATE recall_cards SET front = ?, back = ? WHERE id = ?', c.front, c.back, c.id)
    else this.run('INSERT INTO recall_cards (id, topic_id, front, back, due, created_at) VALUES (?, ?, ?, ?, ?, ?)', cid, c.topicId, c.front, c.back, addDays(this.today(), 1), this.stamp())
    return cid
  }
  removeCard(cid: string) { this.run('DELETE FROM recall_cards WHERE id = ?', id.parse(cid)) }
  /** Questions to answer today, the longest waiting first. For one course it is all of them, to practise before an exam. */
  queue(topicId?: string): Recall[] {
    if (topicId) return this.rows('SELECT c.*, t.name AS topic FROM recall_cards c JOIN topics t ON t.id = c.topic_id WHERE t.deleted_at IS NULL AND t.id = ? ORDER BY c.due, c.created_at LIMIT 200', id.parse(topicId)).map((r) => this.recall(r))
    return this.rows(`SELECT c.*, t.name AS topic FROM recall_cards c JOIN topics t ON t.id = c.topic_id WHERE t.deleted_at IS NULL AND t.status != 'paused' AND c.due <= ? ORDER BY c.due, c.created_at LIMIT 200`, this.today()).map((r) => this.recall(r))
  }
  grade(cid: string, grade: Grade) {
    const c = this.rows('SELECT step, due FROM recall_cards WHERE id = ?', id.parse(cid))[0]
    if (!c) throw new Error('That question no longer exists')
    const g = z.enum(['again', 'good', 'easy']).parse(grade)
    if (g !== 'again' && c.due > this.today()) return // Practised early. It still comes back on its day.
    const next = nextRecall(c.step, g, this.today())
    this.run('UPDATE recall_cards SET step = ?, due = ? WHERE id = ?', next.step, next.due, cid)
  }

  // Study time. The clock is stored, so it keeps running when the app is closed.
  private clock(v: { topicId: string; startedAt: string } | null) {
    if (v) this.run(`INSERT INTO settings VALUES ('studying', ?) ON CONFLICT DO UPDATE SET value = excluded.value`, JSON.stringify(v))
    else this.run(`DELETE FROM settings WHERE key = 'studying'`)
  }
  studying(): Studying | null {
    const r = this.rows(`SELECT value FROM settings WHERE key = 'studying'`)[0]
    if (!r) return null
    const s = JSON.parse(r.value) as { topicId: string; startedAt: string }, t = this.rows('SELECT name FROM topics WHERE id = ? AND deleted_at IS NULL', s.topicId)[0]
    return t ? { ...s, topic: t.name } : null
  }
  start(topicId: string) {
    if (this.studying()) throw new Error('Stop the running study clock first')
    this.need(topicId)
    this.clock({ topicId, startedAt: this.stamp() })
  }
  cancel() { this.clock(null) }
  log(topicId: string, raw: { minutes: number; note: string; day?: string }): string {
    const s = z.strictObject({ minutes, note: z.string().max(5000), day: day.optional() }).parse(raw), sid = randomUUID()
    this.need(topicId)
    this.db.transaction(() => {
      this.run('INSERT INTO study_sessions (id, topic_id, day, minutes, note, created_at) VALUES (?, ?, ?, ?, ?, ?)', sid, topicId, s.day ?? this.today(), s.minutes, s.note.trim(), this.stamp())
      if (this.studying()?.topicId === topicId) this.clock(null)
    })()
    return sid
  }
  removeSession(sid: string) { this.run('DELETE FROM study_sessions WHERE id = ?', id.parse(sid)) }
  studiedOn(d: string): number { return this.rows('SELECT coalesce(sum(s.minutes), 0) AS n FROM study_sessions s JOIN topics t ON t.id = s.topic_id AND t.deleted_at IS NULL WHERE s.day = ?', d)[0]!.n }

  search(raw: string): SearchHit[] {
    const words = z.string().max(200).parse(raw).trim().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return this.rows(`SELECT * FROM topics t WHERE deleted_at IS NULL AND ${words.map(() => `(name || ' ' || goal || ' ' || notes || ' ' || coalesce((SELECT group_concat(title, ' ') FROM resources r WHERE r.topic_id = t.id), '')) LIKE ? ESCAPE '\\'`).join(' AND ')} LIMIT 5`, ...words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`))
      .map((r) => ({ kind: 'topic' as const, id: r.id, title: r.name, snippet: r.goal.slice(0, 110), done: r.status === 'done' }))
  }
  purge(days = 30) { this.run('DELETE FROM topics WHERE deleted_at < ?', new Date(this.now().getTime() - days * 86_400_000).toISOString()) }
  exportAll() { return { learning: this.topics().map((r) => this.get(r.id)) } }
  addSample() {
    if (this.rows('SELECT 1 FROM topics WHERE is_sample = 1').length) return
    this.db.transaction(() => {
      const t = this.save({ name: 'Databases', goal: 'Pass the database course and use SQLite well', weeklyMinutes: 120, notes: 'An index makes reading faster and writing slower.\nA transaction either happens completely or not at all.' }, true)
      const a = this.addResource(t, { title: 'SQLite query planner overview', url: 'https://www.sqlite.org/queryplanner.html' })
      this.addResource(t, { title: 'Use The Index, Luke', url: 'https://use-the-index-luke.com/' })
      this.addResource(t, { title: 'Course chapter 4: normal forms', url: '' })
      this.setResource(a, true)
      const c = this.saveCard({ topicId: t, front: 'What does an index cost?', back: 'Extra space, and slower inserts and updates.' })
      this.saveCard({ topicId: t, front: 'What does "atomic" mean for a transaction?', back: 'It happens completely or not at all.' })
      this.run('UPDATE recall_cards SET due = ? WHERE id = ?', this.today(), c)
      this.log(t, { minutes: 45, note: 'Read about indexes', day: addDays(this.today(), -1) })
    })()
  }
  removeSample() { this.run('DELETE FROM topics WHERE is_sample = 1') }
}

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  cleanValue, TEMPLATES, type Card, type CardDetail, type CardInput, type CardRef, type Check, type CsvPlan, type CsvResult, type Field, type LogKind, type Person, type PersonInput,
  type Pipeline, type Stage, type StageKind
} from '@shared/crm'
import { toCsv } from '@shared/csv'
import { addDays, dayLabel, daysBetween, toDay } from '@shared/dates'
import { phoneKey, whatsappNumber } from '@shared/enquiry'
import type { Papers } from '@shared/papers'
import type { TodayData } from '@shared/types'
import { putSearch, type Db } from '../db/open'
import { LIVE_CARDS, type Scored, type Store } from './store'

type Row = Record<string, any>
const id = z.string().min(1).max(64)
const label = (what: string) => z.string().trim().min(1, `${what} needs a name`).max(80)
const short = z.string().trim().max(300)
const personInput = z.strictObject({
  name: z.string().trim().min(1, 'Add a name').max(200),
  organisation: short.optional(), phone: z.string().trim().max(60).optional(), source: z.string().trim().max(80).optional(),
  email: z.union([z.literal(''), z.email('That email address does not look right')]).optional(), about: z.string().max(20_000).optional()
})
const stageInput = z.strictObject({ id: id.optional(), pipelineId: id, name: label('A stage'), kind: z.enum(['open', 'won', 'lost']), limitDays: z.number().int().min(1, 'Use at least 1 day').max(999).nullable() })
const fieldInput = z.strictObject({
  id: id.optional(), pipelineId: id, name: label('A field'), type: z.enum(['text', 'long', 'number', 'date', 'select', 'check', 'url']),
  options: z.array(z.string().trim().min(1).max(120)).max(100), onCard: z.boolean(), remind: z.string().max(64)
})
const logKind = z.enum(['note', 'whatsapp', 'email', 'call', 'meeting'])
const logText = z.string().trim().min(1, 'Write something first').max(50_000)

const toPerson = (r: Row): Omit<Person, 'cards'> => ({ id: r.id, name: r.name, organisation: r.organisation, email: r.email, phone: r.phone, source: r.source, about: r.about, createdAt: r.created_at })
const toStage = (r: Row): Stage => ({ id: r.id, pipelineId: r.pipeline_id, name: r.name, kind: r.kind, limitDays: r.limit_days })
const toField = (r: Row): Field => ({ id: r.id, pipelineId: r.pipeline_id, name: r.name, type: r.type, options: JSON.parse(r.options), onCard: !!r.on_card, remind: r.remind })

export class Crm {
  constructor(private db: Db, private store: Store, private now: () => Date = () => new Date()) {}
  private stamp() { return this.now().toISOString() }
  private all(sql: string, ...args: unknown[]) { return this.db.prepare(sql).all(...args) as Row[] }
  private one(sql: string, ...args: unknown[]) { return this.db.prepare(sql).get(...args) as Row | undefined }
  private run(sql: string, ...args: unknown[]) { return this.db.prepare(sql).run(...args) }
  private tx<T>(fn: () => T): T { return this.db.transaction(fn)() }

  // Pipelines
  listPipelines(): Pipeline[] {
    const stages = this.all('SELECT * FROM stages ORDER BY position').map(toStage), fields = this.all('SELECT * FROM fields ORDER BY position').map(toField)
    return this.all(`SELECT l.*, count(c.id) AS n, coalesce(sum(s.kind = 'open'), 0) AS open FROM pipelines l
      LEFT JOIN (${LIVE_CARDS}) c ON c.pipeline_id = l.id LEFT JOIN stages s ON s.id = c.stage_id
      WHERE l.deleted_at IS NULL GROUP BY l.id ORDER BY l.position`).map((r) => ({
      id: r.id, name: r.name, itemName: r.item_name, checklist: JSON.parse(r.checklist), openCards: r.open, cards: r.n,
      stages: stages.filter((s) => s.pipelineId === r.id), fields: fields.filter((f) => f.pipelineId === r.id)
    }))
  }
  private pipeline(pipelineId: string): Pipeline {
    const p = this.listPipelines().find((x) => x.id === id.parse(pipelineId))
    if (!p) throw new Error('That pipeline no longer exists')
    return p
  }
  createPipeline(template: string, sample = false): string {
    if (!Object.hasOwn(TEMPLATES, template)) throw new Error('Unknown template')
    const t = TEMPLATES[template]!, pid = randomUUID()
    const taken = new Set(this.listPipelines().map((p) => p.name))
    let name = t.name
    for (let i = 2; taken.has(name); i++) name = `${t.name} ${i}`
    this.tx(() => {
      this.run('INSERT INTO pipelines (id, name, item_name, checklist, position, is_sample) SELECT ?, ?, ?, ?, coalesce(max(position), -1) + 1, ? FROM pipelines', pid, name, t.itemName, JSON.stringify(t.checklist), +sample)
      const ids = new Map<string, string>()
      t.stages.forEach(([n, limit, kind = 'open'], i) => {
        const sid = randomUUID()
        ids.set(n, sid)
        this.run('INSERT INTO stages VALUES (?, ?, ?, ?, ?, ?)', sid, pid, n, kind, limit, i)
      })
      t.fields.forEach((f, i) => this.run('INSERT INTO fields VALUES (?, ?, ?, ?, ?, ?, ?, ?)', randomUUID(), pid, f.name, f.type, JSON.stringify(f.options ?? []), +(f.onCard ?? false),
        f.remindUntil === true ? 'always' : f.remindUntil ? ids.get(f.remindUntil)! : 'off', i))
    })
    return pid
  }
  updatePipeline(pipelineId: string, raw: { name?: string; itemName?: string; checklist?: string[] }) {
    const p = this.pipeline(pipelineId)
    const n = { ...p, ...z.strictObject({ name: label('A pipeline').optional(), itemName: label('An item').optional(), checklist: z.array(z.string().trim().min(1).max(200)).max(100).optional() }).parse(raw) }
    this.tx(() => {
      this.run('UPDATE pipelines SET name = ?, item_name = ?, checklist = ? WHERE id = ?', n.name, n.itemName, JSON.stringify(n.checklist), p.id)
      if (n.name !== p.name) for (const c of this.all('SELECT id FROM cards WHERE pipeline_id = ?', p.id)) this.index(c.id)
    })
  }
  deletePipeline(pipelineId: string) { this.run('UPDATE pipelines SET deleted_at = ? WHERE id = ?', this.stamp(), id.parse(pipelineId)) }
  restorePipeline(pipelineId: string) { this.run('UPDATE pipelines SET deleted_at = NULL WHERE id = ?', id.parse(pipelineId)) }
  reorder(what: 'stages' | 'fields' | 'pipelines', ids: string[]) {
    const table = z.enum(['stages', 'fields', 'pipelines']).parse(what)
    this.tx(() => z.array(id).max(500).parse(ids).forEach((x, i) => this.run(`UPDATE ${table} SET position = ? WHERE id = ?`, i, x)))
  }

  saveStage(raw: Omit<Stage, 'id'> & { id?: string }) {
    const s = stageInput.parse(raw), p = this.pipeline(s.pipelineId)
    const limit = s.kind === 'open' ? s.limitDays : null
    if (!s.id) {
      // New open stages go before the finished ones.
      const at = s.kind === 'open' ? p.stages.findIndex((x) => x.kind !== 'open') : -1, sid = randomUUID()
      this.tx(() => {
        this.run('INSERT INTO stages VALUES (?, ?, ?, ?, ?, ?)', sid, p.id, s.name, s.kind, limit, p.stages.length)
        const ids = p.stages.map((x) => x.id)
        ids.splice(at < 0 ? ids.length : at, 0, sid)
        this.reorder('stages', ids)
      })
      return
    }
    if (s.kind !== 'open' && !p.stages.some((x) => x.kind === 'open' && x.id !== s.id)) throw new Error('A pipeline needs at least one stage that is still in progress')
    this.run('UPDATE stages SET name = ?, kind = ?, limit_days = ? WHERE id = ? AND pipeline_id = ?', s.name, s.kind, limit, s.id, p.id)
  }
  deleteStage(stageId: string, moveTo: string | null) {
    const row = this.one('SELECT * FROM stages WHERE id = ?', id.parse(stageId))
    if (!row) return
    const p = this.pipeline(row.pipeline_id)
    if (!p.stages.some((s) => s.kind === 'open' && s.id !== stageId)) throw new Error('A pipeline needs at least one stage that is still in progress')
    const live = this.one(`SELECT count(*) AS n FROM (${LIVE_CARDS}) c WHERE c.stage_id = ?`, stageId)!.n as number
    if (live && !moveTo) throw new Error('Choose where its cards should go first')
    const target = p.stages.find((s) => s.id === moveTo && s.id !== stageId) ?? (live ? undefined : p.stages.find((s) => s.id !== stageId && s.kind === 'open'))
    if (!target) throw new Error('Choose another stage in this pipeline')
    this.tx(() => {
      for (const c of this.all('SELECT id, stage_since FROM cards WHERE stage_id = ?', stageId)) {
        this.run('UPDATE cards SET stage_id = ?, stage_since = ? WHERE id = ?', target.id, this.stamp(), c.id)
        this.writeLog(c.id, 'stage', `${row.name} → ${target.name} (stage removed)`)
      }
      this.run(`UPDATE card_log SET undo = NULL WHERE json_extract(undo, '$.stage') = ?`, stageId)
      this.run(`UPDATE fields SET remind = 'always' WHERE remind = ?`, stageId)
      this.run('DELETE FROM stages WHERE id = ?', stageId)
    })
  }
  saveField(raw: Omit<Field, 'id'> & { id?: string }) {
    const f = fieldInput.parse(raw), p = this.pipeline(f.pipelineId)
    const options = f.type === 'select' ? [...new Set(f.options)] : []
    const remind = f.type === 'date' && (f.remind === 'always' || p.stages.some((s) => s.id === f.remind)) ? f.remind : 'off'
    if (p.fields.some((x) => x.id !== f.id && x.name.toLowerCase() === f.name.toLowerCase())) throw new Error(`There is already a field called "${f.name}"`)
    if (!f.id) { this.run('INSERT INTO fields VALUES (?, ?, ?, ?, ?, ?, ?, ?)', randomUUID(), p.id, f.name, f.type, JSON.stringify(options), +f.onCard, remind, p.fields.length); return }
    const old = p.fields.find((x) => x.id === f.id)
    if (!old) throw new Error('That field no longer exists')
    if (old.type !== f.type || (f.type === 'select' && old.options.some((o) => !options.includes(o)))) {
      // Nothing typed earlier may disappear without the user knowing.
      const misfit = this.all('SELECT value FROM card_values WHERE field_id = ?', f.id).filter((r) => cleanValue({ type: f.type, options }, r.value) === null).length
      if (misfit) throw new Error(`${misfit} saved ${misfit === 1 ? 'value does' : 'values do'} not fit this change. Update ${misfit === 1 ? 'it' : 'them'} first, or add a new field.`)
      for (const r of this.all('SELECT card_id, value FROM card_values WHERE field_id = ?', f.id)) this.putValue(r.card_id, { ...old, type: f.type, options }, r.value)
    }
    this.run('UPDATE fields SET name = ?, type = ?, options = ?, on_card = ?, remind = ? WHERE id = ?', f.name, f.type, JSON.stringify(options), +f.onCard, remind, f.id)
  }
  deleteField(fieldId: string) {
    const cards = this.all('SELECT card_id FROM card_values WHERE field_id = ?', id.parse(fieldId))
    this.tx(() => { this.run('DELETE FROM fields WHERE id = ?', fieldId); for (const c of cards) this.index(c.card_id) })
  }

  // Cards
  private cards(where: string, ...args: unknown[]): Card[] {
    const rows = this.all(`SELECT c.*, p.name, p.organisation, p.email, p.phone, p.source, p.about,
      (SELECT count(*) FROM card_checks k WHERE k.card_id = c.id) AS checks, (SELECT count(*) FROM card_checks k WHERE k.card_id = c.id AND k.done = 1) AS checks_done
      FROM (${LIVE_CARDS}) c JOIN people p ON p.id = c.person_id WHERE ${where} ORDER BY c.stage_since`, ...args)
    if (!rows.length) return []
    const ids = JSON.stringify(rows.map((r) => r.id))
    const values = new Map<string, Record<string, string>>(), next = new Map<string, Card['next']>()
    for (const v of this.all('SELECT * FROM card_values WHERE card_id IN (SELECT value FROM json_each(?))', ids)) {
      const o = values.get(v.card_id) ?? {}
      o[v.field_id] = v.value
      values.set(v.card_id, o)
    }
    for (const t of this.all(`SELECT l.to_id, t.title, t.due_date, t.due_time FROM links l JOIN tasks t ON t.id = l.from_id AND t.deleted_at IS NULL AND t.completed_at IS NULL
      WHERE l.from_kind = 'task' AND l.to_kind = 'card' AND l.to_id IN (SELECT value FROM json_each(?))
      ORDER BY t.due_date IS NULL, t.due_date, t.due_time IS NULL, t.due_time, t.created_at`, ids))
      if (!next.has(t.to_id)) next.set(t.to_id, { title: t.title, dueDate: t.due_date, dueTime: t.due_time })
    return rows.map((r) => ({
      id: r.id, pipelineId: r.pipeline_id, stageId: r.stage_id, stageSince: r.stage_since, checksDone: r.checks_done, checksTotal: r.checks,
      person: { id: r.person_id, name: r.name, organisation: r.organisation, email: r.email, phone: r.phone, source: r.source, about: r.about },
      values: values.get(r.id) ?? {}, next: next.get(r.id) ?? null
    }))
  }
  listCards(pipelineId: string) { return this.cards('c.pipeline_id = ?', id.parse(pipelineId)) }
  private needCard(cardId: string): Card {
    const c = this.cards('c.id = ?', id.parse(cardId))[0]
    if (!c) throw new Error('That card no longer exists')
    return c
  }
  private refs(personId?: string): (CardRef & { personId: string })[] {
    return this.all(`SELECT c.id, c.person_id, c.pipeline_id, l.name AS pipeline_name, s.name AS stage_name, s.kind FROM (${LIVE_CARDS}) c
      JOIN pipelines l ON l.id = c.pipeline_id JOIN stages s ON s.id = c.stage_id ${personId ? 'WHERE c.person_id = ?' : ''} ORDER BY l.position, c.created_at`, ...(personId ? [personId] : []))
      .map((r) => ({ id: r.id, personId: r.person_id, pipelineId: r.pipeline_id, pipelineName: r.pipeline_name, stageName: r.stage_name, kind: r.kind as StageKind }))
  }
  getCard(cardId: string): CardDetail | null {
    const c = this.cards('c.id = ?', id.parse(cardId))[0]
    if (!c) return null
    const log = this.all('SELECT * FROM card_log WHERE card_id = ? ORDER BY at DESC, rowid DESC', c.id)
    return {
      ...c, others: this.refs(c.person.id).filter((r) => r.id !== c.id),
      checks: this.all('SELECT * FROM card_checks WHERE card_id = ? ORDER BY position, rowid', c.id).map((k) => ({ id: k.id, name: k.name, done: !!k.done })),
      log: log.map((l) => ({ id: l.id, kind: l.kind, text: l.text, at: l.at })), canUndoMove: !!log.find((l) => l.kind === 'stage')?.undo
    }
  }
  createCard(raw: CardInput, sample = false): string {
    const c = z.strictObject({
      pipelineId: id, stageId: id.optional(), personId: id.optional(), person: personInput.optional(),
      values: z.record(id, z.string().max(50_000)).optional(), message: z.string().max(50_000).optional(), messageKind: logKind.optional()
    }).parse(raw)
    const p = this.pipeline(c.pipelineId)
    const stage = c.stageId ? p.stages.find((s) => s.id === c.stageId) : p.stages.find((s) => s.kind === 'open')
    if (!stage) throw new Error('That stage no longer exists')
    return this.tx(() => {
      let personId = c.personId
      if (personId) { if (!this.one('SELECT 1 FROM people WHERE id = ? AND deleted_at IS NULL', personId)) throw new Error('That person no longer exists') }
      else if (c.person) personId = this.createPerson(c.person, sample)
      else throw new Error('Choose a person')
      const cid = randomUUID(), at = this.stamp()
      this.run('INSERT INTO cards (id, pipeline_id, stage_id, person_id, stage_since, is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', cid, p.id, stage.id, personId, at, +sample, at, at)
      p.checklist.forEach((name, i) => this.run('INSERT INTO card_checks VALUES (?, ?, ?, 0, ?)', randomUUID(), cid, name, i))
      for (const f of p.fields) if (c.values?.[f.id]) this.putValue(cid, f, c.values[f.id]!)
      this.writeLog(cid, 'stage', `Added to ${stage.name}`)
      if (c.message?.trim()) this.writeLog(cid, c.messageKind ?? 'note', c.message.trim())
      this.index(cid)
      return cid
    })
  }
  moveCard(cardId: string, stageId: string) {
    const c = this.needCard(cardId), stages = this.pipeline(c.pipelineId).stages
    const to = stages.find((s) => s.id === stageId), from = stages.find((s) => s.id === c.stageId)!
    if (!to) throw new Error('That stage belongs to another pipeline')
    if (to.id === from.id) return
    this.tx(() => {
      this.run('UPDATE cards SET stage_id = ?, stage_since = ?, updated_at = ? WHERE id = ?', to.id, this.stamp(), this.stamp(), c.id)
      this.run('UPDATE card_log SET undo = NULL WHERE card_id = ?', c.id)
      this.writeLog(c.id, 'stage', `${from.name} → ${to.name}`, { stage: from.id, since: c.stageSince })
    })
  }
  undoMove(cardId: string) {
    const l = this.one(`SELECT * FROM card_log WHERE card_id = ? AND kind = 'stage' AND undo IS NOT NULL ORDER BY rowid DESC LIMIT 1`, id.parse(cardId))
    if (!l) return
    const { stage, since } = JSON.parse(l.undo)
    this.tx(() => {
      this.run('UPDATE cards SET stage_id = ?, stage_since = ? WHERE id = ?', stage, since, cardId)
      this.run('DELETE FROM card_log WHERE id = ?', l.id)
    })
  }
  private putValue(cardId: string, field: Field, raw: string) {
    const v = cleanValue(field, raw)
    if (v === null) throw new Error(`That does not fit "${field.name}"`)
    if (v) this.run('INSERT INTO card_values VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', cardId, field.id, v)
    else this.run('DELETE FROM card_values WHERE card_id = ? AND field_id = ?', cardId, field.id)
  }
  setValue(cardId: string, fieldId: string, raw: string) {
    const c = this.needCard(cardId), f = this.pipeline(c.pipelineId).fields.find((x) => x.id === fieldId)
    if (!f) throw new Error('That field no longer exists')
    this.tx(() => { this.putValue(c.id, f, z.string().max(50_000).parse(raw)); this.run('UPDATE cards SET updated_at = ? WHERE id = ?', this.stamp(), c.id); this.index(c.id) })
  }
  deleteCard(cardId: string) { this.run('UPDATE cards SET deleted_at = ? WHERE id = ?', this.stamp(), id.parse(cardId)) }
  restoreCard(cardId: string) { this.run('UPDATE cards SET deleted_at = NULL WHERE id = ?', id.parse(cardId)) }

  /** Everybody in a pipeline whose papers are not complete, the ones with the most missing first. */
  papers(pipelineId?: string): Papers[] {
    return this.listPipelines().filter((p) => !pipelineId || p.id === pipelineId).flatMap((p) => this.listCards(p.id).filter((c) => p.stages.find((s) => s.id === c.stageId)?.kind === 'open').map((c) => {
      const l = this.all('SELECT * FROM card_checks WHERE card_id = ? ORDER BY position, rowid', c.id)
      return { cardId: c.id, personId: c.person.id, name: c.person.name, pipelineId: p.id, pipeline: p.name, stage: p.stages.find((s) => s.id === c.stageId)!.name, missing: l.filter((k) => !k.done).map((k) => ({ id: k.id, name: k.name })), have: l.filter((k) => k.done).map((k) => k.name) }
    })).filter((x) => x.missing.length).sort((a, b) => b.missing.length - a.missing.length || a.name.localeCompare(b.name))
  }
  addCheck(cardId: string, name: string) {
    const c = this.needCard(cardId)
    this.run('INSERT INTO card_checks SELECT ?, ?, ?, 0, coalesce(max(position), -1) + 1 FROM card_checks WHERE card_id = ?', randomUUID(), c.id, z.string().trim().min(1, 'Name the item').max(200).parse(name), c.id)
  }
  setCheck(checkId: string, done: boolean) { this.run('UPDATE card_checks SET done = ? WHERE id = ?', +z.boolean().parse(done), id.parse(checkId)) }
  deleteCheck(checkId: string): Check {
    const k = this.one('SELECT * FROM card_checks WHERE id = ?', id.parse(checkId))
    if (!k) throw new Error('That item no longer exists')
    this.run('DELETE FROM card_checks WHERE id = ?', checkId)
    return { id: k.id, name: k.name, done: !!k.done }
  }
  private writeLog(cardId: string, kind: LogKind, text: string, undo?: object) {
    this.run('INSERT INTO card_log VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), cardId, kind, text, this.stamp(), undo ? JSON.stringify(undo) : null)
  }
  addLog(cardId: string, kind: LogKind, text: string) {
    const c = this.needCard(cardId)
    this.tx(() => { this.writeLog(c.id, logKind.parse(kind), logText.parse(text)); this.index(c.id) })
  }
  deleteLog(logId: string) {
    const l = this.one(`SELECT card_id FROM card_log WHERE id = ? AND kind <> 'stage'`, id.parse(logId))
    if (l) this.tx(() => { this.run('DELETE FROM card_log WHERE id = ?', logId); this.index(l.card_id) })
  }

  // People
  listPeople(): Person[] {
    const refs = Map.groupBy(this.refs(), (r) => r.personId)
    return this.all('SELECT * FROM people WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE').map((r) => ({ ...toPerson(r), cards: refs.get(r.id) ?? [] }))
  }
  getPerson(personId: string) {
    const r = this.one('SELECT * FROM people WHERE id = ? AND deleted_at IS NULL', id.parse(personId))
    return r ? toPerson(r) : null
  }
  matchPeople(raw: { email?: string; phone?: string }): Person[] {
    const email = short.parse(raw.email ?? '').toLowerCase(), phone = phoneKey(short.parse(raw.phone ?? ''))
    if (!email && !phone) return []
    return this.all(`SELECT * FROM people WHERE deleted_at IS NULL AND ((? <> '' AND email <> '' AND lower(email) = ?) OR (? <> '' AND phone_key <> '' AND phone_key = ?)) LIMIT 5`, email, email, phone, phone)
      .map((r) => ({ ...toPerson(r), cards: this.refs(r.id) }))
  }
  private createPerson(raw: PersonInput, sample: boolean): string {
    const p = personInput.parse(raw), pid = randomUUID(), at = this.stamp()
    this.run('INSERT INTO people VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)', pid, p.name, p.organisation ?? '', p.email ?? '', p.phone ?? '', phoneKey(p.phone ?? ''), p.source ?? '', p.about ?? '', +sample, at, at)
    this.indexPerson(pid)
    return pid
  }
  savePerson(personId: string, raw: PersonInput) {
    const old = this.getPerson(personId)
    if (!old) throw new Error('That person no longer exists')
    const p = { ...old, ...personInput.parse(raw) }
    this.tx(() => {
      this.run('UPDATE people SET name = ?, organisation = ?, email = ?, phone = ?, phone_key = ?, source = ?, about = ?, updated_at = ? WHERE id = ?', p.name, p.organisation, p.email, p.phone, phoneKey(p.phone), p.source, p.about, this.stamp(), personId)
      this.indexPerson(personId)
      for (const c of this.all('SELECT id FROM cards WHERE person_id = ?', personId)) this.index(c.id)
    })
  }
  deletePerson(personId: string) { this.run('UPDATE people SET deleted_at = ? WHERE id = ?', this.stamp(), id.parse(personId)) }
  restorePerson(personId: string) { this.run('UPDATE people SET deleted_at = NULL WHERE id = ?', id.parse(personId)) }
  /** The address to open in WhatsApp, the mail app or the phone app. Built only from saved details. */
  contactUrl(personId: string, how: 'whatsapp' | 'email' | 'call'): string {
    const p = this.getPerson(personId)
    if (!p) throw new Error('That person no longer exists')
    if (how === 'email') { if (!p.email) throw new Error('No email address saved'); return `mailto:${encodeURIComponent(p.email).replace('%40', '@')}` }
    const n = whatsappNumber(p.phone, this.countryCode())
    if (!n) throw new Error(p.phone ? 'Add the country code to this number, like +44, or set your usual one in Settings' : 'No phone number saved')
    return how === 'call' ? `tel:+${n}` : `https://wa.me/${n}`
  }
  countryCode(): string { return this.one(`SELECT value FROM settings WHERE key = 'country_code'`)?.value ?? '' }
  setCountryCode(raw: string) {
    const digits = z.string().max(10).parse(raw).replace(/\D/g, '')
    if (digits.length > 4) throw new Error('A country code has at most 4 digits')
    this.run(`INSERT INTO settings VALUES ('country_code', ?) ON CONFLICT DO UPDATE SET value = excluded.value`, digits)
  }

  /** After values were put back directly. */
  reindex(cards: string[]) { for (const c of new Set(cards)) this.index(c) }

  // Search entries
  private putIndex(kind: string, ref: string, title: string, body: string) {
    putSearch(this.db, kind, ref, title, body)
  }
  private indexPerson(pid: string) {
    const p = this.one('SELECT * FROM people WHERE id = ?', pid)!
    this.putIndex('person', pid, p.name, [p.organisation, p.email, p.phone, p.about].filter(Boolean).join(' · '))
  }
  private index(cardId: string) {
    const c = this.one('SELECT p.*, l.name AS pipeline_name FROM cards c JOIN people p ON p.id = c.person_id JOIN pipelines l ON l.id = c.pipeline_id WHERE c.id = ?', cardId)
    if (!c) return
    const values = this.all(`SELECT v.value FROM card_values v JOIN fields f ON f.id = v.field_id AND f.type <> 'check' WHERE v.card_id = ? ORDER BY f.position`, cardId).map((r) => r.value)
    const log = this.all(`SELECT text FROM card_log WHERE card_id = ? AND kind <> 'stage' ORDER BY rowid DESC`, cardId).map((r) => r.text)
    this.putIndex('card', cardId, c.name, [c.pipeline_name, c.organisation, ...values, c.email, c.phone, c.about, ...log].filter(Boolean).join(' · '))
  }

  // Today
  attention(): { items: Scored[]; noNext: TodayData['noNext'] } {
    const today = toDay(this.now()), items: Scored[] = [], noNext: TodayData['noNext'] = []
    for (const p of this.listPipelines()) {
      let missing = 0
      for (const c of this.listCards(p.id)) {
        const at = p.stages.findIndex((s) => s.id === c.stageId), stage = p.stages[at]!
        if (stage.kind === 'lost') continue
        const add = (level: Scored['level'], reason: string, detail: string, score: number) => items.push({ card: { id: c.id, name: c.person.name, detail, pipelineName: p.name }, level, reason, score })
        let dated = false
        for (const f of p.fields) {
          const day = f.type === 'date' && f.remind !== 'off' ? c.values[f.id] : undefined
          if (!day || (f.remind !== 'always' && at >= p.stages.findIndex((s) => s.id === f.remind)) || day > addDays(today, 7)) continue
          const n = daysBetween(today, day)
          dated = true
          if (n < 0) add('late', `${-n} ${n === -1 ? 'day' : 'days'} late`, f.name, 215 + Math.min(-n, 9))
          else if (n === 0) add('now', 'Due today', f.name, 125)
          else add('soon', dayLabel(day, today), f.name, 60 - n)
        }
        if (stage.kind !== 'open') continue
        if (!c.next) {
          missing++
          const days = daysBetween(toDay(new Date(c.stageSince)), today)
          // A card with a planned task is being handled, so only unplanned ones count as stuck.
          if (!dated && stage.limitDays && days >= stage.limitDays) add('soon', `${days} ${days === 1 ? 'day' : 'days'} waiting`, `No next step in ${stage.name}`, 40 + Math.min(days, 9))
        }
      }
      if (missing) noNext.push({ pipelineId: p.id, name: p.name, count: missing })
    }
    return { items, noNext }
  }

  // Spreadsheets
  importRows(rows: string[][], raw: CsvPlan): CsvResult {
    const plan = z.strictObject({ pipelineId: id, columns: z.array(z.string().max(64)).max(500), dates: z.enum(['ymd', 'dmy', 'mdy']) }).parse(raw)
    const p = this.pipeline(plan.pipelineId), result: CsvResult = { added: 0, skipped: 0, unnamed: 0, problems: 0 }
    if (!plan.columns.includes('name') && !plan.columns.includes('organisation')) throw new Error('Choose which column holds the name')
    return this.tx(() => {
      for (const row of rows) {
        const get = (target: string) => plan.columns.flatMap((c, i) => (c === target && row[i]?.trim() ? [row[i]!.trim()] : [])).join(' ')
        const left: string[] = [], values: Record<string, string> = {}
        const name = (get('name') || get('organisation')).slice(0, 200)
        if (!name) { result.unnamed++; continue }
        const stageText = get('stage'), stage = p.stages.find((s) => s.name.toLowerCase() === stageText.toLowerCase())
        if (stageText && !stage) left.push(`Stage: ${stageText}`)
        for (const f of p.fields) {
          const text = get(f.id), v = cleanValue(f, text, plan.dates)
          if (v === null) left.push(`${f.name}: ${text}`)
          else if (v) values[f.id] = v
        }
        let email = get('email'), phone = get('phone')
        if (email && !z.email().safeParse(email).success) { left.push(`Email: ${email}`); email = '' }
        if (phone.length > 60) { left.push(`Phone: ${phone}`); phone = '' }
        const known = this.matchPeople({ email, phone })[0]
        if (known) {
          const same = this.cards('c.pipeline_id = ? AND c.person_id = ?', p.id, known.id)
            .some((c) => Object.entries(values).every(([f, v]) => c.values[f] === v))
          if (same) { result.skipped++; continue }
        }
        const notes = get('log')
        if (left.length) result.problems++
        this.createCard({
          pipelineId: p.id, stageId: stage?.id, values, personId: known?.id,
          person: known ? undefined : { name, organisation: get('organisation').slice(0, 300), email, phone, source: get('source').slice(0, 80) },
          message: [notes, left.length ? `Could not be placed during import:\n${left.join('\n')}` : ''].filter(Boolean).join('\n\n')
        })
        result.added++
      }
      return result
    })
  }
  exportRows(pipelineId: string): string {
    const p = this.pipeline(pipelineId)
    return toCsv([
      ['Name', 'Organisation', 'Email', 'Phone', 'Source', 'Stage', 'In stage since', ...p.fields.map((f) => f.name), 'Next step', 'Checklist missing'],
      ...this.listCards(p.id).map((c) => [
        c.person.name, c.person.organisation, c.person.email, c.person.phone, c.person.source, p.stages.find((s) => s.id === c.stageId)!.name, toDay(new Date(c.stageSince)),
        ...p.fields.map((f) => (f.type === 'check' ? (c.values[f.id] ? 'Yes' : 'No') : c.values[f.id] ?? '')), c.next?.title ?? '',
        this.all('SELECT name FROM card_checks WHERE card_id = ? AND done = 0 ORDER BY position', c.id).map((k) => k.name).join('; ')
      ])
    ])
  }

  exportAll() {
    const pipelines = this.listPipelines()
    return { people: this.listPeople().map(({ cards: _, ...p }) => p), pipelines, cards: pipelines.flatMap((p) => this.listCards(p.id)).map(({ person, next: _, ...c }) => ({ ...c, personId: person.id, checks: this.getCard(c.id)!.checks, log: this.getCard(c.id)!.log })) }
  }

  // Sample data
  addSample() {
    if (this.one('SELECT 1 FROM people WHERE is_sample = 1')) return
    this.tx(() => {
      const today = toDay(this.now()), empty = !this.listPipelines().length
      const pid = (t: string) => this.createPipeline(t, true)
      if (!empty) return
      const [s, a, b] = [pid('students'), pid('applications'), pid('partners')].map((x) => this.pipeline(x)) as [Pipeline, Pipeline, Pipeline]
      const vals = (p: Pipeline, v: Record<string, string>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [p.fields.find((f) => f.name === k)!.id, x]))
      const add = (p: Pipeline, stage: string, daysAgo: number, input: Pick<CardInput, 'person' | 'personId' | 'message' | 'messageKind'>, v: Record<string, string>, done = 0) => {
        const cid = this.createCard({ pipelineId: p.id, stageId: p.stages.find((x) => x.name === stage)!.id, values: vals(p, v), ...input }, true)
        const at = new Date(this.now().getTime() - daysAgo * 86_400_000).toISOString()
        this.run('UPDATE cards SET stage_since = ? WHERE id = ?', at, cid)
        this.run('UPDATE card_log SET at = ? WHERE card_id = ?', at, cid)
        for (const k of this.all('SELECT id FROM card_checks WHERE card_id = ? ORDER BY position LIMIT ?', cid, done)) this.setCheck(k.id, true)
        return cid
      }
      const person = (cid: string) => this.needCard(cid).person.id
      const nadia = add(s, 'Documents', 4, { person: { name: 'Nadia Sample', email: 'nadia@example.com', phone: '+44 7700 900101', source: 'WhatsApp' }, message: 'Hi, I want to study data science in the UK from September.', messageKind: 'whatsapp' }, { 'Preferred country': 'UK', Intake: 'September', 'English test': 'IELTS 6.5' }, 3)
      add(s, 'Enquiry', 3, { person: { name: 'Omar Sample', phone: '+44 7700 900102', source: 'Website' }, message: 'Asked about nursing courses and fees.' }, { 'Preferred country': 'Canada' })
      const li = add(s, 'Applied', 6, { person: { name: 'Li Sample', email: 'li@example.com', source: 'Referral' } }, { 'Preferred country': 'Australia', Intake: 'February' }, 6)
      add(s, 'Enquiry', 0, { person: { name: 'Sara Sample', phone: '+44 7700 900103', source: 'WhatsApp' } }, { 'Preferred country': 'UK' })
      add(a, 'Preparing', 2, { personId: person(nadia) }, { University: 'Example University', Course: 'MSc Data Science', 'Application deadline': addDays(today, 4) }, 2)
      add(a, 'Submitted', 6, { personId: person(li) }, { University: 'Sample Institute', Course: 'BSc Nursing', 'Application deadline': addDays(today, -1) }, 5)
      const agency = add(b, 'Meeting', 2, { person: { name: 'Maya Sample', organisation: 'Bright Path Agency', email: 'maya@example.com', source: 'Email' }, message: 'Interested in a referral agreement.', messageKind: 'email' }, { Country: 'Nepal', 'Partner type': 'Agency' })
      add(b, 'New lead', 1, { person: { name: 'Jonas Sample', organisation: 'Study North', source: 'Website' } }, { Country: 'Germany' })
      this.store.createTask({ title: 'Ask for the missing transcript', dueDate: today, cardId: nadia, priority: 2 }, true)
      this.store.createTask({ title: 'Check for an answer from the university', dueDate: addDays(today, 2), cardId: li }, true)
      this.store.createTask({ title: 'Send the meeting summary', dueDate: addDays(today, 1), cardId: agency }, true)
    })
  }
  removeSample() {
    this.tx(() => {
      // A sample person the user put into their own pipeline is theirs now.
      this.run('DELETE FROM cards WHERE is_sample = 1')
      this.run('DELETE FROM people WHERE is_sample = 1 AND id NOT IN (SELECT person_id FROM cards)')
      this.run('UPDATE people SET is_sample = 0 WHERE is_sample = 1')
      this.run('DELETE FROM pipelines WHERE is_sample = 1 AND id NOT IN (SELECT pipeline_id FROM cards)')
      this.run('UPDATE pipelines SET is_sample = 0 WHERE is_sample = 1')
    })
  }
}

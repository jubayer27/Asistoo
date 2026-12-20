import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Ref } from '@shared/assistant'
import { canDo, hasDays, isCard, isMail, type Activity, type AutomationHome, type Do, type Match, type Ready, type Rule, type RuleInput } from '@shared/automations'
import { cleanValue, type Card, type Pipeline } from '@shared/crm'
import { addDays, fromDay, toDay } from '@shared/dates'
import { parseEnquiry } from '@shared/enquiry'
import { fillTemplate, type ThreadRow } from '@shared/mail'
import type { Db } from '../db/open'
import type { Assistant, Undo } from './assistant'
import type { CalendarStore } from './calendar-store'
import type { Content } from './content'
import type { Crm } from './crm'
import type { Mail } from './mail'
import type { MailStore } from './mail-store'
import type { Store } from './store'

type Row = Record<string, any>
export interface RuleParts { store: Store; crm: Crm; mailStore: MailStore; mail: Pick<Mail, 'draft'>; calStore: CalendarStore; content: Content; assistant: Pick<Assistant, 'undo' | 'acts' | 'act'>; aiReady(): Promise<boolean>; notify(title: string, body: string, ref: Ref | null): void }
/** One thing a rule can act on. key never repeats for the same event; at is the moment it became true. */
interface Hit { key: string; at: string; ref: Ref; name: string; about: string; text: string; thread?: ThreadRow; card?: Card }
interface Did { text: string; undo: Undo | null }

const id = z.string().min(1).max(1200), maybe = id.nullable(), words = (what: string) => z.string().trim().min(1, what).max(300)
const shape = z.strictObject({
  id: z.string().min(1).max(64).optional(), name: z.string().trim().min(1, 'Give the rule a name').max(80),
  when: z.strictObject({ kind: z.enum(['arrived', 'unanswered', 'waiting', 'stage', 'stuck', 'quiet', 'date', 'met', 'published']), days: z.number().int().min(0).max(365, 'Use at most 365 days'), pipelineId: maybe, stageId: maybe, fieldId: maybe }),
  only: z.strictObject({ from: z.enum(['anyone', 'known', 'new', 'form']), pipelineId: maybe, labelId: maybe, words: z.string().trim().max(300) }),
  steps: z.array(z.discriminatedUnion('do', [
    z.strictObject({ do: z.literal('draft'), wish: z.string().trim().max(1000), templateId: maybe }),
    z.strictObject({ do: z.literal('task'), text: words('Write what the task should say'), inDays: z.number().int().min(0).max(365) }),
    z.strictObject({ do: z.literal('card'), pipelineId: id }), z.strictObject({ do: z.literal('stage'), stageId: id }), z.strictObject({ do: z.literal('label'), labelId: id }),
    z.strictObject({ do: z.literal('notify'), text: words('Write what the notification should say') })
  ])).min(1, 'Add at least one step').max(5, 'A rule can have at most 5 steps')
})
/** Writing the reply can fail, so it happens before anything is changed. A new card comes before the steps that use it. */
const ORDER: Do['do'][] = ['draft', 'card', 'stage', 'label', 'task', 'notify']
const DAY = 86_400_000, BATCH = 10

/** Carries out the user's own rules. A rule prepares things; it never sends, publishes or deletes anything. */
export class Automations {
  private running = false
  private again = false
  private stopped = false
  /** Rules that wait for the local AI, with the reason. */
  private waiting = new Map<string, string>()
  private tries = new Map<string, number>()
  constructor(private db: Db, private p: RuleParts, private changed: () => void, private now: () => Date = () => new Date()) {}
  stop() { this.stopped = true }
  private all(sql: string, ...a: unknown[]) { return this.db.prepare(sql).all(...a) as Row[] }
  private run(sql: string, ...a: unknown[]) { return this.db.prepare(sql).run(...a) }

  // Rules
  private saved() { return this.all('SELECT * FROM rules ORDER BY created_at, rowid').map((r) => ({ id: r.id as string, name: r.name as string, on: !!r.is_on, since: r.since as string, ...(JSON.parse(r.body) as Pick<RuleInput, 'when' | 'only' | 'steps'>) })) }
  rules(): Rule[] {
    const pipelines = this.p.crm.listPipelines(), runs = new Map(this.all('SELECT rule_id, count(*) AS n, max(at) AS last FROM rule_log GROUP BY rule_id').map((r) => [r.rule_id, r]))
    return this.saved().map(({ since: _, ...r }) => ({ ...r, problem: this.problem(r, pipelines) || (r.on ? this.waiting.get(r.id) ?? '' : ''), runs: runs.get(r.id)?.n ?? 0, lastRun: runs.get(r.id)?.last ?? null }))
  }
  /** What keeps a rule from working, such as a stage that was deleted after the rule was made. */
  private problem(r: Pick<RuleInput, 'when' | 'only' | 'steps'>, pipelines: Pipeline[]): string {
    const { when: w, only: o } = r, stages = new Set(pipelines.flatMap((p) => p.stages.map((s) => s.id))), has = (x: string) => pipelines.some((p) => p.id === x)
    const labels = new Set(this.p.mailStore.labels().map((l) => l.id)), templates = new Set(this.p.mailStore.templates().map((t) => t.id)), p = pipelines.find((x) => x.id === w.pipelineId)
    if (isCard(w.kind) && !p) return 'Choose a pipeline'
    if (w.kind === 'stage' && !w.stageId) return 'Choose a stage'
    if (isCard(w.kind) && w.stageId && !p!.stages.some((s) => s.id === w.stageId)) return 'Choose another stage. The old one was deleted.'
    if (w.kind === 'date' && !p!.fields.some((f) => f.id === w.fieldId && f.type === 'date')) return 'Choose a date field'
    if (isMail(w.kind) && o.pipelineId && !has(o.pipelineId)) return 'Choose another pipeline. The old one was deleted.'
    if (isMail(w.kind) && o.labelId && !labels.has(o.labelId)) return 'Choose another label. The old one was deleted.'
    for (const s of r.steps) {
      if (s.do === 'card' && !has(s.pipelineId)) return 'Choose a pipeline to add people to'
      if (s.do === 'stage' && !stages.has(s.stageId)) return 'Choose a stage to move the card to'
      if (s.do === 'stage' && isCard(w.kind) && !p!.stages.some((x) => x.id === s.stageId)) return 'Choose a stage in the same pipeline'
      if (s.do === 'label' && !labels.has(s.labelId)) return 'Choose a label'
      if (s.do === 'draft' && s.templateId && !templates.has(s.templateId)) return 'Choose another template. The old one was deleted.'
    }
    return ''
  }
  private check(raw: RuleInput) {
    const r = shape.parse(raw)
    if (hasDays(r.when.kind) && r.when.kind !== 'date' && r.when.days < 1) throw new Error('Use at least 1 day')
    for (const s of r.steps) if (!canDo(r.when.kind, s.do)) throw new Error('One of the steps does not fit what starts the rule')
    for (const s of ['draft', 'card', 'stage', 'label'] as const) if (r.steps.filter((x) => x.do === s).length > 1) throw new Error('Use each kind of step once, except for tasks and notifications')
    const wrong = this.problem(r, this.p.crm.listPipelines())
    if (wrong) throw new Error(wrong)
    return r
  }
  /** existing: also act on everything that matches right now. */
  save(raw: RuleInput, existing = false): string {
    const { id: old, name, ...body } = this.check(raw), json = JSON.stringify(body), at = this.now().toISOString(), rid = old ?? randomUUID(), before = this.all('SELECT * FROM rules WHERE id = ?', rid)[0]
    const since = z.boolean().parse(existing) ? '' : before && before.body === json ? before.since : at
    if (before) this.run('UPDATE rules SET name = ?, body = ?, since = ? WHERE id = ?', name, json, since, rid)
    else this.run('INSERT INTO rules VALUES (?, ?, 1, ?, ?, ?)', rid, name, json, since, at)
    this.waiting.delete(rid)
    return rid
  }
  setOn(ruleId: string, on: boolean) { this.run('UPDATE rules SET is_on = ?, since = CASE WHEN ? THEN ? ELSE since END WHERE id = ?', +z.boolean().parse(on), +on, this.now().toISOString(), id.parse(ruleId)); this.waiting.delete(ruleId) }
  remove(ruleId: string) { this.db.transaction(() => { this.run('DELETE FROM rules WHERE id = ?', id.parse(ruleId)); this.run('DELETE FROM rule_seen WHERE rule_id = ?', ruleId) })() }
  preview(raw: RuleInput): Match {
    // Steps may still be unfinished while the user is choosing what starts the rule.
    const r = { id: z.string().max(64).optional().parse(raw.id), when: shape.shape.when.parse(raw.when), only: shape.shape.only.parse(raw.only), steps: [] }
    if (this.problem(r, this.p.crm.listPipelines())) return { count: 0, names: [] }
    const hits = this.due(r.id ?? '', r)
    return { count: hits.length, names: hits.slice(0, 4).map((h) => h.name) }
  }

  // Finding what a rule applies to
  private due(ruleId: string, r: Pick<RuleInput, 'when' | 'only'>, since = ''): Hit[] {
    const now = this.now().toISOString(), seen = new Set(this.all(`SELECT key FROM rule_seen WHERE rule_id IN (?, '*')`, ruleId).map((x) => x.key))
    const list = r.only.words.toLowerCase().split(',').map((w) => w.trim()).filter(Boolean)
    return this.find(r).filter((h) => h.at > since && h.at <= now && !seen.has(h.key) && (!list.length || list.some((w) => h.text.toLowerCase().includes(w)))).sort((a, b) => (a.at < b.at ? -1 : 1))
  }
  private find({ when: w, only: o }: Pick<RuleInput, 'when' | 'only'>): Hit[] {
    const { crm, mailStore, calStore, content } = this.p, now = this.now(), later = (iso: string) => new Date(Date.parse(iso) + w.days * DAY).toISOString()
    if (isMail(w.kind)) {
      const rows = w.kind === 'arrived' ? mailStore.incoming(new Date(now.getTime() - 3 * DAY).toISOString()) : w.kind === 'unanswered' ? mailStore.list({ box: 'reply' }) : mailStore.silent()
      const inside = o.pipelineId ? new Set(crm.listCards(o.pipelineId).map((c) => c.person.id)) : null
      return rows.filter((t) => (o.from === 'anyone' || (o.from === 'known' ? !!t.person : o.from === 'new' ? !t.person : t.isForm)) && (!inside || (!!t.person && inside.has(t.person.id))) && (!o.labelId || t.labelId === o.labelId))
        .map((t) => ({ key: `${t.id}:${t.date}`, at: w.kind === 'arrived' ? t.date : later(t.date), ref: { kind: 'email', id: t.id, title: t.subject }, name: t.name, about: t.subject, text: `${t.name} ${t.email} ${t.subject} ${t.snippet} ${t.summary}`, thread: t }))
    }
    if (isCard(w.kind)) {
      const p = crm.listPipelines().find((x) => x.id === w.pipelineId)
      if (!p) return []
      const open = new Set(p.stages.filter((s) => s.kind === 'open').map((s) => s.id)), today = toDay(now)
      const cards = crm.listCards(p.id).filter((c) => !w.stageId || c.stageId === w.stageId), hit = (c: Card, key: string, at: string, about = p.stages.find((s) => s.id === c.stageId)!.name): Hit =>
        ({ key, at, ref: { kind: 'card', id: c.id, title: c.person.name }, name: c.person.name, about, text: `${c.person.name} ${c.person.organisation} ${Object.values(c.values).join(' ')}`, card: c })
      if (w.kind === 'stage') return cards.map((c) => hit(c, `card:${c.id}:${c.stageSince}`, c.stageSince))
      const live = cards.filter((c) => open.has(c.stageId))
      if (w.kind === 'date') return live.filter((c) => (c.values[w.fieldId!] ?? '') >= today).map((c) => { const day = c.values[w.fieldId!]!; return hit(c, `date:${c.id}:${w.fieldId}:${day}`, fromDay(addDays(day, -w.days)).toISOString(), p.fields.find((f) => f.id === w.fieldId)!.name) })
      // Someone with a step planned for later is not forgotten.
      const loose = live.filter((c) => !c.next?.dueDate || c.next.dueDate <= today)
      if (w.kind === 'stuck') return loose.map((c) => hit(c, `stuck:${c.id}:${c.stageSince}`, later(c.stageSince)))
      const last = new Map<string, string>(), mails = new Map(this.all(`SELECT contact_email AS e, max(last_at) AS at FROM threads WHERE contact_email <> '' AND count > 0 GROUP BY contact_email`).map((r) => [r.e as string, r.at as string]))
      for (const r of this.all('SELECT id, created_at AS at FROM cards')) last.set(r.id, r.at)
      for (const r of this.all(`SELECT card_id AS id, max(at) AS at FROM card_log WHERE kind IN ('whatsapp', 'email', 'call', 'meeting') GROUP BY card_id`)) last.set(r.id, r.at)
      return loose.map((c) => { const a = last.get(c.id)!, b = mails.get(c.person.email.toLowerCase()) ?? '', at = a > b ? a : b; return hit(c, `quiet:${c.id}:${at}`, later(at)) })
    }
    if (w.kind === 'met') return calStore.list(addDays(toDay(now), -2), toDay(now)).filter((e) => !e.allDay && e.myStatus !== 'declined' && (e.people.length > 0 || e.guests.length > 0) && new Date(e.end) <= now)
      .map((e) => ({ key: `met:${e.id}:${e.start}`, at: new Date(e.end).toISOString(), ref: { kind: 'event', id: e.id, title: e.title }, name: e.people.map((x) => x.name).join(', ') || e.guests[0]?.name || e.guests[0]?.email || e.title, about: e.title, text: `${e.title} ${e.people.map((x) => x.name).join(' ')}` }))
    return content.results().map((x) => ({ key: `post:${x.id}`, at: x.publishedAt!, ref: { kind: 'content', id: x.itemId, title: x.title }, name: x.platform, about: x.title, text: `${x.title} ${x.platform}` }))
  }

  // Acting
  /** Looks for work for every rule that is on. Safe to call often: only one pass runs at a time. */
  async work() {
    if (this.stopped) return
    if (this.running) { this.again = true; return }
    this.running = true
    try {
      do {
        this.again = false
        for (const r of this.saved()) {
          if (!r.on || this.problem(r, this.p.crm.listPipelines())) continue
          for (const h of this.due(r.id, r, r.since).slice(0, BATCH)) {
            // The user may have changed or stopped the rule while a reply was being written.
            const now = this.saved().find((x) => x.id === r.id)
            if (this.stopped || !now?.on || JSON.stringify(now) !== JSON.stringify(r)) break
            if (!(await this.handle(r, h))) break
          }
          if (this.stopped) return
        }
      } while (this.again)
    } catch (e) { if (!this.stopped) console.error('Rules paused:', (e as Error).message) } finally { this.running = false }
  }
  /** False when the rule has to wait, so the same item is tried again later. */
  private async handle(r: { id: string; name: string; steps: Do[] }, h: Hit): Promise<boolean> {
    const draft = r.steps.find((s) => s.do === 'draft'), tag = `${r.id} ${h.key}`
    let body: string | null = null
    try {
      if (draft && h.thread && !this.p.mailStore.thread(h.thread.id)?.draft) {
        if (draft.templateId) {
          const t = this.p.mailStore.templates().find((x) => x.id === draft.templateId)!
          body = fillTemplate(t.body, h.name, this.p.mailStore.account(h.thread.accountId).name)
        } else {
          if (!(await this.p.aiReady())) { this.wait(r.id, 'Waiting for the local AI, which is not running or has no model'); return false }
          body = await this.p.mail.draft(h.thread.id, draft.wish)
        }
        if (this.stopped) return false
        // The text may belong to an older state of the conversation by now.
        if (this.p.mailStore.thread(h.thread.id)?.date !== h.thread.date) return true
      }
    } catch (e) {
      if (this.stopped) return false
      const n = (this.tries.get(tag) ?? 0) + 1
      this.tries.set(tag, n)
      if (n < 3) return true
      this.finish(r, h, [{ text: `Could not prepare a reply. ${(e as Error).message}`, undo: null }], 'failed')
      return true
    }
    this.wait(r.id, '')
    const later: (() => void)[] = []
    try {
      this.db.transaction(() => {
        const did: Did[] = []
        for (const s of [...r.steps].sort((a, b) => ORDER.indexOf(a.do) - ORDER.indexOf(b.do))) { const d = this.step(s, h, body, later); if (d) did.push(d) }
        this.finish(r, h, did, 'done')
      })()
    } catch (e) { this.finish(r, h, [{ text: (e as Error).message, undo: null }], 'failed'); return true }
    for (const f of later) f()
    return true
  }
  private wait(ruleId: string, why: string) { if ((this.waiting.get(ruleId) ?? '') === why) return; if (why) this.waiting.set(ruleId, why); else this.waiting.delete(ruleId); this.changed() }
  private finish(r: { id: string; name: string }, h: Hit, did: Did[], state: Activity['state']) {
    const at = this.now().toISOString()
    this.run('INSERT OR IGNORE INTO rule_seen VALUES (?, ?, ?)', r.id, h.key, at)
    // Nothing to report when every step was already true, such as a label that was already there.
    if (did.length) this.run('INSERT INTO rule_log VALUES (?, ?, ?, ?, ?, ?, ?)', randomUUID(), r.id, r.name, JSON.stringify(h.ref), JSON.stringify(did), state, at)
    this.changed()
  }
  /** Keeps a card this rule has moved from starting other rules, so two rules can never send it back and forth. */
  private own(cardId: string) { const c = this.p.crm.getCard(cardId)!; this.run(`INSERT OR IGNORE INTO rule_seen VALUES ('*', ?, ?)`, `card:${c.id}:${c.stageSince}`, this.now().toISOString()); return c }
  private step(s: Do, h: Hit, body: string | null, later: (() => void)[]): Did | null {
    const { crm, mailStore, store } = this.p, t = h.thread, fill = (x: string) => x.replace(/\{name\}/gi, () => h.name).replace(/\{about\}/gi, () => h.about).slice(0, 400)
    const open = () => (h.card ? [h.card.id] : t ? (mailStore.thread(t.id)?.cards ?? []).filter((c) => c.kind === 'open').map((c) => c.id) : [])
    switch (s.do) {
      case 'draft': {
        const d = t && mailStore.thread(t.id)
        if (!d || d.draft || body === null) return null
        mailStore.prepareReply(d.id, body)
        return { text: `Prepared a reply to ${h.name}`, undo: { do: 'ruleDraft', args: [d.id, body.trim()] } }
      }
      case 'task': {
        const task = store.createTask({ title: fill(s.text), dueDate: addDays(toDay(this.now()), s.inDays), cardId: open()[0] ?? null })
        return { text: `Added the task "${task.title}"`, undo: { do: 'deleteTask', args: [task.id] } }
      }
      case 'card': {
        const p = crm.listPipelines().find((x) => x.id === s.pipelineId)!, d = t && mailStore.thread(t.id)
        if (!d || (!d.person && !d.email) || d.cards.some((c) => c.pipelineId === p.id)) return null
        const first = d.messages.find((m) => !m.mine)?.text ?? '', e = d.isForm ? parseEnquiry(first.slice(0, 50_000), p.fields) : null
        const known = d.person?.id ?? crm.matchPeople({ email: d.email, phone: e?.person.phone })[0]?.id
        if (known && crm.listCards(p.id).some((c) => c.person.id === known)) return null
        // A website form can hold anything. What does not fit a field stays readable in the message.
        const values = Object.fromEntries(Object.entries(e?.values ?? {}).filter(([k, v]) => { const f = p.fields.find((x) => x.id === k); return f && cleanValue(f, v) }))
        const person = { name: (d.name || d.email).slice(0, 200), email: z.email().safeParse(d.email).success ? d.email : '', phone: (e?.person.phone ?? '').slice(0, 60), source: d.isForm ? 'Website' : 'Email' }
        const cid = crm.createCard({ pipelineId: p.id, ...(known ? { personId: known } : { person }), values, message: first.slice(0, 20_000), messageKind: 'email' }), c = this.own(cid)
        return { text: `Added ${c.person.name} to ${p.name}`, undo: { do: 'ruleCard', args: [cid, known ? null : c.person.id] } }
      }
      case 'stage': {
        const p = crm.listPipelines().find((x) => x.stages.some((y) => y.id === s.stageId))!, c = crm.listCards(p.id).find((x) => open().includes(x.id))
        if (!c || c.stageId === s.stageId) return null
        crm.moveCard(c.id, s.stageId); this.own(c.id)
        const name = (x: string) => p.stages.find((y) => y.id === x)!.name
        return { text: `Moved ${c.person.name} from ${name(c.stageId)} to ${name(s.stageId)}`, undo: { do: 'ruleMove', args: [c.id, s.stageId] } }
      }
      case 'label': {
        const l = mailStore.labels().find((x) => x.id === s.labelId)!, old = t && mailStore.thread(t.id)
        if (!old || old.labelId === l.id) return null
        mailStore.setLabel(old.id, l.id, 'rule')
        return { text: `Labelled the email from ${h.name} ${l.name}`, undo: { do: 'ruleLabel', args: [old.id, old.labelId] } }
      }
      case 'notify': { const text = fill(s.text); later.push(() => this.p.notify(text, h.about === text ? '' : h.about, h.ref)); return { text: `Showed the notification "${text}"`, undo: null } }
    }
  }

  // Activity
  home(): AutomationHome {
    const mine: Activity[] = this.all('SELECT * FROM rule_log ORDER BY at DESC, rowid DESC LIMIT 200').map((r) => {
      const did = JSON.parse(r.acts) as Did[]
      return { id: `r:${r.id}`, at: r.at, by: r.rule_name, texts: did.map((d) => d.text), ref: r.ref && JSON.parse(r.ref), state: r.state, canUndo: r.state === 'done' && did.some((d) => d.undo) }
    })
    return { rules: this.rules(), activity: [...mine, ...this.p.assistant.acts()].sort((a, b) => (a.at > b.at ? -1 : a.at < b.at ? 1 : 0)).slice(0, 200) }
  }
  /** Returns what could not be undone, if anything. */
  async undo(activityId: string): Promise<string> {
    const [kind, key, index] = z.string().max(200).parse(activityId).split(':')
    if (kind === 'a') { await this.p.assistant.act(key!, Number(index), 'undo'); return '' }
    const r = this.all(`SELECT * FROM rule_log WHERE id = ? AND state = 'done'`, key)[0]
    if (!r) return ''
    const kept: string[] = []
    for (const d of (JSON.parse(r.acts) as Did[]).reverse()) if (d.undo) { const why = await this.p.assistant.undo(d.undo); if (why) kept.push(why) }
    this.run(`UPDATE rule_log SET state = 'undone' WHERE id = ?`, r.id)
    return kept.join(' ')
  }
  ready(): Ready[] {
    const seen = new Set<string>(), from = new Date(this.now().getTime() - 14 * DAY).toISOString()
    return this.all(`SELECT l.* FROM rule_log l WHERE state = 'done' AND at > ? AND json_extract(l.ref, '$.kind') = 'email' AND EXISTS (SELECT 1 FROM drafts d WHERE d.id = json_extract(l.ref, '$.id')) ORDER BY at DESC LIMIT 50`, from)
      .filter((r) => (JSON.parse(r.acts) as Did[]).some((d) => d.undo?.do === 'ruleDraft')).flatMap((r): Ready[] => {
        const ref = JSON.parse(r.ref) as Ref, t = seen.has(ref.id) ? null : this.p.mailStore.thread(ref.id)
        seen.add(ref.id)
        return t ? [{ threadId: t.id, name: t.name, subject: t.subject, by: r.rule_name }] : []
      })
  }
  purge() {
    const before = (n: number) => new Date(this.now().getTime() - n * DAY).toISOString()
    this.run('DELETE FROM rule_log WHERE at < ?', before(90))
    this.run(`DELETE FROM rule_seen WHERE rule_id <> '*' AND rule_id NOT IN (SELECT id FROM rules)`)
  }
  exportAll() { return { rules: this.saved().map(({ since: _, ...r }) => r), activity: this.all('SELECT rule_name AS rule, acts, state, at FROM rule_log ORDER BY at').map((r) => ({ ...r, acts: (JSON.parse(r.acts) as Did[]).map((d) => d.text) })) } }
}

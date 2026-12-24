import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { TEMPLATES, type CardRef } from '@shared/crm'
import { addDays, daysBetween, fromDay, toDay } from '@shared/dates'
import { parseEnquiry } from '@shared/enquiry'
import { splitQuoted, unsigned, type Draft, type MailAccount, type MailBox, type MailCounts, type MailLabel, type MailMessage, type MailTemplate, type ThreadDetail, type ThreadRow } from '@shared/mail'
import { putSearch, type Db } from '../db/open'
import type { Incoming, Role } from './mail-client'
import { LIVE_CARDS, type Scored } from './store'

type Row = Record<string, any>
const id = z.string().min(1).max(1200)
const name = z.string().trim().min(1, 'Add a name').max(80)
const draftInput = z.strictObject({
  accountId: id, threadId: id.nullable(), to: z.string().max(5000), cc: z.string().max(5000), subject: z.string().max(500), body: z.string().max(200_000), remindDays: z.number().int().min(1).max(90).nullable()
})
/** Waiting ends after a month; older silence is no longer a follow-up. */
const WAIT_LIMIT = 30
const FOLLOW_UP = 3
const STATE = `CASE WHEN t.last_at <= t.handled_at OR t.auto = 1 OR t.contact_email = a.email THEN 'none'
  WHEN t.last_mine = 0 AND t.in_inbox = 1 THEN 'reply' WHEN t.last_mine = 1 AND t.last_at > @waitFrom THEN 'waiting' ELSE 'none' END`

/** Somebody else wrote last, and the user has not dealt with it. */
const LOOK = `last_mine = 0 AND in_inbox = 1 AND noted_at < last_at AND handled_at < last_at AND contact_email NOT IN (SELECT email FROM accounts)`

export class MailStore {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}
  private all(sql: string, ...args: unknown[]) { return this.db.prepare(sql).all(...args) as Row[] }
  private one(sql: string, ...args: unknown[]) { return this.db.prepare(sql).get(...args) as Row | undefined }
  private run(sql: string, ...args: unknown[]) { return this.db.prepare(sql).run(...args) }
  private tx<T>(fn: () => T): T { return this.db.transaction(fn)() }
  setting(key: string, fallback = ''): string { return this.one('SELECT value FROM settings WHERE key = ?', key)?.value ?? fallback }
  setSetting(key: string, value: string) { this.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', key, z.string().max(8000).parse(value)) }

  /** Only the last days of a mailbox are kept here. Everything else stays where it is, in the mailbox. */
  days() { return Math.min(90, Math.max(1, Number(this.setting('mail_days', '5')) || 5)) }
  setDays(n: number) { this.setSetting('mail_days', String(z.number().int().min(1, 'Keep at least 1 day').max(90, 'Keep at most 90 days').parse(n))) }
  since() { return addDays(toDay(this.now()), -this.days()) }
  makesTasks() { return this.setting('mail_tasks', 'on') === 'on' }
  /** Removes a few older conversations from this computer. Those that still matter stay: an open task, a draft, a reminder, or an answer that the user waits for. */
  dropSome(n: number): number {
    // One day of room, because the server and this computer can be in different time zones.
    const l = this.all(`SELECT id FROM threads t WHERE last_at < ? AND count > 0 AND remind_on IS NULL AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.thread_id = t.id)
      AND NOT (last_mine = 1 AND auto = 0 AND handled_at < last_at AND last_at > ?)
      AND NOT EXISTS (SELECT 1 FROM links l JOIN tasks k ON k.id = l.from_id AND k.completed_at IS NULL AND k.deleted_at IS NULL WHERE l.from_kind = 'task' AND l.to_kind = 'email' AND l.to_id = t.id) LIMIT ?`,
      fromDay(addDays(this.since(), -1)).toISOString(), new Date(this.now().getTime() - WAIT_LIMIT * 86_400_000).toISOString(), n)
    if (l.length) this.tx(() => { for (const r of l) { this.run('DELETE FROM threads WHERE id = ?', r.id); this.run(`DELETE FROM links WHERE to_kind = 'email' AND to_id = ?`, r.id) } })
    return l.length
  }
  noted(tid: string, at: string) { this.run('UPDATE threads SET noted_at = ? WHERE id = ?', at, tid) }

  // Accounts
  accounts(): (Omit<MailAccount, 'state' | 'error'> & { secret: Buffer | null; syncFrom: string })[] {
    return this.all('SELECT * FROM accounts ORDER BY created_at').map((r) => ({
      id: r.id, email: r.email, name: r.name, signature: r.signature, style: r.style, imapHost: r.imap_host, imapPort: r.imap_port, smtpHost: r.smtp_host, smtpPort: r.smtp_port,
      lastSync: r.last_sync, secret: r.secret, syncFrom: r.sync_from
    }))
  }
  account(accountId: string) {
    const a = this.accounts().find((x) => x.id === accountId)
    if (!a) throw new Error('That email account is no longer connected')
    return a
  }
  addAccount(a: { email: string; name: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }, secret: Buffer): string {
    const email = a.email.toLowerCase()
    const old = this.one('SELECT id FROM accounts WHERE email = ?', email)
    if (old) {
      this.run('UPDATE accounts SET name = ?, imap_host = ?, imap_port = ?, smtp_host = ?, smtp_port = ?, secret = ? WHERE id = ?', a.name, a.imapHost, a.imapPort, a.smtpHost, a.smtpPort, secret, old.id)
      return old.id
    }
    const aid = randomUUID(), at = this.now()
    this.tx(() => {
      this.run('INSERT INTO accounts (id, email, name, signature, imap_host, imap_port, smtp_host, smtp_port, secret, sync_from, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        aid, email, a.name, a.name ? `Best regards,\n${a.name}` : '', a.imapHost, a.imapPort, a.smtpHost, a.smtpPort, secret, addDays(toDay(at), -60), at.toISOString())
      if (!this.one('SELECT 1 FROM labels')) {
        for (const p of this.all('SELECT * FROM pipelines WHERE deleted_at IS NULL ORDER BY position')) this.addPipelineLabel(p.id)
        for (const [n, hint, kind] of [['Meeting', 'Arranging, moving or cancelling a meeting or call', 'meeting'], ['Personal', 'Friends, family and private matters', null], ['Newsletters', 'Marketing, newsletters and automatic notices', 'bulk'], ['Other', 'Anything that fits nowhere else', null]])
          this.run('INSERT INTO labels SELECT ?, ?, ?, ?, NULL, coalesce(max(position), -1) + 1 FROM labels', randomUUID(), n, hint, kind)
      }
    })
    return aid
  }
  addPipelineLabel(pipelineId: string) {
    const p = this.one('SELECT * FROM pipelines WHERE id = ?', pipelineId)
    if (!p || !this.one('SELECT 1 FROM accounts') || this.one('SELECT 1 FROM labels WHERE pipeline_id = ?', pipelineId)) return
    const hint = Object.values(TEMPLATES).find((t) => p.name === t.name)?.mail ?? `About ${p.name}`
    this.run('INSERT INTO labels SELECT ?, ?, ?, NULL, ?, coalesce(min(position), 1) - 1 FROM labels', randomUUID(), p.name, hint, pipelineId)
  }
  updateAccount(accountId: string, raw: { name?: string; signature?: string; style?: string }) {
    const a = { ...this.account(accountId), ...z.strictObject({ name: z.string().trim().max(120).optional(), signature: z.string().max(2000).optional(), style: z.string().max(2000).optional() }).parse(raw) }
    this.run('UPDATE accounts SET name = ?, signature = ?, style = ? WHERE id = ?', a.name, a.signature, a.style, accountId)
  }
  removeAccount(accountId: string) { this.run('DELETE FROM accounts WHERE id = ?', id.parse(accountId)) }

  // Labels and templates
  labels(): (MailLabel & { kind: string | null })[] { return this.all(`SELECT l.* FROM labels l ORDER BY l.position`).map((r) => ({ id: r.id, name: r.name, hint: r.hint, pipelineId: r.pipeline_id, kind: r.kind })) }
  saveLabel(raw: { id?: string; name: string; hint: string; pipelineId: string | null }) {
    const l = z.strictObject({ id: id.optional(), name, hint: z.string().trim().max(500), pipelineId: id.nullable() }).parse(raw)
    if (this.one('SELECT 1 FROM labels WHERE lower(name) = lower(?) AND id IS NOT ?', l.name, l.id ?? null)) throw new Error(`There is already a label called "${l.name}"`)
    if (l.id) this.run('UPDATE labels SET name = ?, hint = ?, pipeline_id = ? WHERE id = ?', l.name, l.hint, l.pipelineId, l.id)
    else this.run('INSERT INTO labels SELECT ?, ?, ?, NULL, ?, coalesce(max(position), -1) + 1 FROM labels', randomUUID(), l.name, l.hint, l.pipelineId)
  }
  deleteLabel(labelId: string) { this.run('DELETE FROM labels WHERE id = ?', id.parse(labelId)) }
  templates(): MailTemplate[] { return this.all('SELECT * FROM templates ORDER BY name COLLATE NOCASE') as MailTemplate[] }
  saveTemplate(raw: { id?: string; name: string; body: string }) {
    const t = z.strictObject({ id: id.optional(), name, body: z.string().max(50_000) }).parse(raw)
    if (t.id) this.run('UPDATE templates SET name = ?, body = ? WHERE id = ?', t.name, t.body, t.id)
    else this.run('INSERT INTO templates VALUES (?, ?, ?)', randomUUID(), t.name, t.body)
  }
  deleteTemplate(templateId: string) { this.run('DELETE FROM templates WHERE id = ?', id.parse(templateId)) }

  // Syncing
  knownUids(accountId: string, role: Role, validity: string): Set<number> {
    const old = this.one('SELECT validity FROM mail_folders WHERE account_id = ? AND role = ?', accountId, role)?.validity
    if (old !== validity) {
      // The server renumbered this folder, so the stored numbers point at the wrong messages. Rows are matched again by message id.
      this.run(`UPDATE emails SET uid = NULL WHERE account_id = ? AND folder = ?`, accountId, role)
      this.run('INSERT INTO mail_folders VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET validity = excluded.validity', accountId, role, validity)
    }
    return new Set(this.all('SELECT uid FROM emails WHERE account_id = ? AND folder = ? AND uid IS NOT NULL', accountId, role).map((r) => r.uid))
  }
  /** Stores one message. Returns the conversation when it holds something new from another person. */
  add(accountId: string, role: Role, m: Incoming, first: boolean): string | null {
    return this.tx(() => {
      const moved = this.one('SELECT id, thread_id FROM emails WHERE account_id = ? AND message_id = ? AND uid IS NULL ORDER BY folder = ? DESC LIMIT 1', accountId, m.messageId, role)
      if (moved) {
        this.run('UPDATE emails SET folder = ?, uid = ?, seen = ?, files = ?, date = ? WHERE id = ?', role, m.uid, +m.seen, JSON.stringify(m.files), m.date.toISOString(), moved.id)
        this.refresh(moved.thread_id, first)
        return null
      }
      const a = this.account(accountId), mine = m.from.email === a.email || role === 'sent'
      const known = this.one(`SELECT thread_id FROM emails WHERE account_id = ? AND message_id IN (SELECT value FROM json_each(?)) LIMIT 1`, accountId, JSON.stringify([m.messageId, ...m.refs]))
      const tid = known?.thread_id ?? `${accountId}:${m.threadKey ?? m.refs[0] ?? m.messageId}`
      const isNew = !this.one('SELECT 1 FROM threads WHERE id = ?', tid)
      if (isNew) this.run('INSERT INTO threads (id, account_id) VALUES (?, ?)', tid, accountId)
      const form = !mine ? parseEnquiry(m.text.slice(0, 20_000), []) : null
      const isForm = !!form?.form && form.person.email !== m.from.email
      this.run(`INSERT INTO emails VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, randomUUID(), accountId, tid, role, m.uid < 0 ? null : m.uid, m.messageId, m.refs.join(' '), +mine, m.from.name, m.from.email, m.replyTo,
        JSON.stringify(m.to), JSON.stringify(m.cc), m.subject, m.date.toISOString(), m.text, +m.seen, +(m.auto && !isForm), JSON.stringify(m.files))
      if (isForm) this.run('UPDATE threads SET is_form = 1, contact_name = ?, contact_email = ? WHERE id = ?', form!.person.name.slice(0, 200), (form!.person.email || m.replyTo).toLowerCase(), tid)
      else {
        const t = this.one('SELECT contact_email, is_form FROM threads WHERE id = ?', tid)!
        if (!mine && !t.is_form) this.run('UPDATE threads SET contact_name = ?, contact_email = ? WHERE id = ?', m.from.name || m.from.email, m.replyTo || m.from.email, tid)
        else if (!t.contact_email) this.run('UPDATE threads SET contact_name = ?, contact_email = ? WHERE id = ?', m.to[0] ?? '', m.to[0] ?? '', tid)
      }
      this.refresh(tid, first)
      // Old mail that was there before Asistoo is not a to-do list.
      if (first && m.date.getTime() < this.now().getTime() - 14 * 86_400_000) this.run('UPDATE threads SET handled_at = max(handled_at, ?) WHERE id = ?', m.date.toISOString(), tid)
      this.sortByRule(tid, m)
      return mine || first || (m.auto && !isForm) ? null : tid
    })
  }
  /** Applies what changed on the server since last time: read marks, and messages that left the folder. */
  reconcile(accountId: string, role: Role, uids: Set<number>, seen: Map<number, boolean>, since: string) {
    this.tx(() => {
      const touched = new Set<string>()
      for (const r of this.all('SELECT id, uid, seen, thread_id, date FROM emails WHERE account_id = ? AND folder = ? AND uid IS NOT NULL', accountId, role)) {
        if (!uids.has(r.uid)) {
          if (r.date < since) continue
          this.run(`UPDATE emails SET folder = 'archive', uid = NULL WHERE id = ?`, r.id)
          touched.add(r.thread_id)
        } else if (seen.has(r.uid) && !!r.seen !== seen.get(r.uid)) {
          this.run('UPDATE emails SET seen = ? WHERE id = ?', +seen.get(r.uid)!, r.id)
          touched.add(r.thread_id)
        }
      }
      for (const t of touched) this.refresh(t)
    })
  }
  synced(accountId: string) { this.run('UPDATE accounts SET last_sync = ? WHERE id = ?', this.now().toISOString(), accountId) }

  /** later: the search entry follows in small steps, see indexSome. */
  private refresh(tid: string, later = false) {
    const rows = this.all('SELECT * FROM emails WHERE thread_id = ? ORDER BY date, rowid', tid), last = rows.at(-1)
    if (!last) return
    const subject = rows[0]!.subject || last.subject
    this.run(`UPDATE threads SET subject = ?, snippet = ?, last_at = ?, last_mine = ?, unread = ?, in_inbox = ?, auto = ?, has_files = ?, count = ?, indexed = 0 WHERE id = ?`,
      subject, splitQuoted(last.text)[0].replace(/\s+/g, ' ').slice(0, 200), last.date, last.mine, +rows.some((r) => !r.seen && !r.mine && r.folder === 'inbox'), +rows.some((r) => r.folder === 'inbox'),
      rows.findLast((r) => !r.mine)?.auto ?? 0, +rows.some((r) => r.files !== '[]'), new Set(rows.map((r) => r.message_id)).size, tid)
    if (!later) this.index(tid, rows)
  }
  /** What can be found by searching. Newsletters are long, many, and hardly ever searched for by their small print, so only their beginning counts. */
  private index(tid: string, rows = this.all('SELECT * FROM emails WHERE thread_id = ? ORDER BY date, rowid', tid)) {
    const t = this.one('SELECT subject, contact_name, contact_email, auto FROM threads WHERE id = ?', tid)
    if (!t) return
    const each = t.auto ? 1200 : 5000, whole = t.auto ? 2500 : 24_000, text = rows.slice(-20).reverse().map((r) => splitQuoted(r.text)[0].slice(0, each)).join(' · ').slice(0, whole)
    putSearch(this.db, 'email', tid, t.subject || 'No subject', [t.contact_name, t.contact_email, text, ...rows.flatMap((r) => (r.files === '[]' ? [] : JSON.parse(r.files).map((f: { name: string }) => f.name)))].join(' · '))
    this.run('UPDATE threads SET indexed = 1 WHERE id = ?', tid)
  }
  /** Adds the newest conversations that cannot be found yet. Returns how many it did. */
  indexSome(n: number): number {
    const l = this.all('SELECT id FROM threads WHERE indexed = 0 AND count > 0 ORDER BY last_at DESC LIMIT ?', n)
    if (l.length) this.tx(() => { for (const r of l) this.index(r.id) })
    return l.length
  }
  private sortByRule(tid: string, m: Incoming) {
    const t = this.one('SELECT * FROM threads WHERE id = ?', tid)!
    if (t.label_id || t.last_mine) return
    const pick = t.auto ? this.one(`SELECT id FROM labels WHERE kind = 'bulk'`)
      : m.invite ? this.one(`SELECT id FROM labels WHERE kind = 'meeting'`)
        // What the user chose for this person before, then the pipeline the person is in.
        : this.one(`SELECT label_id AS id FROM threads WHERE contact_email = ? AND contact_email <> '' AND label_by = 'user' AND label_id IS NOT NULL ORDER BY last_at DESC LIMIT 1`, t.contact_email)
          ?? this.one(`SELECT l.id FROM labels l JOIN (${LIVE_CARDS}) c ON c.pipeline_id = l.pipeline_id JOIN people p ON p.id = c.person_id WHERE p.email <> '' AND lower(p.email) = ? ORDER BY c.updated_at DESC LIMIT 1`, t.contact_email)
    if (pick) this.run(`UPDATE threads SET label_id = ?, label_by = 'rule' WHERE id = ?`, pick.id, tid)
  }
  /** Recent conversations that nobody has sorted yet, or with something new that may need doing. */
  unsorted(limit: number): { id: string; text: string; at: string; look: boolean }[] {
    return this.all(`SELECT id, last_at, (${LOOK}) AS look FROM threads WHERE ((label_id IS NULL AND label_by IS NULL) OR (@tasks AND ${LOOK})) AND auto = 0 AND count > 0 AND EXISTS (SELECT 1 FROM emails e WHERE e.thread_id = threads.id AND e.mine = 0) AND last_at > @from ORDER BY last_at DESC LIMIT @limit`,
      { tasks: +this.makesTasks(), from: fromDay(addDays(this.since(), -1)).toISOString(), limit }).map((r) => ({ id: r.id, text: this.conversation(r.id, 3000), at: r.last_at, look: !!r.look && this.makesTasks() }))
  }
  setAiLabel(tid: string, labelId: string | null, summary: string) {
    this.run(`UPDATE threads SET label_id = ?, label_by = 'ai', summary = ? WHERE id = ? AND label_by IS NULL`, labelId, summary, tid)
  }
  setLabel(tid: string, labelId: string | null, by: 'user' | 'rule' = 'user') { this.run(`UPDATE threads SET label_id = ?, label_by = ? WHERE id = ?`, labelId, by, id.parse(tid)) }
  setSummary(tid: string, summary: string) { this.run('UPDATE threads SET summary = ? WHERE id = ?', summary, tid) }

  // Reading
  private rows(where: string, args: Row, limit = 300): ThreadRow[] {
    const today = toDay(this.now())
    return (this.db.prepare(`SELECT * FROM (SELECT t.*, p.id AS person_id, p.name AS person_name, ${STATE} AS state FROM threads t JOIN accounts a ON a.id = t.account_id
      LEFT JOIN people p ON p.id = (SELECT id FROM people WHERE email <> '' AND lower(email) = t.contact_email AND deleted_at IS NULL LIMIT 1) WHERE t.count > 0) t
      WHERE ${where} ORDER BY last_at DESC LIMIT ${limit}`).all({ waitFrom: new Date(this.now().getTime() - WAIT_LIMIT * 86_400_000).toISOString(), ...args }) as Row[]).map((r) => ({
      id: r.id, accountId: r.account_id, subject: r.subject || 'No subject', name: r.person_name ?? (r.contact_name || r.contact_email), email: r.contact_email, snippet: r.snippet, summary: r.summary,
      date: r.last_at, unread: !!r.unread, count: r.count, hasFiles: !!r.has_files, isForm: !!r.is_form, inInbox: !!r.in_inbox, labelId: r.label_id, state: r.state,
      days: daysBetween(toDay(new Date(r.last_at)), today), remindOn: r.remind_on, person: r.person_id ? { id: r.person_id, name: r.person_name } : null
    }))
  }
  list(raw: { box: MailBox; labelId?: string | null; accountId?: string | null; email?: string }): ThreadRow[] {
    const f = z.strictObject({ box: z.enum(['reply', 'waiting', 'inbox', 'all']), labelId: id.nullish(), accountId: id.nullish(), email: z.string().max(320).optional() }).parse(raw)
    const where = [{ reply: `state = 'reply'`, waiting: `state = 'waiting'`, inbox: 'in_inbox = 1', all: '1' }[f.box]]
    if (f.labelId) where.push('label_id = @labelId')
    if (f.accountId) where.push('account_id = @accountId')
    if (f.email) where.push('contact_email = lower(@email)')
    return this.rows(where.join(' AND '), { labelId: f.labelId ?? null, accountId: f.accountId ?? null, email: f.email ?? null })
  }
  /** Mail from other people since a moment, leaving out what was there before the account was connected. */
  incoming(from: string): ThreadRow[] { return this.rows(`last_mine = 0 AND auto = 0 AND in_inbox = 1 AND last_at > @from AND last_at > (SELECT created_at FROM accounts x WHERE x.id = account_id)`, { from }, 1000) }
  /** My last message has had no answer, whether or not a reminder was set. */
  silent(): ThreadRow[] { return this.rows(`last_mine = 1 AND auto = 0 AND closed_at < last_at AND last_at > @waitFrom AND contact_email <> '' AND contact_email NOT IN (SELECT email FROM accounts)`, {}, 1000) }
  counts(): MailCounts { return { reply: this.rows(`state = 'reply'`, {}, 1000).length, unread: this.one('SELECT count(*) AS n FROM threads WHERE unread = 1')!.n } }
  thread(tid: string): ThreadDetail | null {
    const t = this.rows('id = @id', { id: id.parse(tid) })[0]
    if (!t) return null
    const a = this.account(t.accountId), all = this.all('SELECT * FROM emails WHERE thread_id = ? ORDER BY date, rowid', tid)
    const seen = new Set<string>(), unique = all.filter((r) => !seen.has(r.message_id) && seen.add(r.message_id))
    const messages: MailMessage[] = unique.map((r) => {
      const [text, quoted] = splitQuoted(r.text)
      return { id: r.id, mine: !!r.mine, fromName: r.from_name || r.from_email, fromEmail: r.from_email, to: JSON.parse(r.to_list), cc: JSON.parse(r.cc_list), date: r.date, text, quoted, files: JSON.parse(r.files) }
    })
    const last = unique.findLast((r) => !r.mine) ?? unique.at(-1)!
    const others = [...JSON.parse(last.to_list), ...JSON.parse(last.cc_list)].filter((e: string) => e !== a.email && e !== t.email)
    return {
      ...t, messages, draft: this.draft(tid),
      reply: { to: t.email, cc: [...new Set(t.isForm ? [] : others)].join(', '), subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}` },
      cards: t.person ? this.all(`SELECT c.id, c.pipeline_id, l.name AS pipeline_name, s.name AS stage_name, s.kind FROM (${LIVE_CARDS}) c JOIN pipelines l ON l.id = c.pipeline_id JOIN stages s ON s.id = c.stage_id WHERE c.person_id = ?`, t.person.id)
        .map((r): CardRef => ({ id: r.id, pipelineId: r.pipeline_id, pipelineName: r.pipeline_name, stageName: r.stage_name, kind: r.kind })) : [],
      webUrl: a.imapHost === 'imap.gmail.com' ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(a.email)}#search/${encodeURIComponent(`rfc822msgid:${last.message_id.replace(/[<>]/g, '')}`)}` : null
    }
  }
  /** Plain text of a conversation for the local AI, newest part kept when it is long. */
  conversation(tid: string, max: number): string {
    const t = this.thread(tid)!
    const text = t.messages.map((m) => `From: ${m.mine ? 'Me' : m.fromName}\nDate: ${toDay(new Date(m.date))}\n${m.text}`).join('\n\n---\n\n')
    return `Subject: ${t.subject}\n\n${text.length > max ? `…${text.slice(-max)}` : text}`
  }
  facts(tid: string): string {
    const t = this.thread(tid)!
    return t.cards.filter((c) => c.kind === 'open').map((c) => {
      const values = this.all(`SELECT f.name, v.value FROM card_values v JOIN fields f ON f.id = v.field_id WHERE v.card_id = ? ORDER BY f.position`, c.id).map((r) => `${r.name}: ${r.value}`)
      const missing = this.all('SELECT name FROM card_checks WHERE card_id = ? AND done = 0 ORDER BY position', c.id).map((r) => r.name)
      return [`In ${c.pipelineName}, at stage: ${c.stageName}`, ...values, missing.length ? `Not received yet: ${missing.join(', ')}` : ''].filter(Boolean).join('\n')
    }).join('\n\n')
  }

  // Acting
  inboxUids(tid: string, unreadOnly = false): number[] { return this.all(`SELECT uid FROM emails WHERE thread_id = ? AND folder = 'inbox' AND uid IS NOT NULL ${unreadOnly ? 'AND seen = 0' : ''}`, id.parse(tid)).map((r) => r.uid) }
  messageIds(tid: string): string[] { return this.all(`SELECT DISTINCT message_id AS m FROM emails WHERE thread_id = ? AND mine = 0`, id.parse(tid)).map((r) => r.m) }
  threadAccount(tid: string): string {
    const r = this.one('SELECT account_id FROM threads WHERE id = ?', id.parse(tid))
    if (!r) throw new Error('That conversation is no longer here')
    return r.account_id
  }
  markSeen(tid: string) { this.tx(() => { this.run('UPDATE emails SET seen = 1 WHERE thread_id = ?', tid); this.run('UPDATE threads SET unread = 0 WHERE id = ?', tid) }) }
  markArchived(tid: string) { this.tx(() => { this.run(`UPDATE emails SET folder = 'archive', uid = NULL WHERE thread_id = ? AND folder = 'inbox'`, tid); this.run('UPDATE threads SET in_inbox = 0, unread = 0 WHERE id = ?', tid) }) }
  setHandled(tid: string, done: boolean) { this.run(`UPDATE threads SET closed_at = CASE WHEN ? THEN last_at ELSE '' END, handled_at = CASE WHEN ? THEN last_at ELSE '' END, remind_on = CASE WHEN ? THEN NULL ELSE remind_on END WHERE id = ?`, +z.boolean().parse(done), +done, +done, id.parse(tid)) }
  file(emailId: string, part: string) {
    const r = this.one('SELECT * FROM emails WHERE id = ?', id.parse(emailId)), f = r && (JSON.parse(r.files) as { part: string; name: string }[]).find((x) => x.part === part)
    if (!r || !f) throw new Error('That file is no longer here')
    if (r.uid === null) throw new Error('This message was archived or moved. Open it in your mailbox to get the file.')
    return { accountId: r.account_id as string, role: r.folder as Role, uid: r.uid as number, part, name: f.name }
  }
  private draft(tid: string): Draft | null {
    const r = this.one('SELECT * FROM drafts WHERE id = ?', tid)
    return r ? { accountId: r.account_id, threadId: r.thread_id, to: r.to_text, cc: r.cc_text, subject: r.subject, body: r.body, remindDays: r.remind_days } : null
  }
  newDraft(): Draft | null { return this.draft('new') }
  saveDraft(raw: Draft) {
    const d = draftInput.parse(raw)
    this.run(`INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET account_id = excluded.account_id, to_text = excluded.to_text, cc_text = excluded.cc_text, subject = excluded.subject, body = excluded.body, remind_days = excluded.remind_days, updated_at = excluded.updated_at`,
      d.threadId ?? 'new', d.accountId, d.threadId, d.to, d.cc, d.subject, d.body, d.remindDays, this.now().toISOString())
  }
  /** Saves a reply somebody else wrote for the user, with the user's signature under it. */
  prepareReply(tid: string, body: string) {
    const t = this.thread(tid)
    if (!t) throw new Error('That conversation is no longer here')
    const { signature } = this.account(t.accountId), text = body.trim()
    this.saveDraft({ accountId: t.accountId, threadId: t.id, ...t.reply, body: signature && !text.endsWith(signature) ? `${unsigned(text, signature)}\n\n${signature}` : text, remindDays: 3 })
  }
  deleteDraft(tid: string | null) { this.run('DELETE FROM drafts WHERE id = ?', tid ?? 'new') }
  /** Headers and quoted text that keep a reply inside its conversation. */
  replyTo(tid: string) {
    const r = this.one('SELECT * FROM emails WHERE thread_id = ? ORDER BY mine, date DESC LIMIT 1', tid)!
    const [text] = splitQuoted(r.text)
    return { inReplyTo: r.message_id as string, references: [...new Set([...r.refs.split(' ').filter(Boolean), r.message_id])] as string[],
      quote: `On ${new Date(r.date).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}, ${r.from_name || r.from_email} wrote:\n${text.split('\n').map((l) => `> ${l}`).join('\n')}` }
  }
  sent(accountId: string, m: Incoming, threadId: string | null, remindDays: number | null) {
    this.add(accountId, 'sent', { ...m, uid: -1, refs: threadId ? [...m.refs] : [] }, false)
    const tid = this.one('SELECT thread_id FROM emails WHERE account_id = ? AND message_id = ?', accountId, m.messageId)!.thread_id
    this.run('UPDATE threads SET remind_on = ? WHERE id = ?', remindDays ? addDays(toDay(this.now()), remindDays) : null, tid)
    if (!remindDays) this.run('UPDATE threads SET handled_at = last_at WHERE id = ?', tid)
    this.deleteDraft(threadId)
  }

  // Today
  attention(): { items: Scored[]; others: number } {
    const today = toDay(this.now()), items: Scored[] = []
    const pipelines = new Set(this.labels().filter((l) => l.pipelineId).map((l) => l.id))
    const active = new Set(this.all(`SELECT DISTINCT c.person_id AS p FROM (${LIVE_CARDS}) c JOIN stages s ON s.id = c.stage_id AND s.kind = 'open'`).map((r) => r.p))
    const ago = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
    let others = 0
    for (const t of this.rows(`state <> 'none'`, {}, 1000)) {
      const email = { id: t.id, name: t.name, subject: t.subject }
      if (t.state === 'reply') {
        if (t.person || t.isForm || (t.labelId && pipelines.has(t.labelId))) items.push({ email, level: t.days >= 2 ? 'late' : t.days ? 'now' : 'soon', reason: t.days ? `Unanswered ${ago(t.days)}` : t.isForm ? 'New enquiry' : 'New email', score: 95 + Math.min(t.days * 12, 100) })
        else others++
      } else if (t.remindOn ? t.remindOn <= today : t.person && active.has(t.person.id) && t.days >= FOLLOW_UP)
        items.push({ email, level: 'now', reason: `No reply for ${ago(t.days)}`, score: t.remindOn ? 115 : 50 })
    }
    return { items, others }
  }
}

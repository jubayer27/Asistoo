import { randomUUID } from 'node:crypto'
import { createWriteStream, statSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { fromDay, toDay } from '@shared/dates'
import { splitAddresses, unsigned, type AccountInput, type MailAccount, type Outgoing } from '@shared/mail'
import type { Ai } from './ai'
import { checkSmtp, explain, MailSession, sendMail, type Letter, type Role, type Server } from './mail-client'
import type { MailStore } from './mail-store'
import type { Found } from './mail-tasks'
import { limits, pacer, sleep } from './power'
import type { SecretBox } from './vault'

const host = z.string().trim().min(1, 'Add the server name').max(255).regex(/^[a-z\d.-]+$/i, 'That server name does not look right')
const port = z.number().int().min(1).max(65535)
const accountInput = z.strictObject({ email: z.email('That email address does not look right'), name: z.string().trim().max(120), password: z.string().min(1, 'Add the password').max(500), imapHost: host, imapPort: port, smtpHost: host, smtpPort: port })
const MAX_FILES = 20 * 1024 * 1024

/** Keeps mailboxes in step and carries out what the user asks. It never sends, moves or deletes anything by itself. */
export class Mail {
  private status = new Map<string, { state: MailAccount['state']; error: string }>()
  private busy = new Map<string, Promise<void>>()
  private stopped = false
  private sorting = false
  private filling = false
  /** What still goes on after new email came in. */
  after: Promise<void> = Promise.resolve()
  private dropping = false

  constructor(private store: MailStore, private box: SecretBox, private ai: Ai, private on: { changed(): void; arrived(threadIds: string[]): void; found?(threadId: string, f: Found, text: string): void }, private manner: () => string = () => '', /** Whether nothing more important is going on. */ private calm: () => boolean = () => true, private quick = false) {}
  /** Call before the database closes. Work still running stops at its next step. */
  stop() { this.stopped = true }

  accounts(): MailAccount[] {
    return this.store.accounts().map(({ secret, ...a }) => ({ ...a, ...(this.status.get(a.id) ?? { state: secret ? 'ok' as const : 'signin' as const, error: '' }) }))
  }
  private server(accountId: string): Server {
    const a = this.store.account(accountId)
    let password = ''
    // A backup restored on another computer cannot open the saved password.
    try { if (a.secret) password = this.box.open(a.secret) } catch { /* asked for again below */ }
    if (!password) { this.status.set(accountId, { state: 'signin', error: 'Enter the password again to reconnect.' }); throw new Error('Enter the password for this account again in Settings') }
    return { email: a.email, password, imapHost: a.imapHost, imapPort: a.imapPort, smtpHost: a.smtpHost, smtpPort: a.smtpPort }
  }
  private async use<T>(accountId: string, work: (s: MailSession) => Promise<T>): Promise<T> {
    const server = this.server(accountId)
    let session: MailSession | undefined
    try { session = await MailSession.open(server); return await work(session) } catch (e) {
      const why = explain(e, server)
      if (why.signin) this.status.set(accountId, { state: 'signin', error: why.message })
      throw new Error(why.message)
    } finally { await session?.close() }
  }
  async connect(raw: AccountInput) {
    const p = accountInput.parse(raw), google = /(^|\.)(gmail|google(mail)?)\.com$/i.test(p.imapHost)
    // Google shows app passwords in groups of four.
    const server: Server = { ...p, email: p.email.toLowerCase(), password: google ? p.password.replace(/\s/g, '') : p.password }
    try { await (await MailSession.open(server)).close(); await checkSmtp(server) } catch (e) { throw new Error(explain(e, server).message) }
    const id = this.store.addAccount(server as Server & { name: string }, this.box.seal(server.password))
    this.status.set(id, { state: 'ok', error: '' })
    void this.sync(id)
  }

  syncAll(force = false) {
    for (const a of this.accounts()) if (force || a.state !== 'signin') void this.sync(a.id)
  }
  sync(accountId: string): Promise<void> {
    const running = this.busy.get(accountId)
    if (running) return running
    const job = this.doSync(accountId).finally(() => { this.busy.delete(accountId); if (!this.stopped) this.on.changed() })
    this.busy.set(accountId, job)
    return job
  }
  private async doSync(accountId: string) {
    const a = this.store.account(accountId), arrived = new Set<string>(), first = !a.lastSync, since = this.store.since()
    let told = Date.now()
    this.status.set(accountId, { state: 'syncing', error: '' })
    this.on.changed()
    try {
      await this.use(accountId, async (s) => {
        for (const role of ['inbox', 'sent'] as Role[]) {
          const path = s.folder(role)
          if (!path) continue
          const pace = pacer()
          const r = await s.read(path, fromDay(since), (v) => this.store.knownUids(accountId, role, v), async (m) => {
            if (this.stopped) throw new Error('Stopped')
            pace.begin()
            const t = this.store.add(accountId, role, m, first)
            if (t) arrived.add(t)
            // The first look at a mailbox takes a while. Screens follow along, but not with every message.
            if (Date.now() - told > 2500) { told = Date.now(); this.on.changed() }
            await pace.end()
          })
          if (this.stopped) return
          this.store.reconcile(accountId, role, r.uids, r.seen, since)
        }
      })
      if (this.stopped) return
      this.store.synced(accountId)
      this.status.set(accountId, { state: 'ok', error: '' })
      if (arrived.size) this.on.arrived([...arrived])
      this.after = this.dropOld().then(() => this.fillSearch()).then(() => this.sort())
    } catch (e) {
      if (!this.stopped && this.status.get(accountId)?.state !== 'signin') this.status.set(accountId, { state: 'error', error: (e as Error).message })
    }
  }
  /** Clears older email from this computer, a few conversations at a time. The mailbox is not touched. */
  async dropOld() {
    if (this.dropping) return
    this.dropping = true
    const pace = pacer()
    let any = false
    try { while (!this.stopped) { pace.begin(); if (!this.store.dropSome(5)) break; any = true; await pace.end() } } catch (e) { if (!this.stopped) console.error('Clearing old email paused:', (e as Error).message) } finally { this.dropping = false }
    if (any && !this.stopped) this.on.changed()
  }
  /** Makes new conversations findable, a few at a time. */
  async fillSearch() {
    if (this.filling) return
    this.filling = true
    const pace = pacer()
    try { while (!this.stopped) { pace.begin(); if (!this.store.indexSome(3)) return; await pace.end() } } catch (e) { if (!this.stopped) console.error('Search entries paused:', (e as Error).message) } finally { this.filling = false }
  }
  /** Sorts new mail with the local AI, one at a time, when there is one. It waits while the user needs the AI. */
  async sort() {
    if (this.sorting || this.stopped) return
    this.sorting = true
    try {
      if (!(await this.ai.status()).model) return
      for (const t of this.store.unsorted(limits().sort)) {
        if (this.stopped || !this.calm()) return
        const r = await this.ai.sort(t.text, this.store.labels(), t.look ? toDay(new Date()) : undefined)
        if (this.stopped) return
        this.store.setAiLabel(t.id, r?.labelId ?? null, r?.summary ?? '')
        if (t.look) { this.store.noted(t.id, t.at); if (r?.found) this.on.found?.(t.id, r.found, t.text) }
        this.on.changed()
        await sleep(this.quick ? 0 : limits().sortPause)
      }
    } catch (e) { if (!this.stopped) console.error('Sorting paused:', (e as Error).message) } finally { this.sorting = false }
  }

  async open(threadId: string) {
    const uids = this.store.inboxUids(threadId, true)
    this.store.markSeen(threadId)
    if (uids.length) await this.use(this.store.threadAccount(threadId), (s) => s.markSeen(uids))
  }
  async archive(threadId: string) {
    const uids = this.store.inboxUids(threadId)
    await this.use(this.store.threadAccount(threadId), (s) => s.archive(uids))
    this.store.markArchived(threadId)
  }
  async unarchive(threadId: string) {
    const account = this.store.threadAccount(threadId)
    await this.use(account, (s) => s.unarchive(this.store.messageIds(threadId)))
    await this.busy.get(account)
    await this.sync(account)
  }
  async download(emailId: string, part: string, target: (name: string) => Promise<string | null>): Promise<string | null> {
    const f = this.store.file(emailId, part), path = await target(f.name)
    if (path) await this.use(f.accountId, (s) => s.download(f.role, f.uid, f.part, (stream) => pipeline(stream, createWriteStream(path, { mode: 0o600 }))))
    return path
  }
  async send(raw: Omit<Outgoing, 'files'>, files: { name: string; path: string }[]) {
    const emails = (what: string) => z.array(z.email(`Check the ${what} address`)).max(50, 'That is too many people for one email')
    const to = emails('To').min(1, 'Add who this goes to').parse(splitAddresses(raw.to)), cc = emails('Cc').parse(splitAddresses(raw.cc))
    const body = z.string().trim().min(1, 'Write a message first').max(200_000).parse(raw.body), subject = z.string().trim().max(500).parse(raw.subject)
    const remind = z.number().int().min(1).max(90).nullable().parse(raw.remindDays)
    if (files.reduce((n, f) => n + statSync(f.path).size, 0) > MAX_FILES) throw new Error('The files are larger than 20 MB together. Share a link instead.')
    const a = this.store.account(raw.accountId), server = this.server(a.id)
    if (raw.threadId && this.store.threadAccount(raw.threadId) !== a.id) throw new Error('Reply from the account that received the message')
    const reply = raw.threadId ? this.store.replyTo(raw.threadId) : null
    const letter: Letter = {
      from: { name: a.name, email: a.email }, to, cc, subject, text: reply ? `${body}\n\n${reply.quote}` : body, files,
      messageId: `<${randomUUID()}@${a.email.split('@')[1]}>`, inReplyTo: reply?.inReplyTo, references: reply?.references
    }
    await this.deliver(a, server, letter, raw.threadId, remind)
  }
  /** The account that sends an invitation: the one used before, or the first one connected. */
  sender(before: string | null): string {
    const all = this.store.accounts(), a = all.find((x) => x.id === before) ?? all[0]
    if (!a) throw new Error('Connect your email first, or use a Google calendar, to send invitations')
    return a.id
  }
  async sendInvite(accountId: string, p: { to: string[]; subject: string; text: string; method: 'REQUEST' | 'CANCEL'; ics: (from: { name: string; email: string }) => string }) {
    const a = this.store.account(accountId), from = { name: a.name, email: a.email }
    await this.deliver(a, this.server(accountId), { from, to: p.to, cc: [], subject: p.subject, text: p.text, files: [], messageId: `<${randomUUID()}@${a.email.split('@')[1]}>`, invite: { method: p.method, ics: p.ics(from) } }, null, null)
  }
  private async deliver(a: { id: string; smtpHost: string }, server: Server, letter: Letter, threadId: string | null, remind: number | null) {
    let sent: Buffer
    try { sent = await sendMail(server, letter) } catch (e) { throw new Error(`Not sent. ${explain(e, server).message} ${letter.invite ? 'Nothing was saved.' : 'Your draft is kept.'}`) }
    // From here the message is out. Nothing below may make it look unsent.
    this.store.sent(a.id, { uid: -1, messageId: letter.messageId, refs: letter.references ?? [], threadKey: null, from: letter.from, replyTo: '', to: letter.to.map((x) => x.toLowerCase()), cc: letter.cc.map((x) => x.toLowerCase()), subject: letter.subject, date: new Date(Math.floor(Date.now() / 1000) * 1000), text: letter.text, seen: true, auto: false, invite: false, files: [] }, threadId, remind)
    // Gmail files sent mail by itself; other servers need a copy.
    if (!/gmail\.com$/i.test(a.smtpHost)) void this.use(a.id, (s) => s.saveSent(sent)).catch((e) => console.error('No copy in Sent:', e.message))
  }
  async summarise(threadId: string) { this.store.setSummary(threadId, await this.ai.summarise(this.store.conversation(threadId, 14_000)) || 'No clear summary was found.') }
  async draft(threadId: string, wish: string): Promise<string> {
    const t = this.store.thread(threadId)
    if (!t) throw new Error('That conversation is no longer here')
    const a = this.store.account(t.accountId)
    return unsigned(await this.ai.draft({ conversation: this.store.conversation(threadId, 9000), facts: this.store.facts(threadId), wish: z.string().max(2000).parse(wish), style: a.style || this.manner(), me: a.name, to: t.name }), a.signature)
  }
}

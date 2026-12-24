import { ImapFlow, type ListResponse, type MessageStructureObject } from 'imapflow'
import { simpleParser, type AddressObject } from 'mailparser'
import nodemailer from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import type { MailFile } from '@shared/mail'

export interface Server { email: string; password: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }
export interface Address { name: string; email: string }
export interface Incoming {
  uid: number; messageId: string; refs: string[]; threadKey: string | null; from: Address; replyTo: string; to: string[]; cc: string[]
  subject: string; date: Date; text: string; seen: boolean; auto: boolean; invite: boolean; files: MailFile[]
}
export type Role = 'inbox' | 'sent'

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1'
const MAX_SOURCE = 512 * 1024, MAX_TEXT = 100_000

/** Turns a connection failure into something the user can act on. */
export function explain(e: unknown, server: Pick<Server, 'imapHost'>): { message: string; signin: boolean } {
  const x = e as { authenticationFailed?: boolean; code?: string; responseText?: string; message?: string }
  if (x.authenticationFailed || x.code === 'EAUTH') {
    return { signin: true, message: /gmail|google/i.test(server.imapHost)
      ? 'Google did not accept this sign-in. Use a 16-letter app password, not your normal password. On Workspace, an administrator may have turned app passwords off.'
      : 'The mail server did not accept this email and password.' }
  }
  if (['ENOTFOUND', 'EAI_AGAIN', 'EDNS', 'ENETUNREACH', 'EHOSTUNREACH'].includes(x.code ?? '')) return { signin: false, message: 'Could not reach the mail server. Check your internet connection and the server name.' }
  if (['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ESOCKET', 'ETIMEOUT', 'CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'NoConnection'].includes(x.code ?? '')) return { signin: false, message: 'The mail server did not answer. It will be tried again.' }
  return { signin: false, message: x.responseText || x.message || 'The mail server reported a problem' }
}

const list = (a?: AddressObject | AddressObject[]): Address[] => (a ? [a].flat() : []).flatMap((o) => o.value).flatMap((v) => v.group ?? [v]).filter((v) => v.address).map((v) => ({ name: v.name ?? '', email: v.address!.toLowerCase() }))

function filesOf(node: MessageStructureObject | undefined): MailFile[] {
  if (!node) return []
  if (node.childNodes?.length) return node.childNodes.flatMap(filesOf)
  const name = node.dispositionParameters?.filename ?? node.parameters?.name
  const attached = node.disposition === 'attachment' || (!!name && !/^(text\/(plain|html)|image\/)/.test(node.type ?? ''))
  return attached ? [{ part: node.part ?? '1', name: name ?? 'attachment', type: node.type ?? 'application/octet-stream', size: node.size ?? 0 }] : []
}
const hasType = (node: MessageStructureObject | undefined, type: string): boolean => !!node && (node.type === type || !!node.childNodes?.some((n) => hasType(n, type)))

export class MailSession {
  private boxes: ListResponse[] = []
  private constructor(private client: ImapFlow) {}

  static async open(s: Server): Promise<MailSession> {
    const client = new ImapFlow({
      host: s.imapHost, port: s.imapPort, secure: s.imapPort === 993, ...(s.imapPort !== 993 && !isLocal(s.imapHost) && { doSTARTTLS: true }),
      auth: { user: s.email, pass: s.password }, logger: false, connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 90_000
    })
    // Without a listener, a dropped connection would stop the whole app.
    client.on('error', () => {})
    await client.connect()
    const session = new MailSession(client)
    session.boxes = await client.list()
    return session
  }
  async close() { try { await this.client.logout() } catch { this.client.close() } }

  private path(use: string, names: RegExp): string | null {
    return (this.boxes.find((b) => b.specialUse === use) ?? this.boxes.find((b) => names.test(b.name)))?.path ?? null
  }
  folder(role: Role): string | null { return role === 'inbox' ? 'INBOX' : this.path('\\Sent', /^sent( (items|messages|mail))?$/i) }
  private archivePath() { return this.path('\\All', /^$/) ?? this.path('\\Archive', /^archives?$/i) }

  private async inside<T>(path: string, work: (validity: string) => Promise<T>): Promise<T> {
    const lock = await this.client.getMailboxLock(path)
    try { return await work(this.client.mailbox ? String(this.client.mailbox.uidValidity) : '') } finally { lock.release() }
  }

  /** Runs one read of a folder: what is there, what is read, and the new messages. */
  async read(path: string, since: Date, known: (validity: string) => Set<number>, onMail: (m: Incoming) => void | Promise<void>) {
    return this.inside(path, async (validity) => {
      const uids = (await this.client.search({ since }, { uid: true })) || []
      const have = known(validity), fresh = uids.filter((u) => !have.has(u)).sort((a, b) => b - a), seen = new Map<number, boolean>()
      const old = uids.filter((u) => have.has(u)).slice(-1000)
      if (old.length) for await (const m of this.client.fetch(old, { uid: true, flags: true }, { uid: true })) seen.set(m.uid, !!m.flags?.has('\\Seen'))
      for (let i = 0; i < fresh.length; i += 25) {
        for await (const m of this.client.fetch(fresh.slice(i, i + 25), { uid: true, flags: true, internalDate: true, bodyStructure: true, threadId: true, source: { maxLength: MAX_SOURCE } }, { uid: true })) {
          if (!m.source) continue
          const p = await simpleParser(m.source, { skipImageLinks: true, skipTextLinks: true, skipTextToHtml: true })
          const header = (n: string) => { const v = p.headers.get(n); return typeof v === 'string' ? v : v ? JSON.stringify(v) : '' }
          const from = list(p.from)[0] ?? { name: '', email: '' }
          await onMail({
            uid: m.uid, messageId: p.messageId ?? `<${validity}.${m.uid}@${path}>`, refs: [p.references ?? [], p.inReplyTo ?? []].flat().filter(Boolean), threadKey: m.threadId ?? null,
            from, replyTo: list(p.replyTo)[0]?.email ?? '', to: list(p.to).map((a) => a.email), cc: list(p.cc).map((a) => a.email),
            subject: (p.subject ?? '').slice(0, 500), date: new Date(m.internalDate ?? p.date ?? Date.now()), text: (p.text ?? '').replace(/\r/g, '').replace(/\n{4,}/g, '\n\n\n').slice(0, MAX_TEXT), seen: !!m.flags?.has('\\Seen'),
            auto: p.headers.has('list') || p.headers.has('list-unsubscribe') || /bulk|list|junk/i.test(header('precedence')) || (p.headers.has('auto-submitted') && !/^no$/i.test(header('auto-submitted')))
              || /^(no-?_?\.?reply|do-?not-?reply|notifications?|newsletter|mailer-daemon|postmaster)([+@-])/i.test(from.email),
            invite: hasType(m.bodyStructure, 'text/calendar'), files: filesOf(m.bodyStructure)
          })
        }
      }
      return { validity, uids: new Set(uids), seen }
    })
  }
  async markSeen(uids: number[]) { if (uids.length) await this.inside('INBOX', () => this.client.messageFlagsAdd(uids, ['\\Seen'], { uid: true })) }
  async archive(uids: number[]) {
    const to = this.archivePath()
    if (!to) throw new Error('This mailbox has no archive folder')
    if (uids.length) await this.inside('INBOX', () => this.client.messageMove(uids, to, { uid: true }))
  }
  async unarchive(messageIds: string[]) {
    const from = this.archivePath()
    if (!from) return
    await this.inside(from, async () => {
      for (const id of messageIds) {
        const uids = await this.client.search({ header: { 'message-id': id } }, { uid: true })
        if (uids && uids.length) await this.client.messageMove(uids, 'INBOX', { uid: true })
      }
    })
  }
  async download(role: Role, uid: number, part: string, save: (s: NodeJS.ReadableStream) => Promise<void>) {
    const path = this.folder(role)
    if (!path) throw new Error('That message is no longer on the server')
    await this.inside(path, async () => {
      const d = await this.client.download(String(uid), part, { uid: true })
      if (!d?.content) throw new Error('That file is no longer on the server')
      await save(d.content)
    })
  }
  async saveSent(raw: Buffer) { const path = this.folder('sent'); if (path) await this.client.append(path, raw, ['\\Seen']) }
}

const transport = (s: Server) => nodemailer.createTransport({
  host: s.smtpHost, port: s.smtpPort, secure: s.smtpPort === 465, requireTLS: s.smtpPort !== 465 && !isLocal(s.smtpHost), ignoreTLS: isLocal(s.smtpHost),
  auth: { user: s.email, pass: s.password }, connectionTimeout: 20_000, greetingTimeout: 15_000, socketTimeout: 90_000
})
export async function checkSmtp(s: Server) { const t = transport(s); try { await t.verify() } finally { t.close() } }

export interface Letter { from: Address; to: string[]; cc: string[]; subject: string; text: string; messageId: string; inReplyTo?: string; references?: string[]; files: { name: string; path: string }[]; invite?: { method: 'REQUEST' | 'CANCEL'; ics: string } }
/** Sends a message and returns the exact copy that went out. */
export async function sendMail(s: Server, m: Letter): Promise<Buffer> {
  const raw = await new MailComposer({
    from: { name: m.from.name, address: m.from.email }, to: m.to, cc: m.cc, subject: m.subject, text: m.text, messageId: m.messageId,
    inReplyTo: m.inReplyTo, references: m.references, attachments: m.files.map((f) => ({ filename: f.name, path: f.path })),
    ...(m.invite && { icalEvent: { method: m.invite.method, filename: 'invite.ics', content: m.invite.ics } })
  }).compile().build()
  const t = transport(s)
  try { await t.sendMail({ envelope: { from: m.from.email, to: [...m.to, ...m.cc] }, raw }) } finally { t.close() }
  return raw
}

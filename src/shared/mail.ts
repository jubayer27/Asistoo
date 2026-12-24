import type { CardRef } from './crm'

export interface MailAccount {
  id: string; email: string; name: string; signature: string; style: string
  imapHost: string; imapPort: number; smtpHost: string; smtpPort: number
  state: 'ok' | 'syncing' | 'error' | 'signin'; error: string; lastSync: string | null
}
export interface AccountInput { email: string; name: string; password: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }
export const GMAIL = { imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465 }

export interface MailLabel { id: string; name: string; hint: string; pipelineId: string | null }
export interface MailTemplate { id: string; name: string; body: string }

export type MailBox = 'reply' | 'waiting' | 'inbox' | 'all'
export interface ThreadRow {
  id: string; accountId: string; subject: string; name: string; email: string; snippet: string; summary: string
  date: string; unread: boolean; count: number; hasFiles: boolean; isForm: boolean; inInbox: boolean
  labelId: string | null; state: 'reply' | 'waiting' | 'none'; days: number; remindOn: string | null
  person: { id: string; name: string } | null
}
export interface MailFile { part: string; name: string; type: string; size: number }
export interface MailMessage { id: string; mine: boolean; fromName: string; fromEmail: string; to: string[]; cc: string[]; date: string; text: string; quoted: string; files: MailFile[] }
export interface Draft { accountId: string; threadId: string | null; to: string; cc: string; subject: string; body: string; remindDays: number | null }
export interface ThreadDetail extends ThreadRow { messages: MailMessage[]; cards: CardRef[]; draft: Draft | null; reply: { to: string; cc: string; subject: string }; webUrl: string | null }
export interface Outgoing extends Draft { files: string[] }
export interface PickedFile { id: string; name: string; size: number }
export interface MailCounts { reply: number; unread: number }
export interface AiStatus { running: boolean; models: string[]; model: string | null; setting: string }

/** How many days of email can be kept on this computer. */
export const MAIL_DAYS = [1, 3, 5, 7, 14, 30, 60]
export const splitAddresses = (s: string) => s.split(/[,;\n]/).map((x) => x.trim().match(/<([^>]+)>$/)?.[1] ?? x.trim()).filter(Boolean)

/** Separates what someone wrote from the older messages quoted under it. */
export function splitQuoted(text: string): [string, string] {
  const lines = text.split('\n')
  const at = lines.findIndex((l, i) => {
    if (/^\s*-{2,}\s*(original|forwarded) message\s*-{2,}/i.test(l)) return i > 0
    const two = `${l} ${lines[i + 1] ?? ''}`
    if (/^\s*On .{6,200}wrote:\s*$/i.test(l) || (/^\s*On .{6,}/i.test(l) && /wrote:\s*$/i.test(two) && two.length < 260)) return true
    return /^>/.test(l) && lines.slice(i).every((x) => /^>/.test(x) || !x.trim())
  })
  if (at < 0 || !lines.slice(0, at).join('').trim()) return [text.trim(), '']
  return [lines.slice(0, at).join('\n').trim(), lines.slice(at).join('\n').trim()]
}

/** Gaps the writer must fill before sending, such as [check: tuition fee]. */
export const findGaps = (body: string) => body.match(/\[[^\]\n]{2,120}\]/g) ?? []
export const fillTemplate = (body: string, name: string, myName: string) =>
  body.replace(/\{first name\}/gi, name.trim().split(/\s+/)[0] || 'there').replace(/\{name\}/gi, name.trim() || 'there').replace(/\{my name\}/gi, myName)

const BYE = /^(?:(?:with )?(?:(?:my |the )?(?:very )?(?:best|kind|kindest|warm|warmest|many) )?(?:regards|wishes|thanks)|best|all the best|sincerely(?: yours)?|yours (?:sincerely|truly|faithfully)|cheers|thank you|thanks(?: again)?|ধন্যবাদ(?:ান্তে)?|শুভেচ্ছা(?:ন্তে)?|বিনীত)[,.!।]*$/i, THANKS = /thank|cheers|ধন্যবাদ/i
/** The text without a greeting and name at its end that the signature brings anyway. The AI likes to sign, although it is told not to. */
export function unsigned(body: string, signature: string): string {
  const text = body.trim(), sign = signature.split('\n').map((x) => x.trim()).filter(Boolean)
  if (!sign.length) return text
  const l = text.split('\n'), drop = () => { l.pop(); while (l.length && !l.at(-1)!.trim()) l.pop() }, bare = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}\p{M} ]+/gu, '').trim()
  const names = sign.filter((x) => !BYE.test(x)).map(bare), end = bare(l.at(-1)!), named = !!end && l.length > 1 && (/^\[(?:your |my )?name\]$/i.test(l.at(-1)!.trim()) || names.some((x) => x === end || x.split(' ')[0] === end))
  if (named) drop()
  // "Thank you" by itself may be what the user wanted to say.
  if (l.length > 1 && BYE.test(sign[0]!) && BYE.test(l.at(-1)!.trim()) && (named || !THANKS.test(l.at(-1)!))) drop()
  const rest = l.join('\n').trim()
  return rest && !BYE.test(rest) ? rest : text
}

import type { Field, PersonInput } from './crm'

export const asciiDigits = (s: string) => s.replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x9e6)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
/** Compares numbers written with or without a country code. */
export const phoneKey = (phone: string) => { const d = asciiDigits(phone).replace(/\D/g, ''); return d.length < 6 ? '' : d.slice(-10) }

/** The address WhatsApp needs: country code first, digits only. Null when the country is unknown. */
export function whatsappNumber(phone: string, countryCode: string): string | null {
  const t = asciiDigits(phone).trim(), d = t.replace(/\D/g, ''), cc = countryCode.replace(/\D/g, '')
  if (d.length < 6) return null
  if (t.startsWith('+')) return d
  if (d.startsWith('00')) return d.slice(2)
  if (!cc) return null
  if (d.startsWith('0')) return cc + d.slice(1)
  return d.startsWith(cc) && d.length > 10 ? d : cc + d
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const LABELS: Record<Exclude<keyof PersonInput, 'about'>, string[]> = {
  name: ['name', 'full name', 'your name', 'student name', 'contact name', 'contact person', 'contact', 'first name', 'from', 'নাম'],
  email: ['email', 'e mail', 'email address', 'your email', 'mail', 'ইমেইল'],
  phone: ['phone', 'phone number', 'mobile', 'mobile number', 'whatsapp', 'whatsapp number', 'contact number', 'number', 'tel', 'telephone', 'ফোন', 'মোবাইল'],
  organisation: ['organisation', 'organization', 'company', 'company name', 'agency', 'agency name', 'institution', 'business', 'business name'],
  source: ['source', 'lead source', 'channel']
}
/** Matches a form label or a spreadsheet heading to a person detail or a custom field. */
export function matchLabel(label: string, fields: Pick<Field, 'id' | 'name'>[]): string | null {
  const k = key(label)
  if (!k) return null
  const own = fields.find((f) => key(f.name) === k)
  if (own) return own.id
  return (Object.keys(LABELS) as (keyof typeof LABELS)[]).find((p) => LABELS[p].includes(k)) ?? null
}

// It only starts where a word starts. Otherwise a long link would be tried again from every letter.
const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/u
function findPhone(text: string): string | null {
  for (const m of asciiDigits(text).matchAll(/(?<![\p{L}\d])\+?\(?\d[\d\s().-]{6,18}\d(?!\d)/gu)) {
    const s = m[0].trim(), n = s.replace(/\D/g, '').length
    if (n >= 8 && n <= 15 && !/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(s) && !/^(19|20)\d{2}\s*-\s*(19|20)\d{2}$/.test(s)) return s
  }
  return null
}
// "[17/12/26, 10:30:05 AM] Rahim: Hello" and "17/12/2026, 10:30 - Rahim: Hello"
const WHATSAPP = /^[‎‪]?\[?\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*[ap]\.?m\.?)?\]?\s*(?:-\s*)?([^:\n]{1,60}):\s?(.*)$/iu

/** "Name: Rahim" is a label with its answer, "Name:" a label alone. Written without one large pattern on purpose:
 *  such a pattern tries every way to divide spaces between its parts, which took hours for some newsletters. */
function labelled(line: string): { form?: [label: string, answer: string]; alone?: string } {
  const at = line.search(/[:：]/), before = at < 0 ? '' : line.slice(0, at).trim()
  if (!before || before.length > 80) return {}
  const label = before.replace(/^[*•-]+/, '').replace(/\*$/, '').trim(), answer = line.slice(at + 1).trim()
  if (!label || label.length > 50) return {}
  return answer && answer !== '*' ? { form: [label, answer] } : { alone: label }
}

/** `form` is true when the text has labelled lines for a name and a way to reach the person. */
export interface Enquiry { person: PersonInput; values: Record<string, string>; message: string; form: boolean }

/** Reads a pasted WhatsApp chat, email or website form. It only suggests; the person adding it checks the result. */
export function parseEnquiry(text: string, fields: Pick<Field, 'id' | 'name'>[]): Enquiry {
  const person: PersonInput = { name: '' }
  const values: Record<string, string> = {}
  const body: string[] = [], found = new Set<string>()
  let waiting: string | null = null
  // Newsletters hold long runs of spaces that nobody sees.
  for (const line of text.replace(/\r/g, '').replace(/[^\S\n]{4,}/g, ' ').split('\n')) {
    const chat = line.match(WHATSAPP)
    if (chat) {
      const who = chat[1]!.trim().replace(/^~\s*/, '')
      const number = findPhone(who)
      if (number) person.phone ??= number
      else if (!person.name) person.name = who
      person.source = 'WhatsApp'
    }
    const content = chat ? chat[2]! : line
    body.push(content)
    const { form, alone } = labelled(content)
    const target = form && !form[1].startsWith('//') ? matchLabel(form[0], fields) : null
    // Some forms put the label on one line and the answer on the next.
    if (alone) { waiting = matchLabel(alone, fields); continue }
    if (waiting && content.trim()) {
      const w: string = waiting
      waiting = null
      if (!target) {
        found.add(w)
        if (w in LABELS) person[w as keyof typeof LABELS] ||= content.trim()
        else values[w] ??= content.trim()
        continue
      }
    }
    if (!form || !target) continue
    found.add(target)
    if (target in LABELS) { const p = target as keyof typeof LABELS; if (!person[p] || (chat && p === 'name')) person[p] = form[1].replace(/(?<!\*)\*+$/, '') }
    else values[target] ??= form[1]
  }
  const message = body.join('\n').trim()
  const both = person.name.match(/^"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>$/)
  if (both) { person.name = both[1]!; person.email ||= both[2]!; found.add('email') }
  person.email = (person.email ?? message).match(EMAIL)?.[0] ?? ''
  person.phone = (person.phone && findPhone(person.phone)) || findPhone(message.replace(EMAIL, ' ')) || ''
  if (!person.name) {
    const m = message.match(/(?:[Mm]y name is|[Tt]his is|I am|I'm|I’m)\s+((?:\p{Lu}\p{L}?\.|\p{Lu}[\p{L}\p{M}'-]+)(?:[ ](?:\p{Lu}\p{L}?\.|\p{Lu}[\p{L}\p{M}'-]+)){0,3})/u)
    if (m) person.name = m[1]!
  }
  return { person, values, message, form: !!person.name && found.has('name') && (found.has('email') || found.has('phone')) }
}

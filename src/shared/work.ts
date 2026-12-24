import { daily } from './daily'
import { request } from './everyday'
import { more } from './more'
import { dayOfYear } from './companion'
import { addDays, toDay } from './dates'

/** Work that is done step by step in a conversation. */
export type Round = 'mail' | 'follow' | 'call' | 'ideas' | 'evening' | 'document' | 'write' | 'lead'
export function startOf(said: string): { round: Round; about: string; more: string } | null {
  const raw = request(said) || said
  // "Reply to this WhatsApp" is not about an email.
  if (more(raw)) return null
  const s = raw.trim().replace(/[.!?]+$/, '').replace(/^(?:please |can you |could you |let'?s |i want to |help me (?:to )?|hey asistoo,? )+/i, ''), low = s.toLowerCase()
  const c = daily(raw)
  if (c && typeof c === 'object' && c.tool !== 'inbox') return null
  const out = (round: Round, about = '', more = '') => ({ round, about: about.trim(), more: more.trim() })
  if (/^(?:(?:go|run|walk)(?: me)? through|read(?: me)?|do|answer|work through|check|handle|open and read|start(?: with)?) (?:all )?(?:my |the |new )*(?:e-?mails?|inbox|mails?|messages)(?: to answer)?(?: (?:with me|one by one|aloud|now|to me))*$/.test(low)) return out('mail')
  const newest = s.match(/^(?:read|check|open|show|tell|what(?:'?s| is| does)|summari[sz]e)(?: me)? (?:the |my )?(?:last|latest|newest|most recent) (?:e-?mail|mail)(?: (?:from|by) (.{2,40}?))?(?: say)?(?: (?:to me|aloud))?$/i) ?? s.match(/^(?:read|check|open|show|find|do i have|did i get|have i got|is there|are there|any)(?: me)?(?: (?:the|my|an?|any|new|anything|something))* ?(?:e-?mails?|mails?|messages?)? from ([\p{L}][\p{L}.' -]{1,40})$/iu)
  if (newest && (!/^(?:today|yesterday|my|the|this|last)\b/i.test(newest[1] ?? '') && !/\b(?:news|calendar|whatsapp)\b/.test(low))) return out('mail', newest[1] ? `from ${newest[1]}` : 'latest')
  if (/^(?:(?:go|run|walk)(?: me)? through|do|start(?: with)?|work through|prepare|check) (?:all )?(?:my |the |today'?s )*follow[- ]?ups?(?: (?:with me|one by one|now|round))*$/.test(low)) return out('follow')
  if (/^(?:(?:do|start|begin) )?(?:my |the |an )?(?:evening|end of day|daily|day) review$|^(?:review|wrap up|finish|close|look back at|end) (?:my |the |this )?day$/.test(low)) return out('evening')
  // A preparation, led step by step. Interviews and speeches are practised instead.
  const led = raw.trim().replace(/[.!?]+$/, '').match(/^(?:(?:please|can you|could you|hey asistoo,?) )*(?:help me (?:to )?(?:prepare|get ready|plan)(?: for)?|(?:guide|walk|take|lead) me (?:step by step )?through|(?:let'?s )?prepare(?= .+ with me$)) (?:my |the |a |an )?(.{3,100}?)(?: step by step| with me)?$/i)
  if (led && !/\b(?:interview|speech|pitch|negotiation|my day|day|week|e-?mails?|inbox|follow-?ups?)\b/i.test(led[1]!)) return out('lead', led[1])
  if (/^(?:(?:continue|resume|go on|carry on|go back)(?: with| to)?|where (?:did (?:we|i) stop|were we)(?: (?:with|in))?)(?: (?:the|my|our))?(?: (?:preparation|preparations|guide|checklist|steps))?(?: (?:for|of) .{2,60})?$/.test(low) && /prepar|guide|checklist|steps|^where/.test(low)) return out('lead', low.match(/(?:for|of) (?:the |my )?(.{2,60})$/)?.[1], 'continue')
  let m = s.match(/^(?:i(?:'ve| have)? (?:just |now )?(?:spoke|talked|spoken|had a (?:call|meeting|chat)|finished (?:a |the |my )?call|got off the phone)|(?:the |my )?call) (?:with|to) ([\p{L}][\p{L}.' -]{1,40}?)(?:\s*[:,.]\s*|\s+(?:and|just now|he said|she said|they said)\s+)(.{8,})$/iu)
  if (m) return out('call', m[1], m[2])
  if ((m = s.match(/^(?:(?:take |write |make )?(?:the )?(?:call )?notes (?:of|for|from) (?:my |the )?call with|(?:let me )?tell you about (?:my |the )?call with|i(?:'ve| have)? (?:just )?(?:spoke|spoken|talked|had a call) (?:with|to)|after (?:my |the )?call with) ([\p{L}][\p{L}.' -]{1,40})$/iu))) return out('call', m[1]!.replace(/ (?:just now|now)$/i, ''))
  if ((m = s.match(/^(?:give me |find |suggest |i need )?(?:some |a few |three |five |new )*(?:video|content|post|reel|short|linkedin|youtube) ideas (?:about|on|for) (.{3,200})$/i))) return out('ideas', m[1])
  if (/^(?:read|check|look at|go through|summari[sz]e) (?:me )?(?:my |the )?(?:last|latest|newest) (?:download(?:ed file)?|document|pdf|photo|scan)$/.test(low)) return out('document')
  if ((m = s.match(/^(?:read|check|look at|go through|summari[sz]e)(?: me)? (?:my |the )?(?:document|pdf|file|letter|scan) (?:called |named |about )?(.{2,80})$/i))) return out('document', m[1])
  if ((m = s.match(/^(?:reply|answer|respond)(?: back)? to ([\p{L}][\p{L}.' -]{1,40}?)(?:'s (?:e-?mail|message))?(?:\s*[:,]\s*|\s+(?:that|saying|and say|and tell (?:him|her|them)(?: that)?|with)\s+)(.{2,})$/iu))) return out('mail', m[1], m[2])
  if ((m = s.match(/^(?:write|send|draft)(?: an?)? (?:new )?e-?mail to ([\p{L}][\p{L}.' -]{1,40}?)(?:\s*[:,]\s*|\s+(?:that|saying|and say|about|asking)\s+)(.{2,})$/iu))) return out('write', m[1], m[2])
  return null
}

/** Only these words send something. A plain yes does not. */
export const SEND = /^(?:(?:yes|ok|okay|good|perfect|great)[,.]? )?(?:please )?send (?:it|that|this|the (?:reply|e-?mail|message))(?: now| please)?[.!]*$/i
export const NEXT = /^(?:next(?: one| e-?mail| person)?|skip(?: it| this| that)?|later|not now|leave it|go on|continue)[.!]*$/i
export const END = /^(?:stop(?: it| here)?|(?:that'?s )?(?:enough|all)(?: for now| for today)?|end|quit|finish|i'?m done|done for (?:now|today))[.!]*$/i

/** A complete date as it stands in a document. Null when the day cannot be told for sure. */
export function dateIn(words: string, now: Date): { day: string; sure: boolean } | null {
  const iso = (y: number, m: number, d: number) => { const x = new Date(y, m - 1, d); return x.getMonth() === m - 1 && x.getDate() === d ? toDay(x) : null }
  let m = words.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/)
  if (m) { const d = iso(+m[1]!, +m[2]!, +m[3]!); return d ? { day: d, sure: true } : null }
  if ((m = words.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d\d)\b/))) {
    const a = +m[1]!, b = +m[2]!, y = +m[3]!
    if (b > 12) { const d = iso(y, a, b); return d ? { day: d, sure: true } : null }
    const d = iso(y, b, a); return d ? { day: d, sure: a > 12 || a === b } : null
  }
  const p = dayOfYear(words)
  if (!p) return null
  const year = words.match(/\b(20\d\d)\b/)?.[1]
  if (year) { const d = iso(+year, p.month, p.day); return d ? { day: d, sure: true } : null }
  const d = iso(now.getFullYear(), p.month, p.day)
  return d ? { day: d < toDay(now) ? iso(now.getFullYear() + 1, p.month, p.day) ?? d : d, sure: false } : null
}
export const inDays = (now: Date, n: number) => addDays(toDay(now), n)

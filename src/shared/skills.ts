import { quick, namedDay, distance, MONTH } from './assistant'
import { request } from './everyday'

/** Several requests that the user taught as one. Words in braces are blanks: "new student {name} from {country}". */
export interface Skill { id: string; name: string; say: string; steps: string[]; on: boolean; from: 'told' | 'shown' | 'noticed' | 'page'; at: string }
/** Something the user corrected. name: which one a word means. time: what a loose word for a time means. request: what to do instead. */
export interface Lesson { id: string; kind: 'name' | 'time' | 'request'; from: string; to: string; text: string; said: string; on: boolean; waiting: boolean; at: string }
export interface Learned { skills: Skill[]; lessons: Lesson[]; names: { said: string; means: string }[] }

export const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\p{M}{}]+/gu, ' ').trim()
export const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && a.replace(/\D/g, '') === b.replace(/\D/g, '') && distance(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1))
/** The same request in the same or nearly the same words. */
export const sameWords = (a: string, b: string) => { const x = plain(request(a)).split(' '), y = plain(request(b)).split(' '); return x.length === y.length && x.every((w, i) => alike(w, y[i]!)) }
const BLANK = /\{([\p{L} ]+)\}/gu
export const blanks = (s: { say: string; steps: string[] }) => [...new Set([s.say, ...s.steps].flatMap((t) => [...t.matchAll(BLANK)].map((m) => m[1]!)))]
export const fill = (text: string, values: Record<string, string>) => text.replace(BLANK, (all, b: string) => values[b] ?? all)
const head = (say: string) => say.split('{')[0]!.trim()

const WORDS = 'second name|name|country|city|date|day|time|amount|phone number|phone|email address|email|university|course|title|subject|topic|number|place'
/** These are safe to take for a blank without being announced. "The time" or "the email" can mean the thing itself. */
const SAFE = 'name|country|phone number|email address|university|course|amount'
const VERB = '(?:create|add|open|make|remind|start|play|pause|set|write|send|tell|read|show|turn|close|quit|move|search|google|find|mute|plan|log|give|call|note|email|message|whatsapp|text|put|save|mark|run|look|check|go|book|schedule|take|remember|reply|draft|launch|switch|hide|copy|stop|arrange)\\b'
const CONTACT = /^(?:create|add|make|save|put)(?: an?| the| this| him| her| them| new)* ?(?:new )?(contact|person|student|client|customer|partner|lead|agent)\b/i
const NEVER = /^(?:yes|no|ok|okay|stop|undo|cancel|send it|next|later|help|asistoo|enough|skip)$/i
export const splitSteps = (s: string) => s.trim().replace(/[.!?]+$/, '').split(new RegExp(`\\s*[;.]\\s+(?:and |then )*|\\s*,\\s*(?:(?:and|then|also) )*(?=${VERB})|\\s+(?:(?:and|then|also) )+(?=${VERB})`, 'i')).map((x) => x.trim().replace(/^(?:please|also|then|and) /i, '').replace(/[,.]+$/, '')).filter(Boolean)

/** "When I say new student, create a contact, add a passport task for tomorrow and open WhatsApp." */
export function teach(raw: string, now = new Date()): { say: string; steps: string[] } | { problem: string } | null {
  const m = raw.trim().match(/^(?:(?:ok|okay|hey|please|so|from now on|learn this|new skill|teach you something)[,:.]? )*(?:when(?:ever)?|if|every time|once) i (?:say|tell you|ask(?: you)? for) (.+)$/i)
  if (!m) return null
  const rest = m[1]!.trim(), quote = rest.match(/^["“']([^"”']+)["”']\s*[,:]?\s*(?:then |you should |please |i want you to )*(.+)$/i)
  let say = '', todo = ''
  if (quote) { say = quote[1]!; todo = quote[2]! } else {
    // The first place where a step begins ends the words to say. A comma counts more than a verb.
    const marks = [...rest.matchAll(new RegExp(`[,:]\\s*(?:(?:then|and|you should|please|i want you to) )*(?=${VERB})`, 'gi'))], verbs = [...rest.matchAll(new RegExp(`\\s+(?:then |you should |please |i want you to )*(?=${VERB})`, 'gi'))].filter((x) => x.index)
    const whole = (x: RegExpMatchArray) => { const t = rest.slice(x.index! + x[0].length, marks[0]!.index); return CONTACT.test(t) || (t.split(' ').length > 1 && !!quick(t, now)) }
    const at = marks[0] ? verbs.find((x) => x.index! < marks[0]!.index! && whole(x)) ?? marks[0] : verbs[0]
    if (!at || !at.index) return null
    say = rest.slice(0, at.index); todo = rest.slice(at.index + at[0].length)
  }
  say = plain(say)
  if (NEVER.test(say) || say.length < 3) return { problem: 'Those words already mean something to me. Choose others, such as "new student".' }
  if (say.split(' ').length > 12) return null
  const announced = new Set<string>()
  say = say.replace(new RegExp(`(\\S) (?:(?:with|and|plus) )*(?:an? |the |their |his |her )?(${WORDS})(?= (?:and|from|in|for|on|with|at|to|the|a)\\b| (?:${WORDS})\\b|$)`, 'g'), (_, before: string, b: string) => { announced.add(b); return `${before} {${b}}` })
  return finish(say, splitSteps(todo), announced, now)
}
/** Puts the blanks into the steps. */
export function finish(say: string, list: string[], announced = new Set<string>(), now = new Date()): { say: string; steps: string[] } {
  let steps = list.map((s) => s.replace(new RegExp(`\\b(?:the|that|their|his|her|this) (${[...announced, SAFE].join('|')})\\b(?! (?:of|in|to|page))`, 'gi'), (_, b: string) => `{${b.toLowerCase()}}`))
  const contact = steps.findIndex((s) => CONTACT.test(s))
  if (contact >= 0 && !steps[contact]!.includes('{name}') && !/\b(?:called|named)\b/i.test(steps[contact]!)) steps[contact] += ' called {name}'
  if (contact >= 0) for (const b of announced) if (!steps.some((s) => s.includes(`{${b}}`))) steps[contact] += b === 'country' || b === 'city' ? ` from {${b}}` : ` with ${b} {${b}}`
  if (contact >= 0 || announced.has('name')) steps = steps.map((s, i) => (i === contact ? s : s.replace(/\b(?:to |for )?(?:him|her|them|the (?:student|person|client|contact|partner)|that (?:student|person|client|contact|partner))\b/gi, (x) => `${x.match(/^(?:to|for) /i)?.[0] ?? ''}{name}`)))
  // A task that belongs to the new person says so.
  if (contact >= 0) steps = steps.map((s) => {
    const named = s.match(/^(?:add|create|make)(?: an?| the)? (?!new )(.+?) (?:task|reminder)\b(.*)$/i)
    if (named) s = `add a task ${named[1]}${named[2]!.replace(/^ for (?=\w)/i, ' ')}`
    const c = quick(s, now)
    if (!c || typeof c !== 'object' || c.tool !== 'add_task' || s.includes('{name}')) return s
    const when = s.match(new RegExp(` ${WHEN}$`, 'i'))?.[0] ?? '', t = `${when ? s.slice(0, -when.length) : s} for {name}${when.replace(/^ for /i, ' ')}`, again = quick(fill(t, { name: 'Nadia Sample' }), now)
    return again && typeof again === 'object' && again.tool === 'add_task' && String(again.args.when ?? '') === String(c.args.when ?? '') ? t : s
  })
  return { say, steps }
}

const WHEN = `(?:(?:on|for|by|at|until) )?(?:today|tomorrow|tonight|next \\w+|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}(?: \\d{4})?|${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?: \\d{4})?|in \\d+ (?:days?|weeks?)|\\d{4}-\\d{2}-\\d{2})(?: (?:at )?\\d{1,2}(?::\\d{2})? ?(?:am|pm)?)?`
/** Which values the words after the name of a skill give to its blanks. */
export function values(rest: string, want: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  let left = ` ${rest.trim()} `
  const take = (b: string, re: RegExp) => { const m = left.match(re); if (!m || out[b]) return; out[b] = m[1]!.trim().replace(/^(?:on|for|by|at|until) /i, ''); left = left.replace(m[0], ' , ') }
  // "Name Nadia, country Nepal"
  for (const b of want) if (new RegExp(`\\b(?:the )?${b}(?: is|:)? \\S`, 'i').test(left)) take(b, new RegExp(`(?:,| and)?\\s(?:with )?(?:the |their )?${b}(?: is|:)? (.+?)(?=(?:,| and)? (?:with )?(?:the |their )?(?:${want.filter((x) => x !== b).join('|') || '$^'})\\b|\\s*,|\\s*$)`, 'i'))
  for (const b of want) {
    if (/^(?:date|day)$/.test(b)) take(b, new RegExp(`\\s(${WHEN})(?=[ ,])`, 'i'))
    else if (b === 'time') take(b, /\s((?:at )?\d{1,2}(?::\d{2})? ?(?:am|pm)|(?:at )?\d{1,2}:\d{2})(?=[ ,])/i)
    else if (/^email/.test(b)) take(b, /\s([^\s,]+@[^\s,]+\.[a-z]+)(?=[ ,])/i)
    else if (/^phone/.test(b)) take(b, /\s(\+?\d[\d -]{6,}\d)(?=[ ,])/)
    else if (/^(?:country|city|place)$/.test(b)) take(b, /\s(?:from|in) ([\p{L}][\p{L} .'-]*?)(?=\s*,|\s*$| (?:with|on|at|and)\b)/iu)
    else if (b === 'amount') take(b, /\s((?:[$€£৳]|rm |usd )?\d[\d.,]*(?: ?(?:taka|dollars?|euros?|pounds?|ringgit|usd|bdt|myr|rm|eur|gbp))?)(?=[ ,])/i)
  }
  const open = want.filter((b) => !out[b]), clean = (s: string) => s.trim().replace(/^(?:called|named|for|with|is|:|and|to)\s+/i, '').replace(/[.!?,\s]+$/, '').trim()
  let parts = left.split(/\s*,\s*/).map(clean).filter(Boolean)
  if (open.length > 1 && parts.length === 1) { const two = parts[0]!.split(/\s+and\s+/i); if (two.length === open.length) parts = two.map(clean) }
  if (open.length === 1 && parts.length) out[open[0]!] = parts.join(', ')
  else open.forEach((b, i) => { if (parts[i]) out[b] = parts[i]! })
  for (const b of Object.keys(out)) if (/name$/.test(b)) out[b] = out[b]!.replace(/(^|[\s-])(\p{Ll})/gu, (_, a: string, x: string) => a + x.toUpperCase())
  return out
}
/** The skill these words start, and what they already say about its blanks. */
export function started(raw: string, list: Skill[]): { skill: Skill; values: Record<string, string> } | null {
  const s = request(raw).replace(/ skill$/i, ''), bare = s.replace(/^(?:run|start|do|use|begin) (?:the |my )?(?:skill )?/i, '')
  // "Start work" can be the name itself.
  return begins(s, list) ?? (bare !== s ? begins(bare, list) : null)
}
function begins(s: string, list: Skill[]): { skill: Skill; values: Record<string, string> } | null {
  const said = s.split(/\s+/), bare = said.map((w) => plain(w))
  const hit = (k: Skill) => { const h = plain(head(k.say)).split(' '); return h.length <= bare.length && h.every((w, i) => (h.join('').length < 6 || h.length === 1 ? w === bare[i] : alike(w, bare[i]!))) ? h.length : 0 }
  const all = list.filter((k) => k.on).map((k) => ({ k, n: hit(k) })).filter((x) => x.n).sort((a, b) => b.n - a.n)
  for (const { k, n } of all) {
    const want = blanks(k), rest = said.slice(n).join(' ').replace(/^[,:.]+\s*/, '')
    if (!rest) return { skill: k, values: {} }
    if (!want.length) continue
    return { skill: k, values: values(rest, want) }
  }
  return null
}

export type SkillTalk = { do: 'list' | 'show' | 'watch' } | { do: 'save'; name: string; last: number } | { do: 'tell' | 'on' | 'off' | 'delete'; name: string } | { do: 'add'; name: string; step: string } | { do: 'drop'; name: string; n: number } | { do: 'change'; name: string; n: number; step: string } | { do: 'rename'; name: string; to: string } | { do: 'unlearn'; about: string }
const NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const num = (s: string) => (s.toLowerCase() === 'last' ? -1 : /^\d+$/.test(s) ? Number(s) : Math.max(NUM.indexOf(s.toLowerCase()), ORD.indexOf(s.toLowerCase())) + 1)
const N = `(${[...ORD, ...NUM].join('|')}|\\d{1,2}|last)`
/** Talking about skills: reading, changing and switching them off. */
export function skillTalk(raw: string): SkillTalk | null {
  const s = request(raw).replace(/[.!?]+$/, ''), low = s.toLowerCase(), clean = (x = '') => x.trim().replace(/^["“'](.+)["”']$/, '$1').replace(/^(?:the |my )?(?:skill )?/i, '').replace(/ skill$/i, '').trim()
  if (/^(?:what|which) (?:skills|things|tricks) (?:do you have|do you know|have you learned|did i teach you)$|^(?:list|tell me|read)(?: me)? (?:all )?(?:my|your) skills$|^what (?:have you learned|did you learn|have i taught you|did i teach you)(?: so far| from me| about me)?$/.test(low)) return { do: 'list' }
  if (/^(?:show|open)(?: me)? (?:my skills|your skills|what you(?:'ve| have)? learned|the learned page)$/.test(low)) return { do: 'show' }
  if (/^(?:watch me|watch (?:this|what i do)|learn (?:this|from me)|(?:let me|i(?:'ll| will| want to)) (?:show|teach) you(?: something| how| a (?:new )?skill| a trick)?|learn a (?:new )?skill)$/.test(low)) return { do: 'watch' }
  let m = s.match(/^(?:save|keep|remember|store|make|turn|learn) (?:that|this|it|these|those|what i (?:just )?did|(?:the |my )?last (\w+)(?: steps| things| requests| commands)?)(?: steps| things)? (?:as|into|to)(?: an?)?(?: new)? skill(?:(?:,)? (?:called|named|as|with the name) (.+))?$/i) ?? s.match(/^make(?: an?)?(?: new)? skill (?:of|from|out of) (?:that|this|it|the last (\w+)(?: steps| things)?)(?:(?:,)? (?:called|named) (.+))?$/i)
  if (m) return { do: 'save', name: clean(m[2]), last: m[1] ? Math.max(0, num(m[1])) : 0 }
  if ((m = s.match(/^(?:what (?:does|is) (?:the |my )?(.+?) skill(?: do)?|(?:explain|describe|read)(?: me)? (?:the |my )?(?:skill (.+)|(.+) skill)|what happens when i say (.+))$/i))) return { do: 'tell', name: clean(m[1] ?? m[2] ?? m[3] ?? m[4]) }
  if ((m = s.match(/^(?:turn|switch) (on|off) (?:the |my )?(?:skill (.+)|(.+) skill)$/i) ?? s.match(/^(?:turn|switch) (?:the |my )?(?:skill (.+)|(.+) skill) (on|off)$/i))) { const on = /^o/.test(m[1] ?? '') && /^(on|off)$/i.test(m[1]!) ? m[1]! : m[3]!; return { do: on.toLowerCase() as 'on', name: clean(/^(on|off)$/i.test(m[1] ?? '') ? m[2] ?? m[3] : m[1] ?? m[2]) } }
  if ((m = s.match(/^(disable|pause|enable) (?:the |my )?(?:skill (.+)|(.+) skill)$/i))) return { do: /^e/i.test(m[1]!) ? 'on' : 'off', name: clean(m[2] ?? m[3]) }
  if ((m = s.match(/^(?:delete|remove|forget|unlearn) (?:the |my )?(?:skill (.+)|(.+) skill)$/i)) && !/step/i.test(m[1] ?? m[2]!)) return { do: 'delete', name: clean(m[1] ?? m[2]) }
  if ((m = s.match(/^add (?:a |this |one |another |a new )?step to (?:the |my )?(.+?)(?: skill)?\s*[:,]\s*(.+)$/i) ?? s.match(new RegExp(`^add (?:a |this |one |another |a new )?step to (?:the |my )?(.+?) skill (.+)$`, 'i')) ?? s.match(new RegExp(`^to (?:the |my )?(.+?) skill,? (?:also )?add(?: the step| a step)?[:,]? (.+)$`, 'i')))) return { do: 'add', name: clean(m[1]), step: m[2]!.trim() }
  if ((m = s.match(new RegExp(`^(?:remove|delete|drop|take out) (?:the )?(?:step ${N}|${N} step) (?:from|of|in) (.+)$`, 'i')))) return { do: 'drop', n: num(m[1] ?? m[2]!), name: clean(m[3]) }
  if ((m = s.match(new RegExp(`^(?:change|replace) (?:the )?(?:step ${N}|${N} step) (?:of|in|from) (.+?) (?:to|with|into)[:,]? (.+)$`, 'i')))) return { do: 'change', n: num(m[1] ?? m[2]!), name: clean(m[3]), step: m[4]!.trim() }
  if ((m = s.match(/^rename (?:the |my )?(?:skill (.+?)|(.+?) skill) (?:to|as) (.+)$/i))) return { do: 'rename', name: clean(m[1] ?? m[2]), to: clean(m[3]) }
  if ((m = s.match(/^(?:forget|unlearn|delete) (?:that|the|this|your) (?:last )?(?:lesson|correction)(?: (?:about|with|on) (.+))?$/i))) return { do: 'unlearn', about: m[1] ?? '' }
  return null
}

const CHANGED = /^(?:i )?(?:just )?(?:changed my mind|nothing|no reason|never ?mind|neither|none(?: of (?:them|those))?|no|it was fine|i don'?t need it(?: any ?more)?|doesn'?t matter|skip|leave it)[.!]*$/i
export type Fix = { what: 'day' | 'person' | 'action' | 'mind' | ''; value: string; /** Cannot mean anything else than a correction. */ sure: boolean }
const kind = (s = ''): Fix['what'] => (/day|date|time|hour/i.test(s) ? 'day' : /person|one|student|name|contact|app|stage|client|file/i.test(s) ? 'person' : /action|thing|all|command/i.test(s) ? 'action' : '')
/** "No, I meant Friday", "wrong person", "not Rahim, Rahima". */
export function fixing(raw: string): Fix | null {
  const s = raw.trim().replace(/[.!?]+$/, '')
  let m = s.match(/^(?:no[,.]? |oops[,.]? |sorry[,.]? |wait[,.]? )*(?:(?:that'?s|that is|that was|it'?s|it was|you (?:took|got|chose|picked)) )?(?:the |completely |all )*wrong(?: (day|date|time|hour|person|one|student|name|contact|app|stage|client|file|action|thing|command))?(?:[,.;:]? (?:i (?:meant|mean|said|wanted) |it (?:should be|is|was) )?(.+))?$/i)
  if (m) return { what: kind(m[1]), value: m[2]?.trim() ?? '', sure: true }
  if (/^(?:no[,.]? )?(?:that'?s|that is|that was) not (?:what i (?:meant|said|wanted|asked(?: for)?)|right|correct|it)$|^you (?:mis(?:heard|understood)(?: me)?|got (?:that|it) wrong)$/i.test(s)) return { what: '', value: '', sure: true }
  if ((m = s.match(/^(?:no[,.]? |oops[,.]? |sorry[,.]? |wait[,.]? |actually[,.]? )*(?:not (?:to |for |on |at |the )?(.{2,40}?)[,.]? (?:but )?)?i (?:meant|said|wanted|mean)(?: to say| that)?[,:]? (.+)$/i))) return { what: '', value: m[2]!.replace(/,? not .+$/i, '').trim(), sure: true }
  if ((m = s.match(/^(?:no[,.]? )?not (?:to |for |on |at |the )?(.{2,40}?), (?:but )?(?:to |for |on |at )?(.{2,60})$/i))) return { what: '', value: m[2]!.trim(), sure: true }
  if ((m = s.match(/^(?:no|oops|sorry|wait)[,.]? (?:for |on |to |at )?(.{2,60})$/i))) return { what: '', value: m[1]!.trim(), sure: false }
  if ((m = s.match(/^(?:it|that) (?:should (?:be|have been)|was supposed to be) (?:for |on |to |at )?(.{2,60})$/i))) return { what: '', value: m[1]!.trim(), sure: false }
  return null
}
/** The answer to "what was wrong". */
export const reason = (raw: string): Fix | null => (CHANGED.test(raw.trim()) ? { what: 'mind', value: '', sure: true } : fixing(raw) ?? (/^(?:it was )?(?:the )?(?:wrong )?(day|date|time|person|name|app|action|stage)[.!]*$/i.test(raw.trim()) ? { what: kind(raw), value: '', sure: true } : null))

/** Words for a time that people use differently. What was said exactly, such as "Friday", is never learned as something else. */
export const LOOSE = /\b(?:(?:next|this|coming) (?:weekend|week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:the |at the )?weekend|(?:the )?end of (?:the |this )?(?:day|week|month)|(?:in the |this |tomorrow )?(?:early |late )?(?:morning|afternoon|evening|night)|tonight|(?:at )?noon|after (?:lunch|work|dinner)|before (?:lunch|work)|later(?: today)?|soon|in a (?:few|couple of) (?:days|hours|weeks))\b/i
export const isWhen = (s: string) => namedDay(s) || /\b\d{1,2}(?::\d{2})? ?(?:am|pm)\b|\b\d{1,2}:\d{2}\b|\b(?:noon|midnight|morning|afternoon|evening|tonight)\b/i.test(s)

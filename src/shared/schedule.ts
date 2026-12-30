import { addDays, fromDay, toDay } from './dates'

/** What comes back every week: classes, shifts, office hours. */
export const SLOT_KINDS = { class: 'Class', lab: 'Lab', tutorial: 'Tutorial', hours: 'Office hours', shift: 'Shift', work: 'Work', other: 'Other' } as const
export type SlotKind = keyof typeof SLOT_KINDS
export interface SlotInput { title: string; kind: SlotKind; days: number[]; from: string; to: string; place: string; start: string | null; until: string | null }
/** One day of the week of it. `day` is 0 for Sunday. */
export interface Slot { id: string; title: string; kind: SlotKind; day: number; from: string; to: string; place: string; until: string | null }
/** Something that was said without its day or time. */
export type Half = Omit<SlotInput, 'from' | 'to'> & { from: string | null; to: string | null }

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const listed = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? ''), cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const week = (d: number) => (d + 6) % 7
export const sayDays = (days: number[]) => { const l = [...new Set(days)].sort((a, b) => week(a) - week(b)); return l.length === 7 ? 'every day' : l.length === 5 && !l.includes(0) && !l.includes(6) ? 'Monday to Friday' : listed(l.map((d) => DAY_NAMES[d]!)) }

export const THING = '(?:class(?:es)?|lectures?|lessons?|tutorials?|seminars?|labs?|shifts?|dut(?:y|ies)|office hours?|teaching)', PLAN = '(?:(?:weekly |week |class |teaching |work |lecture |shift |university |school |college )*(?:schedule|time ?table|rota|roster|class routine)|weekly routine)'
const DAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday|s)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)s?'
const dayOf = (s: string) => ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'].indexOf(s.slice(0, 2).toLowerCase())
const EVERY = '(?:every|each|on|all|from|and)\\s+'
const DAYS_RANGE = new RegExp(`(?:${EVERY})*\\b(${DAY})\\s*(?:to|till|until|through|-|–)\\s*(${DAY})\\b`, 'gi')
const DAYS_LIST = new RegExp(`(?:${EVERY})*\\b${DAY}\\b(?:(?:\\s*,\\s*(?:and\\s+)?|\\s*/\\s*|\\s*&\\s*|\\s+and\\s+|\\s+or\\s+)(?:every\\s+|each\\s+|on\\s+)*${DAY}\\b)*`, 'gi')
const DAYS_ALL = /\b(?:every ?day|each day|daily|all week|seven days a week)\b/gi, DAYS_WORK = /\b(?:(?:every|each|on|all)\s+)*(?:week ?days?|working days?|work days?)\b/gi, DAYS_END = /\b(?:(?:every|each|on|all|at|the)\s+)*week ?ends?\b/gi

const NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }, WORD = Object.keys(NUMBER).join('|')
/** "Half past nine" and "nine thirty" become 9:30, only where a time can stand. */
export function plainTimes(raw: string): string {
  const n = (x: string) => NUMBER[x.toLowerCase()] ?? Number(x)
  return raw.replace(/[’]/g, "'").replace(/\b([ap])\.\s?m\.?/gi, '$1m').replace(/\bo'? ?clock\b/gi, '')
    .replace(new RegExp(`\\bhalf past (\\d{1,2}|${WORD})\\b`, 'gi'), (_, h) => `${n(h)}:30`).replace(new RegExp(`\\b(?:a )?quarter past (\\d{1,2}|${WORD})\\b`, 'gi'), (_, h) => `${n(h)}:15`).replace(new RegExp(`\\b(?:a )?quarter to (\\d{1,2}|${WORD})\\b`, 'gi'), (_, h) => `${(n(h) + 10) % 12 + 1}:45`)
    .replace(new RegExp(`\\b(${WORD}|\\d{1,2}) (thirty|fifteen|forty[- ]?five)\\b`, 'gi'), (_all, h, m) => `${n(h)}:${/^t/i.test(m) ? '30' : /^fi/i.test(m) ? '15' : '45'}`)
    .replace(new RegExp(`\\b(at|from|to|till|until|between|and|-) (${WORD})\\b(?=\\s*(?:$|[,.;]|am\\b|pm\\b|to\\b|till\\b|until\\b|and\\b|for\\b|in\\b|on\\b|at\\b|every\\b|-))`, 'gi'), (_m, p, h) => `${p} ${NUMBER[h.toLowerCase()]}`)
    .replace(new RegExp(`\\b(${WORD})(?=\\s*(?:am|pm|(?:to|till|until|-)\\s*(?:\\d|(?:${WORD})\\b)))`, 'gi'), (h) => String(NUMBER[h.toLowerCase()]))
    .replace(/\b(?:12 )?(?:noon|midday)\b/gi, '12pm').replace(/\b(?:12 )?midnight\b/gi, '12am')
    .replace(/\b(\d{1,2})\.([0-5]\d)(?=\s*(?:am|pm|to|till|until|-|–|,|$|and|in|on|\s))/gi, '$1:$2')
}
const T = '(\\d{1,2})(?::([0-5]\\d))?\\s*(am|pm)?'
const RANGE = new RegExp(`(?:\\b(?:from|between|at)\\s+)?\\b${T}\\s*(?:to|until|till|and|-|–)\\s*${T}\\b(?!\\s*(?:weeks?|days?|months?|students?|people|hours?|minutes?|:|\\d))`, 'gi')
const LONG = '(?:\\s*,?\\s*(?:for|lasting)\\s+(half an hour|an? hour(?: and a half)?|\\d+(?:\\.5)?(?: and a half)? ?(?:hours?|hrs?|h)\\b(?: and (?:a half|\\d+ minutes))?|\\d+ ?(?:minutes?|mins?)\\b|(?:one|two|three|four|five|six|seven|eight)(?: and a half)? hours?(?: and a half)?))?'
const SINGLE = new RegExp(`(?:\\b(at|from|starts? at|@)\\s+${T}|\\b(\\d{1,2})(?::([0-5]\\d))?\\s*(am|pm)|\\b(\\d{1,2}):([0-5]\\d))\\b(?!\\s*(?:weeks?|students?|%))${LONG}`, 'gi')
const two = (n: number) => String(n).padStart(2, '0'), clock = (m: number) => `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`
function length(s: string | undefined): number | null {
  if (!s) return null
  const l = s.toLowerCase(), h = l.match(new RegExp(`(\\d+(?:\\.5)?|an?|${WORD})\\s*(?:and a half )?(?:h|hr|hour)`)), half = /and a half/.test(l) ? 30 : 0, m = l.match(/(\d+) ?min/)
  if (/^half an hour/.test(l)) return 30
  return (h ? (/^an?$/.test(h[1]!) ? 1 : NUMBER[h[1]!] ?? Number(h[1])) * 60 + half : 0) + (m ? Number(m[1]) : 0) || null
}
/** All readings of a clock time that was said without am or pm. */
const readings = (h: number, m: number, half?: string): number[] => (h > 23 ? [] : half ? (h < 1 || h > 12 ? (h > 12 ? [h * 60 + m] : []) : [((h % 12) + (/p/i.test(half) ? 12 : 0)) * 60 + m]) : h > 12 || h === 0 ? [h * 60 + m] : [(h % 12) * 60 + m, ((h % 12) + 12) * 60 + m])
/** The one that people mean: nobody teaches at two in the morning. */
function best(l: number[], late: boolean): number | null { return l.length < 2 ? l[0] ?? null : late ? l[1]! : l[0]! < 7 * 60 ? l[1]! : l[0]! }
function span(a: number[], b: number[], night: boolean, late: boolean): [number, number] | null {
  const all = a.flatMap((x) => b.map((y) => [x, y] as [number, number])), ok = all.filter(([x, y]) => y > x && y - x <= 14 * 60)
  if (night) { const n = all.filter(([x, y]) => y <= x && x >= 17 * 60).sort((p, q) => (p[1] - p[0]) - (q[1] - q[0])); const over = n.find(([x, y]) => y + 1440 - x <= 14 * 60); if (over) return over }
  if (!ok.length) { const over = all.find(([x, y]) => x >= 17 * 60 && y <= 12 * 60); return over ?? null }
  const s = best(a, late), first = ok.filter(([x]) => x === s)
  return (first.length ? first : ok).sort((p, q) => (p[1] - p[0]) - (q[1] - q[0]))[0]!
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
/** "15 May", "May 15th", "the end of May". */
const DATE = `(?:(?:the )?(end|middle|beginning|start) of (${MONTH})|(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${MONTH})|(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?)(?:,? (20\\d\\d))?`
function dateOf(m: (string | undefined)[], now: Date): string | null {
  const month = MONTHS.indexOf((m[1] ?? m[3] ?? m[4] ?? '').slice(0, 3).toLowerCase()), part = m[0]?.toLowerCase(), day = Number(m[2] ?? m[5] ?? 0), year = m[6] ? Number(m[6]) : null
  if (month < 0) return null
  const make = (y: number) => toDay(part ? new Date(y, part === 'end' ? month + 1 : month, part === 'end' ? 0 : part === 'middle' ? 15 : 1) : new Date(y, month, day))
  if (!part && (day < 1 || day > 31 || new Date(2024, month, day).getMonth() !== month)) return null
  const d = make(year ?? now.getFullYear())
  return year || d >= toDay(now) ? d : make(now.getFullYear() + 1)
}
const ROOM = '(?:(?:the )?(?:(?:lecture|main|seminar|computer|exam|science|big|small|new|old|city|central|general)\\s+)*(?:room|hall|theatre|theater|building|block|auditorium|campus|ward|clinic|studio|gym|library|office|classroom|branch|shop|store|hospital|lab|laborator(?:y|ium))\\b(?:\\s+(?:number\\s+)?(?:[a-z]{0,3}-?\\d[\\w-]*|[a-z]\\b(?!\\s+(?:class|lab|shift|lecture)))(?!\\s*(?:am|pm)\\b))?|[a-z]{1,3}-?\\d{1,4}[a-z]?\\b)'
const PLACE = new RegExp(`(?:,\\s*)?\\b(?:in|at|inside)\\s+(${ROOM})|(?:,\\s*)?\\b((?:lecture\\s+)?(?:room|hall)\\s+(?:number\\s+)?[a-z]{0,3}-?\\d[\\w-]*)|\\b(online)\\b`, 'gi')

const KINDS: [RegExp, SlotKind][] = [[/\boffice hours?\b|\bconsultation\b/i, 'hours'], [/\btutorials?\b|\bseminars?\b/i, 'tutorial'], [/\blabs?\b|\bpracticals?\b/i, 'lab'], [/\bshifts?\b|\bduty\b|\bon call\b/i, 'shift'], [/\bclass(?:es)?\b|\blectures?\b|\blessons?\b|\bteach\b|\bcourse\b/i, 'class'], [/\bwork(?:ing)?\b|\bjob\b/i, 'work']]
const kindOf = (s: string): SlotKind | null => KINDS.find(([r]) => r.test(s))?.[1] ?? null
const LEAD = /^(?:(?:please|okay|ok|so|now|well|and|then|also|plus|next|after that|hey|uh|um|yes|sure|the next one is)[, ]+)+/i
const ORDER = /^(?:(?:i (?:want|need|would like)(?: you)? to |i'd like to |can you |could you |let's )?(?:add|put|set up|create|make|save|enter|write down|note down|insert|include|here is|here's|this is)(?: up| in)?(?: me)? )?(?:to |in |into |on )?(?:my |the |our |this |a |an |new )*(?:(?:new|full|whole|complete|weekly|week|teaching|class|work|working|university|college|school|job|shift|lecture) )*(?:schedule|time ?table|routine|rota|roster|classes|lectures|lessons|shifts|week)(?: (?:for|of) (?:the |this |my )?(?:week|semester|term|classes|work))?(?: is| are| now| looks)?(?: as follows| like this)?(?:\s*[:,.-]\s*|\s+|$)(?:that )?/i
const FILL = /^(?:(?:i|we|you)(?:'ve|'ll|'m| have| will| am)?(?: also| always| usually| normally)?(?: got to| got| have to| have| teach| take| give| do| run| hold| work| attend| go to| start)?\b|there(?:'s| is| are)|(?:it|that)(?:'s| is)|my|the|a|an|another|one|of|is|are|starts?|for|with|on|at|in|from|to|and|then|also|add|put|called|named|every|each|week|weekly|have|teach|will be|about)\s+/i
const TAIL = /[\s,]*\b(?:is|are|starts?|begins?|runs?|on|at|in|from|every|each|and|then|also|will be|weekly|every week|to|for|it'?s|i have|i teach|that)$/i
function nameOf(raw: string, kind: SlotKind | null): { title: string; kind: SlotKind | null } {
  const work = /\b(?:i|we) (?:also )?(?:usually |normally )?work\b/i.test(raw), teach = /\bteach\b/i.test(raw)
  let s = raw.replace(/\b(?:in the |this )?(?:mornings?|afternoons?|evenings?)\b|\b(?:this|the|next|whole) (?:semester|term|trimester)\b|\bevery week\b|\bweekly\b|\bat night\b/gi, ' ').replace(/["“”():]/g, ' ').replace(/\s+/g, ' ').trim().replace(LEAD, ''), before = ''
  while (s !== before) { before = s; s = s.replace(FILL, '').replace(TAIL, '').replace(/^[\s,.-]+|[\s,.;-]+$/g, '') }
  if (/^(?:is|are|my|the|a|an|i|we|on|at|in|and|every|each|add|put|teach|have|it|to|for|from)$/i.test(s)) s = ''
  const k = kindOf(s) ?? (teach ? 'class' : work ? 'work' : null)
  const short = k === 'class' ? s.replace(/\s*\b(?:class(?:es)?|lectures?|lessons?|course)$/i, '').replace(/^(?:class(?:es)?|lectures?|lessons?)(?: (?:on|in|of|for|called))? /i, '').trim() : s
  const title = short.replace(/\bshifts$/i, 'shift') || (k ? SLOT_KINDS[k] : ''), named = title.replace(/\b(\p{Ll}{2,4})(?= ?\d{2,4}\b)/gu, (x) => x.toUpperCase())
  return { title: cap(k === 'work' && !s ? 'Work' : named).slice(0, 120), kind: k ?? kind }
}

const ACTIVITY = /\b(?:gym|work ?out|training|practice|football|cricket|swim\w*|run(?:ning)?|yoga|meetings?|call|stand-?up|prayer|jumu'?ah|lunch|dinner|break|commute|shopping|clean\w*|laundry|therapy|doctor|church|mosque|choir|date|party|family|kids|walk)\b/i
/** Reads a week as people say it: "On Monday physics from 9 to 11 in room B12 and maths at 2, on Tuesday a lab from 10 to 1". */
export function readSlots(raw: string, now = new Date()): { slots: SlotInput[]; half: Half[] } {
  let s = ` ${plainTimes(raw.trim()).replace(/\s*\n+\s*/g, ' ; ').replace(/\s+/g, ' ')} `, start: string | null = null, until: string | null = null
  s = s.replace(new RegExp(`,?\\s*\\b(?:until|till|up to|ending(?: on)?|ends(?: on)?|to)\\s+${DATE}`, 'gi'), (whole, ...m) => { const d = dateOf(m.slice(0, 7), now); if (!d) return whole; until = d; return ' ' })
    .replace(new RegExp(`,?\\s*\\b(?:starting(?: from| on)?|beginning(?: on)?|from|as of)\\s+${DATE}`, 'gi'), (whole, ...m) => { const d = dateOf(m.slice(0, 7), now); if (!d) return whole; start = d; return ' ' })
    .replace(/,?\s*\b(?:starting(?: from)?|beginning|from) next week\b/i, () => { start = addDays(toDay(now), 7 - week(now.getDay())); return ' ' })
    .replace(new RegExp(`,?\\s*\\bfor (?:the next )?(\\d{1,2}|${WORD}) weeks?\\b`, 'i'), (_, n) => { until = addDays(start ?? toDay(now), (NUMBER[String(n).toLowerCase()] ?? Number(n)) * 7 - 1); return ' ' })
  const general: SlotKind | null = /\b(?:class(?:es)?|lectures?|lessons?|teach(?:ing)?|courses?|time ?table|university|college|school)\b/i.test(s) ? 'class' : /\bshifts?\b|\bduty\b|\brota\b|\broster\b|\bwork schedule\b/i.test(s) ? 'shift' : /\bi (?:also )?work\b/i.test(s) ? 'work' : null
  s = s.trim().replace(LEAD, '').replace(ORDER, ' ').replace(new RegExp(`\\s*\\b(?:to|in|into) (?:my |the |our )?${PLAN}\\b`, 'gi'), ' ')
  // Every place, time and list of days becomes one mark, so that what is left are names.
  const places: string[] = [], times: { from: string; to: string }[] = [], days: number[][] = [], put = <V>(l: V[], v: V, c: string) => ` \u0001${c}${l.push(v) - 1}\u0002 `
  const late = (i: number, whole: string) => /^[^,;.\u0001]{0,24}\b(?:evening|night|afternoon)/i.test(whole.slice(i)) || /\b(?:evenings?|night|afternoons?)\b[^,;.]{0,20}$/i.test(whole.slice(0, i))
  /** Between ten and six at night, only where a night is spoken of. */
  const night = (i: number, whole: string) => /\b(?:nights?|overnight)\b/i.test(`${whole.slice(0, i).split(/[,;]/).at(-1)}${whole.slice(i).split(/[,;]/)[0]}`)
  s = s.replace(PLACE, (_, a, b, c) => put(places, cap((a ?? b ?? c).replace(/^the /i, '').replace(/\b([a-z]{1,3})(-?\d)/gi, (_x: string, l: string, n: string) => l.toUpperCase() + n)), 'P'))
  s = s.replace(DAYS_RANGE, (_, a, b) => { const x = dayOf(a), y = dayOf(b), l = [x]; while (l.at(-1) !== y && l.length < 7) l.push((l.at(-1)! + 1) % 7); return put(days, l, 'D') })
    .replace(DAYS_LIST, (m) => put(days, [...m.matchAll(new RegExp(`\\b${DAY}\\b`, 'gi'))].map((x) => dayOf(x[0])), 'D')).replace(DAYS_ALL, () => put(days, [0, 1, 2, 3, 4, 5, 6], 'D')).replace(DAYS_WORK, () => put(days, [1, 2, 3, 4, 5], 'D')).replace(DAYS_END, () => put(days, [6, 0], 'D'))
  s = s.replace(RANGE, (m, h1, m1, a1, h2, m2, a2, i: number, whole: string) => {
    const b = readings(Number(h2), Number(m2 ?? 0), a2), r = span(readings(Number(h1), Number(m1 ?? 0), a1), b, night(i, whole), late(i + m.length, whole) || late(i, whole))
    return r ? put(times, { from: clock(r[0]), to: clock(r[1]) }, 'T') : m
  }).replace(SINGLE, (m, _w, h1, m1, a1, h2, m2, a2, h3, m3, l, i: number, whole: string) => {
    const x = best(readings(Number(h1 ?? h2 ?? h3), Number(m1 ?? m2 ?? m3 ?? 0), a1 ?? a2), late(i + m.length, whole) || late(i, whole))
    return x === null ? m : put(times, { from: clock(x), to: length(l) ? clock((x + length(l)!) % 1440) : '' }, 'T')
  }).replace(new RegExp(`\u0002\\s*${LONG.replace(/\?$/, '')}`, 'gi'), (m) => m)
  const marks = (x: string, c: string) => [...x.matchAll(new RegExp(`\u0001${c}(\\d+)\u0002`, 'g'))].map((m) => Number(m[1])), words = (x: string) => x.replace(/\u0001[A-Z]\d+\u0002/g, ' ').replace(/\s+/g, ' ').trim()
  // One piece for each time.
  const pieces = s.split(/([,;.]\s+|\s+(?:and|then|also|plus)\s+)/i), chunks: { text: string; and: boolean }[] = []
  for (let i = 0; i < pieces.length; i += 2) {
    let rest = pieces[i]!, and = /and/i.test(pieces[i - 1] ?? '')
    for (;;) {
      const t = [...rest.matchAll(/\u0001T\d+\u0002/g)]
      if (t.length < 2) break
      const end = t[0]!.index + t[0]![0].length, gap = rest.slice(end, t[1]!.index), place = gap.match(/^\s*\u0001P\d+\u0002/)?.[0].length ?? 0
      chunks.push({ text: rest.slice(0, end + place), and }); rest = rest.slice(end + place); and = false
    }
    if (rest.trim()) chunks.push({ text: rest, and })
  }
  const slots: SlotInput[] = [], half: Half[] = []
  // What is taught needs no word for it, a visit to the gym is no class.
  const known = (k: SlotKind | null, title: string): SlotKind => k ?? general ?? (ACTIVITY.test(title) ? 'other' : 'class')
  let on: number[] = [], name = '', last = '', lastKind: SlotKind | null = null, room = ''
  for (const c of chunks) {
    const d = marks(c.text, 'D').flatMap((i) => days[i]!), t = marks(c.text, 'T').map((i) => times[i]!)[0], p = marks(c.text, 'P').map((i) => places[i]!)[0] ?? '', w = nameOf(words(c.text), null)
    const own = w.title && !(w.title === 'Class' && last && c.and === false && !d.length) ? w.title : ''
    if (!t) {
      if (own) {
        // "Research" and "development" are one name, "maths on Monday" without a time is half of one.
        if (d.length) half.push({ title: name && c.and ? `${name} and ${own}` : own, kind: known(w.kind, own), days: d, from: null, to: null, place: p, start, until })
        name = name && c.and ? `${name} and ${own.charAt(0).toLowerCase()}${own.slice(1)}` : own; if (p) room = p; if (w.kind) lastKind = w.kind
      } else if (p && slots.length && !d.length) { for (let i = slots.length - 1; i >= 0 && slots[i]!.title === last && !slots[i]!.place; i--) slots[i]!.place = p }
      if (d.length) on = d
      continue
    }
    if (d.length) on = d
    const title = own ? (name && c.and && !half.some((x) => x.title === name) ? `${name} and ${own.charAt(0).toLowerCase()}${own.slice(1)}` : own) : name || last || '', kind = known(w.kind ?? (own ? null : lastKind), title)
    const at = half.findIndex((x) => x.title === title); if (at >= 0) { const [h] = half.splice(at, 1); if (!d.length) on = h!.days }
    const from = t.from, to = t.to || clock((Number(from.slice(0, 2)) * 60 + Number(from.slice(3)) + 60) % 1440), x = { title: title || (w.kind || lastKind || general ? SLOT_KINDS[kind] : ''), kind, days: [...new Set(on)], place: p || room, start, until }
    if (!x.days.length || !x.title || (!t.to && (kind === 'shift' || kind === 'work'))) half.push({ ...x, from, to: t.to || null }); else slots.push({ ...x, from, to })
    last = x.title; lastKind = kind; name = ''; room = ''
  }
  // Days said once at the end belong to all before them: "physics at 9 and maths at 11 every Monday".
  if (on.length) for (let i = half.length - 1; i >= 0; i--) { const h = half[i]!; if (!h.days.length && h.from && h.to !== undefined && h.title && (h.to || !['shift', 'work'].includes(h.kind))) { half.splice(i, 1); slots.unshift({ ...h, days: on, from: h.from, to: h.to ?? clock((Number(h.from.slice(0, 2)) * 60 + Number(h.from.slice(3)) + 60) % 1440) }) } }
  if (!slots.length && name && !half.length) half.push({ title: name, kind: known(lastKind, name), days: on, from: null, to: null, place: room, start, until })
  return { slots, half }
}

const WEEKLY = new RegExp(`\\b(?:every|each)\\s+(?:${DAY}|week|day|week ?day|week ?end)\\b|\\b(?:sun|mon|tues|wednes|thurs|fri|satur)days\\b|\\bweekly\\b|\\bweek ?days\\b|\\b${DAY}\\s*(?:to|through|-)\\s*${DAY}\\b|\\b${DAY}(?:,| and|,? and) ${DAY}\\b`, 'i')
const OTHER = /^(?:remind|open|send|play|call|email|message|tell|read|show|turn|move|cancel|delete|remove|start|stop|when|what|which|how|where|who|do|does|did|is|are|am|if|whenever|rename|change|reschedule|search|find|wake|set (?:a |an )?(?:alarm|timer|reminder))\b/i
/** Whether a sentence tells what comes back every week: "I teach physics every Monday from 9 to 10:30". */
export function isSchedule(raw: string): boolean {
  const s = raw.trim().replace(LEAD, '')
  if (OTHER.test(s) || /\b(?:remind me|web ?page|tracker|dashboard|platform|page|folder|automation|wake me|brief(?:ing)?|meeting with)\b/i.test(s)) return false
  if (new RegExp(`^(?:i (?:want|need|would like)(?: you)? to |i'd like to |can you |could you |let's )?(?:add|put|set up|create|make|save|enter|here is|here's|this is|write down)(?: up| in)?(?: me)? (?:to |in |into )?(?:my |the |our |a |new )*${PLAN}\\b`, 'i').test(s) || (new RegExp(`^(?:my|our) ${PLAN} (?:is|looks)\\b`, 'i').test(s) && new RegExp(`\\b${DAY}\\b`, 'i').test(s))) return true
  if (new RegExp(`\\b(?:to|in|into) (?:my |the )?${PLAN}\\b`, 'i').test(s) && new RegExp(DAY, 'i').test(s)) return true
  if (/^(?:my|our|this is my|here is my) (?:(?:usual|normal|typical|whole|working|teaching|work) )*week\b/i.test(s) && readSlots(s).slots.length) return true
  const day = new RegExp(`\\b${DAY}\\b`, 'i').test(s) || WEEKLY.test(s), time = /\d/.test(plainTimes(s))
  if (!day) return false
  // What somebody teaches comes back by itself, everything else has to say so.
  if (/\b(?:i|we) (?:also )?teach\b/i.test(s)) return true
  if (new RegExp(`^(?:my|our) ${THING} (?:is|are)\\b`, 'i').test(s)) return true
  if (/\bshifts?\b|\bon duty\b|\boffice hours?\b/i.test(s) && time) return WEEKLY.test(s) || /\bmy\b/i.test(s) || readSlots(s).slots.length > 1
  if (new RegExp(`\\b${THING}\\b`, 'i').test(s)) return WEEKLY.test(s) || readSlots(s).slots.length > 1
  // "I work from Monday to Friday" sets the working hours of the calendar. With a place or different days it is a schedule.
  if (/\bi (?:also )?work\b/i.test(s) && time) { const r = readSlots(s).slots; return r.length > 1 || r.some((x) => x.place) }
  return false
}
/** " in room B12", " at the city hospital" as it is said. */
export const sayPlace = (p: string) => (!p ? '' : /^online$/i.test(p) ? ' online' : ` in ${/^(?:lecture |seminar |exam )?(?:room|hall|theatre|lab|building|block|ward)\b/i.test(p) && /\d|\b[A-Z]$/.test(p) ? p.charAt(0).toLowerCase() + p.slice(1) : /\d/.test(p) ? p : /^(?:room|hall|theatre|lab\w*|building|campus|library|office|gym|clinic|studio|shop|store|hospital|ward|branch|auditorium|classroom|lecture|main|seminar|computer|city|central|science|exam|general|big|small|new|old)\b/i.test(p) ? `the ${p.charAt(0).toLowerCase()}${p.slice(1)}` : p}`)
export const saySlot = (x: { title: string; days: number[]; from: string; to: string; place: string }, clockOf: (t: string) => string) => `${x.title} ${/^every/.test(sayDays(x.days)) ? '' : 'on '}${sayDays(x.days)} from ${clockOf(x.from)} to ${clockOf(x.to)}${sayPlace(x.place)}`
/** The first date on which it happens. */
export const firstDate = (day: number, from: string) => addDays(from, (day - fromDay(from).getDay() + 7) % 7)

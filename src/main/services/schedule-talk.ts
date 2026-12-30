import { named, namedDay, readWhen, saidTime } from '@shared/assistant'
import { at, type CalEvent } from '@shared/calendar'
import { addDays, dayLabel, fromDay, timeLabel, toDay, toTime } from '@shared/dates'
import { DAY_NAMES, isSchedule, PLAN, plainTimes, readSlots, sayDays, sayPlace, saySlot, THING, type Half, type Slot, type SlotInput } from '@shared/schedule'
import type { Parts, Plan } from './assistant'
import type { ExtrasHost } from './extras'
import { slotInput, type Off } from './schedule'

type Args = Record<string, unknown>
const quoted = (s: string) => `"${s}"`, cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), low = (s: string) => s.toLowerCase()
const listed = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? ''), some = (n: number) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n)
const place = sayPlace
const DAY = '(?:(?:this|next|on|coming) )*(?:sun|mon|tues|wednes|thurs|fri|satur)day', WHEN = `(?:today|tonight|tomorrow|the day after tomorrow|(?:this|next|the|the whole|the rest of the) week|this (?:morning|afternoon|evening)|${DAY})`
const LEAD = /^(?:(?:please|okay|ok|so|now|well|and|hey|can you|could you|i want you to|i want to|i need to)[, ]+)+/i
const bare = (s: string) => s.trim().replace(/^(?:all |of |my |the |our |a |an )+/i, '').replace(new RegExp(`(?:^|\\s+)${THING}$`, 'i'), '').trim()
const EMPTY = 'Your weekly schedule is still empty. Tell me your week, for example: "I teach physics every Monday from 9 to 10:30 in room B12".'

/** The weekly schedule by talking: telling it, asking about it, days off and changes. */
export class ScheduleTalk {
  constructor(private p: Parts, private h: Pick<ExtrasHost, 'now' | 'signal' | 'tell'>) {}
  static TOOLS = ['schedule']
  /** The assistant has just asked for the week, or for the missing time of one entry. */
  private asked: { what: 'week' | 'more' | 'half'; half?: Half; at: number } | null = null
  private get all() { if (!this.p.schedule) throw new Error('That is not available here'); return this.p.schedule }
  private get today() { return toDay(this.h.now()) }
  private ask(what: 'week' | 'more' | 'half', half?: Half) { this.asked = { what, half, at: this.h.now().getTime() } }
  /** Something else was said, so the question is over. */
  over() { this.asked = null }

  /** Entries by name. "Physics on Monday" means only that one. */
  private find(said: string): Slot[] {
    const l = this.p.schedule?.list() ?? [], days = [0, 1, 2, 3, 4, 5, 6].filter((d) => new RegExp(`\\b${DAY_NAMES[d]}s?\\b`, 'i').test(said)), what = bare(said.replace(new RegExp(`\\s*\\b(?:on |from |every |each )*(?:${DAY_NAMES.join('|')})s?\\b`, 'gi'), '').replace(/\s*\b(?:today|tomorrow|this week|next week|every week)\b/gi, ''))
    const on = days.length ? l.filter((x) => days.includes(x.day)) : l
    if (!what) { const kind = said.match(new RegExp(`\\b${THING}\\b`, 'i'))?.[0] ?? ''; return on.filter((x) => this.like(x, kind)) }
    const exact = on.filter((x) => low(x.title) === low(what)), names = [...new Set(on.map((x) => x.title))].map((title) => ({ title }))
    const hits = exact.length ? [] : named(what, names, (x) => x.title)
    return exact.length ? exact : hits.length === 1 ? on.filter((x) => x.title === hits[0]!.title) : []
  }
  private like(x: { kind?: string; slot?: string }, word: string) {
    const k = x.kind ?? x.slot
    return !word || (/shift|dut/i.test(word) ? k === 'shift' : /office/i.test(word) ? k === 'hours' : /\blabs?\b/i.test(word) ? k === 'lab' : /tutorial|seminar/i.test(word) ? k === 'tutorial' : ['class', 'lab', 'tutorial'].includes(k!))
  }
  /** "Next week", "from 5 to 12 January", "on Friday". */
  private range(raw: string): { from: string; to: string; say: string } | null {
    const s = raw.trim().replace(/^(?:on|for|in|during) /i, ''), today = this.today, monday = addDays(today, -((fromDay(today).getDay() + 6) % 7)), day = (x: string) => { const w = readWhen(x, this.h.now()); return w?.day ?? null }
    if (/^next week$/i.test(s)) return { from: addDays(monday, 7), to: addDays(monday, 13), say: 'next week' }
    if (/^(?:this week|the week|the whole week|the rest of the week)$/i.test(s)) return { from: today, to: addDays(monday, 6), say: 'this week' }
    const m = s.match(/^(?:from |between )?(.+?) (?:to|until|till|and|through) (.+)$/i)
    if (m) {
      const month = m[2]!.match(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i)?.[0], a = day(/^\d{1,2}(?:st|nd|rd|th)?$/.test(m[1]!) && month ? `${m[1]} ${month}` : m[1]!), b = day(/^\d{1,2}(?:st|nd|rd|th)?$/.test(m[2]!) ? `${m[2]} ${m[1]!.match(/[a-z]{3,}/i)?.[0] ?? ''}` : m[2]!)
      if (a && b) { const to = b < a && !month ? addDays(b, 7) : b; return { from: a, to, say: `from ${this.day(a)} to ${this.day(to)}` } }
    }
    const until = s.match(/^(?:until|till) (.+)$/i), u = until && day(until[1]!)
    if (u) return { from: today, to: u, say: `until ${this.day(u)}` }
    const d = namedDay(s) ? day(s) : null
    return d ? { from: d, to: d, say: this.onDay(d) } : null
  }
  /** "On Monday", "tomorrow". */
  private onDay(d: string) { const x = this.day(d); return /^(?:today|tomorrow|yesterday)$/.test(x) ? x : `on ${x}` }
  private day(d: string) { return dayLabel(d, this.today).replace(/^(Today|Tomorrow|Yesterday)$/, low) }

  /** What a sentence means for the weekly schedule, or null when it is not about it. */
  read(raw: string): { tool: 'schedule'; args: Args } | null {
    if (!this.p.schedule) return null
    const s = raw.trim().replace(/’/g, "'").replace(/[.!?]+$/, '').replace(LEAD, ''), cmd = (args: Args) => ({ tool: 'schedule' as const, args }), asked = this.asked && this.h.now().getTime() - this.asked.at < 10 * 60_000 ? this.asked : null
    const no = /^(?:no|nothing|cancel|stop|never ?mind|forget it|later|that's (?:all|it))\b/i.test(s), other = /^(?:remind|open|send|play|call|email|show|what|when|how|which|where|who|delete|remove|set)\b/i.test(s)
    if (asked && !no && !other) {
      if (asked.what === 'half' && asked.half) { const got = this.fill(asked.half, s); if (got) return cmd({ do: 'add', slots: [got] }) }
      const fresh = asked.what === 'more' ? /^(?:and |also |then |next )*(?:on |every |each )*(?:sun|mon|tues|wednes|thurs|fri|satur)days?\b/i.test(s) : true
      if (asked.what !== 'half' && fresh) { const r = readSlots(s, this.h.now()); if (r.slots.length) return cmd({ do: 'add', text: s }) }
    }
    if (isSchedule(s)) { const r = readSlots(s, this.h.now()); return cmd(r.slots.length || r.half.length || /\d/.test(s) ? { do: 'add', text: s } : { do: 'ask' }) }
    let m: RegExpMatchArray | null
    const have = this.p.schedule.list().length > 0, about = new RegExp(`\\b(?:${THING}|teach)\\b`, 'i').test(s), when = s.match(new RegExp(`\\b${WHEN}\\b(?!.*\\b${WHEN}\\b)`, 'i'))?.[0] ?? '', exam = /\b(?:exam|assignment|homework|notes?|marks?|grades?|students?|page|tracker|meeting)\b/i.test(s)
    // Looking at it
    if (new RegExp(`^(?:open|show|show me|see|go to|take me to|bring up)(?: me)? (?:my |the )?${PLAN}$`, 'i').test(s) && (have || /week|class|time ?table|teach|shift|rota|roster|lecture/i.test(s))) return cmd({ do: 'open' })
    if (have && new RegExp(`^(?:what(?:'s| is)|read(?: me| out)?|tell me|give me|what does)(?: me)? (?:my |the )?(?:(?:weekly|week|class|teaching|full|whole) )*(?:schedule|time ?table)(?: look like)?(?: (?:for |of )?(?:the|this|next|my) week)?$`, 'i').test(s) && /week|class|teach|time ?table/i.test(s)) return cmd({ do: 'week', when: /next week/i.test(s) ? 'next week' : 'this week' })
    // "Cancel my physics class tomorrow", "no classes next week", "I am on leave from 5 to 12 January"
    if (have && ((m = s.match(new RegExp(`^(?:(?:there (?:is|are|will be)|i (?:have|'ve got|will have)|we have) )?no (?:more )?(${THING}|school|university|college|work) (.+)$`, 'i'))) || (m = s.match(/^(?:i(?:'m| am| will be)|i'll be) ()(?:off|away|sick|ill|on (?:leave|holiday|vacation)|not (?:working|teaching)|out)(?: work)? (.+)$/i)) || (m = s.match(/^(?:i (?:have|am taking|take)|i'm taking|it(?:'s| is)|there(?:'s| is))(?: a)? ()(?:holiday|break|vacation|leave|day off|days off|week off)(?: on| from)? (.+)$/i)))) { const r = this.range(m[2]!), unsure = /\b(?:sick|ill|away|out)\b/i.test(s); if (r && (!unsure || this.any(r))) return cmd({ do: 'off', ...(unsure && { ask: true }), what: /^(?:school|university|college|work)?$/i.test(m[1]!) ? '' : m[1], when: m[2] }) }
    if (have && (m = s.match(/^(?:cancel|skip|drop|call off|take off) (.+)$/i) ?? s.match(/^(.+?) (?:is|are|was|has been|have been) (?:cancel+ed|called off|off|not happening)(?: (.+))?$/i)) && !exam) {
      const text = `${m[1]!}${m[2] ? ` ${m[2]}` : ''}`, w = text.match(new RegExp(`^(.*?)\\s*(?:\\b(?:on |for |from )?)?((?:from |between |until )?${WHEN}(?: (?:to|until|till|and) .+)?|(?:from |on |between )?\\d{1,2}(?:st|nd|rd|th)? .+)$`, 'i')), what = (w ? w[1]! : text).replace(/\s+(?:on|for|from)$/i, ''), l = this.find(what), all = /\b(?:all|everything|every class|every shift)\b/i.test(what) || !bare(what)
      if (new RegExp(`^(?:my |the )?next ${THING}$`, 'i').test(text)) return cmd({ do: 'off', what: '', when: 'next' })
      if (l.length || (all && about)) {
        if (w && this.range(w[2]!)) return cmd({ do: 'off', what, when: w[2] })
        if (!w && l.length && new RegExp(`\\b${THING}\\b`, 'i').test(what) && bare(what)) return cmd({ do: 'off', what, when: 'next' })
      }
    }
    if (have && (m = s.match(new RegExp(`^(?:clear|delete|remove|empty|erase) (?:my |the |all of )*(?:(?:whole|entire|full|complete) )?${PLAN}$`, 'i')))) return cmd({ do: 'remove', what: 'all' })
    if (have && (m = s.match(new RegExp(`^(?:delete|remove|take) (.+?)(?: (?:from|off|out of) (?:my |the )?${PLAN})?$`, 'i'))) && !exam && (new RegExp(`\\b(?:${THING}|${PLAN})\\b`, 'i').test(s)) && this.find(m[1]!).length && !new RegExp(`\\b(?:today|tomorrow|week)\\b`, 'i').test(m[1]!)) return cmd({ do: 'remove', what: m[1] })
    // "Move my physics class on Monday to 3 pm", "physics is now at 3 every Monday"
    if (have && ((m = s.match(/^(?:move|shift|reschedule|change|postpone) (.+?) (?:to|until) (.+)$/i)) || (m = s.match(/^(.+?) (?:is|are|starts?) (?:now|from now on) (?:at |on |from )?(.+)$/i))) && !exam && (namedDay(m[2]!) || saidTime(m[2]!)) && !/^(?:the )?(?:room|place)\b/i.test(m[1]!) && (about || this.find(m[1]!).some((x) => low(x.title) === low(bare(m![1]!.replace(new RegExp(`\\s*\\b(?:on |from )?${DAY}s?\\b`, 'i'), '')))))) {
      if (this.find(m[1]!).length && !/\b(?:in|to) (?:room|hall)\b/i.test(m[2]!)) return cmd({ do: 'move', what: m[1], when: m[2], always: /\b(?:every|always|from now on|now|permanently|each)\b/i.test(s) })
    }
    if (have && ((m = s.match(/^(?:change|set|move) the (?:room|place)(?: of| for) (.+?) to (.+)$/i)) || (m = s.match(/^(?:move )?(.+?) (?:is|are|has moved|moved|to)(?: now)? (?:in |to |in )?((?:the )?(?:room|hall|lab|building|lecture hall) \S.{0,30}?|online)(?: now| from now on)?$/i))) && this.find(m[1]!).length) return cmd({ do: 'room', what: m[1], place: m[2]!.replace(/^the /i, '') })
    // Questions
    if (exam || !/^(?:what|which|how many|when|where|do|does|is|are|have|any|tell me|read|show|list|give me|am)\b/i.test(s)) return null
    if (about && (m = s.match(new RegExp(`\\bnext (${THING})\\b`, 'i')))) return cmd({ do: 'next', what: m[1] })
    if (have && (/^(?:when|what time) (?:do i|am i|will i be|does my day) (?:finish|done|end|free|stop|get off)(?: (?:work|teaching|classes))?(?: (?:today|tomorrow|on \w+day))?$/i.test(s) || (about && /\b(?:last|first)\b/i.test(s) && !/\bweek\b/i.test(s)))) return cmd({ do: 'edge', first: /\bfirst\b/i.test(s), when: when || 'today' })
    if (have && ((m = s.match(/^(?:when|what time|what days?|which days?|where)(?: do i| do we| is| are)(?: teach| have| my| the)* (.+?)(?: (?:class|lecture|again))?$/i)) && this.find(m[1]!).length)) return cmd({ do: 'find', what: m[1] })
    if (about && (/^(?:what|which|how many|do i|have i|are there|is there|any|list|tell me|read|show)\b/i.test(s)) && (when || new RegExp(`^(?:what|which|how many|do i have|have i got|show me|list|tell me|read)(?: me)?(?: (?:my|all|any|the))*(?: ${THING})?(?: (?:do|am) i (?:have|teach|got|teaching))?$`, 'i').test(s))) return cmd(!when && /\b(?:teach|which|list|all)\b/i.test(s) ? { do: 'all' } : /week/i.test(when) ? { do: 'week', when, what: s.match(new RegExp(`\\b${THING}\\b`, 'i'))?.[0] ?? '' } : { do: 'day', what: s.match(new RegExp(`\\b${THING}\\b`, 'i'))?.[0] ?? '', when: when || 'today' })
    return null
  }
  /** "From 9 to 10:30" after "At what time is Physics on Monday?" */
  private fill(h: Half, said: string): SlotInput | null {
    if (!h.title) { const title = said.replace(/^(?:it(?:'s| is)(?: called)?|call it|that(?:'s| is)|the name is) /i, '').trim(); return title && title.length < 60 && h.days.length && h.from ? { ...h, title: cap(title), from: h.from, to: h.to ?? readSlots(`X on Monday at ${h.from}`, this.h.now()).slots[0]!.to } : null }
    // "I have to see the dentist at 9" is no answer to the question when physics is.
    if (plainTimes(said).replace(/\b(?:in|at) (?:the )?(?:room|hall|lab|building|lecture hall) ?\S*/gi, '').replace(new RegExp(`\\b(?:${DAY_NAMES.join('s?|')}s?|weekdays?|it|its|it's|is|at|from|to|till|until|and|the|on|in|every|each|day|morning|afternoon|evening|night|for|an?|half|hours?|minutes?|am|pm|starts?|ends?|online|about|room|[a-z]?\\d[\\d:]*|one|two|three|four)\\b`, 'gi'), '').replace(/[^\p{L}]/gu, '').length > 3) return null
    const day = h.days.length ? `on ${h.days.map((d) => DAY_NAMES[d]).join(' and ')}` : '', name = h.title || 'Class', s = plainTimes(said.replace(/^(?:it(?:'s| is)|at|that(?:'s| is)) /i, (x) => (/^at/i.test(x) ? 'at ' : '')))
    const line = h.from && !h.to ? `${name} ${day} from ${h.from} to ${s.replace(/^(?:until|till|to|at) /i, '')}` : h.from ? `${name} ${/day/i.test(s) ? s : `on ${s}`} from ${h.from}${h.to ? ` to ${h.to}` : ''}` : `${name} ${day} ${/^(?:from|at|between|on|every)\b/i.test(s) ? s : /^\d{1,2}(?::\d\d)?\s*(?:am|pm)?$/i.test(s.trim()) ? `at ${s}` : s}`, r = readSlots(line, this.h.now()).slots
    return r.length === 1 ? { ...r[0]!, title: h.title || r[0]!.title, kind: h.kind, place: r[0]!.place || h.place, start: h.start, until: h.until ?? r[0]!.until } : null
  }

  private question(h: Half) { return !h.title ? 'What is it called?' : !h.days.length ? `On which days is ${h.title}?` : !h.from ? `At what time is ${h.title} on ${sayDays(h.days)}?` : `Until what time is ${h.title} on ${sayDays(h.days)}?` }
  async plan(raw: Args): Promise<Plan> {
    const all = this.all, what = String(raw.what ?? '').trim(), when = String(raw.when ?? '').trim()
    switch (String(raw.do ?? 'day')) {
      case 'ask': return this.h.tell(() => (this.ask('week'), 'Gladly. Tell me your week in your own words, for example: "On Monday I teach physics from 9 to 11 in room B12 and maths at 2, on Tuesday a lab from 10 to 1."'))
      case 'add': {
        const text = String(raw.text ?? ''), read = Array.isArray(raw.slots) ? { slots: raw.slots.map((x) => slotInput.parse(x)), half: [] as Half[] } : readSlots(text, this.h.now())
        let { slots } = read, guessed = false
        if (!slots.length && (read.half[0]?.title || (read.half[0]?.days.length && read.half[0].from)) && text.split(/\s+/).length < 14) { this.ask('half', read.half[0]); throw new Error(this.question(read.half[0])) }
        if (!slots.length && text) {
          slots = (await this.p.ai.readSchedule(text).catch(() => { this.h.signal().throwIfAborted(); return [] as SlotInput[] })).filter((x) => slotInput.safeParse(x).success); guessed = true
          if (!slots.length) { this.ask('week'); throw new Error('I did not get the days and times. Say it like this: "Physics on Monday from 9 to 11, and maths on Tuesday at 2".') }
        }
        const lines = slots.map((x) => saySlot(x, timeLabel)), told = lines.length > 5 ? `${lines.slice(0, 5).join('. ')}. And ${lines.length - 5} more` : lines.join('. ')
        return { args: { do: 'add', slots }, ask_first: guessed, ask: `Add to your weekly schedule: ${told}`, said: `Added to your weekly schedule: ${told}`, run: async () => {
          const before = all.list(), ids = slots.flatMap((x) => all.add(x)), now = all.list(), clash = now.filter((x) => ids.includes(x.id)).flatMap((x) => now.filter((y) => y.id !== x.id && y.day === x.day && x.kind !== 'work' && y.kind !== 'work' && y.from < x.to && y.to > x.from && y.to > y.from && x.to > x.from).map((y) => ({ x, y }))).slice(0, 1)
          const half = read.half.find((h) => h.title)
          if (half) this.ask('half', half); else this.ask('more')
          return { undo: { do: 'slotsGone', args: [ids] }, go: before.length || !ids.length ? undefined : { page: 'schedule' }, say: `${ids.length ? `Added to your weekly schedule: ${told}` : 'That is already in your schedule'}.${clash[0] ? ` ${clash[0].x.title} and ${clash[0].y.title} overlap on ${DAY_NAMES[clash[0].x.day]}.` : ''}${half ? ` ${this.question(half)}` : ''}`.replace(/\.$/, '') }
        } }
      }
      case 'open': return { ask: 'Open your weekly schedule', said: 'Opened your weekly schedule', run: async () => ({ go: { page: 'schedule' } }) }
      case 'day': return this.h.tell(() => { if (!all.list().length) return EMPTY; const r = this.range(when || 'today'); return r && r.from !== r.to ? this.week(r.from, r.to, r.say) : this.say(r?.from ?? this.today, what) })
      case 'week': return this.h.tell(() => { if (!all.list().length) return EMPTY; const r = this.range(when || 'this week') ?? this.range('this week')!; return this.week(r.from, r.to, r.say, what) })
      case 'all': return this.h.tell(() => { const l = this.grouped(all.list()); return l.length ? `In your week: ${l.slice(0, 12).map((x) => saySlot(x, timeLabel)).join('. ')}.${l.length > 12 ? ` And ${l.length - 12} more.` : ''}` : EMPTY })
      case 'next': return this.h.tell(() => { if (!all.list().length) return EMPTY; const e = this.next(what); return e ? `Your next ${low(what || 'class').replace(/(?<=ss)es$|(?<!s)s$/, '')} is ${e.title}, ${this.onDay(toDay(new Date(e.start)))} at ${timeLabel(toTime(new Date(e.start)))}${place(e.location)}.${this.until(e)}` : 'Nothing is planned in the next two weeks.' })
      case 'edge': return this.h.tell(() => {
        const d = this.range(when || 'today')?.from ?? this.today, l = all.on(d)
        if (!l.length) return `You have nothing in your schedule ${this.onDay(d)}.`
        if (raw.first) return `Your first one ${this.onDay(d)} is ${l[0]!.title} at ${timeLabel(toTime(new Date(l[0]!.start)))}${place(l[0]!.location)}.`
        const last = [...l].sort((a, b) => a.end.localeCompare(b.end)).at(-1)!
        return `You finish ${this.onDay(d)} at ${timeLabel(toTime(new Date(last.end)))}, with ${last.title}.`
      })
      case 'find': return this.h.tell(() => { const l = this.find(what); if (!l.length) return all.list().length ? `I could not find ${quoted(what)} in your schedule.` : EMPTY; return `${l[0]!.title} is ${listed(this.grouped(l).map((x) => saySlot(x, timeLabel).slice(x.title.length + 1)))}.` })
      case 'off': return this.off(what, when, raw.ask === true)
      case 'remove': {
        const l = /^(?:all|everything)$/i.test(what) ? all.list() : this.find(what)
        if (!l.length) throw new Error(`I could not find ${quoted(what)} in your schedule.`)
        const say = /^(?:all|everything)$/i.test(what) ? `everything in your weekly schedule, ${l.length} ${l.length === 1 ? 'entry' : 'entries'}` : `${this.grouped(l).map((x) => saySlot(x, timeLabel)).join(' and ')}, for every week`
        return { ask_first: true, args: raw, ask: `Remove ${say}`, said: `Removed ${say}`, run: async () => { for (const x of l) all.remove(x.id); return { undo: { do: 'slotsBack', args: [l.map((x) => x.id)] } } } }
      }
      case 'room': {
        const l = this.find(what), to = cap(String(raw.place ?? '').trim())
        if (!l.length || !to) throw new Error(`I could not find ${quoted(what)} in your schedule.`)
        return { args: raw, ask: `Change the place of ${l[0]!.title} to ${to}`, said: `${l[0]!.title} is now${place(to)}`, run: async () => { for (const x of l) all.save({ ...x, place: to }); return { undo: { do: 'slots', args: [l] } } } }
      }
      case 'move': return this.move(what, when, raw.always === true)
      default: throw new Error('I did not understand what to do with your schedule.')
    }
  }
  private any(r: { from: string; to: string }) { for (let d = r.from, i = 0; d <= r.to && i < 370; d = addDays(d, 1), i++) if (this.all.on(d).length) return true; return false }
  private off(what: string, when: string, sure = false): Plan {
    const all = this.all, kind = what.match(new RegExp(`\\b${THING}\\b`, 'i'))?.[0] ?? '', every = !bare(what), list = every ? all.list().filter((x) => this.like(x, /class|lecture|lesson/i.test(kind) || !kind ? '' : kind)) : this.find(what)
    if (!list.length) throw new Error(all.list().length ? `I could not find ${quoted(what)} in your schedule.` : EMPTY)
    let r = this.range(when)
    // Only "my next class" and one class by its name mean the next date. Otherwise the day has to be said.
    if (!r && !/^next$/i.test(when)) throw new Error(`On which day${when ? `? I did not understand ${quoted(when)}.` : '?'}`)
    if (!r) { const e = this.next('', list.map((x) => x.id)); if (!e) throw new Error('On which day?'); const d = toDay(new Date(e.start)); r = { from: d, to: d, say: this.onDay(d) }; if (every) list.splice(0, list.length, ...list.filter((x) => e.id.startsWith(x.id))) }
    const ids = new Set(list.map((x) => x.id)), hit: CalEvent[] = []
    for (let d = r.from, i = 0; d <= r.to && i < 370; d = addDays(d, 1), i++) hit.push(...all.on(d).filter((e) => ids.has(e.id.split('@')[0]!)))
    if (!hit.length) throw new Error(`${every ? 'Nothing in your schedule' : list[0]!.title} is ${every ? '' : 'not '}planned ${r.say}.`)
    const names = [...new Set(hit.map((e) => e.title))], say = `${hit.length > 3 ? `${hit.length} entries` : listed(names)} ${r.say}`
    return { ask_first: sure, args: { do: 'off', what, when }, ask: `Take ${say} out of your schedule`, said: `Took ${say} out of your schedule`, run: async () => { const off: Off = all.off(r!.from, r!.to, [...ids]); return { undo: { do: 'slotsOn', args: [off] } } } }
  }
  private move(what: string, when: string, always: boolean): Plan {
    const all = this.all, l = this.find(what)
    if (!l.length) throw new Error(`I could not find ${quoted(what)} in your schedule.`)
    const said = plainTimes(when), r = readSlots(`X on ${DAY_NAMES[l[0]!.day]} ${/^(?:from|at|between|on|every)\b/i.test(said) ? said : /^\d/.test(said) && !/ (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(said) ? (/\d\s*(?:to|until|-)\s*\d/.test(said) ? `from ${said}` : `at ${said}`) : said}`, this.h.now()).slots[0], newDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => new RegExp(`\\b${DAY_NAMES[d]}s?\\b`, 'i').test(said))
    const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), clock = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`, long = (x: Slot) => (minutes(x.to) - minutes(x.from) + 1440) % 1440, timed = /\d/.test(said) && !!r, range = /\d\s*(?:am|pm)?\s*(?:to|until|till|-)\s*\d/i.test(said)
    if (always) {
      if (l.length > 1 && newDays.length) throw new Error(`${l[0]!.title} is on ${sayDays(l.map((x) => x.day))}. Say which day should move, for example "move ${l[0]!.title} on ${DAY_NAMES[l[0]!.day]} to ${DAY_NAMES[newDays[0]!]} every week".`)
      const to = l.map((x) => ({ ...x, day: newDays[0] ?? x.day, ...(timed && { from: r!.from, to: range ? r!.to : clock(minutes(r!.from) + long(x)) }) }))
      return { args: { do: 'move', what, when, always }, ask: `Change ${saySlot({ ...to[0]!, days: to.map((x) => x.day) }, timeLabel)}, every week`, said: `From now on ${saySlot({ ...to[0]!, days: to.map((x) => x.day) }, timeLabel)}`, run: async () => { for (const x of to) all.save(x); return { undo: { do: 'slots', args: [l] } } } }
    }
    const e = this.next('', l.map((x) => x.id))
    if (!e) throw new Error(`${l[0]!.title} is not planned in the next weeks.`)
    const w = readWhen(said.replace(/^at /i, '').replace(/^(\d{1,2})$/, 'at $1'), this.h.now()), d = namedDay(said) && w ? w.day : toDay(new Date(e.start)), from = timed ? r!.from : toTime(new Date(e.start)), s = at(d, from), end = new Date(s.getTime() + Date.parse(e.end) - Date.parse(e.start))
    if (s <= this.h.now()) throw new Error(`${cap(this.day(d))} at ${timeLabel(from)} has already passed.`)
    const clash = this.p.calStore.conflicts(s.toISOString(), end.toISOString(), e.id), old = toDay(new Date(e.start)), was = `${e.title} ${this.onDay(old)}`, goal = `${d === old ? '' : `${this.day(d)} at `}${timeLabel(from)}`
    return { args: { do: 'move', what, when }, ask: `Move ${was} to ${goal}, only this time`, said: `Moved ${was} to ${goal}, only this time${clash.length ? `. It overlaps with ${clash[0]}` : ''}`, run: async () => {
      const [sid] = e.id.split('@'), fresh = this.p.calStore.detach({ calendarId: e.calendarId, title: e.title, start: s.toISOString(), end: end.toISOString(), allDay: false, repeat: 'none', repeatUntil: null, location: e.location, about: e.about, busy: e.busy, guests: [], personIds: [], meet: false, notify: false }, e.id)
      return { ref: { kind: 'event', id: fresh, title: e.title }, undo: { do: 'slotMoved', args: [fresh, sid, toDay(new Date(e.start))] } }
    } }
  }

  private next(what: string, only?: string[], from = this.today): CalEvent | null {
    for (let i = 0; i < 15; i++) { const e = this.all.on(addDays(from, i)).find((x) => Date.parse(x.start) > this.h.now().getTime() && (only ? only.includes(x.id.split('@')[0]!) : this.like(x, what))); if (e) return e }
    return null
  }
  /** How long until it starts, when that is soon. */
  private until(e: CalEvent) { const m = Math.round((Date.parse(e.start) - this.h.now().getTime()) / 60_000); return m <= 90 ? ` That is in ${m === 1 ? 'a minute' : m >= 60 ? `${m === 60 ? 'an hour' : `an hour and ${m - 60} minutes`}` : `${m} minutes`}.` : '' }
  private grouped(l: Slot[]) { const out: (Omit<Slot, 'day'> & { days: number[] })[] = []; for (const x of l) { const g = out.find((y) => y.title === x.title && y.from === x.from && y.to === x.to && y.place === x.place); if (g) g.days.push(x.day); else out.push({ ...x, days: [x.day] }) } return out }
  private noun(l: CalEvent[]) { return l.every((e) => ['class', 'lab', 'tutorial'].includes(e.slot)) ? (l.length === 1 ? 'class' : 'classes') : l.every((e) => e.slot === 'shift') ? (l.length === 1 ? 'shift' : 'shifts') : l.length === 1 ? 'thing in your schedule' : 'things in your schedule' }
  /** One day as it is said: how many, which, when and where. */
  private say(d: string, what = ''): string {
    const now = this.h.now().getTime(), day = this.day(d), every = this.all.on(d).filter((e) => this.like(e, /class|lecture|lesson|teaching/i.test(what) && !/office/i.test(what) ? 'class' : what)), l = every.filter((e) => Date.parse(e.end) > now), on = this.onDay(d)
    if (!every.length) { const n = this.next(what, undefined, d), word = low(what).replace(/s$/, (x) => (/class$/i.test(what) ? x : 's')) || 'classes'; return `You have no ${/^class$/i.test(word) ? 'classes' : /s$/.test(word) ? word : `${word}s`} ${on}.${n ? ` The next one is ${n.title}, ${this.onDay(toDay(new Date(n.start)))} at ${timeLabel(toTime(new Date(n.start)))}.` : ''}` }
    if (!l.length) return `You are done for ${day}. You had ${some(every.length)} ${this.noun(every)}.`
    const work = l.length === 1 && l[0]!.slot === 'work', line = (e: CalEvent) => `${e.title} from ${timeLabel(toTime(new Date(e.start)))} to ${timeLabel(toTime(new Date(e.end)))}${place(e.location)}`
    if (work) return `You work ${on} ${line(l[0]!).slice(l[0]!.title.length + 1)}.`
    // The longest break is worth knowing on a full day.
    const gaps = l.slice(1).map((e, i) => ({ from: Math.max(...l.slice(0, i + 1).map((x) => Date.parse(x.end))), to: Date.parse(e.start) })).filter((g) => g.to - g.from >= 60 * 60_000).sort((a, b) => b.to - b.from - (a.to - a.from))[0]
    return `You have ${some(l.length)} ${every.length > l.length ? 'more ' : ''}${this.noun(l)} ${on}: ${listed(l.map(line))}.${gaps ? ` You are free from ${timeLabel(toTime(new Date(gaps.from)))} to ${timeLabel(toTime(new Date(gaps.to)))}.` : ''}`
  }
  private week(from: string, to: string, say: string, what = ''): string {
    const l: string[] = []; let n = 0
    for (let d = from; d <= to && l.length < 7; d = addDays(d, 1)) { const on = this.all.on(d).filter((e) => this.like(e, what)); if (!on.length) continue; n += on.length; l.push(`${DAY_NAMES[fromDay(d).getDay()]}: ${listed(on.map((e) => `${e.title} at ${timeLabel(toTime(new Date(e.start)))}`))}`) }
    return n ? `${cap(say)} you have ${n} ${what ? (n === 1 ? low(what).replace(/(?<=ss)es$|(?<!s)s$/, '') : low(what)) : n === 1 ? 'entry in your schedule' : 'entries in your schedule'}. ${l.join('. ')}.` : `${what ? `No ${low(what)}` : 'Nothing'} in your schedule ${say}.`
  }
  /** For the briefing in the morning. Empty for people without a schedule. */
  brief(): string {
    if (!this.p.schedule) return ''
    const l = this.p.schedule.list(), today = this.today
    if (!l.length && !this.p.schedule.on(today).length) return ''
    const usual = l.some((x) => x.day === fromDay(today).getDay()), word = l.every((x) => x.kind === 'shift' || x.kind === 'work') ? 'work' : 'classes'
    if (!this.p.schedule.on(today).length) { const n = this.next(''); return `${usual ? `You took today off, so there ${word === 'work' ? 'is no work' : 'are no classes'}.` : `No ${word} today.`}${n ? ` The next one is ${n.title}, ${this.onDay(toDay(new Date(n.start)))} at ${timeLabel(toTime(new Date(n.start)))}.` : ''}` }
    const e = this.next(''), text = this.say(today)
    return `${text}${e && toDay(new Date(e.start)) === today && /^You have/.test(text) ? this.until(e).replace('That is', 'The first one starts') : ''}`
  }
}

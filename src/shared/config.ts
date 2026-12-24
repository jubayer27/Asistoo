import type { Hours } from './calendar'
import { spokenWhen } from './assistant'
import { timeLabel } from './dates'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const D = '(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?s?'
const dayAt = (s: string) => DAYS.findIndex((d) => d.toLowerCase().startsWith(s.toLowerCase().slice(0, 3)))
const pad = (n: number) => String(n).padStart(2, '0')
/** Reads "8:30", "half past 8", "8 in the morning". Null when it is not a time. */
export function readTime(text: string, now = new Date()): string | null {
  const s = text.trim().replace(/^at /i, ''), m = spokenWhen(/^\d{1,2}(:\d{2})?$/.test(s) ? `at ${s}` : /^(\d|half|quarter|noon|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)/i.test(s) ? `at ${s}` : s, now).match(/(\d{1,2})(?::(\d{2}))?\s?(am|pm)?/i)
  if (!m || (!m[2] && !m[3])) return null
  const h = m[3] ? (Number(m[1]) % 12) + (/pm/i.test(m[3]) ? 12 : 0) : Number(m[1])
  return h > 23 || Number(m[2] ?? 0) > 59 ? null : `${pad(h)}:${m[2] ?? '00'}`
}
/** The days a sentence names, such as "Monday to Thursday", "weekdays" or "Friday and Saturday". */
function daysIn(s: string): number[] {
  if (/\b(every ?day|all week|seven days|7 days)\b/i.test(s)) return [0, 1, 2, 3, 4, 5, 6]
  const out = new Set<number>()
  if (/\bweekdays?\b/i.test(s)) for (const d of [1, 2, 3, 4, 5]) out.add(d)
  if (/\bweekends?\b/i.test(s)) for (const d of [0, 6]) out.add(d)
  for (const m of s.matchAll(new RegExp(`\\b${D}\\s*(?:to|till|until|through|-|–)\\s*${D}\\b`, 'gi'))) for (let d = dayAt(m[1]!), end = dayAt(m[2]!), i = 0; i < 7; i++, d = (d + 1) % 7) { out.add(d); if (d === end) break }
  for (const m of s.matchAll(new RegExp(`\\b${D}\\b`, 'gi'))) out.add(dayAt(m[1]!))
  return [...out]
}
/** "10 to 7, not on Friday": the new work hours, or null when nothing was understood. */
export function readHours(text: string, old: Hours): Hours | null {
  const [yes, no] = (() => { const m = text.match(/\b(?:(?:but |and )?(?:not|except|without|excluding|off|closed)|(?:i )?(?:do not|don'?t|never) work)\b(.*)$/i); return m ? [text.slice(0, m.index), m[1]!] : [text, ''] })()
  const clock = '(\\d{1,2})(?::(\\d{2}))?\\s?(a\\.?m\\.?|p\\.?m\\.?)?', word = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
  const m = yes.replace(new RegExp(`\\b(${word.join('|')})\\b`, 'gi'), (w) => String(word.indexOf(w.toLowerCase()) + 1)).match(new RegExp(`\\b${clock}\\s*(?:to|till|until|-|–)\\s*${clock}`, 'i'))
  const off = daysIn(no), on = daysIn(yes)
  let range: [string, string] | null = null
  if (m) {
    const h = (n: string, half: string | undefined) => (half ? (Number(n) % 12) + (/p/i.test(half) ? 12 : 0) : Number(n))
    const from = h(m[1]!, m[3])
    let to = h(m[4]!, m[6])
    if (!m[6] && to <= from) to += 12
    if (from > 23 || to > 24 || to <= from) return null
    range = [`${pad(from)}:${m[2] ?? '00'}`, to === 24 ? '23:59' : `${pad(to)}:${m[5] ?? '00'}`]
  }
  if (!range && !on.length && !off.length) return null
  const usual = range ?? old.days.find((d) => d) ?? ['09:00', '17:00']
  return { ...old, days: old.days.map((d, i) => (off.includes(i) ? null : on.length ? (on.includes(i) ? usual : range ? null : d) : range ? (d || !old.days.some(Boolean) ? usual : null) : d)) as Hours['days'] }
}
export function sayHours(h: Hours): string {
  const groups: { from: number; to: number; at: [string, string] }[] = []
  for (const i of [1, 2, 3, 4, 5, 6, 0]) { const d = h.days[i], g = groups.at(-1); if (d) { if (g && (g.to + 1) % 7 === i && g.at.join() === d.join()) g.to = i; else groups.push({ from: i, to: i, at: d }) } }
  return groups.map((g) => `${DAYS[g.from]}${g.to === g.from ? '' : ` to ${DAYS[g.to]}`}, ${timeLabel(g.at[0])} to ${timeLabel(g.at[1])}`).join('; ') || 'no work hours'
}

export type ConfigCommand = { tool: 'change_setting'; args: { setting: string; value: string } } | { tool: 'change_list'; args: { action: string; kind: string; name: string; to?: string; in?: string; after?: string; detail?: string } } | { tool: 'settings_info'; args: { about: string } } | { tool: 'guide'; args: Record<string, never> }
/** What can be added, renamed and removed. The first name is the one that is shown. */
export const KINDS: Record<string, string[]> = {
  area: ['area'], pipeline: ['pipeline', 'board'], stage: ['stage', 'step', 'column'], field: ['field'], document: ['checklist item', 'document', 'item on the checklist'], label: ['email label', 'label'], template: ['email template', 'template'],
  source: ['news source', 'news site', 'source', 'feed'], interest: ['interest', 'news topic', 'news interest'], muted: ['muted word', 'blocked word'], topic: ['learning topic', 'topic', 'course', 'subject'],
  content_stage: ['content stage'], format: ['content format', 'format'], platform: ['platform', 'place to publish'], routine: ['routine'], rule: ['automation', 'rule'], name: ['saved name', 'shortcut name']
}
const kindOf = (s: string) => Object.entries(KINDS).find(([, l]) => l.some((x) => x === s.toLowerCase().trim()))?.[0] ?? null
const K = Object.values(KINDS).flat().sort((a, b) => b.length - a.length).join('|')
/** Everyday words that usually mean something else. */
const LOOSE = /^(?:step|column|document|topic|course|subject|source|feed|interest|format|platform|item on the checklist)$/i
const TYPES: Record<string, string> = { date: 'date', number: 'number', text: 'text', link: 'url', web: 'url', website: 'url', choice: 'select', 'yes or no': 'check', long: 'long' }
const clean = (s: string) => s.trim().replace(/^["'“”]|["'“”]$/g, '').trim()
const cap = (s: string) => { const t = clean(s); return t.charAt(0).toUpperCase() + t.slice(1) }

/** Changes to the app itself that are clear without the AI. Null for everything else. */
export function configure(raw: string): ConfigCommand | null {
  const s = raw.trim().replace(/[.!?।]+$/, '').replace(/’/g, "'"), set = (setting: string, value: string): ConfigCommand => ({ tool: 'change_setting', args: { setting, value } })
  let m: RegExpMatchArray | null
  if (/^what (?:can|could) i (?:change|set(?: up)?|configure|customi[sz]e)(?: here| by voice| with my voice)?$|^what settings (?:are there|do you have|can i change)$|^(?:show|list|tell) me (?:all )?(?:the |my |your )?settings i can change$/i.test(s)) return { tool: 'settings_info', args: { about: '' } }
  if ((m = s.match(/^what (?:is|are) (?:my |the |your )?(.+?)(?: set to)?$/i)) && /\b(work(?:ing)? hours|language|speed|shortcut|signature|areas|pipelines|stages|labels|templates|news sources|interests|setting|reminder|routines|automations|rules|content stages|platforms|fields)\b/i.test(m[1]!)) return { tool: 'settings_info', args: { about: m[1]! } }
  if ((m = s.match(/^what (signature|language|work hours|areas|pipelines|stages|labels|templates|routines|automations|rules|shortcut|voice) do (?:i|you) (?:have|use)(?: now| set)?$/i))) return { tool: 'settings_info', args: { about: m[1]! } }
  // Listening
  if (/^(?:please )?(?:stop|pause) listening(?: for now)?$/i.test(s)) return set('pause listening', '1 hour')
  if ((m = s.match(/^(?:stop|pause) listening (?:for |until |till )(.+)$/i))) return set('pause listening', m[1]!)
  if (/^(?:start listening|listen|resume listening|keep listening)(?: again| for your name| to me)+$/i.test(s)) return set('listen for your name', 'on')
  if (/^stop listening (?:to|for) your name$|^(?:only listen when i|don'?t listen unless i) (?:click|press).*$/i.test(s)) return set('listen for your name', 'off')
  if ((m = s.match(/^(?:change|set) your (?:nick)?name to (.+)$/i) ?? s.match(/^(?:call yourself|(?:your|ur) (?:new )?(?:nick)?name is(?: now)?|i(?:'ll| will| want to)? (?:call|name) you|from now on you(?:r name)? (?:are|is)(?: called)?) (.+)$/i))) return set('your name', cap(m[1]!))
  if ((m = s.match(/^(?:speak|talk) (?:a (?:bit|little) )?(slower|faster|more slowly|more quickly|normally|at normal speed)$/i))) return set('speaking speed', /slow/i.test(m[1]!) ? 'slower' : /norm/i.test(m[1]!) ? 'normal' : 'faster')
  if (/^(?:don'?t|do not|stop) (?:read|reading|speak|speaking|say|saying)(?: (?:the |your )?answers?)? (?:out(?: ?loud)?|aloud)$|^be silent$|^only show (?:me )?(?:the |your )?answers?$/i.test(s)) return set('read answers aloud', 'off')
  if (/^(?:read|speak|say) (?:the |your |me the )?answers? (?:out ?loud|aloud|to me)$|^talk to me again$/i.test(s)) return set('read answers aloud', 'on')
  if (/^(?:wait|give me) (?:a (?:bit|little) )?(?:longer|more time)(?: (?:when|while|before|to) .{3,60})?$/i.test(s)) return set('wait when i pause', 'long')
  if ((m = s.match(/^(?:my city is|i live in|i(?:'m| am) living in|use the weather (?:of|for)) ([\p{L} .']{3,40})$/iu))) return set('my city', m[1]!)
  // Work hours
  if ((m = s.match(/^(?:(?:set |change )?my (?:work(?:ing)?|office|business) hours(?: are| is| to)?|i work)(?: from)? (.*(?:\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve).*(?:to|till|until|-).*)$/i)) && !/\b(?:at|for|with|as) [a-z]{4}/i.test(m[1]!)) return set('work hours', m[1]!)
  if ((m = s.match(new RegExp(`^i (?:do not|don'?t|never) work (?:on )?((?:${D}|weekends?)(?:,? (?:and|or) ${D})?)$`, 'i')))) return set('work hours', `not on ${m[1]}`)
  if ((m = s.match(/^(?:don'?t|do not|stop) (open|start)(?:ing)? (?:at|when i) (login|log in|start my (?:mac|computer)|turn on my (?:mac|computer))$/i))) return set('open at login', 'off')
  if (/^(?:open|start)(?: yourself| automatically)? (?:at login|when i (?:log in|start my (?:mac|computer)|turn on my (?:mac|computer)))$/i.test(s)) return set('open at login', 'on')
  // Pages in the menu
  if ((m = s.match(/^(?:hide|remove) (?:the |my )?(.+?)(?: page| tab)?(?: (?:from|in) (?:the )?(?:menu|sidebar))?$/i)) && /\b(page|tab|menu|sidebar)\b/i.test(s)) return set(`${m[1]} page`, 'off')
  if ((m = s.match(/^(?:show|put|add|unhide|bring back) (?:the |my )?(.+?)(?: page| tab)?(?: (?:back )?(?:again )?(?:in|to|into|on) (?:the )?(?:menu|sidebar))(?: again)?$/i) ?? s.match(/^unhide (?:the |my )?(.+?)(?: page| tab)?$/i))) return set(`${m[1]} page`, 'on')
  if ((m = s.match(/^i (?:don'?t|do not) (?:want to|need to) see (?:the |my )?(.+?) (?:page|tab|section)(?: any ?more| again)?$/i))) return set(`${m[1]} page`, 'off')
  // Lists
  if ((m = s.match(new RegExp(`^(?:add|create|make)(?: me)? (?:a |an |another |the )?(?:new )?(?:(date|number|text|link|web|website|choice|yes or no|long)(?: text| link)? )?(${K})(?: (?:called|named|for|about|:))? (.+?)$`, 'i')))) {
    if (LOOSE.test(m[2]!) && !/\b(?:called|named)\b/i.test(s)) return null
    const kind = kindOf(m[2]!)!, rest = m[3]!, after = rest.match(/^(.+?),? (?:right )?after (?:the )?(.+?)(?: stage)?(?: (?:to|in|on) (?:the |my )?(.+?)(?: pipeline| board)?)?$/i), where = rest.match(/^(.+?) (?:to|in|on|for) (?:the |my )?(.+?)(?: pipeline| board)?$/i)
    const base = { action: 'add', kind, ...(m[1] && { detail: TYPES[m[1].toLowerCase()] }) }
    if (kind === 'rule' || kind === 'routine' || kind === 'pipeline' || kind === 'template' || kind === 'name') return null
    if (after && /stage/.test(kind)) return { tool: 'change_list', args: { ...base, name: cap(after[1]!), after: clean(after[2]!), ...(after[3] && { in: clean(after[3]) }) } }
    if (where && /^(stage|field|document)$/.test(kind)) return { tool: 'change_list', args: { ...base, name: cap(where[1]!), in: clean(where[2]!) } }
    return { tool: 'change_list', args: { ...base, name: cap(rest) } }
  }
  if ((m = s.match(new RegExp(`^(?:rename|change) (?:the |my )?(${K}) (.+?) (?:to|into) (.+)$`, 'i')))) return { tool: 'change_list', args: { action: 'rename', kind: kindOf(m[1]!)!, name: clean(m[2]!), to: cap(m[3]!) } }
  if ((m = s.match(new RegExp(`^rename (?:the |my )?(.+?) (${K}) (?:to|into) (.+)$`, 'i')))) return { tool: 'change_list', args: { action: 'rename', kind: kindOf(m[2]!)!, name: clean(m[1]!), to: cap(m[3]!) } }
  if ((m = s.match(new RegExp(`^(?:delete|remove) (?:the |my )?(${K})(?: called| named)? (.+?)(?: (?:from|in) (?:the |my )?(.+?)(?: pipeline| board)?)?$`, 'i')) ?? null)) return { tool: 'change_list', args: { action: 'remove', kind: kindOf(m[1]!)!, name: clean(m[2]!), ...(m[3] && { in: clean(m[3]) }) } }
  if ((m = s.match(new RegExp(`^(?:delete|remove) (?:the |my )?(.+?) (${K})$`, 'i')))) return { tool: 'change_list', args: { action: 'remove', kind: kindOf(m[2]!)!, name: clean(m[1]!) } }
  if ((m = s.match(/^(?:follow|show me more|i(?:'m| am) interested in) (?:news |stories )?(?:about |on )(.+)$/i))) return { tool: 'change_list', args: { action: 'add', kind: 'interest', name: cap(m[1]!) } }
  if ((m = s.match(/^(?:hide|mute|no more|stop showing(?: me)?) (?:news |stories )(?:about |on )(.+)$/i))) return { tool: 'change_list', args: { action: 'add', kind: 'muted', name: cap(m[1]!) } }
  if ((m = s.match(new RegExp(`^(?:move|put) (?:the |my )?(${K}) (.+?) (?:(?:right )?(?:after|behind) (?:the )?|to the )(.+?)(?: stage)?$`, 'i')) ?? null)) return { tool: 'change_list', args: { action: 'move', kind: kindOf(m[1]!)!, name: clean(m[2]!), after: clean(m[3]!) } }
  if ((m = s.match(new RegExp(`^(?:move|put) (?:the |my )?(.+?) (stage|field|pipeline|content stage) (?:(?:right )?(?:after|behind) (?:the )?|to the )(.+?)(?: stage)?$`, 'i')))) return { tool: 'change_list', args: { action: 'move', kind: kindOf(m[2]!)!, name: clean(m[1]!), after: clean(m[3]!) } }
  if (/^(?:please )?(?:set (?:me|everything|the app|this app|yourself) up(?: by voice| by talking| with my voice)?|(?:help me |let'?s )?(?:start the )?set ?up(?: everything| the app| this app)?(?: by voice| by talking| with my voice)?)$/i.test(s)) return { tool: 'guide', args: {} }
  if (/^what (?:did|have) you changed?(?: today| for me| so far)*$|^what (?:settings )?(?:was|were|has|have)(?: been)? changed(?: today)?$|^show me what you changed(?: today)?$/i.test(s)) return { tool: 'settings_info', args: { about: 'changed' } }
  return null
}
/** Changing anything by its name. Looser, so it comes after everything else the app understands. */
export function configureAny(raw: string): ConfigCommand | null {
  const s = raw.trim().replace(/[.!?।]+$/, '').replace(/’/g, "'"), set = (setting: string, value: string): ConfigCommand => ({ tool: 'change_setting', args: { setting, value } })
  let m: RegExpMatchArray | null
  if (/^(?:download the (?:listening models|natural voice|speech model|local ai)|start the local ai|start ollama|check for (?:new )?(?:e-?mails?|news)|sync (?:the |my )?(?:calendar|e-?mail|news|channel)|refresh (?:the |my )?(?:calendar|e-?mail|news|channel)|test (?:the )?(?:notifications?|reminders?))$/i.test(s)) return set(s, 'start')
  if ((m = s.match(/^(?:turn|switch) (on|off) (?:the |my |your )?(.+)$/i))) return set(m[2]!, m[1]!.toLowerCase())
  if ((m = s.match(/^(?:turn|switch) (?:the |my |your )?(.+) (on|off)$/i))) return set(m[1]!, m[2]!.toLowerCase())
  if ((m = s.match(/^(enable|disable|activate|deactivate) (?:the |my |your )?(.+)$/i))) return set(m[2]!, /^(?:enable|activate)$/i.test(m[1]!) ? 'on' : 'off')
  if ((m = s.match(/^(?:set|change) (?:the |my |your )?(.+?) (?:to|as) (.+)$/i))) return set(m[1]!, clean(m[2]!))
  return null
}

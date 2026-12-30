import { corrected, misheard, otherwise, smooth } from './spoken'
import { more } from './more'
import { moneyAsk, spending } from './money'
import { thinkAlong } from './companion'
import { configure, configureAny } from './config'
import { parseCapture } from './capture'
import { addDays, toDay, toTime } from './dates'
import { daily as usual } from './daily'
import { everyday, request } from './everyday'
import type { SearchHit } from './types'

export interface Ref { kind: SearchHit['kind']; id: string; title: string }
/** Something the assistant did, or wants to do. */
export interface Act { text: string; state: 'done' | 'waiting' | 'declined' | 'undone' | 'failed'; ref: Ref | null; canUndo: boolean; /** Only an idea, so nothing waits for the answer. */ idea?: boolean }
export interface Message { id: string; role: 'user' | 'assistant'; text: string; acts: Act[]; sources: Ref[]; at: string; /** The cloud AI that helped with it, or empty. */ cloud?: string; /** Said before what was done, but not shown. */ lead?: string; /** Only a click or some typing, which the user sees. */ quiet?: boolean; /** It goes on listening for clicks and typing. */ mode?: '' | 'stay' | 'dictate'; /** It is read aloud to the end. */ full?: boolean; /** Part of a longer conversation, so the next answer is waited for. */ more?: boolean }
/** Where the main window should go after a command. */
export type Go = { page: string } | { board: string } | { space: string } | { ref: Ref }

export type Step = { kind: 'open' | 'quit' | 'task'; text: string } | { kind: 'volume' | 'wait'; n: number }
export const STEPS: [Step['kind'], string][] = [['open', 'Open'], ['quit', 'Quit app'], ['volume', 'Set volume'], ['task', 'Add a task'], ['wait', 'Wait']]
export interface Routine { id: string; name: string; steps: Step[] }
/** A name the user can say for a website, file or folder. */
export interface Place { id: string; name: string; url: string; isFile: boolean; missing: boolean }
export interface AssistantHome { messages: Message[]; routines: Routine[]; places: Place[]; names: string[]; apps: string[]; busy: boolean; doing: string; canControl: boolean }

export interface VoiceModel { id: string; name: string; about: string; mb: number; ready: boolean }
export interface VoicePrefs { model: string; languages: string[]; voice: string; speed: number; follow: boolean; ready: boolean; speak: boolean; shortcut: string
  /** Waiting for the name to be said. */
  wake: boolean; wakeName: string; mine: boolean; pluggedOnly: boolean; pausedUntil: string; patience: number; quietInVideo: boolean
  /** The small window for talking: how wide, and in which corner. */
  look: 'small' | 'normal'; corner: Corner }
export type Corner = 'right' | 'left' | 'middle' | 'top'
export const CORNERS: [Corner, string][] = [['right', 'Bottom right'], ['left', 'Bottom left'], ['middle', 'Bottom middle'], ['top', 'Top right']]
export const LOOKS: ['small' | 'normal', string][] = [['small', 'Small'], ['normal', 'Normal']]
export type EarState = 'on' | 'off' | 'paused' | 'battery' | 'blocked' | 'missing'
export interface VoiceSetup extends VoicePrefs { models: VoiceModel[]; download: { id: string; percent: number } | null; error: string; shortcutOk: boolean; natural: { mb: number; ready: boolean; percent: number | null; error: string }; mic: 'ok' | 'ask' | 'blocked'
  ear: { mb: number; ready: boolean; percent: number | null; error: string }; listening: EarState; knowsMe: boolean }
export const LANGUAGES: [string, string][] = [['en', 'English'], ['bn', 'Bangla'], ['hi', 'Hindi'], ['ur', 'Urdu'], ['ar', 'Arabic'], ['ms', 'Malay'], ['id', 'Indonesian'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['tr', 'Turkish'], ['ru', 'Russian']]
export const SHORTCUTS: [string, string, string][] = [['CommandOrControl+Shift+Space', '⌘⇧Space', 'Ctrl+Shift+Space'], ['Alt+Space', '⌥Space', 'Alt+Space'], ['Control+Alt+Space', '⌃⌥Space', 'Ctrl+Alt+Space'], ['', 'Off', 'Off']]

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const pad = (n: number) => String(n).padStart(2, '0')
export const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
const DAYPART: Record<string, string> = { morning: '09:00', afternoon: '14:00', evening: '18:00', night: '20:00' }

// Bangla words for dates and times. Longer words come first, because some contain shorter ones.
const BANGLA: [RegExp, string][] = [
  [/[০-৯]/g, '#'], [/[আঅ]গা?[মব][িী]?\s?কাল(?:কে)?/g, ' tomorrow '], [/পরশু(?:দিন)?/g, ' day after tomorrow '], [/সকাল(?:ে|বেলা)?/g, ' in the morning '], [/(?:দুপুর|বি?কাল(?=\s+\S+\s?[টত]া)|বিকাল|বিকেল)(?:ে|বেলা)?/g, ' in the afternoon '], [/সন্ধ্যা(?:য়|য়|বেলা)?/g, ' in the evening '], [/রাত(?:ে)?/g, ' at night '],
  [/আজ(?:কে|কের)?(?=\s|$)/g, ' today '], [/(^|\s)কাল(?:কে)?(?=\s|$)/g, ' tomorrow '], [/রবিবার(?:ে)?/g, ' sunday '], [/সোমবার(?:ে)?/g, ' monday '], [/মঙ্গলবার(?:ে)?/g, ' tuesday '], [/বুধবার(?:ে)?/g, ' wednesday '], [/বৃহস্পতিবার(?:ে)?/g, ' thursday '], [/শুক্রবার(?:ে)?/g, ' friday '], [/শনিবার(?:ে)?/g, ' saturday '],
  ...['এক', 'দু', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়', 'দশ', 'এগারো', 'বারো'].map((w, i): [RegExp, string] => [new RegExp(`(^|\\s)${w}(?:ই)?(?=\\s?[টত]া)`, 'g'), ` ${i + 1}`]), [/(\d{1,2})(?::(\d{2}))?\s?[টত]া(?:য়|য়|য|জ|তে|র)?/g, ' at $1:$2 ']
]
const fromBangla = (t: string) => /[\u0980-\u09ff]/.test(t) ? BANGLA.reduce((s, [re, to]) => (to === '#' ? s.replace(re, (d) => String(d.charCodeAt(0) - 0x9e6)) : s.replace(re, to)), t).replace(/(\d):(?=\s)/g, '$1') : t

/** Rewrites spoken dates and times into the forms that typed tasks understand. "at 4" means the afternoon, "at 9" the morning. */
export function spokenWhen(text: string, now = new Date()): string {
  let s = ` ${fromBangla(text).replace(/([ap])\.\s?m\b\.?/gi, '$1m')} `.replace(/(\d{1,2})\.(\d{2})(?=\s?(?:am|pm)\b)/gi, '$1:$2')
  const today = toDay(now), day = (d: string) => { const [, m, n] = d.split('-').map(Number); return ` ${n} ${['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][m! - 1]} ` }
  s = s.replace(/\b(at|past|to|in|around)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (_, a, n) => `${a} ${NUMBERS.indexOf(n.toLowerCase())}`)
    .replace(/\bo'?clock\b/gi, '').replace(/\b(?:the )?day after tomorrow\b/gi, day(addDays(today, 2))).replace(/\bnext week\b/gi, 'in 1 week')
    .replace(/\bin an hour\b/gi, 'in 1 hour').replace(/\b(?:in )?half an hour\b/gi, 'in 30 minutes').replace(/\bin a (day|week)\b/gi, 'in 1 $1')
  s = s.replace(/\bin (\d{1,3}) (hour|minute|min)s?\b/gi, (_, n, u) => { const d = new Date(now.getTime() + Number(n) * (/^h/i.test(u) ? 3_600_000 : 60_000)); return `${toDay(d) === today ? 'today' : day(toDay(d))} at ${toTime(d)}` })
    .replace(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`, 'gi'), '$2 $1').replace(new RegExp(`\\b(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}\\b`, 'gi'), '$1 $2')
    .replace(/\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)\b/gi, (all, n) => { for (let i = 0; i < 62; i++) if (Number(addDays(today, i).slice(8)) === Number(n)) return day(addDays(today, i)); return all })
  const part = s.match(/\b(?:in the |at |this |on )?(morning|afternoon|evening|night)\b/i)?.[1]?.toLowerCase() ?? (/\btonight\b/i.test(s) ? 'night' : null)
  const later = part && part !== 'morning', clock = (h: number, m: number) => h > 12 || h < 1 ? null : `${pad(later ? (h % 12) + 12 : part === 'morning' ? h % 12 : h === 12 ? 12 : h < 8 ? h + 12 : h)}:${pad(m)}`
  let timed = /\b\d{1,2}(:\d{2})?\s?(am|pm)\b/i.test(s)
  if (!timed) {
    const use = (re: RegExp, f: (m: string[]) => string | null) => { if (timed) return; s = s.replace(re, (...m) => { const t = f(m as string[]); if (!t) return m[0]; timed = true; return ` at ${t} ` }) }
    use(/\b(?:at )?(?:12 )?noon\b/i, () => '12:00')
    use(/\b(?:at )?half past (\d{1,2})\b/i, (m) => clock(Number(m[1]), 30))
    use(/\b(?:at )?(?:a )?quarter past (\d{1,2})\b/i, (m) => clock(Number(m[1]), 15))
    use(/\b(?:at )?(?:a )?quarter to (\d{1,2})\b/i, (m) => { const h = clock(Number(m[1]), 0); return h && `${pad(Number(h.slice(0, 2)) - 1)}:45` })
    use(/\bat (\d{1,2}):(\d{2})\b/i, (m) => (Number(m[1]) > 12 || m[1]!.startsWith('0') || Number(m[2]) > 59 ? null : clock(Number(m[1]), Number(m[2]))))
    use(/\b(?:at|around) (\d{1,2})\b(?!\s*(?::|\d|%|percent|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i, (m) => clock(Number(m[1]), 0))
    if (/\b([01]?\d|2[0-3]):[0-5]\d\b/.test(s)) timed = true
  }
  if (part) {
    const named = /\btonight\b/i.test(s) ? 'today' : /\bthis (morning|afternoon|evening)\b/i.test(s) ? 'today' : ''
    s = s.replace(/\btonight\b/i, '').replace(/\b(?:in the |at |this |on )?(morning|afternoon|evening|night)\b/i, '') + (named && ` ${named} `) + (timed ? '' : ` at ${DAYPART[part]} `)
  }
  return s.replace(/\s+/g, ' ').trim()
}
const isoDay = (y: string, m: string, d: string) => `${y}-${pad(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.toLowerCase()) + 1)}-${pad(Number(d))}`
/** Whether the user named a day, or a clock time, at all. An AI sometimes fills in one of its own. */
export const saidDay = (t: string) => new RegExp(`\\d|\\b(today|tonight|tomorrow|week|weekend|month|morning|afternoon|evening|night|noon|hour|minutes?|daily|every|(sun|mon|tues|wednes|thurs|fri|satur)day|${MONTH.slice(1, -8)})\\b`, 'i').test(fromBangla(t)) || new RegExp(`\\b${MONTH}\\b`, 'i').test(t)
/** Whether a day is named, and not only a time. */
export const namedDay = (t: string) => new RegExp(`\\d{4}-\\d{2}|\\d(?:st|nd|rd|th)\\b|\\b(today|tonight|tomorrow|week|days?|(sun|mon|tues|wednes|thurs|fri|satur)day)\\b|\\b${MONTH}\\b`, 'i').test(fromBangla(t))
export const saidTime = (t: string) => /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|morning|afternoon|evening|tonight|night|hour)\b/i.test(fromBangla(t))
/** Reads a date and time on its own. Null when part of it is not understood, so nothing is ever guessed. */
export function readWhen(text: string, now = new Date()): { day: string; time: string | null } | null {
  text = text.replace(/\b(?:every|each) (?:day|weekday|week|month)\b/gi, '').replace(/\bevery (?=\w+day)/gi, '')
    .replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH},? (20\\d{2})\\b`, 'gi'), (_, d, m, y) => isoDay(y, m, d)).replace(new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d{2})\\b`, 'gi'), (_, m, d, y) => isoDay(y, m, d))
  const said = text.match(/\b(20\d{2}-\d{2}-\d{2}),?(?: at)? (\d{1,2}(?::\d{2})?\s?[ap]\.?m\b)/i)
  if (said) text = `${said[1]} ${parseCapture(`¤ ${said[2]!.replace('.', '')}`, now).dueTime ?? ''}`
  const iso = text.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](?:at )?(\d{2}:\d{2}))?/)
  if (iso) return Number.isNaN(Date.parse(`${iso[1]}T${iso[2] ?? '00:00'}`)) ? null : { day: iso[1]!, time: iso[2] ?? null }
  const t = parseCapture(`¤ ${spokenWhen(text, now)}`, now)
  return t.dueDate && /^¤(\s|,|\b(on|at|by|the|for|this|next|of|from|before)\b)*$/i.test(t.title) ? { day: t.dueDate, time: t.dueTime ?? null } : null
}

const REMIND = /^(?:(?:re)?mind me (?:to|that|about)|(?:add|create|make) (?:a |an |the )?(?:new )?(?:task|reminder|to ?do)(?: to| for| called|:)?)\s+(.+)$/i
/** The same in Bangla: "... মনে করিয়ে দিও". Speech recognition spells it in many ways. */
const REMIND_BN = [/^(.+?)\s+(?:কথা\s+)?মো?নে\s+ক\S*\s+দ\S+$/, /^(?:আমাকে\s+)?মো?নে\s+ক\S*\s+দ\S+\s+(.+)$/]
function remindBangla(s: string, now: Date): Command | null {
  const said = REMIND_BN.map((r) => s.replace(/[,\s]+$/, '').match(r)?.[1]).find(Boolean)
  if (!said || /প্রতি|এবং|যদি|যখন/.test(said)) return null
  const t = parseCapture(spokenWhen(said, now), now)
  const title = t.title.replace(/^(?:আমাকে|যে)\s+/, '').replace(/ফ্?[যর]?[োা]*ন(?=\s+কর)/, 'ফোন').replace(/\s+কথা$/, '').replace(/([াো])র$/, '$1').trim()
  // A time that was not understood must not get lost.
  if (!title || /[টত]া(?:য়|য়|য|জ)(?=\s|$)|\d/.test(title)) return null
  return { tool: 'add_task', args: { title, when: t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : '', priority: 'normal' } }
}
export type Command = { tool: string; args: Record<string, unknown> } | 'yes' | 'no' | 'undo'
const DAY = '(today|tonight|this (?:morning|afternoon|evening)|tomorrow|the day after tomorrow|(?:on |this |next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)'
const MINE = new RegExp(`^(?:so |and )?what(?:'?s| is| are| (do i have|have i got))( on)?(?: (?:my|the))?(?: (schedule|calendar|agenda|plans?|day|tasks?|to-?do(?: list)?|meetings?|events?))?(?: (?:planned|scheduled|due|on|for|like|look like))*(?: ${DAY})?$`, 'i')
/** Greetings and questions about the own day. The app can answer these itself, at once and without mistakes. */
export function smallTalk(raw: string): { what: 'said' | 'missed' | 'hello' | 'up' | 'how' | 'thanks' | 'help' | 'time' | 'date' | 'day' | 'rest' | 'urgent' | 'next' | 'now' | 'week' | 'brief' | 'me' | 'goals' | 'did' | 'people'; day?: string } | null {
  const s = raw.trim().replace(/[.!?]+$/g, '').replace(/[,.!?]+\s/g, ' ').replace(/\s+/g, ' ').replace(/’/g, "'")
  const hi = "(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|assalamu ?alaikum|salam)(?: there| asistoo| assistant| again)*"
  // "What's up" is often heard as "WhatsApp". After a greeting nobody means the app.
  if (new RegExp(`^(?:${hi} )?(?:what'?s up|whats up|wassup|sup|what'?s new|what'?s going on|how'?s my day(?: looking)?)(?: asistoo| today)?$`, 'i').test(s) || new RegExp(`^${hi} (?:whatsapp|what is up)$`, 'i').test(s) || /^what is up$/i.test(s)) return { what: 'up' }
  if (new RegExp(`^(?:${hi} )?how are (?:you|things)(?: doing)?(?: today)?$`, 'i').test(s)) return { what: 'how' }
  if (new RegExp(`^${hi}$`, 'i').test(s)) return { what: 'hello' }
  if (/^(?:ok(?:ay)? |great |perfect |nice )?(?:thanks|thank you)(?: (?:so|very) much| a lot| asistoo)?$/i.test(s)) return { what: 'thanks' }
  if (/^(?:what can you do(?: for me)?|how can you help(?: me)?|what can i (?:ask|say)(?: you)?|help(?: me)?)$/i.test(s)) return { what: 'help' }
  if (/^(?:what time is it|what'?s the time|what is the time)(?: now)?$/i.test(s)) return { what: 'time' }
  if (/^(?:what'?s|what is) (?:the |today'?s )?date(?: today)?$|^what day is (?:it|today)(?: today)?$/i.test(s)) return { what: 'date' }
  if (/^(?:so |ok(?:ay)? )?what (?:should|shall|can|do|must) i (?:do|work on|start with|focus on|have to do)(?: first| next| now| right now)?(?: today)?$|^(?:what'?s|what is) (?:the )?(?:most important|next)(?: thing)?(?: to do| i should do| for me)(?: now| today)?$|^(?:where|how) (?:should|do) i start(?: today)?$|^(?:এখন )?(?:আমি )?(?:এখন )?(?:কী|কি) কর(?:ব|বো|া উচিত)$/i.test(s)) return { what: 'now' }
  if (/^(?:what(?:'?s| is| are| do i have)?|how(?:'?s| is| does)|show me|tell me about)(?: on| planned| coming up)?(?: my| the)?(?: (?:plan|plans|schedule|calendar))?(?: for| in| on)? ?(?:this|my|the coming|the next)? week(?: (?:look|looking)(?: like)?| ahead)?$/i.test(s)) return { what: 'week' }
  if (/^(?:please )?(?:prepare|brief|get me ready|prep)(?: me)? (?:for|on|about) (?:my |the )?(?:next )?(?:meeting|call|event|appointment)$|^(?:who|what) (?:am i meeting|is my next meeting about)(?: next)?$/i.test(s)) return { what: 'brief' }
  if (/^who (?:needs|is waiting for|should i|do i (?:need|have) to|else needs)(?: a| an| my| me)? ?(?:reply|answer|follow[- ]?up(?: with)?|call|contact|reply to|answer to)?(?: today| now)?$/i.test(s)) return { what: 'people' }
  if (/^what (?:do|did) you (?:know|remember)(?: about me)?$|^what did i (?:ask|tell) you to remember$/i.test(s)) return { what: 'me' }
  if (/^(?:what are|show me|how are|how about) my goals(?: doing| going)?$|^how am i doing(?: with my goals)?$/i.test(s)) return { what: 'goals' }
  if (/^what (?:did i (?:do|finish|get done|complete)|have i (?:done|finished))(?: so far)?(?: today)?$/i.test(s)) return { what: 'did' }
  if (/^(?:what'?s|what is) (?:my )?next(?: (?:meeting|event|thing|appointment))?$|^when is my next (?:meeting|event|appointment)$/i.test(s)) return { what: 'next' }
  if (/^(?:what(?:'s| is| are)?|is there|do i have|show me)(?: anything| the| something| what(?:'s| is))?(?: that(?:'s| is)?)? ?(?:urgent|late|overdue|needs? (?:my )?attention)(?: things?| tasks?| today| right now)?$/i.test(s)) return { what: 'urgent' }
  const m = s.match(MINE)
  if (m && (m[1] || m[3] || (m[2] && m[4])) && !(m[3]?.toLowerCase() === 'day' && !/ my /i.test(s))) return { what: 'day', day: (m[4] ?? 'today').replace(/^(?:tonight|this \w+ing|this afternoon)$/i, 'today') }
  return null
}

/** Common commands that need no AI, so they work at once and even without Ollama. */
export function quick(raw: string, now = new Date()): Command | null {
  // Another way to say something the app knows. Only when the app then really knows it.
  const other = otherwise(raw), same = other ? plainly(other, now) : null
  if (same) return same
  const c = plainly(raw, now)
  // "Open WhatsApp, no wait, Telegram": only when the correction makes a clear request.
  for (const t of corrected(smooth(raw))) { const x = plainly(t, now); if (x && (typeof x === 'string' ? false : typeof c !== 'object' || !c || c.tool === x.tool || t === corrected(smooth(raw))[0])) return x }
  if (c) return c
  const t = misheard(request(raw)), x = t ? plainly(t, now) : null
  return x && typeof x === 'object' && !['answer', 'add_task'].includes(x.tool) || (x && typeof x === 'object' && /^remind/i.test(t!)) ? x : null
}
function plainly(raw: string, now: Date): Command | null {
  const s = request(raw) || raw.trim()
  if (/^(yes|yeah|yep|sure|do it|go ahead|confirm|yes,? (please|do it)|হ্যাঁ|হ্যা|ঠিক আছে)$/i.test(s)) return 'yes'
  if (/^(no|nope|cancel|stop|stop it|don'?t|do not|never ?mind|forget it|না|থামো)$/i.test(s)) return 'no'
  if (/^undo( that| it)?$/i.test(s)) return 'undo'
  const extra = more(s) ?? usual(s, now)
  if (extra) return extra
  const spent = spending(s, now)
  if (spent) return { tool: 'money_add', args: { entries: spent } }
  const money = moneyAsk(s)
  if (money) return { tool: 'money_report', args: { ...money } }
  const change = configure(s)
  if (change) return change
  const daily = everyday(s)
  if (daily) return daily
  const talk = smallTalk(s)
  if (talk) return { tool: 'answer', args: talk }
  const along = thinkAlong(s)
  if (along) return { tool: 'think_along', args: along }
  const bangla = remindBangla(s, now)
  if (bangla) return bangla
  if (/^(?:re-?)?(?:plan|organi[sz]e|schedule|arrange|sort out)(?: out)?(?: the rest of)? (?:my |the )?(?:rest of (?:my |the )?)?(?:day|today)(?: again| for me)?$|^(?:আমার )?(?:আজকের |আজ )?দিনটা (?:প্ল্যান|সাজি)\S*.*$/i.test(s)) return { tool: 'plan_day', args: {} }
  if (/^(?:plan|organi[sz]e|schedule) (?:my |the )?(?:day )?(?:for )?tomorrow$/i.test(s)) return { tool: 'plan_day', args: { day: 'tomorrow' } }
  const todo = todoList(s, now)
  if (todo) return todo
  let m = s.match(/^(?:remember|keep in mind|don'?t forget|note for yourself)(?: that|:|,)\s*(.+)$/i) ?? s.match(/^(?:remember|keep in mind) ((?:my|i|i'm|we|our|the) .+)$/i) ?? s.match(/^মনে রে?[াে]?খ\S*[,:]?\s+(?:যে\s+)?(.+)$/) ?? s.match(/^(.+?)[,।]?\s+(?:এটা |কথাটা )?মনে রে?[াে]?খ\S*$/)
  if (m) return { tool: 'remember', args: { text: m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1) } }
  if ((m = s.match(/^forget (?:that |about |what i said about )(.+)$/i)) && !/^(?:it|that|this)$/i.test(m[1]!)) return { tool: 'forget', args: { text: m[1] } }
  if ((m = s.match(/^(?:move|push|postpone|shift|reschedule|delay|bring) (?:all |everything |all of |every )?(?:of )?(?:my |the |what'?s |that is )*(late|overdue|unfinished|today'?s|open|remaining)(?: (?:tasks?|things?|work|ones|items?))?(?: from today| for today)? (?:to|until|till) (.+)$/i)) && readWhen(m[2]!, now)) return { tool: 'move_tasks', args: { which: /late|overdue/i.test(m[1]!) ? 'late' : /today/i.test(m[1]!) ? 'today' : 'all', when: m[2] } }
  if ((m = s.match(/^move everything (?:from today |for today |left )?(?:to|until) (.+)$/i)) && readWhen(m[1]!, now)) return { tool: 'move_tasks', args: { which: 'all', when: m[1] } }
  // A day alone moves a task or an event. Which one it is, is decided by what exists.
  if ((m = s.match(/^(?:move|push|postpone|shift|reschedule|delay) (?:my |the )?(.+?) (?:to|until|till) (.+)$/i)) && readWhen(m[2]!, now) && !/\b(and|all|every|everything|tasks|stage)\b/i.test(m[1]!)) return { tool: /\b(meeting|event|appointment|class|session|interview)\b|^(?:next )?call$/i.test(m[1]!) ? 'move_event' : 'move_task', args: /\b(meeting|event|appointment|class|session|interview)\b|^(?:next )?call$/i.test(m[1]!) ? { event: m[1], when: m[2] } : { task: m[1], when: m[2] } }
  if ((m = s.match(/^(?:mark|set|tick|check) (?:off )?(?:my |the )?(.+?)(?: task)? (?:as |off as )?(?:done|finished|complete[d]?|off)$/i) ?? s.match(/^i(?:'ve| have)? (?:just |already )?(?:finished|completed|done|did)(?: with)? (?:my |the )?(.+?)(?: task)?$/i) ?? s.match(/^(?:finished|completed|done)(?: with)? (?:my |the )?(.+?)(?: task)?$/i) ?? s.match(/^(?:my |the )?(.+?)(?: task)? is (?:done|finished|complete[d]?)$/i)) && !/\b(and|all|everything|nothing|what|who|which)\b/i.test(m[1]!)) return { tool: 'finish_task', args: { task: m[1] } }
  // "I already paid the rent": only when that is one of the tasks, which the app checks.
  if ((m = s.match(/^i(?:'ve| have)? (?:(?:just|already) )?(?:paid|sent|called|phoned|bought|submitted|booked|ordered|posted|uploaded|renewed|signed|printed|collected|cleaned|fixed|emailed) (?:for )?(?:my |the |a )?(.+?)(?: already| now| today| just now)?$/i)) && m[1]!.split(' ').length <= 5 && !/\b(and|but|because|that|he|she|they|for|who|yesterday)\b/i.test(m[1]!)) return { tool: 'finish_task', args: { task: m[1] } }
  if ((m = s.match(/^(?:delete|remove|cancel) (?:my |the )?(.+? task|task .+|it|that|this)$/i))) return { tool: 'delete_task', args: { task: m[1]!.replace(/^task | task$/gi, '') } }
  if ((m = s.match(/^(?:don'?t forget|remember|make sure) (?:to|that i) (.+)$/i))) m = [m[0], m[1]!] as unknown as RegExpMatchArray
  // "Call Nadia tomorrow at 5": something to do on a day, without "remind me".
  else m = s.match(REMIND) ?? (/^(?:call|phone|ring|message|text|pay|buy|visit|collect|pick up) /i.test(s) && namedDay(s) ? ([s, s] as unknown as RegExpMatchArray) : null)
  // Two requests in one sentence, repeats and conditions are left to the AI.
  if (m && !/\b(every|each|when|if|until|daily|weekly|monthly|weekday|weekdays)\b|\b(and|then) (then |also )?(add|create|make|open|remind|move|note|book|schedule|send|draft|tell|start|find)\b|\band (a|an|another|the) (new )?(note|task|reminder|event|meeting|idea|call)\b|\band another\b/i.test(m[1]!) && !twoTimes(m[1]!)) {
    const t = parseCapture(spokenWhen(m[1]!, now), now), title = t.title.replace(/[,\s]+(by|on|at|before|for)$/i, '').replace(/[,\s]+$/, '')
    return { tool: 'add_task', args: { title: title.charAt(0).toUpperCase() + title.slice(1), when: t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : '', priority: t.priority === 3 ? 'high' : 'normal' } }
  }
  // "Add buying coffee to my tasks for tonight"
  if ((m = s.match(/^(?:add|put) (.+?) (?:to|on|in) (?:my |the )?(?:tasks?|task list|to-?do(?: list)?)(?: (?:for |on |by )?(.+))?$/i)) && !/\band\b|,/i.test(m[1]!) && (!m[2] || readWhen(m[2], now))) { const title = m[1]!.replace(/^(?:a |an |the )(?=task|reminder)/i, ''), w = m[2] ? readWhen(m[2], now) : null; return { tool: 'add_task', args: { title: title.charAt(0).toUpperCase() + title.slice(1), when: w ? `${w.day}${w.time ? ` ${w.time}` : ''}` : '', priority: 'normal' } } }
  if ((m = s.match(/^(?:take|make|add|write) (?:a |down )?note(?: that|:|,)?\s+(.+)$/i) ?? s.match(/^note (?:that|down)\s+(.+)$/i))) return { tool: 'add_note', args: { title: m[1]!.length > 60 ? '' : m[1], text: m[1]!.length > 60 ? m[1] : '' } }
  if ((m = s.match(/^(?:search|google)(?: (google|youtube|linkedin|maps|wikipedia))?(?: for)? (.+)$/i)) && (m[1] || /^google/i.test(s))) return { tool: 'search_web', args: { site: (m[1] ?? 'google').toLowerCase(), query: m[2] } }
  if ((m = s.match(/^(?:look up|(?:search|look) (?:the (?:web|internet)|online)(?: for)?) (.+)$/i) ?? s.match(/^(?:search(?: for)?|find|look for) (.+?) (?:online|on the (?:web|internet)|on google)$/i))) return { tool: 'search_web', args: { site: 'google', query: m[1] } }
  if ((m = s.match(/^search(?: for)? (.+)$/i)) && !/\b(?:my|in (?:my|the) )/i.test(m[1]!)) return { tool: 'search', args: { query: m[1] } }
  if ((m = s.match(/^(?:set |turn )?(?:the )?volume (?:to |at )?(\d{1,3})(?: ?%| percent)?$/i))) return { tool: 'volume', args: { change: m[1] } }
  if ((m = s.match(/^(?:turn )?(?:the )?(?:volume|sound) (up|down|off|on)$/i) ?? s.match(/^turn (up|down|off|on) the (?:volume|sound)$/i) ?? s.match(/^turn (?:it|that|this|the music|the song) (up|down)$/i) ?? s.match(/^turn (up|down) (?:the |my )?(?:music|song|sound|volume)$/i) ?? (/^(?:lower|decrease|reduce) (?:the |my )?(?:volume|sound|music)$/i.test(s) ? ['', 'down'] : /^(?:raise|increase) (?:the |my )?(?:volume|sound|music)$/i.test(s) ? ['', 'up'] : null) ?? (/^(?:make it |play it )?louder$|^(?:the music is |it'?s )?too quiet$/i.test(s) ? ['', 'up'] : /^(?:make it |play it )?(?:quieter|softer)$|^(?:the music is |it'?s )?too loud$/i.test(s) ? ['', 'down'] : null))) return { tool: 'volume', args: { change: { up: 'up', down: 'down', off: 'mute', on: 'unmute' }[m[1]!.toLowerCase()] } }
  if ((m = s.match(/^(mute|unmute)(?: the| my)?(?: sound| volume| computer| mac| laptop| music)?$/i))) return { tool: 'volume', args: { change: m[1]!.toLowerCase() } }
  if (/^(?:turn|switch) off (?:the |my )?(screen|display|monitor)$|^(?:turn|switch) (?:the |my )?(?:screen|display) off$/i.test(s)) return { tool: 'screen_off', args: {} }
  if ((m = s.match(/^(?:run |start |do (?!(?:i|you|we|they|not)\b))(?:the |my )?(.+?)(?: routine)?$/i)) || (m = s.match(/^(.+?) routine$/i))) return { tool: 'run_routine', args: { name: m[1], said: s } }
  if ((m = s.match(/^(?:open|launch|show|go to|show me|take me to|bring up|pull up|switch to|get me)(?: the| my| up)? (.+?)(?: app| page| website)?$/i))) return { tool: 'open', args: { what: m[1] } }
  if ((m = s.match(/^(?:quit|close) (.+?)(?: app)?$/i))) return { tool: 'quit_app', args: { app: m[1] } }
  return configureAny(s)
}

const VERBS = 'call|phone|ring|message|text|send|email|reply|answer|pay|buy|order|book|confirm|ask|tell|meet|visit|write|prepare|finish|submit|upload|download|record|film|edit|post|publish|review|read|check|update|fix|clean|print|sign|collect|pick|return|renew|study|practise|practice|learn|cancel|arrange|follow|make|create|get|go|apply|translate|design|order|plan'
/** "I have to buy ink, pay the rent on Friday and call Nadia tomorrow": every part starts with something to do. */
function todoList(s: string, now: Date): Command | null {
  const m = s.match(/^(?:(?:today |tomorrow )?i (?:have|need|want|must|got|'ve got|have got) to|i must|add (?:these |the following )?(?:tasks|to-?dos)[:,]?|my tasks(?: for today)? are:?|to-?do(?: list)?:)\s+(.+)$/is)
  if (!m) return null
  const parts = m[1]!.split(/\s*(?:\n|;|,\s*(?:and\s+)?|\band\b)\s*/i).map((x) => x.replace(/^(?:then|also|to|i (?:have|need) to)\s+/i, '').trim()).filter(Boolean)
  if (parts.length < 2 || parts.length > 20 || !parts.every((x) => new RegExp(`^(?:${VERBS})\\b`, 'i').test(x) && !/\b(every|daily|weekly|if|when|until)\b/i.test(x))) return null
  const tasks = parts.map((x) => { const t = parseCapture(spokenWhen(x, now), now), title = t.title.replace(/[,\s]+(by|on|at|before|for)$/i, '').trim(); return { title: title.charAt(0).toUpperCase() + title.slice(1), when: t.dueDate ? `${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : /^tomorrow/i.test(s) ? toDay(new Date(now.getTime() + 86_400_000)) : '' } })
  return { tool: 'add_tasks', args: { tasks } }
}
/** "Call Rahim at 4 and Nadia at 5" are two tasks, which is for the AI to take apart. */
const twoTimes = (s: string) => { const parts = s.split(/\s+and\s+|,\s*/i); return parts.length > 1 && parts.filter((p) => /\bat \w+|\d\s?[ap]m\b/i.test(p)).length > 1 }
/** Whether a request has all it needs, so that there is no reason to wait for more words. */
export function complete(text: string, now = new Date()): boolean {
  const c = quick(text, now)
  if (!c || typeof c === 'string') return !!c
  return ['music', 'computer', 'window', 'page', 'briefing', 'city_time', 'currency', 'weather', 'clipboard', 'answer', 'volume', 'screen_off', 'plan_day', 'settings_info', 'guide', 'finish_task', 'money_report', 'news', 'inbox', 'quit_all', 'panel'].includes(c.tool) || (c.tool === 'hands' && ['key', 'scroll', 'numbers', 'mode'].includes(String(c.args.do))) || (c.tool === 'change_setting' && /^(?:on|off|start|slower|faster|normal)$/.test(String(c.args.value))) || (['add_task', 'move_task', 'move_event', 'move_tasks'].includes(c.tool) && /\d{1,2}:\d{2}|\b[ap]m\b/i.test(spokenWhen(text, now)))
}
/** Several requests in one sentence. Null unless every part is a clear request by itself. */
export function several(raw: string, now = new Date()): { tool: string; args: Record<string, unknown> }[] | null {
  const s = raw.trim().replace(/[.!?।]+$/, ''), parts = s.split(/\s*(?:[;.!?]\s+|,?\s*\b(?:and then|and also|then also|and|then)\b\s+|,\s*(?=(?:remind|add|open|move|mark|set|turn|search|google|remember|take|note|plan)\b))/i).map((x) => x.trim()).filter(Boolean)
  if (parts.length < 2 || parts.length > 6) return null
  const out = parts.map((p) => quick(p, now))
  return out.every((c): c is { tool: string; args: Record<string, unknown> } => !!c && typeof c === 'object' && !['answer', 'briefing', 'page', 'ask_web', 'run_routine', 'settings_info', 'guide'].includes(c.tool) && !Object.values(c.args).some((v) => /^(?:it|that|this|him|her|them)$|\b(him|her|them)\b/i.test(String(v)))) ? out : null
}

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim()
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + +(a[i - 1] !== b[j - 1]))); row = next }
  return row[b.length]!
}
const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (b.startsWith(a) || distance(a, b) <= (a.length >= 8 ? 2 : 1)))
/** "Paying" and "pay" are the same word. */
const root = (w: string) => (w.length > 5 ? w.replace(/(?:ing|ed|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w).replace(/e$/, '')
/** Finds what a spoken or typed name means. The best group is returned, so more than one result means the name is not clear. */
export function named<T>(say: string, list: T[], name: (x: T) => string): T[] {
  const q = plain(say), words = q.split(' ')
  if (!q) return []
  const all = list.map((x) => ({ x, n: plain(name(x)) })).filter((o) => o.n)
  for (const test of [(n: string) => n === q, (n: string) => n.replaceAll(' ', '') === q.replaceAll(' ', ''), (n: string) => ` ${n} `.includes(` ${q} `), (n: string) => words.every((w) => n.split(' ').includes(w)), (n: string) => words.every((w) => n.split(' ').some((x) => alike(w, x))), (n: string) => words.every((w) => n.split(' ').some((x) => root(w) === root(x)))]) {
    const hit = all.filter((o) => test(o.n))
    if (hit.length) return hit.map((o) => o.x)
  }
  return []
}

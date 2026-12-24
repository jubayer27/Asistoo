import type { Command } from './assistant'
import { study } from './study'

/** Requests about papers, WhatsApp, recordings, videos, projects and the phone. */
const cmd = (tool: string, args: Record<string, unknown> = {}): Command => ({ tool, args })
const PAPERS = '(?:passport|transcripts?|certificates?|diploma|degree|visa|bank statements?|statements?|photos?|cv|resume|recommendation(?: letter)?|reference(?: letter)?|offer letter|personal statement|english (?:result|test)|ielts(?: result)?|toefl(?: result)?|medical(?: report)?|birth certificate|application form|form|fee|payment|documents?|papers?)'
const NAME = "([\\p{L}][\\p{L}\\p{M}.'’ -]{1,50}?)"
const quote = (s: string) => s.trim().replace(/^["“]|["”]$/g, '').trim()

export function more(raw: string): Command | null {
  const s = raw.trim().replace(/[.!?]+$/, '').replace(/^(?:please |can you |could you |i want you to |i want to )+/i, ''), low = s.toLowerCase().replace(/’/g, "'")
  let m: RegExpMatchArray | null
  const course = study(s)
  if (course) return course
  // The briefing, by itself every day
  if ((m = low.match(/^(?:(?:read|give|tell)(?: me)? (?:my |the |a )?(?:(?:morning|daily) )?briefing|brief me) (?:every (?:morning|day)|daily|each (?:morning|day))(?: at)? ?(.*)$/)) || (m = low.match(/^every (?:morning|day)(?: at)? ?(.*?),? (?:(?:read|give)(?: me)? (?:my |the |a )?briefing|brief me)$/))) return cmd('change_setting', { setting: 'spoken briefing', value: m[1]?.trim() || 'on' })
  if (/^(?:stop|turn off|no more|don't read)(?: me)? (?:the |my )?(?:(?:daily|morning|spoken) )+briefing(?: every (?:day|morning))?$/.test(low)) return cmd('change_setting', { setting: 'spoken briefing', value: 'off' })

  // Papers
  if ((m = s.match(new RegExp(`^(?:which|what) (?:documents?|papers?)(?: (?:is|are|does|do|did|has))? ${NAME} (?:still )?(?:missing|need|needs|lack|not (?:sent|given)(?: us| me)?(?: yet)?|still (?:has|have) to send)$`, 'iu'))) && !/^(?:my|the|all|every) /i.test(m[1]!)) return cmd('papers', { do: 'who', person: m[1] })
  if ((m = s.match(new RegExp(`^(?:what(?:'s| is)|is anything|anything) (?:still )?missing (?:from|for) ${NAME}$`, 'iu')))) return cmd('papers', { do: 'who', person: m[1] })
  if ((m = low.match(new RegExp(`^(?:who|which (?:students?|people|clients?|partners?))(?: is| are|'s| has| have)?(?: still)?(?: not (?:sent|given)(?: (?:me|us))?| missing) (?:an? |any |the |their |some )*(${PAPERS})(?: yet)?$`)))) return cmd('papers', { do: 'all', paper: /^(?:documents?|papers?)$/.test(m[1]!) ? '' : m[1] })
  if (/^(?:(?:show|check|list|which|what)(?: me)? (?:all )?(?:the |my )?(?:missing (?:documents|papers)|(?:documents|papers) (?:are|that are) (?:still )?missing)(?: list)?|document checker?|(?:check|go through) (?:everybody's|everyone's|all|the students'?) (?:documents|papers))$/.test(low)) return cmd('papers', { do: 'all', paper: '' })
  if ((m = s.match(new RegExp(`^(?:check|go through|look at) ${NAME}(?:'s|’s) (?:documents|papers|files)$`, 'iu'))) || (m = s.match(new RegExp(`^(?:check|go through|look at) (?:the )?(?:documents|papers|files) (?:of|from) ${NAME}$`, 'iu')))) return cmd('papers', { do: 'check', person: m[1] })
  if ((m = s.match(new RegExp(`^${NAME} (?:has |have )?(?:just )?(?:sent|gave|given|brought|submitted|uploaded|handed in)(?: me| us)? (?:(?:in )?(?:her|his|their|the|a|an) )?(${PAPERS}(?:(?:,| and|, and) (?:(?:her|his|their|the) )?${PAPERS})*)$`, 'iu'))) && !/^(?:i|we|he|she|they|you|it|who|the|my)\b/i.test(m[1]!)) return cmd('papers', { do: 'got', person: m[1], papers: m[2]!.split(/,? and |, /i).map((x) => x.replace(/^(?:her|his|their|the) /i, '').trim()).filter(Boolean) })

  if ((m = s.match(new RegExp(`^(?:ask|write to|message|remind) ${NAME} (?:for|to send|about) (?:me |us )?(?:the |her |his |their |all )*(?:missing |remaining |outstanding )(?:documents|papers)$`, 'iu'))) || (m = s.match(new RegExp(`^(?:request|ask for) (?:the )?missing (?:documents|papers) (?:from|of) ${NAME}$`, 'iu')))) return cmd('papers', { do: 'ask', person: m[1] })

  // WhatsApp, from what is on the screen
  if (/whats ?app/.test(low)) {
    if ((m = s.match(/^(?:(?:draft|write|prepare|suggest|make|help me(?: to)? write|help me with) (?:me )?(?:a |an |the )?(?:reply|answer|response)|reply|answer|respond)(?: (?:to|for|on|in))?(?: (?:this|that|the|my))?(?: (?:last|open|current))? ?whats ?app(?: (?:message|chat|conversation))?(?:(?:\s*[:,]\s*|\s+(?:that|saying|and say|and tell (?:him|her|them)(?: that)?|telling (?:him|her|them)(?: that)?)\s+)(.{2,}))?$/i))) return cmd('whatsapp_reply', { wish: m[1] ?? '' })
    if (/^(?:(?:draft|write|prepare|suggest|make|help me(?: to)? write|help me with)(?: me)? )(?:a |an |the |this |my )?whats ?app (?:reply|answer|response)$/.test(low)) return cmd('whatsapp_reply', { wish: '' })
    if ((m = s.match(new RegExp(`^(?:save|add|log|write down|put) (?:this|the|that) whats ?app(?: (?:chat|conversation|message))? (?:to|in|into|for|under) ${NAME}(?:'s|’s)?(?: (?:history|card|profile|file))?$`, 'iu')))) return cmd('whatsapp_save', { person: m[1] })
  }

  // Recording a meeting
  if ((m = s.match(/^(?:start (?:to )?|begin (?:to )?)?(?:record(?:ing)?|take notes (?:of|in|for|during)|transcribe|listen to) (?:this|the|my|our) ((?:next |current )?(?:zoom |phone |google meet |video |online |team )?(?:meeting|call|lecture|class|interview|session|discussion))(?: (?:with|about|called) (.{2,80}))?$/i))) return cmd('meeting', { do: 'start', title: m[2] ? `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} with ${quote(m[2])}` : '' })
  if (/^(?:start|begin) (?:the )?(?:meeting (?:notes|recording)|recording (?:a |the )?meeting)$/.test(low)) return cmd('meeting', { do: 'start', title: '' })
  if (/^(?:stop|end|finish) (?:the )?(?:recording|meeting (?:notes|recording)|recording (?:the |this |my )?(?:meeting|call|lecture|class|interview))$|^(?:the )?(?:meeting|call) is over$/.test(low)) return cmd('meeting', { do: 'stop' })
  if (/^(?:what (?:was (?:said|agreed|decided)|did (?:we|they) (?:say|agree|decide))|summari[sz]e|read(?: me)? the (?:notes|summary) (?:of|from)) (?:in |on )?(?:the |my )?(?:last |latest )(?:recorded )?(?:meeting|call|recording|lecture)$/.test(low)) return cmd('meeting', { do: 'last' })

  // Videos
  if ((m = s.match(/^(?:make|create|write|add|generate) (?:me )?(?:the |some )?(?:subtitles?|captions?)(?: file)? (?:for|of|from|to) (.+)$/i)) && !/\b(?:facebook|instagram|linkedin|youtube|post)\b/i.test(m[1]!)) return cmd('video', { do: 'subtitles', file: quote(m[1]!) })
  if ((m = s.match(/^(?:write|make|create|draft|give)(?: me)? (?:a |an |the )?(?:(short|reel|long) )?(?:youtube |facebook |tiktok |video |reel )*(script|outline)(?: for)?(?: a| my)?(?: (?:short|reel|youtube|facebook|tiktok))?(?: (?:video|reel|short))? (?:about|on) (.{3,200})$/i))) return cmd('video', { do: m[2]!.toLowerCase(), about: quote(m[3]!), short: !!m[1] && !/long/i.test(m[1]) || /\b(?:reel|short|tiktok)\b/i.test(s) })
  if ((m = s.match(/^(?:write|make|create|draft|give|suggest)(?: me)? (?:a |an |some )?(?:(facebook|instagram|linkedin|youtube|tiktok) )?(captions?|titles?|descriptions?|hooks?|openings?)(?: (?:for|on) (facebook|instagram|linkedin|youtube|tiktok))?(?: for (?:a|my) (?:video|post|reel))? (?:about|on) (.{3,200})$/i))) return cmd('video', { do: /title/i.test(m[2]!) ? 'titles' : /hook|opening/i.test(m[2]!) ? 'hooks' : 'post', platform: m[1] ?? m[3] ?? '', about: quote(m[4]!) })

  // Projects
  const P = '(?:the |my |our )?(.{2,60}?)(?: project)?'
  if ((m = s.match(/^(?:start|create|make|add|open) (?:a |an )?(?:new )?project (?:called |named |for |about )(.{2,80})$/i))) return cmd('project', { do: 'new', name: quote(m[1]!) })
  if ((m = s.match(new RegExp(`^(?:add|put) (.{2,200}?) (?:to|on|in) (?:the |my )?parts(?: list)?(?: (?:of|for) ${P})?$`, 'i'))) || (m = s.match(new RegExp(`^(?:add|put) (.{2,200}?) (?:to|on|in) (?:the |my )?(.{2,60}?) (?:project )?parts(?: list)?$`, 'i')))) return cmd('project', { do: 'part', text: quote(m[1]!), name: m[2] ?? '' })
  if ((m = s.match(new RegExp(`^i (?:have |got |bought |received )+(?:the |my |all the )?(.{2,80}?) for ${P}$`, 'i'))) && / project$/i.test(s)) return cmd('project', { do: 'have', text: quote(m[1]!), name: m[2] })
  if ((m = s.match(new RegExp(`^(?:what|which) parts (?:do i (?:still )?need|are (?:still )?missing|do i still have to (?:buy|get))(?: (?:for|in) ${P})?$`, 'i')))) return cmd('project', { do: 'need', name: m[1] ?? '' })
  if ((m = s.match(new RegExp(`^(?:log|record|write down|note|save) (?:a |the )?(?:new )?(test|problem|result|progress)(?: (?:for|in|on|of) ${P})?\\s*[:,]\\s*(.{3,2000})$`, 'i')))) return cmd('project', { do: 'log', kind: m[1]!.toLowerCase(), name: m[2] ?? '', text: quote(m[3]!) })
  if ((m = s.match(new RegExp(`^(?:write|make|create|prepare|generate)(?: me)? (?:a |the )?(?:project |progress )?report (?:of|for|about|on) ${P}$`, 'i'))) && / project$/i.test(s)) return cmd('project', { do: 'report', name: m[1] })
  if ((m = s.match(new RegExp(`^(?:how is ${P} going|(?:what(?:'s| is) the )?(?:status|state) of ${P})$`, 'i'))) && / project\b/i.test(s)) return cmd('project', { do: 'status', name: (m[1] ?? m[2] ?? '').trim() })

  // The phone
  if (/^(?:connect|pair|link|set up|add) (?:my |a |the )?(?:phone|mobile|iphone|android)$/.test(low)) return cmd('phone', { do: 'pair' })
  if ((m = s.match(/^remind me on (?:my )?(?:phone|mobile|iphone)(?: (?:to|about|that))? (.{3,300})$/i)) || (m = s.match(/^remind me (?:to |about |that )?(.{3,300}?) on my (?:phone|mobile|iphone)$/i))) return cmd('phone', { do: 'remind', text: m[1] })
  return null
}

/** "4 motors", "two ESCs and a GPS": how many of what. */
const FEW: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 }
export function partsIn(raw: string): { name: string; need: number }[] {
  return raw.split(/,\s*(?:and\s+)?|\s+and\s+(?=(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|\d+)\s)/i).map((x) => {
    const m = x.trim().match(/^(\d{1,4}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*(?:x\s+|×\s*|\s)(.+)$/i), n = m ? FEW[m[1]!.toLowerCase()] ?? Number(m[1]) : 1
    return { name: (m ? m[2]! : x).trim().replace(/^the /i, '').slice(0, 200), need: Math.max(1, n) }
  }).filter((x) => x.name)
}

/** One line of speech in a video. Times are in seconds. */
export interface Cue { from: number; to: number; text: string }
/** Splits long lines, so that at most two short rows stand below the picture. */
export function cues(l: Cue[], max = 80): Cue[] {
  return l.flatMap((c) => {
    const t = c.text.replace(/\s+/g, ' ').trim()
    if (!t) return []
    const n = Math.ceil(t.length / max), words = t.split(' '), out: string[] = ['']
    for (const w of words) { if (out.at(-1)!.length + w.length + 1 > Math.max(t.length / n + 8, 20) && out.length < n) out.push(''); out[out.length - 1] = `${out.at(-1)} ${w}`.trim() }
    let at = c.from
    return out.map((x) => { const from = at, to = Math.max(from + 0.3, from + ((c.to - c.from) * x.length) / Math.max(1, out.join('').length)); at = to; return { from, to, text: x } })
  })
}
const clock = (s: number) => { const ms = Math.max(0, Math.round(s * 1000)), two = (n: number) => String(n).padStart(2, '0'); return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}` }
const rows = (t: string) => { if (t.length <= 42) return t; const mid = t.length / 2, at = [...t.matchAll(/ /g)].map((m) => m.index!).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]; return at ? `${t.slice(0, at)}\n${t.slice(at + 1)}` : t }
export const srt = (l: Cue[]) => cues(l).map((c, i) => `${i + 1}\n${clock(c.from)} --> ${clock(c.to)}\n${rows(c.text)}\n`).join('\n')

export interface Part { id: string; name: string; need: number; have: number; note: string }
export type LogKind = 'test' | 'problem' | 'progress'
export interface ProjectLog { id: string; at: string; kind: LogKind; text: string }
export interface Project { id: string; name: string; about: string; doneAt: string | null; parts: number; missing: number; tests: number; lastAt: string }
export interface ProjectDetail extends Project { list: Part[]; log: ProjectLog[] }

export interface PhoneState { on: boolean; /** Where the phone finds it. */ address: string; port: number; devices: { id: string; name: string; lastAt: string }[]; /** The picture to scan, while pairing. */ code: { url: string; cells: boolean[][]; until: string } | null; problem: string }
export interface RecordState { on: boolean; title: string; since: string; writing: boolean; /** Only the microphone is heard, not the sound of the call. */ micOnly: boolean }

const DAYS = [['sunday', 'রবিবার'], ['monday', 'সোমবার'], ['tuesday', 'মঙ্গলবার'], ['wednesday', 'বুধবার'], ['thursday', 'বৃহস্পতিবার'], ['friday', 'শুক্রবার'], ['saturday', 'শনিবার']] as const
const MONTHS = [['january', 'জানুয়ারি'], ['february', 'ফেব্রুয়ারি'], ['march', 'মার্চ'], ['april', 'এপ্রিল'], ['may', 'মে'], ['june', 'জুন'], ['july', 'জুলাই'], ['august', 'আগস্ট'], ['september', 'সেপ্টেম্বর'], ['october', 'অক্টোবর'], ['november', 'নভেম্বর'], ['december', 'ডিসেম্বর']] as const
/** Days and months with their Bangla name behind them. A small model mixes them up. */
export const inBangla = (t: string) => t.replace(/\b[A-Z][a-z]+day\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b|\b(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/g, (w) => { const n = [...DAYS, ...MONTHS].find(([e]) => e === w.toLowerCase()); return n ? `${w} (${n[1]})` : w })
const daysIn = (t: string) => new Set(DAYS.flatMap(([e, b], i) => (t.toLowerCase().includes(e) || t.includes(b) ? [i] : [])))
/** A day of the week in an answer that nobody named is wrong. With one day to choose from it is put right, otherwise the answer is not used. */
export function rightDays(answer: string, from: string): string {
  const known = daysIn(from), wrong = [...daysIn(answer)].filter((d) => !known.has(d))
  if (!wrong.length) return answer
  if (wrong.length > 1 || known.size !== 1) throw new Error('The AI mixed up a day, so I threw its answer away. Tell me in a few words what to say, with the day')
  const [e, b] = DAYS[[...known][0]!]!, [we, wb] = DAYS[wrong[0]!]!
  return answer.replaceAll(wb, b).replace(new RegExp(we, 'gi'), e[0]!.toUpperCase() + e.slice(1))
}

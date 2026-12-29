// People do not speak in clean sentences. This takes out what a listener would not even notice: "uh", words said twice, and the words around a request.

/** Words that begin a request. */
export const VERB = "open|launch|start|run|close|quit|exit|show|play|pause|resume|skip|stop|set|add|put|create|make|remind|remember|tell|give|read|check|find|search|look (?:up|for|at)|google|turn|switch|mute|unmute|increase|decrease|raise|lower|move|mark|finish|complete|delete|remove|clear|empty|clean|write|draft|send|reply|answer|type|press|click|scroll|go|plan|schedule|reschedule|book|cancel|note|save|record|download|translate|convert|calculate|call|text|message|email|take|lock|shut|restart|focus|research|summari[sz]e|explain|teach|quiz|help me|wake|what(?:'s| is)|how (?:much|many|is)|where(?:'s| is)|who(?:'s| is)|when(?:'s| is)|do i have|is there|bring|get|let me (?:see|know|hear)"
const UH = "(?:u+h+m*|u+m+|uh-huh|e+rm*|a+h+m|hm+|mm+)"
/** Said twice by accident. Other words can be meant: "play Bang Bang". */
const SMALL = "the|a|an|to|my|for|of|in|on|at|and|i|is|it|you|can|please|with|this|that|me|what|how|when|where|who|do|does|if|from|or|so|we|he|she|they|your|some|could|would|i'm|i'll|it's"
/** What the speech recognition writes for something that sounds the same, where only one of the two makes sense. */
const SOUNDS: [RegExp, string][] = [
  [/\bremainder (?=to|for|about|at|that)\b/gi, 'reminder '], [/\b(?:sent|said|sat|sit|sets) ((?:me )?(?:a|an|the|another|my) (?:[\w-]+ (?:minutes?|hours?|seconds?|o'?clock|am|pm) )?(?:reminder|timer|alarm)\b)/gi, 'set $1'], [/\bcalender\b/gi, 'calendar'], [/\byou tube\b/gi, 'YouTube'],
  [/\b(open|launch|start|close|quit|on|in|to) (?:what'?s ?up|wh?ats ?app?|what sapp|what'?s app)\b/gi, '$1 WhatsApp'], [/\b(check|read|open|show me|show) (my|the|all my|new) males?\b/gi, '$1 $2 emails'], [/\b(?:to|two|too)[ -]do (?:least|lest|lists)\b/gi, 'to-do list'], [/\bremind (?:my|mr|may|mi) to\b/gi, 'remind me to']
]
const first = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** The sentence without the noises and the repeats. Everything that carries meaning stays. */
export function smooth(raw: string): string {
  if (!/[a-z]/i.test(raw)) return raw
  let s = raw.trim(), before = ''
  // "Add milk, uh, eggs" stays a list. "Set a timer, um, for five minutes" does not become one.
  s = s.replace(new RegExp(`(^|[\\s,])${UH}(?=[\\s,.!?…]|$)(?:\\.{3}|…)?`, 'g'), '$1\u0001').replace(new RegExp(`\\b(?:Uh|Um|Uhm|Umm|Uhh|Er|Erm|Hmm|Hm|Mm|Mmm|Ahm)\\b(?=[\\s,.]|$)`, 'g'), '\u0001')
  s = s.replace(/^([\p{L}']+(?: [\p{L}']+(?=\s*\u0001))?),?\s*\u0001[\s,]*/u, '$1 ').replace(/,\s*\u0001\s*,\s*(?=(?:the|a|an|my|to|for|at|on|in|of|with|from|and|that|by|about|until|every|it|me)\b)/gi, ' ').replace(/,\s*\u0001\s*,/g, ',').replace(/[\s,]*\u0001[\s,.]*/g, ' ')
  s = s.replace(/^([\p{L}']+),? you know,? /iu, '$1 ').replace(/, (?:you know|i mean|like|let'?s say),? (?=(?:the|a|an|my|to|for|at|on|in|of|with|from)\b)/gi, ' ')
  while (s !== before) {
    before = s
    s = s.replace(new RegExp(`\\b(${SMALL})(?:(?:,|\\.{3}|…|-)?\\s+\\1\\b)+`, 'gi'), '$1')
      .replace(new RegExp(`^(?!(?:bye|no|yes|ha|very|night|knock|now|there)\\b)([\\p{L}']+)(?:(?:,|\\.{3}|…|-)?\\s+\\1(?![\\p{L}'])){1,3}(?=[\\s,.!]|$)`, 'iu'), '$1')
      .replace(/^((?:[\p{L}']+ ){1,3}[\p{L}']+)(?:,|\.{3}|…|-)? \1(?![\p{L}'])/iu, '$1')
      .replace(new RegExp(`(?<![\\p{L}'])((?:${SMALL}) [\\p{L}']+|[\\p{L}']+ (?:${SMALL}))(?:,|\\.{3}|…|-)? \\1(?![\\p{L}'])`, 'giu'), '$1')
  }
  for (const [r, to] of SOUNDS) s = s.replace(r, to)
  s = s.replace(/\s+/g, ' ').replace(/ ([,.!?])/g, '$1').replace(/^[\s,.]+/, '').trim()
  return s ? (/^[A-Z]/.test(raw.trim()) ? first(s) : s) : raw
}

const BEFORE = new RegExp(`^(?:hey there|hey|okay|ok|please|asistoo|kindly|just|alright|all right|well|so|yeah so|actually|basically|quickly|oh|hold on|hang on|(?:yeah|yep|yes|listen|look|wait|now|also|alright then|by the way|one more thing|you know|i mean|my friend|bro|man|dude)(?=,| (?:can|could|would|will) you\\b)|(?:would|do) you mind(?: to)?|(?:can|could|would|will) (?:you|u)(?: please| maybe| just| quickly| kindly)*|i(?:'d| would)? (?:want|like|need) you to|you (?:have|need) to|go ahead and|is it possible to|is there any way (?:you can|you could|to)|i was wondering if you (?:can|could)|do me a favou?r(?:,? and)?|try to|make sure (?:to|you)|i want to (?=open|see the))[,\\s]+`, 'i')
const BEFORE_VERB = new RegExp(`^(?:yeah|yep|yes|listen|wait|now|also|then|and|like|hi|hello|maybe|great|cool|perfect|nice|good|thanks|thank you|right|let'?s|let us|can we|could we|shall we|we (?:should|need to|have to)|i(?:'d| would)? (?:want|like|need) to|i (?:have|need) to|help me(?: to)?(?= (?:plan my|open|find|set|add|show|search|play|make|turn|clean|check|start)\\b)|can i(?: please)?|you should|you can|you must|by the way|one more thing|again|first|next|bro|man|dude|sir|dear|i think you should|why don'?t you|how about you)[,.]?\\s+(?=(?:please |just |now |also |quickly )*(?:${VERB})\\b)`, 'i')
const AFTER = /(?:[,\s]+(?:please|for me|right now|thanks|thank you|if you can|if possible|if you (?:don'?t|do not) mind|when you can|okay|ok|will you|would you|can you|could you|bro|yaar)|,\s*(?:alright|all right|right|yeah|man|dude|sir|dear|my friend|buddy|now|quickly|quick|asap|immediately|right away|at once|you know|got it))$/i
/** Takes off the words around a request, until nothing changes. */
export function core(raw: string): string {
  let s = smooth(raw).replace(/[.!?।]+$/, ''), before = ''
  while (s !== before) { before = s; s = s.replace(BEFORE, '').replace(BEFORE_VERB, '').replace(AFTER, '').replace(/[.!?,\s]+$/, '').trim() }
  return s
}

const TURN = /[,.…]*\s+(?:oh )?(?:no,? wait|wait,? no|no,? no|no,? sorry|sorry,? no|sorry,? i mean(?:t)?|no,? i mean(?:t)?|i mean(?:t)?|scratch that|or rather|no,? actually|actually,? no)[,.…]*\s+/i
/** "Open WhatsApp, no wait, Telegram": what may have been meant instead, the most likely first. Empty when nothing was corrected. */
export function corrected(s: string): string[] {
  const at = s.search(TURN)
  if (at < 1) return []
  const old = s.slice(0, at).trim(), now = s.slice(at).replace(TURN, '').trim(), words = old.split(/\s+/), n = now.split(/\s+/).length
  if (!now) return []
  const out = [now], lead = now.split(/\s+/)[0]!.toLowerCase(), same = words.findLastIndex((w) => w.toLowerCase() === lead)
  // "for ten minutes" takes the place of "for five minutes", and otherwise the last words are replaced.
  if (same > 0) out.push([...words.slice(0, same), now].join(' '))
  for (const k of [n, n + 1, n - 1, 1]) if (k > 0 && k < words.length) out.push([...words.slice(0, words.length - k), now].join(' '))
  return [...new Set(out)]
}
/** First words that the speech recognition often gets wrong. */
const HEARD: Record<string, string> = { opened: 'open', opening: 'open', often: 'open', upon: 'open', 'hope and': 'open', 'oh pen': 'open', plate: 'play', played: 'play', playing: 'play', plays: 'play', searched: 'search', serge: 'search', surge: 'search', searching: 'search', said: 'set', sat: 'set', sets: 'set', setting: 'set', ad: 'add', at: 'add', adds: 'add', adding: 'add', red: 'read', reading: 'read', turned: 'turn', tern: 'turn', showed: 'show', shown: 'show', showing: 'show', started: 'start', starting: 'start', 'remind my to': 'remind me to', 'reminds me to': 'remind me to', 'reminded me to': 'remind me to', 'remind me too': 'remind me to', 'remind mr to': 'remind me to', 'tell my': 'tell me', 'give mean': 'give me', 'so me': 'show me', 'show my the': 'show me the' }
export function misheard(s: string): string | null {
  for (const n of [3, 2, 1]) { const w = s.split(/\s+/), k = w.slice(0, n).join(' ').toLowerCase().replace(/[,.]/g, ''), to = w.length > n ? HEARD[k] : undefined; if (to) return first([to, ...w.slice(n)].join(' ')) }
  return null
}

const at = (t: string) => (/^\d|^(?:half|quarter|noon|midnight|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(t) && !/^\d+ (?:minutes?|hours?|days?)/i.test(t) ? `at ${t}` : /^(?:\d+|an?|half an|one|two|three|five|ten) (?:minutes?|hours?|days?)/i.test(t) ? `in ${t}` : t)
const WISH = "(?:(?:i(?:'d| would)? (?:want|like|need) to |let me |can i |could i )(?:see|know|check|hear)|(?:show|tell|give) me|what(?:'s| is| are)|check)"
/** Other ways to say the same request, in the words the app already understands. */
const OTHER: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/^(?:set|put|make|add|create|leave|schedule|give)(?: me| up| down)? (?:a |an |the |another |my )?reminder(?: for me)? (?:for|on|at|in) (.{2,40}?) (?:to|that i (?:have|need) to|that i (?:must|should)) (.+)$/i, (m) => `remind me to ${m[2]} ${at(m[1]!)}`],
  // "Remind me tomorrow at 9 to call the bank": the time can also stand first.
  [/^remind me ((?:(?:on|at|in|by|next|this|tomorrow|tonight|today|day after tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b.{0,40}?)) (?:to|that i (?:have|need) to|that i (?:must|should)) (.+)$/i, (m) => `remind me to ${m[2]} ${at(m[1]!)}`],
  [/^(?:(?:set|put|make|add|create|leave|schedule|give)(?: me| up| down)? )?(?:a |an |the |another |my )?reminder(?: for me)?(?: to|:|,| that i (?:have|need) to| that i (?:must|should)) (.+)$/i, 'remind me to $1'],
  [/^(?:set|put|make|add|create|leave|schedule|give)(?: me| up| down)? (?:a |an |the |another |my )?reminder(?: for me)? about (.+)$/i, 'remind me about $1'],
  [new RegExp(`^${WISH} (?:the |my )?(?:current )?(?:time|time (?:is it|now)|what(?:'s| is) the time)(?: is it| now| please)*$`, 'i'), 'what time is it'],
  [/^(?:tell me )?what(?:'s| is) (?:the )?time(?: is it)?(?: right)?(?: now)?$|^(?:tell me )?what time it is(?: now)?$/i, 'what time is it'],
  [new RegExp(`^${WISH} (?:about )?(?:the |my )?weather(?: like)?( today| tomorrow| now)?$`, 'i'), (m) => `how is the weather${m[1] && m[1] !== ' now' ? m[1] : ' today'}`],
  [/^(?:what do we have|show me what (?:i|we) have|tell me what (?:i|we) have|what (?:have i got|have we got|i have|we have))(?: planned| to do)?( today| tomorrow)?$/i, (m) => `what do I have${m[1] ?? ' today'}`],
  [/^(?:do i have|are there|have i got|do we have) (?:any |a )?(?:meetings?|appointments?|calls?|events?)( today| tomorrow)$/i, 'what is on my calendar$1'],
  [/^(?:i(?:'d| would)? (?:want|like|need) to |let me |can i |could i )(?:see|check|look at|open|view|go to) (?:my |the )?(.{2,40})$/i, 'open $1'],
  [/^(?:i(?:'d| would)? (?:want|like) to |let me |can i )(?:listen to|hear) (?:some |a )?(?:music|songs?)$/i, 'play music'], [/^(?:i(?:'d| would)? (?:want|like) to |let me |can i )(?:listen to|hear) (.{2,60})$/i, 'play $1'],
  [/^(open|launch|start|close|quit|play|find|search|show|call|write|make|create) for me (.+)$/i, '$1 $2'], [/^(open|launch|start|close|quit) (?:the |my )?(.{2,30}?) (?:application|program|software)$/i, '$1 $2'],
  [/^((?:turn|make|put|bring|set) .{2,30}|(?:increase|decrease|raise|lower|reduce) .{2,30}|louder|quieter|brighter|darker) (?:just )?(?:a (?:little|tiny|small)? ?(?:bit|little)|slightly|some more|a little)(?: more)?$/i, '$1'],
  [/^(?:it(?:'s| is)|that(?:'s| is)|this is|the (?:sound|music|volume) is) (?:way |much |a bit |a little )?too (?:loud|noisy)$/i, 'make it quieter'], [/^(?:it(?:'s| is)|that(?:'s| is)|this is|the (?:sound|music|volume) is) (?:way |much |a bit |a little )?too (?:quiet|low|soft)$|^i (?:can(?:'t|not)|can barely) hear (?:it|you|anything|the (?:music|sound))$/i, 'make it louder'],
  [/^(?:it(?:'s| is)|the screen is|this is) (?:way |much |a bit |a little )?too bright$/i, 'make the screen darker'], [/^(?:it(?:'s| is)|the screen is|this is) (?:way |much |a bit |a little )?too dark$/i, 'make the screen brighter'],
  [/^(?:write|make|take|add|create)(?: me| down)? (?:a |another )?note (?:that says|saying|which says|with|about it|:)[,:]? (.+)$/i, 'make a note that $1'],
  [/^(?:i(?:'m| am)|we(?:'re| are)) (?:all |finally |now )?(?:done|finished|ready) with (?:the |my )?(.{2,60})$/i, 'mark $1 as done'],
  [/^(?:sum up|summari[sz]e|recap) (?:my |the )?day$/i, 'what did I do today'], [/^(?:sum up|summari[sz]e|recap) (?:my |the |this )?week$/i, 'how was my week'], [/^what did i miss(?: today)?$|^catch me up$|^fill me in$|^get me up to speed$/i, 'give me a briefing']
]
export function otherwise(raw: string): string | null {
  const s = core(raw)
  for (const [r, to] of OTHER) { const m = s.match(r); if (m) { const t = typeof to === 'string' ? s.replace(r, to) : to(m); if (t !== s) return first(t.trim()) } }
  return null
}

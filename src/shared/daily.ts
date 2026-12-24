import { readWhen, spokenWhen, type Command } from './assistant'
import { parseCapture } from './capture'
import { duration } from './everyday'

/** What people ask every day: news, the briefing, email, meetings, and searching. Read without AI, so it works at once. */
const cmd = (tool: string, args: Record<string, unknown> = {}): Command => ({ tool, args })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const TELL = "(?:(?:give|tell|read|bring|get|find)(?: me| us)?|what(?:'?s| is| are)|(?:is|are) there|do (?:you|we|i) have|i want|let me hear|let'?s hear|check|catch me up on|update me on)"
const FILL = "(?:(?:the|today'?s|my|some|any|all|a|bit|of|latest|top|new|newest|recent|breaking|daily|morning|evening|important|current|world|international|general|main) )*"
const NEWS = '(?:news|headlines?|top stories|news headlines?|news updates?|news brief(?:ing)?)'
const LATER = "(?: (?:for |of |from |in |around |right )?(?:today|now|the day|this morning|this evening|tonight|the world|yesterday))*"
/** Words that sound like "brief" and are never asked for in this way. */
const BRIEF = '(?:brief(?:ing|s)?|breif|brif|free|breeze|breathe?|breathing|briefly|grief|bribe|beef|brie|reef)'
const MEET = '(?:meeting|call|appointment|interview|session|event|consultation|video call|phone call|zoom call|zoom meeting|google meet)'
const ALSO = /\b(?:and|then) (?:then |also )?(?:add|create|make|open|remind|move|note|book|schedule|send|draft|tell|start|find|email|write|cancel|call)\b/i

/** Headlines, or what is new about one subject. */
export function newsAsked(low: string): { do: 'read' | 'about'; about?: string } | null {
  if (new RegExp(`^(?:${TELL} )?${FILL}${NEWS}${LATER}$`).test(low)) return { do: 'read' }
  if (/^(?:tell me |show me )?what(?:'?s| is)(?: been)? (?:happening|going on|new|up) (?:in|around) the world(?: today| now| right now)?$|^(?:what happened|anything new|what(?:'?s| is) new) in the (?:world|news)(?: today)?$|^(?:more|next) (?:news|headlines|stories)$/.test(low)) return { do: 'read' }
  const about = (x?: string) => { const w = x?.trim().replace(/ (?:today|now|right now|this week)$/, '') ?? ''; return w && !/^(?:it|that|this|them|him|her|me|good|bad|no)$/.test(w) ? { do: 'about' as const, about: w } : null }
  let m = low.match(new RegExp(`^(?:${TELL} )?${FILL}${NEWS} (?:about|on|regarding|related to|in|of) (.{2,80})$`)) ?? low.match(/^what(?:'?s| is) (?:the latest|new|happening) (?:about|on|with|in) (.{2,60}? (?:news|industry|sector))$/)
  if (m) return about(m[1])
  if ((m = low.match(new RegExp(`^(?:${TELL} )?${FILL}([\\p{L}\\p{N}&' -]{2,40}?) ${NEWS}${LATER}$`, 'u'))) && m[1]!.split(' ').length <= 3 && !/\b(?:open|show|delete|save|close|stop|no|good|bad|add|remove|turn|go|hide|the|page|source)\b/.test(m[1]!)) return about(m[1])
  return null
}

/** "Fix a meeting with Rahim tomorrow at 3". What is missing is asked for by the app. */
function meetingAsked(s: string, now: Date): Command | null {
  const m = s.match(new RegExp(`^(?:fix|fix up|set up|setup|set|schedule|arrange|book|plan|organi[sz]e|put|make|create|add|i have|i(?:'ve| have) got|there(?:'s| is))(?: me)? (?:up )?(?:a |an |my |the |another )?(?:new )?((?:[\\p{L}'-]+ )?${MEET}\\b.*)$`, 'iu'))
  if (!m || ALSO.test(s) || /\bto[ -]?do\b|\btasks?\b|\bremind/i.test(s) || /\b(?:every|each|weekly|daily|monthly|if|unless|notes?|agenda|invit\w*|link)\b/i.test(m[1]!) || /^(?:phone )?call (?:me|him|her|them)\b/i.test(m[1]!)) return null
  // "I have a call tomorrow at 4" is worth writing down only when a time is said.
  const told = /^(?:i have|i'?ve got|there)/i.test(s)
  const d = /\bfor (?:an?|\d+|one|two|three|half|fifteen|twenty|thirty|forty|sixty|ninety)\b.*\b(?:hours?|minutes?|mins?)\b/i.test(m[1]!) ? duration(m[1]!) : null
  const body = d ? d.rest.replace(/\s*\bfor(?=\s|$)(?!\s+[\p{L}])/iu, ' ').replace(/\s+/g, ' ').trim() : m[1]!.trim()
  const t = parseCapture(spokenWhen(body, now), now), title = cap(t.title.replace(/[,\s]+(?:by|on|at|before|for|from|in the)$/i, '').replace(/[,\s]+/g, ' ').trim())
  if (told && !(t.dueDate && t.dueTime)) return null
  if (title.length < 3 || title.length > 120) return null
  return cmd('add_event', { title, when: [t.dueDate, t.dueTime].filter(Boolean).join(' '), ...(d && { minutes: Math.round(d.seconds / 60) }) })
}

export function daily(raw: string, now = new Date()): Command | null {
  const s = raw.trim().replace(/[.!?]+$/, '').replace(/^(?:please |can you |could you |i want you to |i want to )+/i, '').replace(/\s+/g, ' '), low = s.toLowerCase().replace(/’/g, "'")
  let m: RegExpMatchArray | null
  if (new RegExp(`^(?:give|read|tell|get)(?: me)? (?:a|the|my|an|today'?s)? ?(?:(?:quick|short|daily|morning|full|little|today'?s) )*${BRIEF}(?: (?:about|on|of|for) (?:my |the )?(?:day|today|this morning|everything))?(?: today)?$`).test(low) || /^brief me(?: (?:on|about|for) (?:my |the )?(?:day|today|everything))?(?: today)?$|^(?:what(?:'?s| is) )?(?:my |the |today'?s )?(?:daily |morning )?brief(?:ing)?(?: (?:for )?today)?$|^(?:catch me up|fill me in|bring me up to date|update me)(?: (?:on|about) (?:my day|today|everything))?$/.test(low)) return cmd('briefing')
  const news = newsAsked(low)
  if (news) return cmd('news', { ...news })
  // Email. Going through them one by one has its own place, in work.ts.
  if (/^(?:do i have|have i got|did i get|are there|is there|any|how many|got any|what(?:'?s| is) (?:new )?in)(?: any| my| the| some)?(?: (?:new|unread|important|urgent|fresh))* (?:e-?mails?|mails?|inbox)(?: today| now| for me| do i have| did i get| in my inbox| (?:to|that need(?:s)? an?) (?:answer|reply))*$/.test(low) && !/\bfrom\b/.test(low)) return cmd('inbox', { important: /important|urgent|answer|reply/.test(low) })
  if ((m = s.match(new RegExp(`^(?:cancel|delete|remove|call off|drop) (?:my |the |our |that )?((?:next )?(?:[\\p{L}'-]+ ){0,3}${MEET}\\b(?! (?:notes?|recording)).*)$`, 'iu'))) && !ALSO.test(s) && !/\b(?:all|every|task|reminder|alarm|timer|and)\b/i.test(m[1]!)) return cmd('cancel_event', { event: m[1] })
  const meet = meetingAsked(s, now)
  if (meet) return meet
  if ((m = s.match(/^(?:move|push|postpone|shift|reschedule|delay|change) (?:my |the )?(?:task|to-?do)(?: called| named| of)? (.+?) (?:to|until|till|for) (.+)$/i)) && readWhen(m[2]!, now)) return cmd('move_task', { task: m[1], when: m[2] })
  if ((m = s.match(/^(?:reschedule|postpone) (?:my |the )?(.+?) (?:for|on) (.+)$/i)) && !/\bto\b/i.test(s) && readWhen(m[2]!, now) && !/\b(?:all|every|tasks)\b/i.test(m[1]!)) return new RegExp(`\\b${MEET}\\b`, 'i').test(m[1]!) && !/^call /i.test(m[1]!) ? cmd('move_event', { event: m[1], when: m[2] }) : cmd('move_task', { task: m[1]!.replace(/^task | task$/gi, ''), when: m[2] })
  if ((m = s.match(/^(?:move|push|postpone|shift|reschedule|delay) (?:my |the )?(.+?) task (?:to|until|till|for) (.+)$/i)) && readWhen(m[2]!, now) && !/\b(?:all|every|and|late|overdue|open)\b/i.test(m[1]!)) return cmd('move_task', { task: m[1], when: m[2] })
  if ((m = s.match(/^(?:add|put) (?!(?:a |an |the |my )?(?:task|reminder)\b)(.+?) (?:to|on|in) (?:my |the )?(?:to[ -]?dos?(?: list)?|task list|(?:list of )?things to do(?: list)?)$/i)) && !/,|\band\b/i.test(m[1]!)) { const t = parseCapture(spokenWhen(m[1]!, now), now); return cmd('add_task', { title: cap(t.title), when: [t.dueDate, t.dueTime].filter(Boolean).join(' '), priority: 'normal' }) }
  if (/^(?:reschedule|rearrange|reorgani[sz]e|re-?plan)(?: all)? (?:my |the )?(?:tasks?|day|schedule|to-?dos?|to-?do list|today)(?: (?:for|again|for me|today))*$/.test(low)) return cmd('plan_day')
  // Searching and playing in one breath
  const SITE = '(google|youtube|linkedin|maps|google maps|wikipedia)', site = (x: string) => x.toLowerCase().replace('google maps', 'maps')
  if ((m = s.match(new RegExp(`^(?:search|look|find)(?: something)? (?:on|in|with|through|at) ${SITE}(?: for| about)? (.+)$`, 'i'))) || (m = s.match(new RegExp(`^(?:open|go to) ${SITE} and (?:search|look|find|type)(?: for| up)? (.+)$`, 'i'))) || (m = s.match(/^(?:do )?(?:a )?(google|youtube) search (?:for|on|about) (.+)$/i))) return cmd('search_web', { site: site(m[1]!), query: m[2] })
  if ((m = s.match(/^(?:open|go to|start) (?:my |the )?(?:browser|chrome|google chrome|safari|firefox|edge) and (?:search|look|google|find)(?: for| up)? (.+?)(?: on google)?$/i))) return cmd('search_web', { site: 'google', query: m[1] })
  if ((m = s.match(/^(?:open|go to|start|launch) (youtube|spotify|apple music) and (?:play|put on|find|start|search)(?: for)?(?: some)? (.+)$/i)) || (m = s.match(/^(?:play|put on) (?!(?:some |my |the )?(?:music|songs?|something|a song)\b)(.+) (?:on|in|from) (youtube|spotify|apple music)$/i)?.map((x, i, l) => (i === 1 ? l[2]! : i === 2 ? l[1]! : x)) as RegExpMatchArray | null)) return cmd('music', { do: 'find', what: m[2], where: m[1]!.toLowerCase() })
  if ((m = s.match(/^(?:help me |i need |i want )?(?:to |with )?(?:(?:do |some |a )*research|researching)(?: on| about| into| for)? (.{3,200})$/i)) && !/^(?:paper|project|assignment|proposal|notes?|task)\b/i.test(m[1]!)) return cmd('research', { topic: m[1] })
  // Its own small window
  if ((m = low.match(/^(?:make|move|put|set|show|change|keep) (?:the |your |my )?(?:talk(?:ing)?|voice|small|listening) window (?:to |in |on |at )?(?:the |a |be )?(.+)$/)) || (m = low.match(/^(?:make|move|put) yourself (?:to |in |on |at )?(?:the )?(small(?:er)?|big(?:ger)?|(?:top|bottom|left|right|middle|cent(?:er|re)).*)$/))) {
    const x = m[1]!, size = /small|tiny|compact|narrow/.test(x) ? 'small' : /big|large|normal|wide/.test(x) ? 'normal' : '', place = /top/.test(x) ? 'top' : /left/.test(x) ? 'left' : /middle|cent/.test(x) ? 'middle' : /right|bottom|corner/.test(x) ? 'right' : ''
    if (size) return cmd('change_setting', { setting: 'talk window', value: size }); if (place) return cmd('change_setting', { setting: 'talk window place', value: place })
  }
  // The computer
  if (/^(?:quit|close|exit|shut)(?: down)? (?:all|every(?:thing)?)(?: (?:of )?(?:the |my |other |open |running )*(?:apps?|applications?|programs?|windows))?(?: that (?:is|are) open| on my (?:mac|laptop|computer))?$/.test(low)) return cmd('quit_all')
  if (/^(?:(?:turn|switch) (?:on|off) (?:the |my )?bluetooth|(?:turn|switch) (?:the |my )?bluetooth (?:on|off)|bluetooth (?:on|off)|(?:connect|disconnect|disable|enable) (?:the |my |a )?bluetooth.*|(?:open|show) (?:the )?bluetooth(?: settings)?)$/.test(low)) return cmd('panel', { what: 'bluetooth' })
  return null
}

/** What may follow headlines that were just read: "open the second one", "more about the first one", "save the third". */
export function newsStep(said: string): { do: 'open' | 'more' | 'save'; n: number } | { do: 'next' } | null {
  const low = said.toLowerCase().trim().replace(/[.!?]+$/, '')
  if (/^(?:more|next|go on|continue|(?:and )?(?:what|anything) else|more news|more headlines|the next ones?|keep going)$/.test(low)) return { do: 'next' }
  const m = low.match(/^(?:(open|show|read|tell|give|more|explain|save|keep|what)\b)?.*?\b(first|second|third|fourth|fifth|last|(?:number |story )(?:one|two|three|four|five|[1-5]))(?: one| story| news| article| headline)?(?: for (?:me|later)| about)?$/)
  if (!m || low.split(' ').length > 9) return null
  const w = m[2]!.replace(/^(?:number|story) /, ''), n = w === 'last' ? -1 : ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(w) >= 0 ? ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(w) : /\d/.test(w) ? Number(w) - 1 : ['one', 'two', 'three', 'four', 'five'].indexOf(w)
  return { do: /^(?:open|show)$/.test(m[1] ?? '') ? 'open' : /^(?:save|keep)$/.test(m[1] ?? '') ? 'save' : 'more', n }
}

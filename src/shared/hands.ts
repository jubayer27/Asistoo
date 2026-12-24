import { distance, named } from './assistant'
import { digits, punctuate } from './everyday'

/** stay: every sentence is a request, without the name. dictate: every sentence is typed. */
export type Mode = '' | 'stay' | 'dictate'
export type Hand =
  | { do: 'click'; what: string; how: '' | 'double' | 'right' } | { do: 'here'; how: '' | 'double' | 'right' }
  | { do: 'key'; key: string; times: number; say: string } | { do: 'scroll'; how: 'up' | 'down' | 'left' | 'right'; times: number }
  | { do: 'type'; text: string; enter?: boolean } | { do: 'numbers'; on: boolean } | { do: 'mode'; mode: Mode }
  | { do: 'take'; words: number /** 0: what was typed last, -1: everything */ }
/** Something on the screen that can be used. */
export interface Thing { i: number; role: string; name: string; x: number; y: number; w: number; h: number }

const NAMES: Record<string, string> = {
  enter: 'return', return: 'return', escape: 'escape', esc: 'escape', tab: 'tab', space: 'space', 'space bar': 'space', spacebar: 'space', backspace: 'delete', delete: 'delete', 'forward delete': 'forwarddelete', home: 'home', end: 'end',
  'page up': 'pageup', 'page down': 'pagedown', 'up arrow': 'up', 'down arrow': 'down', 'left arrow': 'left', 'right arrow': 'right', 'arrow up': 'up', 'arrow down': 'down', 'arrow left': 'left', 'arrow right': 'right', up: 'up', down: 'down', left: 'left', right: 'right',
  comma: ',', slash: '/', period: '.', dot: '.', minus: '-', plus: '=', equals: '='
}
const WITH: Record<string, string> = { command: 'cmd', cmd: 'cmd', control: 'ctrl', ctrl: 'ctrl', option: 'alt', alt: 'alt', shift: 'shift' }
/** "Command shift s" becomes cmd+shift+s. Null when it is not a key. */
export function keyOf(say: string): string | null {
  let s = say.toLowerCase().replace(/[+,]/g, ' ').replace(/\b(?:and|plus|the|key|button)\b/g, ' ').replace(/\s+/g, ' ').trim()
  const held: string[] = []
  for (let m; (m = s.match(/^(command|cmd|control|ctrl|option|alt|shift)(?:\s+|$)(.*)$/)); s = m[2]!) if (!held.includes(WITH[m[1]!]!)) held.push(WITH[m[1]!]!)
  const last = NAMES[s] ?? (/^f(?:[1-9]|1[0-2])$/.test(s) || (held.length && /^[a-z0-9]$/.test(s)) ? s : null)
  return last && [...held, last].join('+')
}
/** What people do most, in the words they use. */
const DOES: [RegExp, string, string][] = [
  [/^save(?: it| (?:this|the|my) (?:file|document|doc|sheet|spreadsheet|presentation|work|changes))$/, 'cmd+s', 'Saved'],
  [/^copy(?: (?:it|that|this|the (?:selection|selected text)))?$/, 'cmd+c', 'Copied'], [/^cut(?: (?:it|that|this|the (?:selection|selected text)))?$/, 'cmd+x', 'Cut'],
  [/^paste(?: (?:it|that|this))?(?: here)?$/, 'cmd+v', 'Pasted'], [/^select (?:all|everything|all (?:of )?(?:it|the text))$/, 'cmd+a', 'Selected everything'], [/^redo(?: (?:it|that))?$/, 'cmd+shift+z', 'Redone'],
  [/^(?:open )?(?:a )?new tab$/, 'cmd+t', 'New tab'], [/^close (?:this|the|current|that) tab$|^close tab$/, 'cmd+w', 'Closed the tab'], [/^(?:reopen|bring back|restore) (?:the |that |my )?(?:last |closed )*tab$/, 'cmd+shift+t', 'Opened the tab again'],
  [/^(?:go to (?:the )?)?next tab$/, 'ctrl+tab', 'Next tab'], [/^(?:go to (?:the )?)?(?:previous|last) tab$/, 'ctrl+shift+tab', 'Previous tab'],
  [/^close (?:this|the|current|that) window$|^close window$/, 'cmd+w', 'Closed the window'], [/^(?:open )?(?:a )?new window$/, 'cmd+n', 'New window'], [/^minimi[sz]e(?: (?:this|the|it)(?: window)?)?$/, 'cmd+m', 'Minimised'],
  [/^(?:refresh|reload)(?: (?:it|this|the|this page|the page|page))?$/, 'cmd+r', 'Reloaded'], [/^go back(?: a page| one page)?$/, 'cmd+[', 'Went back'], [/^go forward(?: a page| one page)?$/, 'cmd+]', 'Went forward'],
  [/^zoom in$/, 'cmd+=', 'Zoomed in'], [/^zoom out$/, 'cmd+-', 'Zoomed out'], [/^print (?:this|it|this page|the page|the document)$/, 'cmd+p', 'Opened printing'],
  [/^(?:go to |click )?(?:the )?address bar$/, 'cmd+l', 'In the address bar'], [/^(?:switch|change|next) (?:app|application)s?$|^switch back$/, 'cmd+tab', 'Switched the app'], [/^next window$|^switch windows?$/, 'cmd+`', 'Next window'],
  [/^new line$|^next line$/, 'shift+return', 'New line']
]
const STAY = /^(?:(?:keep|stay|continue|always) listening(?: to me)?|stay with me|listen (?:to me )?(?:all the time|continuously)|(?:start |turn on |switch on |enable |go )?(?:hands?[- ]?free|voice control|control)(?: mode)?(?: on)?|i(?:'ll| will| want to| would like to) (?:control|use) (?:it|(?:the|my|this) (?:computer|mac|laptop|pc)) (?:by|with|using) (?:my )?voice|(?:take|let me) (?:voice )?control)$/
const WRITE = /^(?:(?:start|begin|turn on|switch on|enable|take) )?(?:(?:a |the )?dictation|dictating|voice typing|voice type|typing(?: for me)?|typing mode|dictation mode|voice typing mode)(?: on| mode)?$|^dictate$|^(?:type|write)(?: down)? (?:what|everything|whatever) i (?:say|speak|am saying)$|^take (?:a )?dictation$|^(?:টাইপ করো|লেখা শুরু করো|ডিক্টেশন)$/
const QUIT = /^(?:stop|end|finish|exit|quit|turn off|switch off|disable|leave)(?: the)? (?:dictation|dictating|voice typing|typing|dictation mode|typing mode|writing)$|^(?:dictation|voice typing) off$|^i(?:'m| am) done (?:typing|dictating)$|^(?:টাইপ|লেখা|ডিক্টেশন) (?:বন্ধ|শেষ)(?: করো)?$/
const REST = /^(?:stop listening(?: to me| now)?|(?:stop|end|exit|leave|turn off|switch off|disable) (?:the )?(?:hands?[- ]?free|voice control|control)(?: mode)?|(?:hands?[- ]?free|voice control)(?: mode)? off|go to sleep|you can rest|take a rest|শোনা বন্ধ করো)$/
const KIND = '(?: (?:button|link|icon|menu item|menu|tab|checkbox|check box|option|switch|field|box|text field|text box|bar|entry|item))'
const count = (w?: string) => { const n = Number(digits(` ${w ?? ''} `).trim()); return n > 0 && n < 100 ? Math.floor(n) : w === 'twice' ? 2 : 1 }
const clean = (raw: string) => raw.trim().replace(/[.!?।]+$/, '').replace(/^(?:(?:ok|okay|please|now|and|then|just|can you|could you)[, ]+)+/i, '').replace(/[, ]+(?:please|for me|now)$/i, '')

/** Requests to click, type, scroll and press keys. inMode: during a conversation about the computer more words are understood, because nothing else is meant. */
export function hand(raw: string, inMode = false): Hand | null {
  const s = clean(raw), low = s.toLowerCase().replace(/’/g, "'")
  let m: RegExpMatchArray | null
  if (STAY.test(low)) return { do: 'mode', mode: 'stay' }
  if (WRITE.test(low)) return { do: 'mode', mode: 'dictate' }
  if (QUIT.test(low) || REST.test(low)) return { do: 'mode', mode: '' }
  if (/^(?:show|give)(?: me)? (?:the |some |all )?(?:numbers|labels)(?: on (?:the |my )?screen)?$|^what can i click(?: on)?(?: here)?$|^numbers$/.test(low)) return { do: 'numbers', on: true }
  if (/^(?:hide|remove|close|clear|no) (?:the )?(?:numbers|labels)$/.test(low)) return { do: 'numbers', on: false }
  if (inMode && (m = low.match(/^(?:number )?(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|[a-z]+ty(?:[ -][a-z]+)?|[a-z]+teen|eleven|twelve)$/)) && Number(digits(` ${m[1]} `))) return { do: 'click', what: String(Number(digits(` ${m[1]} `))), how: '' }
  if ((m = low.match(/^(?:(double|right)[- ]?)?click(?: (?:here|it|this|that|there|on it|on this|on that))?$/))) return { do: 'here', how: (m[1] ?? '') as '' }
  for (const [re, key, say] of DOES) if (re.test(low)) return { do: 'key', key, times: 1, say }
  if ((m = low.match(/^(?:scroll|go|move|page) (up|down|left|right)(?: (?:a )?(bit|little|lot|page|more|(?:\d+|[a-z]+) times|twice))?(?: (?:on )?(?:the |this )?page)?$/)) && (/^(?:scroll|page)/.test(low) || inMode)) return { do: 'scroll', how: m[1] as 'up', times: /bit|little/.test(m[2] ?? '') ? 4 : /lot/.test(m[2] ?? '') ? 30 : Math.min(40, 10 * count(m[2]?.replace(' times', ''))) }
  if ((m = low.match(/^(?:scroll |go |jump )(?:all the way )?(?:to )?(?:the )?(?:very )?(top|bottom|beginning|end)(?: of (?:the |this )?(?:page|document|list))?$/))) return { do: 'key', key: /top|beg/.test(m[1]!) ? 'cmd+up' : 'cmd+down', times: 1, say: /top|beg/.test(m[1]!) ? 'At the top' : 'At the end' }
  if ((m = low.match(/^(?:press|hit|push|tap)(?: on)? (.+?)(?: (once|twice|(?:\d+|[a-z]+) times))?$/))) { const key = keyOf(m[1]!); if (key) return { do: 'key', key, times: count(m[2]?.replace(' times', '')), say: `Pressed ${m[1]!.replace(/^the | key$/g, '')}` } }
  if (inMode && /^(?:enter|escape|backspace|tab)$/.test(low)) return { do: 'key', key: keyOf(low)!, times: 1, say: `Pressed ${low}` }
  if ((m = s.match(/^type(?: this| out| in| the following)?(?: here| in here)?[:,]?\s+(.+?)(?:,? and (?:then )?(?:press|hit) (?:enter|return))?$/i)) && !/^(?:of|for me)\b/i.test(m[1]!)) return { do: 'type', text: punctuate(m[1]!), ...(/ (?:press|hit) (?:enter|return)$/i.test(s) && { enter: true }) }
  if ((m = low.match(/^(?:scratch|delete|remove|erase) (?:that|what i (?:just )?(?:said|typed))$|^scratch it$/)) && inMode) return { do: 'take', words: 0 }
  if ((m = low.match(/^(?:delete|erase|remove) (?:the )?(?:last|previous) (?:(\d+|[a-z]+) )?words?$/))) return { do: 'take', words: count(m[1]) }
  if (/^(?:delete|erase|clear) (?:all(?: (?:of it|the text|this text))?|everything(?: (?:i typed|in (?:this|the) (?:field|box)))?|the (?:field|text box))$/.test(low) && inMode) return { do: 'take', words: -1 }
  if ((m = s.match(/^(?:go to|click (?:in|into)|put (?:me|the cursor) in|focus(?: on)?) (?:the |my )?(.{1,40}?) (?:field|box|text field|text box|search bar)$/i))) return { do: 'click', what: m[1]!, how: '' }
  // Clicking something by the words on it
  const ways = inMode ? '(?:click|tap|press|hit|select|choose|uncheck|focus)' : '(?:click|tap|press|hit)'
  if ((m = s.match(new RegExp(`^(?:(double|right)[- ]?click|${ways})(?: on| in| into)? (?:the |my )?(.{1,80}?)(${KIND})?$`, 'i')))) {
    const what = m[2]!.replace(/^["“]|["”]$/g, '').trim()
    const nth = ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(what.toLowerCase().replace(/ one$/, ''))
    if (nth >= 0) return inMode ? { do: 'click', what: String(nth + 1), how: '' } : null
    if (what && !/^(?:it|that|this|here)$/i.test(what)) return { do: 'click', what: /^number /i.test(what) || /^\S+$/.test(what) && Number(digits(` ${what} `)) ? digits(` ${what.replace(/^number /i, '')} `).trim() : what, how: (m[1]?.toLowerCase() ?? '') as '' }
  }
  return null
}
/** While dictating, only these whole sentences are commands. Everything else is what the user wants to write. */
export function inDictation(raw: string): Hand | null {
  const s = clean(raw), low = s.toLowerCase().replace(/’/g, "'")
  if (QUIT.test(low) || REST.test(low)) return { do: 'mode', mode: '' }
  if (/^(?:scratch that|delete that|erase that|(?:delete|remove|erase) (?:the )?(?:last|previous) sentence)$/.test(low)) return { do: 'take', words: 0 }
  if (/^(?:delete|erase) everything$/.test(low)) return { do: 'take', words: -1 }
  if (/^new paragraph$|^(?:নতুন প্যারা)$/.test(low)) return { do: 'key', key: 'shift+return', times: 2, say: 'New paragraph' }
  if (/^নতুন লাইন$/.test(low)) return { do: 'key', key: 'shift+return', times: 1, say: 'New line' }
  const h = hand(s, true)
  return h && (h.do === 'take' || (h.do === 'key' && /^(?:press|hit|select all|new line|next line|undo|redo|paste)\b/.test(low))) ? h : null
}

const ROLES: Record<string, RegExp> = { button: /Button|Tab|MenuItem/, link: /Link/, menu: /Menu|PopUp/, tab: /Tab|Radio/, field: /Text|Combo|Search/, box: /Text|Combo|Search|Check/, checkbox: /Check|Switch/ }
/** What the user means by a name. Several come back when they fit equally well. */
export function pickThing(what: string, all: Thing[], kind = ''): Thing[] {
  const say = what.toLowerCase().trim(), list = all.filter((t) => t.name)
  const flat = (x: string) => x.toLowerCase().replace(/[…]|\.\.\.$/g, '').replace(/\s+/g, ' ').trim()
  for (const test of [(t: Thing) => flat(t.name) === say, (t: Thing) => flat(t.name).startsWith(`${say} `), (t: Thing) => ` ${flat(t.name)} `.includes(` ${say} `)]) { const l = list.filter(test); if (l.length) return best(l, kind) }
  const l = named(what, list, (t) => t.name)
  if (l.length) return best(l, kind)
  const near = say.length > 3 ? list.filter((t) => distance(flat(t.name), say) <= (say.length > 5 ? 2 : 1)) : []
  if (near.length) return best(near, kind)
  // "The search field" of an app that gives it no name.
  const role = Object.entries(ROLES).find(([k]) => k === kind)?.[1]
  return /^(?:search|text|input|message)$/.test(say) || role === ROLES.field ? all.filter((t) => ROLES.field!.test(t.role)).slice(0, 9) : []
}
function best(l: Thing[], kind: string): Thing[] {
  const role = ROLES[kind], fit = role ? l.filter((t) => role.test(t.role)) : [], a = fit.length ? fit : l
  // The same thing is often there twice: a button, and the row around it.
  const real = a.filter((t) => !/^(?:Cell|Row)$/.test(t.role)), b = real.length ? real : a
  return b.filter((t, i) => b.findIndex((o) => Math.abs(o.x + o.w / 2 - t.x - t.w / 2) < 6 && Math.abs(o.y + o.h / 2 - t.y - t.h / 2) < 6 && o.w > 0) === i || t.w === 0)
}
export const kindOf = (raw: string) => { const k = clean(raw).toLowerCase().match(/(button|link|menu|tab|field|bar|checkbox|check box|box)$/)?.[1]; return !k ? '' : k === 'check box' ? 'checkbox' : k === 'bar' ? 'field' : k }

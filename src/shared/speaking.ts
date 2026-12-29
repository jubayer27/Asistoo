import { human } from './warmth'

/** The natural voices that can be chosen. The number is the voice's place in the Kokoro file. */
export const VOICES: [string, string, number][] = [['heart', 'Heart, American woman', 3], ['bella', 'Bella, American woman', 2], ['sarah', 'Sarah, American woman', 9], ['aoede', 'Aoede, American woman', 1], ['kore', 'Kore, American woman', 5], ['nicole', 'Nicole, American woman, soft', 6], ['michael', 'Michael, American man', 16], ['fenrir', 'Fenrir, American man', 14], ['puck', 'Puck, American man', 18], ['emma', 'Emma, British woman', 21], ['isabella', 'Isabella, British woman', 22], ['george', 'George, British man', 26], ['fable', 'Fable, British man', 25]]
export const SPEEDS: [number, string][] = [[0.85, 'Slower'], [1, 'Normal'], [1.15, 'Faster'], [1.3, 'Fastest']]

/** Said when an answer takes a moment, so that it is clear the request was heard. */
const THINKING = ['Let me check.', 'Let me look.', 'Hmm, let me think.', 'Good question, let me see.'], DOING = ['One moment.', 'On it.', 'Give me a second.']
export const WAIT = [...THINKING, ...DOING]
/** Somebody who is asked something thinks, and somebody who is told to do something begins. */
export const waitFor = (said: string, n: number) => { const l = /\?\s*$|^(?:(?:hey|so|and|okay|ok)[, ]+)*(?:what|who|where|when|why|how|which|is|are|do|does|did|can|could|should|was|were|tell me)\b/i.test(said.trim()) ? THINKING : DOING; return l[n % l.length]! }
/** When only its name was said. */
export const HERE = ['Yes?', "I'm here.", "I'm listening."]
export const greeting = (now: Date) => `Good ${now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening'}`
/** Whether a sentence sounds complete, or the user is only thinking about the next word. */
const HALF = /^(?:(?:please|can you|could you) )?(?:(?:set|start) (?:a |an |the |my )?(?:[a-z]+ )?(?:timer|alarm)(?: for(?: \d+)?)?|(?:move|push|postpone|reschedule) (?:(?!\bto\b|\buntil\b|\btill\b).)+|how many days|.* (?:until|till|to next|on next|every))$/i
export const finished = (t: string) => !HALF.test(t.trim().replace(/[.?!,]+$/, '')) && /\p{L}{2}/u.test(t) && !/(?:\b(?:a|an|the|to|too|and|or|but|of|for|with|at|on|in|about|from|by|my|that|is|are|if|when|because|then|um|uh|remind me|call|add|create|make|tell|ask)|,|\.\.\.|…)$/i.test(t.trim().replace(/(?<!\.)[.?!]$/, '')) && !/^(?:(?:please|hey|ok|okay|asistoo|so|well)[.,]?\s*)+$/i.test(t.trim())

const LETTERS: [RegExp, string][] = [[/[ঀ-৥ৰ-৿]/, 'bn'], [/[ऀ-ॿ]/, 'hi'], [/[؀-ۿ]/, 'ar'], [/[぀-ヿ]/, 'ja'], [/[가-힯]/, 'ko'], [/[一-鿿]/, 'zh'], [/[Ѐ-ӿ]/, 'ru']]
/** The language of a piece of text, judged by its letters. */
export const spokenIn = (text: string) => LETTERS.find(([r]) => r.test(text.replace(/৳/g, '')))?.[1] ?? 'en'

/** Cuts an answer into sentences, so that the first one can be heard while the rest is prepared. */
export function sentences(text: string): string[] {
  const out: string[] = []
  for (const line of text.replace(/\r/g, '').split('\n')) {
    // Where something comes from is shown, but not read aloud.
    if (/^Sources?:|^https?:/.test(line)) continue
    const clean = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_#`]/g, '').trim()
    let from = 0
    for (const m of clean.matchAll(/[.!?।]+["')\]]*\s+/g)) {
      const end = m.index + m[0].length, before = clean.slice(from, m.index)
      if (m[0][0] === '.' && (/\b(mr|mrs|ms|dr|prof|st|vs|no|e\.g|i\.e|[a-z])$/i.test(before) || /^[a-z]/.test(clean.slice(end))) && !/\b[ap]\.m$/i.test(before)) continue
      out.push(clean.slice(from, end).trim()); from = end
    }
    let rest = clean.slice(from).trim()
    if (rest) out.push(/[.!?।:,;]$/.test(rest) ? rest : `${rest}.`)
  }
  // The voice cannot read very long pieces at once.
  return out.flatMap((s) => {
    const parts: string[] = []
    while (s.length > 240) { const cut = Math.max(s.lastIndexOf(', ', 240), s.lastIndexOf('; ', 240)) + 1 || s.lastIndexOf(' ', 240) + 1 || 240; parts.push(s.slice(0, cut).trim()); s = s.slice(cut).trim() }
    return [...parts, s]
  }).filter((s) => /[\p{L}\p{N}]/u.test(s))
}

/** The pieces to read one after the other. The first sentence is split at a comma, so that the voice starts sooner. While the text is still being written, the last piece may not be complete and is left out. */
export function phrases(text: string, whole = true): string[] {
  // The number of a list item can arrive before its words.
  const all = sentences(whole ? text : text.replace(/(^|\n)\s*(?:\d+[.)]?|[-*•]+)?\s*$/, '$1')), first = all[0], cut = first && first.length > 45 ? first.slice(18).search(/[,;:] /) : -1
  if (cut >= 0) all.splice(0, 1, first!.slice(0, 19 + cut), first!.slice(19 + cut).trim())
  return whole ? all : all.slice(0, -1)
}

/** "I'm" and "I am" are the same sentence, which is not read twice. */
const said = (t: string) => human(t).replace(/^(?:Hmm|Sorry|I looked)?,? ?(?:but )?/, '').toLowerCase()
/** Follows an answer while it is being written and gives every piece exactly once. Long answers are read in part; the rest is on the screen. */
export function reader(max = 6) {
  let before = '', given: string[] = [], count = 0, told = false
  const take = (list: string[]) => { const fresh = list.slice(given.length), room = Math.max(0, max - count); given = given.concat(fresh); count += fresh.length; const tell = count > max && !told; told ||= tell; return tell ? [...fresh.slice(0, room), 'The rest is on the screen.'] : fresh.slice(0, room) }
  return {
    get started() { return given.length > 0 },
    more(soFar: string) {
      // The AI starts over after it has looked something up.
      if (!soFar.startsWith(before)) { given = []; count = 0 }
      before = soFar
      return take(phrases(soFar, false))
    },
    /** The final text can differ, for example when the app itself says what was done. */
    end(text: string, most = max) { max = most; const all = phrases(text); if (!all[0] || !given[0] || said(all[0]) !== said(given[0])) { given = []; count = 0 } return take(all) }
  }
}

const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '')
const list = (t: string) => t.trim().split(/\s+/).filter((w) => bare(w))
/** The accurate model has written down the beginning of a sentence and the quick one all of it. Where the two agree, the rest can be added to the beginning. Null when they do not. */
export function carryOn(begin: string, whole: string): { text: string; rest: string[] } | null {
  const a = list(begin), b = list(whole)
  // The last word may have been cut in half when the beginning was heard.
  for (const cut of [0, 1]) {
    const n = a.length - cut, last = a.slice(Math.max(0, n - 3), n).map(bare)
    if (n < 3) return null
    for (const d of [0, 1, -1, 2, -2]) {
      const to = n + d
      if (to < 3 || to > b.length || b.slice(to - 3, to).map(bare).join(' ') !== last.join(' ')) continue
      const rest = b.slice(to)
      return { rest, text: [...a.slice(0, n - 1), rest.length ? a[n - 1]!.replace(/[.,!?]+$/, '') : a[n - 1]!, ...rest].join(' ') }
    }
  }
  return null
}
const DATES = /^(?:i|i'm|i'll|i've|i'd|mon|tues|wednes|thurs|fri|satur|sun)(?:day)?s?$|^(?:january|february|march|april|may|june|july|august|september|october|november|december)$/i
/** A sentence that seems to end in the middle was often cut in the wrong place, such as "the form too. The university". Said again with all the words, it comes out right. */
export const unbroken = (t: string) => !/[.!?…]\s/.test(t.trim().split(/\s+/).slice(3).join(' '))
/** Words that the quick model writes reliably: few, with no names and no large numbers in them. near: whether a word sounds like a name the user has. */
export const easy = (rest: string[], near: (word: string) => boolean) => rest.length <= 8 && rest.every((w) => { const x = w.replace(/[^\p{L}\p{N}'’]/gu, ''); return DATES.test(x) || (!/^\p{Lu}/u.test(x) && !(Number(x.replace(/\D/g, '')) > 12) && !near(bare(w))) })

const SHORT: [RegExp, string][] = [
  [/\b(I|you|we|they|he|she|it|that|there) will(?= [a-z])/gi, "$1'll"], [/\bI am(?= [a-z])/g, "I'm"], [/\b(you|we|they) are(?= [a-z])/gi, "$1're"], [/\b(it|that|there|he|she|what|here) is(?= [a-z\d])/gi, "$1's"],
  [/\b(I|you|we|they) have(?= (?:a|an|the|no|\d|to|not)\b)/gi, '$1 have'], [/\b(I|you|we|they) have(?= [a-z]+(?:ed|en|ne|t)\b)/gi, "$1've"],
  [/\bcannot\b/g, "can't"], [/\bCannot\b/g, "Can't"], [/\b(do|does|did|is|are|was|were|has|have|could|would|should) not\b/gi, "$1n't"], [/\bwill not\b/g, "won't"]
]
/** The way people say it aloud: "I'll", "it's", "don't". The written text stays as it is, and so does anything in quotation marks. */
export const aloud = (t: string) => t.split(/("[^"]*"|“[^”]*”)/).map((x, i) => (i % 2 ? x : SHORT.reduce((y, [r, to]) => y.replace(r, to), x))).join('')

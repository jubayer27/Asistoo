import type { Message } from './assistant'

/** How the assistant talks. Its own characters, not copies of anybody's. */
export const STYLES: [string, string, string, string[]][] = [
  ['human', 'Warm and human', 'Talk like a warm, lively person who cares about the user, in natural spoken words with contractions such as "I\'ll" and "that\'s". When the user tells you how they feel or what happened to them, react to that first, honestly and briefly, before anything else. Encourage with something that is true. You may end with one short question or idea that really helps, but not every time. Never use emojis, never overdo it, and never repeat the same phrase. You are an AI: do not pretend to have a body, a private life or to have seen something that you did not see.', []],
  ['plain', 'Clear and friendly', 'Be warm and clear.', []],
  ['butler', 'Calm and formal, like a butler', 'Be calm, polite and formal, like an experienced butler. Never use slang or exclamation marks.', ['Certainly', 'Very well', 'Of course', 'At once']],
  ['buddy', 'Cheerful, like a good friend', 'Talk like a cheerful good friend: relaxed and encouraging, with short everyday words.', ['Sure', 'On it', 'You got it', 'No problem']],
  ['dry', 'Short and dry', 'Answer in as few words as possible. No politeness phrases, no extra offers.', ['Done', 'Right']]
]
export const HUMOUR: [string, string, string][] = [['none', 'No jokes', 'Do not joke.'], ['some', 'A little humour', 'A light remark now and then is welcome, but never about problems, money, health or people.'], ['lots', 'A lot of humour', 'Be witty in most answers, but never about problems, health or people, and always give the facts first.']]
/** Everything about the character and what may be looked up, for the page. */
export interface Companion { style: string; humour: string; name: string; breakAfter: number; /** How often it says something by itself. */ hints: string; online: boolean; web: boolean; watches: { id: string; title: string; url: string }[] }
export interface Character { style: string; humour: string; name: string }
const row = (c: Character) => STYLES.find((s) => s[0] === c.style) ?? STYLES[0]!
export const nature = (c: Character) => `${row(c)[2]} ${(HUMOUR.find((h) => h[0] === c.humour) ?? HUMOUR[0]!)[2]}${c.name ? ` The user wants to be called ${c.name}. Use that name sometimes, not in every answer.` : ''}`
/** A word said before something that was done, so that it does not always sound the same. It is only heard. */
export function lead(c: Character, m: Pick<Message, 'acts' | 'text'>, n: number): string {
  if (!m.acts.length || m.acts.some((a) => a.state !== 'done')) return ''
  const words = row(c)[3], w = words[n % Math.max(1, words.length)]
  return w ? `${w}${c.name && n % 3 === 0 && c.style !== 'dry' ? `, ${c.name}` : ''}.` : ''
}

/** Ways of thinking along. Nothing is changed or opened while one of them is on. */
export type Kind = 'ideas' | 'weigh' | 'practise' | 'quiz' | 'explain' | 'think'
export const KINDS: Record<Kind, { start: string; how: string }> = {
  ideas: { start: 'brainstorming', how: 'Brainstorm with the user. Give two or three concrete and different ideas at a time, build on what the user says, and end with one short question that leads further.' },
  weigh: { start: 'weighing it up', how: 'Help the user decide. Name the strongest points for and against, ask what matters most to them, and give your own opinion with the reason when you are asked.' },
  practise: { start: 'practising', how: 'This is a role play. The user practises and you ARE the other person: the visa officer in a visa interview, the employer in a job interview, the customer in a sales call. Start at once in that role with a greeting and your first real question or remark. Speak only as that person, react to what the user answered like that person would, and ask exactly one question each time. Never help, explain or offer anything while you are in the role. When the user says "feedback", step out of the role and say one thing that was good and one thing to do better.' },
  quiz: { start: 'a quiz', how: 'Quiz the user. Ask one question at a time. After each answer say whether it was right, correct it in one sentence, and ask the next question, a little harder when it was right. If you are not sure that something is true, do not ask about it.' },
  explain: { start: 'explaining', how: 'Teach the subject step by step for a student. Explain one small step with an example from daily life, then ask one short question to check that it was understood.' },
  think: { start: 'thinking it through', how: 'Think along with the user. Ask one good question at a time, sum up in one sentence what you understood, and point out what may have been forgotten.' }
}
export function thinkAlong(s: string): { kind: Kind; topic: string } | null {
  const t = s.trim().replace(/[.!?]+$/, '').replace(/^(?:please |can you |could you |let'?s |i want to |help me (?:to )?|i need to )+/i, '')
  const m = (r: RegExp) => t.match(r)?.[1]?.trim()
  const out = (kind: Kind, topic?: string) => ({ kind, topic: topic ?? '' })
  if (/^brainstorm\b/i.test(t)) return out('ideas', m(/^brainstorm(?:ing)?(?: (?:some )?ideas)?(?: with me)?(?: (?:for|about|on))? (.+)$/i))
  if (/^(?:the )?pros and cons\b|^(?:give me|what are|tell me|weigh(?: up)?|go through) the pros and cons\b|^decide (?:whether|if|between)\b/i.test(t)) return out('weigh', m(/(?:pros and cons (?:of|for) |^decide )(.+)$/i) ?? t)
  if (/^(?:practi[sc]e|rehearse|role ?play|prepare for)\b.*\b(?:interview|call|pitch|presentation|conversation|talk|speech|negotiation|english|visa)\b/i.test(t)) return out('practise', t)
  if (/^(?:quiz|test) me\b/i.test(t)) return out('quiz', m(/^(?:quiz|test) me (?:on|about|in) (.+)$/i))
  if (/^teach me\b|^understand\b/i.test(t)) return out('explain', m(/^(?:teach me|understand)(?: about| how to)? (.+)$/i))
  if (/^think (?:this |it )?(?:through|along)\b|^(?:think|talk) (?:with me )?(?:about|through|over) /i.test(t) && !/^(?:i )?think about it$/i.test(t)) return out('think', m(/^(?:think|talk)(?: with me)?(?: (?:this|it))?(?: (?:through|about|along|over))+ (.+)$/i))
  return null
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
/** The day and month in a text: "3 March", "March 3rd", "1999-03-03". */
export function dayOfYear(t: string): { month: number; day: number } | null {
  const s = t.toLowerCase(), names = MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|'), of = (n: string) => MONTHS.findIndex((m) => m.slice(0, 3) === n.slice(0, 3)) + 1
  let m = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${names})\\b`))
  if (m) return { day: Number(m[1]), month: of(m[2]!) }
  if ((m = s.match(new RegExp(`\\b(${names}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b`)))) return { day: Number(m[2]), month: of(m[1]!) }
  if ((m = s.match(/\b(?:19|20)\d\d-(\d\d)-(\d\d)\b/))) return { month: Number(m[1]), day: Number(m[2]) }
  return null
}

/** Notices long work without a pause. Sitting still at the computer counts, being away for a few minutes does not. */
export class Breaks {
  private since = 0; private seen = 0
  /** idle: seconds since the last key or movement. after: minutes, 0 for never. */
  step(now: number, idle: number, after: number): boolean {
    // Away, or the computer slept.
    if (!this.since || idle >= 300 || now - this.seen > 300_000) this.since = now
    this.seen = now
    if (!after || now - this.since < after * 60_000 || idle > 60) return false
    this.since = now
    return true
  }
}
/** The last words of a briefing, by which it is known that it can be steered. */
export const BRIEF_END = 'That is all. What would you like to start with?'

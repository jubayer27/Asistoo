import { guessMinutes } from './agent'

/** How often the assistant says something by itself. */
export const LIVELY: [string, string, number, number][] = [['off', 'Never', 0, 999], ['quiet', 'Only what is urgent', 1, 90], ['normal', 'Now and then', 3, 74], ['lively', 'Often', 6, 58]]
export interface Work { title: string; minutes: number; hour: number; day: string }
/** Something the user does again and again after a person reaches a stage. */
export interface Flow { key: string; stageId: string; stage: string; line: string; times: number; of: number; steps: { title: string; days: number }[] }
export interface DayRecord { day: string; planned: number; done: number }
export interface Seen { key: string; text: string; why: string; on: boolean }
export interface Check { key: string; text: string; yes: string; no: string }
export interface Week { asked: number; fixed: number; missed: number; skills: number; kept: number | null }
export interface Habits { seen: Seen[]; checks: Check[]; week: string; on: boolean }

export const middle = (l: number[]): number => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }
const FILLER = new Set(['the', 'a', 'an', 'my', 'for', 'to', 'of', 'with', 'and', 'please'])
const tokens = (t: string) => t.toLowerCase().normalize('NFKD').replace(/\d[\d:.,]*/g, ' ').split(/[^\p{L}\p{M}]+/u).filter((w) => w.length > 1 && !FILLER.has(w))
export const kindOf = (title: string) => tokens(title)[0] ?? ''
const five = (n: number) => Math.max(5, Math.round(n / 5) * 5)
/** How long something takes this user, learned from what it really took. A guess when there is too little to go by. */
export function lengthOf(title: string, work: Pick<Work, 'title' | 'minutes'>[]): { minutes: number; from: number } {
  const guess = { minutes: guessMinutes(title), from: 0 }
  if (/\b\d{1,3}\s?(?:minutes?|mins?|hours?|h)\b/i.test(title)) return guess
  const name = tokens(title).join(' '), same = work.filter((w) => tokens(w.title).join(' ') === name).slice(0, 9)
  if (name && same.length >= 2) return { minutes: five(middle(same.map((w) => w.minutes))), from: same.length }
  const kind = kindOf(title), like = work.filter((w) => kind && kindOf(w.title) === kind).slice(0, 9)
  return like.length >= 3 ? { minutes: five(middle(like.map((w) => w.minutes))), from: like.length } : guess
}
/** The two hours in which most of the harder work gets done. Null when no time stands out. */
export function bestHours(work: Pick<Work, 'minutes' | 'hour'>[]): [number, number] | null {
  const hard = work.filter((w) => w.minutes >= 40)
  if (hard.length < 8) return null
  let best = 0, at = 0
  for (let h = 5; h < 22; h++) { const n = hard.filter((w) => w.hour === h || w.hour === h + 1).length; if (n > best) { best = n; at = h } }
  return best / hard.length >= 0.4 ? [at * 60, (at + 2) * 60] : null
}
/** How much work really fits into a day. Null when that is not known yet, or when plans work out anyway. */
export function roomFor(days: DayRecord[], weekday: number): number | null {
  const l = days.filter((d) => d.planned >= 30), same = l.filter((d) => new Date(`${d.day}T12:00`).getDay() === weekday), use = same.length >= 3 ? same : l
  if (use.length < 4 || middle(use.map((d) => d.done / d.planned)) > 0.85) return null
  return Math.max(45, Math.round((middle(use.map((d) => d.done)) * 1.15) / 15) * 15)
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Weekdays on which clearly less gets done than was planned. */
export const fullDays = (days: DayRecord[]): string[] => DAYS.filter((_, i) => { const l = days.filter((d) => d.planned >= 30 && new Date(`${d.day}T12:00`).getDay() === i); return l.length >= 3 && middle(l.map((d) => d.done / d.planned)) < 0.65 })
/** The same step for two people: the names and numbers are left out. */
export const stepKey = (title: string) => [...new Set(tokens(title.replace(/\{name\}(?:'s)?/g, ' ')))].sort().join(' ')
/** How the user writes: the greeting, the ending and the length, from what was sent. */
export function manner(sent: string[]): string {
  const l = sent.map((t) => t.trim()).filter((t) => t.split(/\s+/).length > 8)
  if (l.length < 6) return ''
  const most = (x: string[]) => { const c = new Map<string, number>(); for (const s of x) if (s) c.set(s, (c.get(s) ?? 0) + 1); const [w, n] = [...c].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]; return n >= l.length * 0.5 ? w : '' }
  const hello = most(l.map((t) => t.match(/^(hi|hello|hey|dear|good (?:morning|day|afternoon)|assalamu alaikum|salam)\b/i)?.[1]?.toLowerCase() ?? '')), bye = most(l.map((t) => t.split('\n').map((x) => x.trim()).filter(Boolean).slice(-3).find((x) => /^(?:best|kind|warm|many)?\s*(?:regards|thanks|wishes|thank you|cheers|sincerely)[,.!]*$/i.test(x))?.replace(/[,.!]+$/, '').toLowerCase() ?? '')), n = middle(l.map((t) => t.split(/\s+/).length))
  return [`Keep it at about ${Math.max(20, Math.round(n / 10) * 10)} words`, hello && `begin with "${hello.charAt(0).toUpperCase()}${hello.slice(1)}"`, bye && `end with "${bye.charAt(0).toUpperCase()}${bye.slice(1)}"`].filter(Boolean).join(', ')
}

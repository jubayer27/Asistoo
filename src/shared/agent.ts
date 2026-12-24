import type { Ref } from './assistant'

export interface Memory { id: string; text: string; at: string }
export interface Goal { id: string; title: string; deadline: string | null; done: number; total: number; next: string | null }
/** A stretch of the day set aside for something. Times are local, HH:MM. */
export interface Block { id: string; start: string; end: string; kind: 'task' | 'email'; taskId: string | null; title: string; missed: boolean }
/** Something worth doing next. "go" opens a place, otherwise the button carries it out. */
export interface Suggestion { key: string; text: string; why: string; button: string; go: { page: string } | { ref: Ref } | null }
export interface AgentHome { blocks: Block[]; suggestions: Suggestion[]; goals: Goal[]; memories: Memory[]; tell: boolean }

export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const fromMinutes = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`

const LENGTHS: [RegExp, number][] = [
  [/\b(record|film|shoot|edit|script|assignment|essay|thesis|project|code|build|study|revise|exam|research|design|presentation|proposal)\b|পড়|রেকর্ড|এডিট/i, 60],
  [/\b(write|prepare|plan|review|read|check|update|apply|application|report|meet|visit)\b|লেখ|তৈরি/i, 45],
  [/\b(call|phone|ring|message|whatsapp|text|reply|answer|email|send|remind|ask|pay|buy|book|confirm|follow up|post|publish|back up)\b|ফোন|পাঠা|কল/i, 15]
]
/** How long something probably takes. What the user said always counts first. */
export const guessMinutes = (title: string) => {
  const said = title.match(/\b(\d{1,3})\s?(minutes?|mins?|hours?|h)\b/i)
  if (said) return Math.min(480, Math.max(5, Number(said[1]) * (/^h/i.test(said[2]!) ? 60 : 1)))
  // The first word decides: "call about the application" is a call.
  return [title.split(/\s+/)[0]!, title].flatMap((t) => LENGTHS.find(([re]) => re.test(t))?.[1] ?? []).at(0) ?? 30
}

export interface Todo { id: string; minutes: number; at?: string | null; /** The hours this is best done in, when they are free. */ best?: [number, number] | null }
/** Fits things into the free parts of a day, the most important first. Times are minutes since midnight. */
export function layOut(todos: Todo[], busy: [number, number][], open: [number, number]): { placed: { id: string; start: number; end: number }[]; left: string[] } {
  const taken = busy.map(([a, b]): [number, number] => [a - 5, b + 5]), placed: { id: string; start: number; end: number }[] = [], left: string[] = []
  const put = (id: string, start: number, minutes: number) => { const end = Math.min(start + minutes, 1439); placed.push({ id, start, end }); taken.push([start, end + (minutes >= 60 ? 10 : 5)]) }
  // What has its own time keeps it, also outside working hours.
  for (const t of todos) if (t.at && toMinutes(t.at) >= open[0] - 5) put(t.id, toMinutes(t.at), t.minutes)
  for (const t of todos) {
    if (placed.some((p) => p.id === t.id)) continue
    const free = (from: number) => { let s = Math.ceil(from / 5) * 5; for (let moved = true; moved;) { moved = false; for (const [a, b] of taken) if (s < b && s + t.minutes > a) { s = Math.ceil(b / 5) * 5; moved = true } } return s }
    let start = free(open[0])
    if (t.best && t.best[1] > open[0]) { const good = free(Math.max(open[0], t.best[0])); if (good < t.best[1] && good + t.minutes <= open[1]) start = good }
    if (start + t.minutes <= open[1]) put(t.id, start, t.minutes)
    else left.push(t.id)
  }
  return { placed: placed.sort((a, b) => a.start - b.start), left }
}

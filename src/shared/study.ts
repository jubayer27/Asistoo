import type { Command } from './assistant'
import { addDays } from './dates'

export type WorkKind = 'assignment' | 'exam'
export interface Step { id: string; title: string; dueDate: string | null; done: boolean }
/** Something a course asks for. Its date, its reminder and whether it is done live in a task of its own. */
export interface Work { id: string; topicId: string; topic: string; kind: WorkKind; title: string; brief: string; dueDate: string | null; dueTime: string | null; weight: number | null; grade: number | null; doneAt: string | null; taskId: string | null; steps: Step[] }
export interface WorkInput { id?: string; topicId?: string; kind?: WorkKind; title?: string; brief?: string; dueDate?: string | null; dueTime?: string | null; weight?: number | null; grade?: number | null; done?: boolean }
export interface PlannedStep { title: string; dueDate: string | null }
export interface Standing { /** Of what was graded, 0 to 100. */ average: number | null; /** How much of the course that is, in percent. */ graded: number; /** What the rest has to bring for the target. Null: not known yet. */ need: number | null }

/** Marks count by their weight. Without any weights every mark counts the same, and then nothing can be said about the rest. */
export function standing(l: Pick<Work, 'weight' | 'grade'>[], target: number | null): Standing {
  const done = l.filter((x) => x.grade !== null), weighed = done.filter((x) => x.weight), sum = weighed.reduce((n, x) => n + x.weight!, 0), got = weighed.reduce((n, x) => n + x.weight! * x.grade!, 0)
  if (!done.length) return { average: null, graded: 0, need: target }
  if (!sum) return { average: done.reduce((n, x) => n + x.grade!, 0) / done.length, graded: 0, need: null }
  return { average: got / sum, graded: Math.min(100, sum), need: target === null || sum >= 100 ? null : Math.max(0, (target * 100 - got) / (100 - sum)) }
}
/** Gives every step a day. The last one is a day before the deadline, if there is time for that. */
export function spread(titles: string[], today: string, due: string | null): PlannedStep[] {
  if (!due || due <= today) return titles.map((title) => ({ title, dueDate: due ? today : null }))
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000), last = Math.max(0, days - 1)
  return titles.map((title, i) => ({ title, dueDate: addDays(today, Math.min(last, Math.round((last * (i + 1)) / titles.length))) }))
}
/** For when there is no local AI. */
export const usualSteps = (kind: WorkKind) => (kind === 'exam'
  ? ['List the topics that can come up', 'Go through the notes and mark the gaps', 'Study the hardest topics first', 'Answer practice questions without looking', 'Do a past paper with a clock', 'Repeat what went wrong']
  : ['Read the task and list what is asked', 'Collect sources and material', 'Write an outline', 'Write the first draft', 'Improve it and check every point of the task', 'Check the references and the format'])

const cmd = (args: Record<string, unknown>): Command => ({ tool: 'study', args })
const WORK = '(?:assignment|home ?work|course ?work|essay|lab report|dissertation|thesis)', TEST = '(?:exam|mid-?term|final exam|finals?|quiz|test)'
const isWork = new RegExp(`\\b${WORK}s?\\b`, 'i'), isAny = new RegExp(`\\b(?:${WORK}|${TEST})s?\\b`, 'i')
const DATED = /\b(?:on|by|due|next|tomorrow|today|tonight|this|in \d+ (?:days?|weeks?))\b/i
const quote = (s: string) => s.trim().replace(/^["“]|["”]$/g, '').trim()

/** Requests about courses, assignments, exams, marks and revision. */
export function study(raw: string): Command | null {
  const s = raw.trim().replace(/[.!?]+$/, ''), low = s.toLowerCase().replace(/’/g, "'")
  let m: RegExpMatchArray | null
  if ((m = s.match(/^(?:add|create|new|save|write down) (?:an? |my |the )?(?:new )?(assignment|home ?work|course ?work|exam|quiz|mid-?term)(?: (?:called|named|about|on))?\s*[:,]?\s+(.{2,300})$/i))) return cmd({ do: 'add', kind: new RegExp(TEST, 'i').test(m[1]!) ? 'exam' : 'assignment', text: quote(m[2]!) })
  if ((m = s.match(new RegExp(`^(?:i have|i've got|there(?:'s| is)) (?:an? |my |some )?(.{0,60}?)\\b(assignment|home ?work|course ?work|essay|${TEST})\\b(.{2,120})$`, 'i'))) && DATED.test(m[3]!) && !/\b(?:meeting|call|appointment|about|with|student|blood|medical|driving|covid|eye|drug|speed|no|any)\b/i.test(m[1]!)) return cmd({ do: 'add', kind: new RegExp(`^${TEST}$`, 'i').test(m[2]!) ? 'exam' : 'assignment', course: m[1]!.trim(), text: `${m[1]}${m[2]}${m[3]}`.trim() })
  if ((m = low.match(/^(?:(?:what|which|show(?: me)?|list|tell me)(?:'s| is| are)? ?(?:all )?(?:my |the )?(?:next |upcoming |open )?)(assignments?|home ?work|exams?|course ?work)(?: (?:do i have|are|is|i have))?(?: (?:due|coming up|left|open|to do))?(?: (this week|next week|today|tomorrow|this month))?$/))) return cmd({ do: 'due', kind: /exam/.test(m[1]!) ? 'exam' : /assign|work/.test(m[1]!) ? 'assignment' : '', when: m[2] ?? '' })
  if ((m = s.match(/^when(?:'s| is) (?:my |the )?(.{2,80}?)(?: due)?$/i)) && isAny.test(m[1]!)) return cmd({ do: 'when', name: m[1] })
  if ((m = s.match(/^i(?:'ve| have)? (?:just )?(?:submitted|handed in|turned in|finished) (?:my |the )?(.{2,80})$/i)) && isWork.test(m[1]!)) return cmd({ do: 'done', name: m[1] })
  if ((m = s.match(/^i (?:got|scored|received)(?: an?)? (\d{1,3}(?:\.\d+)?)\s*(?:%|percent|marks?|points?)?(?:\s*(?:out of|\/)\s*(\d{1,4}))? (?:in|on|for|from) (?:my |the )?(.{2,80})$/i)) && isAny.test(m[3]!)) return cmd({ do: 'grade', grade: Number(m[1]), of: m[2] ? Number(m[2]) : 100, name: m[3] })
  if ((m = s.match(/^(?:i want|i need|aim for|my (?:goal|target) is)(?: to get)?(?: an?)? (\d{1,3}) ?(?:%|percent) (?:in|for) (?:my |the )?(.{2,80}?)(?: course)?$/i))) return cmd({ do: 'target', grade: Number(m[1]), course: m[2] })
  if ((m = s.match(/^(?:what (?:grade|mark|score) do i (?:still )?need (?:in|for|on)|what(?:'s| is) my (?:average|grade|mark) (?:in|for)) (?:my |the )?(.{2,80}?)(?: course)?$/i))) return cmd({ do: 'standing', course: m[1] })
  if ((m = s.match(/^(?:break|split) (?:down )?(?:my |the )?(.{2,80}?) (?:down )?(?:in|into) (?:small(?:er)? )?(?:steps|parts|tasks)$/i)) && isAny.test(m[1]!)) return cmd({ do: 'steps', name: m[1] })
  if ((m = s.match(/^(?:plan (?:my )?(?:revision|study(?:ing)?)|make (?:me )?a (?:revision|study) plan) for (?:my |the )?(.{2,80})$/i))) return cmd({ do: 'steps', name: m[1] })
  if ((m = s.match(/^(?:make|create|write|generate|prepare)(?: me)? (?:some )?(?:flash ?cards?|(?:practice|quiz|revision|exam) questions?) (?:from|about|on|for|out of) (?:my |the )?(.{2,120}?)(?: (?:for|in) (?:my |the )?(.{2,80}?)(?: course)?)?$/i))) return cmd({ do: 'cards', from: quote(m[1]!), course: m[2] ?? '' })
  if ((m = s.match(/^(?:make|create|write|prepare)(?: me)? (?:study|revision|lecture) notes (?:from|of|out of) (?:my |the )?(.{2,120}?)(?: (?:for|in) (?:my |the )?(.{2,80}?)(?: course)?)?$/i))) return cmd({ do: 'notes', from: quote(m[1]!), course: m[2] ?? '' })
  return null
}
/** "worth 20 percent" is not part of the title. */
export function weightIn(t: string): { rest: string; weight: number | null } {
  const m = t.match(/,?\s*\b(?:(?:which is |it is |it's )?worth|counts?(?: for)?|weight) (\d{1,3})\s*(?:%|percent)?(?: of (?:the |my )?(?:grade|mark|course|total))?/i) ?? t.match(/\s\((\d{1,3})\s?%\)/)
  return m && Number(m[1]) <= 100 ? { rest: t.replace(m[0], '').replace(/\s+/g, ' ').trim(), weight: Number(m[1]) } : { rest: t.trim(), weight: null }
}

import type { CalEvent } from './calendar'
import { addDays } from './dates'
import type { Task } from './types'

export type TopicStatus = 'active' | 'paused' | 'done'
export interface Topic { id: string; name: string; goal: string; status: TopicStatus; weeklyMinutes: number; resources: number; finished: number; weekMinutes: number; totalMinutes: number; due: number; cards: number }
export interface Resource { id: string; title: string; url: string; done: boolean }
export interface Recall { id: string; topicId: string; topic: string; front: string; back: string; step: number; due: string }
export interface Session { id: string; day: string; minutes: number; note: string }
export interface TopicDetail extends Topic { notes: string; /** The grade to reach, in percent. */ target: number | null; list: Resource[]; recall: Recall[]; sessions: Session[] }
export interface TopicInput { id?: string; name?: string; goal?: string; status?: TopicStatus; weeklyMinutes?: number; notes?: string; target?: number | null }
export interface Studying { topicId: string; topic: string; startedAt: string }
export interface LearningHome { topics: Topic[]; due: number; studying: Studying | null }
export type Grade = 'again' | 'good' | 'easy'

/** Days until a question comes back. The gap grows each time it is remembered. */
export const GAPS = [1, 3, 7, 16, 35, 90, 180]
export function nextRecall(step: number, grade: Grade, today: string): { step: number; due: string } {
  if (grade === 'again') return { step: 0, due: today } // asked again in the same round
  const at = Math.min(step + (grade === 'easy' ? 1 : 0), GAPS.length - 1)
  return { step: Math.min(at + 1, GAPS.length - 1), due: addDays(today, GAPS[at]!) }
}

export interface DayTimes { morning: string | null; evening: string | null }
export interface DayData {
  day: string; planned: boolean; reviewed: boolean; focus: Task[]; note: string; lastNote: { day: string; text: string } | null
  unfinished: Task[]; done: number; tomorrow: CalEvent[]; tomorrowTasks: Task[]; tomorrowFocus: string[]; studied: number
}
export interface DayPatch { focus?: string[]; note?: string; planned?: true; reviewed?: true }

import { addDays, fromDay, toDay, toTime } from './dates'
import type { Priority, TaskInput } from './types'

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Reads a typed line such as "Call Rahim tomorrow 4pm !high". Anything not understood stays in the title. */
export function parseCapture(text: string, now = new Date()): TaskInput {
  const today = toDay(now)
  let rest = ` ${text.trim()} `
  let dueDate: string | null = null
  let dueTime: string | null = null
  let priority: Priority = 0
  const take = (re: RegExp, use: (m: RegExpMatchArray) => boolean) => {
    const m = rest.match(re)
    if (m && use(m)) { rest = rest.replace(m[0], ' '); return true }
    return false
  }

  take(/\s!(high|medium|low)(?=\s)/i, (m) => { priority = ({ high: 3, medium: 2, low: 1 } as const)[m[1]!.toLowerCase() as 'high']; return true })

  const twelveHour = take(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s?(am|pm)(?=\s)/i, (m) => {
    const h = Number(m[1]), min = Number(m[2] ?? 0)
    if (h < 1 || h > 12 || min > 59) return false
    dueTime = `${String((h % 12) + (m[3]!.toLowerCase() === 'pm' ? 12 : 0)).padStart(2, '0')}:${String(min).padStart(2, '0')}`
    return true
  })
  if (!twelveHour) take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i, (m) => { dueTime = `${m[1]!.padStart(2, '0')}:${m[2]}`; return true })

  take(/\s(?:on\s+)?(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?=\s)/i, (m) => {
    const month = MONTHS.indexOf(m[2]!.toLowerCase()), day = Number(m[1])
    const make = (y: number) => new Date(y, month, day)
    let d = make(now.getFullYear())
    if (d.getMonth() !== month) return false
    if (toDay(d) < today) d = make(now.getFullYear() + 1)
    if (d.getMonth() !== month) return false
    dueDate = toDay(d)
    return true
  }) ||
    take(/\s(today|tonight|tomorrow)(?=\s)/i, (m) => { dueDate = m[1]!.toLowerCase() === 'tomorrow' ? addDays(today, 1) : today; return true }) ||
    take(/\sin\s+(\d{1,3})\s+(day|week)s?(?=\s)/i, (m) => { dueDate = addDays(today, Number(m[1]) * (m[2]!.toLowerCase() === 'week' ? 7 : 1)); return true }) ||
    take(/\s(?:(?:on|next)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?=\s)/i, (m) => {
      dueDate = addDays(today, (DAYS.indexOf(m[1]!.toLowerCase()) - fromDay(today).getDay() + 7) % 7 || 7)
      return true
    })

  if (dueTime && !dueDate) dueDate = (dueTime as string) > toTime(now) ? today : addDays(today, 1)
  const title = rest.replace(/\s+/g, ' ').trim()
  return title ? { title, dueDate, dueTime, priority } : { title: text.trim() }
}

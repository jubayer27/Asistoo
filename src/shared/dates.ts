import type { Repeat } from './types'

const pad = (n: number) => String(n).padStart(2, '0')

/** Local calendar day. Never use toISOString() for this: it shifts the day in most time zones. */
export const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
/** Shows a stored HH:MM the way this computer writes times. */
export const timeLabel = (t: string) => new Date(`2000-01-01T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
export const fromDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d)
}
export const addDays = (s: string, n: number) => {
  const d = fromDay(s)
  d.setDate(d.getDate() + n)
  return toDay(d)
}
export const daysBetween = (a: string, b: string) => {
  const utc = (s: string) => { const d = fromDay(s); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) }
  return Math.round((utc(b) - utc(a)) / 86_400_000)
}

/** Next occurrence that falls after today, so a long-overdue repeat does not pile up. */
export function nextDue(due: string, repeat: Exclude<Repeat, 'none'>, today: string): string {
  const start = fromDay(due)
  let next = due
  for (let i = 1; next <= today || next === due; i++) {
    if (repeat === 'daily') next = addDays(due, i)
    else if (repeat === 'weekly') next = addDays(due, 7 * i)
    else if (repeat === 'weekdays') {
      next = addDays(due, i)
      const wd = fromDay(next).getDay()
      if (wd === 0 || wd === 6) { if (next > today) { next = addDays(next, wd === 6 ? 2 : 1) } else continue }
    } else {
      const last = new Date(start.getFullYear(), start.getMonth() + i + 1, 0).getDate()
      next = toDay(new Date(start.getFullYear(), start.getMonth() + i, Math.min(start.getDate(), last)))
    }
  }
  return next
}

export function dayLabel(day: string, today: string): string {
  const n = daysBetween(today, day)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  const d = fromDay(day)
  if (n > 1 && n < 7) return d.toLocaleDateString('en', { weekday: 'long' })
  return d.toLocaleDateString('en', { day: 'numeric', month: 'short', ...(d.getFullYear() !== fromDay(today).getFullYear() && { year: 'numeric' }) })
}

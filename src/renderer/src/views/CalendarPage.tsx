import { CheckSquare, ChevronLeft, ChevronRight, Clapperboard, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { at, type CalEvent } from '@shared/calendar'
import { addDays, fromDay, timeLabel, toDay, toTime } from '@shared/dates'
import type { Post } from '@shared/content'
import type { Task } from '@shared/types'
import { api, useLive, useUi } from '../lib'

type Mode = 'day' | 'week' | 'month'
const HOUR = 48
const weekStart = (() => { try { const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?(): { firstDay: number } }; return (l.getWeekInfo?.().firstDay ?? 1) % 7 } catch { return 1 } })()
export const startOfWeek = (day: string) => addDays(day, -((fromDay(day).getDay() - weekStart + 7) % 7))
const clock = (iso: string) => timeLabel(toTime(new Date(iso)))

export function CalendarPage() {
  const ui = useUi()
  const today = toDay(new Date())
  const [mode, setMode] = useState<Mode>(() => (innerWidth < 900 ? 'day' : 'week'))
  const [day, setDay] = useState(today)
  const first = mode === 'day' ? day : mode === 'week' ? startOfWeek(day) : startOfWeek(`${day.slice(0, 8)}01`)
  const days = Array.from({ length: mode === 'day' ? 1 : mode === 'week' ? 7 : 42 }, (_, i) => addDays(first, i)), last = days.at(-1)!
  const events = useLive(() => api.listEvents(first, last), [first, last])
  const tasks = useLive(() => api.listTasks('open'), [])
  const posts = useLive(() => api.listPosts(first, last), [first, last])
  const out = (d: string) => posts?.filter((p) => p.day === d && !p.publishedAt) ?? []
  const setup = useLive(() => api.calendarSetup(), [])
  const move = (n: number) => setDay(mode === 'month' ? toDay(new Date(fromDay(day).getFullYear(), fromDay(day).getMonth() + n, 1)) : addDays(day, n * (mode === 'week' ? 7 : 1)))
  const title = fromDay(day).toLocaleDateString('en', mode === 'day' ? { weekday: 'long', day: 'numeric', month: 'long' } : { month: 'long', year: 'numeric' })
  const add = (start: Date) => ui.editEvent({ start: start.toISOString(), end: new Date(start.getTime() + 30 * 60_000).toISOString() })
  const trouble = setup?.accounts.filter((a) => a.state === 'error' || a.state === 'signin') ?? []
  const due = (d: string) => tasks?.filter((t) => t.dueDate === d) ?? []
  return (
    <div className="cal">
      <header className="head split"><h1>{title}</h1>
        <div className="tools">
          <button className="btn small" onClick={() => setDay(today)}>Today</button>
          <span><button className="icon" aria-label="Earlier" onClick={() => move(-1)}><ChevronLeft size={17} /></button><button className="icon" aria-label="Later" onClick={() => move(1)}><ChevronRight size={17} /></button></span>
          <div className="seg" role="group" aria-label="View">{(['day', 'week', 'month'] as const).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m[0]!.toUpperCase() + m.slice(1)}</button>)}</div>
          {!!setup?.accounts.length && <button className="icon" aria-label="Check Google Calendar" title="Check Google Calendar" onClick={() => ui.run(() => api.syncCalendar())}><RefreshCw size={16} className={setup.accounts.some((a) => a.state === 'syncing') ? 'spin' : ''} /></button>}
          <button className="btn small" onClick={() => ui.go('schedule')}>Weekly schedule</button>
          <button className="btn small" onClick={() => ui.schedule({})}>Find a time</button>
          <button className="btn small primary" onClick={() => { const n = new Date(); add(day === today ? new Date(Math.ceil((n.getTime() + 60_000) / 1_800_000) * 1_800_000) : at(day, '09:00')) }}><Plus size={14} />New event</button>
        </div></header>
      {trouble.map((a) => <div key={a.id} className="trouble"><b>{a.email}</b><span>{a.error}</span>{a.state === 'signin' && <button className="btn small" onClick={() => ui.go('settings')}>Open Settings</button>}</div>)}
      {events && (mode === 'month' ? <Month days={days} month={day.slice(0, 7)} today={today} events={events} due={due} out={out} open={(d) => { setDay(d); setMode('day') }} />
        : <Grid days={days} today={today} events={events} due={due} out={out} add={add} />)}
    </div>
  )
}

const covers = (e: CalEvent, d: string) => e.allDay ? e.start <= d && e.end > d : toDay(new Date(e.start)) <= d && (toDay(new Date(e.start)) === d || new Date(e.end) > fromDay(d))
const look = (e: CalEvent) => `event ${e.myStatus === 'declined' ? 'declined' : e.myStatus === 'needsAction' || e.myStatus === 'tentative' ? 'maybe' : ''}`

function Chip({ e }: { e: CalEvent }) {
  const ui = useUi()
  return <button className={`${look(e)} chip`} style={{ '--c': e.color } as React.CSSProperties} title={e.title} onClick={() => ui.openEvent(e.id)}>{!e.allDay && <small>{clock(e.start)}</small>}{e.title}</button>
}
function Due({ tasks, posts }: { tasks: Task[]; posts: Post[] }) {
  const ui = useUi()
  return <>{posts.map((p) => <button key={p.id} className="chip due" title={`${p.platform}: ${p.title}`} onClick={() => ui.openContent(p.itemId)}><Clapperboard size={12} />{p.platform}: {p.title}</button>)}{tasks.slice(0, 2).map((t) => <button key={t.id} className="chip due" title={t.title} onClick={() => ui.openTask(t.id)}><CheckSquare size={12} />{t.title}</button>)}{tasks.length > 2 && <button className="chip due" onClick={() => ui.go('tasks')}>{tasks.length - 2} more {tasks.length === 3 ? 'task' : 'tasks'}</button>}</>
}

/** Places events that happen at the same time next to each other. */
function lanes(events: CalEvent[], day: string) {
  const from = fromDay(day).getTime(), to = fromDay(addDays(day, 1)).getTime()
  const out: { e: CalEvent; top: number; height: number; lane: number; of: number }[] = []
  let group: typeof out = [], ends: number[] = []
  const close = () => { for (const g of group) g.of = ends.length; out.push(...group); group = []; ends = [] }
  for (const e of [...events].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))) {
    const a = Math.max(Date.parse(e.start), from), b = Math.min(Math.max(Date.parse(e.end), a + 25 * 60_000), to)
    if (ends.length && ends.every((x) => x <= a)) close()
    const free = ends.findIndex((x) => x <= a), lane = free < 0 ? ends.length : free
    ends[lane] = b
    group.push({ e, top: ((a - from) / 3_600_000) * HOUR, height: ((b - a) / 3_600_000) * HOUR, lane, of: 1 })
  }
  close()
  return out
}

function Grid({ days, today, events, due, out, add }: { out: (d: string) => Post[]; days: string[]; today: string; events: CalEvent[]; due: (d: string) => Task[]; add: (d: Date) => void }) {
  const ui = useUi()
  const scroll = useRef<HTMLDivElement>(null)
  const hours = useLive(() => api.getHours(), [])
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t) }, [])
  // Opens at the start of the day, or earlier when something is planned earlier.
  useEffect(() => { const first = Math.min(8, ...events.filter((e) => !e.allDay && days.includes(toDay(new Date(e.start)))).map((e) => new Date(e.start).getHours())); scroll.current?.scrollTo(0, HOUR * (first - 0.4)) }, [days[0]])
  const cols = { gridTemplateColumns: `54px repeat(${days.length}, minmax(0, 1fr))` }
  return (
    <div className="cal-grid" ref={scroll}>
      <div className="cal-top" style={cols}><span />{days.map((d) => <div key={d} className={d === today ? 'is-today' : ''}><span>{fromDay(d).toLocaleDateString('en', { weekday: 'short' })} <b>{fromDay(d).getDate()}</b></span>
        {events.filter((e) => e.allDay && covers(e, d)).map((e) => <Chip key={e.id} e={e} />)}<Due tasks={due(d)} posts={out(d)} /></div>)}</div>
      <div className="cal-body" style={{ ...cols, height: HOUR * 24 }}>
        <div className="cal-hours">{Array.from({ length: 23 }, (_, i) => <small key={i} style={{ top: HOUR * (i + 1) }}>{new Date(2000, 0, 1, i + 1).toLocaleTimeString(undefined, { hour: 'numeric' })}</small>)}</div>
        {days.map((d) => {
          const open = hours?.days[fromDay(d).getDay()], y = (t: string) => { const [h, m] = t.split(':').map(Number) as [number, number]; return (h + m / 60) * HOUR }
          return <div key={d} className="cal-col" onClick={(e) => { if (e.target !== e.currentTarget) return; const half = Math.floor((e.nativeEvent.offsetY / HOUR) * 2); add(at(d, `${String(Math.floor(half / 2)).padStart(2, '0')}:${half % 2 ? '30' : '00'}`)) }}>
            {open && <i className="cal-open" style={{ top: y(open[0]), height: y(open[1]) - y(open[0]) }} />}
            {lanes(events.filter((e) => !e.allDay && covers(e, d)), d).map(({ e, top, height, lane, of }) => (
              <button key={e.id} className={`${look(e)} ${height < 34 ? 'short' : ''}`} style={{ '--c': e.color, top, height: height - 2, left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 5px)` } as React.CSSProperties} title={`${e.title}, ${clock(e.start)} to ${clock(e.end)}`} onClick={() => ui.openEvent(e.id)}>
                <b>{e.title}</b>{height > 34 && <small>{clock(e.start)}{e.people[0] ? `, ${e.people[0].name}` : e.slot && e.location ? `, ${e.location}` : ''}</small>}</button>))}
            {d === today && <i className="cal-now" style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR }} />}
          </div>
        })}
      </div>
    </div>
  )
}

function Month({ days, month, today, events, due, out, open }: { out: (d: string) => Post[]; days: string[]; month: string; today: string; events: CalEvent[]; due: (d: string) => Task[]; open: (d: string) => void }) {
  return (
    <div className="cal-month">
      {days.slice(0, 7).map((d) => <small key={d} className="dow">{fromDay(d).toLocaleDateString('en', { weekday: 'short' })}</small>)}
      {days.map((d) => {
        const list = events.filter((e) => covers(e, d)), tasks = due(d).length + out(d).length, rest = list.length - 3
        return <div key={d} className={`${d === today ? 'is-today' : ''} ${d.startsWith(month) ? '' : 'other'}`}>
          <button className="date" aria-label={fromDay(d).toLocaleDateString('en', { day: 'numeric', month: 'long' })} onClick={() => open(d)}><b>{fromDay(d).getDate()}</b>{tasks > 0 && <small>{tasks} due</small>}</button>
          {list.slice(0, 3).map((e) => <Chip key={e.id} e={e} />)}{rest > 0 && <button className="chip due" onClick={() => open(d)}>{rest} more</button>}</div>
      })}
    </div>
  )
}

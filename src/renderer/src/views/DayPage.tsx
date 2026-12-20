import { useEffect, useState } from 'react'
import { addDays, dayLabel, toDay } from '@shared/dates'
import type { DayData } from '@shared/learning'
import type { Task, TodayPage } from '@shared/types'
import { SaveField } from '../components/form'
import { QuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { api, useLive, useUi } from '../lib'
import { StoryLink } from './NewsPage'
import { Meeting, ToPublish } from './Today'

export function DayPage({ part }: { part: 'morning' | 'evening' }) {
  const d = useLive(() => api.getDay(), []), today = useLive(() => api.today(), [])
  return d && today ? part === 'morning' ? <Morning d={d} t={today} /> : <Evening d={d} t={today} /> : null
}
const list = (...parts: (string | false | 0)[]) => parts.filter(Boolean).join(', ')
const n = (count: number, one: string, many = `${one}s`) => count > 0 && `${count} ${count === 1 ? one : many}`

/** Tasks to choose from. The list is fixed while the page is open, so rows do not jump as they are picked. */
function Focus({ day, picked, options }: { day: string; picked: string[]; options: Task[] }) {
  const ui = useUi()
  const [order, setOrder] = useState<string[]>([])
  useEffect(() => setOrder((o) => [...o, ...options.map((t) => t.id).filter((id) => !o.includes(id))]), [options])
  const rows = order.flatMap((id) => options.find((t) => t.id === id) ?? [])
  const toggle = (id: string) => ui.run(() => api.saveDay(day, { focus: picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id] }))
  return <div className="picks">{rows.slice(0, 12).map((t) => <label key={t.id} className="tick"><input type="checkbox" className="box" checked={picked.includes(t.id)} disabled={!picked.includes(t.id) && picked.length >= 3} onChange={() => toggle(t.id)} /><span>{t.title}</span><small>{[t.card?.name, t.dueDate && t.dueDate !== day && (t.dueDate < day ? 'Late' : dayLabel(t.dueDate, toDay(new Date())))].filter(Boolean).join(', ')}</small></label>)}</div>
}

function Morning({ d, t }: { d: DayData; t: TodayPage }) {
  const ui = useUi()
  const open = useLive(() => api.listTasks('open'), [])
  const agenda = t.agenda.filter((e) => e.myStatus !== 'declined'), emails = t.attention.filter((a) => a.email).length + t.otherEmails
  const late = t.attention.filter((a) => a.task && a.level === 'late').length, now = t.attention.filter((a) => a.task && a.level === 'now').length, cards = t.attention.filter((a) => a.card)
  const picked = d.focus.map((x) => x.id), urgent = t.attention.flatMap((a) => a.task ?? [])
  const options = [...d.focus, ...urgent.filter((x) => !picked.includes(x.id)), ...(open ?? []).filter((x) => !picked.includes(x.id) && !urgent.some((u) => u.id === x.id))].filter((x) => !x.completedAt)
  return (
    <div className="page day">
      <header className="head"><h1>Plan your day</h1><p>{list(n(agenda.length, 'event'), n(late, 'late task'), n(now, 'task due today', 'tasks due today'), n(emails, 'email to answer', 'emails to answer')) || 'Your day is open'}</p></header>
      {d.lastNote && <section><h2>Your note from {dayLabel(d.lastNote.day, d.day).toLowerCase()}</h2><p className="about">{d.lastNote.text}</p></section>}
      {agenda.length > 0 && <section><h2>Schedule</h2>{agenda.map((e) => <Meeting key={e.id} e={e} />)}</section>}
      {(emails > 0 || cards.length > 0) && <section><h2>People waiting</h2>{t.attention.filter((a) => a.email || a.card).slice(0, 6).map((a, i) => <button key={i} className="linked" onClick={() => (a.email ? ui.openEmail(a.email.id) : ui.openCard(a.card!.id))}><span>{a.email ? `${a.email.name}: ${a.email.subject}` : `${a.card!.name}: ${a.card!.detail}`}</span><small>{a.reason}</small></button>)}</section>}
      <section><h2>What matters most today?<span className="count">{picked.length} of 3</span></h2><p className="soft">Choose up to three tasks. They stay at the top of Today.</p>
        {open && <Focus day={d.day} picked={picked} options={options} />}<QuickAdd extra={{ dueDate: d.day }} placeholder="Add a task for today" /></section>
      <ToPublish posts={t.posts} />
      {t.learning.due > 0 && <section><h2>Learning</h2><button className="nudge" onClick={() => ui.practise()}>{n(t.learning.due, 'question')} to practise</button></section>}
      {t.news.length > 0 && <section><h2>Worth reading</h2><Headlines t={t} /></section>}
      <div className="finish"><button className="btn primary" onClick={() => ui.run(async () => { await api.saveDay(d.day, { planned: true }); ui.go('today'); await api.planDay().catch(() => {}) })}>Start my day</button></div>
    </div>
  )
}
export const Headlines = ({ t }: { t: TodayPage }) => <div className="headlines">{t.news.map((i) => <div key={i.id}><StoryLink item={i} /><small>{i.source}</small>{(i.summary || i.text) && <p>{i.summary || (i.text.length > 160 ? `${i.text.slice(0, 160).replace(/\s+\S*$/, '')}…` : i.text)}</p>}</div>)}</div>

function Evening({ d, t }: { d: DayData; t: TodayPage }) {
  const ui = useUi()
  const next = addDays(d.day, 1), emails = t.attention.filter((a) => a.email)
  const move = (x: Task, to: string | null) => ui.run(async () => { await api.updateTask(x.id, { dueDate: to }); ui.toast({ text: to ? `Moved to ${dayLabel(to, d.day).toLowerCase()}` : 'Date removed', undo: () => void ui.run(() => api.updateTask(x.id, { dueDate: x.dueDate, dueTime: x.dueTime, repeat: x.repeat })) }) })
  return (
    <div className="page day">
      <header className="head"><h1>Review your day</h1><p>{list(n(d.done, 'task done', 'tasks done'), d.studied > 0 && `${d.studied} min studied`, n(d.unfinished.length, 'still open', 'still open')) || 'A quiet day'}</p></header>
      {t.doneToday.length > 0 && <section><h2>Done today</h2>{t.doneToday.map((x) => <TaskRow key={x.id} task={x} showDate={false} />)}</section>}
      <section><h2>Not finished</h2>{d.unfinished.length > 1 && <div className="tools left"><button className="btn small" onClick={() => ui.run(async () => {
        const all = d.unfinished
        for (const x of all) await api.updateTask(x.id, { dueDate: next })
        ui.toast({ text: `${all.length} tasks moved to tomorrow`, undo: () => void ui.run(async () => { for (const x of all) await api.updateTask(x.id, { dueDate: x.dueDate, dueTime: x.dueTime, repeat: x.repeat }) }) })
      })}>Move all to tomorrow</button></div>}
        {d.unfinished.map((x) => <div key={x.id} className="left-over"><TaskRow task={x} /><button className="btn small" onClick={() => move(x, next)}>Tomorrow</button><input type="date" aria-label={`New date for ${x.title}`} min={d.day} value={x.dueDate ?? ''} onChange={(e) => e.target.value && e.target.value > d.day && move(x, e.target.value)} />{x.repeat === 'none' && x.dueDate && <button className="btn small quiet" onClick={() => move(x, null)}>No date</button>}</div>)}
        {!d.unfinished.length && <p className="none">Nothing is left from today.</p>}</section>
      {(emails.length > 0 || t.otherEmails > 0) && <section><h2>Still waiting on you</h2>{emails.slice(0, 5).map((a) => <button key={a.email!.id} className="linked" onClick={() => ui.openEmail(a.email!.id)}><span>{a.email!.name}: {a.email!.subject}</span><small>{a.reason}</small></button>)}{t.otherEmails > 0 && <button className="nudge" onClick={() => ui.openEmail(null)}>{n(t.otherEmails, 'other email')}</button>}</section>}
      <section><h2>Tomorrow</h2>{d.tomorrow.map((e) => <Meeting key={e.id} e={e} />)}{!d.tomorrow.length && <p className="none">No events.</p>}
        {d.tomorrowTasks.length > 0 && <><p className="soft first">What comes first? Choose up to three.<span className="count">{d.tomorrowFocus.length} of 3</span></p><Focus day={next} picked={d.tomorrowFocus} options={d.tomorrowTasks} /></>}<QuickAdd extra={{ dueDate: next }} placeholder="Add a task for tomorrow" /></section>
      <section><h2>Note to yourself</h2><SaveField bare multiline rows={3} className="day-note" label="Note to yourself" placeholder="What went well? What should you remember tomorrow?" maxLength={20000} value={d.note} save={(note) => ui.run(() => api.saveDay(d.day, { note }))} /></section>
      <div className="finish"><button className="btn primary" onClick={() => ui.run(async () => { await api.saveDay(d.day, { reviewed: true }); ui.go('today'); ui.toast({ text: 'Review saved' }) })}>Finish the day</button></div>
    </div>
  )
}

import { ArrowRight, CalendarClock, Check, Mail, Pencil, Sparkles, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import type { AgentHome, Block, Goal, Suggestion } from '@shared/agent'
import type { CalEvent } from '@shared/calendar'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import type { Task } from '@shared/types'
import { Meeting } from '../views/Today'
import { api, openRecord, useUi, type View } from '../lib'
import { Modal, SaveField } from './form'
import { Check as DoneBox } from './TaskRow'

/** What the assistant would do next. Nothing happens before the button is pressed. */
export function Suggestions({ list }: { list: Suggestion[] }) {
  const ui = useUi(), [all, setAll] = useState(false), [busy, setBusy] = useState('')
  if (!list.length) return null
  const take = (s: Suggestion) => ui.run(async () => {
    if (s.go) void api.usedSuggestion(s.key)
    if (s.go) return 'page' in s.go ? ui.go(s.go.page as View) : openRecord(ui, s.go.ref.kind, s.go.ref.id)
    setBusy(s.key)
    try { const m = await api.takeSuggestion(s.key); ui.toast({ text: m.text, ...(m.acts[0]?.canUndo && { undo: () => void ui.run(() => api.answerAct(m.id, 0, 'undo')) }) }) } finally { setBusy('') }
  })
  return <section className="suggest"><h2><Sparkles size={15} />Suggested next</h2>
    <ul>{list.slice(0, all ? 12 : 3).map((s) => <li key={s.key}><div><b>{s.text}</b><small>{s.why}</small></div>
      <button className="btn small" disabled={!!busy} onClick={() => void take(s)}>{busy === s.key ? 'One moment' : s.button}</button>
      <button className="icon" aria-label={`Not now: ${s.text}`} title="Hide until tomorrow" onClick={() => ui.run(() => api.hushSuggestion(s.key, 1))}><X size={15} /></button></li>)}</ul>
    {list.length > 3 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `${list.length - 3} more`}</button>}
  </section>
}

/** Meetings and planned work in one line of time. */
export function DayTimeline({ events, blocks, tasks, canPlan }: { events: CalEvent[]; blocks: Block[]; tasks: Task[]; canPlan: boolean }) {
  const ui = useUi(), clock = toTime(new Date()), [busy, setBusy] = useState(false)
  if (!events.length && !blocks.length) return null
  const start = (e: CalEvent) => (e.allDay ? '' : toDay(new Date(e.start)) < toDay(new Date()) ? '00:00' : toTime(new Date(e.start)))
  const rows = [...events.map((e) => ({ at: start(e), key: e.id, el: <Meeting key={e.id} e={e} /> })), ...blocks.map((b) => ({ at: b.start, key: b.id, el: <Planned key={b.id} b={b} on={b.start <= clock && b.end > clock} task={tasks.find((t) => t.id === b.taskId)} /> }))].sort((a, b) => a.at.localeCompare(b.at))
  const plan = () => ui.run(async () => { setBusy(true); try { const m = await api.planDay(); ui.toast({ text: 'Your day is planned again', ...(m.acts[0]?.canUndo && { undo: () => void ui.run(() => api.answerAct(m.id, 0, 'undo')) }) }) } finally { setBusy(false) } })
  return <section><h2>Schedule{blocks.length > 0 && canPlan && <button className="link head-link" disabled={busy} onClick={() => void plan()}><CalendarClock size={14} />Plan again</button>}</h2>{rows.map((r) => r.el)}</section>
}
function Planned({ b, on, task }: { b: Block; on: boolean; task?: Task }) {
  const ui = useUi()
  return <div className={`agenda planned${on ? ' on' : ''}`}><span className={`reason ${b.missed ? 'late' : on ? 'now' : ''}`}>{on ? `Now, until ${timeLabel(b.end)}` : timeLabel(b.start)}</span>
    <div className="row">{task ? <DoneBox task={task} /> : <span className="mark"><Mail size={16} /></span>}<button className="row-main" onClick={() => (b.taskId ? ui.openTask(b.taskId) : ui.openEmail(null))}><span className="row-title">{b.title}</span><span className="row-meta">{b.missed ? 'Not finished' : 'Planned'}</span></button>
      <button className="icon" aria-label={`Take ${b.title} out of the plan`} title="Take out of the plan" onClick={() => ui.run(() => api.removeBlock(b.id))}><X size={15} /></button></div></div>
}

/** Big things, with the steps that lead there. */
export function Goals({ goals }: { goals: Goal[] }) {
  const ui = useUi(), [text, setText] = useState(''), [edit, setEdit] = useState<Goal | null>(null), today = toDay(new Date())
  const make = () => ui.run(async () => { const t = text.trim(); if (!t) return; setText(''); ui.go('assistant'); await api.askAssistant(`Plan this goal in steps: ${t}`) })
  return <section className="goals"><h2>Goals</h2>
    {goals.map((g) => <div key={g.id} className="goal"><div><b>{g.title}</b><small>{g.total ? `${g.done} of ${g.total} steps done` : 'No steps yet'}{g.deadline && <span className={g.deadline < today ? 'late' : ''}>{`, ${g.deadline < today ? 'was due' : 'by'} ${dayLabel(g.deadline, today).replace(/^(Today|Tomorrow|Yesterday)$/, (x) => x.toLowerCase())}`}</span>}{g.next && `. Next: ${g.next}`}</small>{g.total > 0 && <progress max={g.total} value={g.done} aria-label={`Progress of ${g.title}`} />}</div>
      <button className="icon" aria-label={`Goal reached: ${g.title}`} title="Mark as reached" onClick={() => ui.run(async () => { await api.finishGoal(g.id, true); ui.toast({ text: `${g.title}: reached`, undo: () => void ui.run(() => api.finishGoal(g.id, false)) }) })}><Check size={16} /></button>
      <button className="icon" aria-label={`Edit ${g.title}`} onClick={() => setEdit(g)}><Pencil size={15} /></button>
      <button className="icon" aria-label={`Remove ${g.title}`} title="Remove the goal and keep its tasks" onClick={() => ui.run(async () => { await api.deleteGoal(g.id); ui.toast({ text: 'Goal removed. Its tasks are still here.', undo: () => void ui.run(() => api.saveGoal({ id: g.id, title: g.title, deadline: g.deadline })) }) })}><Trash2 size={15} /></button></div>)}
    <form className="inline" onSubmit={(e) => { e.preventDefault(); void make() }}><input aria-label="New goal" maxLength={300} placeholder="A goal, such as: launch the new website by 20 January" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}>Suggest the steps<ArrowRight size={14} /></button></form>
    {edit && <GoalForm goal={edit} close={() => setEdit(null)} />}
  </section>
}
function GoalForm({ goal, close }: { goal: Goal; close: () => void }) {
  const ui = useUi(), [title, setTitle] = useState(goal.title), [deadline, setDeadline] = useState(goal.deadline ?? '')
  return <Modal title="Edit goal" close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveGoal({ id: goal.id, title, deadline: deadline || null }); close() }) }}>
    <label>Goal<input autoFocus required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></label><label>Deadline<input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
    <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!title.trim()}>Save</button></footer></form></Modal>
}

/** What the assistant knows about the user, all of it visible and editable. */
export function Memory({ home }: { home: AgentHome }) {
  const ui = useUi(), [text, setText] = useState('')
  return <div className="manage"><section><h2>What Asistoo remembers</h2><p>Facts about you and your work that the assistant keeps in mind for every answer. Say "remember that" and then the fact, or add it here. It stays on this computer. Do not store passwords here.</p>
    <form className="inline" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveMemory({ text }); setText('') }) }}><label className="wide">Remember<input maxLength={500} placeholder="For example: my first consultation is free" value={text} onChange={(e) => setText(e.target.value)} /></label><button className="btn" disabled={!text.trim()}>Add</button></form>
    <div className="rows">{home.memories.map((m) => <div key={m.id} className="set-row"><SaveField bare className="name memory" label="Memory" maxLength={500} value={m.text} save={(v) => ui.run(() => api.saveMemory({ id: m.id, text: v }))} />
      <button className="icon" aria-label={`Forget: ${m.text}`} onClick={() => ui.run(async () => { await api.deleteMemory(m.id); ui.toast({ text: 'Forgotten', undo: () => void ui.run(() => api.saveMemory({ text: m.text })) }) })}><Trash2 size={15} /></button></div>)}</div>
    {!home.memories.length && <p className="none">Nothing yet.</p>}
  </section></div>
}

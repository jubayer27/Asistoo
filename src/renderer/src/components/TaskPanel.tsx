import { FileText, Trash2, UserRound, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Priority, Repeat, Task, TaskPatch } from '@shared/types'
import { api, useLive, useUi } from '../lib'
import { Attached } from './Attached'
import { Check, PRIORITY } from './TaskRow'

const REPEATS: [Repeat, string][] = [['none', 'Does not repeat'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week'], ['monthly', 'Every month']]

export function TaskPanel({ id, close }: { id: string; close: () => void }) {
  const task = useLive(() => api.getTask(id), [id])
  useEffect(() => { if (task === null) close() }, [task])
  return <aside className="panel" aria-label="Task details">{task && <Fields key={task.id} task={task} close={close} />}</aside>
}

function Fields({ task, close }: { task: Task; close: () => void }) {
  const ui = useUi()
  const [title, setTitle] = useState(task.title)
  const [details, setDetails] = useState(task.details)
  const note = useLive(() => task.noteId ? api.getNote(task.noteId) : Promise.resolve(null), [task.noteId])
  const set = (patch: TaskPatch) => ui.run(() => api.updateTask(task.id, patch))

  // Text saves when you leave the field, and when the panel goes away.
  const text = useRef({ title, details, saved: task, gone: false })
  text.current.title = title; text.current.details = details; text.current.saved = task
  const saveText = () => {
    const { title: t, details: d, saved, gone } = text.current
    if (gone) return
    const patch: TaskPatch = {}
    if (t.trim() && t.trim() !== saved.title) patch.title = t.trim()
    if (d !== saved.details) patch.details = d
    if (Object.keys(patch).length) void set(patch)
  }
  useEffect(() => {
    window.addEventListener('pagehide', saveText)
    return () => { window.removeEventListener('pagehide', saveText); saveText() }
  }, [])

  const remove = () => ui.run(async () => {
    saveText()
    text.current.gone = true
    await api.deleteTask(task.id)
    close()
    ui.toast({ text: 'Task deleted', undo: () => void ui.run(() => api.restoreTask(task.id)) })
  })
  return (
    <>
      <div className="panel-bar">
        <label className="done-label"><Check task={task} />{task.completedAt ? 'Done' : 'Mark as done'}</label>
        <button className="icon" onClick={close} aria-label="Close details"><X size={17} /></button>
      </div>
      <textarea className="panel-title" rows={2} value={title} maxLength={500} aria-label="Title" onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
        onBlur={() => { if (!title.trim()) setTitle(task.title); else saveText() }} />
      <div className="fields">
        <label>Due date<input type="date" value={task.dueDate ?? ''} onChange={(e) => set({ dueDate: e.target.value || null })} /></label>
        <label>Time<input type="time" value={task.dueTime ?? ''} onChange={(e) => set({ dueTime: e.target.value || null })} /></label>
        <label>Repeat<select value={task.repeat} onChange={(e) => set({ repeat: e.target.value as Repeat })}>{REPEATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Priority<select value={task.priority} onChange={(e) => set({ priority: Number(e.target.value) as Priority })}>{PRIORITY.map((l, i) => <option key={l} value={i}>{l}</option>)}</select></label>
        <label>Takes<select value={task.minutes ?? ''} onChange={(e) => set({ minutes: Number(e.target.value) || null })}><option value="">Let Asistoo guess</option>{[...new Set([5, 15, 30, 45, 60, 90, 120, 180, 240, ...(task.minutes ? [task.minutes] : [])])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n < 60 ? `${n} minutes` : `${n / 60} ${n === 60 ? 'hour' : 'hours'}`.replace('.5', '½').replace(/(\.\d\d)\d+/, '$1')}</option>)}</select></label>
        <label>Area<select value={task.areaId ?? ''} onChange={(e) => set({ areaId: e.target.value || null })}><option value="">No area</option>{ui.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      </div>
      {task.card && <button className="linked" onClick={() => ui.openCard(task.card!.id)}><UserRound size={15} /><span>{task.card.name}</span></button>}
      {note && <button className="linked" onClick={() => ui.openNote(note.id)}><FileText size={15} /><span>{note.title || 'Untitled note'}</span></button>}
      <label className="details">Details<textarea value={details} placeholder="Anything you need to remember for this task" onChange={(e) => setDetails(e.target.value)} onBlur={saveText} /></label>
      <Attached kind="task" id={task.id} />
      <button className="btn quiet danger" onClick={remove}><Trash2 size={15} />Delete task</button>
    </>
  )
}

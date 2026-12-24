import { Clapperboard, Pin, PinOff, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { dayLabel, toDay } from '@shared/dates'
import type { Note } from '@shared/types'
import { Attached } from '../components/Attached'
import { QuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { api, useLive, useUi } from '../lib'

export function Notes({ selected, select }: { selected: string | null; select: (id: string | null) => void }) {
  const ui = useUi()
  const notes = useLive(() => api.listNotes(), [])
  const [tag, setTag] = useState('')
  const tags = [...new Set((notes ?? []).flatMap((n) => n.tags))].sort()
  const active = tags.includes(tag) ? tag : ''
  const shown = (notes ?? []).filter((n) => !active || n.tags.includes(active))
  const note = notes?.find((n) => n.id === selected)
  const today = toDay(new Date())
  const add = () => ui.run(async () => select((await api.createNote(active ? { tags: [active] } : {})).id))
  return (
    <div className="notes">
      <div className="note-list">
        <header className="head split"><h1>Notes</h1><button className="btn small" onClick={add}><Plus size={15} />New note</button></header>
        {tags.length > 0 && <select className="tag-filter" aria-label="Filter by tag" value={active} onChange={(e) => setTag(e.target.value)}><option value="">All tags</option>{tags.map((t) => <option key={t}>{t}</option>)}</select>}
        <div className="note-scroll">
          {shown.map((n) => (
            <button key={n.id} className="note-item" aria-current={n.id === selected} onClick={() => select(n.id)}>
              <b>{n.pinned && <Pin size={13} aria-label="Pinned" />}{n.title || 'Untitled note'}</b>
              <span>{n.body.replace(/\s+/g, ' ').slice(0, 80) || 'Empty'}</span>
              <small>{dayLabel(toDay(new Date(n.updatedAt)), today)}</small>
            </button>
          ))}
          {notes && !notes.length && <p className="none">No notes yet.</p>}
        </div>
      </div>
      {note ? <Editor key={note.id} note={note} select={select} /> : <div className="editor blank"><p>{notes?.length ? 'Choose a note to read or edit it.' : 'Write down an idea, a script or meeting notes.'}</p>{!notes?.length && <button className="btn" onClick={add}>New note</button>}</div>}
    </div>
  )
}

function Editor({ note, select }: { note: Note; select: (id: string | null) => void }) {
  const ui = useUi()
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const [tags, setTags] = useState(note.tags.join(', '))
  const tasks = useLive(() => api.tasksForNote(note.id), [note.id])
  const draft = useRef({ title, body, tags, dirty: false, gone: false })
  Object.assign(draft.current, { title, body, tags })
  const parseTags = (s: string) => [...new Set(s.split(',').map((t) => t.trim().replace(/^#/, '').slice(0, 60)).filter(Boolean))].slice(0, 50)
  const save = async () => {
    const d = draft.current
    if (!d.dirty || d.gone) return
    d.dirty = false
    await ui.run(async () => {
      try { await api.updateNote(note.id, { title: d.title, body: d.body, tags: parseTags(d.tags) }) } catch (e) { d.dirty = true; throw e }
    })
  }
  useEffect(() => {
    if (!draft.current.dirty) return
    const t = setTimeout(save, 400)
    return () => clearTimeout(t)
  }, [title, body, tags])
  useEffect(() => {
    const flush = () => void save()
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  const edit = (fn: () => void) => { draft.current.dirty = true; fn() }
  const remove = () => ui.run(async () => {
    await save()
    draft.current.gone = true
    await api.deleteNote(note.id)
    select(null)
    ui.toast({ text: 'Note deleted', undo: () => void ui.run(async () => { await api.restoreNote(note.id); select(note.id) }) })
  })
  return (
    <article className="editor">
      <div className="editor-bar">
        <select aria-label="Area" value={note.areaId ?? ''} onChange={(e) => ui.run(() => api.updateNote(note.id, { areaId: e.target.value || null }))}><option value="">No area</option>{ui.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <input aria-label="Tags, separated by commas" placeholder="Tags, separated by commas" value={tags} onChange={(e) => edit(() => setTags(e.target.value))} />
        <button className="icon" title={note.pinned ? 'Unpin' : 'Pin to top'} aria-label={note.pinned ? 'Unpin note' : 'Pin note to top'} onClick={() => ui.run(() => api.updateNote(note.id, { pinned: !note.pinned }))}>{note.pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
        <button className="icon" title="Make content from this note" aria-label="Make content from this note" onClick={() => ui.run(async () => ui.openContent(await api.saveContent({ title: title.trim().slice(0, 300) || body.trim().split('\n')[0]!.slice(0, 100) || 'New idea', notes: body.slice(0, 500_000), tags: parseTags(tags) })))}><Clapperboard size={16} /></button>
        <button className="icon" title="Delete" aria-label="Delete note" onClick={remove}><Trash2 size={16} /></button>
      </div>
      <input className="editor-title" autoFocus={!note.title && !note.body} maxLength={500} placeholder="Title" aria-label="Title" value={title} onChange={(e) => edit(() => setTitle(e.target.value))} />
      <textarea className="editor-body" placeholder="Start writing" aria-label="Note text" value={body} onChange={(e) => edit(() => setBody(e.target.value))} />
      <div className="note-tasks">
        <Attached kind="note" id={note.id} />
        {tasks?.map((t) => <TaskRow key={t.id} task={t} />)}
        <QuickAdd extra={{ noteId: note.id, areaId: note.areaId }} placeholder="Add a task from this note" />
      </div>
    </article>
  )
}

import { CalendarDays, CheckSquare, Clapperboard, FileText, GraduationCap, LayoutGrid, Mail, Newspaper, Plus, Search, Sparkles, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { at as moment } from '@shared/calendar'
import { parseCapture } from '@shared/capture'
import type { SearchHit } from '@shared/types'
import { api, openRecord, useUi } from '../lib'
import { describe } from './QuickAdd'

export function Palette({ close }: { close: () => void }) {
  const ui = useUi()
  const ref = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [at, setAt] = useState(0)
  useEffect(() => { ref.current?.showModal() }, [])
  useEffect(() => {
    let live = true
    const t = setTimeout(() => api.search(text.slice(0, 200)).then((h) => { if (live) { setHits(h); setAt(0) } }, () => {}), 60)
    return () => { live = false; clearTimeout(t) }
  }, [text])

  const q = text.trim()
  const parsed = q ? parseCapture(q) : null
  const items = [
    ...(q ? hits : []).map((h) => ({
      key: h.id, icon: h.kind === 'task' ? <CheckSquare size={16} /> : h.kind === 'note' ? <FileText size={16} /> : h.kind === 'email' ? <Mail size={16} /> : h.kind === 'event' ? <CalendarDays size={16} /> : h.kind === 'topic' ? <GraduationCap size={16} /> : h.kind === 'news' ? <Newspaper size={16} /> : h.kind === 'content' ? <Clapperboard size={16} /> : h.kind === 'space' ? <LayoutGrid size={16} /> : <UserRound size={16} />, title: h.title, sub: h.snippet, done: h.done,
      go: () => openRecord(ui, h.kind, h.id)
    })),
    ...(parsed ? [
      { key: 'task', icon: <Plus size={16} />, title: `Add task "${parsed.title}"`, sub: describe(parsed), done: false,
        go: () => void ui.run(async () => { const t = await api.createTask(parsed); ui.toast({ text: 'Task added', undo: () => void ui.run(() => api.deleteTask(t.id)) }) }) },
      ...(parsed.dueDate && parsed.dueTime ? [{ key: 'event', icon: <Plus size={16} />, title: `Add event "${parsed.title}"`, sub: describe({ ...parsed, priority: 0 }), done: false,
        go: () => { const s = moment(parsed.dueDate!, parsed.dueTime!); ui.editEvent({ title: parsed.title, start: s.toISOString(), end: new Date(s.getTime() + 30 * 60_000).toISOString() }) } }] : []),
      { key: 'note', icon: <Plus size={16} />, title: `Add note "${q}"`, sub: '', done: false,
        go: () => void ui.run(async () => { const n = await api.createNote({ title: q.slice(0, 500) }); ui.openNote(n.id) }) },
      { key: 'content', icon: <Plus size={16} />, title: `Add content idea "${q}"`, sub: '', done: false,
        go: () => void ui.run(async () => ui.openContent(await api.saveContent({ title: q.slice(0, 300) }))) },
      { key: 'ask', icon: <Sparkles size={16} />, title: `Ask the assistant "${q}"`, sub: '', done: false, go: () => { ui.go('assistant'); void ui.run(() => api.askAssistant(q)) } }
    ] : [])
  ]
  const pick = (i: number) => { const item = items[i]; if (item) { close(); item.go() } }
  return (
    <dialog ref={ref} className="palette" onClose={close} onClick={(e) => { if (e.target === ref.current) close() }} aria-label="Search or add">
      <div className="palette-box">
        <div className="palette-input">
          <Search size={18} aria-hidden />
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Search, or type something to add" role="combobox" aria-expanded={items.length > 0} aria-controls="palette-list" aria-activedescendant={items[at] ? `pi-${at}` : undefined} aria-label="Search or add"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(i + 1, items.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)) }
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); pick(at) }
            }} />
        </div>
        {items.length > 0 && <ul id="palette-list" role="listbox">
          {items.map((it, i) => (
            <li key={it.key} id={`pi-${i}`} role="option" aria-selected={i === at} ref={(el) => { if (i === at) el?.scrollIntoView({ block: 'nearest' }) }} onMouseMove={() => setAt(i)} onClick={() => pick(i)}>
              {it.icon}<span className={it.done ? 'struck' : ''}>{it.title}</span><small>{it.sub}</small>
            </li>
          ))}
        </ul>}
      </div>
    </dialog>
  )
}

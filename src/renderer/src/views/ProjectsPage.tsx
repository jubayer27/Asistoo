import { ArrowLeft, Check, FileText, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { dayLabel, toDay } from '@shared/dates'
import type { LogKind, Part, ProjectDetail } from '@shared/more'
import { SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'

/** A start for a flying project. Everything can be changed. */
const DRONE: [string, number][] = [['Frame', 1], ['Motor', 4], ['Propeller', 4], ['Speed controller (ESC)', 4], ['Flight controller', 1], ['GPS with compass', 1], ['Battery', 1], ['Power module', 1], ['Remote control and receiver', 1], ['Telemetry radio pair', 1], ['Companion computer', 1], ['Camera', 1]]
const KIND: Record<LogKind, string> = { test: 'Test', problem: 'Problem', progress: 'Progress' }

export function ProjectsPage() {
  const ui = useUi(), [open, setOpen] = useState<string | null>(null), [name, setName] = useState(''), list = useLive(() => api.projects(), []), got = useLive(async () => ({ of: open, p: open ? await api.getProject(open) : null }), [open]), p = got?.of === open ? got.p : undefined
  useEffect(() => { if (open && p === null) setOpen(null) }, [p, open])
  if (!list) return null
  if (open && p) return <Detail p={p} back={() => setOpen(null)} />
  const start = (n: string, parts: [string, number][] = []) => ui.run(async () => { const id = await api.saveProject({ name: n }); for (const [name, need] of parts) await api.savePart({ projectId: id, name, need }); setName(''); setOpen(id) })
  return <div className="page">
    <header className="head"><h1>Projects</h1><p>For things you build over weeks: which parts are still missing, what you tested, and a report at the end.</p></header>
    <form className="mini" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void start(name) }}><input aria-label="New project" placeholder="Start a project, like Rescue drone" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn primary" disabled={!name.trim()}><Plus size={15} />Start</button></form>
    {list.length ? <div className="project-list">{list.map((x) => <button key={x.id} className="linked" onClick={() => setOpen(x.id)}><span><b>{x.name}</b><small>{[x.doneAt ? 'Finished' : x.missing ? `${x.missing} of ${x.parts} parts missing` : x.parts ? 'All parts are here' : 'No parts yet', `${x.tests} ${x.tests === 1 ? 'test' : 'tests'}`].join(', ')}</small></span></button>)}</div>
      : <div className="none"><p>Nothing here yet. You can also say “start a project called rescue drone”.</p><button className="btn small" onClick={() => start('Drone', DRONE)}>Start with a list of drone parts</button></div>}
  </div>
}

function Detail({ p, back }: { p: ProjectDetail; back: () => void }) {
  const ui = useUi(), ai = useLive(() => api.aiStatus(), []), [part, setPart] = useState(''), [need, setNeed] = useState('1'), [kind, setKind] = useState<LogKind>('test'), [text, setText] = useState(''), [busy, setBusy] = useState(false), today = toDay(new Date())
  const here = p.list.filter((x) => x.have >= x.need).length
  const report = async () => { setBusy(true); const id = await ui.run(() => api.projectReport(p.id)); setBusy(false); if (id) ui.openNote(id) }
  return <div className="page wide project">
    <button className="back" onClick={back}><ArrowLeft size={15} />Projects</button>
    <header className="head split"><SaveField bare multiline rows={1} className="title-field" label="Name" maxLength={200} value={p.name} save={(v) => { const name = v.replace(/\s+/g, ' ').trim(); if (name) void ui.run(() => api.saveProject({ id: p.id, name })) }} />
      <div className="tools"><button className="btn small" disabled={busy || (!p.list.length && !p.log.length)} onClick={report}><FileText size={14} />{busy ? 'Writing…' : ai?.model ? 'Write a report' : 'Make a report of the facts'}</button>
        <button className="btn small" onClick={() => ui.run(() => api.saveProject({ id: p.id, done: !p.doneAt }))}><Check size={14} />{p.doneAt ? 'Open again' : 'Finished'}</button>
        <button className="icon" aria-label="Delete project" title="Delete project" onClick={() => ui.run(async () => { await api.deleteProject(p.id); back(); ui.toast({ text: 'Project deleted', undo: () => void ui.run(() => api.restoreProject(p.id)) }) })}><Trash2 size={16} /></button></div></header>
    <div className="two"><div>
      <section><h2>What it is for</h2><SaveField bare multiline rows={3} className="long" label="What it is for" placeholder="Aim, team, deadline, what your report must show" maxLength={20000} value={p.about} save={(about) => ui.run(() => api.saveProject({ id: p.id, about }))} /></section>
      <section><h2>Log</h2>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void ui.run(async () => { await api.addProjectLog(p.id, kind, text); setText('') }) }}>
          <div className="seg" role="group" aria-label="Kind of entry">{(Object.keys(KIND) as LogKind[]).map((k) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND[k]}</button>)}</div>
          <textarea aria-label="What happened" rows={2} maxLength={20000} placeholder={kind === 'test' ? 'What you tested and how it went' : kind === 'problem' ? 'What went wrong, and what helped' : 'What you built or finished'} value={text} onChange={(e) => setText(e.target.value)} />
          {text.trim() && <button className="btn small primary">Add to the log</button>}</form>
        <ul className="project-log">{p.log.map((l) => <li key={l.id}><div><small>{KIND[l.kind]}, {dayLabel(toDay(new Date(l.at)), today).toLowerCase()}</small><p>{l.text}</p></div><button className="icon" aria-label={`Delete entry: ${l.text.slice(0, 40)}`} onClick={() => ui.run(() => api.deleteProjectLog(l.id))}><X size={14} /></button></li>)}</ul></section>
    </div><div>
      <section><h2>Parts{p.list.length > 0 && <span className="count">{here} of {p.list.length} here</span>}</h2>
        {p.list.map((x) => <PartRow key={x.id} x={x} project={p.id} />)}
        <form className="mini" onSubmit={(e) => { e.preventDefault(); if (part.trim()) void ui.run(async () => { await api.savePart({ projectId: p.id, name: part, need: Math.max(1, Math.round(Number(need)) || 1) }); setPart(''); setNeed('1') }) }}><input type="number" className="few" min={1} max={9999} aria-label="How many" value={need} onChange={(e) => setNeed(e.target.value)} /><input aria-label="Add a part" placeholder="Add a part" maxLength={200} value={part} onChange={(e) => setPart(e.target.value)} />{part.trim() && <button className="btn small">Add</button>}</form></section>
    </div></div>
  </div>
}
function PartRow({ x, project }: { x: Part; project: string }) {
  const ui = useUi(), done = x.have >= x.need, set = (have: number) => ui.run(() => api.savePart({ id: x.id, projectId: project, have }))
  return <div className="check-row"><label><input type="checkbox" className="box" checked={done} onChange={(e) => set(e.target.checked ? x.need : 0)} /><span className={done ? 'struck' : ''}>{x.need > 1 ? `${x.need} × ` : ''}{x.name}{!done && x.have > 0 ? <small> {x.have} here</small> : null}</span></label>
    <button className="icon" aria-label={`Remove ${x.name}`} onClick={() => ui.run(() => api.deletePart(x.id))}><X size={13} /></button></div>
}

import { Check, Pencil, Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { blankRule, describe, readyMade, type Activity, type Names, type RuleInput } from '@shared/automations'
import { toDay, dayLabel } from '@shared/dates'
import { RuleForm } from '../components/RuleForm'
import { api, openRecord, useLive, useUi } from '../lib'

export function AutomationsPage() {
  const ui = useUi(), home = useLive(() => api.automations(), []), labels = useLive(() => api.mailLabels(), []), templates = useLive(() => api.mailTemplates(), [])
  const [tab, setTab] = useState<'rules' | 'activity'>('rules'), [edit, setEdit] = useState<RuleInput | null>(null)
  if (!home || !labels || !templates) return null
  const names: Names = { pipelines: ui.pipelines, labels, templates }, ideas = readyMade(ui.pipelines).filter((r) => !home.rules.some((x) => x.name === r.name))
  const strip = ({ name, when, only, steps }: RuleInput): RuleInput => ({ name, when, only, steps })
  return (
    <div className="page manage-page">
      <header className="head split"><div><h1>Automations</h1><p>Rules prepare work for you. They never send, publish or delete anything.</p></div><button className="btn primary" onClick={() => setEdit(blankRule())}><Plus size={15} />New rule</button></header>
      <div className="seg content-tabs"><button aria-pressed={tab === 'rules'} onClick={() => setTab('rules')}>Rules</button><button aria-pressed={tab === 'activity'} onClick={() => setTab('activity')}>Activity</button></div>
      {tab === 'rules' ? <>
        {home.rules.length > 0 && <section><h2>Your rules</h2>{home.rules.map((r) => <div key={r.id} className="routine rule">
          <input type="checkbox" className="box" role="switch" aria-label={`${r.name} is on`} checked={r.on} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setRuleOn(r.id, on)) }} />
          <div className={r.on ? '' : 'off'}><b>{r.name}</b><small>{describe(r, names)}</small>{r.problem ? <small className="late">{r.problem}</small> : r.lastRun && <small>Used {r.runs === 1 ? 'once' : `${r.runs} times`}, last on {new Date(r.lastRun).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}</small>}</div>
          <button className="icon" aria-label={`Edit ${r.name}`} onClick={() => setEdit({ id: r.id, ...strip(r) })}><Pencil size={15} /></button>
          <button className="icon" aria-label={`Delete ${r.name}`} onClick={() => ui.run(async () => { await api.deleteRule(r.id); ui.toast({ text: `${r.name} deleted`, undo: () => void ui.run(async () => { const id = await api.saveRule(strip(r), false); if (!r.on) await api.setRuleOn(id, false) }) }) })}><Trash2 size={15} /></button></div>)}</section>}
        {ideas.length > 0 && <section><h2>Ready-made rules</h2><p className="soft">Choose one to check and change it before it starts.</p>{ideas.map((r) => <div key={r.name} className="routine"><div><b>{r.name}</b><small>{describe(r, names)}</small></div><button className="btn small" aria-label={`Use ${r.name}`} onClick={() => setEdit(r)}>Use</button></div>)}</section>}
      </> : <ActivityList list={home.activity} />}
      {edit && <RuleForm from={edit} names={names} close={() => setEdit(null)} />}
    </div>
  )
}

function ActivityList({ list }: { list: Activity[] }) {
  const ui = useUi(), today = toDay(new Date())
  if (!list.length) return <p className="none">Nothing yet. What your rules and the assistant change is listed here, so you can check it and undo it.</p>
  return <>{[...Map.groupBy(list, (a) => toDay(new Date(a.at)))].map(([day, items]) => <section key={day}><h2>{dayLabel(day, today)}</h2>
    {items.map((a) => <div key={a.id} className={`act ${a.state}`}>{a.state === 'failed' ? <TriangleAlert size={17} /> : a.state === 'undone' ? <RotateCcw size={17} /> : <Check size={17} />}
      <span>{a.texts.join('. ')}<small>{new Date(a.at).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}, {a.by}</small></span>
      {a.state !== 'undone' && a.ref && <button className="link" onClick={() => openRecord(ui, a.ref!.kind, a.ref!.id)}>Open</button>}
      {a.canUndo && <button className="link" onClick={() => ui.run(async () => { const kept = await api.undoActivity(a.id); if (kept) ui.toast({ text: kept }) })}>Undo</button>}
      {a.state === 'undone' && <small>Undone</small>}</div>)}</section>)}</>
}

import { Columns3, Download, FileCheck, List, Plus, SlidersHorizontal, Upload } from 'lucide-react'
import { useState } from 'react'
import type { Card, CsvFile, Pipeline } from '@shared/crm'
import { dayLabel, daysBetween, toDay } from '@shared/dates'
import { ImportCsv } from '../components/ImportCsv'
import { NewCard } from '../components/NewCard'
import { api, useLive, useUi } from '../lib'

export const showValue = (p: Pipeline, fieldId: string, v: string) => {
  const f = p.fields.find((x) => x.id === fieldId)
  return f?.type === 'date' ? dayLabel(v, toDay(new Date())) : f?.type === 'check' ? f.name : f?.type === 'number' ? Number(v).toLocaleString() : v
}
export const waiting = (c: Card) => daysBetween(toDay(new Date(c.stageSince)), toDay(new Date()))

function Next({ card }: { card: Card }) {
  const today = toDay(new Date())
  if (!card.next) return <span className="now">No next step</span>
  return <span className={card.next.dueDate && card.next.dueDate < today ? 'late' : ''}>{card.next.dueDate && `${dayLabel(card.next.dueDate, today)}: `}{card.next.title}</span>
}

export function Board({ pipeline, noNext }: { pipeline: Pipeline; noNext: boolean }) {
  const ui = useUi()
  const cards = useLive(() => api.listCards(pipeline.id), [pipeline.id])
  const [layout, setLayout] = useState<'board' | 'list'>('board')
  const [find, setFind] = useState('')
  const [onlyNoNext, setOnly] = useState(noNext)
  const [closed, setClosed] = useState(false)
  const [adding, setAdding] = useState(false)
  const [csv, setCsv] = useState<CsvFile | null>(null)
  const [over, setOver] = useState('')
  const open = new Set(pipeline.stages.filter((s) => s.kind === 'open').map((s) => s.id))
  const q = find.trim().toLowerCase()
  const shown = (cards ?? []).filter((c) => (!onlyNoNext || (!c.next && open.has(c.stageId)))
    && (!q || [c.person.name, c.person.organisation, c.person.email, c.person.phone, ...Object.values(c.values)].some((v) => v.toLowerCase().includes(q))))
  const stages = pipeline.stages.filter((s) => s.kind === 'open' || closed)
  const move = (id: string, stageId: string) => ui.run(async () => {
    const c = cards?.find((x) => x.id === id)
    if (!c || c.stageId === stageId) return
    await api.moveCard(id, stageId)
    ui.toast({ text: `${c.person.name} moved to ${pipeline.stages.find((s) => s.id === stageId)!.name}`, undo: () => void ui.run(() => api.undoMove(id)) })
  })
  const closedCount = pipeline.cards - pipeline.openCards
  return (
    <div className="board-page">
      <header className="head split"><h1>{pipeline.name}</h1>
        <div className="tools">
          <button className="icon" title="Import from a spreadsheet" aria-label="Import from a spreadsheet" onClick={() => ui.run(async () => setCsv(await api.csvOpen()))}><Upload size={16} /></button>
          <button className="icon" title="Export to a spreadsheet" aria-label="Export to a spreadsheet" onClick={() => ui.run(async () => { if (await api.csvExport(pipeline.id)) ui.toast({ text: 'Spreadsheet saved' }) })}><Download size={16} /></button>
          {pipeline.checklist.length > 0 && <button className="btn small" onClick={() => ui.openPapers(pipeline.id)}><FileCheck size={14} />Missing papers</button>}
          <button className="btn small" onClick={() => ui.openSetup(pipeline.id)}><SlidersHorizontal size={14} />Customize</button>
          <button className="btn small primary" onClick={() => setAdding(true)}><Plus size={15} />New {pipeline.itemName}</button>
        </div>
      </header>
      <div className="filters">
        <input type="search" placeholder={`Find in ${pipeline.name}`} aria-label={`Find in ${pipeline.name}`} value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="chips flat"><button aria-pressed={onlyNoNext} onClick={() => setOnly(!onlyNoNext)}>No next step</button>
          {closedCount > 0 && <button aria-pressed={closed} onClick={() => setClosed(!closed)}>Show finished ({closedCount})</button>}</div>
        <div className="seg" role="group" aria-label="Layout"><button aria-pressed={layout === 'board'} onClick={() => setLayout('board')}><Columns3 size={14} />Board</button><button aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={14} />List</button></div>
      </div>
      {layout === 'board' ? <div className="board">
        {stages.map((s) => { const list = shown.filter((c) => c.stageId === s.id); return (
          <section key={s.id} className={`col ${s.kind} ${over === s.id ? 'over' : ''}`} aria-label={s.name}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('text/asistoo-card')) { e.preventDefault(); setOver(s.id) } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver('') }}
            onDrop={(e) => { e.preventDefault(); setOver(''); void move(e.dataTransfer.getData('text/asistoo-card'), s.id) }}>
            <h2>{s.name}<span className="count">{list.length}</span></h2>
            <div className="col-cards">{list.map((c) => {
              const days = waiting(c), slow = s.limitDays && days >= s.limitDays
              return (
                <button key={c.id} className="card" draggable onDragStart={(e) => { e.dataTransfer.setData('text/asistoo-card', c.id); e.dataTransfer.effectAllowed = 'move' }} onClick={() => ui.openCard(c.id)}>
                  <b>{c.person.name}</b>{c.person.organisation && <span>{c.person.organisation}</span>}
                  {pipeline.fields.filter((f) => f.onCard && c.values[f.id]).map((f) => <span key={f.id} title={f.name}>{showValue(pipeline, f.id, c.values[f.id]!)}</span>)}
                  {s.kind === 'open' && <small><Next card={c} /></small>}
                  <small className="foot"><span className={slow ? 'now' : ''}>{days === 0 ? 'Moved today' : `${days} ${days === 1 ? 'day' : 'days'} here`}</span>{c.checksTotal > 0 && <span title="Checklist">{c.checksDone}/{c.checksTotal}</span>}</small>
                </button>
              )
            })}</div>
          </section>
        ) })}
      </div> : <div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>Stage</th><th>Next step</th>{pipeline.fields.filter((f) => f.onCard).map((f) => <th key={f.id}>{f.name}</th>)}<th>Checklist</th></tr></thead>
        <tbody>{stages.flatMap((s) => shown.filter((c) => c.stageId === s.id).map((c) => (
          <tr key={c.id} onClick={() => ui.openCard(c.id)}>
            <td><button onClick={(e) => { e.stopPropagation(); ui.openCard(c.id) }}><b>{c.person.name}</b></button><small>{c.person.organisation}</small></td><td>{s.name}<small>{waiting(c)}d</small></td><td>{s.kind === 'open' && <Next card={c} />}</td>
            {pipeline.fields.filter((f) => f.onCard).map((f) => <td key={f.id}>{c.values[f.id] && showValue(pipeline, f.id, c.values[f.id]!)}</td>)}<td>{c.checksTotal > 0 && `${c.checksDone}/${c.checksTotal}`}</td>
          </tr>)))}</tbody>
      </table></div>}
      {cards && !cards.length && <p className="none board-empty">Nobody here yet. Add your first {pipeline.itemName}, or import a spreadsheet with the arrow button above.</p>}
      {cards && cards.length > 0 && !shown.length && <p className="none board-empty">Nothing matches.</p>}
      {adding && <NewCard pipeline={pipeline} close={() => setAdding(false)} />}
      {csv && <ImportCsv pipeline={pipeline} file={csv} close={() => setCsv(null)} />}
    </div>
  )
}

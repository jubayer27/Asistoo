import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { FIELD_TYPES, TEMPLATES, type Field, type FieldType, type Pipeline, type Stage, type StageKind } from '@shared/crm'
import { SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'

export function NewPipeline() {
  const ui = useUi()
  return (
    <div className="page">
      <header className="head"><h1>Create a pipeline</h1><p>Pick a starting point. You can change every stage, field and checklist afterwards.</p></header>
      <div className="templates">{Object.entries(TEMPLATES).map(([key, t]) => (
        <button key={key} onClick={() => ui.run(async () => { const id = await api.createPipeline(key); if (key === 'blank') ui.openSetup(id); else ui.openBoard(id) })}>
          <b>{key === 'blank' ? 'Blank' : t.name}</b><span>{t.about}</span><small>{t.stages.map(([n]) => n).join(' → ')}</small>
        </button>))}</div>
    </div>
  )
}

const KINDS: [StageKind, string][] = [['open', 'In progress'], ['won', 'Finished: success'], ['lost', 'Finished: closed']]
const swap = (ids: string[], i: number, by: number) => { const a = [...ids]; [a[i], a[i + by]] = [a[i + by]!, a[i]!]; return a }

function Order({ i, n, name, move }: { i: number; n: number; name: string; move: (by: number) => void }) {
  return <><button className="icon" disabled={i === 0} aria-label={`Move ${name} up`} onClick={() => move(-1)}><ArrowUp size={14} /></button><button className="icon" disabled={i === n - 1} aria-label={`Move ${name} down`} onClick={() => move(1)}><ArrowDown size={14} /></button></>
}

export function Setup({ pipeline: p }: { pipeline: Pipeline }) {
  const ui = useUi()
  const cards = useLive(() => api.listCards(p.id), [p.id])
  const lines = (s: string) => [...new Set(s.split('\n').map((x) => x.trim()).filter(Boolean))]
  const remove = () => ui.run(async () => {
    await api.deletePipeline(p.id)
    ui.go('today')
    ui.toast({ text: `${p.name} deleted with ${p.cards} ${p.cards === 1 ? 'card' : 'cards'}`, undo: () => void ui.run(async () => { await api.restorePipeline(p.id) }) })
  })
  return (
    <div className="page setup">
      <button className="back" onClick={() => ui.openBoard(p.id)}><ArrowLeft size={15} />{p.name}</button>
      <header className="head"><h1>Customize {p.name}</h1><p>Changes are saved as you make them.</p></header>
      <div className="inline">
        <SaveField label="Pipeline name" value={p.name} maxLength={80} save={(v) => ui.run(() => api.updatePipeline(p.id, { name: v }))} />
        <SaveField label="One item is called" value={p.itemName} maxLength={80} save={(v) => ui.run(() => api.updatePipeline(p.id, { itemName: v }))} />
      </div>
      <section><h2>Stages</h2><p>The steps a {p.itemName} goes through. With a time limit, Today tells you when one has waited that long without a next step.</p>
        <div className="rows">{p.stages.map((s, i) => <StageRow key={s.id} stage={s} pipeline={p} used={cards?.filter((c) => c.stageId === s.id).length ?? 0} order={<Order i={i} n={p.stages.length} name={s.name} move={(by) => ui.run(() => api.reorder('stages', swap(p.stages.map((x) => x.id), i, by)))} />} />)}</div>
        <button className="btn small" onClick={() => ui.run(() => api.saveStage({ pipelineId: p.id, name: 'New stage', kind: 'open', limitDays: null }))}><Plus size={14} />Add stage</button>
      </section>
      <section><h2>Fields</h2><p>What you want to record about each {p.itemName}. Date fields can remind you in the last 7 days.</p>
        <div className="rows">{p.fields.map((f, i) => <FieldRow key={f.id} field={f} pipeline={p} used={cards?.filter((c) => c.values[f.id]).length ?? 0} order={<Order i={i} n={p.fields.length} name={f.name} move={(by) => ui.run(() => api.reorder('fields', swap(p.fields.map((x) => x.id), i, by)))} />} />)}</div>
        <button className="btn small" onClick={() => ui.run(() => {
          let name = 'New field'
          for (let n = 2; p.fields.some((f) => f.name === name); n++) name = `New field ${n}`
          return api.saveField({ pipelineId: p.id, name, type: 'text', options: [], onCard: false, remind: 'off' })
        })}><Plus size={14} />Add field</button>
      </section>
      <section><h2>Checklist</h2><p>Each new {p.itemName} starts with these items. Write one per line. Existing cards keep their own list.</p>
        <SaveField bare multiline rows={6} className="full" label="Checklist items, one per line" value={p.checklist.join('\n')} save={(v) => ui.run(() => api.updatePipeline(p.id, { checklist: lines(v) }))} />
      </section>
      <section><h2>Order in the sidebar</h2><div className="rows">{ui.pipelines.map((x, i) => <div key={x.id} className="set-row"><span className="name">{x.name}</span><Order i={i} n={ui.pipelines.length} name={x.name} move={(by) => ui.run(() => api.reorder('pipelines', swap(ui.pipelines.map((y) => y.id), i, by)))} /></div>)}</div></section>
      <section><h2>Delete pipeline</h2><p>Removes {p.name} and its {p.cards} {p.cards === 1 ? 'card' : 'cards'}. The people stay in your People list. You can undo this right after.</p><button className="btn danger" onClick={remove}>Delete {p.name}</button></section>
    </div>
  )
}

function StageRow({ stage: s, pipeline, used, order }: { stage: Stage; pipeline: Pipeline; used: number; order: React.ReactNode }) {
  const ui = useUi()
  const [asking, setAsking] = useState(false)
  const save = (x: Partial<Stage>) => ui.run(() => api.saveStage({ ...s, ...x }))
  return (
    <div className="set-row">
      <SaveField bare className="name" label="Stage name" value={s.name} maxLength={80} save={(v) => save({ name: v })} />
      <select aria-label={`Type of ${s.name}`} value={s.kind} onChange={(e) => save({ kind: e.target.value as StageKind })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {s.kind === 'open' ? <label className="limit">Limit<SaveField bare label={`Time limit for ${s.name} in days`} placeholder="None" value={s.limitDays ? String(s.limitDays) : ''} save={(v) => save({ limitDays: v.trim() ? Number(v) : null })} />days</label> : <span className="limit" />}
      {order}<button className="icon" aria-label={`Delete stage ${s.name}`} onClick={() => used ? setAsking(!asking) : ui.run(() => api.deleteStage(s.id, null))}><Trash2 size={14} /></button>
      {asking && <div className="ask">{used} {used === 1 ? 'card is' : 'cards are'} in {s.name}.<select aria-label="Move its cards to" value="" onChange={(e) => ui.run(() => api.deleteStage(s.id, e.target.value))}><option value="">Delete and move {used === 1 ? 'it' : 'them'} to…</option>{pipeline.stages.filter((x) => x.id !== s.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><button className="btn small" onClick={() => setAsking(false)}>Cancel</button></div>}
    </div>
  )
}

function FieldRow({ field: f, pipeline, used, order }: { field: Field; pipeline: Pipeline; used: number; order: React.ReactNode }) {
  const ui = useUi()
  const [asking, setAsking] = useState(false)
  const save = (x: Partial<Field>) => ui.run(() => api.saveField({ ...f, ...x }))
  return (
    <div className="set-row">
      <SaveField bare className="name" label="Field name" value={f.name} maxLength={80} save={(v) => save({ name: v })} />
      <select aria-label={`Type of ${f.name}`} value={f.type} onChange={(e) => save({ type: e.target.value as FieldType })}>{FIELD_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <label className="limit"><input type="checkbox" className="box" checked={f.onCard} onChange={(e) => save({ onCard: e.target.checked })} />Show on card</label>
      {order}<button className="icon" aria-label={`Delete field ${f.name}`} onClick={() => used ? setAsking(!asking) : ui.run(() => api.deleteField(f.id))}><Trash2 size={14} /></button>
      {f.type === 'select' && <div className="ask"><SaveField bare multiline rows={Math.max(3, f.options.length)} className="full" label={`Choices for ${f.name}, one per line`} placeholder="One choice per line" value={f.options.join('\n')} save={(v) => save({ options: v.split('\n').map((x) => x.trim()).filter(Boolean) })} /></div>}
      {f.type === 'date' && <div className="ask"><label>Remind me<select value={f.remind} onChange={(e) => save({ remind: e.target.value })}><option value="off">Never</option><option value="always">At every stage, unless closed</option>{pipeline.stages.slice(1).filter((s) => s.kind !== 'lost').map((s) => <option key={s.id} value={s.id}>Until it reaches {s.name}</option>)}</select></label></div>}
      {asking && <div className="ask late">{used} {used === 1 ? 'card has' : 'cards have'} a value here. It cannot be brought back.<button className="btn small danger" onClick={() => ui.run(() => api.deleteField(f.id))}>Delete field</button><button className="btn small" onClick={() => setAsking(false)}>Cancel</button></div>}
    </div>
  )
}

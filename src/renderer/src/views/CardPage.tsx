import { ArrowLeft, ExternalLink, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LOG_KINDS, type CardDetail, type Field, type LogKind, type Pipeline } from '@shared/crm'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import { Attached } from '../components/Attached'
import { SaveField } from '../components/form'
import { NewCard, ValueInput } from '../components/NewCard'
import { ContactButtons, PersonForm, PersonMail, PersonMeetings } from '../components/PersonForm'
import { QuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { api, useLive, useUi } from '../lib'
import { waiting } from './Board'

export function CardPage({ id }: { id: string }) {
  const ui = useUi()
  const card = useLive(() => api.getCard(id), [id])
  const pipeline = ui.pipelines.find((p) => p.id === card?.pipelineId)
  useEffect(() => { if (card === null) ui.go('today') }, [card])
  return card && pipeline ? <Detail key={id} card={card} pipeline={pipeline} /> : null
}

function Detail({ card, pipeline }: { card: CardDetail; pipeline: Pipeline }) {
  const ui = useUi()
  const tasks = useLive(() => api.tasksForCard(card.id), [card.id])
  const [kind, setKind] = useState<Exclude<LogKind, 'stage'>>('note')
  const [text, setText] = useState('')
  const [item, setItem] = useState('')
  const [addTo, setAddTo] = useState('')
  const at = pipeline.stages.findIndex((s) => s.id === card.stageId), stage = pipeline.stages[at]!, days = waiting(card)
  const target = ui.pipelines.find((p) => p.id === addTo)
  const person = { ...card.person, createdAt: '', cards: [...card.others, { id: card.id, pipelineId: pipeline.id, pipelineName: pipeline.name, stageName: stage.name, kind: stage.kind }] }
  const move = (stageId: string) => ui.run(async () => {
    if (stageId === card.stageId) return
    await api.moveCard(card.id, stageId)
    ui.toast({ text: `Moved to ${pipeline.stages.find((s) => s.id === stageId)!.name}`, undo: () => void ui.run(() => api.undoMove(card.id)) })
  })
  const remove = () => ui.run(async () => {
    await api.deleteCard(card.id)
    ui.openBoard(pipeline.id)
    ui.toast({ text: `${card.person.name} removed from ${pipeline.name}`, undo: () => void ui.run(() => api.restoreCard(card.id)) })
  })
  const today = toDay(new Date())
  return (
    <div className="page wide">
      <button className="back" onClick={() => ui.openBoard(pipeline.id)}><ArrowLeft size={15} />{pipeline.name}</button>
      <header className="head split"><div><h1>{card.person.name}</h1>{card.person.organisation && <p>{card.person.organisation}</p>}</div>
        <div className="tools"><ContactButtons person={card.person} used={setKind} /><button className="icon" title={`Remove from ${pipeline.name}`} aria-label={`Remove from ${pipeline.name}`} onClick={remove}><Trash2 size={16} /></button></div></header>
      <ol className="track" aria-label="Stages">{pipeline.stages.map((s, i) => (
        <li key={s.id} className={`${s.kind} ${i === at ? 'at' : stage.kind !== 'lost' && s.kind === 'open' && i < at ? 'past' : ''}`}><button aria-current={i === at ? 'step' : undefined} onClick={() => move(s.id)}>{s.name}</button></li>
      ))}</ol>
      <p className="soft">In {stage.name} since {dayLabel(toDay(new Date(card.stageSince)), today).replace(/^(Today|Yesterday)$/, (x) => x.toLowerCase())}{stage.limitDays && days >= stage.limitDays ? <span className="now">, longer than the {stage.limitDays} {stage.limitDays === 1 ? 'day' : 'days'} you allow</span> : ''}</p>
      <div className="two">
        <div>
          <section><h2>Next steps</h2>
            <QuickAdd extra={{ cardId: card.id }} placeholder='Add a step, like "Call on friday 3pm"' />
            {tasks?.map((t) => <TaskRow key={t.id} task={t} showCard={false} />)}
            {tasks && !tasks.some((t) => !t.completedAt) && stage.kind === 'open' && <p className="none">Nothing is planned for this {pipeline.itemName}.</p>}
          </section>
          <PersonMeetings id={card.person.id} />
          <PersonMail email={card.person.email} />
          <section><h2>Files</h2><Attached kind="person" id={card.person.id} /></section>
          <section><h2>History</h2>
            <form className="log-form" onSubmit={async (e) => { e.preventDefault(); await ui.run(async () => { await api.addLog(card.id, kind, text); setText('') }) }}>
              <textarea rows={2} aria-label="What happened" placeholder="What happened? You can paste a message here." value={text} onChange={(e) => setText(e.target.value)} />
              <div><select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{LOG_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><button className="btn small primary" disabled={!text.trim()}>Add to history</button></div>
            </form>
            <ol className="log">{card.log.map((l) => { const d = new Date(l.at); return (
              <li key={l.id} className={l.kind === 'stage' ? 'move' : ''}><time>{dayLabel(toDay(d), today)}<small>{timeLabel(toTime(d))}</small></time>
                <div>{l.kind !== 'stage' && <b>{LOG_KINDS.find(([k]) => k === l.kind)?.[1]}</b>}<p>{l.text}</p></div>
                {l.kind !== 'stage' && <button className="icon" aria-label="Delete entry" onClick={() => ui.run(async () => { await api.deleteLog(l.id); ui.toast({ text: 'Entry deleted', undo: () => void ui.run(() => api.addLog(card.id, l.kind, l.text)) }) })}><X size={14} /></button>}</li>
            ) })}</ol>
          </section>
        </div>
        <div>
          {pipeline.fields.length > 0 && <section><h2>Details</h2><div className="fields">{pipeline.fields.map((f) => <Value key={f.id} field={f} card={card} />)}</div></section>}
          <section><h2>Checklist{card.checksTotal > 0 && <span className="count">{card.checksDone} of {card.checksTotal}</span>}</h2>
            {card.checks.map((k) => <div key={k.id} className="check-row"><label><input type="checkbox" className="box" checked={k.done} onChange={(e) => { const done = e.target.checked; void ui.run(() => api.setCheck(k.id, done)) }} /><span className={k.done ? 'struck' : ''}>{k.name}</span></label>
              <button className="icon" aria-label={`Remove ${k.name}`} onClick={() => ui.run(() => api.deleteCheck(k.id))}><X size={13} /></button></div>)}
            <form className="mini" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.addCheck(card.id, item); setItem('') }) }}><input aria-label="Add a checklist item" placeholder="Add an item" maxLength={200} value={item} onChange={(e) => setItem(e.target.value)} />{item.trim() && <button className="btn small">Add</button>}</form>
            {card.checks.some((k) => !k.done) && <div className="tools left"><button className="btn small" title="Opens WhatsApp with a message. You send it yourself." onClick={() => ui.run(() => api.askPapers(card.id))}>Ask for the missing ones</button>
              <button className="btn small" title="Reads the files attached to this person and compares them with the list" onClick={() => ui.run(async () => { ui.go('assistant'); await api.askAssistant(`check the documents of ${card.person.name}`) })}>Check attached files</button></div>}
          </section>
          <section><h2>Contact</h2><PersonForm person={card.person} /></section>
          <section><h2>Also in</h2>
            {card.others.map((o) => <button key={o.id} className="linked" onClick={() => ui.openCard(o.id)}><span>{o.pipelineName}</span><small>{o.stageName}</small></button>)}
            <select aria-label={`Add ${card.person.name} to a pipeline`} value="" onChange={(e) => setAddTo(e.target.value)}><option value="">Add {card.person.name} to…</option>{ui.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </section>
        </div>
      </div>
      {target && <NewCard pipeline={target} person={person} close={() => setAddTo('')} />}
    </div>
  )
}

function Value({ field, card }: { field: Field; card: CardDetail }) {
  const ui = useUi()
  const v = card.values[field.id] ?? ''
  const save = (x: string) => ui.run(() => api.setValue(card.id, field.id, x))
  if (field.type === 'select' || field.type === 'date' || field.type === 'check') return <label>{field.name}<ValueInput field={field} value={v} onChange={save} /></label>
  if (field.type === 'url') return <div className="with-link"><SaveField label={field.name} value={v} save={save} />{v && <a className="icon" href={v} target="_blank" rel="noreferrer" aria-label={`Open ${field.name}`}><ExternalLink size={15} /></a>}</div>
  return <SaveField label={field.name} value={v} save={save} multiline={field.type === 'long'} />
}

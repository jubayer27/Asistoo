import { ArrowLeft, Copy, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { askFor } from '@shared/papers'
import { api, useLive, useUi } from '../lib'

/** Who still has to give which papers, in one list. */
export function PapersPage({ pipeline }: { pipeline: string | null }) {
  const ui = useUi(), all = useLive(() => api.papers(), []), [line, setLine] = useState(pipeline ?? ''), [paper, setPaper] = useState('')
  if (!all) return null
  const mine = all.filter((x) => !line || x.pipelineId === line), kinds = [...Map.groupBy(mine.flatMap((x) => x.missing.map((m) => m.name)), (n) => n)].map(([n, l]) => [n, l.length] as const).sort((a, b) => b[1] - a[1]), chosen = kinds.some(([n]) => n === paper) ? paper : '', list = mine.filter((x) => !chosen || x.missing.some((m) => m.name === chosen)), lines = ui.pipelines.filter((p) => all.some((x) => x.pipelineId === p.id))
  return <div className="page papers">
    {line && <button className="back" onClick={() => ui.openBoard(line)}><ArrowLeft size={15} />{ui.pipelines.find((p) => p.id === line)?.name ?? 'Back'}</button>}
    <header className="head"><h1>Missing papers</h1><p>{list.length ? `${list.length} ${list.length === 1 ? 'person has' : 'people have'} not given ${chosen ? `this yet: ${chosen.toLowerCase()}` : 'everything yet'}. Click a paper once it is here.` : 'Everybody has given all their papers.'}</p></header>
    {lines.length > 1 && <div className="chips flat"><button aria-pressed={!line} onClick={() => setLine('')}>All pipelines</button>{lines.map((p) => <button key={p.id} aria-pressed={line === p.id} onClick={() => setLine(p.id)}>{p.name}</button>)}</div>}
    {kinds.length > 1 && <div className="chips flat">{kinds.map(([n, c]) => <button key={n} aria-pressed={chosen === n} onClick={() => setPaper(chosen === n ? '' : n)}>{n} ({c})</button>)}</div>}
    {list.map((x) => <div key={x.cardId} className="paper-row"><div><button className="name" onClick={() => ui.openCard(x.cardId)}>{x.name}</button><small>{x.pipeline}, {x.stage}. {x.have.length} of {x.have.length + x.missing.length} here</small></div>
      <div className="paper-list">{x.missing.map((m) => <button key={m.id} title={`${m.name} is here`} onClick={() => ui.run(async () => { await api.setCheck(m.id, true); ui.toast({ text: `${m.name} of ${x.name} ticked`, undo: () => void ui.run(() => api.setCheck(m.id, false)) }) })}>{m.name}</button>)}</div>
      <div className="tools"><button className="icon" title="Ask on WhatsApp. You send it yourself." aria-label={`Ask ${x.name} on WhatsApp`} onClick={() => ui.run(() => api.askPapers(x.cardId))}><MessageCircle size={16} /></button>
        <button className="icon" title="Copy a message that asks for them" aria-label={`Copy a message for ${x.name}`} onClick={() => ui.run(async () => { await navigator.clipboard.writeText(askFor(x.name, x.missing.map((m) => m.name))); ui.toast({ text: 'Message copied' }) })}><Copy size={15} /></button></div></div>)}
  </div>
}

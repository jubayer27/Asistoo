import { Check, CircleHelp, RotateCcw, TriangleAlert, X } from 'lucide-react'
import type { Message } from '@shared/assistant'
import { api } from '../lib'

/** What the assistant said, with what it did or wants to do, and where the answer came from. */
export function Answer({ message: m, run }: { message: Message; run: (f: () => Promise<unknown>) => void }) {
  const answer = (i: number, what: 'confirm' | 'decline' | 'undo') => run(() => api.answerAct(m.id, i, what))
  // What the buttons below already say is not said twice.
  const words = !m.text.includes('Shall I do this?') && m.acts.some((a) => a.state !== 'done') && m.text.replace(/\.$/, '') !== m.acts.map((a) => a.text).join('. ') ? m.text : m.acts.some((a) => a.state === 'waiting') ? 'Shall I do this?' : m.acts.length && m.text.replace(/\.$/, '') === m.acts.map((a) => a.text).join('. ') ? '' : m.text.startsWith('Shall I do this?') || /\. Shall I do this\? /.test(m.text) ? '' : m.text
  const shown = new Set(m.acts.map((a) => a.ref?.id))
  return (
    <div className="answer-box">
      {words && <p>{words}</p>}
      {m.acts.map((a, i) => <div key={i} className={`act ${a.state}`}>
        {a.state === 'waiting' ? <CircleHelp size={17} /> : a.state === 'failed' ? <TriangleAlert size={17} /> : a.state === 'done' ? <Check size={17} /> : a.state === 'undone' ? <RotateCcw size={17} /> : <X size={17} />}
        <span>{a.text}</span>
        {a.state === 'waiting' && <><button className="btn small primary" onClick={() => answer(i, 'confirm')}>Do it</button><button className="btn small" onClick={() => answer(i, 'decline')}>No</button></>}
        {a.state === 'done' && a.ref && <button className="link" onClick={() => run(() => api.openRef(a.ref!))}>Open</button>}
        {a.canUndo && <button className="link" onClick={() => answer(i, 'undo')}>Undo</button>}
        {a.state === 'undone' && <small>Undone</small>}{a.state === 'declined' && <small>Not done</small>}
      </div>)}
      {m.sources.some((s) => !shown.has(s.id)) && <div className="refs">From{m.sources.filter((s) => !shown.has(s.id)).map((s) => <button key={s.id} title={s.title} onClick={() => run(() => api.openRef(s))}>{s.title}</button>)}</div>}
    </div>
  )
}

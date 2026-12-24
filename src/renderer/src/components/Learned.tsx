import { Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { blanks, type Skill } from '@shared/skills'
import { api, useLive, useUi } from '../lib'
import { Modal } from './form'

const FROM: Record<Skill['from'], string> = { told: 'You told me', shown: 'You showed me', noticed: 'I noticed it, and you said yes', page: 'You wrote it here' }
const on = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Everything the assistant has learned, and where it came from. */
export function LearnedPage({ ran }: { ran: () => void }) {
  const ui = useUi(), l = useLive(() => api.learned(), []), h = useLive(() => api.habits(), [])
  const [edit, setEdit] = useState<{ id?: string; say: string; steps: string[] } | null>(null)
  if (!l) return null
  return <div className="manage">
    {h && h.checks.length > 0 && <section><h2>Please decide</h2><p>Found when Asistoo looked over its own work. Nothing changes before you choose.</p>
      <div className="rows">{h.checks.map((c) => <div key={c.key} className="routine skill"><div><b>{c.text}</b></div>
        <button className="btn small" onClick={() => ui.run(() => api.answerCheck(c.key, true))}>{c.yes}</button><button className="btn small" onClick={() => ui.run(() => api.answerCheck(c.key, false))}>{c.no}</button></div>)}</div>
    </section>}
    {h && <section><h2>How you work</h2><p>Worked out on this computer from the tasks, plans and people in this app. It is used for day plans, suggestions and drafts. It takes two to three weeks of use before there is much to see.</p>
      {h.on && <div className="rows">{h.seen.map((s) => <div key={s.key} className="routine skill"><div><b>{s.text}</b><small>{s.why}</small></div>
        <label className="switch"><input type="checkbox" checked={s.on} aria-label={`Use: ${s.text}`} onChange={(e) => { const v = e.target.checked; void ui.run(() => api.setHabit(s.key, v)) }} />Use</label></div>)}</div>}
      {h.on && !h.seen.length && <p className="none">Nothing yet. Plan your day and tick off tasks here, then it starts to learn.</p>}
      <label className="tick" style={{ marginTop: 12 }}><input type="checkbox" className="box" checked={h.on} onChange={(e) => { const v = e.target.checked; void ui.run(() => api.setHabitsOn(v)) }} />Learn from how I work. Turning this off deletes the times that were measured.</label>
    </section>}
    {h && <section><h2>This week</h2><p>{h.week}</p></section>}
    <section><h2>Skills</h2><p>Several steps behind a few words. Say “When I say new student, create a contact, add a passport task for tomorrow and open WhatsApp”. Or do the steps one after the other, and then say “save that as a skill called new student”.</p>
      <div className="rows">{l.skills.map((s) => <div key={s.id} className="routine skill"><div><b>{s.name}</b><small>{s.steps.join(', then ')}</small><small>{FROM[s.from]}, {on(s.at)}{blanks(s).length ? `. Asks for: ${blanks(s).join(', ')}` : ''}</small></div>
        <label className="switch"><input type="checkbox" checked={s.on} aria-label={`Use ${s.name}`} onChange={(e) => { const v = e.target.checked; void ui.run(() => api.saveSkill({ id: s.id, say: s.say, steps: s.steps, on: v })) }} />On</label>
        <button className="btn small" disabled={!s.on} onClick={() => { ran(); void ui.run(() => api.askAssistant(s.name)) }}><Play size={13} />Run</button>
        <button className="icon" aria-label={`Edit ${s.name}`} onClick={() => setEdit({ id: s.id, say: s.say, steps: s.steps })}><Pencil size={15} /></button>
        <button className="icon" aria-label={`Delete ${s.name}`} onClick={() => ui.run(async () => { await api.deleteSkill(s.id); ui.toast({ text: `${s.name} deleted`, undo: () => void ui.run(() => api.saveSkill({ say: s.say, steps: s.steps, on: s.on })) }) })}><Trash2 size={15} /></button></div>)}</div>
      {!l.skills.length && <p className="none">No skills yet.</p>}
      <div className="tools left"><button className="btn" onClick={() => setEdit({ say: '', steps: [''] })}><Plus size={15} />New skill</button></div>
    </section>
    <section><h2>What you corrected</h2><p>When something is wrong, say “No, I meant Friday” or “wrong person”. It is put right, and what can be learned from it is kept here.</p>
      <div className="rows">{l.lessons.map((x) => <div key={x.id} className="routine"><div><b>{x.text}</b><small>From “{x.said}”, {on(x.at)}{x.waiting ? '. Used when it happens again' : ''}</small></div>
        <label className="switch"><input type="checkbox" checked={x.on} aria-label={`Use: ${x.text}`} onChange={(e) => { const v = e.target.checked; void ui.run(() => api.setLesson(x.id, v)) }} />On</label>
        <button className="icon" aria-label={`Forget: ${x.text}`} onClick={() => ui.run(() => api.deleteLesson(x.id))}><Trash2 size={15} /></button></div>)}</div>
      {!l.lessons.length && <p className="none">Nothing yet.</p>}
    </section>
    {l.names.length > 0 && <section><h2>Your short names</h2><p>From sentences such as “when I say code, open VS Code”.</p><div className="rows">{l.names.map((n) => <div key={n.said} className="routine"><div><b>“{n.said}” means {n.means}</b></div></div>)}</div></section>}
    {edit && <SkillForm from={edit} close={() => setEdit(null)} />}
  </div>
}
function SkillForm({ from, close }: { from: { id?: string; say: string; steps: string[] }; close: () => void }) {
  const ui = useUi(), [say, setSay] = useState(from.say), [steps, setSteps] = useState(from.steps)
  return <Modal title={from.id ? 'Edit skill' : 'New skill'} close={close}>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveSkill({ ...(from.id && { id: from.id }), say, steps }); close() }) }}>
      <label>What you say<input autoFocus required maxLength={120} placeholder="new student {name} from {country}" value={say} onChange={(e) => setSay(e.target.value)} /></label>
      <small>Put what changes each time in braces, such as {'{name}'}. Write each step as you would say it.</small>
      {steps.map((s, i) => <div key={i} className="step"><input required maxLength={400} aria-label={`Step ${i + 1}`} placeholder="add a task check the passport of {name} tomorrow" value={s} onChange={(e) => setSteps((l) => l.map((x, n) => (n === i ? e.target.value : x)))} />
        <button type="button" className="icon" aria-label={`Remove step ${i + 1}`} disabled={steps.length === 1} onClick={() => setSteps((l) => l.filter((_, n) => n !== i))}><Trash2 size={15} /></button></div>)}
      <button type="button" className="link" onClick={() => setSteps((l) => [...l, ''])}>Add a step</button>
      <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary">Save</button></footer>
    </form>
  </Modal>
}
